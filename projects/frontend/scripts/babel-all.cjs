#!/usr/bin/env node
// Transpiles every source root that holds TSX feeding this app's React tree —
// not just projects/frontend/ui, but each Polylith *-ui component that owns
// its own TSX source (apartment-ui/tsx, cost-ui/tsx, ...) — into this
// project's ./resources/js, one babel invocation per root so each root's
// --out-dir preserves the exact output path the rest of the app already
// resolves against: apartment-ui's own views.cljs requires
// "/components/apartments/ApartmentView$default", dashboard.tsx imports
// "../components/billing/NebenkostenAbrechnung", etc. A single babel
// invocation given multiple roots would instead mirror them under their
// common ancestor, which is not what any of those resolve against.
// tailwind.config.ts's `content` globs must list the same roots as JOBS
// below, or Tailwind silently purges classes only used in a moved file.
const { spawnSync } = require("child_process");

const watch = process.argv.includes("--watch");
const baseArgs = ["babel", "--extensions", ".ts,.tsx,.jsx", "--ignore", "node_modules"];
if (watch) baseArgs.push("--watch");

const JOBS = [
  { input: "ui", outDir: "./resources/js" },
  { input: "../../components/apartment-ui/tsx", outDir: "./resources/js/components" },
  { input: "../../components/cost-ui/tsx", outDir: "./resources/js/components" },
  { input: "../../components/tenant-ui/tsx", outDir: "./resources/js/components" },
  { input: "../../components/weg-ui/tsx", outDir: "./resources/js/components" },
  { input: "../../components/tax-ui/tsx", outDir: "./resources/js/components" },
  { input: "../../components/payment-ui/tsx", outDir: "./resources/js/components" },
  { input: "../../components/rent-ui/tsx", outDir: "./resources/js/components" },
  { input: "../../components/survey-ui/tsx", outDir: "./resources/js/components" },
  { input: "../../components/landing-ui/tsx", outDir: "./resources/js/components" },
  { input: "../../components/property-ui/tsx", outDir: "./resources/js/components" },
  { input: "../../components/accounting-ui/tsx", outDir: "./resources/js/components" },
  { input: "../../components/main-ui/tsx", outDir: "./resources/js/components" },
];

if (watch) {
  // Each job needs its own long-running --watch process; run them
  // concurrently without adding a dependency just for that.
  const { spawn } = require("child_process");
  const children = JOBS.map(({ input, outDir }) =>
    spawn("npx", [...baseArgs, input, "--out-dir", outDir], { stdio: "inherit", shell: true })
  );
  process.on("SIGINT", () => { children.forEach((c) => c.kill()); process.exit(0); });
} else {
  for (const { input, outDir } of JOBS) {
    const result = spawnSync("npx", [...baseArgs, input, "--out-dir", outDir], { stdio: "inherit", shell: true });
    if (result.status !== 0) process.exit(result.status || 1);
  }
}
