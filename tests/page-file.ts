import fs from "node:fs";
import path from "node:path";

/** The file that serves a page address, looking inside route groups: "(sheets)"
 *  and "(board)" folders hold a shared layout and aren't part of the address. */
export function pageFile(href: string): string {
  let dir = path.join(process.cwd(), "app");
  for (const part of href.split("/").filter(Boolean)) {
    const groups = (fs.existsSync(dir) ? fs.readdirSync(dir) : []).filter((name) => name.startsWith("("));
    const parent = [dir, ...groups.map((g) => path.join(dir, g))].find((d) =>
      fs.existsSync(path.join(d, part))
    );
    dir = path.join(parent ?? dir, part);
  }
  return path.join(dir, "page.tsx");
}
