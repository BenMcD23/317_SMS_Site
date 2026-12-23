import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { expect, it } from "vitest";

/** Text on screen is written in short plain sentences. A dash joining two
 *  halves of a sentence is the first sign of it drifting, so use a full stop,
 *  comma, colon or brackets. A dash on its own, for "no value", is fine. */
function joiningDashes(file: string): string[] {
  const src = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
  const found: string[] = [];
  const visit = (node: ts.Node) => {
    const inTemplate = ts.isTemplateHead(node) || ts.isTemplateMiddleOrTemplateTail(node);
    if (inTemplate || ts.isStringLiteralLike(node) || ts.isJsxText(node)) {
      const text = node.text.trim();
      const alone = !inTemplate && text === "—";
      if (/—|&mdash;/.test(text) && !alone) {
        found.push(`${file}:${src.getLineAndCharacterOfPosition(node.getStart()).line + 1} ${text}`);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(src);
  return found;
}

it("no text on screen joins its sentences with a dash", () => {
  const files = execSync('git ls-files "app/*.ts*" "components/*.ts*" "lib/*.ts*"', { encoding: "utf8" })
    .split("\n")
    .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f));
  expect(files.length).toBeGreaterThan(20);
  expect(files.flatMap(joiningDashes)).toEqual([]);
});
