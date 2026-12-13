import React, { useState } from 'react';
import { Lock, X, Send, Check, AlertCircle } from 'lucide-react';
import { CollaboratorRole, requestAccess, rememberPendingRequest } from '../../engine/sharing/sharingApi';

export interface RequestAccessDialogProps {
  isOpen: boolean;
  onClose: () => void;
  /** A cloud project id or a share-link token. */
  target: string | null;
  /** The project title, only when the user can already see it (e.g. a viewer asking to edit). */
  knownTitle?: string;
  defaultRole?: CollaboratorRole;
  signedIn: boolean;
  onRequireSignIn: () => void;
}

/**
 * "You need access" screen for /app/?project=<id> without access, and "Request edit access"
 * for viewers. The project title is never shown before approval unless the user can already see it.
 */
export const RequestAccessDialog: React.FC<RequestAccessDialogProps> = ({ isOpen, onClose, target, knownTitle, defaultRole = 'VIEWER', signedIn, onRequireSignIn }) => {
  const [role, setRole] = useState<CollaboratorRole>(defaultRole);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  if (!isOpen || !target) return null;

  const send = async () => {
    if (!signedIn) {
      rememberPendingRequest({ target, role, message, returnTo: window.location.pathname + window.location.search });
      onRequireSignIn();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await requestAccess(target, role, message.trim());
      setSent(true);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true" aria-label="Request access">
      <div className="modal-content share-modal" style={{ width: 'min(440px, 96vw)' }}>
        <div className="modal-header">
          <div className="modal-title"><Lock size={16} className="text-emerald" /><span>{knownTitle ? `Request edit access to “${knownTitle}”` : 'You need access'}</span></div>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><X size={16} /></button>
        </div>
        <div className="modal-body share-body">
          {sent ? (
            <div className="share-empty">
              <Check size={22} className="text-emerald" />
              <p>Request sent. The owner will see it in their Share dialog. You will see the project in your library under “Shared with me” once they approve.</p>
              <button className="btn-primary-sm" onClick={onClose}>Done</button>
            </div>
          ) : (
            <>
              {!knownTitle && <p className="share-hint">This project is private. Ask the owner for access; they will see your name and email and your note.</p>}
              {error && <div className="form-error-banner"><AlertCircle size={13} /><span>{error}</span></div>}
              {!knownTitle && (
                <div className="share-general">
                  <span className="share-hint" style={{ flex: 1 }}>Access you need</span>
                  <select value={role} onChange={e => setRole(e.target.value as CollaboratorRole)} aria-label="Access you need">
                    <option value="VIEWER">View</option>
                    <option value="EDITOR">Edit</option>
                  </select>
                </div>
              )}
              <textarea
                className="share-textarea"
                rows={3}
                maxLength={500}
                placeholder="Note to the owner (optional)"
                value={message}
                onChange={e => setMessage(e.target.value)}
                aria-label="Note to the owner"
              />
              <div className="share-row" style={{ justifyContent: 'flex-end' }}>
                <button className="btn-secondary-sm" onClick={onClose}>Cancel</button>
                <button className="btn-primary-sm" disabled={busy} onClick={() => void send()}>
                  <Send size={13} /> {signedIn ? 'Request access' : 'Sign in to request access'}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default RequestAccessDialog;
