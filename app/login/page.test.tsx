// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({ signIn: vi.fn() }));
vi.mock("next-auth/react", () => auth);
const search = vi.hoisted(() => ({ value: "" }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(search.value) }));

import LoginPage from "@/app/login/page";
import { renderWithQuery } from "@/tests/render-with-query";

// Not the demo, which has its own sign-in (components/demo/demo.test.tsx).
beforeEach(() => vi.stubGlobal("fetch", async () => Response.json({ demo: false })));

function open(query: string) {
  search.value = query;
  renderWithQuery(<LoginPage />);
}

describe("login page", () => {
  it.each([
    ["the page they came for", "?callbackUrl=%2Fsession-plans%2F3", "/session-plans/3"],
    ["the dashboard with no callback", "", "/"],
    ["the dashboard, not another site", "?callbackUrl=https%3A%2F%2Fevil.example", "/"],
  ])("signing in goes to %s", async (_what, query, redirectTo) => {
    open(query);
    await userEvent.click(await screen.findByRole("button", { name: "Continue with Google" }));
    // prompt=consent is what gets a refresh token; without it they're back here in an hour.
    expect(auth.signIn).toHaveBeenLastCalledWith("google", { redirectTo }, { prompt: "consent" });
  });

  it("says nothing when nothing has gone wrong", () => {
    open("");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it.each([
    ["AccessDenied", /isn't in the staff or NCO teams/],
    ["AccessCheckFailed", /couldn't check your access/],
    ["Configuration", /didn't finish/],
    ["<b>anything</b>", /didn't finish/],
  ])("explains a sign-in that ended in %s", (code, message) => {
    open(`?error=${encodeURIComponent(code)}`);
    expect(screen.getByRole("alert")).toHaveTextContent(message);
  });
});
