import React, { useEffect, useMemo, useState } from 'react';
import { Calculator, Plus, Trash2, Share2, MapPin, History as HistoryIcon } from 'lucide-react';
import { CoordinatePoint } from '../../engine/types';
import { inversePoints, forwardPoint } from '../../engine/cogo';
import { parseDMSToDecimal } from '../../engine/formats';
import {
  quickTraverse, backCompute, shapeArea, toDms, fromDms, ShapeKind, EN
} from '../../engine/fieldcalc/fieldCalc';
import {
  AreaUnit, AREA_UNIT_LABEL, formatAreaIn, formatAreaSummary, getPlotSizeSqm, setPlotSizeSqm,
  sqmTo, toSqm, DEFAULT_PLOT_SQM, LengthUnit, lengthToMetres, M_PER_FT
} from '../../engine/landUnits';
import { CalcRecord, loadCalcHistory, saveCalc, clearCalcHistory } from './calcHistory';

type Tab = 'traverse' | 'backcalc' | 'inverse' | 'area' | 'units' | 'angles' | 'history';

interface FieldCalculatorModalProps {
  isOpen: boolean;
  onClose: () => void;
  points: CoordinatePoint[];
  projectCode: string;
  /** Adds beacons (and a plot when there are 3 or more) to the current job. */
  onSaveToMap: (pts: CoordinatePoint[], plotName: string) => void;
}

const TABS: { id: Tab; label: string }[] = [
  { id: 'traverse', label: 'Traverse' },
  { id: 'backcalc', label: 'Back-calc' },
  { id: 'inverse', label: 'Inverse' },
  { id: 'area', label: 'Area' },
  { id: 'units', label: 'Units' },
  { id: 'angles', label: 'Angles' },
  { id: 'history', label: 'History' }
];

const f3 = (n: number) => (Math.abs(n) < 0.0005 ? 0 : n).toFixed(3);
const brg = (deg: number) => toDms(deg, 0).text;
const num = (s: string) => { const v = parseFloat(s); return isFinite(v) ? v : NaN; };

async function shareText(title: string, text: string) {
  const nav = navigator as Navigator & { share?: (d: { title: string; text: string }) => Promise<void> };
  try {
    if (nav.share) { await nav.share({ title, text }); return 'shared'; }
    await navigator.clipboard.writeText(text);
    return 'copied';
  } catch {
    return 'failed';
  }
}

const ResultActions: React.FC<{ title: string; text: string; onSave?: () => void; saveLabel?: string; record: Omit<CalcRecord, 'id' | 'at'> | null }> =
  ({ title, text, onSave, saveLabel, record }) => {
    const [note, setNote] = useState('');
    return (
      <div className="fc-actions">
        <button className="btn-secondary-sm" disabled={!record} onClick={() => { if (record) { saveCalc(record); setNote('Saved to history'); } }}>
          <HistoryIcon size={13} /> Save to history
        </button>
        <button className="btn-secondary-sm" onClick={async () => {
          const r = await shareText(title, text);
          setNote(r === 'shared' ? 'Shared' : r === 'copied' ? 'Copied to clipboard' : 'Could not share');
        }}>
          <Share2 size={13} /> Share result
        </button>
        {onSave && <button className="btn-primary-sm" onClick={() => { onSave(); setNote('Added to the map'); }}><MapPin size={13} /> {saveLabel}</button>}
        {note && <span className="fc-note" role="status">{note}</span>}
      </div>
    );
  };

/* ───────────────────────────── Traverse ───────────────────────────── */

interface LegRow { bearing: string; distance: string }

const TraverseTab: React.FC<{ projectCode: string; onSaveToMap: FieldCalculatorModalProps['onSaveToMap'] }> = ({ projectCode, onSaveToMap }) => {
  const [startE, setStartE] = useState('100000.000');
  const [startN, setStartN] = useState('500000.000');
  const [mode, setMode] = useState<'closed' | 'open' | 'tied'>('closed');
  const [endE, setEndE] = useState('');
  const [endN, setEndN] = useState('');
  const [fieldBook, setFieldBook] = useState(false);
  const [useAdjusted, setUseAdjusted] = useState(true);
  const [prefix, setPrefix] = useState('TR');
  const [legs, setLegs] = useState<LegRow[]>([
    { bearing: '90 00 00', distance: '100' },
    { bearing: '180 00 00', distance: '100' },
    { bearing: '270 00 00', distance: '100' },
    { bearing: '0 00 00', distance: '100' }
  ]);

  const parsed = legs.map(l => ({ bearingDeg: parseDMSToDecimal(l.bearing), distance: num(l.distance) }))
    .filter(l => isFinite(l.bearingDeg) && isFinite(l.distance) && l.distance > 0);
  const start: EN = { easting: num(startE), northing: num(startN) };
  const valid = isFinite(start.easting) && isFinite(start.northing) && parsed.length > 0;
  const end: EN | undefined = mode === 'tied' && isFinite(num(endE)) && isFinite(num(endN)) ? { easting: num(endE), northing: num(endN) } : undefined;
  const res = valid ? quickTraverse(start, parsed, mode === 'closed' ? 'start' : end) : null;
  const coords = res ? (res.closure && useAdjusted ? res.closure.adjusted : res.stations) : [];

  const setLeg = (i: number, k: keyof LegRow, v: string) => setLegs(ls => ls.map((l, j) => j === i ? { ...l, [k]: v } : l));

  const summary = res ? [
    `Traverse from E ${f3(start.easting)} N ${f3(start.northing)}, ${parsed.length} legs, ${f3(res.perimeter)} m`,
    ...(res.closure ? [`Misclosure ${f3(res.closure.linear)} m (1:${isFinite(res.closure.precisionDenominator) ? Math.round(res.closure.precisionDenominator).toLocaleString('en-US') : '∞'})`] : []),
    ...(res.areaSqm !== undefined ? [`Area ${formatAreaSummary(res.areaSqm)}`] : [])
  ].join('\n') : '';
  const fullText = res ? summary + '\n\n' + res.stations.map((s, i) =>
    `${s.label}\tE ${f3(coords[i].easting)}\tN ${f3(coords[i].northing)}${i ? `\t${brg(s.bearingDeg)}\t${f3(s.distance)} m` : ''}`).join('\n') : '';

  const pts: CoordinatePoint[] = res ? res.stations
    .map((_, i) => ({ id: `${prefix}${i}`, easting: coords[i].easting, northing: coords[i].northing }))
    .filter((_, i, arr) => !(mode === 'closed' && i === arr.length - 1)) : [];

  return (
    <div className="cogo-content">
      <div className="form-row-3">
        <div className="form-group"><label>Start easting (m)</label><input inputMode="decimal" value={startE} onChange={e => setStartE(e.target.value)} /></div>
        <div className="form-group"><label>Start northing (m)</label><input inputMode="decimal" value={startN} onChange={e => setStartN(e.target.value)} /></div>
        <div className="form-group"><label>Traverse type</label>
          <select value={mode} onChange={e => setMode(e.target.value as typeof mode)}>
            <option value="closed">Closed loop</option>
            <option value="tied">Tied to a known point</option>
            <option value="open">Open</option>
          </select>
        </div>
      </div>
      {mode === 'tied' && (
        <div className="form-row-2">
          <div className="form-group"><label>Known end easting (m)</label><input inputMode="decimal" value={endE} onChange={e => setEndE(e.target.value)} /></div>
          <div className="form-group"><label>Known end northing (m)</label><input inputMode="decimal" value={endN} onChange={e => setEndN(e.target.value)} /></div>
        </div>
      )}

      <table className="coord-table fc-table fc-legs">
        <thead><tr><th>Leg</th><th>Bearing (D M S or decimal)</th><th>Distance (m)</th><th aria-label="Remove leg" /></tr></thead>
        <tbody>
          {legs.map((l, i) => (
            <tr key={i}>
              <td>{i + 1}</td>
              <td><input aria-label={`Leg ${i + 1} bearing`} value={l.bearing} onChange={e => setLeg(i, 'bearing', e.target.value)} /></td>
              <td><input aria-label={`Leg ${i + 1} distance`} inputMode="decimal" value={l.distance} onChange={e => setLeg(i, 'distance', e.target.value)} /></td>
              <td><button className="icon-btn" aria-label={`Remove leg ${i + 1}`} onClick={() => setLegs(ls => ls.filter((_, j) => j !== i))}><Trash2 size={13} /></button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="fc-row">
        <button className="btn-secondary-sm" onClick={() => setLegs(ls => [...ls, { bearing: '', distance: '' }])}><Plus size={13} /> Add leg</button>
        <label className="fc-check"><input type="checkbox" checked={fieldBook} onChange={e => setFieldBook(e.target.checked)} /> Field-book columns (Σ|ΔN|, Σ|ΔE|, Σ distance)</label>
        {res?.closure && <label className="fc-check"><input type="checkbox" checked={useAdjusted} onChange={e => setUseAdjusted(e.target.checked)} /> Bowditch-adjusted coordinates</label>}
      </div>

      {res && (
        <>
          {res.closure && (
            <div className="cogo-result-card">
              <div className="result-main-grid">
                <div><div className="result-label">Linear misclosure</div><div className="result-val-large text-emerald">{f3(res.closure.linear)} m</div>
                  <div className="result-sub">ΔN {f3(res.closure.miscloseN)} · ΔE {f3(res.closure.miscloseE)}</div></div>
                <div><div className="result-label">Accuracy</div><div className="result-val-large text-cyan">1 : {isFinite(res.closure.precisionDenominator) ? Math.round(res.closure.precisionDenominator).toLocaleString('en-US') : '∞'}</div>
                  <div className="result-sub">Perimeter {f3(res.perimeter)} m</div></div>
              </div>
              {res.areaSqm !== undefined && <div className="result-sub fc-area">Area: {formatAreaSummary(res.areaSqm)}</div>}
            </div>
          )}
          <div className="fc-scroll">
            <table className="coord-table fc-table">
              <thead><tr><th>Station</th><th>ΔN</th><th>ΔE</th>{fieldBook && <><th>Σ|ΔN|</th><th>Σ|ΔE|</th><th>Σ dist</th></>}<th>Easting</th><th>Northing</th></tr></thead>
              <tbody>
                {res.stations.map((s, i) => (
                  <tr key={i}>
                    <td>{s.label}</td><td>{i ? f3(s.deltaN) : ''}</td><td>{i ? f3(s.deltaE) : ''}</td>
                    {fieldBook && <><td>{i ? f3(s.sumAbsDeltaN) : ''}</td><td>{i ? f3(s.sumAbsDeltaE) : ''}</td><td>{i ? f3(s.sumDistance) : ''}</td></>}
                    <td>{f3(coords[i].easting)}</td><td>{f3(coords[i].northing)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="fc-row">
            <div className="form-group fc-prefix"><label>Beacon prefix</label><input value={prefix} onChange={e => setPrefix(e.target.value.replace(/\s/g, ''))} /></div>
          </div>
          <ResultActions title="Traverse" text={fullText} saveLabel="Add beacons to map"
            onSave={() => onSaveToMap(pts, `${prefix}-TRAVERSE`)}
            record={{ kind: 'Traverse', projectCode, title: `Traverse, ${parsed.length} legs`, summary }} />
        </>
      )}
    </div>
  );
};

/* ───────────────────────────── Back-calc (BARC) ───────────────────────────── */

const BackCalcTab: React.FC<{ points: CoordinatePoint[]; projectCode: string; onSaveToMap: FieldCalculatorModalProps['onSaveToMap'] }> = ({ points, projectCode, onSaveToMap }) => {
  const [text, setText] = useState('P1, 1000, 1000\nP2, 1050, 1000\nP3, 1050, 1080\nP4, 1000, 1080');
  const [close, setClose] = useState(true);
  const [plotName, setPlotName] = useState('BC-1');

  const rows = useMemo(() => text.split(/\r?\n/).map(l => l.trim()).filter(Boolean).map((l, i) => {
    const parts = l.split(/[,\t;]+|\s+/).filter(Boolean);
    if (parts.length >= 3 && isNaN(Number(parts[0]))) return { id: parts[0], easting: num(parts[1]), northing: num(parts[2]) };
    return { id: `P${i + 1}`, easting: num(parts[0]), northing: num(parts[1]) };
  }).filter(r => isFinite(r.easting) && isFinite(r.northing)), [text]);
  const res = rows.length >= 2 ? backCompute(rows, close) : null;

  const summary = res ? `${rows.length} points, perimeter ${f3(res.perimeter)} m${res.closedOnFirst ? `, area ${formatAreaSummary(res.areaSqm)}` : ''}` : '';
  const fullText = res ? summary + '\n\n' + res.legs.map(l => `${l.from}→${l.to}\t${brg(l.bearingDeg)}\t${f3(l.distance)} m`).join('\n') : '';
  const unique = rows.filter((r, i) => !(i === rows.length - 1 && i > 1 && Math.hypot(r.easting - rows[0].easting, r.northing - rows[0].northing) < 0.001));

  return (
    <div className="cogo-content">
      <div className="form-group">
        <label htmlFor="fc-bc-input">Coordinates: one per line as ID, Easting, Northing (or just Easting, Northing)</label>
        <textarea id="fc-bc-input" rows={6} className="fc-textarea" value={text} onChange={e => setText(e.target.value)} />
      </div>
      <div className="fc-row">
        {points.length > 0 && <button className="btn-secondary-sm" onClick={() => setText(points.map(p => `${p.id}, ${f3(p.easting)}, ${f3(p.northing)}`).join('\n'))}>Use beacons from this job</button>}
        <label className="fc-check"><input type="checkbox" checked={close} onChange={e => setClose(e.target.checked)} /> Close back to the first point</label>
      </div>
      {res && (
        <>
          <div className="fc-scroll">
            <table className="coord-table fc-table">
              <thead><tr><th>From → To</th><th>Bearing</th><th>Distance (m)</th><th>ΔN</th><th>ΔE</th><th>Running area (m²)</th></tr></thead>
              <tbody>
                {res.legs.map((l, i) => (
                  <tr key={i}><td>{l.from} → {l.to}</td><td>{brg(l.bearingDeg)}</td><td>{f3(l.distance)}</td><td>{f3(l.deltaN)}</td><td>{f3(l.deltaE)}</td><td>{l.runningAreaSqm.toFixed(2)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="cogo-result-card">
            <div className="result-label">{res.closedOnFirst ? 'Area' : 'Perimeter (open figure)'}</div>
            <div className="result-val-large text-emerald">{res.closedOnFirst ? formatAreaIn(res.areaSqm, 'sqm') : `${f3(res.perimeter)} m`}</div>
            {res.closedOnFirst && <div className="result-sub">{formatAreaSummary(res.areaSqm)} · perimeter {f3(res.perimeter)} m</div>}
          </div>
          <div className="fc-row"><div className="form-group fc-prefix"><label>Plot name</label><input value={plotName} onChange={e => setPlotName(e.target.value)} /></div></div>
          <ResultActions title="Back-computation" text={fullText} saveLabel={unique.length >= 3 ? 'Save as plot' : 'Add beacons to map'}
            onSave={() => onSaveToMap(unique.map(r => ({ id: r.id, easting: r.easting, northing: r.northing })), plotName || 'BC-1')}
            record={{ kind: 'Back-calc', projectCode, title: `Back-computation, ${rows.length} points`, summary }} />
        </>
      )}
    </div>
  );
};

/* ───────────────────────────── Inverse / forward ───────────────────────────── */

const InverseTab: React.FC<{ points: CoordinatePoint[]; projectCode: string }> = ({ points, projectCode }) => {
  const [a, setA] = useState(points[0]?.id || '');
  const [b, setB] = useState(points[1]?.id || '');
  const [origin, setOrigin] = useState(points[0]?.id || '');
  const [bearing, setBearing] = useState('45 30 00');
  const [dist, setDist] = useState('100');
  const p1 = points.find(p => p.id === a), p2 = points.find(p => p.id === b), o = points.find(p => p.id === origin);
  const inv = p1 && p2 && p1 !== p2 ? inversePoints(p1, p2) : null;
  const fwd = o && isFinite(num(dist)) ? forwardPoint(o, parseDMSToDecimal(bearing), num(dist), 'NEW') : null;
  if (points.length < 1) return <div className="hint-text">Add beacons to the job to inverse between them. For typed coordinates, use Back-calc.</div>;
  const opts = points.map(p => <option key={p.id} value={p.id}>{p.id}</option>);
  const invText = inv ? `${a} → ${b}: ${inv.bearing.formatted}, ${f3(inv.distance)} m` : '';
  return (
    <div className="cogo-content">
      <h4 className="fc-h">Inverse: bearing and distance between two beacons</h4>
      <div className="form-row-2">
        <div className="form-group"><label>From</label><select value={a} onChange={e => setA(e.target.value)}>{opts}</select></div>
        <div className="form-group"><label>To</label><select value={b} onChange={e => setB(e.target.value)}>{opts}</select></div>
      </div>
      {inv && <div className="cogo-result-card"><div className="result-main-grid">
        <div><div className="result-label">Bearing</div><div className="result-val-large text-emerald">{inv.bearing.formatted}</div></div>
        <div><div className="result-label">Distance</div><div className="result-val-large text-cyan">{f3(inv.distance)} m</div>
          <div className="result-sub">ΔE {f3(inv.deltaEasting)} · ΔN {f3(inv.deltaNorthing)}</div></div>
      </div></div>}
      {inv && <ResultActions title="Inverse" text={invText} record={{ kind: 'Inverse', projectCode, title: `Inverse ${a} → ${b}`, summary: invText }} />}

      <h4 className="fc-h">Forward: new point from a bearing and distance</h4>
      <div className="form-row-3">
        <div className="form-group"><label>From beacon</label><select value={origin} onChange={e => setOrigin(e.target.value)}>{opts}</select></div>
        <div className="form-group"><label>Bearing (D M S)</label><input value={bearing} onChange={e => setBearing(e.target.value)} /></div>
        <div className="form-group"><label>Distance (m)</label><input inputMode="decimal" value={dist} onChange={e => setDist(e.target.value)} /></div>
      </div>
      {fwd && <div className="cogo-result-card"><div className="result-main-grid">
        <div><div className="result-label">Easting</div><div className="result-val-large text-emerald">{f3(fwd.easting)}</div></div>
        <div><div className="result-label">Northing</div><div className="result-val-large text-cyan">{f3(fwd.northing)}</div></div>
      </div></div>}
    </div>
  );
};

/* ───────────────────────────── Area ───────────────────────────── */

const SHAPES: { id: ShapeKind; label: string; fields: string[] }[] = [
  { id: 'rectangle', label: 'Rectangle', fields: ['Length', 'Width'] },
  { id: 'triangle3', label: 'Triangle (3 sides)', fields: ['Side a', 'Side b', 'Side c'] },
  { id: 'triangle', label: 'Triangle (base, height)', fields: ['Base', 'Height'] },
  { id: 'trapezoid', label: 'Trapezoid', fields: ['Parallel side a', 'Parallel side b', 'Height'] },
  { id: 'circle', label: 'Circle', fields: ['Radius'] }
];

const AreaTab: React.FC<{ projectCode: string }> = ({ projectCode }) => {
  const [shape, setShape] = useState<ShapeKind>('rectangle');
  const [unit, setUnit] = useState<LengthUnit>('ft');
  const [vals, setVals] = useState<string[]>(['120', '60', '']);
  const def = SHAPES.find(s => s.id === shape)!;
  const nums = def.fields.map((_, i) => lengthToMetres(num(vals[i] ?? ''), unit));
  const ok = nums.every(v => isFinite(v) && v > 0);
  const r = ok ? shapeArea(shape, nums) : null;
  const summary = r ? `${def.label} ${def.fields.map((f, i) => `${f.toLowerCase()} ${vals[i]} ${unit}`).join(', ')}: ${formatAreaSummary(r.areaSqm)}` : '';
  return (
    <div className="cogo-content">
      <div className="form-row-2">
        <div className="form-group"><label>Shape</label><select value={shape} onChange={e => setShape(e.target.value as ShapeKind)}>{SHAPES.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}</select></div>
        <div className="form-group"><label>Lengths in</label><select value={unit} onChange={e => setUnit(e.target.value as LengthUnit)}><option value="m">metres</option><option value="ft">feet</option></select></div>
      </div>
      <div className="form-row-3">
        {def.fields.map((f, i) => (
          <div className="form-group" key={f}><label>{f} ({unit})</label>
            <input inputMode="decimal" value={vals[i] ?? ''} onChange={e => setVals(v => { const n = [...v]; n[i] = e.target.value; return n; })} /></div>
        ))}
      </div>
      {r && (
        <>
          <div className="cogo-result-card">
            <div className="result-label">Area</div>
            <div className="fc-unit-grid">
              {(['sqm', 'sqft', 'ha', 'acre', 'plot'] as AreaUnit[]).map(u => <div key={u}><div className="result-val-large">{formatAreaIn(r.areaSqm, u).split(' ')[0]}</div><div className="result-sub">{AREA_UNIT_LABEL[u]}</div></div>)}
            </div>
            {r.perimeterM !== undefined && <div className="result-sub fc-area">Perimeter {f3(r.perimeterM)} m ({f3(r.perimeterM / M_PER_FT)} ft)</div>}
          </div>
          <ResultActions title="Area" text={summary} record={{ kind: 'Area', projectCode, title: def.label, summary }} />
        </>
      )}
    </div>
  );
};

/* ───────────────────────────── Units ───────────────────────────── */

const UnitsTab: React.FC<{ projectCode: string }> = ({ projectCode }) => {
  const [value, setValue] = useState('1');
  const [from, setFrom] = useState<AreaUnit>('acre');
  const [plotSqm, setPlotSqm] = useState(getPlotSizeSqm());
  const [len, setLen] = useState('100');
  const [lenUnit, setLenUnit] = useState<LengthUnit>('ft');
  const sqm = toSqm(num(value), from, plotSqm);
  const summary = isFinite(sqm) ? `${value} ${AREA_UNIT_LABEL[from]} = ${formatAreaSummary(sqm, plotSqm)}` : '';
  const presets = [
    { label: '60 × 120 ft (668.9 m²)', sqm: DEFAULT_PLOT_SQM },
    { label: '50 × 100 ft (464.5 m²)', sqm: 50 * 100 * M_PER_FT * M_PER_FT },
    { label: '18 × 36 m (648 m²)', sqm: 648 }
  ];
  const lm = lengthToMetres(num(len), lenUnit);
  return (
    <div className="cogo-content">
      <h4 className="fc-h">Area</h4>
      <div className="form-row-2">
        <div className="form-group"><label>Value</label><input inputMode="decimal" value={value} onChange={e => setValue(e.target.value)} /></div>
        <div className="form-group"><label>Unit</label><select value={from} onChange={e => setFrom(e.target.value as AreaUnit)}>
          {(Object.keys(AREA_UNIT_LABEL) as AreaUnit[]).map(u => <option key={u} value={u}>{AREA_UNIT_LABEL[u]}</option>)}</select></div>
      </div>
      {isFinite(sqm) && (
        <div className="cogo-result-card"><div className="fc-unit-grid">
          {(['sqm', 'sqft', 'ha', 'acre', 'plot'] as AreaUnit[]).map(u => <div key={u}><div className="result-val-large">{sqmTo(sqm, u, plotSqm).toLocaleString('en-US', { maximumFractionDigits: u === 'sqft' || u === 'sqm' ? 2 : 4 })}</div><div className="result-sub">{AREA_UNIT_LABEL[u]}</div></div>)}
        </div></div>
      )}
      {summary && <ResultActions title="Unit conversion" text={summary} record={{ kind: 'Units', projectCode, title: `${value} ${AREA_UNIT_LABEL[from]}`, summary }} />}

      <div className="form-group">
        <label>Size of one plot (used everywhere in the app)</label>
        <select value={presets.find(p => Math.abs(p.sqm - plotSqm) < 0.01)?.label ?? 'custom'} onChange={e => {
          const p = presets.find(x => x.label === e.target.value);
          if (p) { setPlotSqm(p.sqm); setPlotSizeSqm(p.sqm); }
        }}>
          {presets.map(p => <option key={p.label} value={p.label}>{p.label}</option>)}
          <option value="custom" disabled>Custom ({plotSqm.toFixed(1)} m²)</option>
        </select>
      </div>

      <h4 className="fc-h">Length</h4>
      <div className="form-row-2">
        <div className="form-group"><label>Value</label><input inputMode="decimal" value={len} onChange={e => setLen(e.target.value)} /></div>
        <div className="form-group"><label>Unit</label><select value={lenUnit} onChange={e => setLenUnit(e.target.value as LengthUnit)}><option value="ft">feet</option><option value="m">metres</option></select></div>
      </div>
      {isFinite(lm) && <div className="result-sub">{lenUnit === 'ft' ? `${f3(lm)} m` : `${f3(lm / M_PER_FT)} ft`}</div>}
    </div>
  );
};

/* ───────────────────────────── Angles ───────────────────────────── */

const AnglesTab: React.FC<{ projectCode: string }> = ({ projectCode }) => {
  const [dd, setDd] = useState('190.62');
  const [d, setD] = useState('277');
  const [m, setM] = useState('07');
  const [s, setS] = useState('30');
  const ddv = num(dd);
  const dms = isFinite(ddv) ? toDms(ddv, 2) : null;
  const back = fromDms(num(d) || 0, num(m) || 0, num(s) || 0);
  const summary = `${dd}° = ${dms?.text ?? '?'}; ${d}°${m}'${s}" = ${back.toFixed(6)}°`;
  return (
    <div className="cogo-content">
      <h4 className="fc-h">Decimal degrees to D M S</h4>
      <div className="form-group"><label>Decimal degrees</label><input inputMode="decimal" value={dd} onChange={e => setDd(e.target.value)} /></div>
      {dms && <div className="cogo-result-card"><div className="result-val-large text-emerald">{dms.text}</div>
        <div className="result-sub">Back bearing {toDms(((ddv % 360) + 540) % 360, 2).text}</div></div>}
      <h4 className="fc-h">D M S to decimal degrees</h4>
      <div className="form-row-3">
        <div className="form-group"><label>Degrees</label><input inputMode="numeric" value={d} onChange={e => setD(e.target.value)} /></div>
        <div className="form-group"><label>Minutes</label><input inputMode="numeric" value={m} onChange={e => setM(e.target.value)} /></div>
        <div className="form-group"><label>Seconds</label><input inputMode="decimal" value={s} onChange={e => setS(e.target.value)} /></div>
      </div>
      <div className="cogo-result-card"><div className="result-val-large text-cyan">{back.toFixed(6)}°</div></div>
      <ResultActions title="Angle conversion" text={summary} record={{ kind: 'Angles', projectCode, title: 'Angle conversion', summary }} />
    </div>
  );
};

/* ───────────────────────────── History ───────────────────────────── */

const HistoryTab: React.FC<{ projectCode: string }> = ({ projectCode }) => {
  const [items, setItems] = useState<CalcRecord[]>([]);
  const [onlyJob, setOnlyJob] = useState(true);
  useEffect(() => setItems(loadCalcHistory()), []);
  const shown = onlyJob ? items.filter(i => i.projectCode === projectCode) : items;
  return (
    <div className="cogo-content">
      <div className="fc-row">
        <label className="fc-check"><input type="checkbox" checked={onlyJob} onChange={e => setOnlyJob(e.target.checked)} /> This job only ({projectCode})</label>
        {items.length > 0 && <button className="btn-secondary-sm" onClick={() => { clearCalcHistory(); setItems([]); }}><Trash2 size={13} /> Clear all</button>}
      </div>
      {shown.length === 0 ? <div className="hint-text">Saved calculations appear here. Use "Save to history" on any result.</div> : (
        <ul className="fc-history">
          {shown.map(r => (
            <li key={r.id}>
              <div className="fc-history-head"><strong>{r.title}</strong><span>{r.kind} · {r.projectCode} · {new Date(r.at).toLocaleString()}</span></div>
              <pre className="fc-history-body">{r.summary}</pre>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

/* ───────────────────────────── Shell ───────────────────────────── */

export const FieldCalculatorModal: React.FC<FieldCalculatorModalProps> = ({ isOpen, onClose, points, projectCode, onSaveToMap }) => {
  const [tab, setTab] = useState<Tab>('traverse');
  if (!isOpen) return null;
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content fc-modal" role="dialog" aria-modal="true" aria-labelledby="fc-title" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title" id="fc-title"><Calculator size={18} className="text-emerald" /><span>Field Calculator</span></div>
          <button className="icon-btn" aria-label="Close Field Calculator" onClick={onClose}>✕</button>
        </div>
        <div className="cogo-tabs fc-tabs" role="tablist">
          {TABS.map(t => (
            <button key={t.id} role="tab" aria-selected={tab === t.id} className={`cogo-tab-btn ${tab === t.id ? 'active' : ''}`} onClick={() => setTab(t.id)}>{t.label}</button>
          ))}
        </div>
        <div className="modal-body">
          {tab === 'traverse' && <TraverseTab projectCode={projectCode} onSaveToMap={onSaveToMap} />}
          {tab === 'backcalc' && <BackCalcTab points={points} projectCode={projectCode} onSaveToMap={onSaveToMap} />}
          {tab === 'inverse' && <InverseTab points={points} projectCode={projectCode} />}
          {tab === 'area' && <AreaTab projectCode={projectCode} />}
          {tab === 'units' && <UnitsTab projectCode={projectCode} />}
          {tab === 'angles' && <AnglesTab projectCode={projectCode} />}
          {tab === 'history' && <HistoryTab projectCode={projectCode} />}
        </div>
      </div>
    </div>
  );
};
