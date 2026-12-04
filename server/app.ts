import express from 'express';
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import sonyCatalogJson from '../src/data/sonyCatalog.json' with { type: 'json' };

export const app = express();

app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '64kb' }));

function resolveSigningSecret(): string {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16) {
    return process.env.SESSION_SECRET.trim();
  }
  const g = globalThis as { __pfSignSecret?: string };
  if (g.__pfSignSecret) return g.__pfSignSecret;

  const serverSeeds = [
    process.env.VERCEL_DEPLOYMENT_ID,
    process.env.VERCEL_PROJECT_ID,
    process.env.VERCEL_GIT_COMMIT_SHA,
    process.env.VERCEL_URL,
    process.env.AWS_LAMBDA_FUNCTION_NAME,
    process.env.K_SERVICE,
    process.env.K_REVISION,
    process.env.GEMINI_API_KEY,
    process.env.TURNSTILE_SECRET_KEY,
    getArolinksApiToken(),
    process.env.APP_URL,
  ].filter(Boolean);

  if (serverSeeds.length > 0) {
    g.__pfSignSecret = crypto
      .createHash('sha256')
      .update(`pf-server-key-v2|${serverSeeds.join('|')}`)
      .digest('hex');
  } else {
    g.__pfSignSecret = crypto.randomBytes(32).toString('hex');
  }
  return g.__pfSignSecret;
}

const SERVER_SIGN_SECRET = resolveSigningSecret();

function hmacSign(data: string): string {
  return crypto
    .createHmac('sha256', SERVER_SIGN_SECRET)
    .update(data)
    .digest('base64url');
}

function hmacVerify(data: string, sig: string): boolean {
  if (!sig || sig.length > 128) return false;
  const expected = hmacSign(data);
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(sig, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  }
  return out;
}

function createSessionToken(): string {
  const exp = Date.now() + 12 * 3600 * 1000;
  const nonce = crypto.randomBytes(12).toString('base64url');
  const payload = `${exp}.${nonce}`;
  return `${payload}.${hmacSign(payload)}`;
}

function verifySessionToken(token: string | undefined): boolean {
  if (!token) return false;
  const parts = token.split('.');
  if (parts.length !== 3) return false;
  const [expStr, nonce, sig] = parts;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp < Date.now() || !nonce) return false;
  return hmacVerify(`${expStr}.${nonce}`, sig);
}

function buildSignedProxyUrl(baseRoute: '/api/net/hls-proxy' | '/api/net/subtitle', targetUrl: string): string {
  const exp = Date.now() + 18 * 3600 * 1000;
  const sig = hmacSign(`${targetUrl}|${exp}`);
  return `${baseRoute}?url=${encodeURIComponent(targetUrl)}&exp=${exp}&sig=${encodeURIComponent(sig)}`;
}

function verifySignedProxyUrl(targetUrl: string, expStr: string, sig: string): boolean {
  const exp = Number(expStr);
  if (!targetUrl || !Number.isFinite(exp) || exp < Date.now()) return false;
  return hmacVerify(`${targetUrl}|${exp}`, sig);
}

function sanitizeForwardedQuery(
  query: Record<string, unknown>,
  allowedKeys?: string[]
): string {
  const params = new URLSearchParams();
  for (const [k, rawVal] of Object.entries(query)) {
    if (!/^[a-zA-Z0-9_]{1,32}$/.test(k)) continue;
    if (allowedKeys && !allowedKeys.includes(k)) continue;
    const val = Array.isArray(rawVal) ? String(rawVal[0] ?? '') : String(rawVal ?? '');
    if (!val || val.length > 1024 || /[\r\n\0]/.test(val)) continue;
    params.set(k, val);
  }
  const str = params.toString();
  return str ? `?${str}` : '';
}

const CLONE_BLOCK_MESSAGE =
  'Apni hadd me raho — PRIMEFLIX aur iske APIs clone ya scrape nahi ho sakte. Unauthorized cloning is strictly blocked.';

const BLOCKED_BOT_UA_RE =
  /(gptbot|chatgpt-user|oai-searchbot|claudebot|claude-web|anthropic-ai|google-extended|google-cloudvertexbot|googleother|gemini-deep-research|ccbot|bytespider|perplexitybot|perplexity-user|amazonbot|omgilibot|meta-externalagent|meta-externalfetcher|facebookbot|applebot-extended|cohere-ai|diffbot|youbot|duckassistbot|mistralai|timpibot|imagesiftbot|petalbot|dataforseo|semrushbot|ahrefsbot|mj12bot|httrack|webcopier|sitesucker|cyotek|teleport|offline explorer|scrapy|headlesschrome|chromium-headless|puppeteer|playwright|selenium|phantomjs|python-requests|python-urllib|python\/|aiohttp|httpx|go-http-client|libwww-perl|curl\/|curl_cffi|wget\/|aria2|node-fetch|undici|axios\/|got\/|got-scraping|tls-client|superagent|postmanruntime|insomnia|httpie|firecrawl|crawl4ai|jina\.ai|browserbase|browserless|steel-browser|apify|brightdata|zyte|scrapingbee|scrapingant|zenrows|cypress|nightmare|mechanize|colly|nutch|heritrix|ia_archiver|archive\.org_bot|saveweb2zip|beautifulsoup|cheerio|jsdom|urlbox|microlink|wkhtmltopdf|okhttp|restsharp|guzzlehttp|ruby\/)/i;

const RESTRICTED_SOURCE_PATH_RE =
  /^\/(?:\.env|\.git|server(?:\/|$)|server\.ts$|package(?:-lock)?\.json$|bun\.lock$|tsconfig\.json$|vite\.config\.ts$|api\/index\.ts$)/i;

function isAuthorizedDeploymentHost(rawHost: string): boolean {
  const host = String(rawHost || '').toLowerCase().split(',')[0].trim().split(':')[0];
  if (!host) return false;
  if (host === 'localhost' || host === '127.0.0.1' || host === '::1') return true;
  if (
    host === 'primeverse.eu.cc' ||
    host.endsWith('.primeverse.eu.cc') ||
    host === 'primeflixxo.vercel.app' ||
    host.endsWith('.primeflixxo.vercel.app') ||
    /^primeflixxo-[a-z0-9-]+\.vercel\.app$/i.test(host)
  ) {
    return true;
  }
  if (host.includes('pj5vo7k6zix62r4qmmvslf')) {
    return true;
  }
  const extraRaw = String(process.env.ALLOWED_HOSTS || '').trim();
  if (extraRaw) {
    const allowed = extraRaw
      .split(',')
      .map((h) => h.trim().toLowerCase().replace(/^https?:\/\//, '').split('/')[0])
      .filter(Boolean);
    if (allowed.some((a) => host === a || host.endsWith(`.${a}`))) {
      return true;
    }
  }
  return false;
}

function isValidTurnstileTokenFormat(token: string): boolean {
  return /^[01]\.[A-Za-z0-9_.-]{40,4096}$/.test(token);
}

function issueSessionCookieIfMissing(req: express.Request, res: express.Response): void {
  const cookies = parseCookies(req.headers.cookie);
  if (!verifySessionToken(cookies.pf_sid)) {
    const isHttps = req.secure || req.get('x-forwarded-proto') === 'https';
    res.cookie('pf_sid', createSessionToken(), {
      httpOnly: true,
      secure: isHttps,
      sameSite: isHttps ? 'none' : 'lax',
      ...(isHttps ? { partitioned: true } : {}),
      maxAge: 12 * 3600 * 1000,
      path: '/',
    });
  }
}

function getTurnstileSecret(): string {
  return (process.env.TURNSTILE_SECRET_KEY || '').trim();
}

function getArolinksApiToken(): string {
  const candidates = [
    process.env.AROLINKS_API_TOKEN,
    process.env.AROLINKS_API_KEY,
    process.env.AROLINKS_TOKEN,
    process.env.AROLINKS_KEY,
    process.env.AROLINKS_API,
    process.env.GET_KEY_API_TOKEN,
  ];
  for (const raw of candidates) {
    const val = String(raw || '').trim();
    if (!val) continue;
    if (/^https?:\/\//i.test(val)) {
      try {
        const parsed = new URL(val);
        const extracted = (
          parsed.searchParams.get('api') ||
          parsed.searchParams.get('token') ||
          parsed.searchParams.get('key') ||
          ''
        ).trim();
        if (extracted) return extracted;
      } catch {
        // fall through
      }
    }
    return val;
  }
  return '';
}

function getClientIpPrefix(req: express.Request): string {
  const raw = String(req.ip || req.socket.remoteAddress || '').split(',')[0].trim();
  if (!raw || raw === 'unknown') return 'unk';
  const clean = raw.startsWith('::ffff:') ? raw.slice(7) : raw;
  if (clean.includes('.')) {
    const octets = clean.split('.');
    return octets.length >= 3 ? `${octets[0]}.${octets[1]}.${octets[2]}` : clean;
  }
  return clean.split(':').slice(0, 3).join(':');
}

function clientFingerprint(ua: string, ipPrefix: string): string {
  return crypto
    .createHash('sha256')
    .update(`${ua || 'unknown'}|${ipPrefix}`)
    .digest('hex')
    .slice(0, 14);
}

function clientUaFingerprint(ua: string): string {
  return crypto
    .createHash('sha256')
    .update(`pfua|${ua || 'unknown'}`)
    .digest('hex')
    .slice(0, 14);
}

const usedReplayHashes = new Map<string, number>();

function consumeOnce(prefix: string, value: string, ttlMs = 15 * 60_000): boolean {
  if (!value) return false;
  const now = Date.now();
  if (usedReplayHashes.size > 5000) {
    for (const [k, exp] of usedReplayHashes) {
      if (now > exp) usedReplayHashes.delete(k);
    }
  }
  const digest = `${prefix}:${crypto.createHash('sha256').update(value).digest('hex').slice(0, 24)}`;
  const existingExp = usedReplayHashes.get(digest);
  if (existingExp && now < existingExp) {
    return false;
  }
  usedReplayHashes.set(digest, now + ttlMs);
  return true;
}

const VALID_SECTIONS = new Set(['net', 'primeanime', 'sony', 'desitv', 'spotify', 'study']);

function createHumanToken(ua: string): string {
  const exp = Date.now() + 8 * 3600 * 1000;
  const nonce = crypto.randomBytes(12).toString('base64url');
  const fp = clientUaFingerprint(ua);
  const payload = `${exp}.${nonce}.${fp}`;
  return `${payload}.${hmacSign(payload)}`;
}

function verifyHumanToken(token: string | undefined, ua: string): boolean {
  if (!token || token.length > 256) return false;
  const parts = token.split('.');
  if (parts.length !== 4) return false;
  const [expStr, nonce, fp, sig] = parts;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp < Date.now() || !nonce || !fp) return false;
  if (fp !== clientUaFingerprint(ua)) return false;
  return hmacVerify(`${expStr}.${nonce}.${fp}`, sig);
}

function setHumanCookie(res: express.Response, req: express.Request, token: string): void {
  const isHttps = req.secure || req.get('x-forwarded-proto') === 'https';
  res.cookie('pf_human', token, {
    httpOnly: true,
    secure: isHttps,
    sameSite: isHttps ? 'none' : 'lax',
    ...(isHttps ? { partitioned: true } : {}),
    maxAge: 8 * 3600 * 1000,
    path: '/',
  });
}

function parseUnlockedSections(
  token: string | undefined,
  ua: string
): Set<string> {
  const out = new Set<string>();
  if (!token || token.length > 320) return out;
  const parts = token.split('.');
  if (parts.length !== 4) return out;
  const [expStr, listStr, fp, sig] = parts;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp < Date.now() || !fp) return out;
  if (fp !== clientUaFingerprint(ua)) return out;
  if (!hmacVerify(`${expStr}.${listStr}.${fp}`, sig)) return out;
  for (const s of listStr.split(',')) {
    if (VALID_SECTIONS.has(s)) out.add(s);
  }
  return out;
}

function createSectionToken(sections: Set<string>, ua: string): string {
  const exp = Date.now() + 8 * 3600 * 1000;
  const listStr = Array.from(sections).filter((s) => VALID_SECTIONS.has(s)).sort().join(',') || 'none';
  const fp = clientUaFingerprint(ua);
  const payload = `${exp}.${listStr}.${fp}`;
  return `${payload}.${hmacSign(payload)}`;
}

function setSectionCookie(res: express.Response, req: express.Request, token: string): void {
  const isHttps = req.secure || req.get('x-forwarded-proto') === 'https';
  res.cookie('pf_sec', token, {
    httpOnly: true,
    secure: isHttps,
    sameSite: isHttps ? 'none' : 'lax',
    ...(isHttps ? { partitioned: true } : {}),
    maxAge: 4 * 3600 * 1000,
    path: '/',
  });
}

function hasSectionUnlock(req: express.Request, allowedSections: string[]): boolean {
  const ua = String(req.get('user-agent') || '');
  const cookies = parseCookies(req.headers.cookie);
  const cookieSet = parseUnlockedSections(cookies.pf_sec, ua);
  const headerSet = parseUnlockedSections(String(req.get('x-prime-section') || '').trim(), ua);
  return allowedSections.some((sec) => cookieSet.has(sec) || headerSet.has(sec));
}

function requiredSectionsForApiPath(fullPath: string): string[] | null {
  if (
    fullPath === '/api/net/streams' ||
    fullPath.startsWith('/api/net/movie/') ||
    fullPath === '/api/net/search' ||
    fullPath === '/api/net/movies'
  ) {
    return ['net', 'primeanime'];
  }
  if (
    fullPath.startsWith('/api/anime/detail') ||
    fullPath.startsWith('/api/anime/episodes') ||
    fullPath.startsWith('/api/anime/browse') ||
    fullPath.startsWith('/api/anime/search') ||
    fullPath.startsWith('/api/subanime/detail') ||
    fullPath.startsWith('/api/subanime/browse') ||
    fullPath.startsWith('/api/subanime/search')
  ) {
    return ['primeanime'];
  }
  if (fullPath.startsWith('/api/sony/episodes') || fullPath.startsWith('/api/sony/stream')) {
    return ['sony'];
  }
  if (fullPath.startsWith('/api/desitv/stream')) {
    return ['desitv'];
  }
  if (fullPath.startsWith('/api/music/browse') || fullPath.startsWith('/api/music/search')) {
    return ['spotify'];
  }
  return null;
}

function createHumanChallenge(ua: string, ipPrefix: string): string {
  const issuedAt = Date.now();
  const exp = issuedAt + 3 * 60 * 1000;
  const nonce = crypto.randomBytes(12).toString('base64url');
  const fp = clientFingerprint(ua, ipPrefix);
  const payload = `${issuedAt}.${exp}.${nonce}.${fp}`;
  return `${payload}.${hmacSign(payload)}`;
}

function verifyAndConsumeChallenge(
  challenge: string | undefined,
  ua: string,
  ipPrefix: string,
  minAgeMs = 350
): boolean {
  if (!challenge || challenge.length > 256) return false;
  const parts = challenge.split('.');
  if (parts.length !== 5) return false;
  const [issuedStr, expStr, nonce, fp, sig] = parts;
  const issuedAt = Number(issuedStr);
  const exp = Number(expStr);
  const now = Date.now();
  if (!Number.isFinite(issuedAt) || !Number.isFinite(exp) || exp < now || !nonce || !fp) {
    return false;
  }
  if (minAgeMs > 0 && now - issuedAt < minAgeMs) return false;
  if (fp !== clientFingerprint(ua, ipPrefix)) return false;
  if (!hmacVerify(`${issuedStr}.${expStr}.${nonce}.${fp}`, sig)) return false;
  return consumeOnce('chl', nonce, 4 * 60_000);
}

function createMediaTicket(sections: Set<string>, ua: string, _ipPrefix?: string): string {
  const exp = Date.now() + 8 * 3600 * 1000;
  const nonce = crypto.randomBytes(10).toString('base64url');
  const secStr = Array.from(sections).filter((s) => VALID_SECTIONS.has(s)).sort().join(',') || 'entry';
  const fp = clientUaFingerprint(ua);
  const payload = `${exp}.${nonce}.${secStr}.${fp}`;
  return `${payload}.${hmacSign(payload)}`;
}

function verifyMediaTicket(
  ticket: string | undefined,
  ua: string,
  _ipPrefix: string,
  requiredSection?: string
): boolean {
  if (!ticket || ticket.length > 360) return false;
  const parts = ticket.split('.');
  if (parts.length !== 5) return false;
  const [expStr, nonce, secStr, fp, sig] = parts;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp < Date.now() || !nonce || !secStr || !fp) return false;
  if (fp !== clientUaFingerprint(ua)) return false;
  if (!hmacVerify(`${expStr}.${nonce}.${secStr}.${fp}`, sig)) return false;
  if (requiredSection) {
    return secStr.split(',').includes(requiredSection);
  }
  return true;
}

function verifyPowNonce(challenge: string, powNonce: string): boolean {
  if (!challenge || !powNonce || powNonce.length > 16) return false;
  const digest = crypto.createHash('sha256').update(`${challenge}:${powNonce}`).digest();
  return digest[0] === 0;
}

function hasValidHumanShield(req: express.Request): boolean {
  const ua = String(req.get('user-agent') || '');
  const cookies = parseCookies(req.headers.cookie);
  if (verifyHumanToken(cookies.pf_human, ua)) return true;
  const headerToken = String(req.get('x-prime-shield') || '').trim();
  if (verifyHumanToken(headerToken, ua)) return true;
  return false;
}

const ACCESS_KEY_TTL_MS = 24 * 60 * 60 * 1000;

function uidHashOf(uid: string): string {
  return crypto.createHash('sha256').update(`pfuid|${uid}`).digest('hex').slice(0, 12);
}

function verifySignedUidToken(token: string | undefined): string {
  if (!token || token.length > 160) return '';
  const parts = token.split('.');
  if (parts.length !== 2) return '';
  const [uid, sig] = parts;
  if (!uid || !/^[A-Za-z0-9_-]{10,40}$/.test(uid)) return '';
  return hmacVerify(`uid|${uid}`, sig) ? uid : '';
}

function getOrCreateSignedUid(
  req: express.Request,
  res?: express.Response
): { uid: string; uidToken: string } {
  const cookies = parseCookies(req.headers.cookie);
  const fromCookie = verifySignedUidToken(cookies.pf_uid);
  const fromHeader = verifySignedUidToken(String(req.get('x-prime-uid') || '').trim());
  const existing = fromCookie || fromHeader;
  if (existing) {
    const uidToken = `${existing}.${hmacSign(`uid|${existing}`)}`;
    if (res && !fromCookie) {
      const isHttps = req.secure || req.get('x-forwarded-proto') === 'https';
      res.cookie('pf_uid', uidToken, {
        httpOnly: true,
        secure: isHttps,
        sameSite: isHttps ? 'none' : 'lax',
        ...(isHttps ? { partitioned: true } : {}),
        maxAge: 365 * 24 * 3600 * 1000,
        path: '/',
      });
    }
    return { uid: existing, uidToken };
  }
  const freshUid = crypto.randomBytes(12).toString('base64url');
  const uidToken = `${freshUid}.${hmacSign(`uid|${freshUid}`)}`;
  if (res) {
    const isHttps = req.secure || req.get('x-forwarded-proto') === 'https';
    res.cookie('pf_uid', uidToken, {
      httpOnly: true,
      secure: isHttps,
      sameSite: isHttps ? 'none' : 'lax',
      ...(isHttps ? { partitioned: true } : {}),
      maxAge: 365 * 24 * 3600 * 1000,
      path: '/',
    });
  }
  return { uid: freshUid, uidToken };
}

function createAccessKeyToken(
  uid: string,
  ua: string
): { token: string; expiresAt: number; keyId: string } {
  const expiresAt = Date.now() + ACCESS_KEY_TTL_MS;
  const keyId = `PF-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const uidHash = uidHashOf(uid);
  const fp = clientUaFingerprint(ua);
  const payload = `${expiresAt}.${keyId}.${uidHash}.${fp}`;
  return {
    token: `${payload}.${hmacSign(`ak|${payload}`)}`,
    expiresAt,
    keyId,
  };
}

function verifyAccessKeyToken(
  token: string | undefined,
  uid: string,
  ua: string
): { expiresAt: number; keyId: string; token: string } | null {
  if (!token || token.length > 320) return null;
  const parts = token.split('.');
  if (parts.length !== 5) return null;
  const [expStr, keyId, uidHash, fp, sig] = parts;
  const expiresAt = Number(expStr);
  if (!Number.isFinite(expiresAt) || expiresAt < Date.now() || !keyId || !uidHash || !fp) {
    return null;
  }
  if (fp !== clientUaFingerprint(ua)) return null;
  if (uid && uidHash !== uidHashOf(uid)) return null;
  const payload = `${expStr}.${keyId}.${uidHash}.${fp}`;
  if (!hmacVerify(`ak|${payload}`, sig)) return null;
  return { expiresAt, keyId, token };
}

function setAccessKeyCookie(res: express.Response, req: express.Request, token: string): void {
  const isHttps = req.secure || req.get('x-forwarded-proto') === 'https';
  res.cookie('pf_access_key', token, {
    httpOnly: true,
    secure: isHttps,
    sameSite: isHttps ? 'none' : 'lax',
    ...(isHttps ? { partitioned: true } : {}),
    maxAge: ACCESS_KEY_TTL_MS,
    path: '/',
  });
}

function setPendingKeyCookie(res: express.Response, req: express.Request, token: string): void {
  const isHttps = req.secure || req.get('x-forwarded-proto') === 'https';
  res.cookie('pf_pending_key', token, {
    httpOnly: true,
    secure: isHttps,
    sameSite: isHttps ? 'none' : 'lax',
    ...(isHttps ? { partitioned: true } : {}),
    maxAge: 30 * 60 * 1000,
    path: '/',
  });
}

function clearPendingKeyCookie(res: express.Response, req: express.Request): void {
  const isHttps = req.secure || req.get('x-forwarded-proto') === 'https';
  res.clearCookie('pf_pending_key', {
    httpOnly: true,
    secure: isHttps,
    sameSite: isHttps ? 'none' : 'lax',
    ...(isHttps ? { partitioned: true } : {}),
    path: '/',
  });
}

function hasValidAccessKey(
  req: express.Request,
  allowQueryParam = true
): { expiresAt: number; keyId: string; token: string } | null {
  const ua = String(req.get('user-agent') || '');
  const cookies = parseCookies(req.headers.cookie);
  const uid =
    verifySignedUidToken(cookies.pf_uid) ||
    verifySignedUidToken(String(req.get('x-prime-uid') || '').trim()) ||
    (allowQueryParam ? verifySignedUidToken(String(req.query.uid || '').trim()) : '');

  const cookieVerified = verifyAccessKeyToken(cookies.pf_access_key, uid, ua);
  if (cookieVerified) return cookieVerified;

  const headerToken = String(req.get('x-prime-access-key') || '').trim();
  const headerVerified = verifyAccessKeyToken(headerToken, uid, ua);
  if (headerVerified) return headerVerified;

  if (allowQueryParam) {
    const queryToken = String(req.query.ak || '').trim();
    const queryVerified = verifyAccessKeyToken(queryToken, uid, ua);
    if (queryVerified) return queryVerified;
  }

  return null;
}

// Global security, bot/cloner block & anti-AI headers (preserves iframe preview compatibility)
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  res.setHeader('TDM-Reservation', '1');

  if (req.originalUrl && req.originalUrl.length > 2048) {
    return res.status(414).type('text/plain').send('URI Too Long');
  }

  const lowerPath = req.path.toLowerCase();
  if (lowerPath !== '/robots.txt' && lowerPath !== '/ai.txt') {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow, noai, noimageai, noarchive, nosnippet');
  }

  if (
    RESTRICTED_SOURCE_PATH_RE.test(lowerPath) ||
    (process.env.NODE_ENV === 'production' && /^\/src\/(?!assets\/)/i.test(lowerPath))
  ) {
    return res.status(403).type('text/plain').send(CLONE_BLOCK_MESSAGE);
  }

  const ua = String(req.get('user-agent') || '');
  const isBotResolveEndpoint = lowerPath === '/api/bot/resolve';
  if (
    !isBotResolveEndpoint &&
    lowerPath !== '/robots.txt' &&
    lowerPath !== '/ai.txt' &&
    lowerPath !== '/.well-known/tdmrep.json' &&
    (!ua || BLOCKED_BOT_UA_RE.test(ua))
  ) {
    if (lowerPath.startsWith('/api/')) {
      return res.status(403).json({
        success: false,
        cloneBlocked: true,
        error: CLONE_BLOCK_MESSAGE,
      });
    }
    return res.status(403).type('text/plain').send(CLONE_BLOCK_MESSAGE);
  }

  if (lowerPath.startsWith('/api/')) {
    res.setHeader('Cross-Origin-Resource-Policy', isBotResolveEndpoint ? 'cross-origin' : 'same-origin');
  } else if (req.method === 'GET' && String(req.get('accept') || '').includes('text/html')) {
    res.setHeader(
      'Content-Security-Policy',
      "frame-ancestors 'self' https://aistudio.google.com https://*.aistudio.google.com https://*.google.com https://*.googleusercontent.com https://*.usercontent.goog https://ai.studio https://*.ai.studio"
    );
    issueSessionCookieIfMissing(req, res);
  }
  next();
});

app.get('/.well-known/tdmrep.json', (_req, res) => {
  res.json([
    {
      location: '/',
      'tdm-reservation': 1,
      'tdm-policy': '/ai.txt',
    },
  ]);
});

const rateBuckets = new Map<string, { count: number; resetAt: number }>();
const blockedIps = new Map<string, number>();

function checkRateLimit(key: string, ip: string, maxRequests: number, windowMs = 60_000): boolean {
  const now = Date.now();
  const bannedUntil = blockedIps.get(ip);
  if (bannedUntil) {
    if (now < bannedUntil) return false;
    blockedIps.delete(ip);
  }
  if (rateBuckets.size > 4000) {
    for (const [k, v] of rateBuckets) {
      if (now > v.resetAt) rateBuckets.delete(k);
    }
  }
  const bucket = rateBuckets.get(key);
  if (!bucket || now > bucket.resetAt) {
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  bucket.count += 1;
  if (bucket.count > maxRequests * 2) {
    blockedIps.set(ip, now + 5 * 60 * 1000);
    return false;
  }
  return bucket.count <= maxRequests;
}

function normalizeHost(raw: string): string {
  const first = raw.split(',')[0].trim().toLowerCase();
  return first.replace(/:(80|443)$/, '');
}

function isTrustedApiOrigin(req: express.Request, isMedia: boolean): boolean {
  const cookies = parseCookies(req.headers.cookie);
  const hasSignedSession = verifySessionToken(cookies.pf_sid);

  const secFetch = String(req.get('sec-fetch-site') || '').toLowerCase();
  if (secFetch && secFetch !== 'same-origin') {
    return false;
  }

  const host = normalizeHost(String(req.get('x-forwarded-host') || req.get('host') || ''));
  if (host && !isAuthorizedDeploymentHost(host)) {
    return false;
  }

  const originHeader = String(req.get('origin') || '').trim();
  const refererHeader = String(req.get('referer') || '').trim();
  const originOrRef = originHeader || refererHeader;

  let matchesHost = false;
  if (originOrRef) {
    if (!host) return false;
    try {
      const parsed = new URL(originOrRef);
      matchesHost = normalizeHost(parsed.host) === host;
      if (!matchesHost) return false;
    } catch {
      return false;
    }
  }

  if (!isMedia) {
    const hasClientHeader = req.get('x-requested-with') === 'PRIMEFLIX-WebClient';
    const hasAcceptLang = Boolean(req.get('accept-language'));
    if (!hasClientHeader && !hasSignedSession) {
      return false;
    }
    if (!hasAcceptLang && !hasSignedSession) {
      return false;
    }
    if (secFetch === 'same-origin') {
      return true;
    }
    // Older browsers/WebViews that omit Sec-Fetch-Site can authenticate via signed session cookie or matching same-host Origin/Referer
    return (hasSignedSession && (!originOrRef || matchesHost)) || (matchesHost && hasClientHeader);
  }

  return hasSignedSession || secFetch === 'same-origin' || matchesHost;
}

const MEDIA_STREAM_PREFIXES = [
  '/api/net/hls-proxy',
  '/api/net/subtitle',
  '/api/sony/stream.mpd',
  '/api/sony/cdn/',
  '/api/desitv/stream',
  '/api/video',
  '/api/get_part',
];

app.use('/api/', (req, res, next) => {
  const fullPath = `/api${req.path}`;
  const isBotResolve = fullPath === '/api/bot/resolve';
  const isSecurityRoute = fullPath.startsWith('/api/security/');
  const isMedia = MEDIA_STREAM_PREFIXES.some((p) => fullPath.startsWith(p));

  if (!isMedia) {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
    const secDest = String(req.get('sec-fetch-dest') || '').toLowerCase();
    if (!isBotResolve && secDest === 'document') {
      return res.status(403).json({
        success: false,
        cloneBlocked: true,
        error: CLONE_BLOCK_MESSAGE,
      });
    }
  }

  if (isBotResolve) {
    const requiredBotKey = (process.env.BOT_API_KEY || '').trim();
    if (requiredBotKey) {
      const provided = String(req.query.key || req.get('x-bot-key') || '').trim();
      const a = Buffer.from(requiredBotKey, 'utf8');
      const b = Buffer.from(provided, 'utf8');
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        return res.status(403).json({ success: false, error: 'Invalid bot API key' });
      }
    }
  } else {
    const reqHost = normalizeHost(String(req.get('x-forwarded-host') || req.get('host') || ''));
    if (reqHost && !isAuthorizedDeploymentHost(reqHost)) {
      return res.status(403).json({
        success: false,
        cloneBlocked: true,
        error: CLONE_BLOCK_MESSAGE,
      });
    }
    if (!isTrustedApiOrigin(req, isMedia)) {
      return res.status(403).json({
        success: false,
        cloneBlocked: false,
        error: CLONE_BLOCK_MESSAGE,
      });
    }
    // Mint HttpOnly session cookie on first API call when static CDN served index.html
    issueSessionCookieIfMissing(req, res);

    // Always enforce signed human verification shield across all protected catalog/stream-meta APIs
    if (!isSecurityRoute && !isMedia && !hasValidHumanShield(req)) {
      return res.status(403).json({
        success: false,
        error: 'Human verification required',
        requiresTurnstile: true,
      });
    }

    // Enforce section-level Turnstile pass on protected detail/stream/search routes
    if (!isSecurityRoute && !isMedia) {
      const neededSections = requiredSectionsForApiPath(fullPath);
      if (neededSections && !hasSectionUnlock(req, neededSections)) {
        return res.status(403).json({
          success: false,
          error: 'Section verification required',
          requiresTurnstile: true,
          requiredSection: neededSections[0],
        });
      }
    }
  }

  const ip = String(req.ip || req.socket.remoteAddress || 'unknown');
  const limit = isBotResolve ? 45 : isMedia ? 1400 : isSecurityRoute ? 30 : 120;
  const allowed = checkRateLimit(
    `${ip}:${isBotResolve ? 'bot' : isMedia ? 'media' : isSecurityRoute ? 'sec' : 'api'}`,
    ip,
    limit
  );
  if (!allowed) {
    return res.status(429).json({ success: false, error: 'Too many requests, slow down' });
  }

  next();
});

// ============================================================================
// 0. CLOUDFLARE TURNSTILE & ANTI-AI SECURITY ENDPOINTS
// ============================================================================
app.get('/api/security/status', (req, res) => {
  const secret = getTurnstileSecret();
  const ua = String(req.get('user-agent') || '');
  const ipPrefix = getClientIpPrefix(req);
  const siteKey = (
    process.env.TURNSTILE_SITE_KEY ||
    process.env.VITE_TURNSTILE_SITE_KEY ||
    '0x4AAAAAAGB3dW4ex-wgqrG7'
  ).trim();
  const verified = hasValidHumanShield(req);
  let shieldToken = '';
  let sectionToken = '';
  let mediaTicket = '';
  if (verified) {
    const cookies = parseCookies(req.headers.cookie);
    shieldToken =
      (verifyHumanToken(cookies.pf_human, ua) ? cookies.pf_human : '') ||
      String(req.get('x-prime-shield') || '').trim();
    const allSections = new Set<string>(VALID_SECTIONS);
    sectionToken = createSectionToken(allSections, ua);
    setSectionCookie(res, req, sectionToken);
    mediaTicket = createMediaTicket(allSections, ua);
  }
  return res.json({
    success: true,
    turnstileEnabled: Boolean(secret),
    strictTurnstile: true,
    verified,
    ...(verified ? { shieldToken, sectionToken, mediaTicket } : {}),
    siteKey,
    challenge: createHumanChallenge(ua, ipPrefix),
  });
});

app.post('/api/security/turnstile/verify', async (req, res) => {
  const token = String(req.body?.token || '').trim();
  const challenge = String(req.body?.challenge || '').trim();
  const powNonce = String(req.body?.powNonce || '').trim();
  const rawSection = String(req.body?.section || '').trim().toLowerCase();
  const requestedSection = VALID_SECTIONS.has(rawSection) ? rawSection : '';
  const expectedAction = requestedSection ? `section_${requestedSection}` : 'entry';
  const clientSignals = req.body?.clientSignals as
    | {
        webdriver?: boolean;
        automationDetected?: boolean;
        userInteracted?: boolean;
        screenWidth?: number;
        screenHeight?: number;
      }
    | undefined;

  if (clientSignals?.webdriver === true || clientSignals?.automationDetected === true) {
    return res.status(403).json({
      success: false,
      cloneBlocked: true,
      error: CLONE_BLOCK_MESSAGE,
    });
  }
  if (
    typeof clientSignals?.screenWidth === 'number' &&
    typeof clientSignals?.screenHeight === 'number' &&
    clientSignals.screenWidth === 0 &&
    clientSignals.screenHeight === 0
  ) {
    return res.status(403).json({
      success: false,
      cloneBlocked: true,
      error: CLONE_BLOCK_MESSAGE,
    });
  }

  const secret = getTurnstileSecret();
  const ip = String(req.ip || req.socket.remoteAddress || '');
  const ipPrefix = getClientIpPrefix(req);
  const ua = String(req.get('user-agent') || '');
  const host = normalizeHost(String(req.get('x-forwarded-host') || req.get('host') || ''));

  const userInteracted = clientSignals?.userInteracted === true;
  if (!userInteracted) {
    return res.status(403).json({
      success: false,
      error: 'Complete the Cloudflare security check and tap Verify to continue',
    });
  }

  const powOk = verifyPowNonce(challenge, powNonce);
  if (!powOk || !verifyAndConsumeChallenge(challenge, ua, ipPrefix, 0)) {
    return res.status(403).json({
      success: false,
      error: 'Security challenge expired or invalid. Please retry.',
    });
  }

  if (!isValidTurnstileTokenFormat(token)) {
    return res.status(403).json({
      success: false,
      error: 'Cloudflare Turnstile verification is strictly required.',
    });
  }
  if (!consumeOnce('cf', token, 15 * 60_000)) {
    return res.status(403).json({ success: false, error: 'Verification token already used' });
  }

  if (secret) {
    try {
      const form = new URLSearchParams({
        secret,
        response: token,
        ...(ip && ip !== 'unknown' ? { remoteip: ip } : {}),
      });
      const cfRes = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form.toString(),
        signal: AbortSignal.timeout(6000),
      });
      const cfData = (await cfRes.json().catch(() => null)) as {
        success?: boolean;
        action?: string;
        hostname?: string;
        'error-codes'?: string[];
      } | null;

      if (!cfRes.ok || !cfData?.success) {
        return res.status(403).json({
          success: false,
          error: 'Human verification failed',
          codes: Array.isArray(cfData?.['error-codes']) ? cfData['error-codes'] : [],
        });
      }
      if (cfData.action && cfData.action !== expectedAction) {
        return res.status(403).json({
          success: false,
          error: 'Verification context mismatch',
        });
      }
      if (cfData.hostname && host) {
        const cfHost = normalizeHost(cfData.hostname).split(':')[0];
        const reqHostNoPort = host.split(':')[0];
        if (cfHost !== reqHostNoPort) {
          return res.status(403).json({
            success: false,
            error: 'Verification domain mismatch',
          });
        }
      }
    } catch {
      return res.status(502).json({
        success: false,
        error: 'Security verification service temporarily unreachable',
      });
    }
  }

  const humanToken = createHumanToken(ua);
  setHumanCookie(res, req, humanToken);

  const cookies = parseCookies(req.headers.cookie);
  const existingSections = parseUnlockedSections(
    cookies.pf_sec || String(req.get('x-prime-section') || '').trim(),
    ua
  );
  for (const sec of VALID_SECTIONS) {
    existingSections.add(sec);
  }
  const sectionToken = createSectionToken(existingSections, ua);
  setSectionCookie(res, req, sectionToken);
  const mediaTicket = createMediaTicket(existingSections, ua);

  return res.json({
    success: true,
    verified: true,
    shieldToken: humanToken,
    sectionToken,
    mediaTicket,
  });
});

// ============================================================================
// 0B. 24-HOUR PER-USER AROLINKS "GET KEY" VERIFICATION SYSTEM
// ============================================================================
app.get('/api/key/status', (req, res) => {
  const ua = String(req.get('user-agent') || '');
  const ipPrefix = getClientIpPrefix(req);
  const { uidToken } = getOrCreateSignedUid(req, res);
  const active = hasValidAccessKey(req, false);
  const arolinksConfigured = Boolean(getArolinksApiToken());

  return res.json({
    success: true,
    uidToken,
    hasKey: Boolean(active),
    expiresAt: active?.expiresAt || 0,
    remainingMs: active ? Math.max(0, active.expiresAt - Date.now()) : 0,
    keyId: active?.keyId || '',
    accessKeyToken: active?.token || '',
    arolinksConfigured,
    challenge: createHumanChallenge(ua, ipPrefix),
  });
});

app.post('/api/key/create', async (req, res) => {
  const arolinksToken = getArolinksApiToken();
  if (!arolinksToken) {
    return res.status(503).json({
      success: false,
      missingArolinksConfig: true,
      error:
        'Get Key service is not configured yet. Please add AROLINKS_API_TOKEN in Environment Variables and redeploy.',
    });
  }

  const challenge = String(req.body?.challenge || '').trim();
  const powNonce = String(req.body?.powNonce || '').trim();
  const userInteracted = req.body?.clientSignals?.userInteracted === true;
  const rawWorld = String(req.body?.world || '').trim().toLowerCase();
  const returnWorld = VALID_SECTIONS.has(rawWorld) ? rawWorld : '';

  const ua = String(req.get('user-agent') || '');
  const ipPrefix = getClientIpPrefix(req);

  if (
    !userInteracted ||
    !verifyPowNonce(challenge, powNonce) ||
    !verifyAndConsumeChallenge(challenge, ua, ipPrefix, 0)
  ) {
    return res.status(403).json({
      success: false,
      error: 'Invalid or expired security challenge. Please retry.',
    });
  }

  const reqHost = normalizeHost(String(req.get('x-forwarded-host') || req.get('host') || ''));
  if (!reqHost || !isAuthorizedDeploymentHost(reqHost)) {
    return res.status(403).json({ success: false, cloneBlocked: true, error: CLONE_BLOCK_MESSAGE });
  }

  const { uid, uidToken } = getOrCreateSignedUid(req, res);
  const issuedAt = Date.now();
  const exp = issuedAt + 30 * 60 * 1000;
  const taskId = crypto.randomBytes(12).toString('base64url');
  const alias = `pf${crypto.randomBytes(5).toString('hex')}`;
  const uidHash = uidHashOf(uid);
  const fp = clientUaFingerprint(ua);

  const claimBase = `${issuedAt}.${exp}.${taskId}.${uidHash}.${fp}`;
  const claimToken = `${claimBase}.${hmacSign(`claim|${claimBase}`)}`;

  const pendingBase = `${issuedAt}.${exp}.${taskId}.${uidHash}.${fp}`;
  const pendingToken = `${pendingBase}.${hmacSign(`pend|${pendingBase}`)}`;

  const proto = String(req.get('x-forwarded-proto') || (req.secure ? 'https' : 'http'))
    .split(',')[0]
    .trim();
  const destination = new URL(`${proto === 'http' ? 'http' : 'https'}://${reqHost}/`);
  destination.searchParams.set('pf_claim', claimToken);
  if (returnWorld) {
    destination.searchParams.set('pf_world', returnWorld);
  }

  const shortenViaArolinks = async (customAlias?: string): Promise<string> => {
    const apiUrl = new URL('https://arolinks.com/api');
    apiUrl.searchParams.set('api', arolinksToken);
    apiUrl.searchParams.set('url', destination.toString());
    if (customAlias) {
      apiUrl.searchParams.set('alias', customAlias);
    }
    const arRes = await fetch(apiUrl.toString(), {
      method: 'GET',
      headers: {
        'User-Agent': BROWSER_UA,
        Accept: 'application/json, text/plain, */*',
      },
      signal: AbortSignal.timeout(12000),
    });
    const rawBody = await arRes.text();
    let parsed: { status?: string; shortenedUrl?: string; message?: string } | null = null;
    try {
      parsed = JSON.parse(rawBody) as {
        status?: string;
        shortenedUrl?: string;
        message?: string;
      };
    } catch {
      parsed = null;
    }
    if (
      parsed?.status === 'success' &&
      parsed?.shortenedUrl &&
      /^https?:\/\//i.test(parsed.shortenedUrl)
    ) {
      return parsed.shortenedUrl.trim();
    }
    const trimmed = rawBody.trim();
    if (/^https?:\/\/\S+/i.test(trimmed)) {
      return trimmed;
    }
    const safeMsg =
      parsed?.message && !String(parsed.message).includes(arolinksToken)
        ? String(parsed.message).slice(0, 140)
        : `Arolinks API error (HTTP ${arRes.status})`;
    throw new Error(safeMsg);
  };

  try {
    let shortUrl = '';
    try {
      shortUrl = await shortenViaArolinks(alias);
    } catch {
      shortUrl = await shortenViaArolinks();
    }

    setPendingKeyCookie(res, req, pendingToken);
    return res.json({
      success: true,
      shortUrl,
      pendingToken,
      uidToken,
      taskId,
    });
  } catch (err) {
    const reason = err instanceof Error ? err.message : '';
    return res.status(502).json({
      success: false,
      error: reason
        ? `Key link error: ${reason}`
        : 'Could not generate key task link right now. Please try again in a moment.',
    });
  }
});

app.post('/api/key/claim', (req, res) => {
  const claimToken = String(req.body?.claimToken || '').trim();
  const challenge = String(req.body?.challenge || '').trim();
  const powNonce = String(req.body?.powNonce || '').trim();

  const ua = String(req.get('user-agent') || '');
  const ipPrefix = getClientIpPrefix(req);

  if (
    !verifyPowNonce(challenge, powNonce) ||
    !verifyAndConsumeChallenge(challenge, ua, ipPrefix, 0)
  ) {
    return res.status(403).json({
      success: false,
      error: 'Security challenge invalid or expired. Please try again.',
    });
  }

  if (!claimToken || claimToken.length > 360) {
    return res.status(403).json({
      success: false,
      error: 'Invalid or missing task verification token.',
    });
  }

  const claimParts = claimToken.split('.');
  if (claimParts.length !== 6) {
    return res.status(403).json({ success: false, error: 'Malformed verification key.' });
  }
  const [issuedStr, expStr, taskId, claimUidHash, claimFp, claimSig] = claimParts;
  const issuedAt = Number(issuedStr);
  const exp = Number(expStr);
  const now = Date.now();

  if (
    !Number.isFinite(issuedAt) ||
    !Number.isFinite(exp) ||
    exp < now ||
    !taskId ||
    !claimUidHash ||
    !claimFp
  ) {
    return res.status(403).json({
      success: false,
      error: 'This key link has expired. Please tap Get Key to start a fresh task.',
    });
  }

  if (claimFp !== clientUaFingerprint(ua)) {
    return res.status(403).json({
      success: false,
      error: 'Key links cannot be shared across devices or browsers. Generate your own key.',
    });
  }

  const claimBase = `${issuedStr}.${expStr}.${taskId}.${claimUidHash}.${claimFp}`;
  if (!hmacVerify(`claim|${claimBase}`, claimSig)) {
    return res.status(403).json({ success: false, error: 'Tampered verification key rejected.' });
  }

  // Enforce realistic Arolinks task completion window (at least 4 seconds after link creation)
  if (now - issuedAt < 4000) {
    return res.status(403).json({
      success: false,
      error: 'Task completed too quickly. Complete all Arolinks steps to unlock.',
    });
  }

  const { uid, uidToken } = getOrCreateSignedUid(req, res);
  if (uidHashOf(uid) !== claimUidHash) {
    return res.status(403).json({
      success: false,
      error: 'This key belongs to another user session. Please generate your own key.',
    });
  }

  // Require matching unredeemed pending task cookie/header so leaked claim URLs cannot be bypassed or replayed
  const cookies = parseCookies(req.headers.cookie);
  const rawPending =
    cookies.pf_pending_key ||
    String(req.body?.pendingToken || req.get('x-prime-key-pending') || '').trim();
  const pendParts = rawPending.split('.');
  if (pendParts.length !== 6) {
    return res.status(403).json({
      success: false,
      error: 'No active key task found for this browser. Please tap Get Key first.',
    });
  }
  const [pIssued, pExp, pTaskId, pUidHash, pFp, pSig] = pendParts;
  const pExpNum = Number(pExp);
  const pendBase = `${pIssued}.${pExp}.${pTaskId}.${pUidHash}.${pFp}`;
  if (
    !Number.isFinite(pExpNum) ||
    pExpNum < now ||
    !hmacVerify(`pend|${pendBase}`, pSig) ||
    pTaskId !== taskId ||
    pUidHash !== claimUidHash ||
    pFp !== claimFp
  ) {
    return res.status(403).json({
      success: false,
      error: 'Key task mismatch or already redeemed. Generate a new key.',
    });
  }

  if (!consumeOnce('keyclaim', taskId, ACCESS_KEY_TTL_MS)) {
    return res.status(403).json({
      success: false,
      error: 'This task key has already been used. Please generate a new key.',
    });
  }

  const accessKey = createAccessKeyToken(uid, ua);
  setAccessKeyCookie(res, req, accessKey.token);
  clearPendingKeyCookie(res, req);

  return res.json({
    success: true,
    unlocked: true,
    accessKeyToken: accessKey.token,
    expiresAt: accessKey.expiresAt,
    remainingMs: ACCESS_KEY_TTL_MS,
    keyId: accessKey.keyId,
    uidToken,
  });
});

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const sonyCatalogData: { categories: unknown[]; shows: unknown[] } = sonyCatalogJson as {
  categories: unknown[];
  shows: unknown[];
};

// ============================================================================
// High-Speed In-Memory TTL + Stale-While-Revalidate + In-Flight Dedup Cache
// ============================================================================
interface CacheEntry<T> {
  value: T;
  freshUntil: number;
  staleUntil: number;
}

const memCache = new Map<string, CacheEntry<any>>();
const inFlight = new Map<string, Promise<any>>();

async function cachedFetch<T>(
  key: string,
  ttlMs: number,
  fetcher: () => Promise<T>,
  staleMultiplier = 4
): Promise<T> {
  const now = Date.now();
  const entry = memCache.get(key);

  if (entry && now < entry.freshUntil) {
    return entry.value as T;
  }

  // If stale but within grace window, return stale immediately and refresh in background
  if (entry && now < entry.staleUntil) {
    if (!inFlight.has(key)) {
      const bg = fetcher()
        .then((val) => {
          memCache.set(key, {
            value: val,
            freshUntil: Date.now() + ttlMs,
            staleUntil: Date.now() + ttlMs * staleMultiplier,
          });
          return val;
        })
        .catch(() => entry.value)
        .finally(() => {
          inFlight.delete(key);
        });
      inFlight.set(key, bg);
    }
    return entry.value as T;
  }

  const existing = inFlight.get(key);
  if (existing) {
    return existing as Promise<T>;
  }

  const promise = fetcher()
    .then((val) => {
      memCache.set(key, {
        value: val,
        freshUntil: Date.now() + ttlMs,
        staleUntil: Date.now() + ttlMs * staleMultiplier,
      });
      return val;
    })
    .finally(() => {
      inFlight.delete(key);
    });

  inFlight.set(key, promise);
  return promise;
}

async function fetchJsonWithTimeout(url: string, timeoutMs = 6500): Promise<any> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': BROWSER_UA,
        Accept: 'application/json, text/plain, */*',
      },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

const ISO_LANG_NAMES: Record<string, string> = {
  en: 'English',
  hi: 'Hindi',
  ta: 'Tamil',
  te: 'Telugu',
  ml: 'Malayalam',
  kn: 'Kannada',
  bn: 'Bengali',
  mr: 'Marathi',
  pa: 'Punjabi',
  gu: 'Gujarati',
  ja: 'Japanese',
  ko: 'Korean',
  es: 'Spanish',
  fr: 'French',
  de: 'German',
  it: 'Italian',
  pt: 'Portuguese',
  ru: 'Russian',
  zh: 'Chinese',
  ar: 'Arabic',
  tr: 'Turkish',
  th: 'Thai',
  id: 'Indonesian',
};

const TMDB_GENRE_NAMES: Record<number, string> = {
  28: 'Action',
  12: 'Adventure',
  16: 'Animation',
  35: 'Comedy',
  80: 'Crime',
  99: 'Documentary',
  18: 'Drama',
  10751: 'Family',
  14: 'Fantasy',
  36: 'History',
  27: 'Horror',
  10402: 'Music',
  9648: 'Mystery',
  10749: 'Romance',
  878: 'Sci-Fi',
  10770: 'TV Movie',
  53: 'Thriller',
  10752: 'War',
  37: 'Western',
  10759: 'Action & Adventure',
  10765: 'Sci-Fi & Fantasy',
};

function mapWxdbLanguages(wxdb: any): string[] {
  if (!wxdb) return [];
  const origCode = String(wxdb.original_language || '').toLowerCase();
  const origName = ISO_LANG_NAMES[origCode] || (origCode ? origCode.toUpperCase() : '');
  const list: string[] = [];

  if (origName) {
    list.push(`${origName} (Original)`);
  }

  const spoken = Array.isArray(wxdb.spoken_languages) ? wxdb.spoken_languages : [];
  for (const s of spoken) {
    const code = String(s?.iso_639_1 || '').toLowerCase();
    const name = ISO_LANG_NAMES[code] || s?.english_name;
    if (!name || code === origCode) continue;
    const entry = `${name} (Dubbed)`;
    if (!list.includes(entry)) list.push(entry);
  }

  return list;
}

function normalizeWxdbItem(m: any, mediaType: 'movie' | 'series' = 'movie') {
  const tmdbId = m?.id ? String(m.id) : '';
  const isTv = mediaType === 'series' || Boolean(m?.first_air_date && !m?.release_date);
  const title = m?.title || m?.name || 'Untitled';
  const releaseDate = m?.release_date || m?.first_air_date || '';
  const year = releaseDate ? String(releaseDate).slice(0, 4) : '2025';
  const genres = Array.isArray(m?.genres)
    ? m.genres.map((g: any) => g.name).filter(Boolean)
    : Array.isArray(m?.genre_ids)
    ? m.genre_ids.map((gid: number) => TMDB_GENRE_NAMES[gid]).filter(Boolean)
    : [];

  return {
    id: `tmdb-${isTv ? 'tv' : 'm'}-${tmdbId}`,
    imdb_id: m?.external_ids?.imdb_id || `tmdb-${isTv ? 'tv' : 'm'}-${tmdbId}`,
    tmdb_id: tmdbId,
    name: title,
    year,
    imdbRating: m?.vote_average ? Number(m.vote_average).toFixed(1) : '7.5',
    poster: m?.poster_path ? `https://image.tmdb.org/t/p/w500${m.poster_path}` : '',
    background: m?.backdrop_path ? `https://image.tmdb.org/t/p/w1280${m.backdrop_path}` : '',
    genres,
    description: m?.overview || '',
    type: isTv ? 'series' : 'movie',
    audio_languages: mapWxdbLanguages(m),
  };
}

function normalizeCinemetaItem(m: any, forcedType?: string) {
  const imdbId = m.imdb_id || m.id || '';
  return {
    id: imdbId,
    imdb_id: imdbId,
    tmdb_id: m.moviedb_id ? String(m.moviedb_id) : '',
    name: m.name || 'Untitled',
    year: m.year
      ? String(m.year).slice(0, 4)
      : m.releaseInfo
      ? String(m.releaseInfo).slice(0, 4)
      : '2025',
    imdbRating: m.imdbRating ? String(m.imdbRating) : '7.5',
    poster: m.poster || (imdbId ? `https://images.metahub.space/poster/small/${imdbId}/img` : ''),
    background:
      m.background || (imdbId ? `https://images.metahub.space/background/medium/${imdbId}/img` : ''),
    genres: Array.isArray(m.genres) ? m.genres : Array.isArray(m.genre) ? m.genre : [],
    description: m.description || '',
    type: forcedType || m.type || 'movie',
    country: m.country || '',
    cast: Array.isArray(m.cast) ? m.cast : [],
    director: Array.isArray(m.director) ? m.director : [],
    runtime: m.runtime || '',
    audio_languages: Array.isArray(m.audio_languages) ? m.audio_languages : [],
  };
}

// Resolve authoritative TMDB ID for any IMDb ID (cached 6h)
async function resolveAuthoritativeTmdbId(
  imdbId: string,
  isTvHint: boolean,
  expectedTitle?: string
): Promise<string> {
  if (!imdbId || !imdbId.startsWith('tt')) return '';
  const cacheKey = `imdb2tmdb:${imdbId}:${isTvHint ? 'tv' : 'movie'}`;
  return cachedFetch(
    cacheKey,
    6 * 60 * 60 * 1000,
    async () => {
      const findData = await fetchJsonWithTimeout(
        `https://fk.nxsha.xyz/api/v1/wxdb/3/find/${encodeURIComponent(imdbId)}?external_source=imdb_id`,
        4500
      ).catch(() => null);
      if (!findData) return '';
      const tvHit = findData?.tv_results?.[0];
      const movieHit = findData?.movie_results?.[0];
      const hit = isTvHint ? tvHit || movieHit : movieHit || tvHit;
      if (!hit?.id) return '';

      // Extra safety: if we have an expectedTitle, verify minimal sanity when both movie and tv hits exist
      if (expectedTitle && tvHit && movieHit) {
        const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
        const target = norm(expectedTitle);
        if (norm(String(tvHit.name || '')).includes(target) && !norm(String(movieHit.title || '')).includes(target)) {
          return String(tvHit.id);
        }
        if (norm(String(movieHit.title || '')).includes(target) && !norm(String(tvHit.name || '')).includes(target)) {
          return String(movieHit.id);
        }
      }
      return String(hit.id);
    },
    4
  );
}

// Fetch a catalog category cleanly with verified TMDB/IMDb IDs and no unreleased broken placeholders
async function getNetCategoryMovies(category: string, genre: string, skip: number) {
  const cacheKey = `net:cat:${category}:${genre}:${skip}`;
  return cachedFetch(cacheKey, 10 * 60 * 1000, async () => {
    const todayIso = new Date().toISOString().slice(0, 10);
    const isReleasedMovie = (r: any) =>
      Boolean(r?.poster_path) &&
      (!r.release_date || String(r.release_date) <= todayIso);

    // 1. Genre-specific shelves via WXDB Discover (verified TMDB IDs, real posters, released)
    if (genre) {
      const genreIdMap: Record<string, number> = {
        Action: 28,
        Adventure: 12,
        Animation: 16,
        Comedy: 35,
        Crime: 80,
        Horror: 27,
        'Sci-Fi': 878,
        Thriller: 53,
        Fantasy: 14,
        Romance: 10749,
      };
      const gid = genreIdMap[genre];
      if (gid) {
        const page = Math.floor(skip / 20) + 1;
        const wx = await fetchJsonWithTimeout(
          `https://fk.nxsha.xyz/api/v1/wxdb/3/discover/movie?with_genres=${gid}&sort_by=popularity.desc&vote_count.gte=300&primary_release_date.lte=${todayIso}&page=${page}`,
          3500
        ).catch(() => null);
        if (Array.isArray(wx?.results) && wx.results.length > 0) {
          return wx.results
            .filter(isReleasedMovie)
            .map((r: any) => normalizeWxdbItem(r, 'movie'));
        }
      }
    }

    // 2. Distinct high-accuracy catalogs
    if (category === 'trending') {
      const page = Math.floor(skip / 20) + 1;
      const wx = await fetchJsonWithTimeout(
        `https://fk.nxsha.xyz/api/v1/wxdb/3/discover/movie?sort_by=popularity.desc&vote_count.gte=400&primary_release_date.lte=${todayIso}&page=${page}`,
        3500
      ).catch(() => null);
      if (Array.isArray(wx?.results) && wx.results.length > 0) {
        return wx.results
          .filter(isReleasedMovie)
          .map((r: any) => normalizeWxdbItem(r, 'movie'));
      }
    }

    if (category === 'top') {
      const page = Math.floor(skip / 20) + 1;
      const [wxRes, cmRes] = await Promise.allSettled([
        fetchJsonWithTimeout(
          `https://fk.nxsha.xyz/api/v1/wxdb/3/discover/movie?sort_by=vote_average.desc&vote_count.gte=2500&primary_release_date.lte=${todayIso}&page=${page}`,
          3500
        ),
        fetchJsonWithTimeout(
          `https://v3-cinemeta.strem.io/catalog/movie/imdbRating/skip=${skip}.json`,
          3500
        ),
      ]);
      if (wxRes.status === 'fulfilled' && Array.isArray(wxRes.value?.results)) {
        const released = wxRes.value.results.filter(isReleasedMovie);
        if (released.length > 0) {
          return released.map((r: any) => normalizeWxdbItem(r, 'movie'));
        }
      }
      if (cmRes.status === 'fulfilled' && Array.isArray(cmRes.value?.metas)) {
        return cmRes.value.metas.map((m: any) => normalizeCinemetaItem(m, 'movie'));
      }
    }

    if (category === 'bollywood') {
      const page = Math.floor(skip / 20) + 1;
      const wx = await fetchJsonWithTimeout(
        `https://fk.nxsha.xyz/api/v1/wxdb/3/discover/movie?with_original_language=hi&sort_by=popularity.desc&vote_count.gte=60&primary_release_date.lte=${todayIso}&page=${page}`,
        3500
      ).catch(() => null);
      if (Array.isArray(wx?.results) && wx.results.length > 0) {
        return wx.results
          .filter((r: any) => isReleasedMovie(r) && !/^ramayana/i.test(String(r.title || '')))
          .map((r: any) => normalizeWxdbItem(r, 'movie'));
      }
    }

    if (category === 'webseries' || category === 'series' || category === 'hindi_series') {
      const [fourRes, wxRes] = await Promise.allSettled([
        fetchJsonWithTimeout(
          `https://net.4umovies.site/api/movies?category=webseries&skip=${skip}`,
          2400
        ),
        fetchJsonWithTimeout(
          `https://fk.nxsha.xyz/api/v1/wxdb/3/discover/tv?sort_by=popularity.desc&vote_count.gte=250&page=1`,
          3500
        ),
      ]);

      const merged: any[] = [];
      const seen = new Set<string>();
      if (fourRes.status === 'fulfilled' && Array.isArray(fourRes.value?.movies)) {
        for (const m of fourRes.value.movies) {
          const item = { ...m, type: 'series' };
          seen.add(String(item.name || '').toLowerCase());
          merged.push(item);
        }
      }
      if (wxRes.status === 'fulfilled' && Array.isArray(wxRes.value?.results)) {
        for (const r of wxRes.value.results) {
          if (!r.poster_path) continue;
          const item = normalizeWxdbItem(r, 'series');
          if (!seen.has(item.name.toLowerCase())) {
            merged.push(item);
          }
        }
      }
      if (merged.length > 0) return merged;
    }

    // Fallback to 4umovies / Cinemeta
    try {
      const upstreamUrl = `https://net.4umovies.site/api/movies?category=${encodeURIComponent(
        category
      )}&genre=${encodeURIComponent(genre)}&skip=${skip}`;
      const data = await fetchJsonWithTimeout(upstreamUrl, 2500);
      if (data && Array.isArray(data.movies) && data.movies.length > 0) {
        return data.movies.map((m: any) => ({
          ...m,
          type:
            m.type ||
            (category === 'webseries' || category === 'series' ? 'series' : 'movie'),
        }));
      }
    } catch {
      // Fallback to Cinemeta directly
    }

    const mediaType =
      category === 'webseries' || category === 'series' || category === 'hindi_series'
        ? 'series'
        : 'movie';
    const cinemetaUrl = genre
      ? `https://v3-cinemeta.strem.io/catalog/${mediaType}/top/genre=${encodeURIComponent(genre)}.json`
      : `https://v3-cinemeta.strem.io/catalog/${mediaType}/top/skip=${skip}.json`;
    const cm = await fetchJsonWithTimeout(cinemetaUrl, 3800);
    return (cm.metas || []).map((m: any) => normalizeCinemetaItem(m, mediaType));
  });
}

// ============================================================================
// 1. NETFLIX / Movies & Series API Proxy
// ============================================================================
app.get('/api/net/home', async (_req, res) => {
  try {
    const payload = await cachedFetch('net:home:bundle', 10 * 60 * 1000, async () => {
      const [top, trending, series, bollywood, action, animation, horror, scifi] =
        await Promise.all([
          getNetCategoryMovies('top', '', 0).catch(() => []),
          getNetCategoryMovies('trending', '', 0).catch(() => []),
          getNetCategoryMovies('webseries', '', 0).catch(() => []),
          getNetCategoryMovies('bollywood', '', 0).catch(() => []),
          getNetCategoryMovies('top', 'Action', 0).catch(() => []),
          getNetCategoryMovies('top', 'Animation', 0).catch(() => []),
          getNetCategoryMovies('top', 'Horror', 0).catch(() => []),
          getNetCategoryMovies('top', 'Sci-Fi', 0).catch(() => []),
        ]);
      return {
        success: true,
        top,
        trending: trending.length > 0 ? trending : top,
        series,
        bollywood,
        action,
        animation,
        horror,
        scifi,
      };
    });
    return res.json(payload);
  } catch (err: any) {
    return res.status(502).json({ success: false, error: err?.message || 'Catalog unavailable' });
  }
});

app.get('/api/net/movies', async (req, res) => {
  const category = String(req.query.category || 'top').slice(0, 40);
  const genre = String(req.query.genre || '').slice(0, 40);
  const rawSkip = Number(req.query.skip || 0);
  const skip = Number.isFinite(rawSkip) && rawSkip >= 0 && rawSkip <= 2000 ? Math.floor(rawSkip) : 0;

  try {
    const movies = await getNetCategoryMovies(category, genre, skip);
    return res.json({ success: true, category, genre, skip, movies });
  } catch {
    return res
      .status(502)
      .json({ success: false, error: 'Catalog temporarily unavailable', movies: [] });
  }
});

app.get('/api/net/search', async (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 120);
  if (!q) return res.json({ success: true, movies: [] });

  try {
    const movies = await cachedFetch(`net:search:${q.toLowerCase()}`, 5 * 60 * 1000, async () => {
      // Search WXDB multi (exact TMDB IDs + posters) + Cinemeta in parallel
      const [wxRes, cmMovieRes, cmTvRes] = await Promise.allSettled([
        fetchJsonWithTimeout(
          `https://fk.nxsha.xyz/api/v1/wxdb/3/search/multi?query=${encodeURIComponent(q)}`,
          5000
        ),
        fetchJsonWithTimeout(
          `https://v3-cinemeta.strem.io/catalog/movie/top/search=${encodeURIComponent(q)}.json`,
          5000
        ),
        fetchJsonWithTimeout(
          `https://v3-cinemeta.strem.io/catalog/series/top/search=${encodeURIComponent(q)}.json`,
          5000
        ),
      ]);

      const combined: any[] = [];
      const seenNames = new Set<string>();

      if (wxRes.status === 'fulfilled' && Array.isArray(wxRes.value?.results)) {
        for (const r of wxRes.value.results) {
          if ((r.media_type === 'movie' || r.media_type === 'tv') && r.poster_path) {
            const item = normalizeWxdbItem(r, r.media_type === 'tv' ? 'series' : 'movie');
            seenNames.add(`${item.type}:${item.name.toLowerCase()}:${item.year}`);
            combined.push(item);
          }
        }
      }

      if (cmMovieRes.status === 'fulfilled' && Array.isArray(cmMovieRes.value?.metas)) {
        for (const m of cmMovieRes.value.metas) {
          const item = normalizeCinemetaItem(m, 'movie');
          const key = `movie:${item.name.toLowerCase()}:${item.year}`;
          if (!seenNames.has(key)) {
            seenNames.add(key);
            combined.push(item);
          }
        }
      }

      if (cmTvRes.status === 'fulfilled' && Array.isArray(cmTvRes.value?.metas)) {
        for (const m of cmTvRes.value.metas) {
          const item = normalizeCinemetaItem(m, 'series');
          const key = `series:${item.name.toLowerCase()}:${item.year}`;
          if (!seenNames.has(key)) {
            seenNames.add(key);
            combined.push(item);
          }
        }
      }

      return combined;
    });

    return res.json({ success: true, movies });
  } catch (err: any) {
    return res.status(502).json({ success: false, movies: [], error: err?.message });
  }
});

app.get('/api/net/movie/:id', async (req, res) => {
  const id = String(req.params.id || '').trim();
  const typeHint = String(req.query.type || 'movie').slice(0, 20);
  if (!id || !/^[a-zA-Z0-9_-]{1,64}$/.test(id)) {
    return res.status(400).json({ success: false, error: 'Invalid title ID' });
  }

  try {
    const payload = await cachedFetch(`net:detail:${id}:${typeHint}`, 30 * 60 * 1000, async () => {
      let movie: any = null;
      let related: any[] = [];
      const isTv = typeHint === 'series' || typeHint === 'tv' || id.startsWith('tmdb-tv-');

      // Case 1: Synthetic TMDB ID (tmdb-m-123 or tmdb-tv-123)
      if (id.startsWith('tmdb-')) {
        const parts = id.split('-');
        const tmdbId = parts[parts.length - 1];
        const kind = id.startsWith('tmdb-tv-') ? 'tv' : 'movie';
        const wxDetails = await fetchJsonWithTimeout(
          `https://fk.nxsha.xyz/api/v1/wxdb/3/${kind}/${encodeURIComponent(
            tmdbId
          )}?append_to_response=external_ids,credits,recommendations`,
          5500
        ).catch(() => null);

        if (wxDetails && wxDetails.id) {
          const base = normalizeWxdbItem(wxDetails, kind === 'tv' ? 'series' : 'movie');
          const extImdb = wxDetails?.external_ids?.imdb_id || '';
          const cast = Array.isArray(wxDetails?.credits?.cast)
            ? wxDetails.credits.cast.slice(0, 12).map((c: any) => c.name).filter(Boolean)
            : [];
          const runtime = wxDetails?.runtime
            ? `${wxDetails.runtime} min`
            : Array.isArray(wxDetails?.episode_run_time) && wxDetails.episode_run_time[0]
            ? `${wxDetails.episode_run_time[0]} min/ep`
            : '';

          let videos: any[] = [];
          if (kind === 'tv' && Array.isArray(wxDetails.seasons)) {
            // Also try Cinemeta for full episode names if IMDb ID is known
            if (extImdb) {
              const cm = await fetchJsonWithTimeout(
                `https://v3-cinemeta.strem.io/meta/series/${encodeURIComponent(extImdb)}.json`,
                4500
              ).catch(() => null);
              if (Array.isArray(cm?.meta?.videos)) {
                videos = cm.meta.videos;
              }
            }
            if (videos.length === 0) {
              wxDetails.seasons
                .filter((s: any) => s.season_number > 0)
                .forEach((s: any) => {
                  const epCount = Math.min(30, Number(s.episode_count || 10));
                  for (let e = 1; e <= epCount; e++) {
                    videos.push({
                      id: `${tmdbId}:${s.season_number}:${e}`,
                      season: s.season_number,
                      episode: e,
                      name: `Episode ${e}`,
                    });
                  }
                });
            }
          }

          movie = {
            ...base,
            id,
            imdb_id: extImdb || id,
            tmdb_id: String(wxDetails.id),
            cast,
            runtime,
            status: wxDetails.status || 'Released',
            budget: wxDetails.budget ? `$${Math.round(wxDetails.budget / 1e6)}M` : 'Studio',
            revenue: wxDetails.revenue ? `$${Math.round(wxDetails.revenue / 1e6)}M` : 'Box Office',
            videos,
          };

          if (Array.isArray(wxDetails?.recommendations?.results)) {
            related = wxDetails.recommendations.results
              .filter((r: any) => Boolean(r.poster_path))
              .slice(0, 12)
              .map((r: any) => normalizeWxdbItem(r, kind === 'tv' ? 'series' : 'movie'));
          }
        }
      } else {
        // Case 2: IMDb ID (tt...)
        const [upstreamRes, cinemetaRes, authTmdbId] = await Promise.allSettled([
          fetchJsonWithTimeout(`https://net.4umovies.site/api/movie/${encodeURIComponent(id)}`, 4500),
          (async () => {
            let cm = await fetchJsonWithTimeout(
              `https://v3-cinemeta.strem.io/meta/${isTv ? 'series' : 'movie'}/${encodeURIComponent(id)}.json`,
              5000
            ).catch(() => null);
            if (!cm?.meta) {
              const alt = isTv ? 'movie' : 'series';
              cm = await fetchJsonWithTimeout(
                `https://v3-cinemeta.strem.io/meta/${alt}/${encodeURIComponent(id)}.json`,
                5000
              ).catch(() => null);
            }
            return cm;
          })(),
          resolveAuthoritativeTmdbId(id, isTv),
        ]);

        if (upstreamRes.status === 'fulfilled' && upstreamRes.value?.success && upstreamRes.value.movie) {
          movie = upstreamRes.value.movie;
          related = upstreamRes.value.related || [];
        }

        const cm = cinemetaRes.status === 'fulfilled' ? cinemetaRes.value : null;
        if (cm?.meta) {
          const normalized = normalizeCinemetaItem(cm.meta);
          const upstreamLangs = Array.isArray(movie?.audio_languages) ? movie.audio_languages : [];
          movie = {
            ...normalized,
            ...(movie || {}),
            // Always prefer authoritative Cinemeta name/poster/type if 4umovies was empty
            name: cm.meta.name || movie?.name || normalized.name,
            type: cm.meta.type || movie?.type || normalized.type,
            audio_languages: upstreamLangs.length > 0 ? upstreamLangs : normalized.audio_languages,
            cast: (movie?.cast?.length ? movie.cast : normalized.cast) || [],
            director: (movie?.director?.length ? movie.director : normalized.director) || [],
            runtime: movie?.runtime || normalized.runtime || '',
            videos: Array.isArray(cm.meta.videos) ? cm.meta.videos : [],
            releaseInfo: cm.meta.releaseInfo || normalized.year,
            status: cm.meta.status || 'Released',
          };
        }

        const resolvedTmdb =
          authTmdbId.status === 'fulfilled' && authTmdbId.value
            ? authTmdbId.value
            : movie?.tmdb_id || '';

        if (movie && resolvedTmdb) {
          // Authoritative TMDB ID always overrides stale 4umovies tmdb_id
          movie.tmdb_id = resolvedTmdb;
          if (!Array.isArray(movie.audio_languages) || movie.audio_languages.length === 0) {
            const wxKind = movie.type === 'series' || isTv ? 'tv' : 'movie';
            const wxdbDetails = await fetchJsonWithTimeout(
              `https://fk.nxsha.xyz/api/v1/wxdb/3/${wxKind}/${encodeURIComponent(resolvedTmdb)}`,
              4500
            ).catch(() => null);
            const langs = mapWxdbLanguages(wxdbDetails);
            if (langs.length > 0) movie.audio_languages = langs;
          }
        }
      }

      if (movie && (!Array.isArray(movie.audio_languages) || movie.audio_languages.length === 0)) {
        movie.audio_languages = ['Original Audio'];
      }

      if (!movie) return null;
      return { success: true, movie, related };
    });

    if (!payload) {
      return res.status(404).json({ success: false, error: 'Title not found' });
    }
    return res.json(payload);
  } catch (err: any) {
    return res.status(502).json({ success: false, error: err?.message || 'Detail fetch failed' });
  }
});

// ============================================================================
// 1B. AD-FREE SERVER 1 STREAM RESOLVER, HLS PROXY & SUBTITLE CONVERTER
// ============================================================================
let cachedNxshaKey = '38c8cd65d781936f4b9fe1fd985234fd7335699855051abf76ea3493bcfc0120';

function evpKdf(password: string, salt: Buffer) {
  let d = Buffer.alloc(0);
  let prev = Buffer.alloc(0);
  while (d.length < 48) {
    prev = crypto
      .createHash('md5')
      .update(Buffer.concat([prev, Buffer.from(password, 'utf8'), salt]))
      .digest();
    d = Buffer.concat([d, prev]);
  }
  return { key: d.subarray(0, 32), iv: d.subarray(32, 48) };
}

function nxshaEncrypt(obj: Record<string, unknown>, keyStr = cachedNxshaKey): string {
  const payload = JSON.stringify({
    ...obj,
    _req_ts: Date.now(),
    _req_salt: Math.random().toString(36).substring(2, 12),
  });
  const salt = crypto.randomBytes(8);
  const { key, iv } = evpKdf(keyStr, salt);
  const cipher = crypto.createCipheriv('aes-256-cbc', key, iv);
  const encrypted = Buffer.concat([
    Buffer.from('Salted__', 'utf8'),
    salt,
    cipher.update(payload, 'utf8'),
    cipher.final(),
  ]);
  return encrypted.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
}

function nxshaDecrypt(token: string, keyStr = cachedNxshaKey): any {
  if (!token) return null;
  let b64 = token.replace(/-/g, '+').replace(/_/g, '/');
  while (b64.length % 4 !== 0) b64 += '=';
  const buf = Buffer.from(b64, 'base64');
  if (buf.length < 17) return null;
  const salt = buf.subarray(8, 16);
  const data = buf.subarray(16);
  const { key, iv } = evpKdf(keyStr, salt);
  const decipher = crypto.createDecipheriv('aes-256-cbc', key, iv);
  const decrypted = Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
  return JSON.parse(decrypted);
}

async function refreshNxshaKey(): Promise<string> {
  try {
    const html = await (
      await fetch('https://nxsha.space/embed/movie/1726', {
        headers: { 'User-Agent': BROWSER_UA },
        signal: AbortSignal.timeout(4500),
      })
    ).text();
    const chunkMatches = [...html.matchAll(/\/_next\/static\/chunks\/([a-zA-Z0-9_-]+\.js)/g)].map(
      (m) => m[1]
    );
    for (const chunk of chunkMatches.slice(0, 6)) {
      const js = await (
        await fetch(`https://nxsha.space/_next/static/chunks/${chunk}`, {
          headers: { 'User-Agent': BROWSER_UA },
          signal: AbortSignal.timeout(3500),
        })
      ).text();
      const dynamicMatch = js.match(/static\/chunks\/([a-zA-Z0-9_-]+\.js)/g) || [];
      for (const rel of [chunk, ...dynamicMatch.map((d) => d.replace('static/chunks/', ''))]) {
        const subJs =
          rel === chunk
            ? js
            : await (
                await fetch(`https://nxsha.space/_next/static/chunks/${rel}`, {
                  headers: { 'User-Agent': BROWSER_UA },
                  signal: AbortSignal.timeout(3500),
                })
              ).text();
        const keyHit = subJs.match(/41159[^}]{0,250}?"([a-f0-9]{64})"/);
        if (keyHit?.[1]) {
          cachedNxshaKey = keyHit[1];
          return cachedNxshaKey;
        }
      }
    }
  } catch {
    // keep fallback key
  }
  return cachedNxshaKey;
}

function isPrivateIp(ip: string): boolean {
  const clean = ip.trim().toLowerCase();
  if (clean.startsWith('::ffff:')) {
    const inner = clean.slice(7);
    if (net.isIPv4(inner)) return isPrivateIp(inner);
  }
  if (net.isIPv4(clean)) {
    const parts = clean.split('.').map(Number);
    if (parts[0] === 0 || parts[0] === 10 || parts[0] === 127) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true;
    return false;
  }
  return (
    clean === '::1' ||
    clean === '::' ||
    clean.startsWith('fc') ||
    clean.startsWith('fd') ||
    clean.startsWith('fe80') ||
    clean.startsWith('::ffff:')
  );
}

const validatedHostCache = new Map<string, { safe: boolean; expiresAt: number }>();

async function validatePublicHttpUrl(rawUrl: string): Promise<URL | null> {
  try {
    if (!rawUrl || rawUrl.length > 2048) return null;
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    const host = parsed.hostname.toLowerCase();
    if (
      !host ||
      host === 'localhost' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      isPrivateIp(host)
    ) {
      return null;
    }
    const now = Date.now();
    const cachedHost = validatedHostCache.get(host);
    if (cachedHost && now < cachedHost.expiresAt) {
      return cachedHost.safe ? parsed : null;
    }
    const records = await dns.lookup(host, { all: true }).catch(() => []);
    const isUnsafe = records.some((r) => isPrivateIp(r.address));
    if (records.length > 0) {
      validatedHostCache.set(host, { safe: !isUnsafe, expiresAt: now + 10 * 60_000 });
      if (validatedHostCache.size > 1500) validatedHostCache.clear();
    }
    if (isUnsafe) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

async function safePublicFetch(
  initialUrl: string,
  init: RequestInit,
  maxRedirects = 3
): Promise<Response> {
  let currentUrl = initialUrl;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const valid = await validatePublicHttpUrl(currentUrl);
    if (!valid) {
      throw new Error('Disallowed redirect destination');
    }
    const res = await fetch(valid.toString(), { ...init, redirect: 'manual' });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      await res.body?.cancel().catch(() => {});
      if (!loc) throw new Error('Redirect without location');
      currentUrl = new URL(loc, valid.toString()).toString();
      continue;
    }
    return res;
  }
  throw new Error('Too many redirects');
}

// Prioritize exact-ID scrapers first to avoid title-fuzzy wrong-movie matches
const PROVIDER_PRIORITY: Record<string, number> = {
  castle: 100,
  watchout: 96,
  'rive-citadel': 94,
  purstream: 92,
  awsind: 88,
  'rive-hindicast': 86,
  streamflix: 80,
  mahalala: 76,
  vixolity: 74,
  toonstream: 72,
  tamilblasters: 70,
  'rive-flowcast': 64,
  'rive-primevids': 60,
  hdhub4u: 52,
  moviesdrive: 50,
};

async function resolveTmdbByTitle(
  title: string,
  mediaType: 'tv' | 'movie'
): Promise<{ tmdbId: string; overview?: string; backdrop?: string; poster?: string; year?: string; rating?: string } | null> {
  const cleanTitle = title.replace(/\s*\(\d{4}\)\s*$/g, '').trim();
  if (!cleanTitle) return null;
  try {
    const data = await cachedFetch(`tmdb:title:${mediaType}:${cleanTitle.toLowerCase()}`, 60 * 60 * 1000, async () => {
      const url = `https://fk.nxsha.xyz/api/v1/wxdb/3/search/${mediaType}?query=${encodeURIComponent(cleanTitle)}`;
      let res = await fetchJsonWithTimeout(url, 3200).catch(() => null);
      let first = Array.isArray(res?.results) ? res.results[0] : null;
      if (!first) {
        res = await fetchJsonWithTimeout(
          `https://fk.nxsha.xyz/api/v1/wxdb/3/search/multi?query=${encodeURIComponent(cleanTitle)}`,
          3200
        ).catch(() => null);
        first = Array.isArray(res?.results)
          ? res.results.find((r: any) => r.media_type === 'tv' || r.media_type === 'movie')
          : null;
      }
      if (!first?.id) return null;
      return {
        tmdbId: String(first.id),
        overview: String(first.overview || ''),
        backdrop: first.backdrop_path ? `https://image.tmdb.org/t/p/w1280${first.backdrop_path}` : '',
        poster: first.poster_path ? `https://image.tmdb.org/t/p/w500${first.poster_path}` : '',
        year: String(first.release_date || first.first_air_date || '').slice(0, 4),
        rating: first.vote_average ? Number(first.vote_average).toFixed(1) : '',
      };
    });
    return data;
  } catch {
    return null;
  }
}

function scoreStreamLabel(label: string, scraper: string): number {
  const lower = label.toLowerCase();
  let score = PROVIDER_PRIORITY[scraper] || 45;
  if (lower.includes('hindi') || lower.includes('हिन्दी') || lower.includes('multi')) score += 25;
  if (lower.includes('english')) score += 10;
  if (lower.includes('2160') || lower.includes('4k')) score += 18;
  else if (lower.includes('1080') || lower.includes('fhd')) score += 14;
  else if (lower.includes('720')) score += 8;
  if (lower.includes('cam') || lower.includes('ts')) score -= 30;
  return score;
}

async function resolveNetStreamsPayload(opts: {
  tmdbId?: string;
  imdbId?: string;
  titleHint?: string;
  mediaType: 'tv' | 'movie';
  season: number;
  episode: number;
}) {
  let tmdbId = (opts.tmdbId || '').trim();
  let imdbId = (opts.imdbId || '').trim();
  const titleHint = (opts.titleHint || '').trim().slice(0, 120);
  const { mediaType, season, episode } = opts;

  if (!tmdbId && imdbId.startsWith('tmdb-')) {
    tmdbId = imdbId.split('-').pop() || '';
    imdbId = '';
  }

  if ((!tmdbId || !/^\d+$/.test(tmdbId)) && imdbId.startsWith('tt')) {
    const authTmdb = await resolveAuthoritativeTmdbId(imdbId, mediaType === 'tv');
    if (authTmdb) {
      tmdbId = authTmdb;
    }
  }

  if ((!tmdbId || !/^\d+$/.test(tmdbId)) && titleHint) {
    const byTitle = await resolveTmdbByTitle(titleHint, mediaType);
    if (byTitle?.tmdbId) {
      tmdbId = byTitle.tmdbId;
    }
  }

  if (!tmdbId && !imdbId.startsWith('tt')) {
    return null;
  }

  const cacheKey = `net:streams:${tmdbId}:${imdbId}:${mediaType}:${season}:${episode}`;
  return cachedFetch(cacheKey, 20 * 60 * 1000, async () => {
      const baseParams: Record<string, unknown> = {
        tmdbId: tmdbId || '',
        imdb_id: imdbId || '',
        type: mediaType,
        ...(mediaType === 'tv' ? { season, episode } : {}),
      };

      const nxHeaders = {
        'User-Agent': BROWSER_UA,
        Referer: `https://nxsha.space/embed/${mediaType}/${tmdbId || imdbId}`,
        Origin: 'https://nxsha.space',
      };

      const fetchEncryptedNxsha = async (endpoint: string, timeoutMs = 2600) => {
        const r = await fetch(endpoint, { headers: nxHeaders, signal: AbortSignal.timeout(timeoutMs) });
        if (r.status === 429) throw new Error('RATE_LIMITED');
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const text = await r.text();
        if (text.startsWith('Too Many')) throw new Error('RATE_LIMITED');
        const json = JSON.parse(text);
        return nxshaDecrypt(json?._hash);
      };

      // Kick off subtitles, external IMDb lookup (if missing), and server list in parallel
      const extImdbPromise =
        tmdbId && !imdbId
          ? fetchJsonWithTimeout(
              `https://fk.nxsha.xyz/api/v1/wxdb/3/${mediaType}/${encodeURIComponent(tmdbId)}/external_ids`,
              1800
            ).catch(() => null)
          : Promise.resolve(null);

      const subsPromise = fetchEncryptedNxsha(
        `https://nxsha.space/api/subtitles?q=${encodeURIComponent(
          nxshaEncrypt({
            tmdbId: tmdbId || '',
            type: mediaType,
            ...(mediaType === 'tv' ? { season, episode } : {}),
          })
        )}`,
        2200
      ).catch(() => null);

      let serversPayload = await fetchEncryptedNxsha(
        `https://nxsha.space/api/servers?q=${encodeURIComponent(nxshaEncrypt(baseParams))}`,
        2500
      ).catch(() => null);

      if (!serversPayload?.servers) {
        await refreshNxshaKey();
        serversPayload = await fetchEncryptedNxsha(
          `https://nxsha.space/api/servers?q=${encodeURIComponent(nxshaEncrypt(baseParams))}`,
          2500
        ).catch(() => null);
      }

      const ext = await extImdbPromise;
      if (!imdbId && ext?.imdb_id) {
        imdbId = String(ext.imdb_id);
        baseParams.imdb_id = imdbId;
      }

      const rawServers: any[] = Array.isArray(serversPayload?.servers) ? serversPayload.servers : [];
      // Take top 5 trusted exact-ID providers and query in parallel for fast startup
      const candidateServers = rawServers
        .filter(
          (s) =>
            s &&
            !s.isDisable &&
            s.scraper &&
            !String(s.scraper).startsWith('em-') &&
            s.scraper !== 'nitro' &&
            s.scraper !== 'vidapi'
        )
        .sort((a, b) => (PROVIDER_PRIORITY[b.scraper] || 40) - (PROVIDER_PRIORITY[a.scraper] || 40))
        .slice(0, 5);

      const flatCandidates: any[] = [];
      const seenUrls = new Set<string>();

      const providerResults = await Promise.allSettled(
        candidateServers.map(async (srv) => {
          const q = encodeURIComponent(
            nxshaEncrypt({
              ex_lang: false,
              provider: srv.scraper,
              ...baseParams,
            })
          );
          const data = await fetchEncryptedNxsha(`https://nxsha.space/api/sources?q=${q}`, 2500);
          const list = Array.isArray(data?.sources) ? data.sources : [];
          return list
            .filter((src: any) => src?.url && !src.isEmbed && /^https?:\/\//i.test(src.url))
            .map((src: any) => ({
              providerName: srv.name || srv.scraper,
              scraper: srv.scraper,
              id: `${srv.scraper}-${src.id || Math.random().toString(36).slice(2, 7)}`,
              label: String(src.label || src.quality || srv.name || 'HD Stream'),
              quality: String(src.quality || 'HD'),
              url: String(src.url),
              headers: src.headers && typeof src.headers === 'object' ? src.headers : {},
            }));
        })
      );

      for (const resItem of providerResults) {
        if (resItem.status !== 'fulfilled') continue;
        for (const s of resItem.value) {
          if (seenUrls.has(s.url)) continue;
          seenUrls.add(s.url);
          flatCandidates.push(s);
        }
      }

      // Probe one sample URL per provider tightly (1150ms timeout) so dead CDNs never hold up playback
      const firstByScraper = new Map<string, any>();
      for (const c of flatCandidates) {
        if (!firstByScraper.has(c.scraper)) firstByScraper.set(c.scraper, c);
      }

      const scraperStatus = new Map<
        string,
        { ok: boolean; needsProxy: boolean; kind: 'hls' | 'video' }
      >();

      await Promise.allSettled(
        Array.from(firstByScraper.entries()).map(async ([scraper, sample]) => {
          const valid = await validatePublicHttpUrl(sample.url);
          if (!valid) {
            scraperStatus.set(scraper, { ok: false, needsProxy: true, kind: 'hls' });
            return;
          }
          try {
            const mightBePlaylist =
              sample.url.includes('.m3u8') ||
              sample.url.includes('/hls') ||
              sample.url.includes('master.txt');
            const probe = await safePublicFetch(
              sample.url,
              {
                method: 'GET',
                headers: {
                  'User-Agent': BROWSER_UA,
                  Origin: 'https://nxsha.space',
                  Referer: 'https://nxsha.space/',
                  ...(mightBePlaylist ? {} : { Range: 'bytes=0-1023' }),
                  ...sample.headers,
                },
                signal: AbortSignal.timeout(1850),
              },
              2
            );
            if (!probe.ok && probe.status !== 206) {
              await probe.body?.cancel().catch(() => {});
              scraperStatus.set(scraper, { ok: false, needsProxy: true, kind: 'hls' });
              return;
            }
            const ct = (probe.headers.get('content-type') || '').toLowerCase();
            if (ct.includes('text/html')) {
              scraperStatus.set(scraper, { ok: false, needsProxy: true, kind: 'hls' });
              return;
            }
            const acao = (probe.headers.get('access-control-allow-origin') || '').trim();
            const isM3u8 =
              ct.includes('mpegurl') ||
              sample.url.includes('.m3u8') ||
              sample.url.includes('/hls') ||
              ct.includes('text/plain');
            if (isM3u8) {
              const snippet = await probe.text().catch(() => '');
              if (!snippet.includes('#EXTM3U')) {
                scraperStatus.set(scraper, { ok: false, needsProxy: true, kind: 'hls' });
                return;
              }
            } else {
              await probe.body?.cancel().catch(() => {});
            }
            scraperStatus.set(scraper, {
              ok: true,
              needsProxy: acao !== '*',
              kind: isM3u8 ? 'hls' : 'video',
            });
          } catch {
            scraperStatus.set(scraper, { ok: false, needsProxy: true, kind: 'hls' });
          }
        })
      );

      const verifiedStreams = flatCandidates
        .filter((c) => scraperStatus.get(c.scraper)?.ok)
        .map((c) => {
          const st = scraperStatus.get(c.scraper)!;
          const isHls =
            st.kind === 'hls' ||
            c.url.includes('.m3u8') ||
            c.url.includes('/hls') ||
            c.url.includes('master.txt');
          const signedProxy = buildSignedProxyUrl('/api/net/hls-proxy', c.url);
          const playUrl = st.needsProxy ? signedProxy : c.url;
          return {
            id: c.id,
            provider: c.providerName,
            scraper: c.scraper,
            label: c.label,
            quality: c.quality,
            kind: isHls ? ('hls' as const) : ('video' as const),
            playUrl,
            proxyUrl: signedProxy,
            score: scoreStreamLabel(c.label, c.scraper) + (isHls ? 20 : 0),
          };
        })
        .sort((a, b) => b.score - a.score);

      // Do not allow slow subtitles to delay stream startup
      const subsData = await Promise.race([
        subsPromise,
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 1200)),
      ]);
      const rawSubs: any[] = Array.isArray(subsData?.subtitles) ? subsData.subtitles : [];
      const seenSubLang = new Set<string>();
      const subtitles = rawSubs
        .filter((sub) => sub?.uri && /^https?:\/\//i.test(sub.uri))
        .filter((sub) => {
          const key = String(sub.title || sub.language || '').toLowerCase();
          if (!key || seenSubLang.has(key)) return false;
          seenSubLang.add(key);
          return true;
        })
        .slice(0, 12)
        .map((sub) => ({
          id: String(sub.id || sub.language || sub.title),
          label: String(sub.title || sub.language || 'Subtitle'),
          language: String(sub.language || 'en'),
          url: buildSignedProxyUrl('/api/net/subtitle', String(sub.uri)),
        }));

      return {
        success: true,
        tmdbId,
        imdbId,
        streams: verifiedStreams,
        subtitles,
      };
    });
}

app.get('/api/net/streams', async (req, res) => {
  if (!hasValidAccessKey(req)) {
    return res.status(403).json({
      success: false,
      requiresAccessKey: true,
      error: '24-hour Access Key required. Complete the Get Key task to watch.',
    });
  }
  try {
    const rawType = String(req.query.type || 'movie').toLowerCase();
    const mediaType = rawType === 'series' || rawType === 'tv' ? 'tv' : 'movie';
    const result = await resolveNetStreamsPayload({
      tmdbId: String(req.query.tmdbId || ''),
      imdbId: String(req.query.imdbId || ''),
      titleHint: String(req.query.title || ''),
      mediaType,
      season: Number(req.query.season || 1),
      episode: Number(req.query.episode || 1),
    });
    if (!result) {
      return res.status(400).json({ success: false, streams: [], subtitles: [] });
    }
    return res.json(result);
  } catch {
    return res
      .status(502)
      .json({ success: false, streams: [], subtitles: [], error: 'Streams temporarily unavailable' });
  }
});

app.get('/api/net/hls-proxy', async (req, res) => {
  const rawUrl = String(req.query.url || '').trim();
  const expStr = String(req.query.exp || '');
  const sig = String(req.query.sig || '');
  if (!verifySignedProxyUrl(rawUrl, expStr, sig)) {
    return res.status(403).send('Invalid or expired stream signature');
  }
  const parsed = await validatePublicHttpUrl(rawUrl);
  if (!parsed) {
    return res.status(400).send('Invalid or disallowed stream URL');
  }

  try {
    const reqHeaders: Record<string, string> = {
      'User-Agent': BROWSER_UA,
      Origin: 'https://nxsha.space',
      Referer: 'https://nxsha.space/',
    };

    const rawRange = req.headers.range ? String(req.headers.range) : '';
    // Keep chunk size <= 3 MB so Vercel/Cloud serverless 4.5 MB payload limits never drop video segments
    const MAX_CHUNK = 3 * 1024 * 1024;
    const rm = rawRange.match(/bytes=(\d+)-(\d*)/);
    if (rm) {
      const start = Number(rm[1]);
      const reqEnd = rm[2] ? Number(rm[2]) : start + MAX_CHUNK - 1;
      const cappedEnd = Math.min(reqEnd, start + MAX_CHUNK - 1);
      reqHeaders.Range = `bytes=${start}-${cappedEnd}`;
    }

    let upstream: Response | null = null;
    let lastStatus = 502;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const resAttempt = await safePublicFetch(parsed.toString(), {
          headers: reqHeaders,
          signal: AbortSignal.timeout(18000),
        });
        lastStatus = resAttempt.status;
        if (
          resAttempt.status === 429 ||
          resAttempt.status === 500 ||
          resAttempt.status === 502 ||
          resAttempt.status === 503 ||
          resAttempt.status === 504
        ) {
          await resAttempt.body?.cancel().catch(() => {});
          if (attempt < 2) {
            await new Promise((r) => setTimeout(r, 220 * (attempt + 1)));
            continue;
          }
        }
        upstream = resAttempt;
        break;
      } catch {
        if (attempt < 2) {
          await new Promise((r) => setTimeout(r, 220 * (attempt + 1)));
          continue;
        }
      }
    }

    if (!upstream) {
      return res.status(lastStatus || 502).send('Upstream stream unavailable');
    }

    if (!upstream.ok && upstream.status !== 206) {
      await upstream.body?.cancel().catch(() => {});
      return res.status(upstream.status).send('Upstream stream error');
    }

    const finalUrl = upstream.url || parsed.toString();
    const ct = (upstream.headers.get('content-type') || '').toLowerCase();
    const looksLikePlaylist =
      ct.includes('mpegurl') ||
      ct.includes('text/plain') ||
      finalUrl.includes('.m3u8') ||
      finalUrl.includes('index-a') ||
      finalUrl.includes('index-v') ||
      finalUrl.includes('iframes-v');

    if (looksLikePlaylist) {
      const text = await upstream.text();
      if (text.length > 2 * 1024 * 1024) {
        return res.status(413).send('Playlist too large');
      }
      if (text.trimStart().startsWith('#EXTM3U')) {
        const rewritten = text
          .split(/\r?\n/)
          .map((line) => {
            const trimmed = line.trim();
            if (!trimmed) return line;
            if (trimmed.startsWith('#')) {
              return line.replace(/URI="([^"]+)"/g, (_m, uriRef) => {
                try {
                  const abs = new URL(uriRef, finalUrl).toString();
                  return `URI="${buildSignedProxyUrl('/api/net/hls-proxy', abs)}"`;
                } catch {
                  return `URI="${uriRef}"`;
                }
              });
            }
            try {
              const abs = new URL(trimmed, finalUrl).toString();
              return buildSignedProxyUrl('/api/net/hls-proxy', abs);
            } catch {
              return line;
            }
          })
          .join('\n');

        res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        return res.send(rewritten);
      }
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      return res.send(text);
    }

    const clHeader = upstream.headers.get('content-length');
    const MAX_SEGMENT_BYTES = 24 * 1024 * 1024;
    if (clHeader && Number(clHeader) > MAX_SEGMENT_BYTES && !rawRange) {
      await upstream.body?.cancel().catch(() => {});
      return res.status(413).send('Segment too large without range');
    }

    res.status(upstream.status);
    const safeCt =
      ct.startsWith('image/') || ct.includes('text/plain')
        ? 'video/mp2t'
        : ct || 'application/octet-stream';
    res.setHeader('Content-Type', safeCt);
    const cr = upstream.headers.get('content-range');
    const ar = upstream.headers.get('accept-ranges');
    if (cr) res.setHeader('Content-Range', cr);
    if (ar) res.setHeader('Accept-Ranges', ar);
    if (clHeader) res.setHeader('Content-Length', clHeader);
    res.setHeader('Cache-Control', 'public, max-age=1800');

    if (!upstream.body) {
      return res.end();
    }

    const reader = upstream.body.getReader();
    let totalSent = 0;
    let aborted = false;
    req.on('close', () => {
      aborted = true;
      reader.cancel().catch(() => {});
    });

    while (!aborted) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value && !aborted) {
        totalSent += value.byteLength;
        if (totalSent > MAX_SEGMENT_BYTES) {
          await reader.cancel().catch(() => {});
          break;
        }
        const canContinue = res.write(value);
        if (!canContinue && !aborted) {
          await new Promise<void>((resolve) => {
            const doneWait = () => {
              res.off('drain', doneWait);
              res.off('close', doneWait);
              resolve();
            };
            res.once('drain', doneWait);
            res.once('close', doneWait);
          });
        }
      }
    }
    if (!aborted) {
      return res.end();
    }
  } catch {
    if (!res.headersSent) {
      return res.status(502).send('Stream proxy unavailable');
    }
  }
});

app.get('/api/net/subtitle', async (req, res) => {
  const rawUrl = String(req.query.url || '').trim();
  const expStr = String(req.query.exp || '');
  const sig = String(req.query.sig || '');
  if (!verifySignedProxyUrl(rawUrl, expStr, sig)) {
    return res.status(403).send('Invalid or expired subtitle signature');
  }
  const parsed = await validatePublicHttpUrl(rawUrl);
  if (!parsed) {
    return res.status(400).send('Invalid subtitle URL');
  }
  try {
    const upstream = await safePublicFetch(parsed.toString(), {
      headers: { 'User-Agent': BROWSER_UA },
      signal: AbortSignal.timeout(8000),
    });
    if (!upstream.ok) return res.status(upstream.status).send('Subtitle unavailable');
    let text = await upstream.text();
    if (text.length > 2 * 1024 * 1024) {
      return res.status(413).send('Subtitle file too large');
    }
    text = text
      .replace(/^\uFEFF/, '')
      .replace(/\r+/g, '')
      .replace(/\u0000/g, '')
      .replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2');
    if (!text.trimStart().startsWith('WEBVTT')) {
      text = `WEBVTT\n\n${text}`;
    }
    res.setHeader('Content-Type', 'text/vtt; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    return res.send(text);
  } catch {
    return res.status(502).send('Subtitle temporarily unavailable');
  }
});

// ============================================================================
// 2. SONY LIV API Proxy (114-Show Catalog + Live Episodes + Relative DASH Proxy)
// ============================================================================
app.get('/api/sony/catalog', (_req, res) => {
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.json({
    success: true,
    totalShows: sonyCatalogData.shows.length,
    categories: sonyCatalogData.categories,
    shows: sonyCatalogData.shows,
  });
});

app.get('/api/sony/episodes', async (req, res) => {
  const showId = String(req.query.show || '').trim();
  const seasonId = String(req.query.season || '').trim();
  if (!showId || !/^[a-zA-Z0-9_-]{1,64}$/.test(showId)) {
    return res.status(400).json({ status: 'ERROR', message: 'Invalid show id' });
  }
  if (seasonId && !/^[a-zA-Z0-9_-]{1,64}$/.test(seasonId)) {
    return res.status(400).json({ status: 'ERROR', message: 'Invalid season id' });
  }

  try {
    const data = await cachedFetch(`sony:eps:${showId}:${seasonId}`, 15 * 60 * 1000, async () => {
      const url = `https://asmultiverse.site/yt-down/episodes.php?show=${encodeURIComponent(showId)}${
        seasonId ? `&season=${encodeURIComponent(seasonId)}` : ''
      }`;
      return fetchJsonWithTimeout(url, 8000);
    });
    res.json(data);
  } catch {
    res.status(502).json({ status: 'ERROR', message: 'Episodes temporarily unavailable' });
  }
});

app.get('/api/sony/stream.mpd', async (req, res) => {
  const ua = String(req.get('user-agent') || '');
  const ipPrefix = getClientIpPrefix(req);
  const mt = String(req.query.mt || '').trim();
  const cookieAuthorized = hasValidHumanShield(req) && hasSectionUnlock(req, ['sony']);
  const ticketAuthorized = verifyMediaTicket(mt, ua, ipPrefix, 'sony');
  if (!cookieAuthorized && !ticketAuthorized) {
    return res.status(403).send(CLONE_BLOCK_MESSAGE);
  }
  if (!hasValidAccessKey(req)) {
    return res.status(403).send('24-hour Access Key required.');
  }

  const id = String(req.query.id || '').trim();
  if (!id || !/^[a-zA-Z0-9_-]{1,80}$/.test(id)) {
    return res.status(400).send('Invalid episode id');
  }

  try {
    const upstreamUrl = `https://asmultiverse.site/yt-down/stream.php?id=${encodeURIComponent(id)}`;
    const upstream = await safePublicFetch(upstreamUrl, {
      headers: { 'User-Agent': BROWSER_UA },
      signal: AbortSignal.timeout(8000),
    });
    if (!upstream.ok) {
      return res.status(upstream.status).send('Stream unavailable');
    }
    let mpdText = await upstream.text();

    // Rewrite BaseURL to HMAC-signed /api/sony/cdn/<b64>.<exp>.<sig>/ so CDN proxy cannot be abused
    mpdText = mpdText.replace(/<BaseURL>(https?:\/\/[^<]+)<\/BaseURL>/gi, (_match, rawUrl) => {
      const normalized = rawUrl.endsWith('/') ? rawUrl : `${rawUrl}/`;
      const b64 = Buffer.from(normalized, 'utf-8').toString('base64url');
      const exp = Date.now() + 6 * 3600 * 1000;
      const sig = hmacSign(`sonycdn|${b64}|${exp}`);
      return `<BaseURL>/api/sony/cdn/${b64}.${exp}.${sig}/</BaseURL>`;
    });

    res.setHeader('Content-Type', 'application/dash+xml');
    res.setHeader('Cache-Control', 'no-store');
    res.send(mpdText);
  } catch {
    res.status(502).send('Stream manifest unavailable');
  }
});

app.get('/api/sony/cdn/:token/*', async (req, res) => {
  try {
    const token = String(req.params.token || '');
    const parts = token.split('.');
    if (parts.length !== 3) {
      return res.status(403).send('Invalid CDN token');
    }
    const [b64, expStr, sig] = parts;
    const exp = Number(expStr);
    if (!Number.isFinite(exp) || exp < Date.now() || !hmacVerify(`sonycdn|${b64}|${exp}`, sig)) {
      return res.status(403).send('Expired or invalid CDN signature');
    }

    const baseUrl = Buffer.from(b64, 'base64url').toString('utf-8');
    if (!baseUrl.startsWith('https://')) {
      return res.status(400).send('Invalid base URL');
    }
    const suffix = (req.params as Record<string, string>)[0] || '';
    if (suffix.includes('..') || suffix.includes('@') || suffix.includes('\\') || /[\r\n\0]/.test(suffix)) {
      return res.status(400).send('Invalid segment path');
    }
    const qs = sanitizeForwardedQuery(req.query as Record<string, unknown>);
    const targetUrl = `${baseUrl}${suffix}${qs}`;
    const valid = await validatePublicHttpUrl(targetUrl);
    if (!valid || valid.username || valid.password) {
      return res.status(400).send('Disallowed CDN host');
    }

    let upstream: Response | null = null;
    let lastStatus = 502;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const resAttempt = await safePublicFetch(valid.toString(), {
          headers: {
            'User-Agent': BROWSER_UA,
            Origin: 'https://www.sonyliv.com',
            Referer: 'https://www.sonyliv.com/',
          },
          signal: AbortSignal.timeout(14000),
        });
        lastStatus = resAttempt.status;
        if (
          resAttempt.status === 429 ||
          resAttempt.status === 500 ||
          resAttempt.status === 502 ||
          resAttempt.status === 503 ||
          resAttempt.status === 504
        ) {
          await resAttempt.body?.cancel().catch(() => {});
          if (attempt < 2) {
            await new Promise((r) => setTimeout(r, 200 * (attempt + 1)));
            continue;
          }
        }
        upstream = resAttempt;
        break;
      } catch {
        if (attempt < 2) {
          await new Promise((r) => setTimeout(r, 200 * (attempt + 1)));
          continue;
        }
      }
    }

    if (!upstream) {
      return res.status(lastStatus || 502).send('CDN proxy temporarily unavailable');
    }

    if (!upstream.ok) {
      await upstream.body?.cancel().catch(() => {});
      return res.status(upstream.status).send('Segment error');
    }

    const ct = upstream.headers.get('content-type');
    if (ct) res.setHeader('Content-Type', ct);
    res.setHeader('Cache-Control', 'public, max-age=1800');
    const arrayBuf = await upstream.arrayBuffer();
    res.send(Buffer.from(arrayBuf));
  } catch {
    res.status(502).send('CDN proxy temporarily unavailable');
  }
});

// ============================================================================
// 3. DESITV API Proxy (Cached Catalog + Ad-Stripped Stream + 2MB Range Proxy)
// ============================================================================
app.get('/api/desitv/catalog', async (_req, res) => {
  try {
    const data = await cachedFetch('desitv:catalog', 10 * 60 * 1000, async () => {
      return fetchJsonWithTimeout('https://desitv.4umovies.site/data/serials.json', 8000);
    });
    res.json({ success: true, ...data });
  } catch {
    res.status(502).json({ success: false, error: 'DesiTV catalog temporarily unavailable' });
  }
});

function hasDesiMediaAuthorization(req: express.Request): boolean {
  const ua = String(req.get('user-agent') || '');
  const ipPrefix = getClientIpPrefix(req);
  const hasShield = hasValidHumanShield(req) || verifyMediaTicket(String(req.query.mt || '').trim(), ua, ipPrefix);
  let hasKey = Boolean(hasValidAccessKey(req));
  const ref = String(req.get('referer') || '').trim();
  if ((!hasShield || !hasKey) && ref) {
    try {
      const refUrl = new URL(ref);
      const refMt = refUrl.searchParams.get('mt') || '';
      const refAk = refUrl.searchParams.get('ak') || '';
      const refUid = verifySignedUidToken(refUrl.searchParams.get('uid') || '');
      if (refUrl.pathname === '/api/desitv/stream') {
        const refShieldOk = hasShield || verifyMediaTicket(refMt, ua, ipPrefix);
        const refKeyOk = hasKey || Boolean(verifyAccessKeyToken(refAk, refUid, ua));
        if (refShieldOk && refKeyOk) return true;
      }
    } catch {
      // ignore invalid referer
    }
  }
  return Boolean(hasShield && hasKey);
}

app.get('/api/desitv/stream', async (req, res) => {
  const ua = String(req.get('user-agent') || '');
  const ipPrefix = getClientIpPrefix(req);
  const mt = String(req.query.mt || '').trim();
  const cookieOk = hasValidHumanShield(req) && hasSectionUnlock(req, ['desitv']);
  const ticketOk = verifyMediaTicket(mt, ua, ipPrefix, 'desitv');
  if ((!cookieOk && !ticketOk) || !hasValidAccessKey(req)) {
    return res.status(403).type('text/plain').send(CLONE_BLOCK_MESSAGE);
  }

  try {
    const target = String(req.query.target || '').trim();
    if (target) {
      const validTarget = await validatePublicHttpUrl(target);
      if (!validTarget) {
        return res.status(400).send('Invalid stream target');
      }
    }
    const qs = sanitizeForwardedQuery(req.query as Record<string, unknown>, [
      'v',
      'parts',
      'target',
      'type',
    ]);
    const upstream = await safePublicFetch(`https://desitv.4umovies.site/api/stream${qs}`, {
      headers: { 'User-Agent': BROWSER_UA, Referer: 'https://desitv.4umovies.site/' },
      signal: AbortSignal.timeout(8000),
    });
    let html = await upstream.text();
    html = html
      .replace(
        /<script[^>]+(?:src=["']https?:\/\/[^"']*(?:bancadeltempoidea|nap5k|monetag|adsterra|popads|popcash|yandex|doubleclick|googlesyndication)[^"']*["'])[^>]*>[\s\S]*?<\/script>/gi,
        ''
      )
      .replace(
        /<script[^>]+(bancadeltempoidea|nap5k|monetag|adsterra|popads|popcash)[^>]*>[\s\S]*?<\/script>/gi,
        ''
      )
      .replace(/<script[^>]*challenge-platform[^>]*>[\s\S]*?<\/script>/gi, '')
      .replace(/<(?:iframe|object|embed)\b[^>]*>[\s\S]*?<\/(?:iframe|object|embed)>/gi, '')
      .replace(/<meta[^>]+http-equiv=["']?refresh["']?[^>]*>/gi, '')
      .replace(/\s(href|src)\s*=\s*["']\s*javascript:[^"']*["']/gi, ' $1="#"')
      .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
    const blockerScript = `<script>try{Object.defineProperty(window,'open',{value:function(){return null},configurable:true});}catch(e){}</script>`;
    html = html.replace('<head>', `<head>${blockerScript}`);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self' https: blob: data:; script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net https://cdnjs.cloudflare.com https://content.jwplatform.com https://ssl.p.jwpcdn.com; style-src 'self' 'unsafe-inline' https:; img-src 'self' https: data: blob:; media-src 'self' https: blob: data:; connect-src 'self' https:; object-src 'none'; base-uri 'none'; frame-ancestors 'self'"
    );
    res.send(html);
  } catch {
    res.status(502).send(
      `<body style="background:#000;color:#fff;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;">Stream temporarily unavailable.</body>`
    );
  }
});

app.get('/api/video', async (req, res) => {
  if (!hasDesiMediaAuthorization(req)) {
    return res.status(403).send(CLONE_BLOCK_MESSAGE);
  }
  try {
    const qs = sanitizeForwardedQuery(req.query as Record<string, unknown>, [
      'v',
      'part',
      'token',
      'id',
      'file',
    ]);
    const headers: Record<string, string> = {
      'User-Agent': BROWSER_UA,
      Referer: 'https://desitv.4umovies.site/',
    };

    const MAX_CHUNK = 2 * 1024 * 1024;
    const rawRange = req.headers.range ? String(req.headers.range) : '';
    const m = rawRange.match(/bytes=(\d+)-(\d*)/);
    if (m) {
      const start = Number(m[1]);
      const reqEnd = m[2] ? Number(m[2]) : start + MAX_CHUNK - 1;
      const cappedEnd = Math.min(reqEnd, start + MAX_CHUNK - 1);
      headers.Range = `bytes=${start}-${cappedEnd}`;
    } else {
      headers.Range = `bytes=0-${MAX_CHUNK - 1}`;
    }

    let upstream: Response | null = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const resAttempt = await safePublicFetch(`https://desitv.4umovies.site/api/video${qs}`, {
          headers,
          signal: AbortSignal.timeout(14000),
        });
        if (resAttempt.status >= 500 && attempt === 0) {
          await resAttempt.body?.cancel().catch(() => {});
          continue;
        }
        upstream = resAttempt;
        break;
      } catch {
        if (attempt === 0) continue;
      }
    }
    if (!upstream) {
      return res.status(502).send('Video stream unavailable');
    }

    res.status(upstream.status);
    ['content-type', 'content-length', 'content-range', 'accept-ranges'].forEach((h) => {
      const val = upstream.headers.get(h);
      if (val) res.setHeader(h, val);
    });

    const buf = Buffer.from(await upstream.arrayBuffer());
    res.send(buf);
  } catch {
    if (!res.headersSent) res.status(502).send('Video stream unavailable');
  }
});

app.get('/api/get_part', async (req, res) => {
  if (!hasDesiMediaAuthorization(req)) {
    return res.status(403).json({ success: false, cloneBlocked: true, error: CLONE_BLOCK_MESSAGE });
  }
  try {
    const qs = sanitizeForwardedQuery(req.query as Record<string, unknown>, [
      'v',
      'part',
      'token',
      'id',
      'file',
    ]);
    const data = await fetchJsonWithTimeout(`https://desitv.4umovies.site/api/get_part${qs}`, 8000);
    res.json(data);
  } catch {
    res.status(502).json({ success: false, error: 'Episode part unavailable' });
  }
});

// ============================================================================
// 4. PRIMEFLIX MUSIC (Spotify World) API Proxy backed by JioSaavn (Cached)
// ============================================================================
function decodeHtmlEntities(str: string): string {
  return String(str)
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function normalizeSaavnSong(s: any) {
  const images = Array.isArray(s.image) ? s.image : [];
  const bestImg = images[images.length - 1]?.url || images[0]?.url || '';
  const downloads = Array.isArray(s.downloadUrl) ? s.downloadUrl : [];
  const bestAudio =
    downloads.find((d: any) => d.quality === '320kbps')?.url ||
    downloads[downloads.length - 1]?.url ||
    downloads[0]?.url ||
    '';

  const primaryArtists = Array.isArray(s.artists?.primary)
    ? s.artists.primary.map((a: any) => a.name).join(', ')
    : s.primaryArtists || 'Unknown Artist';

  return {
    id: s.id,
    title: decodeHtmlEntities(s.name || 'Untitled Track'),
    artist: decodeHtmlEntities(primaryArtists),
    album: decodeHtmlEntities(s.album?.name || ''),
    duration: Number(s.duration || 0),
    year: s.year || '',
    language: s.language || 'hindi',
    image: bestImg,
    audioUrl: bestAudio,
  };
}

async function searchSaavnSongs(query: string, limit = 15) {
  const data = await fetchJsonWithTimeout(
    `https://saavn.sumit.co/api/search/songs?query=${encodeURIComponent(query)}&limit=${limit}`,
    6500
  );
  const results = data?.data?.results || [];
  return results.map(normalizeSaavnSong).filter((t: any) => Boolean(t.audioUrl));
}

async function getMusicHomeBundle() {
  return cachedFetch('music:home:bundle', 15 * 60 * 1000, async () => {
    const [trendingRes, punjabiRes, romanticRes, partyRes] = await Promise.all([
      searchSaavnSongs('Latest Hindi Hits 2026', 16).catch(() => []),
      searchSaavnSongs('Top Punjabi Hits', 14).catch(() => []),
      searchSaavnSongs('Arijit Singh Romantic Hits', 14).catch(() => []),
      searchSaavnSongs('Bollywood Party Dance Hits', 14).catch(() => []),
    ]);

    return {
      success: true,
      quickPicks: trendingRes.slice(0, 8),
      trending: trendingRes,
      punjabi: punjabiRes,
      romantic: romanticRes,
      party: partyRes,
    };
  });
}

app.get('/api/music/home', async (_req, res) => {
  try {
    const bundle = await getMusicHomeBundle();
    res.json(bundle);
  } catch {
    res.status(502).json({ success: false, error: 'Music catalog temporarily unavailable' });
  }
});

app.get('/api/music/search', async (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 120);
  if (!q) return res.json({ success: true, tracks: [] });
  try {
    const tracks = await cachedFetch(`music:search:${q.toLowerCase()}`, 5 * 60 * 1000, () =>
      searchSaavnSongs(q, 24)
    );
    res.json({ success: true, tracks });
  } catch {
    res.status(502).json({ success: false, tracks: [], error: 'Music search temporarily unavailable' });
  }
});

app.get('/api/music/browse', async (req, res) => {
  const cat = String(req.query.category || 'Trending').slice(0, 40);
  const queryMap: Record<string, string> = {
    Music: 'Top Indian Hits 2026',
    Trending: 'Trending Bollywood Songs',
    Hindi: 'Hindi Superhit Songs',
    English: 'Top English Pop Hits',
    Punjabi: 'Punjabi Trending Songs',
    Tamil: 'Tamil Hit Songs Anirudh',
    Telugu: 'Telugu Latest Hit Songs',
    Pop: 'Global Pop Hits',
    Romantic: 'Romantic Hindi Love Songs',
    Dance: 'Bollywood Party Dance Hits',
    Sad: 'Sad Hindi Emotional Songs',
    Party: 'DJ Party Hindi Songs',
    Classical: 'Indian Classical Devotional',
    Rock: 'Indian Rock Indie Songs',
    'Hip Hop': 'Desi Hip Hop Rap Hits',
    Latest: 'New Bollywood Releases 2026',
  };
  try {
    const tracks = await cachedFetch(`music:browse:${cat}`, 15 * 60 * 1000, () =>
      searchSaavnSongs(queryMap[cat] || `${cat} hits`, 20)
    );
    res.json({ success: true, category: cat, tracks });
  } catch {
    res.status(502).json({ success: false, tracks: [], error: 'Music browse temporarily unavailable' });
  }
});

// ============================================================================
// 5. PRIMEANIME API (Connected to animedekho.tv + TMDB Ad-Free Stream Bridge)
// ============================================================================
const UNSAFE_ANIME_RE = /(hentai|ecchi|uncensored|xxx|nsfw|18\+|adult\s*only|erotica)/i;

function isSafeAnimeEntry(title: string, urlOrSlug = ''): boolean {
  if (!title || UNSAFE_ANIME_RE.test(title) || UNSAFE_ANIME_RE.test(urlOrSlug)) return false;
  if (urlOrSlug && !/^https:\/\/animedekho\.tv\//i.test(urlOrSlug) && urlOrSlug.startsWith('http')) {
    return false;
  }
  return true;
}

function decodeHtmlFull(str: string): string {
  return decodeHtmlEntities(String(str || ''))
    .replace(/&#8217;|&rsquo;/g, "'")
    .replace(/&#8216;|&lsquo;/g, "'")
    .replace(/&#8220;|&ldquo;/g, '"')
    .replace(/&#8221;|&rdquo;/g, '"')
    .replace(/&#8211;|&ndash;/g, '–')
    .replace(/&#8212;|&mdash;/g, '—')
    .replace(/&hellip;/g, '...')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseAnimeTarget(rawUrl: string): {
  animeKind: 'series' | 'movie' | 'epi';
  animeSlug: string;
  seriesSlug: string;
  initialSeason?: number;
  initialEpisode?: number;
} {
  try {
    const u = new URL(rawUrl, 'https://animedekho.tv');
    const path = u.pathname.replace(/^\/+|\/+$/g, '');
    const parts = path.split('/').filter(Boolean);
    const prefix = parts[0] || '';
    const slug = parts[1] || parts[0] || '';
    if (prefix === 'epi') {
      const seMatch = slug.match(/^(.*)-(\d+)x(\d+)$/i);
      return {
        animeKind: 'epi',
        animeSlug: slug,
        seriesSlug: seMatch ? seMatch[1] : slug,
        initialSeason: seMatch ? Number(seMatch[2]) : 1,
        initialEpisode: seMatch ? Number(seMatch[3]) : 1,
      };
    }
    if (prefix.includes('movie')) {
      return { animeKind: 'movie', animeSlug: slug, seriesSlug: slug };
    }
    return { animeKind: 'series', animeSlug: slug, seriesSlug: slug };
  } catch {
    return { animeKind: 'series', animeSlug: '', seriesSlug: '' };
  }
}

function upgradeTmdbImage(url: string, targetSize: 'w500' | 'w780' | 'w1280' = 'w500'): string {
  if (!url) return '';
  if (url.includes('image.tmdb.org/t/p/')) {
    return url.replace(/\/t\/p\/w\d+\//, `/t/p/${targetSize}/`);
  }
  return url;
}

function parseAnimeDekhoCards(html: string) {
  const results: any[] = [];
  const seen = new Set<string>();
  const cardRe =
    /<a\b([^>]*class=["'][^"']*dgt-card[^"']*["'][^>]*)>([\s\S]*?)<\/a>/gi;

  for (const m of html.matchAll(cardRe)) {
    const attrs = m[1] || '';
    const inner = m[2] || '';
    const href = attrs.match(/href=["']([^"']+)["']/i)?.[1] || '';
    if (!href || !href.startsWith('https://animedekho.tv/')) continue;

    const dataId = Number(attrs.match(/data-id=["'](\d+)["']/i)?.[1] || 0);
    const rawTitle =
      inner.match(/class=["'][^"']*dgt-card__title[^"']*["'][^>]*>([\s\S]*?)<\/div>/i)?.[1] || '';
    const title = decodeHtmlFull(rawTitle);
    if (!title || !isSafeAnimeEntry(title, href)) continue;

    const parsedTarget = parseAnimeTarget(href);
    if (!parsedTarget.animeSlug) continue;

    const rawImg =
      inner.match(/data-src=["']([^"']+)["']/i)?.[1] ||
      inner.match(/src=["'](https:\/\/[^"']+)["']/i)?.[1] ||
      '';
    if (!rawImg || rawImg.startsWith('data:')) continue;

    const poster = upgradeTmdbImage(rawImg, parsedTarget.animeKind === 'epi' ? 'w780' : 'w500');
    const backdrop = upgradeTmdbImage(rawImg, 'w1280');

    const ratingRaw =
      inner.match(/dgt-badge--rating[^>]*>([\s\S]*?)<\/span>/i)?.[1] || '';
    const ratingMatch = ratingRaw.match(/(\d+(?:\.\d+)?)/);
    const imdbRating = ratingMatch ? ratingMatch[1] : '8.2';

    const epBadge = decodeHtmlFull(
      inner.match(/dgt-badge--ep[^>]*>([\s\S]*?)<\/span>/i)?.[1] || ''
    );
    const audioBadge = decodeHtmlFull(
      inner.match(/dgt-badge--audio[^>]*>([\s\S]*?)<\/span>/i)?.[1] || ''
    );
    const metaLine = decodeHtmlFull(
      inner.match(/dgt-card__meta[^>]*>([\s\S]*?)<\/div>/i)?.[1] || ''
    );
    const yearMatch = metaLine.match(/\b(19\d\d|20\d\d)\b/);

    const synthId = `anime:${parsedTarget.animeKind}:${parsedTarget.animeSlug}`;
    if (seen.has(synthId)) continue;
    seen.add(synthId);

    results.push({
      id: synthId,
      imdb_id: synthId,
      name: title,
      year: yearMatch ? yearMatch[1] : '2026',
      imdbRating,
      poster,
      background: backdrop,
      genres: [
        'Anime',
        parsedTarget.animeKind === 'movie' ? 'Movie' : 'Series',
        ...(audioBadge ? [audioBadge] : []),
      ],
      description:
        metaLine ||
        `${title} — Stream in ${audioBadge || 'Multi-Audio Dub'} with ad-free playback.`,
      type: parsedTarget.animeKind === 'movie' ? 'movie' : 'series',
      animeKind: parsedTarget.animeKind,
      animeSlug: parsedTarget.animeSlug,
      seriesId: dataId || undefined,
      initialSeason: parsedTarget.initialSeason,
      initialEpisode: parsedTarget.initialEpisode,
      episodeBadge: epBadge || undefined,
      audioBadge: audioBadge || 'Hindi Dub',
      audio_languages: audioBadge ? [audioBadge, 'Japanese'] : ['Hindi Dub', 'Japanese'],
    });
  }
  return results;
}

function parseAnimeDekhoHero(html: string) {
  const slides: any[] = [];
  const slideRe = /<article[^>]*class=["'][^"']*dgt-spot__slide[^"']*["'][^>]*>([\s\S]*?)<\/article>/gi;
  for (const m of html.matchAll(slideRe)) {
    const full = m[0] || '';
    const inner = m[1] || '';
    const bd = full.match(/--bd:url\(['"]?([^'")]+)['"]?\)/i)?.[1] || '';
    const title = decodeHtmlFull(
      inner.match(/dgt-spot__title[^>]*>([\s\S]*?)<\/h\d>/i)?.[1] || ''
    );
    const text = decodeHtmlFull(
      inner.match(/dgt-spot__text[^>]*>([\s\S]*?)<\/p>/i)?.[1] || ''
    );
    const kicker = decodeHtmlFull(
      inner.match(/dgt-spot__kicker[^>]*>([\s\S]*?)<\/div>/i)?.[1] || ''
    );
    const href = inner.match(/href=["'](https:\/\/animedekho\.tv\/[^"']+)["']/i)?.[1] || '';
    if (!title || !href || !isSafeAnimeEntry(title, href)) continue;

    const target = parseAnimeTarget(href);
    if (!target.animeSlug) continue;
    const ratingMatch = kicker.match(/(\d+(?:\.\d+)?)/);
    const yearMatch = kicker.match(/\b(19\d\d|20\d\d)\b/);
    const synthId = `anime:${target.animeKind}:${target.animeSlug}`;

    slides.push({
      id: synthId,
      imdb_id: synthId,
      name: title,
      year: yearMatch ? yearMatch[1] : '2026',
      imdbRating: ratingMatch ? ratingMatch[1] : '8.8',
      poster: upgradeTmdbImage(bd, 'w500'),
      background: upgradeTmdbImage(bd, 'w1280'),
      genres: ['Anime', target.animeKind === 'movie' ? 'Movie' : 'Series', 'Hindi Dub'],
      description: text || `Watch ${title} online in HD dubbed audio.`,
      type: target.animeKind === 'movie' ? 'movie' : 'series',
      animeKind: target.animeKind,
      animeSlug: target.animeSlug,
      audioBadge: 'Hindi Dub',
      audio_languages: ['Hindi Dub', 'Tamil', 'Telugu', 'Japanese'],
    });
  }
  return slides;
}

async function fetchAnimeDekhoHtml(url: string, timeoutMs = 6000): Promise<string> {
  const res = await fetch(url, {
    headers: {
      'User-Agent': BROWSER_UA,
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      Referer: 'https://animedekho.tv/home/',
    },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

async function getAnimeHomeBundle() {
  return cachedFetch('anime:home:bundle', 10 * 60 * 1000, async () => {
    const [homeHtml, hindiHtml] = await Promise.all([
      fetchAnimeDekhoHtml('https://animedekho.tv/home/', 6500),
      fetchAnimeDekhoHtml('https://animedekho.tv/category/hindi-dub/', 6500).catch(() => ''),
    ]);

    const hero = parseAnimeDekhoHero(homeHtml);
    const sections: Record<string, any[]> = {};
    const rowRe = /<section[^>]*class=["'][^"']*dgt-row[^"']*["'][^>]*>([\s\S]*?)<\/section>/gi;

    for (const m of homeHtml.matchAll(rowRe)) {
      const heading = decodeHtmlFull(
        m[1].match(/<h2[^>]*>([\s\S]*?)<\/h2>/i)?.[1] || ''
      ).toLowerCase();
      const cards = parseAnimeDekhoCards(m[1]);
      if (!cards.length) continue;
      if (heading.includes('latest episode')) sections.latestEpisodes = cards;
      else if (heading.includes('new series')) sections.newSeries = cards;
      else if (heading.includes('new movies')) sections.newMovies = cards;
      else if (heading.includes('top 10 series today')) sections.topSeries = cards;
      else if (heading.includes('top 10 movies today')) sections.topMovies = cards;
      else if (heading.includes('top rated')) sections.topRated = cards;
      else if (!sections.topSeriesAll && heading.includes('top 10 series')) {
        sections.topSeriesAll = cards;
      }
    }

    const hindiDub = hindiHtml ? parseAnimeDekhoCards(hindiHtml) : [];

    return {
      success: true,
      hero: hero.length > 0 ? hero : (sections.newSeries || []).slice(0, 6),
      latestEpisodes: (sections.latestEpisodes || []).slice(0, 24),
      newSeries: (sections.newSeries || []).slice(0, 24),
      newMovies: (sections.newMovies || []).slice(0, 24),
      topSeries: (sections.topSeries || sections.topSeriesAll || []).slice(0, 15),
      topMovies: (sections.topMovies || []).slice(0, 15),
      topRated: (sections.topRated || []).slice(0, 24),
      hindiDub: hindiDub.slice(0, 30),
    };
  });
}

app.get('/api/anime/home', async (_req, res) => {
  try {
    const bundle = await getAnimeHomeBundle();
    res.json(bundle);
  } catch {
    res.status(502).json({ success: false, error: 'Anime catalog temporarily unavailable' });
  }
});

const ANIME_BROWSE_URLS: Record<string, string> = {
  series: 'https://animedekho.tv/browse/?type=series',
  movies: 'https://animedekho.tv/browse/?type=movies',
  hindi: 'https://animedekho.tv/category/hindi-dub/',
  tamil: 'https://animedekho.tv/category/tamil/',
  telugu: 'https://animedekho.tv/category/telugu/',
  anime: 'https://animedekho.tv/category/anime/',
  cartoon: 'https://animedekho.tv/category/cartoon/',
};

app.get('/api/anime/browse', async (req, res) => {
  const cat = String(req.query.category || 'series').toLowerCase().trim();
  const baseUrl = ANIME_BROWSE_URLS[cat];
  if (!baseUrl) {
    return res.status(400).json({ success: false, items: [], error: 'Invalid category' });
  }
  try {
    const items = await cachedFetch(`anime:browse:${cat}`, 15 * 60 * 1000, async () => {
      const html = await fetchAnimeDekhoHtml(baseUrl, 6500);
      return parseAnimeDekhoCards(html);
    });
    res.json({ success: true, category: cat, items });
  } catch {
    res.status(502).json({ success: false, items: [], error: 'Anime browse unavailable' });
  }
});

app.get('/api/anime/search', async (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 100);
  if (q.length < 2) return res.json({ success: true, items: [] });

  try {
    const items = await cachedFetch(`anime:search:${q.toLowerCase()}`, 5 * 60 * 1000, async () => {
      const sug = await fetchJsonWithTimeout(
        `https://animedekho.tv/wp-json/dgt/v1/suggest?q=${encodeURIComponent(q)}`,
        5000
      ).catch(() => null);

      const rawItems = Array.isArray(sug?.items) ? sug.items : [];
      const mapped = rawItems
        .filter((it: any) => it?.title && it?.url && isSafeAnimeEntry(it.title, it.url))
        .map((it: any) => {
          const target = parseAnimeTarget(String(it.url));
          const synthId = `anime:${target.animeKind}:${target.animeSlug}`;
          return {
            id: synthId,
            imdb_id: synthId,
            name: decodeHtmlFull(String(it.title)),
            year: it.year ? String(it.year) : '2026',
            imdbRating: '8.4',
            poster: upgradeTmdbImage(String(it.poster || ''), 'w500'),
            background: upgradeTmdbImage(String(it.poster || ''), 'w1280'),
            genres: ['Anime', target.animeKind === 'movie' ? 'Movie' : 'Series'],
            description: `${decodeHtmlFull(String(it.title))} — Watch dubbed & multi-audio anime in HD.`,
            type: target.animeKind === 'movie' ? 'movie' : 'series',
            animeKind: target.animeKind,
            animeSlug: target.animeSlug,
            seriesId: Number(it.id || 0) || undefined,
            audioBadge: 'Hindi Dub',
            audio_languages: ['Hindi Dub', 'Tamil', 'Telugu', 'Japanese'],
          };
        });

      if (mapped.length > 0) return mapped;

      const html = await fetchAnimeDekhoHtml(
        `https://animedekho.tv/?s=${encodeURIComponent(q)}`,
        6000
      ).catch(() => '');
      return html ? parseAnimeDekhoCards(html) : [];
    });

    res.json({ success: true, items });
  } catch {
    res.status(502).json({ success: false, items: [], error: 'Anime search unavailable' });
  }
});

async function fetchTmdbAnimeSeasonData(
  tmdbId: string,
  seasonNum: number
): Promise<{
  seasonTabs: Array<{ season: number; label: string }>;
  episodes: Array<{
    id: string;
    season: number;
    episode: number;
    name: string;
    overview: string;
    thumbnail?: string;
  }>;
}> {
  if (!/^\d{1,10}$/.test(tmdbId)) {
    return { seasonTabs: [], episodes: [] };
  }
  return cachedFetch(`tmdb:anime:se:${tmdbId}:${seasonNum}`, 25 * 60 * 1000, async () => {
    const [showRes, seasonRes] = await Promise.all([
      fetchJsonWithTimeout(`https://fk.nxsha.xyz/api/v1/wxdb/3/tv/${tmdbId}`, 3800).catch(
        () => null
      ),
      fetchJsonWithTimeout(
        `https://fk.nxsha.xyz/api/v1/wxdb/3/tv/${tmdbId}/season/${seasonNum}`,
        4200
      ).catch(() => null),
    ]);

    const rawSeasons = Array.isArray(showRes?.seasons) ? showRes.seasons : [];
    const seasonTabs = rawSeasons
      .filter((s: any) => Number(s.season_number) > 0)
      .sort((a: any, b: any) => Number(a.season_number) - Number(b.season_number))
      .map((s: any) => ({
        season: Number(s.season_number),
        label: String(s.name || `Season ${s.season_number}`).trim(),
      }));

    if (seasonTabs.length === 0 && Number(showRes?.number_of_seasons) > 0) {
      const count = Math.min(20, Number(showRes.number_of_seasons));
      for (let i = 1; i <= count; i++) {
        seasonTabs.push({ season: i, label: `Season ${i}` });
      }
    }

    const rawEps = Array.isArray(seasonRes?.episodes) ? seasonRes.episodes : [];
    const episodes = rawEps
      .filter((ep: any) => Number(ep.episode_number) > 0)
      .map((ep: any) => ({
        id: `tmdb:${tmdbId}:${seasonNum}:${ep.episode_number}`,
        season: seasonNum,
        episode: Number(ep.episode_number),
        name: String(ep.name || `Episode ${ep.episode_number}`),
        overview: String(ep.overview || ''),
        thumbnail: ep.still_path ? `https://image.tmdb.org/t/p/w500${ep.still_path}` : undefined,
      }));

    return { seasonTabs, episodes };
  });
}

app.get('/api/anime/episodes', async (req, res) => {
  const seriesId = String(req.query.seriesId || '').trim();
  const tmdbId = String(req.query.tmdbId || '').trim();
  const season = String(req.query.season || '1').trim();
  const seasonNum = Math.max(1, Number(season) || 1);
  if ((!seriesId && !tmdbId) || !/^\d{1,4}$/.test(season)) {
    return res.status(400).json({ success: false, episodes: [] });
  }
  try {
    let episodes: any[] = [];
    if (/^\d{1,10}$/.test(seriesId)) {
      episodes = await cachedFetch(`anime:eps:${seriesId}:${seasonNum}`, 15 * 60 * 1000, async () => {
        const json = await fetchJsonWithTimeout(
          `https://animedekho.tv/wp-json/dgt/v1/episodes?series=${seriesId}&season=${seasonNum}`,
          5500
        ).catch(() => null);
        const raw = Array.isArray(json?.episodes) ? json.episodes : [];
        return raw.map((ep: any) => ({
          id: `${seriesId}:${ep.season || seasonNum}:${ep.episode}`,
          season: Number(ep.season || seasonNum),
          episode: Number(ep.episode || 1),
          name: decodeHtmlFull(String(ep.name || `Episode ${ep.episode}`)),
          overview: decodeHtmlFull(String(ep.overview || '')),
          thumbnail: ep.still ? String(ep.still) : undefined,
        }));
      });
    }

    if (episodes.length === 0 && /^\d{1,10}$/.test(tmdbId)) {
      const tmdbFallback = await fetchTmdbAnimeSeasonData(tmdbId, seasonNum);
      episodes = tmdbFallback.episodes;
    }

    res.json({ success: true, episodes });
  } catch {
    res.status(502).json({ success: false, episodes: [] });
  }
});

app.get('/api/anime/detail', async (req, res) => {
  const rawKind = String(req.query.kind || 'series').toLowerCase().trim();
  const slug = String(req.query.slug || '').trim();
  const titleFallback = String(req.query.title || '').trim().slice(0, 120);
  const reqSeason = Number(req.query.season || 1);

  if (!slug || !/^[a-zA-Z0-9_-]{1,140}$/.test(slug)) {
    return res.status(400).json({ success: false, error: 'Invalid anime slug' });
  }
  if (rawKind !== 'series' && rawKind !== 'movie' && rawKind !== 'epi') {
    return res.status(400).json({ success: false, error: 'Invalid anime kind' });
  }

  try {
    const payload = await cachedFetch(
      `anime:detail:${rawKind}:${slug}:${reqSeason}`,
      20 * 60 * 1000,
      async () => {
        const pathPrefix =
          rawKind === 'epi' ? 'epi' : rawKind === 'movie' ? 'movie-hindi' : 'series-hindi';
        const pageUrl = `https://animedekho.tv/${pathPrefix}/${encodeURIComponent(slug)}/`;
        let html = await fetchAnimeDekhoHtml(pageUrl, 6000).catch(() => '');

        // If episode page redirects/links to canonical series URL, also fetch series info
        let snapshotJson: any = null;
        const snapMatch = html.match(/data-snapshot=["']([^"']+)["']/i)?.[1];
        if (snapMatch) {
          try {
            snapshotJson = JSON.parse(decodeHtmlEntities(snapMatch));
          } catch {
            // ignore
          }
        }

        const seriesIdNum =
          Number(html.match(/data-series=["'](\d+)["']/i)?.[1] || snapshotJson?.id || 0) ||
          undefined;

        let seasonTabs: Array<{ season: number; label: string }> = [];
        const tabsAttr = html.match(/data-tabs=["']([^"']+)["']/i)?.[1];
        if (tabsAttr) {
          try {
            const parsedTabs = JSON.parse(decodeHtmlEntities(tabsAttr));
            if (Array.isArray(parsedTabs)) {
              seasonTabs = parsedTabs
                .filter((t: any) => Number(t.season) > 0)
                .map((t: any) => ({
                  season: Number(t.season),
                  label: decodeHtmlFull(String(t.label || `Season ${t.season}`)),
                }));
            }
          } catch {
            // ignore
          }
        }

        const title = decodeHtmlFull(
          snapshotJson?.title ||
            html.match(/<span class=["']dgt-titletext[^"']*["'][^>]*>([\s\S]*?)<\/span>/i)?.[1] ||
            html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1] ||
            titleFallback
        );
        if (!title || !isSafeAnimeEntry(title, pageUrl)) return null;

        const metaText = decodeHtmlFull(
          html.match(/class=["']dgt-meta["'][^>]*>([\s\S]*?)<\/div>/i)?.[1] || ''
        );
        const ratingMatch = metaText.match(/(\d+(?:\.\d+)?)/);
        const yearMatch = metaText.match(/\b(19\d\d|20\d\d)\b/);
        const runtimeMatch = metaText.match(/(\d+\s*min)/i);

        const genres = Array.from(
          html.matchAll(/<a class=["']dgt-chip["'][^>]*>([\s\S]*?)<\/a>/gi)
        )
          .map((m) => decodeHtmlFull(m[1]))
          .filter((g) => g && isSafeAnimeEntry(g));

        const isSeriesType =
          rawKind === 'series' ||
          rawKind === 'epi' ||
          snapshotJson?.type === 'series' ||
          Boolean(seriesIdNum && seasonTabs.length > 0);

        const tmdbTask = resolveTmdbByTitle(title, isSeriesType ? 'tv' : 'movie');
        const targetSeason =
          Number(
            html.match(/data-season=["'](\d+)["']/i)?.[1] ||
              reqSeason ||
              seasonTabs[0]?.season ||
              1
          ) || 1;

        const episodesTask =
          isSeriesType && seriesIdNum
            ? fetchJsonWithTimeout(
                `https://animedekho.tv/wp-json/dgt/v1/episodes?series=${seriesIdNum}&season=${targetSeason}`,
                5000
              ).catch(() => null)
            : Promise.resolve(null);

        const [tmdbInfo, epsData] = await Promise.all([tmdbTask, episodesTask]);

        const rawPoster =
          snapshotJson?.poster ||
          html.match(/https:\/\/image\.tmdb\.org\/t\/p\/w(?:342|500)\/[A-Za-z0-9_]+\.[a-z]+/i)?.[0] ||
          tmdbInfo?.poster ||
          '';
        const rawBackdrop =
          snapshotJson?.backdrop ||
          html.match(/https:\/\/image\.tmdb\.org\/t\/p\/w1280\/[A-Za-z0-9_]+\.[a-z]+/i)?.[0] ||
          tmdbInfo?.backdrop ||
          upgradeTmdbImage(rawPoster, 'w1280');

        const rawEps = Array.isArray(epsData?.episodes) ? epsData.episodes : [];
        let videos = rawEps.map((ep: any) => ({
          id: `${seriesIdNum || slug}:${ep.season || targetSeason}:${ep.episode}`,
          season: Number(ep.season || targetSeason),
          episode: Number(ep.episode || 1),
          name: decodeHtmlFull(String(ep.name || `Episode ${ep.episode}`)),
          overview: decodeHtmlFull(String(ep.overview || '')),
          thumbnail: ep.still ? String(ep.still) : undefined,
        }));

        if (isSeriesType && tmdbInfo?.tmdbId && (videos.length === 0 || seasonTabs.length === 0)) {
          const tmdbSe = await fetchTmdbAnimeSeasonData(tmdbInfo.tmdbId, targetSeason).catch(() => null);
          if (tmdbSe) {
            if (seasonTabs.length === 0 && tmdbSe.seasonTabs.length > 0) {
              seasonTabs = tmdbSe.seasonTabs;
            }
            if (videos.length === 0 && tmdbSe.episodes.length > 0) {
              videos = tmdbSe.episodes;
            }
          }
        }

        const synthId = `anime:${rawKind}:${slug}`;
        const relatedCards = parseAnimeDekhoCards(html)
          .filter((c) => c.animeSlug !== slug)
          .slice(0, 10);

        return {
          success: true,
          movie: {
            id: synthId,
            imdb_id: synthId,
            tmdb_id: tmdbInfo?.tmdbId || '',
            name: title,
            year: String(snapshotJson?.year || yearMatch?.[1] || tmdbInfo?.year || '2026'),
            imdbRating: String(
              snapshotJson?.rating
                ? Number(snapshotJson.rating).toFixed(1)
                : ratingMatch?.[1] || tmdbInfo?.rating || '8.5'
            ),
            poster: upgradeTmdbImage(rawPoster, 'w500'),
            background: upgradeTmdbImage(rawBackdrop, 'w1280'),
            genres: genres.length > 0 ? genres.slice(0, 6) : ['Anime', 'Action'],
            description:
              tmdbInfo?.overview ||
              decodeHtmlFull(
                html.match(/<meta name=["']description["'] content=["']([^"']+)["']/i)?.[1] ||
                  `${title} — Watch dubbed and multi-audio anime episodes online.`
              ),
            type: isSeriesType ? 'series' : 'movie',
            runtime: snapshotJson?.runtime
              ? `${snapshotJson.runtime} min`
              : runtimeMatch?.[1] || '24 min',
            audio_languages: snapshotJson?.audio
              ? [String(snapshotJson.audio), 'Japanese']
              : ['Hindi Dub', 'Tamil', 'Telugu', 'Japanese'],
            animeKind: rawKind,
            animeSlug: slug,
            seriesId: seriesIdNum,
            seasonTabs:
              seasonTabs.length > 0
                ? seasonTabs
                : isSeriesType
                ? [{ season: targetSeason, label: `Season ${targetSeason}` }]
                : [],
            videos,
          },
          related: relatedCards,
        };
      }
    );

    if (!payload) {
      return res.status(404).json({ success: false, error: 'Anime not found' });
    }
    res.json(payload);
  } catch {
    res.status(502).json({ success: false, error: 'Anime detail unavailable' });
  }
});

// ============================================================================
// 5B. SUBANIME API (Connected to hindisubanime.co + TMDB Ad-Free Stream Bridge)
// ============================================================================
function isSafeSubAnimeEntry(title: string, urlOrSlug = ''): boolean {
  if (!title || title.includes('${') || UNSAFE_ANIME_RE.test(title) || UNSAFE_ANIME_RE.test(urlOrSlug)) {
    return false;
  }
  if (urlOrSlug && urlOrSlug.startsWith('http') && !/^https:\/\/hindisubanime\.co\//i.test(urlOrSlug)) {
    return false;
  }
  return true;
}

function parseSubAnimeTarget(rawUrl: string): {
  animeKind: 'series' | 'movie';
  animeSlug: string;
} {
  try {
    const u = new URL(rawUrl, 'https://hindisubanime.co');
    const path = u.pathname.replace(/^\/+|\/+$/g, '');
    const parts = path.split('/').filter(Boolean);
    const prefix = (parts[0] || '').toLowerCase();
    const slug = parts[1] || parts[0] || '';
    if (prefix.includes('movie')) {
      return { animeKind: 'movie', animeSlug: slug };
    }
    return { animeKind: 'series', animeSlug: slug };
  } catch {
    return { animeKind: 'series', animeSlug: '' };
  }
}

async function fetchHindiSubAnimeHtml(url: string, timeoutMs = 7000): Promise<string> {
  const res = await fetch(url, {
    headers: {
      'User-Agent': BROWSER_UA,
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      Referer: 'https://hindisubanime.co/',
    },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

function parseHindiSubAnimeCards(html: string) {
  const results: any[] = [];
  const seen = new Set<string>();
  const cardRe =
    /<article\b[^>]*class=["'][^"']*post dfx fcl[^"']*["'][^>]*>([\s\S]*?)<\/article>/gi;

  for (const m of html.matchAll(cardRe)) {
    const body = m[1] || '';
    const href =
      body.match(/href=["'](https:\/\/hindisubanime\.co\/(?:serie|movies)\/[^"']+)["'][^>]*class=["'][^"']*lnk-blk/i)?.[1] ||
      body.match(/href=["'](https:\/\/hindisubanime\.co\/(?:serie|movies)\/[^"']+)["']/i)?.[1] ||
      '';
    if (!href) continue;

    const rawTitle =
      body.match(/<h2[^>]*class=["'][^"']*entry-title[^"']*["'][^>]*>([\s\S]*?)<\/h2>/i)?.[1] ||
      body.match(/<div[^>]*class=["'][^"']*entry-title[^"']*["'][^>]*>([\s\S]*?)<\/div>/i)?.[1] ||
      '';
    const title = decodeHtmlFull(rawTitle);
    if (!isSafeSubAnimeEntry(title, href)) continue;

    const target = parseSubAnimeTarget(href);
    if (!target.animeSlug) continue;

    const rawImg =
      body.match(/src=["'](https:\/\/image\.tmdb\.org\/[^"']+)["']/i)?.[1] ||
      body.match(/data-src=["'](https:\/\/image\.tmdb\.org\/[^"']+)["']/i)?.[1] ||
      body.match(/src=["'](https:\/\/hindisubanime\.co\/wp-content\/uploads\/[^"']+)["']/i)?.[1] ||
      '';
    if (!rawImg) continue;

    const poster = upgradeTmdbImage(rawImg, 'w500');
    const backdrop = upgradeTmdbImage(rawImg, 'w1280');
    const year = decodeHtmlFull(
      body.match(/class=["']year["'][^>]*>([^<]+)<\/span>/i)?.[1] || ''
    );
    const epBadge = decodeHtmlFull(
      body.match(/class=["']season-episode["'][^>]*>([^<]+)<\/span>/i)?.[1] || ''
    );
    const ratingStr = body.match(/class=["']rating[^"']*["'][^>]*><span>([^<]+)<\/span>/i)?.[1] || '';
    const ratingNum = Number(ratingStr);
    const imdbRating = Number.isFinite(ratingNum) && ratingNum > 0 ? ratingNum.toFixed(1) : '8.4';

    const desc = decodeHtmlFull(
      body.match(/class=["']entry-content["'][^>]*>([\s\S]*?)<\/div>/i)?.[1] || ''
    );

    const genres = Array.from(
      body.matchAll(/href=["']https:\/\/hindisubanime\.co\/category\/[^"']+["'][^>]*>([\s\S]*?)<\/a>/gi)
    )
      .map((g) => decodeHtmlFull(g[1]))
      .filter((g) => g && isSafeSubAnimeEntry(g));

    const synthId = `subanime:${target.animeKind}:${target.animeSlug}`;
    if (seen.has(synthId)) continue;
    seen.add(synthId);

    results.push({
      id: synthId,
      imdb_id: synthId,
      name: title,
      year: /^\d{4}$/.test(year) ? year : '2026',
      imdbRating,
      poster,
      background: backdrop,
      genres: genres.length > 0 ? genres.slice(0, 4) : ['Anime', 'Hindi Sub'],
      description: desc || `${title} — Watch in Japanese with Hindi Subtitles.`,
      type: target.animeKind === 'movie' ? 'movie' : 'series',
      animeKind: target.animeKind,
      animeSlug: target.animeSlug,
      episodeBadge: epBadge || undefined,
      audioBadge: 'Hindi Sub',
      audio_languages: ['Hindi Sub', 'Japanese'],
    });
  }
  return results;
}

function parseHindiSubAnimeHero(html: string) {
  const slides: any[] = [];
  const seen = new Set<string>();
  const slideRe = /<article[^>]*class=["'][^"']*post home item[^"']*["'][^>]*>([\s\S]*?)<\/article>/gi;
  for (const m of html.matchAll(slideRe)) {
    const body = m[1] || '';
    const title = decodeHtmlFull(
      body.match(/<h2[^>]*class=["'][^"']*entry-title[^"']*["'][^>]*>([\s\S]*?)<\/h2>/i)?.[1] || ''
    );
    const href =
      body.match(/href=["'](https:\/\/hindisubanime\.co\/(?:serie|movies)\/[^"']+)["']/i)?.[1] || '';
    const bg = body.match(/background-image:\s*url\((['"]?)([^)'"]+)\1\)/i)?.[2] || '';
    if (!title || !href || !isSafeSubAnimeEntry(title, href)) continue;

    const target = parseSubAnimeTarget(href);
    if (!target.animeSlug) continue;
    const synthId = `subanime:${target.animeKind}:${target.animeSlug}`;
    if (seen.has(synthId)) continue;
    seen.add(synthId);

    const ratingStr = body.match(/class=["']rating[^"']*["'][^>]*><span>([^<]+)<\/span>/i)?.[1] || '';
    const ratingNum = Number(ratingStr);
    const imdbRating = Number.isFinite(ratingNum) && ratingNum > 0 ? ratingNum.toFixed(1) : '8.5';
    const year = decodeHtmlFull(
      body.match(/class=["']year["'][^>]*>([^<]+)<\/span>/i)?.[1] || '2026'
    );
    const genres = Array.from(
      body.matchAll(/href=["']https:\/\/hindisubanime\.co\/category\/[^"']+["'][^>]*>([\s\S]*?)<\/a>/gi)
    )
      .map((g) => decodeHtmlFull(g[1]))
      .filter((g) => g && isSafeSubAnimeEntry(g));

    slides.push({
      id: synthId,
      imdb_id: synthId,
      name: title,
      year: /^\d{4}$/.test(year) ? year : '2026',
      imdbRating,
      poster: upgradeTmdbImage(bg, 'w500'),
      background: upgradeTmdbImage(bg, 'w1280'),
      genres: genres.length > 0 ? genres.slice(0, 4) : ['Anime', 'Hindi Sub'],
      description: `Watch ${title} in crisp HD with Hindi Subtitles.`,
      type: target.animeKind === 'movie' ? 'movie' : 'series',
      animeKind: target.animeKind,
      animeSlug: target.animeSlug,
      audioBadge: 'Hindi Sub',
      audio_languages: ['Hindi Sub', 'Japanese'],
    });
  }
  return slides;
}

async function getSubAnimeHomeBundle() {
  return cachedFetch('subanime:home:bundle', 10 * 60 * 1000, async () => {
    const html = await fetchHindiSubAnimeHtml('https://hindisubanime.co/', 7000);
    const hero = parseHindiSubAnimeHero(html);

    const sIdx = html.indexOf('> Series <');
    const mIdx = html.indexOf('> Movies <');
    const t10sIdx = html.indexOf('TOP 10 SERIES TODAY');
    const t10mIdx = html.indexOf('TOP 10 MOVIES TODAY');
    const schedIdx = html.indexOf('Estimated Schedule/Timing');

    let recentSeries: any[] = [];
    let popularSeries: any[] = [];
    if (sIdx > -1 && mIdx > sIdx) {
      const seriesBlock = html.slice(sIdx, mIdx);
      const tab1Pos = seriesBlock.lastIndexOf('tab == 1');
      const tab2Pos = seriesBlock.lastIndexOf('tab == 2');
      const tab3Pos = seriesBlock.lastIndexOf('tab == 3');
      if (tab1Pos > -1 && tab2Pos > tab1Pos) {
        recentSeries = parseHindiSubAnimeCards(seriesBlock.slice(tab1Pos, tab2Pos));
      } else {
        recentSeries = parseHindiSubAnimeCards(seriesBlock);
      }
      if (tab2Pos > -1) {
        const endPos = tab3Pos > tab2Pos ? tab3Pos : seriesBlock.length;
        popularSeries = parseHindiSubAnimeCards(seriesBlock.slice(tab2Pos, endPos));
      }
    }

    let recentMovies: any[] = [];
    if (mIdx > -1) {
      const moviesEnd = t10sIdx > mIdx ? t10sIdx : html.length;
      const moviesBlock = html.slice(mIdx, moviesEnd);
      const tab1Pos = moviesBlock.lastIndexOf('tab == 1');
      const tab2Pos = moviesBlock.lastIndexOf('tab == 2');
      if (tab1Pos > -1 && tab2Pos > tab1Pos) {
        recentMovies = parseHindiSubAnimeCards(moviesBlock.slice(tab1Pos, tab2Pos));
      } else {
        recentMovies = parseHindiSubAnimeCards(moviesBlock);
      }
    }

    const topSeries =
      t10sIdx > -1
        ? parseHindiSubAnimeCards(html.slice(t10sIdx, t10mIdx > t10sIdx ? t10mIdx : html.length))
        : [];
    const topMovies =
      t10mIdx > -1
        ? parseHindiSubAnimeCards(html.slice(t10mIdx, schedIdx > t10mIdx ? schedIdx : html.length))
        : [];

    if (recentSeries.length === 0) {
      recentSeries = parseHindiSubAnimeCards(html);
    }

    return {
      success: true,
      hero: hero.length > 0 ? hero : recentSeries.slice(0, 5),
      recentSeries: recentSeries.slice(0, 24),
      popularSeries: (popularSeries.length > 0 ? popularSeries : recentSeries).slice(0, 24),
      recentMovies: recentMovies.slice(0, 24),
      topSeries: (topSeries.length > 0 ? topSeries : recentSeries).slice(0, 10),
      topMovies: (topMovies.length > 0 ? topMovies : recentMovies).slice(0, 10),
    };
  });
}

app.get('/api/subanime/home', async (_req, res) => {
  try {
    const bundle = await getSubAnimeHomeBundle();
    res.json(bundle);
  } catch {
    res.status(502).json({ success: false, error: 'SubAnime catalog temporarily unavailable' });
  }
});

const SUBANIME_BROWSE_URLS: Record<string, string> = {
  series: 'https://hindisubanime.co/serie/',
  movies: 'https://hindisubanime.co/movies/',
  shounen: 'https://hindisubanime.co/category/shounen/',
  action: 'https://hindisubanime.co/category/action/',
  fantasy: 'https://hindisubanime.co/category/fantasy/',
  romance: 'https://hindisubanime.co/category/romance/',
  adventure: 'https://hindisubanime.co/category/adventure/',
  comedy: 'https://hindisubanime.co/category/comedy/',
  drama: 'https://hindisubanime.co/category/drama/',
  'sci-fi': 'https://hindisubanime.co/category/sci-fi/',
};

app.get('/api/subanime/browse', async (req, res) => {
  const cat = String(req.query.category || 'series').toLowerCase().trim();
  const rawPage = Number(req.query.page || 1);
  const page = Number.isFinite(rawPage) && rawPage >= 1 && rawPage <= 15 ? Math.floor(rawPage) : 1;
  const baseUrl = SUBANIME_BROWSE_URLS[cat];
  if (!baseUrl) {
    return res.status(400).json({ success: false, items: [], error: 'Invalid SubAnime category' });
  }
  const targetUrl = page > 1 ? `${baseUrl}page/${page}/` : baseUrl;
  try {
    const items = await cachedFetch(`subanime:browse:${cat}:p${page}`, 15 * 60 * 1000, async () => {
      const html = await fetchHindiSubAnimeHtml(targetUrl, 7000);
      return parseHindiSubAnimeCards(html);
    });
    res.json({ success: true, category: cat, page, items });
  } catch {
    res.status(502).json({ success: false, items: [], error: 'SubAnime browse unavailable' });
  }
});

app.get('/api/subanime/search', async (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 100);
  if (q.length < 2) return res.json({ success: true, items: [] });

  try {
    const items = await cachedFetch(`subanime:search:${q.toLowerCase()}`, 5 * 60 * 1000, async () => {
      const html = await fetchHindiSubAnimeHtml(
        `https://hindisubanime.co/?s=${encodeURIComponent(q)}`,
        6500
      );
      return parseHindiSubAnimeCards(html);
    });
    res.json({ success: true, items });
  } catch {
    res.status(502).json({ success: false, items: [], error: 'SubAnime search unavailable' });
  }
});

app.get('/api/subanime/detail', async (req, res) => {
  const rawKind = String(req.query.kind || 'series').toLowerCase().trim();
  const slug = String(req.query.slug || '').trim();
  const titleFallback = String(req.query.title || '').trim().slice(0, 120);

  if (!slug || !/^[a-zA-Z0-9_-]{1,160}$/.test(slug)) {
    return res.status(400).json({ success: false, error: 'Invalid SubAnime slug' });
  }
  if (rawKind !== 'series' && rawKind !== 'movie') {
    return res.status(400).json({ success: false, error: 'Invalid SubAnime kind' });
  }

  try {
    const payload = await cachedFetch(
      `subanime:detail:${rawKind}:${slug}`,
      20 * 60 * 1000,
      async () => {
        const pathPrefix = rawKind === 'movie' ? 'movies' : 'serie';
        const pageUrl = `https://hindisubanime.co/${pathPrefix}/${encodeURIComponent(slug)}/`;
        const html = await fetchHindiSubAnimeHtml(pageUrl, 7000).catch(() => '');

        const title = decodeHtmlFull(
          html.match(/<h1[^>]*class=["'][^"']*entry-title[^"']*["'][^>]*>([\s\S]*?)<\/h1>/i)?.[1] ||
            html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1] ||
            titleFallback
        );
        if (!isSafeSubAnimeEntry(title, pageUrl)) return null;

        const isSeriesType = rawKind === 'series';
        const tmdbInfo = await resolveTmdbByTitle(title, isSeriesType ? 'tv' : 'movie');

        const rawPoster =
          html.match(/https:\/\/image\.tmdb\.org\/t\/p\/w(?:342|500)\/[A-Za-z0-9_]+\.[a-z]+/i)?.[0] ||
          tmdbInfo?.poster ||
          '';
        const rawBackdrop =
          html.match(/https:\/\/image\.tmdb\.org\/t\/p\/w1280\/[A-Za-z0-9_]+\.[a-z]+/i)?.[0] ||
          tmdbInfo?.backdrop ||
          upgradeTmdbImage(rawPoster, 'w1280');

        const descMatch = decodeHtmlFull(
          html.match(/<div class=["']entry-content["'][^>]*>([\s\S]*?)<\/div>/i)?.[1] || ''
        );
        const ratingStr = html.match(/class=["']rating[^"']*["'][^>]*><span>([^<]+)<\/span>/i)?.[1] || '';
        const ratingNum = Number(ratingStr);
        const yearMatch = html.match(/class=["']year["'][^>]*>(\d{4})<\/span>/i)?.[1];
        const runtimeMatch = html.match(/class=["']duration["'][^>]*>([^<]+)<\/span>/i)?.[1];

        const genres = Array.from(
          html.matchAll(/href=["']https:\/\/hindisubanime\.co\/category\/[^"']+["'][^>]*>([\s\S]*?)<\/a>/gi)
        )
          .map((g) => decodeHtmlFull(g[1]))
          .filter((g) => g && isSafeSubAnimeEntry(g));

        // Parse all seasons and episodes from toronites season blocks
        const seasonTabs: Array<{ season: number; label: string }> = [];
        const videos: Array<{
          id: string;
          season: number;
          episode: number;
          name: string;
          thumbnail?: string;
        }> = [];

        const seasonBlockRe =
          /Season\s*<span>\s*(\d+)\s*<\/span>[\s\S]*?<ul[^>]*class=["'][^"']*seasons-lst[^"']*["'][^>]*>([\s\S]*?)<\/ul>/gi;
        for (const sb of html.matchAll(seasonBlockRe)) {
          const sNum = Number(sb[1]);
          if (!Number.isFinite(sNum) || sNum <= 0) continue;
          if (!seasonTabs.some((t) => t.season === sNum)) {
            seasonTabs.push({ season: sNum, label: `Season ${sNum}` });
          }
          const ulHtml = sb[2] || '';
          let idx = 0;
          for (const li of ulHtml.matchAll(/<li>([\s\S]*?)<\/li>/gi)) {
            idx += 1;
            const epHtml = li[1] || '';
            const epLink = epHtml.match(/href=["'](https:\/\/hindisubanime\.co\/epi\/[^"']+)["']/i)?.[1] || '';
            const seMatch = epLink.match(/-(\d+)x(\d+)\/?$/i);
            const epNum = seMatch ? Number(seMatch[2]) : idx;
            const thumb = epHtml.match(/src=["'](https:\/\/image\.tmdb\.org\/[^"']+)["']/i)?.[1];
            const rawEpTitle = epHtml.match(/<h3[^>]*class=["']title["'][^>]*>([\s\S]*?)<\/h3>/i)?.[1] || '';
            const cleanEpTitle = decodeHtmlFull(rawEpTitle.replace(/<span>[\s\S]*?<\/span>/i, '')) || `Episode ${epNum}`;
            videos.push({
              id: `${slug}:${sNum}:${epNum}`,
              season: sNum,
              episode: epNum,
              name: cleanEpTitle,
              thumbnail: thumb ? upgradeTmdbImage(thumb, 'w500') : undefined,
            });
          }
        }

        if (isSeriesType && tmdbInfo?.tmdbId && (videos.length === 0 || seasonTabs.length === 0)) {
          const tmdbSe = await fetchTmdbAnimeSeasonData(tmdbInfo.tmdbId, 1).catch(() => null);
          if (tmdbSe) {
            if (seasonTabs.length === 0 && tmdbSe.seasonTabs.length > 0) {
              seasonTabs.push(...tmdbSe.seasonTabs);
            }
            if (videos.length === 0 && tmdbSe.episodes.length > 0) {
              videos.push(...tmdbSe.episodes);
            }
          }
        }

        const synthId = `subanime:${rawKind}:${slug}`;
        const relatedCards = parseHindiSubAnimeCards(html)
          .filter((c) => c.animeSlug !== slug)
          .slice(0, 10);

        return {
          success: true,
          movie: {
            id: synthId,
            imdb_id: synthId,
            tmdb_id: tmdbInfo?.tmdbId || '',
            name: title,
            year: yearMatch || tmdbInfo?.year || '2026',
            imdbRating:
              Number.isFinite(ratingNum) && ratingNum > 0
                ? ratingNum.toFixed(1)
                : tmdbInfo?.rating || '8.5',
            poster: upgradeTmdbImage(rawPoster, 'w500'),
            background: upgradeTmdbImage(rawBackdrop, 'w1280'),
            genres: genres.length > 0 ? Array.from(new Set(genres)).slice(0, 6) : ['Anime', 'Hindi Sub'],
            description:
              descMatch ||
              tmdbInfo?.overview ||
              `${title} — Watch HD episodes with Hindi Subtitles.`,
            type: isSeriesType ? 'series' : 'movie',
            runtime: runtimeMatch || '24 min',
            audioBadge: 'Hindi Sub',
            audio_languages: ['Hindi Sub', 'Japanese'],
            animeKind: rawKind,
            animeSlug: slug,
            seasonTabs:
              seasonTabs.length > 0
                ? seasonTabs.sort((a, b) => a.season - b.season)
                : isSeriesType
                ? [{ season: 1, label: 'Season 1' }]
                : [],
            videos,
          },
          related: relatedCards,
        };
      }
    );

    if (!payload) {
      return res.status(404).json({ success: false, error: 'SubAnime title not found' });
    }
    res.json(payload);
  } catch {
    res.status(502).json({ success: false, error: 'SubAnime detail unavailable' });
  }
});

// ============================================================================
// 8. TELEGRAM BOT RESOLVER (Direct Video/File Downloads + Telebot Creator API)
// ============================================================================
function unwrapBotDownloadUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.hostname.includes('workers.dev')) {
      const inner = parsed.searchParams.get('url');
      if (inner && /^https?:\/\//i.test(inner)) {
        return inner;
      }
    }
    return rawUrl;
  } catch {
    return rawUrl;
  }
}

function cleanBotDownloadLabel(rawLabel: string, provider: string, url: string): string {
  const lowerUrl = url.toLowerCase();
  const base = rawLabel
    .replace(/\s*\|\s*/g, ' • ')
    .replace(/\s+/g, ' ')
    .trim();
  const extTag = lowerUrl.includes('.mkv')
    ? 'MKV'
    : lowerUrl.includes('.mp4')
    ? 'MP4'
    : provider.includes('hub') || lowerUrl.includes('hubcloud')
    ? 'Fast DL'
    : 'Direct';
  if (!base || /^auto$/i.test(base)) {
    return `HD (${extTag})`;
  }
  const compact = base.length > 42 ? `${base.slice(0, 39)}...` : base;
  return `${compact} (${extTag})`;
}

function scoreBotDownloadItem(label: string, url: string, provider: string): number {
  const l = `${label} ${url}`.toLowerCase();
  let score = 50;
  if (/\.(mkv|mp4)(\?|$)/i.test(url) || url.includes('r2.cloudflarestorage.com')) score += 60;
  else if (url.includes('pixel.hubcloud') || url.includes('gpdl.hubcloud')) score += 35;
  else if (url.includes('hubcloud.mov')) score += 20;

  if (l.includes('hindi') || l.includes('multi') || l.includes('dual')) score += 40;
  if (l.includes('1080p')) score += 30;
  else if (l.includes('720p')) score += 26;
  else if (l.includes('480p')) score += 16;
  else if (l.includes('2160p') || l.includes('4k')) score += 8; // keep below 1080p/720p mobile sizes
  if (/\b(4\d|5\d|6\d|7\d|8\d|9\d)\.\d+\s*gb\b/i.test(l)) score -= 25; // deprioritize huge >40GB remuxes
  if (provider === 'streamflix') score += 15;
  return score;
}

async function resolveHubCloudDirectUrl(rawUrl: string): Promise<string> {
  try {
    const parsed = await validatePublicHttpUrl(rawUrl);
    if (!parsed) return rawUrl;
    if (!/^https:\/\/hubcloud\.[^/]+\/drive\//i.test(rawUrl)) {
      return rawUrl;
    }
    const page1 = await safePublicFetch(parsed.toString(), {
      headers: { 'User-Agent': BROWSER_UA },
      signal: AbortSignal.timeout(2400),
    });
    if (!page1.ok) return rawUrl;
    const html1 = await page1.text();
    const gamerMatch = html1.match(/https:\/\/gamerxyt\.com\/hubcloud\.php[^'"<\s]+/i);
    if (!gamerMatch?.[0]) return rawUrl;

    const validGamer = await validatePublicHttpUrl(gamerMatch[0]);
    if (!validGamer) return rawUrl;

    const page2 = await safePublicFetch(validGamer.toString(), {
      headers: { 'User-Agent': BROWSER_UA, Referer: 'https://hubcloud.mov/' },
      signal: AbortSignal.timeout(2400),
    });
    if (!page2.ok) return rawUrl;
    const html2 = await page2.text();

    const r2Match =
      html2.match(/href="(https:\/\/[^"]*r2\.cloudflarestorage\.com[^"]+)"/i) ||
      html2.match(/href="(https:\/\/[^"]+\.(?:mkv|mp4)[^"]*)"/i);
    if (r2Match?.[1]) {
      return r2Match[1].replace(/&amp;/g, '&');
    }
    const pixelMatch = html2.match(/href="https:\/\/pixeldrain\.com\/u\/([a-zA-Z0-9]+)"/i);
    if (pixelMatch?.[1]) {
      return `https://pixeldrain.com/api/file/${pixelMatch[1]}?download`;
    }
    return rawUrl;
  } catch {
    return rawUrl;
  }
}

async function resolveBotDirectDownloads(opts: {
  tmdbId: string;
  imdbId: string;
  mediaType: 'tv' | 'movie';
  season: number;
  episode: number;
}): Promise<Array<{ label: string; quality: string; url: string }>> {
  const { tmdbId, mediaType, season, episode } = opts;
  let imdbId = opts.imdbId;
  if (!tmdbId && !imdbId) return [];

  const cacheKey = `bot:dl:${tmdbId}:${imdbId}:${mediaType}:${season}:${episode}`;
  return cachedFetch(cacheKey, 20 * 60 * 1000, async () => {
    if (!imdbId && tmdbId) {
      const ext = await fetchJsonWithTimeout(
        `https://fk.nxsha.xyz/api/v1/wxdb/3/${mediaType}/${encodeURIComponent(tmdbId)}/external_ids`,
        1800
      ).catch(() => null);
      if (ext?.imdb_id) imdbId = String(ext.imdb_id);
    }

    const baseParams: Record<string, unknown> = {
      tmdbId: tmdbId || '',
      imdb_id: imdbId || '',
      type: mediaType,
      ...(mediaType === 'tv' ? { season, episode } : {}),
    };
    const nxHeaders = {
      'User-Agent': BROWSER_UA,
      Referer: `https://nxsha.space/embed/${mediaType}/${tmdbId || imdbId}`,
      Origin: 'https://nxsha.space',
    };

    const dlProviders = [
      'streamflix',
      'k4khdhub',
      'k4khdhub-direct',
      'hdhub4u',
      'hdhub4u-direct',
      'filmyfly',
      'filmyfly-direct',
      'moviesdrive',
    ];

    const fetchProvider = async (provider: string) => {
      const q = encodeURIComponent(
        nxshaEncrypt({ ex_lang: false, provider, ...baseParams })
      );
      const r = await fetch(`https://nxsha.space/api/sources?q=${q}`, {
        headers: nxHeaders,
        signal: AbortSignal.timeout(3400),
      });
      if (!r.ok) return [];
      const json = await r.json();
      const dec = nxshaDecrypt(json?._hash);
      const list = Array.isArray(dec?.sources) ? dec.sources : [];
      return list.map((src: any) => ({ provider, src }));
    };

    let results = await Promise.allSettled(dlProviders.map(fetchProvider));
    const hasAny = results.some((r) => r.status === 'fulfilled' && r.value.length > 0);
    if (!hasAny) {
      await refreshNxshaKey();
      results = await Promise.allSettled(dlProviders.map(fetchProvider));
    }

    const candidates: Array<{
      provider: string;
      label: string;
      quality: string;
      url: string;
      score: number;
    }> = [];
    const seenUrls = new Set<string>();
    const seenPathKeys = new Set<string>();

    for (const resItem of results) {
      if (resItem.status !== 'fulfilled') continue;
      for (const { provider, src } of resItem.value) {
        if (!src?.url || src.isEmbed) continue;
        const unwrapped = unwrapBotDownloadUrl(String(src.url).trim());
        const lower = unwrapped.toLowerCase();
        if (
          !/^https?:\/\//i.test(unwrapped) ||
          lower.includes('.m3u8') ||
          lower.includes('/hls') ||
          lower.includes('master.txt') ||
          lower.includes('corsflix.net') ||
          lower.includes('hakunaymatata.com')
        ) {
          continue;
        }
        if (seenUrls.has(unwrapped)) continue;
        seenUrls.add(unwrapped);

        // Avoid listing 3 identical streamflixserver.site mirrors for the same file path
        try {
          const u = new URL(unwrapped);
          const pathKey = `${provider}:${u.pathname}`;
          if (provider === 'streamflix' && seenPathKeys.has(pathKey)) continue;
          seenPathKeys.add(pathKey);
        } catch {
          continue;
        }

        const rawLabel = String(src.label || src.quality || provider);
        const label = cleanBotDownloadLabel(rawLabel, provider, unwrapped);
        const quality = String(src.quality || 'HD');
        candidates.push({
          provider,
          label,
          quality,
          url: unwrapped,
          score: scoreBotDownloadItem(rawLabel, unwrapped, provider),
        });
      }
    }

    candidates.sort((a, b) => b.score - a.score);
    const topCandidates = candidates.slice(0, 10);

    // Bypass HubCloud intermediate pages & verify direct file endpoints so dead links never reach Telegram
    const resolvedItems = await Promise.all(
      topCandidates.map(async (item) => {
        const finalUrl = await resolveHubCloudDirectUrl(item.url);
        const valid = await validatePublicHttpUrl(finalUrl);
        if (!valid) return null;

        const isDirectBinary =
          /\.(mkv|mp4|avi)(\?|$)/i.test(finalUrl) ||
          finalUrl.includes('r2.cloudflarestorage.com') ||
          finalUrl.includes('pixeldrain.com/api/file/');

        const isDirectOrHost =
          isDirectBinary ||
          finalUrl.includes('pixel.hubcloud') ||
          finalUrl.includes('gpdl.hubcloud');

        let sizeMb = 0;
        let verifiedBinary = isDirectBinary;

        if (isDirectOrHost) {
          try {
            const probe = await safePublicFetch(finalUrl, {
              method: 'GET',
              headers: { 'User-Agent': BROWSER_UA, Range: 'bytes=0-63' },
              signal: AbortSignal.timeout(1800),
            });
            const ct = (probe.headers.get('content-type') || '').toLowerCase();
            const cr = probe.headers.get('content-range') || '';
            const cl = probe.headers.get('content-length') || '';
            await probe.body?.cancel().catch(() => {});
            if (!probe.ok && probe.status !== 206) return null;
            if (ct.includes('text/html') && !finalUrl.includes('hubcloud.mov/drive/')) return null;
            if (!ct.includes('text/html')) verifiedBinary = true;
            const totalBytes = Number(cr.includes('/') ? cr.split('/')[1] : cl) || 0;
            if (totalBytes > 1024) {
              sizeMb = Math.max(1, Math.round(totalBytes / (1024 * 1024)));
            }
          } catch {
            return null;
          }
        }
        return {
          label: cleanBotDownloadLabel(
            item.label.replace(/\s*\((?:MKV|MP4|Fast DL|Direct)\)$/i, ''),
            item.provider,
            finalUrl
          ),
          quality: item.quality,
          url: finalUrl,
          sizeMb,
          isDirectFile: verifiedBinary,
        };
      })
    );

    const hasAnyBinary = resolvedItems.some((x) => x?.isDirectFile);
    const dedupedFinal: Array<{
      label: string;
      quality: string;
      url: string;
      sizeMb: number;
      isDirectFile: boolean;
    }> = [];
    const seenFinalUrls = new Set<string>();
    for (const item of resolvedItems) {
      if (!item || seenFinalUrls.has(item.url)) continue;
      if (hasAnyBinary && !item.isDirectFile) continue;
      seenFinalUrls.add(item.url);
      dedupedFinal.push(item);
    }

    return dedupedFinal.slice(0, 6);
  });
}

app.get('/api/bot/resolve', async (req, res) => {
  try {
    const rawCode = String(req.query.code || '').trim().slice(0, 120);
    const rawQuery = String(req.query.q || '').trim().slice(0, 120);
    if (!rawCode && !rawQuery) {
      return res.status(400).json({ success: false, error: 'Missing code or q parameter' });
    }

    let mediaType: 'tv' | 'movie' = 'movie';
    let idPart = '';
    let season = 1;
    let episode = 1;
    let titleHint = rawQuery;

    if (rawCode.startsWith('tv_')) {
      mediaType = 'tv';
      const parts = rawCode.split('_');
      idPart = parts[1] || '';
      season = Math.max(1, Number(parts[2] || 1) || 1);
      episode = Math.max(1, Number(parts[3] || 1) || 1);
    } else if (rawCode.startsWith('m_')) {
      mediaType = 'movie';
      idPart = rawCode.slice(2);
    } else if (rawCode) {
      idPart = rawCode.replace(/^(search_|dl_)/i, '').replace(/_/g, ' ').trim();
      if (/^\d+$/.test(idPart) || /^tt\d+$/i.test(idPart)) {
        titleHint = '';
      } else {
        titleHint = idPart;
        idPart = '';
      }
    }

    let tmdbId = /^\d+$/.test(idPart) ? idPart : '';
    let imdbId = /^tt\d+$/i.test(idPart) ? idPart : '';

    if (!tmdbId && !imdbId && titleHint) {
      const multiRes = await fetchJsonWithTimeout(
        `https://fk.nxsha.xyz/api/v1/wxdb/3/search/multi?query=${encodeURIComponent(
          titleHint.replace(/\s*\(\d{4}\)\s*$/g, '').trim()
        )}`,
        3000
      ).catch(() => null);
      const multiList = Array.isArray(multiRes?.results)
        ? multiRes.results
            .filter((r: any) => r.media_type === 'movie' || r.media_type === 'tv')
            .sort((a: any, b: any) => Number(b.popularity || 0) - Number(a.popularity || 0))
        : [];
      const multiHit = multiList[0] || null;
      if (multiHit?.id) {
        tmdbId = String(multiHit.id);
        mediaType = multiHit.media_type === 'tv' ? 'tv' : 'movie';
      } else {
        const hit = await resolveTmdbByTitle(titleHint, mediaType);
        if (hit?.tmdbId) tmdbId = hit.tmdbId;
      }
    }

    const downloadsTask = resolveBotDirectDownloads({
      tmdbId,
      imdbId,
      mediaType,
      season,
      episode,
    }).catch(() => []);

    const metaUrl = tmdbId
      ? `https://fk.nxsha.xyz/api/v1/wxdb/3/${mediaType}/${encodeURIComponent(tmdbId)}?append_to_response=external_ids`
      : imdbId
      ? `https://v3-cinemeta.strem.io/meta/${mediaType === 'tv' ? 'series' : 'movie'}/${encodeURIComponent(imdbId)}.json`
      : '';

    const metaJson = metaUrl ? await fetchJsonWithTimeout(metaUrl, 3200).catch(() => null) : null;
    const directDownloads = await downloadsTask;

    const metaObj = metaJson?.meta || metaJson || {};
    const finalTmdb = tmdbId || String(metaObj.tmdb_id || '');
    const finalImdb = imdbId || String(metaObj?.external_ids?.imdb_id || metaObj.imdb_id || '');

    const title = String(
      metaObj.title || metaObj.name || titleHint || 'Featured Title'
    ).trim();
    const year = String(
      metaObj.release_date || metaObj.first_air_date || metaObj.year || ''
    ).slice(0, 4);
    const poster = metaObj.poster_path
      ? `https://image.tmdb.org/t/p/w500${metaObj.poster_path}`
      : String(metaObj.poster || '');

    const proto = String(req.get('x-forwarded-proto') || req.protocol || 'https').split(',')[0].trim();
    const host = String(req.get('x-forwarded-host') || req.get('host') || '').split(',')[0].trim();
    const baseUrl = host ? `${proto}://${host}` : '';

    const watchCode =
      mediaType === 'tv'
        ? `tv_${finalTmdb || finalImdb}_${season}_${episode}`
        : `m_${finalTmdb || finalImdb}`;
    const watchUrl = `${baseUrl}/?platform=net&watch=${encodeURIComponent(watchCode)}`;

    return res.json({
      success: true,
      code: watchCode,
      title,
      year,
      type: mediaType,
      season,
      episode,
      tmdbId: finalTmdb,
      imdbId: finalImdb,
      poster,
      watchUrl,
      hasDirectFile: directDownloads.length > 0,
      downloadUrl: directDownloads[0]?.url || '',
      downloads: directDownloads,
    });
  } catch {
    return res.status(502).json({ success: false, error: 'Failed to resolve movie for bot' });
  }
});

// Background Cache Pre-Warmer on persistent Node server (skip on serverless cold starts)
if (!process.env.VERCEL && !process.env.AWS_LAMBDA_FUNCTION_NAME) {
  setTimeout(() => {
    cachedFetch('net:home:bundle', 10 * 60 * 1000, async () => {
      const [top, trending, series, bollywood, action, animation, horror, scifi] =
        await Promise.all([
          getNetCategoryMovies('top', '', 0).catch(() => []),
          getNetCategoryMovies('trending', '', 0).catch(() => []),
          getNetCategoryMovies('webseries', '', 0).catch(() => []),
          getNetCategoryMovies('bollywood', '', 0).catch(() => []),
          getNetCategoryMovies('top', 'Action', 0).catch(() => []),
          getNetCategoryMovies('top', 'Animation', 0).catch(() => []),
          getNetCategoryMovies('top', 'Horror', 0).catch(() => []),
          getNetCategoryMovies('top', 'Sci-Fi', 0).catch(() => []),
        ]);
      return { success: true, top, trending, series, bollywood, action, animation, horror, scifi };
    }).catch(() => {});
    getAnimeHomeBundle().catch(() => {});
    getSubAnimeHomeBundle().catch(() => {});
    getMusicHomeBundle().catch(() => {});
    cachedFetch('desitv:catalog', 10 * 60 * 1000, () =>
      fetchJsonWithTimeout('https://desitv.4umovies.site/data/serials.json', 8000)
    ).catch(() => {});
  }, 800);
}
