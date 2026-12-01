"use client";

import { PageHeader } from "@317/ui-common/components/page-header";
import { RouteTabs, type RouteTab } from "@/components/route-tabs";

/**
 * Keeping track of what cadets have done and getting them onto what's next:
 * the classification board, tonight's lesson plan, training nights, theory
 * progress and the lesson QR codes. Each part is its own page so it can be
 * bookmarked; the tabs are how a phone, with no sidebar open, moves between them.
 * Sessions, catch-ups, fieldcraft, tasks & kit and programme links were taken
 * off for now; their components are still in components/.
 */
const TRAINING_TABS: RouteTab[] = [
  { label: "Classifications", href: "/training", exact: true },
  { label: "Lesson plan", href: "/training/plan" },
  { label: "Nights", href: "/training/nights" },
  { label: "Theory progress", href: "/training/progress" },
  { label: "QR codes", href: "/training/qr-codes" },
];

export default function TrainingLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 pb-16">
      <PageHeader
        title="Training"
        description="Who's working towards what, lesson by lesson, and who's ready for their exams."
        className="border-b-0 pb-0"
      />
      <RouteTabs tabs={TRAINING_TABS} label="Training" />
      {children}
    </div>
  );
}
