"use client";

import { signOut, useSession } from "next-auth/react";

import { useConfirm } from "@/components/confirm-dialog";
import { outboxFor } from "@/lib/outbox";
import { forgetDevice } from "@/lib/push";

// Signing out must never hang on a service worker or a dead connection.
const FORGET_MS = 3000;

/**
 * Signing out, shared by the sidebar's user menu and the phone's menu. Plain
 * signOut() left the device getting that person's notifications, and said
 * nothing about sheets still waiting for signal. Render `signOutDialog`.
 */
export function useSignOut() {
  const { data: session } = useSession();
  const { confirm, confirmDialog } = useConfirm();

  async function leave() {
    await Promise.race([
      forgetDevice(session?.id_token).catch(() => {}),
      new Promise((resolve) => setTimeout(resolve, FORGET_MS)),
    ]);
    await signOut({ callbackUrl: "/login" });
  }

  function requestSignOut() {
    const waiting = outboxFor(session?.user?.email).length;
    if (!waiting) return void leave();
    confirm(
      waiting === 1
        ? "1 sheet hasn't been sent yet. It stays on this device and sends when you next sign in here. Sign out anyway?"
        : `${waiting} sheets haven't been sent yet. They stay on this device and send when you next sign in here. Sign out anyway?`,
      () => void leave()
    );
  }

  return { requestSignOut, signOutDialog: confirmDialog };
}
