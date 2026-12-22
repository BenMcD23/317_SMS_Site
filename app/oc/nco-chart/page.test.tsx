// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import NcoChartPage from "@/app/oc/nco-chart/page";
import type { NcoChartData } from "@/lib/nco-chart";

const session = vi.hoisted(() => ({
  oc: {
    data: { id_token: "tok", role: "staff", is_oc: true, user: { email: "oc@317atc.co.uk" } },
    status: "authenticated",
  },
  staff: {
    data: { id_token: "tok", role: "staff", is_oc: false, user: { email: "staff@317atc.co.uk" } },
    status: "authenticated",
  },
  who: "oc" as "oc" | "staff",
}));
vi.mock("next-auth/react", () => ({
  useSession: () => session[session.who],
  signIn: vi.fn(),
  signOut: vi.fn(),
}));
const { toast, domToBlob } = vi.hoisted(() => ({
  toast: { success: vi.fn(), error: vi.fn() },
  domToBlob: vi.fn(),
}));
vi.mock("sonner", () => ({ toast }));
vi.mock("modern-screenshot", () => ({ domToBlob }));

const person = { classification: "Master Air Cadet", moved: false, photo: null };
const CHART: NcoChartData = {
  ranks: ["CWO", "FS", "Sgt", "Cpl"],
  flights: ["A", "B", "C", "NCO"],
  website_photos: true,
  ncos: [
    {
      ...person,
      cin: 1,
      first_name: "Cy",
      last_name: "Top",
      rank: "CWO",
      flight: "NCO",
      record_flight: "NCO",
    },
    {
      ...person,
      cin: 2,
      first_name: "Fay",
      last_name: "Able",
      rank: "FS",
      flight: "A",
      record_flight: "A",
      photo: { source: "upload", version: "v1" },
    },
    {
      ...person,
      cin: 3,
      first_name: "Bo",
      last_name: "Kerr",
      rank: "Cpl",
      flight: "B",
      record_flight: "A",
      moved: true,
      classification: null,
    },
  ],
};

let calls: { method: string; url: string; body: unknown }[];
let writeStatus: number;

function stub(chart: unknown = CHART, status = 200) {
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string, init: RequestInit = {}) => {
      const method = init.method ?? "GET";
      calls.push({ method, url: String(url), body: init.body });
      if (method !== "GET")
        return Promise.resolve(
          new Response(JSON.stringify(writeStatus < 400 ? { ok: true } : { detail: "Not that flight." }), {
            status: writeStatus,
          })
        );
      return Promise.resolve(new Response(JSON.stringify(chart), { status }));
    })
  );
}

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <NcoChartPage />
    </QueryClientProvider>
  );
}

const writes = () => calls.filter((c) => c.method !== "GET");
async function openDialog(name: string) {
  fireEvent.click(await screen.findByRole("button", { name: "Edit chart" }));
  fireEvent.click(screen.getByRole("button", { name: `Change ${name}` }));
  return screen.findByRole("dialog");
}

beforeEach(() => {
  session.who = "oc";
  calls = [];
  writeStatus = 200;
  toast.success.mockReset();
  toast.error.mockReset();
  domToBlob.mockReset();
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:x");
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
});

describe("NCO organisation chart", () => {
  it("shows each NCO in their flight with rank, name and classification, linking to their record", async () => {
    stub();
    renderPage();
    const a = within(await screen.findByRole("region", { name: "A Flight" }));
    expect(a.getByRole("heading", { name: "FS" })).toBeInTheDocument();
    const card = a.getByRole("link", { name: /Able, Fay \(FS\).*Master Air Cadet/ });
    expect(card).toHaveAttribute("href", "/cadets/2");
    const pictures = [...card.querySelectorAll("img")].map((img) => img.getAttribute("src"));
    expect(pictures).toEqual([
      "/insignia/fs.png",
      "/api/oc/nco-chart/2/photo?v=v1",
      "/insignia/master-air-cadet.png",
    ]);
    expect(card).not.toHaveTextContent("317");
    const nco = within(screen.getByRole("region", { name: "NCO" }));
    expect(nco.getByRole("link", { name: /Top, Cy \(CWO\)/ })).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "C Flight" })).getByText("No NCOs")).toBeInTheDocument();
  });

  it("falls back to initials with no photo, or one that won't load", async () => {
    stub();
    renderPage();
    expect(await screen.findByText("BK")).toBeInTheDocument();
    expect(screen.queryByText("FA")).not.toBeInTheDocument();
    fireEvent.error(
      screen.getByRole("link", { name: /Able, Fay/ }).querySelector('img[src^="/api/oc/nco-chart/"]')!
    );
    expect(screen.getByText("FA")).toBeInTheDocument();
  });

  it("turns away other staff without asking the API", () => {
    session.who = "staff";
    stub();
    renderPage();
    expect(screen.getByText("OC access required")).toBeInTheDocument();
    expect(calls).toEqual([]);
  });

  it("says so when the chart can't load, and when there are no NCOs", async () => {
    stub({ detail: "Database is down" }, 500);
    const { unmount } = renderPage();
    expect(await screen.findByText(/Database is down/)).toBeInTheDocument();
    unmount();
    stub({ ...CHART, ncos: [] });
    renderPage();
    expect(await screen.findByText("No NCOs yet")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Download PNG" })).not.toBeInTheDocument();
  });

  it("explains missing photos when the website can't be reached", async () => {
    stub({ ...CHART, website_photos: false });
    renderPage();
    expect(await screen.findByText(/Couldn't reach the website/)).toBeInTheDocument();
  });

  it("uploads a photo and nothing else when only the photo changed", async () => {
    stub();
    renderPage();
    const dialog = within(await openDialog("Top, Cy (CWO)"));
    expect(dialog.getByRole("button", { name: "Save changes" })).toBeDisabled();
    const photo = new File(["x"], "cy.jpg", { type: "image/jpeg" });
    fireEvent.change(dialog.getByLabelText("Photo"), { target: { files: [photo] } });
    fireEvent.click(dialog.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Updated CWO Top"));
    expect(writes()).toHaveLength(1);
    expect(writes()[0]).toMatchObject({
      method: "PUT",
      url: expect.stringMatching(/\/oc\/nco-chart\/1\/photo$/),
    });
    expect((writes()[0].body as FormData).get("file")).toBeInstanceOf(File);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("puts a moved NCO back to following their record", async () => {
    Element.prototype.scrollIntoView = vi.fn();
    Element.prototype.hasPointerCapture = vi.fn(() => false);
    stub();
    renderPage();
    const dialog = within(await openDialog("Kerr, Bo (Cpl)"));
    const select = dialog.getByRole("combobox", { name: "Show in" });
    expect(select).toHaveTextContent("B Flight");
    fireEvent.keyDown(select, { key: "Enter" });
    fireEvent.click(await screen.findByRole("option", { name: "Same as their record (A Flight)" }));
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0].url).toMatch(/\/oc\/nco-chart\/3\/flight$/);
    expect(JSON.parse(writes()[0].body as string)).toEqual({ flight: null });
  });

  it("only offers to remove a photo that was uploaded here", async () => {
    stub();
    renderPage();
    const dialog = within(await openDialog("Able, Fay (FS)"));
    fireEvent.click(dialog.getByRole("button", { name: "Remove photo" }));
    await waitFor(() => expect(writes()[0]?.method).toBe("DELETE"));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "Change Top, Cy (CWO)" }));
    await screen.findByRole("dialog");
    expect(screen.queryByRole("button", { name: "Remove photo" })).not.toBeInTheDocument();
  });

  it("keeps the dialog open with the API's reason when a change is refused", async () => {
    writeStatus = 400;
    stub();
    renderPage();
    const dialog = within(await openDialog("Able, Fay (FS)"));
    fireEvent.click(dialog.getByRole("button", { name: "Remove photo" }));
    expect(await dialog.findByText("Not that flight.")).toBeInTheDocument();
    expect(dialog.getByRole("button", { name: "Remove photo" })).toBeEnabled();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("saves the picture at full width whatever the screen, then puts the page back", async () => {
    let widthWhileDrawn = "";
    domToBlob.mockImplementation(async (node: HTMLElement) => {
      widthWhileDrawn = node.style.width;
      return new Blob(["png"]);
    });
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    stub();
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Download PNG" }));
    await waitFor(() => expect(click).toHaveBeenCalled());
    expect((click.mock.contexts[0] as HTMLAnchorElement).download).toBe("nco-organisation-chart.png");
    expect(widthWhileDrawn).toBe("1120px");
    expect(screen.getByRole("region", { name: "NCO organisation chart" }).style.width).toBe("");
  });

  it("puts the page back when the picture fails", async () => {
    domToBlob.mockRejectedValue(new Error("canvas"));
    stub();
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Download PNG" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(screen.getByRole("region", { name: "NCO organisation chart" }).style.width).toBe("");
  });

  it("prints in the light theme, shrunk to fit, and goes back to dark after", async () => {
    document.documentElement.classList.add("dark");
    stub();
    renderPage();
    const chart = await screen.findByRole("region", { name: "NCO organisation chart" });
    Object.defineProperty(chart, "scrollHeight", { value: 1120 });
    window.dispatchEvent(new Event("beforeprint"));
    expect(document.documentElement).not.toHaveClass("dark");
    expect(chart.style.getPropertyValue("--print-zoom")).toBe("0.5");
    window.dispatchEvent(new Event("afterprint"));
    expect(document.documentElement).toHaveClass("dark");
    document.documentElement.classList.remove("dark");
  });
});
