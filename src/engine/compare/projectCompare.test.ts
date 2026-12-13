import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { compareProjects, fitHelmert, comparisonToCsv } from './projectCompare';
import { groupPointsIntoFeatures } from '../features/siteFeatures';
import type { CoordinatePoint, Parcel } from '../types';

const fx = (name: string) => JSON.parse(fs.readFileSync(path.join(__dirname, '__fixtures__', name), 'utf8'));

const square = (): CoordinatePoint[] => [
  { id: 'P1', easting: 1000, northing: 2000 },
  { id: 'P2', easting: 1050, northing: 2000 },
  { id: 'P3', easting: 1050, northing: 2040 },
  { id: 'P4', easting: 1000, northing: 2040 },
  { id: 'P5', easting: 1025, northing: 2060 }
] as CoordinatePoint[];
const plots: Parcel[] = [{ id: '1', plotNumber: '1', pointIds: ['P1', 'P2', 'P3', 'P4'] }];

describe('compareProjects: synthetic', () => {
  it('pure translation is a consistent shift', () => {
    const a = square();
    const b = a.map(p => ({ ...p, easting: p.easting + 0.8, northing: p.northing - 0.3 }));
    const c = compareProjects({ points: a, parcels: plots }, { points: b, parcels: plots });
    expect(c.classification).toBe('consistent shift');
    expect(c.translation!.dE).toBeCloseTo(0.8, 9);
    expect(c.translation!.dN).toBeCloseTo(-0.3, 9);
    expect(c.translation!.maxResidual).toBeLessThan(1e-9);
    expect(c.parcels[0].dArea).toBeCloseTo(0, 6);
    expect(c.points[0].bearing).toBeCloseTo((Math.atan2(0.8, -0.3) * 180) / Math.PI, 6);
  });

  it('0.5° rotation is shift + rotation/scale, and Helmert recovers it', () => {
    const a = square();
    const th = (0.5 * Math.PI) / 180, cE = 1025, cN = 2030;
    const b = a.map(p => {
      const e = p.easting - cE, n = p.northing - cN;
      return { ...p, easting: cE + e * Math.cos(th) - n * Math.sin(th) + 0.2, northing: cN + e * Math.sin(th) + n * Math.cos(th) - 0.1 };
    });
    const c = compareProjects({ points: a, parcels: plots }, { points: b, parcels: plots });
    expect(c.classification).toBe('shift + rotation/scale');
    expect(c.helmert!.rotationDeg).toBeCloseTo(0.5, 9);
    expect(c.helmert!.scale).toBeCloseTo(1, 12);
    expect(c.helmert!.maxResidual).toBeLessThan(1e-6);
    expect(c.translation!.maxResidual).toBeGreaterThan(0.1);
    expect(c.parcels[0].dAreaPct).toBeCloseTo(0, 6); // rotation keeps area
  });

  it('identical projects show no significant change; one moved beacon is inconsistent and flagged', () => {
    const a = square();
    expect(compareProjects({ points: a, parcels: plots }, { points: a, parcels: plots }).classification).toBe('no significant change');
    const b = a.map(p => (p.id === 'P3' ? { ...p, easting: p.easting + 2 } : { ...p, easting: p.easting + 0.01 }));
    const c = compareProjects({ points: a, parcels: plots }, { points: b, parcels: plots });
    expect(c.classification).toBe('inconsistent: check individual beacons');
    expect(c.points.find(p => p.idA === 'P3')!.flagged).toBe(true);
    expect(c.parcels[0].movedVertices).toEqual(['P3']);
  });

  it('matches ids case-insensitively and honours manual pairs', () => {
    const a = square();
    const b = a.map(p => ({ ...p, id: p.id === 'P5' ? 'X9' : ` ${p.id.toLowerCase()} ` }));
    const c1 = compareProjects({ points: a, parcels: [] }, { points: b, parcels: [] });
    expect(c1.summary.matched).toBe(4);
    expect(c1.summary.onlyInA).toEqual(['P5']);
    const c2 = compareProjects({ points: a, parcels: [] }, { points: b, parcels: [] }, { pairs: { P5: 'X9' } });
    expect(c2.summary.matched).toBe(5);
    expect(c2.points.find(p => p.idA === 'P5')!.manual).toBe(true);
  });

  it('Helmert needs two points', () => {
    expect(fitHelmert([{ a: square()[0], b: square()[0] }])).toBeNull();
  });
});

describe('compareProjects: Nnewi OLD vs NEW GPS (real data)', () => {
  const old = fx('nnewi-old.json'), neu = fx('nnewi-new.json');
  const go = groupPointsIntoFeatures(old.points), gn = groupPointsIntoFeatures(neu.points);
  const c = compareProjects(
    { points: go.points, parcels: old.parcels, features: go.features },
    { points: gn.points, parcels: neu.parcels, features: gn.features }
  );
  const plot = (n: string) => c.parcels.find(p => p.plot === n)!;
  const pt = (id: string) => c.points.find(p => p.idA === id)!;

  it('plot areas', () => {
    expect(plot('M').areaA).toBeCloseTo(601.0, 2);
    expect(plot('M').areaB).toBeCloseTo(601.0, 2);
    expect(plot('Q').areaA).toBeCloseTo(884.0, 2);
    expect(plot('Q').areaB).toBeCloseTo(882.49, 2);
    expect(plot('T').areaA).toBeCloseTo(982.0, 2);
    expect(plot('T').areaB).toBeCloseTo(1040.01, 2);
    expect(plot('L').areaA).toBeCloseTo(813.5, 2);
    expect(plot('L').areaB).toBeCloseTo(891.5, 2);
    expect(plot('M').flagged).toBe(false);
    expect(plot('T').flagged).toBe(true);
    expect(plot('L').flagged).toBe(true);
  });

  it('beacon deltas', () => {
    expect(pt('AH525').dN).toBeCloseTo(-1, 3);
    expect(pt('AH525').dE).toBeCloseTo(-4, 3);
    expect(pt('AH533').dN).toBeCloseTo(-1, 3);
    expect(pt('AH533').dE).toBeCloseTo(1, 3);
    expect(pt('AH535').dN).toBeCloseTo(-4, 3);
    expect(pt('AH535').dE).toBeCloseTo(1, 3);
    expect(c.summary.matched).toBe(20);
    expect(c.summary.onlyInA).toEqual([]); // building corners are compared as features
  });

  it('is NOT a consistent shift', () => {
    expect(c.classification).not.toBe('consistent shift');
    expect(c.classification).toBe('inconsistent: check individual beacons');
  });

  it('building footprints', () => {
    const f = (n: string) => c.features.find(x => x.name === n)!;
    expect(c.features).toHaveLength(4);
    expect(f('Upstair house').measureA).toBeCloseTo(412.5, 2);
    expect(f('Upstair house').measureB).toBeCloseTo(350.0, 2);
    expect(f('Kitchen').measureA).toBeCloseTo(12.0, 2);
  });

  it('exports CSV', () => {
    const csv = comparisonToCsv(c, old.title, neu.title);
    expect(csv).toContain('AH525,AH525');
    expect(csv.split('\n').length).toBeGreaterThan(30);
  });
});
