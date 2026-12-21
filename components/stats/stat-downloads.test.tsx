// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { StatDownloads } from "@/components/stats/stat-downloads";

const { domToBlob, toastError } = vi.hoisted(() => ({ domToBlob: vi.fn(), toastError: vi.fn() }));
vi.mock("modern-screenshot", () => ({ domToBlob }));
vi.mock("sonner", () => ({ toast: { error: toastError } }));

const downloads = <StatDownloads name="ages" what="age distribution" rows={() => [{ age: 14 }]} />;
const pngButton = () => screen.getByRole("button", { name: "Download age distribution as PNG" });

describe("StatDownloads", () => {
  let saved: string[];
  beforeEach(() => {
    saved = [];
    domToBlob.mockReset();
    toastError.mockReset();
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:x");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      saved.push(this.download);
    });
  });

  it("saves the numbers as a CSV", () => {
    render(downloads);
    fireEvent.click(screen.getByRole("button", { name: "Download age distribution as CSV" }));
    expect(saved).toEqual(["ages.csv"]);
  });

  it("pictures its own card, not the section around it", async () => {
    domToBlob.mockResolvedValue(new Blob(["png"]));
    render(
      <section>
        <div data-slot="card" data-testid="card">
          {downloads}
        </div>
      </section>
    );
    fireEvent.click(pngButton());
    await waitFor(() => expect(saved).toEqual(["ages.png"]));
    expect(domToBlob.mock.lastCall![0]).toBe(screen.getByTestId("card"));
  });

  it("pictures the whole section when it sits in a section heading", async () => {
    domToBlob.mockResolvedValue(new Blob(["png"]));
    render(<section data-testid="section">{downloads}</section>);
    fireEvent.click(pngButton());
    await waitFor(() => expect(saved).toEqual(["ages.png"]));
    expect(domToBlob.mock.lastCall![0]).toBe(screen.getByTestId("section"));
  });

  it("can't be pressed twice while the picture is being made", async () => {
    let finish = (_: Blob) => {};
    domToBlob.mockReturnValue(new Promise<Blob>((resolve) => (finish = resolve)));
    render(<section>{downloads}</section>);
    fireEvent.click(pngButton());
    expect(pngButton()).toBeDisabled();
    await waitFor(() => expect(domToBlob).toHaveBeenCalled());
    finish(new Blob(["png"]));
    await waitFor(() => expect(pngButton()).toBeEnabled());
  });

  it("a failed picture says so and can be tried again", async () => {
    domToBlob.mockRejectedValue(new Error("canvas"));
    render(<section>{downloads}</section>);
    fireEvent.click(pngButton());
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(expect.stringContaining("Couldn't make")));
    expect(saved).toEqual([]);
    expect(pngButton()).toBeEnabled();
  });
});
