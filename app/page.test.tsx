// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { signIn } from "next-auth/react";

import HomePage from "@/app/page";

const sessionFor = (role: string) => ({
  data: { id_token: "tok", role, user: { email: `${role}@317atc.co.uk`, name: "Nat NCO" } },
  status: "authenticated",
  update: () => Promise.resolve(null),
});
// One stable object per role: pages key effects on the session.
const SESSIONS = { nco: sessionFor("nco"), staff: sessionFor("staff") };
let SESSION = SESSIONS.nco;
vi.mock("next-auth/react", () => ({
  useSession: () => SESSION,
  signIn: vi.fn(),
  signOut: vi.fn(),
}));

const current = {
  total_cadets: 20,
  by_flight: { A: 12, B: 8 },
  by_age: {},
  by_rank: { Cadet: 17, Cpl: 3 },
  by_classification: {},
  badges: { first_aid: { None: 15, Blue: 5 } },
};
const award = {
  cin: 1,
  name: "Zoë Ó Briain",
  flight: "A",
  junior: false,
  badge: "first_aid",
  level: "Blue",
  date: "2026-10-01",
};

function stubApi(routes: Record<string, [unknown, number?]>) {
  const fetch = vi.fn((url: string) => {
    const hit = Object.entries(routes).find(([path]) => String(url).includes(path));
    const [body, status] = hit?.[1] ?? [{ detail: "not stubbed" }, 404];
    return Promise.resolve(new Response(JSON.stringify(body), { status: status ?? 200 }));
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

async function renderDashboard() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    render(
      <QueryClientProvider client={client}>
        <HomePage />
      </QueryClientProvider>
    );
  });
  for (let i = 0; i < 5; i++) await act(async () => void (await new Promise((r) => setTimeout(r, 0))));
}

beforeEach(() => {
  SESSION = SESSIONS.nco;
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 9, 7, 20, 0) });
});
afterEach(() => {
  vi.useRealTimers();
});

describe("dashboard", () => {
  it("links to the stats page from the header and the badge summary", async () => {
    stubApi({ "/stats/current": [current], "/stats/awards": [[]] });
    await renderDashboard();
    expect(screen.getByRole("link", { name: "Squadron stats" }).getAttribute("href")).toBe("/stats");
    expect(screen.getByRole("link", { name: "Trends and filters" }).getAttribute("href")).toBe("/stats");
  });

  it("leaves a dead session to the header's check, which knows to ask for consent", async () => {
    // The page's own re-auth ran first and asked Google silently, which never
    // returns a new grant: the user was bounced to Google again every hour.
    const dead = { ...SESSIONS.nco.data, error: "RefreshTokenExpired" };
    SESSION = { ...SESSIONS.nco, data: dead };
    stubApi({ "/stats/current": [current], "/stats/awards": [[]] });
    await renderDashboard();
    expect(signIn).not.toHaveBeenCalled();
  });

  it("summarises badges without fetching the history the stats page charts", async () => {
    const fetch = stubApi({ "/stats/current": [current], "/stats/awards": [[]] });
    await renderDashboard();
    expect(
      screen.getByRole("listitem", { name: /First Aid: 5 of 20 cadets hold it \(5 Blue\)/ })
    ).toBeTruthy();
    expect(fetch.mock.calls.some(([url]) => String(url).includes("/stats/history"))).toBe(false);
  });

  it("shows the last month's awards", async () => {
    const fetch = stubApi({ "/stats/current": [current], "/stats/awards": [[award]] });
    await renderDashboard();
    expect(screen.getByText("Zoë Ó Briain")).toBeTruthy();
    expect(screen.getByText("Blue First Aid")).toBeTruthy();
    expect(fetch.mock.calls.some(([url]) => String(url).includes("/stats/awards?days=30"))).toBe(true);
  });

  it("says so when nobody gained a badge this month", async () => {
    stubApi({ "/stats/current": [current], "/stats/awards": [[]] });
    await renderDashboard();
    expect(screen.getByText("No badges gained this month.")).toBeTruthy();
  });

  it("an error body where the awards list was expected doesn't crash the page", async () => {
    stubApi({ "/stats/current": [current], "/stats/awards": [{ detail: "boom" }, 500] });
    await renderDashboard();
    expect(screen.getByText("Cadets on strength")).toBeTruthy();
    expect(screen.getByText("No badges gained this month.")).toBeTruthy();
  });

  it("doesn't repeat the sidebar's links as a Tools list", async () => {
    SESSION = SESSIONS.staff;
    stubApi({ "/stats/current": [current], "/stats/awards": [[]], "/stores/badges/to-give": [[]] });
    await renderDashboard();
    expect(screen.getByRole("heading", { level: 1, name: "Dashboard" })).toBeInTheDocument();
    expect(screen.queryByText("Bader Scrapers")).toBeNull();
    expect(screen.queryByText("JI/AO Generator")).toBeNull();
  });

  it("shows staff the badges still to give out", async () => {
    SESSION = SESSIONS.staff;
    const toGive = {
      orderId: "1",
      itemId: "7",
      badgeName: "Radio – Bronze",
      cadetName: "Amy Adams",
      cadetCin: 1,
      orderedAt: "2026-09-01T18:00:00",
      stage: "in_hand",
    };
    stubApi({ "/stats/current": [current], "/stats/awards": [[]], "/stores/badges/to-give": [[toGive]] });
    await renderDashboard();
    expect(screen.getByRole("heading", { name: "Badges to give out" })).toBeTruthy();
    expect(screen.getByRole("link", { name: /Amy Adams/ }).textContent).toContain("In stores");
  });

  it("doesn't ask for badge orders on an NCO's dashboard, which the API would refuse", async () => {
    const fetch = stubApi({ "/stats/current": [current], "/stats/awards": [[]] });
    await renderDashboard();
    expect(screen.queryByRole("heading", { name: "Badges to give out" })).toBeNull();
    expect(fetch.mock.calls.some(([url]) => String(url).includes("/stores/badges/to-give"))).toBe(false);
  });
});
