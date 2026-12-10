# Surve / NSurvey — notes for Claude sessions

**Start every session by reading `CONTINUE_HERE.md`** (progress report: current status, next steps, known gaps), then `ACTIVITY_LOG.md` (what was done, by date) and `docs/UX_REVIEW_AND_BRANDING.md` (UX review, naming and brand direction). Before ending a session, add an `ACTIVITY_LOG.md` entry and update `CONTINUE_HERE.md`.

- Stack: React 18 + Vite + TS (`src/`), Vercel Node functions (`api/`), Supabase (Auth + Postgres, schema in `supabase/migrations/`), Paystack billing.
- Shared prices: `shared/pricing.ts`. Never trust a price or a plan sent from the client.
- Billing fields on `profiles` can only be changed by `service_role`. Keep it that way.
- Never put secrets in the repo. Server secrets live only in Vercel env vars (see `.env.example`).
- Verify before pushing: `npx tsc --noEmit && npx tsc -p api/tsconfig.json && npm run build`.
- Vercel: team "Glaze Workings", project `surve`. Supabase project ref `emzxnkvolpbrkumgdyib`.
- The product name is being decided (BeaconPlan recommended). Don't rename anything until the user confirms the name.
- Supabase dashboard work: the Claude Supabase connector may be signed in to a different account (Skyframe XR). Use Claude in Chrome on supabase.com/dashboard (Nacham Tech Org) instead.
