import type { NextAuthConfig } from "next-auth";
import Google from "next-auth/providers/google";
import Credentials from "next-auth/providers/credentials";
import { canAccess, isOwnerOnly } from "./lib/access";
import { devSignInBuild, OWNER_EMAIL } from "./lib/config";
import { demoSignIn } from "./lib/demo-api";

/** Accounts the dev bypass can log in as — must match the API's
 *  `_dev_fake_email` so the fake token resolves to the same role there. */
export const DEV_USERS = {
  staff: { email: "ci.mcdonald@317atc.co.uk", name: "Dev Staff" },
  snco: { email: "dev.snco@317atc.co.uk", name: "Dev SNCO" },
  nco: { email: "dev.nco@317atc.co.uk", name: "Dev NCO" },
} as const;

export type DevRole = keyof typeof DEV_USERS;

/** The dev sign-in signs in as the owner with no credentials, so it needs the
 *  flag AND a build that allows it (`next dev` or the preview image): a stray
 *  env var on a deployed build can't switch it on. Mirrors the API refusing
 *  DEV_FAKE_AUTH outside ENV=dev. */
export const devBypassEnabled = () => process.env.AUTH_DEV_BYPASS === "1" && devSignInBuild();

/** Named here so auth.ts and the middleware can't disagree on it. */
export const SESSION_COOKIE = "sms.session-token";

export const authConfig: NextAuthConfig = {
  session: {
    // Rolling — every session read re-signs the cookie for another full year,
    // so the only way to reach this is to not open the app for a year. Nothing
    // upstream caps it: the cookie is ours, and the Google credential inside it
    // is renewed from the refresh token (see auth.ts) rather than expiring with
    // the session. Group membership is re-checked on every token renewal
    // (~hourly), so a long session doesn't mean a stale role.
    //
    // Lives here rather than in auth.ts so middleware decodes sessions on the
    // same terms the Node routes sign them with.
    maxAge: 365 * 24 * 60 * 60, // 1 year
    // How stale the cookie's own expiry may get before a session read re-signs
    // it. Auth.js defaults to 24h, which let a cookie read 23 hours after the
    // last write still carry the older deadline; hourly keeps the rolling
    // window genuinely rolling without a Set-Cookie on every 5-minute poll.
    updateAge: 60 * 60, // 1 hour
  },
  cookies: {
    sessionToken: {
      name: SESSION_COOKIE,
      options: {
        httpOnly: true,
        sameSite: "lax" as const,
        path: "/",
        secure: process.env.NODE_ENV === "production",
      },
    },
    callbackUrl: {
      name: "sms.callback-url",
      options: {
        httpOnly: true,
        sameSite: "lax" as const,
        path: "/",
        secure: process.env.NODE_ENV === "production",
      },
    },
    csrfToken: {
      name: "sms.csrf-token",
      options: {
        httpOnly: true,
        sameSite: "lax" as const,
        path: "/",
        secure: process.env.NODE_ENV === "production",
      },
    },
    pkceCodeVerifier: {
      name: "sms.pkce.code_verifier",
      options: {
        httpOnly: true,
        sameSite: "lax" as const,
        path: "/",
        secure: process.env.NODE_ENV === "production",
      },
    },
    state: {
      name: "sms.state",
      options: {
        httpOnly: true,
        sameSite: "lax" as const,
        path: "/",
        secure: process.env.NODE_ENV === "production",
      },
    },
    nonce: {
      name: "sms.nonce",
      options: {
        httpOnly: true,
        sameSite: "lax" as const,
        path: "/",
        secure: process.env.NODE_ENV === "production",
      },
    },
  },
  providers: [
    Google({
      clientId: process.env.GOOGLE_CLIENT_ID,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET,
      // access_type=offline is what asks for a refresh token. `prompt` is
      // deliberately absent: an automatic re-auth (a renewal that failed, or a
      // token that died while the tab was closed) then completes as a silent
      // Google redirect instead of a consent screen the user has to click
      // through — which is what "it asks me to log in every time" actually was.
      // The places that mean "log in properly" pass prompt=consent themselves,
      // and that is what mints a fresh refresh token: the login button, the
      // explicit "sign in again", and a re-auth after the refresh grant itself
      // died (RefreshTokenExpired), where a silent redirect would hand back a
      // session with no way to renew.
      authorization: { params: { access_type: "offline" } },
    }),
    // ponytail: dev-only fake login for local Playwright/UI testing.
    // Inert unless AUTH_DEV_BYPASS=1 and the build allows it (devSignInBuild).
    ...(devBypassEnabled()
      ? [
          Credentials({
            credentials: { role: {}, person: {}, passcode: {} },
            authorize: async (c) => {
              // The demo: a clicked name, checked by the API (lib/demo-api.ts).
              if (c?.person) return demoSignIn(String(c.person), String(c.passcode ?? ""));
              const role = String(c?.role ?? "staff");
              return { id: role, ...(DEV_USERS[role as DevRole] ?? DEV_USERS.staff) };
            },
          }),
        ]
      : []),
  ],
  pages: {
    signIn: "/login",
    // Send auth failures to /login rather than @auth/core's bare "server
    // configuration" page. If a session did get created (a raced callback
    // throws after the cookie is set), middleware bounces /login straight to /.
    error: "/login",
  },
  callbacks: {
    // No `jwt` callback here on purpose. This config is what middleware runs,
    // and middleware must not renew tokens: see the note in proxy.ts.
    session({ session, token }) {
      session.id_token = token.id_token;
      session.role = token.role;
      session.is_oc = token.is_oc;
      session.error = token.error;
      return session;
    },
    authorized({ auth, request: { nextUrl } }) {
      const isLoggedIn = !!auth?.user;
      const isLoginPage = nextUrl.pathname === "/login";
      const isUnauthorizedPage = nextUrl.pathname === "/unauthorized";

      if (isLoginPage) {
        if (isLoggedIn) return Response.redirect(new URL("/", nextUrl));
        return true;
      }

      if (!isLoggedIn) {
        // Remember where they were going, so a link in an email or a
        // notification opens its page after signing in, not the dashboard.
        const login = new URL("/login", nextUrl);
        const target = nextUrl.pathname + nextUrl.search;
        if (target !== "/" && !isUnauthorizedPage) login.searchParams.set("callbackUrl", target);
        return Response.redirect(login);
      }

      // Always allow the unauthorized page for logged-in users
      if (isUnauthorizedPage) return true;

      // Block users with no recognised role
      if (!auth.role) return Response.redirect(new URL("/unauthorized", nextUrl));

      if (!canAccess(auth.role, nextUrl.pathname)) {
        return Response.redirect(new URL("/unauthorized", nextUrl));
      }

      const isOwner = (auth.user?.email ?? "").toLowerCase() === OWNER_EMAIL.toLowerCase();
      if (isOwnerOnly(nextUrl.pathname) && !isOwner) {
        return Response.redirect(new URL("/unauthorized", nextUrl));
      }

      return true;
    },
  },
};
