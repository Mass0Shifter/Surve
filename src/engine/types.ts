/**
 * What a point is for. Missing = 'beacon' (or 'control' when isControl), so older
 * projects keep working. 'detail' points are corners of site features (buildings,
 * rocks, wells…): they are never listed as beacons or in a TDP beacon schedule.
 */
export type PointRole = 'beacon' | 'control' | 'detail';

export interface CoordinatePoint {
  id: string;
  easting: number;
  northing: number;
  elevation?: number;
  code?: string;
  description?: string;
  isControl?: boolean;
  hidden?: boolean;
  role?: PointRole;
}

export type FeatureKind =
  | 'building' | 'structure' | 'wall' | 'fence' | 'rock' | 'tree' | 'well'
  | 'pole' | 'road' | 'drain' | 'water' | 'other';

export type FeatureGeometry = 'point' | 'polyline' | 'polygon';

export interface SiteFeatureAttributes {
  storeys?: number;
  height?: number;
  material?: string;
  roof?: string;
  notes?: string;
}

/** A site feature (building, rock, tree, well, fence…). Not a plot: it never forms part of a title. */
export interface SiteFeature {
  id: string;
  kind: FeatureKind;
  name: string;
  geometry: FeatureGeometry;
  /** Vertices reference CoordinatePoints (normally role 'detail'), like parcels do. */
  pointIds: string[];
  attributes?: SiteFeatureAttributes;
  color?: string;
  hidden?: boolean;
}

export interface DMSAngle {
  degrees: number;
  minutes: number;
  seconds: number;
  decimalDegrees: number;
  formatted: string; // e.g. 142° 35' 20.4"
}

export interface BearingDistance {
  fromPoint: CoordinatePoint;
  toPoint: CoordinatePoint;
  deltaEasting: number;
  deltaNorthing: number;
  distance: number;
  bearing: DMSAngle;
}

export interface Parcel {
  id: string;
  plotNumber: string;
  ownerName?: string;
  blockNumber?: string;
  pointIds: string[]; // Order of vertices
  color?: string;
  hidden?: boolean;
}

export interface ParcelComputationResult {
  parcel: Parcel;
  vertices: CoordinatePoint[];
  areaSquareMeters: number;
  areaHectares: number;
  perimeter: number;
  isClosed: boolean;
  closureMisclose: number;
  legs: BearingDistance[];
}

export enum NigerianGridBelt {
  WEST_BELT = 4.5,
  MID_BELT = 8.5,
  EAST_BELT = 12.5
}

export interface ProjectMetadata {
  code: string;
  title: string;
  location: string;
  surveyFirm: string;
  surveyorName: string;
  surveyorNumber: string;
  clientName: string;
  address: string;
  phone: string;
  date: string;
  gridBelt: NigerianGridBelt;
  scale: number; // e.g. 1000 for 1:1000
}

export interface CadLayers {
  beacons: boolean;
  beaconLabels: boolean;
  coordinates: boolean;
  boundaryLines: boolean;
  bearings: boolean;
  distances: boolean;
  parcelFill: boolean;
  gridCrosses: boolean;
  controls: boolean;
  // DTM / Contour Layer
  contours: boolean;
  contourInterval: number;       // metres between contour lines, e.g. 2
  majorContourEvery: number;     // every N minor contours is a major, e.g. 5
  showContourLabels: boolean;
  // Road Alignment Layer
  alignments: boolean;
  chainages: boolean;
  // Site features & detail points (optional so older saved layer sets still load;
  // missing = features/featureLabels/detailPoints on, detailPointLabels off)
  features?: boolean;
  featureLabels?: boolean;
  featureAreas?: boolean;
  detailPoints?: boolean;
  detailPointLabels?: boolean;
}

export type CadTool = 'select' | 'pan' | 'add_beacon' | 'draw_parcel' | 'draw_feature' | 'measure' | 'inverse';

export interface HistorySnapshot {
  points: CoordinatePoint[];
  parcels: Parcel[];
  features?: SiteFeature[];
  project: ProjectMetadata;
  description: string;
  timestamp?: number;
}

/** Live setout overlay drawn on the CAD canvas while SetoutStudio is open */
export interface SetoutOverlay {
  stationEasting: number;
  stationNorthing: number;
  targets: Array<{ easting: number; northing: number; label: string }>;
}

/** Horizontal alignment overlay rendered on CAD canvas */
export interface AlignmentOverlay {
  tangentSegments: Array<{ x1: number; y1: number; x2: number; y2: number }>;
  curveArcs: Array<{
    centerX: number;
    centerY: number;
    radius: number;
    startAngleRad: number;
    endAngleRad: number;
    counterClockwise: boolean;
  }>;
  chainagePoints: Array<{
    chainageStr: string;
    easting: number;
    northing: number;
    isTangentPoint?: boolean;
    label?: string;
  }>;
}

/** Project-scoped Title Deed Plan (TDP) Studio Configuration */
export interface TdpProjectConfig {
  styleConfig?: any;
  layoutArrangement?: any;
  adjoiningConfig?: any;
  customAnnotations?: any[];
  elementTransforms?: Record<string, any>;
  enableCollisionDeconfliction?: boolean;
}

