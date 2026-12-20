// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import OrdersPage from "@/app/stores/uniform/orders/page";
import type { Order, OrderItem } from "@/lib/stores-types";
import { renderWithQuery } from "@/tests/render-with-query";

// One stable object, like the real hook — pages key effects on `session`.
const SESSION = {
  data: { id_token: "tok", role: "staff", user: { email: "staff@317atc.co.uk", name: "Sam Staff" } },
  status: "authenticated",
};
vi.mock("next-auth/react", () => ({ useSession: () => SESSION }));
const toast = vi.hoisted(() => Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast, Toaster: () => null }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/stores/uniform/orders",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/lib/reference", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/reference")>()),
  useReference: () => ({ itemTypes: ["Beret", "Tie", "Belt"], noSizeItems: new Set(["Tie", "Belt"]) }),
}));

function item(id: string, itemType: string, extra: Partial<OrderItem> = {}): OrderItem {
  return {
    id,
    itemType,
    size: itemType === "Beret" ? "56" : "",
    needSizing: false,
    sizingDetails: "",
    qmNotes: [],
    givenAt: null,
    givenBy: null,
    readyToCollect: null,
    ...extra,
  };
}

function orders(): (Order & { subjectType: string })[] {
  return [
    {
      id: "1",
      cadetName: "Alex Smith",
      cadetCin: 101,
      subjectType: "cadet",
      timestamp: "2026-09-01T10:00:00Z",
      items: [item("11", "Beret"), item("12", "Tie"), item("13", "Belt")],
    },
    {
      id: "2",
      cadetName: "Bella Jones",
      cadetCin: 102,
      subjectType: "cadet",
      timestamp: "2026-09-02T10:00:00Z",
      items: [item("21", "Tie")],
    },
    {
      id: "3",
      cadetName: "Kit Cadet",
      cadetCin: 103,
      subjectType: "cadet",
      timestamp: "2026-09-03T10:00:00Z",
      kitting: true,
      items: [item("31", "Belt")],
    },
  ];
}

type Handler = (url: string, init?: RequestInit) => Response | Promise<Response>;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

// Keys are "METHOD path", matched exactly (query strings aside). A fresh Response per call.
function stubApi(over: Record<string, Handler> = {}) {
  const routes: Record<string, Handler> = {
    "GET /api/stores/orders": () => json(orders()),
    "GET /api/stores/stock": () => json([]),
    "GET /api/stores/logs-forms": () => json([]),
    ...over,
  };
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    const key = `${init?.method ?? "GET"} ${String(url).split("?")[0]}`;
    const res = await (routes[key]
      ? routes[key](String(url), init)
      : json({ detail: `not stubbed: ${key}` }, 404));
    // A real Response knows its URL; loadError names the failing path from it.
    Object.defineProperty(res, "url", { value: `http://localhost${url}` });
    return res;
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

const calls = (fetch: ReturnType<typeof stubApi>, key: string) =>
  fetch.mock.calls.filter(([url, init]) => `${init?.method ?? "GET"} ${url}` === key).length;

async function renderPage() {
  await act(async () => {
    renderWithQuery(<OrdersPage />);
  });
  await screen.findByText("Alex Smith");
}

const card = (cadet: string) => screen.getByText(cadet).closest("[data-exit-id]") as HTMLElement;
const expand = (cadet: string) =>
  act(async () => screen.getByRole("button", { name: `Expand order for ${cadet}` }).click());
// The item's "⋯" menu and the tick that hands it out.
const openMenu = (name: string) =>
  userEvent.click(within(card("Alex Smith")).getByRole("button", { name: `More for ${name}` }));
const tick = (name: string) => within(card("Alex Smith")).getByRole("checkbox", { name: `Given: ${name}` });
const confirmDialog = () =>
  act(async () => within(screen.getByRole("dialog")).getByRole("button", { name: "Confirm" }).click());

beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("an order's header", () => {
  it("says what's in a closed order, so stores staff needn't open each one", async () => {
    stubApi();
    await renderPage();
    expect(within(card("Alex Smith")).getByText("Beret, Tie and Belt")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Expand order for Alex Smith" })).toBeInTheDocument();
  });
});

describe("acting on an item doesn't reload the page", () => {
  it("Ready to collect, from the item's menu, updates it in place from the API's answer", async () => {
    const fetch = stubApi({
      "POST /api/stores/orders/1/items/11/mark-ready": () => {
        const updated = orders()[0];
        updated.items[0].readyToCollect = "2026-10-08T18:00:00Z";
        return json(updated);
      },
    });
    await renderPage();
    await expand("Alex Smith");
    const before = card("Alex Smith");

    await openMenu("Beret");
    await userEvent.click(screen.getByRole("menuitem", { name: "Ready to collect" }));

    expect(await within(card("Alex Smith")).findByText("Ready to collect")).toBeInTheDocument();
    expect(calls(fetch, "GET /api/stores/orders")).toBe(1);
    // Same DOM node, still expanded: nothing was torn down and rebuilt.
    expect(card("Alex Smith")).toBe(before);
    expect(screen.getByRole("button", { name: "Collapse order for Alex Smith" })).toBeInTheDocument();
  });

  it("ticking an item gives it at once and keeps every card on screen while the orders refresh", async () => {
    let releaseReload: () => void = () => {};
    let ordersLoads = 0;
    const fetch = stubApi({
      "POST /api/stores/issuances/101": () => json([]),
      "GET /api/stores/orders": () => {
        ordersLoads += 1;
        if (ordersLoads === 1) return json(orders());
        const updated = orders();
        updated[0].items[0].givenAt = "2026-10-08T18:00:00Z";
        updated[0].items[0].givenBy = "Sam Staff";
        // Hold the reload open so we can look at the page mid-refresh.
        return new Promise<Response>((resolve) => {
          releaseReload = () => resolve(json(updated));
        });
      },
    });
    await renderPage();
    await expand("Alex Smith");
    const before = card("Alex Smith");

    // No confirm first: the tick is the hand-over.
    await act(async () => tick("Beret").click());
    expect(screen.queryByRole("dialog")).toBeNull();
    const [, init] = fetch.mock.calls.find(([u]) => String(u).endsWith("/issuances/101"))!;
    expect(JSON.parse(String(init?.body))).toEqual({
      givenBy: "Sam Staff",
      items: [{ itemType: "Beret", sizeGiven: "56", orderItemId: "11" }],
    });

    // Mid-refresh: the old page is still there, not a wall of skeletons.
    expect(calls(fetch, "GET /api/stores/orders")).toBe(2);
    expect(card("Alex Smith")).toBe(before);

    await act(async () => releaseReload());
    expect(await screen.findByText(/Given .* · Sam Staff/)).toBeInTheDocument();
    expect(tick("Beret")).toHaveAttribute("aria-checked", "true");
    expect(toast).toHaveBeenCalledWith("Beret given to Alex Smith", expect.anything());
    expect(card("Alex Smith")).toBe(before);
  });

  it("the toast's Undo takes a tick straight back", async () => {
    const fetch = stubApi({
      "POST /api/stores/issuances/101": () => json([]),
      "POST /api/stores/orders/1/items/11/undo-given": () => json(orders()[0]),
    });
    await renderPage();
    await expand("Alex Smith");
    await act(async () => tick("Beret").click());
    await waitFor(() => expect(toast).toHaveBeenCalled());
    const { action } = toast.mock.calls.at(-1)![1] as { action: { label: string; onClick: () => void } };
    expect(action.label).toBe("Undo");
    await act(async () => action.onClick());
    expect(calls(fetch, "POST /api/stores/orders/1/items/11/undo-given")).toBe(1);
  });

  it("a failed Ready to collect shows the error and leaves the item as it was", async () => {
    stubApi({ "POST /api/stores/orders/1/items/11/mark-ready": () => json({ detail: "boom" }, 500) });
    await renderPage();
    await expand("Alex Smith");

    await openMenu("Beret");
    await userEvent.click(screen.getByRole("menuitem", { name: "Ready to collect" }));

    expect(await screen.findByText("Failed to mark as ready to collect")).toBeInTheDocument();
    expect(within(card("Alex Smith")).queryByText("Ready to collect")).toBeNull();
  });

  it("a failed hand-over shows the error, leaves the item unticked and offers no Undo", async () => {
    stubApi({ "POST /api/stores/issuances/101": () => json({ detail: "nope" }, 500) });
    await renderPage();
    await expand("Alex Smith");
    await act(async () => tick("Beret").click());
    expect(await screen.findByText("Failed to mark as given")).toBeInTheDocument();
    expect(tick("Beret")).toHaveAttribute("aria-checked", "false");
    expect(toast).not.toHaveBeenCalled();
  });

  it("a failed quiet refresh after a tick reports the error but keeps the orders shown", async () => {
    let ordersLoads = 0;
    stubApi({
      "POST /api/stores/issuances/101": () => json([]),
      "GET /api/stores/orders": () => (++ordersLoads === 1 ? json(orders()) : json({ detail: "down" }, 503)),
    });
    await renderPage();
    await expand("Alex Smith");
    await act(async () => tick("Beret").click());
    expect(await screen.findByText("down")).toBeInTheDocument();
    expect(screen.getByText("Alex Smith")).toBeInTheDocument();
  });
});

describe("unticking a given item", () => {
  const GIVEN_BERET = {
    givenAt: "2026-10-01T18:00:00Z",
    givenBy: "Sam Staff",
    givenEvents: [{ id: "a", action: "given" as const, timestamp: "2026-10-01T18:00:00Z", by: "Sam Staff" }],
  };
  const withGivenBeret = () => {
    const list = orders();
    list[0].items[0] = item("11", "Beret", GIVEN_BERET);
    return list;
  };
  const afterUndo = () => {
    const list = orders();
    list[0].items[0] = item("11", "Beret", {
      givenEvents: [
        ...GIVEN_BERET.givenEvents,
        { id: "b", action: "undone", timestamp: "2026-10-02T09:00:00Z", by: "Sam Staff" },
      ],
    });
    return list;
  };

  it("takes it back at once, reloads the orders quietly and keeps the history", async () => {
    let loads = 0;
    const fetch = stubApi({
      "GET /api/stores/orders": () => json(++loads === 1 ? withGivenBeret() : afterUndo()),
      "POST /api/stores/orders/1/items/11/undo-given": () => json(afterUndo()[0]),
    });
    await renderPage();
    await expand("Alex Smith");
    const before = card("Alex Smith");
    expect(tick("Beret")).toHaveAttribute("aria-checked", "true");

    await act(async () => tick("Beret").click());

    await waitFor(() => expect(tick("Beret")).toHaveAttribute("aria-checked", "false"));
    const [, init] = fetch.mock.calls.find(([u]) => String(u).endsWith("/undo-given"))!;
    expect(JSON.parse(String(init?.body))).toEqual({ by: "Sam Staff" });
    // Undoing restores the cadet's "last received", which shows on their other orders.
    expect(calls(fetch, "GET /api/stores/orders")).toBe(2);
    expect(card("Alex Smith")).toBe(before);
    // Both the give and the undo stay in the item's history.
    await userEvent.click(within(card("Alex Smith")).getAllByRole("button", { name: "History" })[0]);
    const history = await within(card("Alex Smith")).findByRole("list", { name: "History" });
    expect(
      within(history)
        .getAllByRole("listitem")
        .map((li) => li.textContent?.split(" · ")[0])
    ).toEqual(["Given to the cadet", "Undid: given (back to waiting)"]);
    expect(toast).toHaveBeenCalledWith("Beret back to waiting");
  });

  it("shows the API's reason and leaves the item given when the undo is refused", async () => {
    stubApi({
      "GET /api/stores/orders": () => json(withGivenBeret()),
      "POST /api/stores/orders/1/items/11/undo-given": () =>
        json({ detail: "Reopen the order before undoing an item" }, 409),
    });
    await renderPage();
    await expand("Alex Smith");
    await act(async () => tick("Beret").click());
    expect(await screen.findByText("Reopen the order before undoing an item")).toBeInTheDocument();
    expect(tick("Beret")).toHaveAttribute("aria-checked", "true");
  });

  // A closed order is a record of what was handed over; reopen it to change it.
  it("can't untick, or change anything, on a completed order", async () => {
    stubApi({
      "GET /api/stores/orders": () => json([{ ...withGivenBeret()[0], completed: true }]),
    });
    // renderPage waits for an Active order; this one is already completed.
    await act(async () => {
      renderWithQuery(<OrdersPage />);
    });
    await userEvent.click(await screen.findByRole("tab", { name: /Completed/ }));
    await screen.findByText("Alex Smith");
    await expand("Alex Smith");
    expect(screen.getByText(/Given .* · Sam Staff/)).toBeInTheDocument();
    expect(tick("Beret")).toBeDisabled();
    expect(within(card("Alex Smith")).queryByRole("button", { name: /More for/ })).toBeNull();
  });
});

describe("each item offers the step it needs next", () => {
  it("an item that needs sizing asks for a size first, and can't be ticked until it has one", async () => {
    const list = orders();
    list[0].items[0] = item("11", "Beret", { size: "", needSizing: true, sizingDetails: "" });
    stubApi({ "GET /api/stores/orders": () => json(list) });
    await renderPage();
    await expand("Alex Smith");
    const alex = within(card("Alex Smith"));
    expect(alex.getByRole("button", { name: "Enter size" })).toBeInTheDocument();
    expect(alex.getAllByText("Needs sizing").length).toBeGreaterThan(0);
    expect(tick("Beret")).toBeDisabled();
    await userEvent.click(alex.getByRole("button", { name: "Enter size" }));
    expect(screen.getByRole("dialog", { name: "Size & Sizing Details" })).toBeInTheDocument();
  });

  it("saving sizing details patches just that item and closes the dialog", async () => {
    const list = orders();
    list[0].items[0] = item("11", "Beret", { size: "", needSizing: true, sizingDetails: "" });
    const patched: unknown[] = [];
    stubApi({
      "GET /api/stores/orders": () => json(list),
      "PATCH /api/stores/orders/1": (_url, init) => {
        const body = JSON.parse(String(init?.body));
        patched.push(body);
        return json({ ...list[0], items: body.items });
      },
    });
    await renderPage();
    await expand("Alex Smith");
    await userEvent.click(within(card("Alex Smith")).getByRole("button", { name: "Enter size" }));
    await userEvent.type(screen.getByLabelText("Sizing Details"), "chest 96cm");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const [body] = patched as { items: OrderItem[] }[];
    expect(body.items.find((i) => i.id === "11")).toMatchObject({
      size: "",
      needSizing: true,
      sizingDetails: "chest 96cm",
    });
    expect(body.items.find((i) => i.id === "12")).toEqual(list[0].items[1]);
  });

  it("a failed size save keeps the dialog open with the edit, and says why", async () => {
    // It used to close regardless, losing what had been typed.
    const list = orders();
    list[0].items[0] = item("11", "Beret", { size: "", needSizing: true, sizingDetails: "" });
    stubApi({
      "GET /api/stores/orders": () => json(list),
      "PATCH /api/stores/orders/1": () => json({ detail: "boom" }, 500),
    });
    await renderPage();
    await expand("Alex Smith");
    await userEvent.click(within(card("Alex Smith")).getByRole("button", { name: "Enter size" }));
    await userEvent.type(screen.getByLabelText("Sizing Details"), "chest 96cm");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByText("Failed to update order")).toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Size & Sizing Details" })).toBeInTheDocument();
    expect(screen.getByLabelText("Sizing Details")).toHaveValue("chest 96cm");
  });

  it("an item on the shelf says where, and offers to take it from stock", async () => {
    stubApi({
      "GET /api/stores/stock": () =>
        json([{ id: 5, itemType: "Beret", size: "56", quantity: 2, box: "3", section: "B" }]),
    });
    await renderPage();
    await expand("Alex Smith");
    const alex = within(card("Alex Smith"));
    expect(alex.getByText("In box 3, section B (2 left)")).toBeInTheDocument();
    expect(alex.getByRole("button", { name: "Remove from stock" })).toBeInTheDocument();
  });

  it("an item that isn't in stock offers the logs form", async () => {
    stubApi();
    await renderPage();
    await expand("Alex Smith");
    expect(
      within(card("Alex Smith")).getAllByRole("button", { name: "Add to logs form" }).length
    ).toBeGreaterThan(0);
  });

  // Always in the same place, greyed out with the reason when there's nothing to take.
  it("lists Remove from stock greyed out when that size isn't on the shelf", async () => {
    stubApi();
    await renderPage();
    await expand("Alex Smith");
    await openMenu("Beret");
    const remove = screen.getByRole("menuitem", { name: /Remove from stock/ });
    expect(remove).toHaveAttribute("data-disabled");
    expect(remove).toHaveTextContent("None in stock");
  });

  it("lists every step in the item's menu in its fixed order, Delete last", async () => {
    stubApi();
    await renderPage();
    await expand("Alex Smith");
    await openMenu("Beret");
    const items = screen.getAllByRole("menuitem").map((m) => m.textContent);
    expect(items).toEqual([
      "Edit size",
      "Remove from stockNone in stock",
      "Add to logs form",
      "Ready to collect",
      "Delete item",
    ]);
  });
});

describe("orders leaving the list", () => {
  it("a deleted order collapses out, then is gone", async () => {
    stubApi({ "DELETE /api/stores/orders/1": () => new Response(null, { status: 204 }) });
    await renderPage();
    await expand("Alex Smith");

    await act(async () => screen.getByRole("button", { name: "Delete Order" }).click());
    await confirmDialog();

    expect(card("Alex Smith")).toHaveClass("grid-rows-[0fr]");
    await waitFor(() => expect(screen.queryByText("Alex Smith")).not.toBeInTheDocument());
    expect(screen.getByText("Bella Jones")).toBeInTheDocument();
  });

  it("a failed delete keeps the order and says so", async () => {
    stubApi({ "DELETE /api/stores/orders/1": () => json({ detail: "nope" }, 500) });
    await renderPage();
    await expand("Alex Smith");

    await act(async () => screen.getByRole("button", { name: "Delete Order" }).click());
    await confirmDialog();

    expect(await screen.findByText("Failed to delete order")).toBeInTheDocument();
    expect(card("Alex Smith")).toHaveClass("grid-rows-[1fr]");
  });

  it("a completed order collapses out of Active and turns up under Completed", async () => {
    stubApi({
      "PATCH /api/stores/orders/1": () => json({ ...orders()[0], completed: true }),
    });
    await renderPage();
    await expand("Alex Smith");

    await act(async () => screen.getByRole("button", { name: "Complete Order" }).click());
    await confirmDialog();

    expect(card("Alex Smith")).toHaveClass("grid-rows-[0fr]");
    await waitFor(() => expect(screen.queryByText("Alex Smith")).not.toBeInTheDocument());

    // Radix tabs switch on mousedown (and keyboard), not a synthetic click.
    await act(async () => fireEvent.mouseDown(screen.getByRole("tab", { name: /^Completed/ })));
    expect(screen.getByText("Alex Smith")).toBeInTheDocument();
  });

  it("completing a kitting order keeps it on the kitting tab instead of collapsing it", async () => {
    stubApi({
      "PATCH /api/stores/orders/3": () => json({ ...orders()[2], completed: true }),
    });
    await renderPage();
    // Radix tabs switch on mousedown (and keyboard), not a synthetic click.
    await act(async () => fireEvent.mouseDown(screen.getByRole("tab", { name: /^C Flight Kitting/ })));
    await expand("Kit Cadet");

    await act(async () => screen.getByRole("button", { name: "Complete Order" }).click());
    await confirmDialog();

    expect(await screen.findByRole("button", { name: "Reopen Order" })).toBeInTheDocument();
    expect(card("Kit Cadet")).toHaveClass("grid-rows-[1fr]");
  });

  it("a failed complete leaves the order where it was", async () => {
    stubApi({ "PATCH /api/stores/orders/1": () => json({ detail: "nope" }, 500) });
    await renderPage();
    await expand("Alex Smith");

    await act(async () => screen.getByRole("button", { name: "Complete Order" }).click());
    await confirmDialog();

    expect(await screen.findByText("Failed to update order")).toBeInTheDocument();
    expect(card("Alex Smith")).toHaveClass("grid-rows-[1fr]");
  });
});

describe("C Flight kitting tab", () => {
  const kitOrders = () => [
    { ...orders()[2], id: "k1", cadetName: "Zoe Adams", timestamp: "2026-09-05T10:00:00Z" },
    { ...orders()[2], id: "k2", cadetName: "Ann Marie Young", timestamp: "2026-09-01T10:00:00Z" },
    { ...orders()[2], id: "k3", cadetName: "Bob Baker", timestamp: "2026-09-03T10:00:00Z" },
    { ...orders()[2], id: "k4", cadetName: "Amy Baker", timestamp: "2026-09-04T10:00:00Z" },
  ];

  async function openKitting() {
    stubApi({ "GET /api/stores/orders": () => json([...orders(), ...kitOrders()]) });
    await renderPage();
    // Radix tabs switch on mousedown, the way a user's press does.
    await act(async () => fireEvent.mouseDown(screen.getByRole("tab", { name: /^C Flight Kitting/ })));
  }

  it("lists cadets alphabetically by last name, then first name, regardless of when they were added", async () => {
    await openKitting();
    const names = screen
      .getAllByRole("button", { name: /^Expand order for / })
      .map((b) => b.getAttribute("aria-label")?.replace("Expand order for ", ""));
    expect(names).toEqual(["Zoe Adams", "Amy Baker", "Bob Baker", "Kit Cadet", "Ann Marie Young"]);
  });

  it("does not show the order-added timestamp on the cards or the oldest/newest toggle", async () => {
    await openKitting();
    expect(within(card("Zoe Adams")).queryByText(/2026/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /(Oldest|Newest) first/ })).not.toBeInTheDocument();
  });

  it("other tabs still show the timestamp and sort toggle", async () => {
    await openKitting();
    await act(async () => fireEvent.mouseDown(screen.getByRole("tab", { name: /^Active/ })));
    expect(within(card("Alex Smith")).getByText(/2026/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /(Oldest|Newest) first/ })).toBeInTheDocument();
  });
});

describe("search", () => {
  const search = (q: string) =>
    act(async () => {
      fireEvent.change(screen.getByRole("textbox", { name: "Search by cadet or item" }), {
        target: { value: q },
      });
    });

  it("searching an item shows only that item in each order", async () => {
    stubApi();
    await renderPage();
    await search("tie");

    expect(screen.getByText("Alex Smith")).toBeInTheDocument();
    expect(screen.getByText("Bella Jones")).toBeInTheDocument();
    expect(within(card("Alex Smith")).getByText("1 of 3 items")).toBeInTheDocument();

    await expand("Alex Smith");
    const alex = within(card("Alex Smith"));
    expect(alex.getByText("Tie")).toBeInTheDocument();
    expect(alex.queryByText("Beret")).not.toBeInTheDocument();
    expect(alex.queryByText("Belt")).not.toBeInTheDocument();
    expect(alex.getByText("Showing 1 of 3 items matching your search.")).toBeInTheDocument();
  });

  it("searching a cadet's name shows their whole order", async () => {
    stubApi();
    await renderPage();
    await search("alex");

    expect(screen.queryByText("Bella Jones")).not.toBeInTheDocument();
    await expand("Alex Smith");
    const alex = within(card("Alex Smith"));
    for (const type of ["Beret", "Tie", "Belt"]) expect(alex.getByText(type)).toBeInTheDocument();
    expect(alex.queryByText(/matching your search/)).not.toBeInTheDocument();
  });

  it("a search nothing matches says so", async () => {
    stubApi();
    await renderPage();
    await search("wedgewood");
    expect(screen.getByText("No orders match your search.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Expand all" })).toBeDisabled();
  });
});

describe("expand all", () => {
  it("expands every order on the tab, then collapses them again", async () => {
    stubApi();
    await renderPage();

    await act(async () => screen.getByRole("button", { name: "Expand all" }).click());
    expect(screen.getByRole("button", { name: "Collapse order for Alex Smith" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Collapse order for Bella Jones" })).toBeInTheDocument();

    await act(async () => screen.getByRole("button", { name: "Collapse all" }).click());
    expect(screen.getByRole("button", { name: "Expand order for Alex Smith" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Expand order for Bella Jones" })).toBeInTheDocument();
  });

  it("only expands the orders the search is showing", async () => {
    stubApi();
    await renderPage();
    await act(async () => {
      fireEvent.change(screen.getByRole("textbox", { name: "Search by cadet or item" }), {
        target: { value: "beret" },
      });
    });
    await act(async () => screen.getByRole("button", { name: "Expand all" }).click());
    await act(async () => {
      fireEvent.change(screen.getByRole("textbox", { name: "Search by cadet or item" }), {
        target: { value: "" },
      });
    });

    expect(screen.getByRole("button", { name: "Collapse order for Alex Smith" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Expand order for Bella Jones" })).toBeInTheDocument();
  });

  it("when the orders fail to load the button has nothing to expand", async () => {
    stubApi({ "GET /api/stores/orders": () => json({ detail: "down" }, 500) });
    await act(async () => {
      renderWithQuery(<OrdersPage />);
    });
    expect(await screen.findByText("down")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Expand all" })).toBeDisabled();
  });
});

describe("QM notes", () => {
  it("a note is saved on the order and shown under the item", async () => {
    const fetch = stubApi({
      "PATCH /api/stores/orders/1": (_url, init) =>
        json({ ...orders()[0], ...JSON.parse(String(init!.body)) }),
    });
    await renderPage();
    await expand("Alex Smith");
    const alex = within(card("Alex Smith"));
    await userEvent.click(alex.getAllByRole("button", { name: "Add note" })[0]);
    await userEvent.type(alex.getByRole("textbox", { name: "QM note on Beret" }), "Try a 57");
    await userEvent.click(alex.getByRole("button", { name: "Save Note" }));

    expect(await alex.findByText("Try a 57")).toBeInTheDocument();
    const [, init] = fetch.mock.calls.find(([, i]) => i?.method === "PATCH")!;
    const beret = JSON.parse(String(init!.body)).items.find((i: OrderItem) => i.id === "11");
    expect(beret.qmNotes).toEqual([expect.objectContaining({ content: "Try a 57", addedBy: "Sam Staff" })]);
  });

  it("a note that fails to save stays in the box and says why", async () => {
    stubApi({ "PATCH /api/stores/orders/1": () => json({ detail: "nope" }, 500) });
    await renderPage();
    await expand("Alex Smith");
    const alex = within(card("Alex Smith"));
    await userEvent.click(alex.getAllByRole("button", { name: "Add note" })[0]);
    await userEvent.type(alex.getByRole("textbox", { name: "QM note on Beret" }), "Try a 57");
    await userEvent.click(alex.getByRole("button", { name: "Save Note" }));

    expect(await screen.findByText("Failed to update order")).toBeInTheDocument();
    expect(alex.getByRole("textbox", { name: "QM note on Beret" })).toHaveValue("Try a 57");
  });
});

describe("taking an item off the logs form", () => {
  const form = (orderedAt: string | null) => [
    {
      id: "f1",
      createdAt: "2026-11-01T10:00:00Z",
      orderedAt,
      entries: [
        {
          id: "e1",
          orderItemId: "11",
          itemType: "Beret",
          size: "56",
          cadetName: "Alex Smith",
          cadetCin: 101,
          createdAt: "2026-11-06T14:00:00Z",
        },
      ],
    },
  ];

  it("an item on the open form says so, and its menu takes it off", async () => {
    const fetch = stubApi({
      "GET /api/stores/logs-forms": () => json(form(null)),
      "DELETE /api/stores/logs-forms/entries/e1": () => new Response(null, { status: 204 }),
    });
    await renderPage();
    await expand("Alex Smith");
    expect(within(card("Alex Smith")).getByText("On logs form")).toBeInTheDocument();
    await openMenu("Beret");
    await userEvent.click(screen.getByRole("menuitem", { name: "Take off logs form" }));
    await waitFor(() => expect(calls(fetch, "DELETE /api/stores/logs-forms/entries/e1")).toBe(1));
  });

  // Once the form has gone to RAFAC the entry is part of what was ordered.
  it("an item on a form already sent reads Ordered and can't be taken off", async () => {
    stubApi({ "GET /api/stores/logs-forms": () => json(form("2026-11-05T10:00:00Z")) });
    await renderPage();
    await expand("Alex Smith");
    expect(within(card("Alex Smith")).getByText("Ordered")).toBeInTheDocument();
    await openMenu("Beret");
    expect(screen.getByRole("menuitem", { name: "Logs form sent" })).toHaveAttribute("data-disabled");
  });

  it("a failed removal says so and leaves it on the form", async () => {
    stubApi({
      "GET /api/stores/logs-forms": () => json(form(null)),
      "DELETE /api/stores/logs-forms/entries/e1": () => json({ detail: "nope" }, 500),
    });
    await renderPage();
    await expand("Alex Smith");
    await openMenu("Beret");
    await userEvent.click(screen.getByRole("menuitem", { name: "Take off logs form" }));
    expect(await screen.findByText("Failed to remove entry")).toBeInTheDocument();
    expect(within(card("Alex Smith")).getByText("On logs form")).toBeInTheDocument();
  });
});
