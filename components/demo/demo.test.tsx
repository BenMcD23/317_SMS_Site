// @vitest-environment jsdom
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({ signIn: vi.fn() }));
vi.mock("next-auth/react", () => auth);
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams("callbackUrl=%2Fcheck-in"),
}));

import LoginPage from "@/app/login/page";
import { DemoBanner } from "@/components/demo/demo-banner";
import { renderWithQuery } from "@/tests/render-with-query";

const PEOPLE = [
  { id: "sam-sample", name: "Sam Sample", rank: "CI", role: "staff" },
  { id: "nina-dummy", name: "Nina Dummy", rank: "Cpl", role: "nco" },
];

/** What /api/demo answers: whether it's a demo, then the names. */
function api(status: () => Response, names: () => Response = () => Response.json(PEOPLE)) {
  const fake = vi.fn(async (_url: string, init?: RequestInit) =>
    init?.method === "POST" ? names() : status()
  );
  vi.stubGlobal("fetch", fake);
  return fake;
}
const on = () => Response.json({ demo: true });
const off = () => Response.json({ demo: false });

beforeEach(() => auth.signIn.mockReset());

async function enterPasscode(text = "blue-hangar-317") {
  await userEvent.type(await screen.findByLabelText("Demo passcode"), text);
  await userEvent.click(screen.getByRole("button", { name: "Show names" }));
}

describe("the demo sign-in", () => {
  it("shows no names, Google or dev buttons until the passcode is in", async () => {
    api(on);
    renderWithQuery(<LoginPage />);
    expect(await screen.findByLabelText("Demo passcode")).toBeInTheDocument();
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["Show names"]);
    expect(screen.getByRole("button", { name: "Show names" })).toBeDisabled();
  });

  it("clicking your name signs you in as you, to the page you came for", async () => {
    const fetched = api(on);
    renderWithQuery(<LoginPage />);
    await enterPasscode();
    await userEvent.click(await screen.findByRole("button", { name: "Cpl Nina Dummy" }));
    expect(JSON.parse(fetched.mock.lastCall![1]!.body as string)).toEqual({ passcode: "blue-hangar-317" });
    expect(auth.signIn).toHaveBeenCalledWith("credentials", {
      person: "nina-dummy",
      passcode: "blue-hangar-317",
      redirectTo: "/check-in",
    });
  });

  it("groups people by role and leaves out a group with nobody in it", async () => {
    api(on);
    renderWithQuery(<LoginPage />);
    await enterPasscode();
    expect(await screen.findByRole("region", { name: "NCOs" })).toHaveTextContent("Nina Dummy");
    expect(screen.getByRole("region", { name: "Staff" })).toHaveTextContent("Sam Sample");
    expect(screen.queryByRole("region", { name: "SNCOs" })).toBeNull();
  });

  it.each([
    ["a wrong passcode", () => Response.json({ detail: "no" }, { status: 403 }), /passcode isn't right/],
    ["too many tries", () => Response.json({ error: "slow" }, { status: 429 }), /isn't answering/],
    ["the API down", () => Response.json({ error: "down" }, { status: 503 }), /isn't answering/],
    ["an error page", () => new Response("<html>", { status: 502 }), /isn't answering/],
    ["an answer that isn't a list", () => Response.json({ detail: "?" }), /isn't answering/],
    [
      "no signal",
      () => {
        throw new TypeError("Failed to fetch");
      },
      /Check your signal/,
    ],
  ])("%s says so and lets them try again", async (_what, names, message) => {
    api(on, names);
    renderWithQuery(<LoginPage />);
    await enterPasscode();
    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    expect(screen.getByRole("button", { name: "Show names" })).toBeEnabled();
  });
});

describe("outside a demo", () => {
  it.each([
    ["it isn't one", off],
    ["the check fails", () => new Response("", { status: 503 })],
  ])("the usual sign-in shows when %s", async (_what, status) => {
    api(status);
    renderWithQuery(<LoginPage />);
    expect(await screen.findByRole("button", { name: "Continue with Google" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Demo passcode")).toBeNull();
  });

  it("a production build never asks", () => {
    vi.stubEnv("NODE_ENV", "production");
    const fetched = api(on);
    renderWithQuery(<LoginPage />);
    expect(screen.getByRole("button", { name: "Continue with Google" })).toBeInTheDocument();
    expect(fetched).not.toHaveBeenCalled();
  });
});

describe("the demo banner", () => {
  it("says it's a demo and not to type in anything real", async () => {
    api(on);
    renderWithQuery(<DemoBanner />);
    expect(await screen.findByRole("note")).toHaveTextContent(/Demo\..*Don't type in real passwords/);
  });

  it("stays away on the live site and the ordinary preview", async () => {
    const fetched = api(off);
    renderWithQuery(<DemoBanner />);
    await waitFor(() => expect(fetched).toHaveBeenCalled());
    expect(screen.queryByRole("note")).toBeNull();
  });
});
