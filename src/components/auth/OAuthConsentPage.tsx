import React, { useEffect, useState } from 'react';
import { ShieldCheck, Bot, AlertTriangle, Loader2 } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { initAuth } from '../../engine/auth/authEngine';
import { UserProfile } from '../../engine/auth/authTypes';
import { AuthModal } from './AuthModal';

/**
 * OAuth consent screen for AI agents (MCP clients such as Claude or ChatGPT).
 *
 * Supabase Auth's OAuth 2.1 server sends the user here with ?authorization_id=…
 * (Authentication → OAuth Server → Authorization path). The user signs in if
 * needed, sees which app is asking, and approves or denies. Supabase then
 * redirects back to the agent with a code (or an access_denied error).
 */

type Details = {
  authorization_id: string;
  redirect_uri: string;
  client: { client_id?: string; client_name?: string; client_uri?: string; logo_uri?: string } & Record<string, unknown>;
  user: { id: string; email: string };
  scope: string;
};

export function getOAuthAuthorizationId(): string | null {
  if (typeof window === 'undefined') return null;
  return new URLSearchParams(window.location.search).get('authorization_id');
}

const ACCESS = [
  'See your name, SURCON number, plan and firms',
  'Read your cloud projects, beacons and plots',
  'Create and edit projects, beacons and plots (it must ask you before deleting anything)',
  'Run survey calculations and make CAD files and unsealed draft plans'
];

export const OAuthConsentPage: React.FC<{ authorizationId: string }> = ({ authorizationId }) => {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [details, setDetails] = useState<Details | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'approve' | 'deny' | null>(null);

  useEffect(() => {
    initAuth()
      .then(u => setUser(u))
      .catch(() => setUser(null))
      .finally(() => setCheckingSession(false));
  }, []);

  useEffect(() => {
    if (!user || !supabase) return;
    let cancelled = false;
    supabase.auth.oauth.getAuthorizationDetails(authorizationId).then(({ data, error: err }) => {
      if (cancelled) return;
      if (err || !data) {
        setError(err?.message || 'This sign-in request was not found or has expired. Start the connection again from your AI app.');
        return;
      }
      if ('redirect_url' in data && !('authorization_id' in data)) {
        window.location.href = data.redirect_url; // already approved before
        return;
      }
      setDetails(data as unknown as Details);
    });
    return () => { cancelled = true; };
  }, [user, authorizationId]);

  async function decide(approve: boolean) {
    if (!supabase) return;
    setBusy(approve ? 'approve' : 'deny');
    setError(null);
    const fn = approve ? supabase.auth.oauth.approveAuthorization : supabase.auth.oauth.denyAuthorization;
    const { data, error: err } = await fn.call(supabase.auth.oauth, authorizationId, { skipBrowserRedirect: true });
    if (err || !data?.redirect_url) {
      setBusy(null);
      setError(err?.message || 'Could not complete the request. Please try again.');
      return;
    }
    window.location.href = data.redirect_url;
  }

  const appName = details?.client.client_name || 'An AI app';
  let redirectHost = '';
  try { redirectHost = details ? new URL(details.redirect_uri).host : ''; } catch { /* ignore */ }

  return (
    <div className="oauth-consent">
      <div className="oauth-consent-card" role="main">
        <div className="oauth-consent-brand">
          <img src="/icons/icon.svg" alt="" width={36} height={36} />
          <span>SealedPlan</span>
        </div>

        {!supabase && <p className="oauth-consent-error"><AlertTriangle size={16} /> Online accounts are not configured on this server.</p>}

        {supabase && (checkingSession || (user && !details && !error)) && (
          <p className="oauth-consent-muted"><Loader2 size={16} className="spin" /> Loading…</p>
        )}

        {supabase && !checkingSession && !user && (
          <>
            <h1>Sign in to connect an AI app</h1>
            <p className="oauth-consent-muted">An AI app wants to use SealedPlan on your behalf. Sign in first, then you can approve or deny it.</p>
            <AuthModal isOpen onClose={() => { /* stays on this page */ }} onAuthSuccess={u => setUser(u)} />
          </>
        )}

        {details && (
          <>
            <div className="oauth-consent-app">
              {details.client.logo_uri
                ? <img src={String(details.client.logo_uri)} alt="" width={40} height={40} referrerPolicy="no-referrer" />
                : <Bot size={40} aria-hidden />}
              <div>
                <h1>{appName} wants to use your SealedPlan account</h1>
                {redirectHost && <p className="oauth-consent-muted">It will return you to <strong>{redirectHost}</strong></p>}
              </div>
            </div>

            <p>Signed in as <strong>{details.user.email}</strong>. If you approve, it will be able to:</p>
            <ul className="oauth-consent-list">
              {ACCESS.map(a => <li key={a}><ShieldCheck size={15} aria-hidden /> {a}</li>)}
            </ul>
            <p className="oauth-consent-muted">
              It cannot pay for plans, manage your firm's members, or seal and sign plans. Only approve apps you trust.
              You can disconnect it later from Profile → Connected AI apps.
            </p>

            <div className="oauth-consent-actions">
              <button type="button" className="btn-secondary" disabled={!!busy} onClick={() => decide(false)}>
                {busy === 'deny' ? 'Denying…' : 'Deny'}
              </button>
              <button type="button" className="btn-primary" disabled={!!busy} onClick={() => decide(true)}>
                {busy === 'approve' ? 'Approving…' : `Allow ${appName}`}
              </button>
            </div>
          </>
        )}

        {error && <p className="oauth-consent-error" role="alert"><AlertTriangle size={16} /> {error}</p>}
      </div>
    </div>
  );
};

export default OAuthConsentPage;
