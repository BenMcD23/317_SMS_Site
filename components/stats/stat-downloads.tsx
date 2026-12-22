"use client";

import { ImageDown, LoaderCircle } from "lucide-react";

import { CsvButton } from "@/components/stats/csv-button";
import { Button } from "@317/ui-common/components/ui/button";
import { useSavePng } from "@/lib/use-save-png";

/** What a download button belongs to: its card, the dialog it's in, or the whole section. */
const PICTURED = '[data-slot="card"], [data-slot="dialog-content"], section';

/**
 * The downloads for one statistic: its numbers as a CSV and a picture of it as
 * a PNG, for a slide or a message. One component so every statistic offers
 * both under matching names. The picture is whatever card, dialog or section
 * the buttons sit in, so call sites don't have to pass a ref.
 */
export function StatDownloads({
  name,
  what,
  rows,
}: {
  /** File name without its extension. */
  name: string;
  /** Finishes "Download … as CSV" for the button's accessible name. */
  what: string;
  rows: () => Record<string, unknown>[];
}) {
  const { saving, savePng } = useSavePng("Couldn't make the picture. Try again, or download the CSV.");
  const label = `Download ${what} as PNG`;

  return (
    <div className="no-print flex items-center">
      <CsvButton filename={`${name}.csv`} label={`Download ${what} as CSV`} rows={rows} />
      <Button
        variant="ghost"
        size="icon"
        className="text-muted-foreground size-8"
        aria-label={label}
        title={label}
        disabled={saving}
        onClick={(e) => void savePng(`${name}.png`, e.currentTarget.closest<HTMLElement>(PICTURED))}
      >
        {saving ? <LoaderCircle className="size-3.5 animate-spin" /> : <ImageDown className="size-3.5" />}
      </Button>
    </div>
  );
}
