import { jsPDF } from 'jspdf';
import type { ProjectComparison } from './projectCompare';

/** A4 comparison report: summary, beacon table, plots, features and flags. */
export function generateComparisonPdf(c: ProjectComparison, titleA: string, titleB: string): jsPDF {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const W = 210, M = 14;
  let y = 16;
  const line = (h = 5) => { y += h; if (y > 282) { doc.addPage(); y = 16; } };
  const text = (s: string, x: number, opts: { bold?: boolean; size?: number; align?: 'left' | 'right' } = {}) => {
    doc.setFont('helvetica', opts.bold ? 'bold' : 'normal');
    doc.setFontSize(opts.size ?? 9);
    doc.text(s, x, y, { align: opts.align ?? 'left' });
  };
  const sg = (v: number | null | undefined, d = 3) => (v == null ? '-' : `${v >= 0 ? '+' : '-'}${Math.abs(v).toFixed(d)}`);

  text('SealedPlan · Survey comparison', M, { bold: true, size: 14 });
  line(6);
  text(`A (reference): ${titleA}`, M, { size: 10 });
  line();
  text(`B: ${titleB}`, M, { size: 10 });
  line();
  text(`Generated ${new Date().toLocaleString('en-GB')} · tolerance ${c.tolerance.toFixed(3)} m · deltas are B - A`, M, { size: 8 });
  line(8);
  text(`Result: ${c.classification.toUpperCase()}`, M, { bold: true, size: 11 });
  line(5);
  for (const l of doc.splitTextToSize(c.verdict.replace(/[−]/g, '-').replace(/[ΔΔ]/g, 'd'), W - 2 * M) as string[]) { text(l, M); line(4.5); }
  line(1);
  const s = c.summary;
  text(`Beacons matched ${s.matched} · within tolerance ${s.withinTolerance} · RMS shift ${s.rmsShift.toFixed(3)} m · max ${s.maxShift.toFixed(3)} m (${s.maxShiftId ?? '-'})`, M);
  line();
  if (c.helmert) {
    text(`Best fit: dN ${sg(c.helmert.dN)} m, dE ${sg(c.helmert.dE)} m, rotation ${sg(c.helmert.rotationSeconds, 1)}", scale ${sg(c.helmert.scalePpm, 0)} ppm, worst residual ${c.helmert.maxResidual.toFixed(3)} m (${c.helmert.maxResidualId})`, M);
    line();
  }
  line(4);

  const table = (head: string[], xs: number[], rows: string[][], rightFrom = 1) => {
    doc.setFillColor(241, 245, 249);
    doc.rect(M, y - 4, W - 2 * M, 6, 'F');
    head.forEach((h, i) => text(h, xs[i], { bold: true, size: 8, align: i >= rightFrom ? 'right' : 'left' }));
    line(6);
    for (const r of rows) {
      r.forEach((v, i) => text(v, xs[i], { size: 8, align: i >= rightFrom ? 'right' : 'left' }));
      line(4.6);
    }
    line(4);
  };

  text('Beacons', M, { bold: true, size: 11 });
  line(6);
  table(['Beacon', 'dN (m)', 'dE (m)', 'Shift (m)', 'Bearing', 'dRL (m)', 'Residual (m)', 'OK'],
    [M, 60, 80, 102, 130, 150, 175, W - M],
    c.points.map(p => [p.idA + (p.idB !== p.idA ? `>${p.idB}` : '') + (p.flagged ? ' !' : ''), sg(p.dN), sg(p.dE), p.shift.toFixed(3), p.bearingDms.replace(/[°]/g, 'd'), sg(p.dRL), (p.residualHelmert ?? p.residualTranslation).toFixed(3), p.withinTolerance ? 'yes' : 'NO']));

  text('Plots', M, { bold: true, size: 11 });
  line(6);
  table(['Plot', 'Area A (m2)', 'Area B (m2)', 'dArea (m2)', 'dArea (%)', 'dPerim (m)', 'Flag'],
    [M, 64, 92, 120, 145, 170, W - M],
    c.parcels.map(p => [p.plot, p.areaA?.toFixed(2) ?? '-', p.areaB?.toFixed(2) ?? '-', sg(p.dArea, 2), sg(p.dAreaPct, 2), sg(p.dPerimeter, 2), p.flagged || p.vertexListChanged ? '!' : '']));

  if (c.features.length) {
    text('Site features', M, { bold: true, size: 11 });
    line(6);
    table(['Feature', 'A', 'B', 'Change (%)', 'Moved (m)'], [M, 110, 140, 168, W - M],
      c.features.map(f => [`${f.name} (${f.kind})`, f.measureA != null ? `${f.measureA.toFixed(2)} ${f.unit === 'm²' ? 'm2' : f.unit}` : '-', f.measureB != null ? `${f.measureB.toFixed(2)} ${f.unit === 'm²' ? 'm2' : f.unit}` : '-', sg(f.dMeasurePct, 1), f.centroidShift?.toFixed(2) ?? '-']));
  }
  if (c.flags.length) {
    text('Flags', M, { bold: true, size: 11 });
    line(6);
    for (const f of c.flags) for (const l of doc.splitTextToSize(`• ${f.replace(/[−]/g, '-')}`, W - 2 * M) as string[]) { text(l, M); line(4.5); }
  }
  text('Comparison report, not a survey plan. Check flagged beacons on the ground before relying on either survey.', M, { size: 7 });
  return doc;
}
