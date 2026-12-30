// Bundles the compiled Worker and the frontend's query cache for the load test.
import { build } from "esbuild";
import { builtinModules } from "node:module";

const out = "out/load-test";

// As wrangler does it: what npm packages `require` from Node becomes an import.
const nodeBuiltins = {
  name: "node-builtins",
  setup(b) {
    const filter = new RegExp(`^(node:)?(${builtinModules.join("|")})$`);
    b.onResolve({ filter }, ({ path, kind }) => {
      const name = path.startsWith("node:") ? path : `node:${path}`;
      return kind === "require-call" ? { path: name, namespace: "required-builtin" } : { path: name, external: true };
    });
    b.onLoad({ filter: /.*/, namespace: "required-builtin" }, ({ path }) => ({
      contents: `import lib from "${path}"; module.exports = lib;`,
    }));
  },
};

await build({
  entryPoints: ["load-test/worker.mjs"], outfile: `${out}/worker.js`, bundle: true, format: "esm",
  external: ["cloudflare:*"], conditions: ["workerd", "worker", "browser"], mainFields: ["browser", "module", "main"],
  logLevel: "error", plugins: [nodeBuiltins],
});
await build({
  entryPoints: ["../frontend/ui/lib/queryCache.ts"], outfile: `${out}/queryCache.cjs`, bundle: true, format: "cjs",
  platform: "node", logLevel: "error",
});
