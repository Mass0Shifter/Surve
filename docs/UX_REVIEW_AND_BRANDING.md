# Surve — UI/UX review & naming options

10 Dec 2026 · Live copy (editable, with comments): https://claude.ai/artifact/K5mJcJWkK3FcF23RvGCtoB

## Summary

The app has a strong, professional CAD look and deep survey features, but it shows everything at once: 15+ "studios" with long jargon names, PRO locks on most of them, and a canvas whose labels pile on top of each other. The fix is less about new screens and more about grouping, naming and pacing what a surveyor sees.

Already fixed in this release (branch `production-hardening`, PR #1):

- Phone and tablet layouts, pinch-to-zoom and pan on the map, and install-to-home-screen with offline use.
- Header overlap on tablets, full-screen single-column dialogs on phones, larger touch targets.
- Visible keyboard focus and reduced-motion support.
- Stale "Sandbox mode / test credentials" text in the upgrade prompt, and a "PRO" badge shown to free users.

Top 5 priorities next:

1. Group the studios into 3 workflows (Field, Compute, Plans & Export) with plain names.
2. Add a first-run screen: New job, Import CSV, Open sample.
3. Let free users open and try studios; lock only export and print.
4. Stop map labels colliding (zoom thresholds and an annotation preset).
5. One set of terms (Beacons, Plots) and a minimum text size of 11 px.

## Strengths worth keeping

- **Looks like a serious tool.** The dark navy canvas, emerald accents and monospaced coordinates read as professional CAD, which suits surveyors.
- **Live feedback.** The easting/northing readout under the cursor, the scale badge and the autosave time all build trust.
- **Safety nets.** Undo/redo with a named history timeline, and project bundles (`.nsurv`) for backup.
- **Nigeria-specific depth.** Minna datum, grid belts, SURCON seal placement and Title Deed Plan sheets are rare in competing tools.
- **Sample project.** New users can see a finished layout straight away.

## Findings

Ten issues, highest impact first. Effort is rough: S = under a day, M = 1–3 days, L = a week or more.

| # | Area | What we saw | Recommended fix | Priority | Effort |
| --- | --- | --- | --- | --- | --- |
| 1 | Navigation | 15 studios in the Tools menu with names like "Spirit Leveling Studio (HPC & Rise/Fall)"; the toolbar repeats 5 of them under different names. | Group into Field (Traverse, Leveling, Tacheometry, Setting out, Resection), Compute (COGO, Datum, Subdivision, Road alignment, Vertical curves) and Plans & Export (Title Deed Plan, CAD, DXF, CSV). Use short names; keep the detail as a subtitle. | High | M |
| 2 | Onboarding | First launch drops users into a dense sample layout with no guidance. | A first-run panel: New job, Import field CSV, Open sample. A 3-step tip strip for the canvas (tap a beacon, pinch to zoom, open Points). | High | M |
| 3 | Upsell | 13 of 15 studios show a PRO lock before the user has done anything; opening one shows an upgrade wall. | Let free users open every studio and compute; lock only export, print and seal stamping. Show the lock at the moment of value. | High | M |
| 4 | Canvas labels | At normal zoom, bearings, distances, beacon IDs and coordinates overlap and become unreadable. | Hide coordinate tags below a zoom level, offset labels away from lines, and add presets: Clean / Survey / Full annotations. | High | M |
| 5 | Text size | The stylesheet uses 6–9 px text in 28 places and 10 px in 35; 18 visible labels on the main screen are under 11 px. | Minimum 11 px for labels, 12–13 px for body text on the dark background. | High | S |
| 6 | Accessibility | 60 icon-only buttons rely on hover tooltips (no screen-reader name), 102 clickable non-button elements, 6 unlabeled inputs. | Add `aria-label`s, turn clickable divs into buttons, label inputs. Focus outlines and reduced motion are already fixed. | Medium | M |
| 7 | Terminology | "Points", "Coordinates" and "Beacons" mean the same thing; so do "Plots", "Parcels" and "Cadastral Parcels". | Use Beacons and Plots everywhere, matching how Nigerian surveyors speak. | Medium | S |
| 8 | Header | Menu bar, project name, datum, save state and account compete for one row; it overlapped on tablets (fixed). | Move datum and save state to the status bar; keep the header for project and account. | Medium | S |
| 9 | Colour | Emerald marks primary buttons, active toggles, statuses and the logo, so nothing stands out. | Emerald only for the one primary action per view; neutral highlight for active toggles. | Low | S |
| 10 | Confirmation | Deleting a plot happens instantly with no prompt; deleting a beacon uses the browser's plain confirm() box (10 such boxes across the app). | Replace confirm() boxes with an in-app "Deleted — Undo" toast that uses the existing history. | Low | S |

## Mobile and tablet

The app now works on phones and tablets and installs like an app. Tested at 390 px (phone) and 820 px (tablet).

Built:

- **Phone:** the map fills the screen, with a bottom tab bar (Map, Points, Plots, Layers, Tools). Panels open as a sheet over the map. Tools is a grid of the field studios.
- **Menus:** a menu button turns File/Edit/View/Tools/Settings into a full-screen drawer.
- **Touch:** one-finger pan, two-finger pinch-zoom, and tap to select with a larger hit area. The map keeps your zoom when the phone's address bar hides.
- **Dialogs:** full screen, one column, with 16 px inputs so iPhones don't zoom in on focus.
- **Offline:** install to the home screen; the whole app, studios included, is cached after the first visit. Projects already save on the device.
- **Tablet:** compact header and toolbar; the inspector starts closed.

Still open:

- The Title Deed Plan and CAD studios are desktop-sized; phones show a "best on a tablet or laptop" note. A read-only phone preview would be enough.
- Coordinate tables scroll sideways on phones. A card view per beacon (ID, E, N, elevation) would read better.
- No phone GPS yet. "Add beacon at my location" is a natural next field feature.

## Naming

> **Decision (10 Dec 2026): SealedPlan.** BeaconPlan was screened and came out risky (beaconplan.com is a live US product called "Beacon"). After a second round, SealedPlan was clean on every check run: .com, .ng and .com.ng free, no WIPO marks, X/Instagram/TikTok handles free. CAC and IPO Nigeria still need a manual check. Tagline: "From field book to sealed plan." Logo: option A, the beacon pillar with a crosshair. The text below is the original review, kept for reference.

Recommendation: **BeaconPlan**. It names the two things Nigerian surveyors handle every day, beacons and the survey plan, and a quick web scan found no surveying product using it.

The current names have three problems:

- **"Survey" means questionnaires online.** Searches for NSurvey bring up questionnaire tools such as [ngSurvey](https://www.g2.com/products/ngsurvey/discuss) and [Novi Survey](https://novisurvey.net/), so the app will be hard to find.
- **"N" is unexplained,** and "NSurvey PRO" puts a plan tier in the product name.
- **The repo is "Surve"** and the app is "NSurvey", which reads like a typo.

| Name | Idea | Quick clash scan | For | Against |
| --- | --- | --- | --- | --- |
| BeaconPlan | Beacons + the survey plan | Many unrelated "Beacon" software products ([example](https://www.capterra.com/p/10038656/Beacon/)); none found for "BeaconPlan" in surveying | Clear to surveyors; says what it produces | "Beacon" alone is crowded, so always use the full word |
| Plotmark | Marking out plots | No surveying product found; [PlanMark](https://alternativeto.net/software/vynoriq-planmark/about/), a construction-drawing markup tool, sounds close | Short; works for clients and surveyors | Could be confused with PlanMark |
| Gridstone | National grid + boundary stone | Only unrelated grid/energy software found | Solid, memorable, works as a company name | Less obvious what it does |
| Ilẹ̀ ("ee-leh") | Yoruba for land ([dictionary](https://livingdictionaries.app/owe/entry/pirfGNqLs3ZWuvwpjNWw)) | Not checked as a brand; "Ile" is a very common word | Rooted and distinctive | Ties the brand to one language; the accents get dropped in practice |
| Keep NSurvey | Status quo | Shares search results with questionnaire tools | No change needed | Hard to find; unclear meaning |

This was a quick web scan, not a legal clearance. Before committing, check the CAC business-name search, the Nigerian trademarks registry, the app stores, and the .com and .ng domains for the chosen name. Also check [PillarPoint](https://www.openstreetmap.org/user/chris_debian/diary/409544) if you consider any "Pillar" name: it's an existing survey-marker app.

## Brand direction

Keep the dark, precise CAD look users already see. Give it one owned symbol (the survey beacon) and one disciplined accent.

**Logo.** A survey beacon seen from the side: a short tapered concrete pillar, with a crosshair on its top face for the coordinate point. It works as a 16 px icon and on a printed plan. Today's crosshair icon can stay as the in-app map cursor.

**Architecture.** "SealedPlan by Nacham Tech" (originally proposed as BeaconPlan). Plans become Free, Pro and Firm, shown as a badge, never as part of the product name.

| Colour | Hex | Use |
| --- | --- | --- |
| Ink | #0B1120 | App background, icon tile |
| Slate | #141E33 | Panels and cards |
| Survey Emerald | #10B981 | The one primary action per view; logo crosshair |
| Beacon Red | #EF4444 | Beacons on the map only; errors |
| Datum Cyan | #06B6D4 | Lines, bearings and info states |
| Paper | #F8FAFC | Text on dark; the plan sheet background |

**Type.** Inter for the interface, JetBrains Mono for every coordinate, bearing and distance (both already in the app). A condensed bold such as Inter Tight for the wordmark.

**Voice.** Plain, exact and calm, the way a senior surveyor explains things. Say "Traverse", not "Traverse Reduction & Loop Balancing Studio". Numbers always carry units.

**Tagline options.**

- From field book to sealed plan.
- Survey it. Plan it. Seal it.
- Beacons in, plans out.

## Next steps

Decisions needed:

- [x] Pick the name: SealedPlan. Domain, WIPO, app-store and social checks done; CAC and IPO Nigeria still to do by hand.
- [x] Choose a tagline: "From field book to sealed plan."
- [ ] Agree the free tier: compute in every studio, lock only export, print and seal stamping (finding 3).

Work that can start without those decisions:

- [ ] Group and rename the studios (finding 1) and unify terms (finding 7).
- [ ] Raise minimum text sizes and add the missing accessibility labels (findings 5 and 6).
- [ ] First-run panel (finding 2) and map label presets (finding 4).
- [x] Logo, icons, manifest, page title and wordmark swapped across the app.
