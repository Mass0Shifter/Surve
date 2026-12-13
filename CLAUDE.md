# SealedPlan (repo: Surve, formerly NSurvey) — notes for Claude sessions

**Start every session by reading `CONTINUE_HERE.md`** (progress report: current status, next steps, known gaps), then `ACTIVITY_LOG.md` (what was done, by date) and `docs/UX_REVIEW_AND_BRANDING.md` (UX review, naming and brand direction). Before ending a session, add an `ACTIVITY_LOG.md` entry and update `CONTINUE_HERE.md`.

- Stack: React 18 + Vite + TS (`src/`), Vercel Node functions (`api/`), Supabase (Auth + Postgres, schema in `supabase/migrations/`), Paystack billing.
- Shared prices: `shared/pricing.ts`. Never trust a price or a plan sent from the client.
- Billing fields on `profiles` can only be changed by `service_role`. Keep it that way.
- Never put secrets in the repo. Server secrets live only in Vercel env vars (see `.env.example`).
- Verify before pushing: `npx tsc --noEmit && npx tsc -p api/tsconfig.json && npm run build`.
- MCP server for AI agents: `api/mcp.ts`, docs in `docs/MCP.md`. Engine files it imports (`src/engine/...`) use `.js` import specifiers so they run under Node ESM on Vercel; keep that.
- Vercel: team "Glaze Workings", project `surve`. Supabase project ref `emzxnkvolpbrkumgdyib`.
- The product is **SealedPlan** (chosen 10 Dec 2026), tagline "From field book to sealed plan.", plans Free / Pro / Firm, logo option A (beacon pillar with crosshair, `public/icons/icon.svg`). Internal ids stay `nsurvey` (localStorage keys, IndexedDB name, `NSURVEY_PROJECT_BUNDLE`, `.nsurv`, licence prefix, Tauri identifier, tier codes COMMUNITY/PROFESSIONAL/ENTERPRISE) so existing data, licences and payments keep working. Don't rename those.
- Supabase dashboard work: the Claude Supabase connector may be signed in to a different account (Skyframe XR). Use Claude in Chrome on supabase.com/dashboard (Nacham Tech Org) instead.
