import { cn } from "@317/ui-common/lib/utils";

/**
 * The RAFAC rank and classification badges, from `public/insignia`. Always
 * beside the rank or classification in words, so they're hidden from screen
 * readers, and anything without a badge (a Junior Cadet has none) shows nothing.
 */
const RANKS: Record<string, string> = { Cpl: "cpl", Sgt: "sgt", FS: "fs", CWO: "cwo" };
const CLASSIFICATIONS: Record<string, string> = {
  "First Class Cadet": "first-class-cadet",
  "Leading Cadet": "leading-cadet",
  "Senior Cadet": "senior-cadet",
  "Master Air Cadet": "master-air-cadet",
};

export function RankBadge({ rank, className }: { rank: string; className?: string }) {
  return <Badge file={RANKS[rank]} className={cn("rounded-sm", className)} />;
}

export function ClassificationBadge({
  classification,
  className,
}: {
  classification: string;
  className?: string;
}) {
  return <Badge file={CLASSIFICATIONS[classification]} className={className} />;
}

function Badge({ file, className }: { file?: string; className?: string }) {
  if (!file) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- already small, and the PNG download redraws it as it is
    <img src={`/insignia/${file}.png`} alt="" className={cn("size-6 shrink-0", className)} />
  );
}
