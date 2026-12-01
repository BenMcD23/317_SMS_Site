// Shared types, the form schema and write calls for the discipline log.
//
// Staff-only: the adult SNCOs keep it, and no cadet (NCOs and cadet SNCOs
// included) ever sees it. The API enforces that; the site only hides the link.

"use client";

import { z } from "zod";

import { API_BASE } from "@/lib/config";
import { apiRequest } from "@/lib/api-fetch";

export interface DisciplineEntry {
  id: number;
  /** Null once the cadet has left; `cadet_name` is the snapshot then. */
  cadet_cin: number | null;
  cadet_name: string;
  flight: string | null;
  incident_date: string | null;
  description: string;
  /** Null until someone records what was done about it. */
  action_taken: string | null;
  logged_by: string;
  is_mine: boolean;
  can_change: boolean;
  created_at: string | null;
  updated_at: string | null;
}

export interface DisciplineList {
  entries: DisciplineEntry[];
}

export interface DisciplineBody {
  cadet_cin: number;
  incident_date: string;
  description: string;
  action_taken: string | null;
}

/**
 * The log form. `today` is passed in rather than read here so the "not in the
 * future" rule is testable and matches the user's own day (`todayLocal()`),
 * which is also what the API compares against.
 */
export function disciplineSchema(today: string) {
  return z.object({
    cadetCin: z.number().int().positive("Choose the cadet"),
    cadetName: z.string(),
    incidentDate: z
      .string()
      .min(1, "Enter the date it happened")
      .refine((d) => d <= today, "Choose today or an earlier day"),
    description: z.string().trim().min(1, "Say what happened").max(4000, "Keep it under 4000 characters"),
    actionTaken: z.string().trim().max(4000, "Keep it under 4000 characters"),
  });
}

export type DisciplineForm = z.infer<ReturnType<typeof disciplineSchema>>;

/** The body the API takes: a blank action is sent as null, so it reads "not yet". */
export function disciplinePayload(v: DisciplineForm): DisciplineBody {
  const action = v.actionTaken.trim();
  return {
    cadet_cin: v.cadetCin,
    incident_date: v.incidentDate,
    description: v.description.trim(),
    action_taken: action || null,
  };
}

function request<T>(token: string, path: string, init: { method: string; body?: unknown }): Promise<T> {
  return apiRequest<T>(token, `${API_BASE}/discipline${path}`, init, "Couldn't save the entry.");
}

export function logEntry(token: string, body: DisciplineBody): Promise<DisciplineEntry> {
  return request<DisciplineEntry>(token, "", { method: "POST", body });
}

export function editEntry(token: string, id: number, body: DisciplineBody): Promise<DisciplineEntry> {
  return request<DisciplineEntry>(token, `/${id}`, { method: "PUT", body });
}

export function deleteEntry(token: string, id: number): Promise<{ ok: boolean }> {
  return request<{ ok: boolean }>(token, `/${id}`, { method: "DELETE" });
}
