import { pointRoleSchema, featureSchema, toFeature, checkFeatureRefs, featureReport } from './featureSchema.js';
import { sanitizeFeatures } from '../../../src/engine/features/siteFeatures.js';
import type { SiteFeature } from '../../../src/engine/types.js';
import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import type { McpAuth } from './auth.js';
import { TIER_LABEL } from '../../../shared/pricing.js';

import { CoordinatePoint, NigerianGridBelt, Parcel, ProjectMetadata } from '../../../src/engine/types.js';
import { computeParcel, forwardPoint, inversePoints } from '../../../src/engine/cogo.js';
import { decimalToDMS } from '../../../src/engine/formats.js';
import { backCompute, quickTraverse, shapeArea, toDms } from '../../../src/engine/fieldcalc/fieldCalc.js';
import { AREA_UNIT_LABEL, AreaUnit, DEFAULT_PLOT_SQM, sqmTo, toSqm } from '../../../src/engine/landUnits.js';
import { computeTraverseAdjustment } from '../../../src/engine/traverse/traverseEngine.js';
import { computeLevelingReduction } from '../../../src/engine/leveling/levelingEngine.js';
import {
  computeBearingBearingIntersection,
  computeBearingDistanceIntersection,
  computeDistanceDistanceIntersection,
  computeDistanceResection,
  computeTienstraResection
} from '../../../src/engine/resection/resectionEngine.js';
import { computeSetout } from '../../../src/engine/setout/setoutEngine.js';
import { computeSubdivision } from '../../../src/engine/subdivision/subdivisionEngine.js';
import { minnaGridToWGS84, wgs84ToMinnaGrid } from '../../../src/engine/transform/datumEngine.js';
import { determineCadastralSheets } from '../../../src/engine/cadastral/sheetIndex.js';
import { parseCoordinatesText } from '../../../src/engine/importer/parser.js';
import { generateDXF } from '../../../src/engine/exporters/dxfExporter.js';
import { generateAutoCADScript, generateTdpAutoCADScript } from '../../../src/engine/exporters/scrExporter.js';
import {
  exportCoordinatesToCSV,
  exportParcelManifestToCSV,
  exportParcelScheduleToCSV
} from '../../../src/engine/exporters/csvExporter.js';
import { generateCoordinateSchedulePDF, generateTitleDeedPlanPDF, TdpLayoutArrangement } from '../../../src/engine/pdf/tdpGenerator.js';

// ─── Shared input schemas ────────────────────────────────────────────────────

const pointSchema = z.object({
  id: z.string().min(1).describe('Beacon / point id, e.g. "PB1736"'),
  easting: z.number().describe('Easting in metres'),
  northing: z.number().describe('Northing in metres'),
  elevation: z.number().optional().describe('Reduced level in metres'),
  code: z.string().optional(),
  description: z.string().optional(),
  isControl: z.boolean().optional(),
  role: pointRoleSchema.optional()
});

const enSchema = z.object({ easting: z.number(), northing: z.number() });

const dmsSchema = z.object({ d: z.number(), m: z.number().default(0), s: z.number().default(0) });
const angleSchema = z
  .union([z.number(), dmsSchema])
  .describe('Angle: decimal degrees (e.g. 142.589) or {d, m, s} (e.g. {"d":142,"m":35,"s":20.4})');

const parcelSchema = z.object({
  id: z.string().optional().describe('Defaults to the plot number'),
  plotNumber: z.string().min(1),
  pointIds: z.array(z.string()).min(3).describe('Beacon ids in boundary order'),
  ownerName: z.string().optional(),
  blockNumber: z.string().optional()
});

const projectSchema = z
  .object({
    code: z.string().optional(),
    title: z.string().optional(),
    location: z.string().optional(),
    surveyFirm: z.string().optional(),
    surveyorName: z.string().optional(),
    surveyorNumber: z.string().optional(),
    clientName: z.string().optional(),
    address: z.string().optional(),
    phone: z.string().optional(),
    date: z.string().optional().describe('YYYY-MM-DD'),
    gridBelt: z.union([z.literal(4.5), z.literal(8.5), z.literal(12.5)]).optional()
      .describe('Nigerian grid belt central meridian: 4.5 (West), 8.5 (Mid), 12.5 (East)'),
    scale: z.number().positive().optional().describe('Plan scale denominator, e.g. 1000 for 1:1000')
  })
  .describe('Plan title-block details. Leave out anything you do not know; never invent names or numbers.');

const areaUnitSchema = z.enum(['sqm', 'ha', 'acre', 'sqft', 'plot']);

type DmsInput = z.infer<typeof dmsSchema>;
type PointInput = z.infer<typeof pointSchema>;
type ParcelInput = z.infer<typeof parcelSchema>;
type ProjectInput = z.infer<typeof projectSchema>;

// ─── Helpers ─────────────────────────────────────────────────────────────────

function deg(a: number | DmsInput): number {
  if (typeof a === 'number') return a;
  const v = Math.abs(a.d) + a.m / 60 + a.s / 3600;
  return a.d < 0 ? -v : v;
}

function round(n: number, dp = 4): number {
  const f = 10 ** dp;
  return Math.round(n * f) / f;
}

function pt(p: PointInput): CoordinatePoint {
  return { ...p };
}

function toParcels(list: ParcelInput[]): Parcel[] {
  return list.map(p => ({ ...p, id: p.id || p.plotNumber }));
}

function toProject(p: ProjectInput | undefined): ProjectMetadata {
  return {
    code: p?.code ?? '',
    title: p?.title ?? '',
    location: p?.location ?? '',
    surveyFirm: p?.surveyFirm ?? '',
    surveyorName: p?.surveyorName ?? '',
    surveyorNumber: p?.surveyorNumber ?? '',
    clientName: p?.clientName ?? '',
    address: p?.address ?? '',
    phone: p?.phone ?? '',
    date: p?.date ?? new Date().toISOString().slice(0, 10),
    gridBelt: (p?.gridBelt ?? 8.5) as NigerianGridBelt,
    scale: p?.scale ?? 1000
  };
}

function checkPointRefs(points: CoordinatePoint[], parcels: Parcel[]): void {
  const ids = new Set(points.map(p => p.id));
  for (const parcel of parcels) {
    const missing = parcel.pointIds.filter(id => !ids.has(id));
    if (missing.length) throw new Error(`Plot ${parcel.plotNumber} uses beacon(s) not in points: ${missing.join(', ')}`);
  }
}

function ok(data: unknown, note?: string): CallToolResult {
  const text = JSON.stringify(data, null, 2);
  return { content: [{ type: 'text', text: note ? `${note}\n\n${text}` : text }] };
}

function fail(message: string): CallToolResult {
  return { isError: true, content: [{ type: 'text', text: message }] };
}

type Tier = 'COMMUNITY' | 'PROFESSIONAL' | 'ENTERPRISE';

interface ProfileRow {
  id: string;
  email: string;
  full_name: string;
  title: string | null;
  surcon_number: string | null;
  nis_chapter: string | null;
  phone: string | null;
  company_name: string | null;
  office_address: string | null;
  subscription_tier: Tier;
  subscription_expires_at: string | null;
  active_organization_id: string | null;
}

const PROFILE_COLUMNS =
  'id,email,full_name,title,surcon_number,nis_chapter,phone,company_name,office_address,subscription_tier,subscription_expires_at,active_organization_id';

/** Wraps a handler so thrown errors come back as tool errors the agent can read. */
function safe<A>(fn: (args: A) => Promise<CallToolResult> | CallToolResult) {
  return async (args: A): Promise<CallToolResult> => {
    try {
      return await fn(args);
    } catch (err) {
      return fail(err instanceof Error ? err.message : 'The calculation failed.');
    }
  };
}

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;

// ─── Registration ────────────────────────────────────────────────────────────

export function registerTools(server: McpServer, auth: McpAuth): void {
  let profileCache: ProfileRow | null | undefined;
  async function profile(): Promise<ProfileRow | null> {
    if (profileCache !== undefined) return profileCache;
    const { data, error } = await auth.db.from('profiles').select(PROFILE_COLUMNS).eq('id', auth.user.id).maybeSingle();
    if (error) throw new Error(`Could not read your profile: ${error.message}`);
    profileCache = (data as ProfileRow | null) ?? null;
    return profileCache;
  }

  async function tier(): Promise<Tier> {
    const p = await profile();
    if (!p) return 'COMMUNITY';
    let t = p.subscription_tier || 'COMMUNITY';
    if (t !== 'COMMUNITY' && p.subscription_expires_at && Date.now() > Date.parse(p.subscription_expires_at)) t = 'COMMUNITY';
    return t;
  }

  /** Same rule as the app: exports to CAD and PDF need Pro or Firm. */
  async function requirePro(what: string): Promise<CallToolResult | null> {
    const t = await tier();
    if (t === 'COMMUNITY') {
      return fail(`${what} needs a Pro or Firm plan. This account is on the Free plan. Upgrade at https://surve-eta.vercel.app (Plans).`);
    }
    return null;
  }

  // ── Account ────────────────────────────────────────────────────────────────

  server.registerTool('whoami', {
    title: 'Who am I',
    description: 'The signed-in SealedPlan user: name, SURCON number, firm, and current plan with its expiry. Call this first.',
    annotations: READ_ONLY
  }, safe(async () => {
    const p = await profile();
    const t = await tier();
    return ok({
      userId: auth.user.id,
      email: auth.user.email,
      fullName: p?.full_name ?? '',
      title: p?.title ?? null,
      surconNumber: p?.surcon_number ?? null,
      nisChapter: p?.nis_chapter ?? null,
      company: p?.company_name ?? null,
      plan: TIER_LABEL[t],
      planCode: t,
      planExpiresAt: p?.subscription_expires_at ?? null,
      activeOrganizationId: p?.active_organization_id ?? null,
      canExportCadAndPdf: t !== 'COMMUNITY'
    });
  }));

  server.registerTool('list_organizations', {
    title: 'List my organizations',
    description: 'Survey firms (organizations) the user belongs to, with each member and their role.',
    annotations: READ_ONLY
  }, safe(async () => {
    const { data: orgs, error } = await auth.db
      .from('organizations')
      .select('id,name,slug,owner_user_id,office_address,phone,email,default_grid_belt,created_at');
    if (error) throw new Error(error.message);
    const ids = (orgs ?? []).map(o => o.id as string);
    let members: Record<string, unknown>[] = [];
    if (ids.length) {
      const res = await auth.db
        .from('organization_members')
        .select('organization_id,user_id,email,full_name,title,surcon_number,role,joined_at')
        .in('organization_id', ids);
      if (res.error) throw new Error(res.error.message);
      members = res.data ?? [];
    }
    return ok((orgs ?? []).map(o => ({
      ...o,
      members: members
        .filter(m => m.organization_id === o.id)
        .map(m => ({ ...m, pendingInvite: m.user_id === null }))
    })));
  }));

  server.registerTool('list_payments', {
    title: 'List my payments',
    description: 'The user\'s SealedPlan plan payments (Paystack), newest first.',
    inputSchema: { limit: z.number().int().min(1).max(100).default(20) },
    annotations: READ_ONLY
  }, safe(async ({ limit }) => {
    const { data, error } = await auth.db
      .from('payment_transactions')
      .select('reference,tier,frequency,amount,currency,status,receipt_number,created_at,paid_at')
      .order('created_at', { ascending: false })
      .limit(limit);
    if (error) throw new Error(error.message);
    return ok((data ?? []).map(r => ({ ...r, plan: TIER_LABEL[r.tier as Tier] ?? r.tier })));
  }));

  // ── Coordinate geometry ───────────────────────────────────────────────────

  server.registerTool('inverse', {
    title: 'Inverse (bearing and distance)',
    description: 'Whole-circle bearing and horizontal distance from one point to another (grid coordinates in metres).',
    inputSchema: { from: pointSchema, to: pointSchema },
    annotations: READ_ONLY
  }, safe(({ from, to }) => {
    const r = inversePoints(pt(from), pt(to));
    return ok({
      from: from.id, to: to.id,
      deltaEasting: round(r.deltaEasting), deltaNorthing: round(r.deltaNorthing),
      distance: round(r.distance), bearingDeg: round(r.bearing.decimalDegrees, 6), bearingDms: r.bearing.formatted
    });
  }));

  server.registerTool('forward_point', {
    title: 'Forward point (polar)',
    description: 'Coordinates of a new point from a known point, a whole-circle bearing and a horizontal distance.',
    inputSchema: {
      origin: pointSchema,
      bearing: angleSchema,
      distance: z.number().positive(),
      newPointId: z.string().default('NEW_PT')
    },
    annotations: READ_ONLY
  }, safe(({ origin, bearing, distance, newPointId }) => {
    const p = forwardPoint(pt(origin), deg(bearing), distance, newPointId);
    return ok({ id: p.id, easting: round(p.easting, 3), northing: round(p.northing, 3), elevation: p.elevation });
  }));

  server.registerTool('quick_traverse', {
    title: 'Quick traverse (field book)',
    description:
      'Coordinates from a start point and a list of bearing/distance legs, as in a field book. ' +
      'If closeTo is "start" (closed loop) or a known end point, also returns misclosure, precision (1 in N), ' +
      'Bowditch-adjusted coordinates and the enclosed area.',
    inputSchema: {
      start: enSchema,
      legs: z.array(z.object({ bearing: angleSchema, distance: z.number().positive() })).min(1),
      closeTo: z.union([z.literal('start'), enSchema]).optional()
    },
    annotations: READ_ONLY
  }, safe(({ start, legs, closeTo }) => {
    const r = quickTraverse(start, legs.map(l => ({ bearingDeg: deg(l.bearing), distance: l.distance })), closeTo);
    return ok({
      ...r,
      stations: r.stations.map(s => ({ ...s, bearingDms: toDms(s.bearingDeg).text })),
      closure: r.closure && {
        ...r.closure,
        precision: Number.isFinite(r.closure.precisionDenominator) ? `1 in ${Math.round(r.closure.precisionDenominator)}` : 'perfect'
      }
    });
  }));

  server.registerTool('back_compute', {
    title: 'Back-compute bearings, distances and area',
    description: 'From a list of coordinates in boundary order: bearing and distance of each leg, perimeter and area (closing back to the first point if close is true).',
    inputSchema: { points: z.array(pointSchema).min(2), close: z.boolean().default(true) },
    annotations: READ_ONLY
  }, safe(({ points, close }) => {
    const r = backCompute(points, close);
    return ok({
      ...r,
      legs: r.legs.map(l => ({ ...l, bearingDms: toDms(l.bearingDeg).text })),
      area: { sqm: round(r.areaSqm, 3), ha: round(r.areaSqm / 10000, 6), plots: round(r.areaSqm / DEFAULT_PLOT_SQM, 3) }
    });
  }));

  server.registerTool('adjust_traverse', {
    title: 'Adjust a traverse (Bowditch or Transit)',
    description:
      'Full traverse reduction from observed angles: angular misclosure, bearings, latitudes/departures, ' +
      'linear misclosure, accuracy check against the survey order, and adjusted coordinates. Needs at least 3 stations.',
    inputSchema: {
      startControl: pointSchema,
      closeControl: pointSchema.describe('Closing control point (the start point again for a closed loop)'),
      initialBearing: angleSchema.describe('Bearing of the first leg / back-sight reference'),
      stations: z.array(z.object({
        stationId: z.string(),
        observedAngle: dmsSchema.describe('Observed angle at the station, {d, m, s}'),
        distance: z.number().positive().describe('Horizontal distance to the next station, metres')
      })).min(3),
      method: z.enum(['BOWDITCH', 'TRANSIT']).default('BOWDITCH'),
      order: z.enum(['1ST_ORDER', '2ND_ORDER', '3RD_ORDER']).default('2ND_ORDER')
    },
    annotations: READ_ONLY
  }, safe(({ startControl, closeControl, initialBearing, stations, method, order }) => {
    const r = computeTraverseAdjustment(
      pt(startControl), pt(closeControl), deg(initialBearing),
      stations.map((s, i) => ({
        id: String(i + 1), stationId: s.stationId,
        observedDeg: s.observedAngle.d, observedMin: s.observedAngle.m, observedSec: s.observedAngle.s,
        distance: s.distance
      })),
      method, order
    );
    return ok(r);
  }));

  server.registerTool('reduce_levels', {
    title: 'Reduce levels',
    description:
      'Levelling reduction by height of collimation (HPC) or rise and fall, with arithmetic checks, ' +
      'misclosure against a known closing level, and adjusted reduced levels.',
    inputSchema: {
      startRL: z.number().describe('Reduced level of the starting benchmark (m)'),
      closingRL: z.number().nullable().default(null).describe('Known RL of the closing benchmark, if any'),
      rows: z.array(z.object({
        stationId: z.string(),
        backsight: z.number().nullable().optional(),
        intermediateSight: z.number().nullable().optional(),
        foresight: z.number().nullable().optional(),
        distanceFromStart: z.number().nullable().optional(),
        remarks: z.string().optional()
      })).min(2),
      method: z.enum(['HPC', 'RISE_FALL']).default('HPC'),
      order: z.enum(['1ST_ORDER_PRECISE', '2ND_ORDER_ENGINEERING', '3RD_ORDER_TOPO']).default('2ND_ORDER_ENGINEERING')
    },
    annotations: READ_ONLY
  }, safe(({ startRL, closingRL, rows, method, order }) => {
    return ok(computeLevelingReduction(startRL, closingRL, rows.map((r, i) => ({ id: String(i + 1), ...r })), method, order));
  }));

  server.registerTool('resection', {
    title: 'Resection (find the instrument station)',
    description:
      'Coordinates of an occupied station from observations to known controls. ' +
      'method "bearings": Tienstra three-point resection from 3 controls and 3 observed bearings. ' +
      'method "distances": trilateration from 2 or 3 controls and measured distances.',
    inputSchema: {
      method: z.enum(['bearings', 'distances']),
      stationId: z.string().default('STN'),
      controls: z.array(pointSchema).min(2).max(3),
      bearings: z.array(angleSchema).length(3).optional().describe('For "bearings": observed bearing to each control'),
      distances: z.array(z.number().positive()).min(2).max(3).optional().describe('For "distances": measured distance to each control')
    },
    annotations: READ_ONLY
  }, safe(({ method, stationId, controls, bearings, distances }) => {
    const c = controls.map(pt);
    if (method === 'bearings') {
      if (c.length !== 3 || !bearings) return fail('Bearing resection needs exactly 3 controls and 3 bearings.');
      return ok(computeTienstraResection(stationId, c[0], c[1], c[2], deg(bearings[0]), deg(bearings[1]), deg(bearings[2])));
    }
    if (!distances || distances.length !== c.length) return fail('Give one distance per control.');
    return ok(computeDistanceResection(stationId, c[0], c[1], distances[0], distances[1], c[2], distances[2]));
  }));

  server.registerTool('intersection', {
    title: 'Intersection',
    description:
      'New point(s) from two known points. method "bearing_bearing": bearing from each. ' +
      '"distance_distance": distance from each (two solutions). "bearing_distance": bearing from p1, distance from p2.',
    inputSchema: {
      method: z.enum(['bearing_bearing', 'distance_distance', 'bearing_distance']),
      pointId: z.string().default('X'),
      p1: pointSchema,
      p2: pointSchema,
      bearing1: angleSchema.optional(),
      bearing2: angleSchema.optional(),
      distance1: z.number().positive().optional(),
      distance2: z.number().positive().optional()
    },
    annotations: READ_ONLY
  }, safe(({ method, pointId, p1, p2, bearing1, bearing2, distance1, distance2 }) => {
    if (method === 'bearing_bearing') {
      if (bearing1 === undefined || bearing2 === undefined) return fail('Give bearing1 and bearing2.');
      return ok(computeBearingBearingIntersection(pointId, pt(p1), deg(bearing1), pt(p2), deg(bearing2)));
    }
    if (method === 'distance_distance') {
      if (distance1 === undefined || distance2 === undefined) return fail('Give distance1 and distance2.');
      return ok(computeDistanceDistanceIntersection(pointId, pt(p1), distance1, pt(p2), distance2));
    }
    if (bearing1 === undefined || distance2 === undefined) return fail('Give bearing1 (from p1) and distance2 (from p2).');
    return ok(computeBearingDistanceIntersection(pointId, pt(p1), deg(bearing1), pt(p2), distance2));
  }));

  server.registerTool('setout', {
    title: 'Setting-out schedule',
    description: 'Bearing, horizontal distance and (if levels are given) vertical angle and slope distance from an instrument station to each design point.',
    inputSchema: {
      station: z.object({
        stationId: z.string(), easting: z.number(), northing: z.number(),
        elevation: z.number().default(0), instrumentHeight: z.number().default(0)
      }),
      designPoints: z.array(z.object({
        pointId: z.string(), easting: z.number(), northing: z.number(),
        elevation: z.number().nullable().optional(), targetHeight: z.number().optional(), notes: z.string().optional()
      })).min(1)
    },
    annotations: READ_ONLY
  }, safe(({ station, designPoints }) => {
    return ok(computeSetout(station, designPoints.map((d, i) => ({ id: String(i + 1), ...d }))));
  }));

  // ── Parcels and areas ─────────────────────────────────────────────────────

  server.registerTool('compute_parcels', {
    title: 'Compute plots (area, perimeter, legs)',
    description: 'For each plot (beacons in boundary order): area in m², hectares, acres and plots, perimeter, closure, and the bearing/distance of every boundary leg.',
    inputSchema: {
      points: z.array(pointSchema).min(3),
      parcels: z.array(parcelSchema).min(1),
      features: z.array(featureSchema).optional().describe('Site features (buildings…) to report with footprint, host plot, setback and encroachment'),
      plotSizeSqm: z.number().positive().default(DEFAULT_PLOT_SQM).describe('Size of one "plot" in m² (default 60 ft × 120 ft = 668.9 m²)')
    },
    annotations: READ_ONLY
  }, safe(({ points, parcels, features, plotSizeSqm }) => {
    const pts = points.map(pt);
    const list = toParcels(parcels);
    checkPointRefs(pts, list);
    const taken = new Set<string>();
    const feats = (features ?? []).map(f => { const x = toFeature(f, taken); taken.add(x.id); return x; });
    checkFeatureRefs(pts, feats);
    const plots = list.map(parcel => {
      const r = computeParcel(parcel, pts);
      if (!r) return { plotNumber: parcel.plotNumber, error: 'Not enough valid beacons to form a polygon.' };
      return {
        plotNumber: parcel.plotNumber,
        ownerName: parcel.ownerName,
        area: {
          sqm: round(r.areaSquareMeters, 3), ha: round(r.areaHectares, 6),
          acre: round(sqmTo(r.areaSquareMeters, 'acre', plotSizeSqm), 4),
          plots: round(sqmTo(r.areaSquareMeters, 'plot', plotSizeSqm), 3)
        },
        perimeter: round(r.perimeter, 3),
        isClosed: r.isClosed,
        closureMisclose: round(r.closureMisclose, 4),
        legs: r.legs.map(l => ({
          from: l.fromPoint.id, to: l.toPoint.id, bearingDms: l.bearing.formatted,
          bearingDeg: round(l.bearing.decimalDegrees, 6), distance: round(l.distance, 3)
        }))
      };
    });
    return ok(feats.length ? { plots, features: feats.map(f => featureReport(f, pts, list)) } : plots);
  }));

  server.registerTool('subdivide_parcel', {
    title: 'Subdivide a plot',
    description:
      'Split a plot into two so that part A has the target area. method "PARALLEL": cut line parallel to the edge ' +
      'starting at vertex referenceEdgeIndex. method "PIVOT": cut line swings about the beacon pivotPointId. Returns both child plots and the new beacons.',
    inputSchema: {
      points: z.array(pointSchema).min(3),
      parcel: parcelSchema,
      method: z.enum(['PARALLEL', 'PIVOT']),
      targetArea: z.number().positive(),
      targetAreaUnit: areaUnitSchema.default('sqm'),
      referenceEdgeIndex: z.number().int().min(0).optional(),
      pivotPointId: z.string().optional(),
      childAName: z.string().optional(),
      childBName: z.string().optional()
    },
    annotations: READ_ONLY
  }, safe(({ points, parcel, method, targetArea, targetAreaUnit, referenceEdgeIndex, pivotPointId, childAName, childBName }) => {
    const pts = points.map(pt);
    const [parent] = toParcels([parcel]);
    checkPointRefs(pts, [parent]);
    const r = computeSubdivision({
      parentParcel: parent, allPoints: pts, method,
      targetAreaSqM: toSqm(targetArea, targetAreaUnit as AreaUnit, DEFAULT_PLOT_SQM),
      referenceEdgeIndex, pivotPointId, childAName, childBName
    });
    return ok({
      methodUsed: r.methodUsed,
      targetAreaSqm: round(r.targetAreaSqM, 3),
      actualAreaASqm: round(r.actualAreaASqM, 3),
      actualAreaBSqm: round(r.actualAreaBSqM, 3),
      areaResidualSqm: round(r.areaResidualSqM, 4),
      childA: r.childParcelA,
      childB: r.childParcelB,
      newBeacons: r.newBeacons.map(b => ({ ...b, easting: round(b.easting, 3), northing: round(b.northing, 3) }))
    });
  }));

  server.registerTool('convert_area', {
    title: 'Convert area units',
    description: 'Convert an area between m², hectares, acres, square feet and plots (Nigerian plot, default 60 ft × 120 ft).',
    inputSchema: {
      value: z.number().nonnegative(),
      unit: areaUnitSchema,
      plotSizeSqm: z.number().positive().default(DEFAULT_PLOT_SQM)
    },
    annotations: READ_ONLY
  }, safe(({ value, unit, plotSizeSqm }) => {
    const sqm = toSqm(value, unit as AreaUnit, plotSizeSqm);
    const out: Record<string, { value: number; label: string }> = {};
    for (const u of ['sqm', 'ha', 'acre', 'sqft', 'plot'] as AreaUnit[]) {
      out[u] = { value: round(sqmTo(sqm, u, plotSizeSqm), 6), label: AREA_UNIT_LABEL[u] };
    }
    return ok(out);
  }));

  server.registerTool('shape_area', {
    title: 'Area of a simple shape',
    description:
      'Area (and perimeter where defined) of a simple figure, inputs in metres. rectangle: [length, width]; ' +
      'triangle: [base, height]; trapezoid: [side a, side b, height]; circle: [radius]; triangle3: [a, b, c] three sides.',
    inputSchema: {
      shape: z.enum(['rectangle', 'triangle', 'trapezoid', 'circle', 'triangle3']),
      values: z.array(z.number().nonnegative()).min(1).max(3)
    },
    annotations: READ_ONLY
  }, safe(({ shape, values }) => {
    const r = shapeArea(shape, values);
    return ok({ ...r, ha: r.areaSqm / 10000, plots: r.areaSqm / DEFAULT_PLOT_SQM });
  }));

  server.registerTool('convert_angle', {
    title: 'Convert angles',
    description: 'Convert between decimal degrees and degrees-minutes-seconds.',
    inputSchema: { angle: angleSchema },
    annotations: READ_ONLY
  }, safe(({ angle }) => {
    const d = deg(angle);
    return ok({ decimalDegrees: round(d, 8), dms: toDms(d, 2).text, components: decimalToDMS(((d % 360) + 360) % 360) });
  }));

  // ── Datums and sheets ─────────────────────────────────────────────────────

  server.registerTool('transform_coordinates', {
    title: 'Transform Minna ↔ WGS84',
    description:
      'Convert Minna datum (Clarke 1880) UTM grid coordinates to WGS84 latitude/longitude and WGS84 UTM, or the reverse. ' +
      'Uses the standard 3-parameter Nigeria shift (dX −92, dY −93, dZ +122). Expect metre-level accuracy, not cadastral accuracy.',
    inputSchema: {
      direction: z.enum(['minna_to_wgs84', 'wgs84_to_minna']),
      points: z.array(z.object({
        id: z.string(),
        easting: z.number().optional(), northing: z.number().optional(), elevation: z.number().optional(),
        latDeg: z.number().optional(), lonDeg: z.number().optional(), height: z.number().optional()
      })).min(1).max(500),
      utmZone: z.union([z.literal(31), z.literal(32), z.literal(33)]).default(32).describe('UTM zone of the Minna grid: 31, 32 or 33')
    },
    annotations: READ_ONLY
  }, safe(({ direction, points, utmZone }) => {
    if (direction === 'minna_to_wgs84') {
      return ok(points.map(p => {
        if (p.easting === undefined || p.northing === undefined) throw new Error(`Point ${p.id} needs easting and northing.`);
        return minnaGridToWGS84({ id: p.id, easting: p.easting, northing: p.northing, elevation: p.elevation }, utmZone);
      }));
    }
    return ok(points.map(p => {
      if (p.latDeg === undefined || p.lonDeg === undefined) throw new Error(`Point ${p.id} needs latDeg and lonDeg.`);
      return wgs84ToMinnaGrid({ id: p.id, latDeg: p.latDeg, lonDeg: p.lonDeg, height: p.height }, utmZone);
    }));
  }));

  server.registerTool('cadastral_sheets', {
    title: 'Cadastral sheet index',
    description: 'Nigerian cadastral sheet numbers covering a grid coordinate, at the standard plan scales.',
    inputSchema: { easting: z.number(), northing: z.number() },
    annotations: READ_ONLY
  }, safe(({ easting, northing }) => ok(determineCadastralSheets(easting, northing))));

  server.registerTool('parse_coordinates', {
    title: 'Parse a coordinate list',
    description:
      'Turn pasted text (CSV, TSV, space-separated or SurvPack format: id, easting, northing[, elevation][, code]) into points ' +
      'that the other tools accept. Duplicate ids are renamed and reported.',
    inputSchema: { text: z.string().min(1).max(500_000) },
    annotations: READ_ONLY
  }, safe(({ text }) => ok(parseCoordinatesText(text))));

  // ── Exports ───────────────────────────────────────────────────────────────

  const exportInput = {
    projectId: z.string().optional().describe('Use a saved cloud project; or pass points/parcels/project directly'),
    points: z.array(pointSchema).optional(),
    parcels: z.array(parcelSchema).optional(),
    project: projectSchema.optional(),
    features: z.array(featureSchema).optional().describe('Site features to include (when not using projectId)')
  };

  /** Points, plots and title block, from a saved project or from the arguments. */
  async function exportData(a: { projectId?: string; points?: PointInput[]; parcels?: ParcelInput[]; project?: ProjectInput; features?: z.infer<typeof featureSchema>[] }): Promise<{ pts: CoordinatePoint[]; list: Parcel[]; meta: ProjectMetadata; feats: SiteFeature[] }> {
    if (a.projectId) {
      const { data, error } = await auth.db.from('projects').select('bundle,deleted_at').eq('id', a.projectId).maybeSingle();
      if (error) throw new Error(error.message);
      if (!data || data.deleted_at) throw new Error(`No project with id "${a.projectId}" in your library.`);
      const b = data.bundle as { project: ProjectMetadata; points: CoordinatePoint[]; parcels: Parcel[]; features?: unknown };
      return { pts: b.points, list: b.parcels, feats: sanitizeFeatures(b.features), meta: { ...toProject(undefined), ...b.project, ...(a.project ?? {}) } as ProjectMetadata };
    }
    if (!a.points?.length) throw new Error('Give a projectId, or the points to export.');
    const pts = a.points.map(pt);
    const list = toParcels(a.parcels ?? []);
    checkPointRefs(pts, list);
    const taken = new Set<string>();
    const feats = (a.features ?? []).map(f => { const x = toFeature(f, taken); taken.add(x.id); return x; });
    checkFeatureRefs(pts, feats);
    return { pts, list, feats, meta: toProject(a.project) };
  }

  server.registerTool('export_csv', {
    title: 'Export CSV',
    description:
      'CSV text for a coordinate list ("coordinates"), a plot area schedule ("parcel_schedule") or a plot/beacon manifest ("parcel_manifest"). Free on every plan.',
    inputSchema: { kind: z.enum(['coordinates', 'parcel_schedule', 'parcel_manifest']), ...exportInput },
    annotations: READ_ONLY
  }, safe(async (a) => {
    const { kind } = a;
    const { pts, list, feats } = await exportData(a);
    const csv = kind === 'coordinates' ? exportCoordinatesToCSV(pts, feats)
      : kind === 'parcel_schedule' ? exportParcelScheduleToCSV(list, pts)
      : exportParcelManifestToCSV(list, pts);
    return {
      content: [
        { type: 'text', text: `${kind}.csv (${csv.length} bytes)` },
        { type: 'resource', resource: { uri: `sealedplan://export/${kind}.csv`, mimeType: 'text/csv', text: csv } }
      ]
    };
  }));

  server.registerTool('export_cad', {
    title: 'Export to AutoCAD (DXF or script)',
    description:
      'AutoCAD R12 DXF drawing ("dxf"), an AutoCAD command script that draws the survey ("scr"), or a script that draws the ' +
      'Title Deed Plan sheet ("tdp_scr"). Pro and Firm plans.',
    inputSchema: {
      format: z.enum(['dxf', 'scr', 'tdp_scr']),
      ...exportInput,
      pageSize: z.enum(['a4', 'a3', 'legal']).default('a4').describe('tdp_scr only'),
      orientation: z.enum(['portrait', 'landscape']).default('portrait').describe('tdp_scr only')
    },
    annotations: READ_ONLY
  }, safe(async (a) => {
    const { format, pageSize, orientation } = a;
    const denied = await requirePro('CAD export');
    if (denied) return denied;
    const { pts, list, meta, feats } = await exportData(a);
    const body = format === 'dxf' ? generateDXF(meta, pts, list, feats)
      : format === 'scr' ? generateAutoCADScript(meta, pts, list, feats)
      : generateTdpAutoCADScript(meta, pts, list, { pageSize, orientation });
    const ext = format === 'dxf' ? 'dxf' : 'scr';
    const name = `${(meta.code || 'sealedplan').replace(/[^\w.-]+/g, '_')}${format === 'tdp_scr' ? '_tdp' : ''}.${ext}`;
    return {
      content: [
        { type: 'text', text: `${name} (${body.length} bytes)` },
        { type: 'resource', resource: { uri: `sealedplan://export/${name}`, mimeType: ext === 'dxf' ? 'image/vnd.dxf' : 'text/plain', text: body } }
      ]
    };
  }));

  server.registerTool('generate_plan_pdf', {
    title: 'Generate a survey plan PDF',
    description:
      'Vector PDF of a Title Deed Plan ("title_deed_plan") or a coordinate schedule ("coordinate_schedule"). ' +
      'Agent-made PDFs are always unsealed drafts: the surveyor\'s seal and signature are never added here, ' +
      'the surveyor seals the plan in the SealedPlan app after checking it. Pro and Firm plans.',
    inputSchema: {
      kind: z.enum(['title_deed_plan', 'coordinate_schedule']),
      ...exportInput,
      planType: z.enum(['single_plot', 'selected_plots', 'layout']).default('layout'),
      plotNumbers: z.array(z.string()).optional().describe('Which plots to draw for single_plot / selected_plots'),
      pageSize: z.enum(['a4', 'a3', 'legal']).default('a4'),
      orientation: z.enum(['portrait', 'landscape']).default('portrait'),
      scale: z.number().positive().optional().describe('Scale denominator; omit to fit the sheet'),
      showCoordinateTable: z.boolean().default(true),
      showGridCrosses: z.boolean().default(true),
      planHeader: z.object({
        owner: z.string().optional().describe('"Plan shewing property said to belong to" name; defaults to the plot owner or client'),
        locality: z.string().optional().describe('e.g. street and area; defaults to the project location'),
        lgaState: z.string().optional().describe('e.g. "Egbeda Local Government, Oyo State"'),
        origin: z.string().optional().describe('Origin / datum line, e.g. the control beacon used')
      }).optional()
    },
    annotations: READ_ONLY
  }, safe(async (a) => {
    const denied = await requirePro('PDF plan generation');
    if (denied) return denied;
    const { pts, list, meta } = await exportData(a);
    if (a.kind === 'title_deed_plan' && list.length === 0) return fail('A Title Deed Plan needs at least one plot.');
    const p = await profile();
    const selected = a.plotNumbers?.length
      ? list.filter(x => a.plotNumbers!.includes(x.plotNumber)).map(x => x.id)
      : list.map(x => x.id);
    const common = {
      pageSize: a.pageSize, orientation: a.orientation, planType: a.planType,
      scaleRatio: a.scale, selectedParcelId: selected[0], selectedParcelIds: selected,
      showCoordinateTable: a.showCoordinateTable, showSealBox: true, showGridCrosses: a.showGridCrosses,
      showAdjoiningLabels: false,
      // Name and SURCON number come from the signed-in profile; seal and signature images are deliberately left out.
      surconNumber: meta.surveyorNumber || p?.surcon_number || undefined,
      surveyorName: meta.surveyorName || p?.full_name || undefined,
      surveyorTitle: p?.title || undefined,
      // Only the header fields given; undefined keys would blank the defaults when spread.
      layout: a.planHeader ? Object.fromEntries(Object.entries({
        clientName: a.planHeader.owner, locationLocality: a.planHeader.locality,
        locationLgaState: a.planHeader.lgaState, originDatumName: a.planHeader.origin
      }).filter(([, v]) => v)) as unknown as TdpLayoutArrangement : undefined
    };
    const doc = a.kind === 'title_deed_plan'
      ? generateTitleDeedPlanPDF(meta, pts, list, common)
      : generateCoordinateSchedulePDF(meta, pts, list, common, null, null);
    const pdf = Buffer.from(doc.output('arraybuffer')).toString('base64');
    const name = `${(meta.code || 'sealedplan').replace(/[^\w.-]+/g, '_')}_${a.kind}.pdf`;
    return {
      content: [
        { type: 'text', text: `${name}: unsealed draft, ${Math.round(pdf.length * 0.75 / 1024)} KB. Open it in SealedPlan to check, seal and sign.` },
        { type: 'resource', resource: { uri: `sealedplan://export/${name}`, mimeType: 'application/pdf', blob: pdf } }
      ]
    };
  }));
}
