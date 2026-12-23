// The build's llms.txt (markdown.ts, llms()).

import type { APIRoute } from "astro";
import build from "virtual:jamfox-docs-kit/build";

import { llms } from "../markdown.ts";
import { pages, where } from "../pages.ts";

export const GET: APIRoute = async () =>
  new Response(llms(build, build.sidebar, await pages(), where()), {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
