import fs from "node:fs";

import { describe, expect, it } from "vitest";

import { movedPath, PAGE_REDIRECTS } from "@/lib/moved-pages";
import { pageFile } from "@/tests/page-file";

describe("movedPath", () => {
  it.each([
    ["/training", "/training/classifications"],
    ["/recruits/12", "/cadets/recruits/12"],
    ["/attendance", "/squadron/attendance"],
    ["/attendance/reports/2026-11-25", "/nco-team/parade-reports/2026-11-25"],
    ["/attendance/ncos", "/snco/nco-dashboard"],
    ["/session-plans/4/edit", "/nco-team/session-plans/4/edit"],
    ["/staff/overview", "/oc/staff"],
    ["/staff/12", "/oc/staff/12"],
    ["/tools/scraper/vp-sync", "/data/scrapers/vp-sync"],
  ])("%s is now %s", (from, to) => {
    expect(movedPath(from)).toBe(to);
  });

  it.each(["/", "/stats", "/training/plan", "/usage-policy", "/stores/uniform/orders"])(
    "leaves %s alone",
    (path) => {
      expect(movedPath(path)).toBe(path);
    }
  );
});

describe("redirects", () => {
  // Folders with pages under them and none of their own, before and after.
  const bare = ["/applications", "/form-generators"];
  const plain = PAGE_REDIRECTS.filter((r) => !r.source.includes(":") && !bare.includes(r.source));

  it.each(plain.map((r) => [r.source, r.destination]))("%s lands on a real page", (_source, destination) => {
    expect(fs.existsSync(pageFile(destination)), destination).toBe(true);
  });

  it("never redirects to an address that moves again", () => {
    for (const r of plain) expect(movedPath(r.destination), r.source).toBe(r.destination);
  });

  it("never redirects a page that still exists", () => {
    for (const r of plain) {
      expect(fs.existsSync(pageFile(r.source)), r.source).toBe(false);
    }
  });
});
