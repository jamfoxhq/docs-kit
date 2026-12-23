// What the plugin hands its routes and components (index.ts).
declare module "virtual:jamfox-docs-kit/build" {
  const build: {
    title: string;
    description: string;
    sidebar: import("./markdown.ts").Group[];
    // The product and version of a versioned build, read from its base; null at the root.
    menu: { product: string; version: string } | null;
    // Every file of `public/`, by its path from the build's root.
    files: string[];
  };
  export default build;
}
