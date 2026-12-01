// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next-auth/react", () => ({ signIn: vi.fn() }));

import { API_BASE } from "@/lib/config";
import {
  deleteEntry,
  disciplinePayload,
  disciplineSchema,
  editEntry,
  logEntry,
  type DisciplineForm,
} from "@/lib/discipline";

const TODAY = "2026-12-01";

function form(overrides: Partial<DisciplineForm> = {}): DisciplineForm {
  return {
    cadetCin: 10,
    cadetName: "Amy Able",
    incidentDate: "2026-11-30",
    description: "Phone out during drill",
    actionTaken: "",
    ...overrides,
  };
}

function errors(values: DisciplineForm) {
  const result = disciplineSchema(TODAY).safeParse(values);
  return result.success ? {} : Object.fromEntries(result.error.issues.map((i) => [i.path[0], i.message]));
}

describe("the log form", () => {
  it("takes a cadet, a day up to today and what happened, with the action optional", () => {
    expect(errors(form())).toEqual({});
    expect(errors(form({ incidentDate: TODAY }))).toEqual({});
  });

  it("asks for the cadet before anything is logged", () => {
    expect(errors(form({ cadetCin: 0 }))).toEqual({ cadetCin: "Choose the cadet" });
  });

  it("won't log something that hasn't happened yet", () => {
    expect(errors(form({ incidentDate: "2026-12-02" }))).toEqual({
      incidentDate: "Choose today or an earlier day",
    });
    expect(errors(form({ incidentDate: "" })).incidentDate).toBe("Enter the date it happened");
  });

  it("needs words in 'what happened', not just spaces", () => {
    expect(errors(form({ description: "   " }))).toEqual({ description: "Say what happened" });
  });

  it("sends a blank action as null, so the entry reads 'No action yet'", () => {
    expect(disciplinePayload(form({ actionTaken: "  " })).action_taken).toBeNull();
    expect(disciplinePayload(form({ description: "  x  ", actionTaken: " Parents told " }))).toEqual({
      cadet_cin: 10,
      incident_date: "2026-11-30",
      description: "x",
      action_taken: "Parents told",
    });
  });
});

describe("the write calls", () => {
  let calls: { url: string; method: string; body: unknown }[];
  beforeEach(() => {
    calls = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit = {}) => {
        calls.push({
          url,
          method: init.method ?? "GET",
          body: init.body ? JSON.parse(String(init.body)) : null,
        });
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      })
    );
  });

  it("hit the discipline endpoints with the API's field names", async () => {
    const body = disciplinePayload(form());
    await logEntry("t", body);
    await editEntry("t", 5, body);
    await deleteEntry("t", 5);
    expect(calls.map((c) => [c.method, c.url])).toEqual([
      ["POST", `${API_BASE}/discipline`],
      ["PUT", `${API_BASE}/discipline/5`],
      ["DELETE", `${API_BASE}/discipline/5`],
    ]);
    expect(calls[0].body).toEqual({
      cadet_cin: 10,
      incident_date: "2026-11-30",
      description: "Phone out during drill",
      action_taken: null,
    });
  });

  it("reject with the API's own reason", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ detail: "You can only edit entries you logged" }), { status: 403 })
      )
    );
    await expect(editEntry("t", 5, disciplinePayload(form()))).rejects.toThrow(
      "You can only edit entries you logged"
    );
  });

  it("an unreachable API says so rather than throwing a TypeError at the user", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("Failed to fetch");
      })
    );
    await expect(logEntry("t", disciplinePayload(form()))).rejects.toThrow("Server unreachable.");
  });
});
