"use client";

import { useEffect, useMemo, useState } from "react";

import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@317/ui-common/components/responsive-dialog";
import { ErrorAlert } from "@317/ui-common/components/error-alert";
import { Button } from "@317/ui-common/components/ui/button";
import { Input } from "@317/ui-common/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@317/ui-common/components/ui/select";
import { NcoPhoto } from "@/components/oc/nco-chart";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { chartPhotoUrl, type ChartNco } from "@/lib/nco-chart";
import { flightLabel } from "@/lib/stats";

/** The select needs a non-empty value for "whatever their record says". */
const RECORD = "__record__";

export interface ChartChange {
  /** null follows their record; undefined leaves it as it is. */
  flight?: string | null;
  photo?: File;
  removePhoto?: boolean;
}

/**
 * What the OC can change about one NCO on the chart: the flight they're shown
 * in and their photo. Neither touches the cadet's record or the website.
 * Mount it with the NCO's cin as the key, so each opens with their own values.
 */
export function NcoChartDialog({
  nco,
  flights,
  onClose,
  onSave,
}: {
  nco: ChartNco;
  flights: string[];
  onClose: () => void;
  /** Rejects with the message to show; the dialog then stays open. */
  onSave: (change: ChartChange) => Promise<void>;
}) {
  const start = nco.moved && nco.flight ? nco.flight : RECORD;
  const [flight, setFlight] = useState(start);
  const [photo, setPhoto] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const picked = useMemo(() => (photo ? URL.createObjectURL(photo) : null), [photo]);
  useEffect(() => () => void (picked && URL.revokeObjectURL(picked)), [picked]);

  async function save(change: ChartChange) {
    setSaving(true);
    setError(null);
    try {
      await onSave(change);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Couldn't save. Try again.");
      setSaving(false);
    }
  }

  const onRecord = nco.record_flight ? flightLabel(nco.record_flight) : "no flight";
  const uploaded = nco.photo?.source === "upload";

  return (
    <ResponsiveDialog open onOpenChange={(open) => !open && onClose()}>
      <ResponsiveDialogContent className="sm:max-w-md">
        <ResponsiveDialogHeader>
          <ResponsiveDialogTitle>
            {nco.rank} {nco.first_name} {nco.last_name}
          </ResponsiveDialogTitle>
          <ResponsiveDialogDescription>
            Changes only this chart, not their record or the website.
          </ResponsiveDialogDescription>
        </ResponsiveDialogHeader>

        <div className="flex flex-col gap-4">
          <Field>
            <FieldLabel htmlFor="chart-flight">Show in</FieldLabel>
            <Select value={flight} onValueChange={setFlight}>
              <SelectTrigger id="chart-flight" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={RECORD}>Same as their record ({onRecord})</SelectItem>
                {flights
                  .filter((f) => f !== nco.record_flight)
                  .map((f) => (
                    <SelectItem key={f} value={f}>
                      {flightLabel(f)}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          </Field>

          <div className="flex items-start gap-4">
            <NcoPhoto key={picked ?? "current"} nco={nco} src={picked ?? chartPhotoUrl(nco)} />
            <Field>
              <FieldLabel htmlFor="chart-photo">{nco.photo ? "New photo" : "Photo"}</FieldLabel>
              <Input
                id="chart-photo"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => setPhoto(e.target.files?.[0] ?? null)}
              />
              <FieldDescription>
                {nco.photo?.source === "website"
                  ? "Using their photo from the website. Upload one to use here instead."
                  : "Head and shoulders. Only you can see it, on this page."}
              </FieldDescription>
            </Field>
          </div>

          <ErrorAlert message={error} title="Not saved" />
        </div>

        <ResponsiveDialogFooter>
          {uploaded && (
            <Button
              variant="outline"
              className="text-destructive sm:mr-auto"
              disabled={saving}
              onClick={() => void save({ removePhoto: true })}
            >
              Remove photo
            </Button>
          )}
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={saving || (flight === start && !photo)}
            onClick={() =>
              void save({
                ...(flight !== start ? { flight: flight === RECORD ? null : flight } : {}),
                ...(photo ? { photo } : {}),
              })
            }
          >
            {saving ? "Saving…" : "Save changes"}
          </Button>
        </ResponsiveDialogFooter>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
