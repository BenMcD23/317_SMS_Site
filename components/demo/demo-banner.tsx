"use client";

import { FlaskConical } from "lucide-react";

import { useDemo } from "@/components/demo/use-demo";

/** Says it's the demo at the top of every page, so nobody takes it for the live
 *  site, or gives it something real. The cadet portal has the same one; it's a
 *  copy, not in ui-common, because the demo is a one-off. */
export function DemoBanner() {
  const { demo } = useDemo();
  if (!demo) return null;
  return (
    <p
      role="note"
      className="no-print border-warning/40 bg-warning/10 flex items-center justify-center gap-2 border-b px-4 py-2 text-sm"
    >
      <FlaskConical className="text-warning size-4 shrink-0" aria-hidden />
      <span>
        <strong className="font-semibold">Demo.</strong> Made-up records, so try anything. Don&apos;t type in
        real passwords or bank details.
      </span>
    </p>
  );
}
