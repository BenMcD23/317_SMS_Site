"use client";

import { useMemo, useState } from "react";
import { useSession } from "next-auth/react";
import { useApiQuery } from "@/lib/use-api-query";
import { useAssessmentDraft } from "@/hooks/useAssessmentDraft";
import { DateShortcuts } from "@/components/date-shortcuts";
import { SectionHeading } from "@317/ui-common/components/section-heading";
import { Card, CardContent, CardHeader, CardTitle } from "@317/ui-common/components/ui/card";
import { Input } from "@317/ui-common/components/ui/input";
import { Label } from "@317/ui-common/components/ui/label";
import { Textarea } from "@317/ui-common/components/ui/textarea";
import { Badge } from "@317/ui-common/components/ui/badge";
import { Button } from "@317/ui-common/components/ui/button";
import { Skeleton } from "@317/ui-common/components/ui/skeleton";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Checkbox } from "@317/ui-common/components/ui/checkbox";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { cn } from "@317/ui-common/lib/utils";
import { toast } from "sonner";
import { API_BASE } from "@/lib/config";
import { ErrorAlert } from "@317/ui-common/components/error-alert";
import { ThumbsUp, ThumbsDown, X, Loader2, Search, Check, ChevronsUpDown, Trash2 } from "lucide-react";
import { formatDate, todayLocal } from "@/lib/format";
import { sendOrQueue } from "@/lib/outbox";
import { DraftSaveStatus } from "@/components/draft-save-status";
import { mergeInspectionSheets } from "@/lib/inspection-merge";
import { normaliseComment, pickMatchesTyped, sameComment } from "@/lib/comment-text";
import { InspectionCommentTidy, type CommentMerge } from "@/components/inspection-comment-tidy";

type Comment = { id: string; region: string; type: "fault" | "positive"; text: string };
// A comment given before, offered as a one-tap pick (GET /inspections/comments).
type QuickPick = Omit<Comment, "id"> & { count: number };
// absent: undefined = follow the scraped absence log; true/false = manual override.
type Mark = { score: string; comments: Comment[]; absent?: boolean };
type Uniform = "blues" | "mtp";
// order: cins in the sequence they were submitted, most-recent first (LIFO).
type Sheet = {
  date: string;
  marks: Record<number, Mark>;
  order?: number[];
  uniform?: Uniform;
};
type Absence = { cin: number; date_from: string; date_to: string; reason: string | null };
type FlightScore = { total: number; present_count: number; awol_count: number };

type Cadet = {
  cin: number;
  first_name: string;
  last_name: string;
  rank: string | null;
  flight: string | null;
};

// The two orders of dress a sheet can be marked against. Both figures share the
// same 512x1536 framing, so the region bands below sit at the same top/height
// for either — only the labels for the shirt and footwear regions differ.
const UNIFORMS: { id: Uniform; label: string; figure: string }[] = [
  { id: "blues", label: "Blues", figure: "/inspection-figure.png" },
  { id: "mtp", label: "MTP", figure: "/inspection-figure-mtp.png" },
];

// Clickable bands over the figure — top/height as % of image height, full width.
const REGIONS_BY_UNIFORM: Record<Uniform, { id: string; top: number; height: number }[]> = {
  blues: [
    { id: "Beret / Headdress", top: 0, height: 14 },
    { id: "Hair / Face", top: 14, height: 6 },
    { id: "Jumper / Shirt / Tie", top: 20, height: 27 },
    { id: "Trousers", top: 47, height: 42 },
    { id: "Shoes", top: 89, height: 11 },
  ],
  mtp: [
    { id: "Beret / Headdress", top: 0, height: 14 },
    { id: "Hair / Face", top: 14, height: 6 },
    { id: "Undershirt / Overshirt", top: 20, height: 27 },
    { id: "Trousers", top: 47, height: 42 },
    { id: "Boots", top: 89, height: 11 },
  ],
};

const emptyMark = (): Mark => ({ score: "", comments: [] });

const pickKey = (c: Omit<Comment, "id">) => `${c.region}|${c.type}|${normaliseComment(c.text)}`;

/** The pick a comment is a spelling of (same region and type, and the same
 * words give or take case, punctuation, order or a typo), if there is one. */
function samePick(picks: QuickPick[], c: Omit<Comment, "id">): QuickPick | undefined {
  return picks.find((p) => p.region === c.region && p.type === c.type && sameComment(p.text, c.text));
}

/** Comments from submitted sheets plus any typed on tonight's sheet, so a new
 * one is a tap away for the next cadet before the sheet is sent. A typo of a
 * pick counts towards it rather than becoming a pick of its own, the same rule
 * the API groups the list by. Most used first. */
function mergeQuickPicks(past: QuickPick[], tonight: Comment[]): QuickPick[] {
  const picks = past.map((p) => ({ ...p }));
  for (const c of tonight) {
    const hit = samePick(picks, c);
    if (hit) hit.count += 1;
    else picks.push({ region: c.region, type: c.type, text: c.text.trim(), count: 1 });
  }
  return picks.sort((a, b) => b.count - a.count);
}

/** Tonight's comments with a tidy-up's merges applied, so the sheet still to
 * be sent agrees with the saved ones. Same matching as the API's merge. */
function applyMerges(marks: Record<number, Mark>, merges: CommentMerge[]): Record<number, Mark> {
  const into = new Map<string, string>();
  for (const m of merges)
    for (const t of [m.into, ...m.merge])
      into.set(pickKey({ region: m.region, type: m.type, text: t }), m.into);
  return Object.fromEntries(
    Object.entries(marks).map(([cin, m]) => [
      cin,
      { ...m, comments: m.comments.map((c) => ({ ...c, text: into.get(pickKey(c)) ?? c.text })) },
    ])
  );
}

function InspectionFigure({
  comments,
  onAdd,
  onRemove,
  disabled = false,
  figureSrc,
  regions,
  quickPicks,
}: {
  comments: Comment[];
  onAdd: (region: string, type: Comment["type"], text: string) => void;
  onRemove: (id: string) => void;
  disabled?: boolean;
  figureSrc: string;
  regions: (typeof REGIONS_BY_UNIFORM)[Uniform];
  quickPicks: QuickPick[];
}) {
  return (
    <div className="relative mx-auto w-[200px] select-none" style={{ aspectRatio: "512 / 1536" }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={figureSrc}
        alt="Cadet in uniform"
        className="h-full w-full object-contain dark:opacity-90 dark:invert"
        draggable={false}
      />
      {regions.map((r) => {
        const regionComments = comments.filter((c) => c.region === r.id);
        const faults = regionComments.filter((c) => c.type === "fault").length;
        const positives = regionComments.length - faults;
        return (
          <RegionButton
            key={r.id}
            region={r}
            faults={faults}
            positives={positives}
            regionComments={regionComments}
            quickPicks={quickPicks}
            onAdd={onAdd}
            onRemove={onRemove}
            disabled={disabled}
          />
        );
      })}
    </div>
  );
}

function RegionButton({
  region,
  faults,
  positives,
  regionComments,
  quickPicks,
  onAdd,
  onRemove,
  disabled = false,
}: {
  region: (typeof REGIONS_BY_UNIFORM)[Uniform][number];
  faults: number;
  positives: number;
  regionComments: Comment[];
  quickPicks: QuickPick[];
  onAdd: (region: string, type: Comment["type"], text: string) => void;
  onRemove: (id: string) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [type, setType] = useState<Comment["type"]>("fault");

  // This region's picks for the chosen type, narrowed by what's typed (a typo
  // still finds its pick), minus any this cadet already has.
  const regionPicks = quickPicks.filter((p) => p.region === region.id && p.type === type);
  const picks = regionPicks
    .filter(
      (p) =>
        !regionComments.some((c) => c.type === p.type && sameComment(c.text, p.text)) &&
        pickMatchesTyped(p.text, text)
    )
    .slice(0, 8);

  function submit() {
    const t = text.trim();
    if (!t) return;
    // A typo or re-punctuation of a pick is saved as the pick, so the list
    // and the cadet's history keep one spelling.
    onAdd(region.id, type, samePick(regionPicks, { region: region.id, type, text: t })?.text ?? t);
    setText("");
    setType("fault");
    setOpen(false);
  }

  return (
    <Popover open={open} onOpenChange={(o) => !disabled && setOpen(o)}>
      <PopoverTrigger asChild>
        <button
          type="button"
          title={region.id}
          disabled={disabled}
          className={cn(
            "group absolute left-0 w-full border border-transparent transition-colors",
            disabled ? "cursor-not-allowed" : "hover:border-primary/40 hover:bg-primary/5 cursor-pointer",
            open && "border-primary/60 bg-primary/10"
          )}
          style={{ top: `${region.top}%`, height: `${region.height}%` }}
        >
          <span className="bg-background/80 text-muted-foreground pointer-events-none absolute top-1 left-1 rounded px-1 text-[10px] font-medium opacity-0 transition-opacity group-hover:opacity-100">
            {region.id}
          </span>
          <span className="pointer-events-none absolute top-1/2 right-1 flex -translate-y-1/2 gap-1">
            {faults > 0 && (
              <span className="bg-destructive flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[11px] font-bold text-white">
                {faults}
              </span>
            )}
            {positives > 0 && (
              <span className="bg-success/15 text-success flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[11px] font-bold">
                {positives}
              </span>
            )}
          </span>
        </button>
      </PopoverTrigger>
      <PopoverContent
        side="bottom"
        align="center"
        collisionPadding={8}
        className="flex max-h-(--radix-popover-content-available-height) w-[calc(100vw-1rem)] max-w-xs flex-col overflow-y-auto sm:w-72"
      >
        <div className="mb-2 text-sm font-semibold">{region.id}</div>

        {regionComments.length > 0 && (
          <ul className="mb-3 flex flex-col gap-1">
            {regionComments.map((c) => (
              <li
                key={c.id}
                className="bg-muted/40 flex items-start gap-1.5 rounded border px-2 py-1 text-xs"
              >
                {c.type === "fault" ? (
                  <ThumbsDown className="text-destructive mt-0.5 h-3 w-3 shrink-0" />
                ) : (
                  <ThumbsUp className="text-success mt-0.5 h-3 w-3 shrink-0" />
                )}
                <span className="flex-1">{c.text}</span>
                <button
                  type="button"
                  onClick={() => onRemove(c.id)}
                  className="text-muted-foreground hover:text-destructive"
                  aria-label="Remove"
                >
                  <X className="h-3 w-3" />
                </button>
              </li>
            ))}
          </ul>
        )}

        <ToggleGroup
          type="single"
          value={type}
          onValueChange={(v) => v && setType(v as Comment["type"])}
          className="mb-2 w-full"
        >
          <ToggleGroupItem value="fault" className="flex-1 gap-1 text-xs">
            <ThumbsDown className="h-3.5 w-3.5" /> Fault
          </ToggleGroupItem>
          <ToggleGroupItem value="positive" className="flex-1 gap-1 text-xs">
            <ThumbsUp className="h-3.5 w-3.5" /> Positive
          </ToggleGroupItem>
        </ToggleGroup>

        {picks.length > 0 && (
          <div className="mb-2 flex flex-wrap gap-1.5" aria-label="Quick picks" role="group">
            {picks.map((p) => (
              <Button
                key={pickKey(p)}
                type="button"
                size="sm"
                variant="outline"
                className="h-auto rounded-full px-2.5 py-1 text-left text-xs whitespace-normal"
                // Stays open: a region often has more than one fault.
                onClick={() => {
                  onAdd(region.id, type, p.text);
                  setText("");
                }}
              >
                {p.text}
              </Button>
            ))}
          </div>
        )}

        <Textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={`e.g. ${type === "fault" ? "beret not shaped" : "boots well bulled"}`}
          rows={2}
          className="mb-2 text-sm"
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submit();
          }}
        />
        <Button size="sm" className="w-full" onClick={submit} disabled={!text.trim()}>
          Add
        </Button>
      </PopoverContent>
    </Popover>
  );
}

function CadetCard({
  cadet,
  mark,
  update,
  hasAbsenceLog,
  absenceReason,
  figureSrc,
  regions,
  quickPicks,
}: {
  cadet: Cadet;
  mark: Mark;
  update: (fn: (m: Mark) => Mark) => void;
  hasAbsenceLog: boolean;
  absenceReason: string | null;
  figureSrc: string;
  regions: (typeof REGIONS_BY_UNIFORM)[Uniform];
  quickPicks: QuickPick[];
}) {
  const faults = mark.comments.filter((c) => c.type === "fault").length;
  const positives = mark.comments.length - faults;
  const absent = mark.absent ?? hasAbsenceLog; // default to the scraped log, overridable

  return (
    <Card className={cn(absent && "opacity-60")}>
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center justify-between text-base">
          <span className={cn(absent && "line-through")}>
            {cadet.rank ? `${cadet.rank} ` : ""}
            {cadet.first_name} {cadet.last_name}
          </span>
          <div className="flex items-center gap-2 text-xs font-normal">
            {absent && <Badge variant="secondary">Absent</Badge>}
            {faults > 0 && <Badge variant="destructive">{faults} faults</Badge>}
            {positives > 0 && (
              <Badge className="bg-success/15 text-success hover:bg-success/15">{positives} good</Badge>
            )}
          </div>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col items-center gap-3">
        <label className="flex items-center gap-2 self-start text-sm">
          <Checkbox checked={absent} onCheckedChange={(v) => update((m) => ({ ...m, absent: v === true }))} />
          Absent
          {hasAbsenceLog && (
            <span className="text-muted-foreground text-xs" title={absenceReason ?? ""}>
              (logged)
            </span>
          )}
        </label>
        <InspectionFigure
          figureSrc={figureSrc}
          regions={regions}
          quickPicks={quickPicks}
          comments={mark.comments}
          onAdd={(region, type, text) =>
            update((m) => ({
              ...m,
              comments: [...m.comments, { id: crypto.randomUUID(), region, type, text }],
            }))
          }
          onRemove={(id) => update((m) => ({ ...m, comments: m.comments.filter((c) => c.id !== id) }))}
          disabled={absent}
        />
        <div className="flex w-full items-center justify-center gap-2">
          <Label htmlFor={`score-${cadet.cin}`} className="text-sm">
            Score
          </Label>
          <Input
            id={`score-${cadet.cin}`}
            type="number"
            min={0}
            max={10}
            value={mark.score}
            onChange={(e) => update((m) => ({ ...m, score: e.target.value }))}
            disabled={absent}
            className="w-16 text-center"
          />
          <span className="text-muted-foreground text-sm">/ 10</span>
        </div>
      </CardContent>
    </Card>
  );
}

export default function InspectionPage() {
  const { data: session } = useSession();
  const { data: cadets = [], isLoading, error: cadetsError } = useApiQuery<Cadet[]>(["cadets"], "/cadets");

  // Saved to the server a few seconds after each change, and at once as each
  // cadet is recorded or removed, so a reload or another phone picks the
  // night up again, including the cadet being marked.
  const {
    state: sheet,
    setState: setSheet,
    clearDraft,
    draftRestored: restored,
    restoredFromServer,
    saveToServer,
    serverStatus,
  } = useAssessmentDraft<Sheet>(
    "inspection",
    { date: todayLocal(), marks: {}, uniform: "blues" },
    session?.user?.email,
    (s) => Object.keys(s.marks).length > 0,
    { token: session?.id_token, serverSave: "auto", merge: mergeInspectionSheets }
  );
  const uniform = sheet.uniform ?? "blues";
  const figureSrc = UNIFORMS.find((u) => u.id === uniform)?.figure ?? UNIFORMS[0].figure;
  const regions = REGIONS_BY_UNIFORM[uniform];

  const isStaff = session?.role === "staff";
  const { data: pastComments = [], refetch: refetchQuickPicks } = useApiQuery<QuickPick[]>(
    // Only this sheet's order of dress: MTP nights get MTP comments, Blues get Blues.
    ["inspection-comments", uniform],
    `/inspections/comments?uniform=${uniform}`
  );
  const quickPicks = useMemo(
    () =>
      mergeQuickPicks(
        pastComments,
        Object.values(sheet.marks).flatMap((m) => m.comments)
      ),
    [pastComments, sheet.marks]
  );

  const { data: absences = [] } = useApiQuery<Absence[]>(
    ["absences", sheet.date],
    `/absences?date=${sheet.date}`
  );
  const absenceByCin = useMemo(() => new Map(absences.map((a) => [a.cin, a])), [absences]);

  const [submitting, setSubmitting] = useState(false);
  const [flightScores, setFlightScores] = useState<Record<string, FlightScore> | null>(null);

  async function submit() {
    if (!session?.id_token || !session.user?.email) return;
    setSubmitting(true);
    try {
      const marks = Object.entries(sheet.marks).map(([cin, m]) => ({
        cin: Number(cin),
        score: m.score === "" ? null : Number(m.score),
        absent: m.absent ?? absenceByCin.has(Number(cin)),
        comments: m.comments,
      }));
      // Without signal the sheet is kept on this phone and sent later
      // (lib/outbox.ts). Safe to send twice: the API keeps one sheet per date.
      const sent = await sendOrQueue(
        {
          url: `${API_BASE}/inspections`,
          method: "POST",
          body: { date: sheet.date, marks, uniform },
          label: `Inspection: ${formatDate(sheet.date)}`,
        },
        { token: session.id_token, owner: session.user.email }
      );
      if (sent.queued) {
        toast.success(
          "No signal. The inspection is saved on this phone and sends by itself when you're back online."
        );
        return;
      }
      const res = sent.res;
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).detail ?? res.statusText);
      const { awol, flight_scores } = (await res.json()) as {
        awol: number[];
        flight_scores: Record<string, FlightScore>;
      };
      setFlightScores(flight_scores);
      void refetchQuickPicks(); // tonight's comments now come from the server
      if (awol.length) {
        const names = awol
          .map((cin) => cadets.find((c) => c.cin === cin))
          .map((c) => (c ? `${c.first_name} ${c.last_name}` : "Unknown"))
          .join(", ");
        toast.warning(`Submitted. ${awol.length} marked AWOL: ${names}`);
      } else {
        toast.success("Inspection submitted");
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't submit");
    } finally {
      setSubmitting(false);
    }
  }

  const flights = useMemo(() => {
    const set = new Set<string>();
    for (const c of cadets) if (c.flight) set.add(c.flight);
    return [...set].sort();
  }, [cadets]);

  const [flight, setFlight] = useState<string | null>(null);
  const activeFlight = flight ?? flights[0] ?? null;

  // Cadet currently being marked within the active flight, and the search combobox.
  const [selectedCin, setSelectedCin] = useState<number | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);

  const flightCadets = useMemo(
    () =>
      cadets.filter((c) => c.flight === activeFlight).sort((a, b) => a.last_name.localeCompare(b.last_name)),
    [cadets, activeFlight]
  );

  const selectedCadet = flightCadets.find((c) => c.cin === selectedCin) ?? null;

  // Recorded cadets in this flight, most-recently submitted first (LIFO). Falls
  // back to marks order for drafts saved before `order` was tracked.
  const recordedCadets = useMemo(() => {
    const ordered = sheet.order ?? [];
    const extra = Object.keys(sheet.marks)
      .map(Number)
      .filter((cin) => !ordered.includes(cin));
    return [...ordered, ...extra]
      .map((cin) => flightCadets.find((c) => c.cin === cin))
      .filter((c): c is Cadet => !!c && !!sheet.marks[c.cin]);
  }, [sheet.order, sheet.marks, flightCadets]);

  function selectFlight(f: string) {
    setFlight(f);
    setSelectedCin(null);
    setSearchOpen(false);
  }

  function updateMark(cin: number, fn: (m: Mark) => Mark) {
    setSheet((s) => ({
      ...s,
      marks: { ...s.marks, [cin]: fn(s.marks[cin] ?? emptyMark()) },
    }));
  }

  // "Submit cadet" — record this cadet as inspected (creating an empty mark if
  // untouched), move them to the top of the recorded list, and return to the
  // search so the next cadet can be found.
  function submitCadet() {
    if (selectedCin == null) return;
    const cin = selectedCin;
    const next: Sheet = {
      ...sheet,
      marks: sheet.marks[cin] ? sheet.marks : { ...sheet.marks, [cin]: emptyMark() },
      order: [cin, ...(sheet.order ?? []).filter((c) => c !== cin)],
    };
    setSheet(next);
    void saveToServer(next);
    const c = flightCadets.find((c) => c.cin === cin);
    if (c) toast.success(`${c.first_name} ${c.last_name} recorded`);
    setSelectedCin(null);
  }

  // Remove a recorded cadet from the sheet entirely.
  function removeCadet(cin: number) {
    const marks = { ...sheet.marks };
    delete marks[cin];
    const next: Sheet = {
      ...sheet,
      marks,
      order: (sheet.order ?? []).filter((c) => c !== cin),
    };
    setSheet(next);
    void saveToServer(next);
    if (selectedCin === cin) setSelectedCin(null);
  }

  function clearAll() {
    setSheet({ date: sheet.date, marks: {}, order: [], uniform });
    setSelectedCin(null);
    setFlightScores(null);
    void clearDraft().then((cleared) =>
      cleared
        ? toast.success("Draft cleared")
        : // The hook retries the server's copy on the next load.
          toast.warning(
            "Cleared on this phone. The saved copy will clear next time you open this page with signal."
          )
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 pb-16">
      <SectionHeading
        title="Inspection Marking Sheet"
        description="Tap a part of the uniform to log a fault or a positive. Scores save automatically."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Label htmlFor="insp-uniform" className="text-sm">
              Uniform
            </Label>
            <ToggleGroup
              id="insp-uniform"
              aria-label="Uniform"
              type="single"
              variant="outline"
              className="w-fit"
              value={uniform}
              onValueChange={(v) => v && setSheet((s) => ({ ...s, uniform: v as Uniform }))}
            >
              {UNIFORMS.map((u) => (
                <ToggleGroupItem key={u.id} value={u.id} className="px-3">
                  {u.label}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            <Label htmlFor="insp-date" className="text-sm">
              Date
            </Label>
            <Input
              id="insp-date"
              type="date"
              value={sheet.date}
              onChange={(e) => setSheet((s) => ({ ...s, date: e.target.value }))}
              className="w-40"
            />
            <DateShortcuts value={sheet.date} onChange={(d) => setSheet((s) => ({ ...s, date: d }))} />
            {/* Staff only: merging rewrites saved sheets, which SNCOs can't see. */}
            {isStaff && (
              <InspectionCommentTidy
                uniform={uniform}
                token={session?.id_token}
                onMerged={(merges) => {
                  setSheet((s) => ({ ...s, marks: applyMerges(s.marks, merges) }));
                  void refetchQuickPicks();
                }}
              />
            )}
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button variant="outline" disabled={Object.keys(sheet.marks).length === 0}>
                  <Trash2 className="h-4 w-4" />
                  Clear draft
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Clear this draft?</AlertDialogTitle>
                  <AlertDialogDescription>
                    This clears every cadet you&apos;ve marked in this session. Inspections you&apos;ve
                    already completed aren&apos;t affected. This cannot be undone.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction onClick={clearAll}>Clear draft</AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
            <Button onClick={submit} disabled={submitting}>
              {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
              Complete inspection
            </Button>
          </div>
        }
      />

      {(restored || restoredFromServer) && !serverStatus && (
        <p className="text-muted-foreground text-xs">
          {restoredFromServer
            ? "Restored your marking session from the server."
            : "Restored your unsaved marking session."}
        </p>
      )}
      <DraftSaveStatus status={serverStatus} />

      {flightScores && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Flight scores</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {Object.entries(flightScores)
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([f, s]) => (
                <div key={f} className="rounded-lg border p-3">
                  <div className="text-sm font-medium">{f} Flight</div>
                  <div className="text-2xl font-bold tabular-nums">{s.total}</div>
                  <div className="text-muted-foreground text-xs">
                    {s.present_count} marked
                    {s.awol_count > 0 && (
                      <span className="text-destructive">
                        {" · "}
                        {s.awol_count} AWOL (−{s.awol_count * 5})
                      </span>
                    )}
                  </div>
                </div>
              ))}
          </CardContent>
        </Card>
      )}

      {/* Flight tabs */}
      <div className="flex flex-wrap gap-2">
        {flights.map((f) => (
          <Button
            key={f}
            size="sm"
            variant={f === activeFlight ? "default" : "outline"}
            onClick={() => selectFlight(f)}
          >
            {f} Flight
          </Button>
        ))}
      </div>

      {isLoading ? (
        <Skeleton className="h-[560px] w-full max-w-md" />
      ) : cadetsError ? (
        // Say why the roster is empty. A 403 here used to read as "no cadets in
        // this flight", which sent us looking at the flight data instead of the
        // permission that was actually blocking it.
        <ErrorAlert message={cadetsError.message} title="Couldn't load cadet roster" />
      ) : flightCadets.length === 0 ? (
        <p className="text-muted-foreground text-sm">No cadets found for this flight.</p>
      ) : (
        <div className="flex flex-col gap-4">
          {/* Cadet search */}
          <Popover open={searchOpen} onOpenChange={setSearchOpen}>
            <PopoverTrigger asChild>
              <Button
                variant="outline"
                role="combobox"
                aria-expanded={searchOpen}
                aria-label={`Search cadet in ${activeFlight} Flight`}
                className="text-muted-foreground w-full justify-between sm:w-96"
              >
                <span className="flex items-center gap-2">
                  <Search className="h-4 w-4" />
                  Search cadet in {activeFlight} Flight…
                </span>
                <ChevronsUpDown className="h-4 w-4 opacity-50" />
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-(--radix-popover-trigger-width) p-0" align="start">
              <Command>
                <CommandInput placeholder="Type a name…" />
                <CommandList>
                  <CommandEmpty>No cadet found.</CommandEmpty>
                  <CommandGroup>
                    {flightCadets.map((c) => {
                      const marked = !!sheet.marks[c.cin];
                      return (
                        <CommandItem
                          key={c.cin}
                          value={`${c.first_name} ${c.last_name} ${c.rank ?? ""}`}
                          onSelect={() => {
                            setSelectedCin(c.cin);
                            setSearchOpen(false);
                          }}
                        >
                          <Check className={cn("h-4 w-4", marked ? "opacity-100" : "opacity-0")} />
                          <span className="flex-1">
                            {c.rank ? `${c.rank} ` : ""}
                            {c.first_name} {c.last_name}
                          </span>
                          {marked && (
                            <Badge variant="secondary" className="text-[10px]">
                              done
                            </Badge>
                          )}
                        </CommandItem>
                      );
                    })}
                  </CommandGroup>
                </CommandList>
              </Command>
            </PopoverContent>
          </Popover>

          {/* Recorded cadets in this flight — most recent first */}
          {recordedCadets.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <span className="text-muted-foreground text-xs font-medium">
                Recorded ({recordedCadets.length})
              </span>
              <ul className="divide-y rounded-md border">
                {recordedCadets.map((c) => {
                  const m = sheet.marks[c.cin] ?? emptyMark();
                  const faults = m.comments.filter((x) => x.type === "fault").length;
                  const positives = m.comments.length - faults;
                  const absent = m.absent ?? absenceByCin.has(c.cin);
                  return (
                    <li
                      key={c.cin}
                      className={cn(
                        "flex items-center gap-2 px-3 py-2 text-sm transition-colors",
                        c.cin === selectedCin && "bg-primary/5"
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedCin(c.cin)}
                        className="flex flex-1 items-center gap-2 text-left"
                      >
                        <Check className="text-success h-4 w-4 shrink-0" />
                        <span className={cn("flex-1 truncate", absent && "line-through opacity-60")}>
                          {c.rank ? `${c.rank} ` : ""}
                          {c.first_name} {c.last_name}
                        </span>
                        <span className="flex items-center gap-1.5">
                          {absent ? (
                            <Badge variant="secondary" className="text-[10px]">
                              Absent
                            </Badge>
                          ) : (
                            <>
                              {faults > 0 && (
                                <Badge variant="destructive" className="text-[10px]">
                                  {faults}
                                </Badge>
                              )}
                              {positives > 0 && (
                                <Badge className="bg-success/15 text-success hover:bg-success/15 text-[10px]">
                                  {positives}
                                </Badge>
                              )}
                              {m.score !== "" && (
                                <span className="text-muted-foreground text-xs tabular-nums">
                                  {m.score}/10
                                </span>
                              )}
                            </>
                          )}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => removeCadet(c.cin)}
                        className="text-muted-foreground hover:text-destructive"
                        aria-label={`Remove ${c.first_name} ${c.last_name}`}
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {/* Active cadet */}
          {selectedCadet ? (
            <div className="flex w-full max-w-md flex-col gap-3">
              <CadetCard
                cadet={selectedCadet}
                mark={sheet.marks[selectedCadet.cin] ?? emptyMark()}
                update={(fn) => updateMark(selectedCadet.cin, fn)}
                hasAbsenceLog={absenceByCin.has(selectedCadet.cin)}
                absenceReason={absenceByCin.get(selectedCadet.cin)?.reason ?? null}
                figureSrc={figureSrc}
                regions={regions}
                quickPicks={quickPicks}
              />
              <div className="flex gap-2">
                <Button className="flex-1" onClick={submitCadet}>
                  Submit cadet
                </Button>
                <Button variant="outline" onClick={() => setSelectedCin(null)}>
                  Cancel
                </Button>
              </div>
            </div>
          ) : (
            <p className="text-muted-foreground text-sm">Search for a cadet above to start marking.</p>
          )}
        </div>
      )}
    </div>
  );
}
