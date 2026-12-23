// Names each page's `.md` twin in its head, as `<link rel="alternate" type="text/markdown">`, which
// is how a program reading the HTML finds the Markdown. PageTitle.astro links it on the page.

import { defineRouteMiddleware } from "@astrojs/starlight/route-data";

import { twinPath, withBase } from "./markdown.ts";

export const onRequest = defineRouteMiddleware((context) => {
  const route = context.locals.starlightRoute;
  // Starlight's own 404 page is no entry of the docs collection, and has no twin.
  if (route.entry.id === "404" || route.entry.filePath === undefined) return;
  const href = withBase(twinPath(route.id === "" ? "index" : route.id), {
    site: "",
    base: import.meta.env.BASE_URL,
  });
  route.head.push({ tag: "link", attrs: { rel: "alternate", type: "text/markdown", href } });
});
