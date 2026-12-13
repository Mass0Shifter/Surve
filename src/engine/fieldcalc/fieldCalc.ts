/**
 * Field Calculator engines (absorbed from the LS SOL app: PLFTRA, D'TRA, BARC, land area).
 *
 * Differences from LS SOL, on purpose:
 *  - Bearings come from atan2, so due-west legs give 270° (LS SOL returned 90°).
 *  - Full precision is kept; rounding is for display only.
 *  - A traverse is never snapped shut: the misclosure is always reported, and the
 *    Bowditch rule is offered to distribute it.
 */

export interface EN { easting: number; northing: number }

export interface TraverseLegInput {
  bearingDeg: number; // whole-circle bearing, decimal degrees
  distance: number;   // horizontal metres
}

export interface QuickTraverseStation extends EN {
  label: string;
  bearingDeg: number;
  distance: number;
  deltaN: number;
  deltaE: number;
  sumAbsDeltaN: number; // running Σ|ΔN| (field-book column)
  sumAbsDeltaE: number; // running Σ|ΔE|
  sumDistance: number;
}

export interface QuickTraverseResult {
  stations: QuickTraverseStation[]; // first entry is the start
  sumDeltaN: number;
  sumDeltaE: number;
  perimeter: number;
  /** Only set when the traverse closes on the start or on a known end point. */
  closure?: {
    miscloseN: number;
    miscloseE: number;
    linear: number;
    precisionDenominator: number; // perimeter / linear (Infinity when perfect)
    adjusted: EN[];               // Bowditch-adjusted stations, same order as `stations`
  };
  /** Area enclosed when the traverse is a closed loop (computed on the adjusted figure). */
  areaSqm?: number;
}

export function bearingFromDeltas(deltaN: number, deltaE: number): number {
  let deg = (Math.atan2(deltaE, deltaN) * 180) / Math.PI;
  if (deg < 0) deg += 360;
  return deg >= 360 ? deg - 360 : deg;
}

export function shoelaceSqm(pts: EN[]): number {
  if (pts.length < 3) return 0;
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    s += a.easting * b.northing - b.easting * a.northing;
  }
  return Math.abs(s) / 2;
}

/**
 * Plane / direct traverse from a start coordinate and bearing–distance legs.
 * `closeTo` = 'start' for a closed loop, an EN for a traverse tied to a known end point,
 * or undefined for an open traverse (no misclosure is reported).
 */
export function quickTraverse(start: EN, legs: TraverseLegInput[], closeTo?: 'start' | EN): QuickTraverseResult {
  const stations: QuickTraverseStation[] = [{
    label: 'START', easting: start.easting, northing: start.northing,
    bearingDeg: 0, distance: 0, deltaN: 0, deltaE: 0, sumAbsDeltaN: 0, sumAbsDeltaE: 0, sumDistance: 0
  }];
  let n = start.northing, e = start.easting, aN = 0, aE = 0, d = 0, sN = 0, sE = 0;
  legs.forEach((leg, i) => {
    const rad = (leg.bearingDeg * Math.PI) / 180;
    const dN = leg.distance * Math.cos(rad);
    const dE = leg.distance * Math.sin(rad);
    n += dN; e += dE; aN += Math.abs(dN); aE += Math.abs(dE); d += leg.distance; sN += dN; sE += dE;
    stations.push({
      label: `STN ${i + 1}`, northing: n, easting: e, bearingDeg: leg.bearingDeg, distance: leg.distance,
      deltaN: dN, deltaE: dE, sumAbsDeltaN: aN, sumAbsDeltaE: aE, sumDistance: d
    });
  });

  const result: QuickTraverseResult = { stations, sumDeltaN: sN, sumDeltaE: sE, perimeter: d };
  if (!closeTo || legs.length === 0) return result;

  const target = closeTo === 'start' ? start : closeTo;
  const miscloseN = n - target.northing;
  const miscloseE = e - target.easting;
  const linear = Math.hypot(miscloseN, miscloseE);
  // Bowditch: correction proportional to cumulative distance.
  const adjusted = stations.map(s => {
    const k = d > 0 ? s.sumDistance / d : 0;
    return { easting: s.easting - miscloseE * k, northing: s.northing - miscloseN * k };
  });
  result.closure = {
    miscloseN, miscloseE, linear,
    precisionDenominator: linear > 0 ? d / linear : Infinity,
    adjusted
  };
  if (closeTo === 'start' && legs.length >= 2) {
    result.areaSqm = shoelaceSqm(adjusted.slice(0, -1));
  }
  return result;
}

export interface BackCalcLeg {
  from: string;
  to: string;
  bearingDeg: number;
  distance: number;
  deltaN: number;
  deltaE: number;
  runningAreaSqm: number; // area of the figure closed back to the first point so far
}

export interface BackCalcResult {
  legs: BackCalcLeg[];
  perimeter: number;
  areaSqm: number;
  closedOnFirst: boolean;
}

export interface LabelledEN extends EN { id: string }

/**
 * BARC: bearings, distances and area from a list of coordinates.
 * If `close` is true, a closing leg back to the first point is added
 * (unless the last point already sits on the first, within 1 mm).
 */
export function backCompute(pts: LabelledEN[], close = true): BackCalcResult {
  const legs: BackCalcLeg[] = [];
  if (pts.length < 2) return { legs, perimeter: 0, areaSqm: 0, closedOnFirst: false };
  const first = pts[0];
  const last = pts[pts.length - 1];
  const lastIsFirst = pts.length > 2 && Math.hypot(last.easting - first.easting, last.northing - first.northing) < 0.001;
  const seq = lastIsFirst ? pts.slice(0, -1) : pts;
  const route = close && seq.length >= 3 ? [...seq, first] : seq;
  let per = 0;
  for (let i = 1; i < route.length; i++) {
    const a = route[i - 1], b = route[i];
    const dN = b.northing - a.northing, dE = b.easting - a.easting;
    const dist = Math.hypot(dN, dE);
    per += dist;
    legs.push({
      from: a.id, to: b.id, bearingDeg: bearingFromDeltas(dN, dE), distance: dist, deltaN: dN, deltaE: dE,
      runningAreaSqm: runningArea(route.slice(0, i + 1), first)
    });
  }
  const closed = (close && seq.length >= 3) || lastIsFirst;
  return { legs, perimeter: per, areaSqm: closed ? shoelaceSqm(seq) : 0, closedOnFirst: closed };
}

function runningArea(sub: LabelledEN[], first: LabelledEN): number {
  const poly = sub.length > 1 && sub[sub.length - 1] === first ? sub.slice(0, -1) : sub;
  return shoelaceSqm(poly);
}

export type ShapeKind = 'rectangle' | 'triangle' | 'trapezoid' | 'circle' | 'triangle3';

/** Area (m²) and perimeter (m, when determinable) of simple shapes. Inputs in metres. */
export function shapeArea(kind: ShapeKind, v: number[]): { areaSqm: number; perimeterM?: number } {
  const [a = 0, b = 0, c = 0] = v;
  switch (kind) {
    case 'rectangle': return { areaSqm: a * b, perimeterM: 2 * (a + b) };
    case 'triangle': return { areaSqm: 0.5 * a * b }; // base, height
    case 'trapezoid': return { areaSqm: 0.5 * (a + b) * c }; // parallel sides a, b; height c
    case 'circle': return { areaSqm: Math.PI * a * a, perimeterM: 2 * Math.PI * a };
    case 'triangle3': { // three sides, Heron's formula
      const s = (a + b + c) / 2;
      const q = s * (s - a) * (s - b) * (s - c);
      return { areaSqm: q > 0 ? Math.sqrt(q) : 0, perimeterM: a + b + c };
    }
  }
}

/** Decimal degrees → { d, m, s } with seconds carry handled at the given decimals. */
export function toDms(decDeg: number, secDecimals = 1): { sign: 1 | -1; d: number; m: number; s: number; text: string } {
  const sign: 1 | -1 = decDeg < 0 ? -1 : 1;
  const totalSec = Math.round(Math.abs(decDeg) * 3600 * 10 ** secDecimals) / 10 ** secDecimals;
  let d = Math.floor(totalSec / 3600);
  let m = Math.floor((totalSec - d * 3600) / 60);
  let s = +(totalSec - d * 3600 - m * 60).toFixed(secDecimals);
  if (s >= 60) { s = 0; m += 1; }
  if (m >= 60) { m = 0; d += 1; }
  const sStr = s.toFixed(secDecimals).padStart(secDecimals > 0 ? 3 + secDecimals : 2, '0');
  return { sign, d, m, s, text: `${sign < 0 ? '-' : ''}${d}°${String(m).padStart(2, '0')}'${sStr}"` };
}

export function fromDms(d: number, m: number, s: number, negative = false): number {
  const v = Math.abs(d) + m / 60 + s / 3600;
  return negative || d < 0 ? -v : v;
}
