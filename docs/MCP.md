# SealedPlan MCP server (AI agents)

SealedPlan exposes a remote [Model Context Protocol](https://modelcontextprotocol.io) server so AI agents
(Claude, ChatGPT, Cursor, Claude Code, …) can work in a user's SealedPlan account.

- **URL:** `https://surve-eta.vercel.app/api/mcp` (Streamable HTTP, stateless, JSON responses; POST only)
- **Auth:** OAuth 2.1 through Supabase Auth's OAuth server. The token is a normal Supabase access token for the
  user, so every query runs under the user's RLS. The service-role key is never used by the MCP server.
- **Code:** `api/mcp.ts` (endpoint), `api/mcp-metadata.ts` (RFC 9728 protected-resource metadata),
  `api/_lib/mcp/auth.ts`, `api/_lib/mcp/tools.ts` (account, calculation and export tools),
  `api/_lib/mcp/projectTools.ts` (cloud project tools). The tools call the same engines as the app (`src/engine/*`).

## How an agent connects

1. Client POSTs to `/api/mcp` without a token → `401` with
   `WWW-Authenticate: Bearer resource_metadata="…/.well-known/oauth-protected-resource/api/mcp"`.
2. That metadata names the authorization server `https://<ref>.supabase.co/auth/v1`. The client reads
   `/.well-known/oauth-authorization-server/auth/v1` on Supabase, registers itself (dynamic client registration)
   and sends the user to Supabase's authorize endpoint.
3. Supabase redirects the user to SealedPlan's consent page (`/oauth/consent?authorization_id=…`). The app shows
   `src/components/auth/OAuthConsentPage.tsx` whenever `authorization_id` is in the query string: the user signs in
   if needed, then Allow / Deny.
4. The client gets tokens from Supabase and calls `/api/mcp` with `Authorization: Bearer <token>`.

Users see and revoke connected apps in **Profile → Connected AI apps** (`ConnectedAiApps.tsx`).

## One-time setup (Supabase dashboard, project `nsurvey`)

1. Authentication → URL Configuration: Site URL `https://surve-eta.vercel.app` (or the custom domain).
2. Authentication → OAuth Server: **enable**, set the authorization path to `/oauth/consent`, and enable
   **dynamic client registration** (Claude/ChatGPT connectors register themselves).
3. Run `supabase/migrations/0002_cloud_projects.sql` (SQL editor) to switch on cloud projects. Without it the
   project tools answer "Cloud projects are not switched on" and the app stays local-only; everything else works.
4. Vercel needs only the env vars it already has: `SUPABASE_URL` (or `VITE_SUPABASE_URL`), `VITE_SUPABASE_ANON_KEY`
   (or `SUPABASE_ANON_KEY`) and `APP_URL`.

## Tools (45)

| Group | Tools | Plan |
| --- | --- | --- |
| Account | `whoami`, `list_organizations`, `list_payments` | all |
| Coordinate geometry | `inverse`, `forward_point`, `quick_traverse`, `back_compute`, `adjust_traverse`, `reduce_levels`, `resection`, `intersection`, `setout` | all |
| Plots and areas | `compute_parcels`, `subdivide_parcel`, `convert_area`, `shape_area`, `convert_angle` | all |
| Datums | `transform_coordinates` (Minna ↔ WGS84/UTM), `cadastral_sheets`, `parse_coordinates` | all |
| Exports | `export_csv` | all |
| Exports | `export_cad` (DXF, AutoCAD script, TDP script), `generate_plan_pdf` (Title Deed Plan, coordinate schedule) | Pro / Firm |
| Cloud projects | `list_projects`, `get_project`, `create_project`, `update_project_details`, `upsert_points`, `upsert_parcels`, `delete_points`, `delete_parcels`, `delete_project` | all |
| Site features | `upsert_features`, `delete_features`, `group_points_into_features` (dry run by default) | all |
| Compare | `compare_projects` (two surveys of the same land: per-beacon ΔN/ΔE, shift fits, plot and feature changes; read only) | all |
| Sharing (migration 0003) | `share_project`, `list_collaborators`, `remove_collaborator`, `set_link_access`, `create_share_link`, `list_share_links`, `revoke_share_link`, `list_access_requests`, `decide_access_request` | all |

**Compare Studio.** `compare_projects` takes two projects (ids or inline data). Beacons are matched by id
(case-insensitive, trimmed) plus optional manual `pairs`; detail points are compared through their features. It fits a
translation and a 4-parameter Helmert and classifies the result: "no significant change", "consistent shift" (a
datum/control offset), "shift + rotation/scale" (orientation or setup) or "inconsistent: check individual beacons".
Deltas are B − A; plot areas use the vertex order as entered. Flags: shift > 3× median, area change > 1%, changed
beacon lists, beacons or plots only in one project. Compare links (`create_share_link` with `kind: "compare"`) show
the same report on `/view/`.

**Sharing.** Projects can be shared with people by email as Viewer or Editor (an invite to an email with no account
waits until they sign up), and through read-only view links at `/view/<token>`. A project's general access
(`restricted`, `view`, `view_request_edit`) caps every link: a link never gives more. Links are live or snapshot, can
expire, can hide real coordinates (positions shifted to a local origin; shapes and areas stay true) and never offer a
CSV download. People who open a restricted link or project can request access; the project title stays hidden
until the owner approves. All sharing tools call the same security-definer RPCs as the app, as the caller.
Seals: whoever generates a TDP seals it with their own seal; collaborators use their own plan for gated tools.

**Site features (bundle 1.1.0).** Buildings, structures, walls, fences, rocks, trees, wells, poles, roads, drains and
water are `features` in the bundle, not plots. Each feature lists its vertices as point ids, like a plot. Their
corners are points with `role: "detail"`, which are never listed as beacons, never counted as beacons and never put
in a TDP beacon schedule. `get_project` and `compute_parcels` (when given `features`) return each feature's footprint
area, a `crossesItself` warning, the plot it sits in, its setback to that plot's boundary, and any encroachment
(overlap area in each plot it crosses). `export_csv` adds `role` and `feature` columns; `export_cad` puts features on
`FEAT_<KIND>` layers and detail points on `DETAIL_PTS`. `delete_points` refuses points that a feature still uses.

Exports accept either a `projectId` or inline `points` / `parcels` / `project`.

**Safety rules built in**
- PDFs made by agents are **unsealed drafts**: the seal and signature images are never added. The surveyor seals in the app.
- Destructive tools are annotated `destructiveHint` so clients ask the user first; `delete_project` is a soft delete.
- Project writes use the row `version` as an optimistic lock, so an agent never silently overwrites an edit made in
  the app at the same moment.
- Agents cannot pay, change plans, manage firm members or issue licences (no tools for those).

## Cloud projects and sync

`public.projects` (migration 0002) holds one row per project with the `.nsurv` bundle as `jsonb`. RLS: owner and
firm members read; owner and firm OWNER/ADMIN/SURVEYOR edit; owner and firm OWNER/ADMIN delete (soft). A trigger
keeps summary columns in step with the bundle, bumps `version`, and stops owner re-assignment.

The app (`src/engine/storage/cloudSync.ts`) keeps IndexedDB as the working copy and mirrors it when signed in:
push after each local save (debounced), pull on sign-in, on window focus (≤ once a minute), when back online and
when the Project Library opens. Pushes are version-checked (`update … where version = expected`): if someone else
saved first, or the project changed in both places, nothing is overwritten and the app asks "Updated by X at T.
Reload / Keep mine as a copy". If the open project changes in the cloud, the workspace reloads it. With sharing
(0003), viewers never push, and a project whose access was removed is dropped from the device (unsynced edits are
kept as the user's own copy) with a notice.

## Testing locally

```bash
npx tsc -p api/tsconfig.json --noEmit false --outDir /tmp/out   # emit the functions as plain Node ESM
# then drive registerTools/registerProjectTools with the SDK's InMemoryTransport + Client
npx @modelcontextprotocol/inspector                             # point it at https://<deployment>/api/mcp
```

Engine files imported by the API use `.js` import specifiers (`./cogo.js`) so they run under Node ESM on Vercel.
Keep that when adding imports to those files, or the function fails at runtime with `ERR_MODULE_NOT_FOUND`.
