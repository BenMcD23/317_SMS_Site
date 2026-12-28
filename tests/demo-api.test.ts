// The server half of the demo sign-in: /api/demo, and the clicked name being
// turned into a session user.
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();

beforeEach(() => {
  api.mockReset();
  vi.resetModules();
  vi.stubGlobal("fetch", api);
  vi.stubEnv("AUTH_DEV_BYPASS", "1");
  vi.spyOn(console, "error").mockImplementation(() => {});
});

const get = async () => (await import("@/app/api/demo/route")).GET();
const post = async (body: string) =>
  (await import("@/app/api/demo/route")).POST(
    new NextRequest("http://localhost/api/demo", { method: "POST", body })
  );
const sent = () => [
  new URL(api.mock.lastCall![0]).pathname,
  JSON.parse(api.mock.lastCall![1].body as string),
];

describe("GET /api/demo", () => {
  it.each([
    ["a demo", () => Response.json({ enabled: true }), 200, { demo: true }],
    ["an ordinary preview", () => new Response("{}", { status: 404 }), 200, { demo: false }],
    ["a demo switched off", () => Response.json({ enabled: false }), 200, { demo: false }],
    ["an API error", () => new Response("", { status: 500 }), 503, { error: "API unreachable" }],
  ])("%s", async (_what, answer, status, body) => {
    api.mockImplementation(async () => answer());
    const res = await get();
    expect(res.status).toBe(status);
    expect(await res.json()).toEqual(body);
  });

  it("an API that can't be reached is not a no", async () => {
    api.mockRejectedValue(new TypeError("fetch failed"));
    expect((await get()).status).toBe(503);
  });
});

describe("POST /api/demo", () => {
  it("passes the passcode on and the names, or the refusal, back", async () => {
    api.mockImplementation(async () => Response.json([{ id: "nina-dummy" }]));
    expect(await (await post('{"passcode":"p"}')).json()).toEqual([{ id: "nina-dummy" }]);
    expect(sent()).toEqual(["/demo/people", { passcode: "p" }]);
    api.mockImplementation(async () => Response.json({ detail: "no" }, { status: 403 }));
    expect((await post("not json")).status).toBe(403);
    expect(sent()).toEqual(["/demo/people", { passcode: "" }]);
  });

  it("an unreachable API is a 503", async () => {
    api.mockRejectedValue(new TypeError("fetch failed"));
    expect((await post("{}")).status).toBe(503);
  });
});

it("production has no demo, and doesn't ask the API", async () => {
  vi.stubEnv("NODE_ENV", "production");
  expect(await (await get()).json()).toEqual({ demo: false });
  expect((await post('{"passcode":"p"}')).status).toBe(404);
  expect(api).not.toHaveBeenCalled();
});

describe("signing in as a clicked name", () => {
  type Options = { options: { authorize: (c: Record<string, string>) => Promise<unknown> } };
  async function authorize(c: Record<string, string>) {
    const { authConfig } = await import("@/auth.config");
    return (authConfig.providers[1] as unknown as Options).options.authorize(c);
  }

  it("takes who they are and their token from the API", async () => {
    api.mockImplementation(async () =>
      Response.json({ token: "demo-token:n:x", email: "demo.n@317atc.co.uk", name: "Nina Dummy" })
    );
    expect(await authorize({ person: "n", passcode: "p" })).toEqual({
      id: "n",
      email: "demo.n@317atc.co.uk",
      name: "Nina Dummy",
      demo_token: "demo-token:n:x",
    });
    expect(sent()).toEqual(["/demo/sign-in", { person_id: "n", passcode: "p" }]);
  });

  it("a refusal or an outage signs nobody in, rather than the default dev account", async () => {
    api.mockImplementation(async () => new Response("{}", { status: 403 }));
    expect(await authorize({ person: "n", passcode: "wrong" })).toBeNull();
    api.mockRejectedValue(new TypeError("fetch failed"));
    expect(await authorize({ person: "n", passcode: "p" })).toBeNull();
  });
});
