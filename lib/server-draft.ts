import { apiFetch } from "@/lib/api-fetch";
import { API_BASE } from "@/lib/config";

/**
 * Assessment and inspection sheets kept on the server while they're being
 * filled in, as well as on the phone. The phone's copy only lives in that
 * browser, so a cleared cache, an iPhone home-screen app losing its storage or
 * a switch of device lost the work. useAssessmentDraft saves here and, on
 * load, takes whichever copy was saved last.
 */

export type DraftKind = "inspection" | "leadership" | "radio" | "space" | "moi";
export type ServerDraft<T> = { data: T; saved_at: string | null };

const KEEPALIVE_MAX_BYTES = 60_000;

const url = (kind: DraftKind) => `${API_BASE}/assessment-drafts/${kind}`;

/** The server's copy, or null when it has none. Throws when it couldn't be
 *  checked, so the caller can tell "nothing saved" from "server unreachable". */
export async function loadServerDraft<T>(kind: DraftKind, token: string): Promise<ServerDraft<T> | null> {
  const res = await apiFetch(url(kind), { headers: { Authorization: `Bearer ${token}` } });
  // 404 is the API's "no draft saved", a real answer rather than a failure.
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Couldn't load the saved draft (${res.status})`);
  const body = (await res.json()) as Partial<ServerDraft<T>>;
  return body?.data ? { data: body.data, saved_at: body.saved_at ?? null } : null;
}

/** The phone's key for a draft, shared with the outbox so it can mark a clear. */
export const draftKey = (kind: DraftKind, email: string) => `assessment_draft_${kind}_${email}`;

/** The server's copy changed since the one this save was built on (another
 *  phone, an old tab). Carries the server's copy, null if it has none, to merge. */
export class DraftConflict<T = unknown> extends Error {
  constructor(public server: ServerDraft<T> | null) {
    super("This sheet was changed on another device");
  }
}

/**
 * Replace the server's copy. `base` is the saved_at of the server copy this
 * sheet was built on (null: none); the API refuses the save with a
 * DraftConflict if that has changed. Throws if it wasn't saved.
 */
export async function saveServerDraft<T>(
  kind: DraftKind,
  token: string,
  data: T,
  savedAt: string,
  { keepalive = false, base }: { keepalive?: boolean; base?: string | null } = {}
): Promise<void> {
  const body = JSON.stringify({
    data,
    saved_at: savedAt,
    ...(base !== undefined && { base_saved_at: base }),
  });
  const res = await apiFetch(url(kind), {
    method: "PUT",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body,
    // keepalive lets a save sent as the page closes finish, but browsers cap
    // it at 64KB; a bigger sheet (a drawn signature) goes as a normal request.
    keepalive: keepalive && body.length < KEEPALIVE_MAX_BYTES,
  });
  if (res.status === 409) {
    const detail = (await res.json().catch(() => null))?.detail;
    const draft = detail?.draft as Partial<ServerDraft<T>> | null | undefined;
    throw new DraftConflict<T>(draft?.data ? { data: draft.data, saved_at: draft.saved_at ?? null } : null);
  }
  if (!res.ok) throw new Error(`Couldn't save to the server (${res.status})`);
}

/**
 * Throw away the server's copy. With `through`, only if it was saved no later
 * than that, so clearing a sheet sent from the outbox leaves a newer one
 * started since. Throws if it couldn't.
 */
export async function clearServerDraft(
  kind: DraftKind,
  token: string,
  { through }: { through?: string } = {}
): Promise<void> {
  const target = through ? `${url(kind)}?through=${encodeURIComponent(through)}` : url(kind);
  const res = await apiFetch(target, { method: "DELETE", headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`Couldn't clear the saved draft (${res.status})`);
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Three-way merge of a form after a DraftConflict, field by field: each field
 * changed on this phone since `base` (the copy both started from) keeps this
 * phone's value; every other field takes the server's. With no base, this
 * phone's fields win.
 */
export function mergeFields<T extends object>(base: T | null, local: T, server: T): T {
  const out = { ...server } as Record<string, unknown>;
  const b = (base ?? {}) as unknown as Record<string, unknown>;
  const l = local as unknown as Record<string, unknown>;
  for (const k of new Set([...Object.keys(b), ...Object.keys(l)])) {
    if (same(l[k], b[k])) continue;
    if (k in l) out[k] = l[k];
    else delete out[k];
  }
  return out as T;
}

/**
 * Whether the server's copy should replace the phone's. A phone with nothing
 * worth keeping always takes it. Otherwise the later save wins, so work carried
 * on from another device isn't overwritten by an older copy left on this one.
 * A copy with no time (saved before times were kept) counts as oldest, and when
 * neither has one the phone's copy stays.
 */
export function serverDraftIsNewer(
  local: { meaningful: boolean; savedAt: string | null },
  server: { meaningful: boolean; savedAt: string | null } | null
): boolean {
  if (!server?.meaningful) return false;
  if (!local.meaningful) return true;
  const l = Date.parse(local.savedAt ?? "") || 0;
  const s = Date.parse(server.savedAt ?? "") || 0;
  return s > l;
}
