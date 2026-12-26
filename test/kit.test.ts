// The docs kit as another repository uses it: packed with `npm pack` and unpacked into the
// node_modules of a project of its own (fixture/), so that a file the pack leaves out, or one that
// will not load from node_modules, fails here first. The project is built at the root, and as
// versions of a product at their bases (`astro build --base /rust/v0.2.0`, as a tag's build is
// made); each build is served as files under its base, at the address given to it as its `site`,
// and read over HTTP and in headless Chromium. Then builds that must fail: pages that break the
// rules, and options or bases the kit refuses.
//
// The version menu's script is the docs host's, not the kit's, so here a stand-in is served at its
// address, /_docs/menu.js (menu-stand-in.js), which marks each element it finds: the browser test
// proves the tag loads it from the host's root and that it finds the element, not what the menu
// does.

import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { extname, join } from "node:path";
import { after, before, describe, test } from "node:test";

import { chromium, type Browser } from "playwright";

const KIT = join(import.meta.dirname, "..");
const ASTRO = join(KIT, "node_modules/.bin/astro");
const FIXTURE = join(KIT, "test/fixture");
const BASE = "/rust/v0.2.0";
const VERSIONED = 'jamfoxDocs({ product: "rust" })';
const MENU_SCRIPT = '<script type="module" src="/_docs/menu.js"></script>';
const PATIENCE_MS = 30_000;
// Where a build that must fail is said to be served; nothing is.
const NOWHERE = "http://127.0.0.1:1";
// Where the fixture's pages write the build's own site, which a served build replaces by its origin.
const SITE_HERE = "http://site.invalid";

let work: string;
let browser: Browser;
const servers: Server[] = [];

const menu = (version: string) =>
  `<span data-jamfox-versions data-product="rust" data-version="${version}">${version}</span>`;

// A copy of the fixture with the packed kit in its node_modules, as npm installs a dependency from
// a git tag: files, not a link to the kit's directory. `plugin` is the config's call of the kit;
// `extra` is more of the Astro config, and `starlight` more of Starlight's.
function project(name: string, plugin: string, more: { astro?: string; starlight?: string } = {}) {
  const directory = join(work, name);
  cpSync(FIXTURE, directory, { recursive: true });
  writeFileSync(
    join(directory, "astro.config.ts"),
    `import starlight from "@astrojs/starlight";
import { defineConfig } from "astro/config";
import jamfoxDocs from "jamfox-docs-kit";

export default defineConfig({
  ${more.astro ?? ""}
  integrations: [
    starlight({
      title: "A reference",
      description: "A stand-in for an SDK's reference.",
      sidebar: [
        {
          label: "Reference",
          items: [
            "timers",
            "links",
            { label: "Guides", items: [{ slug: "guides/actors", label: "Making actors" }] },
            "reference/api",
            { link: "https://docs.example/", label: "Elsewhere" },
          ],
        },
      ],
      ${more.starlight ?? ""}
      plugins: [${plugin}],
    }),
  ],
});
`,
  );
  const packed = join(work, "packed");
  if (!existsSync(packed)) {
    mkdirSync(packed);
    const tarball = execFileSync("npm", ["pack", "--pack-destination", packed, "--silent"], {
      cwd: KIT,
      encoding: "utf8",
    }).trim();
    mkdirSync(join(packed, "kit"));
    execFileSync("tar", ["-xzf", join(packed, tarball), "-C", join(packed, "kit")]);
  }
  mkdirSync(join(directory, "node_modules"));
  cpSync(join(packed, "kit/package"), join(directory, "node_modules/jamfox-docs-kit"), {
    recursive: true,
  });
  return directory;
}

function build(directory: string, site: string, base?: string) {
  const args = ["build", "--root", directory, "--site", site];
  if (base !== undefined) args.push("--base", base);
  const built = spawnSync(ASTRO, args, {
    cwd: directory,
    env: { ...process.env, ASTRO_TELEMETRY_DISABLED: "1" },
    encoding: "utf8",
  });
  return { status: built.status, said: built.stdout + built.stderr };
}

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".png": "image/png",
  ".woff2": "font/woff2",
  ".wasm": "application/wasm",
};

// A build of the fixture, served at `base` on an origin of its own with the version menu's
// stand-in at the address the docs host serves the real one. The build is made once the origin is
// known, since it is the build's site.
async function served(name: string, plugin: string, base?: string) {
  const prefix = base === undefined ? "/" : `${base}/`;
  let dist = "";
  const server = createServer((request, response) => {
    const path = decodeURIComponent(new URL(request.url ?? "/", "http://here").pathname);
    if (path === "/_docs/menu.js") {
      response.writeHead(200, { "Content-Type": TYPES[".js"] });
      return void response.end(readFileSync(join(KIT, "test/menu-stand-in.js")));
    }
    if (!path.startsWith(prefix)) return void response.writeHead(404).end();
    let file = join(dist, path.slice(prefix.length - 1));
    if (path.endsWith("/")) file = join(file, "index.html");
    if (!existsSync(file)) return void response.writeHead(404).end();
    response.writeHead(200, { "Content-Type": TYPES[extname(file)] ?? "application/octet-stream" });
    response.end(readFileSync(file));
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const directory = project(name, plugin);
  // The fixture writes the full addresses of other builds' pages on the site at SITE_HERE, since the
  // site is only known now.
  const links = join(directory, "src/content/docs/links.md");
  writeFileSync(links, readFileSync(links, "utf8").replaceAll(SITE_HERE, origin));
  const built = build(directory, origin, base);
  assert.equal(built.status, 0, built.said);
  dist = join(directory, "dist");
  const read = async (path: string) => {
    const answer = await fetch(`${origin}${path}`);
    assert.equal(answer.status, 200, path);
    return answer.text();
  };
  return { origin, dist, read };
}

// Every HTML file a build made, by its path within the build.
function htmlFiles(dist: string, within = ""): string[] {
  return readdirSync(join(dist, within), { withFileTypes: true }).flatMap((entry) => {
    const path = join(within, entry.name);
    if (entry.isDirectory()) return htmlFiles(dist, path);
    return entry.name.endsWith(".html") ? [path] : [];
  });
}

// The page in Chromium, noting any error, failed request or answer of 400 or more.
async function load(address: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  page.setDefaultTimeout(PATIENCE_MS);
  const complaints: string[] = [];
  const fonts: string[] = [];
  page.on("pageerror", (error) => complaints.push(error.message));
  page.on("requestfailed", (request) => complaints.push(`${request.url()} failed`));
  page.on("response", (response) => {
    if (response.status() >= 400) {
      complaints.push(`${response.url()} answered ${response.status()}`);
    }
    if (response.url().endsWith(".woff2")) fonts.push(response.url());
  });
  await page.goto(address);
  await page.waitForLoadState("networkidle");
  return { context, page, fonts, complaints };
}

// Search, as a reader uses it, returning the first result's address.
async function search(page: import("playwright").Page, words: string) {
  await page.keyboard.press("Control+k");
  await page.locator(".pagefind-ui__search-input").fill(words);
  const result = page.locator(".pagefind-ui__result-link").first();
  await result.waitFor();
  return result.getAttribute("href");
}

before(async () => {
  mkdirSync(join(KIT, ".astro"), { recursive: true });
  // Within the repository, where the kit's peers resolve from the project's node_modules up, and
  // on the file system Astro moves what it builds within.
  work = mkdtempSync(join(KIT, ".astro", "kit-test-"));
  browser = await chromium.launch();
});

after(async () => {
  await browser?.close();
  for (const server of servers) server.close();
  if (work) rmSync(work, { recursive: true, force: true });
});

describe("a version of a product, built with --base /rust/v0.2.0", () => {
  let build: Awaited<ReturnType<typeof served>>;
  let origin: string;

  before(
    async () => {
      build = await served("versioned", VERSIONED, BASE);
      origin = build.origin;
    },
    { timeout: 240_000 },
  );

  test("a page's links within the build have the base in front, and name its twin", async () => {
    const html = await build.read(`${BASE}/timers/`);
    assert.ok(html.includes(`href="${BASE}/guides/actors/#making-one"`));
    assert.ok(html.includes('href="https://docs.example/start/"'));
    assert.ok(html.includes(`<link rel="alternate" type="text/markdown" href="${BASE}/timers.md"`));
    assert.ok(html.includes(`<a href="${BASE}/timers.md" type="text/markdown"`));
    // The sidebar's own links: the nested group's page, and the link out.
    assert.ok(html.includes(`href="${BASE}/guides/actors/"`));
    assert.ok(html.includes('href="https://docs.example/"'));
    const index = await build.read(`${BASE}/`);
    assert.ok(index.includes(`href="${BASE}/llms.txt"`));
    assert.ok(index.includes(`href="${BASE}/index.md"`));
  });

  test("links and images in every form get the base in the HTML", async () => {
    const html = await build.read(`${BASE}/links/`);
    assert.ok(html.includes(`href="${BASE}/guides/actors/"`), "angle brackets");
    assert.match(html, new RegExp(`href="${BASE}/files/a(\\(|%28)b(\\)|%29)\\.txt"`), "a file");
    assert.ok(html.includes(`href="${BASE}/timers/" title="see /timers/ first"`), "a title");
    assert.ok(html.includes(`href="${BASE}/guides/actors/#making-one"`), "reference-style");
    assert.ok(html.includes(`src="${BASE}/img/flow.png"`), "an image");
  });

  test("a twin's links are full addresses on the build's site, to the other pages' twins", async () => {
    assert.equal(
      await build.read(`${BASE}/timers.md`),
      "# Timers\n\n## Setting one\n\n" +
        `See [Actors](${origin}${BASE}/guides/actors.md#making-one), and ` +
        "[elsewhere](https://docs.example/start/), another\nbuild.\n\n" +
        `[Actors]: ${origin}${BASE}/guides/actors.md\n`,
    );
    assert.ok((await build.read(`${BASE}/index.md`)).includes(`(${origin}${BASE}/llms.txt)`));
  });

  test("a twin rewrites each destination where it is written, and nothing else", async () => {
    const at = `${origin}${BASE}`;
    const [within] = (await build.read(`${BASE}/links.md`)).split("\n## Other builds\n");
    assert.equal(
      within,
      [
        "# Links",
        "",
        "## Within the build",
        "",
        `An [angle-bracket link](<${at}/guides/actors.md>), a [link to a file](${at}/files/a%28b%29.txt), a [link with a`,
        `title](${at}/timers.md "see /timers/ first"), a [reference-style link][actors], an autolink`,
        "<https://docs.example/start/>, and an image:",
        "",
        `![The flow](${at}/img/flow.png)`,
        "",
        `[actors]: ${at}/guides/actors.md#making-one "Actors, at /guides/actors/"`,
        "",
      ].join("\n"),
    );
    // Each address the twin gives is one the build serves.
    assert.equal((await fetch(`${at}/files/a%28b%29.txt`)).status, 200);
    assert.equal((await fetch(`${at}/img/flow.png`)).status, 200);
  });

  test("a twin links a page of another build on the site to that page's twin, and its HTML does not", async () => {
    const [, others] = (await build.read(`${BASE}/links.md`)).split("\n## Other builds\n");
    // A build's root, the site's, a product's or a version's, has its twin at index.md within it;
    // any other page at its address with .md for its last slash. A file, an address with a query,
    // the bare site, an autolink and another host's page are left as they are.
    assert.equal(
      others,
      [
        "",
        `On the build's site, in other builds: a [guide page](${origin}/concepts/state.md), a`,
        `[section of one](${origin}/concepts/limits.md#store-and-state), the`,
        `[docs' root](${origin}/index.md), a [product's root](${origin}/client/index.md), a`,
        `[version's root](${origin}/client/v1.0.0-rc.1/index.md), a`,
        `[page of the current version](${origin}/client/values.md), a`,
        `[page of a version](<${origin}/client/v0.2.0/values.md#maps>), and a`,
        `[reference-style link][guide]. Left as they are: a [file](${origin}/client/llms.txt), a`,
        `[declarations file](${origin}/client/v0.2.0/client.d.ts), an`,
        `[address with a query](${origin}/client/?q=1), the [bare site](${origin}), an autolink`,
        `<${origin}/client/>, and a`,
        "[page on another host](https://docs.example/concepts/state/).",
        "",
        `[guide]: ${origin}/guides/testing.md "The guide's testing page"`,
        "",
      ].join("\n"),
    );
    // The page itself links the pages, as they are written.
    const html = await build.read(`${BASE}/links/`);
    for (const path of [
      "/concepts/state/",
      "/concepts/limits/#store-and-state",
      "/",
      "/client/",
      "/client/v1.0.0-rc.1/",
      "/client/values/",
      "/client/v0.2.0/values/#maps",
      "/guides/testing/",
    ]) {
      assert.ok(html.includes(`href="${origin}${path}"`), path);
    }
    assert.ok(
      !html.includes(`${origin}/client/index.md`) && !html.includes(`${origin}/concepts/state.md`),
    );
  });

  test("a reference page's code, tables, lists and HTML pass the rules and are its twin as written", async () => {
    const source = readFileSync(join(FIXTURE, "src/content/docs/reference/api.md"), "utf8");
    const body = source.slice(source.indexOf("\n---\n") + 5).trim();
    assert.equal(await build.read(`${BASE}/reference/api.md`), `# API\n\n${body}\n`);
    const html = await build.read(`${BASE}/reference/api/`);
    assert.ok(html.includes("<table>") && html.includes("<details>"));
  });

  test("llms.txt lists the build's own pages in the sidebar's order, each on one line", async () => {
    assert.equal(
      await build.read(`${BASE}/llms.txt`),
      [
        "# A reference",
        "",
        "> A stand-in for an SDK's reference.",
        "",
        "## Reference",
        "",
        `- [Timers](${origin}${BASE}/timers.md): How a timer wakes an actor.`,
        `- [Links](${origin}${BASE}/links.md): Every way a page can write a link.`,
        `- [Actors](${origin}${BASE}/guides/actors.md): What an actor is. ## Not a heading in llms.txt`,
        `- [API](${origin}${BASE}/reference/api.md): The functions an actor calls, as a reference generator writes them.`,
        "",
        "## Optional",
        "",
        `- [Every page of A reference](${origin}${BASE}/llms-full.txt): each page's Markdown, in one file`,
        "",
      ].join("\n"),
    );
    const full = await build.read(`${BASE}/llms-full.txt`);
    assert.deepEqual(
      [...full.matchAll(/^# (.+)$/gm)].map((match) => match[1]),
      ["A reference", "Timers", "Links", "Actors", "API"],
    );
  });

  test("every page carries the version menu's element and its script tag", () => {
    const pages = htmlFiles(build.dist);
    assert.ok(pages.includes("404.html") && pages.length >= 6, pages.join(", "));
    for (const path of pages) {
      const html = readFileSync(join(build.dist, path), "utf8");
      assert.equal(html.split(menu("v0.2.0")).length - 1, 1, path);
      assert.equal(html.split(MENU_SCRIPT).length - 1, 1, path);
    }
  });

  test("a page loads whole under its base: fonts, an image, search and the menu's script", async () => {
    const { context, page, fonts, complaints } = await load(`${origin}${BASE}/links/`);
    assert.ok(fonts.length > 0 && fonts.every((url) => url.startsWith(`${origin}${BASE}/_astro/`)));
    assert.ok(await page.locator('img[alt="The flow"]').evaluate((img: any) => img.naturalWidth));
    // The stand-in ran, from the host's root, and found the element with its attributes.
    await page.locator('[data-jamfox-versions][data-found="rust v0.2.0"]').waitFor();
    assert.ok((await search(page, "timer"))?.startsWith(`${BASE}/`));
    assert.deepEqual(complaints, []);
    await context.close();
  });
});

describe("a build at the root", () => {
  let build: Awaited<ReturnType<typeof served>>;

  before(
    async () => {
      build = await served("root", "jamfoxDocs()");
    },
    { timeout: 240_000 },
  );

  test("its links, twins and llms.txt are at the root, and no page has a version menu", async () => {
    const { origin } = build;
    const html = await build.read("/timers/");
    assert.ok(html.includes('href="/guides/actors/#making-one"'));
    assert.ok(html.includes('<link rel="alternate" type="text/markdown" href="/timers.md"'));
    assert.ok((await build.read("/links/")).includes('src="/img/flow.png"'));
    const twin = await build.read("/timers.md");
    assert.ok(twin.includes(`(${origin}/guides/actors.md#making-one)`));
    assert.ok((await build.read("/links.md")).includes(`![The flow](${origin}/img/flow.png)`));
    const llms = await build.read("/llms.txt");
    assert.ok(llms.includes(`- [Timers](${origin}/timers.md): How a timer`));
    for (const path of htmlFiles(build.dist)) {
      const page = readFileSync(join(build.dist, path), "utf8");
      assert.ok(!page.includes("data-jamfox-versions"), path);
      assert.ok(!page.includes("/_docs/menu.js"), path);
    }
  });

  test("a page loads whole, its fonts, its image and search among it", async () => {
    const { context, page, fonts, complaints } = await load(`${build.origin}/links/`);
    assert.ok(fonts.length > 0 && fonts.every((url) => url.startsWith(`${build.origin}/_astro/`)));
    assert.ok(await page.locator('img[alt="The flow"]').evaluate((img: any) => img.naturalWidth));
    assert.ok((await search(page, "timer"))?.startsWith("/"));
    assert.deepEqual(complaints, []);
    await context.close();
  });
});

describe("versions shaped as release tags", () => {
  for (const version of ["v1.0.0-rc.1", "v1.0.0-RC.2", "v1.0.0+build.5", "1.2.3"]) {
    test(`${version} builds at /rust/${version}, its menu, twins and search under that base`, async () => {
      const base = `/rust/${version}`;
      const build = await served(`version-${version}`, VERSIONED, base);
      const html = await build.read(`${base}/timers/`);
      assert.ok(html.includes(menu(version)));
      assert.ok(html.includes(`href="${base}/guides/actors/#making-one"`));
      assert.ok(
        (await build.read(`${base}/llms.txt`)).includes(`${build.origin}${base}/timers.md`),
      );
      const { context, page, complaints } = await load(`${build.origin}${base}/timers/`);
      await page.locator(`[data-jamfox-versions][data-found="rust ${version}"]`).waitFor();
      assert.ok((await search(page, "timer"))?.startsWith(`${base}/`));
      assert.deepEqual(complaints, []);
      await context.close();
    });
  }
});

describe("builds the kit refuses", () => {
  test("pages that break the rules fail the build, saying where and why", () => {
    const directory = project("bad-pages", "jamfoxDocs()");
    writeFileSync(
      join(directory, "src/content/docs/timers.md"),
      '---\ntitle: Timers\ndescription: "How a timer wakes an actor."\n---\n\n' +
        ":::note\nA directive.\n:::\n\nSee [Actors](../guides/actors/) and [nothing](/nowhere/).\n" +
        "\n# A second title\n\n![A diagram](./diagram.png) ![Missing](/img/none.png)\n\n" +
        '<a href="/guides/actors/">Raw</a>\n',
    );
    cpSync(join(FIXTURE, "public/img/flow.png"), join(directory, "src/content/docs/diagram.png"));
    writeFileSync(
      join(directory, "src/content/docs/links.md"),
      "---\ntitle: Links\n---\n\nText.\n",
    );
    const built = build(directory, NOWHERE);
    assert.notEqual(built.status, 0);
    assert.match(built.said, /timers\.md:6: a ::: directive/);
    assert.match(built.said, /timers\.md:10: "\.\.\/guides\/actors\/" is relative/);
    assert.match(built.said, /timers\.md:10: "\/nowhere\/" is no page of this build/);
    assert.match(built.said, /timers\.md:12: a level 1 heading/);
    assert.match(
      built.said,
      /timers\.md:14: the image "\.\/diagram\.png" is relative to the page, which its twin cannot name; move it to public\/img\/diagram\.png and write !\[A diagram\]\(\/img\/diagram\.png\)/,
    );
    assert.match(built.said, /timers\.md:14: the image "\/img\/none\.png" is no file in public\//);
    assert.match(built.said, /timers\.md:16: raw HTML with an address from the build's root/);
    assert.match(built.said, /links\.md:\d+: its front matter has no description/);
  });

  test("a version of a product with no base, or the wrong one, fails, saying the command", () => {
    const directory = project("bases", VERSIONED);
    for (const base of [undefined, "/", "/go/v0.2.0", "/rust", "/rust/v0.2.0/extra"]) {
      const built = build(directory, NOWHERE, base);
      assert.notEqual(built.status, 0, String(base));
      assert.match(
        built.said,
        /a version of rust is built at \/rust\/<version>, but the base is .*: build it with `astro build --base \/rust\/<version>`/,
        String(base),
      );
      assert.match(built.said, /astro dev --base \/rust\/v0\.2\.0/);
    }
  });

  test("a version that is not a release tag fails", () => {
    const directory = project("versions", VERSIONED);
    for (const version of ["latest", "main", "timers", "versions.json", "v1.0", "v1.0.0_rc"]) {
      const built = build(directory, NOWHERE, `/rust/${version}`);
      assert.notEqual(built.status, 0, version);
      assert.match(
        built.said,
        new RegExp(`"${version.replace(/\./g, "\\.")}" is not a release tag`),
      );
    }
  });

  test("a build at the root with a base, or a product the docs host cannot serve, fails", () => {
    const root = build(project("root-base", "jamfoxDocs()"), NOWHERE, "/docs");
    assert.notEqual(root.status, 0);
    assert.match(root.said, /a build given no product is the one at the root/);
    const product = build(project("bad-product", 'jamfoxDocs({ product: "Rust" })'), NOWHERE);
    assert.notEqual(product.status, 0);
    assert.match(product.said, /the product "Rust" cannot be/);
  });

  test("a project's own PageTitle, or a version's own SiteTitle, fails rather than being lost", () => {
    const override = (name: string) =>
      `components: { ${name}: "@astrojs/starlight/components/${name}.astro" },`;
    const page = build(
      project("page-title", "jamfoxDocs()", { starlight: override("PageTitle") }),
      NOWHERE,
    );
    assert.notEqual(page.status, 0);
    assert.match(page.said, /gives this build its PageTitle component/);
    const site = build(
      project("site-title", VERSIONED, { starlight: override("SiteTitle") }),
      NOWHERE,
      BASE,
    );
    assert.notEqual(site.status, 0);
    assert.match(site.said, /gives this build its SiteTitle component/);
  });

  test("an autogenerated sidebar group fails, naming the pages to list instead", () => {
    // The fixture's config with `edit` made to it, and a second page beside guides/actors.
    const autogenerated = (name: string, edit: (config: string) => string) => {
      const directory = project(name, "jamfoxDocs()");
      writeFileSync(join(directory, "src/content/docs/guides/worlds.md"), "---\ntitle: W\n---\n");
      const config = join(directory, "astro.config.ts");
      writeFileSync(config, edit(readFileSync(config, "utf8")));
      return build(directory, NOWHERE);
    };
    const pages = /items: \["guides\/actors", "guides\/worlds"\]/;
    // An item of a group.
    const nested = autogenerated("autogenerate", (config) =>
      config.replace(
        '{ label: "Guides", items: [{ slug: "guides/actors", label: "Making actors" }] }',
        '{ label: "Guides", items: [{ autogenerate: { directory: "guides" } }] }',
      ),
    );
    assert.notEqual(nested.status, 0);
    assert.match(nested.said, /the sidebar group "Guides" is autogenerated/);
    assert.match(nested.said, /Name its pages in items instead/);
    assert.match(nested.said, pages);
    // An entry of the top level, with no group around it.
    const top = autogenerated("autogenerate-top", (config) =>
      config.replace("sidebar: [", 'sidebar: [{ autogenerate: { directory: "guides" } }, '),
    );
    assert.notEqual(top.status, 0);
    assert.match(top.said, /an entry of the sidebar's top level is autogenerated/);
    assert.match(top.said, /\{ label: "<group>", items: \["guides\/actors", "guides\/worlds"\] \}/);
  });
});
