/**
 * Site features: buildings, rocks, trees, wells, fences and so on.
 *
 * Features are NOT plots. Their vertices reference CoordinatePoints (normally with
 * role 'detail'), the same way parcels reference beacons, so the coordinate table,
 * CSV import, undo, compare and the MCP point tools keep working unchanged.
 *
 * Pure TypeScript (no React, no DOM). Imported by the API, so keep `.js` specifiers.
 */
import type { CoordinatePoint, Parcel, SiteFeature, FeatureKind, FeatureGeometry, PointRole } from '../types.js';

// ─── Kinds ───────────────────────────────────────────────────────────────────

export interface FeatureKindInfo {
  kind: FeatureKind;
  label: string;
  /** Geometry used when nothing else decides it. */
  defaultGeometry: FeatureGeometry;
  /** Outline / symbol colour on the dark canvas. */
  color: string;
  /** CAD layer name for DXF/SCR. */
  cadLayer: string;
}

export const FEATURE_KINDS: FeatureKindInfo[] = [
  { kind: 'building', label: 'Building', defaultGeometry: 'polygon', color: '#f59e0b', cadLayer: 'FEAT_BUILDING' },
  { kind: 'structure', label: 'Structure', defaultGeometry: 'polygon', color: '#fb923c', cadLayer: 'FEAT_STRUCTURE' },
  { kind: 'wall', label: 'Wall', defaultGeometry: 'polyline', color: '#e2e8f0', cadLayer: 'FEAT_WALL' },
  { kind: 'fence', label: 'Fence', defaultGeometry: 'polyline', color: '#a3a3a3', cadLayer: 'FEAT_FENCE' },
  { kind: 'rock', label: 'Rock', defaultGeometry: 'polygon', color: '#a8a29e', cadLayer: 'FEAT_ROCK' },
  { kind: 'tree', label: 'Tree', defaultGeometry: 'point', color: '#22c55e', cadLayer: 'FEAT_TREE' },
  { kind: 'well', label: 'Well', defaultGeometry: 'point', color: '#38bdf8', cadLayer: 'FEAT_WELL' },
  { kind: 'pole', label: 'Pole', defaultGeometry: 'point', color: '#facc15', cadLayer: 'FEAT_POLE' },
  { kind: 'road', label: 'Road', defaultGeometry: 'polyline', color: '#94a3b8', cadLayer: 'FEAT_ROAD' },
  { kind: 'drain', label: 'Drain', defaultGeometry: 'polyline', color: '#0ea5e9', cadLayer: 'FEAT_DRAIN' },
  { kind: 'water', label: 'Water', defaultGeometry: 'polygon', color: '#3b82f6', cadLayer: 'FEAT_WATER' },
  { kind: 'other', label: 'Other', defaultGeometry: 'polygon', color: '#c084fc', cadLayer: 'FEAT_OTHER' }
];

const KIND_MAP = new Map(FEATURE_KINDS.map(k => [k.kind, k]));

export function featureKindInfo(kind: FeatureKind | string | undefined): FeatureKindInfo {
  return KIND_MAP.get(kind as FeatureKind) || KIND_MAP.get('other')!;
}

export function isFeatureKind(v: unknown): v is FeatureKind {
  return typeof v === 'string' && KIND_MAP.has(v as FeatureKind);
}

/** Layer name for detail points in DXF/SCR. */
export const DETAIL_POINT_CAD_LAYER = 'DETAIL_PTS';

// ─── Point roles ─────────────────────────────────────────────────────────────

export function pointRole(p: Pick<CoordinatePoint, 'role' | 'isControl'>): PointRole {
  if (p.role === 'beacon' || p.role === 'control' || p.role === 'detail') return p.role;
  return p.isControl ? 'control' : 'beacon';
}

export function isDetailPoint(p: Pick<CoordinatePoint, 'role' | 'isControl'>): boolean {
  return pointRole(p) === 'detail';
}

/** Beacons and control points: everything that is not a detail point. */
export function beaconPoints<T extends Pick<CoordinatePoint, 'role' | 'isControl'>>(points: T[]): T[] {
  return points.filter(p => !isDetailPoint(p));
}

// ─── Geometry helpers ────────────────────────────────────────────────────────

export interface XY { x: number; y: number }

const toXY = (p: { easting: number; northing: number }): XY => ({ x: p.easting, y: p.northing });

/** Vertices of a feature in order, skipping ids that are missing from `points`. */
export function featureVertices(feature: Pick<SiteFeature, 'pointIds'>, points: CoordinatePoint[]): CoordinatePoint[] {
  const map = new Map(points.map(p => [p.id, p]));
  const out: CoordinatePoint[] = [];
  for (const id of feature.pointIds) {
    const p = map.get(id);
    if (p) out.push(p);
  }
  return out;
}

/** Signed shoelace area (positive = anticlockwise in E/N). */
export function signedArea(v: XY[]): number {
  if (v.length < 3) return 0;
  let s = 0;
  for (let i = 0; i < v.length; i++) {
    const a = v[i], b = v[(i + 1) % v.length];
    s += a.x * b.y - b.x * a.y;
  }
  return s / 2;
}

/** Shoelace area of the ring as entered (same formula the plots use). */
export function ringArea(v: XY[]): number {
  return Math.abs(signedArea(v));
}

export function pathLength(v: XY[], closed: boolean): number {
  let s = 0;
  const n = v.length;
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const a = v[i], b = v[(i + 1) % n];
    s += Math.hypot(b.x - a.x, b.y - a.y);
  }
  return n < 2 ? 0 : s;
}

/** Area-weighted centroid for polygons; vertex mean otherwise. */
export function centroid(v: XY[]): XY {
  if (v.length === 0) return { x: 0, y: 0 };
  const a = signedArea(v);
  if (v.length >= 3 && Math.abs(a) > 1e-9) {
    let cx = 0, cy = 0;
    for (let i = 0; i < v.length; i++) {
      const p = v[i], q = v[(i + 1) % v.length];
      const f = p.x * q.y - q.x * p.y;
      cx += (p.x + q.x) * f;
      cy += (p.y + q.y) * f;
    }
    return { x: cx / (6 * a), y: cy / (6 * a) };
  }
  return { x: v.reduce((s, p) => s + p.x, 0) / v.length, y: v.reduce((s, p) => s + p.y, 0) / v.length };
}

const cross = (o: XY, a: XY, b: XY) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

function onSegment(p: XY, a: XY, b: XY, eps: number): boolean {
  return Math.min(a.x, b.x) - eps <= p.x && p.x <= Math.max(a.x, b.x) + eps &&
    Math.min(a.y, b.y) - eps <= p.y && p.y <= Math.max(a.y, b.y) + eps;
}

/** True when segments ab and cd share at least one point. */
export function segmentsIntersect(a: XY, b: XY, c: XY, d: XY, eps = 1e-9): boolean {
  const d1 = cross(c, d, a), d2 = cross(c, d, b), d3 = cross(a, b, c), d4 = cross(a, b, d);
  if (((d1 > eps && d2 < -eps) || (d1 < -eps && d2 > eps)) && ((d3 > eps && d4 < -eps) || (d3 < -eps && d4 > eps))) return true;
  if (Math.abs(d1) <= eps && onSegment(a, c, d, eps)) return true;
  if (Math.abs(d2) <= eps && onSegment(b, c, d, eps)) return true;
  if (Math.abs(d3) <= eps && onSegment(c, a, b, eps)) return true;
  if (Math.abs(d4) <= eps && onSegment(d, a, b, eps)) return true;
  return false;
}

/**
 * True when a closed ring crosses or touches itself (any two non-adjacent edges meet).
 * Returns the first crossing pair of edge indices for messages.
 */
export function findSelfIntersection(v: XY[]): [number, number] | null {
  const n = v.length;
  if (n < 4) return null;
  for (let i = 0; i < n; i++) {
    const a = v[i], b = v[(i + 1) % n];
    for (let j = i + 1; j < n; j++) {
      // skip adjacent edges (they share a vertex)
      if (j === i || j === i + 1 || (i === 0 && j === n - 1)) continue;
      const c = v[j], d = v[(j + 1) % n];
      if (segmentsIntersect(a, b, c, d)) return [i, j];
    }
  }
  return null;
}

export function polygonSelfIntersects(v: XY[]): boolean {
  return findSelfIntersection(v) !== null;
}

/**
 * Re-orders point ids by angle around their mean position, which turns a "bow-tie"
 * entry order of a convex-ish outline into a simple ring. Never applied automatically.
 */
export function orderIdsAroundCentroid(ids: string[], points: CoordinatePoint[]): string[] {
  const map = new Map(points.map(p => [p.id, p]));
  const pts = ids.map(id => map.get(id)).filter(Boolean) as CoordinatePoint[];
  if (pts.length < 3) return ids.slice();
  const cx = pts.reduce((s, p) => s + p.easting, 0) / pts.length;
  const cy = pts.reduce((s, p) => s + p.northing, 0) / pts.length;
  const withAngle = pts.map(p => ({ id: p.id, a: Math.atan2(p.northing - cy, p.easting - cx) }));
  withAngle.sort((p, q) => q.a - p.a); // clockwise, the usual survey order
  // Keep the original first vertex first so labels stay familiar.
  const start = withAngle.findIndex(w => w.id === pts[0].id);
  return [...withAngle.slice(start), ...withAngle.slice(0, start)].map(w => w.id);
}

export function pointInPolygon(p: XY, poly: XY[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** Ear-clipping triangulation of a simple polygon. Returns [] when it fails. */
export function triangulate(poly: XY[]): XY[][] {
  const n = poly.length;
  if (n < 3) return [];
  const pts = signedArea(poly) < 0 ? poly.slice().reverse() : poly.slice(); // make anticlockwise
  const idx = pts.map((_, i) => i);
  const tris: XY[][] = [];
  let guard = 0;
  while (idx.length > 3 && guard++ < n * n) {
    let clipped = false;
    for (let k = 0; k < idx.length; k++) {
      const i0 = idx[(k + idx.length - 1) % idx.length], i1 = idx[k], i2 = idx[(k + 1) % idx.length];
      const a = pts[i0], b = pts[i1], c = pts[i2];
      if (cross(a, b, c) <= 1e-12) continue; // reflex or degenerate
      let contains = false;
      for (const j of idx) {
        if (j === i0 || j === i1 || j === i2) continue;
        const p = pts[j];
        if (cross(a, b, p) >= -1e-12 && cross(b, c, p) >= -1e-12 && cross(c, a, p) >= -1e-12) { contains = true; break; }
      }
      if (contains) continue;
      tris.push([a, b, c]);
      idx.splice(k, 1);
      clipped = true;
      break;
    }
    if (!clipped) {
      // Degenerate (collinear) vertices: drop one and continue.
      idx.splice(0, 1);
    }
  }
  if (idx.length === 3) tris.push([pts[idx[0]], pts[idx[1]], pts[idx[2]]]);
  return tris;
}

/** Sutherland–Hodgman: clip any polygon `subject` by a convex polygon `clip`. */
function clipByConvex(subject: XY[], clip: XY[]): XY[] {
  const ccw = signedArea(clip) > 0;
  let output = subject;
  for (let i = 0; i < clip.length && output.length > 0; i++) {
    const a = clip[i], b = clip[(i + 1) % clip.length];
    const inside = (p: XY) => (ccw ? cross(a, b, p) : -cross(a, b, p)) >= -1e-12;
    const input = output;
    output = [];
    for (let j = 0; j < input.length; j++) {
      const cur = input[j], prev = input[(j + input.length - 1) % input.length];
      const curIn = inside(cur), prevIn = inside(prev);
      if (curIn) {
        if (!prevIn) output.push(lineIntersection(prev, cur, a, b));
        output.push(cur);
      } else if (prevIn) {
        output.push(lineIntersection(prev, cur, a, b));
      }
    }
  }
  return output;
}

function lineIntersection(p1: XY, p2: XY, p3: XY, p4: XY): XY {
  const den = (p1.x - p2.x) * (p3.y - p4.y) - (p1.y - p2.y) * (p3.x - p4.x);
  if (Math.abs(den) < 1e-15) return p2;
  const t = ((p1.x - p3.x) * (p3.y - p4.y) - (p1.y - p3.y) * (p3.x - p4.x)) / den;
  return { x: p1.x + t * (p2.x - p1.x), y: p1.y + t * (p2.y - p1.y) };
}

/**
 * Area shared by two simple polygons. Triangulates `a` and clips `b` by each triangle.
 * Returns null when either ring crosses itself (the answer would be meaningless).
 */
export function intersectionArea(a: XY[], b: XY[]): number | null {
  if (a.length < 3 || b.length < 3) return 0;
  if (polygonSelfIntersects(a) || polygonSelfIntersects(b)) return null;
  let total = 0;
  for (const tri of triangulate(a)) {
    const piece = clipByConvex(b, tri);
    if (piece.length >= 3) total += ringArea(piece);
  }
  return total;
}

function pointSegmentDistance(p: XY, a: XY, b: XY): number {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  let t = len2 > 0 ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

export function segmentDistance(a: XY, b: XY, c: XY, d: XY): number {
  if (segmentsIntersect(a, b, c, d)) return 0;
  return Math.min(pointSegmentDistance(a, c, d), pointSegmentDistance(b, c, d), pointSegmentDistance(c, a, b), pointSegmentDistance(d, a, b));
}

/** Smallest distance between the edges of two paths. */
export function minEdgeDistance(a: XY[], aClosed: boolean, b: XY[], bClosed: boolean): number {
  const edges = (v: XY[], closed: boolean) => {
    const out: [XY, XY][] = [];
    if (v.length === 1) out.push([v[0], v[0]]);
    for (let i = 0; i < (closed ? v.length : v.length - 1); i++) out.push([v[i], v[(i + 1) % v.length]]);
    return out;
  };
  let best = Infinity;
  for (const [p, q] of edges(a, aClosed)) for (const [r, s] of edges(b, bClosed)) best = Math.min(best, segmentDistance(p, q, r, s));
  return best;
}

// ─── Feature analysis ────────────────────────────────────────────────────────

export interface FeatureEncroachment {
  parcelId: string;
  plotNumber: string;
  /** Footprint area that lies inside this plot (m²). */
  overlapArea: number;
}

export interface FeatureAnalysis {
  featureId: string;
  vertexCount: number;
  /** Footprint area as entered (polygons only), m². */
  area: number | null;
  /** Perimeter for polygons, length for polylines. */
  length: number;
  centroid: XY | null;
  selfIntersects: boolean;
  /** The plot the feature sits in (contains its centroid, or has most of its footprint). */
  hostParcelId: string | null;
  hostPlotNumber: string | null;
  /** Shortest distance from the feature to its host plot's boundary (m). 0 when it crosses it. */
  setback: number | null;
  /** True when the footprint crosses a plot boundary. */
  encroaches: boolean;
  /** Plots the footprint overlaps, with the area inside each. Only filled when it crosses a boundary. */
  encroachments: FeatureEncroachment[];
  /** Footprint area outside the host plot (m²), when it encroaches. */
  areaOutsideHost: number | null;
}

export function effectiveGeometry(feature: Pick<SiteFeature, 'geometry' | 'pointIds'>, vertexCount = feature.pointIds.length): FeatureGeometry {
  if (vertexCount <= 1) return 'point';
  if (vertexCount === 2) return 'polyline';
  return feature.geometry;
}

export function analyseFeature(feature: SiteFeature, points: CoordinatePoint[], parcels: Parcel[] = []): FeatureAnalysis {
  const verts = featureVertices(feature, points).map(toXY);
  const geom = effectiveGeometry(feature, verts.length);
  const isPoly = geom === 'polygon' && verts.length >= 3;
  const self = isPoly ? polygonSelfIntersects(verts) : false;
  const result: FeatureAnalysis = {
    featureId: feature.id,
    vertexCount: verts.length,
    area: isPoly ? ringArea(verts) : null,
    length: pathLength(verts, isPoly),
    centroid: verts.length ? centroid(verts) : null,
    selfIntersects: self,
    hostParcelId: null,
    hostPlotNumber: null,
    setback: null,
    encroaches: false,
    encroachments: [],
    areaOutsideHost: null
  };
  if (!verts.length || !parcels.length) return result;

  const parcelRings = parcels
    .map(p => ({ parcel: p, ring: featureVertices(p, points).map(toXY) }))
    .filter(r => r.ring.length >= 3);

  // Host plot: the one containing the centroid; otherwise the one sharing most of the footprint.
  let host = parcelRings.find(r => result.centroid && pointInPolygon(result.centroid, r.ring)) || null;
  const overlaps: FeatureEncroachment[] = [];
  if (isPoly && !self) {
    for (const r of parcelRings) {
      const ov = intersectionArea(verts, r.ring);
      if (ov !== null && ov > 1e-4) overlaps.push({ parcelId: r.parcel.id, plotNumber: r.parcel.plotNumber, overlapArea: ov });
    }
    if (!host && overlaps.length) {
      const best = overlaps.reduce((m, o) => (o.overlapArea > m.overlapArea ? o : m));
      host = parcelRings.find(r => r.parcel.id === best.parcelId) || null;
    }
  }
  if (!host) return result;
  result.hostParcelId = host.parcel.id;
  result.hostPlotNumber = host.parcel.plotNumber;

  // Crossing test: any feature edge meets a host boundary edge, or a vertex lies outside the host.
  const crossesEdge = minEdgeDistance(verts, isPoly, host.ring, true) < 1e-6;
  const vertexOutside = verts.some(v => !pointInPolygon(v, host!.ring));
  result.encroaches = crossesEdge && vertexOutside;
  result.setback = crossesEdge ? 0 : minEdgeDistance(verts, isPoly, host.ring, true);

  if (result.encroaches && isPoly && !self && result.area !== null) {
    result.encroachments = overlaps;
    const inside = overlaps.find(o => o.parcelId === host!.parcel.id)?.overlapArea ?? 0;
    result.areaOutsideHost = Math.max(0, result.area - inside);
  }
  return result;
}

// ─── Creating features ───────────────────────────────────────────────────────

const slug = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'feature';

export function uniqueFeatureId(base: string, existing: Iterable<{ id: string }>): string {
  const taken = new Set(Array.from(existing, f => f.id.toLowerCase()));
  let id = `feat_${slug(base)}`;
  let n = 2;
  while (taken.has(id.toLowerCase())) id = `feat_${slug(base)}_${n++}`;
  return id;
}

/** Marks the given point ids as detail points (returns a new array; others untouched). */
export function markAsDetail(points: CoordinatePoint[], ids: Iterable<string>): CoordinatePoint[] {
  const set = new Set(ids);
  return points.map(p => (set.has(p.id) && p.role !== 'detail' ? { ...p, role: 'detail' as const, isControl: false } : p));
}

export interface GroupByCodeOptions {
  /** Point code to match, case-insensitive. Default 'BLDG'. */
  code?: string;
  /** Kind for the new features. Default 'building'. */
  kind?: FeatureKind;
  /** Features already in the project (ids stay unique; a feature with the same name and kind is replaced). */
  existingFeatures?: SiteFeature[];
}

export interface GroupByCodeResult {
  features: SiteFeature[];
  points: CoordinatePoint[];
  created: SiteFeature[];
  /** Point ids that matched the code but had no description, so could not be grouped. */
  skippedPointIds: string[];
}

/**
 * Every point with the given code and the same description becomes one feature, with
 * vertices in the order the points appear in the project (field-book order). The
 * matched points become detail points. Running it twice replaces, never duplicates.
 */
export function groupPointsIntoFeatures(points: CoordinatePoint[], opts: GroupByCodeOptions = {}): GroupByCodeResult {
  const code = (opts.code ?? 'BLDG').trim().toLowerCase();
  const kind: FeatureKind = opts.kind ?? 'building';
  const existing = opts.existingFeatures ?? [];
  const groups = new Map<string, { name: string; ids: string[] }>();
  const skipped: string[] = [];
  for (const p of points) {
    if ((p.code || '').trim().toLowerCase() !== code) continue;
    const name = (p.description || '').trim();
    if (!name) { skipped.push(p.id); continue; }
    const key = name.toLowerCase();
    if (!groups.has(key)) groups.set(key, { name, ids: [] });
    groups.get(key)!.ids.push(p.id);
  }
  const created: SiteFeature[] = [];
  const kept = existing.filter(f => !(f.kind === kind && groups.has(f.name.trim().toLowerCase())));
  const taken: { id: string }[] = [...kept];
  for (const g of groups.values()) {
    const prior = existing.find(f => f.kind === kind && f.name.trim().toLowerCase() === g.name.toLowerCase());
    const id = prior?.id ?? uniqueFeatureId(g.name, taken);
    const geometry: FeatureGeometry = g.ids.length >= 3 ? featureKindInfo(kind).defaultGeometry === 'polyline' ? 'polyline' : 'polygon' : g.ids.length === 2 ? 'polyline' : 'point';
    const f: SiteFeature = { ...(prior || {}), id, kind, name: g.name, geometry, pointIds: g.ids };
    taken.push(f);
    created.push(f);
  }
  const allIds = created.flatMap(f => f.pointIds);
  return { features: [...kept, ...created], points: markAsDetail(points, allIds), created, skippedPointIds: skipped };
}

export interface ConvertParcelResult {
  parcels: Parcel[];
  points: CoordinatePoint[];
  feature: SiteFeature;
  /** Beacons that no other plot uses and were turned into detail points. */
  detailPointIds: string[];
}

/** Turns a plot that was really a building (etc.) into a feature. Shared beacons stay beacons. */
export function convertParcelToFeature(
  parcelId: string,
  parcels: Parcel[],
  points: CoordinatePoint[],
  kind: FeatureKind = 'building',
  existingFeatures: SiteFeature[] = []
): ConvertParcelResult {
  const parcel = parcels.find(p => p.id === parcelId);
  if (!parcel) throw new Error(`Plot "${parcelId}" not found`);
  const others = parcels.filter(p => p.id !== parcelId);
  const used = new Set(others.flatMap(p => p.pointIds));
  const exclusive = parcel.pointIds.filter(id => !used.has(id));
  const name = parcel.ownerName?.trim() || `Plot ${parcel.plotNumber}`;
  const feature: SiteFeature = {
    id: uniqueFeatureId(name, existingFeatures),
    kind,
    name,
    geometry: parcel.pointIds.length >= 3 ? 'polygon' : parcel.pointIds.length === 2 ? 'polyline' : 'point',
    pointIds: parcel.pointIds.slice(),
    color: parcel.color
  };
  return { parcels: others, points: markAsDetail(points, exclusive), feature, detailPointIds: exclusive };
}

/**
 * Point ids used only by the given features (not by plots or other features), which
 * can safely be deleted with them.
 */
export function pointsOnlyUsedBy(featureIds: string[], features: SiteFeature[], parcels: Parcel[]): string[] {
  const drop = new Set(featureIds);
  const used = new Set<string>();
  for (const p of parcels) p.pointIds.forEach(id => used.add(id));
  for (const f of features) if (!drop.has(f.id)) f.pointIds.forEach(id => used.add(id));
  const out = new Set<string>();
  for (const f of features) if (drop.has(f.id)) f.pointIds.forEach(id => { if (!used.has(id)) out.add(id); });
  return Array.from(out);
}

/** Normalises features read from a file, the cloud or an agent. Drops anything unusable. */
export function sanitizeFeatures(raw: unknown): SiteFeature[] {
  if (!Array.isArray(raw)) return [];
  const out: SiteFeature[] = [];
  const seen = new Set<string>();
  for (const r of raw) {
    if (!r || typeof r !== 'object') continue;
    const f = r as any;
    const id = typeof f.id === 'string' && f.id.trim() ? f.id.trim() : null;
    if (!id || seen.has(id)) continue;
    const pointIds = Array.isArray(f.pointIds) ? f.pointIds.filter((x: unknown) => typeof x === 'string') : [];
    const kind: FeatureKind = isFeatureKind(f.kind) ? f.kind : 'other';
    const geometry: FeatureGeometry = f.geometry === 'point' || f.geometry === 'polyline' || f.geometry === 'polygon' ? f.geometry : featureKindInfo(kind).defaultGeometry;
    seen.add(id);
    out.push({
      id,
      kind,
      name: typeof f.name === 'string' ? f.name : id,
      geometry,
      pointIds,
      ...(f.attributes && typeof f.attributes === 'object' ? { attributes: f.attributes } : {}),
      ...(typeof f.color === 'string' ? { color: f.color } : {}),
      ...(f.hidden ? { hidden: true } : {})
    });
  }
  return out;
}

/** Removes vertex ids that no longer exist, and renames ids (e.g. after a beacon renumber). */
export function remapFeaturePointIds(features: SiteFeature[], rename: (id: string) => string | null): SiteFeature[] {
  return features.map(f => {
    const ids = f.pointIds.map(rename).filter((x): x is string => !!x);
    return ids.length === f.pointIds.length && ids.every((id, i) => id === f.pointIds[i]) ? f : { ...f, pointIds: ids };
  });
}

// ─── Layer defaults ──────────────────────────────────────────────────────────

/** Defaults for the optional feature/detail layer switches (older saved layer sets lack them). */
export const FEATURE_LAYER_DEFAULTS = {
  features: true,
  featureLabels: true,
  featureAreas: true,
  detailPoints: true,
  detailPointLabels: false
} as const;

export type FeatureLayerKey = keyof typeof FEATURE_LAYER_DEFAULTS;

export function featureLayerOn(layers: Partial<Record<FeatureLayerKey, boolean | undefined>>, key: FeatureLayerKey): boolean {
  const v = layers[key];
  return typeof v === 'boolean' ? v : FEATURE_LAYER_DEFAULTS[key];
}
