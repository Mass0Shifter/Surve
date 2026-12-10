import { createClient, SupabaseClient, User } from '@supabase/supabase-js';
import type { Req } from '../server.js';

/**
 * Auth for the MCP endpoint.
 *
 * Agents sign in through Supabase Auth's OAuth 2.1 server (or send a normal
 * Supabase session token). Either way the bearer is a Supabase access token,
 * so we hand it straight to a user-scoped client: every query runs under the
 * caller's RLS, and the service-role key is never used here.
 */

export interface McpAuth {
  user: User;
  /** Supabase client that acts as the caller (RLS applies). */
  db: SupabaseClient;
  /** OAuth client id when the token came from an agent connection. */
  clientId?: string;
}

function supabaseUrl(): string | undefined {
  return process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
}

function anonKey(): string | undefined {
  return process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY;
}

export function authConfigured(): boolean {
  return !!(supabaseUrl() && anonKey());
}

/** Issuer the MCP client should sign in with (Supabase Auth). */
export function authorizationServer(): string | null {
  const url = supabaseUrl();
  return url ? `${url.replace(/\/$/, '')}/auth/v1` : null;
}

export function bearerToken(req: Req): string | null {
  const header = req.headers['authorization'] || '';
  const value = Array.isArray(header) ? header[0] : header;
  const m = /^Bearer\s+(.+)$/i.exec(value.trim());
  return m ? m[1].trim() : null;
}

function jwtClaims(token: string): Record<string, unknown> {
  try {
    const part = token.split('.')[1] || '';
    return JSON.parse(Buffer.from(part, 'base64url').toString('utf8')) as Record<string, unknown>;
  } catch {
    return {};
  }
}

/** Returns the caller, or null if the token is missing, expired or invalid. */
export async function authenticate(req: Req): Promise<McpAuth | null> {
  const token = bearerToken(req);
  const url = supabaseUrl();
  const key = anonKey();
  if (!token || !url || !key) return null;

  const db = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { Authorization: `Bearer ${token}` } }
  });
  // getUser() asks Supabase Auth to validate the token (signature, expiry, revoked session).
  const { data, error } = await db.auth.getUser(token);
  if (error || !data.user) return null;

  const claims = jwtClaims(token);
  const clientId = typeof claims.client_id === 'string' ? claims.client_id : undefined;
  return { user: data.user, db, clientId };
}
