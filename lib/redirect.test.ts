import { describe, expect, it } from "vitest";

import { safeCallback } from "@/lib/redirect";

describe("safeCallback", () => {
  it("keeps a path on this site, query and all", () => {
    expect(safeCallback("/session-plans/3")).toBe("/session-plans/3");
    expect(safeCallback("/stats?range=1y")).toBe("/stats?range=1y");
  });

  it("sends anything that could leave the site to the dashboard instead", () => {
    for (const raw of [
      "https://evil.example",
      "//evil.example/x",
      "/\\evil.example",
      "javascript:alert(1)",
      "cadets",
    ]) {
      expect(safeCallback(raw), raw).toBe("/");
    }
  });

  it("no callback is the dashboard", () => {
    expect(safeCallback(null)).toBe("/");
    expect(safeCallback(undefined)).toBe("/");
    expect(safeCallback("")).toBe("/");
  });
});
