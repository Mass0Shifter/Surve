import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { Req, Res } from './_lib/server.js';
import { appOrigin } from './_lib/server.js';
import { authConfigured, authenticate } from './_lib/mcp/auth.js';
import { registerTools } from './_lib/mcp/tools.js';
import { registerProjectTools } from './_lib/mcp/projectTools.js';
import { registerShareTools } from './_lib/mcp/shareTools.js';

/**
 * SealedPlan MCP server (Streamable HTTP, stateless, JSON responses).
 * URL: https://<app>/api/mcp
 *
 * Every request must carry a Supabase access token (from the Supabase OAuth 2.1
 * server when an agent connects, or a normal session token). Unauthenticated
 * requests get a 401 pointing at the protected-resource metadata, which tells the
 * client to sign in with Supabase Auth.
 */

const INSTRUCTIONS = `SealedPlan is a land-survey and cadastral plan app for Nigerian surveyors.
Coordinates are grid eastings/northings in metres on the Minna datum (Nigerian belts West 4.5°, Mid 8.5°, East 12.5°).
Bearings are whole-circle bearings from grid north; give them as decimal degrees or {d, m, s}.
Start with whoami. Calculation tools are free; CAD and PDF exports need a Pro or Firm plan.
Never invent surveyor names, SURCON numbers, owners or beacon coordinates: ask the user.
PDFs made here are unsealed drafts; the surveyor seals plans in the app.
Sharing (share_project, create_share_link, set_link_access, decide_access_request…) changes who can see the user's work: confirm each step with the user.`;

function setCors(res: Res): void {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, Accept, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID');
  res.setHeader('Access-Control-Expose-Headers', 'WWW-Authenticate, Mcp-Session-Id');
}

function rpcError(res: Res, status: number, message: string, extraHeaders: Record<string, string> = {}): void {
  for (const [k, v] of Object.entries(extraHeaders)) res.setHeader(k, v);
  res.setHeader('Cache-Control', 'no-store');
  res.status(status).json({ jsonrpc: '2.0', error: { code: -32000, message }, id: null });
}

export default async function handler(req: Req, res: Res): Promise<void> {
  setCors(res);
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }

  if (!authConfigured()) {
    rpcError(res, 503, 'Sign-in is not configured on this server yet.');
    return;
  }

  const resourceMetadata = `${appOrigin(req)}/.well-known/oauth-protected-resource/api/mcp`;
  const auth = await authenticate(req);
  if (!auth) {
    rpcError(res, 401, 'Sign in to SealedPlan to use this server.', {
      'WWW-Authenticate': `Bearer resource_metadata="${resourceMetadata}"`
    });
    return;
  }

  // Stateless mode: there is no server-to-client stream to hold open.
  if (req.method !== 'POST') {
    rpcError(res, 405, 'Method not allowed. Send JSON-RPC requests with POST.', { Allow: 'POST, OPTIONS' });
    return;
  }

  const server = new McpServer(
    { name: 'sealedplan', title: 'SealedPlan', version: '1.0.0' },
    { instructions: INSTRUCTIONS }
  );
  registerTools(server, auth);
  registerProjectTools(server, auth);
  registerShareTools(server, auth, appOrigin(req));

  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  res.on('close', () => {
    void transport.close();
    void server.close();
  });

  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (err) {
    console.error('mcp error', err);
    if (!res.headersSent) rpcError(res, 500, 'Unexpected server error');
  }
}
