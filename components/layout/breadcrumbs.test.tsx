// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const pathname = vi.hoisted(() => ({ current: "/" }));
vi.mock("next/navigation", () => ({ usePathname: () => pathname.current }));
// One stable object per role: the trail names a section as that role's menu does.
const session = vi.hoisted(() => ({ current: { data: { role: "staff" } } }));
vi.mock("next-auth/react", () => ({ useSession: () => session.current }));

import { HeaderBreadcrumbs } from "@/components/layout/breadcrumbs";

function trail(path: string, role = "staff") {
  pathname.current = path;
  session.current = { data: { role } };
  return render(<HeaderBreadcrumbs />);
}

describe("HeaderBreadcrumbs", () => {
  it("hides every separator on small screens, so the page name never trails a lone '›'", () => {
    const { container } = trail("/stores/uniform/orders");
    const separators = container.querySelectorAll('[data-slot="breadcrumb-separator"]');
    expect(separators).toHaveLength(2);
    for (const sep of separators) expect(sep.className).toContain("hidden md:flex");
    // The page itself is never hidden.
    expect(screen.getByText("Orders").closest("li")?.className ?? "").not.toContain("hidden");
  });

  it("links a cadet record back to the cadet list", () => {
    trail("/cadets/2100003");
    expect(screen.getByRole("link", { name: "Overview" })).toHaveAttribute("href", "/cadets/overview");
  });

  it("names the section the way the signed-in role's menu does", () => {
    trail("/drill", "staff");
    expect(screen.getByText("SNCO")).toBeInTheDocument();
  });

  it("an NCO on Drill sees Training, not the adult SNCOs' section", () => {
    trail("/drill", "nco");
    expect(screen.getByText("Training")).toBeInTheDocument();
    expect(screen.queryByText("SNCO")).not.toBeInTheDocument();
  });

  it("renders nothing for a page the site map doesn't know", () => {
    const { container } = trail("/nowhere");
    expect(container).toBeEmptyDOMElement();
  });
});
