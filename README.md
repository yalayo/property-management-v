# German Landlord Property Management System

A comprehensive property management platform leveraging cutting-edge technology to simplify and enhance landlord-tenant interactions, with a focus on intuitive user experience and intelligent automation.

## Running the development environment

This is the current, accurate description of how the app actually runs today: a
[Polylith](https://polylith.gitbook.io/) Clojure/ClojureScript monorepo, compiled with
`shadow-cljs`, deployed to **Cloudflare Workers** (backend) + **Cloudflare Pages** (frontends),
with **D1** (SQLite) as the only database — no PostgreSQL, no Node server, in any environment.
See [CLAUDE.md](CLAUDE.md) for the component/base/project layout, [TESTING.md](TESTING.md)
for the test layers and [DATA-FLOW.md](DATA-FLOW.md) for how data gets from D1 to the browser and
back within Cloudflare's free plan. (Everything from "Deployment Instructions" onward below describes an
earlier, pre-Polylith iteration of this project — Express + PostgreSQL + Vite — and no longer
reflects how the app is built, run, or deployed. It's left in place rather than deleted as part
of this change; ask if you'd like it cleaned up separately.)

### Prerequisites

- Node.js 22 or newer + npm (the load test and the storage comparison test need `node:sqlite`)
- [Clojure CLI](https://clojure.org/guides/install_clojure) (`clj`)
- `projects/cloudflare/.dev.vars` must exist locally with at least `JWT_SECRET` set — it's
  gitignored on purpose; ask a teammate for a dev value or generate your own, it only needs to
  be consistent for your own local tokens.
- The account whose e-mail equals `SUPER_ADMIN_EMAIL` is the super admin. Nobody can sign up with
  that address, so register the account first and set the variable afterwards.

### One-time setup

```bash
cd projects/cloudflare && npm install
cd projects/frontend   && npm install
cd projects/backoffice && npm install
```

### Running everything locally

Three independent processes, each in its own terminal:

1. **Backend (Worker + D1 + Durable Objects)** — two steps, since `shadow-cljs` only compiles
   the bundle and `wrangler` is what actually serves it:
   ```bash
   cd projects/cloudflare && npm run dev        # shadow-cljs watch — recompiles on save
   ```
   ```bash
   cd projects/cloudflare && npx wrangler dev   # serves http://localhost:8787, local D1 + DOs
   ```
2. **Main app** (tenants/landlords):
   ```bash
   cd projects/frontend && npm run dev          # http://localhost:8081
   ```
3. **Backoffice** — the internal FIRE process console (visualizes/debugs `process-graph`
   evaluations; see `components/business-ui`):
   ```bash
   cd projects/backoffice && npm run dev        # http://localhost:8082
   ```
   Backoffice talks to the exact same backend and D1 database as the main app over the same
   `/api/command` endpoint — it has no database or backend of its own. It's gated behind the
   `fire-architecture` feature flag, which is **off by default and granted per individual
   user**, so your account needs an explicit grant before anything in it will work. A
   superadmin grants it by calling the `:admin-set-user-feature` command, e.g.:
   ```bash
   curl -s http://localhost:8787/api/command \
     -H "Authorization: Bearer <superadmin JWT>" \
     -H "Content-Type: text/edn" \
     -d '{:command :admin-set-user-feature :data {:user-id "<your user-id>" :feature-key "fire-architecture" :enabled true}}'
   ```
   There is no admin-UI screen for this yet — it's command-only.

### Running tests

```bash
cd projects/cloudflare && npm test
```

This compiles and runs every unit/integration/fugato test across every component and base that
project depends on (see `TESTING.md`). `cd projects/frontend && npm test` covers the pure functions
in `ui/lib`. The screens themselves have no automated tests — verify those by hand in the browser.

### Polylith workspace commands

`CLAUDE.md` documents `clj -M:poly info` / `clj -M:poly check` for workspace-wide status and
architecture validation. As of this writing there's no top-level `workspace.edn` in this repo
for those commands to run against, so they aren't actually runnable yet as written — flagging
this rather than silently working around it, since setting one up is a real decision (which
components/bases/projects it should track) and out of scope for this change.

## Deployment Instructions

This application is configured to deploy to Cloudflare Workers with D1 SQL database for production environments. Development environments will continue to use PostgreSQL for local development.

### GitHub Actions Deployment

The application is set up to deploy automatically to Cloudflare Workers whenever code is pushed to the main branch. The GitHub Actions workflow will:

1. Create a D1 database if it doesn't exist
2. Get the D1 database ID and update the wrangler.toml file
3. Build the application
4. Deploy to Cloudflare Workers

### Required Secrets

To enable GitHub Actions deployment, you need to set the following repository secrets:

- `CLOUDFLARE_API_TOKEN`: Your Cloudflare API token with Workers and D1 permissions
- `STRIPE_SECRET_KEY`: Your Stripe secret key
- `VITE_STRIPE_PUBLIC_KEY`: Your Stripe publishable key
- `GOOGLE_GEMINI_API_KEY`: Your Google Gemini API key

You can set these in your GitHub repository by going to Settings > Secrets and variables > Actions > New repository secret.

### Manual Deployment

If you need to deploy manually:

1. Install Wrangler CLI:
   ```
   npm install -g wrangler
   ```

2. Login to Cloudflare:
   ```
   wrangler login
   ```

3. Create a D1 database (if it doesn't exist):
   ```
   wrangler d1 create landlord_db
   ```

4. Update the database_id in wrangler.toml with the ID from your D1 database

5. Build the application:
   ```
   npm run build
   ```

6. Deploy to Cloudflare Workers:
   ```
   wrangler deploy --env production
   ```

## Development

For local development, the application will continue to use PostgreSQL as the database:

1. Start the development server:
   ```
   npm run dev
   ```

The application uses the environment variable `NODE_ENV` to determine which database connection to use:
- Development environment: Uses PostgreSQL connection from `DATABASE_URL`
- Production environment: Uses Cloudflare D1

## Database Structure

This application uses a dual schema approach to support both PostgreSQL in development and Cloudflare D1 (SQLite) in production:

### Schema Files

- `shared/schema.ts` - PostgreSQL schema definition used for local development
- `shared/schema-d1.ts` - SQLite-compatible schema used for Cloudflare D1 deployment

### Database Connection Logic

The application automatically switches between PostgreSQL and D1 based on the environment:

- In local development: Uses the PostgreSQL connection from `DATABASE_URL`
- In Cloudflare Workers: Uses D1 binding from wrangler.toml

The database connection is managed by:

- `server/db.ts` - PostgreSQL connection for development
- `server/db-cf.ts` - D1 connection for Cloudflare Workers
- `server/storage-init.ts` - Environment detection and connection management

## Troubleshooting

### D1 Migration Issues

If you encounter issues with D1 migrations during deployment:

1. Make sure migrations are in the correct directory:
   ```
   ./migrations/d1/001_initial_schema.sql
   ```

2. Always use the `--directory` parameter with wrangler D1 commands:
   ```
   wrangler d1 migrations apply landlord-db --directory=./migrations/d1
   ```

3. Check migration formats:
   - SQL syntax should be SQLite compatible (not PostgreSQL)
   - Tables should use `INTEGER PRIMARY KEY AUTOINCREMENT` instead of `serial PRIMARY KEY`
   - Boolean values should be `0` and `1` instead of `false` and `true`
   - `now()` should be replaced with `CURRENT_TIMESTAMP`

4. Verify your database exists and is properly linked in wrangler.toml
   ```
   wrangler d1 list
   ```

5. If you need to regenerate migrations:
   ```
   ./generate-d1-migrations.sh
   ```

6. To test D1 migrations locally without applying them:
   ```
   ./test-d1-migrations.sh
   ```
   This will:
   - Generate the migrations
   - Verify the directory structure
   - Show the command format that would be used

### SQLite vs. PostgreSQL Differences

When developing features that will be deployed to Cloudflare D1, be aware of these differences:

1. **Data Types:**
   - PostgreSQL has more data types than SQLite
   - SQLite has dynamic typing with fewer native types (TEXT, INTEGER, REAL, BLOB, NULL)
   - Boolean values in SQLite are stored as 0 and 1

2. **JSON Handling:**
   - PostgreSQL has native JSON types (jsonb)
   - SQLite stores JSON as TEXT and lacks native JSON functions
   - Our application handles JSON serialization/deserialization in application code

3. **Date/Time Handling:**
   - PostgreSQL has dedicated timestamp types with timezone support
   - SQLite stores dates as TEXT, ISO strings, or Unix timestamps
   - We use ISO string format in SQLite for consistency

4. **Enums:**
   - PostgreSQL supports custom enum types
   - SQLite uses TEXT with application-enforced constraints
   - We define allowed values as constants (e.g., `PAYMENT_STATUS`) for validation

5. **Migrations:**
   - Always test migrations locally with the D1 migration tool
   - Use `generate-d1-migrations.sh` to ensure SQLite compatibility

## Utility Scripts

The project includes several utility scripts to help with development and deployment:

1. **generate-d1-migrations.sh**
   - Generates SQLite-compatible migrations for Cloudflare D1
   - Creates the migration file in `migrations/d1/001_initial_schema.sql`
   - Uses the SQLite-specific schema from `shared/schema-d1.ts`

2. **test-d1-migrations.sh**
   - Tests the D1 migration process without applying changes
   - Verifies directory structure and command format

3. **deploy.sh**
   - Builds and deploys the application to Cloudflare Workers
   - Includes environment variable setup for Cloudflare Workers

4. **deploy-simple.sh**
   - Deploys a simplified version using `simplified-worker.ts`
   - Useful for testing basic functionality

5. **deploy-spa.sh**
   - Deploys just the SPA (Single Page Application) frontend
   - Uses `spa-worker.ts` which focuses on serving static assets