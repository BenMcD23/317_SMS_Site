"use client";

import { Suspense } from "react";
import Image from "next/image";
import { useSearchParams } from "next/navigation";
import { signIn } from "next-auth/react";
import { Button } from "@317/ui-common/components/ui/button";
import { ErrorAlert } from "@317/ui-common/components/error-alert";
import { devSignInBuild } from "@/lib/config";
import { safeCallback } from "@/lib/redirect";
import { DemoSignIn } from "@/components/demo/demo-sign-in";
import { useDemo } from "@/components/demo/use-demo";
import { Skeleton } from "@317/ui-common/components/ui/skeleton";

function GoogleIcon() {
  return (
    <svg data-icon="inline-start" viewBox="0 0 24 24" aria-hidden>
      <path
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
        fill="#4285F4"
      />
      <path
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
        fill="#34A853"
      />
      <path
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z"
        fill="#FBBC05"
      />
      <path
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
        fill="#EA4335"
      />
    </svg>
  );
}

/** What Auth.js (or auth.ts) puts in `?error=`, in words. Before this a refused
 *  sign-in came back to a login page that said nothing at all. */
function signInError(code: string | null): string | null {
  if (!code) return null;
  if (code === "AccessDenied")
    return "That Google account isn't in the staff or NCO teams. Use your squadron account, or ask the squadron staff team to add you.";
  if (code === "AccessCheckFailed")
    return "We couldn't check your access just now. Wait a minute and try again.";
  return "Sign-in didn't finish. Try again.";
}

/** useSearchParams needs a Suspense boundary or the page fails to prerender. */
export default function LoginPage() {
  return (
    <Suspense>
      <Login />
    </Suspense>
  );
}

function Login() {
  const params = useSearchParams();
  const callback = safeCallback(params.get("callbackUrl"));
  const error = signInError(params.get("error"));
  const { demo, checking } = useDemo();
  return (
    <div className="grid min-h-screen lg:grid-cols-[5fr_4fr]">
      {/* Brand panel: a wash of the sidebar accent, nothing busier. */}
      <div className="bg-sidebar text-sidebar-foreground relative hidden overflow-hidden lg:flex lg:flex-col lg:justify-between lg:p-12">
        <div className="from-sidebar-primary/25 pointer-events-none absolute inset-0 bg-gradient-to-br via-transparent to-transparent" />
        <div className="relative flex items-center gap-3">
          <Image src="/icon.jpg" alt="" width={40} height={40} className="rounded-md object-cover" />
          <div className="leading-tight">
            <p className="text-sm font-semibold">317 (Failsworth) Squadron</p>
            <p className="text-sidebar-foreground/60 text-xs">Royal Air Force Air Cadets</p>
          </div>
        </div>
        <div className="relative flex max-w-md flex-col gap-3">
          <p className="text-sidebar-accent-foreground text-3xl font-semibold tracking-tight text-balance">
            Squadron Management System
          </p>
          <p className="text-sidebar-foreground/70 text-sm leading-relaxed">
            Marking sheets, stores and parade night tools for staff and NCOs.
          </p>
        </div>
        <p className="text-sidebar-foreground/50 relative text-xs">For 317 staff and NCOs.</p>
      </div>

      <div className="flex items-center justify-center p-6">
        <div className="flex w-full max-w-sm flex-col gap-8">
          <div className="flex flex-col items-center gap-5 text-center lg:items-start lg:text-left">
            <Image
              src="/icon.jpg"
              alt="317 Squadron crest"
              width={72}
              height={72}
              className="rounded-xl object-cover lg:hidden"
              priority
            />
            <div className="flex flex-col gap-1.5">
              <h1 className="text-2xl font-semibold tracking-tight">Sign in</h1>
            </div>
          </div>

          {error && <ErrorAlert title="Couldn't sign you in" message={error} />}

          {checking ? (
            <Skeleton className="h-10 w-full" />
          ) : demo ? (
            <DemoSignIn callback={callback} />
          ) : (
            <>
              <Button
                variant="outline"
                size="lg"
                className="w-full"
                // prompt=consent here (and only here plus "sign in again"): a
                // deliberate login is what mints a fresh refresh token, which is
                // what keeps the session alive without further Google screens.
                onClick={() => signIn("google", { redirectTo: callback }, { prompt: "consent" })}
              >
                <GoogleIcon />
                Continue with Google
              </Button>

              <p className="text-muted-foreground text-center text-xs lg:text-left">
                Only 317 staff and NCOs can sign in.
              </p>

              {/* ponytail: dev-only role picker for the fake login. The credentials
              provider behind it only exists when AUTH_DEV_BYPASS=1. */}
              {devSignInBuild() && (
                <div className="flex flex-col gap-2 border-t pt-6">
                  <p className="text-muted-foreground text-xs">Dev sign-in</p>
                  <div className="flex gap-2">
                    {(["staff", "snco", "nco"] as const).map((role) => (
                      <Button
                        key={role}
                        variant="secondary"
                        size="sm"
                        className="flex-1 uppercase"
                        onClick={() => signIn("credentials", { role, redirectTo: callback })}
                      >
                        {role}
                      </Button>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
