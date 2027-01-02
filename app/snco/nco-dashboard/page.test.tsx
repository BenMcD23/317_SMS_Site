// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { renderWithQuery } from "@/tests/render-with-query";

// One stable object, like the real hook.
const SESSION = vi.hoisted(() => ({
  data: { id_token: "tok", role: "staff", user: { email: "staff@317atc.co.uk" } },
  status: "authenticated",
}));
vi.mock("next-auth/react", () => ({ useSession: () => SESSION, signIn: vi.fn() }));

import NcoDashboardPage from "@/app/snco/nco-dashboard/page";
import NcoHolidaysPage from "@/app/nco-team/holidays/page";
import { API_BASE } from "@/lib/config";

const ATTENDANCE = {
  from: "2026-11-01",
  to: "2026-11-30",
  ncos: [
    {
      cin: 1,
      name: "Amy Able",
      rank: "Cpl",
      nights: [{ date: "2026-11-04", registerType: "Parade Night", status: "Present", state: "present" }],
    },
  ],
};

const HOLIDAY = {
  id: 7,
  date_from: "2099-08-01T00:00:00",
  date_to: "2099-08-07T00:00:00",
  reason: "Family holiday",
  booked_by_name: "Sgt Ben Baker",
  booked_by_email: "ben@example.com",
  created_at: "2026-11-01T10:00:00",
  cancelled: false,
  cancelled_at: null,
  cancelled_by_name: null,
  is_mine: false,
  can_cancel: true,
  can_edit: false,
  on_calendar: true,
};

function holidays(overrides: Record<string, unknown> = {}) {
  return {
    holidays: [HOLIDAY],
    is_staff: true,
    can_book: false,
    calendar_configured: true,
    min_notice_days: 0,
    earliest_booking_date: null,
    ...overrides,
  };
}

function stubApi({
  attendance = () => new Response(JSON.stringify(ATTENDANCE)),
  holidayList = () => new Response(JSON.stringify(holidays())),
}: { attendance?: () => Response; holidayList?: () => Response } = {}) {
  const fetch = vi.fn(async (url: string) => {
    if (url.startsWith(`${API_BASE}/attendance/ncos`)) return attendance();
    if (url.startsWith(`${API_BASE}/nco-holidays`)) return holidayList();
    return new Response("{}", { status: 404 });
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

describe("NCO Dashboard", () => {
  it("opens on the NCO team's attendance, one heading for the page", async () => {
    const fetch = stubApi();
    renderWithQuery(<NcoDashboardPage />);
    expect(screen.getByRole("heading", { level: 1, name: "NCO Dashboard" })).toBeInTheDocument();
    expect(await screen.findByText("Amy Able")).toBeInTheDocument();
    expect(fetch).toHaveBeenCalledWith(
      expect.stringContaining(`${API_BASE}/attendance/ncos?from=`),
      expect.anything()
    );
    // The per-NCO page's own title has gone with it; the dashboard has the only h1.
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
  });

  it("the Holidays tab lists who's booked time off, with nothing to book for staff", async () => {
    const user = userEvent.setup();
    stubApi();
    renderWithQuery(<NcoDashboardPage />);
    await user.click(screen.getByRole("tab", { name: "Holidays" }));
    expect(await screen.findByText("Sgt Ben Baker")).toBeInTheDocument();
    expect(screen.getByText("Family holiday")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Book Holiday/ })).toBeNull();
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
  });

  it("an attendance outage is an error on that tab, and holidays still load", async () => {
    const user = userEvent.setup();
    stubApi({
      attendance: () => new Response(JSON.stringify({ detail: "Database unavailable" }), { status: 500 }),
    });
    renderWithQuery(<NcoDashboardPage />);
    expect(await screen.findByText("Database unavailable")).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: "Holidays" }));
    expect(await screen.findByText("Sgt Ben Baker")).toBeInTheDocument();
  });

  it("a holidays error says so rather than claiming nobody's booked", async () => {
    const user = userEvent.setup();
    stubApi({
      holidayList: () => new Response(JSON.stringify({ detail: "Calendar lookup failed" }), { status: 502 }),
    });
    renderWithQuery(<NcoDashboardPage />);
    await user.click(screen.getByRole("tab", { name: "Holidays" }));
    expect(await screen.findByText("Calendar lookup failed")).toBeInTheDocument();
    expect(screen.queryByText("No holidays booked")).toBeNull();
  });

  it("an empty NCO team says where the team comes from", async () => {
    stubApi({ attendance: () => new Response(JSON.stringify({ from: null, to: null, ncos: [] })) });
    renderWithQuery(<NcoDashboardPage />);
    expect(await screen.findByText(/Nobody holds an NCO rank/)).toBeInTheDocument();
  });
});

describe("NCO Holidays (the NCOs' own page)", () => {
  it("still has its own heading and the Book Holiday button for an NCO", async () => {
    stubApi({
      holidayList: () => new Response(JSON.stringify(holidays({ is_staff: false, can_book: true }))),
    });
    renderWithQuery(<NcoHolidaysPage />);
    expect(await screen.findByRole("heading", { level: 1, name: "NCO Holidays" })).toBeInTheDocument();
    expect((await screen.findAllByRole("button", { name: /Book Holiday/ })).length).toBeGreaterThan(0);
  });
});
