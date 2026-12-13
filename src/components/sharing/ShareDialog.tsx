import React, { useCallback, useEffect, useState } from 'react';
import { Share2, X, UserPlus, Link2, Copy, Trash2, Check, Globe, Lock, Eye, Inbox, History, AlertCircle, Loader2 } from 'lucide-react';
import {
  ProjectPerson, ShareLink, AccessRequest, ActivityEntry, CollaboratorRole, LinkAccess, ProjectRole, ROLE_LABEL,
  getSharingState, getMyRole, listPeople, inviteCollaborator, updateCollaborator, removeCollaborator, setLinkAccess,
  setEditorsCanShare, listShareLinks, createShareLink, revokeShareLink, listAccessRequests, decideAccessRequest,
  listActivity, describeActivity, shareUrl, projectUrl
} from '../../engine/sharing/sharingApi';

export interface ShareDialogProps {
  isOpen: boolean;
  onClose: () => void;
  /** Cloud project id. */
  projectId: string | null;
  projectTitle: string;
  signedIn: boolean;
  onRequireSignIn: () => void;
  initialTab?: Tab;
  /** Called after requests are answered so the header badge refreshes. */
  onRequestsChanged?: () => void;
}

type Tab = 'people' | 'links' | 'requests' | 'activity';

const ago = (iso: string | null) => {
  if (!iso) return 'never';
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
};

const LINK_ACCESS_LABEL: Record<LinkAccess, string> = {
  restricted: 'Restricted: only people with access can open it',
  view: 'Anyone with the link can view',
  view_request_edit: 'Anyone with the link can view and request edit'
};

export const ShareDialog: React.FC<ShareDialogProps> = ({ isOpen, onClose, projectId, projectTitle, signedIn, onRequireSignIn, initialTab = 'people', onRequestsChanged }) => {
  const [tab, setTab] = useState<Tab>(initialTab);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [myRole, setMyRole] = useState<ProjectRole | null>(null);
  const [canManage, setCanManage] = useState(false);
  const [linkAccess, setLinkAccessState] = useState<LinkAccess>('restricted');
  const [editorsCanShare, setEditorsCanShareState] = useState(false);
  const [people, setPeople] = useState<ProjectPerson[]>([]);
  const [links, setLinks] = useState<ShareLink[]>([]);
  const [requests, setRequests] = useState<AccessRequest[]>([]);
  const [activity, setActivity] = useState<ActivityEntry[]>([]);
  const [email, setEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<CollaboratorRole>('VIEWER');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  // new link form
  const [newLabel, setNewLabel] = useState('');
  const [newAccess, setNewAccess] = useState<'view' | 'view_request_edit'>('view');
  const [newMode, setNewMode] = useState<'live' | 'snapshot'>('live');
  const [newExpiry, setNewExpiry] = useState('');
  const [newShowCoords, setNewShowCoords] = useState(true);

  const reload = useCallback(async () => {
    if (!projectId || !signedIn) { setLoading(false); return; }
    setLoading(true);
    setError(null);
    try {
      const [st, role, ppl] = await Promise.all([getSharingState(projectId), getMyRole(projectId), listPeople(projectId)]);
      setLinkAccessState(st.link_access);
      setEditorsCanShareState(st.editors_can_share);
      setMyRole(role);
      setPeople(ppl);
      const manage = role === 'OWNER' || role === 'ORG_OWNER' || role === 'ORG_ADMIN' || ((role === 'EDITOR' || role === 'ORG_SURVEYOR') && st.editors_can_share);
      setCanManage(manage);
      if (manage) {
        const [l, r, a] = await Promise.all([listShareLinks(projectId), listAccessRequests(projectId), listActivity(projectId, 100)]);
        setLinks(l);
        setRequests(r);
        setActivity(a);
      }
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [projectId, signedIn]);

  useEffect(() => { if (isOpen) { setTab(initialTab); void reload(); } }, [isOpen, reload, initialTab]);

  if (!isOpen) return null;

  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await fn();
      if (ok) setNotice(ok);
      await reload();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const copy = async (text: string, key: string) => {
    try { await navigator.clipboard.writeText(text); setCopied(key); setTimeout(() => setCopied(null), 1500); } catch { window.prompt('Copy this link:', text); }
  };

  const pendingCount = requests.filter(r => r.status === 'PENDING').length;
  const isOwner = myRole === 'OWNER';

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true" aria-label={`Share ${projectTitle}`}>
      <div className="modal-content share-modal">
        <div className="modal-header">
          <div className="modal-title">
            <Share2 size={16} className="text-emerald" />
            <span>Share “{projectTitle}”</span>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><X size={16} /></button>
        </div>

        <div className="modal-body share-body">
          {!signedIn ? (
            <div className="share-empty">
              <Lock size={20} />
              <p>Sign in to share this project. Projects are shared from your cloud library.</p>
              <button className="btn-primary-sm" onClick={onRequireSignIn}>Sign in</button>
            </div>
          ) : !projectId ? (
            <div className="share-empty">
              <AlertCircle size={20} />
              <p>Save this project to your library first (File → Project Library → Save). Once it has synced to the cloud you can share it.</p>
            </div>
          ) : loading ? (
            <div className="share-empty"><Loader2 size={20} className="spin" /> Loading…</div>
          ) : (
            <>
              {error && <div className="form-error-banner"><AlertCircle size={13} /><span>{error}</span></div>}
              {notice && <div className="form-success-banner"><Check size={13} /><span>{notice}</span></div>}

              <div className="share-tabs" role="tablist">
                {([
                  ['people', 'People', <UserPlus size={13} key="i" />],
                  ['links', 'Links', <Link2 size={13} key="i" />],
                  ...(canManage ? [['requests', `Requests${pendingCount ? ` (${pendingCount})` : ''}`, <Inbox size={13} key="i" />], ['activity', 'Activity', <History size={13} key="i" />]] : [])
                ] as [Tab, string, React.ReactNode][]).map(([id, label, icon]) => (
                  <button key={id} role="tab" aria-selected={tab === id} className={`share-tab ${tab === id ? 'active' : ''}`} onClick={() => setTab(id)}>
                    {icon}<span>{label}</span>
                  </button>
                ))}
              </div>

              {tab === 'people' && (
                <section className="share-section">
                  {canManage && (
                    <form className="share-invite" onSubmit={e => { e.preventDefault(); if (email.trim()) void run(() => inviteCollaborator(projectId, email.trim(), inviteRole), `Shared with ${email.trim()}. If they have no account yet, it is waiting for them when they sign up with that email.`).then(() => setEmail('')); }}>
                      <input type="email" required placeholder="Add people by email" value={email} onChange={e => setEmail(e.target.value)} aria-label="Email address" />
                      <select value={inviteRole} onChange={e => setInviteRole(e.target.value as CollaboratorRole)} aria-label="Role">
                        <option value="VIEWER">Viewer</option>
                        <option value="EDITOR">Editor</option>
                      </select>
                      <button className="btn-primary-sm" disabled={busy || !email.trim()} type="submit">Share</button>
                    </form>
                  )}
                  <div className="share-subtitle">People with access</div>
                  <ul className="share-people">
                    {people.map(p => (
                      <li key={`${p.kind}-${p.id ?? p.user_id}`} className="share-person">
                        <div className="share-avatar" aria-hidden="true">{(p.full_name || p.email || '?').slice(0, 1).toUpperCase()}</div>
                        <div className="share-person-main">
                          <div className="share-person-name">{p.full_name || p.email}{p.pending && <span className="share-chip">invite pending</span>}</div>
                          <div className="share-person-sub">{p.full_name ? p.email : ''}{p.kind === 'collaborator' ? ` · last opened ${ago(p.last_opened_at)}` : p.kind === 'org' ? ' · from the firm' : ''}</div>
                        </div>
                        {p.kind === 'collaborator' && canManage ? (
                          <>
                            <select value={p.role} disabled={busy} aria-label={`Role for ${p.email}`} onChange={e => void run(() => updateCollaborator(p.id!, e.target.value as CollaboratorRole), 'Role changed.')}>
                              <option value="VIEWER">Viewer</option>
                              <option value="EDITOR">Editor</option>
                            </select>
                            <button className="icon-btn-xs" title="Remove access" aria-label={`Remove ${p.email}`} disabled={busy}
                              onClick={() => { if (confirm(`Remove ${p.email}? They lose access straight away.`)) void run(() => removeCollaborator(p.id!), `${p.email} removed.`); }}>
                              <Trash2 size={13} />
                            </button>
                          </>
                        ) : (
                          <span className="share-role">{ROLE_LABEL[p.role] ?? p.role}</span>
                        )}
                      </li>
                    ))}
                  </ul>
                  {isOwner && (
                    <label className="checkbox-label share-toggle">
                      <input type="checkbox" checked={editorsCanShare} disabled={busy} onChange={e => void run(() => setEditorsCanShare(projectId, e.target.checked))} />
                      <span>Editors can share with others</span>
                    </label>
                  )}
                  {!canManage && <p className="share-hint">Only the owner{editorsCanShare ? ', firm admins and editors' : ' and firm admins'} can change who has access.</p>}
                </section>
              )}

              {tab === 'links' && (
                <section className="share-section">
                  <div className="share-subtitle">General access</div>
                  <div className="share-general">
                    {linkAccess === 'restricted' ? <Lock size={16} /> : <Globe size={16} className="text-emerald" />}
                    {canManage ? (
                      <select value={linkAccess} disabled={busy} aria-label="General access" onChange={e => void run(() => setLinkAccess(projectId, e.target.value as LinkAccess))}>
                        {(Object.keys(LINK_ACCESS_LABEL) as LinkAccess[]).map(k => <option key={k} value={k}>{LINK_ACCESS_LABEL[k]}</option>)}
                      </select>
                    ) : <span>{LINK_ACCESS_LABEL[linkAccess]}</span>}
                  </div>
                  <p className="share-hint">Editing always needs a signed-in account with Editor access. A link can never give more than this setting allows.</p>

                  <div className="share-row">
                    <span className="share-hint" style={{ flex: 1 }}>Link for people who already have access:</span>
                    <button className="btn-secondary-sm" onClick={() => copy(projectUrl(projectId), 'app')}>{copied === 'app' ? <Check size={13} /> : <Copy size={13} />} Copy app link</button>
                  </div>

                  {canManage && (
                    <>
                      <div className="share-subtitle">View links ({links.filter(l => !l.revoked_at).length} active)</div>
                      <form className="share-newlink" onSubmit={e => {
                        e.preventDefault();
                        void run(async () => {
                          const r = await createShareLink({ projectId, label: newLabel.trim(), access: newAccess, mode: newMode, expiresAt: newExpiry ? new Date(newExpiry + 'T23:59:59').toISOString() : null, showCoordinates: newShowCoords });
                          await copy(shareUrl(r.token), r.id);
                        }, linkAccess === 'restricted' ? 'Link created and copied. General access is Restricted, so people opening it will be asked to request access until you change it above.' : 'Link created and copied.');
                        setNewLabel('');
                      }}>
                        <input placeholder="Label, e.g. Ma Dad" value={newLabel} onChange={e => setNewLabel(e.target.value)} aria-label="Link label" maxLength={120} />
                        <select value={newAccess} onChange={e => setNewAccess(e.target.value as 'view' | 'view_request_edit')} aria-label="Link access">
                          <option value="view">View only</option>
                          <option value="view_request_edit">View + request edit</option>
                        </select>
                        <select value={newMode} onChange={e => setNewMode(e.target.value as 'live' | 'snapshot')} aria-label="Live or snapshot">
                          <option value="live">Live (follows edits)</option>
                          <option value="snapshot">Snapshot (as it is now)</option>
                        </select>
                        <input type="date" value={newExpiry} onChange={e => setNewExpiry(e.target.value)} aria-label="Expiry date (optional)" title="Expiry date (optional)" />
                        <label className="checkbox-label"><input type="checkbox" checked={newShowCoords} onChange={e => setNewShowCoords(e.target.checked)} /><span>Show real coordinates</span></label>
                        <button className="btn-primary-sm" type="submit" disabled={busy}><Link2 size={13} /> Create link</button>
                      </form>
                      <ul className="share-links">
                        {links.map(l => (
                          <li key={l.id} className={`share-link ${l.revoked_at ? 'revoked' : ''}`}>
                            <div className="share-person-main">
                              <div className="share-person-name">
                                {l.label || 'Untitled link'}
                                {l.kind === 'compare' && <span className="share-chip">compare</span>}
                                {l.revoked_at && <span className="share-chip">withdrawn</span>}
                                {!l.revoked_at && l.expires_at && Date.parse(l.expires_at) < Date.now() && <span className="share-chip">expired</span>}
                              </div>
                              <div className="share-person-sub">
                                {l.access === 'view' ? 'View only' : 'View + request edit'} · {l.mode} · {l.show_coordinates ? 'coordinates shown' : 'coordinates hidden'}
                                {l.expires_at ? ` · until ${new Date(l.expires_at).toLocaleDateString('en-GB')}` : ''} · <Eye size={11} /> {l.view_count} · last {ago(l.last_viewed_at)}
                              </div>
                            </div>
                            {!l.revoked_at && (
                              <>
                                <button className="icon-btn-xs" title="Copy link" aria-label={`Copy link ${l.label}`} onClick={() => copy(shareUrl(l.token), l.id)}>{copied === l.id ? <Check size={13} /> : <Copy size={13} />}</button>
                                <button className="icon-btn-xs" title="Withdraw link" aria-label={`Withdraw link ${l.label}`} disabled={busy}
                                  onClick={() => { if (confirm(`Withdraw "${l.label || 'this link'}"? Anyone using it will see "restricted" straight away.`)) void run(() => revokeShareLink(l.id), 'Link withdrawn.'); }}>
                                  <Trash2 size={13} />
                                </button>
                              </>
                            )}
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                </section>
              )}

              {tab === 'requests' && canManage && (
                <section className="share-section">
                  {requests.length === 0 ? <p className="share-hint">No pending requests.</p> : (
                    <ul className="share-people">
                      {requests.map(r => (
                        <li key={r.id} className="share-request">
                          <div className="share-person-main">
                            <div className="share-person-name">{r.requester_name || r.requester_email} asks for <strong>{r.requested_role === 'EDITOR' ? 'edit' : 'view'}</strong> access</div>
                            <div className="share-person-sub">{r.requester_email} · {ago(r.created_at)}</div>
                            {r.message && <blockquote className="share-quote">{r.message}</blockquote>}
                          </div>
                          <div className="share-request-actions">
                            <button className="btn-primary-sm" disabled={busy} onClick={() => void run(() => decideAccessRequest(r.id, 'APPROVED', 'VIEWER'), `${r.requester_email} can now view.`).then(() => onRequestsChanged?.())}>Approve as Viewer</button>
                            <button className="btn-primary-sm" disabled={busy} onClick={() => void run(() => decideAccessRequest(r.id, 'APPROVED', 'EDITOR'), `${r.requester_email} can now edit.`).then(() => onRequestsChanged?.())}>Approve as Editor</button>
                            <button className="btn-secondary-sm" disabled={busy} onClick={() => void run(() => decideAccessRequest(r.id, 'DENIED'), 'Request denied.').then(() => onRequestsChanged?.())}>Deny</button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              )}

              {tab === 'activity' && canManage && (
                <section className="share-section">
                  {activity.length === 0 ? <p className="share-hint">Nothing yet.</p> : (
                    <ol className="share-activity">
                      {activity.map(a => (
                        <li key={a.id}><span className="share-activity-when">{ago(a.created_at)}</span> {describeActivity(a)}</li>
                      ))}
                    </ol>
                  )}
                </section>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default ShareDialog;
