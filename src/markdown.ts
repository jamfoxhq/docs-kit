// What every docs build made with the kit makes of its pages' Markdown: the `.md` twin of a page, the
// rules a page's source must keep for its twin to be plain Markdown, and the build's llms.txt. Plain
// functions of text, which the build's routes call (pages.ts) and the kit's tests call directly.
//
// A page's twin is its source, cleaned, rather than a rendering of its HTML: the source is already
// the Markdown its author meant. That holds only while the source is plain Markdown, so the rules
// refuse what Starlight would read as more (a `:::note` directive) and what the twin could not keep
// right (a relative link or image, a heading at the page title's level).
//
// A page links to the other pages of its own build, and to the files it ships from `public/`, by
// their address within the build, from the build's root: `/concepts/state/` in a build at the root,
// `/timers/` in one built at `/rust/v0.2.0/`. So a page never names the version it is built at. The
// build puts its base in front, in the HTML (base.ts) and in the twin (here). A link to another
// build is a full address, left as it is in the HTML; in the twin, one to a page on the build's
// site goes to that page's twin, as a link within the build does.

import { fromMarkdown } from "mdast-util-from-markdown";

// A page of a build: its id as Starlight's docs collection names it (`concepts/state`, `index` for
// the root), its title and description from its front matter, and its source without the front
// matter.
export interface Page {
  id: string;
  title: string;
  description?: string;
  body: string;
}

// Where a build is: its site, as Astro's `site` names it, and its base path, `/` for the build at the
// root and `/rust/v0.2.0` for a versioned one. Every address the twins and llms.txt give is the
// site's.
export interface Where {
  site: string;
  base: string;
}

// What a page may link to within its build: the pages, by id, and the files, by their path from the
// build's root: the kit's own (FILES) and those the build ships from `public/`.
export interface Known {
  ids: Set<string>;
  files: Set<string>;
}

// A sidebar as the kit reads it: groups of pages, each named by its id, or of groups. The llms.txt
// lists the pages in this order, under the top level's groups.
export interface Group {
  label: string;
  items: (string | Group)[];
}

// The files the kit makes in every build besides the pages, which a page may link to as it links to
// a page.
export const FILES = ["/llms.txt", "/llms-full.txt"];

// A version is a release tag, a semantic version with or without its `v`: `v0.2.0`, `v1.0.0-rc.1`,
// `v1.0.0+build.5`. It is the shape the docs host takes an address's second segment for a version
// by; anything else there, `latest` or `timers`, it takes for a page.
export const VERSION = /^v?\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

function base(where: Where): string {
  return where.base.replace(/\/+$/, "");
}

// An address within the build, from its root, as the browser must ask for it: with the base in
// front.
export function withBase(path: string, where: Where): string {
  return `${base(where)}${path}`;
}

// The address of a page's twin within the build: the page's own without its slash, and `.md`;
// `/index.md` for the root.
export function twinPath(id: string): string {
  return `/${id === "" ? "index" : id}.md`;
}

// The twin of a page of any build on the site, from the page's full address, or null for an
// address that is not a page's: one on another host, or one whose path does not end in a slash,
// such as a file's (`/rust/llms.txt`), or that has a query. A build's root, `/`, a product's
// (`/rust/`) or a version's (`/rust/v0.2.0/`), has its twin at `index.md` within it; any other
// page's twin is its address with `.md` for its last slash, as within a build. A path of one
// segment is taken for a product's root, since the kit knows no other build's pages. The fragment
// is kept: the twin has no anchors, but it still names the section.
export function twinOf(url: string, where: Where): string | null {
  if (!url.startsWith(`${where.site}/`)) return null;
  const [path, ...rest] = url.slice(where.site.length).split("#");
  if (!path.endsWith("/") || path.includes("?")) return null;
  const segments = path.split("/").slice(1, -1);
  if (segments.includes("")) return null;
  const root = segments.length <= 1 || (segments.length === 2 && VERSION.test(segments[1]));
  const hash = rest.length > 0 ? `#${rest.join("#")}` : "";
  return `${where.site}${root ? `${path}index.md` : `${path.slice(0, -1)}.md`}${hash}`;
}

// Every page id a sidebar names, in its order.
export function idsOf(sidebar: Group[]): string[] {
  return sidebar.flatMap((group) =>
    group.items.flatMap((item) => (typeof item === "string" ? [item] : idsOf([item]))),
  );
}

interface Node {
  type: string;
  url?: string;
  alt?: string | null;
  value?: string;
  depth?: number;
  children?: Node[];
  position?: { start: { offset?: number; line: number }; end: { offset?: number } };
}

function walk(node: Node, visit: (node: Node) => void): void {
  visit(node);
  for (const child of node.children ?? []) walk(child, visit);
}

// Whether an address is written from a build's root: one `/`, then a path, never `//host`.
export function fromRoot(url: string): boolean {
  return url.startsWith("/") && !url.startsWith("//");
}

// Whether an address is a full one, with a scheme, or a fragment of the page itself.
function elsewhere(url: string): boolean {
  return /^[a-z][a-z0-9+.-]*:/i.test(url) || url.startsWith("#") || url.startsWith("//");
}

// What a link written from the build's root points at: a page of the build, by its id, or a file,
// by its path; or null for an address that is neither.
type Target = { page: string; hash: string } | { file: string; hash: string };

function target(url: string, known: Known): Target | null {
  const [path, ...rest] = url.split("#");
  const hash = rest.length > 0 ? `#${rest.join("#")}` : "";
  if (known.files.has(path)) return { file: path, hash };
  if (!path.endsWith("/")) return null;
  const id = path.replace(/^\/+|\/+$/g, "") || "index";
  return known.ids.has(id) ? { page: id, hash } : null;
}

// An `href` or `src` attribute in raw HTML whose address is written from the build's root, which the
// kit cannot give the base: raw HTML is passed through as it is written.
const RAW_FROM_ROOT = /\s(?:href|src)\s*=\s*["']?\/(?!\/)/i;

// Everything wrong with a page, as `line: what`, its line counted within the body. Empty for a page
// that keeps every rule.
export function problems(page: Page, known: Known): string[] {
  const found: string[] = [];
  if (!page.description?.trim()) {
    found.push("0: its front matter has no description, which is its line in llms.txt");
  }
  walk(fromMarkdown(page.body) as Node, (node) => {
    const line = node.position?.start.line ?? 0;
    if (node.type === "heading" && node.depth === 1) {
      found.push(`${line}: a level 1 heading; the title is the page's only one, so start at ##`);
    }
    // Starlight's directives (`:::note`) parse as a paragraph starting with the colons when no
    // directive syntax is enabled, which is how the twin would show them.
    if (node.type === "paragraph" && node.children?.[0]?.value?.startsWith(":::")) {
      found.push(`${line}: a ::: directive, which the .md twin would show as it is written`);
    }
    if (node.type === "html" && RAW_FROM_ROOT.test(node.value ?? "")) {
      found.push(
        `${line}: raw HTML with an address from the build's root, which would miss the base; ` +
          "write a Markdown link or image",
      );
    }
    if (node.type === "image" && node.url !== undefined) {
      const url = node.url;
      if (elsewhere(url) || url.startsWith("data:")) return;
      if (!fromRoot(url)) {
        // Where the image would go: public/img/, under its own file's name.
        const name = url.split(/[?#]/)[0].split("/").pop() || "image.png";
        found.push(
          `${line}: the image "${url}" is relative to the page, which its twin cannot name; ` +
            `move it to public/img/${name} and write ![${node.alt ?? ""}](/img/${name}), its ` +
            "address from the build's root",
        );
      } else if (!known.files.has(url.split("#")[0])) {
        found.push(`${line}: the image "${url}" is no file in public/`);
      }
    }
    if ((node.type === "link" || node.type === "definition") && node.url !== undefined) {
      const url = node.url;
      if (elsewhere(url)) return;
      if (!fromRoot(url)) {
        found.push(`${line}: "${url}" is relative; write the page's address from the build's root`);
      } else if (target(url, known) === null) {
        found.push(
          `${line}: "${url}" is no page of this build or file in public/; a page's address is ` +
            "its path from the build's root, ending in /",
        );
      }
    }
  });
  return found;
}

// The offset just past the `]` that closes the bracket opening at `open`, skipping escaped
// characters and code spans as CommonMark does; -1 if it is not closed.
function closing(src: string, open: number): number {
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    const c = src[i];
    if (c === "\\") {
      i++;
    } else if (c === "`") {
      const run = /^`+/.exec(src.slice(i))![0];
      const close = new RegExp(`(?<!\`)${run}(?!\`)`, "g");
      close.lastIndex = i + run.length;
      const found = close.exec(src);
      i = (found ? found.index + run.length : i + run.length) - 1;
    } else if (c === "[") {
      depth++;
    } else if (c === "]" && --depth === 0) {
      return i + 1;
    }
  }
  return -1;
}

// Where a link destination is that starts at or after `at` (after optional spaces and one line
// ending): its text alone, without angle brackets.
function destination(src: string, at: number): { start: number; end: number } | null {
  let i = at;
  while (src[i] === " " || src[i] === "\t") i++;
  if (src[i] === "\r") i++;
  if (src[i] === "\n") i++;
  while (src[i] === " " || src[i] === "\t") i++;
  if (src[i] === "<") {
    for (let j = i + 1; j < src.length; j++) {
      if (src[j] === "\\") j++;
      else if (src[j] === ">") return { start: i + 1, end: j };
      else if (src[j] === "\n") return null;
    }
    return null;
  }
  let depth = 0;
  let j = i;
  for (; j < src.length; j++) {
    const c = src[j];
    if (c === "\\") j++;
    else if (/\s/.test(c)) break;
    else if (c === "(") depth++;
    else if (c === ")" && depth-- === 0) break;
  }
  return j > i ? { start: i, end: j } : null;
}

// Where the destination of a link, an image or a definition is written in the source: found from
// the node's own position by the syntax, not by searching for the URL's text, which an escaped or
// angle-bracketed URL would not match, and a title could.
function urlAt(src: string, node: Node): { start: number; end: number } | null {
  const start = node.position?.start.offset;
  if (start === undefined) return null;
  const open = node.type === "image" ? start + 1 : start;
  if (src[open] !== "[") return null; // An autolink, `<https://...>`, which is never from the root.
  const close = closing(src, open);
  if (close < 0) return null;
  if (node.type === "definition") return src[close] === ":" ? destination(src, close + 1) : null;
  return src[close] === "(" ? destination(src, close + 1) : null;
}

// A full address written into Markdown as a destination, with nothing in it that would end one.
function asDestination(url: string): string {
  return url.replace(/[\s()<>\\]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

// A page's `.md` twin: its title as a heading, then its source with its HTML comments taken out and
// its links and images within the build made full addresses on the build's site, a link to another
// page going to that page's twin, and a full address of a page on the site, in another build,
// going to that page's twin too (twinOf()), so that an agent holding one twin can follow its links
// with nothing else and stay in Markdown. An autolink, `<https://...>`, is left as it is, since its
// address is its text.
export function twin(page: Page, known: Known, where: Where): string {
  const edits: { start: number; end: number; text: string }[] = [];
  walk(fromMarkdown(page.body) as Node, (node) => {
    const start = node.position?.start.offset;
    const end = node.position?.end.offset;
    if (start === undefined || end === undefined) return;
    if (node.type === "html" && /^<!--[\s\S]*-->$/.test(node.value?.trim() ?? "")) {
      edits.push({ start, end, text: "" });
    }
    const linked = node.type === "link" || node.type === "definition" || node.type === "image";
    if (linked && fromRoot(node.url ?? "")) {
      const to = target(node.url!, known);
      if (to === null) return;
      const at = urlAt(page.body, node);
      if (at === null) return;
      const path = "page" in to ? `${twinPath(to.page)}${to.hash}` : `${to.file}${to.hash}`;
      edits.push({ ...at, text: asDestination(`${where.site}${withBase(path, where)}`) });
    } else if (linked && node.type !== "image") {
      const to = twinOf(node.url ?? "", where);
      if (to === null) return;
      const at = urlAt(page.body, node);
      if (at === null) return;
      edits.push({ ...at, text: asDestination(to) });
    }
  });
  let body = page.body;
  for (const edit of edits.sort((a, b) => b.start - a.start)) {
    body = body.slice(0, edit.start) + edit.text + body.slice(edit.end);
  }
  body = body.replace(/\n{3,}/g, "\n\n").trim();
  return `# ${oneLine(page.title)}\n\n${body}\n`;
}

// Text on one line of llms.txt: its runs of white space, line endings among them, made one space,
// so that nothing in a title or description can begin a line of its own, a heading or an item.
function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

// Text as a link's label: on one line, with its brackets escaped.
function label(text: string): string {
  return oneLine(text).replace(/[[\]\\]/g, (c) => `\\${c}`);
}

// The build's llms.txt, as llmstxt.org lays one out: its title, its summary, and a section for each
// top-level group of the sidebar, listing each page's twin with its description, a nested group's
// pages in their place; then, as optional, the whole build in one file. Every page but the root is
// in the sidebar, which is checked here, so that none is missing from the index.
export function llms(
  build: { title: string; description: string },
  sidebar: Group[],
  pages: Map<string, Page>,
  where: Where,
): string {
  const listed = new Set(idsOf(sidebar));
  for (const id of pages.keys()) {
    if (id !== "index" && !listed.has(id)) throw new Error(`the page ${id} is in no sidebar group`);
  }
  const address = (path: string) => `${where.site}${withBase(path, where)}`;
  const out = [`# ${oneLine(build.title)}`, "", `> ${oneLine(build.description)}`, ""];
  for (const group of sidebar) {
    out.push(`## ${oneLine(group.label)}`, "");
    for (const id of idsOf([group])) {
      const page = pages.get(id);
      if (page === undefined) throw new Error(`the sidebar names ${id}, which is no page`);
      out.push(
        `- [${label(page.title)}](${address(twinPath(id))}): ${oneLine(page.description ?? "")}`,
      );
    }
    out.push("");
  }
  // Named by the build's title, so that the line still says what it holds where this llms.txt is
  // read as part of a bigger one, beside other builds' sections.
  out.push("## Optional", "");
  out.push(
    `- [Every page of ${label(build.title)}](${address("/llms-full.txt")}): each page's ` +
      "Markdown, in one file",
    "",
  );
  return out.join("\n");
}

// Every page's twin in the sidebar's order, the root's first, in one file.
export function llmsFull(
  sidebar: Group[],
  pages: Map<string, Page>,
  known: Known,
  where: Where,
): string {
  const order = ["index", ...idsOf(sidebar)].filter((id) => pages.has(id));
  return order.map((id) => twin(pages.get(id)!, known, where)).join("\n");
}
