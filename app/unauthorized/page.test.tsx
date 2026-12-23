// @vitest-environment jsdom
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({
  session: { data: null as unknown, status: "authenticated" },
  signOut: vi.fn(),
}));
vi.mock("next-auth/react", () => ({ useSession: () => auth.session, signOut: auth.signOut }));

import UnauthorizedPage from "@/app/unauthorized/page";

describe("not authorised", () => {
  it("someone with no role can sign out, and isn't offered the dashboard that sends them back", async () => {
    auth.session = { data: { user: { email: "x@317atc.co.uk" } }, status: "authenticated" };
    render(<UnauthorizedPage />);
    expect(screen.queryByRole("link", { name: "Back to dashboard" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Sign out" }));
    await waitFor(() => expect(auth.signOut).toHaveBeenCalledWith({ callbackUrl: "/login" }));
  });

  it("someone whose role doesn't cover the page can go back to the dashboard", () => {
    auth.session = { data: { user: { email: "x@317atc.co.uk" }, role: "nco" }, status: "authenticated" };
    render(<UnauthorizedPage />);
    expect(screen.getByRole("link", { name: "Back to dashboard" })).toHaveAttribute("href", "/");
  });
});
