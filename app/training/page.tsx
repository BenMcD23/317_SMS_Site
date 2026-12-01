"use client";

import { TheoryBoard } from "@/components/classifications/board";

/** Every cadet under the classification they're working towards, lesson by lesson, with their exams. */
export default function ClassificationsPage() {
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <TheoryBoard kind="classifications" />
    </div>
  );
}
