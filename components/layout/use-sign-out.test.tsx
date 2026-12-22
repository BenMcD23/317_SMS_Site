// @vitest-environment jsdom
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({
  session: { data: { id_token: "tok", role: "nco", user: { email: "a@x", name: "Ann Lee" } } },
  signOut: vi.fn(),
}));
vi.mock("next-auth/react", () => ({ useSession: () => auth.session, signOut: auth.signOut }));

import { useSignOut } from "@/components/layout/use-sign-out";
import { queueWrite } from "@/lib/outbox";

function Harness() {
  const { requestSignOut, signOutDialog } = useSignOut();
  return (
    <>
      <button onClick={requestSignOut}>Sign out</button>
      {signOutDialog}
    </>
  );
}

const unsubscribe = vi.fn(async () => true);
const getSubscription = vi.fn();

beforeEach(() => {
  localStorage.clear();
  auth.signOut.mockReset();
  unsubscribe.mockClear();
  getSubscription.mockReset().mockResolvedValue({ endpoint: "https://push.test/1", unsubscribe });
  vi.stubGlobal("PushManager", class {});
  vi.stubGlobal("Notification", class {});
  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value: { getRegistration: async () => ({ pushManager: { getSubscription } }) },
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response("{}"))
  );
});
afterEach(() => {
  vi.useRealTimers();
  Reflect.deleteProperty(navigator, "serviceWorker");
});

const press = (name: string) => userEvent.click(screen.getByRole("button", { name }));
const signedOut = () => waitFor(() => expect(auth.signOut).toHaveBeenCalledWith({ callbackUrl: "/login" }));

describe("signing out", () => {
  it("stops this device getting the person's notifications, then signs out", async () => {
    render(<Harness />);
    await press("Sign out");
    await signedOut();
    const [url, init] = vi.mocked(fetch).mock.calls[0];
    expect(String(url)).toContain("/push/subscriptions/delete");
    expect(JSON.parse(String(init?.body))).toEqual({ endpoint: "https://push.test/1" });
    expect(unsubscribe).toHaveBeenCalledOnce();
  });

  it.each([
    ["offline", () => Promise.reject(new TypeError("offline"))],
    ["an expired token", async () => new Response("{}", { status: 401 })],
  ])("still drops the subscription and signs out with %s", async (_why, answer) => {
    vi.stubGlobal("fetch", vi.fn(answer));
    render(<Harness />);
    await press("Sign out");
    await signedOut();
    expect(unsubscribe).toHaveBeenCalledOnce();
  });

  it("signs out with no notifications set up, and on a browser without push", async () => {
    getSubscription.mockResolvedValue(null);
    render(<Harness />);
    await press("Sign out");
    await signedOut();
    expect(fetch).not.toHaveBeenCalled();

    auth.signOut.mockReset();
    Reflect.deleteProperty(navigator, "serviceWorker");
    await press("Sign out");
    await signedOut();
  });

  it("a service worker that never answers doesn't trap them", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    getSubscription.mockReturnValue(new Promise(() => {}));
    render(<Harness />);
    screen.getByRole("button", { name: "Sign out" }).click();
    await vi.advanceTimersByTimeAsync(3000);
    expect(auth.signOut).toHaveBeenCalledOnce();
  });

  it("asks first when their own sheets are waiting to send", async () => {
    const sheet = { url: "/x", method: "POST", body: {}, label: "Drill" };
    queueWrite({ ...sheet, owner: "a@x" } as Parameters<typeof queueWrite>[0]);
    queueWrite({ ...sheet, owner: "someone@else" } as Parameters<typeof queueWrite>[0]);
    render(<Harness />);
    await press("Sign out");
    expect(await screen.findByText(/1 sheet hasn't been sent yet/)).toBeInTheDocument();
    await press("Cancel");
    expect(auth.signOut).not.toHaveBeenCalled();
    await press("Sign out");
    await press("Confirm");
    await signedOut();
  });
});
