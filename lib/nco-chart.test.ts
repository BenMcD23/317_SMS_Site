import { describe, expect, it } from "vitest";

import { chartColumns, chartPhotoUrl, type ChartNco, type NcoChartData } from "@/lib/nco-chart";

const nco = (cin: number, rank: string, flight: string | null, extra: Partial<ChartNco> = {}): ChartNco => ({
  cin,
  first_name: "Jo",
  last_name: `N${cin}`,
  rank,
  classification: null,
  flight,
  record_flight: flight,
  moved: false,
  photo: null,
  ...extra,
});
const chart = (ncos: ChartNco[]): NcoChartData => ({
  ranks: ["CWO", "FS", "Sgt", "Cpl"],
  flights: ["A", "B", "C", "NCO"],
  ncos,
  website_photos: true,
});

describe("chartColumns", () => {
  it("puts each flight's ranks highest first and leaves out ranks nobody holds", () => {
    const [a] = chartColumns(chart([nco(1, "Cpl", "A"), nco(2, "FS", "A"), nco(3, "Cpl", "A")]));
    expect(a.flight).toBe("A");
    expect(a.ranks.map((r) => [r.rank, r.ncos.map((n) => n.cin)])).toEqual([
      ["FS", [2]],
      ["Cpl", [1, 3]],
    ]);
  });

  it("shows a lettered flight with no NCOs, but no empty NCO column", () => {
    expect(chartColumns(chart([nco(1, "Cpl", "A")])).map((c) => c.flight)).toEqual(["A", "B", "C"]);
    expect(chartColumns(chart([nco(1, "CWO", "NCO")])).map((c) => c.flight)).toEqual(["A", "B", "C", "NCO"]);
  });

  it("never drops someone with no flight, or one the squadron doesn't have", () => {
    const last = chartColumns(chart([nco(1, "Cpl", null), nco(2, "Cpl", "Z")])).at(-1)!;
    expect(last.flight).toBe("No flight");
    expect(last.ranks[0].ncos).toHaveLength(2);
  });

  it("wraps a big rank instead of widening its flight past three", () => {
    const five = [1, 2, 3, 4, 5].map((i) => nco(i, "Cpl", "A"));
    expect(chartColumns(chart(five))[0].widest).toBe(3);
  });
});

describe("chartPhotoUrl", () => {
  it("changes with the photo's version, so a new one isn't hidden by the cached old one", () => {
    const at = (version: string) =>
      chartPhotoUrl(nco(7, "Cpl", "A", { photo: { source: "website", version } }));
    expect(at("FS Bever.webp")).toBe("/api/oc/nco-chart/7/photo?v=FS%20Bever.webp");
    expect(at("other.webp")).not.toBe(at("FS Bever.webp"));
  });

  it("is null with no photo", () => {
    expect(chartPhotoUrl(nco(7, "Cpl", "A"))).toBeNull();
  });
});
