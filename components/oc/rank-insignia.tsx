import { Crown } from "lucide-react";

import { cn } from "@317/ui-common/lib/utils";

const CHEVRONS: Record<string, number> = { Cpl: 2, Sgt: 3, FS: 3 };

/**
 * A plain drawing of a cadet NCO's rank: two or three chevrons, with a crown
 * over a flight sergeant's and a crown alone for a CWO. Always beside the rank
 * in words, so it's hidden from screen readers.
 */
export function RankInsignia({ rank, className }: { rank: string; className?: string }) {
  const chevrons = CHEVRONS[rank] ?? 0;
  const crown = rank === "FS" || rank === "CWO";
  return (
    <span aria-hidden className={cn("inline-flex flex-col items-center justify-center", className)}>
      {crown && <Crown className={rank === "CWO" ? "size-4" : "size-2.5"} />}
      {chevrons > 0 && (
        <svg
          viewBox={`0 0 16 ${4 + chevrons * 4}`}
          width={14}
          height={((4 + chevrons * 4) * 14) / 16}
          fill="none"
          stroke="currentColor"
          strokeWidth={2.25}
        >
          {Array.from({ length: chevrons }, (_, i) => (
            <path key={i} d={`M1 ${1.5 + i * 4}l7 4.5 7-4.5`} />
          ))}
        </svg>
      )}
    </span>
  );
}
