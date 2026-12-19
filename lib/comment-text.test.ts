import { describe, expect, it } from "vitest";
import { normaliseComment, pickMatchesTyped, sameComment } from "@/lib/comment-text";

describe("normaliseComment", () => {
  it("ignores case, punctuation, spacing and ampersands", () => {
    expect(normaliseComment("  Beret NOT shaped. ")).toBe("beret not shaped");
    expect(normaliseComment("not-shaped,  badly")).toBe("not shaped badly");
    expect(normaliseComment("Shirt & tie")).toBe(normaliseComment("shirt and tie"));
    expect(normaliseComment("Wispy hair ✂")).toBe("wispy hair");
    expect(normaliseComment("Zoë’s beret")).toBe("zoë s beret");
  });

  it("an empty or missing comment is empty", () => {
    expect(normaliseComment(null)).toBe("");
    expect(normaliseComment(undefined)).toBe("");
    expect(normaliseComment("...")).toBe("");
  });
});

// The same cases as the API's core/test_comment_text.py, so the two agree.
describe("sameComment", () => {
  it.each([
    ["Beret not shaped", "beret not shaped."],
    ["Beret not shaped", "Beret not shapped"],
    ["Beret not shaped", "Beret not sahped"],
    ["Beret not shaped", "Beret nto shaped"],
    ["Not shaped, beret", "beret not shaped"],
    ["Trousers not pressed properly", "Trousers not presed propely"],
    ["Boot laces", "Boot laces "],
  ])("%s and %s are the same comment", (a, b) => {
    expect(sameComment(a, b)).toBe(true);
    expect(sameComment(b, a)).toBe(true);
  });

  it.each([
    ["Hat on", "Hat off"],
    ["Dull", "Dill"],
    ["Shoes dull", "Shoes dirty"],
    ["Tie missing", "Tie loose"],
    ["Shoes polished", "Shoes not polished"],
    ["Collar up", "Collar dirty"],
    ["Uppers", ""],
    ["", ""],
  ])("%s and %s stay apart", (a, b) => {
    expect(sameComment(a, b)).toBe(false);
  });
});

describe("pickMatchesTyped", () => {
  it("nothing typed shows every pick", () => {
    expect(pickMatchesTyped("Uppers", "  ")).toBe(true);
  });

  it("finds a pick containing the typed words, whatever the case or punctuation", () => {
    expect(pickMatchesTyped("Scuffed toecaps", "scuff")).toBe(true);
    expect(pickMatchesTyped("Beret not shaped", "NOT SHAPED.")).toBe(true);
  });

  it("finds a pick from a typo part-way through typing", () => {
    expect(pickMatchesTyped("Beret not shaped", "berte not")).toBe(true);
    expect(pickMatchesTyped("Beret not shaped", "Beret not shapped")).toBe(true);
  });

  it("doesn't offer an unrelated pick", () => {
    expect(pickMatchesTyped("Beret not shaped", "laces")).toBe(false);
    // Too short to allow a slip: "dill" is not "dull".
    expect(pickMatchesTyped("Dull toecaps", "dill")).toBe(false);
  });
});
