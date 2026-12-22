// @vitest-environment jsdom
import { existsSync } from "node:fs";
import { join } from "node:path";
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ClassificationBadge, RankBadge } from "@/components/oc/insignia";

const src = (ui: React.ReactElement) =>
  render(ui).container.querySelector("img")?.getAttribute("src") ?? null;

describe("insignia", () => {
  it.each(["Cpl", "Sgt", "FS", "CWO"])("has a picture for %s", (rank) => {
    expect(existsSync(join("public", src(<RankBadge rank={rank} />)!))).toBe(true);
  });

  it.each(["First Class Cadet", "Leading Cadet", "Senior Cadet", "Master Air Cadet"])(
    "has a picture for %s",
    (classification) => {
      const file = src(<ClassificationBadge classification={classification} />)!;
      expect(existsSync(join("public", file))).toBe(true);
    }
  );

  it("shows nothing, not a broken picture, for one without a badge", () => {
    expect(src(<ClassificationBadge classification="Junior Cadet" />)).toBeNull();
    expect(src(<RankBadge rank="Cadet" />)).toBeNull();
  });
});
