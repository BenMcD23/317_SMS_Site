// @vitest-environment jsdom
// "Tidy up list" on the inspection sheet: the typo merges it suggests, asking
// the AI for more, picking which to apply, and the API failing at each step.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

vi.mock("next-auth/react", () => ({ useSession: () => ({ data: null }), signIn: vi.fn() }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

import { InspectionCommentTidy } from "@/components/inspection-comment-tidy";

const TYPO = {
  region: "Beret / Headdress",
  type: "fault",
  into: "Beret not shaped",
  merge: ["beret not shapped"],
  count: 3,
  source: "rules",
};
const SAME_MEANING = {
  region: "Shoes",
  type: "fault",
  into: "Not bulled",
  merge: ["Shoes need polishing", "dull toecaps"],
  count: 9,
  source: "ai",
};

type Answer = { status?: number; body: unknown } | "offline";

/** Fake API: `rules` and `ai` answer the tidy call without and with the AI,
 *  `merge` the merge. Every call is recorded. */
function api({
  rules = { body: { suggestions: [TYPO], model: null, ai_error: null } } as Answer,
  ai = { body: { suggestions: [SAME_MEANING, TYPO], model: "m", ai_error: null } } as Answer,
  merge = { body: { changed: 4, sheets: 2 } } as Answer,
} = {}) {
  const fetch = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async (url, init) => {
    const path = new URL(url).pathname;
    const body = JSON.parse(String(init?.body ?? "{}"));
    const answer = path.endsWith("/merge") ? merge : body.ai ? ai : rules;
    if (answer === "offline") throw new TypeError("Failed to fetch");
    return new Response(JSON.stringify(answer.body), { status: answer.status ?? 200 });
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

const sent = (fetch: ReturnType<typeof api>, path: string) =>
  fetch.mock.calls
    .filter(([url]) => new URL(url).pathname === path)
    .map(([, init]) => JSON.parse(String(init?.body)));

async function openTidy(uniform: "blues" | "mtp" = "blues") {
  const onMerged = vi.fn();
  render(<InspectionCommentTidy uniform={uniform} token="tok" onMerged={onMerged} />);
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Tidy up list" }));
  return { user, onMerged, dialog: await screen.findByRole("dialog") };
}

describe("tidying the inspection comment list", () => {
  it("opens on the typo merges, ticked, without asking the AI", async () => {
    const fetch = api();
    const { dialog } = await openTidy("mtp");
    const list = await within(dialog).findByRole("list", { name: "Suggested merges" });
    expect(within(list).getByRole("checkbox", { name: /Beret not shaped/ })).toBeChecked();
    const keep = within(list).getByRole("group", { name: "Wording to keep for Beret not shaped" });
    expect(
      within(keep)
        .getAllByRole("button")
        .map((b) => b.textContent)
    ).toEqual(["Beret not shaped", "beret not shapped"]);
    expect(sent(fetch, "/inspections/comments/tidy")).toEqual([{ uniform: "mtp", ai: false }]);
    expect(within(dialog).getByText(/MTP comments/)).toBeInTheDocument();
  });

  it("merges only the ticked suggestions and passes them back for tonight's sheet", async () => {
    const fetch = api();
    const { user, dialog, onMerged } = await openTidy();
    await user.click(await within(dialog).findByRole("button", { name: "Find more with AI" }));
    const list = within(dialog).getByRole("list", { name: "Suggested merges" });
    // The AI's group arrives ticked and labelled as the AI's.
    const ai = await within(list).findByRole("checkbox", { name: /Not bulled/ });
    expect(ai).toBeChecked();
    expect(within(ai.closest("li")!).getByText("AI")).toBeInTheDocument();
    expect(sent(fetch, "/inspections/comments/tidy").at(-1)).toEqual({ uniform: "blues", ai: true });

    // The inspector disagrees with the typo fix (say), so only the AI's goes.
    await user.click(within(list).getByRole("checkbox", { name: /Beret not shaped/ }));
    await user.click(within(dialog).getByRole("button", { name: "Merge 1" }));

    const merge = { region: "Shoes", type: "fault", into: "Not bulled", merge: SAME_MEANING.merge };
    await waitFor(() => expect(onMerged).toHaveBeenCalledWith([merge]));
    expect(sent(fetch, "/inspections/comments/merge")).toEqual([{ uniform: "blues", merges: [merge] }]);
    expect(toast.success).toHaveBeenCalledWith("Merged 4 comments on 2 sheets");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("the most used spelling can be the typo, so another can be kept instead", async () => {
    const fetch = api({
      rules: {
        body: {
          suggestions: [{ ...TYPO, into: "Scuffed heals", merge: ["Scuffed heels", "scuffed heels"] }],
          model: null,
          ai_error: null,
        },
      },
    });
    const { user, dialog, onMerged } = await openTidy();
    const keep = await within(dialog).findByRole("group", { name: "Wording to keep for Scuffed heals" });
    expect(within(keep).getByRole("button", { name: "Scuffed heals" })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    await user.click(within(keep).getByRole("button", { name: "Scuffed heels" }));
    // The bold wording follows, and the ticked row is still the same row.
    expect(within(dialog).getByRole("checkbox", { name: /Scuffed heels/ })).toBeChecked();
    await user.click(within(dialog).getByRole("button", { name: "Merge 1" }));

    const merge = {
      region: "Beret / Headdress",
      type: "fault",
      into: "Scuffed heels",
      merge: ["Scuffed heals", "scuffed heels"],
    };
    await waitFor(() => expect(onMerged).toHaveBeenCalledWith([merge]));
    expect(sent(fetch, "/inspections/comments/merge")).toEqual([{ uniform: "blues", merges: [merge] }]);
  });

  it("an untick survives asking the AI", async () => {
    api();
    const { user, dialog } = await openTidy();
    await user.click(await within(dialog).findByRole("checkbox", { name: /Beret not shaped/ }));
    await user.click(within(dialog).getByRole("button", { name: "Find more with AI" }));
    await within(dialog).findByRole("checkbox", { name: /Not bulled/ });
    expect(within(dialog).getByRole("checkbox", { name: /Beret not shaped/ })).not.toBeChecked();
    // Asked once is enough: the list won't change by asking again.
    expect(within(dialog).getByRole("button", { name: "Find more with AI" })).toBeDisabled();
  });

  it("with nothing ticked there's nothing to merge", async () => {
    const fetch = api();
    const { user, dialog } = await openTidy();
    await user.click(await within(dialog).findByRole("checkbox", { name: /Beret not shaped/ }));
    expect(within(dialog).getByRole("button", { name: "Merge" })).toBeDisabled();
    expect(sent(fetch, "/inspections/comments/merge")).toEqual([]);
  });

  it("nothing to tidy says so, and offers the AI", async () => {
    api({
      rules: { body: { suggestions: [], model: null, ai_error: null } },
      ai: { body: { suggestions: [], model: "m", ai_error: null } },
    });
    const { user, dialog } = await openTidy();
    expect(await within(dialog).findByText("Nothing to tidy")).toBeInTheDocument();
    expect(within(dialog).getByText(/The AI can look/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Find more with AI" }));
    expect(
      await within(dialog).findByText("Every comment on the list is its own fault.")
    ).toBeInTheDocument();
  });

  it("the AI being down still shows the typo fixes, and says why", async () => {
    api({ ai: { body: { suggestions: [TYPO], model: null, ai_error: "every model failed" } } });
    const { user, dialog } = await openTidy();
    await user.click(await within(dialog).findByRole("button", { name: "Find more with AI" }));
    expect(await within(dialog).findByRole("status")).toHaveTextContent(
      /only typo fixes are shown.*every model failed/
    );
    expect(within(dialog).getByRole("checkbox", { name: /Beret not shaped/ })).toBeChecked();
  });

  it("the list failing to load shows the API's message", async () => {
    api({ rules: { status: 403, body: { detail: "Staff only" } } });
    const { dialog } = await openTidy();
    expect(await within(dialog).findByText("Staff only")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Find more with AI" })).toBeDisabled();
  });

  it("no signal says the server couldn't be reached", async () => {
    api({ rules: "offline" });
    const { dialog } = await openTidy();
    expect(await within(dialog).findByText("Server unreachable.")).toBeInTheDocument();
  });

  it("a failed merge keeps the dialog open and toasts the reason", async () => {
    api({ merge: { status: 400, body: { detail: '"x" is in two merges with different wordings' } } });
    const { user, dialog, onMerged } = await openTidy();
    await user.click(await within(dialog).findByRole("button", { name: "Merge 1" }));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('"x" is in two merges with different wordings')
    );
    expect(onMerged).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("validation errors read as text, not [object Object]", async () => {
    api({ merge: { status: 422, body: { detail: [{ msg: "Give the wording to keep" }] } } });
    const { user, dialog } = await openTidy();
    await user.click(await within(dialog).findByRole("button", { name: "Merge 1" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Give the wording to keep"));
  });
});
