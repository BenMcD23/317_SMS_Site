"use client";

import { useState } from "react";
import { signIn } from "next-auth/react";
import { ChevronRight } from "lucide-react";

import { ErrorAlert } from "@317/ui-common/components/error-alert";
import { Button } from "@317/ui-common/components/ui/button";
import { Input } from "@317/ui-common/components/ui/input";
import { Label } from "@317/ui-common/components/ui/label";

type DemoPerson = { id: string; name: string; rank: string; role: "staff" | "snco" | "nco" };

const GROUPS: { role: DemoPerson["role"]; label: string }[] = [
  { role: "nco", label: "NCOs" },
  { role: "snco", label: "SNCOs" },
  { role: "staff", label: "Staff" },
];

/**
 * The demo's sign-in: the passcode, then click your name. The names are real
 * and the demo is on a public address, so they aren't fetched until the
 * passcode is right. The cadet portal has the same one; it's a copy, not in
 * ui-common, because the demo is a one-off.
 */
export function DemoSignIn({ callback }: { callback: string }) {
  const [passcode, setPasscode] = useState("");
  const [people, setPeople] = useState<DemoPerson[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function showNames(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/demo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ passcode }),
      });
      const body = await res.json().catch(() => null);
      if (res.ok && Array.isArray(body)) setPeople(body);
      else if (res.status === 403) setError("That passcode isn't right. Check it and try again.");
      else setError("The demo isn't answering. Wait a minute and try again.");
    } catch {
      setError("The demo isn't answering. Check your signal and try again.");
    } finally {
      setBusy(false);
    }
  }

  async function pick(person: DemoPerson) {
    setBusy(true);
    try {
      await signIn("credentials", { person: person.id, passcode, redirectTo: callback });
    } catch {
      setError("Sign-in didn't finish. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      {error && <ErrorAlert title="Couldn't sign you in" message={error} />}
      {people === null ? (
        <form onSubmit={showNames} className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor="demo-passcode">Demo passcode</Label>
            <Input
              id="demo-passcode"
              className="h-11"
              value={passcode}
              onChange={(e) => setPasscode(e.target.value)}
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
            />
          </div>
          <Button type="submit" size="lg" disabled={busy || !passcode.trim()}>
            Show names
          </Button>
        </form>
      ) : (
        <>
          <p className="text-sm">Pick your own name. Everyone gets their own account.</p>
          {GROUPS.map(({ role, label }) => {
            const members = people.filter((p) => p.role === role);
            if (members.length === 0) return null;
            return (
              <section key={role} aria-labelledby={`demo-${role}`} className="flex flex-col gap-2 text-left">
                <h2 id={`demo-${role}`} className="text-sm font-semibold">
                  {label}
                </h2>
                <ul className="bg-card divide-y overflow-hidden rounded-lg border">
                  {members.map((p) => (
                    <li key={p.id}>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => pick(p)}
                        className="hover:bg-muted/50 focus-visible:ring-ring/50 flex min-h-12 w-full items-center gap-3 px-4 py-2 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-inset disabled:opacity-50"
                      >
                        <span className="min-w-0 flex-1">
                          <span className="text-muted-foreground">{p.rank}</span>{" "}
                          <span className="font-medium">{p.name}</span>
                        </span>
                        <ChevronRight className="text-muted-foreground size-4 shrink-0" aria-hidden />
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </>
      )}
    </div>
  );
}
