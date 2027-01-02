import { describe, expect, it } from "vitest";

import { canAccess } from "@/lib/access";

describe("canAccess", () => {
  it("lets staff reach everything", () => {
    for (const path of ["/", "/stores/uniform/orders", "/assessments/inspection", "/data/usage", "/oc"]) {
      expect(canAccess("staff", path)).toBe(true);
    }
  });

  it.each([
    "/",
    "/assessments",
    "/assessments/leadership",
    "/assessments/results",
    "/nco-team/session-plans",
    "/nco-team/session-plans/12/edit",
    "/nco-team/check-in",
    "/nco-team/holidays",
    "/nco-team/comments",
    "/training/drill",
    "/training",
    "/training/classifications",
    "/training/plan",
    "/training/progress",
    "/training/qr-codes",
    "/settings",
    "/stats",
    "/nco-team/parade-reports",
    "/nco-team/parade-reports/2026-11-25",
  ])("lets NCOs and SNCOs reach %s", (path) => {
    expect(canAccess("nco", path)).toBe(true);
    expect(canAccess("snco", path)).toBe(true);
  });

  it.each([
    "/cadets",
    "/cadets/123",
    "/cadets/activity-logs",
    "/cadets/activity-logs/123",
    "/squadron/applications/staff-cadets",
    "/squadron/applications/adult-staff",
    "/stores",
    "/comms/texts",
    "/squadron/committee-requests",
    "/oc",
    "/data/backups",
    "/assistant",
    // Staff's own notes about the NCOs: never theirs to read.
    "/snco/staff-notes",
    "/snco/staff-notes/2100001",
    "/snco/appraisals",
    // The squadron attendance page carries staff registers; only the reports are theirs.
    "/squadron/attendance",
    "/squadron/attendance/ncos",
    "/nco-team/parade-reports/settings",
    // The adult SNCOs' tools: "SNCO" there is staff, never a cadet SNCO.
    "/snco/discipline",
    "/snco/nco-dashboard",
    "/snco/inspection-scores",
  ])("keeps NCOs and SNCOs out of %s", (path) => {
    expect(canAccess("nco", path)).toBe(false);
    expect(canAccess("snco", path)).toBe(false);
  });

  it("gives inspections to SNCOs but not NCOs", () => {
    expect(canAccess("snco", "/assessments/inspection")).toBe(true);
    expect(canAccess("snco", "/assessments/inspection/history")).toBe(true);
    expect(canAccess("nco", "/assessments/inspection")).toBe(false);
  });

  it("leaves the parade report list to staff", () => {
    expect(canAccess("staff", "/nco-team/parade-reports/settings")).toBe(true);
  });

  it("keeps the MOI sheet to staff", () => {
    expect(canAccess("staff", "/assessments/moi")).toBe(true);
    expect(canAccess("snco", "/assessments/moi")).toBe(false);
    expect(canAccess("nco", "/assessments/moi")).toBe(false);
    expect(canAccess(undefined, "/assessments/moi")).toBe(false);
    // the other assessment sheets stay as they were
    expect(canAccess("nco", "/assessments/radio")).toBe(true);
    expect(canAccess("snco", "/assessments/space")).toBe(true);
  });

  it("matches whole path segments, not prefixes", () => {
    // "/settings-export" is not under "/settings".
    expect(canAccess("nco", "/settings-export")).toBe(false);
    expect(canAccess("nco", "/assessmentsX")).toBe(false);
    expect(canAccess("snco", "/assessments/inspectionX")).toBe(true); // still under /assessments
  });

  it("treats no role or an unknown role as an NCO-at-most", () => {
    expect(canAccess(undefined, "/")).toBe(true);
    expect(canAccess(undefined, "/cadets")).toBe(false);
    expect(canAccess("cadet", "/stores")).toBe(false);
    expect(canAccess(undefined, "/assessments/inspection")).toBe(false);
  });
});
