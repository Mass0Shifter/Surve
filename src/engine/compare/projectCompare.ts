/**
 * Compare Studio engine: compares two surveys of the same land (project A, the
 * reference, and project B, e.g. a re-survey or new GPS readings).
 *
 * Pure functions, no DOM. Runs in the app, the /view/ page and the MCP server
 * (Node ESM on Vercel), so imports keep their `.js` specifiers.
 *
 * Conventions
 * - Deltas are B − A (ΔN, ΔE in metres); shift = √(ΔN² + ΔE²); bearing of the
 *   shift is a whole-circle bearing from grid north.
 * - Areas are shoelace areas in the order the vertices were entered (same as plots).
 * - Points are matched by id (case-insensitive, trimmed) unless a manual pairing
 *   map says otherwise. Detail points (building corners etc.) are compared through
 *   their features, not as beacons.
 */

import type { CoordinatePoint, Parcel, SiteFeature } from '../types.js';
import { decimalToDMS } from '../formats.js';
import { featureVertices, effectiveGeometry, ringArea, pathLength, centroid, isDetailPoint, featureKindInfo } from '../features/siteFeatures.js';

export interface CompareSide {
  title?: string;
  points: CoordinatePoint[];
  parcels: Parcel[];
  features?: SiteFeature[];
}

export interface CompareOptions {
  /** Metres. A beacon within this shift counts as agreeing. Default 0.10. */
  tolerance?: number;
  /** Manual pairs: A point id → B point id (overrides id matching for those points). */
  pairs?: Record<string, string>;
}

export const DEFAULT_TOLERANCE = 0.1;

export type CompareClassification =
  | 'no significant change'
  | 'consistent shift'
  | 'shift + rotation/scale'
  | 'inconsistent: check individual beacons';

export interface PointDelta {
  idA: string;
  idB: string;
  manual: boolean;
  a: { easting: number; northing: number; elevation?: number };
  b: { easting: number; northing: number; elevation?: number };
  dN: number;
  dE: number;
  shift: number;
  /** Whole-circle bearing of the shift (degrees), null when there is no shift. */
  bearing: number | null;
  bearingDms: string;
  dRL: number | null;
  withinTolerance: boolean;
  /** Residual after removing the best common translation. */
  residualTranslation: number;
  /** Residual after the best 4-parameter Helmert (shift, rotation, scale). */
  residualHelmert: number | null;
  /** Shift is more than 3× the median shift: look at this beacon. */
  flagged: boolean;
}

export interface FitResult {
  dN: number;
  dE: number;
  rotationDeg?: number;
  rotationSeconds?: number;
  scale?: number;
  /** Scale error in parts per million. */
  scalePpm?: number;
  rms: number;
  maxResidual: number;
  maxResidualId: string | null;
}

export interface ParcelDelta {
  plot: string;
  inA: boolean;
  inB: boolean;
  areaA: number | null;
  areaB: number | null;
  dArea: number | null;
  dAreaPct: number | null;
  perimeterA: number | null;
  perimeterB: number | null;
  dPerimeter: number | null;
  verticesA: string[];
  verticesB: string[];
  /** Vertices whose position moved more than the tolerance. */
  movedVertices: string[];
  /** True when the plots use a different list of beacons. */
  vertexListChanged: boolean;
  /** Area changed by more than 1%. */
  flagged: boolean;
}

export interface FeatureDelta {
  name: string;
  kind: string;
  inA: boolean;
  inB: boolean;
  /** Footprint area (polygons) or length (lines). */
  measureA: number | null;
  measureB: number | null;
  dMeasure: number | null;
  dMeasurePct: number | null;
  unit: 'm²' | 'm' | '';
  /** Centroid shift B − A. */
  centroidShift: number | null;
}

export interface CompareSummary {
  matched: number;
  withinTolerance: number;
  rmsShift: number;
  maxShift: number;
  maxShiftId: string | null;
  medianShift: number;
  meanDN: number;
  meanDE: number;
  /** Beacons only in A / only in B (detail points excluded). */
  onlyInA: string[];
  onlyInB: string[];
}

export interface ProjectComparison {
  tolerance: number;
  points: PointDelta[];
  summary: CompareSummary;
  translation: FitResult | null;
  helmert: FitResult | null;
  classification: CompareClassification;
  /** One-paragraph explanation of the classification. */
  verdict: string;
  parcels: ParcelDelta[];
  features: FeatureDelta[];
  flags: string[];
}

const key = (id: string) => id.trim().toLowerCase();
const round = (v: number, d = 6) => Math.round(v * 10 ** d) / 10 ** d;

export function formatBearingDms(deg: number | null): string {
  if (deg == null) return '—';
  const d = decimalToDMS(deg);
  return `${String(d.degrees).padStart(3, '0')}° ${String(d.minutes).padStart(2, '0')}' ${d.seconds.toFixed(0).padStart(2, '0')}"`;
}

function median(v: number[]): number {
  if (!v.length) return 0;
  const s = [...v].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Points compared as beacons: everything that is not a detail point. */
const beaconsOf = (pts: CoordinatePoint[]) => pts.filter(p => !isDetailPoint(p));

/** Pairs A and B beacons: manual pairs first, then by id. */
export function matchPoints(a: CoordinatePoint[], b: CoordinatePoint[], pairs: Record<string, string> = {}) {
  const bByKey = new Map(beaconsOf(b).map(p => [key(p.id), p]));
  const usedB = new Set<string>();
  const out: { a: CoordinatePoint; b: CoordinatePoint; manual: boolean }[] = [];
  const manual = new Map(Object.entries(pairs).map(([x, y]) => [key(x), key(y)]));
  for (const pa of beaconsOf(a)) {
    const want = manual.get(key(pa.id)) ?? key(pa.id);
    const pb = bByKey.get(want);
    if (pb && !usedB.has(key(pb.id))) {
      usedB.add(key(pb.id));
      out.push({ a: pa, b: pb, manual: manual.has(key(pa.id)) });
    }
  }
  const matchedA = new Set(out.map(m => key(m.a.id)));
  return {
    matches: out,
    onlyInA: beaconsOf(a).filter(p => !matchedA.has(key(p.id))).map(p => p.id),
    onlyInB: beaconsOf(b).filter(p => !usedB.has(key(p.id))).map(p => p.id)
  };
}

/** Best common translation (mean ΔN, ΔE) and residuals. */
export function fitTranslation(m: { a: CoordinatePoint; b: CoordinatePoint }[]): { fit: FitResult; residuals: number[] } | null {
  if (!m.length) return null;
  const dN = m.reduce((s, x) => s + (x.b.northing - x.a.northing), 0) / m.length;
  const dE = m.reduce((s, x) => s + (x.b.easting - x.a.easting), 0) / m.length;
  const residuals = m.map(x => Math.hypot(x.b.northing - x.a.northing - dN, x.b.easting - x.a.easting - dE));
  return { fit: summariseFit({ dN, dE }, residuals, m), residuals };
}

/**
 * Best 4-parameter similarity (Helmert) A → B by least squares:
 * E' = a·E − b·N + tE, N' = b·E + a·N + tN. Needs two or more points.
 * Rotation is anticlockwise-positive in the E/N plane.
 */
export function fitHelmert(m: { a: CoordinatePoint; b: CoordinatePoint }[]): { fit: FitResult; residuals: number[] } | null {
  if (m.length < 2) return null;
  const n = m.length;
  const cAE = m.reduce((s, x) => s + x.a.easting, 0) / n, cAN = m.reduce((s, x) => s + x.a.northing, 0) / n;
  const cBE = m.reduce((s, x) => s + x.b.easting, 0) / n, cBN = m.reduce((s, x) => s + x.b.northing, 0) / n;
  let sxx = 0, sa = 0, sb = 0;
  for (const x of m) {
    const ex = x.a.easting - cAE, nx = x.a.northing - cAN;
    const ey = x.b.easting - cBE, ny = x.b.northing - cBN;
    sxx += ex * ex + nx * nx;
    sa += ex * ey + nx * ny;
    sb += ex * ny - nx * ey;
  }
  if (sxx < 1e-12) return null;
  const a = sa / sxx, b = sb / sxx;
  const tE = cBE - (a * cAE - b * cAN);
  const tN = cBN - (b * cAE + a * cAN);
  const residuals = m.map(x => {
    const e = a * x.a.easting - b * x.a.northing + tE;
    const nn = b * x.a.easting + a * x.a.northing + tN;
    return Math.hypot(x.b.easting - e, x.b.northing - nn);
  });
  const scale = Math.hypot(a, b);
  const rot = (Math.atan2(b, a) * 180) / Math.PI;
  // Report the shift at the centroid of A (what a surveyor reads as "the block moved by").
  const dE = a * cAE - b * cAN + tE - cAE;
  const dN = b * cAE + a * cAN + tN - cAN;
  return {
    fit: summariseFit({ dN, dE, rotationDeg: rot, rotationSeconds: rot * 3600, scale, scalePpm: (scale - 1) * 1e6 }, residuals, m),
    residuals
  };
}

function summariseFit(base: Omit<FitResult, 'rms' | 'maxResidual' | 'maxResidualId'>, r: number[], m: { a: CoordinatePoint }[]): FitResult {
  let maxI = -1;
  r.forEach((v, i) => { if (maxI < 0 || v > r[maxI]) maxI = i; });
  return {
    ...base,
    rms: Math.sqrt(r.reduce((s, v) => s + v * v, 0) / Math.max(r.length, 1)),
    maxResidual: maxI >= 0 ? r[maxI] : 0,
    maxResidualId: maxI >= 0 ? m[maxI].a.id : null
  };
}

function plotFacts(pc: Parcel, pts: CoordinatePoint[]) {
  const v = featureVertices(pc, pts).map(p => ({ x: p.easting, y: p.northing }));
  return { area: ringArea(v), perimeter: pathLength(v, true) };
}

function featureMeasure(f: SiteFeature, pts: CoordinatePoint[]) {
  const v = featureVertices(f, pts).map(p => ({ x: p.easting, y: p.northing }));
  const g = effectiveGeometry(f, v.length);
  if (g === 'polygon') return { m: ringArea(v), unit: 'm²' as const, c: v.length ? centroid(v) : null };
  if (g === 'polyline') return { m: pathLength(v, false), unit: 'm' as const, c: v.length ? centroid(v) : null };
  return { m: null, unit: '' as const, c: v[0] ?? null };
}

export function compareProjects(A: CompareSide, B: CompareSide, opts: CompareOptions = {}): ProjectComparison {
  const tol = opts.tolerance ?? DEFAULT_TOLERANCE;
  const { matches, onlyInA, onlyInB } = matchPoints(A.points, B.points, opts.pairs);
  const tr = fitTranslation(matches);
  const hm = fitHelmert(matches);

  const shifts = matches.map(m => Math.hypot(m.b.northing - m.a.northing, m.b.easting - m.a.easting));
  const med = median(shifts);

  const points: PointDelta[] = matches.map((m, i) => {
    const dN = round(m.b.northing - m.a.northing), dE = round(m.b.easting - m.a.easting);
    const shift = shifts[i];
    let bearing: number | null = null;
    if (shift > 1e-9) {
      bearing = (Math.atan2(dE, dN) * 180) / Math.PI;
      if (bearing < 0) bearing += 360;
    }
    const dRL = m.a.elevation != null && m.b.elevation != null ? round(m.b.elevation - m.a.elevation) : null;
    return {
      idA: m.a.id, idB: m.b.id, manual: m.manual,
      a: { easting: m.a.easting, northing: m.a.northing, elevation: m.a.elevation },
      b: { easting: m.b.easting, northing: m.b.northing, elevation: m.b.elevation },
      dN, dE, shift, bearing, bearingDms: formatBearingDms(bearing), dRL,
      withinTolerance: shift <= tol + 1e-9,
      residualTranslation: tr ? tr.residuals[i] : 0,
      residualHelmert: hm ? hm.residuals[i] : null,
      flagged: med > 1e-9 && shift > 3 * med
    };
  });

  let maxI = -1;
  shifts.forEach((v, i) => { if (maxI < 0 || v > shifts[maxI]) maxI = i; });
  const summary: CompareSummary = {
    matched: matches.length,
    withinTolerance: points.filter(p => p.withinTolerance).length,
    rmsShift: Math.sqrt(shifts.reduce((s, v) => s + v * v, 0) / Math.max(shifts.length, 1)),
    maxShift: maxI >= 0 ? shifts[maxI] : 0,
    maxShiftId: maxI >= 0 ? matches[maxI].a.id : null,
    medianShift: med,
    meanDN: tr?.fit.dN ?? 0,
    meanDE: tr?.fit.dE ?? 0,
    onlyInA, onlyInB
  };

  // Classification, in order of simplicity.
  let classification: CompareClassification;
  let verdict: string;
  const t = tol.toFixed(3);
  if (!matches.length) {
    classification = 'inconsistent: check individual beacons';
    verdict = 'No beacons match between the two projects. Pair them by hand (A id → B id) to compare.';
  } else if (summary.maxShift <= tol + 1e-9) {
    classification = 'no significant change';
    verdict = `All ${matches.length} matched beacons agree within ${t} m.`;
  } else if (tr && tr.fit.maxResidual <= tol + 1e-9) {
    classification = 'consistent shift';
    verdict = `Every beacon moved by about the same amount (ΔN ${tr.fit.dN.toFixed(3)} m, ΔE ${tr.fit.dE.toFixed(3)} m); after removing that shift all agree within ${t} m. Typical of a different control point or datum offset, not of beacons being moved.`;
  } else if (hm && hm.fit.maxResidual <= tol + 1e-9) {
    classification = 'shift + rotation/scale';
    verdict = `The beacons fit one shift plus a rotation of ${formatSigned(hm.fit.rotationSeconds!, 1)}" and scale ${formatSigned(hm.fit.scalePpm!, 0)} ppm within ${t} m. Typical of a different orientation or instrument setup.`;
  } else {
    classification = 'inconsistent: check individual beacons';
    const worst = hm ?? tr!;
    verdict = `No single shift${hm ? ', rotation or scale' : ''} explains the differences: after the best fit, ${worst.fit.maxResidualId} is still off by ${worst.fit.maxResidual.toFixed(3)} m (RMS ${worst.fit.rms.toFixed(3)} m). Check the flagged beacons on the ground.`;
  }

  // Plots, matched by plot number.
  const pa = new Map(A.parcels.map(p => [key(p.plotNumber), p]));
  const pb = new Map(B.parcels.map(p => [key(p.plotNumber), p]));
  const byA = new Map(points.map(p => [key(p.idA), p]));
  const plotKeys = [...new Set([...pa.keys(), ...pb.keys()])];
  const parcels: ParcelDelta[] = plotKeys.map(k => {
    const x = pa.get(k), y = pb.get(k);
    const fx = x ? plotFacts(x, A.points) : null, fy = y ? plotFacts(y, B.points) : null;
    const dArea = fx && fy ? fy.area - fx.area : null;
    const dAreaPct = fx && fy && fx.area > 0 ? (dArea! / fx.area) * 100 : null;
    const vA = x?.pointIds ?? [], vB = y?.pointIds ?? [];
    const mapped = vA.map(id => (opts.pairs?.[id] ? key(opts.pairs[id]) : key(id)));
    const vertexListChanged = !!x && !!y && (mapped.length !== vB.length || mapped.some((id, i) => id !== key(vB[i])));
    return {
      plot: (x ?? y)!.plotNumber,
      inA: !!x, inB: !!y,
      areaA: fx?.area ?? null, areaB: fy?.area ?? null, dArea, dAreaPct,
      perimeterA: fx?.perimeter ?? null, perimeterB: fy?.perimeter ?? null,
      dPerimeter: fx && fy ? fy.perimeter - fx.perimeter : null,
      verticesA: vA, verticesB: vB,
      movedVertices: vA.filter(id => { const d = byA.get(key(id)); return d ? !d.withinTolerance : false; }),
      vertexListChanged,
      flagged: dAreaPct != null && Math.abs(dAreaPct) > 1
    };
  });

  // Features, matched by kind + name.
  const fkey = (f: SiteFeature) => `${f.kind}|${key(f.name)}`;
  const fa = new Map((A.features ?? []).map(f => [fkey(f), f]));
  const fb = new Map((B.features ?? []).map(f => [fkey(f), f]));
  const features: FeatureDelta[] = [...new Set([...fa.keys(), ...fb.keys()])].map(k => {
    const x = fa.get(k), y = fb.get(k);
    const mx = x ? featureMeasure(x, A.points) : null, my = y ? featureMeasure(y, B.points) : null;
    const d = mx?.m != null && my?.m != null ? my.m - mx.m : null;
    return {
      name: (x ?? y)!.name, kind: featureKindInfo((x ?? y)!.kind).label,
      inA: !!x, inB: !!y,
      measureA: mx?.m ?? null, measureB: my?.m ?? null, dMeasure: d,
      dMeasurePct: d != null && mx!.m! > 0 ? (d / mx!.m!) * 100 : null,
      unit: (mx ?? my)!.unit,
      centroidShift: mx?.c && my?.c ? Math.hypot(my.c.x - mx.c.x, my.c.y - mx.c.y) : null
    };
  });

  const flags: string[] = [];
  for (const p of points) if (p.flagged) flags.push(`${p.idA} moved ${p.shift.toFixed(3)} m, more than 3× the median shift (${med.toFixed(3)} m).`);
  for (const p of parcels) {
    if (p.flagged) flags.push(`Plot ${p.plot} area changed by ${formatSigned(p.dAreaPct!, 2)}% (${formatSigned(p.dArea!, 2)} m²).`);
    if (p.vertexListChanged) flags.push(`Plot ${p.plot} uses a different list of beacons in B.`);
    if (!p.inA) flags.push(`Plot ${p.plot} is only in B.`);
    if (!p.inB) flags.push(`Plot ${p.plot} is only in A.`);
  }
  if (onlyInA.length) flags.push(`${onlyInA.length} beacon(s) only in A: ${onlyInA.join(', ')}.`);
  if (onlyInB.length) flags.push(`${onlyInB.length} beacon(s) only in B: ${onlyInB.join(', ')}.`);

  return { tolerance: tol, points, summary, translation: tr?.fit ?? null, helmert: hm?.fit ?? null, classification, verdict, parcels, features, flags };
}

function formatSigned(v: number, d: number): string {
  return `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(d)}`;
}

/** CSV of the point table (and plots below it). */
export function comparisonToCsv(c: ProjectComparison, titleA = 'A', titleB = 'B'): string {
  const q = (v: unknown) => {
    const s = v == null ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const rows: string[] = [];
  rows.push(['Comparison', titleA, 'vs', titleB].map(q).join(','));
  rows.push(['Classification', c.classification, 'Tolerance (m)', c.tolerance].map(q).join(','));
  rows.push('');
  rows.push(['Beacon A', 'Beacon B', 'E (A)', 'N (A)', 'E (B)', 'N (B)', 'dN', 'dE', 'Shift', 'Bearing', 'dRL', 'Residual (shift only)', 'Residual (Helmert)', 'Within tolerance', 'Flagged'].join(','));
  for (const p of c.points) {
    rows.push([p.idA, p.idB, p.a.easting.toFixed(3), p.a.northing.toFixed(3), p.b.easting.toFixed(3), p.b.northing.toFixed(3),
      p.dN.toFixed(3), p.dE.toFixed(3), p.shift.toFixed(3), p.bearingDms, p.dRL?.toFixed(3) ?? '', p.residualTranslation.toFixed(3),
      p.residualHelmert?.toFixed(3) ?? '', p.withinTolerance ? 'yes' : 'no', p.flagged ? 'yes' : ''].map(q).join(','));
  }
  rows.push('');
  rows.push(['Plot', 'Area A (m2)', 'Area B (m2)', 'dArea (m2)', 'dArea (%)', 'Perimeter A', 'Perimeter B', 'Moved beacons', 'Beacon list changed'].join(','));
  for (const p of c.parcels) {
    rows.push([p.plot, p.areaA?.toFixed(2), p.areaB?.toFixed(2), p.dArea?.toFixed(2), p.dAreaPct?.toFixed(2), p.perimeterA?.toFixed(2), p.perimeterB?.toFixed(2), p.movedVertices.join(' '), p.vertexListChanged ? 'yes' : ''].map(q).join(','));
  }
  if (c.features.length) {
    rows.push('');
    rows.push(['Feature', 'Kind', 'A', 'B', 'Change', 'Change (%)', 'Unit', 'Centroid shift (m)'].join(','));
    for (const f of c.features) rows.push([f.name, f.kind, f.measureA?.toFixed(2), f.measureB?.toFixed(2), f.dMeasure?.toFixed(2), f.dMeasurePct?.toFixed(1), f.unit, f.centroidShift?.toFixed(3)].map(q).join(','));
  }
  return rows.join('\n') + '\n';
}
