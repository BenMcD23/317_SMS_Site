"use client";

import { useEffect, useRef, useState } from "react";
import { useSession } from "next-auth/react";
import { Check, ImageDown, Network, Pencil, Printer } from "lucide-react";
import { toast } from "sonner";

import { EmptyState } from "@317/ui-common/components/empty-state";
import { ErrorAlert } from "@317/ui-common/components/error-alert";
import { PageHeader } from "@317/ui-common/components/page-header";
import { Button } from "@317/ui-common/components/ui/button";
import { Skeleton } from "@317/ui-common/components/ui/skeleton";
import { NcoChart } from "@/components/oc/nco-chart";
import { NcoChartDialog, type ChartChange } from "@/components/oc/nco-chart-dialog";
import { OcOnly } from "@/components/oc/oc-access-required";
import { formatDate, todayLocal } from "@/lib/format";
import {
  removeChartPhoto,
  setChartFlight,
  uploadChartPhoto,
  type ChartNco,
  type NcoChartData,
} from "@/lib/nco-chart";
import { useApiQuery } from "@/lib/use-api-query";
import { useSavePng } from "@/lib/use-save-png";

/** Wide enough for the flights to sit side by side, whatever screen it's saved from. */
const PNG_WIDTH = 1120;
/** What's left of an A4 landscape page, in CSS pixels, inside the print margins and under the heading. */
const PAPER = { width: 1000, height: 560 };

export default function NcoChartPage() {
  return (
    <OcOnly>
      <NcoChartView />
    </OcOnly>
  );
}

function NcoChartView() {
  const { data: session } = useSession();
  const { data, error, isPending, refetch } = useApiQuery<NcoChartData>(["oc", "nco-chart"], "/oc/nco-chart");
  const [editing, setEditing] = useState(false);
  const [changing, setChanging] = useState<ChartNco | null>(null);
  const chart = useRef<HTMLElement>(null);
  const { saving, savePng } = useSavePng();
  usePrintReady(chart);

  const ncos = Array.isArray(data?.ncos) ? data.ncos : [];
  const withoutPhoto = ncos.filter((n) => !n.photo).length;

  async function save(nco: ChartNco, change: ChartChange) {
    const token = session?.id_token;
    if (!token) throw new Error("You're signed out. Sign in again and retry.");
    try {
      if (change.flight !== undefined) await setChartFlight(token, nco.cin, change.flight);
      if (change.removePhoto) await removeChartPhoto(token, nco.cin);
      if (change.photo) await uploadChartPhoto(token, nco.cin, change.photo);
    } finally {
      // Also after a failure: the move may have saved before the photo didn't.
      await refetch();
    }
    setChanging(null);
    toast.success(`Updated ${nco.rank} ${nco.last_name}`);
  }

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 pb-16 print:gap-4 print:pb-0">
      {/* Only while this page is open, so everything else still prints portrait.
          A named @page would do it in the stylesheet, but leaves a blank sheet. */}
      <style>{"@media print { @page { size: A4 landscape; } }"}</style>
      <PageHeader
        title="NCO Organisation Chart"
        description={
          <>
            <span className="print:hidden">
              {editing
                ? "Choose an NCO to change their photo or the flight they're shown in."
                : "Every cadet NCO by flight and rank. Choose one to open their record."}
            </span>
            <span className="hidden print:inline">As of {formatDate(todayLocal())}</span>
          </>
        }
        actions={
          ncos.length > 0 && (
            <div className="no-print flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                disabled={saving}
                onClick={() =>
                  void savePng("nco-organisation-chart.png", chart.current, { width: PNG_WIDTH })
                }
              >
                <ImageDown data-icon="inline-start" />
                {saving ? "Saving…" : "Download PNG"}
              </Button>
              <Button variant="outline" onClick={() => window.print()}>
                <Printer data-icon="inline-start" />
                Print / PDF
              </Button>
              <Button variant={editing ? "default" : "outline"} onClick={() => setEditing(!editing)}>
                {editing ? <Check data-icon="inline-start" /> : <Pencil data-icon="inline-start" />}
                {editing ? "Done" : "Edit chart"}
              </Button>
            </div>
          )
        }
      />

      <ErrorAlert message={error?.message ?? null} title="Couldn't load the NCO chart" />
      {isPending && !error && <ChartSkeleton />}
      {data && ncos.length === 0 && (
        <EmptyState
          icon={Network}
          title="No NCOs yet"
          description="Cadets appear here once their record says Corporal or above."
        />
      )}

      {ncos.length > 0 && data && (
        <>
          {!data.website_photos ? (
            <p className="no-print text-warning text-sm" role="status">
              Couldn&apos;t reach the website for its photos, so some are missing. Reload to try again.
            </p>
          ) : (
            editing &&
            withoutPhoto > 0 && (
              <p className="no-print text-muted-foreground text-sm" role="status">
                {withoutPhoto === 1 ? "1 NCO has" : `${withoutPhoto} NCOs have`} no photo yet.
              </p>
            )
          )}
          <NcoChart ref={chart} data={data} onEdit={editing ? setChanging : undefined} />
        </>
      )}

      {changing && data && (
        <NcoChartDialog
          key={changing.cin}
          nco={changing}
          flights={data.flights}
          onClose={() => setChanging(null)}
          onSave={(change) => save(changing, change)}
        />
      )}
    </div>
  );
}

/**
 * Gets the chart ready for paper, from the button or the browser's own menu:
 * in the light theme, as dark's pale text vanishes on white, and shrunk to one
 * sheet. It's measured at the paper's width, because the screen's says nothing
 * about how tall the chart will be on paper.
 */
function usePrintReady(chart: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    const root = document.documentElement;
    let wasDark = false;
    const before = () => {
      wasDark = root.classList.contains("dark");
      root.classList.remove("dark");
      const node = chart.current;
      if (!node) return;
      const width = node.style.width;
      node.style.width = `${PAPER.width}px`;
      const height = node.scrollHeight;
      node.style.width = width;
      node.style.setProperty("--print-zoom", String(Math.min(1, PAPER.height / Math.max(1, height))));
    };
    const after = () => {
      if (wasDark) root.classList.add("dark");
      wasDark = false;
    };
    window.addEventListener("beforeprint", before);
    window.addEventListener("afterprint", after);
    return () => {
      window.removeEventListener("beforeprint", before);
      window.removeEventListener("afterprint", after);
      after();
    };
  }, [chart]);
}

function ChartSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-6 md:grid-cols-3" aria-hidden>
      {[0, 1, 2].map((i) => (
        <div key={i} className="flex flex-col items-center gap-4">
          <Skeleton className="size-11" />
          <Skeleton className="h-40 w-27" />
          <Skeleton className="h-40 w-full max-w-60" />
        </div>
      ))}
    </div>
  );
}
