"use client";

import { useMemo, useState } from "react";
import { useSession } from "next-auth/react";
import { useQueryClient } from "@tanstack/react-query";
import { Search, Users } from "lucide-react";
import { toast } from "sonner";

import { EmptyState } from "@317/ui-common/components/empty-state";
import { ErrorAlert } from "@317/ui-common/components/error-alert";
import { FlightFilter, type FlightChoice } from "@/components/flight-filter";
import { ListSkeleton } from "@/components/list-skeleton";
import { ExamBox, LessonCell } from "@/components/classifications/lesson-cell";
import { RecordLessonDialog } from "@/components/classifications/record-dialog";
import { Badge } from "@317/ui-common/components/ui/badge";
import { Card } from "@317/ui-common/components/ui/card";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@317/ui-common/components/ui/input-group";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { flightBadgeClass, flightsIn } from "@/lib/cadet-format";
import {
  CLASSIFICATION_CATEGORIES,
  EXAM_LABELS,
  markLessons,
  progressOf,
  stillToDo,
  THEORY_KEYS,
  type CadetProgress,
  type ExamState,
  type TheorySubject,
} from "@/lib/theory";
import { useApiQuery } from "@/lib/use-api-query";
import { cn } from "@317/ui-common/lib/utils";

const LEGEND: ExamState[] = ["none", "ready", "enrolled", "failed", "passed"];

function Legend() {
  return (
    <div className="text-muted-foreground flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
      <span className="flex items-center gap-1.5">
        <span className="border-primary bg-primary size-3.5 rounded-sm border" />
        Lesson had
      </span>
      {LEGEND.map((state) => (
        <span key={state} className="flex items-center gap-1.5">
          <ExamBox state={state} />
          {EXAM_LABELS[state].replace(/^Exam /, "").replace(/^./, (c) => c.toUpperCase())}
        </span>
      ))}
    </div>
  );
}

/**
 * The classification board, as drawn on the training whiteboard: each cadet
 * under the classification they're working towards, with a box per lesson of
 * each subject and an exam box the Volunteer Portal sync fills in (assigned,
 * failed and due a resit, passed). Tapping a subject ticks lessons off.
 */
export function ClassificationBoard() {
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
  const sections = CLASSIFICATION_CATEGORIES.map((category) => {
    const columns = subjects.filter((s) => s.category === category && !s.custom);
    return { category, columns, rows: shown.filter((c) => stillToDo(c, columns)) };
  }).filter((s) => s.columns.length > 0);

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
        <div className="sm:ml-auto">
          <RecordLessonDialog subjects={subjects} roster={roster} />
        </div>
      </div>
      <Legend />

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
                {needle || flight ? "Nobody here matches." : `Nobody's working towards ${category} just now.`}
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
                                boxes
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
