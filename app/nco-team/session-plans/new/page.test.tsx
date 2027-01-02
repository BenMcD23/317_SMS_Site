// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const SESSION = { data: { id_token: "tok", role: "nco" }, status: "authenticated" };
vi.mock("next-auth/react", () => ({ useSession: () => SESSION }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

import NewSessionPlanPage from "@/app/nco-team/session-plans/new/page";

const MB = 1024 * 1024;

/** A file that reports the given size without holding that many bytes. */
function fileOf(name: string, size: number) {
  const f = new File(["png"], name, { type: "image/png" });
  Object.defineProperty(f, "size", { value: size });
  return f;
}

function renderAndPick(file: File) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <NewSessionPlanPage />
    </QueryClientProvider>
  );
  const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
  fireEvent.change(input, { target: { files: [file] } });
}

describe("new session plan: attachment size", () => {
  it("queues an 8 MB map, which the old 5 MB limit refused", () => {
    renderAndPick(fileOf("map.png", 8 * MB));
    expect(toast.error).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Remove map.png" })).toBeInTheDocument();
    expect(screen.getByText(/up to 10 MB each/)).toBeInTheDocument();
  });

  it("refuses a file over 10 MB and says the limit", () => {
    renderAndPick(fileOf("huge.png", 10 * MB + 1));
    expect(toast.error).toHaveBeenCalledWith("huge.png: each file must be under 10 MB.");
    expect(screen.queryByRole("button", { name: "Remove huge.png" })).not.toBeInTheDocument();
  });
});
