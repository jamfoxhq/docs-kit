// Puts the build's base in front of every link and image a page's Markdown writes from the build's
// root, as the twin does (markdown.ts): `/timers/` in a reference built at `/rust/v0.2.0/` is
// `/rust/v0.2.0/timers/` in its HTML, and `/img/flow.png` is `/rust/v0.2.0/img/flow.png`. Starlight
// bases its own links, the sidebar's among them, but leaves a Markdown link as it is written. A
// full address, to another build, is left alone.
//
// A hast plugin for Sätteri, the Markdown processor Astro 7 uses unless told otherwise, as
// Starlight's own plugins are. It reads where the build is when a page is rendered, from `where`,
// which the plugin fills once Astro's configuration is final (index.ts).

import { fromRoot, withBase, type Where } from "./markdown.ts";

const ATTRIBUTE: Record<string, string> = { a: "href", img: "src" };

export function baseLinks(where: Where) {
  return {
    name: "jamfox-docs-kit-base",
    element: {
      filter: Object.keys(ATTRIBUTE),
      visit(
        node: { tagName?: string; properties?: Record<string, unknown> },
        ctx: { setProperty(node: unknown, key: string, value: unknown): void },
      ) {
        const key = ATTRIBUTE[node.tagName ?? ""];
        const value = key === undefined ? undefined : node.properties?.[key];
        if (typeof value !== "string" || !fromRoot(value)) return;
        ctx.setProperty(node, key, withBase(value, where));
      },
    },
  };
}
