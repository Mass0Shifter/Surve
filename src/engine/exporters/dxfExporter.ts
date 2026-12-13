import { CoordinatePoint, Parcel, ProjectMetadata, SiteFeature } from '../types.js';
import { computeParcel } from '../cogo.js';
import { isDetailPoint, featureKindInfo, featureVertices, effectiveGeometry, centroid, DETAIL_POINT_CAD_LAYER, FEATURE_KINDS } from '../features/siteFeatures.js';

/**
 * Sanitizes strings for strict AutoCAD DXF R12/2000 ASCII compatibility.
 */
function sanitizeDxfText(text: string): string {
  if (!text) return '';
  return text
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\\/g, '/')
    .replace(/[^\x20-\x7E]/g, '') // Keep printable ASCII
    .trim();
}

/**
 * Generates an industry-standard ASCII DXF (Release 12/2000 format)
 * readable by all versions of AutoCAD, Civil 3D, QGIS, ArcGIS, and LibreCAD.
 */
export function generateDXF(
  project: ProjectMetadata,
  points: CoordinatePoint[],
  parcels: Parcel[],
  features: SiteFeature[] = []
): string {
  const lines: string[] = [];
  const featureLayers = FEATURE_KINDS.filter(k => features.some(f => f.kind === k.kind && !f.hidden));
  const hasDetail = points.some(isDetailPoint);

  // DXF HEADER
  lines.push('0', 'SECTION', '2', 'HEADER');
  lines.push('999', `SealedPlan CAD Export - ${sanitizeDxfText(project.code)}: ${sanitizeDxfText(project.title)}`);
  lines.push('9', '$ACADVER', '1', 'AC1009'); // AutoCAD R12 compatible DXF
  lines.push('9', '$INSUNITS', '70', '6'); // 6 = Meters
  lines.push('0', 'ENDSEC');

  // DXF TABLES (Layers)
  lines.push('0', 'SECTION', '2', 'TABLES');
  lines.push('0', 'TABLE', '2', 'LAYER', '70', String(4 + featureLayers.length + (hasDetail ? 1 : 0)));

  // Layer BEACONS (Red = 1)
  lines.push('0', 'LAYER', '2', 'BEACONS', '70', '0', '62', '1', '6', 'CONTINUOUS');
  // Layer BOUNDARY (Yellow = 2)
  lines.push('0', 'LAYER', '2', 'BOUNDARY', '70', '0', '62', '2', '6', 'CONTINUOUS');
  // Layer ANNOTATIONS (Green = 3)
  lines.push('0', 'LAYER', '2', 'ANNOTATIONS', '70', '0', '62', '3', '6', 'CONTINUOUS');
  // Layer GRID (White/Gray = 7)
  lines.push('0', 'LAYER', '2', 'GRID', '70', '0', '62', '7', '6', 'CONTINUOUS');
  // One layer per site-feature kind (Orange = 30) and one for detail points (Gray = 8)
  for (const k of featureLayers) lines.push('0', 'LAYER', '2', k.cadLayer, '70', '0', '62', '30', '6', 'CONTINUOUS');
  if (hasDetail) lines.push('0', 'LAYER', '2', DETAIL_POINT_CAD_LAYER, '70', '0', '62', '8', '6', 'CONTINUOUS');

  lines.push('0', 'ENDTAB');
  lines.push('0', 'ENDSEC');

  // DXF ENTITIES
  lines.push('0', 'SECTION', '2', 'ENTITIES');

  // 1. Write Points (Beacons)
  for (const pt of points) {
    const layer = isDetailPoint(pt) ? DETAIL_POINT_CAD_LAYER : 'BEACONS';
    lines.push('0', 'POINT');
    lines.push('8', layer);
    lines.push('10', pt.easting.toFixed(4));
    lines.push('20', pt.northing.toFixed(4));
    lines.push('30', (pt.elevation || 0).toFixed(4));

    // Text Label for Point ID
    lines.push('0', 'TEXT');
    lines.push('8', layer === 'BEACONS' ? 'ANNOTATIONS' : layer);
    lines.push('10', (pt.easting + 0.5).toFixed(4));
    lines.push('20', (pt.northing + 0.5).toFixed(4));
    lines.push('30', '0.0');
    lines.push('40', '1.0'); // Text Height
    lines.push('1', sanitizeDxfText(pt.id));
  }

  // 2. Write Parcels as Polyline Entities
  for (const parcel of parcels) {
    const comp = computeParcel(parcel, points);
    if (!comp || comp.vertices.length < 3) continue;

    // Polyline header
    lines.push('0', 'POLYLINE');
    lines.push('8', 'BOUNDARY');
    lines.push('66', '1'); // Vertices follow
    lines.push('70', '1'); // Closed polyline
    lines.push('10', '0.0', '20', '0.0', '30', '0.0');

    for (const v of comp.vertices) {
      lines.push('0', 'VERTEX');
      lines.push('8', 'BOUNDARY');
      lines.push('10', v.easting.toFixed(4));
      lines.push('20', v.northing.toFixed(4));
      lines.push('30', '0.0');
    }

    lines.push('0', 'SEQEND');

    // Parcel Center Text
    const centE = comp.vertices.reduce((s, v) => s + v.easting, 0) / comp.vertices.length;
    const centN = comp.vertices.reduce((s, v) => s + v.northing, 0) / comp.vertices.length;

    lines.push('0', 'TEXT');
    lines.push('8', 'ANNOTATIONS');
    lines.push('10', centE.toFixed(4));
    lines.push('20', centN.toFixed(4));
    lines.push('30', '0.0');
    lines.push('40', '1.8');
    lines.push('1', sanitizeDxfText(parcel.plotNumber));

    lines.push('0', 'TEXT');
    lines.push('8', 'ANNOTATIONS');
    lines.push('10', centE.toFixed(4));
    lines.push('20', (centN - 2.5).toFixed(4));
    lines.push('30', '0.0');
    lines.push('40', '1.2');
    lines.push('1', `Area: ${comp.areaSquareMeters.toFixed(2)} sq.m`);
  }

  // 3. Site features (buildings, rocks…) on FEAT_<KIND> layers
  for (const f of features) {
    if (f.hidden) continue;
    const verts = featureVertices(f, points);
    if (!verts.length) continue;
    const layer = featureKindInfo(f.kind).cadLayer;
    const geom = effectiveGeometry(f, verts.length);
    if (geom === 'point') {
      lines.push('0', 'POINT', '8', layer, '10', verts[0].easting.toFixed(4), '20', verts[0].northing.toFixed(4), '30', '0.0');
    } else {
      lines.push('0', 'POLYLINE', '8', layer, '66', '1', '70', geom === 'polygon' ? '1' : '0', '10', '0.0', '20', '0.0', '30', '0.0');
      for (const v of verts) lines.push('0', 'VERTEX', '8', layer, '10', v.easting.toFixed(4), '20', v.northing.toFixed(4), '30', '0.0');
      lines.push('0', 'SEQEND');
    }
    const c = geom === 'polygon' ? centroid(verts.map(v => ({ x: v.easting, y: v.northing }))) : { x: verts[0].easting, y: verts[0].northing + 1 };
    lines.push('0', 'TEXT', '8', layer, '10', c.x.toFixed(4), '20', c.y.toFixed(4), '30', '0.0', '40', '1.0', '1', sanitizeDxfText(f.name));
  }

  lines.push('0', 'ENDSEC');
  lines.push('0', 'EOF');

  return lines.join('\r\n');
}

/**
 * Generates an AutoCAD DXF for a specific parcel or custom subset of parcels.
 */
export function generateParcelsDXF(
  project: ProjectMetadata,
  points: CoordinatePoint[],
  targetParcels: Parcel[],
  features: SiteFeature[] = []
): string {
  const pointMap = new Map(points.map(p => [p.id, p]));
  const ptIdSet = new Set<string>();
  targetParcels.forEach(p => p.pointIds.forEach(id => ptIdSet.add(id)));
  // Features whose footprint sits in one of these plots come along.
  const relevantFeatures = featuresInParcels(features, points, targetParcels);
  relevantFeatures.forEach(f => f.pointIds.forEach(id => ptIdSet.add(id)));
  const relevantPoints = Array.from(ptIdSet).map(id => pointMap.get(id)).filter(Boolean) as CoordinatePoint[];

  const titleSuffix = targetParcels.length === 1 ? targetParcels[0].plotNumber : `${targetParcels.length}_PLOTS`;
  return generateDXF(
    { ...project, title: `${project.title || 'CAD'} - ${titleSuffix}` },
    relevantPoints,
    targetParcels,
    relevantFeatures
  );
}

/** Features whose centroid lies inside one of the given plots. */
export function featuresInParcels(features: SiteFeature[], points: CoordinatePoint[], parcels: Parcel[]): SiteFeature[] {
  if (!features.length || !parcels.length) return [];
  const rings = parcels.map(p => featureVertices(p, points).map(v => ({ x: v.easting, y: v.northing }))).filter(r => r.length >= 3);
  const inside = (pt: { x: number; y: number }, poly: { x: number; y: number }[]) => {
    let r = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const a = poly[i], b = poly[j];
      if ((a.y > pt.y) !== (b.y > pt.y) && pt.x < ((b.x - a.x) * (pt.y - a.y)) / (b.y - a.y) + a.x) r = !r;
    }
    return r;
  };
  return features.filter(f => {
    const v = featureVertices(f, points).map(p => ({ x: p.easting, y: p.northing }));
    if (!v.length) return false;
    const c = v.length >= 3 ? centroid(v) : v[0];
    return rings.some(r => inside(c, r));
  });
}
