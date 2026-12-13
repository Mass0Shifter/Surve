import { CoordinatePoint, Parcel, SiteFeature } from '../types.js';
import { computeParcel } from '../cogo.js';
import { pointRole } from '../features/siteFeatures.js';

const q = (v: string) => `"${v.replace(/"/g, '""')}"`;

/**
 * Exports coordinates list to standard CSV format.
 * `role` is beacon / control / detail; `feature` names the site feature(s) a detail point belongs to.
 */
export function exportCoordinatesToCSV(points: CoordinatePoint[], features: SiteFeature[] = []): string {
  const rows: string[] = ['Point ID,Easting (m),Northing (m),Elevation (m),Code,Description,Type,role,feature'];
  const featureOf = new Map<string, string[]>();
  for (const f of features) for (const id of f.pointIds) {
    if (!featureOf.has(id)) featureOf.set(id, []);
    if (!featureOf.get(id)!.includes(f.name)) featureOf.get(id)!.push(f.name);
  }

  for (const p of points) {
    const role = pointRole(p);
    const typeStr = role === 'control' ? 'Control Point' : role === 'detail' ? 'Detail Point' : 'Boundary Beacon';
    rows.push(`${q(p.id)},${p.easting.toFixed(4)},${p.northing.toFixed(4)},${(p.elevation || 0).toFixed(4)},${q(p.code || '')},${q(p.description || '')},${q(typeStr)},${role},${q((featureOf.get(p.id) || []).join('; '))}`);
  }

  return rows.join('\r\n');
}

/**
 * Exports cadastral parcel computation boundary schedules to CSV (1 row per boundary leg).
 */
export function exportParcelScheduleToCSV(parcels: Parcel[], points: CoordinatePoint[]): string {
  const rows: string[] = [
    'Plot Number,Block,Owner,From Beacon,To Beacon,Bearing (DMS),Distance (m),Delta Easting (m),Delta Northing (m),Parcel Area (sq.m),Parcel Area (Ha)'
  ];

  for (const parcel of parcels) {
    const comp = computeParcel(parcel, points);
    if (!comp) continue;

    for (const leg of comp.legs) {
      rows.push(
        `"${parcel.plotNumber}","${parcel.blockNumber || ''}","${parcel.ownerName || ''}","${leg.fromPoint.id}","${leg.toPoint.id}","${leg.bearing.formatted}",${leg.distance.toFixed(3)},${leg.deltaEasting.toFixed(3)},${leg.deltaNorthing.toFixed(3)},${comp.areaSquareMeters.toFixed(2)},${comp.areaHectares.toFixed(4)}`
      );
    }
  }

  return rows.join('\r\n');
}

/**
 * Exports cadastral parcel manifest / topology table to CSV (1 row per parcel).
 */
export function exportParcelManifestToCSV(parcels: Parcel[], points: CoordinatePoint[]): string {
  const rows: string[] = [
    'Plot Number,Block,Owner,Beacon IDs,Area (sq.m),Area (Ha),Perimeter (m)'
  ];

  for (const parcel of parcels) {
    const comp = computeParcel(parcel, points);
    const beaconStr = parcel.pointIds.join(', ');
    const areaSqM = comp ? comp.areaSquareMeters.toFixed(2) : '0.00';
    const areaHa = comp ? comp.areaHectares.toFixed(4) : '0.0000';
    const perim = comp ? comp.perimeter.toFixed(2) : '0.00';

    rows.push(
      `"${parcel.plotNumber}","${parcel.blockNumber || ''}","${parcel.ownerName || ''}","${beaconStr}",${areaSqM},${areaHa},${perim}`
    );
  }

  return rows.join('\r\n');
}

/**
 * Triggers a browser download of generated text/csv/dxf/scr data.
 */
export function downloadFile(content: string, filename: string, mimeType: string = 'text/plain') {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
