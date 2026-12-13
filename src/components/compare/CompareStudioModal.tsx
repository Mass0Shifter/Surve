import React, { useEffect, useMemo, useState } from 'react';
import { GitCompare, X, Download, FileText, Link2, Copy, Check, Map as MapIcon, AlertCircle } from 'lucide-react';
import type { CoordinatePoint, Parcel, SiteFeature, ProjectMetadata } from '../../engine/types';
import { listProjects, StoredProject } from '../../engine/storage/projectDatabase';
import { compareProjects, comparisonToCsv, DEFAULT_TOLERANCE } from '../../engine/compare/projectCompare';
import { sanitizeFeatures } from '../../engine/features/siteFeatures';
import { downloadFile } from '../../engine/exporters/csvExporter';
import { createShareLink, shareUrl } from '../../engine/sharing/sharingApi';
import { CompareReport } from './CompareReport';
import type { CadComparisonOverlay } from '../cad/CadCanvas';

export interface CompareStudioModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** The open project (A by default). */
  currentProjectId: string | null;
  project: ProjectMetadata;
  points: CoordinatePoint[];
  parcels: Parcel[];
  features: SiteFeature[];
  signedIn: boolean;
  /** Draw B and the vectors on the main map (only when A is the open project). */
  onShowOnMap: (overlay: CadComparisonOverlay | null) => void;
}

const CURRENT = '__current__';

interface Side { title: string; points: CoordinatePoint[]; parcels: Parcel[]; features: SiteFeature[] }

const parsePairs = (s: string): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const line of s.split(/[\n,;]+/)) {
    const m = /^\s*([^=\s>]+)\s*(?:=|->|>|→)\s*([^\s]+)\s*$/.exec(line);
    if (m) out[m[1]] = m[2];
  }
  return out;
};

export const CompareStudioModal: React.FC<CompareStudioModalProps> = ({ isOpen, onClose, currentProjectId, project, points, parcels, features, signedIn, onShowOnMap }) => {
  const [library, setLibrary] = useState<StoredProject[]>([]);
  const [aId, setAId] = useState<string>(CURRENT);
  const [bId, setBId] = useState<string>('');
  const [tolerance, setTolerance] = useState(DEFAULT_TOLERANCE);
  const [exaggeration, setExaggeration] = useState(10);
  const [pairsText, setPairsText] = useState('');
  const [shareLabel, setShareLabel] = useState('');
  const [shared, setShared] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    void listProjects().then(list => {
      setLibrary(list);
      // Default B: another project with the most beacon ids in common with the open one.
      if (!bId) {
        const ids = new Set(points.map(p => p.id.trim().toLowerCase()));
        const best = list.filter(p => p.id !== currentProjectId)
          .map(p => ({ p, n: (p.bundle.points ?? []).filter(x => ids.has(x.id.trim().toLowerCase())).length }))
          .sort((x, y) => y.n - x.n)[0];
        if (best && best.n > 0) setBId(best.p.id);
      }
    });
  }, [isOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  const sideOf = (id: string): Side | null => {
    if (id === CURRENT || (id && id === currentProjectId)) return { title: project.title || 'Open project', points, parcels, features };
    const p = library.find(x => x.id === id);
    if (!p) return null;
    return { title: p.title, points: p.bundle.points ?? [], parcels: p.bundle.parcels ?? [], features: sanitizeFeatures(p.bundle.features) };
  };
  const A = sideOf(aId);
  const B = sideOf(bId);
  const pairs = useMemo(() => parsePairs(pairsText), [pairsText]);
  const comparison = useMemo(() => (A && B ? compareProjects(A, B, { tolerance, pairs }) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [A?.points, A?.parcels, A?.features, B?.points, B?.parcels, B?.features, tolerance, pairs]);

  // Pick a vector scale that keeps arrows readable: small shifts get exaggerated, metre-level ones don't.
  useEffect(() => {
    if (!comparison) return;
    const m = comparison.summary.maxShift;
    setExaggeration(m > 1 ? 2 : m > 0.25 ? 5 : m > 0.05 ? 20 : 50);
  }, [aId, bId]); // eslint-disable-line react-hooks/exhaustive-deps

  const aIsOpen = aId === CURRENT || aId === currentProjectId;
  const cloudA = aIsOpen ? currentProjectId : aId;

  if (!isOpen) return null;

  const close = () => { onClose(); };

  const showOnMap = () => {
    if (!comparison || !B) return;
    onShowOnMap({
      points: B.points, parcels: B.parcels, features: B.features, exaggeration, label: B.title,
      vectors: comparison.points.map(p => ({ id: p.idA, fromE: p.a.easting, fromN: p.a.northing, dE: p.dE, dN: p.dN, ok: p.withinTolerance }))
    });
    onClose();
  };

  const share = async () => {
    if (!cloudA || !bId || cloudA === 'proj_sample_001') { setError('Both projects need to be in your cloud library to share a comparison.'); return; }
    setBusy(true);
    setError(null);
    try {
      const r = await createShareLink({ projectId: cloudA, compareProjectId: bId, kind: 'compare', label: shareLabel.trim(), access: 'view', mode: 'live', compareOptions: { tolerance, pairs, exaggeration } });
      const url = shareUrl(r.token);
      setShared(url);
      try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* shown below */ }
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const options = (exclude: string) => (
    <>
      <option value={CURRENT}>Open project: {project.title || 'untitled'}</option>
      {library.filter(p => p.id !== currentProjectId && p.id !== exclude).map(p => <option key={p.id} value={p.id}>{p.title}{p.code ? ` (${p.code})` : ''}</option>)}
    </>
  );

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true" aria-label="Compare Studio">
      <div className="modal-content compare-modal">
        <div className="modal-header">
          <div className="modal-title"><GitCompare size={16} className="text-emerald" /><span>Compare Studio</span></div>
          <button className="icon-btn" onClick={close} aria-label="Close"><X size={16} /></button>
        </div>
        <div className="modal-body compare-body">
          <div className="compare-pickers">
            <label>A (reference)<select value={aId} onChange={e => setAId(e.target.value)}>{options(bId)}</select></label>
            <label>B (compare with)<select value={bId} onChange={e => setBId(e.target.value)}>
              <option value="">Choose a project…</option>
              {aIsOpen ? null : <option value={CURRENT}>Open project: {project.title || 'untitled'}</option>}
              {library.filter(p => p.id !== currentProjectId && p.id !== aId).map(p => <option key={p.id} value={p.id}>{p.title}{p.code ? ` (${p.code})` : ''}</option>)}
            </select></label>
            <label className="narrow">Tolerance (m)<input type="number" min={0.001} step={0.01} value={tolerance} onChange={e => setTolerance(Math.max(0.001, Number(e.target.value) || DEFAULT_TOLERANCE))} /></label>
          </div>
          <details className="compare-pairs">
            <summary>Pair beacons by hand ({Object.keys(pairs).length})</summary>
            <textarea rows={3} placeholder={'One pair per line, A id = B id, e.g.\nAH525 = PB1'} value={pairsText} onChange={e => setPairsText(e.target.value)} aria-label="Manual pairs" />
          </details>

          {error && <div className="form-error-banner"><AlertCircle size={13} /><span>{error}</span></div>}

          {!A || !B ? (
            <p className="share-hint" style={{ padding: 20, textAlign: 'center' }}>Choose a second project (B) from your library to compare. Beacons are matched by id; pair any renamed ones by hand.</p>
          ) : comparison && (
            <>
              <div className="compare-actions">
                <button className="btn-secondary-sm" onClick={() => downloadFile(comparisonToCsv(comparison, A.title, B.title), 'comparison.csv', 'text/csv')}><Download size={13} /> CSV</button>
                <button className="btn-secondary-sm" onClick={async () => { const { generateComparisonPdf } = await import('../../engine/compare/comparePdf'); generateComparisonPdf(comparison, A.title, B.title).save('comparison.pdf'); }}><FileText size={13} /> PDF</button>
                {aIsOpen && <button className="btn-secondary-sm" onClick={showOnMap}><MapIcon size={13} /> Show on main map</button>}
                {signedIn && (
                  <span className="compare-share">
                    <input placeholder="Link label, e.g. Ma Dad" value={shareLabel} onChange={e => setShareLabel(e.target.value)} aria-label="Share link label" maxLength={120} />
                    <button className="btn-primary-sm" disabled={busy} onClick={() => void share()}><Link2 size={13} /> Share comparison</button>
                  </span>
                )}
              </div>
              {shared && (
                <div className="form-success-banner">
                  <Check size={13} /><span style={{ flex: 1, overflowWrap: 'anywhere' }}>{copied ? 'Copied: ' : ''}{shared}</span>
                  <button className="icon-btn-xs" aria-label="Copy link" onClick={() => void navigator.clipboard?.writeText(shared)}><Copy size={12} /></button>
                </div>
              )}
              <CompareReport comparison={comparison} a={A} b={B} exaggeration={exaggeration} onExaggeration={setExaggeration} theme="dark" />
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default CompareStudioModal;
