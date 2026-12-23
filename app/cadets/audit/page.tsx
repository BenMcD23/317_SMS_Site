"use client";

import { useEffect, useState, type CSSProperties } from "react";
import { useSession } from "next-auth/react";
import { toast } from "sonner";
import { SearchableSelect } from "@/components/searchable-select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent, CardHeader, CardTitle } from "@317/ui-common/components/ui/card";
import { Badge } from "@317/ui-common/components/ui/badge";
import { Button } from "@317/ui-common/components/ui/button";
import { Checkbox } from "@317/ui-common/components/ui/checkbox";
import { Input } from "@317/ui-common/components/ui/input";
import { Label } from "@317/ui-common/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@317/ui-common/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PageHeader } from "@317/ui-common/components/page-header";
import { ErrorAlert } from "@317/ui-common/components/error-alert";
import { CadetMultiPicker } from "@/components/cadet-multi-picker";
import { cn } from "@317/ui-common/lib/utils";
import { classificationBadgeClass } from "@/lib/cadet-format";
import { API_BASE } from "@/lib/config";
import { apiFetch } from "@/lib/api-fetch";
import { useApiQuery } from "@/lib/use-api-query";
import { ArrowUp, ArrowDown, ArrowUpDown, Download } from "lucide-react";
import { todayLocal } from "@/lib/format";
import { levelBadgeStyle } from "@/lib/stats";
import { Private } from "@/components/private";
import { usePersonalDataHidden } from "@/lib/privacy";

// Pass/fail checks use the status colours; badge levels their own colour
// (levelBadgeStyle), which is the same one the stats charts draw them in.
const STATUS_STYLES: Record<string, string> = {
  yes: "border-success/40 bg-success/10 text-success",
  // Weapon handling tests.
  current: "border-success/40 bg-success/10 text-success",
  expired: "border-destructive/40 bg-destructive/10 text-destructive",
};

function levelPill(level: string): { className?: string; style?: CSSProperties } {
  if (STATUS_STYLES[level]) return { className: STATUS_STYLES[level] };
  const style = levelBadgeStyle(level);
  return style ? { style } : {};
}

function levelLabel(level: string): string {
  return level.charAt(0).toUpperCase() + level.slice(1);
}

function fmtDate(iso: string): string {
  // ISO date → DD/MM/YYYY; leave anything unparseable as-is.
  const d = new Date(iso);
  return isNaN(d.getTime()) ? iso : d.toLocaleDateString("en-GB");
}

// Filename-safe date for export names ("2026-09-27" sorts correctly in a folder).
function todayStamp(): string {
  return todayLocal();
}

type Cadet = {
  cin: number;
  first_name: string;
  last_name: string;
  rank: string | null;
  flight: string | null;
  classification: string | null;
};

type AllergyEntry = {
  id?: number;
  allergy_name: string;
  auto_injector: string;
  severity: string | null;
  details: string | null;
};

type DietaryEntry = {
  id?: number;
  name: string;
  details: string | null;
};

// "wht" is a weapon handling test: levels "current" and "expired", one per weapon.
type BadgeType = {
  key: string;
  name: string;
  kind: "leveled" | "boolean" | "wht";
  levels: string[];
};

type QualCheck = {
  qual_type: string;
  display_name: string;
  kind: "leveled" | "boolean" | "wht";
  level: string | null;
  has: boolean;
  date_achieved: string | null; // ISO date, e.g. "2024-05-01"; a WHT's pass date
  date_expires?: string | null; // WHTs only
  awarded_by?: string | null; // WHTs only
};

function columnName(b: BadgeType): string {
  return b.kind === "wht" ? `${b.name} WHT` : b.name;
}

type AuditResult = Cadet & {
  qualifications_check?: QualCheck[];
  allergies?: AllergyEntry[];
  dietary?: DietaryEntry[];
  missing_attachments?: string[];
};

type SubApp = {
  id: number;
  title: string;
  cadet_count: number;
  cadets: Cadet[];
};

type EventEntry = {
  id: number;
  title: string;
  cadet_count: number;
  cadets: Cadet[];
  sub_apps: SubApp[];
};

type LevelSelection = Record<string, string[]>;

// "none" is a client-side pseudo-level meaning the cadet holds no qualification
// for that badge type. It is handled entirely in the result table filter.
function matchedLevel(check: QualCheck | undefined, levels: string[]): string | null {
  if (levels.includes("none") && (!check || !check.has || check.level === null)) {
    return "none";
  }
  return check?.level && levels.includes(check.level) ? check.level : null;
}

function LevelChip({
  active,
  level,
  onClick,
  children,
}: {
  active: boolean;
  level?: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  const pill = level ? levelPill(level) : {};
  return (
    <button
      type="button"
      onClick={onClick}
      style={active && pill.style ? pill.style : undefined}
      className={cn(
        "rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors",
        active
          ? (pill.className ?? (pill.style ? "" : "border-primary bg-primary/10 text-primary"))
          : "bg-muted/60 text-muted-foreground hover:bg-muted border-transparent"
      )}
    >
      {children}
    </button>
  );
}

function CriteriaSelector({
  badgeTypes,
  selected,
  onChange,
  includeMedical,
  onToggleMedical,
  includeDietary,
  onToggleDietary,
  includeMissingAttachments,
  onToggleMissingAttachments,
}: {
  badgeTypes: BadgeType[];
  selected: LevelSelection;
  onChange: (next: LevelSelection) => void;
  includeMedical: boolean;
  onToggleMedical: (v: boolean) => void;
  includeDietary: boolean;
  onToggleDietary: (v: boolean) => void;
  includeMissingAttachments: boolean;
  onToggleMissingAttachments: (v: boolean) => void;
}) {
  // About a hundred chips is a lot to read before seeing any result. The usual
  // checks are presets; the rest are behind "Show every check" or a search,
  // with anything already ticked always shown so a choice never disappears.
  const [query, setQuery] = useState("");
  const [showAll, setShowAll] = useState(false);
  const q = query.trim().toLowerCase();
  const visible = (b: BadgeType) => showAll || b.key in selected || (!!q && b.name.toLowerCase().includes(q));
  const leveled = badgeTypes.filter((b) => b.kind === "leveled" && visible(b));
  const boolean = badgeTypes.filter((b) => b.kind === "boolean" && visible(b));
  const whts = badgeTypes.filter((b) => b.kind === "wht" && visible(b));
  const hidden = badgeTypes.filter((b) => !visible(b)).length;
  const anySelected = Object.keys(selected).length > 0;

  /** Tick every level of these, and "none", so the check shows who has what and who has nothing. */
  function preset(types: BadgeType[]) {
    const next = { ...selected };
    for (const b of types) next[b.key] = [...b.levels, "none"];
    onChange(next);
  }
  const named = (re: RegExp) => badgeTypes.filter((b) => re.test(b.name));
  const presets = [
    { label: "First aid", types: named(/first aid/i) },
    { label: "Weapon handling", types: badgeTypes.filter((b) => b.kind === "wht") },
    { label: "Leadership", types: named(/leadership/i) },
  ].filter((p) => p.types.length > 0);

  function setLevels(key: string, levels: string[]) {
    const next = { ...selected };
    if (levels.length === 0) delete next[key];
    else next[key] = levels;
    onChange(next);
  }
  function toggleLevel(b: BadgeType, lvl: string) {
    const cur = selected[b.key] ?? [];
    setLevels(b.key, cur.includes(lvl) ? cur.filter((x) => x !== lvl) : [...cur, lvl]);
  }
  function toggleAllLevels(b: BadgeType) {
    const cur = selected[b.key] ?? [];
    const noneEntry = cur.includes("none") ? ["none"] : [];
    const actualSelected = cur.filter((l) => l !== "none");
    const allSel = actualSelected.length === b.levels.length && b.levels.length > 0;
    setLevels(b.key, allSel ? noneEntry : [...b.levels, ...noneEntry]);
  }
  function levelRow(b: BadgeType) {
    const cur = selected[b.key] ?? [];
    const actualSelected = cur.filter((l) => l !== "none");
    const allSel = actualSelected.length === b.levels.length && b.levels.length > 0;
    const noneSelected = cur.includes("none");
    return (
      <div
        key={b.key}
        className="flex flex-col gap-1.5 border-b pb-2.5 last:border-b-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between sm:gap-3"
      >
        <span className="text-sm">{b.name}</span>
        <div className="flex flex-wrap gap-1">
          <LevelChip active={allSel} onClick={() => toggleAllLevels(b)}>
            All
          </LevelChip>
          <LevelChip active={noneSelected} onClick={() => toggleLevel(b, "none")}>
            None
          </LevelChip>
          {b.levels.map((lvl) => (
            <LevelChip key={lvl} active={cur.includes(lvl)} level={lvl} onClick={() => toggleLevel(b, lvl)}>
              {levelLabel(lvl)}
            </LevelChip>
          ))}
        </div>
      </div>
    );
  }
  function selectEverything() {
    const next: LevelSelection = {};
    badgeTypes.forEach((b) => {
      next[b.key] = [...b.levels];
    });
    onChange(next);
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-2">
        <p className="text-sm font-semibold">Quick checks</p>
        <div className="flex flex-wrap gap-2">
          {presets.map((p) => (
            <Button key={p.label} type="button" variant="outline" size="sm" onClick={() => preset(p.types)}>
              {p.label}
            </Button>
          ))}
          <Button
            type="button"
            variant={includeMissingAttachments ? "secondary" : "outline"}
            size="sm"
            aria-pressed={includeMissingAttachments}
            onClick={() => onToggleMissingAttachments(!includeMissingAttachments)}
          >
            Missing attachments
          </Button>
          <Private>
            <Button
              type="button"
              variant={includeMedical && includeDietary ? "secondary" : "outline"}
              size="sm"
              aria-pressed={includeMedical && includeDietary}
              onClick={() => {
                const on = !(includeMedical && includeDietary);
                onToggleMedical(on);
                onToggleDietary(on);
              }}
            >
              Medical &amp; dietary
            </Button>
          </Private>
        </div>
      </div>

      <div className="flex flex-col gap-1.5 border-t pt-3">
        <Label htmlFor="audit-find" className="sr-only">
          Find a check
        </Label>
        <Input
          id="audit-find"
          type="search"
          placeholder="Find a check, e.g. radio, swimming…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      <div className="flex items-center justify-between">
        <p className="text-sm font-semibold">Qualifications</p>
        {badgeTypes.length > 0 && (
          <button
            type="button"
            className="text-muted-foreground hover:text-foreground text-xs"
            onClick={anySelected ? () => onChange({}) : selectEverything}
          >
            {anySelected ? "Clear all" : "Select all"}
          </button>
        )}
      </div>

      {leveled.length > 0 && <div className="flex flex-col gap-2.5">{leveled.map(levelRow)}</div>}
      {!showAll && hidden > 0 && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="self-start"
          onClick={() => setShowAll(true)}
        >
          Show every check ({hidden} more)
        </Button>
      )}
      {showAll && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="self-start"
          onClick={() => setShowAll(false)}
        >
          Show fewer
        </Button>
      )}

      {whts.length > 0 && (
        <>
          <p className="border-t pt-3 text-sm font-semibold">Weapon handling tests</p>
          {/* "None" here means never tested on that weapon. */}
          <div className="flex flex-col gap-2.5">{whts.map(levelRow)}</div>
        </>
      )}

      {boolean.length > 0 && <p className="border-t pt-3 text-sm font-semibold">Other</p>}
      <div className="flex flex-col gap-2.5">
        {boolean.map((b) => {
          const cur = selected[b.key] ?? [];
          const hasSelected = b.levels.some((l) => cur.includes(l));
          const noneSelected = cur.includes("none");
          return (
            <div
              key={b.key}
              className="flex flex-col gap-1.5 border-b pb-2.5 last:border-b-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between sm:gap-3"
            >
              <span className="text-sm">{b.name}</span>
              <div className="flex flex-wrap gap-4">
                <div className="flex items-center gap-2">
                  <Checkbox
                    id={`qual-${b.key}-has`}
                    checked={hasSelected}
                    onCheckedChange={(v) => {
                      // Preserve the "don't have" selection while toggling "has".
                      const withoutLevels = cur.filter((l) => !b.levels.includes(l));
                      setLevels(b.key, v ? [...withoutLevels, ...b.levels] : withoutLevels);
                    }}
                  />
                  <Label htmlFor={`qual-${b.key}-has`} className="cursor-pointer text-sm font-normal">
                    Has
                  </Label>
                </div>
                <div className="flex items-center gap-2">
                  <Checkbox
                    id={`qual-${b.key}-none`}
                    checked={noneSelected}
                    onCheckedChange={(v) => {
                      const withoutNone = cur.filter((l) => l !== "none");
                      setLevels(b.key, v ? [...withoutNone, "none"] : withoutNone);
                    }}
                  />
                  <Label htmlFor={`qual-${b.key}-none`} className="cursor-pointer text-sm font-normal">
                    Doesn&apos;t have
                  </Label>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <Private>
        <p className="border-t pt-3 text-sm font-semibold">Medical &amp; Dietary</p>
        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <Checkbox
              id="include-medical"
              checked={includeMedical}
              onCheckedChange={(v) => onToggleMedical(!!v)}
            />
            <Label htmlFor="include-medical" className="cursor-pointer text-sm font-normal">
              Include allergies / medical
            </Label>
          </div>
          <div className="flex items-center gap-2">
            <Checkbox
              id="include-dietary"
              checked={includeDietary}
              onCheckedChange={(v) => onToggleDietary(!!v)}
            />
            <Label htmlFor="include-dietary" className="cursor-pointer text-sm font-normal">
              Include dietary requirements
            </Label>
          </div>
        </div>
      </Private>
    </div>
  );
}

function AuditResultsTable({
  results,
  badgeTypes,
  selected,
  includeMedical,
  includeDietary,
  includeMissingAttachments,
  exportName,
}: {
  results: AuditResult[];
  badgeTypes: BadgeType[];
  selected: LevelSelection;
  includeMedical: boolean;
  includeDietary: boolean;
  includeMissingAttachments: boolean;
  exportName: string;
}) {
  const { data: session } = useSession();
  const [exporting, setExporting] = useState(false);
  const qualCols = badgeTypes.filter((b) => (selected[b.key] ?? []).length > 0);
  const hasQualCriteria = qualCols.length > 0;

  // Sort by a qualification column's award date. Click cycles desc → asc → off.
  const [sort, setSort] = useState<{ key: string; dir: "asc" | "desc" } | null>(null);
  function toggleSort(key: string) {
    setSort((s) => (s?.key !== key ? { key, dir: "desc" } : s.dir === "desc" ? { key, dir: "asc" } : null));
  }

  const rows = results.filter((r) => {
    if (
      hasQualCriteria &&
      !qualCols.some((b) => {
        const check = r.qualifications_check?.find((c) => c.qual_type === b.key);
        return matchedLevel(check, selected[b.key] ?? []) !== null;
      })
    ) {
      return false;
    }
    // Missing-attachments filter: only cadets who actually have some — never "None" rows.
    if (includeMissingAttachments && !r.missing_attachments?.length) return false;
    return true;
  });

  // A WHT sorts by when it runs out, which is what a retest list needs.
  const dateFor = (r: AuditResult) => {
    const check = r.qualifications_check?.find((c) => c.qual_type === sort?.key);
    return (check?.kind === "wht" ? check.date_expires : check?.date_achieved) ?? null;
  };
  const sortedRows = sort
    ? [...rows].sort((a, b) => {
        const da = dateFor(a);
        const db = dateFor(b);
        if (da === db) return 0;
        if (da === null) return 1; // undated rows always last
        if (db === null) return -1;
        return sort.dir === "asc" ? da.localeCompare(db) : db.localeCompare(da);
      })
    : rows;

  // Build the sheet from the same filtered, sorted rows and columns as the
  // table, so the export always matches what's on screen. The API only
  // formats it — the filters live here, not duplicated server-side.
  async function exportXlsx() {
    if (!session?.id_token) return;
    const headers = [
      "Surname",
      "First name",
      "CIN",
      "Rank",
      "Flight",
      "Classification",
      ...qualCols.flatMap((b) =>
        b.kind === "wht"
          ? [
              columnName(b),
              `${columnName(b)} passed`,
              `${columnName(b)} expires`,
              `${columnName(b)} awarded by`,
            ]
          : [b.name, `${b.name} awarded`]
      ),
      ...(includeMedical ? ["Allergies"] : []),
      ...(includeDietary ? ["Dietary"] : []),
      ...(includeMissingAttachments ? ["Missing attachments"] : []),
    ];
    const exportRows = sortedRows.map((r) => [
      r.last_name,
      r.first_name,
      r.cin,
      r.rank,
      r.flight,
      r.classification || "Junior Cadet",
      ...qualCols.flatMap((b) => {
        const check = r.qualifications_check?.find((c) => c.qual_type === b.key);
        const lvl = matchedLevel(check, selected[b.key] ?? []);
        if (b.kind === "wht") {
          if (lvl === "none") return ["Never tested", null, null, null];
          if (!lvl) return [null, null, null, null];
          return [
            levelLabel(lvl),
            check?.date_achieved ?? null,
            check?.date_expires ?? null,
            check?.awarded_by ?? null,
          ];
        }
        if (lvl === "none") return ["None", null];
        if (!lvl) return [null, null];
        return [check?.kind === "boolean" ? "Yes" : levelLabel(lvl), check?.date_achieved ?? null];
      }),
      ...(includeMedical
        ? [
            r.allergies?.length
              ? r.allergies
                  .map((a) => `${a.allergy_name}${a.auto_injector === "Yes" ? " (EpiPen)" : ""}`)
                  .join("; ")
              : "None",
          ]
        : []),
      ...(includeDietary ? [r.dietary?.length ? r.dietary.map((d) => d.name).join("; ") : "None"] : []),
      ...(includeMissingAttachments ? [r.missing_attachments?.join("; ") || "None"] : []),
    ]);
    setExporting(true);
    try {
      const res = await apiFetch(`${API_BASE}/cadets/audit/export`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${session.id_token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ filename: exportName, headers, rows: exportRows }),
      });
      if (!res.ok) throw new Error(res.statusText);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${exportName}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Export failed");
    } finally {
      setExporting(false);
    }
  }

  if (rows.length === 0) {
    return <p className="text-muted-foreground py-6 text-center text-sm">No results.</p>;
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <p className="text-muted-foreground text-sm">
          {rows.length} cadet{rows.length !== 1 ? "s" : ""}
        </p>
        <Button variant="outline" size="sm" onClick={exportXlsx} disabled={exporting}>
          <Download /> {exporting ? "Exporting…" : "Export to Excel"}
        </Button>
      </div>
      <div className="overflow-x-auto rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="min-w-40 pl-4">Cadet</TableHead>
              <TableHead className="min-w-28">Classification</TableHead>
              {qualCols.map((b) => {
                const active = sort?.key === b.key;
                return (
                  <TableHead key={b.key} className="min-w-24 text-center">
                    <button
                      type="button"
                      onClick={() => toggleSort(b.key)}
                      className="hover:text-foreground mx-auto inline-flex items-center gap-1"
                      title={
                        !active
                          ? `Sort by ${columnName(b)} ${b.kind === "wht" ? "expiry" : "date awarded"} (newest first)`
                          : sort!.dir === "desc"
                            ? `Sort by ${columnName(b)} ${b.kind === "wht" ? "expiry" : "date awarded"} (oldest first)`
                            : "Clear sorting"
                      }
                    >
                      {columnName(b)}
                      {active ? (
                        sort!.dir === "desc" ? (
                          <ArrowDown className="size-3" />
                        ) : (
                          <ArrowUp className="size-3" />
                        )
                      ) : (
                        <ArrowUpDown className="size-3 opacity-40" />
                      )}
                    </button>
                  </TableHead>
                );
              })}
              {includeMedical && <TableHead className="min-w-40">Allergies</TableHead>}
              {includeDietary && <TableHead className="min-w-40">Dietary</TableHead>}
              {includeMissingAttachments && <TableHead className="min-w-40">Missing attachments</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {sortedRows.map((r) => (
              <TableRow key={r.cin}>
                <TableCell className="pl-4">
                  <p className="font-medium">
                    {r.last_name}, {r.first_name}
                  </p>
                  <p className="text-muted-foreground text-xs">CIN {r.cin}</p>
                </TableCell>
                <TableCell>
                  <Badge variant="outline" className={classificationBadgeClass(r.classification)}>
                    {r.classification || "Junior Cadet"}
                  </Badge>
                </TableCell>
                {qualCols.map((b) => {
                  const check = r.qualifications_check?.find((c) => c.qual_type === b.key);
                  const lvl = matchedLevel(check, selected[b.key] ?? []);
                  return (
                    <TableCell key={b.key} className="text-center">
                      {lvl === "none" ? (
                        <span className="text-muted-foreground text-xs">
                          {b.kind === "wht" ? "Never tested" : "None"}
                        </span>
                      ) : lvl && check?.kind === "wht" ? (
                        <div
                          className="flex flex-col items-center gap-0.5"
                          title={[
                            check.date_achieved && `Passed ${fmtDate(check.date_achieved)}`,
                            check.awarded_by && `by ${check.awarded_by}`,
                          ]
                            .filter(Boolean)
                            .join(" ")}
                        >
                          <Badge variant="outline" {...levelPill(lvl)}>
                            {levelLabel(lvl)}
                          </Badge>
                          <span className="text-muted-foreground text-xs">
                            {check.date_expires
                              ? `${lvl === "current" ? "until" : "expired"} ${fmtDate(check.date_expires)}`
                              : "no expiry date"}
                          </span>
                        </div>
                      ) : lvl ? (
                        <div className="flex flex-col items-center gap-0.5">
                          <Badge variant="outline" {...levelPill(lvl)}>
                            {check?.kind === "boolean" ? "Yes" : levelLabel(lvl)}
                          </Badge>
                          {check?.date_achieved && (
                            <span className="text-muted-foreground text-xs">
                              {fmtDate(check.date_achieved)}
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="text-muted-foreground text-xs">—</span>
                      )}
                    </TableCell>
                  );
                })}
                {includeMedical && (
                  <TableCell>
                    {r.allergies && r.allergies.length > 0 ? (
                      <div className="flex flex-wrap gap-1">
                        {r.allergies.map((a, i) => (
                          <Badge key={i} variant="destructive" className="text-xs">
                            {a.allergy_name}
                            {a.auto_injector === "Yes" ? " (EpiPen)" : ""}
                          </Badge>
                        ))}
                      </div>
                    ) : (
                      <span className="text-muted-foreground text-xs">None</span>
                    )}
                  </TableCell>
                )}
                {includeDietary && (
                  <TableCell>
                    {r.dietary && r.dietary.length > 0 ? (
                      <div className="flex flex-wrap gap-1">
                        {r.dietary.map((d, i) => (
                          <Badge key={i} variant="secondary" className="text-xs">
                            {d.name}
                          </Badge>
                        ))}
                      </div>
                    ) : (
                      <span className="text-muted-foreground text-xs">None</span>
                    )}
                  </TableCell>
                )}
                {includeMissingAttachments && (
                  <TableCell>
                    {r.missing_attachments && r.missing_attachments.length > 0 ? (
                      <div className="flex flex-wrap gap-1">
                        {r.missing_attachments.map((q, i) => (
                          <Badge key={i} variant="destructive" className="text-xs">
                            {q}
                          </Badge>
                        ))}
                      </div>
                    ) : (
                      <span className="text-muted-foreground text-xs">None</span>
                    )}
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

function CadetCheckTab() {
  const { data: session } = useSession();
  const { data: allCadets = [], isLoading: loadingCadets } = useApiQuery<Cadet[]>(["cadets"], "/cadets");
  const { data: badgeTypes = [] } = useApiQuery<BadgeType[]>(
    ["audit-badge-types"],
    "/cadets/audit/badge-types"
  );

  const [selectedCins, setSelectedCins] = useState<Set<number>>(new Set());
  const [quals, setQuals] = useState<LevelSelection>({});
  const [wantMedical, setIncludeMedical] = useState(false);
  const [wantDietary, setIncludeDietary] = useState(false);
  // Medical and dietary are personal data: while it's hidden they're neither
  // asked for nor shown, whatever was ticked before.
  const [personalHidden] = usePersonalDataHidden();
  const includeMedical = wantMedical && !personalHidden;
  const includeDietary = wantDietary && !personalHidden;
  const [includeMissingAttachments, setIncludeMissingAttachments] = useState(false);
  const [results, setResults] = useState<AuditResult[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function runCheck() {
    if (!session?.id_token) return;
    if (Object.keys(quals).length === 0 && !includeMedical && !includeDietary && !includeMissingAttachments)
      return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch(`${API_BASE}/cadets/audit/check`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${session.id_token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          cadet_cins: [...selectedCins],
          qualifications: Object.keys(quals),
          include_medical: includeMedical,
          include_dietary: includeDietary,
          include_missing_attachments: includeMissingAttachments,
        }),
      });
      setResults(await res.json());
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Unknown error");
    } finally {
      setLoading(false);
    }
  }

  const canRun =
    selectedCins.size > 0 &&
    (Object.keys(quals).length > 0 || includeMedical || includeDietary || includeMissingAttachments);

  // Auto-run whenever the cadet selection or criteria change — debounced so
  // ticking several boxes fires one request, not one per tick.
  useEffect(() => {
    if (!canRun) {
      setResults(null);
      return;
    }
    const t = setTimeout(runCheck, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedCins, quals, includeMedical, includeDietary, includeMissingAttachments]);

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <CadetMultiPicker
          cadets={allCadets}
          loading={loadingCadets}
          selected={selectedCins}
          onChange={setSelectedCins}
        />

        <Card className="py-0">
          <CardHeader className="px-4 py-3">
            <CardTitle className="text-sm">Criteria to check</CardTitle>
          </CardHeader>
          <CardContent className="border-t px-4 py-3">
            <CriteriaSelector
              badgeTypes={badgeTypes}
              selected={quals}
              onChange={setQuals}
              includeMedical={includeMedical}
              onToggleMedical={setIncludeMedical}
              includeDietary={includeDietary}
              onToggleDietary={setIncludeDietary}
              includeMissingAttachments={includeMissingAttachments}
              onToggleMissingAttachments={setIncludeMissingAttachments}
            />
          </CardContent>
        </Card>
      </div>

      {loading && <p className="text-muted-foreground text-sm">Checking…</p>}

      <ErrorAlert message={error} title="Check failed" />

      {results !== null && (
        <AuditResultsTable
          results={results}
          badgeTypes={badgeTypes}
          selected={quals}
          includeMedical={includeMedical}
          includeDietary={includeDietary}
          includeMissingAttachments={includeMissingAttachments}
          exportName={`Audit - Cadet check - ${todayStamp()}`}
        />
      )}
    </div>
  );
}

function EventCheckTab() {
  const { data: session } = useSession();
  const { data: events = [], isLoading: loadingEvents } = useApiQuery<EventEntry[]>(
    ["cadet-events"],
    "/cadet-events"
  );
  const { data: badgeTypes = [] } = useApiQuery<BadgeType[]>(
    ["audit-badge-types"],
    "/cadets/audit/badge-types"
  );

  const [selectedEventId, setSelectedEventId] = useState("");
  const [selectedSubAppId, setSelectedSubAppId] = useState("all");
  const [quals, setQuals] = useState<LevelSelection>({});
  const [wantMedical, setIncludeMedical] = useState(false);
  const [wantDietary, setIncludeDietary] = useState(false);
  // Medical and dietary are personal data: while it's hidden they're neither
  // asked for nor shown, whatever was ticked before.
  const [personalHidden] = usePersonalDataHidden();
  const includeMedical = wantMedical && !personalHidden;
  const includeDietary = wantDietary && !personalHidden;
  const [includeMissingAttachments, setIncludeMissingAttachments] = useState(false);
  const [results, setResults] = useState<AuditResult[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedEvent = events.find((e) => String(e.id) === selectedEventId);
  const subApps = selectedEvent?.sub_apps ?? [];

  function handleEventChange(val: string) {
    setSelectedEventId(val);
    setSelectedSubAppId("all");
    setResults(null);
  }

  const effectiveEventId =
    selectedSubAppId !== "all"
      ? parseInt(selectedSubAppId)
      : selectedEventId
        ? parseInt(selectedEventId)
        : null;

  async function runCheck() {
    if (!session?.id_token || effectiveEventId === null) return;
    if (Object.keys(quals).length === 0 && !includeMedical && !includeDietary && !includeMissingAttachments)
      return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch(`${API_BASE}/cadets/audit/event-check`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${session.id_token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          event_id: effectiveEventId,
          qualifications: Object.keys(quals),
          include_medical: includeMedical,
          include_dietary: includeDietary,
          include_missing_attachments: includeMissingAttachments,
        }),
      });
      setResults(await res.json());
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Unknown error");
    } finally {
      setLoading(false);
    }
  }

  const canRun =
    effectiveEventId !== null &&
    (Object.keys(quals).length > 0 || includeMedical || includeDietary || includeMissingAttachments);

  // Auto-run whenever the event/sub-app or criteria change (debounced).
  useEffect(() => {
    if (!canRun) {
      setResults(null);
      return;
    }
    const t = setTimeout(runCheck, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectiveEventId, quals, includeMedical, includeDietary, includeMissingAttachments]);

  const selectedSubApp = subApps.find((s) => String(s.id) === selectedSubAppId);
  const shownCadets =
    selectedSubAppId === "all" ? (selectedEvent?.cadets ?? []) : (selectedSubApp?.cadets ?? []);

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Card className="py-0">
          <CardHeader className="px-4 py-3">
            <CardTitle className="text-sm">Select event</CardTitle>
          </CardHeader>
          <CardContent className="border-t px-4 py-3">
            <div className="flex flex-col gap-3">
              <div className="flex flex-col gap-1.5">
                <Label className="text-sm">Event</Label>
                <SearchableSelect
                  aria-label="Event"
                  value={selectedEventId}
                  onValueChange={handleEventChange}
                  disabled={loadingEvents}
                  placeholder="Select an event…"
                  options={events.map((e) => ({ value: String(e.id), label: e.title }))}
                />
              </div>

              {subApps.length > 0 && (
                <div className="flex flex-col gap-1.5">
                  <Label className="text-sm">
                    Sub-application <span className="text-muted-foreground">(optional)</span>
                  </Label>
                  <Select value={selectedSubAppId} onValueChange={setSelectedSubAppId}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All cadets on event</SelectItem>
                      {subApps.map((s) => (
                        <SelectItem key={s.id} value={String(s.id)}>
                          {s.title}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              {selectedEvent && (
                <p className="text-muted-foreground text-xs">
                  {selectedSubAppId === "all"
                    ? `${selectedEvent.cadet_count} cadet${
                        selectedEvent.cadet_count !== 1 ? "s" : ""
                      } on this event`
                    : `${selectedSubApp?.cadet_count ?? 0} cadet${
                        (selectedSubApp?.cadet_count ?? 0) !== 1 ? "s" : ""
                      } on sub-app`}
                </p>
              )}

              {selectedEvent && shownCadets.length > 0 && (
                <div className="max-h-56 overflow-y-auto rounded-md border">
                  <div className="divide-y">
                    {shownCadets.map((c) => (
                      <div key={c.cin} className="flex items-center gap-3 px-3 py-2 text-sm">
                        <span className="font-medium">
                          {c.last_name}, {c.first_name}
                        </span>
                        <span className="text-muted-foreground ml-auto text-xs">{c.cin}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </CardContent>
        </Card>

        <Card className="py-0">
          <CardHeader className="px-4 py-3">
            <CardTitle className="text-sm">Criteria to check</CardTitle>
          </CardHeader>
          <CardContent className="border-t px-4 py-3">
            <CriteriaSelector
              badgeTypes={badgeTypes}
              selected={quals}
              onChange={setQuals}
              includeMedical={includeMedical}
              onToggleMedical={setIncludeMedical}
              includeDietary={includeDietary}
              onToggleDietary={setIncludeDietary}
              includeMissingAttachments={includeMissingAttachments}
              onToggleMissingAttachments={setIncludeMissingAttachments}
            />
          </CardContent>
        </Card>
      </div>

      {loading && <p className="text-muted-foreground text-sm">Checking…</p>}

      <ErrorAlert message={error} title="Event check failed" />

      {results !== null && (
        <AuditResultsTable
          results={results}
          badgeTypes={badgeTypes}
          selected={quals}
          includeMedical={includeMedical}
          includeDietary={includeDietary}
          includeMissingAttachments={includeMissingAttachments}
          exportName={`Audit - ${selectedSubApp?.title ?? selectedEvent?.title ?? "Event"} - ${todayStamp()}`}
        />
      )}
    </div>
  );
}

export default function AuditPage() {
  const [personalHidden] = usePersonalDataHidden();
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 pb-16">
      <PageHeader
        title="Audit"
        description={
          personalHidden
            ? "Check cadet qualifications"
            : "Check cadets' qualifications, medical details and dietary needs"
        }
      />
      <Tabs defaultValue="cadet-check">
        <TabsList>
          <TabsTrigger value="cadet-check">Cadet Check</TabsTrigger>
          <TabsTrigger value="event-check">Event Audit</TabsTrigger>
        </TabsList>
        <TabsContent value="cadet-check" className="mt-4">
          <CadetCheckTab />
        </TabsContent>
        <TabsContent value="event-check" className="mt-4">
          <EventCheckTab />
        </TabsContent>
      </Tabs>
    </div>
  );
}
