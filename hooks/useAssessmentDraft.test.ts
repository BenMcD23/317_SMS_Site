// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RETRY_MS, useAssessmentDraft } from "@/hooks/useAssessmentDraft";

type Form = { notes: string };
const meaningful = (s: Form) => s.notes.trim() !== "";
const KEY = "assessment_draft_radio_nco@x";

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

describe("useAssessmentDraft", () => {
  it("restores a saved draft for this user and type", () => {
    localStorage.setItem(KEY, JSON.stringify({ notes: "half done" }));
    const { result } = renderHook(() =>
      useAssessmentDraft<Form>("radio", { notes: "" }, "nco@x", meaningful)
    );
    expect(result.current.state).toEqual({ notes: "half done" });
    expect(result.current.draftRestored).toBe(true);
  });

  it("drops a stored draft that has nothing in it", () => {
    localStorage.setItem(KEY, JSON.stringify({ notes: "  " }));
    const { result } = renderHook(() =>
      useAssessmentDraft<Form>("radio", { notes: "" }, "nco@x", meaningful)
    );
    expect(result.current.draftRestored).toBe(false);
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it("survives a corrupt stored draft", () => {
    localStorage.setItem(KEY, "{not json");
    const { result } = renderHook(() =>
      useAssessmentDraft<Form>("radio", { notes: "" }, "nco@x", meaningful)
    );
    expect(result.current.state).toEqual({ notes: "" });
  });

  it("saves after a pause in typing, and removes the draft once it's emptied", () => {
    const { result } = renderHook(() =>
      useAssessmentDraft<Form>("radio", { notes: "" }, "nco@x", meaningful)
    );
    act(() => result.current.setState({ notes: "a" }));
    act(() => result.current.setState((s) => ({ notes: s.notes + "b" })));
    expect(localStorage.getItem(KEY)).toBeNull(); // debounced
    act(() => void vi.advanceTimersByTime(500));
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual({ notes: "ab" });

    act(() => result.current.setState({ notes: "" }));
    act(() => void vi.advanceTimersByTime(500));
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  // Leaving the page mid-debounce used to leave the timer running: the work
  // landed late, after a clear on the next visit, or (in tests) in the next test.
  it("leaving the page saves straight away and leaves no timer behind", () => {
    const { result, unmount } = renderHook(() =>
      useAssessmentDraft<Form>("radio", { notes: "" }, "nco@x", meaningful)
    );
    act(() => result.current.setState({ notes: "unsaved" }));
    unmount();
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual({ notes: "unsaved" });
    localStorage.clear();
    act(() => void vi.advanceTimersByTime(1000));
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it("leaving the page after a clear doesn't bring the draft back", async () => {
    const { result, unmount } = renderHook(() =>
      useAssessmentDraft<Form>("radio", { notes: "" }, "nco@x", meaningful)
    );
    act(() => result.current.setState({ notes: "gone" }));
    await act(() => result.current.clearDraft());
    unmount();
    act(() => void vi.advanceTimersByTime(1000));
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it("clearDraft removes the saved copy and cancels a pending save", () => {
    const { result } = renderHook(() =>
      useAssessmentDraft<Form>("radio", { notes: "" }, "nco@x", meaningful)
    );
    act(() => result.current.setState({ notes: "x" }));
    act(() => void result.current.clearDraft());
    act(() => void vi.advanceTimersByTime(1000));
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it("keeps drafts separate per user and per assessment type", () => {
    localStorage.setItem("assessment_draft_radio_other@x", JSON.stringify({ notes: "theirs" }));
    localStorage.setItem("assessment_draft_moi_nco@x", JSON.stringify({ notes: "moi" }));
    const { result } = renderHook(() =>
      useAssessmentDraft<Form>("radio", { notes: "" }, "nco@x", meaningful)
    );
    expect(result.current.state).toEqual({ notes: "" });
  });

  it("waits for the user's email before loading", () => {
    localStorage.setItem(KEY, JSON.stringify({ notes: "saved" }));
    const { result, rerender } = renderHook(
      ({ email }) => useAssessmentDraft<Form>("radio", { notes: "" }, email, meaningful),
      { initialProps: { email: undefined as string | undefined } }
    );
    expect(result.current.draftRestored).toBe(false);
    rerender({ email: "nco@x" });
    expect(result.current.state).toEqual({ notes: "saved" });
  });

  it("carries on when storage is unavailable", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceededError");
    });
    const { result } = renderHook(() =>
      useAssessmentDraft<Form>("radio", { notes: "" }, "nco@x", meaningful)
    );
    act(() => result.current.setState({ notes: "x" }));
    expect(() => act(() => void vi.advanceTimersByTime(500))).not.toThrow();
    expect(result.current.state).toEqual({ notes: "x" });
  });
});

describe("useAssessmentDraft on the server", () => {
  const EARLY = "2026-11-04T19:00:00.000Z";
  const LATE = "2026-11-04T19:30:00.000Z";

  /** Fake API for /assessment-drafts/radio. `get` is what a GET answers; a
   *  promise lets a test hold the answer back. Records every call. */
  function server({
    get = () => new Response("{}", { status: 404 }),
    put = () => new Response("{}"),
    del = () => new Response("{}"),
  }: {
    get?: () => Response | Promise<Response>;
    put?: () => Response;
    del?: () => Response;
  } = {}) {
    const fetch = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async (_url, init) => {
      const method = init?.method ?? "GET";
      return method === "GET" ? get() : method === "PUT" ? put() : del();
    });
    vi.stubGlobal("fetch", fetch);
    return {
      fetch,
      calls: (method: string) => fetch.mock.calls.filter(([, init]) => (init?.method ?? "GET") === method),
      sent: (i = 0) =>
        JSON.parse(String(fetch.mock.calls.filter(([, i2]) => i2?.method === "PUT")[i][1]!.body)),
    };
  }

  const flush = () => act(async () => void (await vi.advanceTimersByTimeAsync(0)));

  function auto(token: string | null = "tok") {
    return renderHook(() =>
      useAssessmentDraft<Form>("radio", { notes: "" }, "nco@x", meaningful, { token, serverSave: "auto" })
    );
  }

  it("saves the latest form to the server a few seconds after the last change", async () => {
    const api = server();
    const { result } = auto();
    await flush();
    act(() => result.current.setState({ notes: "a" }));
    await act(async () => void (await vi.advanceTimersByTimeAsync(1000)));
    act(() => result.current.setState({ notes: "ab" }));
    await act(async () => void (await vi.advanceTimersByTimeAsync(2999)));
    expect(api.calls("PUT")).toHaveLength(0);
    await act(async () => void (await vi.advanceTimersByTimeAsync(1)));

    expect(api.calls("PUT")).toHaveLength(1);
    expect(api.sent().data).toEqual({ notes: "ab" });
    expect(api.sent().saved_at).toEqual(expect.any(String));
    expect(api.fetch.mock.calls[0][0]).toMatch(/\/assessment-drafts\/radio$/);
    expect(result.current.serverStatus).toEqual({ state: "saved", at: api.sent().saved_at });
  });

  it("a failed save says so, and the phone keeps its copy", async () => {
    server({ put: () => new Response("", { status: 500 }) });
    const { result } = auto();
    await flush();
    act(() => result.current.setState({ notes: "kept" }));
    await act(async () => void (await vi.advanceTimersByTimeAsync(3000)));
    expect(result.current.serverStatus).toEqual({ state: "failed" });
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual({ notes: "kept" });
  });

  it("a form filling in its own defaults isn't saved, and doesn't count as newer", async () => {
    // The assessment pages put the assessor's name in on load. That mustn't
    // send an empty form over the server's, or beat a newer server copy.
    localStorage.setItem(KEY, JSON.stringify({ notes: "old" }));
    localStorage.setItem(`${KEY}:saved_at`, EARLY);
    let answer!: (r: Response) => void;
    const api = server({ get: () => new Promise((r) => (answer = r)) });
    const { result } = auto();
    act(() => result.current.setState({ notes: "old" })); // same value again
    act(() => result.current.setState({ notes: "" })); // emptied: not work
    await act(async () => void (await vi.advanceTimersByTimeAsync(5000)));
    expect(api.calls("PUT")).toHaveLength(0);

    await act(async () => answer(new Response(JSON.stringify({ data: { notes: "newer" }, saved_at: LATE }))));
    await flush();
    expect(result.current.state).toEqual({ notes: "newer" });
    expect(result.current.restoredFromServer).toBe(true);
  });

  it("holds an auto-save until the server's copy has been checked", async () => {
    let answer!: (r: Response) => void;
    const api = server({ get: () => new Promise((r) => (answer = r)) });
    const { result } = auto();
    act(() => result.current.setState({ notes: "typed early" }));
    await act(async () => void (await vi.advanceTimersByTimeAsync(5000)));
    expect(api.calls("PUT")).toHaveLength(0);

    await act(async () => answer(new Response("{}", { status: 404 })));
    await flush();
    expect(api.calls("PUT")).toHaveLength(1);
    expect(api.sent().data).toEqual({ notes: "typed early" });
  });

  it("takes the server's copy when it was saved later than the phone's", async () => {
    localStorage.setItem(KEY, JSON.stringify({ notes: "phone" }));
    localStorage.setItem(`${KEY}:saved_at`, EARLY);
    server({ get: () => new Response(JSON.stringify({ data: { notes: "server" }, saved_at: LATE })) });
    const { result } = auto();
    await flush();
    expect(result.current.state).toEqual({ notes: "server" });
    expect(result.current.restoredFromServer).toBe(true);
    await act(async () => void (await vi.advanceTimersByTimeAsync(500)));
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual({ notes: "server" });
  });

  it("keeps the phone's copy when it was saved later than the server's", async () => {
    localStorage.setItem(KEY, JSON.stringify({ notes: "phone" }));
    localStorage.setItem(`${KEY}:saved_at`, LATE);
    server({ get: () => new Response(JSON.stringify({ data: { notes: "server" }, saved_at: EARLY })) });
    const { result } = auto();
    await flush();
    expect(result.current.state).toEqual({ notes: "phone" });
    expect(result.current.restoredFromServer).toBe(false);
  });

  it.each([
    ["errors", () => new Response("", { status: 500 })],
    ["can't be reached", () => Promise.reject(new TypeError("Failed to fetch"))],
  ])("when the server %s, the phone's copy stays", async (_, get) => {
    localStorage.setItem(KEY, JSON.stringify({ notes: "phone" }));
    server({ get: get as () => Response });
    const { result } = auto();
    await flush();
    expect(result.current.state).toEqual({ notes: "phone" });
    expect(result.current.draftRestored).toBe(true);
  });

  it("without a token, or without serverSave, nothing goes to the server", async () => {
    const api = server();
    const { result } = auto(null);
    const local = renderHook(() => useAssessmentDraft<Form>("radio", { notes: "" }, "nco@x", meaningful));
    act(() => result.current.setState({ notes: "x" }));
    act(() => local.result.current.setState({ notes: "y" }));
    await act(async () => void (await vi.advanceTimersByTimeAsync(5000)));
    expect(api.fetch).not.toHaveBeenCalled();
  });

  it("a clear the server didn't get is retried on the next load, before anything is restored", async () => {
    server({ del: () => new Response("", { status: 503 }) });
    const first = auto();
    await flush();
    let cleared: boolean | undefined;
    await act(async () => void (cleared = await first.result.current.clearDraft()));
    expect(cleared).toBe(false);
    first.unmount();

    const api = server({ get: () => new Response(JSON.stringify({ data: { notes: "submitted already" } })) });
    const second = auto();
    await flush();
    expect(api.calls("DELETE")).toHaveLength(1);
    expect(api.calls("GET")).toHaveLength(0);
    expect(second.result.current.state).toEqual({ notes: "" });
    expect(localStorage.getItem(`${KEY}:clear_pending`)).toBeNull();
  });

  it("a save that gets through after a failed clear cancels the retry", async () => {
    // New work saved since: the retry would otherwise wipe it next load.
    server({ del: () => new Response("", { status: 503 }) });
    const { result } = auto();
    await flush();
    await act(async () => void (await result.current.clearDraft()));
    server();
    act(() => result.current.setState({ notes: "new work" }));
    await act(async () => void (await vi.advanceTimersByTimeAsync(3000)));
    expect(localStorage.getItem(`${KEY}:clear_pending`)).toBeNull();
  });
});

/**
 * Stress: the ways a sheet in progress has gone missing, or could. A fake API
 * with a real store behind it, so each test checks what the server ends up
 * holding, not only what was sent.
 */
describe("useAssessmentDraft never loses work", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  type Stored = { data: any; saved_at: string | null };
  type Held = { body: Stored; release: () => void };

  /** A draft store like the API's. `hold` keeps each PUT unanswered (and
   *  unapplied) until the test releases it, to reorder arrivals. */
  function store({ hold = false, failPuts = 0, stored = null as null | Stored } = {}) {
    const state = { stored, failPuts, held: [] as Held[], puts: [] as RequestInit[], conflicts: 0 };
    const fetch = vi.fn(async (_url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      if (method === "GET")
        return state.stored
          ? new Response(JSON.stringify(state.stored))
          : new Response("{}", { status: 404 });
      if (method === "DELETE") {
        state.stored = null;
        return new Response("{}");
      }
      state.puts.push(init!);
      if (state.failPuts > 0) {
        state.failPuts--;
        throw new TypeError("Failed to fetch");
      }
      const body = JSON.parse(String(init!.body));
      // As the API: a save built on a copy that has since changed is refused.
      if ("base_saved_at" in body && body.base_saved_at !== (state.stored?.saved_at ?? null)) {
        state.conflicts++;
        return new Response(JSON.stringify({ detail: { draft: state.stored } }), { status: 409 });
      }
      if (!hold) {
        state.stored = body;
        return new Response("{}");
      }
      return new Promise<Response>((resolve) =>
        state.held.push({
          body,
          release: () => {
            state.stored = body;
            resolve(new Response("{}"));
          },
        })
      );
    });
    vi.stubGlobal("fetch", fetch);
    return state;
  }

  const tick = (ms = 0) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
  const open = (serverSave: "auto" | "manual" = "auto") =>
    renderHook(() =>
      useAssessmentDraft<Form>("radio", { notes: "" }, "nco@x", meaningful, { token: "tok", serverSave })
    );
  const leave = () => act(() => void window.dispatchEvent(new Event("pagehide")));

  it("a refresh straight after typing keeps the last keystroke on the phone", async () => {
    // A browser refresh doesn't unmount React, so only pagehide can save it.
    store();
    const { result } = open();
    await tick();
    act(() => result.current.setState({ notes: "last word" }));
    leave();
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual({ notes: "last word" });
  });

  it("a refresh before the auto-save timer still sends the sheet to the server", async () => {
    const api = store();
    const { result } = open();
    await tick();
    act(() => result.current.setState({ notes: "sent on the way out" }));
    leave();
    await tick();
    expect(api.stored?.data).toEqual({ notes: "sent on the way out" });
    // keepalive lets the request outlive the page.
    expect(api.puts.at(-1)!.keepalive).toBe(true);
  });

  it("leaving for another page before the auto-save still sends the sheet", async () => {
    const api = store();
    const { result, unmount } = open();
    await tick();
    act(() => result.current.setState({ notes: "navigated away" }));
    unmount();
    await tick();
    expect(api.stored?.data).toEqual({ notes: "navigated away" });
  });

  it("a save that failed is tried again by itself, without another change", async () => {
    const api = store({ failPuts: 2 });
    const { result } = open();
    await tick();
    act(() => result.current.setState({ notes: "bad signal" }));
    await tick(3000);
    expect(result.current.serverStatus).toEqual({ state: "failed" });
    await tick(60_000);
    expect(api.stored?.data).toEqual({ notes: "bad signal" });
    expect(result.current.serverStatus?.state).toBe("saved");
  });

  it("coming back online sends what the server is missing", async () => {
    const api = store({ failPuts: 1 });
    const { result } = open();
    await tick();
    act(() => result.current.setState({ notes: "offline work" }));
    await tick(3000);
    expect(api.stored).toBeNull();
    act(() => void window.dispatchEvent(new Event("online")));
    await tick();
    expect(api.stored?.data).toEqual({ notes: "offline work" });
  });

  it("on load, a phone copy newer than the server's is sent up without waiting for a change", async () => {
    // Marked offline, then refreshed: the server must catch up, or another
    // device (or a lost phone cache) gets the old sheet.
    localStorage.setItem(KEY, JSON.stringify({ notes: "newer on phone" }));
    localStorage.setItem(`${KEY}:saved_at`, "2026-11-04T19:30:00.000Z");
    const api = store({ stored: { data: { notes: "older" }, saved_at: "2026-11-04T19:00:00.000Z" } });
    open();
    await tick();
    expect(api.stored?.data).toEqual({ notes: "newer on phone" });
  });

  it("a slow save landing after a newer one can't put the older sheet back", async () => {
    const api = store({ hold: true });
    const { result } = open();
    await tick();
    act(() => result.current.setState({ notes: "first" }));
    await tick(3000);
    act(() => result.current.setState({ notes: "second" }));
    await tick(3000);
    // Answer every save sent so far newest first, as a flaky connection can,
    // until nothing is left waiting.
    for (let round = 0; round < 5 && api.held.length; round++) {
      const waiting = api.held.splice(0);
      for (const h of waiting.reverse()) await act(async () => h.release());
      await tick(3000);
    }
    expect(api.stored?.data).toEqual({ notes: "second" });
  });

  it("work on a phone whose clock is behind still beats the copy it loaded", async () => {
    // The server's copy came from a phone whose clock was ahead. New work
    // here must be stamped later, or a refresh with a failed save hands the
    // older server copy back over it.
    const ahead = new Date(Date.now() + 60 * 60_000).toISOString();
    store({ stored: { data: { notes: "from fast phone" }, saved_at: ahead } });
    const first = open();
    await tick();
    expect(first.result.current.state).toEqual({ notes: "from fast phone" });
    act(() => first.result.current.setState({ notes: "carried on here" }));
    await tick(500);
    expect(Date.parse(localStorage.getItem(`${KEY}:saved_at`)!)).toBeGreaterThan(Date.parse(ahead));
  });

  it("a manual sheet still sends unsent changes when the page is left", async () => {
    const api = store();
    const { result } = open("manual");
    await tick();
    act(() => result.current.setState({ notes: "mid-cadet" }));
    leave();
    await tick();
    expect(api.stored?.data).toEqual({ notes: "mid-cadet" });
  });

  it("an emptied sheet isn't sent on leaving, so a refresh can't wipe the server's copy", async () => {
    const api = store({ stored: { data: { notes: "keep me" }, saved_at: "2026-11-04T19:00:00.000Z" } });
    const { result } = open();
    await tick();
    act(() => result.current.setState({ notes: "" })); // a form resetting itself
    leave();
    await tick(10_000);
    expect(api.stored?.data).toEqual({ notes: "keep me" });
  });

  it("after leaving, a save that failed on the way out doesn't keep retrying", async () => {
    const api = store({ failPuts: 99 });
    const { result, unmount } = open();
    await tick();
    act(() => result.current.setState({ notes: "x" }));
    unmount();
    await tick(10 * 60_000);
    expect(api.puts).toHaveLength(1);
  });

  it("a clear sent while a save is still on its way stays cleared", async () => {
    const api = store({ hold: true });
    const { result } = open();
    await tick();
    act(() => result.current.setState({ notes: "submitted" }));
    await tick(3000);
    let cleared: Promise<boolean>;
    act(() => {
      result.current.setState({ notes: "" });
      cleared = result.current.clearDraft();
    });
    await act(async () => api.held.splice(0).forEach((h) => h.release()));
    expect(await cleared!).toBe(true);
    expect(api.stored).toBeNull();
  });

  it("two hundred quick edits end with the last one on the server and the phone", async () => {
    const api = store();
    const { result } = open();
    await tick();
    for (let i = 0; i < 200; i++) {
      act(() => result.current.setState({ notes: `edit ${i}` }));
      await tick(i % 7 === 0 ? 3100 : 40);
    }
    await tick(3000);
    expect(api.stored?.data).toEqual({ notes: "edit 199" });
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual({ notes: "edit 199" });
  });

  // ── an old tab or a second phone ───────────────────────────────────────────
  type Two = { a: string; b: string };
  const KEY2 = "assessment_draft_leadership_nco@x";
  const openTwo = () =>
    renderHook(() =>
      useAssessmentDraft<Two>("leadership", { a: "", b: "" }, "nco@x", (f) => !!(f.a || f.b), {
        token: "tok",
        serverSave: "auto",
      })
    );
  const T1 = "2026-11-04T19:00:00.000Z";
  const T2 = "2026-11-04T19:10:00.000Z";
  const T3 = "2026-11-04T19:20:00.000Z";

  it("an old tab can't save over newer work from another phone: both are kept", async () => {
    const api = store();
    const { result } = openTwo();
    await tick();
    act(() => result.current.setState({ a: "A1", b: "" }));
    await tick(3000);
    expect(api.stored?.data).toEqual({ a: "A1", b: "" });

    // Meanwhile another phone carries on with field b.
    api.stored = { data: { a: "A1", b: "B from the other phone" }, saved_at: "2099-01-01T00:00:00.000Z" };
    act(() => result.current.setState({ a: "A2", b: "" }));
    await tick(3000);

    expect(api.conflicts).toBe(1);
    expect(api.stored?.data).toEqual({ a: "A2", b: "B from the other phone" });
    expect(result.current.state).toEqual({ a: "A2", b: "B from the other phone" });
    expect(JSON.parse(localStorage.getItem(KEY2)!)).toEqual({ a: "A2", b: "B from the other phone" });
    expect(result.current.serverStatus?.state).toBe("saved");
  });

  it("a server copy cleared elsewhere while this phone had unsent work: the work goes back up", async () => {
    const api = store();
    const { result } = openTwo();
    await tick();
    act(() => result.current.setState({ a: "A1", b: "" }));
    await tick(3000);
    api.stored = null as Stored | null; // cleared on another device
    act(() => result.current.setState({ a: "A2", b: "" }));
    await tick(3000);
    expect(api.conflicts).toBe(1);
    expect((api.stored as Stored | null)?.data).toEqual({ a: "A2", b: "" });
  });

  it("on load, work here and work elsewhere since they last agreed are merged and sent up", async () => {
    // This phone: changed a after its last sync. The server: b changed since.
    localStorage.setItem(KEY2, JSON.stringify({ a: "A2", b: "" }));
    localStorage.setItem(`${KEY2}:saved_at`, T2);
    localStorage.setItem(`${KEY2}:synced`, JSON.stringify({ data: { a: "A1", b: "" }, saved_at: T1 }));
    const api = store({ stored: { data: { a: "A1", b: "B2" }, saved_at: T3 } });
    const { result } = openTwo();
    await tick();
    expect(result.current.state).toEqual({ a: "A2", b: "B2" });
    expect(api.stored?.data).toEqual({ a: "A2", b: "B2" });
    expect(api.conflicts).toBe(0);
  });

  it("on load, the server's newer copy wins when this phone has nothing unsent, whatever the clocks say", async () => {
    // The other phone's clock is behind, so its later work has an earlier time.
    localStorage.setItem(KEY2, JSON.stringify({ a: "A1", b: "" }));
    localStorage.setItem(`${KEY2}:saved_at`, T2);
    localStorage.setItem(`${KEY2}:synced`, JSON.stringify({ data: { a: "A1", b: "" }, saved_at: T2 }));
    store({ stored: { data: { a: "A1", b: "later work" }, saved_at: T1 } });
    const { result } = openTwo();
    await tick();
    expect(result.current.state).toEqual({ a: "A1", b: "later work" });
    expect(result.current.restoredFromServer).toBe(true);
  });

  it("a merge that can't read the server's copy keeps this phone's and keeps trying", async () => {
    const api = store();
    const { result } = renderHook(() =>
      useAssessmentDraft<Two>("leadership", { a: "", b: "" }, "nco@x", (f) => !!(f.a || f.b), {
        token: "tok",
        serverSave: "auto",
        merge: () => {
          throw new Error("unreadable");
        },
      })
    );
    await tick();
    act(() => result.current.setState({ a: "A1", b: "" }));
    await tick(3000);
    api.stored = { data: { a: "x", b: "y" }, saved_at: "2099-01-01T00:00:00.000Z" };
    act(() => result.current.setState({ a: "A2", b: "" }));
    await tick(3000);
    expect(result.current.state).toEqual({ a: "A2", b: "" });
    expect(result.current.serverStatus).toEqual({ state: "failed" });
    await tick(RETRY_MS);
    expect(api.conflicts).toBe(2); // tried again
    expect(JSON.parse(localStorage.getItem(KEY2)!)).toEqual({ a: "A2", b: "" });
  });

  it("on load, a server copy that has gone leaves this phone's copy alone", async () => {
    // Submitted on another phone, or lost in a database failover: this phone
    // can't tell which, and its copy may be the only one left. It stays
    // (offered back as a draft), and isn't sent back up until there's new work.
    localStorage.setItem(KEY2, JSON.stringify({ a: "A1", b: "" }));
    localStorage.setItem(`${KEY2}:saved_at`, T2);
    localStorage.setItem(`${KEY2}:synced`, JSON.stringify({ data: { a: "A1", b: "" }, saved_at: T2 }));
    const api = store();
    const first = openTwo();
    await tick(5000);
    expect(first.result.current.state).toEqual({ a: "A1", b: "" });
    expect(first.result.current.draftRestored).toBe(true);
    expect(JSON.parse(localStorage.getItem(KEY2)!)).toEqual({ a: "A1", b: "" });
    expect(api.puts).toHaveLength(0);
    first.unmount();

    // Still there, and still not sent, after another refresh.
    const second = openTwo();
    await tick(5000);
    expect(second.result.current.state).toEqual({ a: "A1", b: "" });
    expect(api.puts).toHaveLength(0);

    // Carrying on with it puts it back on the server.
    act(() => second.result.current.setState({ a: "A1", b: "more" }));
    await tick(3000);
    expect(api.stored?.data).toEqual({ a: "A1", b: "more" });
  });

  it("on load, unsent work here survives the server's copy having been cleared", async () => {
    localStorage.setItem(KEY2, JSON.stringify({ a: "A2", b: "" }));
    localStorage.setItem(`${KEY2}:saved_at`, T2);
    localStorage.setItem(`${KEY2}:synced`, JSON.stringify({ data: { a: "A1", b: "" }, saved_at: T1 }));
    const api = store();
    const { result } = openTwo();
    await tick();
    expect(result.current.state).toEqual({ a: "A2", b: "" });
    expect(api.stored?.data).toEqual({ a: "A2", b: "" });
  });

  it("released to the outbox, nothing more is sent until new work", async () => {
    const api = store();
    const { result, unmount } = open();
    await tick();
    act(() => result.current.setState({ notes: "queued" }));
    await tick(3000);
    const puts = api.puts.length;
    act(() => result.current.releaseToOutbox());
    leave();
    unmount();
    await tick(60_000);
    expect(api.puts).toHaveLength(puts);
    expect(api.stored?.data).toEqual({ notes: "queued" }); // kept for the outbox
    expect(localStorage.getItem(KEY)).toBeNull();
  });
});
