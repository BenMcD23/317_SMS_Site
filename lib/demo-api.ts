import { API_BASE } from "@/lib/config";

/**
 * Server-side calls to the API's demo sign-in, where people click their own
 * name instead of using Google (docs/demo.md in the API repo). Not through
 * proxyToApi: these run before anyone is signed in, so there's no token yet.
 *
 * The API alone decides whether a demo is running. Outside one its /demo
 * routes don't exist, and every call here gets a 404.
 */
export async function demoApi(path: string, body?: unknown): Promise<Response> {
  return fetch(`${API_BASE}/demo${path}`, {
    ...(body === undefined
      ? {}
      : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
    cache: "no-store",
    // Sign-in waits on this; a hung API mustn't hold it up.
    signal: AbortSignal.timeout(8000),
  });
}

export type DemoUser = { id: string; email: string; name: string; demo_token: string };

/** The session user for a clicked name, or null if the API won't have it. */
export async function demoSignIn(personId: string, passcode: string): Promise<DemoUser | null> {
  try {
    const res = await demoApi("/sign-in", { person_id: personId, passcode });
    if (!res.ok) return null;
    const { token, email, name } = await res.json();
    return { id: personId, email, name, demo_token: token };
  } catch (e) {
    console.error("[demo] sign-in failed:", e);
    return null;
  }
}
