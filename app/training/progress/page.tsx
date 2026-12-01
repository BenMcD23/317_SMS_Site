"use client";

import { TheoryBoard } from "@/components/classifications/board";

/** Badge theory (and sections staff added), lesson by lesson, and adding a badge. */
export default function TheoryProgressPage() {
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <TheoryBoard kind="badges" />
    </div>
  );
}
