"use client";

import { useState } from "react";
import { Check, ClipboardCheck, RotateCcw, type LucideIcon } from "lucide-react";

import { Button } from "@317/ui-common/components/ui/button";
import { Checkbox } from "@317/ui-common/components/ui/checkbox";
import { Label } from "@317/ui-common/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  EXAM_LABELS,
  examState,
  lessonLabel,
  progressLabel,
  type ExamState,
  type SubjectProgress,
  type TheorySubject,
} from "@/lib/theory";
import { cn } from "@317/ui-common/lib/utils";

const EXAM_BOX: Record<ExamState, { className: string; icon?: LucideIcon }> = {
  passed: { className: "border-success bg-success/15 text-success", icon: Check },
  failed: { className: "border-destructive bg-destructive/15 text-destructive", icon: RotateCcw },
  enrolled: { className: "border-primary bg-primary/15 text-primary", icon: ClipboardCheck },
  ready: { className: "border-warning bg-warning/15 text-warning" },
  none: { className: "border-muted-foreground/30 text-muted-foreground/50 border-dashed" },
};

/** The exam box on its own, so the board's legend shows the same thing. */
export function ExamBox({ state }: { state: ExamState }) {
  const { className, icon: Icon } = EXAM_BOX[state];
  return (
    <span
      className={cn(
        "inline-flex size-5 items-center justify-center rounded-md border text-[10px] font-semibold",
        className
      )}
    >
      {Icon ? <Icon className="size-3" /> : "E"}
    </span>
  );
}

/**
 * A subject on the Training boards: a box per lesson, filled once had (all of
 * them, green, once passed or the badge is held), then for a classification
 * subject the exam box, which says whether the portal has the cadet assigned,
 * failed or passed. Badge theory has no exam on the portal, so no box.
 */
export function LessonBoxes({
  progress,
  parts,
  exam = true,
}: {
  progress: SubjectProgress;
  parts: number;
  exam?: boolean;
}) {
  return (
    <span className="flex items-center gap-1" aria-hidden>
      {Array.from({ length: parts }, (_, i) => (
        <span
          key={i}
          className={cn(
            "size-4 rounded-sm border",
            progress.passed
              ? "border-success/60 bg-success/40"
              : progress.lessons.includes(i + 1)
                ? "border-primary bg-primary"
                : "border-muted-foreground/30"
          )}
        />
      ))}
      {exam && (
        <span className="ml-1">
          <ExamBox state={examState(progress)} />
        </span>
      )}
    </span>
  );
}

/**
 * One cadet × subject cell on the Training boards. Opens a small menu to tick
 * the lessons they've had, so fixing one missed scan doesn't mean opening
 * "Record a lesson" and re-picking the cadet.
 */
export function LessonCell({
  cadetName,
  subject,
  progress,
  onChange,
  exam = false,
}: {
  cadetName: string;
  subject: TheorySubject;
  progress: SubjectProgress;
  onChange: (part: number | undefined, completed: boolean) => Promise<void>;
  /** Show the exam box: classification subjects only. */
  exam?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const status =
    exam && !progress.passed
      ? `${progressLabel({ ...progress, taught: false }, subject.parts, false)}. ${EXAM_LABELS[examState(progress)]}`
      : progressLabel(progress, subject.parts, false);
  const label = `${cadetName}, ${subject.name}: ${status}`;
  const visual = <LessonBoxes progress={progress} parts={subject.parts} exam={exam} />;

  // Already passed: nothing to record, so no menu to open.
  if (progress.passed) {
    return (
      <span title={label} aria-label={label} role="img" className="inline-flex h-8 items-center px-2">
        {visual}
      </span>
    );
  }

  async function run(part: number | undefined, completed: boolean) {
    setBusy(true);
    try {
      await onChange(part, completed);
    } finally {
      setBusy(false);
    }
  }

  const all = progress.lessons.length >= subject.parts;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={label}
          title={status}
          className="hover:bg-muted focus-visible:ring-ring/50 inline-flex h-8 items-center rounded-md px-2 outline-none focus-visible:ring-[3px]"
        >
          {visual}
        </button>
      </PopoverTrigger>
      <PopoverContent align="center" className="flex w-60 flex-col gap-3">
        <div>
          <p className="text-sm font-semibold">{subject.name}</p>
          <p className="text-muted-foreground text-xs">{cadetName}</p>
        </div>
        <div className="flex flex-col gap-2">
          {Array.from({ length: subject.parts }, (_, i) => i + 1).map((part) => {
            const had = progress.lessons.includes(part);
            return (
              <Label key={part} className="flex items-center gap-2 text-sm font-normal">
                <Checkbox checked={had} disabled={busy} onCheckedChange={() => run(part, !had)} />
                {lessonLabel(subject, part)}
              </Label>
            );
          })}
        </div>
        {subject.parts > 1 && (
          <Button size="sm" variant="outline" disabled={busy} onClick={() => run(undefined, !all)}>
            {all ? (
              "Clear all lessons"
            ) : (
              <>
                <Check className="size-4" />
                All {subject.parts} lessons
              </>
            )}
          </Button>
        )}
      </PopoverContent>
    </Popover>
  );
}
