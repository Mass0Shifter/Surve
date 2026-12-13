import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CoordinatePoint, Parcel, SiteFeature } from '../engine/types';
import { featureKindInfo, featureVertices, effectiveGeometry, isDetailPoint, polygonSelfIntersects } from '../engine/features/siteFeatures';

/** One dataset drawn on the plan. A comparison draws two: A solid, B dashed. */
export interface PlanLayer {
  points: CoordinatePoint[];
  parcels: Parcel[];
  features: SiteFeature[];
  /** Stroke colour for plots and beacons. */
  color: string;
  dashed?: boolean;
  label?: string;
  showLabels?: boolean;
}

/** A shift vector (compare): drawn from `from` towards `to`, scaled by `exaggeration`. */
export interface PlanVector {
  id: string;
  from: { easting: number; northing: number };
  to: { easting: number; northing: number };
  ok: boolean;
}

export interface SharedPlanSvgProps {
  layers: PlanLayer[];
  vectors?: PlanVector[];
  exaggeration?: number;
  /** Highlighted point id (e.g. a row hovered in a table). */
  highlightId?: string | null;
  onPickPoint?: (id: string) => void;
  height?: number | string;
}

/** Colours that read on a light sheet (the CAD palette is tuned for the dark canvas). */
const LIGHT: Record<string, string> = {
  wall: '#475569', fence: '#525252', road: '#64748b', rock: '#78716c', pole: '#a16207', building: '#b45309', structure: '#c2410c'
};
const kindColor = (kind: string) => LIGHT[kind] ?? featureKindInfo(kind).color;

/**
 * Light, read-only plan drawn as SVG (grid north up). Used by shared links (/view/) and
 * by Compare Studio. Pan with drag, zoom with the wheel, pinch or the buttons.
 */
export const SharedPlanSvg: React.FC<SharedPlanSvgProps> = ({ layers, vectors = [], exaggeration = 1, highlightId, onPickPoint, height = 420 }) => {
  const extent = useMemo(() => {
    let minE = Infinity, minN = Infinity, maxE = -Infinity, maxN = -Infinity;
    for (const l of layers) for (const p of l.points) {
      if (p.hidden) continue;
      minE = Math.min(minE, p.easting); maxE = Math.max(maxE, p.easting);
      minN = Math.min(minN, p.northing); maxN = Math.max(maxN, p.northing);
    }
    if (!isFinite(minE)) return { minE: 0, minN: 0, w: 100, h: 100 };
    const w = Math.max(maxE - minE, 1), h = Math.max(maxN - minN, 1);
    const pad = Math.max(w, h) * 0.08;
    return { minE: minE - pad, minN: minN - pad, w: w + 2 * pad, h: h + 2 * pad };
  }, [layers]);

  // SVG user units: x = easting, y = -northing.
  const fit = useCallback(() => ({ x: extent.minE, y: -(extent.minN + extent.h), w: extent.w, h: extent.h }), [extent]);
  const [vb, setVb] = useState(fit);
  useEffect(() => setVb(fit()), [fit]);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const drag = useRef<{ x: number; y: number; vb: typeof vb } | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ d: number; vb: typeof vb } | null>(null);

  const toUser = (clientX: number, clientY: number, box = vb) => {
    const r = svgRef.current!.getBoundingClientRect();
    const s = Math.max(box.w / r.width, box.h / r.height);
    const ox = box.x + (box.w - r.width * s) / 2, oy = box.y + (box.h - r.height * s) / 2;
    return { x: ox + (clientX - r.left) * s, y: oy + (clientY - r.top) * s, s };
  };
  const zoomAt = (factor: number, cx?: number, cy?: number) => setVb(b => {
    const r = svgRef.current?.getBoundingClientRect();
    const c = r && cx !== undefined && cy !== undefined ? toUser(cx, cy, b) : { x: b.x + b.w / 2, y: b.y + b.h / 2 };
    const w = b.w * factor, h = b.h * factor;
    return { x: c.x - (c.x - b.x) * factor, y: c.y - (c.y - b.y) * factor, w, h };
  });

  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => { e.preventDefault(); zoomAt(e.deltaY > 0 ? 1.15 : 1 / 1.15, e.clientX, e.clientY); };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  });

  const onPointerDown = (e: React.PointerEvent) => {
    (e.target as Element).setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinch.current = { d: Math.hypot(a.x - b.x, a.y - b.y), vb };
      drag.current = null;
    } else {
      drag.current = { x: e.clientX, y: e.clientY, vb };
    }
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch.current && pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const f = pinch.current.d / Math.max(d, 1);
      const base = pinch.current.vb;
      const cx = base.x + base.w / 2, cy = base.y + base.h / 2;
      setVb({ x: cx - (base.w * f) / 2, y: cy - (base.h * f) / 2, w: base.w * f, h: base.h * f });
      return;
    }
    if (!drag.current) return;
    const r = svgRef.current!.getBoundingClientRect();
    const s = Math.max(drag.current.vb.w / r.width, drag.current.vb.h / r.height);
    setVb({ ...drag.current.vb, x: drag.current.vb.x - (e.clientX - drag.current.x) * s, y: drag.current.vb.y - (e.clientY - drag.current.y) * s });
  };
  const onPointerUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
    drag.current = null;
  };

  // Sizes in user units that stay constant on screen.
  const px = vb.w / 600;
  const fs = 11 * px;

  return (
    <div className="plan-svg-wrap" style={{ height }}>
      <svg
        ref={svgRef}
        className="plan-svg"
        viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`}
        preserveAspectRatio="xMidYMid meet"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        role="img"
        aria-label="Survey plan"
      >
        <defs>
          <pattern id="plan-hatch" patternUnits="userSpaceOnUse" width={6 * px} height={6 * px} patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2={6 * px} stroke="#b45309" strokeWidth={1 * px} strokeOpacity="0.55" />
          </pattern>
          <marker id="plan-arrow-ok" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" fill="#059669" />
          </marker>
          <marker id="plan-arrow-bad" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" fill="#dc2626" />
          </marker>
        </defs>

        {layers.map((l, li) => {
          const byId = new Map(l.points.map(p => [p.id, p]));
          const dash = l.dashed ? `${6 * px} ${4 * px}` : undefined;
          return (
            <g key={li} className="plan-layer">
              {l.features.filter(f => !f.hidden).map(f => {
                const v = featureVertices(f, l.points);
                if (!v.length) return null;
                const geom = effectiveGeometry(f, v.length);
                const color = kindColor(f.kind);
                const d = v.map((p, i) => `${i ? 'L' : 'M'}${p.easting},${-p.northing}`).join(' ');
                if (geom === 'point') {
                  const p = v[0];
                  return <g key={f.id}><circle cx={p.easting} cy={-p.northing} r={4 * px} fill="none" stroke={color} strokeWidth={1.5 * px} strokeDasharray={dash} />
                    {l.showLabels !== false && <text x={p.easting + 6 * px} y={-p.northing} fontSize={fs * 0.9} fill={color}>{f.name}</text>}</g>;
                }
                const closed = geom === 'polygon';
                const crosses = closed && polygonSelfIntersects(v.map(p => ({ x: p.easting, y: p.northing })));
                const cx = v.reduce((s, p) => s + p.easting, 0) / v.length, cy = v.reduce((s, p) => s + p.northing, 0) / v.length;
                return (
                  <g key={f.id}>
                    <path d={closed ? d + ' Z' : d} fill={closed && (f.kind === 'building' || f.kind === 'structure') && !l.dashed ? 'url(#plan-hatch)' : 'none'}
                      stroke={crosses ? '#dc2626' : color} strokeWidth={1.4 * px} strokeDasharray={dash ?? (f.kind === 'fence' ? `${3 * px} ${3 * px}` : undefined)} />
                    {l.showLabels !== false && <text x={cx} y={-cy} fontSize={fs * 0.9} fill={crosses ? '#dc2626' : color} textAnchor="middle">{crosses ? '⚠ ' : ''}{f.name}</text>}
                  </g>
                );
              })}

              {l.parcels.filter(pc => !pc.hidden).map(pc => {
                const v = pc.pointIds.map(id => byId.get(id)).filter((p): p is CoordinatePoint => !!p);
                if (v.length < 3) return null;
                const d = v.map((p, i) => `${i ? 'L' : 'M'}${p.easting},${-p.northing}`).join(' ') + ' Z';
                const cx = v.reduce((s, p) => s + p.easting, 0) / v.length, cy = v.reduce((s, p) => s + p.northing, 0) / v.length;
                return (
                  <g key={pc.id}>
                    <path d={d} fill={l.dashed ? 'none' : l.color} fillOpacity={0.06} stroke={l.color} strokeWidth={1.8 * px} strokeDasharray={dash} />
                    {l.showLabels !== false && <text x={cx} y={-cy} fontSize={fs * 1.2} fontWeight={700} fill={l.color} textAnchor="middle">{pc.plotNumber}</text>}
                  </g>
                );
              })}

              {l.points.filter(p => !p.hidden && !isDetailPoint(p)).map(p => {
                const hi = highlightId && p.id.toLowerCase() === highlightId.toLowerCase();
                return (
                  <g key={p.id} onClick={onPickPoint ? () => onPickPoint(p.id) : undefined} style={onPickPoint ? { cursor: 'pointer' } : undefined}>
                    {l.dashed
                      ? <rect x={p.easting - 3 * px} y={-p.northing - 3 * px} width={6 * px} height={6 * px} fill="#fff" stroke={l.color} strokeWidth={1.4 * px} />
                      : <circle cx={p.easting} cy={-p.northing} r={(hi ? 5 : 3.2) * px} fill={l.color} stroke="#fff" strokeWidth={0.8 * px} />}
                    {hi && <circle cx={p.easting} cy={-p.northing} r={9 * px} fill="none" stroke="#0ea5e9" strokeWidth={2 * px} />}
                    {l.showLabels !== false && <text x={p.easting + 5 * px} y={-p.northing - 5 * px} fontSize={fs} fill="#0f172a" fontFamily="JetBrains Mono, monospace">{p.id}</text>}
                  </g>
                );
              })}
            </g>
          );
        })}

        {vectors.map(v => {
          const dx = (v.to.easting - v.from.easting) * exaggeration, dy = (v.to.northing - v.from.northing) * exaggeration;
          if (Math.hypot(dx, dy) < 1e-9) return null;
          return <line key={v.id} x1={v.from.easting} y1={-v.from.northing} x2={v.from.easting + dx} y2={-(v.from.northing + dy)}
            stroke={v.ok ? '#059669' : '#dc2626'} strokeWidth={2 * px} markerEnd={`url(#plan-arrow-${v.ok ? 'ok' : 'bad'})`} />;
        })}

        {/* North arrow */}
        <g transform={`translate(${vb.x + vb.w - 24 * px}, ${vb.y + 30 * px})`}>
          <path d={`M0,${-16 * px} L${6 * px},${6 * px} L0,${2 * px} L${-6 * px},${6 * px} Z`} fill="#0f172a" />
          <text y={-19 * px} fontSize={fs} textAnchor="middle" fill="#0f172a" fontWeight={700}>N</text>
        </g>
      </svg>
      <div className="plan-zoom" role="group" aria-label="Zoom">
        <button type="button" onClick={() => zoomAt(1 / 1.4)} aria-label="Zoom in">+</button>
        <button type="button" onClick={() => zoomAt(1.4)} aria-label="Zoom out">−</button>
        <button type="button" onClick={() => setVb(fit())} aria-label="Fit plan">⤢</button>
      </div>
    </div>
  );
};

export default SharedPlanSvg;
