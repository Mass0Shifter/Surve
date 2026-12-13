# CONTINUE HERE — SealedPlan (repo Surve, formerly NSurvey) progress report & resume point

> Companion docs: `ACTIVITY_LOG.md` (what was done, by date) and `docs/UX_REVIEW_AND_BRANDING.md` (UI/UX review, naming and brand options).

_Last updated: 10 Dec 2026, sessions 4 (MCP server) and 5 (landing page) (Claude). Read this first, then pick up at **§4 Next steps**._

## 1. Where things stand

| Area | Status |
| --- | --- |
| Code review and production hardening | ✅ Done. Branch `production-hardening`, PR #1 → `master` (not merged yet) |
| Vercel hosting | ✅ Project `surve` in team **Glaze Workings** (`prj_oZqu6r2dH4dX69uHHkiL4RUCtJNG`). Live at https://surve-eta.vercel.app, deployed from `production-hardening` |
| Supabase project | ✅ Created: **nsurvey**, ref `emzxnkvolpbrkumgdyib`, region eu-west-2 (London), org "Nacham Tech Org". URL `https://emzxnkvolpbrkumgdyib.supabase.co` |
| Database schema | ✅ Applied 10 Dec 2026 through the dashboard SQL editor (the project had auto-paused on the free tier and was resumed). 4 tables, RLS on. Note: the Supabase **connector** in Claude is signed in to the Skyframe XR account and can't see this project, so use Claude in Chrome on the dashboard, or reconnect the connector with the Nacham Tech account |
| Vercel env vars set | ✅ `VITE_SUPABASE_URL`, `SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (publishable key), `APP_URL`, `LICENSE_PRIVATE_KEY` (sensitive), `VITE_LICENSE_PUBLIC_KEY` |
| Vercel env vars still missing | ❌ `SUPABASE_SERVICE_ROLE_KEY`, ❌ `PAYSTACK_SECRET_KEY`. The user adds both in the Vercel dashboard. They are secrets, so never ask for them in chat |
| Paystack webhook | ❌ Not configured yet (see §4.4) |

Check server config at any time: `GET https://surve-eta.vercel.app/api/health` → `{"configured":{"supabase":…,"paystack":…,"license":…}}`.
At the end of session 1 it returned `supabase:false, paystack:false, license:true`.

## 2. What the original app had wrong (found in review)

- **Auth was fake.** `loginUser` never checked the password, so any password worked for any registered email. Users lived in `localStorage`.
- **Billing was fake.** A checkout form collected card number, expiry and CVV in the browser, then marked the payment `SUCCESS` and granted Professional without charging.
- **Offline licences could be forged.** The "secret" (`NSURVEY_SECRET_2026`) and a 32-bit hash sat in the client bundle.
- **Demo data that could mislead.** There were "Quick Demo Login" buttons for fictitious surveyors with a fake SURCON seal and registration number. Hard-coded defaults could print a real-looking firm name, allottee and R-of-O number on Title Deed Plans.
- **Organizations were localStorage-only.** "Inviting" a member just created a fake local user id.
- Other issues: a 1.44 MB single JS bundle, the Google tile URL (not permitted by Google's ToS), KML export without XML escaping, a critical DOMPurify CVE and high Vite CVEs, and no deployment config or security headers.

## 3. What was built (commit `893ab5b` + follow-ups on `production-hardening`)

**Backend**
- `supabase/migrations/0001_init.sql` creates the tables `profiles`, `organizations`, `organization_members` and `payment_transactions`, all with RLS:
  - A trigger stops users from changing their own billing fields; only `service_role` can.
  - All org writes go through `security definer` RPCs (`create_organization`, `invite_org_member`, `remove_org_member`, `update_org_member_role`, `update_organization`, `claim_org_invites`, `org_seat_limit_for_member`).
  - The `handle_new_user` trigger creates the profile on signup and claims pending invites.
- `api/` holds the Vercel Node functions. Shared helpers are in `api/_lib/`.
  - `paystack/initialize` (prices the plan on the server), `paystack/verify`, `paystack/webhook` (HMAC-SHA512)
  - `license/issue` (Ed25519 signing)
  - `health`
- `shared/pricing.ts` is the single source of plan prices, used by both the app and the API.

**Frontend**
- `src/lib/supabase.ts` holds the client, `apiFetch` (sends the bearer token) and `friendlyError`.
- `src/engine/auth/authEngine.ts` was rewritten on Supabase Auth with the same exported API, plus `initAuth`, `refreshCurrentUser`, `setNewPassword` and `onPasswordRecovery`.
- `src/engine/organization/orgEngine.ts` reads from an in-memory cache filled by `refreshOrganizations` and writes through the RPCs.
- `src/engine/subscription/subscriptionEngine.ts` provides `startCheckout` (redirects to Paystack), `confirmCheckout` (on return via `?payment_ref=`), `fetchTransactionHistory`, and `requestOfflineLicense` / `activateOfflineLicense` / `loadOfflineLicense` (verified with `@noble/ed25519`).
- In `featureGating.ts`, `effectiveTier()` combines the server plan with a valid offline licence.
- AuthModal: demo logins removed, email-confirmation flow, a "recovery" tab for setting a new password.
- SubscriptionStudioModal: the card form is gone. It now has a Paystack redirect checkout, a real history and the signed-licence UI.
- `src/lib/lazyModal.tsx`: all 23 dialogs/studios are code-split, and a stale chunk after a redeploy triggers an auto-reload.
- `vercel.json`: CSP, HSTS, security headers, SPA rewrite, immutable asset cache, functions pinned to region `lhr1`.

**Offline licence keys:** the public key is `bQg5lo-3FKShMEsvNV2qa9kJ2XP_YtJsaHfMluPdQsM`. It is hard-coded as the default in `subscriptionEngine.ts` and also set as an env var. The private key is set only in Vercel (`LICENSE_PRIVATE_KEY`). To rotate, generate a new pair (command in README), update both, and redeploy. Old licences then stop verifying.

## 4. Next steps (do these in order)

1. ~~**Apply the schema.**~~ Done 10 Dec 2026. Free-tier projects pause after about a week of no use; resume from the dashboard if it happens again. Run `supabase/migrations/0001_init.sql` on project `emzxnkvolpbrkumgdyib`, either with the Supabase MCP tool `apply_migration` (name `init_nsurvey`; the user must approve the prompt) or by pasting it into the SQL editor. Then run `get_advisors` (security) and fix anything it flags.
2. **The user adds the secrets in Vercel** (Project `surve` → Settings → Environment Variables, Production + Preview):
   - `SUPABASE_SERVICE_ROLE_KEY`: Supabase → Project Settings → API Keys → **secret** key (`sb_secret_…`) or the legacy `service_role` JWT
   - `PAYSTACK_SECRET_KEY`: `sk_test_…` first, `sk_live_…` when going live
3. **Supabase Auth settings** (Dashboard → Authentication → URL Configuration): Site URL `https://surve-eta.vercel.app` (or the custom domain), and add it under Redirect URLs. Consider custom SMTP so confirmation and reset emails don't hit the free-tier rate limit.
4. **Paystack webhook:** Dashboard → Settings → API Keys & Webhooks → `https://surve-eta.vercel.app/api/paystack/webhook`.
5. **Redeploy** (VITE_ vars are baked in at build time), then check `/api/health` shows all `true`.
6. **End-to-end test on the live site**: sign up → confirm email → sign in → edit profile → Plans → pay with a Paystack **test** card → return → plan active → create an org → invite a second email → sign in as that user → appears as member → Offline licence: get one → paste on another browser → tools unlocked → password reset email flow.
7. **UX backlog** (from the review doc): group/rename studios, first-run panel, free users can compute and only export is locked, map label presets, min 11 px text, aria labels, Beacons/Plots terminology.
8. **Merge PR #1** into `master`. Vercel's production branch is `master`, so pushes there deploy production. Optionally add a custom domain (e.g. `nsurvey.nachamtns.com`).

## 3b. Session 2 (10 Dec 2026): mobile, PWA, UX review

- Phone layout (<768 px): full-screen map, bottom tab bar (Map/Points/Plots/Layers/Tools), panels as a bottom sheet, hamburger menu drawer. Tablet (≤1100 px): compact header/toolbar, inspector collapsed. See `src/App.tsx` (`isPhone`, `mobilePanel`), `src/lib/useMediaQuery.ts`, and the responsive block at the end of `src/index.css`.
- Canvas touch gestures in `src/components/cad/CadCanvas.tsx` (pinch, pan, tap with a 22 px hit radius; `userMovedRef` stops auto re-fit after the user moves the map).
- PWA: `public/manifest.webmanifest`, `public/icons/*`, service worker generated at build time by `build/swPlugin.ts` (precaches every built file; network-first for pages, cache-first for assets; never caches `/api`). Registered in `src/main.tsx` for production builds only.
- Removed the stale "Sandbox mode" text from the upgrade prompt; the header "Pro" badge shows only for paid users; focus-visible and reduced-motion CSS added.
- UI/UX review + naming/branding options doc: https://claude.ai/artifact/K5mJcJWkK3FcF23RvGCtoB.
- The Vercel team now shows as "Nacham Hostings" (same project id).

## 3c. Session 3 (10 Dec 2026): name check and rebrand to SealedPlan

- BeaconPlan screened as risky; user chose **SealedPlan** after a second round. Tagline "From field book to sealed plan." Plans shown as **Free / Pro / Firm** (`TIER_LABEL` in `shared/pricing.ts`; tier codes unchanged).
- Logo A (beacon pillar, crosshair on the top face): `public/icons/icon.svg`, `maskable.svg`, PNGs, `app-icon.svg`, and `src-tauri/icons/*` (regenerated with `npx tauri icon`). Header and desktop title bar use the icon.
- Brand tokens (`--brand-*`, `--font-wordmark: Inter Tight`) at the top of `src/index.css`.
- Deliberately unchanged: `nsurvey_*` storage keys, IndexedDB name, bundle/pack format ids, `.nsurv`/`.nsurvpack`, `NSURV-LIC2-` licence prefix, Tauri identifier `com.nsurvey.geomatics`.
- Still to do by hand: CAC business-name search and IPO Nigeria trademark search for "SealedPlan" (both blocked for automated checks). Consider registering sealedplan.com / .ng / .com.ng and the social handles.
- LS SOL (staff Flutter app, github.com/mendyx2/Land-Survey-Solutions) absorbed as the **Field Calculator** (`src/components/fieldcalc/`, engines in `src/engine/fieldcalc/fieldCalc.ts` and `src/engine/landUnits.ts`). Opened from Tools, the toolbar "Calc" button and the phone Tools grid; not gated. Plot size setting lives in the Units tab (localStorage `nsurvey_plot_size_sqm`). History is per device (`nsurvey_fieldcalc_history_v1`). Tests: `npm test` (Vitest). Plan doc: https://claude.ai/artifact/MwUjFGewU4P8aZrHhe3rMM.

## 3d. Session 4 (10 Dec 2026): MCP server for AI agents and cloud projects

- Endpoint `https://surve-eta.vercel.app/api/mcp`; full notes, tool list and setup in **`docs/MCP.md`**. Branch `claude/project-thread-pocqf9` → PR into `production-hardening`.
- **Done 10 Dec 2026 (dashboard, via Chrome, with the user's OK):** OAuth Server enabled (authorization path `/oauth/consent`, dynamic client registration on), Site URL set to `https://surve-eta.vercel.app`, and `0002_cloud_projects.sql` applied (table `projects`, RLS on, 4 policies). Agents can sign in once PR #2 is deployed to production.
- Cloud sync: IndexedDB is still the working copy; projects the user owns are mirrored to `public.projects` when signed in. Conflicts keep both copies. Guest/sample projects never upload.
- Engine files used by the API must keep `.js` import specifiers (`npx tsc -p api/tsconfig.json` fails if one is missing).
- The consent page shows whenever `?authorization_id=` is in the URL, so it works at `/oauth/consent` or under `/app/` after the landing-page move; the rewrite for `/oauth/consent` must reach the app's HTML.

## 3e. Session 5 (10 Dec 2026): landing page, blog, SEO/AEO/GEO, analytics

- **URLs changed.** `/` is now the public landing page (static HTML). The workspace moved to **`/app/`** (`app/index.html`). Vite builds both (`vite.config.ts` `rollupOptions.input`). `vercel.json` rewrites `/app/*` and `/oauth/consent` to `app/index.html`; there's no catch-all SPA rewrite any more, so unknown paths get `404.html`.
- Follow-ups for the move: auth emails redirect to `/app/` (`authEngine.ts`), Paystack returns to `/app/?payment_ref=` (`api/paystack/initialize.ts`), manifest `start_url` is `/app/` (`id` stays `/` so installs keep their identity), service worker caches `/app/` as the shell, Tauri window `url` and Electron load `app/index.html`. Old links to `/` with `#access_token`, `?code=`, `?payment_ref=` and launches of an already-installed PWA are forwarded to `/app/` by `public/site/site.js`.
- **Supabase Auth → URL Configuration:** add `https://surve-eta.vercel.app/app/` (and the custom domain's `/app/`) to Redirect URLs. Until then Supabase falls back to the Site URL and site.js forwards the tokens, so nothing breaks.
- **Site generator:** `build/sitePlugin.ts` + `build/site/*` fill the `<!--@…-->` placeholders in `index.html` / `404.html` and emit `/blog/*`, `sitemap.xml`, `robots.txt` (AI crawlers explicitly allowed, `/app/` and `/api/` disallowed), `llms.txt` and `blog/rss.xml`. JSON-LD: Organization, WebSite, SoftwareApplication with NGN offers, FAQPage, BlogPosting, BreadcrumbList. Canonical/OG base URL = `VITE_SITE_URL` (default `https://surve-eta.vercel.app`).
- **Blog:** 7 posts in `content/blog/` (traverse misclosure, back-computation, Minna↔WGS84, plots/acres, Title Deed Plan checklist, subdivision, offline + legacy data). Worked examples were computed, not invented.
- **Images:** product screenshots in `public/landing/*.webp` (captured from the real app with the sample layout), `public/og.png` (1200×630). Photos are hotlinked from Unsplash (Unsplash License), credited on `/credits/` (linked from the footer; the user asked for no credits on the home page); the sandbox couldn't load images.unsplash.com, so **the three photos were chosen by their Unsplash descriptions and have not been looked at**: check them on the preview.
- **Analytics:** Vercel Web Analytics and Speed Insights (`/_vercel/*` scripts on the static pages; `@vercel/analytics` + `@vercel/speed-insights` in `src/lib/analytics.ts` for the app, skipped on localhost/desktop). Both must be **enabled in the Vercel project** (Analytics tab, Speed Insights tab) or the scripts 404. No cookies, so no consent banner needed for these.
- Not done (needs the user): Google Search Console and Bing Webmaster Tools verification + sitemap submission; GA4 or another third-party analytics (needs an ID and a CSP change).
- App bugs seen while taking screenshots: the Traverse studio's angle inputs are too narrow to show 3 digits, and its "Load Benchmark Loop" sample gives an angular misclosure of −360020″ and 1:59 (sample data or angle-sum bug). The TDP sample header says "FCT Abuja" and "Oyo State" together.

## 3f. Session 6 (13 Dec 2026): site features, sharing, Compare Studio

- Done and live (13 Dec): PRs #4 (site features), #5 (sharing), #6 (Compare Studio) merged into `production-hardening` and redeployed to production. Migration `0003_sharing.sql` applied with the person's OK. Both Nnewi cloud projects grouped (4 buildings each), general access "view", and the "Ma Dad" compare link created.
- **Bug found after 0003**: creating any project failed ("new row violates row-level security policy for table projects") because the select policy looked the row up by id, which INSERT/upsert ... RETURNING can't see yet. Fix: `0004_projects_read_policy_fix.sql` (checks owner/org columns first). Apply only after the person approves, then run `supabase/tests/create_projects.sql` in the SQL editor and test create via MCP `create_project` and app cloud sync (personal and firm). Don't re-run 0003 after 0004 (it would put the old policy back).
- Test locally with PGlite: apply 0001 to 0004, then `supabase/tests/sharing.sql` and `supabase/tests/create_projects.sql`.
- Open questions for the person: sharing on all plans or Pro/Firm; view links show coordinates by default; email provider for request notifications (in-app only for now); collaborator limits per plan. Optional tidy-up: `access_rank` search_path, anon execute on `can_edit_project`.

## 5. Known gaps / future work

- Cloud projects (migration 0002 + `cloudSync.ts`) are built but need the migration applied. Sync is last-writer-per-project with conflict copies, not real-time; seals/signatures still live in profile data URLs.
- Seals, signatures and firm logos are stored as data URLs in Postgres text columns (≤512 KB enforced in the UI). Moving them to Supabase Storage would be better.
- No auto-renew: plans are one-off payments for 30 or 365 days. Paystack Subscriptions/Plans could add recurring billing, and expiry reminder emails aren't built yet.
- Prices are NGN only. The USD figures in `shared/pricing.ts` are informational.
- Feature gating runs client-side, as in any SPA. Server-enforced items are billing, orgs/seats and licence issuing.
- Vitest is set up (`npm test`) but only covers the Field Calculator engines. Extend it to `engine/*` (COGO, traverse, datum maths).
- `npm audit` shows one low dev-only `esbuild` advisory (Windows dev server).
- Tauri/Electron desktop builds need the same `VITE_*` vars at build time. Not tested this session.

## 6. Handy commands

```bash
npm ci && npm run dev                # local (needs .env.local, see .env.example)
npx tsc --noEmit                     # type-check app
npx tsc -p api/tsconfig.json         # type-check serverless functions
npm run build                        # production build
```
