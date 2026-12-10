import React, { useEffect, useState } from 'react';
import { Bot, Copy, Unplug } from 'lucide-react';
import { supabase } from '../../lib/supabase';

/**
 * Profile section: the SealedPlan MCP server address, and the AI apps (OAuth clients)
 * the user has approved, with a Disconnect button for each.
 */

interface Grant {
  client: { client_id?: string; client_name?: string } & Record<string, unknown>;
  scopes: string[];
  granted_at: string;
}

export const MCP_URL = typeof window !== 'undefined' ? `${window.location.origin}/api/mcp` : '/api/mcp';

export const ConnectedAiApps: React.FC = () => {
  const [grants, setGrants] = useState<Grant[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  async function load() {
    if (!supabase) return;
    const { data, error: err } = await supabase.auth.oauth.listGrants();
    if (err) {
      // The OAuth server is off on this project, so there is nothing to list.
      setGrants([]);
      return;
    }
    setGrants((data as unknown as Grant[]) || []);
  }

  useEffect(() => { void load(); }, []);

  async function revoke(clientId: string) {
    if (!supabase) return;
    setError(null);
    const { error: err } = await supabase.auth.oauth.revokeGrant({ clientId });
    if (err) setError(err.message);
    await load();
  }

  async function copyUrl() {
    try {
      await navigator.clipboard.writeText(MCP_URL);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch { /* clipboard blocked */ }
  }

  return (
    <div className="connected-ai-apps" style={{ padding: '12px 16px', borderTop: '1px solid var(--border-subtle)' }}>
      <h4 style={{ display: 'flex', alignItems: 'center', gap: 6, margin: '0 0 6px', fontSize: 13 }}>
        <Bot size={15} aria-hidden /> Connected AI apps
      </h4>
      <p style={{ margin: '0 0 8px', fontSize: 12, color: 'var(--text-muted)' }}>
        Add SealedPlan as a connector in Claude, ChatGPT, Cursor or another MCP app with this address. You approve each app once.
      </p>
      <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 10 }}>
        <code style={{ flex: 1, fontSize: 12, padding: '6px 8px', background: 'var(--bg-input)', borderRadius: 6, overflowX: 'auto' }}>{MCP_URL}</code>
        <button type="button" className="btn-secondary-sm" onClick={copyUrl} aria-label="Copy MCP server address">
          <Copy size={13} /> <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      {grants && grants.length === 0 && (
        <p style={{ margin: 0, fontSize: 12, color: 'var(--text-dim)' }}>No AI apps connected.</p>
      )}
      {grants && grants.length > 0 && (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 6 }}>
          {grants.map(g => (
            <li key={g.client.client_id || g.granted_at} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, fontSize: 12 }}>
              <span>
                <strong>{g.client.client_name || 'AI app'}</strong>
                <span style={{ color: 'var(--text-dim)' }}> · since {new Date(g.granted_at).toLocaleDateString('en-GB')}</span>
              </span>
              {g.client.client_id && (
                <button type="button" className="btn-secondary-sm" onClick={() => revoke(String(g.client.client_id))}>
                  <Unplug size={13} /> <span>Disconnect</span>
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {error && <p role="alert" style={{ color: 'var(--rose)', fontSize: 12 }}>{error}</p>}
    </div>
  );
};
