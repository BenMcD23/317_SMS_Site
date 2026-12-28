// auth.ts — who may sign in, how roles are looked up, and how a session's
// Google tokens are kept alive. NextAuth is replaced so the callbacks can be
// driven directly.
import { beforeEach, describe, expect, it, vi, type Mock } from "vitest";

type Callbacks = {
  jwt: (args: Record<string, unknown>) => Promise<Record<string, unknown>>;
  signIn: (args: Record<string, unknown>) => Promise<boolean | string>;
};
let config: { callbacks: Callbacks };

vi.mock("next-auth", () => ({
  default: (cfg: { callbacks: Callbacks }) => {
    config = cfg;
    return { handlers: {}, signIn: vi.fn(), signOut: vi.fn(), auth: vi.fn() };
  },
}));

// The request a sign-in arrives on, whose cookie may hold the old session.
let cookie = "";
vi.mock("next/headers", () => ({ headers: async () => new Headers({ cookie }) }));

const now = () => Math.floor(Date.now() / 1000);
const idToken = (exp: number) => `h.${Buffer.from(JSON.stringify({ exp })).toString("base64url")}.sig`;

async function load() {
  vi.resetModules();
  await import("@/auth");
  return config.callbacks;
}

// fetch goes to Google's token endpoint or to the API's GET /access/me; each has
// its own fake so a test about one isn't counting calls to the other.
type FakeFetch = Mock<(url: string, init: RequestInit) => Promise<Response>>;
let googleToken: FakeFetch;
let accessMe: FakeFetch;
function googleAnswers(...responses: (() => Response)[]) {
  googleToken = vi.fn(async () => (responses.length > 1 ? responses.shift()! : responses[0])());
}
function accessAnswers(answer: () => Response) {
  accessMe = vi.fn(async () => answer());
}
const is =
  (role: string | null, is_oc = false) =>
  () =>
    Response.json({ role, is_oc });
const down = () => new Response("down", { status: 503 });
const account = (extra: Record<string, unknown> = {}) => ({
  provider: "google",
  id_token: idToken(now() + 3600),
  ...extra,
});

beforeEach(() => {
  cookie = "";
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubEnv("GOOGLE_CLIENT_ID", "cid");
  vi.stubEnv("GOOGLE_CLIENT_SECRET", "secret");
  googleAnswers(() => new Response("unexpected Google call", { status: 500 }));
  accessAnswers(is("staff"));
  vi.stubGlobal("fetch", (url: string, init: RequestInit) =>
    String(url).endsWith("/access/me") ? accessMe(url, init) : googleToken(url, init)
  );
});

describe("signIn", () => {
  const user = { email: "someone@317atc.co.uk" };

  it.each(["staff", "snco", "nco"])("admits %s, asking the API with the new id_token", async (role) => {
    const cb = await load();
    accessAnswers(is(role));
    const acc = account();
    expect(await cb.signIn({ user, account: acc })).toBe(true);
    expect(accessMe.mock.calls[0][1].headers).toEqual({ Authorization: `Bearer ${acc.id_token}` });
  });

  it("refuses someone in none of the groups, and an account outside the squadron", async () => {
    const cb = await load();
    accessAnswers(is(null));
    expect(await cb.signIn({ user, account: account() })).toBe(false);
    accessAnswers(() => new Response("{}", { status: 403 }));
    expect(await cb.signIn({ user: { email: "parent@gmail.com" }, account: account() })).toBe(false);
  });

  it("refuses an account with no email or no id_token without asking", async () => {
    const cb = await load();
    expect(await cb.signIn({ user: {}, account: account() })).toBe(false);
    expect(await cb.signIn({ user, account: { provider: "google" } })).toBe(false);
    expect(accessMe).not.toHaveBeenCalled();
  });

  it.each([
    ["is down", down],
    ["rejects the token", () => new Response("{}", { status: 401 })],
    ["can't be reached", () => Promise.reject(new TypeError("fetch failed")) as unknown as Response],
  ])("an API that %s says 'try again', not 'no access'", async (_why, answer) => {
    const cb = await load();
    accessAnswers(answer);
    expect(await cb.signIn({ user, account: account() })).toBe("/login?error=AccessCheckFailed");
  });

  it("lets the dev bypass straight through", async () => {
    const cb = await load();
    expect(await cb.signIn({ user: {}, account: { provider: "credentials" } })).toBe(true);
  });
});

describe("jwt on sign-in", () => {
  it("keeps only the id_token, its own expiry and the role", async () => {
    const cb = await load();
    const exp = now() + 3600;
    const token = await cb.jwt({
      token: { email: "staff@317atc.co.uk" },
      account: {
        provider: "google",
        id_token: idToken(exp),
        refresh_token: "r1",
        access_token: "a",
        expires_at: 1,
      },
      user: { email: "staff@317atc.co.uk" },
    });
    expect(token).toMatchObject({
      id_token: idToken(exp),
      refresh_token: "r1",
      expires_at: exp,
      role: "staff",
    });
    expect(token).not.toHaveProperty("access_token");
    expect(token.error).toBeUndefined();
  });

  // Auth.js starts every sign-in from an empty token, so the grant has to come
  // from the session cookie the sign-in is replacing.
  async function heldSession(email: string) {
    vi.stubEnv("AUTH_SECRET", "test-secret");
    const { encode } = await import("next-auth/jwt");
    const name = "sms.session-token";
    cookie = `${name}=${await encode({ token: { email, refresh_token: "kept" }, secret: "test-secret", salt: name })}`;
  }

  it("a silent re-auth without a refresh token keeps the one the old session held", async () => {
    const cb = await load();
    accessAnswers(is("nco"));
    await heldSession("nco@317atc.co.uk");
    const user = { email: "nco@317atc.co.uk" };
    const token = await cb.jwt({ token: {}, account: account(), user });
    expect(token.refresh_token).toBe("kept");
    expect(token.role).toBe("nco");
    // A new grant from the consent screen still wins.
    const consented = await cb.jwt({ token: {}, account: account({ refresh_token: "new" }), user });
    expect(consented.refresh_token).toBe("new");
  });

  it("never takes over a refresh token from someone else's session on a shared device", async () => {
    const cb = await load();
    await heldSession("other@317atc.co.uk");
    const token = await cb.jwt({ token: {}, account: account(), user: { email: "staff@317atc.co.uk" } });
    expect(token.refresh_token).toBeUndefined();
  });

  it("an old cookie that can't be read doesn't stop the sign-in", async () => {
    const cb = await load();
    vi.stubEnv("AUTH_SECRET", "test-secret");
    cookie = "sms.session-token=rubbish";
    const token = await cb.jwt({ token: {}, account: account(), user: { email: "staff@317atc.co.uk" } });
    expect(token).toMatchObject({ role: "staff", refresh_token: undefined });
  });

  it("an unreadable id_token falls back to the account's expiry", async () => {
    const cb = await load();
    const token = await cb.jwt({
      token: {},
      account: { provider: "google", id_token: "not-a-jwt", expires_at: 12345 },
      user: { email: "staff@317atc.co.uk" },
    });
    expect(token.expires_at).toBe(12345);
  });

  it("fails the sign-in when the role can't be read, rather than saving a session with none", async () => {
    // That session would sit on /unauthorized until its next renewal.
    const cb = await load();
    accessAnswers(down);
    await expect(
      cb.jwt({ token: {}, account: account(), user: { email: "staff@317atc.co.uk" } })
    ).rejects.toThrow("503");
  });

  it("keeps whether this is the OC", async () => {
    const cb = await load();
    accessAnswers(is("staff", true));
    const token = await cb.jwt({ token: {}, account: account(), user: { email: "staff@317atc.co.uk" } });
    expect(token).toMatchObject({ role: "staff", is_oc: true });
  });

  it("the dev bypass gets a role-suffixed fake token that outlives the session", async () => {
    const cb = await load();
    const token = await cb.jwt({
      token: {},
      account: { provider: "credentials" },
      user: { email: "dev.snco@317atc.co.uk" },
    });
    expect(token).toMatchObject({ role: "snco", id_token: "dev-fake-token:snco" });
    expect(token.expires_at as number).toBeGreaterThan(now() + 365 * 24 * 3600);
  });

  it("a demo name keeps the token the API gave it and the role the API says", async () => {
    accessAnswers(is("nco"));
    const cb = await load();
    const user = { email: "demo.nina-dummy@317atc.co.uk", demo_token: "demo-token:nina-dummy:x" };
    const token = await cb.jwt({ token: {}, account: { provider: "credentials" }, user });
    expect(token).toMatchObject({ role: "nco", is_oc: false, id_token: user.demo_token });
    expect(accessMe.mock.lastCall![1].headers).toEqual({ Authorization: `Bearer ${user.demo_token}` });
    // Not signed in with a guessed role when the API can't say.
    accessAnswers(down);
    await expect(cb.jwt({ token: {}, account: { provider: "credentials" }, user })).rejects.toThrow();
  });
});

describe("jwt renewal", () => {
  const fresh =
    (exp = now() + 3600, extra: Record<string, unknown> = {}) =>
    () =>
      new Response(JSON.stringify({ id_token: idToken(exp), ...extra }), { status: 200 });

  it("leaves a token with plenty of life alone — same object, no Google call", async () => {
    const cb = await load();
    googleAnswers(fresh());
    const token = {
      email: "staff@317atc.co.uk",
      expires_at: now() + 3000,
      refresh_token: "r",
      role: "staff",
    };
    expect(await cb.jwt({ token })).toBe(token);
    expect(googleToken).not.toHaveBeenCalled();
  });

  it("renews near expiry, re-checks the role, and keeps the refresh token Google didn't resend", async () => {
    const cb = await load();
    const exp = now() + 3600;
    googleAnswers(fresh(exp));
    accessAnswers(is(null)); // removed from staff since signing in
    const token = await cb.jwt({
      token: {
        email: "staff@317atc.co.uk",
        expires_at: now() + 120,
        refresh_token: "r",
        role: "staff",
        id_token: "old",
      },
    });
    expect(token).toMatchObject({ id_token: idToken(exp), expires_at: exp, refresh_token: "r" });
    expect(token.role).toBeUndefined();
    const body = googleToken.mock.calls[0][1].body as URLSearchParams;
    expect(body.get("grant_type")).toBe("refresh_token");
    expect(body.get("refresh_token")).toBe("r");
  });

  it("re-asks the API about OC on renewal, keeping the old answer if it's down", async () => {
    const cb = await load();
    googleAnswers(fresh());
    accessAnswers(is("staff", true));
    const base = { email: "staff@317atc.co.uk", expires_at: now() + 120, role: "staff" };
    expect((await cb.jwt({ token: { ...base, refresh_token: "oc1", is_oc: false } })).is_oc).toBe(true);

    accessAnswers(down);
    expect((await cb.jwt({ token: { ...base, refresh_token: "oc2", is_oc: true } })).is_oc).toBe(true);
  });

  it("keeps the existing role when the re-check gets no answer", async () => {
    const cb = await load();
    googleAnswers(fresh());
    accessAnswers(down);
    const token = await cb.jwt({
      token: { email: "staff@317atc.co.uk", expires_at: now() + 120, refresh_token: "r2", role: "staff" },
    });
    expect(token.role).toBe("staff");
  });

  it("a blip while the token still works stays invisible to the user", async () => {
    const cb = await load();
    googleAnswers(() => new Response("backend error", { status: 503 }));
    const token = { email: "s", expires_at: now() + 300, refresh_token: "r3", role: "staff" };
    expect(await cb.jwt({ token })).toBe(token);
  });

  it("a blip after the token has died is reported as retryable", async () => {
    const cb = await load();
    googleAnswers(() => new Response("backend error", { status: 503 }));
    const token = await cb.jwt({ token: { email: "s", expires_at: now() - 10, refresh_token: "r4" } });
    expect(token.error).toBe("RefreshAccessTokenError");
    expect(token.refresh_token).toBe("r4");
  });

  it("a dead grant drops the refresh token and asks for a consent sign-in", async () => {
    const cb = await load();
    googleAnswers(() => new Response('{"error":"invalid_grant"}', { status: 400 }));
    const token = await cb.jwt({ token: { email: "s", expires_at: now() + 300, refresh_token: "r5" } });
    expect(token.error).toBe("RefreshTokenExpired");
    expect(token.refresh_token).toBeUndefined();
  });

  it("with no refresh token, the session lasts exactly as long as the id_token", async () => {
    const cb = await load();
    googleAnswers(fresh());
    const usable = { expires_at: now() + 300 };
    expect(await cb.jwt({ token: usable })).toBe(usable);
    expect((await cb.jwt({ token: { expires_at: now() + 30 } })).error).toBe("RefreshTokenExpired");
    expect(googleToken).not.toHaveBeenCalled();
  });

  it("keeps the current id_token when Google sends none, unless it's already stale", async () => {
    const cb = await load();
    const current = idToken(now() + 300);
    googleAnswers(() => new Response(JSON.stringify({ access_token: "a" }), { status: 200 }));
    const kept = await cb.jwt({
      token: { email: "s", expires_at: now() + 120, refresh_token: "r6", id_token: current },
    });
    // Five minutes left is plenty, so the current id_token is carried forward.
    expect(kept.id_token).toBe(current);

    const stale = idToken(now() + 30);
    const cb2 = await load();
    googleAnswers(() => new Response(JSON.stringify({}), { status: 200 }));
    const out = await cb2.jwt({
      token: { email: "s", expires_at: now() + 120, refresh_token: "r7", id_token: stale },
    });
    // Google's answer would leave a token with under a minute to live, so the
    // renewal fails — but the session hasn't died yet, so it stays quiet.
    expect(out.id_token).toBe(stale);
    expect(out.error).toBeUndefined();
  });

  it("parallel requests share one renewal", async () => {
    const cb = await load();
    googleAnswers(fresh());
    const token = () => ({
      email: "staff@317atc.co.uk",
      expires_at: now() + 120,
      refresh_token: "shared",
      role: "staff",
    });
    await Promise.all([cb.jwt({ token: token() }), cb.jwt({ token: token() }), cb.jwt({ token: token() })]);
    expect(googleToken).toHaveBeenCalledOnce();
  });

  it("a failed renewal backs off instead of hitting Google on every request", async () => {
    const cb = await load();
    googleAnswers(() => new Response("err", { status: 500 }));
    const token = () => ({ email: "s", expires_at: now() + 300, refresh_token: "backoff" });
    await cb.jwt({ token: token() });
    await cb.jwt({ token: token() });
    expect(googleToken).toHaveBeenCalledOnce();
  });
});
