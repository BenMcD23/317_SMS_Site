import { type BadgeBreakdown, type BadgeHistoryPoint, withLivePoint } from "@/lib/badge-history";
import { flightIndex, sortFlights } from "@/lib/cadet-format";
import { formatDate, todayLocal } from "@/lib/format";

/**
 * Shapes and helpers for the squadron stats views (the /stats page and the
 * dashboard's summary). The API's /stats/current and every snapshot share one
 * shape, so the same selectors work on live numbers and on history.
 */

/** A badge breakdown that also carries the same counts without juniors. */
export interface Cohort extends BadgeBreakdown {
  // Optional: snapshots from before the breakdown existed don't carry it.
  non_junior?: BadgeBreakdown;
}

export interface SquadronStats extends Cohort {
  by_flight: Record<string, number>;
  by_age: Record<string, number>;
  by_rank: Record<string, number>;
  by_classification: Record<string, number>;
  // Optional: only in snapshots taken since the per-flight breakdown existed.
  flights?: Record<string, Cohort>;
}

export interface StatsPoint {
  date: string;
  data: SquadronStats;
}

/** A badge gained recently, from /stats/awards. */
export interface Award {
  cin: number;
  name: string;
  flight: string;
  junior: boolean;
  badge: string;
  level: string;
  date: string;
}

/** A qualification lapsing in the next three months, from /stats/expiring. */
export interface ExpiringQual {
  cin: number;
  name: string;
  flight: string;
  junior: boolean;
  qual_type: string;
  date_expires: string;
  days_left: number;
}

export const BADGE_LABELS: Record<string, string> = {
  duke_of_edinburgh: "Duke of Edinburgh",
  first_aid: "First Aid",
  leadership: "Leadership",
  cyber: "Cyber",
  radio: "Radio",
  road_marching: "Road Marching",
  space: "Space",
  music: "Music",
  flying_badge: "Flying Badge",
  fieldcraft: "Fieldcraft",
  shooting: "Shooting",
  swimming_proficiency: "Swimming",
};

// Badges the API reports in awards and targets (its `BadgeType` keys in
// core/qualifications.py) that the cohort breakdown above doesn't chart.
// Kept apart so the glance and trend charts don't sprout empty rows.
const OTHER_BADGE_LABELS: Record<string, string> = {
  atp_ground_school: "ATP Ground School",
  flying: "Flying Badge",
  swimming: "Swimming",
  presentation_skills: "Presentation Skills",
  moi: "MOI",
  climatic_injuries: "Climatic Injuries",
};

/**
 * The display name for a badge key. A key the site has never seen is
 * humanised ("new_thing" → "New thing") rather than shown raw — the awards
 * feed used to print "Blue atp_ground_school".
 */
export function badgeLabel(key: string): string {
  const known = BADGE_LABELS[key] ?? OTHER_BADGE_LABELS[key];
  if (known) return known;
  const words = key.replace(/_/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

// Badge level colours are domain colours (bronze/silver/gold), not theme colours.
const LEVEL_COLOURS: Record<string, string> = {
  None: "var(--muted-foreground)",
  Blue: "#3b82f6",
  Bronze: "#b45309",
  Silver: "#6b7280",
  Gold: "#ca8a04",
  Basic: "#6ee7b7",
  Intermediate: "#34d399",
  Advanced: "#059669",
  Nijmegen: "#7c3aed",
};

/** Lowest to highest, so stacks build upward from "not started". */
export const LEVEL_ORDER = [
  "None",
  "Blue",
  "Bronze",
  "Silver",
  "Gold",
  "Nijmegen",
  "Basic",
  "Intermediate",
  "Advanced",
];

export function levelColor(level: string): string {
  return LEVEL_COLOURS[level] ?? "#9ca3af";
}

/**
 * A badge-level pill (border, tint, text) in the level's own colour, for
 * lists that name a level rather than chart it. Built with color-mix from
 * the chart colours above so the pill and the stats charts agree, and the
 * text is mixed toward the page's foreground so it reads in either theme
 * (a fixed amber text vanished on the dark background). Takes the
 * lower-case keys the API sends ("bronze") as well as the chart's "Bronze".
 */
export function levelBadgeStyle(
  level: string
): { borderColor: string; backgroundColor: string; color: string } | undefined {
  const key = level.charAt(0).toUpperCase() + level.slice(1).toLowerCase();
  const colour = LEVEL_COLOURS[key];
  if (!colour || key === "None") return undefined;
  return {
    borderColor: `color-mix(in oklab, ${colour} 45%, transparent)`,
    backgroundColor: `color-mix(in oklab, ${colour} 12%, transparent)`,
    color: `color-mix(in oklab, ${colour} 70%, var(--foreground))`,
  };
}

// Flight colours: chart tokens in the order that best survives colour-vision
// checks in both themes (dataviz validator). The NCO flight keeps the primary
// hue; lettered flights take the others by letter, so A, B and C keep their
// colour whether or not the scraper has found a D. Past four lettered flights
// the hues repeat (the label still says which), and anything that isn't a
// flight is neutral, not another hue.
const NCO_COLOUR = "var(--chart-1)";
const LETTER_COLOURS = ["var(--chart-4)", "var(--chart-5)", "var(--chart-3)", "var(--chart-2)"];

/** True for the names flightColor gives a hue to: the NCO flight or a lettered one. */
export function isFlightName(flight: string): boolean {
  return flight === "NCO" || flightIndex(flight) >= 0;
}

export function flightColor(flight: string): string {
  if (flight === "NCO") return NCO_COLOUR;
  const i = flightIndex(flight);
  return i >= 0 ? LETTER_COLOURS[i % LETTER_COLOURS.length] : "var(--muted-foreground)";
}

/** "A Flight", "NCO", or "No flight" for cadets without one. */
export function flightLabel(flight: string): string {
  if (flight === "Unknown") return "No flight";
  return flight === "NCO" ? "NCO" : `${flight} Flight`;
}

/** The flights the data holds, in squadron order. */
export function orderedFlights(flights: Iterable<string>): string[] {
  return sortFlights(flights);
}

/** Preset look-back windows, shortest first: the toggles and the picker's list. */
export const QUICK_RANGES = [
  { id: "2w", short: "2W", label: "Last 2 weeks", days: 14 },
  { id: "1m", short: "1M", label: "Last month", days: 30 },
  { id: "3m", short: "3M", label: "Last 3 months", days: 91 },
  { id: "6m", short: "6M", label: "Last 6 months", days: 182 },
  { id: "1y", short: "1Y", label: "Last year", days: 365 },
  { id: "all", short: "All", label: "All time", days: null },
] as const;

export type QuickRangeId = (typeof QUICK_RANGES)[number]["id"];
export const DEFAULT_RANGE: QuickRangeId = "6m";

/** A preset ending today, or a custom pair of days (both inclusive, YYYY-MM-DD). */
export type TimeRange = { kind: "quick"; id: QuickRangeId } | { kind: "absolute"; from: string; to: string };

/** True for a real calendar day written YYYY-MM-DD ("2026-02-30" is not). */
export function isIsoDay(value: string | null | undefined): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d;
}

/**
 * The range a URL asks for: ?from=&to= when both are valid days in order,
 * else ?range=, else the default. A hand-edited or half-typed URL falls back
 * rather than breaking the page.
 */
export function parseTimeRange(params: { get(key: string): string | null }): TimeRange {
  const from = params.get("from");
  const to = params.get("to");
  if (isIsoDay(from) && isIsoDay(to) && from <= to) return { kind: "absolute", from, to };
  const id = QUICK_RANGES.find((r) => r.id === params.get("range"))?.id ?? DEFAULT_RANGE;
  return { kind: "quick", id };
}

function quick(id: QuickRangeId) {
  return QUICK_RANGES.find((r) => r.id === id)!;
}

/**
 * The API query for a range. `unbounded` is what "All time" sends where the
 * endpoint has its own default for no window (the awards feed means 30 days).
 */
export function rangeQuery(range: TimeRange, unbounded = ""): string {
  if (range.kind === "absolute") return `start=${range.from}&end=${range.to}`;
  const days = quick(range.id).days;
  return days === null ? unbounded : `days=${days}`;
}

/** "Last 6 months", "All time" or "5 Jan 2026 – 3 Mar 2026": the picker's button. */
export function rangeLabel(range: TimeRange): string {
  if (range.kind === "quick") return quick(range.id).label;
  return range.from === range.to
    ? formatDate(range.from)
    : `${formatDate(range.from)} – ${formatDate(range.to)}`;
}

/** The range as it reads in a sentence: "in the last month", "between 5 Jan 2026 and 3 Mar 2026". */
export function rangePhrase(range: TimeRange): string {
  if (range.kind === "absolute") {
    return range.from === range.to
      ? `on ${formatDate(range.from)}`
      : `between ${formatDate(range.from)} and ${formatDate(range.to)}`;
  }
  return range.id === "all" ? "in all recorded history" : `in the ${quick(range.id).label.toLowerCase()}`;
}

/** Whether today's live numbers belong at the end of this range's trend. */
export function rangeIncludesToday(range: TimeRange, now: Date = new Date()): boolean {
  return range.kind === "quick" || range.to >= todayLocal(now);
}

const DAY_MS = 86_400_000;

/** YYYY-MM-DD plus `days`, in local calendar days (DST can't skip a day). */
export function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  return todayLocal(new Date(y, m - 1, d + days));
}

function dayDiff(from: string, to: string): number {
  const [a, b] = [from, to].map((iso) => {
    const [y, m, d] = iso.split("-").map(Number);
    return Date.UTC(y, m - 1, d);
  });
  return Math.round((b - a) / DAY_MS);
}

/** The days a range covers, as from/to. Null for "All time", which has no start. */
export function rangeBounds(range: TimeRange, now: Date = new Date()): { from: string; to: string } | null {
  if (range.kind === "absolute") return { from: range.from, to: range.to };
  const days = QUICK_RANGES.find((r) => r.id === range.id)!.days;
  if (days === null) return null;
  const to = todayLocal(now);
  return { from: addDays(to, -days), to };
}

/**
 * The same-length range just before (-1) or after (+1) this one, Grafana's
 * arrows. Forward stops at today rather than running into the future. Null
 * when there's nowhere to go: "All time", or already ending today.
 */
export function shiftRange(range: TimeRange, direction: -1 | 1, now: Date = new Date()): TimeRange | null {
  const b = rangeBounds(range, now);
  if (!b) return null;
  const today = todayLocal(now);
  if (direction === 1 && b.to >= today) return null;
  const span = dayDiff(b.from, b.to) + 1;
  let from = addDays(b.from, direction * span);
  let to = addDays(b.to, direction * span);
  if (to > today) {
    from = addDays(today, -(span - 1));
    to = today;
  }
  return { kind: "absolute", from, to };
}

/** Twice as long, centred on the same middle, never past today. Null for "All time". */
export function zoomOutRange(range: TimeRange, now: Date = new Date()): TimeRange | null {
  const b = rangeBounds(range, now);
  if (!b) return null;
  const today = todayLocal(now);
  const span = dayDiff(b.from, b.to) + 1;
  let from = addDays(b.from, -Math.ceil(span / 2));
  let to = addDays(b.to, Math.floor(span / 2));
  if (to > today) {
    from = addDays(from, -dayDiff(today, to));
    to = today;
  }
  return { kind: "absolute", from, to };
}

/** A drag across a chart, in whichever direction, as a range. Null for a click. */
export function dragRange(a: string, b: string): TimeRange | null {
  const [from, to] = [a.slice(0, 10), b.slice(0, 10)].sort();
  return from === to ? null : { kind: "absolute", from, to };
}

/**
 * The badge breakdown for one flight (or the whole squadron) and cohort.
 * Undefined when that slice isn't in this data — an old snapshot without the
 * flight or non-junior breakdown — so a trend skips it rather than plotting zeros.
 */
export function cohortOf(
  stats: SquadronStats | null | undefined,
  flight: string | null,
  excludeJuniors: boolean
): BadgeBreakdown | undefined {
  const base = flight ? stats?.flights?.[flight] : stats;
  return (excludeJuniors ? base?.non_junior : base) ?? undefined;
}

/** Snapshots for the chosen slice, ending with today's live numbers. */
export function badgeHistoryFor(
  history: StatsPoint[],
  live: SquadronStats | null | undefined,
  flight: string | null,
  excludeJuniors: boolean,
  now: Date = new Date()
): BadgeHistoryPoint[] {
  const points = history.flatMap((h) => {
    const data = cohortOf(h.data, flight, excludeJuniors);
    return data ? [{ date: h.date, data }] : [];
  });
  return withLivePoint(points, cohortOf(live, flight, excludeJuniors), now);
}

/** Cadets holding a badge at any level. Summed from the held levels rather
 *  than total minus "None", so a badge missing from an older snapshot reads as
 *  nobody holding it, not everybody. */
export function heldCount(levels: Record<string, number>): number {
  return Object.entries(levels).reduce((sum, [l, n]) => (l === "None" ? sum : sum + n), 0);
}

/**
 * Change per level between the first and last points of a trend, leaving out
 * levels that didn't move. Empty with fewer than two points — there's nothing
 * to compare against yet.
 */
export function levelDeltas(history: BadgeHistoryPoint[], badgeKey: string): Record<string, number> {
  if (history.length < 2) return {};
  const first = history[0].data.badges[badgeKey] ?? {};
  const last = history[history.length - 1].data.badges[badgeKey] ?? {};
  const out: Record<string, number> = {};
  for (const level of new Set([...Object.keys(first), ...Object.keys(last)])) {
    if (level === "None") continue;
    const d = (last[level] ?? 0) - (first[level] ?? 0);
    if (d !== 0) out[level] = d;
  }
  return out;
}

/** Change in how many cadets hold the badge at all over the trend. */
export function heldDelta(history: BadgeHistoryPoint[], badgeKey: string): number {
  if (history.length < 2) return 0;
  const held = (p: BadgeHistoryPoint) => heldCount(p.data.badges[badgeKey] ?? {});
  return held(history[history.length - 1]) - held(history[0]);
}

export const BADGE_SORTS = [
  { id: "catalogue", label: "Default order" },
  { id: "most", label: "Most held" },
  { id: "least", label: "Least held" },
  { id: "improved", label: "Most improved" },
] as const;

export type BadgeSort = (typeof BADGE_SORTS)[number]["id"];

/** Badge keys in the chosen order. Ties keep the catalogue order so cards don't shuffle. */
export function sortBadges(sort: BadgeSort, cohort: BadgeBreakdown, history: BadgeHistoryPoint[]): string[] {
  const keys = Object.keys(BADGE_LABELS);
  const share = (k: string) =>
    cohort.total_cadets > 0 ? heldCount(cohort.badges[k] ?? {}) / cohort.total_cadets : 0;
  const score: Record<BadgeSort, (k: string) => number> = {
    catalogue: () => 0,
    most: (k) => -share(k),
    least: (k) => share(k),
    improved: (k) => -heldDelta(history, k),
  };
  return keys
    .map((k, i) => ({ k, i, s: score[sort](k) }))
    .sort((a, b) => a.s - b.s || a.i - b.i)
    .map(({ k }) => k);
}

/** Key under which levelShares keeps a level's cadet count beside its share. */
export const countKey = (level: string) => `n:${level}`;

/**
 * One row per point for a 100%-stacked chart: each level's share of the cohort
 * in percent. Shares rather than counts so cadets joining or leaving don't read
 * as badges being gained or lost. The counts ride along under `countKey` for
 * the tooltip, which shows both.
 */
export function levelShares(history: BadgeHistoryPoint[], badgeKey: string, levels: string[]) {
  return history.map((h) => {
    const counts = h.data.badges[badgeKey] ?? {};
    const total = h.data.total_cadets;
    const row: Record<string, string | number> = { date: h.date };
    for (const l of levels) {
      row[l] = total > 0 ? Math.round(((counts[l] ?? 0) / total) * 1000) / 10 : 0;
      row[countKey(l)] = counts[l] ?? 0;
    }
    return row;
  });
}

/**
 * Levels a badge's trend should stack, bottom first: held levels lowest to
 * highest, then "None" on top, so the coloured area grows as badges are gained.
 */
export function trendLevels(history: BadgeHistoryPoint[], badgeKey: string): string[] {
  const seen = new Set(history.flatMap((h) => Object.keys(h.data.badges[badgeKey] ?? {})));
  seen.delete("None");
  return [
    ...LEVEL_ORDER.filter((l) => seen.has(l)),
    ...[...seen].filter((l) => !LEVEL_ORDER.includes(l)),
    "None",
  ];
}

/** Strength per flight over time, ending with today's live numbers. */
export function strengthHistory(
  history: StatsPoint[],
  live: SquadronStats | null | undefined,
  now = new Date()
) {
  return withLivePoint(history, live, now).map((h) => ({ date: h.date, ...h.data.by_flight }));
}

/** A badge goal from /stats/targets. `levels` are the ones that count toward it. */
export interface StatsTarget {
  id: number;
  badge: string;
  min_level: string | null;
  flight: string | null;
  exclude_juniors: boolean;
  target_pct: number;
  due: string;
  levels: string[];
  created_by: string | null;
}

/** Share of a cohort holding any of `levels`, in percent; null for an empty cohort. */
export function targetPct(
  cohort: BadgeBreakdown | undefined,
  badge: string,
  levels: string[]
): number | null {
  if (!cohort || cohort.total_cadets === 0) return null;
  const counts = cohort.badges[badge] ?? {};
  const held = levels.reduce((sum, l) => sum + (counts[l] ?? 0), 0);
  return Math.round((held / cohort.total_cadets) * 1000) / 10;
}

/** A target's progress at each point of the trend, skipping points without that cohort. */
export function targetSeries(
  history: StatsPoint[],
  live: SquadronStats | null | undefined,
  target: StatsTarget,
  now: Date = new Date()
): { date: string; pct: number }[] {
  return withLivePoint(history, live, now).flatMap((h) => {
    const pct = targetPct(
      cohortOf(h.data, target.flight, target.exclude_juniors),
      target.badge,
      target.levels
    );
    return pct === null ? [] : [{ date: h.date.slice(0, 10), pct }];
  });
}

export type TargetOutlook =
  { status: "met" } | { status: "on-track" | "behind"; projectedDate: string | null } | { status: "unknown" };

/**
 * Where a target is heading: a straight line fitted through the trend
 * (least squares), extended to see when it crosses the goal. "Unknown" with
 * under two points or less than a fortnight of history, where a slope means
 * nothing. ponytail: linear only; badge uptake is lumpy (camps, courses), so
 * treat the date as a rough guide.
 */
export function targetOutlook(series: { date: string; pct: number }[], target: StatsTarget): TargetOutlook {
  const last = series.at(-1);
  if (last && last.pct >= target.target_pct) return { status: "met" };
  if (series.length < 2 || dayDiff(series[0].date, last!.date) < 14) return { status: "unknown" };
  const xs = series.map((p) => dayDiff(series[0].date, p.date));
  const ys = series.map((p) => p.pct);
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
  const my = ys.reduce((a, b) => a + b, 0) / ys.length;
  const sxx = xs.reduce((a, x) => a + (x - mx) ** 2, 0);
  const slope = xs.reduce((a, x, i) => a + (x - mx) * (ys[i] - my), 0) / sxx;
  if (slope <= 0) return { status: "behind", projectedDate: null };
  // Days from the latest point until the fitted line reaches the goal.
  const fittedNow = my + slope * (xs.at(-1)! - mx);
  const projectedDate = addDays(last!.date, Math.ceil((target.target_pct - fittedNow) / slope));
  return { status: projectedDate <= target.due ? "on-track" : "behind", projectedDate };
}

/** "80% of non-juniors in A Flight with Silver or better First Aid by 1 Jul 2027". */
export function describeTarget(t: StatsTarget): string {
  const who = [t.exclude_juniors ? "non-juniors" : "cadets", t.flight ? `in ${flightLabel(t.flight)}` : null]
    .filter(Boolean)
    .join(" ");
  const what = `${t.min_level ? `${t.min_level} or better ` : ""}${badgeLabel(t.badge)}`;
  return `${t.target_pct}% of ${who} with ${what} by ${formatDate(t.due)}`;
}

/** One cadet from the /stats/cadets drill-down. */
export interface DrillCadet {
  cin: number;
  name: string;
  flight: string;
  rank: string;
  classification: string;
  junior: boolean;
  level: string | null;
}

export interface FunnelStep {
  name: string;
  reached: number;
  pct_of_previous: number | null;
  median_days_from_previous: number | null;
  timed_cadets: number;
}

export interface Funnel {
  total: number;
  steps: FunnelStep[];
}

export interface RetentionRow {
  /** Start month of the intake, "YYYY-MM". */
  intake: string;
  /** "2026 intake 2": joiners within 3 months of each other are one intake. */
  label: string;
  joined: number;
  still_on_strength: number;
  "3m": number | null;
  "6m": number | null;
  "12m": number | null;
}

/** GET /stats/progress — live training progress from the Volunteer Portal data. */
export interface TrainingProgress {
  total: number;
  flown_last_year: number;
  blue_flying: Record<string, number>;
  exams: { key: string; name: string; category: string; cadets: number; passed: number }[];
  service: Record<string, number>;
}

/** Blue Flying states in pipeline order, as the API names them (stats.BLUE_FLYING_STATES). */
export const BLUE_FLYING_STATES: { key: string; label: string }[] = [
  { key: "done", label: "Done" },
  { key: "needs_ptt", label: "Needs PTT" },
  { key: "needs_flight", label: "Needs a flight" },
  { key: "needs_ptt_and_flight", label: "Needs PTT and a flight" },
  { key: "not_started", label: "Not started" },
];
