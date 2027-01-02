import fs from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { canAccess } from "@/lib/access";
import { pageFile } from "@/tests/page-file";
import { OWNER_EMAIL } from "@/lib/config";
import {
  breadcrumbsFor,
  flattenLinks,
  isGroup,
  isGroupActive,
  activeMobileTab,
  isLinkActive,
  mobileTabsFor,
  NAV_SECTIONS,
  visibleSections,
} from "@/lib/navigation";

const ALL_LINKS = flattenLinks(NAV_SECTIONS);
const hrefs = (role: string | undefined, email?: string) =>
  flattenLinks(visibleSections(role, email)).map((l) => l.href);

describe("the site map", () => {
  it.each(ALL_LINKS.map((l) => [l.href]))("%s is a real page", (href) => {
    const page = pageFile(href);
    expect(fs.existsSync(page), `${page} missing — the sidebar would 404`).toBe(true);
  });

  it.each(NAV_SECTIONS.filter((s) => s.label).map((s) => [s.label!, s]))(
    "%s pages have addresses under the section",
    (label, section) => {
      const prefix = `/${label.toLowerCase().replaceAll(" ", "-")}/`;
      for (const link of flattenLinks([section])) expect(link.href.startsWith(prefix), link.href).toBe(true);
    }
  );

  it("lists every page once", () => {
    const all = ALL_LINKS.map((l) => l.href);
    expect(new Set(all).size).toBe(all.length);
  });

  it("never has an empty group", () => {
    for (const section of NAV_SECTIONS) {
      for (const item of section.items) if (isGroup(item)) expect(item.links.length).toBeGreaterThan(0);
    }
  });
});

describe("visibleSections", () => {
  it("only ever shows links the middleware will let through", () => {
    for (const role of ["staff", "snco", "nco", undefined]) {
      for (const href of hrefs(role, "someone@317atc.co.uk")) expect(canAccess(role, href)).toBe(true);
    }
  });

  it("gives staff more than SNCOs, and SNCOs more than NCOs", () => {
    // A cadet's own way in to something staff reach elsewhere (holidays, which
    // staff see on the NCO dashboard) is the one thing a cadet has that staff don't.
    const cadetOnly = ALL_LINKS.filter((l) => l.hideForStaff).map((l) => l.href);
    const staff = hrefs("staff");
    const snco = hrefs("snco");
    const nco = hrefs("nco");
    expect(nco.every((h) => snco.includes(h))).toBe(true);
    expect(snco.filter((h) => !cadetOnly.includes(h)).every((h) => staff.includes(h))).toBe(true);
    expect(staff.length).toBeGreaterThan(snco.length);
  });

  it("puts the adult SNCOs' tools together in an SNCO section for staff", () => {
    const snco = visibleSections("staff", "someone@317atc.co.uk").find((s) => s.label === "SNCO");
    expect(snco?.items.map((i) => (isGroup(i) ? i.label : i.href))).toEqual([
      "/snco/nco-dashboard",
      "/snco/discipline",
      "/snco/inspection-scores",
      "/snco/appraisals",
      "/snco/staff-notes",
    ]);
  });

  it.each(["snco", "nco"])("a cadet %s gets the whole Training section and no SNCO one", (role) => {
    const sections = visibleSections(role, "c@317atc.co.uk");
    expect(sections.some((s) => s.label === "SNCO")).toBe(false);
    const training = sections.find((s) => s.label === "Training");
    expect(training?.items.map((i) => (isGroup(i) ? i.label : i.href))).toEqual([
      "/training/classifications",
      "/training/plan",
      "/training/progress",
      "/training/qr-codes",
      "/training/drill",
    ]);
    expect(breadcrumbsFor("/training/drill").map((c) => c.label)).toEqual(["Training", "Drill"]);
  });

  it("keeps the discipline log and NCO dashboard from every cadet", () => {
    for (const role of ["snco", "nco", undefined]) {
      expect(hrefs(role)).not.toContain("/snco/discipline");
      expect(hrefs(role)).not.toContain("/snco/nco-dashboard");
      expect(hrefs(role)).not.toContain("/snco/inspection-scores");
    }
  });

  it("lists holidays for the NCOs who book them, and leaves staff to the NCO dashboard", () => {
    expect(hrefs("nco")).toContain("/nco-team/holidays");
    expect(hrefs("snco")).toContain("/nco-team/holidays");
    expect(hrefs("staff")).not.toContain("/nco-team/holidays");
    expect(hrefs("staff")).toContain("/snco/nco-dashboard");
  });

  it("lists the Catalogue under Stores for staff and nobody else", () => {
    expect(hrefs("staff")).toContain("/stores/catalogue");
    for (const role of ["snco", "nco", undefined]) expect(hrefs(role)).not.toContain("/stores/catalogue");
    expect(breadcrumbsFor("/stores/catalogue").map((c) => c.label)).toEqual(["Stores", "Catalogue"]);
  });

  it("hides owner-only links from everyone but the owner", () => {
    const ownerOnly = ALL_LINKS.filter((l) => l.ownerOnly).map((l) => l.href);
    const sectionOwnerOnly = NAV_SECTIONS.filter((s) => s.ownerOnly).flatMap((s) =>
      flattenLinks([s]).map((l) => l.href)
    );
    const gated = [...ownerOnly, ...sectionOwnerOnly];
    expect(gated.length).toBeGreaterThan(0);
    expect(hrefs("staff", "other@317atc.co.uk").some((h) => gated.includes(h))).toBe(false);
    expect(gated.every((h) => hrefs("staff", OWNER_EMAIL.toUpperCase()).includes(h))).toBe(true);
  });

  it("hides the OC dashboard unless the API says this is the OC", () => {
    expect(hrefs("staff", "oc@317atc.co.uk")).not.toContain("/oc");
    expect(hrefs("staff", "oc@317atc.co.uk")).not.toContain("/oc/custom");
    const ocLinks = flattenLinks(visibleSections("staff", "oc@317atc.co.uk", true)).map((l) => l.href);
    expect(ocLinks).toContain("/oc");
    expect(ocLinks).toContain("/oc/leaving");
    expect(ocLinks).toContain("/oc/custom");
  });

  it("puts the OC dashboard and leaving process together under an OC group", () => {
    const groups = visibleSections("staff", "oc@317atc.co.uk", true).flatMap((s) => s.items.filter(isGroup));
    const oc = groups.find((g) => g.label === "OC");
    expect(oc?.links.map((l) => l.href)).toEqual([
      "/oc",
      "/oc/custom",
      "/oc/nco-chart",
      "/oc/leaving",
      "/oc/staff",
    ]);
    // Nobody else gets an empty OC group.
    const others = visibleSections("staff", "other@317atc.co.uk").flatMap((s) => s.items.filter(isGroup));
    expect(others.some((g) => g.label === "OC")).toBe(false);
  });

  it("the old leaving page is gone, and staff is the OC's alone", () => {
    expect(hrefs("staff", OWNER_EMAIL)).not.toContain("/cadets/leaving");
    expect(hrefs("staff", "other@317atc.co.uk")).not.toContain("/oc/staff");
  });

  it("drops empty sections and groups entirely", () => {
    for (const section of visibleSections("nco", "n@x")) {
      expect(section.items.length).toBeGreaterThan(0);
      for (const item of section.items) if (isGroup(item)) expect(item.links.length).toBeGreaterThan(0);
    }
  });
});

describe("active state", () => {
  it("matches whole segments and treats / as exact", () => {
    expect(isLinkActive("/", "/")).toBe(true);
    expect(isLinkActive("/cadets", "/")).toBe(false);
    // The OC dashboard link shouldn't light up on the leaving page beneath it.
    expect(isLinkActive("/oc", "/oc", true)).toBe(true);
    expect(isLinkActive("/oc/leaving", "/oc", true)).toBe(false);
    expect(isLinkActive("/oc/leaving", "/oc")).toBe(true);
    expect(isLinkActive("/cadets/audit", "/cadets/audit")).toBe(true);
    expect(isLinkActive("/cadets/audit/x", "/cadets/audit")).toBe(true);
    expect(isLinkActive("/cadets/auditing", "/cadets/audit")).toBe(false);
  });

  it("a group is active when any child is", () => {
    const group = NAV_SECTIONS.flatMap((s) => s.items).find(isGroup)!;
    expect(isGroupActive(group.links[0].href, group)).toBe(true);
    expect(isGroupActive("/nowhere", group)).toBe(false);
  });
});

describe("breadcrumbsFor", () => {
  it("names the trail to an exact page with no link on the last crumb", () => {
    const crumbs = breadcrumbsFor("/stores/uniform/stock");
    expect(crumbs.map((c) => c.label)).toEqual(["Stores", "Uniform", "Stock"]);
    expect(crumbs[crumbs.length - 1].href).toBeUndefined();
  });

  it("links the nearest ancestor for a deeper page", () => {
    const crumbs = breadcrumbsFor("/stores/uniform/stock/BOX-A");
    expect(crumbs[crumbs.length - 1]).toEqual({ label: "Stock", href: "/stores/uniform/stock" });
  });

  it("trails a cadet or staff record back to its list, with the list linked", () => {
    expect(breadcrumbsFor("/cadets/2100003")).toEqual([
      { label: "Cadets" },
      { label: "Overview", href: "/cadets/overview" },
    ]);
    expect(breadcrumbsFor("/oc/staff/12")).toEqual([{ label: "OC" }, { label: "Staff", href: "/oc/staff" }]);
    // Real pages under /cadets keep their own trail, not the record fallback.
    expect(breadcrumbsFor("/cadets/audit").map((c) => c.label)).toEqual(["Cadets", "Audit"]);
  });

  it("knows unlisted pages and gives up on unknown ones", () => {
    expect(breadcrumbsFor("/settings")).toEqual([{ label: "Settings" }]);
    expect(breadcrumbsFor("/definitely/not/a/page")).toEqual([]);
  });

  it("picks the deepest match, not the first", () => {
    const crumbs = breadcrumbsFor("/cadets/audit");
    expect(crumbs[crumbs.length - 1].label).toBe("Audit");
  });
});

describe("mobile tab bar", () => {
  const labels = (role: string | undefined) => mobileTabsFor(role).map((t) => t.label);

  it.each([
    [
      "staff",
      [
        "Home",
        "Cadets",
        "Check-in",
        "Stock",
        "Orders",
        "Badges",
        "Stats",
        "Committee",
        "Scrapers",
        "Training",
        "Programme",
        "Attendance",
        "Marking",
      ],
    ],
    [
      "snco",
      [
        "Home",
        "Check-in",
        "Plans",
        "Inspect",
        "Leadership",
        "Radio",
        "Space",
        "Results",
        "Stats",
        "Programme",
        "Holidays",
        "Comments",
        "Training",
        "Drill",
      ],
    ],
    [
      "nco",
      [
        "Home",
        "Check-in",
        "Plans",
        "Leadership",
        "Radio",
        "Space",
        "Results",
        "Stats",
        "Programme",
        "Holidays",
        "Comments",
        "Training",
        "Drill",
      ],
    ],
  ])("%s gets its parade-night tabs", (role, expected) => {
    expect(labels(role)).toEqual(expected);
  });

  it.each(["staff", "snco", "nco"])("every %s tab is a real page the role can open", (role) => {
    for (const tab of mobileTabsFor(role)) {
      expect(canAccess(role, tab.href), tab.href).toBe(true);
      expect(fs.existsSync(pageFile(tab.href)), tab.href).toBe(true);
    }
  });

  it("an NCO never gets the inspection sheet they can't use", () => {
    expect(mobileTabsFor("nco").map((t) => t.href)).not.toContain("/assessments/inspection");
  });

  it("a signed-out or unknown role gets only Home", () => {
    expect(labels(undefined)).toEqual(["Home"]);
    expect(labels("cadet")).toEqual(["Home"]);
  });

  it.each([
    ["staff", "/", "Home"],
    ["staff", "/cadets/1234", "Cadets"],
    ["staff", "/cadets/recruits", "Cadets"],
    ["staff", "/assessments/moi", "Marking"],
    ["staff", "/stores/badges/stock", "Badges"],
    ["staff", "/stores/badges/orders", "Orders"],
    ["staff", "/stores/catalogue", "Stock"],
    ["staff", "/training/sessions", "Training"],
    ["staff", "/comms/texts", null],
    ["nco", "/assessments/results", "Results"],
    ["nco", "/nco-team/session-plans/12", "Plans"],
    ["nco", "/settings", null],
    ["nco", "/nco-team/holidays", "Holidays"],
    // "/" only matches itself, or every page would light Home.
    ["staff", "/oc", null],
    ["staff", "/training/drill", "Training"],
    ["nco", "/training/drill", "Drill"],
    ["nco", "/training/plan", "Training"],
  ])("%s on %s lights %s", (role, pathname, expected) => {
    expect(activeMobileTab(pathname, mobileTabsFor(role))?.label ?? null).toBe(expected);
  });
});
