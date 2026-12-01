"use client";

import { type DrillDown } from "@/components/stats/charts";
import { CsvButton } from "@/components/stats/csv-button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@317/ui-common/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatMonth } from "@/lib/format";
import type { Funnel, RetentionRow } from "@/lib/stats";

/**
 * How cadets move through the squadron: the classification funnel and intake
 * retention. Both lean on the weekly per-cadet history, so they start thin and
 * fill in week by week; each says so rather than showing an empty chart.
 */

function weeks(days: number | null): string {
  if (days === null) return "—";
  const w = Math.round(days / 7);
  return w < 1 ? "under a week" : w === 1 ? "1 week" : `${w} weeks`;
}

const short = (name: string) => name.replace(" Cadet", "");

export function ClassificationFunnel({
  funnel,
  flight,
  onDrill,
}: {
  funnel: Funnel | undefined;
  flight: string | null;
  onDrill?: DrillDown;
}) {
  const steps = funnel?.steps ?? [];
  const top = steps[0]?.reached ?? 0;
  // The API's `reached` is cumulative (everyone at or above a step); each
  // cadet is shown once, at their highest classification, so subtract the next.
  const at = (i: number) => (steps[i]?.reached ?? 0) - (steps[i + 1]?.reached ?? 0);
  const anyTimed = steps.some((s) => s.median_days_from_previous !== null);
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Classification funnel</CardTitle>
        <CardDescription>
          Bars: cadets on strength at their current classification. Under each: how many of those who reached
          the step before have since moved up to this one (recent joiners haven&apos;t had time yet), and the
          median time it took them
        </CardDescription>
        <CardAction>
          <CsvButton
            filename="classification-funnel.csv"
            label="Download the funnel as CSV"
            rows={() =>
              steps.map((s, i) => ({
                step: s.name,
                "at this level": at(i),
                "reached (this step or higher)": s.reached,
                "% of previous": s.pct_of_previous,
                "median days from previous": s.median_days_from_previous,
                "cadets timed": s.timed_cadets,
              }))
            }
          />
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-2">
        {top === 0 ? (
          <p className="text-muted-foreground text-sm">No cadets to show.</p>
        ) : (
          <ol className="flex flex-col gap-2">
            {steps.map((s, i) => (
              <li key={s.name} className="grid grid-cols-[8rem_minmax(0,1fr)] items-center gap-3 text-sm">
                <span className="truncate">{short(s.name)}</span>
                <div className="flex min-w-0 flex-col gap-0.5">
                  <button
                    type="button"
                    disabled={!onDrill || at(i) === 0}
                    className="group flex items-center gap-2 text-left disabled:cursor-default"
                    aria-label={`${s.name}: ${at(i)} at this level — show these cadets`}
                    onClick={() =>
                      onDrill?.(
                        { classification: s.name, ...(flight ? { flight } : {}) },
                        `Highest classification ${s.name}`
                      )
                    }
                  >
                    <span className="bg-muted h-4 flex-1 overflow-hidden rounded">
                      <span
                        className="bg-chart-1 group-enabled:group-hover:bg-chart-1/80 block h-full rounded"
                        style={{ width: `${(at(i) / top) * 100}%` }}
                      />
                    </span>
                    <span className="w-8 text-right text-xs font-medium tabular-nums">{at(i)}</span>
                  </button>
                  {i > 0 && (
                    <span className="text-muted-foreground text-xs">
                      {s.pct_of_previous === null
                        ? "—"
                        : `${s.reached} of ${steps[i - 1].reached} who reached ${short(steps[i - 1].name)} have moved up to ${short(s.name)} (${s.pct_of_previous}%)`}
                      {s.median_days_from_previous !== null &&
                        ` · median ${weeks(s.median_days_from_previous)} to get there, from ${s.timed_cadets} cadets with dates`}
                    </span>
                  )}
                </div>
              </li>
            ))}
          </ol>
        )}
        {top > 0 && !anyTimed && (
          <p className="text-muted-foreground text-xs">
            Time between steps appears once the weekly history has seen cadets move up.
          </p>
        )}
      </CardContent>
    </Card>
  );
}

function pct(n: number | null, of: number): string {
  if (n === null) return "—";
  return of > 0 ? `${n} (${Math.round((n / of) * 100)}%)` : String(n);
}

export function IntakeRetention({ rows }: { rows: RetentionRow[] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Intake retention</CardTitle>
        <CardDescription>
          Cadets by intake, and how many were still coming 3, 6 and 12 months later. Leavers are only known
          since per-cadet tracking began, so earlier intakes are left out
        </CardDescription>
        <CardAction>
          <CsvButton
            filename="intake-retention.csv"
            label="Download retention as CSV"
            rows={() =>
              rows.map((r) => ({
                intake: r.label,
                joined: r.joined,
                "after 3 months": r["3m"],
                "after 6 months": r["6m"],
                "after 12 months": r["12m"],
                "still on strength": r.still_on_strength,
              }))
            }
          />
        </CardAction>
      </CardHeader>
      <CardContent>
        {rows.length === 0 ? (
          <p className="text-muted-foreground text-sm">
            No intakes yet. Each cadet is recorded weekly, so new joiners show up here from their first week,
            and the 3, 6 and 12 month columns fill in as they pass.
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Intake</TableHead>
                <TableHead className="text-right">Joined</TableHead>
                <TableHead className="text-right">3 months</TableHead>
                <TableHead className="text-right">6 months</TableHead>
                <TableHead className="text-right">12 months</TableHead>
                <TableHead className="text-right">Still here</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.intake}>
                  <TableCell>
                    {r.label} <span className="text-muted-foreground">({formatMonth(r.intake)})</span>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{r.joined}</TableCell>
                  <TableCell className="text-right tabular-nums">{pct(r["3m"], r.joined)}</TableCell>
                  <TableCell className="text-right tabular-nums">{pct(r["6m"], r.joined)}</TableCell>
                  <TableCell className="text-right tabular-nums">{pct(r["12m"], r.joined)}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {pct(r.still_on_strength, r.joined)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}
