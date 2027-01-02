// @vitest-environment jsdom
// The Training area: its own sidebar section whose parts (the classification
// board, the lesson plan, badge theory progress, QR codes) are separate pages
// under one header with tabs, staff only, with the old Classifications and
// Classification Day URLs sent to the right part.
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import TrainingLayout from "@/app/training/(board)/layout";
import { canAccess } from "@/lib/access";
import { breadcrumbsFor, flattenLinks, activeMobileTab, mobileTabsFor, NAV_SECTIONS } from "@/lib/navigation";
import { PAGE_REDIRECTS } from "@/lib/moved-pages";

const path = vi.hoisted(() => ({ current: "/training/classifications" }));
vi.mock("next/navigation", () => ({ usePathname: () => path.current }));

function renderAt(pathname: string) {
  path.current = pathname;
  return render(
    <TrainingLayout>
      <p>page body</p>
    </TrainingLayout>
  );
}

const TAB_HREFS = {
  Classifications: "/training/classifications",
  "Lesson plan": "/training/plan",
  "Theory progress": "/training/progress",
  "QR codes": "/training/qr-codes",
};

describe("Training tabs", () => {
  it("are links to each part, in order, with the page under them", () => {
    renderAt("/training/classifications");
    const nav = screen.getByRole("navigation", { name: "Training" });
    const links = within(nav).getAllByRole("link");
    expect(links.map((l) => [l.textContent, l.getAttribute("href")])).toEqual(Object.entries(TAB_HREFS));
    expect(screen.getByRole("heading", { name: "Training" })).toBeInTheDocument();
    expect(screen.getByText("page body")).toBeInTheDocument();
  });

  it.each(Object.entries(TAB_HREFS))("%s is the current tab on its own page", (label, href) => {
    renderAt(href);
    const nav = screen.getByRole("navigation", { name: "Training" });
    const current = within(nav)
      .getAllByRole("link")
      .filter((l) => l.getAttribute("aria-current") === "page");
    expect(current.map((l) => l.textContent)).toEqual([label]);
  });
});

describe("who can open it", () => {
  it.each([
    ["staff", true],
    ["snco", true],
    ["nco", true],
  ])("%s → %s, on every part", (role, allowed) => {
    for (const href of Object.values(TAB_HREFS)) expect(canAccess(role, href)).toBe(allowed);
  });
});

describe("navigation", () => {
  it("is its own sidebar section, a link per part", () => {
    const section = NAV_SECTIONS.find((s) => s.label === "Training");
    expect(flattenLinks([section!]).map((l) => l.href)).toEqual([
      ...Object.values(TAB_HREFS),
      "/training/drill",
    ]);
    const hrefs = flattenLinks(NAV_SECTIONS).map((l) => l.href);
    for (const old of [
      // Taken off for now (sessions, catch-ups, fieldcraft, tasks & kit, programme links).
      "/training/sessions",
      "/training/catch-ups",
      "/training/fieldcraft",
      "/training/tasks",
      "/training/links",
      // Gone for good.
      "/training/nights",
      "/cadets/classifications",
      "/cadets/theory",
      "/session-planner",
      "/session-planner/bank",
    ]) {
      expect(hrefs).not.toContain(old);
    }
  });

  it("names the area in the breadcrumbs on every part", () => {
    expect(breadcrumbsFor("/training/classifications")).toEqual([
      { label: "Training" },
      { label: "Classifications" },
    ]);
    expect(breadcrumbsFor("/training/plan")).toEqual([{ label: "Training" }, { label: "Lesson Plan" }]);
  });

  it("lights the phone's Training tab", () => {
    expect(activeMobileTab("/training/plan", mobileTabsFor("staff"))?.label).toBe("Training");
  });
});

/** Where Next would send a request, by the redirects' own rules (first match wins). */
function redirectFor(pathname: string, query: Record<string, string> = {}): string | undefined {
  const hit = PAGE_REDIRECTS.find(
    (r) => r.source === pathname && ("has" in r ? r.has.every((h) => query[h.key] === h.value) : true)
  );
  return hit?.destination;
}

describe("old Classifications links", () => {
  it("Classification Day goes to the lesson plan, which is what it was", async () => {
    const { default: config } = await import("@/next.config");
    const redirects = await config.redirects!();
    expect(redirects.find((r) => r.source === "/cadets/classification-day")?.destination).toBe(
      "/training/plan"
    );
  });

  it.each([
    [{}, "/training/classifications"],
    [{ tab: "progress" }, "/training/progress"],
    // The Record tab became a button on Progress before this move.
    [{ tab: "record" }, "/training/progress"],
    [{ tab: "qr" }, "/training/qr-codes"],
    [{ tab: "nonsense" }, "/training/classifications"],
  ])("?%o goes to %s", (query, destination) => {
    expect(redirectFor("/cadets/classifications", query)).toBe(destination);
  });
});
