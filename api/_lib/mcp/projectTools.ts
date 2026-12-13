import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import type { McpAuth } from './auth.js';
import { CoordinatePoint, NigerianGridBelt, Parcel, ProjectMetadata, SiteFeature } from '../../../src/engine/types.js';
import { NSURV_BUNDLE_VERSION, type NSurveyBundle } from '../../../src/engine/storage/nsurvBundle.js';
import { groupPointsIntoFeatures, pointsOnlyUsedBy, sanitizeFeatures } from '../../../src/engine/features/siteFeatures.js';
import { featureSchema, featureKindSchema, pointRoleSchema, toFeature, checkFeatureRefs, featureReport } from './featureSchema.js';
import { computeParcel } from '../../../src/engine/cogo.js';
import { compareProjects, DEFAULT_TOLERANCE } from '../../../src/engine/compare/projectCompare.js';

/**
 * Tools that work on the user's cloud project library (table public.projects,
 * migration 0002). All reads and writes run as the caller, so RLS decides what
 * they can see and change. Writes use the row version for optimistic locking,
 * so an agent never silently overwrites an edit made in the app a moment ago.
 */

const pointSchema = z.object({
  id: z.string().min(1),
  easting: z.number(),
  northing: z.number(),
  elevation: z.number().optional(),
  code: z.string().optional(),
  description: z.string().optional(),
  isControl: z.boolean().optional(),
  role: pointRoleSchema.optional()
});

const parcelSchema = z.object({
  id: z.string().optional().describe('Defaults to the plot number'),
  plotNumber: z.string().min(1),
  pointIds: z.array(z.string()).min(3),
  ownerName: z.string().optional(),
  blockNumber: z.string().optional()
});

const metaSchema = z.object({
  code: z.string().optional(),
  title: z.string().optional(),
  location: z.string().optional(),
  surveyFirm: z.string().optional(),
  surveyorName: z.string().optional(),
  surveyorNumber: z.string().optional(),
  clientName: z.string().optional(),
  address: z.string().optional(),
  phone: z.string().optional(),
  date: z.string().optional(),
  gridBelt: z.union([z.literal(4.5), z.literal(8.5), z.literal(12.5)]).optional(),
  scale: z.number().positive().optional()
});

interface ProjectRow {
  id: string;
  owner_user_id: string;
  organization_id: string | null;
  title: string;
  code: string;
  client_name: string;
  location: string;
  points_count: number;
  parcels_count: number;
  version: number;
  updated_at: string;
  created_at: string;
  deleted_at: string | null;
  bundle?: NSurveyBundle;
}

const SUMMARY = 'id,owner_user_id,organization_id,title,code,client_name,location,points_count,parcels_count,version,updated_at,created_at,deleted_at';

const RO = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
const WRITE = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false } as const;
const DESTRUCTIVE = { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false } as const;

function ok(data: unknown, note?: string): CallToolResult {
  const text = JSON.stringify(data, null, 2);
  return { content: [{ type: 'text', text: note ? `${note}\n\n${text}` : text }] };
}

function fail(message: string): CallToolResult {
  return { isError: true, content: [{ type: 'text', text: message }] };
}

function safe<A>(fn: (args: A) => Promise<CallToolResult>) {
  return async (args: A): Promise<CallToolResult> => {
    try {
      return await fn(args);
    } catch (err) {
      return fail(err instanceof Error ? err.message : 'The request failed.');
    }
  };
}

function missingTable(message: string): boolean {
  return /relation .*projects.* does not exist|Could not find the table/i.test(message);
}

function dbError(message: string): Error {
  if (missingTable(message)) return new Error('Cloud projects are not switched on for this SealedPlan server yet.');
  return new Error(message);
}

function summary(r: ProjectRow) {
  return {
    id: r.id, title: r.title, code: r.code, client: r.client_name, location: r.location,
    organizationId: r.organization_id, points: r.points_count, plots: r.parcels_count,
    version: r.version, updatedAt: r.updated_at
  };
}

function emptyMeta(): ProjectMetadata {
  return {
    code: '', title: '', location: '', surveyFirm: '', surveyorName: '', surveyorNumber: '',
    clientName: '', address: '', phone: '', date: new Date().toISOString().slice(0, 10),
    gridBelt: NigerianGridBelt.MID_BELT, scale: 1000
  };
}

function checkRefs(points: CoordinatePoint[], parcels: Parcel[], features: SiteFeature[] = []): void {
  const ids = new Set(points.map(p => p.id));
  for (const parcel of parcels) {
    const missing = parcel.pointIds.filter(id => !ids.has(id));
    if (missing.length) throw new Error(`Plot ${parcel.plotNumber} uses beacon(s) that are not in the project: ${missing.join(', ')}`);
  }
  checkFeatureRefs(points, features);
}

/** Older bundles have no features. */
const featuresOf = (b: NSurveyBundle): SiteFeature[] => sanitizeFeatures(b.features);

export function registerProjectTools(server: McpServer, auth: McpAuth): void {
  const db = auth.db;

  async function load(id: string): Promise<ProjectRow> {
    const { data, error } = await db.from('projects').select(`${SUMMARY},bundle`).eq('id', id).maybeSingle();
    if (error) throw dbError(error.message);
    if (!data || (data as ProjectRow).deleted_at) throw new Error(`No project with id "${id}" in your library.`);
    return data as ProjectRow;
  }

  /** Read-modify-write with the version as a lock; retries once if the app saved in between. */
  async function mutate(id: string, change: (b: NSurveyBundle) => NSurveyBundle | string): Promise<CallToolResult> {
    for (let attempt = 0; attempt < 2; attempt++) {
      const row = await load(id);
      const next = change(structuredClone(row.bundle!));
      if (typeof next === 'string') return fail(next);
      next.features = featuresOf(next);
      if (next.features.length) next.version = NSURV_BUNDLE_VERSION;
      checkRefs(next.points, next.parcels, next.features);
      const { data, error } = await db
        .from('projects')
        .update({ bundle: next })
        .eq('id', id)
        .eq('version', row.version)
        .select(SUMMARY)
        .maybeSingle();
      if (error) throw dbError(error.message);
      if (data) return ok(summary(data as ProjectRow), 'Saved. The app picks this up on its next sync.');
    }
    return fail('The project changed while saving (probably edited in the app). Read it again and retry.');
  }

  server.registerTool('list_projects', {
    title: 'List my projects',
    description: 'Projects in the user\'s cloud library (their own and their firm\'s), newest first. Projects saved only on a device appear after the app syncs.',
    inputSchema: {
      search: z.string().optional().describe('Matches title, job code, client or location'),
      organizationId: z.string().uuid().optional().describe('Only this firm\'s projects'),
      limit: z.number().int().min(1).max(200).default(50)
    },
    annotations: RO
  }, safe(async ({ search, organizationId, limit }) => {
    let q = db.from('projects').select(SUMMARY).is('deleted_at', null).order('updated_at', { ascending: false }).limit(limit);
    if (organizationId) q = q.eq('organization_id', organizationId);
    if (search) {
      const s = search.replace(/[%,()]/g, ' ').trim();
      q = q.or(`title.ilike.%${s}%,code.ilike.%${s}%,client_name.ilike.%${s}%,location.ilike.%${s}%`);
    }
    const { data, error } = await q;
    if (error) throw dbError(error.message);
    return ok((data as ProjectRow[]).map(summary));
  }));

  server.registerTool('get_project', {
    title: 'Open a project',
    description: 'A project\'s title-block details, points (beacons, control and detail points, see role), plots (parcels) with computed area and perimeter, and site features (buildings, rocks, trees…) with footprint area, self-crossing warning, host plot, setback and encroachment.',
    inputSchema: {
      projectId: z.string(),
      includePoints: z.boolean().default(true),
      includeParcels: z.boolean().default(true),
      includeFeatures: z.boolean().default(true)
    },
    annotations: RO
  }, safe(async ({ projectId, includePoints, includeParcels, includeFeatures }) => {
    const row = await load(projectId);
    const b = row.bundle!;
    return ok({
      ...summary(row),
      project: b.project,
      points: includePoints ? b.points : undefined,
      parcels: includeParcels
        ? b.parcels.map(p => {
            const r = computeParcel(p, b.points);
            return { ...p, areaSqm: r ? Math.round(r.areaSquareMeters * 1000) / 1000 : null, perimeter: r ? Math.round(r.perimeter * 1000) / 1000 : null };
          })
        : undefined,
      features: includeFeatures ? featuresOf(b).map(f => featureReport(f, b.points, b.parcels)) : undefined
    });
  }));

  server.registerTool('create_project', {
    title: 'Create a project',
    description: 'Start a new project in the cloud library, optionally with beacons and plots, personal or under a firm the user belongs to.',
    inputSchema: {
      project: metaSchema,
      points: z.array(pointSchema).default([]),
      parcels: z.array(parcelSchema).default([]),
      features: z.array(featureSchema).default([]).describe('Site features (buildings, rocks…); their vertices are points, normally with role "detail"'),
      organizationId: z.string().uuid().optional()
    },
    annotations: WRITE
  }, safe(async ({ project, points, parcels, features, organizationId }) => {
    const list = parcels.map(p => ({ ...p, id: p.id || p.plotNumber }));
    const taken = new Set<string>();
    const feats = features.map(f => { const x = toFeature(f, taken); taken.add(x.id); return x; });
    checkRefs(points, list, feats);
    const meta = { ...emptyMeta(), ...project } as ProjectMetadata;
    if (!meta.code) meta.code = `JOB-${new Date().getFullYear()}-${randomBytes(2).toString('hex').toUpperCase()}`;
    const id = `proj_${Date.now()}_${randomBytes(4).toString('hex')}`;
    const bundle: NSurveyBundle = {
      format: 'NSURVEY_PROJECT_BUNDLE', version: NSURV_BUNDLE_VERSION, exportedAt: Date.now(), app: 'SealedPlan',
      scope: { ownerUserId: auth.user.id, organizationId },
      project: meta, points, parcels: list, features: feats
    };
    const { data, error } = await db
      .from('projects')
      .insert({ id, owner_user_id: auth.user.id, organization_id: organizationId ?? null, bundle })
      .select(SUMMARY)
      .single();
    if (error) throw dbError(error.message);
    return ok(summary(data as ProjectRow), 'Project created.');
  }));

  server.registerTool('update_project_details', {
    title: 'Update project details',
    description: 'Change title-block fields (title, job code, client, location, surveyor, grid belt, scale...). Only the fields given change.',
    inputSchema: { projectId: z.string(), project: metaSchema },
    annotations: { ...WRITE, idempotentHint: true }
  }, safe(({ projectId, project }) => mutate(projectId, b => ({ ...b, project: { ...b.project, ...project } as ProjectMetadata }))));

  server.registerTool('upsert_points', {
    title: 'Add or update points',
    description: 'Add points to a project, or replace points with the same id. Use role "detail" for corners of buildings and other site features so they are never treated as beacons.',
    inputSchema: { projectId: z.string(), points: z.array(pointSchema).min(1).max(20000) },
    annotations: { ...WRITE, idempotentHint: true }
  }, safe(({ projectId, points }) => mutate(projectId, b => {
    const byId = new Map(b.points.map(p => [p.id, p]));
    for (const p of points) byId.set(p.id, { ...byId.get(p.id), ...p });
    return { ...b, points: [...byId.values()] };
  })));

  server.registerTool('delete_points', {
    title: 'Remove points',
    description: 'Remove points from a project. Refused if a plot or site feature still uses one of them.',
    inputSchema: { projectId: z.string(), pointIds: z.array(z.string()).min(1) },
    annotations: DESTRUCTIVE
  }, safe(({ projectId, pointIds }) => mutate(projectId, b => {
    const drop = new Set(pointIds);
    const inUse = b.parcels.filter(p => p.pointIds.some(id => drop.has(id))).map(p => p.plotNumber);
    if (inUse.length) return `These beacons are used by plot(s) ${inUse.join(', ')}. Change or remove those plots first.`;
    const inFeat = featuresOf(b).filter(f => f.pointIds.some(id => drop.has(id))).map(f => f.name);
    if (inFeat.length) return `These points are corners of feature(s) ${inFeat.join(', ')}. Change or remove those features first (delete_features can remove their points too).`;
    return { ...b, points: b.points.filter(p => !drop.has(p.id)) };
  })));

  server.registerTool('upsert_parcels', {
    title: 'Add or update plots',
    description: 'Add plots (beacons in boundary order) to a project, or replace plots with the same plot number.',
    inputSchema: { projectId: z.string(), parcels: z.array(parcelSchema).min(1).max(5000) },
    annotations: { ...WRITE, idempotentHint: true }
  }, safe(({ projectId, parcels }) => mutate(projectId, b => {
    const byNo = new Map(b.parcels.map(p => [p.plotNumber, p]));
    for (const p of parcels) {
      const prev = byNo.get(p.plotNumber);
      byNo.set(p.plotNumber, { ...prev, ...p, id: p.id || prev?.id || p.plotNumber });
    }
    return { ...b, parcels: [...byNo.values()] };
  })));

  server.registerTool('delete_parcels', {
    title: 'Remove plots',
    description: 'Remove plots from a project by plot number. Their beacons stay.',
    inputSchema: { projectId: z.string(), plotNumbers: z.array(z.string()).min(1) },
    annotations: DESTRUCTIVE
  }, safe(({ projectId, plotNumbers }) => mutate(projectId, b => {
    const drop = new Set(plotNumbers);
    return { ...b, parcels: b.parcels.filter(p => !drop.has(p.plotNumber)) };
  })));

  server.registerTool('upsert_features', {
    title: 'Add or update site features',
    description: 'Add site features (buildings, structures, walls, fences, rocks, trees, wells, poles, roads, drains, water) or replace features with the same id. Features are not plots: they never form a title. Vertices must be existing points; add them first with upsert_points (role "detail").',
    inputSchema: { projectId: z.string(), features: z.array(featureSchema).min(1).max(5000) },
    annotations: { ...WRITE, idempotentHint: true }
  }, safe(({ projectId, features }) => mutate(projectId, b => {
    const current = featuresOf(b);
    const byId = new Map(current.map(f => [f.id, f]));
    const taken = new Set(byId.keys());
    for (const input of features) {
      const f = toFeature(input, taken);
      byId.set(f.id, { ...byId.get(f.id), ...f });
      taken.add(f.id);
    }
    return { ...b, features: [...byId.values()] };
  })));

  server.registerTool('delete_features', {
    title: 'Remove site features',
    description: 'Remove site features by id. Set deletePoints to also remove their detail points that no plot or other feature uses.',
    inputSchema: { projectId: z.string(), featureIds: z.array(z.string()).min(1), deletePoints: z.boolean().default(false) },
    annotations: DESTRUCTIVE
  }, safe(({ projectId, featureIds, deletePoints }) => mutate(projectId, b => {
    const current = featuresOf(b);
    const drop = new Set(featureIds);
    const unknown = featureIds.filter(id => !current.some(f => f.id === id));
    if (unknown.length) return `No feature(s) with id ${unknown.join(', ')}.`;
    const dropPts = new Set(deletePoints ? pointsOnlyUsedBy(featureIds, current, b.parcels) : []);
    return { ...b, features: current.filter(f => !drop.has(f.id)), points: b.points.filter(p => !dropPts.has(p.id)) };
  })));

  server.registerTool('group_points_into_features', {
    title: 'Group points into site features',
    description: 'Every point with the given code (default BLDG) and the same description becomes one feature (default kind building), vertices in table order; those points become detail points. Running it again replaces, never duplicates. dryRun (default true) only reports what would change: show the user and ask before running it with dryRun false, because it changes their saved project.',
    inputSchema: {
      projectId: z.string(),
      code: z.string().default('BLDG'),
      kind: featureKindSchema.default('building'),
      dryRun: z.boolean().default(true)
    },
    annotations: WRITE
  }, safe(async ({ projectId, code, kind, dryRun }) => {
    const row = await load(projectId);
    const b = row.bundle!;
    const r = groupPointsIntoFeatures(b.points, { code, kind, existingFeatures: featuresOf(b) });
    const report = {
      features: r.created.map(f => featureReport(f, r.points, b.parcels)),
      detailPoints: r.created.reduce((n, f) => n + f.pointIds.length, 0),
      skippedPointIds: r.skippedPointIds
    };
    if (dryRun || !r.created.length) return ok(report, r.created.length ? 'Dry run: nothing saved. Run again with dryRun false to save.' : `No points with code ${code} and a description.`);
    const saved = await mutate(projectId, bb => {
      const again = groupPointsIntoFeatures(bb.points, { code, kind, existingFeatures: featuresOf(bb) });
      return { ...bb, points: again.points, features: again.features };
    });
    if (saved.isError) return saved;
    return ok(report, 'Saved. The app picks this up on its next sync.');
  }));

  const compareSide = z.object({
    projectId: z.string().optional().describe('A project in the cloud library'),
    title: z.string().optional(),
    points: z.array(pointSchema).optional(),
    parcels: z.array(parcelSchema).optional(),
    features: z.array(featureSchema).optional()
  }).describe('Either projectId, or inline points/parcels/features');

  server.registerTool('compare_projects', {
    title: 'Compare two surveys',
    description: 'Compare project A (reference) with project B, e.g. a re-survey or new GPS readings of the same land. Beacons are matched by id (case-insensitive) plus optional manual pairs. Returns per-beacon ΔN/ΔE (B − A), shift, bearing, ΔRL, a translation-only fit and a 4-parameter Helmert fit with residuals, a classification ("no significant change", "consistent shift", "shift + rotation/scale" or "inconsistent: check individual beacons"), plot area/perimeter changes, feature footprint changes and flags (shift > 3× median, area change > 1%). Read only.',
    inputSchema: {
      a: compareSide,
      b: compareSide,
      tolerance: z.number().positive().default(DEFAULT_TOLERANCE).describe('Metres; default 0.10'),
      pairs: z.record(z.string(), z.string()).optional().describe('Manual pairs: A point id → B point id'),
      detail: z.enum(['summary', 'full']).default('full')
    },
    annotations: RO
  }, safe(async ({ a, b, tolerance, pairs, detail }) => {
    const side = async (x: z.infer<typeof compareSide>) => {
      if (x.projectId) {
        const row = await load(x.projectId);
        return { title: x.title ?? row.title, points: row.bundle!.points ?? [], parcels: row.bundle!.parcels ?? [], features: featuresOf(row.bundle!) };
      }
      if (!x.points?.length) throw new Error('Each side needs a projectId or points.');
      return {
        title: x.title ?? '',
        points: x.points as CoordinatePoint[],
        parcels: (x.parcels ?? []).map(p => ({ ...p, id: p.id ?? p.plotNumber })) as Parcel[],
        features: (() => { const ids = new Set<string>(); return (x.features ?? []).map(f => { const t = toFeature(f, ids); ids.add(t.id); return t; }); })()
      };
    };
    const [A, B] = await Promise.all([side(a), side(b)]);
    const c = compareProjects(A, B, { tolerance, pairs });
    const r3 = (v: number | null | undefined) => (v == null ? null : Math.round(v * 1000) / 1000);
    const out = {
      a: A.title, b: B.title, tolerance, classification: c.classification, verdict: c.verdict,
      summary: { ...c.summary, rmsShift: r3(c.summary.rmsShift), maxShift: r3(c.summary.maxShift), medianShift: r3(c.summary.medianShift), meanDN: r3(c.summary.meanDN), meanDE: r3(c.summary.meanDE) },
      translationFit: c.translation, helmertFit: c.helmert, flags: c.flags,
      plots: c.parcels.map(p => ({ plot: p.plot, areaA: r3(p.areaA), areaB: r3(p.areaB), dArea: r3(p.dArea), dAreaPct: r3(p.dAreaPct), dPerimeter: r3(p.dPerimeter), movedBeacons: p.movedVertices, beaconListChanged: p.vertexListChanged, flagged: p.flagged })),
      features: c.features,
      ...(detail === 'full' ? { beacons: c.points.map(p => ({ a: p.idA, b: p.idB, dN: r3(p.dN), dE: r3(p.dE), shift: r3(p.shift), bearing: p.bearingDms, dRL: r3(p.dRL), residualShiftOnly: r3(p.residualTranslation), residualHelmert: r3(p.residualHelmert), withinTolerance: p.withinTolerance, flagged: p.flagged })) } : {})
    };
    return ok(out);
  }));

  server.registerTool('delete_project', {
    title: 'Delete a project',
    description: 'Move a project to the bin (removed from every synced device). Only the owner or a firm admin can. Ask the user to confirm first.',
    inputSchema: { projectId: z.string() },
    annotations: DESTRUCTIVE
  }, safe(async ({ projectId }) => {
    const row = await load(projectId);
    const { data, error } = await db
      .from('projects')
      .update({ deleted_at: new Date().toISOString() })
      .eq('id', projectId)
      .eq('version', row.version)
      .select('id');
    if (error) throw dbError(error.message);
    if (!data?.length) return fail('The project changed or you are not allowed to delete it.');
    return ok({ id: projectId, deleted: true });
  }));
}
