// Each page's `.md` twin, at the page's address without its slash and with `.md`
// (markdown.ts, twin()).

import type { APIRoute, GetStaticPaths } from "astro";

import { twin } from "../markdown.ts";
import { known, pages, where } from "../pages.ts";

export const getStaticPaths = (async () => {
  return [...(await pages()).keys()].map((id) => ({ params: { slug: id } }));
}) satisfies GetStaticPaths;

export const GET: APIRoute = async ({ params }) => {
  const all = await pages();
  const page = all.get(params.slug ?? "");
  if (page === undefined) return new Response(null, { status: 404 });
  return new Response(twin(page, await known(), where()), {
    headers: { "Content-Type": "text/markdown; charset=utf-8" },
  });
};
