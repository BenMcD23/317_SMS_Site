"use client";

import Link from "next/link";
import { useSession } from "next-auth/react";
import { Button } from "@317/ui-common/components/ui/button";
import { EmptyState } from "@317/ui-common/components/empty-state";
import { useSignOut } from "@/components/layout/use-sign-out";
import { ShieldX } from "lucide-react";

/**
 * Two people land here: someone whose role doesn't cover this page, and
 * someone whose account has no role at all. The dashboard sends the second
 * straight back here, so they need a way out rather than a way back: signing
 * out is how they switch account, or pick up a role they've just been given.
 */
export default function UnauthorizedPage() {
  const { data: session, status } = useSession();
  const { requestSignOut, signOutDialog } = useSignOut();
  const noRole = status !== "loading" && !session?.role;

  return (
    <div className="flex min-h-screen items-center justify-center p-6">
      <EmptyState
        icon={ShieldX}
        title="Not authorised"
        description={
          noRole
            ? "Your account isn't in the staff or NCO teams. If you've just been added, sign out and back in. If not, speak to the squadron staff team."
            : "Your account doesn't have permission to view this page. If you think it should, speak to the squadron staff team."
        }
      >
        <div className="flex flex-wrap justify-center gap-2">
          {!noRole && (
            <Button variant="outline" asChild>
              <Link href="/">Back to dashboard</Link>
            </Button>
          )}
          <Button variant="outline" onClick={requestSignOut}>
            Sign out
          </Button>
        </div>
      </EmptyState>
      {signOutDialog}
    </div>
  );
}
