# Frontend (Cloudflare Pages)

ClojureScript + React/TSX frontend, compiled with shadow-cljs and deployed as a
Cloudflare Pages site (see `bases/web`). Domain UI code is split across this
project's own `ui/` tree and several Polylith `*-ui` components
(`components/apartment-ui`, `cost-ui`, `tenant-ui`, `weg-ui`, `tax-ui`,
`payment-ui`, `rent-ui`, `survey-ui`, `landing-ui`, `property-ui`,
`accounting-ui`, `main-ui`, ...) — each owns its React/TSX source under its own
`tsx/` directory, composed into this project at build time (see
[How the build is wired together](#how-the-build-is-wired-together) below).

## Local development

This project has **no bundler** — React/TSX source is transpiled 1:1 by Babel
(pure syntax transpilation, no module resolution/rewriting) into plain `.js`
files that shadow-cljs then resolves on its classpath alongside the compiled
ClojureScript. Because of that, **three separate watch processes must run
concurrently** for a working local dev loop — missing any one of them means
either CLJS, TSX, or Tailwind classes go stale while you edit:

```bash
npm install

# Terminal 1 — compiles ClojureScript, serves the dev build, hot-reloads
npm run dev

# Terminal 2 — transpiles every TSX source root into ./resources/js
npm run watch:tsx

# Terminal 3 — rebuilds Tailwind's compiled CSS as class usage changes
npx tailwindcss -i ./ui/index.css -o ./resources/public/css/index.css --watch
```

Open the dev URL shadow-cljs prints (`npm run dev`'s output). Edits to `.cljs`
files hot-reload through shadow-cljs; edits to `.tsx`/`.ts`/`.jsx` files are
picked up by terminal 2, then shadow-cljs reloads the resulting `.js` the same
way. If a TSX edit doesn't seem to take effect, check terminal 2 is still
running and didn't error.

### Dev vs release build output — don't check the wrong one

- `npm run dev` (shadow-cljs **`home`** build) writes to
  `./resources/public/js/app.js` — this is what the running dev server/browser
  actually loads.
- `npm run release` (shadow-cljs **`release`** override) writes to
  `./out/public/js/app.js` instead. This directory is only touched by a
  release build (see `.github/workflows/pages.yml`), so if you inspect it
  during normal dev work it will look stale — that's expected, not a bug.

## How the build is wired together

- **`scripts/babel-all.cjs`** — runs one Babel invocation per TSX source root
  (this project's own `ui/`, plus every Polylith `*-ui` component that owns a
  `tsx/` directory), each with its own `--out-dir` chosen so the compiled
  output lands at the exact tree position the rest of the app already expects
  (shadow-cljs's own absolute `:require`s like `"/components/apartments/..."`,
  and plain relative TSX-to-TSX imports that cross between two different
  Polylith components' output, e.g. `apartment-ui`'s `ApartmentView.tsx`
  importing `../contracts/contractPdfGenerator` from `rent-ui`). A single
  Babel call given all the roots at once would instead mirror them under
  their nearest common ancestor, which breaks every one of those references —
  that's why each root gets its own invocation. `npm run build:tsx` runs all
  jobs once; `npm run watch:tsx` runs them all concurrently in watch mode.
  **When a new Polylith `*-ui` component gains its own `tsx/` source**, add a
  `{ input, outDir }` entry to this file's `JOBS` array, or its React code
  will silently never make it into the build.
- **`tailwind.config.ts`**'s `content` array must list the same set of source
  roots as `babel-all.cjs`'s `JOBS`. Tailwind's class-name scanner only sees
  files matched by `content`'s globs — a source root present in `JOBS` but
  missing here still compiles fine, but any Tailwind utility class used only
  in its files gets silently purged from the generated CSS, with no build
  error. Keep both lists in sync.
- **Each Polylith `*-ui` component's `deps.edn`** needs `"tsx"` in its
  `:paths` so shadow-cljs's classpath (via this project's own
  `:local/root` dependency on that component) can see it, in addition to the
  Babel output step above.
- **`.github/workflows/pages.yml`**'s deploy build runs `npm run build:tsx`
  (not a hardcoded single Babel call) followed by the Tailwind build and
  `npm run release` — it picks up new source roots automatically once they're
  added to `babel-all.cjs`'s `JOBS`, with no workflow changes needed.

## Other scripts

- `npm test` — unit tests for the pure functions in `ui/lib` (add new test
  files to the `test` script in `package.json`).
- `npm run check` — TypeScript type-check (`tsc`, no emit).
- `cd ../cloudflare && npm test` — backend test suite (unit/integration/
  fugato); see the repo root `CLAUDE.md`/`TESTING.md`. This does not
  cover the UI — verify UI changes by running the dev server and exercising
  the affected screens directly.

test-1:QaVerify-2026!