import type { Req, Res } from './_lib/server.js';
import { appOrigin } from './_lib/server.js';
import { authorizationServer } from './_lib/mcp/auth.js';

/**
 * OAuth 2.0 Protected Resource Metadata (RFC 9728) for the MCP endpoint.
 * Served at /.well-known/oauth-protected-resource and
 * /.well-known/oauth-protected-resource/api/mcp (rewrites in vercel.json).
 * It tells MCP clients to sign in with SealedPlan's Supabase Auth (OAuth 2.1 server).
 */
export default function handler(req: Req, res: Res): void {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Mcp-Protocol-Version');
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }
  const issuer = authorizationServer();
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.status(issuer ? 200 : 503).json({
    resource: `${appOrigin(req)}/api/mcp`,
    authorization_servers: issuer ? [issuer] : [],
    bearer_methods_supported: ['header'],
    resource_name: 'SealedPlan'
  });
}
