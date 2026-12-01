// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { TheoryBoard } from "@/components/classifications/board";
import type { CadetProgress, TheorySubject } from "@/lib/theory";

const SESSION = {
  data: { id_token: "tok", role: "staff", user: { email: "staff@317atc.co.uk" } },
  status: "authenticated",
  update: () => Promise.resolve(null),
};
vi.mock("next-auth/react", () => ({ useSession: () => SESSION, signIn: vi.fn(), signOut: vi.fn() }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

const SUBJECTS: TheorySubject[] = [
  { key: "radio", name: "Blue Radio", category: "Badges", parts: 1 },
  { key: "nav", name: "Basic Navigation", category: "Leading", parts: 3 },
  { key: "pof", name: "Principles of Flight", category: "Leading", parts: 3 },
  { key: "airnav", name: "Air Navigation", category: "Senior/Master", parts: 3 },
  { key: "custom_x", name: "Knots", category: "Fieldcraft", parts: 2, custom: true },
];

function cadet(cin: number, last: string, over: Partial<CadetProgress> = {}): CadetProgress {
  return {
    cin,
    first_name: "Sam",
    last_name: last,
    rank: "Cdt",
    flight: "A",
    classification: "First Class Cadet",
    subjects: {},
    ...over,
  };
}

const ROSTER = [
  cadet(1, "Halfway", { subjects: { nav: { lessons: [1, 2], taught: false, passed: false } } }),
  cadet(2, "Assigned", {
    flight: "B",
    subjects: { nav: { lessons: [1, 2, 3], taught: true, passed: false, exam: "enrolled" } },
  }),
  cadet(3, "Resit", {
    rank: "Cpl",
    subjects: {
      nav: { lessons: [1, 2, 3], taught: true, passed: false, exam: "failed" },
      pof: { lessons: [1, 2, 3], taught: true, passed: false },
    },
  }),
  cadet(4, "Senior", {
    classification: "Leading Cadet",
    subjects: {
      nav: { lessons: [], taught: false, passed: true },
      pof: { lessons: [], taught: false, passed: true },
    },
  }),
  cadet(5, "Junior", { classification: null }),
];

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function api({
  progress = () => json(ROSTER),
  lessons = () => json(SUBJECTS),
  mark = () => json({ changed: 1 }),
}: { progress?: () => Response; lessons?: () => Response; mark?: () => Response } = {}) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) =>
    init?.method === "POST" ? mark() : url.includes("/lessons") ? lessons() : progress()
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function renderBoard() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <TheoryBoard kind="classifications" />
    </QueryClientProvider>
  );
}

const section = (name: string) => screen.getByRole("region", { name: new RegExp(`^${name}`) });

describe("Classification board", () => {
  it("puts each cadet under the classification they're working towards", async () => {
    api();
    renderBoard();
    await screen.findByText("Halfway, Sam");

    const leading = section("Leading");
    expect(within(leading).getByText("Halfway, Sam")).toBeVisible();
    expect(within(leading).getByText("3 cadets")).toBeVisible();
    // A Leading Cadet has passed Leading, so he's under Senior/Master instead.
    expect(within(leading).queryByText("Senior, Sam")).toBeNull();
    expect(within(section("Senior/Master")).getByText("Senior, Sam")).toBeVisible();
    // Not yet First Class: on neither.
    expect(screen.queryByText("Junior, Sam")).toBeNull();
  });

  it("shows only classification subjects, not badge theory or staff's own", async () => {
    api();
    renderBoard();
    await screen.findByText("Halfway, Sam");
    expect(screen.getAllByRole("columnheader", { name: "Basic Navigation" })).toHaveLength(1);
    expect(screen.queryByRole("columnheader", { name: "Blue Radio" })).toBeNull();
    expect(screen.queryByRole("columnheader", { name: "Knots" })).toBeNull();
    expect(screen.queryByRole("region", { name: /Badges|Fieldcraft/ })).toBeNull();
  });

  it("the exam box says assigned, failed, ready or not ready", async () => {
    api();
    renderBoard();
    await screen.findByText("Halfway, Sam");

    expect(
      screen.getByRole("button", {
        name: "Sam Halfway, Basic Navigation: Lessons 1, 2 of 3. Not ready for the exam",
      })
    ).toBeVisible();
    expect(
      screen.getByRole("button", {
        name: "Sam Assigned, Basic Navigation: Lessons 1, 2, 3 of 3. Exam assigned",
      })
    ).toBeVisible();
    expect(
      screen.getByRole("button", { name: /Sam Resit, Basic Navigation: .*Exam failed, resit due/ })
    ).toBeVisible();
    expect(
      screen.getByRole("button", {
        name: /Sam Resit, Principles of Flight: .*Ready for the exam, not assigned/,
      })
    ).toBeVisible();
  });

  it("a passed subject has nothing to tick", async () => {
    api({
      progress: () =>
        json([cadet(1, "Mixed", { subjects: { nav: { lessons: [], taught: false, passed: true } } })]),
    });
    renderBoard();
    expect(await screen.findByRole("img", { name: "Sam Mixed, Basic Navigation: Passed" })).toBeVisible();
    expect(screen.queryByRole("button", { name: /Sam Mixed, Basic Navigation/ })).toBeNull();
  });

  it("shows each cadet's rank beside their name", async () => {
    api();
    renderBoard();
    const row = (await screen.findByText("Resit, Sam")).closest("tr")!;
    expect(within(row).getByText("Cpl")).toBeVisible();
  });

  it("narrows by flight and by name, and says so when a section empties", async () => {
    api();
    const user = userEvent.setup();
    renderBoard();
    await screen.findByText("Halfway, Sam");

    await user.click(screen.getByRole("radio", { name: "B Flight" }));
    expect(screen.queryByText("Halfway, Sam")).toBeNull();
    expect(screen.getByText("Assigned, Sam")).toBeVisible();
    expect(within(section("Senior/Master")).getByText("Nobody here matches.")).toBeVisible();

    await user.click(screen.getByRole("radio", { name: "All" }));
    await user.type(screen.getByRole("textbox", { name: "Search cadets" }), "half");
    expect(screen.getByText("Halfway, Sam")).toBeVisible();
    expect(screen.queryByText("Assigned, Sam")).toBeNull();
  });

  it("ticking a lesson records it", async () => {
    const fetchMock = api();
    const user = userEvent.setup();
    renderBoard();

    await user.click(await screen.findByRole("button", { name: /Sam Halfway, Basic Navigation/ }));
    await user.click(await screen.findByRole("checkbox", { name: "Lesson 3" }));
    await waitFor(() =>
      expect(
        fetchMock.mock.calls
          .filter(([, i]) => i?.method === "POST")
          .map(([, i]) => JSON.parse(String(i!.body)))
      ).toEqual([{ cadet_cins: [1], lessons: [{ key: "nav", part: 3 }], completed: true }])
    );
  });

  it("a refused save shows the API's reason", async () => {
    api({ mark: () => json({ detail: "No matching cadets found." }, 400) });
    const user = userEvent.setup();
    renderBoard();
    await user.click(await screen.findByRole("button", { name: /Sam Halfway, Basic Navigation/ }));
    await user.click(await screen.findByRole("checkbox", { name: "Lesson 3" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("No matching cadets found."));
  });

  it("a section nobody's working on says so", async () => {
    api({ progress: () => json([ROSTER[0]]) });
    renderBoard();
    expect(
      await within(await screen.findByRole("region", { name: /^Senior\/Master/ })).findByText(
        "Nobody's working towards Senior/Master just now."
      )
    ).toBeVisible();
  });

  it.each([
    ["progress", { progress: () => json({ detail: "Database unavailable" }, 500) }],
    ["subjects", { lessons: () => json({ detail: "Database unavailable" }, 500) }],
  ])("a 500 loading the %s shows an error instead of crashing", async (_, over) => {
    api(over);
    renderBoard();
    expect(await screen.findByText("Couldn't load the board")).toBeVisible();
    expect(screen.getByText("Database unavailable")).toBeVisible();
  });

  it("an error body where the roster should be says there are no cadets", async () => {
    api({ progress: () => json({ detail: "odd" }) });
    renderBoard();
    expect(await screen.findByText("No cadets on the roster")).toBeVisible();
  });
});

const SECTIONS = [
  { id: null, name: "Badges", built_in: true, can_add: true, subjects: 1 },
  { id: null, name: "Leading", built_in: true, can_add: false, subjects: 3 },
  { id: 7, name: "Fieldcraft", built_in: false, can_add: true, subjects: 1 },
];

function badgeApi(over: { save?: () => Response; progress?: () => Response } = {}) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST" && url.includes("/subjects"))
      return (over.save ?? (() => json({ key: "custom_first_aid", name: "First Aid" }, 201)))();
    if (init?.method === "POST") return json({ changed: 1 });
    if (url.includes("/sections")) return json(SECTIONS);
    if (url.includes("/lessons")) return json(SUBJECTS);
    return (over.progress ?? (() => json(ROSTER)))();
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function renderBadges() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <TheoryBoard kind="badges" />
    </QueryClientProvider>
  );
}

describe("Badge theory board", () => {
  it("shows badge theory and staff's sections, never the classification syllabus", async () => {
    badgeApi();
    renderBadges();
    await screen.findByRole("region", { name: /^Badges/ });
    expect(screen.getByRole("columnheader", { name: "Blue Radio" })).toBeVisible();
    expect(within(section("Fieldcraft")).getByRole("columnheader", { name: "Knots" })).toBeVisible();
    expect(screen.queryByRole("region", { name: /^Leading|^Senior/ })).toBeNull();
    expect(screen.queryByRole("columnheader", { name: "Basic Navigation" })).toBeNull();
  });

  it("is open to every cadet, juniors too, with no exam box", async () => {
    badgeApi();
    renderBadges();
    const badges = await screen.findByRole("region", { name: /^Badges/ });
    expect(within(badges).getByText("Junior, Sam")).toBeVisible();
    expect(screen.getByRole("button", { name: "Sam Junior, Blue Radio: Not started" })).toBeVisible();
    expect(screen.queryByText(/Ready for the exam/)).toBeNull();
  });

  it("a held badge is green and has nothing to tick", async () => {
    badgeApi({
      progress: () =>
        json([cadet(1, "Holder", { subjects: { radio: { lessons: [], taught: false, passed: true } } })]),
    });
    renderBadges();
    // Holding the only badge in Badges takes them off it; Fieldcraft still lists them.
    expect(
      await screen.findByText("Everyone has these, or there's nothing in this section yet.")
    ).toBeVisible();
    expect(within(section("Fieldcraft")).getByText("Holder, Sam")).toBeVisible();
  });

  it("adding a badge saves it with its lessons into Badges", async () => {
    const fetchMock = badgeApi();
    const user = userEvent.setup();
    renderBadges();
    await screen.findByRole("region", { name: /^Badges/ });

    await user.click(screen.getByRole("button", { name: "Add a badge" }));
    const dialog = await screen.findByRole("dialog", { name: "Add a badge" });
    await user.type(within(dialog).getByLabelText("What's taught"), "First Aid");
    const lessons = within(dialog).getByRole("spinbutton");
    await user.clear(lessons);
    await user.type(lessons, "3");
    await user.click(within(dialog).getByRole("button", { name: /Add|Save|Make/ }));

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("First Aid added"));
    const sent = fetchMock.mock.calls.find(
      ([u, i]) => i?.method === "POST" && String(u).includes("/subjects")
    );
    expect(JSON.parse(String(sent![1]!.body))).toEqual({
      name: "First Aid",
      section: "Badges",
      parts: 3,
      active: true,
    });
  });

  it("a refused badge shows the API's reason in the dialog", async () => {
    badgeApi({ save: () => json({ detail: "There's already one called First Aid." }, 409) });
    const user = userEvent.setup();
    renderBadges();
    await screen.findByRole("region", { name: /^Badges/ });

    await user.click(screen.getByRole("button", { name: "Add a badge" }));
    const dialog = await screen.findByRole("dialog", { name: "Add a badge" });
    await user.type(within(dialog).getByLabelText("What's taught"), "First Aid");
    await user.click(within(dialog).getByRole("button", { name: /Add|Save|Make/ }));
    expect(await within(dialog).findByText("There's already one called First Aid.")).toBeVisible();
  });
});
