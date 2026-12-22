"use client";

import { useState } from "react";
import { toast } from "sonner";

import { downloadPng } from "@/lib/download";

/**
 * Save part of the page as a picture from a button: busy while it's drawn, and
 * a toast if it can't be. Shared by every PNG button so they behave alike.
 */
export function useSavePng(failed = "Couldn't make the picture. Try again.") {
  const [saving, setSaving] = useState(false);
  async function savePng(filename: string, node: HTMLElement | null, options?: { width?: number }) {
    if (!node) return;
    setSaving(true);
    try {
      await downloadPng(filename, node, options);
    } catch {
      toast.error(failed);
    } finally {
      setSaving(false);
    }
  }
  return { saving, savePng };
}
