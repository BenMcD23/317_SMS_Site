"use client";

import Link from "next/link";
import { useState, type Ref } from "react";
import { Award, Pencil, Star } from "lucide-react";

import { RankInsignia } from "@/components/oc/rank-insignia";
import { cadetInitials } from "@/lib/cadet-format";
import { chartColumns, chartPhotoUrl, type ChartNco, type NcoChartData } from "@/lib/nco-chart";
import { cn } from "@317/ui-common/lib/utils";

const UNIT = "317 (Failsworth & Newton Heath)";

/**
 * The NCO organisation chart: flights side by side, each running down from its
 * highest rank. It lays itself out by its own width, not the screen's, so a
 * picture or printout is the full chart even when it's made on a phone.
 */
export function NcoChart({
  data,
  onEdit,
  ref,
}: {
  data: NcoChartData;
  /** Set while editing: a card then opens its changes instead of the record. */
  onEdit?: (nco: ChartNco) => void;
  ref?: Ref<HTMLElement>;
}) {
  return (
    <section ref={ref} aria-label="NCO organisation chart" className="nco-chart @container">
      <div className="flex flex-col gap-10 @3xl:flex-row @3xl:items-start @3xl:justify-center @3xl:gap-6">
        {chartColumns(data).map((column) => (
          <section
            key={column.flight}
            aria-label={column.flight.length === 1 ? `${column.flight} Flight` : column.flight}
            style={{ "--across": column.widest } as React.CSSProperties}
            className="flex min-w-0 flex-col items-center @3xl:max-w-[calc(var(--across)*8.5rem)] @3xl:min-w-28 @3xl:flex-[var(--across)_1_0]"
          >
            <h2 className="bg-card mb-4 rounded-md border px-4 py-2 text-lg font-semibold">
              {column.flight}
            </h2>
            {column.ranks.length === 0 && <p className="text-muted-foreground text-sm">No NCOs</p>}
            {column.ranks.map(({ rank, ncos }, i) => (
              <div key={rank} className="flex w-full flex-col items-center">
                {i > 0 && <span aria-hidden className="bg-border h-5 w-px" />}
                <h3 className="bg-primary text-primary-foreground mb-2 flex h-8 items-center gap-2 rounded-md px-3 text-xs font-semibold uppercase">
                  <RankInsignia rank={rank} />
                  {rank}
                </h3>
                <ul className="flex flex-wrap justify-center gap-2">
                  {ncos.map((nco) => (
                    <li key={nco.cin} className="flex">
                      <NcoCard nco={nco} onEdit={onEdit} />
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </section>
        ))}
      </div>
    </section>
  );
}

function NcoCard({ nco, onEdit }: { nco: ChartNco; onEdit?: (nco: ChartNco) => void }) {
  const name = `${nco.last_name}, ${nco.first_name} (${nco.rank})`;
  const classification = nco.classification || "Junior Cadet";
  const ClassificationIcon = classification === "Master Air Cadet" ? Award : Star;
  const body = (
    <>
      <span className="bg-primary text-primary-foreground absolute top-1.5 left-1.5 z-10 flex min-h-6 w-6 items-center justify-center rounded-sm py-1">
        <RankInsignia rank={nco.rank} className="scale-90" />
      </span>
      {onEdit && (
        <Pencil aria-hidden className="no-print text-muted-foreground absolute top-2 right-1.5 size-3" />
      )}
      <NcoPhoto nco={nco} key={nco.photo?.version} />
      <span className="text-xs leading-tight font-semibold wrap-anywhere">{name}</span>
      <span className="text-muted-foreground text-[11px] leading-tight">{UNIT}</span>
      <span className="mt-auto flex items-center gap-1 text-[11px] leading-tight font-medium">
        <ClassificationIcon aria-hidden className="text-primary size-3.5 shrink-0" />
        {classification}
      </span>
    </>
  );
  const className = cn(
    "bg-card hover:border-primary/60 focus-visible:ring-ring relative flex w-27 flex-col items-center gap-1.5 rounded-lg border px-1.5 pt-2 pb-2.5 text-center outline-none focus-visible:ring-2",
    onEdit && "border-primary/40"
  );
  return onEdit ? (
    <button type="button" className={className} aria-label={`Change ${name}`} onClick={() => onEdit(nco)}>
      {body}
    </button>
  ) : (
    <Link href={`/cadets/${nco.cin}`} className={className}>
      {body}
    </Link>
  );
}

/** Their photo, or their initials when there is none or it won't load. */
export function NcoPhoto({ nco, src = chartPhotoUrl(nco) }: { nco: ChartNco; src?: string | null }) {
  const [broken, setBroken] = useState(false);
  if (!src || broken) {
    return (
      <span
        aria-hidden
        className="bg-muted text-muted-foreground flex size-16 shrink-0 items-center justify-center rounded-md text-lg font-semibold"
      >
        {cadetInitials(nco.first_name, nco.last_name)}
      </span>
    );
  }
  return (
    // Empty alt: the name is right underneath.
    // eslint-disable-next-line @next/next/no-img-element -- behind the sign-in, so not an optimisable asset
    <img
      src={src}
      alt=""
      onError={() => setBroken(true)}
      className="bg-muted size-16 shrink-0 rounded-md object-cover object-top"
    />
  );
}
