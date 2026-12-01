"use client";

import { useMemo, useState } from "react";
import { useSession } from "next-auth/react";
import { useQueryClient } from "@tanstack/react-query";
import { Plus, Search, Users } from "lucide-react";
import { toast } from "sonner";

import { EmptyState } from "@317/ui-common/components/empty-state";
import { ErrorAlert } from "@317/ui-common/components/error-alert";
import { FlightFilter, type FlightChoice } from "@/components/flight-filter";
import { ListSkeleton } from "@/components/list-skeleton";
import { ExamBox, LessonCell } from "@/components/classifications/lesson-cell";
import { SubjectDialog } from "@/components/classifications/qr-dialogs";
import { RecordLessonDialog } from "@/components/classifications/record-dialog";
import { Badge } from "@317/ui-common/components/ui/badge";
import { Button } from "@317/ui-common/components/ui/button";
import { Card } from "@317/ui-common/components/ui/card";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@317/ui-common/components/ui/input-group";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { flightBadgeClass, flightsIn } from "@/lib/cadet-format";
import {
  categoriesOf,
  CLASSIFICATION_CATEGORIES,
  EXAM_LABELS,
  markLessons,
  saveSubject,
  progressOf,
  stillToDo,
  THEORY_KEYS,
  type CadetProgress,
  type ExamState,
  type SubjectForm,
  type TheorySection,
  type TheorySubject,
} from "@/lib/theory";
import { useApiQuery } from "@/lib/use-api-query";
import { cn } from "@317/ui-common/lib/utils";

const LEGEND: ExamState[] = ["none", "ready", "enrolled", "failed", "passed"];

function Legend({ exams }: { exams: boolean }) {
  return (
    <div className="text-muted-foreground flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
      <span className="flex items-center gap-1.5">
        <span className="border-primary bg-primary size-3.5 rounded-sm border" />
        Lesson had
      </span>
      {!exams && (
        <span className="flex items-center gap-1.5">
          <span className="border-success/60 bg-success/40 size-3.5 rounded-sm border" />
          Badge held
        </span>
      )}
      {(exams ? LEGEND : []).map((state) => (
        <span key={state} className="flex items-center gap-1.5">
          <ExamBox state={state} />
          {EXAM_LABELS[state].replace(/^Exam /, "").replace(/^./, (c) => c.toUpperCase())}
        </span>
      ))}
    </div>
  );
}

/**
 * "Add a badge": a subject of staff's own with as many lessons as it's taught
 * over (First Aid, say), each with a QR code. Saved like the QR codes page's
 * "Add QR codes", so it shows there too.
 */
function AddBadge({ token }: { token: string | undefined }) {
  const queryClient = useQueryClient();
  const [dialog, setDialog] = useState({ open: false, n: 0 });
  const sectionsQuery = useApiQuery<TheorySection[]>(THEORY_KEYS.sections, "/cadets/theory/sections");
  const addable = Array.isArray(sectionsQuery.data) ? sectionsQuery.data.filter((s) => s.can_add) : [];

  async function onSave(values: SubjectForm) {
    if (!token) return;
    const saved = await saveSubject(token, values);
    toast.success(`${saved.name} added`);
    setDialog((d) => ({ ...d, open: false }));
    await queryClient.invalidateQueries({ queryKey: ["theory"] });
  }

  return (
    <>
      <Button
        variant="outline"
        className="h-9"
        disabled={!addable.length}
        onClick={() => setDialog((d) => ({ open: true, n: d.n + 1 }))}
      >
        <Plus />
        Add a badge
      </Button>
      <SubjectDialog
        key={dialog.n}
        open={dialog.open}
        onOpenChange={(open) => setDialog((d) => ({ ...d, open }))}
        subject={null}
        sections={addable}
        defaultSection="Badges"
        title="Add a badge"
        onSave={onSave}
      />
    </>
  );
}

/**
 * The Training boards, as drawn on the training whiteboard: a table per
 * section of cadets with a box per lesson of each subject. For
 * `classifications`, cadets sit under the classification they're working
 * towards and each subject ends in an exam box the Volunteer Portal sync fills
 * in (assigned, failed and due a resit, passed). For `badges`, the sections
 * are badge theory and any staff added, the boxes go green once the badge is
 * held, and staff can add a badge. Tapping a subject ticks lessons off.
 */
export function TheoryBoard({ kind }: { kind: "classifications" | "badges" }) {
  const exams = kind === "classifications";
  const { data: session } = useSession();
  const queryClient = useQueryClient();
  const subjectsQuery = useApiQuery<TheorySubject[]>(THEORY_KEYS.subjects, "/cadets/theory/lessons", {
    staleTime: Infinity,
  });
  const progressQuery = useApiQuery<CadetProgress[]>(THEORY_KEYS.progress, "/cadets/theory/progress");

  const [flight, setFlight] = useState<FlightChoice>("");
  const [search, setSearch] = useState("");

  const subjects = useMemo(
    () => (Array.isArray(subjectsQuery.data) ? subjectsQuery.data : []),
    [subjectsQuery.data]
  );
  const roster = useMemo(
    () => (Array.isArray(progressQuery.data) ? progressQuery.data : []),
    [progressQuery.data]
  );
  const flights = useMemo(() => flightsIn(roster), [roster]);
  const needle = search.trim().toLowerCase();
  const shown = roster.filter(
    (c) =>
      (!flight || c.flight?.trim() === flight) &&
      (!needle || `${c.first_name} ${c.last_name}`.toLowerCase().includes(needle))
  );
  const categories = exams
    ? CLASSIFICATION_CATEGORIES
    : categoriesOf(subjects).filter((c) => !CLASSIFICATION_CATEGORIES.includes(c));
  const sections = categories
    .map((category) => {
      const columns = subjects.filter((s) => s.category === category && (!exams || !s.custom));
      return { category, columns, rows: shown.filter((c) => stillToDo(c, columns)) };
    })
    .filter((s) => s.columns.length > 0);

  async function change(
    cadet: CadetProgress,
    subject: TheorySubject,
    part: number | undefined,
    done: boolean
  ) {
    if (!session?.id_token) return;
    try {
      await markLessons(session.id_token, [cadet.cin], [{ key: subject.key, part }], done);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: THEORY_KEYS.progress }),
        queryClient.invalidateQueries({ queryKey: THEORY_KEYS.plan }),
      ]);
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Couldn't save the lessons.");
    }
  }

  const error = progressQuery.error ?? subjectsQuery.error;
  const loading = progressQuery.isLoading || subjectsQuery.isLoading;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <FlightFilter flights={flights} value={flight} onChange={setFlight} />
        <InputGroup className="h-8 w-full sm:w-48">
          <InputGroupAddon>
            <Search />
          </InputGroupAddon>
          <InputGroupInput
            aria-label="Search cadets"
            placeholder="Search cadets"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </InputGroup>
        <div className="flex flex-wrap gap-2 sm:ml-auto">
          {!exams && <AddBadge token={session?.id_token} />}
          <RecordLessonDialog subjects={subjects} roster={roster} />
        </div>
      </div>
      <Legend exams={exams} />

      <ErrorAlert message={error?.message} title="Couldn't load the board" />

      {loading ? (
        <ListSkeleton rows={6} />
      ) : error ? null : roster.length === 0 ? (
        <EmptyState
          icon={Users}
          title="No cadets on the roster"
          description="Cadets appear once the scrapers have run."
        />
      ) : (
        sections.map(({ category, columns, rows }) => (
          <section key={category} aria-labelledby={`board-${category}`} className="flex flex-col gap-2">
            <h2 id={`board-${category}`} className="flex items-baseline gap-2 font-semibold">
              {category}
              <span className="text-muted-foreground text-sm font-normal">
                {rows.length} cadet{rows.length === 1 ? "" : "s"}
              </span>
            </h2>
            {rows.length === 0 ? (
              <p className="text-muted-foreground text-sm">
                {needle || flight
                  ? "Nobody here matches."
                  : exams
                    ? `Nobody's working towards ${category} just now.`
                    : "Everyone has these, or there's nothing in this section yet."}
              </p>
            ) : (
              <Card className="gap-0 overflow-hidden py-0">
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-muted hover:bg-muted">
                        <TableHead className="bg-muted sticky left-0 z-10 min-w-40 pl-4">Cadet</TableHead>
                        {columns.map((s) => (
                          <TableHead key={s.key} className="h-auto min-w-32 py-2 align-bottom">
                            <span className="block px-2 text-xs leading-tight font-medium whitespace-normal">
                              {s.name}
                            </span>
                          </TableHead>
                        ))}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {rows.map((c) => (
                        <TableRow key={c.cin} className="group">
                          <TableCell className="bg-card group-hover:bg-muted sticky left-0 z-10 pl-4">
                            <span className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
                              {c.rank && <span className="text-muted-foreground text-xs">{c.rank}</span>}
                              <span className="font-medium">
                                {c.last_name}, {c.first_name}
                              </span>
                              {c.flight && (
                                <Badge
                                  variant="outline"
                                  className={cn("text-[10px]", flightBadgeClass(c.flight))}
                                >
                                  {c.flight}
                                </Badge>
                              )}
                            </span>
                          </TableCell>
                          {columns.map((s) => (
                            <TableCell key={s.key}>
                              <LessonCell
                                exam={exams}
                                cadetName={`${c.first_name} ${c.last_name}`}
                                subject={s}
                                progress={progressOf(c, s.key)}
                                onChange={(part, done) => change(c, s, part, done)}
                              />
                            </TableCell>
                          ))}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </Card>
            )}
          </section>
        ))
      )}
    </div>
  );
}
