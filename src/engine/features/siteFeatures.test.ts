import { describe, it, expect } from 'vitest';
import type { CoordinatePoint, Parcel, SiteFeature } from '../types';
import {
  groupPointsIntoFeatures, analyseFeature, featureVertices, ringArea, polygonSelfIntersects,
  orderIdsAroundCentroid, convertParcelToFeature, intersectionArea, pointRole, beaconPoints, sanitizeFeatures, pointsOnlyUsedBy
} from './siteFeatures';
import oldFx from '../compare/__fixtures__/nnewi-old.json';
import newFx from '../compare/__fixtures__/nnewi-new.json';

const xy = (p: CoordinatePoint) => ({ x: p.easting, y: p.northing });
const areaOf = (f: SiteFeature, pts: CoordinatePoint[]) => ringArea(featureVertices(f, pts).map(xy));

describe('group points by code/description (Nnewi acceptance test)', () => {
  for (const [label, fx] of [['old', oldFx], ['new', newFx]] as const) {
    it(`gives 4 buildings for the ${label} GPS project and marks their corners as detail`, () => {
      const r = groupPointsIntoFeatures(fx.points as CoordinatePoint[]);
      expect(r.created.map(f => f.name).sort()).toEqual(['Kitchen', "Mama's bungalow", 'Ugo bungalow', 'Upstair house']);
      expect(r.created.every(f => f.kind === 'building' && f.geometry === 'polygon')).toBe(true);
      const detail = r.points.filter(p => pointRole(p) === 'detail');
      expect(detail.length).toBe(20);
      expect(beaconPoints(r.points).length).toBe(20);
      expect(r.points.filter(p => p.code === 'BEACON').every(p => pointRole(p) === 'beacon')).toBe(true);
      // running twice replaces rather than duplicates
      const again = groupPointsIntoFeatures(r.points, { existingFeatures: r.features });
      expect(again.features.length).toBe(4);
      expect(again.features.map(f => f.id).sort()).toEqual(r.features.map(f => f.id).sort());
    });
  }

  it('matches the hand-checked footprint areas', () => {
    const n = groupPointsIntoFeatures(newFx.points as CoordinatePoint[]);
    const byName = (r: typeof n, name: string) => r.features.find(f => f.name === name)!;
    expect(areaOf(byName(n, 'Ugo bungalow'), n.points)).toBeCloseTo(64.98, 2);
    expect(areaOf(byName(n, 'Kitchen'), n.points)).toBeCloseTo(17.99, 2);
    expect(areaOf(byName(n, "Mama's bungalow"), n.points)).toBeCloseTo(59.5, 2);
    const o = groupPointsIntoFeatures(oldFx.points as CoordinatePoint[]);
    expect(areaOf(byName(o, 'Kitchen'), o.points)).toBeCloseTo(12.0, 2);
    expect(areaOf(byName(o, "Mama's bungalow"), o.points)).toBeCloseTo(176.49, 2);
  });

  // The brief expected the old-GPS Kitchen (1966-1969) to cross itself too. As entered it does
  // not: 1966/1967 are 1 m apart, so it is a thin 12 m² wedge, but no two edges meet.
  it('old-GPS Kitchen is a simple (non-crossing) ring as entered', () => {
    const o = groupPointsIntoFeatures(oldFx.points as CoordinatePoint[]);
    const k = o.features.find(x => x.name === 'Kitchen')!;
    expect(polygonSelfIntersects(featureVertices(k, o.points).map(xy))).toBe(false);
  });

  it('flags the old-GPS Ugo bungalow as crossing itself, and the order fix untangles it', () => {
    const o = groupPointsIntoFeatures(oldFx.points as CoordinatePoint[]);
    for (const name of ['Ugo bungalow']) {
      const f = o.features.find(x => x.name === name)!;
      expect(polygonSelfIntersects(featureVertices(f, o.points).map(xy))).toBe(true);
      const fixed = { ...f, pointIds: orderIdsAroundCentroid(f.pointIds, o.points) };
      expect(polygonSelfIntersects(featureVertices(fixed, o.points).map(xy))).toBe(false);
      expect(analyseFeature(f, o.points).selfIntersects).toBe(true);
    }
  });
});

describe('encroachment and setback', () => {
  const pts: CoordinatePoint[] = [
    { id: 'A', easting: 0, northing: 0 }, { id: 'B', easting: 20, northing: 0 },
    { id: 'C', easting: 20, northing: 20 }, { id: 'D', easting: 0, northing: 20 },
    { id: 'E', easting: 40, northing: 0 }, { id: 'F', easting: 40, northing: 20 },
    // building fully inside plot 1, 2 m from the west edge
    { id: 'b1', easting: 2, northing: 5, role: 'detail' }, { id: 'b2', easting: 8, northing: 5, role: 'detail' },
    { id: 'b3', easting: 8, northing: 10, role: 'detail' }, { id: 'b4', easting: 2, northing: 10, role: 'detail' },
    // building straddling the shared boundary x = 20 (16..24)
    { id: 'c1', easting: 16, northing: 5, role: 'detail' }, { id: 'c2', easting: 24, northing: 5, role: 'detail' },
    { id: 'c3', easting: 24, northing: 10, role: 'detail' }, { id: 'c4', easting: 16, northing: 10, role: 'detail' }
  ];
  const parcels: Parcel[] = [
    { id: 'P1', plotNumber: '1', pointIds: ['A', 'B', 'C', 'D'] },
    { id: 'P2', plotNumber: '2', pointIds: ['B', 'E', 'F', 'C'] }
  ];
  it('reports the setback for a building inside its plot', () => {
    const a = analyseFeature({ id: 'f1', kind: 'building', name: 'House', geometry: 'polygon', pointIds: ['b1', 'b2', 'b3', 'b4'] }, pts, parcels);
    expect(a.hostPlotNumber).toBe('1');
    expect(a.encroaches).toBe(false);
    expect(a.setback).toBeCloseTo(2, 6);
    expect(a.area).toBeCloseTo(30, 6);
  });
  it('flags a building across a plot boundary with the overlap areas', () => {
    const a = analyseFeature({ id: 'f2', kind: 'building', name: 'Shed', geometry: 'polygon', pointIds: ['c1', 'c2', 'c3', 'c4'] }, pts, parcels);
    expect(a.encroaches).toBe(true);
    expect(a.setback).toBe(0);
    expect(a.encroachments.map(e => [e.plotNumber, Math.round(e.overlapArea * 1000) / 1000]).sort()).toEqual([['1', 20], ['2', 20]]);
    expect(a.areaOutsideHost).toBeCloseTo(20, 6);
  });
  it('intersection area works for a concave polygon', () => {
    const L = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 4 }, { x: 4, y: 4 }, { x: 4, y: 10 }, { x: 0, y: 10 }];
    const sq = [{ x: 2, y: 2 }, { x: 8, y: 2 }, { x: 8, y: 8 }, { x: 2, y: 8 }];
    // overlap = 6x2 strip (y 2..4, x 2..8) + 2x4 (x 2..4, y 4..8) = 12 + 8
    expect(intersectionArea(L, sq)).toBeCloseTo(20, 6);
  });
});

describe('convert plot to feature', () => {
  it('turns exclusive beacons into detail points and keeps shared ones', () => {
    const pts: CoordinatePoint[] = ['A', 'B', 'C', 'D', 'X', 'Y'].map((id, i) => ({ id, easting: i, northing: i * i }));
    const parcels: Parcel[] = [
      { id: 'P1', plotNumber: '1', pointIds: ['A', 'B', 'C', 'D'] },
      { id: 'P2', plotNumber: 'House', ownerName: 'Bungalow', pointIds: ['C', 'D', 'X', 'Y'] }
    ];
    const r = convertParcelToFeature('P2', parcels, pts);
    expect(r.parcels.map(p => p.id)).toEqual(['P1']);
    expect(r.detailPointIds.sort()).toEqual(['X', 'Y']);
    expect(r.feature.name).toBe('Bungalow');
    expect(pointRole(r.points.find(p => p.id === 'C')!)).toBe('beacon');
    expect(pointRole(r.points.find(p => p.id === 'X')!)).toBe('detail');
    expect(pointsOnlyUsedBy([r.feature.id], [r.feature], r.parcels).sort()).toEqual(['X', 'Y']);
  });
});

describe('sanitizeFeatures', () => {
  it('drops junk and fills defaults', () => {
    expect(sanitizeFeatures(undefined)).toEqual([]);
    const f = sanitizeFeatures([{ id: 't', kind: 'tree', pointIds: ['a', 3] }, { nope: 1 }, { id: 't' }]);
    expect(f).toEqual([{ id: 't', kind: 'tree', name: 't', geometry: 'point', pointIds: ['a'] }]);
  });
});

describe('bundle round trip', () => {
  it('reads bundles with and without features', async () => {
    const { serializeNSurvBundle, parseNSurvBundle, NSURV_BUNDLE_VERSION } = await import('../storage/nsurvBundle');
    const meta: any = { code: 'T', title: 'T', gridBelt: 8.5, scale: 1000 };
    const old = JSON.stringify({ format: 'NSURVEY_PROJECT_BUNDLE', version: '1.0.0', project: meta, points: [{ id: 'A', easting: 1, northing: 2 }], parcels: [] });
    const b0 = parseNSurvBundle(old);
    expect(b0.features).toEqual([]);
    expect(b0.version).toBe('1.0.0');
    const g = groupPointsIntoFeatures(newFx.points as CoordinatePoint[]);
    const text = serializeNSurvBundle(meta, g.points, [], { features: g.features });
    const b1 = parseNSurvBundle(text);
    expect(b1.version).toBe(NSURV_BUNDLE_VERSION);
    expect(NSURV_BUNDLE_VERSION).toBe('1.1.0');
    expect(b1.features).toEqual(g.features);
    expect(b1.points.filter(p => p.role === 'detail').length).toBe(20);
  });
});
