/**
 * Canvas drawing for site features and detail points (kept out of CadCanvas to keep it readable).
 * Also used by the Compare overlay and the share viewer.
 */
import type { CoordinatePoint, SiteFeature, CadLayers } from '../../engine/types';
import { featureKindInfo, featureLayerOn, effectiveGeometry, ringArea, centroid, polygonSelfIntersects } from '../../engine/features/siteFeatures';

type ToScreen = (e: number, n: number) => { x: number; y: number };

export interface FeatureDrawOptions {
  selectedFeatureId?: string | null;
  /** Override colour (Compare overlay draws B in one colour). */
  color?: string;
  /** Dashed outlines (Compare overlay B). */
  dashed?: boolean;
  /** 0-1 multiplier for fills. */
  fillAlpha?: number;
  showLabels?: boolean;
  showAreas?: boolean;
}

const hexA = (hex: string, a: number) => {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map(c => c + c).join('') : h, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
};

function hatch(ctx: CanvasRenderingContext2D, pts: { x: number; y: number }[], color: string, step = 7) {
  const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  ctx.save();
  ctx.beginPath();
  pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.closePath();
  ctx.clip();
  ctx.strokeStyle = color;
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  for (let d = minX - (maxY - minY); d < maxX; d += step) {
    ctx.moveTo(d, maxY);
    ctx.lineTo(d + (maxY - minY), minY);
  }
  ctx.stroke();
  ctx.restore();
}

function pointSymbol(ctx: CanvasRenderingContext2D, kind: string, x: number, y: number, color: string) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = hexA(color, 0.25);
  ctx.lineWidth = 1.4;
  if (kind === 'tree') {
    ctx.beginPath(); ctx.arc(x, y, 7, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x - 5, y - 5); ctx.lineTo(x + 5, y + 5); ctx.moveTo(x + 5, y - 5); ctx.lineTo(x - 5, y + 5); ctx.stroke();
  } else if (kind === 'well') {
    ctx.beginPath(); ctx.arc(x, y, 7, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  } else if (kind === 'pole') {
    ctx.beginPath(); ctx.arc(x, y, 3, 0, Math.PI * 2); ctx.fillStyle = color; ctx.fill();
    ctx.beginPath(); ctx.moveTo(x, y - 9); ctx.lineTo(x, y + 9); ctx.stroke();
  } else if (kind === 'rock') {
    ctx.beginPath();
    const r = [7, 5, 8, 6, 7, 5, 6];
    r.forEach((rr, i) => { const a = (i / r.length) * Math.PI * 2; const px = x + Math.cos(a) * rr, py = y + Math.sin(a) * rr; i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); });
    ctx.closePath(); ctx.fill(); ctx.stroke();
  } else {
    ctx.beginPath(); ctx.rect(x - 5, y - 5, 10, 10); ctx.fill(); ctx.stroke();
  }
  ctx.restore();
}

/** Line pattern for linear kinds. */
function lineDashFor(kind: string, dashed?: boolean): number[] {
  if (dashed) return [6, 4];
  if (kind === 'fence') return [8, 3, 2, 3];
  if (kind === 'drain') return [10, 4];
  return [];
}

export function drawFeatures(
  ctx: CanvasRenderingContext2D,
  features: SiteFeature[],
  points: CoordinatePoint[],
  toScreen: ToScreen,
  layers: Partial<CadLayers>,
  opts: FeatureDrawOptions = {}
): void {
  if (!featureLayerOn(layers, 'features')) return;
  const map = new Map(points.map(p => [p.id, p]));
  const showLabels = opts.showLabels ?? featureLayerOn(layers, 'featureLabels');
  const showAreas = opts.showAreas ?? featureLayerOn(layers, 'featureAreas');
  const fillA = opts.fillAlpha ?? 1;

  for (const f of features) {
    if (f.hidden) continue;
    const verts = f.pointIds.map(id => map.get(id)).filter(Boolean) as CoordinatePoint[];
    if (!verts.length) continue;
    const info = featureKindInfo(f.kind);
    const color = opts.color || f.color || info.color;
    const sel = f.id === opts.selectedFeatureId;
    const scr = verts.map(v => toScreen(v.easting, v.northing));
    const geom = effectiveGeometry(f, verts.length);
    const world = verts.map(v => ({ x: v.easting, y: v.northing }));

    ctx.save();
    if (geom === 'point') {
      pointSymbol(ctx, f.kind, scr[0].x, scr[0].y, sel ? '#10b981' : color);
    } else {
      ctx.beginPath();
      scr.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      if (geom === 'polygon') {
        ctx.closePath();
        ctx.fillStyle = hexA(color, (sel ? 0.22 : 0.1) * fillA);
        ctx.fill();
        if ((f.kind === 'building' || f.kind === 'structure') && fillA > 0) {
          hatch(ctx, scr, hexA(color, 0.45 * fillA));
          // hatch() leaves its own path behind; rebuild the outline before stroking
          ctx.beginPath();
          scr.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
          ctx.closePath();
        }
      }
      ctx.setLineDash(lineDashFor(f.kind, opts.dashed));
      ctx.strokeStyle = sel ? '#10b981' : color;
      ctx.lineWidth = sel ? 2.4 : f.kind === 'wall' ? 2.6 : 1.6;
      ctx.stroke();
      ctx.setLineDash([]);
      if (geom === 'polygon' && polygonSelfIntersects(world)) {
        // Warn on the map too: a crossed outline gives a wrong area.
        const c = scr.reduce((a, p) => ({ x: a.x + p.x / scr.length, y: a.y + p.y / scr.length }), { x: 0, y: 0 });
        ctx.fillStyle = '#ef4444';
        ctx.font = '700 11px "Inter", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('⚠ crosses itself', c.x, c.y - 16);
      }
    }

    if (showLabels || showAreas) {
      const c = geom === 'polygon' ? centroid(world) : world[0];
      const cs = toScreen(c.x, c.y);
      ctx.textAlign = 'center';
      let dy = geom === 'point' ? 18 : 0;
      if (showLabels && f.name) {
        ctx.fillStyle = sel ? '#10b981' : hexA(color, 1);
        ctx.font = '600 11px "Inter", sans-serif';
        ctx.fillText(f.name, cs.x, cs.y + dy);
        dy += 13;
      }
      if (showAreas && geom === 'polygon') {
        ctx.fillStyle = '#e2e8f0';
        ctx.font = '500 9px "JetBrains Mono", monospace';
        ctx.fillText(`${ringArea(world).toFixed(2)} m²`, cs.x, cs.y + dy);
      }
    }
    ctx.restore();
  }
}

/** Small grey squares for detail points (feature corners); labels off unless switched on. */
export function drawDetailPoint(
  ctx: CanvasRenderingContext2D,
  p: CoordinatePoint,
  x: number,
  y: number,
  selected: boolean,
  showLabel: boolean
): void {
  ctx.save();
  if (selected) {
    ctx.beginPath(); ctx.arc(x, y, 8, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(16, 185, 129, 0.3)'; ctx.fill();
  }
  ctx.fillStyle = selected ? '#10b981' : '#a8a29e';
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 0.8;
  ctx.fillRect(x - 2.5, y - 2.5, 5, 5);
  ctx.strokeRect(x - 2.5, y - 2.5, 5, 5);
  if (showLabel) {
    ctx.fillStyle = selected ? '#10b981' : '#d6d3d1';
    ctx.font = '500 9px "Inter", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(p.id, x + 5, y - 3);
  }
  ctx.restore();
}

/** World-space hit test: feature whose outline/symbol is nearest the click, within `radiusPx`. */
export function hitTestFeature(
  features: SiteFeature[],
  points: CoordinatePoint[],
  toScreen: ToScreen,
  x: number,
  y: number,
  radiusPx: number
): string | null {
  const map = new Map(points.map(p => [p.id, p]));
  let best: { id: string; d: number } | null = null;
  for (const f of features) {
    if (f.hidden) continue;
    const scr = f.pointIds.map(id => map.get(id)).filter(Boolean).map(v => toScreen(v!.easting, v!.northing));
    if (!scr.length) continue;
    const geom = effectiveGeometry(f, scr.length);
    let d = Infinity;
    if (geom === 'point') d = Math.hypot(scr[0].x - x, scr[0].y - y);
    else {
      const n = scr.length;
      for (let i = 0; i < (geom === 'polygon' ? n : n - 1); i++) {
        const a = scr[i], b = scr[(i + 1) % n];
        const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
        const t = l2 ? Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / l2)) : 0;
        d = Math.min(d, Math.hypot(x - (a.x + t * dx), y - (a.y + t * dy)));
      }
      if (geom === 'polygon') {
        // inside counts as a hit
        let inside = false;
        for (let i = 0, j = n - 1; i < n; j = i++) {
          const a = scr[i], b = scr[j];
          if ((a.y > y) !== (b.y > y) && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
        }
        if (inside) d = Math.min(d, radiusPx * 0.9);
      }
    }
    if (d <= radiusPx && (!best || d < best.d)) best = { id: f.id, d };
  }
  return best?.id ?? null;
}
