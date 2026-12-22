import { apiFetch, errorDetail } from "@/lib/api-fetch";
import { API_BASE } from "@/lib/config";

/**
 * The NCO organisation chart as the API's `/oc/nco-chart` serves it, and how it
 * is laid out: a column per flight, highest rank at the top.
 */

export interface ChartNco {
  cin: number;
  first_name: string;
  last_name: string;
  rank: string;
  classification: string | null;
  /** Where the chart shows them; null when their record has no flight. */
  flight: string | null;
  record_flight: string | null;
  /** The OC put them in a flight that isn't the one on their record. */
  moved: boolean;
  photo: { source: "upload" | "website"; version: string } | null;
}

export interface NcoChartData {
  /** Highest first. */
  ranks: string[];
  flights: string[];
  ncos: ChartNco[];
  /** False when the website's photos couldn't be read just now. */
  website_photos: boolean;
}

export interface ChartColumn {
  flight: string;
  ranks: { rank: string; ncos: ChartNco[] }[];
  /** Cards side by side at its widest rank, so wide flights get more room. */
  widest: number;
}

/** Cards across before a rank wraps onto another row. */
const MAX_ACROSS = 3;
export const NO_FLIGHT = "No flight";

/**
 * A column per flight in the API's order. Lettered flights always show, so a
 * flight with no NCOs is seen to have none; the NCO column only when someone is
 * in it. Anyone in no flight goes in a last column rather than off the chart.
 */
export function chartColumns({ flights, ranks, ncos }: NcoChartData): ChartColumn[] {
  const flightOf = (n: ChartNco) => (n.flight && flights.includes(n.flight) ? n.flight : NO_FLIGHT);
  return [...flights, NO_FLIGHT]
    .map((flight) => {
      const here = ncos.filter((n) => flightOf(n) === flight);
      const byRank = ranks
        .map((rank) => ({ rank, ncos: here.filter((n) => n.rank === rank) }))
        .filter((r) => r.ncos.length > 0);
      const widest = Math.min(MAX_ACROSS, Math.max(1, ...byRank.map((r) => r.ncos.length)));
      return { flight, ranks: byRank, widest };
    })
    .filter((c) => c.ranks.length > 0 || /^[A-Z]$/.test(c.flight));
}

/** Same-site, so the session cookie signs it in and the PNG can include it. */
export function chartPhotoUrl(nco: ChartNco): string | null {
  if (!nco.photo) return null;
  return `/api/oc/nco-chart/${nco.cin}/photo?v=${encodeURIComponent(nco.photo.version)}`;
}

async function send(token: string, path: string, init: RequestInit): Promise<void> {
  let res: Response;
  try {
    res = await apiFetch(`${API_BASE}/oc/nco-chart/${path}`, {
      ...init,
      headers: { ...init.headers, Authorization: `Bearer ${token}` },
    });
  } catch {
    throw new Error("Couldn't reach the server. Check your connection and try again.");
  }
  if (!res.ok)
    throw new Error(errorDetail(await res.json().catch(() => null)) ?? "Couldn't save. Try again.");
}

/** `null` follows their record again. */
export function setChartFlight(token: string, cin: number, flight: string | null) {
  return send(token, `${cin}/flight`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ flight }),
  });
}

export function uploadChartPhoto(token: string, cin: number, photo: File) {
  const body = new FormData();
  body.append("file", photo);
  return send(token, `${cin}/photo`, { method: "PUT", body });
}

export function removeChartPhoto(token: string, cin: number) {
  return send(token, `${cin}/photo`, { method: "DELETE" });
}
