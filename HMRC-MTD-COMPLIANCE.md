# HMRC Making Tax Digital (Income Tax) — compliance status and recognition checklist

This document describes how this application integrates with HMRC's Making Tax
Digital for Income Tax (MTD IT) APIs, what is implemented today, and what is
still required — both in this codebase and as a business/process step outside
it — before HMRC will recognise this software and before it can submit to
HMRC's **production** environment. It is written to be handed to whoever runs
this application through HMRC's software-recognition process.

**Status at a glance: sandbox groundwork only.** Everything described here has
been built and tested against HMRC's test/sandbox environment. Nothing in this
codebase has been submitted to HMRC for recognition, and no production
credentials exist. Treat every "done" item below as "done for sandbox" unless
stated otherwise.

## 1. What this software does

A property-management SaaS (Cloudflare Worker backend, React/ClojureScript
frontend) lets UK landlords track rental income and allowable expenses per
property, and submit MTD IT quarterly updates and the end-of-year final
declaration on their behalf, using data they've already entered for normal
day-to-day property management (rent collection, property costs) rather than
requiring separate re-entry. German-market customers of the same application
never see any of this — Making Tax Digital functionality is gated to
organisations that chose "UK" as their market at signup.

## 2. Where the implementation lives

| Concern | File |
|---|---|
| OAuth2 authorisation, token exchange/refresh, Fraud Prevention Header assembly, API client calls | `bases/worker/src/app/worker/hmrc.cljs` |
| HTTP routes (`/hmrc/connect`, `/callback`, `/disconnect`, `/submit-quarterly`, `/submit-final`, `/obligations/refresh`) | `bases/worker/src/app/worker/routes.cljs`, `handler.cljs` |
| UK rental income/expense entities, period-summary aggregation (`handle-get-uk-period-summary!`) | `components/controller/cljs/app/controller/core.cljs` |
| UK-specific expense-type catalog (HMRC property-expense categories) | `projects/cloudflare/migrations/0003_props_seed_uk_expense_types.sql` |
| Market gating (UK-only feature, hidden from DE orgs) | `components/controller/cljs/app/controller/features.cljs` (`feature->markets`, `"section-mtd"`) |
| User-facing dashboard | `projects/frontend/ui/components/tax-uk/MtdDashboard.tsx` |

## 3. Data flow (what gets sent to HMRC, and when)

1. An organisation chooses "UK" at signup, gating the MTD feature on.
2. The organisation connects their HMRC account via OAuth2 (`/hmrc/connect`
   redirects to HMRC's authorisation page; `/hmrc/callback` exchanges the
   returned code for an access/refresh token pair, persisted server-side).
3. For each reporting period (quarter), the app computes a summary by
   aggregating:
   - **Income**: rent payments already recorded against the organisation's
     tenants, matched to the period by calendar month.
   - **Expenses**: property costs already recorded against UK-tagged expense
     types (mapped to HMRC's property-expense categories), prorated across
     the period since costs are currently entered as annual totals rather
     than dated line items — this proration is an estimate, visibly labelled
     as such in the UI, not represented to HMRC as exact.
   - Both income and expenses also accept manual top-up entries for anything
     not already captured (e.g. a one-off premium, an expense not tied to a
     tracked property cost), scoped to the same period.
4. The landlord reviews the computed totals in `MtdDashboard.tsx` before
   submitting.
5. On submission, the worker (`hmrc.cljs`) attaches Fraud Prevention Headers
   (see §4), calls HMRC's Period Summary / Final Declaration endpoint, and
   records the outcome (success or failure, with HMRC's correlation ID if
   given) as a `uk-mtd-submission` entity — an audit trail of what was sent
   and when, independent of HMRC's own records.
6. Access tokens are refreshed automatically when near expiry
   (`ensure-fresh-token+`) and are never sent to the frontend — only a
   connected/disconnected status is exposed to the UI.

## 4. Fraud Prevention Headers — current status (important gap)

HMRC's own guidance states that compliant Fraud Prevention Header information
is a **legal requirement** for every call to an MTD Income Tax API, that HMRC
must see evidence the headers are present, and must be satisfied with their
accuracy before software is recognised. Third-party integration guides put
the full header set at roughly 16–19 distinct `Gov-Client-*` / `Gov-Vendor-*`
headers, varying by how the software connects (web app via server, direct
device, batch processing, etc.).

**What's implemented today** (`fraud-prevention-headers` in `hmrc.cljs`):
`Gov-Vendor-Version`, `Gov-Vendor-Product-Name`, `Gov-Client-Connection-Method`
(hardcoded `WEB_APP_VIA_SERVER`), `Gov-Client-Device-ID`, `Gov-Client-Timezone`,
`Gov-Client-Screens`, `Gov-Client-User-IDs` (the last three sourced from a
small browser-side collector in `MtdDashboard.tsx`).

**What's missing before this can be considered compliant:**
- The full current header set per HMRC's live specification (e.g.
  `Gov-Client-Public-IP`, `Gov-Client-Public-Port`, `Gov-Client-Browser-Plugins`,
  `Gov-Client-Browser-JS-User-Agent`, `Gov-Client-Multi-Factor`,
  `Gov-Vendor-License-IDs`, and others) — the exact required list must be
  pulled from HMRC's current Fraud Prevention Header specification at
  implementation time, not assumed from this document.
- Running every call against **HMRC's Test Fraud Prevention Headers API**
  and resolving every validation error it reports. Passing that test does
  not guarantee production acceptance, so budget time for iteration.
- Testing across a real variety of devices, browsers, and screen sizes per
  HMRC's own stated expectation, not just one development machine.
- A genuine, non-hardcoded `Gov-Client-Device-ID` (currently `nil`/unset) —
  this typically needs a persistent, per-device identifier generated and
  stored client-side.

**Do not submit to HMRC's recognition process until this section is
resolved** — it is very likely to be the first thing reviewed.

## 5. Security and token handling

- Access/refresh tokens are stored server-side only (`uk-hmrc-connection`
  entity), never returned to the frontend.
- The OAuth2 `state` parameter is a short-lived (10-minute) signed JWT
  carrying the organisation id, verified on callback — this prevents a
  forged callback from attaching tokens to the wrong organisation and avoids
  needing server-side session storage across the redirect.
- **Outstanding**: tokens are currently stored as plain values in the
  EAV store, not encrypted at rest. Before production, evaluate whether
  Cloudflare Workers' available encryption-at-rest guarantees are
  sufficient on their own or whether application-level encryption of the
  stored token values is warranted, consistent with whatever data-protection
  commitments the business makes to HMRC and to its own users.

## 6. Recognition process — outside this codebase

None of the following can be done by writing more code; they are account
and process steps the business must complete:

1. Register as a software vendor on HMRC's Developer Hub and create an
   application for the Income Tax MTD API.
2. Request production access for the Income Tax MTD API set (Business
   Details, Obligations, Property Business, Individual Calculations, etc.)
   — this typically includes a review of the application's intended use
   and compliance posture.
3. Resolve §4 (Fraud Prevention Headers) and provide HMRC whatever evidence
   their review process asks for.
4. Agree to HMRC's Terms of Use for third-party software (vendor
   responsibilities, data-handling obligations, ongoing compliance with
   header/spec updates).
5. Obtain production `client_id`/`client_secret` and a registered
   `redirect_uri`, set via `wrangler secret put HMRC_CLIENT_ID` /
   `HMRC_CLIENT_SECRET` / `HMRC_REDIRECT_URI`, plus `APP_URL` for the
   post-auth redirect target — none of these exist yet; `hmrc.cljs` only
   has sandbox-shaped endpoints wired up.
6. Switch `hmrc.cljs`'s `environment` value and API base URLs from sandbox
   (`test-api.service.hmrc.gov.uk` / `test-www.tax.service.gov.uk`) to
   production equivalents, re-verified against HMRC's current documentation
   at that time (these values are known to change between API versions).

## 7. Known approximations to disclose to HMRC / to the business

Being upfront about these in any recognition conversation is safer than
having HMRC discover them independently:

- **Expense proration**: property costs are annual totals, prorated evenly
  across each reporting period rather than dated to an exact day. This is a
  reasonable estimate for typical steady-state running costs, but is not
  exact, and the UI labels it as such.
- **One UK property business assumption**: figures are aggregated across
  the whole organisation (all its UK properties combined), matching HMRC's
  own model of treating an individual's UK property income as a single
  business for MTD purposes — this is intentional, not a limitation, but
  worth confirming against the specific taxpayer's situation (furnished
  holiday lettings are a separate business type under HMRC's rules and
  are not distinguished by this implementation).
