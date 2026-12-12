// 🔐 The server can run commands and type keys, so only its own page may open the WebSocket:
// the Host must be one we serve (blocks DNS rebinding), the Origin must match it (blocks other
// sites in the same browser), and the per-process token proves the client loaded our page.
import { timingSafeEqual } from 'node:crypto';

export interface UpgradeRequest {
  host: string | undefined;
  origin: string | undefined;
  url: string | undefined;
}

export interface UpgradeExpectation {
  port: number;
  token: string;
  allowedHosts: readonly string[];
}

const TOKEN_PLACEHOLDER = '<meta name="stadia-token" content="">';

function tokensMatch(candidate: string, token: string): boolean {
  const candidateBytes = Buffer.from(candidate);
  const tokenBytes = Buffer.from(token);
  return candidateBytes.length === tokenBytes.length && timingSafeEqual(candidateBytes, tokenBytes);
}

export function upgradeRejection(request: UpgradeRequest, expected: UpgradeExpectation): string | null {
  const allowed = expected.allowedHosts.map((host) => `${host}:${expected.port}`);
  if (request.host === undefined || !allowed.includes(request.host)) {
    return `Host "${request.host ?? ''}" is not allowed`;
  }
  if (request.origin === undefined) {
    return 'Missing Origin header';
  }
  const expectedOrigin = `http://${request.host}`;
  if (request.origin !== expectedOrigin) {
    return `Origin "${request.origin}" does not match ${expectedOrigin}`;
  }
  const token = new URL(request.url ?? '/', expectedOrigin).searchParams.get('token');
  if (token === null || !tokensMatch(token, expected.token)) {
    return 'Missing or invalid token';
  }
  return null;
}

export function injectToken(html: string, token: string): string {
  if (!html.includes(TOKEN_PLACEHOLDER)) {
    throw new Error('index.html is missing the stadia-token placeholder meta tag');
  }
  return html.replace(TOKEN_PLACEHOLDER, `<meta name="stadia-token" content="${token}">`);
}
