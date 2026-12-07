import esbuild from "esbuild";

const watch = process.argv.includes("--watch");

const entryConfig = [
  {
    entryPoints: ["src/content/userstyle-applier.mjs"],
    outfile: "editor/dist/userstyle-applier.js",
  },
  {
    entryPoints: ["src/content/readability-toggle.mjs"],
    outfile: "editor/dist/readability-toggle.js",
  },
  {
    entryPoints: ["src/modules/export-modal-bundle.mjs"],
    outfile: "editor/js/modules/export-modal.js",
  },
  {
    entryPoints: ["src/classic/classic-enhancements.mjs"],
    outfile: "editor/dist/classic-enhancements.js",
  },
];

async function runBuild() {
  const contexts = [];
  for (const item of entryConfig) {
    const opts = {
      entryPoints: item.entryPoints,
      outfile: item.outfile,
      bundle: true,
      format: "iife",
      target: ["chrome114", "firefox142"],
      minify: !watch,
      sourcemap: false,
      legalComments: "none",
      logLevel: "info",
    };

    if (watch) {
      const ctx = await esbuild.context(opts);
      await ctx.watch();
      contexts.push(ctx);
    } else {
      await esbuild.build(opts);
    }
  }
  return contexts;
}

runBuild().catch((err) => {
  console.error(err);
  process.exit(1);
});
