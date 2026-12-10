# Activity log

What was done on this repo, newest first. Add an entry at the end of every working session. Current status and next steps live in `CONTINUE_HERE.md` (the progress report).

| Date | Session | What was done | Commits / links |
| --- | --- | --- | --- |
| 2026-12-10 | Claude (project thread) | Name check: BeaconPlan risky (beaconplan.com in use by a US product); two rounds of alternatives screened (domains, WIPO, Play/App Store, X/Instagram/TikTok/LinkedIn). User chose **SealedPlan**, tagline "From field book to sealed plan." and logo A (beacon pillar). Rebrand: name in app, titles, manifest, Tauri config, README; plans shown as Free/Pro/Firm; brand colour and wordmark tokens; new favicon, PWA and desktop icons. Internal `nsurvey` ids kept for compatibility. CAC and IPO Nigeria checks could not be run (human check / expired certificate). | `7903f22`, `9122518`, this commit; name-check table in the project files (`branding/name-check-2026-12-10.md`) |
| 2026-12-10 | Claude (chat) | Resumed the paused Supabase project `nsurvey` and applied `supabase/migrations/0001_init.sql` through the dashboard SQL editor. Verified 4 tables (profiles, organizations, organization_members, payment_transactions), all with RLS on. | Supabase ref `emzxnkvolpbrkumgdyib` |
| 2026-12-10 | Claude (chat) | UI/UX review plus naming and branding options. BeaconPlan recommended; name not yet chosen. | `docs/UX_REVIEW_AND_BRANDING.md`, [live doc](https://claude.ai/artifact/K5mJcJWkK3FcF23RvGCtoB) |
| 2026-12-10 | Claude (chat) | Removed stale "Sandbox mode" upgrade copy; the Pro badge now shows only for paid users; added focus-visible and reduced-motion CSS. Deployed to production. | `670b31b` |
| 2026-12-10 | Claude (chat) | Mobile and tablet layouts, canvas touch gestures (pinch, pan, tap), full-screen dialogs on phones, installable PWA with offline cache. Deployed to production. | `76a199a` |
| 2026-11-18 | Claude (chat) | Added `CONTINUE_HERE.md` and `CLAUDE.md`; pinned functions to `lhr1`. Created the Vercel project `surve` and Supabase project `nsurvey`; set the public env vars and the licence keys. | `d1ccb15` |
| 2026-11-18 | Claude (chat) | Production hardening: Supabase Auth, server-verified Paystack billing, Ed25519 offline licences, RLS schema, code-splitting, security headers, removal of demo logins and fake seals, npm audit fixes. Opened PR #1. | `893ab5b`, [PR #1](https://github.com/Mass0Shifter/Surve/pull/1) |
