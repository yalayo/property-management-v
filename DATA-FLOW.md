# How data gets from D1 to the browser and back

Read this before you add a list, a command that saves something, or a query on D1.

Cloudflare bills **every row a D1 query looks at**, not the rows it returns or the number
of requests. The free plan allows per day:

| | Limit | 100 landlords today | Before December 2026 |
|---|---|---|---|
| Rows read | 5,000,000 | 320,000 (6%) | 27,700,000 (554%) |
| Rows written | 100,000 | 45,000 (45%) | 88,000 (88%) |
| Requests | 100,000 | 3,800 (4%) | 5,000 (5%) |

Measured with the [load test](projects/cloudflare/load-test/README.md): 685 entries per
landlord, 4 visits a day with 5 saves each. The goal is that 100 landlords fit the free plan.

Three things keep the reads low:

1. **An entity is one row.** Its current state is kept as JSON next to its facts.
2. **Saving reads no list again.** The answer to a save says what it changed, and the
   browser applies that to the lists it has.
3. **Checking for news returns only the news.** The browser sends the version of its
   lists and gets the entries that changed since.

## Reading

1. A screen dispatches `:app.core-ui.events/query`, as often as it likes.
2. The [query cache](projects/frontend/ui/lib/queryCache.ts) answers from memory or
   `localStorage`. What it doesn't have goes to the server in one `POST /api/query-batch`.
3. The server answers with the lists and a **version** for each: the last transaction, the
   kinds of entities that were read, and who was asking.
4. The cache sends the versions back after a page load, on returning to the tab (at most once a
   minute), and when a screen asks for a list that was last checked more than 5 minutes ago.
   `changes-since` finds what was written since, and each list is answered with

   | Answer | When |
   |---|---|
   | `{:not-modified true}` | nothing of these kinds was written |
   | `{:delta {:put {key [entities]} :removed [ids]}}` | up to 300 changes to a list from the [list table](#add-a-list) |
   | the whole result | everything else |

So other people's changes, and what a Durable Object writes after a save (FIRE effects), show
up at the next check, not immediately.

## Saving

1. A screen dispatches `:app.core-ui.events/command`.
2. While the command runs, the server
   [notes every write](components/controller/cljs/app/controller/changes.cljs).
3. The answer contains `:changes`: the fields set and removed per entity, and the ids of
   deleted ones.
4. [`list-patch`](components/core-ui/src/app/core_ui/list_patch.cljs) applies them to every
   list the cache has, and the screens get the new lists.

A result is loaded again after a save only if it is concerned and can't be patched, for example
because it isn't in the list table, or because the user may not see what was written.

## Storage

`props_facts` is the source: append-only, with the full history. `props_entities.state` holds the
current values of an entity as JSON, and `org_key` (`tenant/organization-id=<id>`) makes one
organization's list a single index range. `transact!` and `excise!` change facts and state in
one batch. The API is described in the [storage README](components/storage/README.md).

## Recipes

### Add a list

1. Add it to the table in [`lists.cljs`](components/controller/cljs/app/controller/lists.cljs).
   It needs no handler:

   ```clojure
   :get-all-keys [{:key :keys :kind "key"}]
   ```

   Its entities need the attributes `:key/...` and `:key/organization-id`.
2. Map the entity to the command in `entity->command` in
   [`handler.cljs`](bases/worker/src/app/worker/handler.cljs).
3. If team members may see it only in certain sections, add it to `command->sections` in
   [`features.cljs`](components/controller/cljs/app/controller/features.cljs). Without that,
   everyone in the organization can read it.
4. Add the list and a command that changes it to
   [`changes_test.cljs`](components/controller/test/app/controller/changes_test.cljs), which
   compares the patched lists with the server's after every save.

**The browser gets every attribute of the entities in this table**, also in `:changes`. A kind
with anything secret, such as `account`, needs its own handler that picks the fields.

### Add a query that calculates something

Write a handler in `controller/core.cljs`. It's cached too, but it's read again in full
whenever one of the kinds it reads has changed. If the browser already has the lists, calculate
there instead (`projects/frontend/ui/lib`).

### Add a command that saves something

- **Pass `:org-id` in the transaction metadata** when you write outside a normal command, for
  example in a Durable Object or a callback. Commands get it from `with-audit-meta`. A write
  without it counts as a change for *every* organization, so everyone's next check reads more.
- **Name:** commands starting with `get-`, `list-`, `admin-get-` or `admin-list-` count as reads.
  Everything else counts as a write.
- **`admin-*` commands** by a superadmin write into other organizations, so they count for every
  organization too. Their answer has no `:changes`, and the superadmin's browser checks its lists.
- **Don't dispatch a query to reload** what the command returned. The lists are up to date by then.
- A request of your own that writes, not through `/api/command`, needs `:write? true` in
  `api-request`.

### Query D1

- Use `:entities-where` or `:entities-by-type`. Finding ids first and pulling them afterwards
  costs a second query.
- Name the organization or an id in `:entities-where`. A value such as a year alone is looked
  up across all organizations.
- **Never write to `props_facts` directly**, not in a migration either, without rebuilding the
  state afterwards ([`refresh-entity-state.sql`](projects/cloudflare/scripts/refresh-entity-state.sql)
  covers the last 1,000 transactions, `0007_entity_state.sql` shows the statement for all).
- An index also costs rows written. `0007` removed one that no query used.

### Change the shape of a result

Raise `result-format` in
[`revalidation.cljs`](components/controller/cljs/app/controller/revalidation.cljs). Otherwise
browsers keep the old shape until the data itself changes.

If the *protocol* changes, let the browser announce that it understands the new answer, as
`:deltas? true` does. Pages opened before a deployment keep running the old code.

## Checking your change

```bash
cd projects/cloudflare
npm test
USERS=8 npm run load-test    # a quick look at the rows per action
npm run load-test            # 100 users, about 10 minutes
```

The load test fails if a limit is exceeded or if a list shown to a user differs from the
server's. `VERBOSE=1` also shows the most expensive query of each action. It uses a throwaway
database, not your local one. It and `app.storage.backends-test` need Node 22; the deploy workflow
runs Node 20, so **the storage comparison is skipped there. Run it locally.**

## Deploying

Both workflows are started by hand. Start **Deploy Backend** and **Deploy Frontend** together.
The backend workflow applies the migrations, deploys the Worker and then runs
`refresh-entity-state.sql`, because the old Worker still saves facts without the state until it
is replaced.

The first deployment with `0007` reads all facts a few times. If the day's limit is already used
up, wait until 00:00 UTC, when it starts again.

## When something looks wrong

| What you see | Likely cause |
|---|---|
| A list is loaded again after every save | It isn't in the table in `lists.cljs`, or the command's answer has no `:changes` |
| Checks read a lot although the organization saved nothing | A write without `:org-id` in its metadata |
| Someone else's change doesn't show | It arrives at the next check, see [Reading](#reading) |
| Browsers show fields in the old shape | `result-format` wasn't raised |
| An entity differs from its facts | Something wrote to `props_facts` directly; rebuild the state, see [Query D1](#query-d1) |
| The daily limit is reached again | Run the load test with `VERBOSE=1`, and ask production for its most expensive queries (below) |

```bash
cd projects/cloudflare
npx wrangler d1 insights <database name> --cwd ../../.. --sort-by=reads --sort-type=sum --limit=10
```

The name is the one in the Cloudflare dashboard. `--cwd` keeps Wrangler away from our `wrangler.toml` files,
which only have a placeholder for the production database's id.
