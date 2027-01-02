import { describe, expect, it, vi } from "vitest";

import { authConfig, DEV_USERS } from "@/auth.config";
import { OWNER_EMAIL } from "@/lib/config";

type Authorized = (args: { auth: unknown; request: { nextUrl: URL } }) => boolean | Response;
const authorized = authConfig.callbacks!.authorized as unknown as Authorized;

function visit(path: string, auth: unknown) {
  const out = authorized({ auth, request: { nextUrl: new URL(`https://sms.test${path}`) } });
  if (!(out instanceof Response)) return out;
  const to = new URL(out.headers.get("location")!);
  return `redirect:${to.pathname}${to.search}`;
}

const user = (role?: string) => ({ user: { email: "x@317atc.co.uk" }, role });

describe("middleware authorized()", () => {
  it("sends signed-out visitors to /login, and signed-in ones away from it", () => {
    expect(visit("/cadets", null)).toBe("redirect:/login?callbackUrl=%2Fcadets");
    expect(visit("/", {})).toBe("redirect:/login");
    expect(visit("/login", null)).toBe(true);
    expect(visit("/login", user("staff"))).toBe("redirect:/");
  });

  it("remembers the page a signed-out visitor wanted, query and all", () => {
    expect(visit("/stats?range=1y&flight=A", null)).toBe(
      "redirect:/login?callbackUrl=%2Fstats%3Frange%3D1y%26flight%3DA"
    );
    // Signing in goes to the dashboard anyway, and nobody wants to come back
    // to "Not authorised".
    expect(visit("/", null)).toBe("redirect:/login");
    expect(visit("/unauthorized", null)).toBe("redirect:/login");
  });

  it("sends a signed-in user with no role to /unauthorized, and lets them see it", () => {
    expect(visit("/", user())).toBe("redirect:/unauthorized");
    expect(visit("/unauthorized", user())).toBe(true);
  });

  it.each([
    ["signed out", null, "redirect:/login?callbackUrl=%2Fstats"],
    ["no role", user(), "redirect:/unauthorized"],
    ["nco", user("nco"), true],
    ["snco", user("snco"), true],
    ["staff", user("staff"), true],
  ])("the stats page for %s", (_who, auth, expected) => {
    expect(visit("/stats", auth)).toBe(expected);
    if (auth) expect(visit("/stats?range=1y&flight=A", auth)).toBe(expected);
  });

  it("applies the shared access rules", () => {
    expect(visit("/stores/uniform/stock", user("staff"))).toBe(true);
    expect(visit("/stores/uniform/stock", user("nco"))).toBe("redirect:/unauthorized");
    expect(visit("/assessments/inspection", user("snco"))).toBe(true);
    expect(visit("/assessments/inspection", user("nco"))).toBe("redirect:/unauthorized");
    expect(visit("/nco-team/session-plans/3", user("nco"))).toBe(true);
    expect(visit("/assessments/moi", user("staff"))).toBe(true);
    expect(visit("/assessments/moi", user("snco"))).toBe("redirect:/unauthorized");
    expect(visit("/assessments/moi", user("nco"))).toBe("redirect:/unauthorized");
  });

  it.each(["/data/backups", "/data/usage", "/data/usage/x"])(
    "keeps %s to the owner, sending other staff to /unauthorized before the page loads",
    (path) => {
      expect(visit(path, user("staff"))).toBe("redirect:/unauthorized");
      expect(visit(path, user("nco"))).toBe("redirect:/unauthorized");
      // Email case differs between Google and our config; still the owner.
      const owner = { user: { email: OWNER_EMAIL.toUpperCase() }, role: "staff" };
      expect(visit(path, owner)).toBe(true);
    }
  );

  it("doesn't mistake a lookalike path for an owner page", () => {
    expect(visit("/usages", user("staff"))).toBe(true);
  });
});

describe("session callback", () => {
  it("exposes only what the client needs", () => {
    const session = (authConfig.callbacks!.session as unknown as (a: unknown) => Record<string, unknown>)({
      session: { user: {} },
      token: { id_token: "t", role: "nco", error: undefined, refresh_token: "secret" },
    });
    expect(session).toEqual({ user: {}, id_token: "t", role: "nco", error: undefined });
  });
});

describe("config", () => {
  it("rolls the session for a year and re-signs hourly", () => {
    expect(authConfig.session?.maxAge).toBe(365 * 24 * 60 * 60);
    expect(authConfig.session?.updateAge).toBe(60 * 60);
  });

  it("namespaces every auth cookie and keeps them httpOnly", () => {
    for (const cookie of Object.values(authConfig.cookies ?? {})) {
      expect(cookie?.name?.startsWith("sms.")).toBe(true);
      expect(cookie?.options?.httpOnly).toBe(true);
    }
  });

  it("only offers the dev login when explicitly enabled", async () => {
    expect(authConfig.providers).toHaveLength(1);
    vi.stubEnv("AUTH_DEV_BYPASS", "1");
    vi.resetModules();
    const { authConfig: devConfig } = await import("@/auth.config");
    expect(devConfig.providers).toHaveLength(2);
  });

  it("ignores AUTH_DEV_BYPASS on a production build", async () => {
    vi.stubEnv("AUTH_DEV_BYPASS", "1");
    vi.stubEnv("NODE_ENV", "production");
    vi.resetModules();
    const { authConfig: prodConfig, devBypassEnabled } = await import("@/auth.config");
    expect(devBypassEnabled()).toBe(false);
    expect(prodConfig.providers).toHaveLength(1);
  });

  it("offers the dev login on the cluster's preview image, a production build", async () => {
    vi.stubEnv("AUTH_DEV_BYPASS", "1");
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_PREVIEW_BUILD", "1");
    vi.resetModules();
    const { authConfig: previewConfig } = await import("@/auth.config");
    expect(previewConfig.providers).toHaveLength(2);
  });

  it("keeps the dev login off a preview image unless AUTH_DEV_BYPASS is set too", async () => {
    vi.stubEnv("AUTH_DEV_BYPASS", "");
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_PREVIEW_BUILD", "1");
    vi.resetModules();
    const { devBypassEnabled } = await import("@/auth.config");
    expect(devBypassEnabled()).toBe(false);
  });

  it("dev accounts match the API's _dev_fake_email", () => {
    expect(DEV_USERS.staff.email).toBe("ci.mcdonald@317atc.co.uk");
    expect(DEV_USERS.snco.email).toBe("dev.snco@317atc.co.uk");
    expect(DEV_USERS.nco.email).toBe("dev.nco@317atc.co.uk");
  });
});
