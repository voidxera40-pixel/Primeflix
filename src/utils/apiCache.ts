import { clearAccessKeySession, getAccessKeyToken, getUidToken } from './accessKey';

interface CacheRecord<T> {
  data: T;
  expiresAt: number;
}

const responseCache = new Map<string, CacheRecord<unknown>>();
const pendingRequests = new Map<string, Promise<unknown>>();

// Keep signed Turnstile shield, section, and media tickets purely in JS memory (never localStorage/sessionStorage)
let inMemoryShieldToken = '';
let inMemorySectionToken = '';
let inMemoryMediaTicket = '';

export function setShieldToken(token: string): void {
  inMemoryShieldToken = token ? token.trim() : '';
}

export function getShieldToken(): string {
  return inMemoryShieldToken;
}

export function setSectionToken(token: string): void {
  inMemorySectionToken = token ? token.trim() : '';
}

export function getSectionToken(): string {
  return inMemorySectionToken;
}

export function setMediaTicket(ticket: string): void {
  inMemoryMediaTicket = ticket ? ticket.trim() : '';
}

export function getMediaTicket(): string {
  return inMemoryMediaTicket;
}

export function getShieldHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'PRIMEFLIX-WebClient',
  };
  if (inMemoryShieldToken) headers['X-Prime-Shield'] = inMemoryShieldToken;
  if (inMemorySectionToken) headers['X-Prime-Section'] = inMemorySectionToken;
  const uid = getUidToken();
  const ak = getAccessKeyToken();
  if (uid) headers['X-Prime-Uid'] = uid;
  if (ak) headers['X-Prime-Access-Key'] = ak;
  return headers;
}

export async function fetchJsonCached<T = any>(
  url: string,
  ttlMs = 5 * 60 * 1000
): Promise<T> {
  const now = Date.now();
  const cached = responseCache.get(url);
  if (cached && now < cached.expiresAt) {
    return cached.data as T;
  }

  const existing = pendingRequests.get(url);
  if (existing) {
    return existing as Promise<T>;
  }

  const req = fetch(url, {
    credentials: 'include',
    headers: getShieldHeaders(),
  })
    .then(async (res) => {
      if (res.status === 403) {
        const body = await res.json().catch(() => null);
        if (body?.cloneBlocked && typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent('pf:clone-blocked', {
              detail: { reason: body?.error || 'Unauthorized cloning or scraping blocked.' },
            })
          );
        } else if (body?.requiresAccessKey && typeof window !== 'undefined') {
          clearAccessKeySession();
          window.dispatchEvent(new CustomEvent('pf:require-access-key'));
        } else if (body?.requiresTurnstile && typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent('pf:require-turnstile', {
              detail: { section: body?.requiredSection || null },
            })
          );
        }
        throw new Error(body?.error || 'HTTP 403');
      }
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const json = (await res.json()) as T;
      responseCache.set(url, {
        data: json,
        expiresAt: Date.now() + ttlMs,
      });
      return json;
    })
    .finally(() => {
      pendingRequests.delete(url);
    });

  pendingRequests.set(url, req);
  return req;
}

export function warmJsonCache(url: string, ttlMs = 5 * 60 * 1000): void {
  fetchJsonCached(url, ttlMs).catch(() => {});
}
