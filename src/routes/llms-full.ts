// Every page's twin in one file, which the llms.txt names as optional (markdown.ts, llmsFull()).

import type { APIRoute } from "astro";
import build from "virtual:jamfox-docs-kit/build";

import { llmsFull } from "../markdown.ts";
import { known, pages, where } from "../pages.ts";

export const GET: APIRoute = async () =>
  new Response(llmsFull(build.sidebar, await pages(), await known(), where()), {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
