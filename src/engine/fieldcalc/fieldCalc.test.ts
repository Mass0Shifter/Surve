import { describe, it, expect } from 'vitest';
import { quickTraverse, backCompute, bearingFromDeltas, shapeArea, toDms, fromDms } from './fieldCalc';
import { sqmTo, toSqm, DEFAULT_PLOT_SQM, formatAreaIn } from '../landUnits';

describe('bearingFromDeltas', () => {
  it('gives whole-circle bearings in all four quadrants and on the axes', () => {
    expect(bearingFromDeltas(1, 0)).toBeCloseTo(0);
    expect(bearingFromDeltas(0, 1)).toBeCloseTo(90);
    expect(bearingFromDeltas(-1, 0)).toBeCloseTo(180);
    expect(bearingFromDeltas(0, -1)).toBeCloseTo(270); // LS SOL returned 90° here
    expect(bearingFromDeltas(1, 1)).toBeCloseTo(45);
    expect(bearingFromDeltas(-1, -1)).toBeCloseTo(225);
  });
});

describe('quickTraverse (PLFTRA / D\'TRA)', () => {
  it('square loop: stations, area 10,000 m² and zero misclosure (ported from LS SOL)', () => {
    const r = quickTraverse({ northing: 100, easting: 100 }, [
      { distance: 100, bearingDeg: 90 },
      { distance: 100, bearingDeg: 180 },
      { distance: 100, bearingDeg: 270 },
      { distance: 100, bearingDeg: 0 }
    ], 'start');
    expect(r.stations[1].easting).toBeCloseTo(200);
    expect(r.stations[2].northing).toBeCloseTo(0);
    expect(r.stations[3].easting).toBeCloseTo(100);
    expect(r.closure!.linear).toBeCloseTo(0, 6);
    expect(r.areaSqm).toBeCloseTo(10000, 3);
    expect(r.stations[4].sumAbsDeltaN).toBeCloseTo(200);
    expect(r.stations[4].sumAbsDeltaE).toBeCloseTo(200);
    expect(r.perimeter).toBe(400);
  });

  it('reports a small misclosure instead of snapping it away, and Bowditch closes it', () => {
    const r = quickTraverse({ northing: 0, easting: 0 }, [
      { distance: 100, bearingDeg: 90 },
      { distance: 100, bearingDeg: 180 },
      { distance: 100, bearingDeg: 270 },
      { distance: 99.97, bearingDeg: 0 } // 3 cm short
    ], 'start');
    expect(r.closure!.linear).toBeCloseTo(0.03, 6);
    expect(Math.round(r.closure!.precisionDenominator)).toBe(13332);
    const end = r.closure!.adjusted[r.closure!.adjusted.length - 1];
    expect(end.northing).toBeCloseTo(0, 9);
    expect(end.easting).toBeCloseTo(0, 9);
  });

  it('open traverse reports no misclosure', () => {
    const r = quickTraverse({ northing: 0, easting: 0 }, [{ distance: 50, bearingDeg: 45 }]);
    expect(r.closure).toBeUndefined();
    expect(r.stations[1].northing).toBeCloseTo(35.355, 3);
  });
});

describe('backCompute (BARC)', () => {
  it('80 × 50 m rectangle re-entered on P1 gives 4,000 m² (ported from LS SOL)', () => {
    const r = backCompute([
      { id: 'P1', northing: 1000, easting: 1000 },
      { id: 'P2', northing: 1000, easting: 1050 },
      { id: 'P3', northing: 1080, easting: 1050 },
      { id: 'P4', northing: 1080, easting: 1000 },
      { id: 'P1', northing: 1000, easting: 1000 }
    ]);
    expect(r.closedOnFirst).toBe(true);
    expect(r.areaSqm).toBeCloseTo(4000);
    expect(r.legs).toHaveLength(4);
    expect(r.legs[0].bearingDeg).toBeCloseTo(90);
    expect(r.legs[3].bearingDeg).toBeCloseTo(180);
    expect(r.legs[3].runningAreaSqm).toBeCloseTo(4000);
  });

  it('closes a triangle back to P1: 600 m² (ported from LS SOL)', () => {
    const r = backCompute([
      { id: 'A', northing: 0, easting: 0 },
      { id: 'B', northing: 0, easting: 30 },
      { id: 'C', northing: 40, easting: 0 }
    ]);
    expect(r.areaSqm).toBeCloseTo(600);
    expect(r.legs[2].to).toBe('A');
    expect(r.perimeter).toBeCloseTo(120);
  });
});

describe('shapes, units and angles', () => {
  it('shape areas', () => {
    expect(shapeArea('rectangle', [20, 30]).areaSqm).toBe(600);
    expect(shapeArea('trapezoid', [10, 20, 5]).areaSqm).toBe(75);
    expect(shapeArea('triangle3', [3, 4, 5]).areaSqm).toBeCloseTo(6);
  });

  it('Nigerian plot and acre conversions', () => {
    expect(DEFAULT_PLOT_SQM).toBeCloseTo(668.902, 3);
    expect(sqmTo(4046.8564224, 'acre')).toBeCloseTo(1);
    expect(sqmTo(10000, 'plot', DEFAULT_PLOT_SQM)).toBeCloseTo(14.95, 2);
    expect(toSqm(2, 'plot', 464.5152)).toBeCloseTo(929.03, 2); // 50 × 100 ft plots
    expect(formatAreaIn(4000, 'ha')).toBe('0.4000 ha');
  });

  it('DMS ↔ decimal degrees (LS SOL examples)', () => {
    expect(toDms(190.62, 0).text).toBe('190°37\'12"');
    expect(toDms(99.462, 0).text).toBe('99°27\'43"');
    expect(fromDms(277, 7, 30)).toBeCloseTo(277.125, 6);
    expect(fromDms(356, 11, 10).toFixed(3)).toBe('356.186');
    expect(toDms(29.99999999, 1).text).toBe('30°00\'00.0"');
  });
});
