"use client";

import { useState } from "react";
import { ImageDown, LoaderCircle } from "lucide-react";
import { toast } from "sonner";

import { CsvButton } from "@/components/stats/csv-button";
import { Button } from "@317/ui-common/components/ui/button";
import { downloadPng } from "@/lib/download";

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
  const [saving, setSaving] = useState(false);
  const label = `Download ${what} as PNG`;

  const savePng = async (button: HTMLElement) => {
    const target = button.closest<HTMLElement>(PICTURED);
    if (!target) return;
    setSaving(true);
    try {
      await downloadPng(`${name}.png`, target);
    } catch {
      toast.error("Couldn't make the picture. Try again, or download the CSV.");
    } finally {
      setSaving(false);
    }
  };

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
        onClick={(e) => void savePng(e.currentTarget)}
      >
        {saving ? <LoaderCircle className="size-3.5 animate-spin" /> : <ImageDown className="size-3.5" />}
      </Button>
    </div>
  );
}
