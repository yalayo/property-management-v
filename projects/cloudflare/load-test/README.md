# Load test

Plays one day of 100 landlords against the real Worker and counts what Cloudflare
would bill, compared to the free plan's daily limits (5 million D1 rows read,
100,000 rows written, 100,000 requests).

```bash
cd projects/cloudflare
npm run load-test                      # about 10 minutes, most of it creating the data
USERS=5 npm run load-test              # a quick check
USERS=100 SAVES=10 VERBOSE=1 npm run load-test
```

It needs Node 22 and exits with 1 if a limit is exceeded or if a list shown to a
user differs from what the server has.

| Setting | Default | |
|---|---|---|
| `USERS` | 100 | landlords, each with their own organization |
| `APARTMENTS` | 8 | per landlord |
| `YEARS` | 2 | of payments and costs already entered |
| `VISITS` | 4 | times a day the app is opened |
| `SAVES` | 5 | per visit |
| `VERBOSE` | | also shows the most expensive query of each action |

## What is real and what is not

- **Real:** the Worker's code, the migrations (the data is entered in the layout from
  before `0007`, so that migration runs too), the client's cache
  (`projects/frontend/ui/lib/queryCache.ts` with `app.core-ui.list-patch`), and the
  row counts, which come from D1's own implementation in Miniflare.
- **Simulated:** the clock (a day passes in minutes) and the users.
- The database is a throwaway one that Miniflare creates in the system's temporary
  folder and that is gone afterwards. The local development database is not touched.
- Response times are those of this computer under full load, not Cloudflare's.
