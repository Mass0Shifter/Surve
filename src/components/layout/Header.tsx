import React, { useState } from 'react';
import { ProjectMetadata, CoordinatePoint, Parcel, NigerianGridBelt, SiteFeature } from '../../engine/types';
import { UserProfile } from '../../engine/auth/authTypes';
import { Organization } from '../../engine/organization/orgTypes';
import { FeatureId } from '../../engine/subscription/featureGating';
import { generateAutoCADScript } from '../../engine/exporters/scrExporter';
import { generateDXF } from '../../engine/exporters/dxfExporter';
import { exportCoordinatesToCSV, downloadFile } from '../../engine/exporters/csvExporter';
import { MenuBar } from './MenuBar';
import { TIER_LABEL } from '../../../shared/pricing';
import { Settings, Save, Globe, User, LogOut, Crown, ChevronDown, Building2, Plus, FolderKanban, Menu, X, Share2 } from 'lucide-react';

interface HeaderProps {
  project: ProjectMetadata;
  points: CoordinatePoint[];
  features?: SiteFeature[];
  parcels: Parcel[];
  autoSaveEnabled: boolean;
  lastSavedTime: string | null;
  onToggleAutoSave: () => void;
  onUpdateProject: (proj: ProjectMetadata) => void;
  onNewProject: () => void;
  onOpenProjectLibrary?: () => void;
  onExportNSurv?: () => void;
  onImportNSurv?: () => void;
  onLoadSample: () => void;
  onOpenCogo: () => void;
  onOpenRenumber: () => void;
  onOpenTdp: () => void;
  onOpenTraverse: () => void;
  onOpenLeveling: () => void;
  onOpenTacheometry: () => void;
  onOpenSetout: () => void;
  onOpenDatumTransform: () => void;
  onOpenEarthView?: () => void;
  onOpenCompare?: () => void;
  onOpenAlignment: () => void;
  onOpenVerticalAlignment: () => void;
  onOpenSubdivision: () => void;
  onOpenDxf: () => void;
  onOpenCadStudio?: () => void;
  onOpenResection: () => void;
  onOpenCsvImporter: () => void;
  onOpenSurvpackImporter?: () => void;
  onUndo: () => void;
  onRedo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onOpenHistory: () => void;

  currentUser: UserProfile | null;
  organizations: Organization[];
  activeOrg: Organization | null;
  onSelectOrg: (orgId: string | null) => void;
  onOpenOrgStudio: () => void;
  onOpenAuth: () => void;
  onOpenProfile: () => void;
  onOpenSubscription: () => void;
  onRequestUpgrade?: (featureId: FeatureId) => void;
  onLogout: () => void;

  activeView?: 'workspace' | 'cad_studio' | 'tdp_studio';
  isLeftVisible: boolean;
  isRightVisible: boolean;
  onToggleLeft: () => void;
  onToggleRight: () => void;
  onToggleMaximize: () => void;
  /** Opens the Share dialog for the open project. */
  onOpenShare?: () => void;
  /** Pending access requests across the user's projects (badge on Share). */
  pendingRequests?: number;
}

export const Header: React.FC<HeaderProps> = ({
  project,
  points,
  features = [],
  parcels,
  autoSaveEnabled,
  lastSavedTime,
  onToggleAutoSave,
  onUpdateProject,
  onNewProject,
  onLoadSample,
  onOpenCogo,
  onOpenRenumber,
  onOpenTdp,
  onOpenTraverse,
  onOpenLeveling,
  onOpenTacheometry,
  onOpenSetout,
  onOpenDatumTransform,
  onOpenEarthView = () => {},
  onOpenCompare,
  onOpenAlignment,
  onOpenVerticalAlignment,
  onOpenSubdivision,
  onOpenDxf,
  onOpenCadStudio,
  onOpenResection,
  onOpenCsvImporter,
  onOpenSurvpackImporter,
  onUndo,
  onRedo,
  canUndo,
  canRedo,
  onOpenHistory,
  currentUser,
  organizations,
  activeOrg,
  onSelectOrg,
  onOpenOrgStudio,
  onOpenProjectLibrary,
  onExportNSurv,
  onImportNSurv,
  onOpenAuth,
  onOpenProfile,
  onOpenSubscription,
  onRequestUpgrade,
  onLogout,
  isLeftVisible,
  isRightVisible,
  onToggleLeft,
  onToggleRight,
  onToggleMaximize,
  onOpenShare,
  pendingRequests = 0
}) => {
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [showUserDropdown, setShowUserDropdown] = useState(false);
  const [showWorkspaceDropdown, setShowWorkspaceDropdown] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const handleExportSCR = () => {
    if (points.length === 0) {
      alert('Cannot export AutoCAD Script: No survey coordinates exist.');
      return;
    }
    const scr = generateAutoCADScript(project, points, parcels, features);
    downloadFile(scr, `${project.code || 'SURVPACK'}_LAYOUT.SCR`, 'text/plain');
  };

  const handleExportDXF = () => {
    if (points.length === 0) {
      alert('Cannot export DXF Drawing: No survey coordinates exist.');
      return;
    }
    const dxf = generateDXF(project, points, parcels, features);
    downloadFile(dxf, `${project.code || 'SURVPACK'}_PLAN.DXF`, 'application/dxf');
  };

  const handleExportCSV = () => {
    if (points.length === 0) {
      alert('Cannot export CSV: No survey coordinates exist.');
      return;
    }
    const csv = exportCoordinatesToCSV(points, features);
    downloadFile(csv, `${project.code || 'SURVPACK'}_COORDINATES.CSV`, 'text/csv');
  };

  return (
    <header className={`app-header ${mobileMenuOpen ? 'mobile-menu-open' : ''}`}>
      <div className="header-left">
        <button
          className="icon-btn header-hamburger"
          aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
          aria-expanded={mobileMenuOpen}
          onClick={() => setMobileMenuOpen(o => !o)}
        >
          {mobileMenuOpen ? <X size={20} /> : <Menu size={20} />}
        </button>
        <div className="brand-logo">
          <img src="/icons/icon.svg" width={26} height={26} alt="" aria-hidden="true" className="brand-mark" />
          <div className="brand-text">
            <span className="brand-title">Sealed<span className="brand-title-accent">Plan</span></span>
            {currentUser && currentUser.subscriptionTier !== 'COMMUNITY' && (
              <span className="brand-badge">{TIER_LABEL[currentUser.subscriptionTier]}</span>
            )}
          </div>
        </div>

        {/* Traditional Desktop CAD Application Menu Bar (a slide-down drawer on phones) */}
        <div
          className="menubar-host"
          onClick={(e) => {
            if ((e.target as HTMLElement).closest('.menu-dropdown-item')) setMobileMenuOpen(false);
          }}
        >
        <MenuBar
          onNewProject={onNewProject}
          onOpenProjectLibrary={onOpenProjectLibrary}
          onExportNSurv={onExportNSurv}
          onImportNSurv={onImportNSurv}
          onLoadDemo={onLoadSample}
          onExportSCR={handleExportSCR}
          onExportDXF={handleExportDXF}
          onExportCSV={handleExportCSV}
          onOpenTdp={onOpenTdp}
          onOpenProjectSettings={() => setShowSettingsModal(true)}
          onUndo={onUndo}
          onRedo={onRedo}
          canUndo={canUndo}
          canRedo={canRedo}
          onOpenHistory={onOpenHistory}
          onOpenRenumber={onOpenRenumber}
          isLeftVisible={isLeftVisible}
          isRightVisible={isRightVisible}
          onToggleLeft={onToggleLeft}
          onToggleRight={onToggleRight}
          onToggleMaximize={onToggleMaximize}
          onOpenTraverse={onOpenTraverse}
          onOpenLeveling={onOpenLeveling}
          onOpenTacheometry={onOpenTacheometry}
          onOpenSetout={onOpenSetout}
          onOpenDatumTransform={onOpenDatumTransform}
          onOpenEarthView={onOpenEarthView}
          onOpenCompare={onOpenCompare}
          onOpenAlignment={onOpenAlignment}
          onOpenVerticalAlignment={onOpenVerticalAlignment}
          onOpenSubdivision={onOpenSubdivision}
          onOpenDxf={onOpenDxf}
          onOpenCadStudio={onOpenCadStudio}
          onOpenResection={onOpenResection}
          onOpenCsvImporter={onOpenCsvImporter}
          onOpenCogo={onOpenCogo}
          gridBelt={project.gridBelt}
          onSelectBelt={(belt) => onUpdateProject({ ...project, gridBelt: belt })}
          autoSaveEnabled={autoSaveEnabled}
          onToggleAutoSave={onToggleAutoSave}
          currentUser={currentUser}
          onRequestUpgrade={onRequestUpgrade}
          onOpenSurvpackImporter={onOpenSurvpackImporter}
        />
        </div>
      </div>

      {/* Center Zone: Project Context & State Telemetry */}
      <div className="header-center">
        {/* Workspace Switcher (Personal vs Organization) */}
        {currentUser && (
          <div style={{ position: 'relative' }}>
            <button
              className="workspace-switcher-btn"
              onClick={() => setShowWorkspaceDropdown(!showWorkspaceDropdown)}
              title="Switch between Personal Workspace and Organization Projects"
            >
              {activeOrg ? <Building2 size={13} className="text-cyan" /> : <User size={13} className="text-emerald" />}
              <span className="workspace-name-text">
                {activeOrg ? activeOrg.name : 'Personal Workspace'}
              </span>
              <ChevronDown size={11} className="text-muted" />
            </button>

            {showWorkspaceDropdown && (
              <div className="workspace-dropdown-menu" onClick={() => setShowWorkspaceDropdown(false)}>
                <div className="user-dropdown-header">
                  <div className="user-dropdown-name">Select Workspace Repository</div>
                </div>

                <div
                  className={`menu-dropdown-item ${!activeOrg ? 'active' : ''}`}
                  onClick={() => onSelectOrg(null)}
                >
                  <div className="menu-item-left">
                    <User size={13} className="text-emerald" />
                    <span>Personal Workspace</span>
                  </div>
                </div>

                {organizations.map(org => (
                  <div
                    key={org.id}
                    className={`menu-dropdown-item ${activeOrg?.id === org.id ? 'active' : ''}`}
                    onClick={() => onSelectOrg(org.id)}
                  >
                    <div className="menu-item-left">
                      <Building2 size={13} className="text-cyan" />
                      <span style={{ maxWidth: '170px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {org.name}
                      </span>
                    </div>
                  </div>
                ))}

                <div className="menu-dropdown-divider" />

                {onOpenProjectLibrary && (
                  <div className="menu-dropdown-item" onClick={onOpenProjectLibrary}>
                    <div className="menu-item-left">
                      <FolderKanban size={13} className="text-emerald" />
                      <span>Project Library...</span>
                    </div>
                  </div>
                )}

                <div className="menu-dropdown-item" onClick={onOpenOrgStudio}>
                  <div className="menu-item-left">
                    <Plus size={13} className="text-cyan" />
                    <span>Manage Organizations...</span>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Project Info Pill */}
        <div
          className="project-info-bar"
          onClick={() => setShowSettingsModal(true)}
          title="Click to edit project metadata"
        >
          <div className="proj-code-badge">{project.code}</div>
          <div className="proj-title-text">{project.title}</div>
          <Settings size={12} className="proj-settings-icon" />
        </div>

        {/* Datum Belt Indicator */}
        <div className="datum-indicator-pill" title="Active Coordinate Projection Datum">
          <Globe size={11} className="text-emerald" />
          <span>
            {project.gridBelt === NigerianGridBelt.MID_BELT
              ? 'Mid Belt (8.5°E)'
              : project.gridBelt === NigerianGridBelt.WEST_BELT
              ? 'West Belt (4.5°E)'
              : 'East Belt (12.5°E)'}
          </span>
        </div>

        {/* Toggleable Auto-Save Indicator */}
        <div
          className={`autosave-toggle-pill ${autoSaveEnabled ? 'active' : 'paused'}`}
          onClick={onToggleAutoSave}
          title={`Click to ${autoSaveEnabled ? 'pause' : 'enable'} project auto-save`}
        >
          <Save size={11} className={autoSaveEnabled ? 'text-emerald' : 'text-muted'} />
          <span>{autoSaveEnabled ? (lastSavedTime ? `Saved ${lastSavedTime}` : 'Saved') : 'Auto-Save Off'}</span>
        </div>
      </div>

      {/* Right Zone: User Account & Profile */}
      <div className="header-right">
        {onOpenShare && (
          <button
            className="header-share-btn"
            onClick={onOpenShare}
            title={pendingRequests ? `Share · ${pendingRequests} access request(s) waiting` : 'Share this project'}
            aria-label={pendingRequests ? `Share, ${pendingRequests} access requests waiting` : 'Share'}
          >
            <Share2 size={13} />
            <span className="header-share-label">Share</span>
            {pendingRequests > 0 && <span className="header-badge">{pendingRequests > 9 ? '9+' : pendingRequests}</span>}
          </button>
        )}
        {/* User Account / Profile Button */}
        {currentUser ? (
          <div style={{ position: 'relative' }}>
            <button
              className="header-user-btn"
              onClick={() => setShowUserDropdown(!showUserDropdown)}
              title={`${currentUser.title || ''} ${currentUser.fullName} (${currentUser.subscriptionTier})`}
            >
              <div className="user-avatar-circle">
                {currentUser.fullName ? currentUser.fullName.charAt(0).toUpperCase() : 'S'}
                <span className={`user-avatar-dot ${currentUser.subscriptionTier === 'COMMUNITY' ? 'free' : 'pro'}`} />
              </div>
              <span className="user-name-text">
                {currentUser.title ? `${currentUser.title} ` : ''}{currentUser.fullName.split(' ')[0]}
              </span>
              <ChevronDown size={12} className="text-muted" />
            </button>

            {showUserDropdown && (
              <div className="user-dropdown-menu" onClick={() => setShowUserDropdown(false)}>
                <div className="user-dropdown-header">
                  <div className="user-dropdown-name">{currentUser.title || ''} {currentUser.fullName}</div>
                  <div className="user-dropdown-email">{currentUser.email}</div>
                  {currentUser.surconNumber && (
                    <div style={{ fontSize: '9px', color: '#10b981', marginTop: '2px', fontWeight: 600 }}>
                      {currentUser.surconNumber}
                    </div>
                  )}
                </div>

                <div className="menu-dropdown-item" onClick={onOpenProfile}>
                  <div className="menu-item-left">
                    <User size={13} className="text-emerald" />
                    <span>My Profile &amp; Seal</span>
                  </div>
                </div>

                <div className="menu-dropdown-item" onClick={onOpenOrgStudio}>
                  <div className="menu-item-left">
                    <Building2 size={13} className="text-cyan" />
                    <span>My Organization &amp; Team</span>
                  </div>
                </div>

                <div className="menu-dropdown-item" onClick={onOpenSubscription}>
                  <div className="menu-item-left">
                    <Crown size={13} className="text-amber" />
                    <span>Subscription ({currentUser.subscriptionTier})</span>
                  </div>
                </div>

                <div className="menu-dropdown-divider" />

                <div className="menu-dropdown-item" onClick={onLogout}>
                  <div className="menu-item-left">
                    <LogOut size={13} className="text-danger" style={{ color: '#ef4444' }} />
                    <span style={{ color: '#fca5a5' }}>Sign Out</span>
                  </div>
                </div>
              </div>
            )}
          </div>
        ) : (
          <button
            className="header-login-btn"
            onClick={onOpenAuth}
            title="Sign in or register your surveyor account"
          >
            <User size={13} />
            <span>Sign In</span>
          </button>
        )}
      </div>

      {/* Project Metadata Modal */}
      {showSettingsModal && (
        <div className="modal-overlay">
          <div className="modal-content">
            <div className="modal-header">
              <div className="modal-title">
                <Settings size={18} className="text-emerald" />
                <span>Project Metadata & Cadastral Settings</span>
              </div>
              <button className="icon-btn" onClick={() => setShowSettingsModal(false)}>✕</button>
            </div>

            <div className="modal-body">
              <div className="form-group">
                <label>Job Code / File Number</label>
                <input
                  type="text"
                  value={project.code}
                  onChange={(e) => onUpdateProject({ ...project, code: e.target.value })}
                />
              </div>

              <div className="form-group">
                <label>Project Title / Description</label>
                <input
                  type="text"
                  value={project.title}
                  onChange={(e) => onUpdateProject({ ...project, title: e.target.value })}
                />
              </div>

              <div className="form-group">
                <label>Location / Cadastral District</label>
                <input
                  type="text"
                  value={project.location}
                  onChange={(e) => onUpdateProject({ ...project, location: e.target.value })}
                />
              </div>

              <div className="form-group">
                <label>Surveyor General / Supervising Surveyor</label>
                <input
                  type="text"
                  value={project.surveyorName}
                  onChange={(e) => onUpdateProject({ ...project, surveyorName: e.target.value })}
                />
              </div>

              <div className="form-row-2">
                <div className="form-group">
                  <label>Minna Datum Belt</label>
                  <select
                    value={project.gridBelt}
                    onChange={(e) => onUpdateProject({ ...project, gridBelt: parseFloat(e.target.value) as NigerianGridBelt })}
                  >
                    <option value={NigerianGridBelt.WEST_BELT}>West Belt (4.5°E)</option>
                    <option value={NigerianGridBelt.MID_BELT}>Mid Belt (8.5°E - Abuja)</option>
                    <option value={NigerianGridBelt.EAST_BELT}>East Belt (12.5°E)</option>
                  </select>
                </div>
                <div className="form-group">
                  <label>Default Scale (1:N)</label>
                  <input
                    type="number"
                    value={project.scale}
                    onChange={(e) => onUpdateProject({ ...project, scale: parseInt(e.target.value) || 1000 })}
                  />
                </div>
              </div>
            </div>

            <div className="modal-footer">
              <button className="btn-primary" onClick={() => setShowSettingsModal(false)}>
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </header>
  );
};
