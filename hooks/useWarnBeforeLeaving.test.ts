// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { useWarnBeforeLeaving } from "@/hooks/useWarnBeforeLeaving";

const tryToLeave = () => {
  const e = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(e);
  return e.defaultPrevented; // true: the browser asks before leaving
};

describe("useWarnBeforeLeaving", () => {
  it("asks before leaving only while there is unsaved work", () => {
    const { rerender, unmount } = renderHook(({ unsaved }) => useWarnBeforeLeaving(unsaved), {
      initialProps: { unsaved: false },
    });
    expect(tryToLeave()).toBe(false);
    rerender({ unsaved: true });
    expect(tryToLeave()).toBe(true);
    rerender({ unsaved: false }); // saved
    expect(tryToLeave()).toBe(false);
    rerender({ unsaved: true });
    unmount(); // moved to another page inside the app
    expect(tryToLeave()).toBe(false);
  });
});
