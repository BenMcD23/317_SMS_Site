"use client";

import { useState, useEffect, useRef } from "react";

import { outboxFor } from "@/lib/outbox";
import {
  clearServerDraft,
  DraftConflict,
  draftKey,
  loadServerDraft,
  mergeFields,
  saveServerDraft,
  serverDraftIsNewer,
} from "@/lib/server-draft";
import type { DraftKind, ServerDraft } from "@/lib/server-draft";

/** Where the last save to the server got to, for the note under the form. */
export type ServerSaveStatus = { state: "saving" } | { state: "saved"; at: string } | { state: "failed" };

type Options<T> = {
  /** The signed-in id_token. Without it the draft stays on the phone only. */
  token?: string | null;
  /**
   * "auto" saves to the server a few seconds after each change. "manual"
   * saves when the page calls saveToServer. Either way, changes the server
   * hasn't got are sent when the page is left or hidden, and a failed save is
   * tried again until it gets through.
   */
  serverSave?: "auto" | "manual";
  /** The pause after the last change before an "auto" save. */
  autosaveMs?: number;
  /**
   * Combine this phone's sheet with a newer server copy saved elsewhere,
   * given the copy both started from (null if unknown). Field by field by
   * default; the inspection sheet merges cadet by cadet.
   */
  merge?: (base: T | null, local: T, server: T) => T;
};

/** A copy the server holds, as this phone last knew it; null when it holds none. */
type Synced<T> = ServerDraft<T> | null;

const LOCAL_DEBOUNCE_MS = 500;
const AUTOSAVE_MS = 3000;
/** How long after a failed save to try again (also on the `online` event). */
export const RETRY_MS = 15_000;

/** A save time later than both now and the last one, so a phone whose clock is
 *  behind still stamps its new work later than the copy it loaded. */
function stampAfter(...last: (string | null | undefined)[]): string {
  const latest = Math.max(0, ...last.map((t) => Date.parse(t ?? "") || 0));
  return new Date(Math.max(Date.now(), latest + 1)).toISOString();
}

/**
 * An assessment form's state, kept as a draft on this phone (localStorage,
 * half a second after each change) and, given a token, on the server too, so a
 * cleared cache or a different device doesn't lose it.
 *
 * The phone also keeps the server copy it last saw (`:synced`). Each save says
 * which copy it was built on, and the API refuses it if the server's has moved
 * on (another phone, an old tab); the hook then merges the two and saves
 * again, so neither device's work is thrown away. On load the same three
 * copies decide whether to restore the server's, keep the phone's, or merge.
 *
 * Server writes go one at a time, in order, so a slow save can never land
 * after (and undo) a newer one or a clear.
 */
export function useAssessmentDraft<T extends object>(
  type: DraftKind,
  initial: T,
  userEmail: string | null | undefined,
  isMeaningful: (state: T) => boolean,
  { token, serverSave, autosaveMs = AUTOSAVE_MS, merge = mergeFields }: Options<T> = {}
) {
  const [state, setState] = useState<T>(initial);
  const [draftRestored, setDraftRestored] = useState(false);
  const [restoredFromServer, setRestoredFromServer] = useState(false);
  const [serverStatus, setServerStatus] = useState<ServerSaveStatus | null>(null);
  const emailRef = useRef<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The debounced local write still to happen, so leaving the page can do it
  // at once instead of leaving a timer to fire later, after a clear or on
  // another page's draft.
  const pendingWriteRef = useRef<(() => void) | null>(null);
  const serverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Every server write chains on the last, so they arrive in order.
  const queueRef = useRef<Promise<unknown>>(Promise.resolve());
  const mountedRef = useRef(true);
  const loadedRef = useRef(false);
  const serverCheckedRef = useRef(false);
  // Saves wait until the server's copy has been looked at, so an older copy
  // on this phone can't overwrite a newer one saved from another device.
  const serverReadyRef = useRef(false);
  // Handed to the outbox: nothing more goes to the server until new work.
  const releasedRef = useRef(false);
  // When this phone's copy last changed (ISO), compared with the server's copy.
  const savedAtRef = useRef<string | null>(null);
  // The server's copy as last seen; undefined until known.
  const syncedRef = useRef<Synced<T> | undefined>(undefined);
  const stateRef = useRef(state);
  const tokenRef = useRef(token);
  // Latest predicate and merge for the async saves, without making them dependencies.
  const isMeaningfulRef = useRef(isMeaningful);
  const mergeRef = useRef(merge);
  useEffect(() => {
    isMeaningfulRef.current = isMeaningful;
    mergeRef.current = merge;
    tokenRef.current = token;
    stateRef.current = state;
  });

  const key = () => draftKey(type, emailRef.current ?? "anon");
  // A clear the server didn't get (no signal after submitting): retried on the
  // next load, so a submitted sheet doesn't come back as a draft. "1" clears
  // whatever is there; an ISO time only a copy saved no later (lib/outbox.ts).
  const clearPendingKey = () => `${key()}:clear_pending`;

  function writeLocal(next: T, savedAt: string | null) {
    try {
      if (isMeaningfulRef.current(next)) {
        localStorage.setItem(key(), JSON.stringify(next));
        if (savedAt) localStorage.setItem(`${key()}:saved_at`, savedAt);
      } else {
        localStorage.removeItem(key());
        localStorage.removeItem(`${key()}:saved_at`);
      }
    } catch {}
  }

  /** Record the server's copy, here and on the phone for the next load. */
  function setSynced(synced: Synced<T>) {
    syncedRef.current = synced;
    try {
      localStorage.setItem(`${key()}:synced`, JSON.stringify(synced));
    } catch {
      // No room for a second copy: the next load falls back to comparing times.
      try {
        localStorage.removeItem(`${key()}:synced`);
      } catch {}
    }
  }

  function readSynced(): Synced<T> | undefined {
    try {
      const raw = localStorage.getItem(`${key()}:synced`);
      return raw === null ? undefined : (JSON.parse(raw) as Synced<T>);
    } catch {
      return undefined;
    }
  }

  /** Put a sheet in place of this phone's, stamped `savedAt`. */
  function adopt(next: T, savedAt: string | null) {
    savedAtRef.current = savedAt;
    setState(next);
    stateRef.current = next;
    writeLocal(next, savedAt);
  }

  useEffect(() => {
    if (!userEmail || loadedRef.current) return;
    loadedRef.current = true;
    emailRef.current = userEmail;

    try {
      const stored = localStorage.getItem(key());
      if (stored) {
        const parsed = JSON.parse(stored) as T;
        if (isMeaningfulRef.current(parsed)) {
          setState(parsed);
          stateRef.current = parsed;
          savedAtRef.current = localStorage.getItem(`${key()}:saved_at`);
          setDraftRestored(true);
        } else {
          localStorage.removeItem(key());
        }
      }
    } catch {}
    // key() reads emailRef, set above; type is its only other input.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [type, userEmail]);

  /** This sheet has work the server hasn't got, and may be sent it. */
  function serverIsBehind() {
    return (
      !!serverSave &&
      !!tokenRef.current &&
      serverReadyRef.current &&
      !releasedRef.current &&
      syncedRef.current !== undefined &&
      isMeaningfulRef.current(stateRef.current) &&
      savedAtRef.current !== syncedRef.current?.saved_at
    );
  }

  function serverReady() {
    serverReadyRef.current = true;
    if (serverIsBehind()) void saveToServer();
  }

  /** Write the pending local copy now, and send the server what it's missing. */
  function flushNow() {
    if (timerRef.current) clearTimeout(timerRef.current);
    pendingWriteRef.current?.();
    pendingWriteRef.current = null;
    if (serverIsBehind()) void saveToServer(undefined, { keepalive: true });
  }

  useEffect(() => {
    mountedRef.current = true;
    // A refresh, closing the tab or the phone switching apps doesn't unmount
    // React: these are the last moments the page is sure to run.
    const onHide = () => document.visibilityState === "hidden" && flushNow();
    const onOnline = () => serverIsBehind() && void saveToServer();
    window.addEventListener("pagehide", flushNow);
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("online", onOnline);
    return () => {
      window.removeEventListener("pagehide", flushNow);
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("online", onOnline);
      if (serverTimerRef.current) clearTimeout(serverTimerRef.current);
      if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
      flushNow();
      mountedRef.current = false;
    };
    // Handlers only read refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Run a server write after the ones before it. */
  function enqueue<R>(op: () => Promise<R>): Promise<R> {
    const run = queueRef.current.then(op, op);
    queueRef.current = run.catch(() => {});
    return run;
  }

  /** The server's copy moved on: merge this phone's work into it and save again. */
  function resolveConflict(server: ServerDraft<T> | null) {
    const base = syncedRef.current?.data ?? null;
    if (server && isMeaningfulRef.current(server.data)) {
      const merged = mergeRef.current(base, stateRef.current, server.data);
      adopt(merged, stampAfter(savedAtRef.current, server.saved_at));
    }
    // A server copy cleared elsewhere: this phone's work is all that's left, so it goes back up.
    setSynced(server);
    void saveToServer();
  }

  /**
   * Send the sheet to the server, after any write already on its way. `next`
   * is the sheet the page has just set, when it saves in the same handler.
   */
  function saveToServer(next?: T, { keepalive = false } = {}): Promise<void> {
    if (!tokenRef.current || !serverSave) return Promise.resolve();
    if (next) stateRef.current = next;
    if (serverTimerRef.current) clearTimeout(serverTimerRef.current);
    if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
    return enqueue(async () => {
      const t = tokenRef.current;
      const synced = syncedRef.current;
      // Not until the server's copy is known: it might be newer than this one.
      if (!t || synced === undefined || releasedRef.current) return;
      // Read when it's this save's turn: the latest sheet, not the one when queued.
      const sheet = stateRef.current;
      const meaningful = isMeaningfulRef.current(sheet);
      // A copy kept before save times were: stamp it now, once.
      const savedAt = (savedAtRef.current ??= stampAfter(null));
      // Already there (an earlier queued save sent it): nothing to do.
      if (meaningful ? synced?.saved_at === savedAt : synced === null) return;
      if (mountedRef.current) setServerStatus({ state: "saving" });
      try {
        // Emptied by hand: nothing to keep, and a stale copy would come back.
        if (meaningful)
          await saveServerDraft(type, t, sheet, savedAt, { keepalive, base: synced?.saved_at ?? null });
        else await clearServerDraft(type, t);
      } catch (e) {
        if (e instanceof DraftConflict) {
          try {
            return resolveConflict(e.server as ServerDraft<T> | null);
          } catch {
            // A copy the merge can't read: this phone's stays as it is, and
            // the save is tried again like any other failure.
          }
        }
        if (!mountedRef.current) return;
        setServerStatus({ state: "failed" });
        // The phone keeps its copy meanwhile; keep trying until one gets through.
        retryTimerRef.current = setTimeout(() => void saveToServer(), RETRY_MS);
        return;
      }
      setSynced(meaningful ? { data: sheet, saved_at: savedAt } : null);
      // The server now holds this sheet (or nothing), so an older clear
      // still waiting to be sent must not wipe it on the next load.
      try {
        localStorage.removeItem(clearPendingKey());
      } catch {}
      if (mountedRef.current) setServerStatus(meaningful ? { state: "saved", at: savedAt } : null);
    });
  }

  /** Decide between the phone's copy and the server's on load. */
  function reconcile(server: ServerDraft<T> | null) {
    const local = stateRef.current;
    const localMeaningful = isMeaningfulRef.current(local);
    const serverMeaningful = !!server && isMeaningfulRef.current(server.data);
    const last = readSynced();
    const waitingInOutbox = outboxFor(emailRef.current).some((i) => !i.error && i.draft?.kind === type);

    if (waitingInOutbox) {
      // Already submitted and waiting for signal: not a draft to carry on.
    } else if (last === undefined) {
      // No record of what the server had (first load since this was added):
      // the later save wins, as before.
      if (
        server &&
        serverDraftIsNewer(
          { meaningful: localMeaningful, savedAt: savedAtRef.current },
          { meaningful: serverMeaningful, savedAt: server.saved_at }
        )
      ) {
        adopt(server.data, server.saved_at ?? stampAfter(null));
        setRestoredFromServer(true);
      }
    } else {
      const localUnsent = localMeaningful && savedAtRef.current !== last?.saved_at;
      const serverChanged = (server?.saved_at ?? null) !== (last?.saved_at ?? null);
      if (serverChanged && serverMeaningful) {
        if (localUnsent) {
          // Both moved on since they last agreed: keep both sets of work.
          adopt(
            mergeRef.current(last?.data ?? null, local, server.data),
            stampAfter(savedAtRef.current, server.saved_at)
          );
        } else {
          adopt(server.data, server.saved_at ?? stampAfter(null));
        }
        setRestoredFromServer(true);
      } else if (serverChanged && !server && !localUnsent && localMeaningful) {
        // The server's copy has gone: submitted or cleared on another
        // device, or lost (a database failover or restore). This phone's copy
        // may be the only one left, so it stays, offered back as a draft to
        // clear or carry on; it isn't sent back up unless there's new work.
        setSynced({ data: local, saved_at: savedAtRef.current });
        return;
      }
    }
    setSynced(server);
  }

  useEffect(() => {
    if (!serverSave || !token || !userEmail || !loadedRef.current || serverCheckedRef.current) return;
    serverCheckedRef.current = true;

    let clearPending: string | null = null;
    try {
      clearPending = localStorage.getItem(clearPendingKey());
    } catch {}
    if (clearPending) {
      const through = clearPending === "1" ? undefined : clearPending;
      void enqueue(() =>
        clearServerDraft(type, token, { through })
          .then(() => {
            try {
              localStorage.removeItem(clearPendingKey());
            } catch {}
            // Cleared outright, the server has nothing; with `through` a
            // newer sheet may have been kept, so look.
            return through ? loadServerDraft<T>(type, token) : null;
          })
          .then((server) => reconcile(server))
          // Unreachable: what the server had last time is the best guess.
          .catch(
            () =>
              (syncedRef.current = readSynced() ?? { data: stateRef.current, saved_at: savedAtRef.current })
          )
          .finally(serverReady)
      );
      return;
    }

    loadServerDraft<T>(type, token)
      .then(reconcile)
      // Unreachable server: carry on with the phone's copy. Saves name the
      // copy last seen, so if the server has moved on they're refused and
      // merged rather than saved over it; with no record, the phone's own
      // copy stands in and only new work is sent.
      .catch(
        () => (syncedRef.current = readSynced() ?? { data: stateRef.current, saved_at: savedAtRef.current })
      )
      .finally(serverReady);
    // key() reads emailRef; reconcile and writeLocal only use refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [type, token, userEmail, serverSave]);

  function setDraftState(action: React.SetStateAction<T>) {
    setState((prev) => {
      const next = typeof action === "function" ? (action as (s: T) => T)(prev) : action;
      // A form filling in its own defaults (the assessor's name on load) is
      // not new work: it mustn't make this copy look newer than the server's,
      // or send an empty form over a saved one.
      const isNewWork = isMeaningfulRef.current(next) && JSON.stringify(next) !== JSON.stringify(prev);
      const savedAt = isNewWork ? stampAfter(savedAtRef.current) : savedAtRef.current;
      savedAtRef.current = savedAt;
      if (isNewWork) releasedRef.current = false;
      if (timerRef.current) clearTimeout(timerRef.current);
      pendingWriteRef.current = () => writeLocal(next, savedAt);
      timerRef.current = setTimeout(() => {
        pendingWriteRef.current = null;
        writeLocal(next, savedAt);
      }, LOCAL_DEBOUNCE_MS);
      if (isNewWork && serverSave === "auto" && tokenRef.current) {
        if (serverTimerRef.current) clearTimeout(serverTimerRef.current);
        // Before the server's copy is known the save does nothing, and
        // serverReady sends it once it is.
        serverTimerRef.current = setTimeout(() => void saveToServer(), autosaveMs);
      }
      return next;
    });
  }

  function forgetLocally() {
    if (timerRef.current) clearTimeout(timerRef.current);
    pendingWriteRef.current = null;
    if (serverTimerRef.current) clearTimeout(serverTimerRef.current);
    if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
    savedAtRef.current = null;
    setServerStatus(null);
    setRestoredFromServer(false);
    try {
      localStorage.removeItem(key());
      localStorage.removeItem(`${key()}:saved_at`);
    } catch {}
  }

  /**
   * Throw the draft away on this phone and the server (cleared, or submitted).
   * Resolves false when the server copy couldn't be removed; that is retried
   * on the next load.
   */
  function clearDraft(): Promise<boolean> {
    forgetLocally();
    const t = tokenRef.current;
    if (!t || !serverSave) return Promise.resolve(true);
    // After any save already on its way, so that can't bring the sheet back.
    return enqueue(() =>
      clearServerDraft(type, t)
        .then(() => {
          setSynced(null);
          return true;
        })
        .catch(() => {
          try {
            localStorage.setItem(clearPendingKey(), "1");
          } catch {}
          return false;
        })
    );
  }

  /**
   * The tag for a submission put in the offline queue: once it has been sent,
   * the queue clears this draft, but only up to this time (lib/outbox.ts).
   */
  function outboxTag(): { kind: DraftKind; through: string } {
    return { kind: type, through: savedAtRef.current ?? stampAfter(null) };
  }

  /**
   * The sheet went into the offline queue. The phone's draft is dropped (the
   * queue holds the sheet), but the server's copy stays until the queue has
   * sent it: if this phone loses its storage first, the work is still there.
   */
  function releaseToOutbox() {
    forgetLocally();
    releasedRef.current = true;
  }

  return {
    state,
    setState: setDraftState,
    clearDraft,
    draftRestored,
    restoredFromServer,
    saveToServer,
    serverStatus,
    outboxTag,
    releaseToOutbox,
  };
}
