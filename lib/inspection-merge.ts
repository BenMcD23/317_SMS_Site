import { mergeFields } from "@/lib/server-draft";

type Sheet = { marks: Record<number, unknown>; order?: number[] };

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Merge an inspection sheet marked on two devices (a DraftConflict), cadet by
 * cadet: a cadet marked, changed or removed on this phone since `base` keeps
 * this phone's version, and every other cadet the server's. So two SNCOs'
 * phones (or a phone and an old tab) never drop each other's cadets. The
 * order lists this phone's newly recorded cadets first, then the server's.
 */
export function mergeInspectionSheets<S extends Sheet>(base: S | null, local: S, server: S): S {
  const marks: Record<number, unknown> = { ...server.marks };
  const baseMarks: Record<number, unknown> = base?.marks ?? {};
  for (const cin of new Set([...Object.keys(baseMarks), ...Object.keys(local.marks)].map(Number))) {
    if (same(local.marks[cin], baseMarks[cin])) continue;
    if (cin in local.marks) marks[cin] = local.marks[cin];
    else delete marks[cin];
  }
  const baseOrder = base?.order ?? [];
  const recordedHere = (local.order ?? []).filter((c) => !baseOrder.includes(c));
  const order = [...recordedHere, ...(server.order ?? []).filter((c) => !recordedHere.includes(c))];
  return {
    // date and uniform: whichever was changed here, else the server's.
    ...mergeFields(base, local, server),
    marks,
    order: order.filter((c) => c in marks),
  };
}
