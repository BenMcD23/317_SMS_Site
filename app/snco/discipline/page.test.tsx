// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { renderWithQuery } from "@/tests/render-with-query";

const toast = vi.hoisted(() => Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

// One stable object, like the real hook.
const SESSION = vi.hoisted(() => ({
  data: { id_token: "tok", role: "staff", user: { email: "staff@317atc.co.uk" } },
  status: "authenticated",
}));
vi.mock("next-auth/react", () => ({ useSession: () => SESSION, signIn: vi.fn() }));

import DisciplinePage from "@/app/snco/discipline/page";
import { API_BASE } from "@/lib/config";
import type { DisciplineEntry } from "@/lib/discipline";

function entry(overrides: Partial<DisciplineEntry>): DisciplineEntry {
  return {
    id: 1,
    cadet_cin: 10,
    cadet_name: "Cadet Amy Able",
    flight: "A",
    incident_date: "2026-11-04T00:00:00",
    description: "Phone out during drill",
    action_taken: "Spoken to after parade",
    logged_by: "Sam Staff",
    is_mine: true,
    can_change: true,
    created_at: "2026-11-04T21:00:00",
    updated_at: null,
    ...overrides,
  };
}

const ENTRIES = [
  entry({ id: 1 }),
  entry({
    id: 2,
    cadet_cin: 11,
    cadet_name: "Corporal Siobhán Ó Briain",
    flight: "B",
    description: "Unkind comments in the crew room",
    action_taken: null,
    logged_by: "Sarah Hughes",
    is_mine: false,
    can_change: false,
  }),
];
const AMY = { cin: 10, first_name: "Amy", last_name: "Able", rank: "Cdt", flight: "A" };

type Call = { url: string; method: string; body: unknown };

/** The API: the log, the cadet search, and whatever a write should answer. */
function stubApi({
  list = () => new Response(JSON.stringify({ entries: ENTRIES })),
  write = () => new Response(JSON.stringify(entry({ id: 3 })), { status: 201 }),
}: { list?: () => Response; write?: () => Response } = {}) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const method = init.method ?? "GET";
      calls.push({ url, method, body: init.body ? JSON.parse(String(init.body)) : null });
      if (url.startsWith(`${API_BASE}/cadets/search`)) return new Response(JSON.stringify([AMY]));
      if (method === "GET") return list();
      return write();
    })
  );
  return calls;
}

beforeEach(() => {
  // cmdk and Radix measure and scroll; jsdom does neither.
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
  Element.prototype.scrollIntoView = vi.fn();
});

describe("Discipline Log", () => {
  it("shows each entry with the cadet, what happened and what was done", async () => {
    stubApi();
    renderWithQuery(<DisciplinePage />);
    const list = await screen.findByRole("list", { name: "Discipline entries" });
    const [amy, siobhan] = within(list).getAllByRole("listitem");
    expect(within(amy).getByRole("link", { name: "Cadet Amy Able" })).toHaveAttribute("href", "/cadets/10");
    expect(within(amy).getByText("Spoken to after parade")).toBeInTheDocument();
    expect(within(amy).getByText(/Logged by you/)).toBeInTheDocument();
    // Non-ASCII names come through untouched.
    expect(within(siobhan).getByText("Corporal Siobhán Ó Briain")).toBeInTheDocument();
    expect(within(siobhan).getByText("No action yet")).toBeInTheDocument();
  });

  it("only offers edit and delete on entries you can change", async () => {
    stubApi();
    renderWithQuery(<DisciplinePage />);
    await screen.findByRole("list", { name: "Discipline entries" });
    expect(screen.getByRole("button", { name: "Edit entry about Cadet Amy Able" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Edit entry about Corporal/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Delete entry about Corporal/ })).toBeNull();
  });

  it("'No action yet' narrows the list to the entries still waiting", async () => {
    const user = userEvent.setup();
    stubApi();
    renderWithQuery(<DisciplinePage />);
    await user.click(await screen.findByRole("radio", { name: "No action yet 1" }));
    const list = screen.getByRole("list", { name: "Discipline entries" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(1);
    expect(within(list).queryByText("Cadet Amy Able")).toBeNull();
  });

  it("an empty log says how to start rather than showing a blank page", async () => {
    stubApi({ list: () => new Response(JSON.stringify({ entries: [] })) });
    renderWithQuery(<DisciplinePage />);
    expect(await screen.findByText("No entries yet")).toBeInTheDocument();
  });

  it("an error from the API is an error, not an empty log", async () => {
    stubApi({
      list: () => new Response(JSON.stringify({ detail: "Database unavailable" }), { status: 500 }),
    });
    renderWithQuery(<DisciplinePage />);
    expect(await screen.findByText("Database unavailable")).toBeInTheDocument();
    expect(screen.queryByText("No entries yet")).toBeNull();
  });

  it("a 200 with an error body where the list should be doesn't crash the page", async () => {
    stubApi({ list: () => new Response(JSON.stringify({ detail: "odd" })) });
    renderWithQuery(<DisciplinePage />);
    expect(await screen.findByText("No entries yet")).toBeInTheDocument();
  });

  it("logs an entry for the chosen cadet, with a blank action sent as none", async () => {
    const user = userEvent.setup();
    const calls = stubApi();
    renderWithQuery(<DisciplinePage />);
    await user.click(await screen.findByRole("button", { name: "Log an entry" }));
    await user.click(screen.getByRole("combobox", { name: "Search cadet" }));
    await user.type(screen.getByPlaceholderText("Type a name…"), "amy");
    await user.click(await screen.findByText("Cdt Amy Able"));
    await user.type(screen.getByLabelText("What happened"), "Phone out again");
    await user.click(screen.getByRole("button", { name: "Log entry" }));

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Entry logged"));
    const post = calls.find((c) => c.method === "POST")!;
    expect(post.url).toBe(`${API_BASE}/discipline`);
    expect(post.body).toMatchObject({ cadet_cin: 10, description: "Phone out again", action_taken: null });
  });

  it("won't send an entry with no cadet or no description, and says what's missing", async () => {
    const user = userEvent.setup();
    const calls = stubApi();
    renderWithQuery(<DisciplinePage />);
    await user.click(await screen.findByRole("button", { name: "Log an entry" }));
    await user.click(screen.getByRole("button", { name: "Log entry" }));
    expect(await screen.findByText("Say what happened")).toBeInTheDocument();
    expect(screen.getByText("Choose the cadet")).toBeInTheDocument();
    expect(calls.some((c) => c.method === "POST")).toBe(false);
  });

  it("a refused save keeps the dialog open with the API's reason", async () => {
    const user = userEvent.setup();
    stubApi({
      write: () => new Response(JSON.stringify({ detail: "No cadet with CIN 10" }), { status: 404 }),
    });
    renderWithQuery(<DisciplinePage />);
    await user.click(await screen.findByRole("button", { name: "Edit entry about Cadet Amy Able" }));
    // Editing starts from the entry as it stands.
    expect(screen.getByLabelText("What happened")).toHaveValue("Phone out during drill");
    expect(screen.getByLabelText("Date it happened")).toHaveValue("2026-11-04");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("No cadet with CIN 10")).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("deletes only after you confirm", async () => {
    const user = userEvent.setup();
    const calls = stubApi({ write: () => new Response(JSON.stringify({ ok: true })) });
    renderWithQuery(<DisciplinePage />);
    await user.click(await screen.findByRole("button", { name: "Delete entry about Cadet Amy Able" }));
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);
    const confirm = await screen.findByRole("dialog", { name: "Are you sure?" });
    await user.click(within(confirm).getByRole("button", { name: "Confirm" }));
    await waitFor(() =>
      expect(calls.find((c) => c.method === "DELETE")?.url).toBe(`${API_BASE}/discipline/1`)
    );
  });
});
