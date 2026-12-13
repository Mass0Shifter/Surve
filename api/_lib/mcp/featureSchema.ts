import { z } from 'zod';
import type { CoordinatePoint, Parcel, SiteFeature } from '../../../src/engine/types.js';
import { analyseFeature, FEATURE_KINDS } from '../../../src/engine/features/siteFeatures.js';

const kinds = FEATURE_KINDS.map(k => k.kind) as [SiteFeature['kind'], ...SiteFeature['kind'][]];

export const pointRoleSchema = z.enum(['beacon', 'control', 'detail'])
  .describe('beacon (default), control, or detail = a corner of a site feature (never listed as a beacon)');

export const featureKindSchema = z.enum(kinds);

export const featureSchema = z.object({
  id: z.string().optional().describe('Defaults to feat_<name>'),
  kind: featureKindSchema,
  name: z.string().min(1).describe('e.g. "Mama\'s bungalow"'),
  geometry: z.enum(['point', 'polyline', 'polygon']).optional().describe('Defaults from the vertex count: 1 point, 2 line, 3+ polygon'),
  pointIds: z.array(z.string()).min(1).describe('Vertex point ids in order (normally role "detail" points)'),
  attributes: z.object({
    storeys: z.number().optional(), height: z.number().optional(), material: z.string().optional(),
    roof: z.string().optional(), notes: z.string().optional()
  }).optional(),
  color: z.string().optional(),
  hidden: z.boolean().optional()
});

export type FeatureInput = z.infer<typeof featureSchema>;

export function toFeature(f: FeatureInput, existingIds: Set<string>): SiteFeature {
  const base = `feat_${f.name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'feature'}`;
  let id = f.id || base;
  if (!f.id) { let n = 2; while (existingIds.has(id)) id = `${base}_${n++}`; }
  const geometry = f.geometry ?? (f.pointIds.length >= 3 ? 'polygon' : f.pointIds.length === 2 ? 'polyline' : 'point');
  return { ...f, id, geometry } as SiteFeature;
}

export function checkFeatureRefs(points: CoordinatePoint[], features: SiteFeature[]): void {
  const ids = new Set(points.map(p => p.id));
  for (const f of features) {
    const missing = f.pointIds.filter(id => !ids.has(id));
    if (missing.length) throw new Error(`Feature "${f.name}" uses point(s) that are not in the project: ${missing.join(', ')}`);
  }
}

const r = (v: number | null, d = 3) => (v == null ? null : Math.round(v * 10 ** d) / 10 ** d);

/** Feature with its computed footprint, self-crossing warning, host plot, setback and encroachment. */
export function featureReport(f: SiteFeature, points: CoordinatePoint[], parcels: Parcel[]) {
  const a = analyseFeature(f, points, parcels);
  return {
    ...f,
    areaSqm: r(a.area),
    length: r(a.length),
    crossesItself: a.selfIntersects || undefined,
    inPlot: a.hostPlotNumber,
    setback: r(a.setback),
    encroaches: a.encroaches || undefined,
    encroachments: a.encroaches ? a.encroachments.map(e => ({ plot: e.plotNumber, overlapSqm: r(e.overlapArea) })) : undefined,
    areaOutsideHostSqm: a.encroaches ? r(a.areaOutsideHost) : undefined
  };
}
