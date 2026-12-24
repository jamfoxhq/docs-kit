// The Starlight plugin a docs build for docs.jamfox.com uses, so that the builds look alike and each
// carries what the docs host needs of it: the look and its fonts, from this package and no other
// origin; a `.md` twin of every page, named by a `<link rel="alternate" type="text/markdown">` and a
// link on the page; an llms.txt indexing the twins in the sidebar's order, with llms-full.txt beside
// it; and, on a versioned build, the version menu's element and script tag on every page.
//
//   starlight({ title, description, sidebar: [{ label, items: ["start", ...] }], plugins: [jamfoxDocs()] })
//   ... plugins: [jamfoxDocs({ product: "rust" })], built with `astro build --base /rust/v0.2.0`
//
// Where a build lives is Astro's own `base`, which the kit reads and never sets: `/` for the build at
// the root, `/<product>/<version>` for a version of a product. The product is the config's, since it
// never changes; the version is the base's, given when the build is made, since a tag's build is
// made once.

import { readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import type { StarlightPlugin } from "@astrojs/starlight/types";

import { baseLinks } from "./base.ts";
import type { Group, Where } from "./markdown.ts";

const here = (path: string) => new URL(path, import.meta.url).pathname;

// What the routes and components read of the build's configuration, which only the plugin is given.
const VIRTUAL = "virtual:jamfox-docs-kit/build";

export interface Options {
  // The product a versioned build is a version of, the first segment of its address: `rust` for
  // `/rust/v0.2.0`. Left out for the build at the root.
  product?: string;
}

// A product is one lowercase segment of an address, so that an address has one spelling.
const PRODUCT = /^[a-z0-9][a-z0-9-]{0,62}$/;

// A version is a release tag, a semantic version with or without its `v`: `v0.2.0`, `v1.0.0-rc.1`,
// `v1.0.0+build.5`. It is the shape the docs host takes an address's second segment for a version
// by; anything else there, `latest` or `timers`, it takes for a page. At most 128 characters.
const VERSION = /^v?\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

export default function jamfoxDocs(options: Options = {}): StarlightPlugin {
  const product = options.product;
  if (product !== undefined && (typeof product !== "string" || !PRODUCT.test(product))) {
    throw new Error(
      `the product ${JSON.stringify(product)} cannot be a docs address's first segment: ` +
        "lowercase letters, digits and -, starting with a letter or digit, at most 63",
    );
  }
  // Filled once Astro's configuration is final, and read only after: by the Markdown plugin as it
  // renders a page, and by the virtual module as it loads.
  const where: Where = { site: "", base: "/" };
  let build = "";
  let command = "";
  return {
    name: "jamfox-docs-kit",
    hooks: {
      "config:setup"({ config, astroConfig, updateConfig, addIntegration, addRouteMiddleware }) {
        if (typeof config.title !== "string") throw new Error("the title must be one string");
        if (!config.description) {
          throw new Error("the description, the llms.txt's summary, is missing");
        }
        const sidebar = groups(config.sidebar, new URL("content/docs/", astroConfig.srcDir));
        // The kit's components take the place of Starlight's, so a project's own would be lost.
        const ours = ["PageTitle", ...(product === undefined ? [] : ["SiteTitle"])];
        for (const name of ours) {
          if (config.components?.[name as keyof typeof config.components] !== undefined) {
            throw new Error(
              `the docs kit gives this build its ${name} component, so the Starlight config ` +
                `cannot override it too`,
            );
          }
        }
        updateConfig({
          customCss: [...(config.customCss ?? []), here("./theme.css")],
          components: {
            ...config.components,
            PageTitle: here("./components/PageTitle.astro"),
            // Only a versioned build has the menu, so a root build's header is Starlight's own.
            ...(product === undefined ? {} : { SiteTitle: here("./components/SiteTitle.astro") }),
          },
        });
        addRouteMiddleware({ entrypoint: here("./middleware.ts") });
        addIntegration({
          name: "jamfox-docs-kit",
          hooks: {
            "astro:config:setup"({
              config: astro,
              command: run,
              injectRoute,
              updateConfig: updateAstro,
            }) {
              command = run;
              // Links a page writes from the build's root get the base in front (base.ts).
              const processor = astro.markdown.processor as {
                name?: string;
                options?: { hastPlugins?: unknown[] };
              };
              if (processor?.name !== "satteri" || !processor.options?.hastPlugins) {
                throw new Error("the docs kit needs Astro's Markdown processor, Sätteri");
              }
              processor.options.hastPlugins.push(baseLinks(where));
              injectRoute({
                pattern: "/[...slug].md",
                entrypoint: here("./routes/twin.ts"),
                prerender: true,
              });
              injectRoute({
                pattern: "/llms.txt",
                entrypoint: here("./routes/llms.ts"),
                prerender: true,
              });
              injectRoute({
                pattern: "/llms-full.txt",
                entrypoint: here("./routes/llms-full.ts"),
                prerender: true,
              });
              updateAstro({
                vite: {
                  plugins: [
                    {
                      name: "jamfox-docs-kit",
                      resolveId: (id: string) => (id === VIRTUAL ? `\0${VIRTUAL}` : undefined),
                      load: (id: string) =>
                        id === `\0${VIRTUAL}` ? `export default ${build};` : undefined,
                    },
                  ],
                },
              });
            },
            "astro:config:done"({ config: astro }) {
              // `astro sync` only writes types, and is run with no base.
              const version = command === "sync" ? undefined : located(product, astro.base);
              where.site = (astro.site ?? "").replace(/\/+$/, "");
              where.base = astro.base;
              build = JSON.stringify({
                title: config.title,
                description: config.description,
                sidebar,
                menu: product === undefined ? null : { product, version },
                files: publicFiles(fileURLToPath(astro.publicDir)),
              });
            },
          },
        });
      },
    },
  };
}

// The version a build is, from Astro's base, failing the build unless the base is where the option
// says the build lives: `/` with no product, `/<product>/<version>` with one. Named rather than
// guessed, so that a reference built without its version can never come out shaped as the root.
function located(product: string | undefined, astroBase: string): string | undefined {
  const base = astroBase.replace(/\/+$/, "") || "/";
  if (product === undefined) {
    if (base === "/") return undefined;
    throw new Error(
      `the base is ${base}, but a build given no product is the one at the root, /: give ` +
        "jamfoxDocs({ product }) for a version of a product, or build with no base",
    );
  }
  const run =
    `build it with \`astro build --base /${product}/<version>\`, such as ` +
    `\`astro build --base /${product}/v0.2.0\`, and preview it with \`astro dev --base ` +
    `/${product}/v0.2.0\``;
  const segments = base.split("/").slice(1);
  if (base === "/" || segments.length !== 2 || segments[0] !== product) {
    throw new Error(
      `a version of ${product} is built at /${product}/<version>, but the base is ${base}: ${run}`,
    );
  }
  const version = decodeURIComponent(segments[1]);
  if (!VERSION.test(version) || version.length > 128) {
    throw new Error(
      `"${version}" is not a release tag, which a version of ${product} is named by, such as ` +
        `v0.2.0 or v1.0.0-rc.1: ${run}`,
    );
  }
  return version;
}

// Every file the build ships from `public/`, by its path from the build's root, which a page may
// link to as it links to a page.
function publicFiles(directory: string, within = ""): string[] {
  let entries;
  try {
    entries = readdirSync(join(directory, within), { withFileTypes: true });
  } catch {
    return [];
  }
  return entries.flatMap((entry) => {
    const path = `${within}/${entry.name}`;
    return entry.isDirectory() ? publicFiles(directory, path) : [path];
  });
}

// The sidebar as groups of page ids or of groups. A page may be named by its id or as
// `{ slug, label }`; a link out, `{ link, label }`, is kept in the sidebar and left out of the
// llms.txt, which lists the build's own pages. An autogenerated group is refused: Starlight fills it
// in only as each page renders, so the llms.txt could not list its pages in their order. `docs` is
// the docs collection's folder, which the refusal reads to say what to write instead.
function groups(sidebar: unknown, docs: URL): Group[] {
  if (!Array.isArray(sidebar)) throw new Error("the sidebar must be given, as groups of pages");
  return sidebar.map((entry) => {
    // Starlight refuses a group of the top level that is autogenerated itself, but not an
    // autogenerated entry there with no group around it.
    const item = entry as { items?: unknown; autogenerate?: unknown };
    if (item.autogenerate !== undefined) throw autogenerated(undefined, item.autogenerate, docs);
    if (!Array.isArray(item.items)) {
      throw new Error("the sidebar's top level must be groups, { label, items: [...] }");
    }
    return group(entry, docs);
  });
}

function group(entry: { label?: unknown; items?: unknown }, docs: URL): Group {
  const { label, items } = entry;
  if (typeof label !== "string" || !Array.isArray(items)) {
    throw new Error(
      "each sidebar group must be { label, items: [page id, { slug }, { link }, or group, ...] }",
    );
  }
  return {
    label,
    items: items.flatMap((item: unknown): (string | Group)[] => {
      if (typeof item === "string") return [item];
      const it = item as { slug?: unknown; link?: unknown; autogenerate?: unknown };
      if (it.autogenerate !== undefined) throw autogenerated(label, it.autogenerate, docs);
      if (typeof it.slug === "string") return [it.slug];
      if (typeof it.link === "string") return [];
      return [group(it as object, docs)];
    }),
  };
}

// The refusal of an autogenerated group, saying what to write in its place: the `items` naming the
// pages of its folder, which Starlight would have listed, as far as their files say.
function autogenerated(label: unknown, autogenerate: unknown, docs: URL): Error {
  const directory = String((autogenerate as { directory?: unknown })?.directory ?? "");
  const ids = directory === "" ? [] : pagesIn(fileURLToPath(new URL(directory, docs)), directory);
  let items =
    ids.length > 0
      ? `items: [${ids.map((id) => JSON.stringify(id)).join(", ")}]`
      : `items: ["${directory || "<folder>"}/<page>", ...]`;
  // The top level holds only groups, so an entry there needs one around it.
  if (label === undefined) items = `{ label: "<group>", ${items} }`;
  const what =
    label === undefined
      ? "an entry of the sidebar's top level"
      : `the sidebar group ${JSON.stringify(label)}`;
  return new Error(
    `${what} is autogenerated, which the docs kit cannot build: llms.txt lists the pages in the ` +
      "sidebar's order, and Starlight only knows an autogenerated group's pages as each page " +
      "renders. Name its pages in items instead, in the order to list them, as ids or " +
      `{ slug, label }: ${items}. A reference whose pages are generated can generate this list ` +
      "too, as a module the config imports.",
  );
}

// The ids of the pages in a folder of the docs collection, `within` being the folder's own id, in
// the order of their names: a page's id is its file's path without `.md`, a folder's `index.md`
// being the folder's.
function pagesIn(folder: string, within: string): string[] {
  let entries;
  try {
    entries = readdirSync(folder, { withFileTypes: true, recursive: true });
  } catch {
    return [];
  }
  return entries
    .filter((entry) => entry.isFile() && /\.mdx?$/.test(entry.name))
    .map((entry) => {
      const path = join(entry.parentPath, entry.name).slice(folder.length).replace(/^\/+/, "");
      const id = `${within.replace(/\/+$/, "")}/${path.replace(/\.mdx?$/, "")}`.toLowerCase();
      return id.replace(/(^|\/)index$/, "");
    })
    .filter((id) => id !== "")
    .sort();
}
