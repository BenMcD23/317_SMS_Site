import { describe, expect, it } from "vitest";

import { mergeInspectionSheets } from "@/lib/inspection-merge";

type Mark = { score: string; comments: string[] };
type Sheet = { date: string; uniform?: string; marks: Record<number, Mark>; order?: number[] };
const mark = (score: string, ...comments: string[]): Mark => ({ score, comments });
const sheet = (marks: Record<number, Mark>, order: number[], extra: Partial<Sheet> = {}): Sheet => ({
  date: "2026-11-04",
  uniform: "blues",
  marks,
  order,
  ...extra,
});

describe("mergeInspectionSheets", () => {
  const base = sheet({ 101: mark("7") }, [101]);

  it("keeps cadets recorded on either phone", () => {
    const local = sheet({ 101: mark("7"), 102: mark("8") }, [102, 101]);
    const server = sheet({ 101: mark("7"), 103: mark("9") }, [103, 101]);
    const merged = mergeInspectionSheets(base, local, server);
    expect(merged.marks).toEqual({ 101: mark("7"), 102: mark("8"), 103: mark("9") });
    expect(merged.order).toEqual([102, 103, 101]);
  });

  it("a cadet changed only on the other phone takes its change", () => {
    const server = sheet({ 101: mark("9", "Shoes") }, [101]);
    expect(mergeInspectionSheets(base, base, server).marks[101]).toEqual(mark("9", "Shoes"));
  });

  it("a cadet changed here keeps this phone's marks", () => {
    const local = sheet({ 101: mark("5") }, [101]);
    const server = sheet({ 101: mark("7"), 103: mark("9") }, [103, 101]);
    expect(mergeInspectionSheets(base, local, server).marks).toEqual({ 101: mark("5"), 103: mark("9") });
  });

  it("a cadet removed here stays removed, and one removed there stays removed", () => {
    const local = sheet({ 102: mark("8") }, [102]); // removed 101 here
    const server = sheet({ 101: mark("7"), 103: mark("9") }, [103, 101]);
    expect(mergeInspectionSheets(base, local, server)).toMatchObject({
      marks: { 102: mark("8"), 103: mark("9") },
      order: [102, 103],
    });
    const removedThere = sheet({}, []);
    expect(mergeInspectionSheets(base, base, removedThere).marks).toEqual({});
  });

  it("the date and uniform follow whichever phone changed them", () => {
    const local = sheet(base.marks, [101], { uniform: "mtp" });
    const server = sheet(base.marks, [101], { date: "2026-11-05" });
    expect(mergeInspectionSheets(base, local, server)).toMatchObject({ uniform: "mtp", date: "2026-11-05" });
  });

  it("with no copy in common, this phone's cadets win and the server's others are kept", () => {
    const local = sheet({ 101: mark("5") }, [101]);
    const server = sheet({ 101: mark("7"), 103: mark("9") }, [103, 101]);
    expect(mergeInspectionSheets(null, local, server).marks).toEqual({ 101: mark("5"), 103: mark("9") });
  });

  it("works on sheets saved before the order was kept", () => {
    const merged = mergeInspectionSheets<Sheet>(
      { date: "d", marks: {} },
      { date: "d", marks: { 1: mark("1") } },
      { date: "d", marks: { 2: mark("2") } }
    );
    expect(merged.marks).toEqual({ 1: mark("1"), 2: mark("2") });
    expect(merged.order).toEqual([]);
  });
});
