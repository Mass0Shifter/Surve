import React, { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import { ProjectMetadata, CoordinatePoint, Parcel, TdpProjectConfig, SiteFeature } from '../../engine/types';
import {
  generateTitleDeedPlanPDF,
  generateCoordinateSchedulePDF,
  TdpRenderOptions,
  TdpStyleConfig,
  ParcelShadingStyle,
  TdpAdjoiningConfig,
  TdpLayoutArrangement,
  TdpElementTransform,
  DEFAULT_TDP_STYLE,
  DEFAULT_TDP_LAYOUT,
  TDP_THEME_PRESETS,
  TDP_LAYOUT_PRESETS,
  TdpCustomAnnotation,
  getScheduledBoundaryLegs
} from '../../engine/pdf/tdpGenerator';
import { determineCadastralSheets } from '../../engine/cadastral/sheetIndex';
import { computeParcelSetback } from '../../engine/cadastral/subdivision';
import { computeParcel, computeExtents } from '../../engine/cogo';
import { computeCollisionFreeLayout } from '../../engine/cadastral/collisionEngine';
import { generateTdpAutoCADScript } from '../../engine/exporters/scrExporter';
import { downloadFile } from '../../engine/exporters/csvExporter';
import { UserProfile } from '../../engine/auth/authTypes';
import { Organization } from '../../engine/organization/orgTypes';
import {
  FileText,
  Download,
  Printer,
  Table,
  Settings2,
  ShieldCheck,
  Grid,
  Layers,
  Compass,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Palette,
  Sliders,
  RotateCcw,
  Save,
  MapPin,
  Layout,
  Type,
  Eye,
  EyeOff,
  Lock,
  Unlock,
  RotateCw,
  Sparkles,
  Search,
  ChevronLeft,
  Code2,
  X,
  Building2,
  Droplets,
  Zap,
  Trash2,
  Undo2,
  Redo2
} from 'lucide-react';

interface TitleDeedPlanModalProps {
  project: ProjectMetadata;
  points: CoordinatePoint[];
  parcels: Parcel[];
  currentUser?: UserProfile | null;
  activeOrg?: Organization | null;
  isOpen: boolean;
  isViewMode?: boolean;
  initialSelectedParcelId?: string;
  initialTdpConfig?: TdpProjectConfig;
  onSaveTdpConfig?: (config: TdpProjectConfig) => void;
  onClose: () => void;
  /** Site features and the full point list they reference (points above are beacons only). */
  features?: SiteFeature[];
  featurePoints?: CoordinatePoint[];
}

export const TitleDeedPlanModal: React.FC<TitleDeedPlanModalProps> = ({
  project,
  points,
  parcels,
  currentUser,
  activeOrg,
  isOpen,
  isViewMode = false,
  initialSelectedParcelId,
  initialTdpConfig,
  onSaveTdpConfig,
  onClose,
  features = [],
  featurePoints
}) => {
  const [showFeatures, setShowFeatures] = useState<boolean>(false);
  // Navigation Tabs: 'specs' (Plan Specs & Layout) | 'design' (Design & Template Studio) | 'layers' (Element Layers Inspector)
  const [activeTab, setActiveTab] = useState<'specs' | 'design' | 'layers'>('specs');
  const [selectedPlotFilter, setSelectedPlotFilter] = useState<string>('ALL');

  const [planType, setPlanType] = useState<'single_plot' | 'selected_plots' | 'layout'>('single_plot');
  const [pageSize, setPageSize] = useState<'a4' | 'a3' | 'legal'>('a4');
  const [orientation, setOrientation] = useState<'portrait' | 'landscape'>('portrait');
  const [selectedParcelId, setSelectedParcelId] = useState<string>(() => {
    if (initialSelectedParcelId && parcels.some(p => p.id === initialSelectedParcelId)) {
      return initialSelectedParcelId;
    }
    return parcels[0]?.id || '';
  });

  // Sync active plot selection whenever transitioning from CAD view or when initialSelectedParcelId changes
  React.useEffect(() => {
    if (initialSelectedParcelId && parcels.some(p => p.id === initialSelectedParcelId)) {
      setSelectedParcelId(initialSelectedParcelId);
      setPlanType('single_plot');
    }
  }, [initialSelectedParcelId, isOpen]);
  const [selectedParcelIds, setSelectedParcelIds] = useState<string[]>(() => parcels.slice(0, 2).map(p => p.id));
  const [scaleRatio, setScaleRatio] = useState<number>(project.scale || 1000);
  const [isCustomScale, setIsCustomScale] = useState<boolean>(false);
  const [customScaleInput, setCustomScaleInput] = useState<string>('750');
  const [showCoordinateTable, setShowCoordinateTable] = useState<boolean>(true);
  const [showSealBox, setShowSealBox] = useState<boolean>(true);
  const [showGridCrosses, setShowGridCrosses] = useState<boolean>(true);
  const [showSetbacks, setShowSetbacks] = useState<boolean>(false);
  const [setbackDist, setSetbackDist] = useState<number>(3.0);

  // Cartographic Style & Design Studio State (Loaded from project config or user template fallback)
  const [styleConfig, setStyleConfig] = useState<TdpStyleConfig>(() => {
    if (initialTdpConfig?.styleConfig) {
      return { ...DEFAULT_TDP_STYLE, ...initialTdpConfig.styleConfig };
    }
    try {
      const saved = localStorage.getItem('nsurvey_tdp_template_style');
      if (saved) return { ...DEFAULT_TDP_STYLE, ...JSON.parse(saved) };
    } catch (e) {
      console.error('Error loading saved TDP style', e);
    }
    return DEFAULT_TDP_STYLE;
  });

  // Active Plot Selection for Granular Shading Customization ('global' | parcelId)
  const [selectedShadingPlotId, setSelectedShadingPlotId] = useState<string>('global');

  // Helper to update per-plot shading override
  const handleUpdatePlotShading = useCallback((parcelId: string, patch: Partial<ParcelShadingStyle> | null) => {
    setStyleConfig(prev => {
      const currentOverrides = { ...(prev.parcelShadingOverrides || {}) };
      if (patch === null) {
        delete currentOverrides[parcelId];
      } else {
        currentOverrides[parcelId] = {
          ...(currentOverrides[parcelId] || {
            fillColor: prev.fillColor,
            fillOpacity: prev.fillOpacity,
            hatchPattern: prev.hatchPattern,
            boundaryColor: prev.boundaryColor,
            boundaryLineWidth: prev.boundaryLineWidth,
            boundaryLineStyle: prev.boundaryLineStyle
          }),
          ...patch
        };
      }
      return {
        ...prev,
        parcelShadingOverrides: currentOverrides,
        themePreset: 'custom'
      };
    });
  }, []);

  // CAD Layout & Sheet Arrangement State (Loaded from project config or user template fallback)
  const [layoutArrangement, setLayoutArrangement] = useState<TdpLayoutArrangement>(() => {
    if (initialTdpConfig?.layoutArrangement) {
      return { ...DEFAULT_TDP_LAYOUT, ...initialTdpConfig.layoutArrangement };
    }
    try {
      const saved = localStorage.getItem('nsurvey_tdp_template_layout');
      if (saved) return { ...DEFAULT_TDP_LAYOUT, ...JSON.parse(saved) };
    } catch (e) {
      console.error('Error loading saved TDP layout', e);
    }
    return DEFAULT_TDP_LAYOUT;
  });

  // Adjoining Plots & Road Corridor Configuration
  const [adjoiningConfig, setAdjoiningConfig] = useState<TdpAdjoiningConfig>(() => {
    if (initialTdpConfig?.adjoiningConfig) {
      return initialTdpConfig.adjoiningConfig;
    }
    return {
      showAdjoining: false,
      adjoiningParcelIds: parcels.slice(1, 4).map(p => p.id),
      renderMode: 'stub_extension',
      stubDepthMeters: 8,
      showRoadCorridor: false,
      roadCorridorLabel: '12.00m ACCESS ROAD',
      roadCorridorWidth: 12,
      roadSetbackMeters: 0,
      roadExtensionMeters: 10,
      roadGeometryMode: 'straight',
      roadFrontageLegIndices: [0]
    };
  });

  // Element Transforms (Position, Rotation, Scale, Visibility, Lock)
  const [elementTransforms, setElementTransforms] = useState<Record<string, TdpElementTransform>>(() => {
    return initialTdpConfig?.elementTransforms || {};
  });
  const [selectedElementId, setSelectedElementId] = useState<string | null>(null);
  const [transformMode, setTransformMode] = useState<'move' | 'scale' | 'rotate' | null>(null);
  const [enableCollisionDeconfliction, setEnableCollisionDeconfliction] = useState<boolean>(() => {
    return initialTdpConfig?.enableCollisionDeconfliction !== undefined ? initialTdpConfig.enableCollisionDeconfliction : false;
  });
  const [layerSearchTerm, setLayerSearchTerm] = useState<string>('');

  // Custom Topographic Feature Annotations (Buildings, Drainage, Utilities, Text)
  const [customAnnotations, setCustomAnnotations] = useState<TdpCustomAnnotation[]>(() => {
    if (initialTdpConfig?.customAnnotations && Array.isArray(initialTdpConfig.customAnnotations)) {
      return initialTdpConfig.customAnnotations;
    }
    try {
      const saved = localStorage.getItem('nsurvey_tdp_custom_annotations');
      if (saved) return JSON.parse(saved);
    } catch (e) {
      console.error('Error loading saved TDP custom annotations', e);
    }
    return [];
  });

  // Real-time synchronization back to parent workspace and project database
  const onSaveTdpConfigRef = useRef(onSaveTdpConfig);
  onSaveTdpConfigRef.current = onSaveTdpConfig;

  useEffect(() => {
    onSaveTdpConfigRef.current?.({
      styleConfig,
      layoutArrangement,
      adjoiningConfig,
      customAnnotations,
      elementTransforms,
      enableCollisionDeconfliction
    });
  }, [styleConfig, layoutArrangement, adjoiningConfig, customAnnotations, elementTransforms, enableCollisionDeconfliction]);

  // ═════════════════════════════════════════════════════════════════════════════
  // TDP STUDIO UNDO & REDO HISTORY ENGINE
  // ═════════════════════════════════════════════════════════════════════════════
  interface TdpSnapshot {
    styleConfig: TdpStyleConfig;
    layoutArrangement: TdpLayoutArrangement;
    adjoiningConfig: TdpAdjoiningConfig;
    customAnnotations: TdpCustomAnnotation[];
    elementTransforms: Record<string, TdpElementTransform>;
    enableCollisionDeconfliction: boolean;
    pageSize: 'a4' | 'a3' | 'legal';
    orientation: 'portrait' | 'landscape';
    scaleRatio: number;
    showCoordinateTable: boolean;
    showSealBox: boolean;
    showGridCrosses: boolean;
    showSetbacks: boolean;
    setbackDist: number;
  }

  const [tdpUndoStack, setTdpUndoStack] = useState<TdpSnapshot[]>([]);
  const [tdpRedoStack, setTdpRedoStack] = useState<TdpSnapshot[]>([]);

  const tdpStateRef = useRef<TdpSnapshot>({
    styleConfig,
    layoutArrangement,
    adjoiningConfig,
    customAnnotations,
    elementTransforms,
    enableCollisionDeconfliction,
    pageSize,
    orientation,
    scaleRatio,
    showCoordinateTable,
    showSealBox,
    showGridCrosses,
    showSetbacks,
    setbackDist
  });

  tdpStateRef.current = {
    styleConfig,
    layoutArrangement,
    adjoiningConfig,
    customAnnotations,
    elementTransforms,
    enableCollisionDeconfliction,
    pageSize,
    orientation,
    scaleRatio,
    showCoordinateTable,
    showSealBox,
    showGridCrosses,
    showSetbacks,
    setbackDist
  };

  const recordTdpSnapshot = useCallback(() => {
    const current = tdpStateRef.current;
    const snap: TdpSnapshot = JSON.parse(JSON.stringify(current));
    setTdpUndoStack(prev => [...prev.slice(-49), snap]);
    setTdpRedoStack([]);
  }, []);

  const handleTdpUndo = useCallback(() => {
    if (tdpUndoStack.length === 0) return;
    const current = tdpStateRef.current;
    const previous = tdpUndoStack[tdpUndoStack.length - 1];

    setTdpRedoStack(prev => [...prev, JSON.parse(JSON.stringify(current))]);
    setTdpUndoStack(prev => prev.slice(0, -1));

    setStyleConfig(previous.styleConfig);
    setLayoutArrangement(previous.layoutArrangement);
    setAdjoiningConfig(previous.adjoiningConfig);
    setCustomAnnotations(previous.customAnnotations);
    setElementTransforms(previous.elementTransforms);
    setEnableCollisionDeconfliction(previous.enableCollisionDeconfliction);
    setPageSize(previous.pageSize);
    setOrientation(previous.orientation);
    setScaleRatio(previous.scaleRatio);
    setShowCoordinateTable(previous.showCoordinateTable);
    setShowSealBox(previous.showSealBox);
    setShowGridCrosses(previous.showGridCrosses);
    setShowSetbacks(previous.showSetbacks);
    setSetbackDist(previous.setbackDist);
  }, [tdpUndoStack]);

  const handleTdpRedo = useCallback(() => {
    if (tdpRedoStack.length === 0) return;
    const current = tdpStateRef.current;
    const next = tdpRedoStack[tdpRedoStack.length - 1];

    setTdpUndoStack(prev => [...prev, JSON.parse(JSON.stringify(current))]);
    setTdpRedoStack(prev => prev.slice(0, -1));

    setStyleConfig(next.styleConfig);
    setLayoutArrangement(next.layoutArrangement);
    setAdjoiningConfig(next.adjoiningConfig);
    setCustomAnnotations(next.customAnnotations);
    setElementTransforms(next.elementTransforms);
    setEnableCollisionDeconfliction(next.enableCollisionDeconfliction);
    setPageSize(next.pageSize);
    setOrientation(next.orientation);
    setScaleRatio(next.scaleRatio);
    setShowCoordinateTable(next.showCoordinateTable);
    setShowSealBox(next.showSealBox);
    setShowGridCrosses(next.showGridCrosses);
    setShowSetbacks(next.showSetbacks);
    setSetbackDist(next.setbackDist);
  }, [tdpRedoStack]);

  // Keyboard shortcut listener (Ctrl+Z, Ctrl+Y, Ctrl+Shift+Z)
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const activeTag = (document.activeElement?.tagName || '').toLowerCase();
      if (activeTag === 'input' || activeTag === 'textarea' || activeTag === 'select') {
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleTdpUndo();
      } else if ((e.ctrlKey || e.metaKey) && (e.key === 'y' || (e.key === 'z' && e.shiftKey))) {
        e.preventDefault();
        handleTdpRedo();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, handleTdpUndo, handleTdpRedo]);

  const handleAddAnnotation = useCallback((type: 'building' | 'drainage' | 'utility' | 'text') => {
    recordTdpSnapshot();
    const defaultCenterE = points[0]?.easting || 294312;
    const defaultCenterN = points[0]?.northing || 992100;
    const newAnn: TdpCustomAnnotation = {
      id: `ann_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
      type,
      easting: defaultCenterE + (Math.random() * 16 - 8),
      northing: defaultCenterN + (Math.random() * 16 - 8),
      width: type === 'building' ? 14 : type === 'drainage' ? 24 : 6,
      height: type === 'building' ? 9 : 4,
      rotation: 0,
      label: type === 'building' ? 'EXISTING BUILDING' : type === 'drainage' ? 'DRAINAGE' : type === 'utility' ? 'IBEDC TRANSFORMER' : 'CUSTOM ADJOINING OWNER',
      hatchPattern: type === 'building' ? 'diagonal' : 'none'
    };
    setCustomAnnotations(prev => {
      const next = [...prev, newAnn];
      try { localStorage.setItem('nsurvey_tdp_custom_annotations', JSON.stringify(next)); } catch (e) {}
      return next;
    });
    setSelectedElementId(newAnn.id);
  }, [points, recordTdpSnapshot]);

  const handleUpdateAnnotation = useCallback((id: string, patch: Partial<TdpCustomAnnotation>) => {
    recordTdpSnapshot();
    setCustomAnnotations(prev => {
      const next = prev.map(a => a.id === id ? { ...a, ...patch } : a);
      try { localStorage.setItem('nsurvey_tdp_custom_annotations', JSON.stringify(next)); } catch (e) {}
      return next;
    });
  }, [recordTdpSnapshot]);

  const handleDeleteAnnotation = useCallback((id: string) => {
    recordTdpSnapshot();
    setCustomAnnotations(prev => {
      const next = prev.filter(a => a.id !== id);
      try { localStorage.setItem('nsurvey_tdp_custom_annotations', JSON.stringify(next)); } catch (e) {}
      return next;
    });
    setSelectedElementId(prev => prev === id ? null : prev);
  }, [recordTdpSnapshot]);

  // Viewport Zoom & Pan State (linked to mouse wheel & drag)
  const [previewZoom, setPreviewZoom] = useState<number>(0.68);
  const [panOffset, setPanOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isPanningStage, setIsPanningStage] = useState<boolean>(false);
  const [panStartMouse, setPanStartMouse] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [panStartOffset, setPanStartOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  const [dragStartMouse, setDragStartMouse] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [dragInitialOffset, setDragInitialOffset] = useState<{ dx: number; dy: number }>({ dx: 0, dy: 0 });

  const getTransform = useCallback((key: string): TdpElementTransform => {
    return elementTransforms[key] || { dx: 0, dy: 0, scale: 1.0, rotation: 0, hidden: false, locked: false };
  }, [elementTransforms]);

  const updateTransform = useCallback((key: string, patch: Partial<TdpElementTransform>) => {
    setElementTransforms(prev => ({
      ...prev,
      [key]: {
        ...(prev[key] || { dx: 0, dy: 0, scale: 1.0, rotation: 0, hidden: false, locked: false }),
        ...patch
      }
    }));
  }, []);

  const toggleVisibility = useCallback((key: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    setElementTransforms(prev => {
      const curr = prev[key] || { dx: 0, dy: 0, scale: 1.0, rotation: 0, hidden: false, locked: false };
      return {
        ...prev,
        [key]: { ...curr, hidden: !curr.hidden }
      };
    });
  }, []);

  const toggleLock = useCallback((key: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    setElementTransforms(prev => {
      const curr = prev[key] || { dx: 0, dy: 0, scale: 1.0, rotation: 0, hidden: false, locked: false };
      return {
        ...prev,
        [key]: { ...curr, locked: !curr.locked }
      };
    });
  }, []);

  const resetTransform = useCallback((key: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    setElementTransforms(prev => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }, []);

  const resetAllTransforms = useCallback(() => {
    setElementTransforms({});
    setSelectedElementId(null);
  }, []);

  const selectedParcel = parcels.find(p => p.id === selectedParcelId) || parcels[0] || null;
  const isSinglePlot = planType === 'single_plot' && selectedParcel !== null;

  // Filter relevant target points and parcels
  let targetParcels: Parcel[] = [];
  if (isSinglePlot && selectedParcel) {
    targetParcels = [selectedParcel];
  } else if (planType === 'selected_plots' && selectedParcelIds.length > 0) {
    const idSet = new Set(selectedParcelIds);
    targetParcels = parcels.filter(p => idSet.has(p.id));
    if (targetParcels.length === 0 && selectedParcel) targetParcels = [selectedParcel];
  } else {
    targetParcels = parcels;
  }

  let targetPoints: CoordinatePoint[] = [];
  if (planType !== 'layout' && targetParcels.length > 0) {
    const pointMap = new Map(points.map(p => [p.id, p]));
    const ptIdSet = new Set<string>();
    targetParcels.forEach(p => p.pointIds.forEach(id => ptIdSet.add(id)));
    targetPoints = Array.from(ptIdSet).map(pid => pointMap.get(pid)).filter(Boolean) as CoordinatePoint[];
  } else {
    targetPoints = points;
  }

  // Cadastral Sheet Numbers for this location
  const centPoint = targetPoints[0] || points[0] || { easting: 294312, northing: 992100 };
  const sheetIndices = determineCadastralSheets(centPoint.easting, centPoint.northing);
  const activeSheet = sheetIndices.find(s => s.scale === (scaleRatio === 0 ? 1000 : scaleRatio)) || sheetIndices[0];

  // Setback calculation
  const setbackResult = selectedParcel && showSetbacks
    ? computeParcelSetback(selectedParcel, points, setbackDist)
    : null;

  // Compute SVG Vector Viewport Mapping with True Cartographic Scale (1:N)
  const svgWidth = 520;
  const svgHeight = 440;

  const extents = computeExtents(targetPoints.length > 0 ? targetPoints : points);
  const centE = extents.centerX;
  const centN = extents.centerY;

  // Base mm conversion: A4 printable map width ~ 170mm mapped to 500 SVG units => ~2.94 units/mm
  const activeScale = isCustomScale ? (parseInt(customScaleInput) || 1000) : scaleRatio;
  const autoFitScale = Math.min((svgWidth - 90) / Math.max(10, extents.width), (svgHeight - 90) / Math.max(10, extents.height));
  const effectiveScaleRatio = activeScale === 0 ? Math.round(1000 / (autoFitScale / 2.94)) : activeScale;
  const pixelsPerMeter = activeScale === 0 ? autoFitScale : (1000 / activeScale) * 2.94;

  const toSvgX = useCallback((easting: number) => svgWidth / 2 + (easting - centE) * pixelsPerMeter, [centE, pixelsPerMeter]);
  const toSvgY = useCallback((northing: number) => svgHeight / 2 - (northing - centN) * pixelsPerMeter, [centN, pixelsPerMeter]);

  // Scale bar metrics
  const scaleBarMeters = effectiveScaleRatio <= 250 ? 10 : effectiveScaleRatio <= 500 ? 20 : effectiveScaleRatio <= 1000 ? 50 : effectiveScaleRatio <= 2000 ? 100 : 200;
  const scaleBarPx = scaleBarMeters * pixelsPerMeter;

  // Dynamic Grid step
  const gridStep = effectiveScaleRatio <= 250 ? 10 : effectiveScaleRatio <= 500 ? 25 : effectiveScaleRatio <= 1000 ? 50 : 100;
  const gStartE = Math.floor((centE - (svgWidth / (2 * pixelsPerMeter))) / gridStep) * gridStep;
  const gEndE = Math.ceil((centE + (svgWidth / (2 * pixelsPerMeter))) / gridStep) * gridStep;
  const gStartN = Math.floor((centN - (svgHeight / (2 * pixelsPerMeter))) / gridStep) * gridStep;
  const gEndN = Math.ceil((centN + (svgHeight / (2 * pixelsPerMeter))) / gridStep) * gridStep;

  // Extract manual offsets from elementTransforms
  const combinedOffsets = useMemo(() => {
    const offsets: Record<string, { dx: number; dy: number }> = {};
    Object.entries(elementTransforms).forEach(([k, tf]) => {
      if (tf.dx !== 0 || tf.dy !== 0) {
        offsets[k] = { dx: tf.dx, dy: tf.dy };
      }
    });
    return offsets;
  }, [elementTransforms]);

  // Compute Anti-Collision Spatial Layout for Preview
  const resolvedLayout = useMemo(() => {
    return computeCollisionFreeLayout({
      parcels: targetParcels,
      points: targetPoints,
      toScreenX: toSvgX,
      toScreenY: toSvgY,
      beaconSize: styleConfig.beaconSize,
      titleFontSize: isSinglePlot ? styleConfig.titleFontSize * 1.2 : styleConfig.titleFontSize * 0.9,
      areaFontSize: isSinglePlot ? styleConfig.areaFontSize * 1.1 : styleConfig.areaFontSize * 0.9,
      bearingFontSize: styleConfig.bearingFontSize * 1.15,
      beaconFontSize: styleConfig.beaconFontSize * 1.25,
      manualOffsets: combinedOffsets,
      enableAutoDeconfliction: enableCollisionDeconfliction,
      shortLegThresholdMeters: layoutArrangement.shortLegThresholdMeters ?? 6.0,
      areaUnitFormat: styleConfig.areaUnitFormat || 'both_two_lines',
      areaUnitLabel: styleConfig.areaUnitLabel || 'metric_symbol'
    });
  }, [
    targetParcels,
    targetPoints,
    toSvgX,
    toSvgY,
    styleConfig,
    combinedOffsets,
    enableCollisionDeconfliction,
    layoutArrangement.shortLegThresholdMeters,
    isSinglePlot
  ]);

  const handleElementMouseDown = useCallback((entityId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const current = getTransform(entityId);
    if (current.locked) return;
    recordTdpSnapshot();
    setSelectedElementId(entityId);
    setTransformMode('move');
    setDragStartMouse({ x: e.clientX, y: e.clientY });
    setDragInitialOffset({ dx: current.dx, dy: current.dy });
  }, [getTransform, recordTdpSnapshot]);

  const handleScaleHandleMouseDown = useCallback((entityId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const current = getTransform(entityId);
    if (current.locked) return;
    recordTdpSnapshot();
    setSelectedElementId(entityId);
    setTransformMode('scale');
    setDragStartMouse({ x: e.clientX, y: e.clientY });
    setDragInitialOffset({ dx: current.scale || 1.0, dy: 0 });
  }, [getTransform, recordTdpSnapshot]);

  const handleRotateHandleMouseDown = useCallback((entityId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const current = getTransform(entityId);
    if (current.locked) return;
    recordTdpSnapshot();
    setSelectedElementId(entityId);
    setTransformMode('rotate');
    setDragStartMouse({ x: e.clientX, y: e.clientY });
    setDragInitialOffset({ dx: current.rotation || 0, dy: 0 });
  }, [getTransform, recordTdpSnapshot]);

  const handleSvgMouseMove = useCallback((e: React.MouseEvent<SVGSVGElement>) => {
    if (!selectedElementId || !transformMode) return;
    const current = getTransform(selectedElementId);
    if (current.locked) return;

    const deltaX = (e.clientX - dragStartMouse.x) / previewZoom;
    const deltaY = (e.clientY - dragStartMouse.y) / previewZoom;

    if (transformMode === 'move') {
      updateTransform(selectedElementId, {
        dx: Math.round(dragInitialOffset.dx + deltaX),
        dy: Math.round(dragInitialOffset.dy + deltaY)
      });
    } else if (transformMode === 'scale') {
      const scaleDelta = (deltaX + deltaY) * 0.015;
      const newScale = Math.max(0.5, Math.min(2.8, (dragInitialOffset.dx + scaleDelta)));
      updateTransform(selectedElementId, {
        scale: parseFloat(newScale.toFixed(2))
      });
    } else if (transformMode === 'rotate') {
      const rotDelta = Math.round(deltaX * 1.5);
      const newRot = (((dragInitialOffset.dx + rotDelta) % 360) + 360) % 360;
      updateTransform(selectedElementId, {
        rotation: newRot > 180 ? newRot - 360 : newRot
      });
    }
  }, [selectedElementId, transformMode, dragStartMouse, dragInitialOffset, previewZoom, getTransform, updateTransform]);

  const handleSvgMouseUp = useCallback(() => {
    setTransformMode(null);
  }, []);

  // Viewport Mouse Wheel Zooming
  const handleStageWheel = useCallback((e: React.WheelEvent) => {
    e.preventDefault();
    const zoomDelta = e.deltaY > 0 ? -0.06 : 0.06;
    setPreviewZoom(z => Math.max(0.25, Math.min(3.0, parseFloat((z + zoomDelta).toFixed(2)))));
  }, []);

  // Stage Mouse Down for Viewport Panning (Middle Click or clicking stage background)
  const handleStageMouseDown = useCallback((e: React.MouseEvent) => {
    const target = e.target as HTMLElement;
    const isBackground = target.classList?.contains('tdp-preview-stage') ||
                         target.classList?.contains('tdp-canvas-scaler');
    if (e.button === 1 || (e.button === 0 && isBackground)) {
      setIsPanningStage(true);
      setPanStartMouse({ x: e.clientX, y: e.clientY });
      setPanStartOffset({ ...panOffset });
    }
  }, [panOffset]);

  const handleStageMouseMove = useCallback((e: React.MouseEvent) => {
    if (isPanningStage) {
      const dx = e.clientX - panStartMouse.x;
      const dy = e.clientY - panStartMouse.y;
      setPanOffset({
        x: Math.round(panStartOffset.x + dx),
        y: Math.round(panStartOffset.y + dy)
      });
    }
  }, [isPanningStage, panStartMouse, panStartOffset]);

  const handleStageMouseUp = useCallback(() => {
    setIsPanningStage(false);
  }, []);

  const handleResetView = useCallback(() => {
    setPreviewZoom(0.68);
    setPanOffset({ x: 0, y: 0 });
  }, []);

  // Batch Plot Element Hiding / Showing Logic
  const handleTogglePlotElements = useCallback((parcelId: string, hide: boolean) => {
    const targetParcel = parcels.find(p => p.id === parcelId);
    if (!targetParcel) return;

    const parcelPtIds = new Set(targetParcel.pointIds.map(id => id.toUpperCase()));
    const otherVisibleParcels = parcels.filter(p => p.id !== parcelId && !getTransform(`parcel_${p.id}`).hidden);
    const otherPtIds = new Set<string>();
    otherVisibleParcels.forEach(p => p.pointIds.forEach(id => otherPtIds.add(id.toUpperCase())));

    setElementTransforms(prev => {
      const next = { ...prev };

      // 1. Toggle Parcel Badge
      const badgeKey = `parcel_${parcelId}`;
      next[badgeKey] = { ...(next[badgeKey] || { dx: 0, dy: 0, scale: 1.0, rotation: 0, locked: false }), hidden: hide };

      // 2. Toggle Boundary Leg Dimensions belonging to this parcel
      resolvedLayout.boundaryDimensions.forEach(dim => {
        const fromMatch = parcelPtIds.has(dim.fromPointId.toUpperCase());
        const toMatch = parcelPtIds.has(dim.toPointId.toUpperCase());
        if (fromMatch && toMatch) {
          const dimKey = `dim_${dim.key}`;
          next[dimKey] = { ...(next[dimKey] || { dx: 0, dy: 0, scale: 1.0, rotation: 0, locked: false }), hidden: hide };
        }
      });

      // 3. Toggle Beacons belonging exclusively to this parcel
      targetParcel.pointIds.forEach(ptId => {
        const isShared = otherPtIds.has(ptId.toUpperCase());
        if (!hide || !isShared) {
          const beaconKey = `beacon_${ptId}`;
          next[beaconKey] = { ...(next[beaconKey] || { dx: 0, dy: 0, scale: 1.0, rotation: 0, locked: false }), hidden: hide };
        }
      });

      return next;
    });
  }, [parcels, resolvedLayout.boundaryDimensions, getTransform]);

  const filteredParcels = useMemo(() => {
    let list = targetParcels;
    if (selectedPlotFilter !== 'ALL') {
      list = list.filter(p => p.id === selectedPlotFilter);
    }
    if (!layerSearchTerm.trim()) return list;
    const term = layerSearchTerm.toLowerCase();
    return list.filter(p => (p.plotNumber || '').toLowerCase().includes(term) || (p.ownerName || '').toLowerCase().includes(term));
  }, [targetParcels, selectedPlotFilter, layerSearchTerm]);

  const filteredPoints = useMemo(() => {
    let list = targetPoints;
    if (selectedPlotFilter !== 'ALL') {
      const selectedPcl = parcels.find(p => p.id === selectedPlotFilter);
      if (selectedPcl) {
        const idSet = new Set(selectedPcl.pointIds.map(id => id.toUpperCase()));
        list = list.filter(pt => idSet.has(pt.id.toUpperCase()));
      }
    }
    if (!layerSearchTerm.trim()) return list;
    const term = layerSearchTerm.toLowerCase();
    return list.filter(pt => (pt.id || '').toLowerCase().includes(term));
  }, [targetPoints, parcels, selectedPlotFilter, layerSearchTerm]);

  const filteredDimensions = useMemo(() => {
    let list = resolvedLayout.boundaryDimensions;
    if (selectedPlotFilter !== 'ALL') {
      const selectedPcl = parcels.find(p => p.id === selectedPlotFilter);
      if (selectedPcl) {
        const idSet = new Set(selectedPcl.pointIds.map(id => id.toUpperCase()));
        list = list.filter(d => idSet.has(d.fromPointId.toUpperCase()) && idSet.has(d.toPointId.toUpperCase()));
      }
    }
    if (!layerSearchTerm.trim()) return list;
    const term = layerSearchTerm.toLowerCase();
    return list.filter(d => (d.bearingStr || '').toLowerCase().includes(term) || (d.distStr || '').toLowerCase().includes(term));
  }, [resolvedLayout.boundaryDimensions, parcels, selectedPlotFilter, layerSearchTerm]);

  const scheduledLegs = useMemo(() => {
    return getScheduledBoundaryLegs(targetParcels, points, layoutArrangement);
  }, [targetParcels, points, layoutArrangement]);

  const scheduledLegsSet = useMemo(() => {
    return new Set(scheduledLegs.map(l => l.key));
  }, [scheduledLegs]);

  const handleApplyTheme = (presetKey: string) => {
    if (TDP_THEME_PRESETS[presetKey]) {
      recordTdpSnapshot();
      setStyleConfig({ ...TDP_THEME_PRESETS[presetKey] });
    }
  };

  const handleApplyLayoutPreset = (presetKey: string) => {
    if (TDP_LAYOUT_PRESETS[presetKey]) {
      recordTdpSnapshot();
      setLayoutArrangement({ ...TDP_LAYOUT_PRESETS[presetKey] });
    }
  };

  const handleSaveAsFirmPreset = () => {
    try {
      localStorage.setItem('nsurvey_tdp_template_style', JSON.stringify(styleConfig));
      localStorage.setItem('nsurvey_tdp_template_layout', JSON.stringify(layoutArrangement));
      alert('TDP Design & Layout Template saved as your default firm preset!');
    } catch (e) {
      console.error('Error saving TDP style/layout', e);
    }
  };

  const handleDownloadPDF = () => {
    const opts: TdpRenderOptions = {
      pageSize,
      orientation,
      planType,
      scaleRatio: effectiveScaleRatio,
      selectedParcelId,
      selectedParcelIds,
      showCoordinateTable,
      showSealBox,
      showGridCrosses,
      showAdjoiningLabels: true,
      surveyorSealUrl: currentUser?.digitalSealUrl,
      surveyorSignatureUrl: currentUser?.signatureUrl,
      surconNumber: currentUser?.surconNumber || project.surveyorNumber,
      surveyorTitle: currentUser?.title,
      surveyorName: currentUser?.fullName || project.surveyorName,
      style: styleConfig,
      adjoining: {
        ...adjoiningConfig,
        customAnnotations
      },
      layout: {
        ...layoutArrangement,
        customAnnotations
      },
      elementTransforms,
      enableCollisionDeconfliction,
      previewPixelsPerMeter: pixelsPerMeter,
      features,
      showFeatures
    };

    const doc = generateTitleDeedPlanPDF(project, showFeatures && featurePoints ? featurePoints : points, parcels, opts);
    const fileName = `${project.code || 'TDP'}_${planType === 'single_plot' ? (selectedParcel?.plotNumber || 'PLOT') : planType === 'selected_plots' ? 'SELECTED_PLOTS' : 'LAYOUT'}.pdf`;
    doc.save(fileName);
  };

  const handlePrint = () => {
    const opts: TdpRenderOptions = {
      pageSize,
      orientation,
      planType,
      scaleRatio: effectiveScaleRatio,
      selectedParcelId,
      selectedParcelIds,
      showCoordinateTable,
      showSealBox,
      showGridCrosses,
      showAdjoiningLabels: true,
      surveyorSealUrl: currentUser?.digitalSealUrl,
      surveyorSignatureUrl: currentUser?.signatureUrl,
      firmSealUrl: activeOrg?.officialSealUrl,
      surconNumber: currentUser?.surconNumber || project.surveyorNumber,
      surveyorTitle: currentUser?.title,
      surveyorName: currentUser?.fullName || project.surveyorName,
      style: styleConfig,
      adjoining: {
        ...adjoiningConfig,
        customAnnotations
      },
      layout: {
        ...layoutArrangement,
        customAnnotations
      },
      elementTransforms,
      enableCollisionDeconfliction,
      previewPixelsPerMeter: pixelsPerMeter,
      features,
      showFeatures
    };

    // Generate crisp vector PDF and trigger clean print window
    const doc = generateTitleDeedPlanPDF(project, showFeatures && featurePoints ? featurePoints : points, parcels, opts);
    doc.autoPrint();
    const blobUrl = doc.output('bloburl');
    window.open(blobUrl, '_blank');
  };

  // Standalone Beacon Coordinate Schedule PDF Handlers
  const handleExportCoordinateSchedule = () => {
    const opts: Partial<TdpRenderOptions> = {
      planType,
      surveyorSealUrl: currentUser?.digitalSealUrl,
      surveyorSignatureUrl: currentUser?.signatureUrl,
      firmSealUrl: activeOrg?.officialSealUrl,
      surconNumber: currentUser?.surconNumber || project.surveyorNumber,
      surveyorTitle: currentUser?.title,
      previewPixelsPerMeter: pixelsPerMeter
    };
    const doc = generateCoordinateSchedulePDF(project, points, targetParcels, opts, currentUser, activeOrg);
    doc.save(`Coordinate_Schedule_${project.code || 'PLAN'}.pdf`);
  };

  const handlePrintCoordinateSchedule = () => {
    const opts: Partial<TdpRenderOptions> = {
      planType,
      surveyorSealUrl: currentUser?.digitalSealUrl,
      surveyorSignatureUrl: currentUser?.signatureUrl,
      firmSealUrl: activeOrg?.officialSealUrl,
      surconNumber: currentUser?.surconNumber || project.surveyorNumber,
      surveyorTitle: currentUser?.title,
      previewPixelsPerMeter: pixelsPerMeter
    };
    const doc = generateCoordinateSchedulePDF(project, points, targetParcels, opts, currentUser, activeOrg);
    doc.autoPrint();
    const blobUrl = doc.output('bloburl');
    window.open(blobUrl, '_blank');
  };

  // Standalone Full SurvPack 3.0 Title Deed Plan Script (.SCR) Export Handler
  const handleExportTdpScript = () => {
    const scr = generateTdpAutoCADScript(
      project,
      points,
      targetParcels,
      {
        pageSize,
        orientation,
        scaleRatio: effectiveScaleRatio,
        showCoordinateTable,
        showSealBox,
        northArrowMode: layoutArrangement.northArrowMode,
        trueNorthStyle: layoutArrangement.trueNorthStyle,
        originBeaconId: layoutArrangement.originBeaconId,
        trueNorthMaskParcel: layoutArrangement.trueNorthMaskParcel,
        trueNorthLengthNorth: layoutArrangement.trueNorthLengthNorth,
        trueNorthLengthSouth: layoutArrangement.trueNorthLengthSouth,
        trueNorthLengthEast: layoutArrangement.trueNorthLengthEast,
        trueNorthLengthWest: layoutArrangement.trueNorthLengthWest,
        trueNorthColor: layoutArrangement.trueNorthColor,
        trueNorthStrokeWidth: layoutArrangement.trueNorthStrokeWidth,
        trueNorthTextOffset: layoutArrangement.trueNorthTextOffset
      },
      currentUser,
      activeOrg
    );
    const fileName = `${project.code || 'PLAN'}_TDP_${pageSize.toUpperCase()}_1to${effectiveScaleRatio}.SCR`;
    downloadFile(scr, fileName, 'text/plain');
  };

  if (!isOpen) return null;

  const studioContent = (
    <div className={`tdp-studio-viewport ${isViewMode ? 'tdp-studio-fullview' : ''}`} style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, height: '100%', overflow: 'hidden' }}>
      {/* Top Header */}
      <div className="modal-header tdp-header-bar" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 16px', background: 'rgba(15, 23, 42, 0.95)', borderBottom: '1px solid rgba(56, 189, 248, 0.2)', flexShrink: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          {isViewMode && (
            <button
              className="btn-secondary-sm"
              onClick={onClose}
              title="Return to Survey Workspace"
              style={{ display: 'flex', alignItems: 'center', gap: '5px' }}
            >
              <ChevronLeft size={14} />
              <span>Back to Workspace</span>
            </button>
          )}
          <div className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <FileText size={18} className="text-emerald" />
            <span style={{ fontWeight: 'bold', color: '#f8fafc', fontSize: '14px' }}>
              Title Deed Plan (TDP) Print Studio &amp; Cadastral Suite
            </span>
            <span className="badge-pill-cyan" style={{ fontSize: '11px' }}>
              {pageSize.toUpperCase()} {orientation === 'portrait' ? 'Portrait' : 'Landscape'}
            </span>
            <span className="badge-pill-emerald" style={{ fontSize: '11px' }}>
              1:{effectiveScaleRatio}
            </span>
          </div>
        </div>

        <div className="header-actions-group" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          {/* TDP Undo / Redo History Group */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '3px', marginRight: '6px', paddingRight: '8px', borderRight: '1px solid rgba(148, 163, 184, 0.2)' }}>
            <button
              className="btn-secondary-sm"
              onClick={handleTdpUndo}
              disabled={tdpUndoStack.length === 0}
              title={`Undo Layout Action (Ctrl+Z)${tdpUndoStack.length > 0 ? ` - ${tdpUndoStack.length} actions available` : ''}`}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
                opacity: tdpUndoStack.length > 0 ? 1 : 0.4,
                cursor: tdpUndoStack.length > 0 ? 'pointer' : 'not-allowed'
              }}
            >
              <Undo2 size={13} />
              <span>Undo</span>
            </button>
            <button
              className="btn-secondary-sm"
              onClick={handleTdpRedo}
              disabled={tdpRedoStack.length === 0}
              title={`Redo Layout Action (Ctrl+Y or Ctrl+Shift+Z)${tdpRedoStack.length > 0 ? ` - ${tdpRedoStack.length} actions available` : ''}`}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
                opacity: tdpRedoStack.length > 0 ? 1 : 0.4,
                cursor: tdpRedoStack.length > 0 ? 'pointer' : 'not-allowed'
              }}
            >
              <Redo2 size={13} />
              <span>Redo</span>
            </button>
          </div>

          <button
            className="btn-secondary-sm"
            onClick={handleExportTdpScript}
            title="Export Full SurvPack 3.0 AutoCAD Script (.SCR) with Sheet Border, Neatlines, Title Block & Coordinate Schedule"
            style={{ display: 'flex', alignItems: 'center', gap: '5px' }}
          >
            <Code2 size={14} className="text-amber" />
            <span>TDP Script</span>
          </button>
          <button
            className="btn-secondary-sm"
            onClick={handlePrintCoordinateSchedule}
            title="Print Standalone A4 Beacon Coordinate Schedule"
            style={{ display: 'flex', alignItems: 'center', gap: '5px' }}
          >
            <Table size={14} className="text-cyan" />
            <span>Print Schedule</span>
          </button>
          <button
            className="btn-secondary-sm"
            onClick={handleExportCoordinateSchedule}
            title="Export Standalone A4 Beacon Coordinate Schedule PDF"
            style={{ display: 'flex', alignItems: 'center', gap: '5px' }}
          >
            <Download size={14} />
            <span>Schedule PDF</span>
          </button>
          <button className="btn-secondary-sm" onClick={handlePrint} title="Print Plan (Pure Vector Clean White)">
            <Printer size={14} />
            <span>Print Plan</span>
          </button>
          <button className="btn-primary-sm" onClick={handleDownloadPDF} title="Download Vector PDF (SURCON / FCDA Print-Ready)">
            <Download size={14} />
            <span>Export PDF</span>
          </button>
          {!isViewMode && (
            <button className="icon-btn" onClick={onClose}>✕</button>
          )}
        </div>
      </div>

        <div className="tdp-studio-body">
          {/* Left Controls Customizer Sidebar */}
          <div className="tdp-customizer-sidebar">
            {/* Tab Navigation Switcher */}
            <div className="tdp-sidebar-tabs">
              <button
                className={`tdp-tab-btn ${activeTab === 'specs' ? 'active' : ''}`}
                onClick={() => setActiveTab('specs')}
              >
                <Settings2 size={13} />
                <span>Plan Specs</span>
              </button>
              <button
                className={`tdp-tab-btn ${activeTab === 'design' ? 'active' : ''}`}
                onClick={() => setActiveTab('design')}
              >
                <Palette size={13} />
                <span>Design Studio</span>
              </button>
              <button
                className={`tdp-tab-btn ${activeTab === 'layers' ? 'active' : ''}`}
                onClick={() => setActiveTab('layers')}
              >
                <Layers size={13} />
                <span>Layers {Object.keys(elementTransforms).length > 0 ? `(${Object.keys(elementTransforms).length})` : ''}</span>
              </button>
            </div>

            {/* TAB 1: PLAN SPECS & GEOMETRY */}
            {activeTab === 'specs' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                {/* Card 1: Sheet & Cartographic Scale */}
                <div style={{ background: 'rgba(15, 23, 42, 0.6)', border: '1px solid rgba(148, 163, 184, 0.18)', borderRadius: '8px', padding: '12px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', fontWeight: 700, color: '#38bdf8', marginBottom: '10px', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                    <Sliders size={13} />
                    <span>Sheet &amp; Cartographic Scale</span>
                  </div>

                  {/* Plan Type Selector */}
                  <div className="form-group" style={{ marginBottom: '8px' }}>
                    <label>Plan Deliverable Type</label>
                    <select value={planType} onChange={(e) => setPlanType(e.target.value as any)}>
                      <option value="single_plot">Single-Plot Title Deed Plan (C of O)</option>
                      <option value="selected_plots">Custom Multi-Plot Plan (Selected Parcels)</option>
                      <option value="layout">Estate Layout Master Plan (All Plots)</option>
                    </select>
                  </div>

                  {/* Paper Size & Orientation */}
                  <div className="form-row-2" style={{ marginBottom: '8px' }}>
                    <div className="form-group" style={{ margin: 0 }}>
                      <label>Paper Size</label>
                      <select value={pageSize} onChange={(e) => setPageSize(e.target.value as any)}>
                        <option value="a4">A4 (210 x 297 mm)</option>
                        <option value="a3">A3 (297 x 420 mm)</option>
                        <option value="legal">Legal (8.5 x 14 in)</option>
                      </select>
                    </div>
                    <div className="form-group" style={{ margin: 0 }}>
                      <label>Orientation</label>
                      <select value={orientation} onChange={(e) => setOrientation(e.target.value as any)}>
                        <option value="portrait">Portrait</option>
                        <option value="landscape">Landscape</option>
                      </select>
                    </div>
                  </div>

                  {/* Scale Ratio Selector */}
                  <div className="form-group" style={{ marginBottom: '8px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '3px' }}>
                      <label style={{ margin: 0 }}>Drawing Scale Ratio (1:N)</label>
                      <span style={{ fontSize: '10px', color: '#10b981', fontWeight: 600 }}>Active 1:{effectiveScaleRatio}</span>
                    </div>
                    <select
                      value={isCustomScale ? 'custom' : scaleRatio}
                      onChange={(e) => {
                        if (e.target.value === 'custom') {
                          setIsCustomScale(true);
                          const val = parseInt(customScaleInput);
                          if (!isNaN(val) && val >= 10) setScaleRatio(val);
                        } else {
                          setIsCustomScale(false);
                          setScaleRatio(parseInt(e.target.value) || 0);
                        }
                      }}
                    >
                      <option value={0}>Auto-Fit (Optimal Scale)</option>
                      <option value={250}>1:250 (Detailed Site Plan - 4x Large)</option>
                      <option value={500}>1:500 (Abuja FCDA Standard - 2x Large)</option>
                      <option value={1000}>1:1,000 (Standard Cadastral)</option>
                      <option value={2000}>1:2,000 (Town Layout - 0.5x)</option>
                      <option value={5000}>1:5,000 (District Regional Sheet)</option>
                      <option value="custom">Custom Ratio (1:N)...</option>
                    </select>

                    {isCustomScale && (
                      <div className="custom-scale-input-box" style={{ marginTop: '6px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <span style={{ fontSize: '11px', color: '#94a3b8', fontWeight: 600 }}>1 :</span>
                        <input
                          type="number"
                          min={10}
                          max={100000}
                          step={10}
                          value={customScaleInput}
                          onChange={(e) => {
                            setCustomScaleInput(e.target.value);
                            const val = parseInt(e.target.value);
                            if (!isNaN(val) && val >= 10) {
                              setScaleRatio(val);
                            }
                          }}
                          placeholder="e.g. 750"
                          style={{ flex: 1, fontSize: '11px', padding: '4px 8px', height: '28px', background: 'rgba(30, 41, 59, 0.5)', border: '1px solid rgba(148, 163, 184, 0.2)', borderRadius: '4px', color: '#f8fafc' }}
                        />
                      </div>
                    )}
                  </div>

                  {/* Geodetic Grid Crosses & Elements Toggle */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', background: 'rgba(30, 41, 59, 0.4)', padding: '6px 8px', borderRadius: '4px', marginBottom: '8px' }}>
                    <label className="checkbox-label" style={{ margin: 0 }}>
                      <input
                        type="checkbox"
                        checked={showCoordinateTable}
                        onChange={(e) => setShowCoordinateTable(e.target.checked)}
                      />
                      <span>Coordinate Schedule Table</span>
                    </label>

                    <label className="checkbox-label" style={{ margin: 0 }}>
                      <input
                        type="checkbox"
                        checked={showSealBox}
                        onChange={(e) => setShowSealBox(e.target.checked)}
                      />
                      <span>SURCON Surveyor's Seal &amp; Cert</span>
                    </label>

                    <label className="checkbox-label" style={{ margin: 0 }}>
                      <input
                        type="checkbox"
                        checked={showGridCrosses}
                        onChange={(e) => setShowGridCrosses(e.target.checked)}
                      />
                      <span>Geodetic Grid Crosses ({gridStep}m intervals)</span>
                    </label>

                    {features.length > 0 && (
                      <label className="checkbox-label" style={{ margin: 0 }} title="Drawn hatched inside the plot on the PDF; never listed in the beacon schedule">
                        <input
                          type="checkbox"
                          checked={showFeatures}
                          onChange={(e) => setShowFeatures(e.target.checked)}
                        />
                        <span>Show buildings/features on the PDF ({features.length})</span>
                      </label>
                    )}
                  </div>

                  {/* Cadastral Sheet Index Badge */}
                  <div className="sheet-index-card" style={{ margin: 0 }}>
                    <div className="sheet-card-title">
                      <Grid size={12} className="text-cyan" />
                      <span>Calculated Cadastral Sheet Index</span>
                    </div>
                    <div className="sheet-number-highlight">{activeSheet.sheetNumber}</div>
                    <div className="sheet-meta-sub">{activeSheet.scaleLabel} (Scale 1:{effectiveScaleRatio})</div>
                  </div>
                </div>

                {/* Card 2: Cadastral Boundary & Adjoining Context */}
                <div style={{ background: 'rgba(15, 23, 42, 0.6)', border: '1px solid rgba(148, 163, 184, 0.18)', borderRadius: '8px', padding: '12px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', fontWeight: 700, color: '#10b981', marginBottom: '10px', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                    <MapPin size={13} />
                    <span>Cadastral Focus &amp; Adjoining Context</span>
                  </div>

                  {/* Focus Parcel Selector */}
                  {planType === 'single_plot' && (
                    <div className="form-group" style={{ marginBottom: '10px' }}>
                      <label>Focus Cadastral Parcel</label>
                      <select value={selectedParcelId} onChange={(e) => setSelectedParcelId(e.target.value)}>
                        {parcels.map(p => (
                          <option key={p.id} value={p.id}>
                            {p.plotNumber} {p.ownerName ? `(${p.ownerName})` : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {/* Multi-Parcel Custom Checklist */}
                  {planType === 'selected_plots' && (
                    <div className="form-group" style={{ marginBottom: '10px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                        <label style={{ margin: 0 }}>Select Included Parcels ({selectedParcelIds.length}/{parcels.length})</label>
                        <div style={{ display: 'flex', gap: '4px' }}>
                          <button
                            type="button"
                            className="btn-secondary-sm"
                            style={{ fontSize: '9px', padding: '2px 6px' }}
                            onClick={() => setSelectedParcelIds(parcels.map(p => p.id))}
                          >
                            All
                          </button>
                          <button
                            type="button"
                            className="btn-secondary-sm"
                            style={{ fontSize: '9px', padding: '2px 6px' }}
                            onClick={() => setSelectedParcelIds([])}
                          >
                            None
                          </button>
                        </div>
                      </div>
                      <div className="multi-parcel-picker-box" style={{ maxHeight: '100px', overflowY: 'auto', background: 'rgba(15, 23, 42, 0.4)', borderRadius: '4px', border: '1px solid rgba(148, 163, 184, 0.1)', padding: '4px' }}>
                        {parcels.map(p => {
                          const isChecked = selectedParcelIds.includes(p.id);
                          return (
                            <label
                              key={p.id}
                              className="checkbox-label"
                              style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '3px 4px', fontSize: '10px', cursor: 'pointer', borderRadius: '3px', background: isChecked ? 'rgba(16, 185, 129, 0.08)' : 'transparent' }}
                            >
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    setSelectedParcelIds([...selectedParcelIds, p.id]);
                                  } else {
                                    setSelectedParcelIds(selectedParcelIds.filter(id => id !== p.id));
                                  }
                                }}
                              />
                              <span style={{ fontWeight: isChecked ? 600 : 400, color: isChecked ? '#f8fafc' : '#94a3b8' }}>
                                {p.plotNumber} {p.ownerName ? `(${p.ownerName})` : ''}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Adjoining (Abutting) Plots */}
                  {isSinglePlot && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      <div style={{ background: 'rgba(30, 41, 59, 0.45)', padding: '8px', borderRadius: '6px', border: '1px solid rgba(148, 163, 184, 0.12)' }}>
                        <label className="checkbox-label" style={{ margin: 0, display: 'flex', justifyContent: 'space-between' }}>
                          <span style={{ fontWeight: 600, color: '#e2e8f0' }}>Show Abutting / Adjoining Parcels</span>
                          <input
                            type="checkbox"
                            checked={adjoiningConfig.showAdjoining}
                            onChange={(e) => setAdjoiningConfig({ ...adjoiningConfig, showAdjoining: e.target.checked })}
                          />
                        </label>

                        {adjoiningConfig.showAdjoining && (
                          <div style={{ marginTop: '8px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                            <div className="form-group" style={{ margin: 0 }}>
                              <label style={{ fontSize: '9px' }}>Representation Mode</label>
                              <select
                                value={adjoiningConfig.renderMode}
                                onChange={(e) => setAdjoiningConfig({ ...adjoiningConfig, renderMode: e.target.value as any })}
                                style={{ fontSize: '10px', height: '26px' }}
                              >
                                <option value="stub_extension">Partial Stub Extent (5m - 15m Depth)</option>
                                <option value="dashed_full">Full Ghosted Outline (Dashed)</option>
                              </select>
                            </div>

                            {adjoiningConfig.renderMode === 'stub_extension' && (
                              <div className="form-group" style={{ margin: 0 }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '9px', color: '#94a3b8' }}>
                                  <span>Stub Projection Depth</span>
                                  <span>{adjoiningConfig.stubDepthMeters}m</span>
                                </div>
                                <input
                                  type="range"
                                  min={3}
                                  max={15}
                                  step={1}
                                  value={adjoiningConfig.stubDepthMeters}
                                  onChange={(e) => setAdjoiningConfig({ ...adjoiningConfig, stubDepthMeters: parseInt(e.target.value) || 8 })}
                                />
                              </div>
                            )}

                            <div className="form-group" style={{ margin: 0 }}>
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '3px' }}>
                                <label style={{ fontSize: '9px', margin: 0 }}>Included Adjoining Plots</label>
                                <div style={{ display: 'flex', gap: '4px' }}>
                                  <button
                                    type="button"
                                    className="btn-secondary-sm"
                                    style={{ fontSize: '8px', padding: '1px 5px' }}
                                    onClick={() => setAdjoiningConfig({ ...adjoiningConfig, adjoiningParcelIds: parcels.filter(p => p.id !== selectedParcel?.id).map(p => p.id) })}
                                  >
                                    All
                                  </button>
                                  <button
                                    type="button"
                                    className="btn-secondary-sm"
                                    style={{ fontSize: '8px', padding: '1px 5px' }}
                                    onClick={() => setAdjoiningConfig({ ...adjoiningConfig, adjoiningParcelIds: [] })}
                                  >
                                    None
                                  </button>
                                </div>
                              </div>
                              <div style={{ maxHeight: '70px', overflowY: 'auto', background: 'rgba(15, 23, 42, 0.5)', borderRadius: '4px', padding: '3px' }}>
                                {parcels.filter(p => p.id !== selectedParcel?.id).map(p => {
                                  const isChecked = adjoiningConfig.adjoiningParcelIds.includes(p.id);
                                  return (
                                    <label key={p.id} style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '9.5px', cursor: 'pointer', padding: '1px 3px', color: isChecked ? '#f8fafc' : '#94a3b8' }}>
                                      <input
                                        type="checkbox"
                                        checked={isChecked}
                                        onChange={(e) => {
                                          if (e.target.checked) {
                                            setAdjoiningConfig({ ...adjoiningConfig, adjoiningParcelIds: [...adjoiningConfig.adjoiningParcelIds, p.id] });
                                          } else {
                                            setAdjoiningConfig({ ...adjoiningConfig, adjoiningParcelIds: adjoiningConfig.adjoiningParcelIds.filter(id => id !== p.id) });
                                          }
                                        }}
                                      />
                                      <span>{p.plotNumber}</span>
                                    </label>
                                  );
                                })}
                              </div>
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Road Corridor Section */}
                      <div style={{ background: 'rgba(30, 41, 59, 0.45)', padding: '8px', borderRadius: '6px', border: '1px solid rgba(148, 163, 184, 0.12)' }}>
                        <label className="checkbox-label" style={{ margin: 0, display: 'flex', justifyContent: 'space-between' }}>
                          <span style={{ fontWeight: 600, color: '#e2e8f0' }}>Show Access Road Corridor(s)</span>
                          <input
                            type="checkbox"
                            checked={adjoiningConfig.showRoadCorridor}
                            onChange={(e) => setAdjoiningConfig({ ...adjoiningConfig, showRoadCorridor: e.target.checked })}
                          />
                        </label>

                        {adjoiningConfig.showRoadCorridor && (() => {
                          const compFocus = selectedParcel ? computeParcel(selectedParcel, points) : null;
                          const focusLegs = compFocus?.legs || [];
                          const selectedIndices = adjoiningConfig.roadFrontageLegIndices || [];

                          return (
                            <div style={{ marginTop: '8px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                              <div className="form-group" style={{ margin: 0 }}>
                                <label style={{ fontSize: '9px' }}>Road Name / Label</label>
                                <input
                                  type="text"
                                  value={adjoiningConfig.roadCorridorLabel}
                                  onChange={(e) => setAdjoiningConfig({ ...adjoiningConfig, roadCorridorLabel: e.target.value })}
                                  placeholder="e.g. 12.00m ACCESS ROAD"
                                  style={{ fontSize: '9.5px', padding: '3px 6px', background: 'rgba(15, 23, 42, 0.5)', border: '1px solid rgba(148, 163, 184, 0.2)', borderRadius: '4px', color: '#f8fafc' }}
                                />
                              </div>

                              <div className="form-row-2" style={{ gap: '6px' }}>
                                <div className="form-group" style={{ margin: 0 }}>
                                  <label style={{ fontSize: '9px' }}>From (Origin)</label>
                                  <input
                                    type="text"
                                    value={adjoiningConfig.roadDirectionFrom || ''}
                                    onChange={(e) => setAdjoiningConfig({ ...adjoiningConfig, roadDirectionFrom: e.target.value })}
                                    placeholder="e.g. ORANYAN"
                                    style={{ fontSize: '9.5px', padding: '3px 6px', background: 'rgba(15, 23, 42, 0.5)', border: '1px solid rgba(148, 163, 184, 0.2)', borderRadius: '4px', color: '#f8fafc' }}
                                  />
                                </div>
                                <div className="form-group" style={{ margin: 0 }}>
                                  <label style={{ fontSize: '9px' }}>To (Destination)</label>
                                  <input
                                    type="text"
                                    value={adjoiningConfig.roadDirectionTo || ''}
                                    onChange={(e) => setAdjoiningConfig({ ...adjoiningConfig, roadDirectionTo: e.target.value })}
                                    placeholder="e.g. BEYERUNKA"
                                    style={{ fontSize: '9.5px', padding: '3px 6px', background: 'rgba(15, 23, 42, 0.5)', border: '1px solid rgba(148, 163, 184, 0.2)', borderRadius: '4px', color: '#f8fafc' }}
                                  />
                                </div>
                              </div>

                              <div className="form-row-2" style={{ gap: '6px' }}>
                                <div className="form-group" style={{ margin: 0 }}>
                                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '9px', color: '#94a3b8' }}>
                                    <span>Setback Offset</span>
                                    <span>{adjoiningConfig.roadSetbackMeters || 0}m</span>
                                  </div>
                                  <input
                                    type="range"
                                    min={0}
                                    max={20}
                                    step={1}
                                    value={adjoiningConfig.roadSetbackMeters || 0}
                                    onChange={(e) => setAdjoiningConfig({ ...adjoiningConfig, roadSetbackMeters: parseInt(e.target.value) || 0 })}
                                  />
                                </div>
                                <div className="form-group" style={{ margin: 0 }}>
                                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '9px', color: '#94a3b8' }}>
                                    <span>Road Width</span>
                                    <span>{adjoiningConfig.roadCorridorWidth || 12}m</span>
                                  </div>
                                  <input
                                    type="range"
                                    min={6}
                                    max={30}
                                    step={1}
                                    value={adjoiningConfig.roadCorridorWidth || 12}
                                    onChange={(e) => setAdjoiningConfig({ ...adjoiningConfig, roadCorridorWidth: parseInt(e.target.value) || 12 })}
                                  />
                                </div>
                              </div>

                              <div className="form-row-2" style={{ gap: '6px' }}>
                                <div className="form-group" style={{ margin: 0 }}>
                                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '9px', color: '#94a3b8' }}>
                                    <span>Corner Ext.</span>
                                    <span>{adjoiningConfig.roadExtensionMeters ?? 10}m</span>
                                  </div>
                                  <input
                                    type="range"
                                    min={2}
                                    max={25}
                                    step={1}
                                    value={adjoiningConfig.roadExtensionMeters ?? 10}
                                    onChange={(e) => setAdjoiningConfig({ ...adjoiningConfig, roadExtensionMeters: parseInt(e.target.value) || 10 })}
                                  />
                                </div>
                                <div className="form-group" style={{ margin: 0 }}>
                                  <label style={{ fontSize: '9px' }}>Line Geometry</label>
                                  <select
                                    value={adjoiningConfig.roadGeometryMode || 'straight'}
                                    onChange={(e) => setAdjoiningConfig({ ...adjoiningConfig, roadGeometryMode: e.target.value as any })}
                                    style={{ fontSize: '9.5px', height: '24px' }}
                                  >
                                    <option value="straight">Straight Corridor</option>
                                    <option value="curved">Curved / Arc Ticks</option>
                                  </select>
                                </div>
                              </div>

                              {focusLegs.length > 0 && (
                                <div style={{ background: 'rgba(15, 23, 42, 0.5)', borderRadius: '4px', padding: '4px 6px', border: '1px solid rgba(148,163,184,0.1)' }}>
                                  <div style={{ fontSize: '8.5px', color: '#94a3b8', marginBottom: '3px', textTransform: 'uppercase' }}>
                                    Tick Road Frontage Faces
                                  </div>
                                  {focusLegs.map((leg, idx) => {
                                    const isChecked = selectedIndices.includes(idx);
                                    return (
                                      <label
                                        key={idx}
                                        style={{
                                          display: 'flex', alignItems: 'center', gap: '6px',
                                          fontSize: '9.5px', cursor: 'pointer', padding: '1px 3px',
                                          borderRadius: '3px',
                                          background: isChecked ? 'rgba(16,185,129,0.10)' : 'transparent',
                                          color: isChecked ? '#f8fafc' : '#94a3b8'
                                        }}
                                      >
                                        <input
                                          type="checkbox"
                                          checked={isChecked}
                                          onChange={(e) => {
                                            const next = e.target.checked
                                              ? [...selectedIndices, idx]
                                              : selectedIndices.filter(i => i !== idx);
                                            setAdjoiningConfig({ ...adjoiningConfig, roadFrontageLegIndices: next });
                                          }}
                                        />
                                        <span style={{ fontFamily: 'monospace', fontSize: '9px' }}>
                                          Leg {idx + 1}: {leg.bearing.formatted} — {leg.distance.toFixed(2)}m
                                        </span>
                                      </label>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          );
                        })()}
                      </div>
                    </div>
                  )}
                </div>

                {/* Card 3: Zoning & Regulatory Building Setbacks */}
                {isSinglePlot && (
                  <div style={{ background: 'rgba(15, 23, 42, 0.6)', border: '1px solid rgba(148, 163, 184, 0.18)', borderRadius: '8px', padding: '12px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', fontWeight: 700, color: '#f59e0b', marginBottom: '8px', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                      <Compass size={13} />
                      <span>Zoning &amp; Regulatory Setbacks</span>
                    </div>

                    <label className="checkbox-label" style={{ margin: 0, display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ fontSize: '11px', color: '#e2e8f0' }}>Calculate Building Footprint Setback</span>
                      <input
                        type="checkbox"
                        checked={showSetbacks}
                        onChange={(e) => setShowSetbacks(e.target.checked)}
                      />
                    </label>

                    {showSetbacks && (
                      <div className="setback-config-box" style={{ marginTop: '8px' }}>
                        <div className="form-group" style={{ margin: 0 }}>
                          <label>Setback Distance (m)</label>
                          <input
                            type="number"
                            step="0.5"
                            value={setbackDist}
                            onChange={(e) => setSetbackDist(parseFloat(e.target.value) || 3.0)}
                          />
                        </div>
                        {setbackResult && (
                          <div className="setback-stats" style={{ marginTop: '8px' }}>
                            <div>Gross Plot Area: <strong>{setbackResult.originalArea.toFixed(1)} m²</strong></div>
                            <div>Usable Build Footprint: <strong className="text-emerald">{setbackResult.usableBuildingArea.toFixed(1)} m²</strong></div>
                            <div>Coverage Ratio: <strong>{((setbackResult.usableBuildingArea / setbackResult.originalArea) * 100).toFixed(1)}%</strong></div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* TAB 2: DESIGN & TEMPLATE STUDIO */}
            {activeTab === 'design' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                {/* SECTION 1: Cadastral Archetypes & Regional Presets */}
                <div style={{ background: 'rgba(15, 23, 42, 0.6)', border: '1px solid rgba(148, 163, 184, 0.18)', borderRadius: '8px', padding: '12px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', fontWeight: 700, color: '#f59e0b', marginBottom: '10px', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                    <Layout size={13} />
                    <span>Regional Layout Archetypes</span>
                  </div>

                  <div className="tdp-preset-grid" style={{ gridTemplateColumns: 'repeat(2, 1fr)', marginBottom: '10px' }}>
                    <div
                      className={`tdp-preset-card ${layoutArrangement.preset === 'fct_abuja_rofo' ? 'active' : ''}`}
                      onClick={() => handleApplyLayoutPreset('fct_abuja_rofo')}
                    >
                      <div className="tdp-preset-title" style={{ color: '#10b981' }}>FCT Abuja R-of-O</div>
                      <div className="tdp-preset-sub">Ministerial Header • Staff Grid</div>
                    </div>

                    <div
                      className={`tdp-preset-card ${layoutArrangement.preset === 'surcon_standard' ? 'active' : ''}`}
                      onClick={() => handleApplyLayoutPreset('surcon_standard')}
                    >
                      <div className="tdp-preset-title" style={{ color: '#0ea5e9' }}>SURCON Standard</div>
                      <div className="tdp-preset-sub">Plan Shewing • 3-Box Footer</div>
                    </div>

                    <div
                      className={`tdp-preset-card ${layoutArrangement.preset === 'lagos_lasg_cadastral' ? 'active' : ''}`}
                      onClick={() => handleApplyLayoutPreset('lagos_lasg_cadastral')}
                    >
                      <div className="tdp-preset-title" style={{ color: '#3b82f6' }}>Lagos State LASG</div>
                      <div className="tdp-preset-sub">UTM Zone 31 • Dual Frame</div>
                    </div>

                    <div
                      className={`tdp-preset-card ${layoutArrangement.preset === 'subdivision_layout' ? 'active' : ''}`}
                      onClick={() => handleApplyLayoutPreset('subdivision_layout')}
                    >
                      <div className="tdp-preset-title" style={{ color: '#a855f7' }}>Estate Allotment</div>
                      <div className="tdp-preset-sub">Being Plot X • Subdivided</div>
                    </div>

                    <div
                      className={`tdp-preset-card ${layoutArrangement.preset === 'state_lands_boxed' ? 'active' : ''}`}
                      onClick={() => handleApplyLayoutPreset('state_lands_boxed')}
                    >
                      <div className="tdp-preset-title" style={{ color: '#f59e0b' }}>State Lands Boxed</div>
                      <div className="tdp-preset-sub">Left Banner • Boxed Table</div>
                    </div>

                    <div
                      className={`tdp-preset-card ${layoutArrangement.preset === 'right_sidebar' ? 'active' : ''}`}
                      onClick={() => handleApplyLayoutPreset('right_sidebar')}
                    >
                      <div className="tdp-preset-title" style={{ color: '#ec4899' }}>Right Sidebar</div>
                      <div className="tdp-preset-sub">Meta Column • Wide Canvas</div>
                    </div>
                  </div>

                  {/* Framing & Header Archetype Options */}
                  <div style={{ background: 'rgba(30, 41, 59, 0.45)', padding: '8px', borderRadius: '6px', border: '1px solid rgba(148, 163, 184, 0.12)', marginBottom: '8px' }}>
                    <label className="checkbox-label" style={{ marginBottom: '8px', display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ fontSize: '10.5px', color: '#e2e8f0' }}>Draw Double Neatline Outer Border</span>
                      <input
                        type="checkbox"
                        checked={layoutArrangement.showNeatlineFrame !== false}
                        onChange={(e) => setLayoutArrangement({ ...layoutArrangement, showNeatlineFrame: e.target.checked })}
                      />
                    </label>

                    <div className="form-group" style={{ margin: 0 }}>
                      <label style={{ fontSize: '9px' }}>Header Template Archetype</label>
                      <select
                        value={layoutArrangement.headerTemplate || (layoutArrangement.preset === 'fct_abuja_rofo' ? 'fct_rofo' : layoutArrangement.preset === 'surcon_standard' ? 'shewing_property' : 'shewing_property')}
                        onChange={(e) => setLayoutArrangement({ ...layoutArrangement, headerTemplate: e.target.value as any })}
                        style={{ fontSize: '10px', height: '26px' }}
                      >
                        <option value="fct_rofo">FCT Abuja Right of Occupancy (R-of-O)</option>
                        <option value="shewing_property">SURCON Standard: Plan Shewing Property...</option>
                        <option value="being_plot">Subdivision: Plan of Land Being Plot X...</option>
                        <option value="custom">Standard / Custom Title Header</option>
                      </select>
                    </div>

                    {/* FCT Abuja Specific Metadata Fields */}
                    {(layoutArrangement.headerTemplate === 'fct_rofo' || layoutArrangement.preset === 'fct_abuja_rofo') && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', borderTop: '1px solid rgba(148,163,184,0.12)', paddingTop: '6px', marginTop: '6px' }}>
                        <div style={{ fontSize: '9px', fontWeight: 600, color: '#10b981', textTransform: 'uppercase' }}>FCT Right of Occupancy Details</div>
                        <div className="form-row-2" style={{ gap: '6px' }}>
                          <div className="form-group" style={{ margin: 0 }}>
                            <label style={{ fontSize: '8.5px' }}>R-of-O Number</label>
                            <input
                              type="text"
                              value={layoutArrangement.fctConfig?.rOfONumber || ''}
                              onChange={(e) => setLayoutArrangement({
                                ...layoutArrangement,
                                fctConfig: { ...layoutArrangement.fctConfig, rOfONumber: e.target.value }
                              })}
                              placeholder="FCT RLA/ 2002/ 016"
                              style={{ fontSize: '9.5px', padding: '3px 6px', background: 'rgba(15, 23, 42, 0.5)', border: '1px solid rgba(148, 163, 184, 0.2)', borderRadius: '4px', color: '#f8fafc' }}
                            />
                          </div>
                          <div className="form-group" style={{ margin: 0 }}>
                            <label style={{ fontSize: '8.5px' }}>Allottee Name</label>
                            <input
                              type="text"
                              value={layoutArrangement.fctConfig?.allotteeName || ''}
                              onChange={(e) => setLayoutArrangement({
                                ...layoutArrangement,
                                fctConfig: { ...layoutArrangement.fctConfig, allotteeName: e.target.value }
                              })}
                              placeholder="CHRIST THE KING CATHOLIC CHURCH"
                              style={{ fontSize: '9.5px', padding: '3px 6px', background: 'rgba(15, 23, 42, 0.5)', border: '1px solid rgba(148, 163, 184, 0.2)', borderRadius: '4px', color: '#f8fafc' }}
                            />
                          </div>
                        </div>

                        <div className="form-row-2" style={{ gap: '6px' }}>
                          <div className="form-group" style={{ margin: 0 }}>
                            <label style={{ fontSize: '8.5px' }}>District / Area</label>
                            <input
                              type="text"
                              value={layoutArrangement.fctConfig?.districtArea || ''}
                              onChange={(e) => setLayoutArrangement({
                                ...layoutArrangement,
                                fctConfig: { ...layoutArrangement.fctConfig, districtArea: e.target.value }
                              })}
                              placeholder="GWAGWALADA"
                              style={{ fontSize: '9.5px', padding: '3px 6px', background: 'rgba(15, 23, 42, 0.5)', border: '1px solid rgba(148, 163, 184, 0.2)', borderRadius: '4px', color: '#f8fafc' }}
                            />
                          </div>
                          <div className="form-group" style={{ margin: 0 }}>
                            <label style={{ fontSize: '8.5px' }}>Cadastral Zone</label>
                            <input
                              type="text"
                              value={layoutArrangement.fctConfig?.cadastralZone || ''}
                              onChange={(e) => setLayoutArrangement({
                                ...layoutArrangement,
                                fctConfig: { ...layoutArrangement.fctConfig, cadastralZone: e.target.value }
                              })}
                              placeholder="CADASTRAL ZONE 04-07"
                              style={{ fontSize: '9.5px', padding: '3px 6px', background: 'rgba(15, 23, 42, 0.5)', border: '1px solid rgba(148, 163, 184, 0.2)', borderRadius: '4px', color: '#f8fafc' }}
                            />
                          </div>
                        </div>

                        <div className="form-row-2" style={{ gap: '6px' }}>
                          <div className="form-group" style={{ margin: 0 }}>
                            <label style={{ fontSize: '8.5px' }}>Layout Name</label>
                            <input
                              type="text"
                              value={layoutArrangement.fctConfig?.layoutName || ''}
                              onChange={(e) => setLayoutArrangement({
                                ...layoutArrangement,
                                fctConfig: { ...layoutArrangement.fctConfig, layoutName: e.target.value }
                              })}
                              placeholder="e.g. SUNRISE ESTATE LAYOUT"
                              style={{ fontSize: '9.5px', padding: '3px 6px', background: 'rgba(15, 23, 42, 0.5)', border: '1px solid rgba(148, 163, 184, 0.2)', borderRadius: '4px', color: '#f8fafc' }}
                            />
                          </div>
                          <div className="form-group" style={{ margin: 0 }}>
                            <label style={{ fontSize: '8.5px' }}>Full Beacon Number</label>
                            <input
                              type="text"
                              value={layoutArrangement.fctConfig?.fullBeaconNumber || ''}
                              onChange={(e) => setLayoutArrangement({
                                ...layoutArrangement,
                                fctConfig: { ...layoutArrangement.fctConfig, fullBeaconNumber: e.target.value }
                              })}
                              placeholder="FCT PB 6371"
                              style={{ fontSize: '9.5px', padding: '3px 6px', background: 'rgba(15, 23, 42, 0.5)', border: '1px solid rgba(148, 163, 184, 0.2)', borderRadius: '4px', color: '#f8fafc' }}
                            />
                          </div>
                        </div>
                      </div>
                    )}

                    {/* SURCON / State Lands Header & Location Fields */}
                    {(layoutArrangement.headerTemplate === 'shewing_property' || layoutArrangement.preset === 'surcon_standard') && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', borderTop: '1px solid rgba(148,163,184,0.12)', paddingTop: '6px', marginTop: '6px' }}>
                        <div style={{ fontSize: '9px', fontWeight: 600, color: '#0ea5e9', textTransform: 'uppercase' }}>SURCON Property &amp; Locality Details</div>
                        <div className="form-group" style={{ margin: 0 }}>
                          <label style={{ fontSize: '8.5px' }}>Owner / Client Name</label>
                          <input
                            type="text"
                            value={layoutArrangement.clientName || ''}
                            onChange={(e) => setLayoutArrangement({ ...layoutArrangement, clientName: e.target.value })}
                            placeholder="e.g. MR. & MRS. TUNDE BAKARE"
                            style={{ fontSize: '9.5px', padding: '3px 6px', background: 'rgba(15, 23, 42, 0.5)', border: '1px solid rgba(148, 163, 184, 0.2)', borderRadius: '4px', color: '#f8fafc' }}
                          />
                        </div>
                        <div className="form-group" style={{ margin: 0 }}>
                          <label style={{ fontSize: '8.5px' }}>Locality (Line 1)</label>
                          <input
                            type="text"
                            value={layoutArrangement.locationLocality || ''}
                            onChange={(e) => setLayoutArrangement({ ...layoutArrangement, locationLocality: e.target.value })}
                            placeholder="e.g. AT OFF OLD IFE ROAD, KUMAPAYI AREA, OLODO"
                            style={{ fontSize: '9.5px', padding: '3px 6px', background: 'rgba(15, 23, 42, 0.5)', border: '1px solid rgba(148, 163, 184, 0.2)', borderRadius: '4px', color: '#f8fafc' }}
                          />
                        </div>
                        <div className="form-group" style={{ margin: 0 }}>
                          <label style={{ fontSize: '8.5px' }}>LGA &amp; State (Line 2)</label>
                          <input
                            type="text"
                            value={layoutArrangement.locationLgaState || ''}
                            onChange={(e) => setLayoutArrangement({ ...layoutArrangement, locationLgaState: e.target.value })}
                            placeholder="e.g. EGBEDA LOCAL GOVERNMENT, OYO STATE"
                            style={{ fontSize: '9.5px', padding: '3px 6px', background: 'rgba(15, 23, 42, 0.5)', border: '1px solid rgba(148, 163, 184, 0.2)', borderRadius: '4px', color: '#f8fafc' }}
                          />
                        </div>
                        <div className="form-group" style={{ margin: 0 }}>
                          <label style={{ fontSize: '8.5px' }}>Origin Datum Note</label>
                          <input
                            type="text"
                            value={layoutArrangement.originDatumName || ''}
                            onChange={(e) => setLayoutArrangement({ ...layoutArrangement, originDatumName: e.target.value })}
                            placeholder="e.g. ORIGIN: - OYO SOUTH BEACON (OSB 12T) NATIONAL CADASTRAL DATUM"
                            style={{ fontSize: '9.5px', padding: '3px 6px', background: 'rgba(15, 23, 42, 0.5)', border: '1px solid rgba(148, 163, 184, 0.2)', borderRadius: '4px', color: '#f8fafc' }}
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Custom Header & Plan Text Overrides */}
                  <div style={{ background: 'rgba(30, 41, 59, 0.45)', padding: '8px', borderRadius: '6px', border: '1px solid rgba(148, 163, 184, 0.12)' }}>
                    <div style={{ fontSize: '9px', fontWeight: 600, color: '#38bdf8', marginBottom: '6px', textTransform: 'uppercase' }}>Custom Text Overrides</div>
                    <div className="form-group" style={{ marginBottom: '6px' }}>
                      <label style={{ fontSize: '8.5px' }}>Plan Title Text</label>
                      <input
                        type="text"
                        value={layoutArrangement.customTitleText || ''}
                        onChange={(e) => setLayoutArrangement({ ...layoutArrangement, customTitleText: e.target.value || undefined, preset: 'custom_free' })}
                        placeholder="TITLE DEED PLAN"
                        style={{ fontSize: '9.5px', padding: '3px 6px', background: 'rgba(15, 23, 42, 0.5)', border: '1px solid rgba(148, 163, 184, 0.2)', borderRadius: '4px', color: '#f8fafc' }}
                      />
                    </div>
                    <div className="form-group" style={{ marginBottom: '6px' }}>
                      <label style={{ fontSize: '8.5px' }}>Subtitle / Description</label>
                      <input
                        type="text"
                        value={layoutArrangement.customSubtitleText || ''}
                        onChange={(e) => setLayoutArrangement({ ...layoutArrangement, customSubtitleText: e.target.value || undefined, preset: 'custom_free' })}
                        placeholder="e.g. PLAN SHOWING PLOT 12"
                        style={{ fontSize: '9.5px', padding: '3px 6px', background: 'rgba(15, 23, 42, 0.5)', border: '1px solid rgba(148, 163, 184, 0.2)', borderRadius: '4px', color: '#f8fafc' }}
                      />
                    </div>
                    <div className="form-row-2" style={{ gap: '6px' }}>
                      <div className="form-group" style={{ margin: 0, minWidth: 0 }}>
                        <label style={{ fontSize: '8.5px' }}>Location &amp; Datum</label>
                        <input
                          type="text"
                          value={layoutArrangement.customLocationText || ''}
                          onChange={(e) => setLayoutArrangement({ ...layoutArrangement, customLocationText: e.target.value || undefined, preset: 'custom_free' })}
                          placeholder={`SITUATED AT: ${project.location.toUpperCase()}`}
                          style={{ width: '100%', boxSizing: 'border-box', minWidth: 0, fontSize: '9.5px', padding: '3px 6px', background: 'rgba(15, 23, 42, 0.5)', border: '1px solid rgba(148, 163, 184, 0.2)', borderRadius: '4px', color: '#f8fafc' }}
                        />
                      </div>
                      <div className="form-group" style={{ margin: 0, minWidth: 0 }}>
                        <label style={{ fontSize: '8.5px' }}>Plan / Job No</label>
                        <input
                          type="text"
                          value={layoutArrangement.customPlanNoText || ''}
                          onChange={(e) => setLayoutArrangement({ ...layoutArrangement, customPlanNoText: e.target.value || undefined, preset: 'custom_free' })}
                          placeholder={project.code || 'PLAN-001'}
                          style={{ width: '100%', boxSizing: 'border-box', minWidth: 0, fontSize: '9.5px', padding: '3px 6px', background: 'rgba(15, 23, 42, 0.5)', border: '1px solid rgba(148, 163, 184, 0.2)', borderRadius: '4px', color: '#f8fafc' }}
                        />
                      </div>
                    </div>
                  </div>
                </div>

                {/* SECTION 2: True North & Geodetic Meridian */}
                <div style={{ background: 'rgba(15, 23, 42, 0.6)', border: '1px solid rgba(148, 163, 184, 0.18)', borderRadius: '8px', padding: '12px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', fontWeight: 700, color: '#38bdf8', marginBottom: '10px', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                    <Compass size={13} />
                    <span>True North &amp; Geodetic Meridian</span>
                  </div>

                  <div className="form-group" style={{ marginBottom: '8px' }}>
                    <label>Meridian Mode</label>
                    <select
                      value={layoutArrangement.northArrowMode || 'origin_beacon'}
                      onChange={(e) => setLayoutArrangement({ ...layoutArrangement, northArrowMode: e.target.value as any, preset: 'custom_free' })}
                    >
                      <option value="origin_beacon">Origin Meridian on Beacon</option>
                      <option value="corner">Floating Corner North Arrow</option>
                      <option value="both">Both (Origin Cross + Corner)</option>
                    </select>
                  </div>

                  {/* Dedicated Full-Width True North Styling & Extents Card */}
                  {(layoutArrangement.northArrowMode === 'origin_beacon' || layoutArrangement.northArrowMode === 'both' || !layoutArrangement.northArrowMode) && (
                    <div style={{ background: 'rgba(30, 41, 59, 0.45)', padding: '8px', borderRadius: '6px', border: '1px solid rgba(56, 189, 248, 0.2)' }}>
                      <div className="form-row-2" style={{ gap: '6px', marginBottom: '8px' }}>
                        <div className="form-group" style={{ margin: 0 }}>
                          <label style={{ fontSize: '9px' }}>North Symbol</label>
                          <select
                            value={layoutArrangement.trueNorthStyle || 'UN'}
                            onChange={(e) => setLayoutArrangement({ ...layoutArrangement, trueNorthStyle: e.target.value as any, preset: 'custom_free' })}
                            style={{ fontSize: '9.5px', height: '24px' }}
                          >
                            <option value="UN">U N (Universal North)</option>
                            <option value="TN">T N (True North)</option>
                            <option value="N">N (Grid North)</option>
                          </select>
                        </div>
                        <div className="form-group" style={{ margin: 0 }}>
                          <label style={{ fontSize: '9px' }}>Origin Beacon</label>
                          <select
                            value={layoutArrangement.originBeaconId || targetPoints[0]?.id || ''}
                            onChange={(e) => setLayoutArrangement({ ...layoutArrangement, originBeaconId: e.target.value, preset: 'custom_free' })}
                            style={{ fontSize: '9.5px', height: '24px' }}
                          >
                            {targetPoints.map(p => (
                              <option key={p.id} value={p.id}>{p.id}</option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div className="form-row-2" style={{ gap: '6px', marginBottom: '8px' }}>
                        <div className="form-group" style={{ margin: 0 }}>
                          <label style={{ fontSize: '9px' }}>Entity Color</label>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', background: 'rgba(15, 23, 42, 0.5)', padding: '2px 6px', borderRadius: '4px', border: '1px solid rgba(148, 163, 184, 0.2)' }}>
                            <input
                              type="color"
                              value={layoutArrangement.trueNorthColor || '#0f172a'}
                              onChange={(e) => setLayoutArrangement({ ...layoutArrangement, trueNorthColor: e.target.value, preset: 'custom_free' })}
                              style={{ width: '20px', height: '20px', padding: 0, border: 'none', cursor: 'pointer', background: 'transparent' }}
                            />
                            <span style={{ fontSize: '10px', color: '#e2e8f0', fontFamily: 'monospace' }}>{layoutArrangement.trueNorthColor || '#0f172a'}</span>
                          </div>
                        </div>
                        <div className="form-group" style={{ margin: 0 }}>
                          <label style={{ fontSize: '9px' }}>Stroke Width</label>
                          <select
                            value={layoutArrangement.trueNorthStrokeWidth ?? 0.25}
                            onChange={(e) => setLayoutArrangement({ ...layoutArrangement, trueNorthStrokeWidth: Number(e.target.value), preset: 'custom_free' })}
                            style={{ fontSize: '9.5px', height: '24px' }}
                          >
                            <option value="0.15">Fine (0.15mm)</option>
                            <option value="0.25">Standard (0.25mm)</option>
                            <option value="0.35">Medium (0.35mm)</option>
                            <option value="0.50">Bold (0.50mm)</option>
                          </select>
                        </div>
                      </div>

                      <div className="form-group" style={{ marginBottom: '6px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '9px', color: '#94a3b8' }}>
                          <span>Easting Text Gap</span>
                          <span>{layoutArrangement.trueNorthTextOffset ?? 0.8}mm</span>
                        </div>
                        <input
                          type="range"
                          min="0.2"
                          max="3.0"
                          step="0.1"
                          value={layoutArrangement.trueNorthTextOffset ?? 0.8}
                          onChange={(e) => setLayoutArrangement({ ...layoutArrangement, trueNorthTextOffset: Number(e.target.value), preset: 'custom_free' })}
                          style={{ width: '100%', height: '4px', accentColor: '#38bdf8' }}
                        />
                      </div>

                      <div className="form-group" style={{ marginBottom: '6px', background: 'rgba(15, 23, 42, 0.4)', padding: '4px 6px', borderRadius: '4px' }}>
                        <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', cursor: 'pointer', margin: 0 }}>
                          <span style={{ fontSize: '10px', color: '#e2e8f0' }}>Mask Parcel Interior (Clean Plot)</span>
                          <input
                            type="checkbox"
                            checked={layoutArrangement.trueNorthMaskParcel !== false}
                            onChange={(e) => setLayoutArrangement({ ...layoutArrangement, trueNorthMaskParcel: e.target.checked, preset: 'custom_free' })}
                            style={{ cursor: 'pointer', accentColor: '#38bdf8' }}
                          />
                        </label>
                      </div>

                      <div className="form-row-2" style={{ gap: '6px', marginBottom: '4px' }}>
                        <div className="form-group" style={{ margin: 0 }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '8.5px', color: '#94a3b8' }}>
                            <span>North (Up)</span>
                            <span>{layoutArrangement.trueNorthLengthNorth ?? 45}mm</span>
                          </div>
                          <input
                            type="range"
                            min="20"
                            max="120"
                            value={layoutArrangement.trueNorthLengthNorth ?? 45}
                            onChange={(e) => setLayoutArrangement({ ...layoutArrangement, trueNorthLengthNorth: Number(e.target.value), preset: 'custom_free' })}
                            style={{ width: '100%', height: '4px', accentColor: '#38bdf8' }}
                          />
                        </div>
                        <div className="form-group" style={{ margin: 0 }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '8.5px', color: '#94a3b8' }}>
                            <span>South (Down)</span>
                            <span>{layoutArrangement.trueNorthLengthSouth ?? 18}mm</span>
                          </div>
                          <input
                            type="range"
                            min="5"
                            max="80"
                            value={layoutArrangement.trueNorthLengthSouth ?? 18}
                            onChange={(e) => setLayoutArrangement({ ...layoutArrangement, trueNorthLengthSouth: Number(e.target.value), preset: 'custom_free' })}
                            style={{ width: '100%', height: '4px', accentColor: '#38bdf8' }}
                          />
                        </div>
                      </div>

                      <div className="form-row-2" style={{ gap: '6px' }}>
                        <div className="form-group" style={{ margin: 0 }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '8.5px', color: '#94a3b8' }}>
                            <span>East (Right)</span>
                            <span>{layoutArrangement.trueNorthLengthEast ?? 45}mm</span>
                          </div>
                          <input
                            type="range"
                            min="15"
                            max="120"
                            value={layoutArrangement.trueNorthLengthEast ?? 45}
                            onChange={(e) => setLayoutArrangement({ ...layoutArrangement, trueNorthLengthEast: Number(e.target.value), preset: 'custom_free' })}
                            style={{ width: '100%', height: '4px', accentColor: '#38bdf8' }}
                          />
                        </div>
                        <div className="form-group" style={{ margin: 0 }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '8.5px', color: '#94a3b8' }}>
                            <span>West (Left)</span>
                            <span>{layoutArrangement.trueNorthLengthWest ?? 12}mm</span>
                          </div>
                          <input
                            type="range"
                            min="5"
                            max="80"
                            value={layoutArrangement.trueNorthLengthWest ?? 12}
                            onChange={(e) => setLayoutArrangement({ ...layoutArrangement, trueNorthLengthWest: Number(e.target.value), preset: 'custom_free' })}
                            style={{ width: '100%', height: '4px', accentColor: '#38bdf8' }}
                          />
                        </div>
                      </div>
                    </div>
                  )}

                  {(layoutArrangement.northArrowMode === 'corner' || layoutArrangement.northArrowMode === 'both') && (
                    <div className="form-group" style={{ marginTop: '8px' }}>
                      <label>Corner Arrow Position</label>
                      <select
                        value={layoutArrangement.northArrowPosition}
                        onChange={(e) => setLayoutArrangement({ ...layoutArrangement, northArrowPosition: e.target.value as any, preset: 'custom_free' })}
                      >
                        <option value="top_right">Top-Right (Default)</option>
                        <option value="top_left">Top-Left</option>
                        <option value="bottom_right">Bottom-Right</option>
                      </select>
                    </div>
                  )}
                </div>

                {/* SECTION 3: Table Schedules & Block Positioning */}
                <div style={{ background: 'rgba(15, 23, 42, 0.6)', border: '1px solid rgba(148, 163, 184, 0.18)', borderRadius: '8px', padding: '12px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', fontWeight: 700, color: '#0ea5e9', marginBottom: '10px', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                    <Table size={13} />
                    <span>Table Schedules &amp; Positions</span>
                  </div>

                  <div className="form-row-2" style={{ gap: '6px', marginBottom: '8px' }}>
                    <div className="form-group" style={{ margin: 0, minWidth: 0 }}>
                      <label style={{ fontSize: '8.5px' }}>Coordinate Table</label>
                      <select
                        value={layoutArrangement.coordTablePosition}
                        onChange={(e) => setLayoutArrangement({ ...layoutArrangement, coordTablePosition: e.target.value as any, preset: 'custom_free' })}
                        style={{ width: '100%', boxSizing: 'border-box', minWidth: 0, fontSize: '9.5px' }}
                      >
                        <option value="bottom_left">Bottom-Left (Default)</option>
                        <option value="bottom_right">Bottom-Right</option>
                        <option value="right_column">Right Sidebar</option>
                        <option value="top_right">Top-Right</option>
                        <option value="hidden">Hidden</option>
                      </select>
                    </div>

                    <div className="form-group" style={{ margin: 0, minWidth: 0 }}>
                      <label style={{ fontSize: '8.5px' }}>Surveyor's Seal</label>
                      <select
                        value={layoutArrangement.sealBoxPosition}
                        onChange={(e) => setLayoutArrangement({ ...layoutArrangement, sealBoxPosition: e.target.value as any, preset: 'custom_free' })}
                        style={{ width: '100%', boxSizing: 'border-box', minWidth: 0, fontSize: '9.5px' }}
                      >
                        <option value="bottom_right">Bottom-Right (Default)</option>
                        <option value="bottom_left">Bottom-Left</option>
                        <option value="bottom_center">Bottom-Center</option>
                        <option value="right_column">Right Sidebar</option>
                      </select>
                    </div>
                  </div>

                  <div className="form-group" style={{ marginBottom: '8px' }}>
                    <label>Header Title Align</label>
                    <select
                      value={layoutArrangement.headerAlign}
                      onChange={(e) => setLayoutArrangement({ ...layoutArrangement, headerAlign: e.target.value as any, preset: 'custom_free' })}
                    >
                      <option value="center">Centered (Default)</option>
                      <option value="left">Left-Aligned</option>
                      <option value="split">Split Banner</option>
                    </select>
                  </div>

                  {/* Short Legs / Dimension Schedule Routing */}
                  <div style={{ background: 'rgba(30, 41, 59, 0.45)', padding: '8px', borderRadius: '6px', border: '1px solid rgba(148, 163, 184, 0.12)' }}>
                    <div style={{ fontSize: '9px', fontWeight: 600, color: '#38bdf8', marginBottom: '6px', textTransform: 'uppercase' }}>Short-Leg Schedule Routing</div>
                    <div className="form-group" style={{ marginBottom: '6px' }}>
                      <label style={{ fontSize: '8.5px' }}>Dimension Placement Strategy</label>
                      <select
                        value={layoutArrangement.shortLegScheduleMode || 'auto'}
                        onChange={(e) => setLayoutArrangement({ ...layoutArrangement, shortLegScheduleMode: e.target.value as any, preset: 'custom_free' })}
                        style={{ fontSize: '10px', height: '26px' }}
                      >
                        <option value="auto">Auto Offload Short Legs to Table (Default)</option>
                        <option value="all_on_drawing">Keep All on Drawing (Leader line if moved)</option>
                        <option value="all_in_schedule">Move All to Schedule Table</option>
                        <option value="manual">Manual Assignment (Layers Tab)</option>
                      </select>
                    </div>

                    {(!layoutArrangement.shortLegScheduleMode || layoutArrangement.shortLegScheduleMode === 'auto') && (
                      <div className="form-group" style={{ margin: 0 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '9px', color: '#94a3b8', marginBottom: '3px' }}>
                          <span>Short Leg Distance Cutoff</span>
                          <span style={{ color: '#38bdf8', fontWeight: 'bold' }}>{layoutArrangement.shortLegThresholdMeters ?? 6.0}m</span>
                        </div>
                        <input
                          type="range"
                          min="1.0"
                          max="20.0"
                          step="0.5"
                          value={layoutArrangement.shortLegThresholdMeters ?? 6.0}
                          onChange={(e) => setLayoutArrangement({ ...layoutArrangement, shortLegThresholdMeters: Number(e.target.value), preset: 'custom_free' })}
                          style={{ width: '100%', height: '4px', accentColor: '#38bdf8' }}
                        />
                      </div>
                    )}

                    <div className="form-group" style={{ margin: '6px 0 0 0' }}>
                      <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', cursor: 'pointer', margin: 0 }}>
                        <span style={{ fontSize: '9.5px', color: '#e2e8f0' }}>Show Scheduled Dimensions on Drawing</span>
                        <input
                          type="checkbox"
                          checked={layoutArrangement.showScheduledDimensionsOnDrawing === true}
                          onChange={(e) => setLayoutArrangement({ ...layoutArrangement, showScheduledDimensionsOnDrawing: e.target.checked, preset: 'custom_free' })}
                          style={{ cursor: 'pointer', accentColor: '#38bdf8' }}
                        />
                      </label>
                    </div>
                  </div>
                </div>

                {/* SECTION 4: Linework, Beacons & Symbology */}
                <div style={{ background: 'rgba(15, 23, 42, 0.6)', border: '1px solid rgba(148, 163, 184, 0.18)', borderRadius: '8px', padding: '12px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', fontWeight: 700, color: '#10b981', marginBottom: '10px', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                    <Palette size={13} />
                    <span>Linework, Beacons &amp; Symbology</span>
                  </div>

                  {/* Theme Presets */}
                  <div className="tdp-preset-grid" style={{ marginBottom: '10px' }}>
                    <div
                      className={`tdp-preset-card ${styleConfig.themePreset === 'federal_standard' ? 'active' : ''}`}
                      onClick={() => handleApplyTheme('federal_standard')}
                    >
                      <div className="tdp-preset-title" style={{ color: '#10b981' }}>Federal SURCON</div>
                      <div className="tdp-preset-sub">Cadastral Green • Solid</div>
                    </div>

                    <div
                      className={`tdp-preset-card ${styleConfig.themePreset === 'state_lands' ? 'active' : ''}`}
                      onClick={() => handleApplyTheme('state_lands')}
                    >
                      <div className="tdp-preset-title" style={{ color: '#3b82f6' }}>State Lands</div>
                      <div className="tdp-preset-sub">Navy Blue • Hatch Fill</div>
                    </div>

                    <div
                      className={`tdp-preset-card ${styleConfig.themePreset === 'executive_deed' ? 'active' : ''}`}
                      onClick={() => handleApplyTheme('executive_deed')}
                    >
                      <div className="tdp-preset-title" style={{ color: '#d97706' }}>Executive Deed</div>
                      <div className="tdp-preset-sub">Charcoal • Gold Accents</div>
                    </div>

                    <div
                      className={`tdp-preset-card ${styleConfig.themePreset === 'cad_blueprint' ? 'active' : ''}`}
                      onClick={() => handleApplyTheme('cad_blueprint')}
                    >
                      <div className="tdp-preset-title" style={{ color: '#0ea5e9' }}>CAD Blueprint</div>
                      <div className="tdp-preset-sub">Cyan • Crosshatch</div>
                    </div>
                  </div>

                  {/* Boundary Linework */}
                  <div style={{ background: 'rgba(30, 41, 59, 0.45)', padding: '8px', borderRadius: '6px', border: '1px solid rgba(148, 163, 184, 0.12)', marginBottom: '8px' }}>
                    <div style={{ fontSize: '9px', fontWeight: 600, color: '#10b981', marginBottom: '6px', textTransform: 'uppercase' }}>Boundary Linework &amp; Stroke</div>
                    <div className="form-group" style={{ marginBottom: '6px' }}>
                      <label style={{ fontSize: '8.5px' }}>Boundary Color</label>
                      <div className="color-swatch-row">
                        {['#10b981', '#1e3a8a', '#dc2626', '#0f172a', '#d97706', '#0284c7'].map(col => (
                          <button
                            key={col}
                            type="button"
                            className={`color-swatch-btn ${styleConfig.boundaryColor === col ? 'active' : ''}`}
                            style={{ background: col }}
                            onClick={() => setStyleConfig({ ...styleConfig, boundaryColor: col, themePreset: 'custom' })}
                          />
                        ))}
                        <input
                          type="color"
                          value={styleConfig.boundaryColor}
                          onChange={(e) => setStyleConfig({ ...styleConfig, boundaryColor: e.target.value, themePreset: 'custom' })}
                          style={{ width: '22px', height: '22px', padding: 0, border: 'none', background: 'transparent', cursor: 'pointer' }}
                        />
                      </div>
                    </div>

                    <div className="form-group" style={{ marginBottom: '6px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '9px', color: '#94a3b8' }}>
                        <span>Line Width</span>
                        <span>{(styleConfig.boundaryLineWidth || 0.6).toFixed(2)} mm</span>
                      </div>
                      <input
                        type="range"
                        min={0.1}
                        max={2.5}
                        step={0.05}
                        value={styleConfig.boundaryLineWidth || 0.6}
                        onChange={(e) => setStyleConfig({ ...styleConfig, boundaryLineWidth: parseFloat(e.target.value) || 0.6, themePreset: 'custom' })}
                      />
                    </div>

                    <div className="form-group" style={{ margin: 0 }}>
                      <label style={{ fontSize: '8.5px' }}>Line Style</label>
                      <select
                        value={styleConfig.boundaryLineStyle}
                        onChange={(e) => setStyleConfig({ ...styleConfig, boundaryLineStyle: e.target.value as any, themePreset: 'custom' })}
                        style={{ fontSize: '9.5px', height: '24px' }}
                      >
                        <option value="solid">Solid Line (Continuous)</option>
                        <option value="dashed">Dashed Line</option>
                        <option value="dashdot">Dash-Dot (Boundary Standard)</option>
                      </select>
                    </div>
                  </div>

                  {/* Beacon Marker Styling */}
                  <div style={{ background: 'rgba(30, 41, 59, 0.45)', padding: '8px', borderRadius: '6px', border: '1px solid rgba(148, 163, 184, 0.12)', marginBottom: '8px' }}>
                    <div style={{ fontSize: '9px', fontWeight: 600, color: '#fb7185', marginBottom: '6px', textTransform: 'uppercase' }}>Beacon &amp; Pillar Markers</div>
                    <div className="form-group" style={{ marginBottom: '6px' }}>
                      <label style={{ fontSize: '8.5px' }}>Marker Symbol</label>
                      <select
                        value={styleConfig.beaconSymbolStyle || 'circle_cross'}
                        onChange={(e) => setStyleConfig({ ...styleConfig, beaconSymbolStyle: e.target.value as any, themePreset: 'custom' })}
                        style={{ fontSize: '9.5px', height: '24px' }}
                      >
                        <option value="circle_cross">SURCON Monument (Circle with Crosshairs)</option>
                        <option value="filled_circle">Filled Concrete Pillar (Dot)</option>
                        <option value="open_circle">Open Ring Marker</option>
                        <option value="square">Square Boundary Beacon</option>
                        <option value="triangle">Triangulation Benchmark</option>
                      </select>
                    </div>

                    <div className="form-row-2" style={{ gap: '6px', marginBottom: '6px' }}>
                      <div className="form-group" style={{ margin: 0 }}>
                        <label style={{ fontSize: '8.5px' }}>Beacon Color</label>
                        <input
                          type="color"
                          value={styleConfig.beaconColor}
                          onChange={(e) => setStyleConfig({ ...styleConfig, beaconColor: e.target.value, themePreset: 'custom' })}
                          style={{ width: '100%', height: '24px', padding: 0, border: '1px solid rgba(148,163,184,0.2)', background: 'transparent', cursor: 'pointer', borderRadius: '4px' }}
                        />
                      </div>
                      <div className="form-group" style={{ margin: 0 }}>
                        <label style={{ fontSize: '8.5px' }}>Control Stn Color</label>
                        <input
                          type="color"
                          value={styleConfig.controlColor || '#f59e0b'}
                          onChange={(e) => setStyleConfig({ ...styleConfig, controlColor: e.target.value, themePreset: 'custom' })}
                          style={{ width: '100%', height: '24px', padding: 0, border: '1px solid rgba(148,163,184,0.2)', background: 'transparent', cursor: 'pointer', borderRadius: '4px' }}
                        />
                      </div>
                    </div>

                    <div className="form-group" style={{ margin: 0 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '9px', color: '#94a3b8' }}>
                        <span>Marker Radius</span>
                        <span>{(styleConfig.beaconSize || 1.4).toFixed(1)} mm</span>
                      </div>
                      <input
                        type="range"
                        min={0.5}
                        max={4.0}
                        step={0.1}
                        value={styleConfig.beaconSize || 1.4}
                        onChange={(e) => setStyleConfig({ ...styleConfig, beaconSize: parseFloat(e.target.value) || 1.4, themePreset: 'custom' })}
                      />
                    </div>
                  </div>

                  {/* Typography Scales */}
                  <div style={{ background: 'rgba(30, 41, 59, 0.45)', padding: '8px', borderRadius: '6px', border: '1px solid rgba(148, 163, 184, 0.12)', marginBottom: '8px' }}>
                    <div style={{ fontSize: '9px', fontWeight: 600, color: '#38bdf8', marginBottom: '6px', textTransform: 'uppercase' }}>Typography Scales</div>
                    <div className="form-row-2" style={{ gap: '6px', marginBottom: '4px' }}>
                      <div className="form-group" style={{ margin: 0, minWidth: 0 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '8.5px', color: '#94a3b8' }}>
                          <span>Bearing/Dist</span>
                          <span>{styleConfig.bearingFontSize} pt</span>
                        </div>
                        <input
                          type="range"
                          min={4.5}
                          max={9}
                          step={0.25}
                          value={styleConfig.bearingFontSize}
                          onChange={(e) => setStyleConfig({ ...styleConfig, bearingFontSize: parseFloat(e.target.value) || 5.5, themePreset: 'custom' })}
                          style={{ width: '100%', boxSizing: 'border-box', minWidth: 0 }}
                        />
                      </div>
                      <div className="form-group" style={{ margin: 0, minWidth: 0 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '8.5px', color: '#94a3b8' }}>
                          <span>Beacon ID</span>
                          <span>{styleConfig.beaconFontSize} pt</span>
                        </div>
                        <input
                          type="range"
                          min={4.5}
                          max={9}
                          step={0.25}
                          value={styleConfig.beaconFontSize}
                          onChange={(e) => setStyleConfig({ ...styleConfig, beaconFontSize: parseFloat(e.target.value) || 6.0, themePreset: 'custom' })}
                          style={{ width: '100%', boxSizing: 'border-box', minWidth: 0 }}
                        />
                      </div>
                    </div>
                    <div className="form-row-2" style={{ gap: '6px' }}>
                      <div className="form-group" style={{ margin: 0, minWidth: 0 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '8.5px', color: '#94a3b8' }}>
                          <span>Plot Title</span>
                          <span>{styleConfig.titleFontSize} pt</span>
                        </div>
                        <input
                          type="range"
                          min={8}
                          max={16}
                          step={0.5}
                          value={styleConfig.titleFontSize}
                          onChange={(e) => setStyleConfig({ ...styleConfig, titleFontSize: parseFloat(e.target.value) || 10, themePreset: 'custom' })}
                          style={{ width: '100%', boxSizing: 'border-box', minWidth: 0 }}
                        />
                      </div>
                      <div className="form-group" style={{ margin: 0, minWidth: 0 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '8.5px', color: '#94a3b8' }}>
                          <span>Area Metric</span>
                          <span>{styleConfig.areaFontSize} pt</span>
                        </div>
                        <input
                          type="range"
                          min={5.5}
                          max={11}
                          step={0.5}
                          value={styleConfig.areaFontSize}
                          onChange={(e) => setStyleConfig({ ...styleConfig, areaFontSize: parseFloat(e.target.value) || 7.5, themePreset: 'custom' })}
                          style={{ width: '100%', boxSizing: 'border-box', minWidth: 0 }}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Boundary Dimension Placement (Split vs Single Line) */}
                  <div style={{ background: 'rgba(30, 41, 59, 0.45)', padding: '8px', borderRadius: '6px', border: '1px solid rgba(148, 163, 184, 0.12)', marginBottom: '8px' }}>
                    <div style={{ fontSize: '9px', fontWeight: 600, color: '#38bdf8', marginBottom: '6px', textTransform: 'uppercase' }}>Boundary Dimensions Placement</div>
                    <div className="form-group" style={{ marginBottom: '6px' }}>
                      <label style={{ fontSize: '8.5px' }}>Line Dimension Layout</label>
                      <select
                        value={styleConfig.dimensionPlacementMode || 'split_two_sides'}
                        onChange={(e) => {
                          recordTdpSnapshot();
                          setStyleConfig({ ...styleConfig, dimensionPlacementMode: e.target.value as any, themePreset: 'custom' });
                        }}
                        style={{ fontSize: '9.5px', height: '24px' }}
                      >
                        <option value="split_two_sides">Split (Two Sides - Bearing Outside / Dist Inside)</option>
                        <option value="combined_single_line">Combined Single Line (Bearing &amp; Distance)</option>
                        <option value="stacked_single_side">Stacked Single Side (Two Lines One Side)</option>
                      </select>
                    </div>

                    {(styleConfig.dimensionPlacementMode || 'split_two_sides') === 'split_two_sides' && (
                      <div className="form-group" style={{ margin: 0 }}>
                        <label style={{ fontSize: '8.5px' }}>Bearing / Distance Sides</label>
                        <select
                          value={styleConfig.bearingSide || 'outside'}
                          onChange={(e) => {
                            recordTdpSnapshot();
                            setStyleConfig({ ...styleConfig, bearingSide: e.target.value as any, themePreset: 'custom' });
                          }}
                          style={{ fontSize: '9.5px', height: '24px' }}
                        >
                          <option value="outside">Bearing on Outside / Distance on Inside</option>
                          <option value="inside">Bearing on Inside / Distance on Outside</option>
                        </select>
                      </div>
                    )}
                  </div>

                  {/* Parcel Centroid Area Display Format */}
                  <div style={{ background: 'rgba(30, 41, 59, 0.45)', padding: '8px', borderRadius: '6px', border: '1px solid rgba(148, 163, 184, 0.12)', marginBottom: '8px' }}>
                    <div style={{ fontSize: '9px', fontWeight: 600, color: '#10b981', marginBottom: '6px', textTransform: 'uppercase' }}>Parcel Area Display Format</div>
                    <div className="form-row-2" style={{ gap: '6px' }}>
                      <div className="form-group" style={{ margin: 0 }}>
                        <label style={{ fontSize: '8.5px' }}>Area Layout Format</label>
                        <select
                          value={styleConfig.areaUnitFormat || 'both_two_lines'}
                          onChange={(e) => {
                            recordTdpSnapshot();
                            setStyleConfig({ ...styleConfig, areaUnitFormat: e.target.value as any, themePreset: 'custom' });
                          }}
                          style={{ fontSize: '9.5px', height: '24px' }}
                        >
                          <option value="both_two_lines">Both in Two Lines (m² &amp; Ha)</option>
                          <option value="both_single_line">Both in One Line [m² (Ha)]</option>
                          <option value="sqm_only">m² Only (Square Metres)</option>
                          <option value="ha_only">Ha Only (Hectares)</option>
                        </select>
                      </div>
                      <div className="form-group" style={{ margin: 0 }}>
                        <label style={{ fontSize: '8.5px' }}>Unit Label Style</label>
                        <select
                          value={styleConfig.areaUnitLabel || 'metric_symbol'}
                          onChange={(e) => {
                            recordTdpSnapshot();
                            setStyleConfig({ ...styleConfig, areaUnitLabel: e.target.value as any, themePreset: 'custom' });
                          }}
                          style={{ fontSize: '9.5px', height: '24px' }}
                        >
                          <option value="metric_symbol">m² / Ha (Symbol)</option>
                          <option value="formal_text">Sq. Metres / Hectares (Deed)</option>
                        </select>
                      </div>
                    </div>
                  </div>

                  {/* Granular Plot Shading & Styles */}
                  <div style={{ background: 'rgba(30, 41, 59, 0.45)', padding: '8px', borderRadius: '6px', border: '1px solid rgba(148, 163, 184, 0.12)' }}>
                    <div style={{ fontSize: '9px', fontWeight: 600, color: '#f59e0b', marginBottom: '6px', textTransform: 'uppercase' }}>Granular Plot Shading</div>
                    <div className="form-group" style={{ marginBottom: '6px' }}>
                      <label style={{ fontSize: '8.5px' }}>Target Plot to Style</label>
                      <select
                        value={selectedShadingPlotId}
                        onChange={(e) => setSelectedShadingPlotId(e.target.value)}
                        style={{ fontSize: '9.5px', height: '24px', fontWeight: selectedShadingPlotId === 'global' ? 'normal' : 'bold', color: selectedShadingPlotId === 'global' ? undefined : '#38bdf8' }}
                      >
                        <option value="global">🌐 Global Default (All Plots)</option>
                        {parcels.map(p => {
                          const hasOverride = !!styleConfig.parcelShadingOverrides?.[p.id];
                          return (
                            <option key={p.id} value={p.id}>
                              {p.plotNumber} {p.ownerName ? `(${p.ownerName})` : ''} {hasOverride ? '• [Custom Styled]' : ''}
                            </option>
                          );
                        })}
                      </select>
                    </div>

                    {selectedShadingPlotId === 'global' ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                        <div className="form-row-2" style={{ gap: '6px' }}>
                          <div className="form-group" style={{ margin: 0 }}>
                            <label style={{ fontSize: '8.5px' }}>Hatch Pattern</label>
                            <select
                              value={styleConfig.hatchPattern}
                              onChange={(e) => setStyleConfig({ ...styleConfig, hatchPattern: e.target.value as any, themePreset: 'custom' })}
                              style={{ fontSize: '9.5px', height: '24px' }}
                            >
                              <option value="none">None / Wireframe</option>
                              <option value="tint">Solid Tint</option>
                              <option value="diagonal">45° Diagonal Hatch</option>
                              <option value="cross">Crosshatch Grid</option>
                            </select>
                          </div>
                          <div className="form-group" style={{ margin: 0 }}>
                            <label style={{ fontSize: '8.5px' }}>Fill Tint Color</label>
                            <input
                              type="color"
                              value={styleConfig.fillColor}
                              onChange={(e) => setStyleConfig({ ...styleConfig, fillColor: e.target.value, themePreset: 'custom' })}
                              style={{ width: '100%', height: '24px', padding: 0, border: '1px solid rgba(148,163,184,0.2)', background: 'transparent', cursor: 'pointer', borderRadius: '4px' }}
                            />
                          </div>
                        </div>

                        <div className="form-group" style={{ margin: 0 }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '8.5px', color: '#94a3b8' }}>
                            <span>Global Shading Opacity</span>
                            <span>{((styleConfig.fillOpacity || 0) * 100).toFixed(0)}%</span>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={0.5}
                            step={0.02}
                            value={styleConfig.fillOpacity}
                            onChange={(e) => setStyleConfig({ ...styleConfig, fillOpacity: parseFloat(e.target.value) || 0, themePreset: 'custom' })}
                          />
                        </div>
                      </div>
                    ) : (
                      (() => {
                        const targetPlot = parcels.find(p => p.id === selectedShadingPlotId);
                        const override = styleConfig.parcelShadingOverrides?.[selectedShadingPlotId];
                        const isCustomEnabled = !!override;
                        const plotFillCol = override?.fillColor || styleConfig.fillColor;
                        const plotFillOp = override?.fillOpacity !== undefined ? override.fillOpacity : styleConfig.fillOpacity;
                        const plotHatch = override?.hatchPattern || styleConfig.hatchPattern;

                        return (
                          <div style={{ padding: '6px', background: 'rgba(56,189,248,0.04)', borderRadius: '4px', border: '1px solid rgba(56,189,248,0.2)' }}>
                            <label className="checkbox-label" style={{ marginBottom: '6px' }}>
                              <input
                                type="checkbox"
                                checked={isCustomEnabled}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    handleUpdatePlotShading(selectedShadingPlotId, {
                                      fillColor: styleConfig.fillColor,
                                      fillOpacity: styleConfig.fillOpacity,
                                      hatchPattern: styleConfig.hatchPattern,
                                      boundaryColor: styleConfig.boundaryColor,
                                      boundaryLineWidth: styleConfig.boundaryLineWidth
                                    });
                                  } else {
                                    handleUpdatePlotShading(selectedShadingPlotId, null);
                                  }
                                }}
                              />
                              <span style={{ fontWeight: 'bold', fontSize: '10px', color: '#38bdf8' }}>
                                Enable Custom Style for {targetPlot?.plotNumber || 'this plot'}
                              </span>
                            </label>

                            {isCustomEnabled && (
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                <div className="form-row-2" style={{ gap: '6px' }}>
                                  <div className="form-group" style={{ margin: 0 }}>
                                    <label style={{ fontSize: '8.5px' }}>Fill Color</label>
                                    <input
                                      type="color"
                                      value={plotFillCol}
                                      onChange={(e) => handleUpdatePlotShading(selectedShadingPlotId, { fillColor: e.target.value })}
                                      style={{ width: '100%', height: '22px', padding: 0, border: '1px solid rgba(148,163,184,0.2)', background: 'transparent', cursor: 'pointer', borderRadius: '4px' }}
                                    />
                                  </div>
                                  <div className="form-group" style={{ margin: 0 }}>
                                    <label style={{ fontSize: '8.5px' }}>Hatch</label>
                                    <select
                                      value={plotHatch}
                                      onChange={(e) => handleUpdatePlotShading(selectedShadingPlotId, { hatchPattern: e.target.value as any })}
                                      style={{ fontSize: '9.5px', height: '22px' }}
                                    >
                                      <option value="none">None</option>
                                      <option value="tint">Tint</option>
                                      <option value="diagonal">45°</option>
                                      <option value="cross">Cross</option>
                                    </select>
                                  </div>
                                </div>

                                <div className="form-group" style={{ margin: 0 }}>
                                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '8.5px', color: '#94a3b8' }}>
                                    <span>Opacity</span>
                                    <span>{(plotFillOp * 100).toFixed(0)}%</span>
                                  </div>
                                  <input
                                    type="range"
                                    min={0}
                                    max={0.6}
                                    step={0.02}
                                    value={plotFillOp}
                                    onChange={(e) => handleUpdatePlotShading(selectedShadingPlotId, { fillOpacity: parseFloat(e.target.value) || 0 })}
                                  />
                                </div>

                                <button
                                  type="button"
                                  className="btn-secondary-xs"
                                  style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '4px', color: '#fb7185', borderColor: 'rgba(251,113,133,0.3)', marginTop: '2px' }}
                                  onClick={() => handleUpdatePlotShading(selectedShadingPlotId, null)}
                                >
                                  <RotateCcw size={10} />
                                  <span>Reset to Global Default</span>
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })()
                    )}
                  </div>
                </div>

                {/* Preset Management Actions */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '4px' }}>
                  <button
                    type="button"
                    className="btn-primary"
                    style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', fontSize: '11px', padding: '6px 12px' }}
                    onClick={handleSaveAsFirmPreset}
                  >
                    <Save size={13} />
                    <span>Save As Default Firm Preset</span>
                  </button>

                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', fontSize: '11px', padding: '6px 12px' }}
                    onClick={() => {
                      setStyleConfig({ ...DEFAULT_TDP_STYLE });
                      setLayoutArrangement({ ...DEFAULT_TDP_LAYOUT });
                    }}
                  >
                    <RotateCcw size={13} />
                    <span>Reset to Federal SURCON</span>
                  </button>
                </div>
              </div>
            )}

            {/* TAB 3: ELEMENT LAYERS INSPECTOR */}
            {activeTab === 'layers' && (
              <div className="tdp-layer-inspector">
                <div className="sidebar-section-title">
                  <Layers size={14} className="text-emerald" />
                  <span>Cartographic Entity Layers</span>
                </div>

                {/* Plot Isolation / Filter Bar */}
                <div className="tdp-plot-filter-header" style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '6px 10px',
                  background: 'rgba(30, 41, 59, 0.6)',
                  border: '1px solid rgba(56, 189, 248, 0.15)',
                  borderRadius: '6px',
                  marginBottom: '8px'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <Layers size={13} className="text-emerald" />
                    <span style={{ fontSize: '11px', fontWeight: 600, color: '#f8fafc' }}>Plot Filter:</span>
                  </div>
                  <select
                    className="form-select-xs"
                    value={selectedPlotFilter}
                    onChange={(e) => setSelectedPlotFilter(e.target.value)}
                    style={{
                      fontSize: '11px',
                      padding: '2px 8px',
                      background: '#0f172a',
                      color: '#38bdf8',
                      border: '1px solid rgba(56, 189, 248, 0.2)',
                      borderRadius: '4px',
                      maxWidth: '140px'
                    }}
                  >
                    <option value="ALL">All Plots ({parcels.length})</option>
                    {parcels.map(p => (
                      <option key={p.id} value={p.id}>{p.plotNumber}</option>
                    ))}
                  </select>
                </div>

                {/* Per-Plot Batch Actions */}
                {selectedPlotFilter !== 'ALL' && (
                  <div style={{ display: 'flex', gap: '6px', marginBottom: '10px' }}>
                    <button
                      className="btn-secondary-xs"
                      onClick={() => handleTogglePlotElements(selectedPlotFilter, false)}
                      style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '4px' }}
                    >
                      <Eye size={12} className="text-emerald" /> <span>Show Plot Elements</span>
                    </button>
                    <button
                      className="btn-secondary-xs"
                      onClick={() => handleTogglePlotElements(selectedPlotFilter, true)}
                      style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '4px' }}
                    >
                      <EyeOff size={12} className="text-rose" /> <span>Hide Plot Elements</span>
                    </button>
                  </div>
                )}

                {/* Search Bar */}
                <div className="tdp-layer-search-box">
                  <Search size={13} className="text-muted" />
                  <input
                    type="text"
                    value={layerSearchTerm}
                    onChange={(e) => setLayerSearchTerm(e.target.value)}
                    placeholder="Search beacon, plot, or dimension..."
                  />
                  {layerSearchTerm && (
                    <button className="tdp-layer-btn" onClick={() => setLayerSearchTerm('')}>
                      <X size={11} />
                    </button>
                  )}
                </div>

                {/* Custom Topographic & Adjoining Feature Annotations Manager */}
                <div className="tdp-layer-group" style={{ marginBottom: '12px' }}>
                  <div className="tdp-layer-group-header">
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <Building2 size={12} className="text-emerald" />
                      <span>Custom Topographic Features</span>
                    </div>
                    <span className="tdp-layer-group-count">{customAnnotations.length}</span>
                  </div>

                  {/* Add Annotation Quick Buttons */}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '4px', padding: '6px', background: 'rgba(30,41,59,0.4)', borderRadius: '4px', margin: '4px 0' }}>
                    <button
                      type="button"
                      className="btn-secondary-xs"
                      onClick={() => handleAddAnnotation('building')}
                      style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '9px', padding: '3px 6px' }}
                    >
                      <Building2 size={11} className="text-emerald" /> <span>+ Building</span>
                    </button>
                    <button
                      type="button"
                      className="btn-secondary-xs"
                      onClick={() => handleAddAnnotation('drainage')}
                      style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '9px', padding: '3px 6px' }}
                    >
                      <Droplets size={11} className="text-cyan" /> <span>+ Drainage</span>
                    </button>
                    <button
                      type="button"
                      className="btn-secondary-xs"
                      onClick={() => handleAddAnnotation('utility')}
                      style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '9px', padding: '3px 6px' }}
                    >
                      <Zap size={11} className="text-amber" /> <span>+ Transformer</span>
                    </button>
                    <button
                      type="button"
                      className="btn-secondary-xs"
                      onClick={() => handleAddAnnotation('text')}
                      style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '9px', padding: '3px 6px' }}
                    >
                      <Type size={11} className="text-purple" /> <span>+ Adjoining Text</span>
                    </button>
                  </div>

                  {/* Annotation List */}
                  {customAnnotations.length > 0 && (
                    <div className="tdp-layer-list" style={{ maxHeight: '140px', overflowY: 'auto' }}>
                      {customAnnotations.map(ann => {
                        const isSelected = selectedElementId === ann.id;
                        return (
                          <div
                            key={ann.id}
                            className={`tdp-layer-item ${isSelected ? 'selected' : ''}`}
                            onClick={() => setSelectedElementId(ann.id)}
                            style={{ flexDirection: 'column', alignItems: 'stretch', gap: '4px', padding: '6px' }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '10px', fontWeight: 600 }}>
                                {ann.type === 'building' ? <Building2 size={12} className="text-emerald" /> :
                                 ann.type === 'drainage' ? <Droplets size={12} className="text-cyan" /> :
                                 ann.type === 'utility' ? <Zap size={12} className="text-amber" /> :
                                 <Type size={12} className="text-purple" />}
                                <span>{ann.label}</span>
                              </div>
                              <button
                                type="button"
                                className="tdp-layer-btn"
                                onClick={(e) => { e.stopPropagation(); handleDeleteAnnotation(ann.id); }}
                                title="Delete annotation"
                              >
                                <Trash2 size={11} className="text-rose" />
                              </button>
                            </div>

                            {isSelected && (
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', background: 'rgba(15,23,42,0.5)', padding: '6px', borderRadius: '4px' }}>
                                <div className="form-group" style={{ margin: 0 }}>
                                  <input
                                    type="text"
                                    value={ann.label}
                                    onChange={(e) => handleUpdateAnnotation(ann.id, { label: e.target.value })}
                                    style={{ fontSize: '9px', padding: '2px 4px' }}
                                    placeholder="Label..."
                                  />
                                </div>
                                <div className="form-row-2" style={{ gap: '4px' }}>
                                  <div className="form-group" style={{ margin: 0 }}>
                                    <label style={{ fontSize: '8px' }}>Width (m)</label>
                                    <input
                                      type="number"
                                      value={ann.width || 10}
                                      onChange={(e) => handleUpdateAnnotation(ann.id, { width: parseFloat(e.target.value) || 5 })}
                                      style={{ fontSize: '9px', padding: '2px 4px' }}
                                    />
                                  </div>
                                  <div className="form-group" style={{ margin: 0 }}>
                                    <label style={{ fontSize: '8px' }}>Rotation (°)</label>
                                    <input
                                      type="number"
                                      value={ann.rotation || 0}
                                      onChange={(e) => handleUpdateAnnotation(ann.id, { rotation: parseFloat(e.target.value) || 0 })}
                                      style={{ fontSize: '9px', padding: '2px 4px' }}
                                    />
                                  </div>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Layer Group: Parcel Badges */}
                <div className="tdp-layer-group">
                  <div className="tdp-layer-group-header">
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <MapPin size={12} className="text-emerald" />
                      <span>Parcel Plot Badges</span>
                    </div>
                    <span className="tdp-layer-group-count">{filteredParcels.length}</span>
                  </div>
                  <div className="tdp-layer-list">
                    {filteredParcels.map(p => {
                      const entityKey = `parcel_${p.id}`;
                      const tf = getTransform(entityKey);
                      const isSelected = selectedElementId === entityKey;
                      return (
                        <div
                          key={p.id}
                          className={`tdp-layer-item ${isSelected ? 'selected' : ''} ${tf.hidden ? 'hidden-entity' : ''}`}
                          onClick={() => setSelectedElementId(entityKey)}
                        >
                          <div className="tdp-layer-item-main">
                            <span className="tdp-layer-item-title">{p.plotNumber}</span>
                            {tf.scale !== 1.0 && tf.scale ? (
                              <span style={{ fontSize: '9px', color: '#38bdf8', fontFamily: 'monospace' }}>{tf.scale}x</span>
                            ) : null}
                            {tf.rotation ? (
                              <span style={{ fontSize: '9px', color: '#f59e0b', fontFamily: 'monospace' }}>{tf.rotation}°</span>
                            ) : null}
                          </div>
                          <div className="tdp-layer-item-actions">
                            <button
                              className="tdp-layer-btn"
                              title="Toggle all labels & dimensions in this plot"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleTogglePlotElements(p.id, !tf.hidden);
                              }}
                            >
                              {tf.hidden ? <EyeOff size={12} className="text-rose" /> : <Eye size={12} className="text-emerald" />}
                            </button>
                            <button
                              className={`tdp-layer-btn ${tf.locked ? 'active' : ''}`}
                              title={tf.locked ? 'Unlock element' : 'Lock element position'}
                              onClick={(e) => toggleLock(entityKey, e)}
                            >
                              {tf.locked ? <Lock size={12} /> : <Unlock size={12} />}
                            </button>
                            <button
                              className={`tdp-layer-btn ${!tf.hidden ? 'active' : ''}`}
                              title={tf.hidden ? 'Show element' : 'Hide element'}
                              onClick={(e) => toggleVisibility(entityKey, e)}
                            >
                              {tf.hidden ? <EyeOff size={12} /> : <Eye size={12} />}
                            </button>
                            {(tf.dx !== 0 || tf.dy !== 0 || tf.scale !== 1.0 || tf.rotation !== 0 || tf.hidden) && (
                              <button
                                className="tdp-layer-btn"
                                title="Reset transform"
                                onClick={(e) => resetTransform(entityKey, e)}
                              >
                                <RotateCcw size={11} />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Layer Group: Beacon Number Labels */}
                <div className="tdp-layer-group">
                  <div className="tdp-layer-group-header">
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <ShieldCheck size={12} className="text-cyan" />
                      <span>Beacon Numbers</span>
                    </div>
                    <span className="tdp-layer-group-count">{filteredPoints.length}</span>
                  </div>
                  <div className="tdp-layer-list">
                    {filteredPoints.map(pt => {
                      const entityKey = `beacon_${pt.id}`;
                      const tf = getTransform(entityKey);
                      const isSelected = selectedElementId === entityKey;
                      return (
                        <div
                          key={pt.id}
                          className={`tdp-layer-item ${isSelected ? 'selected' : ''} ${tf.hidden ? 'hidden-entity' : ''}`}
                          onClick={() => setSelectedElementId(entityKey)}
                        >
                          <div className="tdp-layer-item-main">
                            <span className="tdp-layer-item-title">{pt.id}</span>
                            {pt.isControl && <span style={{ fontSize: '8px', color: '#f59e0b', fontWeight: 600 }}>CTRL</span>}
                            {tf.scale !== 1.0 && tf.scale ? (
                              <span style={{ fontSize: '9px', color: '#38bdf8', fontFamily: 'monospace' }}>{tf.scale}x</span>
                            ) : null}
                          </div>
                          <div className="tdp-layer-item-actions">
                            <button
                              className={`tdp-layer-btn ${tf.locked ? 'active' : ''}`}
                              title={tf.locked ? 'Unlock element' : 'Lock element position'}
                              onClick={(e) => toggleLock(entityKey, e)}
                            >
                              {tf.locked ? <Lock size={12} /> : <Unlock size={12} />}
                            </button>
                            <button
                              className={`tdp-layer-btn ${!tf.hidden ? 'active' : ''}`}
                              title={tf.hidden ? 'Show element' : 'Hide element'}
                              onClick={(e) => toggleVisibility(entityKey, e)}
                            >
                              {tf.hidden ? <EyeOff size={12} /> : <Eye size={12} />}
                            </button>
                            {(tf.dx !== 0 || tf.dy !== 0 || tf.scale !== 1.0 || tf.rotation !== 0 || tf.hidden) && (
                              <button
                                className="tdp-layer-btn"
                                title="Reset transform"
                                onClick={(e) => resetTransform(entityKey, e)}
                              >
                                <RotateCcw size={11} />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Layer Group: Boundary Leg Dimensions */}
                <div className="tdp-layer-group">
                  <div className="tdp-layer-group-header">
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <Compass size={12} className="text-amber" />
                      <span>Boundary Dimensions</span>
                    </div>
                    <span className="tdp-layer-group-count">{filteredDimensions.length}</span>
                  </div>
                  <div className="tdp-layer-list">
                    {filteredDimensions.map(dim => {
                      const entityKey = `dim_${dim.key}`;
                      const tf = getTransform(entityKey);
                      const isSelected = selectedElementId === entityKey;
                      return (
                        <div
                          key={dim.key}
                          className={`tdp-layer-item ${isSelected ? 'selected' : ''} ${tf.hidden ? 'hidden-entity' : ''}`}
                          onClick={() => setSelectedElementId(entityKey)}
                        >
                          <div className="tdp-layer-item-main">
                            <span className="tdp-layer-item-title">{dim.bearingStr} {dim.distStr}</span>
                            {tf.rotation ? (
                              <span style={{ fontSize: '9px', color: '#f59e0b', fontFamily: 'monospace' }}>{tf.rotation}°</span>
                            ) : null}
                          </div>
                          <div className="tdp-layer-item-actions">
                            <button
                              className={`tdp-layer-btn ${scheduledLegsSet.has(dim.key) ? 'active' : ''}`}
                              title={scheduledLegsSet.has(dim.key) ? 'Currently routed to Schedule Table (Click to show on drawing)' : 'Currently on drawing (Click to route to Schedule Table)'}
                              onClick={(e) => {
                                e.stopPropagation();
                                const currentOmitted = new Set(layoutArrangement.omittedLegKeys || []);
                                if (currentOmitted.has(dim.key)) {
                                  currentOmitted.delete(dim.key);
                                } else {
                                  currentOmitted.add(dim.key);
                                }
                                setLayoutArrangement({ ...layoutArrangement, omittedLegKeys: Array.from(currentOmitted), preset: 'custom_free' });
                              }}
                              style={{
                                fontSize: '8px',
                                color: scheduledLegsSet.has(dim.key) ? '#38bdf8' : '#94a3b8',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '2px',
                                padding: '2px 4px'
                              }}
                            >
                              <Table size={10} />
                              <span>{scheduledLegsSet.has(dim.key) ? 'Table' : 'Draw'}</span>
                            </button>
                            <button
                              className={`tdp-layer-btn ${tf.locked ? 'active' : ''}`}
                              title={tf.locked ? 'Unlock element' : 'Lock element position'}
                              onClick={(e) => toggleLock(entityKey, e)}
                            >
                              {tf.locked ? <Lock size={12} /> : <Unlock size={12} />}
                            </button>
                            <button
                              className={`tdp-layer-btn ${!tf.hidden ? 'active' : ''}`}
                              title={tf.hidden ? 'Show element' : 'Hide element'}
                              onClick={(e) => toggleVisibility(entityKey, e)}
                            >
                              {tf.hidden ? <EyeOff size={12} /> : <Eye size={12} />}
                            </button>
                            {(tf.dx !== 0 || tf.dy !== 0 || tf.scale !== 1.0 || tf.rotation !== 0 || tf.hidden) && (
                              <button
                                className="tdp-layer-btn"
                                title="Reset transform"
                                onClick={(e) => resetTransform(entityKey, e)}
                              >
                                <RotateCcw size={11} />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Layer Group: Sheet Layout Elements */}
                <div className="tdp-layer-group">
                  <div className="tdp-layer-group-header">
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <Layout size={12} className="text-indigo" />
                      <span>Sheet Cartographic Elements</span>
                    </div>
                    <span className="tdp-layer-group-count">4</span>
                  </div>
                  <div className="tdp-layer-list">
                    {[
                      { key: 'elem_north_arrow', label: 'True North Arrow' },
                      { key: 'elem_scale_bar', label: 'Bar Scale & Ratio' },
                      { key: 'elem_coord_table', label: 'Beacon Coordinate Schedule' },
                      { key: 'elem_seal_box', label: 'Surveyor Seal & Signature' }
                    ].map(elem => {
                      const tf = getTransform(elem.key);
                      const isSelected = selectedElementId === elem.key;
                      return (
                        <div
                          key={elem.key}
                          className={`tdp-layer-item ${isSelected ? 'selected' : ''} ${tf.hidden ? 'hidden-entity' : ''}`}
                          onClick={() => setSelectedElementId(elem.key)}
                        >
                          <div className="tdp-layer-item-main">
                            <span className="tdp-layer-item-title">{elem.label}</span>
                          </div>
                          <div className="tdp-layer-item-actions">
                            <button
                              className={`tdp-layer-btn ${tf.locked ? 'active' : ''}`}
                              title={tf.locked ? 'Unlock element' : 'Lock element'}
                              onClick={(e) => toggleLock(elem.key, e)}
                            >
                              {tf.locked ? <Lock size={12} /> : <Unlock size={12} />}
                            </button>
                            <button
                              className={`tdp-layer-btn ${!tf.hidden ? 'active' : ''}`}
                              title={tf.hidden ? 'Show element' : 'Hide element'}
                              onClick={(e) => toggleVisibility(elem.key, e)}
                            >
                              {tf.hidden ? <EyeOff size={12} /> : <Eye size={12} />}
                            </button>
                            {(tf.hidden || tf.locked) && (
                              <button
                                className="tdp-layer-btn"
                                title="Reset"
                                onClick={(e) => resetTransform(elem.key, e)}
                              >
                                <RotateCcw size={11} />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Reset All Action */}
                {Object.keys(elementTransforms).length > 0 && (
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ marginTop: '8px', width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}
                    onClick={resetAllTransforms}
                  >
                    <RotateCcw size={13} />
                    <span>Reset All Entity Customizations ({Object.keys(elementTransforms).length})</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Right Live Print Preview Stage with Mouse-Linked Zoom & Pan Controls */}
          <div
            className="tdp-preview-stage"
            onWheel={handleStageWheel}
            onMouseDown={handleStageMouseDown}
            onMouseMove={handleStageMouseMove}
            onMouseUp={handleStageMouseUp}
            onMouseLeave={handleStageMouseUp}
            style={{ cursor: isPanningStage ? 'grabbing' : 'default', overflow: 'hidden', userSelect: isPanningStage ? 'none' : 'auto' }}
          >
            {/* Preview Zoom Controls Floating Bar */}
            <div className="preview-zoom-bar">
              <button
                className="icon-btn"
                title="Zoom Out Preview (or Scroll Down)"
                onClick={() => setPreviewZoom(z => Math.max(0.25, parseFloat((z - 0.1).toFixed(2))))}
              >
                <ZoomOut size={13} />
              </button>
              <span className="zoom-text">{(previewZoom * 100).toFixed(0)}%</span>
              <button
                className="icon-btn"
                title="Zoom In Preview (or Scroll Up)"
                onClick={() => setPreviewZoom(z => Math.min(3.0, parseFloat((z + 0.1).toFixed(2))))}
              >
                <ZoomIn size={13} />
              </button>
              <button
                className="btn-secondary-xs"
                title="Fit Page to View & Center"
                onClick={handleResetView}
              >
                <Maximize2 size={12} className="inline-icon" />
                <span>Fit</span>
              </button>

              {/* Opt-In De-Clutter Button */}
              <button
                className="btn-secondary-xs"
                title="Click to resolve overlapping text and beacon labels"
                onClick={() => setEnableCollisionDeconfliction(prev => !prev)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                  color: enableCollisionDeconfliction ? '#38bdf8' : '#94a3b8',
                  background: enableCollisionDeconfliction ? 'rgba(56,189,248,0.12)' : undefined,
                  borderColor: enableCollisionDeconfliction ? 'rgba(56,189,248,0.4)' : undefined
                }}
              >
                <Sparkles size={12} />
                <span>{enableCollisionDeconfliction ? 'De-Cluttered (On)' : 'De-Clutter Plan'}</span>
              </button>

              {/* Reset Custom Transforms Button */}
              {Object.keys(elementTransforms).length > 0 && (
                <button
                  className="btn-secondary-xs"
                  title="Reset custom manual positions, rotations and scales"
                  onClick={resetAllTransforms}
                  style={{ display: 'flex', alignItems: 'center', gap: '4px', color: '#f59e0b', borderColor: 'rgba(245,158,11,0.4)' }}
                >
                  <RotateCcw size={12} />
                  <span>Reset ({Object.keys(elementTransforms).length})</span>
                </button>
              )}
            </div>

            {/* Floating Quick Action Toolbar for Selected Element */}
            {selectedElementId && (
              <div className="tdp-selected-quick-toolbar">
                <span className="tdp-quick-title">
                  {selectedElementId.startsWith('parcel_') ? `Plot: ${targetParcels.find(p => p.id === selectedElementId.replace('parcel_', ''))?.plotNumber || selectedElementId}`
                    : selectedElementId.startsWith('beacon_') ? `Beacon: ${selectedElementId.replace('beacon_', '')}`
                    : selectedElementId.startsWith('dim_') ? 'Dimension'
                    : selectedElementId.replace('elem_', '').replace('_', ' ').toUpperCase()}
                </span>
                <button
                  className="tdp-quick-btn"
                  title="Scale Up (+10%)"
                  onClick={() => {
                    const curr = getTransform(selectedElementId);
                    updateTransform(selectedElementId, { scale: parseFloat(((curr.scale || 1.0) + 0.1).toFixed(2)) });
                  }}
                >
                  <span>A+</span>
                </button>
                <button
                  className="tdp-quick-btn"
                  title="Scale Down (-10%)"
                  onClick={() => {
                    const curr = getTransform(selectedElementId);
                    updateTransform(selectedElementId, { scale: Math.max(0.5, parseFloat(((curr.scale || 1.0) - 0.1).toFixed(2))) });
                  }}
                >
                  <span>A-</span>
                </button>
                <button
                  className="tdp-quick-btn"
                  title="Rotate +15°"
                  onClick={() => {
                    const curr = getTransform(selectedElementId);
                    updateTransform(selectedElementId, { rotation: ((curr.rotation || 0) + 15) % 360 });
                  }}
                >
                  <RotateCw size={11} />
                  <span>+15°</span>
                </button>
                <button
                  className="tdp-quick-btn"
                  title={getTransform(selectedElementId).locked ? 'Unlock element' : 'Lock element position'}
                  onClick={() => toggleLock(selectedElementId)}
                >
                  {getTransform(selectedElementId).locked ? <Lock size={11} /> : <Unlock size={11} />}
                </button>
                <button
                  className="tdp-quick-btn"
                  title="Hide Element"
                  onClick={() => toggleVisibility(selectedElementId)}
                >
                  <EyeOff size={11} />
                  <span>Hide</span>
                </button>
                {selectedElementId.startsWith('parcel_') && (
                  <>
                    <button
                      className="tdp-quick-btn"
                      title="Customize Shading & Style for this Plot"
                      onClick={() => {
                        const parcelId = selectedElementId.replace('parcel_', '');
                        setSelectedShadingPlotId(parcelId);
                        setActiveTab('design');
                      }}
                      style={{ color: '#38bdf8' }}
                    >
                      <Palette size={11} />
                      <span>Style Plot</span>
                    </button>
                    <button
                      className="tdp-quick-btn"
                      title="Hide all labels & dimensions in this plot"
                      onClick={() => {
                        const parcelId = selectedElementId.replace('parcel_', '');
                        handleTogglePlotElements(parcelId, true);
                      }}
                      style={{ color: '#fb7185' }}
                    >
                      <EyeOff size={11} />
                      <span>Hide Plot</span>
                    </button>
                  </>
                )}
                <button
                  className="tdp-quick-btn"
                  title="Reset Element Transform"
                  onClick={() => resetTransform(selectedElementId)}
                >
                  <RotateCcw size={11} />
                </button>
                <button
                  className="tdp-quick-btn danger"
                  title="Deselect"
                  onClick={() => setSelectedElementId(null)}
                >
                  <X size={11} />
                </button>
              </div>
            )}

            <div
              className="tdp-canvas-scaler"
              style={{
                transform: `translate(${panOffset.x}px, ${panOffset.y}px) scale(${previewZoom})`,
                transition: isPanningStage ? 'none' : 'transform 0.08s ease-out',
                transformOrigin: 'center center'
              }}
            >
              <div className={`tdp-sheet-canvas ${pageSize} ${orientation}`}>
                {/* Outer Double Neatline */}
                <div
                  className="tdp-neatline-outer"
                  style={{
                    border: layoutArrangement.showNeatlineFrame === false ? 'none' : undefined,
                    padding: layoutArrangement.showNeatlineFrame === false ? '0' : undefined
                  }}
                >
                  <div
                    className="tdp-neatline-inner"
                    style={{
                      border: layoutArrangement.showNeatlineFrame === false ? 'none' : undefined
                    }}
                  >
                    {/* Plan Header with Dynamic CAD Alignment & Regional Archetype Formatting */}
                    {(() => {
                      const tmpl = layoutArrangement.headerTemplate || (layoutArrangement.preset === 'fct_abuja_rofo' ? 'fct_rofo' : layoutArrangement.preset === 'surcon_standard' ? 'shewing_property' : 'shewing_property');

                      if (tmpl === 'fct_rofo' || layoutArrangement.preset === 'fct_abuja_rofo') {
                        const fct = layoutArrangement.fctConfig || {};
                        const plotNo = targetParcels[0]?.plotNumber || '209';
                        return (
                          <div className="tdp-plan-header" style={{ textAlign: 'center', padding: '8px 12px 6px', borderBottom: 'none' }}>
                            <div style={{ fontSize: '13px', fontWeight: 'bold', letterSpacing: '0.08em', color: '#0f172a', textTransform: 'uppercase', fontFamily: 'serif' }}>
                              FEDERAL CAPITAL TERRITORY
                            </div>
                            <div style={{ fontSize: '9px', fontWeight: 'bold', color: '#0f172a', marginTop: '2px', letterSpacing: '0.04em' }}>
                              RIGHT OF OCCUPANCY NO. {fct.rOfONumber || '________'}
                            </div>
                            <div style={{ fontSize: '8.5px', fontWeight: 'bold', color: '#1e293b', marginTop: '2px' }}>
                              PLAN SHEWING PLOT NO. {plotNo} {fct.districtArea || 'GWAGWALADA'} {fct.cadastralZone || 'CADASTRAL ZONE 04-07'}
                            </div>
                            <div style={{ fontSize: '8.5px', fontWeight: 600, color: '#334155', marginTop: '1px' }}>
                              ALLOTTEE: {(fct.allotteeName || targetParcels[0]?.ownerName || 'CHRIST THE KING CATHOLIC CHURCH').toUpperCase()}
                            </div>
                            <div style={{ width: '100%', borderBottom: '1px solid #0f172a', margin: '4px 0 2px', position: 'relative' }}>
                              <span style={{ position: 'absolute', top: '-7px', left: '50%', transform: 'translateX(-50%)', background: '#ffffff', padding: '0 8px', fontSize: '7.5px', fontWeight: 'bold', color: '#0f172a' }}>
                                {fct.zonalSurveyorTitle || 'ZONAL LAND SURVEYOR GWAGWALADA'}
                              </span>
                            </div>
                          </div>
                        );
                      } else if (tmpl === 'shewing_property' || layoutArrangement.preset === 'surcon_standard') {
                        const client = (layoutArrangement.clientName || targetParcels[0]?.ownerName || project.clientName || '______________________').toUpperCase();
                        const loc1 = (layoutArrangement.locationLocality || project.location || '______________________').toUpperCase();
                        const loc2 = (layoutArrangement.locationLgaState || '').toUpperCase();
                        const origin = layoutArrangement.originDatumName || '';
                        return (
                          <div className="tdp-plan-header" style={{ textAlign: 'center', padding: '6px 10px 4px', borderBottom: 'none' }}>
                            <div style={{ fontSize: '10.5px', fontWeight: 'bold', letterSpacing: '0.06em', color: '#0f172a', textTransform: 'uppercase' }}>
                              PLAN SHEWING PROPERTY SAID TO BELONG TO
                            </div>
                            <div style={{ fontSize: '12px', fontWeight: 900, color: '#0f172a', textDecoration: 'underline', marginTop: '2px', letterSpacing: '0.05em' }}>
                              {client}
                            </div>
                            <div style={{ fontSize: '9px', fontWeight: 'bold', color: '#1e293b', marginTop: '2px' }}>
                              {loc1}
                            </div>
                            <div style={{ fontSize: '9px', fontWeight: 'bold', color: '#1e293b' }}>
                              {loc2}
                            </div>
                            <div style={{ fontSize: '7.5px', color: '#475569', marginTop: '2px', fontStyle: 'italic' }}>
                              {origin}
                            </div>
                          </div>
                        );
                      } else if (tmpl === 'being_plot' || layoutArrangement.preset === 'subdivision_layout') {
                        const plotNo = targetParcels[0]?.plotNumber || '1';
                        return (
                          <div className="tdp-plan-header" style={{ textAlign: 'center', padding: '6px 10px 4px' }}>
                            <div style={{ fontSize: '11px', fontWeight: 'bold', letterSpacing: '0.06em', color: '#0f172a' }}>
                              PLAN OF LAND
                            </div>
                            <div style={{ fontSize: '10px', fontWeight: 'bold', color: '#0ea5e9', marginTop: '1px' }}>
                              BEING PLOT {plotNo} {targetParcels[0]?.ownerName ? `(${targetParcels[0].ownerName.toUpperCase()})` : ''}
                            </div>
                            <div style={{ fontSize: '8.5px', color: '#334155', marginTop: '2px' }}>
                              SITUATED AT: {(layoutArrangement.locationLocality || project.location).toUpperCase()}
                            </div>
                          </div>
                        );
                      } else {
                        return (
                          <div
                            className="tdp-plan-header"
                            style={{
                              textAlign: layoutArrangement.headerAlign === 'left' ? 'left' : layoutArrangement.headerAlign === 'split' ? 'left' : 'center',
                              alignItems: layoutArrangement.headerAlign === 'left' ? 'flex-start' : layoutArrangement.headerAlign === 'split' ? 'flex-start' : 'center'
                            }}
                          >
                            <div className="tdp-plan-title">
                              {layoutArrangement.customTitleText || 'TITLE DEED PLAN'}
                            </div>
                            <div className="tdp-plan-subtitle">
                              {layoutArrangement.customSubtitleText || (isSinglePlot && selectedParcel
                                ? `PLAN SHOWING ${selectedParcel.plotNumber} ${selectedParcel.ownerName ? `(ALLOTTEE: ${selectedParcel.ownerName.toUpperCase()})` : ''}`
                                : `SURVEY PLAN OF ${project.title.toUpperCase()}`)}
                            </div>
                            <div className="tdp-plan-location">
                              {layoutArrangement.customLocationText || `SITUATED AT: ${project.location.toUpperCase()} | DATUM: MINNA GRID`}
                            </div>
                            <div className="tdp-header-right-meta">
                              <div><strong>SHEET:</strong> {activeSheet.sheetNumber}</div>
                              <div><strong>SCALE:</strong> 1:{effectiveScaleRatio}</div>
                              <div><strong>PLAN NO:</strong> {layoutArrangement.customPlanNoText || project.code}</div>
                            </div>
                          </div>
                        );
                      }
                    })()}

                    {/* Main Layout Body (Support for Right Sidebar Column) */}
                    <div style={{ display: 'flex', flex: 1, position: 'relative', overflow: 'hidden' }}>
                      {/* Plan Cadastral Drawing Area with Dynamic SVG Vector Engine */}
                      <div className="tdp-map-frame" style={{ flex: 1, position: 'relative' }}>
                        <svg
                          viewBox={`0 0 ${svgWidth} ${svgHeight}`}
                          className="tdp-vector-svg"
                          onMouseMove={handleSvgMouseMove}
                          onMouseUp={handleSvgMouseUp}
                          onMouseLeave={handleSvgMouseUp}
                        >
                          <defs>
                            {/* Global Pattern Defaults */}
                            <pattern id="svg-diag-hatch" width="8" height="8" patternTransform="rotate(45 0 0)" patternUnits="userSpaceOnUse">
                              <line x1="0" y1="0" x2="0" y2="8" stroke={styleConfig.fillColor} strokeWidth="1.2" opacity={Math.max(0.2, (styleConfig.fillOpacity || 0.04) * 2.5)} />
                            </pattern>
                            <pattern id="svg-cross-hatch" width="8" height="8" patternUnits="userSpaceOnUse">
                              <line x1="0" y1="0" x2="8" y2="0" stroke={styleConfig.fillColor} strokeWidth="1" opacity={Math.max(0.2, (styleConfig.fillOpacity || 0.04) * 2.5)} />
                              <line x1="0" y1="0" x2="0" y2="8" stroke={styleConfig.fillColor} strokeWidth="1" opacity={Math.max(0.2, (styleConfig.fillOpacity || 0.04) * 2.5)} />
                            </pattern>

                            {/* Dynamic Granular Per-Plot Pattern Overrides */}
                            {targetParcels.map(p => {
                              const override = styleConfig.parcelShadingOverrides?.[p.id];
                              if (!override) return null;
                              const pCol = override.fillColor || styleConfig.fillColor;
                              const pOp = override.fillOpacity !== undefined ? override.fillOpacity : styleConfig.fillOpacity;
                              return (
                                <React.Fragment key={`defs-parcel-${p.id}`}>
                                  <pattern id={`svg-diag-hatch-${p.id}`} width="8" height="8" patternTransform="rotate(45 0 0)" patternUnits="userSpaceOnUse">
                                    <line x1="0" y1="0" x2="0" y2="8" stroke={pCol} strokeWidth="1.2" opacity={Math.max(0.2, pOp * 2.5)} />
                                  </pattern>
                                  <pattern id={`svg-cross-hatch-${p.id}`} width="8" height="8" patternUnits="userSpaceOnUse">
                                    <line x1="0" y1="0" x2="8" y2="0" stroke={pCol} strokeWidth="1" opacity={Math.max(0.2, pOp * 2.5)} />
                                    <line x1="0" y1="0" x2="0" y2="8" stroke={pCol} strokeWidth="1" opacity={Math.max(0.2, pOp * 2.5)} />
                                  </pattern>
                                </React.Fragment>
                              );
                            })}
                          </defs>

                          {/* 1. Grid Crosses */}
                          {showGridCrosses && (
                            <g className="svg-grid-crosses" stroke="#cbd5e1" strokeWidth="0.8">
                              {Array.from({ length: Math.ceil((gEndE - gStartE) / gridStep) + 1 }).map((_, ei) => {
                                const ge = gStartE + ei * gridStep;
                                return Array.from({ length: Math.ceil((gEndN - gStartN) / gridStep) + 1 }).map((_, ni) => {
                                  const gn = gStartN + ni * gridStep;
                                  const gx = toSvgX(ge);
                                  const gy = toSvgY(gn);
                                  if (gx < 10 || gx > svgWidth - 10 || gy < 10 || gy > svgHeight - 10) return null;
                                  return (
                                    <g key={`${ge}-${gn}`}>
                                      <line x1={gx - 4} y1={gy} x2={gx + 4} y2={gy} />
                                      <line x1={gx} y1={gy - 4} x2={gx} y2={gy + 4} />
                                    </g>
                                  );
                                });
                              })}
                            </g>
                          )}

                          {/* 1.5. Adjoining (Abutting) Parcels Layer */}
                          {adjoiningConfig.showAdjoining && isSinglePlot && (
                            <g className="svg-adjoining-layer">
                              {parcels
                                .filter(p => p.id !== selectedParcel.id && (adjoiningConfig.adjoiningParcelIds.length === 0 || adjoiningConfig.adjoiningParcelIds.includes(p.id)))
                                .map(adj => {
                                  const compAdj = computeParcel(adj, points);
                                  if (!compAdj || compAdj.vertices.length < 3) return null;

                                  if (adjoiningConfig.renderMode === 'dashed_full') {
                                    const adjPoly = compAdj.vertices.map(v => `${toSvgX(v.easting)},${toSvgY(v.northing)}`).join(' ');
                                    const aCentX = compAdj.vertices.reduce((s, v) => s + toSvgX(v.easting), 0) / compAdj.vertices.length;
                                    const aCentY = compAdj.vertices.reduce((s, v) => s + toSvgY(v.northing), 0) / compAdj.vertices.length;

                                    return (
                                      <g key={`adj-full-${adj.id}`}>
                                        <polygon
                                          points={adjPoly}
                                          fill="none"
                                          stroke="#94a3b8"
                                          strokeWidth="1.2"
                                          strokeDasharray="4 3"
                                        />
                                        <text
                                          x={aCentX}
                                          y={aCentY}
                                          textAnchor="middle"
                                          fontSize="8"
                                          fontStyle="italic"
                                          fill="#64748b"
                                          style={{ paintOrder: 'stroke fill', stroke: '#ffffff', strokeWidth: '2.5px' }}
                                        >
                                          {adj.plotNumber}
                                        </text>
                                      </g>
                                    );
                                  } else {
                                    // Stub Extension: find shared boundary segment between focus and adjoining parcel.
                                    // Project in the direction of the adjoining parcel's centroid (correct orientation).
                                    const focusPointIds = new Set(selectedParcel.pointIds);
                                    const sharedPointIds = adj.pointIds.filter(id => focusPointIds.has(id));

                                    if (sharedPointIds.length >= 2) {
                                      const sharedPts = sharedPointIds.map(id => points.find(p => p.id === id)).filter(Boolean) as CoordinatePoint[];
                                      if (sharedPts.length >= 2) {
                                        const p1 = { x: toSvgX(sharedPts[0].easting), y: toSvgY(sharedPts[0].northing) };
                                        const p2 = { x: toSvgX(sharedPts[1].easting), y: toSvgY(sharedPts[1].northing) };

                                        const dx = p2.x - p1.x;
                                        const dy = p2.y - p1.y;
                                        const len = Math.hypot(dx, dy);
                                        if (len > 1) {
                                          let nx = -dy / len;
                                          let ny = dx / len;
                                          const midX = (p1.x + p2.x) / 2;
                                          const midY = (p1.y + p2.y) / 2;

                                          // Orient toward the adjoining parcel centroid, not screen center
                                          const adjCentX = compAdj.vertices.reduce((s, v) => s + toSvgX(v.easting), 0) / compAdj.vertices.length;
                                          const adjCentY = compAdj.vertices.reduce((s, v) => s + toSvgY(v.northing), 0) / compAdj.vertices.length;
                                          if (nx * (adjCentX - midX) + ny * (adjCentY - midY) < 0) {
                                            nx = -nx;
                                            ny = -ny;
                                          }

                                          const stubDepthPx = adjoiningConfig.stubDepthMeters * pixelsPerMeter;
                                          const s1 = { x: p1.x + nx * stubDepthPx, y: p1.y + ny * stubDepthPx };
                                          const s2 = { x: p2.x + nx * stubDepthPx, y: p2.y + ny * stubDepthPx };

                                          // Label at midpoint of the open stub interior
                                          const stubCentX = (midX + (s1.x + s2.x) / 2) / 2;
                                          const stubCentY = (midY + (s1.y + s2.y) / 2) / 2;

                                          return (
                                            <g key={`adj-stub-${adj.id}`}>
                                              {/* Two side ticks only — open stub, no closing cap */}
                                              <line x1={p1.x} y1={p1.y} x2={s1.x} y2={s1.y} stroke="#94a3b8" strokeWidth="1.2" strokeDasharray="4 3" />
                                              <line x1={p2.x} y1={p2.y} x2={s2.x} y2={s2.y} stroke="#94a3b8" strokeWidth="1.2" strokeDasharray="4 3" />
                                              <text
                                                x={stubCentX}
                                                y={stubCentY}
                                                textAnchor="middle"
                                                dominantBaseline="central"
                                                fontSize="7.5"
                                                fontStyle="italic"
                                                fill="#64748b"
                                                style={{ paintOrder: 'stroke fill', stroke: '#ffffff', strokeWidth: '2.5px' }}
                                              >
                                                {adj.plotNumber}
                                              </text>
                                            </g>
                                          );
                                        }
                                      }
                                    }
                                    return null;
                                  }
                                })}

                              {/* Road Corridors — with setbacks, extension stubs, and directional routes */}
                              {adjoiningConfig.showRoadCorridor && (adjoiningConfig.roadCorridorLabel || adjoiningConfig.roadDirectionFrom) && (() => {
                                const compFocus = selectedParcel ? computeParcel(selectedParcel, points) : (parcels[0] ? computeParcel(parcels[0], points) : null);
                                if (!compFocus || compFocus.legs.length === 0) return null;

                                const selectedLegIndices = (adjoiningConfig.roadFrontageLegIndices || [0])
                                  .filter(i => i < compFocus.legs.length);

                                const setbackM = adjoiningConfig.roadSetbackMeters || 0;
                                const widthM = adjoiningConfig.roadCorridorWidth || 12;
                                const extM = adjoiningConfig.roadExtensionMeters ?? 10;
                                const dirFrom = (adjoiningConfig.roadDirectionFrom || '').trim();
                                const dirTo = (adjoiningConfig.roadDirectionTo || '').trim();
                                const isCurved = adjoiningConfig.roadGeometryMode === 'curved';

                                return (
                                  <g key="road-corridors">
                                    {selectedLegIndices.map(legIdx => {
                                      const leg = compFocus.legs[legIdx];
                                      const p1 = { x: toSvgX(leg.fromPoint.easting), y: toSvgY(leg.fromPoint.northing) };
                                      const p2 = { x: toSvgX(leg.toPoint.easting), y: toSvgY(leg.toPoint.northing) };

                                      const dx = p2.x - p1.x;
                                      const dy = p2.y - p1.y;
                                      const len = Math.hypot(dx, dy);
                                      if (len < 1) return null;

                                      const ux = dx / len;
                                      const uy = dy / len;

                                      // Orient outward from focus parcel centroid
                                      const focCentX = compFocus.vertices.reduce((s, v) => s + toSvgX(v.easting), 0) / compFocus.vertices.length;
                                      const focCentY = compFocus.vertices.reduce((s, v) => s + toSvgY(v.northing), 0) / compFocus.vertices.length;
                                      const midX = (p1.x + p2.x) / 2;
                                      const midY = (p1.y + p2.y) / 2;

                                      let nx = -dy / len;
                                      let ny = dx / len;
                                      if (nx * (midX - focCentX) + ny * (midY - focCentY) < 0) {
                                        nx = -nx;
                                        ny = -ny;
                                      }

                                      const setbackPx = setbackM * pixelsPerMeter;
                                      const widthPx = widthM * pixelsPerMeter;
                                      const extPx = extM * pixelsPerMeter;

                                      // 1. Near Road Line (or setback line)
                                      const near1 = { x: p1.x + nx * setbackPx - ux * extPx, y: p1.y + ny * setbackPx - uy * extPx };
                                      const near2 = { x: p2.x + nx * setbackPx + ux * extPx, y: p2.y + ny * setbackPx + uy * extPx };

                                      // 2. Far Road Line
                                      const far1 = { x: p1.x + nx * (setbackPx + widthPx) - ux * extPx, y: p1.y + ny * (setbackPx + widthPx) - uy * extPx };
                                      const far2 = { x: p2.x + nx * (setbackPx + widthPx) + ux * extPx, y: p2.y + ny * (setbackPx + widthPx) + uy * extPx };

                                      // Centerline midpoint for text placement
                                      const centerMidX = (midX + nx * (setbackPx + widthPx / 2));
                                      const centerMidY = (midY + ny * (setbackPx + widthPx / 2));

                                      let angleDeg = Math.atan2(dy, dx) * (180 / Math.PI);
                                      if (angleDeg > 90 || angleDeg < -90) angleDeg += 180;

                                      // Format label string
                                      let routeLabel = (adjoiningConfig.roadCorridorLabel || 'ACCESS ROAD').toUpperCase();
                                      if (dirFrom && dirTo) {
                                        routeLabel = `FROM ${dirFrom.toUpperCase()} ─────────> TO ${dirTo.toUpperCase()}`;
                                      } else if (dirTo) {
                                        routeLabel = `${routeLabel} (TO ${dirTo.toUpperCase()})`;
                                      }

                                      return (
                                        <g key={`road-${legIdx}`}>
                                          {/* Far road boundary line */}
                                          <line x1={far1.x} y1={far1.y} x2={far2.x} y2={far2.y} stroke="#475569" strokeWidth="1.2" strokeDasharray="6 3" />

                                          {/* Near setback line if setback > 0 */}
                                          {setbackM > 0 && (
                                            <line x1={near1.x} y1={near1.y} x2={near2.x} y2={near2.y} stroke="#94a3b8" strokeWidth="0.8" strokeDasharray="3 3" />
                                          )}

                                          {/* Corner Extension Stubs */}
                                          <line x1={p1.x} y1={p1.y} x2={near1.x} y2={near1.y} stroke="#94a3b8" strokeWidth="0.8" strokeDasharray="2 2" />
                                          <line x1={p2.x} y1={p2.y} x2={near2.x} y2={near2.y} stroke="#94a3b8" strokeWidth="0.8" strokeDasharray="2 2" />

                                          {/* Curved ticks if geometry mode is curved */}
                                          {isCurved && [0.25, 0.5, 0.75].map(t => {
                                            const tx = near1.x + (near2.x - near1.x) * t;
                                            const ty = near1.y + (near2.y - near1.y) * t;
                                            return (
                                              <line
                                                key={`tick-${t}`}
                                                x1={tx}
                                                y1={ty}
                                                x2={tx + nx * 4}
                                                y2={ty + ny * 4}
                                                stroke="#64748b"
                                                strokeWidth="0.8"
                                              />
                                            );
                                          })}

                                          {/* Road Corridor Text */}
                                          <g transform={`translate(${centerMidX}, ${centerMidY}) rotate(${angleDeg})`}>
                                            <text
                                              y={0}
                                              textAnchor="middle"
                                              dominantBaseline="central"
                                              fontSize="7.5"
                                              fontWeight="bold"
                                              fill="#334155"
                                              style={{ paintOrder: 'stroke fill', stroke: '#ffffff', strokeWidth: '3px' }}
                                            >
                                              ═ {routeLabel} ═
                                            </text>
                                          </g>
                                        </g>
                                      );
                                    })}
                                  </g>
                                );
                              })()}

                              {/* 1.8 Custom Topographic Feature Annotations (Buildings, Drainage, Utilities, Text) */}
                              {customAnnotations.map(ann => {
                                const ax = toSvgX(ann.easting);
                                const ay = toSvgY(ann.northing);
                                const wPx = (ann.width || 10) * pixelsPerMeter;
                                const hPx = (ann.height || 6) * pixelsPerMeter;
                                const rot = ann.rotation || 0;
                                const isSelected = selectedElementId === ann.id;

                                if (ann.type === 'building') {
                                  return (
                                    <g key={ann.id} transform={`translate(${ax}, ${ay}) rotate(${rot})`} onClick={() => setSelectedElementId(ann.id)} style={{ cursor: 'pointer' }}>
                                      <rect
                                        x={-wPx / 2}
                                        y={-hPx / 2}
                                        width={wPx}
                                        height={hPx}
                                        fill="url(#svg-diag-hatch)"
                                        stroke={isSelected ? '#0284c7' : '#475569'}
                                        strokeWidth={isSelected ? '2' : '1.2'}
                                      />
                                      <text
                                        x={0}
                                        y={0}
                                        textAnchor="middle"
                                        dominantBaseline="central"
                                        fontSize="7"
                                        fontWeight="bold"
                                        fill="#1e293b"
                                        style={{ paintOrder: 'stroke fill', stroke: '#ffffff', strokeWidth: '2.5px' }}
                                      >
                                        {ann.label || 'EXISTING BUILDING'}
                                      </text>
                                    </g>
                                  );
                                } else if (ann.type === 'drainage') {
                                  return (
                                    <g key={ann.id} transform={`translate(${ax}, ${ay}) rotate(${rot})`} onClick={() => setSelectedElementId(ann.id)} style={{ cursor: 'pointer' }}>
                                      <line x1={-wPx / 2} y1={-1.5} x2={wPx / 2} y2={-1.5} stroke="#0284c7" strokeWidth="1.2" />
                                      <line x1={-wPx / 2} y1={1.5} x2={wPx / 2} y2={1.5} stroke="#0284c7" strokeWidth="1.2" />
                                      <text
                                        x={0}
                                        y={-5}
                                        textAnchor="middle"
                                        fontSize="6.5"
                                        fontWeight="bold"
                                        fill="#0284c7"
                                        style={{ paintOrder: 'stroke fill', stroke: '#ffffff', strokeWidth: '2px' }}
                                      >
                                        {ann.label || 'DRAINAGE'}
                                      </text>
                                    </g>
                                  );
                                } else if (ann.type === 'utility') {
                                  return (
                                    <g key={ann.id} transform={`translate(${ax}, ${ay}) rotate(${rot})`} onClick={() => setSelectedElementId(ann.id)} style={{ cursor: 'pointer' }}>
                                      <rect x={-wPx / 2} y={-hPx / 2} width={wPx} height={hPx} fill="url(#svg-cross-hatch)" stroke="#d97706" strokeWidth="1.2" />
                                      <text
                                        x={0}
                                        y={hPx / 2 + 7}
                                        textAnchor="middle"
                                        fontSize="6.5"
                                        fontWeight="bold"
                                        fill="#d97706"
                                        style={{ paintOrder: 'stroke fill', stroke: '#ffffff', strokeWidth: '2px' }}
                                      >
                                        {ann.label || 'IBEDC TRANSFORMER'}
                                      </text>
                                    </g>
                                  );
                                } else {
                                  return (
                                    <g key={ann.id} transform={`translate(${ax}, ${ay}) rotate(${rot})`} onClick={() => setSelectedElementId(ann.id)} style={{ cursor: 'pointer' }}>
                                      <text
                                        x={0}
                                        y={0}
                                        textAnchor="middle"
                                        dominantBaseline="central"
                                        fontSize="7.5"
                                        fontWeight="bold"
                                        fill="#334155"
                                        style={{ paintOrder: 'stroke fill', stroke: '#ffffff', strokeWidth: '2.5px' }}
                                      >
                                        {ann.label}
                                      </text>
                                    </g>
                                  );
                                }
                              })}
                            </g>
                          )}

                          {/* 2. Parcel Vector Polygons & Granular Shading */}
                          {targetParcels.map(parcel => {
                            const comp = computeParcel(parcel, points);
                            if (!comp || comp.vertices.length < 3) return null;

                            const override = styleConfig.parcelShadingOverrides?.[parcel.id];
                            const pCol = override?.fillColor || styleConfig.fillColor;
                            const pOp = override?.fillOpacity !== undefined ? override.fillOpacity : styleConfig.fillOpacity;
                            const pHatch = override?.hatchPattern || styleConfig.hatchPattern;
                            const pBoundCol = override?.boundaryColor || styleConfig.boundaryColor;
                            const pBoundWidth = (override?.boundaryLineWidth || styleConfig.boundaryLineWidth || 0.6) * 2.8;
                            const pBoundStyle = override?.boundaryLineStyle || styleConfig.boundaryLineStyle || 'solid';

                            const strokeDash = pBoundStyle === 'dashed' ? '6 4' : pBoundStyle === 'dashdot' ? '6 3 2 3' : undefined;
                            const fillStyle = pOp > 0
                              ? (pHatch === 'diagonal' ? `url(#${override ? `svg-diag-hatch-${parcel.id}` : 'svg-diag-hatch'})`
                                : pHatch === 'cross' ? `url(#${override ? `svg-cross-hatch-${parcel.id}` : 'svg-cross-hatch'})`
                                : pCol)
                              : 'none';
                            const fillOpacityVal = pHatch === 'diagonal' || pHatch === 'cross' ? 1.0 : pOp;

                            const polyPoints = comp.vertices
                              .map(v => `${toSvgX(v.easting)},${toSvgY(v.northing)}`)
                              .join(' ');

                            return (
                              <g key={parcel.id} className="svg-parcel-polygon-group">
                                {/* Shaded Polygon Fill & Stroke */}
                                <polygon
                                  points={polyPoints}
                                  fill={fillStyle}
                                  fillOpacity={fillOpacityVal}
                                  stroke={pBoundCol}
                                  strokeWidth={pBoundWidth}
                                  strokeDasharray={strokeDash}
                                  strokeLinejoin="round"
                                />
                              </g>
                            );
                          })}

                          {/* 3. De-Conflicted Parcel Centroid Badges (Interactive Drag & Transform) */}
                          {resolvedLayout.parcelBadges.map(badge => {
                            const entityKey = `parcel_${badge.parcelId}`;
                            const tf = getTransform(entityKey);
                            if (tf.hidden) return null;
                            const isSelected = selectedElementId === entityKey;
                            const scale = tf.scale || 1.0;
                            const rot = tf.rotation || 0;

                            return (
                              <g
                                key={badge.id}
                                className={`svg-parcel-badge-group ${isSelected ? 'selected' : ''}`}
                                style={{ cursor: tf.locked ? 'default' : 'move' }}
                                transform={`translate(${badge.x}, ${badge.y}) rotate(${rot}) scale(${scale}) translate(${-badge.x}, ${-badge.y})`}
                                onMouseDown={(e) => handleElementMouseDown(entityKey, e)}
                              >
                                {/* Dynamic Leader line when displaced */}
                                {badge.hasLeaderLine && (
                                  <line
                                    x1={badge.anchorX}
                                    y1={badge.anchorY}
                                    x2={badge.x}
                                    y2={badge.y}
                                    stroke="#64748b"
                                    strokeWidth="1.2"
                                    strokeDasharray="3 2"
                                  />
                                )}

                                {/* Selection Bounding Box & Handles */}
                                {isSelected && (
                                  <g className="element-selection-gizmo">
                                    <rect
                                      x={badge.x - 42}
                                      y={badge.y - 20}
                                      width={84}
                                      height={40}
                                      fill="rgba(56,189,248,0.08)"
                                      stroke="#38bdf8"
                                      strokeWidth="1.2"
                                      strokeDasharray="3 2"
                                      rx="4"
                                    />
                                    {/* Scale Handle */}
                                    <rect
                                      x={badge.x + 38}
                                      y={badge.y + 16}
                                      width="8"
                                      height="8"
                                      fill="#38bdf8"
                                      stroke="#ffffff"
                                      strokeWidth="1"
                                      cursor="nwse-resize"
                                      onMouseDown={(e) => handleScaleHandleMouseDown(entityKey, e)}
                                    />
                                    {/* Rotate Handle */}
                                    <line x1={badge.x} y1={badge.y - 20} x2={badge.x} y2={badge.y - 30} stroke="#38bdf8" strokeWidth="1" />
                                    <circle
                                      cx={badge.x}
                                      cy={badge.y - 30}
                                      r="4.5"
                                      fill="#38bdf8"
                                      stroke="#ffffff"
                                      strokeWidth="1"
                                      cursor="crosshair"
                                      onMouseDown={(e) => handleRotateHandleMouseDown(entityKey, e)}
                                    />
                                  </g>
                                )}

                                <text
                                  x={badge.x}
                                  y={badge.y - (isSinglePlot ? 5 : 2)}
                                  textAnchor="middle"
                                  fontWeight="bold"
                                  fontSize={isSinglePlot ? `${styleConfig.titleFontSize * 1.2}` : `${styleConfig.titleFontSize * 0.9}`}
                                  fill="#0f172a"
                                  style={{ paintOrder: 'stroke fill', stroke: '#ffffff', strokeWidth: '3.5px', strokeLinecap: 'round', strokeLinejoin: 'round' }}
                                >
                                  {badge.plotNumber}
                                </text>
                                {badge.ownerName && isSinglePlot && (
                                  <text
                                    x={badge.x}
                                    y={badge.y + 7}
                                    textAnchor="middle"
                                    fontSize={`${styleConfig.titleFontSize * 0.8}`}
                                    fill="#475569"
                                    style={{ paintOrder: 'stroke fill', stroke: '#ffffff', strokeWidth: '2.5px', strokeLinecap: 'round', strokeLinejoin: 'round' }}
                                  >
                                    {badge.ownerName}
                                  </text>
                                )}
                                {badge.areaLines && badge.areaLines.length > 1 ? (
                                  <>
                                    <text
                                      x={badge.x}
                                      y={badge.y + (isSinglePlot ? 16 : 8)}
                                      textAnchor="middle"
                                      fontWeight="bold"
                                      fontSize={isSinglePlot ? `${styleConfig.areaFontSize * 1.05}` : `${styleConfig.areaFontSize * 0.85}`}
                                      fill={styleConfig.boundaryColor}
                                      fontFamily="monospace"
                                      style={{ paintOrder: 'stroke fill', stroke: '#ffffff', strokeWidth: '3px', strokeLinecap: 'round', strokeLinejoin: 'round' }}
                                    >
                                      {badge.areaLines[0]}
                                    </text>
                                    <text
                                      x={badge.x}
                                      y={badge.y + (isSinglePlot ? 27 : 17)}
                                      textAnchor="middle"
                                      fontWeight="bold"
                                      fontSize={isSinglePlot ? `${styleConfig.areaFontSize * 1.05}` : `${styleConfig.areaFontSize * 0.85}`}
                                      fill={styleConfig.boundaryColor}
                                      fontFamily="monospace"
                                      style={{ paintOrder: 'stroke fill', stroke: '#ffffff', strokeWidth: '3px', strokeLinecap: 'round', strokeLinejoin: 'round' }}
                                    >
                                      {badge.areaLines[1]}
                                    </text>
                                  </>
                                ) : (
                                  <text
                                    x={badge.x}
                                    y={badge.y + (isSinglePlot ? 19 : 9)}
                                    textAnchor="middle"
                                    fontWeight="bold"
                                    fontSize={isSinglePlot ? `${styleConfig.areaFontSize * 1.1}` : `${styleConfig.areaFontSize * 0.9}`}
                                    fill={styleConfig.boundaryColor}
                                    fontFamily="monospace"
                                    style={{ paintOrder: 'stroke fill', stroke: '#ffffff', strokeWidth: '3px', strokeLinecap: 'round', strokeLinejoin: 'round' }}
                                  >
                                    {badge.areaLines?.[0] || badge.areaText}
                                  </text>
                                )}
                              </g>
                            );
                          })}

                          {/* 4. Boundary Leg Bearings & Distances (Interactive Drag & Transform with Leader Lines) */}
                          {resolvedLayout.boundaryDimensions.map(dim => {
                            const entityKey = `dim_${dim.key}`;
                            const tf = getTransform(entityKey);
                            if (tf.hidden) return null;

                            // Check if routed to schedule table
                            const isScheduledInTable = scheduledLegsSet.has(dim.key);
                            if (isScheduledInTable && !layoutArrangement.showScheduledDimensionsOnDrawing) return null;

                            const isSelected = selectedElementId === entityKey;
                            const scale = tf.scale || 1.0;
                            const totalRot = dim.angleDeg + (tf.rotation || 0);
                            const isDisplaced = Math.hypot(dim.x - dim.anchorX, dim.y - dim.anchorY) > 12 || Math.hypot(tf.dx, tf.dy) > 4;

                            return (
                              <g key={dim.key} className={`svg-dimension-item ${isSelected ? 'selected' : ''}`}>
                                {/* Dynamic Connecting Leader Line from Segment Midpoint to Displaced Dimension Label */}
                                {isDisplaced && (
                                  <g className="dimension-leader-line-group" style={{ pointerEvents: 'none' }}>
                                    <circle cx={dim.anchorX} cy={dim.anchorY} r="2.2" fill="#64748b" />
                                    <line
                                      x1={dim.anchorX}
                                      y1={dim.anchorY}
                                      x2={dim.x}
                                      y2={dim.y}
                                      stroke="#64748b"
                                      strokeWidth="1.2"
                                      strokeDasharray="3 2"
                                    />
                                  </g>
                                )}

                                <g
                                  transform={`translate(${dim.x}, ${dim.y}) rotate(${totalRot}) scale(${scale})`}
                                  style={{ cursor: tf.locked ? 'default' : 'move' }}
                                  onMouseDown={(e) => handleElementMouseDown(entityKey, e)}
                                >
                                  {isSelected && (
                                    <g className="element-selection-gizmo">
                                      <rect
                                        x={-34}
                                        y={-12}
                                        width={68}
                                        height={28}
                                        fill="rgba(56,189,248,0.08)"
                                        stroke="#38bdf8"
                                        strokeWidth="1.2"
                                        strokeDasharray="3 2"
                                        rx="3"
                                      />
                                      <rect
                                        x={30}
                                        y={12}
                                        width="7"
                                        height="7"
                                        fill="#38bdf8"
                                        stroke="#ffffff"
                                        strokeWidth="1"
                                        cursor="nwse-resize"
                                        onMouseDown={(e) => handleScaleHandleMouseDown(entityKey, e)}
                                      />
                                      <line x1={0} y1={-12} x2={0} y2={-20} stroke="#38bdf8" strokeWidth="1" />
                                      <circle
                                        cx={0}
                                        cy={-20}
                                        r="4"
                                        fill="#38bdf8"
                                        stroke="#ffffff"
                                        strokeWidth="1"
                                        cursor="crosshair"
                                        onMouseDown={(e) => handleRotateHandleMouseDown(entityKey, e)}
                                      />
                                    </g>
                                  )}

                                  {(styleConfig.dimensionPlacementMode || 'split_two_sides') === 'split_two_sides' ? (
                                    <>
                                      <text
                                        x={0}
                                        y={(styleConfig.bearingSide || 'outside') === 'outside' ? -3.5 : 8.5}
                                        textAnchor="middle"
                                        dominantBaseline="auto"
                                        fontSize={`${styleConfig.bearingFontSize * 1.15}`}
                                        fontWeight="bold"
                                        fontFamily="monospace"
                                        fill="#0f172a"
                                        style={{
                                          paintOrder: 'stroke fill',
                                          stroke: '#ffffff',
                                          strokeWidth: '3.5px',
                                          strokeLinecap: 'round',
                                          strokeLinejoin: 'round'
                                        }}
                                      >
                                        {dim.bearingStr}
                                      </text>
                                      <text
                                        x={0}
                                        y={(styleConfig.bearingSide || 'outside') === 'outside' ? 8.5 : -3.5}
                                        textAnchor="middle"
                                        dominantBaseline="auto"
                                        fontSize={`${styleConfig.bearingFontSize * 1.15}`}
                                        fontWeight="bold"
                                        fontFamily="monospace"
                                        fill="#0f172a"
                                        style={{
                                          paintOrder: 'stroke fill',
                                          stroke: '#ffffff',
                                          strokeWidth: '3.5px',
                                          strokeLinecap: 'round',
                                          strokeLinejoin: 'round'
                                        }}
                                      >
                                        {dim.distStr}
                                      </text>
                                    </>
                                  ) : (styleConfig.dimensionPlacementMode || 'split_two_sides') === 'stacked_single_side' ? (
                                    <>
                                      <text
                                        x={0}
                                        y={-10.0}
                                        textAnchor="middle"
                                        dominantBaseline="auto"
                                        fontSize={`${styleConfig.bearingFontSize * 1.15}`}
                                        fontWeight="bold"
                                        fontFamily="monospace"
                                        fill="#0f172a"
                                        style={{
                                          paintOrder: 'stroke fill',
                                          stroke: '#ffffff',
                                          strokeWidth: '3.5px',
                                          strokeLinecap: 'round',
                                          strokeLinejoin: 'round'
                                        }}
                                      >
                                        {dim.bearingStr}
                                      </text>
                                      <text
                                        x={0}
                                        y={-2.0}
                                        textAnchor="middle"
                                        dominantBaseline="auto"
                                        fontSize={`${styleConfig.bearingFontSize * 1.15}`}
                                        fontWeight="bold"
                                        fontFamily="monospace"
                                        fill="#0f172a"
                                        style={{
                                          paintOrder: 'stroke fill',
                                          stroke: '#ffffff',
                                          strokeWidth: '3.5px',
                                          strokeLinecap: 'round',
                                          strokeLinejoin: 'round'
                                        }}
                                      >
                                        {dim.distStr}
                                      </text>
                                    </>
                                  ) : (
                                    <text
                                      x={0}
                                      y={-3.0}
                                      textAnchor="middle"
                                      dominantBaseline="auto"
                                      fontSize={`${styleConfig.bearingFontSize * 1.15}`}
                                      fontWeight="bold"
                                      fontFamily="monospace"
                                      fill="#0f172a"
                                      style={{
                                        paintOrder: 'stroke fill',
                                        stroke: '#ffffff',
                                        strokeWidth: '3.5px',
                                        strokeLinecap: 'round',
                                        strokeLinejoin: 'round'
                                      }}
                                    >
                                      {dim.bearingStr} ({dim.distStr})
                                    </text>
                                  )}
                                </g>
                              </g>
                            );
                          })}

                          {/* 5. Beacon Symbols & De-Conflicted Labels (Interactive Drag & Transform) */}
                          {targetPoints.map(pt => {
                            const bx = toSvgX(pt.easting);
                            const by = toSvgY(pt.northing);
                            const bRad = (styleConfig.beaconSize || 1.4) * 2.2;
                            const entityKey = `beacon_${pt.id}`;
                            const tf = getTransform(entityKey);
                            const lbl = resolvedLayout.beaconLabels.find(l => l.pointId === pt.id);
                            const isSelected = selectedElementId === entityKey;

                            if (tf.hidden) return null;

                            return (
                              <g key={pt.id} className="svg-beacon-group">
                                {pt.isControl ? (
                                  <polygon
                                    points={`${bx},${by - (bRad * 1.5)} ${bx + (bRad * 1.2)},${by + (bRad * 0.9)} ${bx - (bRad * 1.2)},${by + (bRad * 0.9)}`}
                                    fill={styleConfig.controlColor || '#f59e0b'}
                                    stroke="#ffffff"
                                    strokeWidth="1.2"
                                  />
                                ) : (
                                  (() => {
                                    const sym = styleConfig.beaconSymbolStyle || 'circle_cross';
                                    const col = styleConfig.beaconColor || '#dc2626';
                                    const strokeW = Math.max(0.6, (styleConfig.beaconLineWidth || 0.3) * 2.5);

                                    if (sym === 'filled_circle') {
                                      return <circle cx={bx} cy={by} r={bRad} fill={col} stroke="#ffffff" strokeWidth="1" />;
                                    } else if (sym === 'open_circle') {
                                      return <circle cx={bx} cy={by} r={bRad} fill="#ffffff" stroke={col} strokeWidth={strokeW} />;
                                    } else if (sym === 'square') {
                                      return (
                                        <>
                                          <rect x={bx - bRad} y={by - bRad} width={bRad * 2} height={bRad * 2} fill={col} stroke="#ffffff" strokeWidth="1" />
                                          <line x1={bx - bRad} y1={by - bRad} x2={bx + bRad} y2={by + bRad} stroke="#ffffff" strokeWidth={strokeW * 0.7} />
                                          <line x1={bx - bRad} y1={by + bRad} x2={bx + bRad} y2={by - bRad} stroke="#ffffff" strokeWidth={strokeW * 0.7} />
                                        </>
                                      );
                                    } else if (sym === 'triangle') {
                                      return (
                                        <polygon
                                          points={`${bx},${by - (bRad * 1.3)} ${bx + (bRad * 1.3)},${by + (bRad * 0.9)} ${bx - (bRad * 1.3)},${by + (bRad * 0.9)}`}
                                          fill={col}
                                          stroke="#ffffff"
                                          strokeWidth="1"
                                        />
                                      );
                                    } else {
                                      // 'circle_cross' (Standard SURCON Federal Monument)
                                      return (
                                        <>
                                          <circle cx={bx} cy={by} r={bRad} fill={col} stroke="#ffffff" strokeWidth="0.8" />
                                          <line x1={bx - bRad} y1={by} x2={bx + bRad} y2={by} stroke="#ffffff" strokeWidth={strokeW * 0.7} />
                                          <line x1={bx} y1={by - bRad} x2={bx} y2={by + bRad} stroke="#ffffff" strokeWidth={strokeW * 0.7} />
                                        </>
                                      );
                                    }
                                  })()
                                )}

                                {lbl && (
                                  <g
                                    style={{ cursor: tf.locked ? 'default' : 'move' }}
                                    transform={`translate(${lbl.x}, ${lbl.y}) rotate(${tf.rotation || 0}) scale(${tf.scale || 1.0}) translate(${-lbl.x}, ${-lbl.y})`}
                                    onMouseDown={(e) => handleElementMouseDown(entityKey, e)}
                                  >
                                    {lbl.hasLeaderLine && (
                                      <line
                                        x1={lbl.anchorX}
                                        y1={lbl.anchorY}
                                        x2={lbl.x}
                                        y2={lbl.y}
                                        stroke="#64748b"
                                        strokeWidth="1"
                                        strokeDasharray="2 2"
                                      />
                                    )}

                                    {isSelected && (
                                      <g className="element-selection-gizmo">
                                        <rect
                                          x={lbl.x - 18}
                                          y={lbl.y - 14}
                                          width={36}
                                          height={22}
                                          fill="rgba(56,189,248,0.08)"
                                          stroke="#38bdf8"
                                          strokeWidth="1.2"
                                          strokeDasharray="3 2"
                                          rx="3"
                                        />
                                        <rect
                                          x={lbl.x + 14}
                                          y={lbl.y + 4}
                                          width="6"
                                          height="6"
                                          fill="#38bdf8"
                                          stroke="#ffffff"
                                          strokeWidth="0.8"
                                          cursor="nwse-resize"
                                          onMouseDown={(e) => handleScaleHandleMouseDown(entityKey, e)}
                                        />
                                        <line x1={lbl.x} y1={lbl.y - 14} x2={lbl.x} y2={lbl.y - 22} stroke="#38bdf8" strokeWidth="1" />
                                        <circle
                                          cx={lbl.x}
                                          cy={lbl.y - 22}
                                          r="3.5"
                                          fill="#38bdf8"
                                          stroke="#ffffff"
                                          strokeWidth="0.8"
                                          cursor="crosshair"
                                          onMouseDown={(e) => handleRotateHandleMouseDown(entityKey, e)}
                                        />
                                      </g>
                                    )}

                                    <text
                                      x={lbl.x}
                                      y={lbl.y}
                                      textAnchor={lbl.textAnchor}
                                      fontSize={`${styleConfig.beaconFontSize * 1.25}`}
                                      fontWeight="bold"
                                      fill="#0f172a"
                                      style={{
                                        paintOrder: 'stroke fill',
                                        stroke: '#ffffff',
                                        strokeWidth: '3.5px',
                                        strokeLinecap: 'round',
                                        strokeLinejoin: 'round'
                                      }}
                                    >
                                      {pt.id}
                                    </text>
                                  </g>
                                )}
                              </g>
                            );
                          })}

                          {/* FCT Abuja Large Needle North Arrow */}
                          {(layoutArrangement.northArrowMode === 'fct_needle' || layoutArrangement.preset === 'fct_abuja_rofo') && (() => {
                            const naX = svgWidth - 28;
                            const naCenterY = svgHeight * 0.42;
                            const needleH = 110;
                            const tipY = naCenterY - needleH / 2;
                            const baseY = naCenterY + needleH / 2;
                            const label = layoutArrangement.trueNorthStyle === 'TN' ? 'T  N' : layoutArrangement.trueNorthStyle === 'UN' ? 'U  N' : 'N  N';

                            return (
                              <g className="fct-north-needle-group" style={{ pointerEvents: 'none' }}>
                                <polygon points={`${naX},${tipY} ${naX - 8},${baseY - 26} ${naX},${baseY - 26}`} fill="#0f172a" />
                                <polygon points={`${naX},${tipY} ${naX + 8},${baseY - 26} ${naX},${baseY - 26}`} fill="none" stroke="#0f172a" strokeWidth="1.2" />
                                <line x1={naX} y1={baseY - 26} x2={naX} y2={baseY} stroke="#0f172a" strokeWidth="1.2" />
                                <line x1={naX - 10} y1={baseY - 8} x2={naX + 10} y2={baseY - 8} stroke="#0f172a" strokeWidth="1.2" />
                                <text
                                  x={naX}
                                  y={baseY - 12}
                                  textAnchor="middle"
                                  fontSize="9.5"
                                  fontWeight="bold"
                                  fill="#0f172a"
                                >
                                  {label}
                                </text>
                              </g>
                            );
                          })()}

                          {/* Origin Meridian Grid Cross on Starting Beacon (Bi-Directional 4-Way U N / T N) */}
                          {layoutArrangement.preset !== 'fct_abuja_rofo' && layoutArrangement.northArrowMode !== 'fct_needle' && (!layoutArrangement.northArrowMode || layoutArrangement.northArrowMode === 'origin_beacon' || layoutArrangement.northArrowMode === 'both') && (() => {
                            const originPt = (layoutArrangement.originBeaconId ? targetPoints.find(p => p.id === layoutArrangement.originBeaconId) : null) || targetPoints[0] || points[0];
                            if (!originPt) return null;
                            const ox = toSvgX(originPt.easting);
                            const oy = toSvgY(originPt.northing);

                            const lenN_px = (layoutArrangement.trueNorthLengthNorth ?? 45) * 2.94;
                            const lenS_px = (layoutArrangement.trueNorthLengthSouth ?? 18) * 2.94;
                            const lenE_px = (layoutArrangement.trueNorthLengthEast ?? 45) * 2.94;
                            const lenW_px = (layoutArrangement.trueNorthLengthWest ?? 12) * 2.94;
                            const maskInterior = layoutArrangement.trueNorthMaskParcel !== false;

                            const topY = Math.max(20, oy - lenN_px);
                            const bottomY = Math.min(svgHeight - 10, oy + lenS_px);
                            const leftX = Math.max(10, ox - lenW_px);
                            const rightX = Math.min(svgWidth - 10, ox + lenE_px);

                            const symStyle = layoutArrangement.trueNorthStyle || 'UN';
                            const symLabel = symStyle === 'UN' ? 'U  N' : symStyle === 'TN' ? 'T  N' : 'N';

                            const tnColor = layoutArrangement.trueNorthColor || '#0f172a';
                            const tnStrokeWidth = (layoutArrangement.trueNorthStrokeWidth ?? 0.25) * 4.0;
                            const circleRadius = 10;
                            const circleCy = topY + 12;
                            const needleTipY = topY - 10;
                            const needleStartY = circleCy - circleRadius;
                            const stemStopY = circleCy + circleRadius;

                            return (
                              <g className="origin-true-north-group" style={{ pointerEvents: 'none' }}>
                                {/* Vertical Meridian Line (North Stem) */}
                                <line x1={ox} y1={oy} x2={ox} y2={stemStopY} stroke={tnColor} strokeWidth={tnStrokeWidth} />

                                {/* Vertical Meridian Line (South Stem with Masking) */}
                                {maskInterior ? (() => {
                                  const parcelMaxSvgY = Math.max(...targetPoints.map(p => toSvgY(p.northing)));
                                  const jumpStartSvgY = Math.max(oy + 16, parcelMaxSvgY + 18);
                                  const jumpEndSvgY = Math.min(svgHeight - 10, Math.max(jumpStartSvgY + 30, oy + lenS_px));
                                  if (jumpEndSvgY > jumpStartSvgY + 8) {
                                    return <line x1={ox} y1={jumpStartSvgY} x2={ox} y2={jumpEndSvgY} stroke={tnColor} strokeWidth={tnStrokeWidth} />;
                                  }
                                  return null;
                                })() : (
                                  <line x1={ox} y1={oy} x2={ox} y2={bottomY} stroke={tnColor} strokeWidth={tnStrokeWidth} />
                                )}

                                {/* Universal North / True North Symbol */}
                                <circle cx={ox} cy={circleCy} r={circleRadius} fill="#ffffff" stroke={tnColor} strokeWidth={tnStrokeWidth + 0.4} />
                                <line x1={ox} y1={needleStartY} x2={ox} y2={needleTipY} stroke={tnColor} strokeWidth={tnStrokeWidth} />
                                <polygon points={`${ox},${needleTipY} ${ox - 4},${needleTipY + 7} ${ox + 4},${needleTipY + 7}`} fill={tnColor} />
                                <text
                                  x={ox}
                                  y={circleCy + 3.5}
                                  textAnchor="middle"
                                  fontSize="9"
                                  fontWeight="bold"
                                  fill={tnColor}
                                >
                                  {symLabel}
                                </text>

                                {/* Vertical Easting Annotation along North Meridian Stem (Snug Alignment) */}
                                <g transform={`translate(${ox - (((layoutArrangement.trueNorthTextOffset ?? 0.8) + (layoutArrangement.trueNorthStrokeWidth ?? 0.25) / 2) * 2.94)}, ${(oy + stemStopY) / 2}) rotate(-90)`}>
                                  <text
                                    x="0"
                                    y="0"
                                    textAnchor="middle"
                                    fontSize="10"
                                    fontWeight="bold"
                                    fill={tnColor}
                                    style={{
                                      paintOrder: 'stroke fill',
                                      stroke: '#ffffff',
                                      strokeWidth: '3.5px',
                                      strokeLinecap: 'round',
                                      strokeLinejoin: 'round'
                                    }}
                                  >
                                    {`${originPt.easting.toFixed(3)} m E`}
                                  </text>
                                </g>

                                {/* Horizontal Latitude Parallel Line (West Stem) */}
                                <line x1={leftX} y1={oy} x2={ox} y2={oy} stroke={tnColor} strokeWidth={tnStrokeWidth} />

                                {/* Horizontal Latitude Parallel Line (East Stem with Masking) */}
                                {maskInterior ? (() => {
                                  const parcelMaxSvgX = Math.max(...targetPoints.map(p => toSvgX(p.easting)));
                                  const jumpStartSvgX = Math.max(ox + 20, parcelMaxSvgX + 24);
                                  const jumpEndSvgX = Math.min(svgWidth - 10, Math.max(jumpStartSvgX + 60, ox + lenE_px));

                                  if (jumpEndSvgX > jumpStartSvgX + 15) {
                                    return (
                                      <g>
                                        <line x1={jumpStartSvgX} y1={oy} x2={jumpEndSvgX} y2={oy} stroke={tnColor} strokeWidth={tnStrokeWidth} />
                                        <text
                                          x={(jumpStartSvgX + jumpEndSvgX) / 2}
                                          y={oy - 5}
                                          textAnchor="middle"
                                          fontSize="10"
                                          fontWeight="bold"
                                          fill={tnColor}
                                          style={{
                                            paintOrder: 'stroke fill',
                                            stroke: '#ffffff',
                                            strokeWidth: '4px',
                                            strokeLinecap: 'round',
                                            strokeLinejoin: 'round'
                                          }}
                                        >
                                          {`${originPt.northing.toFixed(3)} m N`}
                                        </text>
                                      </g>
                                    );
                                  }
                                  return null;
                                })() : (
                                  <g>
                                    <line x1={ox} y1={oy} x2={rightX} y2={oy} stroke={tnColor} strokeWidth={tnStrokeWidth} />
                                    <text
                                      x={(ox + rightX) / 2}
                                      y={oy - 5}
                                      textAnchor="middle"
                                      fontSize="10"
                                      fontWeight="bold"
                                      fill={tnColor}
                                      style={{
                                        paintOrder: 'stroke fill',
                                        stroke: '#ffffff',
                                        strokeWidth: '4px',
                                        strokeLinecap: 'round',
                                        strokeLinejoin: 'round'
                                      }}
                                    >
                                      {`${originPt.northing.toFixed(3)} m N`}
                                    </text>
                                  </g>
                                )}
                              </g>
                            );
                          })()}
                        </svg>

                        {/* Top-Right Floating Coordinate Table (when layout is compact_split) */}
                        {showCoordinateTable && layoutArrangement.coordTablePosition === 'top_right' && (
                          <div style={{
                            position: 'absolute',
                            top: '8px',
                            right: '8px',
                            background: 'rgba(255, 255, 255, 0.92)',
                            border: '1px solid #cbd5e1',
                            borderRadius: '4px',
                            padding: '4px 6px',
                            fontSize: '7.5px',
                            boxShadow: '0 2px 4px rgba(0,0,0,0.06)'
                          }}>
                            <div style={{ fontWeight: 'bold', color: '#0f172a', marginBottom: '2px' }}>COORDINATE SCHEDULE</div>
                            <table>
                              <tbody>
                                {targetPoints.slice(0, 6).map(pt => (
                                  <tr key={pt.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                                    <td style={{ fontWeight: 600, paddingRight: '4px' }}>{pt.id}</td>
                                    <td style={{ paddingRight: '4px', fontFamily: 'monospace' }}>{pt.easting.toFixed(2)}E</td>
                                    <td style={{ fontFamily: 'monospace' }}>{pt.northing.toFixed(2)}N</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}

                        {/* North Arrow with Dynamic Positioning */}
                        {(layoutArrangement.northArrowMode === 'corner' || layoutArrangement.northArrowMode === 'both') && !getTransform('elem_north_arrow').hidden && (
                          <div
                            className={`tdp-north-arrow ${selectedElementId === 'elem_north_arrow' ? 'selected' : ''}`}
                            onClick={() => setSelectedElementId('elem_north_arrow')}
                            style={{
                              top: layoutArrangement.northArrowPosition === 'bottom_right' ? 'auto' : '10px',
                              bottom: layoutArrangement.northArrowPosition === 'bottom_right' ? '14px' : 'auto',
                              right: layoutArrangement.northArrowPosition === 'top_left' ? 'auto' : '12px',
                              left: layoutArrangement.northArrowPosition === 'top_left' ? '12px' : 'auto',
                              cursor: 'pointer'
                            }}
                          >
                            <div className="arrow-head">N</div>
                            <div className="arrow-stem" />
                            <div className="arrow-label">GRID NORTH</div>
                          </div>
                        )}

                        {/* Dynamic Metric Bar Scale with Dynamic Positioning */}
                        {!getTransform('elem_scale_bar').hidden && (
                          <div
                            className={`tdp-scale-bar-box ${selectedElementId === 'elem_scale_bar' ? 'selected' : ''}`}
                            onClick={() => setSelectedElementId('elem_scale_bar')}
                            style={{
                              left: layoutArrangement.scaleBarPosition === 'bottom_right' ? 'auto' : '12px',
                              right: layoutArrangement.scaleBarPosition === 'bottom_right' ? '12px' : 'auto',
                              top: layoutArrangement.scaleBarPosition === 'top_left' ? '10px' : 'auto',
                              bottom: layoutArrangement.scaleBarPosition === 'top_left' ? 'auto' : '8px',
                              cursor: 'pointer'
                            }}
                          >
                            <div className="scale-bar-graphic" style={{ width: `${Math.min(160, Math.max(40, scaleBarPx))}px` }}>
                              <div className="scale-bar-fill" />
                            </div>
                            <div className="scale-bar-text">
                              <span>0</span>
                              <span>{scaleBarMeters / 2}m</span>
                              <span>{scaleBarMeters} METRES</span>
                            </div>
                            <div className="scale-ratio-text">SCALE 1:{effectiveScaleRatio}</div>
                          </div>
                        )}
                      </div>

                      {/* Right Sidebar Column Mode (when layout is right_sidebar) */}
                      {(layoutArrangement.coordTablePosition === 'right_column' || layoutArrangement.sealBoxPosition === 'right_column') && (
                        <div style={{
                          width: '180px',
                          borderLeft: '1.5px solid #0f172a',
                          padding: '6px',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '8px',
                          background: '#fafafa',
                          fontSize: '8px'
                        }}>
                          {showCoordinateTable && !getTransform('elem_coord_table').hidden && layoutArrangement.coordTablePosition === 'right_column' && (
                            <div
                              className="tdp-coord-schedule-table"
                              style={{ width: '100%', cursor: 'pointer' }}
                              onClick={() => setSelectedElementId('elem_coord_table')}
                            >
                              <div className="schedule-table-title">COORDINATE SCHEDULE</div>
                              <table>
                                <thead>
                                  <tr>
                                    <th>ID</th>
                                    <th>EAST (m)</th>
                                    <th>NORTH (m)</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {targetPoints.map(pt => (
                                    <tr key={pt.id}>
                                      <td>{pt.id}</td>
                                      <td>{pt.easting.toFixed(2)}</td>
                                      <td>{pt.northing.toFixed(2)}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          )}

                          {showSealBox && !getTransform('elem_seal_box').hidden && layoutArrangement.sealBoxPosition === 'right_column' && (
                            <div
                              className="tdp-seal-block"
                              style={{ width: '100%', position: 'relative', cursor: 'pointer' }}
                              onClick={() => setSelectedElementId('elem_seal_box')}
                            >
                              <div className="cert-title">SURVEYOR'S CERTIFICATION</div>
                              <div className="cert-body" style={{ fontSize: '7px', lineHeight: 1.2 }}>
                                Certified surveyed by me or under my direct supervision.
                              </div>
                              <div className="surveyor-name" style={{ marginTop: '4px' }}>
                                {(currentUser?.fullName || project.surveyorName).toUpperCase()}
                              </div>
                              <div style={{ fontSize: '8px', color: '#10b981', fontWeight: 600 }}>
                                {currentUser?.surconNumber || project.surveyorNumber || 'SURCON REG.'}
                              </div>
                              <div className="survey-firm">{(activeOrg?.name || project.surveyFirm).toUpperCase()}</div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Standard Bottom Footer (when not right sidebar) */}
                    {layoutArrangement.coordTablePosition !== 'right_column' && layoutArrangement.sealBoxPosition !== 'right_column' && (
                      <div
                        className="tdp-plan-footer"
                        style={{
                          borderTop: (layoutArrangement.showNeatlineFrame === false || layoutArrangement.footerStyle === 'surcon_3box' || layoutArrangement.preset === 'surcon_standard' || layoutArrangement.headerTemplate === 'shewing_property' || layoutArrangement.footerStyle === 'fct_staff_grid') ? 'none' : undefined,
                          display: (layoutArrangement.footerStyle === 'surcon_3box' || layoutArrangement.preset === 'surcon_standard' || layoutArrangement.headerTemplate === 'shewing_property' || layoutArrangement.footerStyle === 'fct_staff_grid') ? 'block' : undefined,
                          paddingTop: (layoutArrangement.footerStyle === 'surcon_3box' || layoutArrangement.preset === 'surcon_standard' || layoutArrangement.headerTemplate === 'shewing_property') ? 0 : undefined,
                          width: '100%'
                        }}
                      >
                        {/* 1. FCT Abuja Origin Note & Staff Sign-off Grid */}
                        {(layoutArrangement.preset === 'fct_abuja_rofo' || layoutArrangement.footerStyle === 'fct_staff_grid') ? (() => {
                          const fct = layoutArrangement.fctConfig || {};
                          const originPt = targetPoints[0] || points[0] || { id: 'PB 6371', easting: 293637.434, northing: 994737.304 };

                          return (
                            <div style={{ display: 'flex', width: '100%', justifyContent: 'space-between', padding: '6px 10px', fontSize: '8px', color: '#0f172a' }}>
                              {/* Left Staff Sign-off Grid */}
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                                <div style={{ fontWeight: 'bold' }}>NOTE:</div>
                                <div>FULL BEACON NUMBER = {fct.fullBeaconNumber || `FCT ${originPt.id}`}</div>
                                <div>COORDINATE OF {originPt.id}</div>
                                <div style={{ fontFamily: 'monospace' }}>N = {originPt.northing.toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 })}</div>
                                <div style={{ fontFamily: 'monospace' }}>E = {originPt.easting.toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 })}</div>
                                <div>{fct.coordinateSystemText || 'COORDINATE SYSTEM UTM 32N'}</div>
                                <div style={{ fontWeight: 'bold', marginTop: '3px' }}>SURVEYED BY: {(project.surveyFirm || '').toUpperCase()}</div>
                                <div>DRAWN BY: {fct.drawnBy || '___________________'}</div>
                                <div>CHECKED BY: {fct.checkedBy || '_________________'}</div>
                                <div>PASSED BY: {fct.passedBy || '__________________'}</div>
                                <div>DATE: {fct.dateSurveyed || project.date || '27TH OF JUNE, 2002'}</div>
                              </div>

                              {/* Right Multi-Row Short Leg Table & Cadastral Map Box */}
                              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', justifyContent: 'space-between', minWidth: '220px' }}>
                                <div style={{ textAlign: 'left', border: '1px solid #cbd5e1', padding: '4px 8px', borderRadius: '3px', background: '#ffffff', width: '100%' }}>
                                  <div style={{ fontWeight: 'bold', fontSize: '7.5px', borderBottom: '1px solid #e2e8f0', paddingBottom: '2px', marginBottom: '3px' }}>
                                    BEACON No. &nbsp;&nbsp;&nbsp;&nbsp; DISTANCE &nbsp;&nbsp;&nbsp;&nbsp; BEARING
                                  </div>
                                  <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                                    {scheduledLegs.slice(0, 5).map((sLeg, sIdx) => (
                                      <div key={sLeg.key || sIdx} style={{ fontSize: '7px', fontFamily: 'monospace', color: '#1e293b' }}>
                                        FROM {sLeg.fromPointId} TO {sLeg.toPointId} = {sLeg.distance.toFixed(2)}m AT {sLeg.bearingFormatted}
                                      </div>
                                    ))}
                                  </div>
                                </div>
                                <div style={{ marginTop: '6px', textAlign: 'center', width: '100%' }}>
                                  <div style={{ fontWeight: 'bold', fontSize: '8.5px', marginBottom: '3px' }}>
                                    {fct.cadastralMapScaleText || `CADASTRAL MAP 1: ${effectiveScaleRatio}`}
                                  </div>
                                  <div style={{ border: '1.5px solid #0f172a', padding: '4px 12px', fontWeight: 'bold', fontSize: '9px', letterSpacing: '0.06em' }}>
                                    {(fct.layoutName || project.title || '').toUpperCase()}
                                  </div>
                                </div>
                              </div>
                            </div>
                          );
                        })() : (layoutArrangement.footerStyle === 'surcon_3box' || layoutArrangement.preset === 'surcon_standard' || layoutArrangement.headerTemplate === 'shewing_property') ? (() => {
                          const planNoFormatted = layoutArrangement.customPlanNoText || project.code || 'OY / 0327 / 2017 / 004';
                          const firmAddr = (layoutArrangement.surveyorFirmAddress || project.surveyFirm || 'OFFICE ADDRESS / CONTACT').toUpperCase();
                          const firmPhone = layoutArrangement.surveyorPhone || 'TEL: 0800-SURVEYOR';
                          const rawSurv = (currentUser?.fullName || project.surveyorName || 'SURVEYOR').toUpperCase();
                          const titlePrefix = (currentUser?.title || '').trim().toUpperCase();
                          const survName = titlePrefix && !rawSurv.startsWith(titlePrefix) ? `${titlePrefix} ${rawSurv}` : rawSurv;
                          const sealStampUrl = currentUser?.digitalSealUrl || activeOrg?.officialSealUrl;

                          return (
                            <div style={{ display: 'grid', gridTemplateColumns: '28% 42% 30%', width: '100%', border: '1.5px solid #0f172a', background: '#ffffff', minHeight: '65px', boxSizing: 'border-box' }}>
                              {/* Box 1: Plan No */}
                              <div style={{ borderRight: '1.5px solid #0f172a', padding: '6px 8px', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 'bold', fontSize: '9px' }}>
                                  <span>PLAN</span>
                                  <span>NO</span>
                                </div>
                                <div style={{ fontWeight: 'bold', fontSize: '10px', color: '#0f172a', letterSpacing: '0.04em' }}>
                                  {planNoFormatted}
                                </div>
                              </div>

                              {/* Box 2: Surveyor / Firm Contact */}
                              <div style={{ borderRight: '1.5px solid #0f172a', padding: '6px 8px', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
                                <div style={{ fontWeight: 'bold', fontSize: '9px', color: '#0f172a' }}>
                                  {survName}
                                </div>
                                <div style={{ fontSize: '7.5px', color: '#334155', lineHeight: 1.2 }}>
                                  {firmAddr}
                                </div>
                                <div style={{ fontSize: '7.5px', color: '#475569' }}>
                                  {firmPhone}
                                </div>
                              </div>

                              {/* Box 3: Seal & Signature */}
                              <div style={{ padding: '4px 6px', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', textAlign: 'center' }}>
                                {currentUser?.signatureUrl ? (
                                  <img src={currentUser.signatureUrl} alt="Signature" style={{ height: '22px', maxWidth: '90px', objectFit: 'contain' }} />
                                ) : sealStampUrl ? (
                                  <img src={sealStampUrl} alt="Official Seal" style={{ height: '24px', maxWidth: '90px', objectFit: 'contain' }} />
                                ) : (
                                  <div style={{ height: '18px' }} />
                                )}
                                <div style={{ fontWeight: 'bold', fontSize: '8.5px', color: '#0f172a', marginTop: '2px' }}>
                                  {survName}
                                </div>
                                <div style={{ fontSize: '7.5px', fontWeight: 600, color: '#475569' }}>
                                  SURVEYOR
                                </div>
                                <div style={{ fontSize: '7px', color: '#64748b' }}>
                                  {project.date || new Date().toISOString().split('T')[0]}
                                </div>
                              </div>
                            </div>
                          );
                        })() : (
                          // Default Coordinate Schedule & Seal Box Layout
                          <>
                            {showCoordinateTable && !getTransform('elem_coord_table').hidden && layoutArrangement.coordTablePosition !== 'hidden' && layoutArrangement.coordTablePosition !== 'top_right' && (
                              <div
                                className="tdp-coord-schedule-table"
                                style={{
                                  order: layoutArrangement.coordTablePosition === 'bottom_right' ? 2 : 1,
                                  cursor: 'pointer'
                                }}
                                onClick={() => setSelectedElementId('elem_coord_table')}
                              >
                                <div className="schedule-table-title">COORDINATE SCHEDULE (MINNA DATUM)</div>
                                <table>
                                  <thead>
                                    <tr>
                                      <th>BEACON ID</th>
                                      <th>EASTING (m)</th>
                                      <th>NORTHING (m)</th>
                                      <th>ORIGIN</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {targetPoints.map(pt => (
                                      <tr key={pt.id}>
                                        <td>{pt.id}</td>
                                        <td>{pt.easting.toFixed(3)}</td>
                                        <td>{pt.northing.toFixed(3)}</td>
                                        <td>{pt.isControl ? 'CONTROL' : 'CONCRETE'}</td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            )}

                            {showSealBox && !getTransform('elem_seal_box').hidden && (
                              <div
                                className="tdp-seal-block"
                                style={{
                                  order: layoutArrangement.sealBoxPosition === 'bottom_left' ? 1 : 2,
                                  width: layoutArrangement.sealBoxPosition === 'bottom_center' ? '98%' : undefined,
                                  cursor: 'pointer'
                                }}
                                onClick={() => setSelectedElementId('elem_seal_box')}
                              >
                                <div className="cert-title">SURVEYOR'S CERTIFICATION</div>
                                <div className="cert-body">
                                  I hereby certify that this plan was surveyed by me or under my direct supervision on the ground in accordance with the Survey Regulations.
                                </div>

                                {currentUser?.signatureUrl && (
                                  <div className="tdp-sig-container" style={{ margin: '4px 0 2px' }}>
                                    <img src={currentUser.signatureUrl} alt="Signature" style={{ height: '24px', maxWidth: '120px', objectFit: 'contain' }} />
                                  </div>
                                )}

                                <div className="surveyor-name">
                                  {currentUser?.title ? `${currentUser.title} ` : 'SURV. '}
                                  {(currentUser?.fullName || project.surveyorName).toUpperCase()}
                                </div>
                                <div style={{ fontSize: '9px', fontWeight: 600, color: '#10b981', margin: '1px 0' }}>
                                  {currentUser?.surconNumber || project.surveyorNumber || 'SURCON REG.'}
                                </div>
                                <div className="survey-firm">{(activeOrg?.name || project.surveyFirm).toUpperCase()}</div>
                                <div className="survey-date">DATE: {project.date}</div>

                                {currentUser?.digitalSealUrl || activeOrg?.officialSealUrl ? (
                                  <div
                                    className="tdp-seal-stamp-container"
                                    style={{
                                      position: 'absolute',
                                      right: '6px',
                                      bottom: '6px',
                                      width: '75px',
                                      height: '52px',
                                      display: 'flex',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                      overflow: 'hidden'
                                    }}
                                  >
                                    <img
                                      src={currentUser?.digitalSealUrl || activeOrg?.officialSealUrl}
                                      alt="Official Seal"
                                      style={{
                                        maxWidth: '100%',
                                        maxHeight: '100%',
                                        objectFit: 'contain',
                                        filter: 'drop-shadow(0 2px 4px rgba(0,0,0,0.12))'
                                      }}
                                    />
                                  </div>
                                ) : (
                                  <div className="surcon-seal-box">
                                    <ShieldCheck size={18} className="text-muted" />
                                    <span>SURCON SEAL</span>
                                  </div>
                                )}
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    );

  if (isViewMode) {
    return (
      <div className="tdp-studio-page-container" style={{ width: '100%', height: '100%', flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, background: '#060a14' }}>
        {studioContent}
      </div>
    );
  }

  return (
    <div className="modal-overlay">
      <div className="modal-content tdp-modal-studio" style={{ maxWidth: '1280px', width: '96vw', height: '90vh' }}>
        {studioContent}
      </div>
    </div>
  );
};
