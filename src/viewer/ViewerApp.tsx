import React, { useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import {
  getSharedView, SharedViewResult, SharedPayload, requestAccess, rememberPendingRequest, CollaboratorRole, ROLE_LABEL, canEditWithRole
} from '../engine/sharing/sharingApi';
import { featureKindInfo, featureVertices, effectiveGeometry, ringArea, pathLength, isDetailPoint } from '../engine/features/siteFeatures';
import type { CoordinatePoint, Parcel } from '../engine/types';
import { SharedPlanSvg } from './SharedPlanSvg';

const CompareSharedView = React.lazy(() => import('./CompareSharedView'));

const fmt = (v: number, d = 3) => v.toLocaleString('en-GB', { minimumFractionDigits: d, maximumFractionDigits: d });

function plotFacts(pc: Parcel, points: CoordinatePoint[]) {
  const v = featureVertices(pc, points).map(p => ({ x: p.easting, y: p.northing }));
  return { area: ringArea(v), perimeter: pathLength(v, true), n: v.length };
}

type Stage = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'done'; view: SharedViewResult };

export const ViewerApp: React.FC<{ token: string }> = ({ token }) => {
  const [stage, setStage] = useState<Stage>({ kind: 'loading' });
  const [signedIn, setSignedIn] = useState(false);
  const [asking, setAsking] = useState<CollaboratorRole | null>(null);
  const [message, setMessage] = useState('');
  const [sent, setSent] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<'plots' | 'beacons' | 'features'>('plots');

  useEffect(() => {
    if (!token) { setStage({ kind: 'error', message: 'This link is incomplete.' }); return; }
    if (!supabase) { setStage({ kind: 'error', message: 'Shared links are not available on this deployment.' }); return; }
    (async () => {
      const { data } = await supabase.auth.getSession();
      setSignedIn(!!data.session);
      try {
        setStage({ kind: 'done', view: await getSharedView(token) });
      } catch (e: any) {
        setStage({ kind: 'error', message: e.message || 'Could not open this link.' });
      }
    })();
  }, [token]);

  const view = stage.kind === 'done' ? stage.view : null;
  const a = view?.payload?.a ?? null;
  const b = view?.payload?.b ?? null;

  useEffect(() => {
    if (a?.project.title) document.title = `${a.project.title} · Shared plan · SealedPlan`;
  }, [a?.project.title]);

  const sendRequest = async (role: CollaboratorRole) => {
    if (!signedIn) {
      rememberPendingRequest({ target: token, role, message: message.trim(), returnTo: window.location.pathname });
      window.location.href = '/app/?signin=1';
      return;
    }
    setBusy(true);
    try {
      await requestAccess(token, role, message.trim());
      setSent('Request sent. The owner will see it in SealedPlan. Once they approve, the project appears in your library under “Shared with me”.');
      setAsking(null);
    } catch (e: any) {
      setSent(e.message);
    } finally {
      setBusy(false);
    }
  };

  const requestBox = asking && (
    <div className="vw-request">
      <textarea rows={3} maxLength={500} placeholder="Note to the owner (optional)" value={message} onChange={e => setMessage(e.target.value)} aria-label="Note to the owner" />
      <div className="vw-row">
        <button className="vw-btn ghost" onClick={() => setAsking(null)}>Cancel</button>
        <button className="vw-btn" disabled={busy} onClick={() => void sendRequest(asking)}>
          {signedIn ? `Ask for ${asking === 'EDITOR' ? 'edit' : 'view'} access` : 'Sign in to send request'}
        </button>
      </div>
    </div>
  );

  const header = (
    <header className="vw-header">
      <a href="/" className="vw-brand" aria-label="SealedPlan home">
        <img src="/icons/icon.svg" alt="" width={26} height={26} />
        <span>SealedPlan</span>
      </a>
      <span className="vw-tag">Shared plan · view only</span>
    </header>
  );

  if (stage.kind === 'loading') return <>{header}<main className="vw-main"><p className="vw-muted">Opening shared plan…</p></main></>;
  if (stage.kind === 'error') return <>{header}<main className="vw-main"><div className="vw-card"><h1>Can’t open this link</h1><p className="vw-muted">{stage.message}</p></div></main></>;

  if (view!.status === 'restricted') {
    return (
      <>
        {header}
        <main className="vw-main">
          <div className="vw-card vw-narrow">
            <h1>{view!.can_request ? 'You need access' : 'This link isn’t available'}</h1>
            {view!.can_request ? (
              view!.has_access && view!.project_id ? (
                <>
                  <p className="vw-muted">You already have access to this project in SealedPlan.</p>
                  <a className="vw-btn" href={`/app/?project=${encodeURIComponent(view!.project_id)}`}>Open in SealedPlan</a>
                </>
              ) : (
                <>
                  <p className="vw-muted">The owner has made this project private. You can ask them for access; they will see your name, email and note.</p>
                  {sent ? <p className="vw-note">{sent}</p> : asking ? requestBox : (
                    <div className="vw-row">
                      <button className="vw-btn" onClick={() => setAsking('VIEWER')}>Request access</button>
                    </div>
                  )}
                </>
              )
            ) : (
              <p className="vw-muted">It may have been withdrawn by the owner or have expired.</p>
            )}
          </div>
        </main>
      </>
    );
  }

  const role = view!.your_role ?? null;
  const canEdit = canEditWithRole(role) && !!role;

  return (
    <>
      {header}
      <main className="vw-main">
        <section className="vw-titlebar">
          <div>
            <h1>{view!.kind === 'compare' && b ? `${a!.project.title} vs ${b.project.title}` : a!.project.title || 'Untitled survey'}</h1>
            <p className="vw-muted">
              {[a!.project.code, a!.project.location].filter(Boolean).join(' · ')}
              {view!.label ? ` · ${view!.label}` : ''}
              {view!.mode === 'snapshot' && view!.payload?.taken_at ? ` · snapshot of ${new Date(view!.payload.taken_at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}` : ''}
            </p>
          </div>
          <div className="vw-actions">
            {role ? (
              <a className="vw-btn" href={`/app/?project=${encodeURIComponent(view!.project_id!)}`}>Open in SealedPlan{role ? ` (${ROLE_LABEL[role]})` : ''}</a>
            ) : null}
            {view!.access === 'view_request_edit' && !canEdit && !sent && !asking && (
              <button className="vw-btn ghost" onClick={() => setAsking('EDITOR')}>Request edit access</button>
            )}
          </div>
        </section>
        {requestBox}
        {sent && <p className="vw-note">{sent}</p>}
        {a!.coordinatesShifted && <p className="vw-note">The owner chose not to share real coordinates. Shapes, distances and areas are true; positions are shown from a local origin.</p>}

        {view!.kind === 'compare' && b ? (
          <React.Suspense fallback={<p className="vw-muted">Loading comparison…</p>}>
            <CompareSharedView a={a!} b={b} options={view!.compare_options ?? {}} />
          </React.Suspense>
        ) : (
          <ProjectView p={a!} tab={tab} setTab={setTab} />
        )}

        <footer className="vw-footer">
          Made with <a href="/">SealedPlan</a>: survey computations and Title Deed Plans for Nigerian surveyors. This page is read-only.
        </footer>
      </main>
    </>
  );
};

const ProjectView: React.FC<{ p: SharedPayload; tab: 'plots' | 'beacons' | 'features'; setTab: (t: 'plots' | 'beacons' | 'features') => void }> = ({ p, tab, setTab }) => {
  const [hi, setHi] = useState<string | null>(null);
  const layers = useMemo(() => [{ points: p.points, parcels: p.parcels, features: p.features, color: '#0f766e' }], [p]);
  const beacons = p.points.filter(pt => !isDetailPoint(pt));
  return (
    <>
      <SharedPlanSvg layers={layers} highlightId={hi} onPickPoint={setHi} height="min(60vh, 520px)" />
      <div className="vw-tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'plots'} className={tab === 'plots' ? 'active' : ''} onClick={() => setTab('plots')}>Plots ({p.parcels.length})</button>
        <button role="tab" aria-selected={tab === 'beacons'} className={tab === 'beacons' ? 'active' : ''} onClick={() => setTab('beacons')}>Beacons ({beacons.length})</button>
        {p.features.length > 0 && <button role="tab" aria-selected={tab === 'features'} className={tab === 'features' ? 'active' : ''} onClick={() => setTab('features')}>Features ({p.features.length})</button>}
      </div>
      <div className="vw-table-wrap">
        {tab === 'plots' && (
          <table className="vw-table">
            <thead><tr><th>Plot</th><th className="hide-sm">Beacons</th><th className="num">Area (m²)</th><th className="num">Area (ha)</th><th className="num">Perimeter (m)</th></tr></thead>
            <tbody>
              {p.parcels.map(pc => {
                const f = plotFacts(pc, p.points);
                return <tr key={pc.id}><td><strong>{pc.plotNumber}</strong></td><td className="mono hide-sm">{pc.pointIds.join(' – ')}</td><td className="num">{fmt(f.area, 2)}</td><td className="num">{fmt(f.area / 10000, 4)}</td><td className="num">{fmt(f.perimeter, 2)}</td></tr>;
              })}
            </tbody>
          </table>
        )}
        {tab === 'beacons' && (
          <table className="vw-table">
            <thead><tr><th>Beacon</th><th className="num">{p.coordinatesShifted ? 'E (local)' : 'Easting'}</th><th className="num">{p.coordinatesShifted ? 'N (local)' : 'Northing'}</th><th className="num">RL</th></tr></thead>
            <tbody>
              {beacons.map(pt => (
                <tr key={pt.id} className={hi === pt.id ? 'hi' : ''} onClick={() => setHi(pt.id)}>
                  <td className="mono"><strong>{pt.id}</strong></td><td className="num">{fmt(pt.easting)}</td><td className="num">{fmt(pt.northing)}</td><td className="num">{pt.elevation != null ? fmt(pt.elevation, 2) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {tab === 'features' && (
          <table className="vw-table">
            <thead><tr><th>Feature</th><th>Kind</th><th className="num">Area / length</th></tr></thead>
            <tbody>
              {p.features.map(f => {
                const v = featureVertices(f, p.points).map(pt => ({ x: pt.easting, y: pt.northing }));
                const g = effectiveGeometry(f, v.length);
                return <tr key={f.id}><td><strong>{f.name}</strong></td><td>{featureKindInfo(f.kind).label}</td><td className="num">{g === 'polygon' ? `${fmt(ringArea(v), 2)} m²` : g === 'polyline' ? `${fmt(pathLength(v, false), 2)} m` : '—'}</td></tr>;
              })}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
};

export default ViewerApp;
