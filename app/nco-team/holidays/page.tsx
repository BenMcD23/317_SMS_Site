"use client";

import { NcoHolidays } from "@/components/nco-holidays";

/** Where NCOs book their time off. Staff read the same list on the NCO dashboard. */
export default function NcoHolidaysPage() {
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 pb-16">
      <NcoHolidays />
    </div>
  );
}
