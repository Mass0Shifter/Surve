import { inject } from '@vercel/analytics';
import { injectSpeedInsights } from '@vercel/speed-insights';

/**
 * Vercel Web Analytics + Speed Insights. Cookie-free, no third-party host:
 * the scripts load from /_vercel/* on our own domain, so the CSP stays 'self'.
 * Skipped on localhost and inside the desktop builds (Tauri / Electron), where
 * /_vercel/* does not exist.
 */
export function startAnalytics(): void {
  if (typeof window === 'undefined') return;
  const { protocol, hostname } = window.location;
  if (!protocol.startsWith('http') || hostname === 'localhost' || hostname === '127.0.0.1' || hostname === 'tauri.localhost') return;
  inject({ mode: 'production' });
  injectSpeedInsights();
}
