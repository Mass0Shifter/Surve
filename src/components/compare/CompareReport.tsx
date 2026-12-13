import React, { useMemo, useState } from 'react';
import type { ProjectComparison, PointDelta } from '../../engine/compare/projectCompare';
import { SharedPlanSvg, PlanLayer, PlanVector } from '../../viewer/SharedPlanSvg';
import type { CompareSide } from '../../engine/compare/projectCompare';
import './compare.css';

const f3 = (v: number | null | undefined) => (v == null ? '—' : v.toFixed(3));
const f2 = (v: number | null | undefined) => (v == null ? '—' : v.toFixed(2));
const sgn = (v: number | null | undefined, d = 3) => (v == null ? '—' : `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(d)}`);

type SortKey = 'id' | 'dN' | 'dE' | 'shift' | 'resid';

export interface CompareReportProps {
  comparison: ProjectComparison;
  a: CompareSide & { title: string };
  b: CompareSide & { title: string };
  exaggeration: number;
  onExaggeration: (v: number) => void;
  mapHeight?: string | number;
  theme?: 'light' | 'dark';
}

/**
 * Summary card, map (A solid, B dashed, shift vectors) and sortable tables.
 * Used by Compare Studio in the app and by comparison links on /view/.
 */
export const CompareReport: React.FC<CompareReportProps> = ({ comparison: c, a, b, exaggeration, onExaggeration, mapHeight = 'min(55vh, 480px)', theme = 'light' }) => {
  const [tab, setTab] = useState<'beacons' | 'plots' | 'features' | 'flags'>('beacons');
  const [sort, setSort] = useState<{ k: SortKey; desc: boolean }>({ k: 'shift', desc: true });
  const [hi, setHi] = useState<string | null>(null);

  const layers: PlanLayer[] = useMemo(() => [
    { points: a.points, parcels: a.parcels, features: a.features ?? [], color: '#0f766e', label: a.title },
    { points: b.points, parcels: b.parcels, features: b.features ?? [], color: '#b91c1c', dashed: true, label: b.title, showLabels: false }
  ], [a, b]);
  const vectors: PlanVector[] = useMemo(() => c.points.map(p => ({ id: p.idA, from: p.a, to: p.b, ok: p.withinTolerance })), [c]);

  const rows = useMemo(() => {
    const val = (p: PointDelta) => sort.k === 'id' ? p.idA : sort.k === 'dN' ? p.dN : sort.k === 'dE' ? p.dE : sort.k === 'shift' ? p.shift : (p.residualHelmert ?? p.residualTranslation);
    return [...c.points].sort((x, y) => {
      const vx = val(x), vy = val(y);
      const r = typeof vx === 'string' ? vx.localeCompare(vy as string, undefined, { numeric: true }) : (vx as number) - (vy as number);
      return sort.desc ? -r : r;
    });
  }, [c, sort]);
  const th = (k: SortKey, label: string, cls = '') => (
    <th className={`sortable ${cls}`} aria-sort={sort.k === k ? (sort.desc ? 'descending' : 'ascending') : 'none'}
      onClick={() => setSort(s => ({ k, desc: s.k === k ? !s.desc : k !== 'id' }))}>
      {label}{sort.k === k ? (sort.desc ? ' ▾' : ' ▴') : ''}
    </th>
  );

  const cls = c.classification === 'no significant change' ? 'good' : c.classification === 'consistent shift' ? 'info' : c.classification === 'shift + rotation/scale' ? 'warn' : 'bad';
  const fit = c.helmert ?? c.translation;

  return (
    <div className={`cmp ${theme === 'dark' ? 'theme-dark' : ''}`}>
      <section className={`cmp-summary ${cls}`}>
        <div className="cmp-class">{c.classification}</div>
        <p className="cmp-verdict">{c.verdict}</p>
        <div className="cmp-stats">
          <div><span>Beacons matched</span><strong>{c.summary.matched}</strong></div>
          <div><span>Within {c.tolerance.toFixed(2)} m</span><strong>{c.summary.withinTolerance}/{c.summary.matched}</strong></div>
          <div><span>RMS shift</span><strong>{f3(c.summary.rmsShift)} m</strong></div>
          <div><span>Max shift</span><strong>{f3(c.summary.maxShift)} m{c.summary.maxShiftId ? ` (${c.summary.maxShiftId})` : ''}</strong></div>
          <div><span>Mean ΔN / ΔE</span><strong>{sgn(c.summary.meanDN)} / {sgn(c.summary.meanDE)}</strong></div>
          {c.helmert && <div><span>Best rotation / scale</span><strong>{sgn(c.helmert.rotationSeconds, 1)}" / {sgn(c.helmert.scalePpm, 0)} ppm</strong></div>}
          {fit && <div><span>Worst after best fit</span><strong>{f3(fit.maxResidual)} m{fit.maxResidualId ? ` (${fit.maxResidualId})` : ''}</strong></div>}
        </div>
      </section>

      <div className="cmp-legend">
        <span><i className="sw a" /> A: {a.title}</span>
        <span><i className="sw b" /> B: {b.title}</span>
        <label className="cmp-exag">
          Vectors ×{exaggeration}
          <input type="range" min={1} max={50} step={1} value={exaggeration} onChange={e => onExaggeration(Number(e.target.value))} aria-label="Vector exaggeration" />
        </label>
      </div>
      <SharedPlanSvg layers={layers} vectors={vectors} exaggeration={exaggeration} highlightId={hi} onPickPoint={id => { setHi(id); setTab('beacons'); }} height={mapHeight} />

      <div className="cmp-tabs" role="tablist">
        {([['beacons', `Beacons (${c.points.length})`], ['plots', `Plots (${c.parcels.length})`], ['features', `Features (${c.features.length})`], ['flags', `Flags (${c.flags.length})`]] as const).map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'active' : ''} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>

      <div className="cmp-table-wrap">
        {tab === 'beacons' && (
          <table className="cmp-table">
            <thead><tr>{th('id', 'Beacon')}{th('dN', 'ΔN', 'num')}{th('dE', 'ΔE', 'num')}{th('shift', 'Shift', 'num')}<th className="hide-sm">Bearing</th><th className="num hide-sm">ΔRL</th>{th('resid', 'Resid.', 'num')}</tr></thead>
            <tbody>
              {rows.map(p => (
                <tr key={p.idA} className={`${p.withinTolerance ? 'ok' : 'bad'} ${hi === p.idA ? 'hi' : ''}`} onClick={() => setHi(p.idA)}>
                  <td className="mono"><strong>{p.idA}</strong>{p.idB !== p.idA ? ` → ${p.idB}` : ''}{p.flagged ? ' ⚑' : ''}</td>
                  <td className="num">{sgn(p.dN)}</td><td className="num">{sgn(p.dE)}</td><td className="num"><strong>{f3(p.shift)}</strong></td>
                  <td className="mono hide-sm">{p.bearingDms}</td><td className="num hide-sm">{sgn(p.dRL)}</td>
                  <td className="num">{f3(p.residualHelmert ?? p.residualTranslation)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {tab === 'plots' && (
          <table className="cmp-table">
            <thead><tr><th>Plot</th><th className="num">Area A</th><th className="num">Area B</th><th className="num">Δ m²</th><th className="num">Δ %</th><th className="num hide-sm">Δ perim.</th><th className="hide-sm">Moved beacons</th></tr></thead>
            <tbody>
              {c.parcels.map(p => (
                <tr key={p.plot} className={p.flagged || p.vertexListChanged ? 'bad' : 'ok'}>
                  <td><strong>{p.plot}</strong>{!p.inA ? ' (B only)' : !p.inB ? ' (A only)' : ''}{p.vertexListChanged ? ' ⚑' : ''}</td>
                  <td className="num">{f2(p.areaA)}</td><td className="num">{f2(p.areaB)}</td><td className="num">{sgn(p.dArea, 2)}</td><td className="num"><strong>{sgn(p.dAreaPct, 2)}</strong></td>
                  <td className="num hide-sm">{sgn(p.dPerimeter, 2)}</td><td className="mono hide-sm">{p.movedVertices.join(', ') || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {tab === 'features' && (c.features.length === 0 ? <p className="cmp-empty">No site features in either project. Group building points into features to compare footprints.</p> : (
          <table className="cmp-table">
            <thead><tr><th>Feature</th><th className="hide-sm">Kind</th><th className="num">A</th><th className="num">B</th><th className="num">Δ %</th><th className="num">Moved</th></tr></thead>
            <tbody>
              {c.features.map(f => (
                <tr key={`${f.kind}-${f.name}`} className={f.dMeasurePct != null && Math.abs(f.dMeasurePct) > 1 ? 'bad' : 'ok'}>
                  <td><strong>{f.name}</strong>{!f.inA ? ' (B only)' : !f.inB ? ' (A only)' : ''}</td><td className="hide-sm">{f.kind}</td>
                  <td className="num">{f.measureA != null ? `${f2(f.measureA)} ${f.unit}` : '—'}</td><td className="num">{f.measureB != null ? `${f2(f.measureB)} ${f.unit}` : '—'}</td>
                  <td className="num">{sgn(f.dMeasurePct, 1)}</td><td className="num">{f.centroidShift != null ? `${f2(f.centroidShift)} m` : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ))}
        {tab === 'flags' && (c.flags.length === 0 ? <p className="cmp-empty">Nothing flagged.</p> : (
          <ul className="cmp-flags">{c.flags.map((f, i) => <li key={i}>{f}</li>)}</ul>
        ))}
      </div>
      <p className="cmp-note">Deltas are B − A. Green: within {c.tolerance.toFixed(2)} m; red: outside. ⚑ = shift over 3× the median, or the plot's beacon list changed. Areas use the vertex order as entered.</p>
    </div>
  );
};

export default CompareReport;
