"use client";

import { useState, useEffect, useRef } from "react";

import { clearServerDraft, loadServerDraft, saveServerDraft, serverDraftIsNewer } from "@/lib/server-draft";
import type { DraftKind } from "@/lib/server-draft";

/** Where the last save to the server got to, for the note under the form. */
export type ServerSaveStatus = { state: "saving" } | { state: "saved"; at: string } | { state: "failed" };

type Options = {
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
};

const LOCAL_DEBOUNCE_MS = 500;
const AUTOSAVE_MS = 3000;
/** How long after a failed save to try again (also on the `online` event). */
export const RETRY_MS = 15_000;

/** A save time later than both now and the last one, so a phone whose clock is
 *  behind still stamps its new work later than the copy it loaded. */
function stampAfter(last: string | null): string {
  return new Date(Math.max(Date.now(), (Date.parse(last ?? "") || 0) + 1)).toISOString();
}

/**
 * An assessment form's state, kept as a draft on this phone (localStorage,
 * half a second after each change) and, given a token, on the server too, so a
 * cleared cache or a different device doesn't lose it. On load it restores the
 * phone's copy, then the server's if that was saved later, or sends the
 * phone's up if that is newer. Shared by every assessment sheet so they all
 * keep work the same way.
 *
 * Server writes go one at a time, in order, so a slow save can never land
 * after (and undo) a newer one or a clear.
 */
export function useAssessmentDraft<T extends object>(
  type: DraftKind,
  initial: T,
  userEmail: string | null | undefined,
  isMeaningful: (state: T) => boolean,
  { token, serverSave, autosaveMs = AUTOSAVE_MS }: Options = {}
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
  const autosaveWaitingRef = useRef(false);
  // When this phone's copy last changed (ISO), compared with the server's copy.
  const savedAtRef = useRef<string | null>(null);
  // The saved_at of the copy the server holds: null when it holds none,
  // undefined until known. The server is behind when this differs from savedAtRef.
  const serverHasRef = useRef<string | null | undefined>(undefined);
  const stateRef = useRef(state);
  const tokenRef = useRef(token);
  // Latest predicate for the debounced save, without making it a dependency.
  const isMeaningfulRef = useRef(isMeaningful);
  useEffect(() => {
    isMeaningfulRef.current = isMeaningful;
    tokenRef.current = token;
    stateRef.current = state;
  });

  const key = () => `assessment_draft_${type}_${emailRef.current ?? "anon"}`;
  // A clear the server didn't get (no signal after submitting): retried on the
  // next load, so a submitted sheet doesn't come back as a draft.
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
      isMeaningfulRef.current(stateRef.current) &&
      savedAtRef.current !== serverHasRef.current
    );
  }

  function serverReady() {
    serverReadyRef.current = true;
    autosaveWaitingRef.current = false;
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
      if (!t) return;
      // Read when it's this save's turn: the latest sheet, not the one when queued.
      const sheet = stateRef.current;
      const meaningful = isMeaningfulRef.current(sheet);
      // A copy kept before save times were: stamp it now, once.
      const savedAt = (savedAtRef.current ??= stampAfter(null));
      // Already there (an earlier queued save sent it): nothing to do.
      if (meaningful ? serverHasRef.current === savedAt : serverHasRef.current === null) return;
      if (mountedRef.current) setServerStatus({ state: "saving" });
      try {
        // Emptied by hand: nothing to keep, and a stale copy would come back.
        if (meaningful) await saveServerDraft(type, t, sheet, savedAt, { keepalive });
        else await clearServerDraft(type, t);
      } catch {
        if (!mountedRef.current) return;
        setServerStatus({ state: "failed" });
        // The phone keeps its copy meanwhile; keep trying until one gets through.
        retryTimerRef.current = setTimeout(() => void saveToServer(), RETRY_MS);
        return;
      }
      serverHasRef.current = meaningful ? savedAt : null;
      // The server now holds this sheet (or nothing), so an older clear
      // still waiting to be sent must not wipe it on the next load.
      try {
        localStorage.removeItem(clearPendingKey());
      } catch {}
      if (mountedRef.current) setServerStatus(meaningful ? { state: "saved", at: savedAt } : null);
    });
  }

  useEffect(() => {
    if (!serverSave || !token || !userEmail || !loadedRef.current || serverCheckedRef.current) return;
    serverCheckedRef.current = true;

    let clearPending = false;
    try {
      clearPending = localStorage.getItem(clearPendingKey()) === "1";
    } catch {}
    if (clearPending) {
      void enqueue(() =>
        clearServerDraft(type, token)
          .then(() => {
            serverHasRef.current = null;
            try {
              localStorage.removeItem(clearPendingKey());
            } catch {}
          })
          // Unreachable: only work done from here on is sent.
          .catch(() => (serverHasRef.current = savedAtRef.current))
          .finally(serverReady)
      );
      return;
    }

    loadServerDraft<T>(type, token)
      .then((saved) => {
        // Compared with the phone's copy as it is now, not at mount: marking
        // may have started while this was loading.
        const local = { meaningful: isMeaningfulRef.current(stateRef.current), savedAt: savedAtRef.current };
        const server = saved && { meaningful: isMeaningfulRef.current(saved.data), savedAt: saved.saved_at };
        if (saved && serverDraftIsNewer(local, server)) {
          savedAtRef.current = saved.saved_at ?? stampAfter(null);
          serverHasRef.current = savedAtRef.current;
          setState(saved.data);
          stateRef.current = saved.data;
          writeLocal(saved.data, savedAtRef.current);
          setRestoredFromServer(true);
        } else {
          // Anything newer here goes up in serverReady.
          serverHasRef.current = saved ? saved.saved_at : null;
        }
      })
      // Unreachable server: carry on with the phone's copy, as before there
      // was a server copy at all. Only work done from here on is sent, so a
      // copy we couldn't compare doesn't go over a newer one.
      .catch(() => (serverHasRef.current = savedAtRef.current))
      .finally(serverReady);
    // key() reads emailRef; writeLocal only uses refs.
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
      if (timerRef.current) clearTimeout(timerRef.current);
      pendingWriteRef.current = () => writeLocal(next, savedAt);
      timerRef.current = setTimeout(() => {
        pendingWriteRef.current = null;
        writeLocal(next, savedAt);
      }, LOCAL_DEBOUNCE_MS);
      if (isNewWork && serverSave === "auto" && tokenRef.current) {
        if (serverTimerRef.current) clearTimeout(serverTimerRef.current);
        serverTimerRef.current = setTimeout(() => {
          if (serverReadyRef.current) void saveToServer();
          else autosaveWaitingRef.current = true;
        }, autosaveMs);
      }
      return next;
    });
  }

  /**
   * Throw the draft away on this phone and the server (cleared, or submitted).
   * Resolves false when the server copy couldn't be removed; that is retried
   * on the next load.
   */
  function clearDraft(): Promise<boolean> {
    if (timerRef.current) clearTimeout(timerRef.current);
    pendingWriteRef.current = null;
    if (serverTimerRef.current) clearTimeout(serverTimerRef.current);
    if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
    autosaveWaitingRef.current = false;
    savedAtRef.current = null;
    setServerStatus(null);
    setRestoredFromServer(false);
    try {
      localStorage.removeItem(key());
      localStorage.removeItem(`${key()}:saved_at`);
    } catch {}
    const t = tokenRef.current;
    if (!t || !serverSave) return Promise.resolve(true);
    // After any save already on its way, so that can't bring the sheet back.
    return enqueue(() =>
      clearServerDraft(type, t)
        .then(() => {
          serverHasRef.current = null;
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

  return {
    state,
    setState: setDraftState,
    clearDraft,
    draftRestored,
    restoredFromServer,
    saveToServer,
    serverStatus,
  };
}
