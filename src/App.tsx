import React, { useState, useEffect, useCallback, useRef } from 'react';
import { CoordinatePoint, Parcel, ProjectMetadata, CadLayers, CadTool, HistorySnapshot, SetoutOverlay, AlignmentOverlay, NigerianGridBelt, TdpProjectConfig, SiteFeature, FeatureKind } from './engine/types';
import { FeaturesPanel } from './components/panels/FeaturesPanel';
import { groupPointsIntoFeatures, convertParcelToFeature, orderIdsAroundCentroid, pointsOnlyUsedBy, remapFeaturePointIds, uniqueFeatureId, featureKindInfo, markAsDetail, beaconPoints, FEATURE_LAYER_DEFAULTS, featureLayerOn, FeatureLayerKey } from './engine/features/siteFeatures';
import { SAMPLE_PROJECT_METADATA, SAMPLE_COORDINATES, SAMPLE_PARCELS } from './engine/sampleData';
import { Header } from './components/layout/Header';
import { Toolbar } from './components/layout/Toolbar';
import { StatusBar } from './components/layout/StatusBar';
import { CadCanvas, CadComparisonOverlay } from './components/cad/CadCanvas';
import { CoordinateTable } from './components/tables/CoordinateTable';
import { ParcelInspector } from './components/panels/ParcelInspector';
import { LayerManager } from './components/panels/LayerManager';
import { FeatureId, hasFeatureAccess } from './engine/subscription/featureGating';
import { UserProfile } from './engine/auth/authTypes';
import { Organization } from './engine/organization/orgTypes';
import { NSurveyBundle, downloadNSurvBundle, parseNSurvBundle } from './engine/storage/nsurvBundle';
import { saveActiveSessionState, loadActiveSessionState, updateProjectInLibrary, getProjectFromLibrary } from './engine/storage/projectDatabase';
import { syncProjectLibrary, getProjectAccessRole, isReadOnlyRole, resolveCloudConflict, CloudConflict, CloudProjectRole } from './engine/storage/cloudSync';
import { listAccessRequests, myAccessRequests, lastEditor, touchProjectOpen, takePendingRequest, requestAccess, ROLE_LABEL } from './engine/sharing/sharingApi';
import { getCurrentUser, logout, updateUserProfile, initAuth, onPasswordRecovery } from './engine/auth/authEngine';
import { getOrganizationsForUser, getActiveOrganization, refreshOrganizations } from './engine/organization/orgEngine';
import { confirmCheckout, loadOfflineLicense } from './engine/subscription/subscriptionEngine';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { DesktopTitleBar } from './components/desktop/DesktopTitleBar';
import { ChevronRight, ChevronLeft, Layers, MapPin, Map as MapIcon, LayoutGrid, Shapes, X as XIcon, Compass, Route, Gauge, Crosshair, Globe2, Sigma, FolderOpen, FileText, Mountain, Spline, Scissors, Upload, Building2, Share2, Eye as EyeIcon, AlertTriangle, GitCompare } from 'lucide-react';
import { useMediaQuery, PHONE_QUERY } from './lib/useMediaQuery';
import { lazyWhenOpen } from './lib/lazyModal';
import type { PaymentNotice } from './components/subscription/SubscriptionStudioModal';

// Studios and dialogs are code-split: each downloads the first time it is opened.
const FieldCalculatorModal = lazyWhenOpen(() => import('./components/fieldcalc/FieldCalculatorModal').then(m => ({ default: m.FieldCalculatorModal })));
const HistoryModal = lazyWhenOpen(() => import('./components/panels/HistoryModal').then(m => ({ default: m.HistoryModal })));
const BeaconRenumberModal = lazyWhenOpen(() => import('./components/panels/BeaconRenumberModal').then(m => ({ default: m.BeaconRenumberModal })));
const TitleDeedPlanModal = lazyWhenOpen(() => import('./components/tdp/TitleDeedPlanModal').then(m => ({ default: m.TitleDeedPlanModal })));
const TraverseStudioModal = lazyWhenOpen(() => import('./components/traverse/TraverseStudioModal').then(m => ({ default: m.TraverseStudioModal })));
const LevelingStudioModal = lazyWhenOpen(() => import('./components/leveling/LevelingStudioModal').then(m => ({ default: m.LevelingStudioModal })));
const TacheometryStudioModal = lazyWhenOpen(() => import('./components/tacheometry/TacheometryStudioModal').then(m => ({ default: m.TacheometryStudioModal })));
const SetoutStudioModal = lazyWhenOpen(() => import('./components/setout/SetoutStudioModal').then(m => ({ default: m.SetoutStudioModal })));
const DatumTransformModal = lazyWhenOpen(() => import('./components/transform/DatumTransformModal').then(m => ({ default: m.DatumTransformModal })));
const EarthViewStudioModal = lazyWhenOpen(() => import('./components/gis/EarthViewStudioModal').then(m => ({ default: m.EarthViewStudioModal })));
const AlignmentStudioModal = lazyWhenOpen(() => import('./components/alignment/AlignmentStudioModal').then(m => ({ default: m.AlignmentStudioModal })));
const VerticalAlignmentModal = lazyWhenOpen(() => import('./components/alignment/VerticalAlignmentModal').then(m => ({ default: m.VerticalAlignmentModal })));
const SubdivisionStudioModal = lazyWhenOpen(() => import('./components/subdivision/SubdivisionStudioModal').then(m => ({ default: m.SubdivisionStudioModal })));
const DxfStudioModal = lazyWhenOpen(() => import('./components/dxf/DxfStudioModal').then(m => ({ default: m.DxfStudioModal })));
const CadStudioModal = lazyWhenOpen(() => import('./components/cad/CadStudioModal').then(m => ({ default: m.CadStudioModal })));
const ResectionStudioModal = lazyWhenOpen(() => import('./components/resection/ResectionStudioModal').then(m => ({ default: m.ResectionStudioModal })));
const CsvImporterModal = lazyWhenOpen(() => import('./components/importer/CsvImporterModal').then(m => ({ default: m.CsvImporterModal })));
const SurvPackMigrationModal = lazyWhenOpen(() => import('./components/importer/SurvPackMigrationModal').then(m => ({ default: m.SurvPackMigrationModal })));
const AuthModal = lazyWhenOpen(() => import('./components/auth/AuthModal').then(m => ({ default: m.AuthModal })));
const UserProfileModal = lazyWhenOpen(() => import('./components/auth/UserProfileModal').then(m => ({ default: m.UserProfileModal })));
const OrganizationStudioModal = lazyWhenOpen(() => import('./components/organization/OrganizationStudioModal').then(m => ({ default: m.OrganizationStudioModal })));
const ProjectLibraryModal = lazyWhenOpen(() => import('./components/library/ProjectLibraryModal').then(m => ({ default: m.ProjectLibraryModal })));
const SubscriptionStudioModal = lazyWhenOpen(() => import('./components/subscription/SubscriptionStudioModal').then(m => ({ default: m.SubscriptionStudioModal })));
const ShareDialog = lazyWhenOpen(() => import('./components/sharing/ShareDialog').then(m => ({ default: m.ShareDialog })));
const RequestAccessDialog = lazyWhenOpen(() => import('./components/sharing/RequestAccessDialog').then(m => ({ default: m.RequestAccessDialog })));
const CompareStudioModal = lazyWhenOpen(() => import('./components/compare/CompareStudioModal').then(m => ({ default: m.CompareStudioModal })));
const UpgradePromptModal = lazyWhenOpen(() => import('./components/subscription/UpgradePromptModal').then(m => ({ default: m.UpgradePromptModal })));

const STORAGE_KEY = 'nsurvey_project_state_v1';
const AUTOSAVE_KEY = 'nsurvey_autosave_enabled';
const HISTORY_LIMIT_KEY = 'nsurvey_history_limit';

const OAuthConsentPage = React.lazy(() => import('./components/auth/OAuthConsentPage'));

/** AI-agent sign-in (Supabase OAuth server sends the user here with ?authorization_id=…). */
export const App: React.FC = () => {
  const authorizationId = new URLSearchParams(window.location.search).get('authorization_id');
  if (authorizationId) {
    return (
      <React.Suspense fallback={null}>
        <OAuthConsentPage authorizationId={authorizationId} />
      </React.Suspense>
    );
  }
  return <WorkspaceApp />;
};

const WorkspaceApp: React.FC = () => {
  // Auto-Save & History Capacity Settings
  const [autoSaveEnabled, setAutoSaveEnabled] = useState<boolean>(() => {
    const saved = localStorage.getItem(AUTOSAVE_KEY);
    return saved !== null ? saved === 'true' : true;
  });

  const [historyLimit, setHistoryLimit] = useState<number>(() => {
    const saved = localStorage.getItem(HISTORY_LIMIT_KEY);
    return saved ? Math.min(256, Math.max(10, parseInt(saved) || 50)) : 50;
  });

  const [lastSavedTime, setLastSavedTime] = useState<string | null>(null);

  // Resizable & Collapsible Sidebars State
  const isPhone = useMediaQuery(PHONE_QUERY);
  const [leftWidth, setLeftWidth] = useState<number>(() => (window.innerWidth <= 1100 ? 280 : 330));
  const [rightWidth, setRightWidth] = useState<number>(() => (window.innerWidth <= 1100 ? 300 : 370));
  const [isLeftVisible, setIsLeftVisible] = useState<boolean>(true);
  const [isRightVisible, setIsRightVisible] = useState<boolean>(() => window.innerWidth > 1100);
  // Phone layout: canvas fills the screen; panels open as a bottom sheet from the tab bar.
  const [mobilePanel, setMobilePanel] = useState<'map' | 'points' | 'plots' | 'features' | 'layers' | 'tools'>('map');
  const [studioNoticeDismissed, setStudioNoticeDismissed] = useState<boolean>(false);

  const isDraggingLeftRef = useRef(false);
  const isDraggingRightRef = useRef(false);

  // Master Project State
  const [project, setProject] = useState<ProjectMetadata>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.project) return parsed.project;
      }
    } catch {
      // fallback
    }
    return SAMPLE_PROJECT_METADATA;
  });

  const [points, setPoints] = useState<CoordinatePoint[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.points && Array.isArray(parsed.points)) return parsed.points;
      }
    } catch {
      // fallback
    }
    return SAMPLE_COORDINATES;
  });

  const [parcels, setParcels] = useState<Parcel[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.parcels && Array.isArray(parsed.parcels)) return parsed.parcels;
      }
    } catch {
      // fallback
    }
    return SAMPLE_PARCELS;
  });

  // Site features (buildings, rocks, trees…). Not plots.
  const [features, setFeatures] = useState<SiteFeature[]>([]);
  const [selectedFeatureId, setSelectedFeatureId] = useState<string | null>(null);
  /** draw_feature tool: what is being drawn and its vertices so far. */
  const [drawingFeature, setDrawingFeature] = useState<{ kind: FeatureKind; name: string; ids: string[] } | null>(null);

  // Project-Scoped Title Deed Plan Studio Configuration State
  const [tdpConfig, setTdpConfig] = useState<TdpProjectConfig | undefined>(undefined);

  // Undo / Redo History Stacks
  const [undoStack, setUndoStack] = useState<HistorySnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<HistorySnapshot[]>([]);

  const stateRef = useRef({ points, parcels, project, features });
  stateRef.current = { points, parcels, project, features };

  // Active Tool & Selection State
  const [activeTool, setActiveTool] = useState<CadTool>('select');
  const [selectedPointId, setSelectedPointId] = useState<string | null>(null);
  const [selectedParcelId, setSelectedParcelId] = useState<string | null>(parcels[0]?.id || null);

  // Real-time Cursor Coordinates
  const [cursorCoord, setCursorCoord] = useState<{ easting: number; northing: number }>({
    easting: points[0]?.easting || 294312.45,
    northing: points[0]?.northing || 992100.125
  });

  // Modal States
  const [isCogoOpen, setIsCogoOpen] = useState<boolean>(false);
  const [isHistoryOpen, setIsHistoryOpen] = useState<boolean>(false);
  const [isRenumberOpen, setIsRenumberOpen] = useState<boolean>(false);
  const [isTraverseOpen, setIsTraverseOpen] = useState<boolean>(false);
  const [isLevelingOpen, setIsLevelingOpen] = useState<boolean>(false);
  const [isTachOpen, setIsTachOpen] = useState<boolean>(false);
  const [isSetoutOpen, setIsSetoutOpen] = useState<boolean>(false);
  const [isDatumTransformOpen, setIsDatumTransformOpen] = useState<boolean>(false);
  const [isEarthViewOpen, setIsEarthViewOpen] = useState<boolean>(false);
  const [isAlignmentOpen, setIsAlignmentOpen] = useState<boolean>(false);
  const [isVerticalOpen, setIsVerticalOpen] = useState<boolean>(false);
  const [isSubdivisionOpen, setIsSubdivisionOpen] = useState<boolean>(false);
  const [isDxfOpen, setIsDxfOpen] = useState<boolean>(false);
  const [isResectionOpen, setIsResectionOpen] = useState<boolean>(false);
  const [isCsvImporterOpen, setIsCsvImporterOpen] = useState<boolean>(false);
  const [isSurvpackOpen, setIsSurvpackOpen] = useState<boolean>(false);
  const [isLibraryOpen, setIsLibraryOpen] = useState<boolean>(false);
  const [isSubscriptionOpen, setIsSubscriptionOpen] = useState<boolean>(false);
  const [activeView, setActiveView] = useState<'workspace' | 'cad_studio' | 'tdp_studio'>('workspace');
  const [upgradePromptFeature, setUpgradePromptFeature] = useState<FeatureId | null>(null);
  const nativeNSurvInputRef = useRef<HTMLInputElement | null>(null);
  const [currentLoadedProjectId, setCurrentLoadedProjectId] = useState<string | null>('proj_sample_001');

  // User Authentication & Profile States
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(() => getCurrentUser());
  const [isAuthOpen, setIsAuthOpen] = useState<boolean>(false);
  const [authInitialTab, setAuthInitialTab] = useState<'login' | 'register' | 'forgot' | 'recovery'>('login');
  const [paymentNotice, setPaymentNotice] = useState<PaymentNotice | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(() => navigator.onLine);

  // Sharing: Share dialog, the open project's role, access requests, sync conflicts.
  const [share, setShare] = useState<{ projectId: string | null; title: string; tab: 'people' | 'links' | 'requests' | 'activity' } | null>(null);
  const [accessRole, setAccessRole] = useState<CloudProjectRole | null>(null);
  const [pendingRequests, setPendingRequests] = useState(0);
  const [conflict, setConflict] = useState<(CloudConflict & { editor?: string }) | null>(null);
  const [appNotice, setAppNotice] = useState<string | null>(null);
  const [accessAsk, setAccessAsk] = useState<{ target: string; knownTitle?: string; role: 'VIEWER' | 'EDITOR' } | null>(null);
  const readOnly = isReadOnlyRole(accessRole);
  const [isCompareOpen, setIsCompareOpen] = useState(false);
  const [comparisonOverlay, setComparisonOverlay] = useState<CadComparisonOverlay | null>(null);

  // Boot: restore the Supabase session, verify any stored offline licence,
  // and finish a Paystack checkout if we are returning from one.
  useEffect(() => {
    onPasswordRecovery(() => {
      setAuthInitialTab('recovery');
      setIsAuthOpen(true);
    });
    const params = new URLSearchParams(window.location.search);
    const paymentRef = params.get('payment_ref') || params.get('reference');
    if (paymentRef) {
      params.delete('payment_ref');
      params.delete('reference');
      params.delete('trxref');
      const qs = params.toString();
      window.history.replaceState(null, '', window.location.pathname + (qs ? `?${qs}` : '') + window.location.hash);
    }
    (async () => {
      await loadOfflineLicense();
      let user: UserProfile | null = null;
      try {
        user = await initAuth();
      } catch (err) {
        console.warn('Could not restore session', err);
      }
      if (paymentRef) {
        setIsSubscriptionOpen(true);
        if (!user) {
          setPaymentNotice({ status: 'ERROR', message: 'Please sign in to finish activating your payment.' });
          return;
        }
        try {
          const r = await confirmCheckout(paymentRef);
          setPaymentNotice(
            r.status === 'SUCCESS'
              ? { status: 'SUCCESS', message: `Payment confirmed — your ${r.user?.subscriptionTier ?? ''} plan is active until ${r.user?.subscriptionExpiresAt ? new Date(r.user.subscriptionExpiresAt).toLocaleDateString('en-GB') : '—'}.` }
              : r.status === 'PENDING'
                ? { status: 'PENDING', message: 'Paystack has not confirmed this payment yet. Your plan will activate automatically once it does — check back in a few minutes.' }
                : { status: 'FAILED', message: 'The payment was not completed. You have not been charged for this attempt.' }
          );
        } catch (err: any) {
          setPaymentNotice({ status: 'ERROR', message: err.message || 'Could not confirm the payment. If you were charged, contact support with your reference: ' + paymentRef });
        }
      }
    })();
    const on = () => setIsOnline(true);
    const off = () => setIsOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  const [isProfileOpen, setIsProfileOpen] = useState<boolean>(false);
  const [isOrgStudioOpen, setIsOrgStudioOpen] = useState<boolean>(false);

  // Feature Access Interceptor Helper
  const checkFeatureOrRun = useCallback((featureId: FeatureId, action: () => void) => {
    if (hasFeatureAccess(currentUser, featureId)) {
      action();
    } else {
      setUpgradePromptFeature(featureId);
    }
  }, [currentUser]);

  // Organization & Workspace State
  const [organizations, setOrganizations] = useState<Organization[]>(() => 
    currentUser ? getOrganizationsForUser(currentUser.id) : []
  );
  const [activeOrg, setActiveOrg] = useState<Organization | null>(() => 
    currentUser ? getActiveOrganization(currentUser) : null
  );

  // Restore Active Session from High-Capacity IndexedDB on mount
  useEffect(() => {
    let isMounted = true;
    loadActiveSessionState().then(session => {
      if (isMounted && session && session.points && session.points.length > 0) {
        setProject(session.project);
        setPoints(session.points);
        setParcels(session.parcels);
        setFeatures(session.features ?? []);
        if (session.tdpConfig) {
          setTdpConfig(session.tdpConfig);
        }
        if (session.currentLoadedProjectId) {
          setCurrentLoadedProjectId(session.currentLoadedProjectId);
        }
      }
    });
    return () => { isMounted = false; };
  }, []);

  const refreshUserData = useCallback((user: UserProfile | null) => {
    if (user) {
      const userOrgs = getOrganizationsForUser(user.id);
      setOrganizations(userOrgs);
      const active = getActiveOrganization(user) || userOrgs[0] || null;
      setActiveOrg(active);
    } else {
      setOrganizations([]);
      setActiveOrg(null);
    }
  }, []);

  useEffect(() => {
    const handleAuthChanged = (e: any) => {
      const user = e.detail as UserProfile | null;
      setCurrentUser(user);
      refreshUserData(user);
      refreshOrganizations(user).catch((err) => console.warn('Could not load organizations', err));
    };

    const handleOrgsChanged = () => {
      const user = getCurrentUser();
      refreshUserData(user);
    };

    window.addEventListener('nsurvey_auth_changed', handleAuthChanged);
    window.addEventListener('nsurvey_orgs_changed', handleOrgsChanged);

    return () => {
      window.removeEventListener('nsurvey_auth_changed', handleAuthChanged);
      window.removeEventListener('nsurvey_orgs_changed', handleOrgsChanged);
    };
  }, [refreshUserData]);

  const handleSelectOrg = async (orgId: string | null) => {
    if (!currentUser) return;
    try {
      const updated = await updateUserProfile({ activeOrganizationId: orgId || null });
      setCurrentUser(updated);
      const selectedOrg = orgId ? getOrganizationsForUser(currentUser.id).find(o => o.id === orgId) || null : null;
      setActiveOrg(selectedOrg);
    } catch (err) {
      console.error('Failed to switch active organization', err);
    }
  };

  const [setoutOverlay, setSetoutOverlay] = useState<SetoutOverlay | null>(null);
  const [alignmentOverlay, setAlignmentOverlay] = useState<AlignmentOverlay | null>(null);

  // Active Layer Toggles (including DTM / Contour settings)
  const [layers, setLayers] = useState<CadLayers>({
    beacons: true,
    beaconLabels: true,
    coordinates: true,
    boundaryLines: true,
    bearings: true,
    distances: true,
    parcelFill: true,
    gridCrosses: true,
    controls: true,
    ...FEATURE_LAYER_DEFAULTS,
    // DTM Contour defaults
    contours: false,
    contourInterval: 2,
    majorContourEvery: 5,
    showContourLabels: true,
    // Road Alignment defaults
    alignments: true,
    chainages: true
  });

  const handleToggleLayer = (layerKey: keyof CadLayers) => {
    setLayers(prev => {
      const val = layerKey in FEATURE_LAYER_DEFAULTS ? featureLayerOn(prev, layerKey as FeatureLayerKey) : prev[layerKey];
      if (typeof val === 'boolean') {
        return { ...prev, [layerKey]: !val };
      }
      return prev;
    });
  };

  const handleUpdateLayerValue = (layerKey: keyof CadLayers, value: any) => {
    setLayers(prev => ({ ...prev, [layerKey]: value }));
  };

  // Mouse Drag Resizer Listeners
  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (isDraggingLeftRef.current) {
        const newW = Math.max(220, Math.min(550, e.clientX));
        setLeftWidth(newW);
      } else if (isDraggingRightRef.current) {
        const newW = Math.max(240, Math.min(600, window.innerWidth - e.clientX));
        setRightWidth(newW);
      }
    };

    const handleMouseUp = () => {
      isDraggingLeftRef.current = false;
      isDraggingRightRef.current = false;
      document.body.style.cursor = 'default';
      document.body.style.userSelect = 'auto';
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, []);

  const handleStartDragLeft = () => {
    isDraggingLeftRef.current = true;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
  };

  const handleStartDragRight = () => {
    isDraggingRightRef.current = true;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
  };

  // Cloud library sync: on sign-in, when the window regains focus (throttled), and when back online.
  useEffect(() => {
    if (!currentUser) return;
    void syncProjectLibrary({ force: true });
    const onFocus = () => { void syncProjectLibrary(); };
    const onOnline = () => { void syncProjectLibrary({ force: true }); };
    window.addEventListener('focus', onFocus);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('online', onOnline);
    };
  }, [currentUser?.id]);

  // ── Sharing ────────────────────────────────────────────────────────────────
  // The open project's role (viewers get a read-only workspace).
  useEffect(() => {
    const refresh = () => setAccessRole(currentUser ? getProjectAccessRole(currentLoadedProjectId) : null);
    refresh();
    window.addEventListener('nsurvey_cloud_roles', refresh);
    return () => window.removeEventListener('nsurvey_cloud_roles', refresh);
  }, [currentLoadedProjectId, currentUser?.id]);

  // Tell the owner when a collaborator opens the project (throttled on the server).
  useEffect(() => {
    if (currentLoadedProjectId && (accessRole === 'EDITOR' || accessRole === 'VIEWER')) void touchProjectOpen(currentLoadedProjectId);
  }, [currentLoadedProjectId, accessRole]);

  // In-app notifications: pending requests (badge) and answers to my own requests.
  const refreshSharingInbox = useCallback(async () => {
    const user = getCurrentUser();
    if (!user) { setPendingRequests(0); return; }
    try { setPendingRequests((await listAccessRequests(null)).length); } catch { setPendingRequests(0); }
    try {
      const seenKey = `nsurvey_seen_access_decisions_${user.id}`;
      const seen = Number(localStorage.getItem(seenKey) || 0);
      const decided = (await myAccessRequests()).filter(r => r.decided_at && Date.parse(r.decided_at) > seen && (r.status === 'APPROVED' || r.status === 'DENIED'));
      if (decided.length) {
        const r = decided[0];
        setAppNotice(r.status === 'APPROVED'
          ? `Your request was approved: “${r.project_title}” is now in your Project Library under Shared with me (${ROLE_LABEL[r.requested_role]}).`
          : 'The owner declined one of your access requests.');
        localStorage.setItem(seenKey, String(Math.max(...decided.map(d => Date.parse(d.decided_at!)))));
      }
    } catch { /* sharing not set up on this server yet */ }
  }, []);
  useEffect(() => {
    if (!currentUser) { setPendingRequests(0); return; }
    void refreshSharingInbox();
    const onSync = (e: Event) => { if ((e as CustomEvent).detail?.state === 'done') void refreshSharingInbox(); };
    window.addEventListener('nsurvey_cloud_sync', onSync);
    return () => window.removeEventListener('nsurvey_cloud_sync', onSync);
  }, [currentUser?.id, refreshSharingInbox]);

  // Someone else saved this project first: ask "Reload / Keep mine as a copy".
  useEffect(() => {
    const onConflict = async (e: Event) => {
      const c = (e as CustomEvent<CloudConflict>).detail;
      const who = await lastEditor(c.projectId);
      setConflict({ ...c, editor: who ? (who.full_name || who.email) : undefined });
    };
    const onResolved = (e: Event) => setConflict(cur => (cur && cur.projectId === (e as CustomEvent).detail?.projectId ? null : cur));
    const onRemoved = (e: Event) => {
      const d = (e as CustomEvent<{ projects: { id: string; title: string }[]; keptCopies: string[] }>).detail;
      const openId = loadedProjectIdRef.current;
      const names = d.projects.map(p => `“${p.title}”`).join(', ');
      if (d.projects.some(p => p.id === openId)) setCurrentLoadedProjectId(null);
      setAppNotice(`Your access to ${names} was removed by the owner, so ${d.projects.length === 1 ? 'it was' : 'they were'} removed from this device.${d.keptCopies.length ? ` Your unsynced changes were kept as ${d.keptCopies.map(t => `“${t}”`).join(', ')}.` : ''}`);
    };
    window.addEventListener('nsurvey_cloud_conflict', onConflict);
    window.addEventListener('nsurvey_cloud_conflict_resolved', onResolved);
    window.addEventListener('nsurvey_cloud_access_removed', onRemoved);
    return () => {
      window.removeEventListener('nsurvey_cloud_conflict', onConflict);
      window.removeEventListener('nsurvey_cloud_conflict_resolved', onResolved);
      window.removeEventListener('nsurvey_cloud_access_removed', onRemoved);
    };
  }, []);

  const handleResolveConflict = async (choice: 'reload' | 'keep_copy') => {
    if (!conflict) return;
    const id = conflict.projectId;
    setConflict(null);
    const { cloud, copy } = await resolveCloudConflict(id, choice);
    if (loadedProjectIdRef.current === id) {
      if (choice === 'keep_copy' && copy) handleLoadBundleRef.current(copy.bundle, copy.id);
      else if (cloud) handleLoadBundleRef.current(cloud.bundle, cloud.id);
    }
    setAppNotice(choice === 'keep_copy' && copy ? `Your version was saved as “${copy.title}”. The shared project now has ${conflict.editor || 'the other'}'s changes.` : 'Reloaded the latest saved version.');
  };

  // Deep links: /app/?project=<id> opens a cloud project (or asks for access), ?signin=1 opens sign-in,
  // and a request started before signing in is sent once the user is back.
  const deepLinkHandled = useRef(false);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('signin') === '1' && !currentUser) { setAuthInitialTab('login'); setIsAuthOpen(true); }
    let sentFor: string | null = null;
    if (currentUser) {
      const pending = takePendingRequest();
      if (pending) {
        sentFor = pending.target;
        requestAccess(pending.target, pending.role, pending.message)
          .then(() => setAppNotice('Access request sent. The owner will see it in their Share dialog.'))
          .catch((err: Error) => setAppNotice(err.message));
      }
    }
    const pid = params.get('project');
    if (!pid || deepLinkHandled.current) return;
    if (!currentUser) { setAccessAsk({ target: pid, role: 'VIEWER' }); return; }
    deepLinkHandled.current = true;
    setAccessAsk(null);
    void (async () => {
      let found = await getProjectFromLibrary(pid);
      if (!found) { await syncProjectLibrary({ force: true }); found = await getProjectFromLibrary(pid); }
      const url = new URL(window.location.href);
      url.searchParams.delete('project');
      url.searchParams.delete('signin');
      window.history.replaceState(null, '', url.pathname + url.search + url.hash);
      if (found) handleLoadBundleRef.current(found.bundle, found.id);
      else if (sentFor !== pid) setAccessAsk({ target: pid, role: 'VIEWER' });
    })();
  }, [currentUser?.id]);

  const openShare = (projectId?: string | null, title?: string, tab: 'people' | 'links' | 'requests' | 'activity' = 'people') => {
    const id = projectId === undefined ? currentLoadedProjectId : projectId;
    setShare({ projectId: id && id !== 'proj_sample_001' ? id : null, title: title || project.title || 'Untitled project', tab });
  };

  // A comparison overlay belongs to the project it was made for.
  useEffect(() => { setComparisonOverlay(null); }, [currentLoadedProjectId]);

  // Viewers can't draw or add beacons.
  useEffect(() => {
    if (readOnly && (activeTool === 'add_beacon' || activeTool === 'draw_parcel' || activeTool === 'draw_feature')) setActiveTool('select');
  }, [readOnly, activeTool]);

  // If the open project was changed elsewhere (another device, a firm member or an AI agent), reload it.
  const loadedProjectIdRef = useRef<string | null>(null);
  loadedProjectIdRef.current = currentLoadedProjectId;
  useEffect(() => {
    const onCloudUpdate = async (e: Event) => {
      const ids = (e as CustomEvent<string[]>).detail || [];
      const openId = loadedProjectIdRef.current;
      if (!openId || !ids.includes(openId)) return;
      const fresh = await getProjectFromLibrary(openId);
      if (fresh) handleLoadBundleRef.current(fresh.bundle, fresh.id);
    };
    window.addEventListener('nsurvey_cloud_projects_updated', onCloudUpdate);
    return () => window.removeEventListener('nsurvey_cloud_projects_updated', onCloudUpdate);
  }, []);

  // High-Capacity Asynchronous IndexedDB Auto-Save Effect (with 400ms debounce)
  useEffect(() => {
    if (autoSaveEnabled) {
      const timer = setTimeout(async () => {
        await saveActiveSessionState({ project, points, parcels, features, tdpConfig, currentLoadedProjectId });
        if (currentLoadedProjectId && !readOnly) {
          await updateProjectInLibrary(currentLoadedProjectId, {
            project,
            points,
            parcels,
            features,
            tdpConfig,
            layers
          });
        }
        localStorage.setItem(AUTOSAVE_KEY, 'true');
        const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        setLastSavedTime(now);
      }, 400);
      return () => clearTimeout(timer);
    } else {
      localStorage.setItem(AUTOSAVE_KEY, 'false');
      setLastSavedTime(null);
    }
  }, [project, points, parcels, features, tdpConfig, layers, currentLoadedProjectId, autoSaveEnabled, readOnly]);

  const handleToggleAutoSave = () => {
    setAutoSaveEnabled(prev => !prev);
  };

  const handleSetHistoryLimit = (limit: number) => {
    const clamped = Math.min(256, Math.max(10, limit));
    setHistoryLimit(clamped);
    localStorage.setItem(HISTORY_LIMIT_KEY, clamped.toString());
    setUndoStack(prev => prev.slice(-clamped));
  };

  // Push state snapshot onto undo stack before mutations
  const recordSnapshot = useCallback((description: string) => {
    const current = stateRef.current;
    const snapshot: HistorySnapshot = {
      points: JSON.parse(JSON.stringify(current.points)),
      parcels: JSON.parse(JSON.stringify(current.parcels)),
      features: JSON.parse(JSON.stringify(current.features)),
      project: JSON.parse(JSON.stringify(current.project)),
      description,
      timestamp: Date.now()
    };
    setUndoStack(prev => [...prev.slice(-(historyLimit - 1)), snapshot]);
    setRedoStack([]);
  }, [historyLimit]);

  // Undo Handler
  const handleUndo = useCallback(() => {
    if (undoStack.length === 0) return;
    const current = stateRef.current;
    const previous = undoStack[undoStack.length - 1];

    const redoSnapshot: HistorySnapshot = {
      points: JSON.parse(JSON.stringify(current.points)),
      parcels: JSON.parse(JSON.stringify(current.parcels)),
      features: JSON.parse(JSON.stringify(current.features)),
      project: JSON.parse(JSON.stringify(current.project)),
      description: 'Current State',
      timestamp: Date.now()
    };
    setRedoStack(prev => [...prev, redoSnapshot]);

    setPoints(previous.points);
    setParcels(previous.parcels);
    setFeatures(previous.features ?? []);
    setProject(previous.project);
    setUndoStack(prev => prev.slice(0, -1));
  }, [undoStack]);

  // Redo Handler
  const handleRedo = useCallback(() => {
    if (redoStack.length === 0) return;
    const current = stateRef.current;
    const next = redoStack[redoStack.length - 1];

    const undoSnapshot: HistorySnapshot = {
      points: JSON.parse(JSON.stringify(current.points)),
      parcels: JSON.parse(JSON.stringify(current.parcels)),
      features: JSON.parse(JSON.stringify(current.features)),
      project: JSON.parse(JSON.stringify(current.project)),
      description: 'Before Redo',
      timestamp: Date.now()
    };
    setUndoStack(prev => [...prev, undoSnapshot]);

    setPoints(next.points);
    setParcels(next.parcels);
    setFeatures(next.features ?? []);
    setProject(next.project);
    setRedoStack(prev => prev.slice(0, -1));
  }, [redoStack]);

  const handleJumpToSnapshot = (index: number, isUndo: boolean) => {
    const current = stateRef.current;
    if (isUndo) {
      const target = undoStack[index];
      if (!target) return;

      const toRedo: HistorySnapshot[] = [
        {
          points: JSON.parse(JSON.stringify(current.points)),
          parcels: JSON.parse(JSON.stringify(current.parcels)),
          features: JSON.parse(JSON.stringify(current.features)),
          project: JSON.parse(JSON.stringify(current.project)),
          description: 'State before jump',
          timestamp: Date.now()
        },
        ...undoStack.slice(index + 1)
      ];

      setRedoStack(prev => [...prev, ...toRedo]);
      setUndoStack(undoStack.slice(0, index));
      setPoints(target.points);
      setParcels(target.parcels);
      setFeatures(target.features ?? []);
      setProject(target.project);
    } else {
      const target = redoStack[index];
      if (!target) return;

      const toUndo: HistorySnapshot[] = [
        {
          points: JSON.parse(JSON.stringify(current.points)),
          parcels: JSON.parse(JSON.stringify(current.parcels)),
          features: JSON.parse(JSON.stringify(current.features)),
          project: JSON.parse(JSON.stringify(current.project)),
          description: 'State before jump',
          timestamp: Date.now()
        },
        ...redoStack.slice(index + 1)
      ];

      setUndoStack(prev => [...prev, ...toUndo]);
      setRedoStack(redoStack.slice(0, index));
      setPoints(target.points);
      setParcels(target.parcels);
      setFeatures(target.features ?? []);
      setProject(target.project);
    }
  };

  const handleClearHistory = () => {
    setUndoStack([]);
    setRedoStack([]);
  };

  // Coordinate Handlers
  const handleAddPoint = (newPt: CoordinatePoint): boolean => {
    if (readOnly) { setAppNotice('This project is view only. Use “Request edit access” to make changes.'); return false; }
    const isDup = points.some(p => p.id.toLowerCase() === newPt.id.trim().toLowerCase());
    if (isDup) {
      alert(`Error: Beacon ID "${newPt.id}" already exists. Duplicate IDs are not allowed.`);
      return false;
    }
    recordSnapshot(`Add Beacon ${newPt.id}`);
    setPoints(prev => [...prev, newPt]);
    setSelectedPointId(newPt.id);
    return true;
  };

  const handleUpdatePoint = (oldId: string, updatedPt: CoordinatePoint): boolean => {
    if (readOnly) { setAppNotice('This project is view only. Use “Request edit access” to make changes.'); return false; }
    if (oldId.toLowerCase() !== updatedPt.id.trim().toLowerCase()) {
      const isDup = points.some(
        p => p.id.toLowerCase() !== oldId.toLowerCase() && p.id.toLowerCase() === updatedPt.id.trim().toLowerCase()
      );
      if (isDup) {
        alert(`Error: Beacon ID "${updatedPt.id}" already exists.`);
        return false;
      }
    }

    recordSnapshot(`Edit Beacon ${oldId}`);
    setPoints(prev => prev.map(p => (p.id.toLowerCase() === oldId.toLowerCase() ? updatedPt : p)));

    if (oldId !== updatedPt.id) {
      setParcels(prev =>
        prev.map(p => ({
          ...p,
          pointIds: p.pointIds.map(pid => (pid === oldId ? updatedPt.id : pid))
        }))
      );
      setFeatures(prev => remapFeaturePointIds(prev, pid => (pid === oldId ? updatedPt.id : pid)));
    }

    if (selectedPointId === oldId) {
      setSelectedPointId(updatedPt.id);
    }

    return true;
  };

  const handleAddPointAtCoord = (easting: number, northing: number) => {
    const existingIds = new Set(points.map(p => p.id.toLowerCase()));
    let counter = points.length + 101;
    let autoId = `PB_${counter}`;
    while (existingIds.has(autoId.toLowerCase())) {
      counter++;
      autoId = `PB_${counter}`;
    }

    const newPt: CoordinatePoint = {
      id: autoId,
      easting: Math.round(easting * 1000) / 1000,
      northing: Math.round(northing * 1000) / 1000,
      code: 'PB'
    };
    handleAddPoint(newPt);
  };

  const handleDeletePoint = (id: string) => {
    if (readOnly) { setAppNotice('This project is view only. Use “Request edit access” to make changes.'); return; }
    const affectedParcels = parcels.filter(p => p.pointIds.includes(id));
    if (affectedParcels.length > 0) {
      const parcelNames = affectedParcels.map(p => `"${p.plotNumber}"`).join(', ');
      const confirmMsg = `Warning: Beacon "${id}" is used in ${affectedParcels.length} parcel(s): ${parcelNames}.\n\nDeleting this beacon will alter or invalidate these parcels. Are you sure you want to proceed?`;
      if (!confirm(confirmMsg)) {
        return;
      }
    } else {
      if (!confirm(`Are you sure you want to delete beacon "${id}"?`)) {
        return;
      }
    }

    recordSnapshot(`Delete Beacon ${id}`);
    setPoints(prev => prev.filter(p => p.id !== id));
    setParcels(prev =>
      prev
        .map(p => ({
          ...p,
          pointIds: p.pointIds.filter(pid => pid !== id)
        }))
        .filter(p => p.pointIds.length >= 3)
    );
    setFeatures(prev => remapFeaturePointIds(prev, pid => (pid === id ? null : pid)).filter(f => f.pointIds.length > 0));
    if (selectedPointId === id) setSelectedPointId(null);
  };

  const handleBatchImport = (importedPoints: CoordinatePoint[]) => {
    if (readOnly) { setAppNotice('This project is view only. Use “Request edit access” to make changes.'); return; }
    recordSnapshot(`Import ${importedPoints.length} Coordinates`);
    const existingMap = new Map<string, CoordinatePoint>(points.map(p => [p.id.toLowerCase(), p]));
    const newPointsList = [...points];

    for (const ip of importedPoints) {
      const lower = ip.id.toLowerCase();
      if (!existingMap.has(lower)) {
        existingMap.set(lower, ip);
        newPointsList.push(ip);
      }
    }
    setPoints(newPointsList);
  };

  const handleApplyRenumber = (renamedMap: Map<string, string>) => {
    recordSnapshot(`Batch Renumber ${points.length} Beacons`);

    const updatedPoints = points.map(p => {
      const newId = renamedMap.get(p.id);
      return newId ? { ...p, id: newId } : p;
    });

    const updatedParcels = parcels.map(parcel => ({
      ...parcel,
      pointIds: parcel.pointIds.map(pid => renamedMap.get(pid) || pid)
    }));

    setPoints(updatedPoints);
    setParcels(updatedParcels);
    setFeatures(prev => remapFeaturePointIds(prev, pid => renamedMap.get(pid) || pid));
    if (selectedPointId) {
      setSelectedPointId(renamedMap.get(selectedPointId) || selectedPointId);
    }
  };

  const handleAddParcel = (newParcel: Parcel): boolean => {
    if (readOnly) { setAppNotice('This project is view only. Use “Request edit access” to make changes.'); return false; }
    const isDup = parcels.some(p => p.plotNumber.toLowerCase() === newParcel.plotNumber.trim().toLowerCase());
    if (isDup) {
      alert(`Error: A parcel with Plot Number "${newParcel.plotNumber}" already exists.`);
      return false;
    }
    recordSnapshot(`Create Parcel ${newParcel.plotNumber}`);
    setParcels(prev => [...prev, newParcel]);
    setSelectedParcelId(newParcel.id);
    return true;
  };

  const handleUpdateParcel = (updatedParcel: Parcel): boolean => {
    if (readOnly) { setAppNotice('This project is view only. Use “Request edit access” to make changes.'); return false; }
    const isDup = parcels.some(
      p => p.id !== updatedParcel.id && p.plotNumber.toLowerCase() === updatedParcel.plotNumber.trim().toLowerCase()
    );
    if (isDup) {
      alert(`Error: A parcel with Plot Number "${updatedParcel.plotNumber}" already exists.`);
      return false;
    }

    recordSnapshot(`Edit Parcel ${updatedParcel.plotNumber}`);
    setParcels(prev => prev.map(p => (p.id === updatedParcel.id ? updatedParcel : p)));
    return true;
  };

  const handleBatchImportParcels = (importedParcels: Parcel[], importedPoints?: CoordinatePoint[], mode: 'update' | 'append' = 'update') => {
    if (readOnly) { setAppNotice('This project is view only. Use “Request edit access” to make changes.'); return; }
    recordSnapshot(`Batch Import ${importedParcels.length} Parcels`);

    // 1. If coordinates were provided, insert any new points
    if (importedPoints && importedPoints.length > 0) {
      const existingMap = new Map<string, CoordinatePoint>(points.map(p => [p.id.toUpperCase(), p]));
      const newPts = [...points];
      for (const ip of importedPoints) {
        const key = ip.id.toUpperCase();
        if (!existingMap.has(key)) {
          existingMap.set(key, ip);
          newPts.push(ip);
        }
      }
      setPoints(newPts);
    }

    // 2. Merge parcels based on selected mode
    const parcelMap = new Map<string, Parcel>(parcels.map(p => [p.plotNumber.toUpperCase(), p]));
    const resultParcels = [...parcels];

    for (const ip of importedParcels) {
      const key = ip.plotNumber.toUpperCase();
      const existing = parcelMap.get(key);

      if (existing && mode === 'update') {
        const idx = resultParcels.findIndex(p => p.id === existing.id);
        if (idx !== -1) {
          resultParcels[idx] = {
            ...existing,
            ...ip,
            id: existing.id
          };
        }
      } else {
        parcelMap.set(key, ip);
        resultParcels.push(ip);
      }
    }

    setParcels(resultParcels);
    if (importedParcels.length > 0) {
      setSelectedParcelId(importedParcels[0].id);
    }
  };

  const handleDeleteParcel = (id: string) => {
    if (readOnly) { setAppNotice('This project is view only. Use “Request edit access” to make changes.'); return; }
    recordSnapshot(`Delete Parcel`);
    setParcels(prev => prev.filter(p => p.id !== id));
    if (selectedParcelId === id) setSelectedParcelId(parcels[0]?.id || null);
  };

  const handleLoadSample = () => {
    recordSnapshot(`Reset to Demo Benchmark`);
    setCurrentLoadedProjectId('proj_sample_001');
    setProject(SAMPLE_PROJECT_METADATA);
    setPoints(SAMPLE_COORDINATES);
    setParcels(SAMPLE_PARCELS);
    setFeatures([]);
    setSelectedPointId(null);
    setSelectedParcelId(SAMPLE_PARCELS[0]?.id || null);
    setSetoutOverlay(null);
    setAlignmentOverlay(null);
  };

  const handleInjectTraverse = (balancedPoints: CoordinatePoint[], tName: string) => {
    recordSnapshot(`Inject Traverse Loop ${tName}`);

    // Merge points avoiding duplicates
    const existingMap = new Map(points.map(p => [p.id.toLowerCase(), p]));
    const newPointsList = [...points];

    for (const bp of balancedPoints) {
      if (!existingMap.has(bp.id.toLowerCase())) {
        existingMap.set(bp.id.toLowerCase(), bp);
        newPointsList.push(bp);
      } else {
        const idx = newPointsList.findIndex(p => p.id.toLowerCase() === bp.id.toLowerCase());
        if (idx !== -1) newPointsList[idx] = bp;
      }
    }
    setPoints(newPointsList);

    // Create connected parcel boundary if >= 3 points
    if (balancedPoints.length >= 3) {
      const newParcel: Parcel = {
        id: `parcel_trav_${Date.now()}`,
        plotNumber: tName,
        pointIds: balancedPoints.map(p => p.id),
        ownerName: 'Traverse Boundary Loop',
        color: '#38bdf8'
      };
      setParcels(prev => [...prev.filter(p => p.plotNumber !== tName), newParcel]);
      setSelectedParcelId(newParcel.id);
    }
  };

  const handleNewProject = () => {
    if (points.length > 0 && !confirm('Are you sure you want to create a New Project? All unsaved work in the current session will be cleared.')) {
      return;
    }
    recordSnapshot('Create New Project');
    setCurrentLoadedProjectId(null);
    setProject({
      title: 'UNTITLED SURVEY PLAN',
      location: 'NIGERIA',
      code: `JOB-${new Date().getFullYear()}-${Math.floor(100 + Math.random() * 900)}`,
      surveyFirm: 'GEOMATICS & SURVEY ASSOCIATES',
      surveyorName: 'SURV. (CHIEF) O. C. EZE',
      surveyorNumber: 'SURCON/REG/2014/4891',
      clientName: 'NEW CLIENT',
      address: 'ABUJA, NIGERIA',
      phone: '+234 803 000 0000',
      date: new Date().toLocaleDateString('en-GB'),
      scale: 1000,
      gridBelt: project.gridBelt || NigerianGridBelt.MID_BELT
    });
    setPoints([]);
    setParcels([]);
    setFeatures([]);
    setSelectedFeatureId(null);
    setTdpConfig(undefined);
    setSelectedPointId(null);
    setSelectedParcelId(null);
    setSetoutOverlay(null);
    setAlignmentOverlay(null);
  };

  const handleToggleMaximizeCanvas = () => {
    if (isLeftVisible || isRightVisible) {
      setIsLeftVisible(false);
      setIsRightVisible(false);
    } else {
      setIsLeftVisible(true);
      setIsRightVisible(true);
    }
  };

  const handleApplyLevelingElevations = (stationElevations: { stationId: string; elevation: number }[]) => {
    recordSnapshot('Apply Leveling Elevations');
    const elevMap = new Map(stationElevations.map(s => [s.stationId.toLowerCase(), s.elevation]));
    let matchCount = 0;

    const updatedPoints = points.map(p => {
      const key = p.id.toLowerCase();
      if (elevMap.has(key)) {
        matchCount++;
        return { ...p, elevation: elevMap.get(key) };
      }
      return p;
    });

    setPoints(updatedPoints);
    alert(`Leveling Synchronization: Updated 3D Elevations (Z) for ${matchCount} matching coordinate beacons in the workspace!`);
  };

  const handleLoadBundle = (bundle: NSurveyBundle, projectId?: string) => {
    recordSnapshot(`Load Project ${bundle.project.title}`);
    setCurrentLoadedProjectId(projectId || null);
    setProject(bundle.project);
    setPoints(bundle.points);
    setParcels(bundle.parcels);
    setFeatures(bundle.features ?? []);
    setSelectedFeatureId(null);
    setDrawingFeature(null);
    if (bundle.layers) {
      setLayers({ ...FEATURE_LAYER_DEFAULTS, ...bundle.layers });
    }
    if (bundle.tdpConfig) {
      setTdpConfig(bundle.tdpConfig);
    } else {
      setTdpConfig(undefined);
    }
    setSelectedPointId(bundle.points[0]?.id || null);
    setSelectedParcelId(bundle.parcels[0]?.id || null);
    setSetoutOverlay(null);
    setAlignmentOverlay(null);
  };

  // ─── Site feature handlers ────────────────────────────────────────────────
  const handleUpdateFeature = (f: SiteFeature) => {
    if (readOnly) { setAppNotice('This project is view only. Use “Request edit access” to make changes.'); return; }
    recordSnapshot(`Edit Feature ${f.name}`);
    setFeatures(prev => prev.map(x => (x.id === f.id ? f : x)));
  };

  const handleDeleteFeature = (id: string, alsoDeletePoints: boolean) => {
    if (readOnly) { setAppNotice('This project is view only. Use “Request edit access” to make changes.'); return; }
    const f = features.find(x => x.id === id);
    if (!f) return;
    recordSnapshot(`Delete Feature ${f.name}`);
    if (alsoDeletePoints) {
      const drop = new Set(pointsOnlyUsedBy([id], features, parcels));
      setPoints(prev => prev.filter(p => !drop.has(p.id)));
    }
    setFeatures(prev => prev.filter(x => x.id !== id));
    if (selectedFeatureId === id) setSelectedFeatureId(null);
  };

  const handleGroupByCode = (code: string, kind: FeatureKind) => {
    if (readOnly) { setAppNotice('This project is view only. Use “Request edit access” to make changes.'); return; }
    const r = groupPointsIntoFeatures(points, { code, kind, existingFeatures: features });
    if (!r.created.length) {
      alert(`No points with code "${code}" and a description were found.`);
      return;
    }
    recordSnapshot(`Group ${code} points into ${r.created.length} features`);
    setPoints(r.points);
    setFeatures(r.features);
    setSelectedFeatureId(r.created[0]?.id ?? null);
    const skipped = r.skippedPointIds.length ? `\n\n${r.skippedPointIds.length} point(s) had code ${code} but no description and were left alone: ${r.skippedPointIds.slice(0, 10).join(', ')}` : '';
    alert(`Created or updated ${r.created.length} ${featureKindInfo(kind).label.toLowerCase()}(s): ${r.created.map(f => `${f.name} (${f.pointIds.length} pts)`).join(', ')}.${skipped}`);
  };

  const handleConvertParcel = (parcelId: string, kind: FeatureKind) => {
    if (readOnly) { setAppNotice('This project is view only. Use “Request edit access” to make changes.'); return; }
    try {
      const r = convertParcelToFeature(parcelId, parcels, points, kind, features);
      recordSnapshot(`Convert plot to ${featureKindInfo(kind).label}`);
      setParcels(r.parcels);
      setPoints(r.points);
      setFeatures(prev => [...prev, r.feature]);
      setSelectedFeatureId(r.feature.id);
      if (selectedParcelId === parcelId) setSelectedParcelId(r.parcels[0]?.id ?? null);
    } catch (err: any) {
      alert(err.message);
    }
  };

  const handleOrderFeatureVertices = (id: string) => {
    if (readOnly) { setAppNotice('This project is view only. Use “Request edit access” to make changes.'); return; }
    const f = features.find(x => x.id === id);
    if (!f) return;
    recordSnapshot(`Order vertices of ${f.name}`);
    setFeatures(prev => prev.map(x => (x.id === id ? { ...x, pointIds: orderIdsAroundCentroid(x.pointIds, points) } : x)));
  };

  const createFeature = (kind: FeatureKind, name: string, ids: string[]) => {
    const known = new Map(points.map(p => [p.id.toLowerCase(), p.id]));
    const resolved = ids.map(id => known.get(id.toLowerCase()));
    const missing = ids.filter((_, i) => !resolved[i]);
    if (missing.length) {
      alert(`These point IDs are not in the project: ${missing.join(', ')}`);
      return;
    }
    const pointIds = resolved as string[];
    const info = featureKindInfo(kind);
    const feature: SiteFeature = {
      id: uniqueFeatureId(name, features),
      kind,
      name,
      geometry: pointIds.length >= 3 ? (info.defaultGeometry === 'polyline' ? 'polyline' : 'polygon') : pointIds.length === 2 ? 'polyline' : 'point',
      pointIds
    };
    // Beacons used by plots stay beacons; only unused points become detail points.
    const plotIds = new Set(parcels.flatMap(p => p.pointIds));
    recordSnapshot(`Create ${info.label} ${name}`);
    setPoints(prev => markAsDetail(prev, pointIds.filter(id => !plotIds.has(id))));
    setFeatures(prev => [...prev, feature]);
    setSelectedFeatureId(feature.id);
  };

  const handleStartDrawFeature = (kind: FeatureKind, name: string) => {
    setDrawingFeature({ kind, name, ids: [] });
    setActiveTool('draw_feature');
    if (isPhone) setMobilePanel('map');
  };

  const handleDrawFeatureClick = (easting: number, northing: number, snappedId: string | null) => {
    if (!drawingFeature) {
      setDrawingFeature({ kind: 'building', name: 'Building', ids: [] });
    }
    let id = snappedId;
    if (!id) {
      const existing = new Set(points.map(p => p.id.toLowerCase()));
      let n = points.filter(p => p.role === 'detail').length + 1;
      while (existing.has(`d${n}`)) n++;
      id = `D${n}`;
      recordSnapshot(`Add detail point ${id}`);
      const pt: CoordinatePoint = { id, easting: Math.round(easting * 1000) / 1000, northing: Math.round(northing * 1000) / 1000, role: 'detail', code: 'DET' };
      setPoints(prev => [...prev, pt]);
    }
    const vid = id;
    setDrawingFeature(prev => {
      const base = prev ?? { kind: 'building' as FeatureKind, name: 'Building', ids: [] };
      if (base.ids[base.ids.length - 1] === vid) return base;
      return { ...base, ids: [...base.ids, vid] };
    });
  };

  const finishDrawFeature = () => {
    if (drawingFeature && drawingFeature.ids.length) createFeature(drawingFeature.kind, drawingFeature.name, drawingFeature.ids);
    setDrawingFeature(null);
    setActiveTool('select');
  };

  // Leaving the draw tool from the toolbar abandons the drawing.
  useEffect(() => {
    if (activeTool !== 'draw_feature' && drawingFeature) setDrawingFeature(null);
    if (activeTool === 'draw_feature' && !drawingFeature) setDrawingFeature({ kind: 'building', name: 'Building', ids: [] });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTool]);

  // Title Deed Plans never show detail points (feature corners) as beacons.
  const planPoints = React.useMemo(() => {
    const used = new Set(parcels.flatMap(p => p.pointIds));
    return points.filter(p => p.role !== 'detail' || used.has(p.id));
  }, [points, parcels]);

  const handleLoadBundleRef = useRef(handleLoadBundle);
  handleLoadBundleRef.current = handleLoadBundle;

  // Shared workspace elements (used by both desktop and phone layouts)
  const canvasEl = (
    <CadCanvas
      points={points}
      parcels={parcels}
      layers={layers}
      activeTool={activeTool}
      selectedPointId={selectedPointId}
      selectedParcelId={selectedParcelId}
      onSelectPoint={setSelectedPointId}
      onSelectParcel={setSelectedParcelId}
      onAddPointAtCoord={handleAddPointAtCoord}
      onCursorMove={(e, n) => setCursorCoord({ easting: e, northing: n })}
      setoutOverlay={setoutOverlay}
      alignmentOverlay={alignmentOverlay}
      features={features}
      selectedFeatureId={selectedFeatureId}
      onSelectFeature={(id) => { setSelectedFeatureId(id); if (id && isPhone) setMobilePanel('features'); }}
      drawFeatureIds={drawingFeature?.ids}
      comparison={comparisonOverlay}
      onDrawFeatureClick={handleDrawFeatureClick}
    />
  );
  const drawFeatureBar = activeTool === 'draw_feature' && drawingFeature ? (
    <div className="draw-feature-bar" role="status">
      <Building2 size={14} className="text-amber" />
      <span>Drawing {featureKindInfo(drawingFeature.kind).label.toLowerCase()} “{drawingFeature.name}”: {drawingFeature.ids.length} point{drawingFeature.ids.length === 1 ? '' : 's'}</span>
      <button className="btn-secondary-sm" disabled={!drawingFeature.ids.length} onClick={() => setDrawingFeature(d => (d ? { ...d, ids: d.ids.slice(0, -1) } : d))}>Undo point</button>
      <button className="btn-primary-sm" disabled={!drawingFeature.ids.length} onClick={finishDrawFeature}>Finish</button>
      <button className="btn-secondary-sm" onClick={() => { setDrawingFeature(null); setActiveTool('select'); }}>Cancel</button>
    </div>
  ) : null;
  const featuresPanelEl = (
    <FeaturesPanel
      features={features}
      points={points}
      parcels={parcels}
      selectedFeatureId={selectedFeatureId}
      onSelectFeature={setSelectedFeatureId}
      onUpdateFeature={handleUpdateFeature}
      onDeleteFeature={handleDeleteFeature}
      onGroupByCode={handleGroupByCode}
      onConvertParcel={handleConvertParcel}
      onOrderVertices={handleOrderFeatureVertices}
      onStartDraw={handleStartDrawFeature}
      onCreateFromIds={createFeature}
      selectedPointId={selectedPointId}
      readOnly={readOnly}
    />
  );
  const coordinateTableEl = (
    <CoordinateTable
      points={points}
      selectedPointId={selectedPointId}
      onSelectPoint={setSelectedPointId}
      onAddPoint={handleAddPoint}
      onUpdatePoint={handleUpdatePoint}
      onDeletePoint={handleDeletePoint}
      onBatchImport={handleBatchImport}
      features={features}
      readOnly={readOnly}
    />
  );
  const parcelInspectorEl = (
    <ParcelInspector
      parcels={parcels}
      points={points}
      project={project}
      selectedParcelId={selectedParcelId}
      onSelectParcel={setSelectedParcelId}
      onAddParcel={handleAddParcel}
      onUpdateParcel={handleUpdateParcel}
      onDeleteParcel={handleDeleteParcel}
      onBatchImportParcels={handleBatchImportParcels}
      features={features}
    />
  );
  const layerManagerEl = (
    <LayerManager
      layers={layers}
      onToggleLayer={handleToggleLayer}
      onUpdateLayerValue={handleUpdateLayerValue}
    />
  );
  const mobilePanelTitle =
    mobilePanel === 'points' ? `Points (${points.length})`
    : mobilePanel === 'plots' ? `Plots (${parcels.length})`
    : mobilePanel === 'features' ? `Features (${features.length})`
    : mobilePanel === 'layers' ? 'Layers'
    : mobilePanel === 'tools' ? 'Tools & Studios'
    : '';
  const mobileTools: { label: string; icon: React.ReactNode; run: () => void }[] = [
    { label: 'Field Calculator', icon: <Sigma size={22} />, run: () => setIsCogoOpen(true) },
    { label: 'Traverse', icon: <Compass size={22} />, run: () => checkFeatureOrRun('TRAVERSE_BALANCING', () => setIsTraverseOpen(true)) },
    { label: 'Leveling', icon: <Gauge size={22} />, run: () => checkFeatureOrRun('LEVELING_STUDIO', () => setIsLevelingOpen(true)) },
    { label: 'Setting Out', icon: <Crosshair size={22} />, run: () => checkFeatureOrRun('SETOUT_STAKING', () => setIsSetoutOpen(true)) },
    { label: 'Tacheometry', icon: <Mountain size={22} />, run: () => checkFeatureOrRun('TACHEOMETRY_DTM', () => setIsTachOpen(true)) },
    { label: 'Resection', icon: <Crosshair size={22} />, run: () => checkFeatureOrRun('RESECTION_STUDIO', () => setIsResectionOpen(true)) },
    { label: 'Datum Transform', icon: <Globe2 size={22} />, run: () => checkFeatureOrRun('DATUM_TRANSFORM', () => setIsDatumTransformOpen(true)) },
    { label: 'Earth View', icon: <MapIcon size={22} />, run: () => checkFeatureOrRun('EARTH_VIEW_STUDIO', () => setIsEarthViewOpen(true)) },
    { label: 'Road Alignment', icon: <Route size={22} />, run: () => checkFeatureOrRun('ALIGNMENT_STUDIO', () => setIsAlignmentOpen(true)) },
    { label: 'Vertical Curves', icon: <Spline size={22} />, run: () => checkFeatureOrRun('VERTICAL_ALIGNMENT', () => setIsVerticalOpen(true)) },
    { label: 'Subdivision', icon: <Scissors size={22} />, run: () => checkFeatureOrRun('SUBDIVISION_STUDIO', () => setIsSubdivisionOpen(true)) },
    { label: 'Compare', icon: <GitCompare size={22} />, run: () => setIsCompareOpen(true) },
    { label: 'Import CSV', icon: <Upload size={22} />, run: () => setIsCsvImporterOpen(true) },
    { label: 'Project Library', icon: <FolderOpen size={22} />, run: () => setIsLibraryOpen(true) },
    { label: pendingRequests ? `Share (${pendingRequests})` : 'Share', icon: <Share2 size={22} />, run: () => openShare(undefined, undefined, pendingRequests ? 'requests' : 'people') },
    { label: 'Title Deed Plan', icon: <FileText size={22} />, run: () => checkFeatureOrRun('TDP_PRINT_STUDIO', () => setActiveView('tdp_studio')) }
  ];

  return (
    <ErrorBoundary fallbackTitle="SealedPlan Workspace Recovery">
      <div className="app-container">
        {/* Hidden File Input for Native .nsurv Imports */}
        <input
          type="file"
          ref={nativeNSurvInputRef}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            const reader = new FileReader();
            reader.onload = (ev) => {
              try {
                const bundle = parseNSurvBundle(ev.target?.result as string);
                handleLoadBundle(bundle);
              } catch (err: any) {
                alert(err.message);
              }
            };
            reader.readAsText(file);
            e.target.value = '';
          }}
          accept=".nsurv,application/json"
          style={{ display: 'none' }}
        />

        {/* 0. Desktop Window Frame TitleBar (Auto-activates in Desktop Mode) */}
        <DesktopTitleBar project={project} />

        {/* 1. Header with Native Desktop CAD MenuBar */}
        <Header
          project={project}
          points={points}
          parcels={parcels}
          features={features}
          autoSaveEnabled={autoSaveEnabled}
          lastSavedTime={lastSavedTime}
          onToggleAutoSave={handleToggleAutoSave}
          onUpdateProject={(newProj) => {
            recordSnapshot('Update Project Metadata');
            setProject(newProj);
          }}
          onNewProject={handleNewProject}
          onOpenProjectLibrary={() => setIsLibraryOpen(true)}
          onExportNSurv={() => downloadNSurvBundle(project, points, parcels, {
            scope: {
              ownerUserId: currentUser?.id,
              organizationId: activeOrg?.id,
              organizationName: activeOrg?.name
            },
            layers,
            tdpConfig,
            features
          })}
          onImportNSurv={() => nativeNSurvInputRef.current?.click()}
          onLoadSample={handleLoadSample}
          onOpenCogo={() => setIsCogoOpen(true)}
          onOpenRenumber={() => setIsRenumberOpen(true)}
          onOpenTdp={() => checkFeatureOrRun('TDP_PRINT_STUDIO', () => setActiveView(v => v === 'tdp_studio' ? 'workspace' : 'tdp_studio'))}
          onOpenTraverse={() => checkFeatureOrRun('TRAVERSE_BALANCING', () => setIsTraverseOpen(true))}
          onOpenLeveling={() => checkFeatureOrRun('LEVELING_STUDIO', () => setIsLevelingOpen(true))}
          onOpenTacheometry={() => checkFeatureOrRun('TACHEOMETRY_DTM', () => setIsTachOpen(true))}
          onOpenSetout={() => checkFeatureOrRun('SETOUT_STAKING', () => setIsSetoutOpen(true))}
          onOpenDatumTransform={() => checkFeatureOrRun('DATUM_TRANSFORM', () => setIsDatumTransformOpen(true))}
          onOpenEarthView={() => checkFeatureOrRun('EARTH_VIEW_STUDIO', () => setIsEarthViewOpen(true))}
          onOpenAlignment={() => checkFeatureOrRun('ALIGNMENT_STUDIO', () => setIsAlignmentOpen(true))}
          onOpenVerticalAlignment={() => checkFeatureOrRun('VERTICAL_ALIGNMENT', () => setIsVerticalOpen(true))}
          onOpenSubdivision={() => checkFeatureOrRun('SUBDIVISION_STUDIO', () => setIsSubdivisionOpen(true))}
          onOpenDxf={() => checkFeatureOrRun('DXF_STUDIO', () => setActiveView('cad_studio'))}
          onOpenCadStudio={() => checkFeatureOrRun('DXF_STUDIO', () => setActiveView(v => v === 'cad_studio' ? 'workspace' : 'cad_studio'))}
          onOpenResection={() => checkFeatureOrRun('RESECTION_STUDIO', () => setIsResectionOpen(true))}
          onOpenCsvImporter={() => setIsCsvImporterOpen(true)}
          onOpenSurvpackImporter={() => checkFeatureOrRun('LEGACY_BATCH_IMPORT', () => setIsSurvpackOpen(true))}
          onUndo={handleUndo}
          onRedo={handleRedo}
          canUndo={undoStack.length > 0}
          canRedo={redoStack.length > 0}
          onOpenHistory={() => setIsHistoryOpen(true)}
          currentUser={currentUser}
          organizations={organizations}
          activeOrg={activeOrg}
          onSelectOrg={handleSelectOrg}
          onOpenOrgStudio={() => setIsOrgStudioOpen(true)}
          onOpenAuth={() => { setAuthInitialTab('login'); setIsAuthOpen(true); }}
          onOpenProfile={() => setIsProfileOpen(true)}
          onOpenSubscription={() => setIsSubscriptionOpen(true)}
          onRequestUpgrade={(fId) => setUpgradePromptFeature(fId)}
          onLogout={() => { void logout(); }}
          activeView={activeView}
          isLeftVisible={isLeftVisible}
          isRightVisible={isRightVisible}
          onToggleLeft={() => setIsLeftVisible(v => !v)}
          onToggleRight={() => setIsRightVisible(v => !v)}
          onToggleMaximize={handleToggleMaximizeCanvas}
          onOpenCompare={() => setIsCompareOpen(true)}
          onOpenShare={() => openShare(undefined, undefined, pendingRequests ? 'requests' : 'people')}
          pendingRequests={pendingRequests}
        />

      {readOnly && (
        <div className="readonly-banner" role="status">
          <EyeIcon size={14} />
          <span>View only · {ROLE_LABEL[accessRole!]}. Changes you make here are not saved.</span>
          <button className="btn-secondary-sm" onClick={() => currentLoadedProjectId && setAccessAsk({ target: currentLoadedProjectId, knownTitle: project.title, role: 'EDITOR' })}>Request edit access</button>
        </div>
      )}
      {conflict && (
        <div className="conflict-banner" role="alert">
          <AlertTriangle size={14} />
          <span className="grow">
            {conflict.projectId === currentLoadedProjectId ? 'This project' : `“${conflict.title}”`} was updated by {conflict.editor || 'someone else'} at {new Date(conflict.cloudAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}. Your latest changes have not been saved to the cloud.
          </span>
          <button className="btn-primary-sm" onClick={() => void handleResolveConflict('reload')}>Reload</button>
          <button className="btn-secondary-sm" onClick={() => void handleResolveConflict('keep_copy')}>Keep mine as a copy</button>
        </div>
      )}
      {comparisonOverlay && activeView === 'workspace' && (
        <div className="compare-overlay-bar" role="status">
          <GitCompare size={14} />
          <span>Comparing with “{comparisonOverlay.label}”: B dashed red, shift vectors ×{comparisonOverlay.exaggeration} (green within tolerance, red outside).</span>
          <button className="btn-secondary-sm" onClick={() => setIsCompareOpen(true)}>Open Compare Studio</button>
          <button className="icon-btn" aria-label="Hide comparison" onClick={() => setComparisonOverlay(null)}><XIcon size={14} /></button>
        </div>
      )}
      {appNotice && (
        <div className="app-notice" role="status">
          <span>{appNotice}</span>
          <button className="icon-btn" aria-label="Dismiss" onClick={() => setAppNotice(null)}><XIcon size={14} /></button>
        </div>
      )}

      {isPhone && activeView !== 'workspace' && !studioNoticeDismissed && (
        <div className="phone-studio-notice" role="status">
          <span style={{ flex: 1 }}>
            {activeView === 'tdp_studio' ? 'The Title Deed Plan studio' : 'The CAD studio'} is built for precise drafting — it works best on a tablet or laptop.
          </span>
          <button className="icon-btn" aria-label="Dismiss" onClick={() => setStudioNoticeDismissed(true)}>
            <XIcon size={16} />
          </button>
        </div>
      )}

      {/* 2. Main Workstation Body: Survey Workspace OR AutoCAD DWG/DXF Studio Full View OR TDP Studio Full View */}
      {activeView === 'cad_studio' ? (
        <CadStudioModal
          isOpen={true}
          isViewMode={true}
          onClose={() => setActiveView('workspace')}
          project={project}
          workspacePoints={points}
          workspaceParcels={parcels}
          alignmentOverlay={alignmentOverlay}
          setoutOverlay={setoutOverlay}
          onSyncToWorkspace={(syncedPoints, syncedParcels) => {
            recordSnapshot('Sync from CAD Studio to Workspace');
            setPoints(syncedPoints);
            setParcels(syncedParcels);
          }}
        />
      ) : activeView === 'tdp_studio' ? (
        <TitleDeedPlanModal
          isOpen={true}
          isViewMode={true}
          onClose={() => setActiveView('workspace')}
          project={project}
          points={planPoints}
          parcels={parcels}
          features={features}
          featurePoints={points}
          currentUser={currentUser}
          activeOrg={activeOrg}
          initialSelectedParcelId={selectedParcelId || undefined}
          initialTdpConfig={tdpConfig}
          onSaveTdpConfig={setTdpConfig}
        />
      ) : (
        <>
          {/* 2. CAD Tool Palette Toolbar with Panel Toggles & Studio Launchers */}
          <Toolbar
            activeTool={activeTool}
            onSelectTool={setActiveTool}
            onOpenCogo={() => setIsCogoOpen(true)}
            onOpenEarthView={() => checkFeatureOrRun('EARTH_VIEW_STUDIO', () => setIsEarthViewOpen(true))}
            onOpenCompare={() => setIsCompareOpen(true)}
            onOpenTraverse={() => checkFeatureOrRun('TRAVERSE_BALANCING', () => setIsTraverseOpen(true))}
            onOpenCadStudio={() => checkFeatureOrRun('DXF_STUDIO', () => setActiveView(v => v === 'cad_studio' ? 'workspace' : 'cad_studio'))}
            onOpenTdp={() => checkFeatureOrRun('TDP_PRINT_STUDIO', () => setActiveView(v => v === 'tdp_studio' ? 'workspace' : 'tdp_studio'))}
            activeView={activeView}
            onOpenHistory={() => setIsHistoryOpen(true)}
            canUndo={undoStack.length > 0}
            canRedo={redoStack.length > 0}
            onUndo={handleUndo}
            onRedo={handleRedo}
            historyCount={undoStack.length + redoStack.length + 1}
            isLeftVisible={isLeftVisible}
            isRightVisible={isRightVisible}
            onToggleLeft={() => setIsLeftVisible(v => !v)}
            onToggleRight={() => setIsRightVisible(v => !v)}
            onToggleMaximizeCanvas={() => {
              if (isLeftVisible || isRightVisible) {
                setIsLeftVisible(false);
                setIsRightVisible(false);
              } else {
                setIsLeftVisible(true);
                setIsRightVisible(true);
              }
            }}
          />

          {/* 3. Phone layout: full-screen canvas + bottom sheet + tab bar */}
          {isPhone ? (
            <>
              <main className="app-workspace phone-workspace">
                <section className="workspace-center">
                  {canvasEl}
                  {drawFeatureBar}
                </section>
                {mobilePanel !== 'map' && (
                  <div className="mobile-sheet" role="dialog" aria-label={mobilePanelTitle}>
                    <div className="mobile-sheet-header">
                      <span className="mobile-sheet-grip" aria-hidden="true" />
                      <span className="mobile-sheet-title">{mobilePanelTitle}</span>
                      <button className="icon-btn mobile-sheet-close" aria-label="Close panel" onClick={() => setMobilePanel('map')}>
                        <XIcon size={18} />
                      </button>
                    </div>
                    <div className="mobile-sheet-body">
                      {mobilePanel === 'points' && coordinateTableEl}
                      {mobilePanel === 'plots' && parcelInspectorEl}
                      {mobilePanel === 'features' && featuresPanelEl}
                      {mobilePanel === 'layers' && layerManagerEl}
                      {mobilePanel === 'tools' && (
                        <div className="mobile-tools-grid">
                          {mobileTools.map(t => (
                            <button key={t.label} className="mobile-tool-btn" onClick={() => { setMobilePanel('map'); t.run(); }}>
                              {t.icon}
                              <span>{t.label}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </main>
              <nav className="mobile-tabbar" aria-label="Workspace panels">
                {([
                  { id: 'map', label: 'Map', icon: <MapIcon size={20} /> },
                  { id: 'points', label: 'Points', icon: <MapPin size={20} /> },
                  { id: 'plots', label: 'Plots', icon: <Shapes size={20} /> },
                  { id: 'features', label: 'Features', icon: <Building2 size={20} /> },
                  { id: 'layers', label: 'Layers', icon: <Layers size={20} /> },
                  { id: 'tools', label: 'Tools', icon: <LayoutGrid size={20} /> }
                ] as const).map(tab => (
                  <button
                    key={tab.id}
                    className={`mobile-tab ${mobilePanel === tab.id ? 'active' : ''}`}
                    aria-pressed={mobilePanel === tab.id}
                    onClick={() => setMobilePanel(p => (p === tab.id && tab.id !== 'map' ? 'map' : tab.id))}
                  >
                    {tab.icon}
                    <span>{tab.label}</span>
                  </button>
                ))}
              </nav>
            </>
          ) : (
          <>
          {/* 3. Main Resizable CAD Workstation Area */}
          <main className="app-workspace">
            {/* Left Side: Coordinate Table */}
            {isLeftVisible ? (
              <aside className="workspace-sidebar left-sidebar" style={{ width: `${leftWidth}px` }}>
                {coordinateTableEl}
                {featuresPanelEl}
                {/* Left Resizer Drag Handle */}
                <div
                  className="resizer-handle resizer-right"
                  onMouseDown={handleStartDragLeft}
                  title="Drag to resize Coordinates panel"
                />
              </aside>
            ) : (
              <button
                className="collapsed-edge-tab left-edge-tab"
                title="Restore Coordinates Panel"
                onClick={() => setIsLeftVisible(true)}
              >
                <MapPin size={13} />
                <span>Coords</span>
                <ChevronRight size={12} />
              </button>
            )}

            {/* Center: Interactive 2D Vector CAD Canvas */}
            <section className="workspace-center">
              {canvasEl}
              {drawFeatureBar}
            </section>

            {/* Right Side: Parcel Inspector & Layer Manager */}
            {isRightVisible ? (
              <aside className="workspace-sidebar right-sidebar" style={{ width: `${rightWidth}px` }}>
                {/* Right Resizer Drag Handle */}
                <div
                  className="resizer-handle resizer-left"
                  onMouseDown={handleStartDragRight}
                  title="Drag to resize Inspector panel"
                />
                <ParcelInspector
                  parcels={parcels}
                  points={points}
                  project={project}
                  selectedParcelId={selectedParcelId}
                  onSelectParcel={setSelectedParcelId}
                  onAddParcel={handleAddParcel}
                  onUpdateParcel={handleUpdateParcel}
                  onDeleteParcel={handleDeleteParcel}
                  onBatchImportParcels={handleBatchImportParcels}
                  features={features}
                />
                <LayerManager
                  layers={layers}
                  onToggleLayer={handleToggleLayer}
                  onUpdateLayerValue={handleUpdateLayerValue}
                />
              </aside>
            ) : (
              <button
                className="collapsed-edge-tab right-edge-tab"
                title="Restore Inspector & Layers Panel"
                onClick={() => setIsRightVisible(true)}
              >
                <ChevronLeft size={12} />
                <span>Inspector</span>
                <Layers size={13} />
              </button>
            )}
          </main>

          {/* 4. Live Cursor Coordinate Status Bar */}
          <StatusBar
            cursorEasting={cursorCoord.easting}
            cursorNorthing={cursorCoord.northing}
            beaconCount={beaconPoints(points).length}
            parcelCount={parcels.length}
            project={project}
          />
          </>
          )}
        </>
      )}

      {/* Field Calculator: quick traverse, back-computation, inverse, area, units, angles (absorbed from LS SOL) */}
      <FieldCalculatorModal
        points={points}
        projectCode={project.code}
        isOpen={isCogoOpen}
        onClose={() => setIsCogoOpen(false)}
        onSaveToMap={(pts, plotName) => handleInjectTraverse(pts, plotName)}
      />

      {/* History & Version Control Timeline Modal */}
      <HistoryModal
        isOpen={isHistoryOpen}
        onClose={() => setIsHistoryOpen(false)}
        undoStack={undoStack}
        redoStack={redoStack}
        currentSnapshot={{ points, parcels, project, description: 'Live Workspace' }}
        historyLimit={historyLimit}
        onSetHistoryLimit={handleSetHistoryLimit}
        onJumpToSnapshot={handleJumpToSnapshot}
        onClearHistory={handleClearHistory}
      />

      {/* Batch Beacon Prefix & Renumbering Modal */}
      <BeaconRenumberModal
        points={points}
        parcels={parcels}
        isOpen={isRenumberOpen}
        onClose={() => setIsRenumberOpen(false)}
        onApplyRenumber={handleApplyRenumber}
      />

      {/* Traverse Loop Balancing Studio Modal */}
      <TraverseStudioModal
        isOpen={isTraverseOpen}
        onClose={() => setIsTraverseOpen(false)}
        existingPoints={points}
        onInjectTraverse={handleInjectTraverse}
      />

      {/* Spirit Leveling Studio Modal */}
      <LevelingStudioModal
        isOpen={isLevelingOpen}
        onClose={() => setIsLevelingOpen(false)}
        onApplyElevations={handleApplyLevelingElevations}
      />

      {/* Stadia Tacheometry & Total Station Studio Modal */}
      <TacheometryStudioModal
        isOpen={isTachOpen}
        onClose={() => setIsTachOpen(false)}
        onInjectSpotHeights={(newPoints) => {
          recordSnapshot('Inject Tacheometry Spot Heights');
          const existingMap = new Map(points.map(p => [p.id.toLowerCase(), p]));
          const merged = [...points];
          for (const np of newPoints) {
            if (!existingMap.has(np.id.toLowerCase())) merged.push(np);
            else {
              const idx = merged.findIndex(p => p.id.toLowerCase() === np.id.toLowerCase());
              if (idx !== -1) merged[idx] = np;
            }
          }
          setPoints(merged);
        }}
      />

      {/* Setout / Setting-Out Studio Modal */}
      <SetoutStudioModal
        isOpen={isSetoutOpen}
        onClose={() => setIsSetoutOpen(false)}
        existingPoints={points}
        onOverlayChange={setSetoutOverlay}
        onInjectSetoutPoints={(newPoints) => {
          recordSnapshot('Inject Stakeout Peg Beacons');
          const existingMap = new Map(points.map(p => [p.id.toLowerCase(), p]));
          const merged = [...points];
          for (const np of newPoints) {
            if (!existingMap.has(np.id.toLowerCase())) merged.push(np);
            else {
              const idx = merged.findIndex(p => p.id.toLowerCase() === np.id.toLowerCase());
              if (idx !== -1) merged[idx] = np;
            }
          }
          setPoints(merged);
        }}
      />

      {/* Minna ↔ WGS84 Datum Transform Modal */}
      <DatumTransformModal
        isOpen={isDatumTransformOpen}
        onClose={() => setIsDatumTransformOpen(false)}
        projectPoints={points}
        onImportPoints={(importedPoints) => {
          recordSnapshot('Import Datum Transformed Points');
          const existingMap = new Map(points.map(p => [p.id.toLowerCase(), p]));
          const merged = [...points];
          for (const np of importedPoints) {
            if (!existingMap.has(np.id.toLowerCase())) merged.push(np);
            else {
              const idx = merged.findIndex(p => p.id.toLowerCase() === np.id.toLowerCase());
              if (idx !== -1) merged[idx] = np;
            }
          }
          setPoints(merged);
        }}
      />

      {/* Earth View Satellite & GIS Studio Modal */}
      <EarthViewStudioModal
        isOpen={isEarthViewOpen}
        onClose={() => setIsEarthViewOpen(false)}
        project={project}
        points={points}
        parcels={parcels}
        selectedParcelId={selectedParcelId}
        onSelectParcel={setSelectedParcelId}
        features={features}
      />

      {/* Horizontal Alignment & Earthworks Studio Modal */}
      <AlignmentStudioModal
        isOpen={isAlignmentOpen}
        onClose={() => setIsAlignmentOpen(false)}
        existingPoints={points}
        onOverlayChange={setAlignmentOverlay}
        onInjectAlignmentPoints={(newPoints) => {
          recordSnapshot('Inject Road Alignment Beacons');
          const existingMap = new Map(points.map(p => [p.id.toLowerCase(), p]));
          const merged = [...points];
          for (const np of newPoints) {
            if (!existingMap.has(np.id.toLowerCase())) merged.push(np);
            else {
              const idx = merged.findIndex(p => p.id.toLowerCase() === np.id.toLowerCase());
              if (idx !== -1) merged[idx] = np;
            }
          }
          setPoints(merged);
        }}
      />

      {/* Area Sub-Division & Land Splitting Studio Modal */}
      <SubdivisionStudioModal
        isOpen={isSubdivisionOpen}
        onClose={() => setIsSubdivisionOpen(false)}
        parcels={parcels}
        existingPoints={points}
        onApplySubdivision={(parentParcelId, childA, childB, newBeacons) => {
          recordSnapshot(`Sub-Divide Parcel ${parentParcelId}`);

          // 1. Add new partition beacons
          const existingPtMap = new Map(points.map(p => [p.id.toLowerCase(), p]));
          const mergedPoints = [...points];
          for (const nb of newBeacons) {
            if (!existingPtMap.has(nb.id.toLowerCase())) mergedPoints.push(nb);
          }
          setPoints(mergedPoints);

          // 2. Replace parent parcel with Child A and Child B
          setParcels(prev => {
            const filtered = prev.filter(p => p.id !== parentParcelId);
            return [...filtered, childA, childB];
          });
          setSelectedParcelId(childA.id);
        }}
      />

      {/* AutoCAD DXF Import & Export Studio Modal */}
      <DxfStudioModal
        isOpen={isDxfOpen}
        onClose={() => setIsDxfOpen(false)}
        workspacePoints={points}
        workspaceParcels={parcels}
        alignmentOverlay={alignmentOverlay}
        setoutOverlay={setoutOverlay}
        onImportToWorkspace={(impPoints, impParcels) => {
          recordSnapshot('Import DXF Beacons & Parcels');
          const existingPtMap = new Map(points.map(p => [p.id.toLowerCase(), p]));
          const mergedPoints = [...points];
          for (const ip of impPoints) {
            if (!existingPtMap.has(ip.id.toLowerCase())) mergedPoints.push(ip);
          }
          setPoints(mergedPoints);

          const existingPclMap = new Map(parcels.map(p => [p.plotNumber.toLowerCase(), p]));
          const mergedParcels = [...parcels];
          for (const ip of impParcels) {
            if (!existingPclMap.has(ip.plotNumber.toLowerCase())) mergedParcels.push(ip);
          }
          setParcels(mergedParcels);
        }}
      />

      {/* Road Vertical Alignment & Longitudinal Profile Studio Modal */}
      <VerticalAlignmentModal
        isOpen={isVerticalOpen}
        onClose={() => setIsVerticalOpen(false)}
        onInjectVerticalBeacons={(newBeacons) => {
          recordSnapshot('Inject 3D Vertical Alignment Profile');
          const existingMap = new Map(points.map(p => [p.id.toLowerCase(), p]));
          const merged = [...points];
          for (const nb of newBeacons) {
            if (!existingMap.has(nb.id.toLowerCase())) merged.push(nb);
            else {
              const idx = merged.findIndex(p => p.id.toLowerCase() === nb.id.toLowerCase());
              if (idx !== -1) merged[idx] = nb;
            }
          }
          setPoints(merged);
        }}
      />

      {/* Module 7: Resection & COGO Intersections Studio Modal */}
      <ResectionStudioModal
        isOpen={isResectionOpen}
        onClose={() => setIsResectionOpen(false)}
        workspacePoints={points}
        onInjectPoint={(newPt) => {
          recordSnapshot(`Inject Solved Point ${newPt.id}`);
          const existing = points.find(p => p.id.toLowerCase() === newPt.id.toLowerCase());
          if (existing) {
            setPoints(points.map(p => p.id.toLowerCase() === newPt.id.toLowerCase() ? newPt : p));
          } else {
            setPoints([...points, newPt]);
          }
        }}
      />

      {/* Module 8: Universal Field CSV & Custom Schema Importer Modal */}
      <CsvImporterModal
        isOpen={isCsvImporterOpen}
        onClose={() => setIsCsvImporterOpen(false)}
        onImportPoints={(impPoints) => {
          recordSnapshot(`Import ${impPoints.length} CSV Survey Points`);
          const existingMap = new Map(points.map(p => [p.id.toLowerCase(), p]));
          const merged = [...points];
          for (const ip of impPoints) {
            if (!existingMap.has(ip.id.toLowerCase())) {
              merged.push(ip);
            } else {
              const idx = merged.findIndex(p => p.id.toLowerCase() === ip.id.toLowerCase());
              if (idx !== -1) merged[idx] = ip;
            }
          }
          setPoints(merged);
        }}
      />

      {/* Phase 5: SurvPack 3.0 Legacy Project Batch Importer Modal */}
      <SurvPackMigrationModal
        isOpen={isSurvpackOpen}
        onClose={() => setIsSurvpackOpen(false)}
        currentUser={currentUser}
        activeOrg={activeOrg}
        onOpenProjectLibrary={() => setIsLibraryOpen(true)}
        onMigrateToWorkspace={(migrated) => {
          recordSnapshot(`Migrate SurvPack 3.0 Project ${migrated.code}`);
          setProject(migrated.metadata);
          setPoints(migrated.points);
          setParcels(migrated.parcels);
          setSelectedPointId(null);
          setSelectedParcelId(null);
        }}
      />

      {/* User Authentication Modal (Sign In / Register / Password Reset) */}
      <AuthModal
        isOpen={isAuthOpen}
        onClose={() => setIsAuthOpen(false)}
        initialTab={authInitialTab}
        onAuthSuccess={(user) => {
          setCurrentUser(user);
        }}
      />

      {/* Surveyor Profile & Digital Seal Modal */}
      <UserProfileModal
        isOpen={isProfileOpen}
        onClose={() => setIsProfileOpen(false)}
        currentUser={currentUser}
        onProfileUpdated={(updated) => {
          setCurrentUser(updated);
        }}
        onOpenSubscription={() => setIsSubscriptionOpen(true)}
      />

      {/* Organization & Team Studio Modal */}
      <OrganizationStudioModal
        isOpen={isOrgStudioOpen}
        onClose={() => setIsOrgStudioOpen(false)}
        currentUser={currentUser}
        onOpenSubscription={() => setIsSubscriptionOpen(true)}
      />

      {/* Project Library & Repositories (.nsurv) Modal */}
      <ProjectLibraryModal
        isOpen={isLibraryOpen}
        onClose={() => setIsLibraryOpen(false)}
        currentProject={project}
        currentPoints={points}
        currentParcels={parcels}
        currentLayers={layers}
        currentTdpConfig={tdpConfig}
        currentFeatures={features}
        currentProjectId={currentLoadedProjectId}
        currentUser={currentUser}
        activeOrg={activeOrg}
        onLoadProject={handleLoadBundle}
        onNewProject={handleNewProject}
        onShareProject={(id, title) => { setIsLibraryOpen(false); openShare(id, title); }}
      />

      {/* Subscription & Payment Gateway Studio Modal */}
      <SubscriptionStudioModal
        isOpen={isSubscriptionOpen}
        onClose={() => { setIsSubscriptionOpen(false); setPaymentNotice(null); }}
        currentUser={currentUser}
        paymentNotice={paymentNotice}
        onRequireSignIn={() => { setAuthInitialTab('login'); setIsAuthOpen(true); }}
        onSubscriptionUpdated={(updated) => {
          setCurrentUser({ ...updated });
        }}
      />

      {/* Compare Studio */}
      <CompareStudioModal
        isOpen={isCompareOpen}
        onClose={() => setIsCompareOpen(false)}
        currentProjectId={currentLoadedProjectId}
        project={project}
        points={points}
        parcels={parcels}
        features={features}
        signedIn={!!currentUser}
        onShowOnMap={setComparisonOverlay}
      />

      {/* Sharing */}
      <ShareDialog
        isOpen={!!share}
        onClose={() => { setShare(null); void refreshSharingInbox(); }}
        projectId={share?.projectId ?? null}
        projectTitle={share?.title ?? ''}
        initialTab={share?.tab}
        signedIn={!!currentUser}
        onRequireSignIn={() => { setShare(null); setAuthInitialTab('login'); setIsAuthOpen(true); }}
        onRequestsChanged={() => void refreshSharingInbox()}
      />
      <RequestAccessDialog
        isOpen={!!accessAsk}
        onClose={() => setAccessAsk(null)}
        target={accessAsk?.target ?? null}
        knownTitle={accessAsk?.knownTitle}
        defaultRole={accessAsk?.role}
        signedIn={!!currentUser}
        onRequireSignIn={() => { setAccessAsk(null); setAuthInitialTab('login'); setIsAuthOpen(true); }}
      />

      {!isOnline && <div className="offline-pill" role="status">Offline — your work is saved on this device</div>}

      {/* Feature Gating Upgrade Prompt Modal */}
      <UpgradePromptModal
        isOpen={!!upgradePromptFeature}
        featureId={upgradePromptFeature}
        onClose={() => setUpgradePromptFeature(null)}
        onOpenSubscription={() => setIsSubscriptionOpen(true)}
      />
    </div>
    </ErrorBoundary>
  );
};
