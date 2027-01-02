"use client";

import { useState } from "react";

import { PageHeader } from "@317/ui-common/components/page-header";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { NcoAttendance } from "@/components/nco-attendance";
import { NcoHolidays } from "@/components/nco-holidays";

type View = "attendance" | "holidays";

/**
 * What the adult SNCOs check about the NCO team: who's turning up, and who's
 * booked time off. Staff-only, like the per-NCO attendance it took over from
 * the Attendance page. NCOs book their holidays on /nco-holidays.
 */
export default function NcoDashboardPage() {
  const [view, setView] = useState<View>("attendance");

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 pb-16">
      <PageHeader title="NCO Dashboard" description="The NCO team's attendance and booked holidays." />
      <Tabs value={view} onValueChange={(v) => setView(v as View)}>
        <TabsList>
          <TabsTrigger value="attendance">Attendance</TabsTrigger>
          <TabsTrigger value="holidays">Holidays</TabsTrigger>
        </TabsList>
        <TabsContent value="attendance" className="mt-4">
          <NcoAttendance />
        </TabsContent>
        <TabsContent value="holidays" className="mt-4">
          <NcoHolidays embedded />
        </TabsContent>
      </Tabs>
    </div>
  );
}
