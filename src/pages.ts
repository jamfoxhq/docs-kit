// The build's pages and where the build is, as the routes need them: every entry of Starlight's
// docs collection, by id; what a page may link to; and the site and base Astro builds with.
//
// Every page is held to the rules its twin needs here (markdown.ts, problems()), and any page that
// breaks one fails the build, listing each problem at its file and line: the routes that make the
// twins and llms.txt all start here, so no build can publish a twin that breaks them, whatever
// checks its repository runs or forgets to.

import { readFileSync } from "node:fs";

import { getCollection } from "astro:content";
import build from "virtual:jamfox-docs-kit/build";

import { FILES, problems, type Known, type Page, type Where } from "./markdown.ts";

let checked: Promise<Map<string, Page>> | undefined;

// The pages by id, and the files a page may link to: the kit's and those of `public/`.
export async function known(): Promise<Known> {
  return { ids: new Set((await pages()).keys()), files: new Set([...FILES, ...build.files]) };
}

export function pages(): Promise<Map<string, Page>> {
  checked ??= read();
  return checked;
}

async function read(): Promise<Map<string, Page>> {
  const entries = await getCollection("docs");
  const all = new Map<string, Page>();
  const files = new Map<string, string | undefined>();
  for (const entry of entries) {
    const id = entry.id === "" ? "index" : entry.id;
    all.set(id, {
      id,
      title: entry.data.title,
      description: entry.data.description,
      body: entry.body ?? "",
    });
    files.set(id, entry.filePath);
  }
  const known: Known = { ids: new Set(all.keys()), files: new Set([...FILES, ...build.files]) };
  const found: string[] = [];
  for (const [id, page] of all) {
    const file = files.get(id) ?? id;
    if (!file.endsWith(".md")) {
      found.push(`${file}:1: not a .md file; every page is plain Markdown, which its twin is`);
      continue;
    }
    // The body's first line within the file, after the front matter.
    const before = (() => {
      try {
        const text = readFileSync(file, "utf8");
        const at = text.indexOf(page.body);
        return at < 0 ? 0 : text.slice(0, at).split("\n").length - 1;
      } catch {
        return 0;
      }
    })();
    for (const problem of problems(page, known)) {
      const [line, ...what] = problem.split(": ");
      found.push(`${file}:${Math.max(1, Number(line) + before)}: ${what.join(": ")}`);
    }
  }
  if (found.length > 0) {
    throw new Error(
      `pages that break the docs kit's rules (jamfox-docs-kit's README.md):\n${found.join("\n")}`,
    );
  }
  return all;
}

export function where(): Where {
  const site = import.meta.env.SITE;
  if (!site) throw new Error("the build has no site, which its twins' links and llms.txt name");
  return { site: site.replace(/\/+$/, ""), base: import.meta.env.BASE_URL };
}
