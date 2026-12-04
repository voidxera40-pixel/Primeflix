import { solveChallengePow } from './antiClone';
import { WorldId } from '../types';

const UID_STORAGE_KEY = 'pf_uid_v1';
const PENDING_STORAGE_KEY = 'pf_pending_key_v1';
const ACCESS_STORAGE_KEY = 'pf_ak_v1';

interface StoredAccessKey {
  token: string;
  expiresAt: number;
  keyId: string;
}

let memUidToken = '';
let memPendingToken = '';
let memAccessKey: StoredAccessKey | null = null;

function readStorage(key: string): string {
  if (typeof window === 'undefined') return '';
  try {
    return window.localStorage.getItem(key) || '';
  } catch {
    return '';
  }
}

function writeStorage(key: string, value: string): void {
  if (typeof window === 'undefined') return;
  try {
    if (value) {
      window.localStorage.setItem(key, value);
    } else {
      window.localStorage.removeItem(key);
    }
  } catch {
    // ignore storage errors
  }
}

function hydrateFromStorage(): void {
  if (!memUidToken) {
    memUidToken = readStorage(UID_STORAGE_KEY);
  }
  if (!memPendingToken) {
    memPendingToken = readStorage(PENDING_STORAGE_KEY);
  }
  if (!memAccessKey) {
    const raw = readStorage(ACCESS_STORAGE_KEY);
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as StoredAccessKey;
        if (
          parsed &&
          typeof parsed.token === 'string' &&
          typeof parsed.expiresAt === 'number' &&
          parsed.expiresAt > Date.now()
        ) {
          memAccessKey = parsed;
        } else {
          writeStorage(ACCESS_STORAGE_KEY, '');
        }
      } catch {
        writeStorage(ACCESS_STORAGE_KEY, '');
      }
    }
  }
}

export function getUidToken(): string {
  hydrateFromStorage();
  return memUidToken;
}

export function setUidToken(token: string): void {
  memUidToken = token ? token.trim() : '';
  writeStorage(UID_STORAGE_KEY, memUidToken);
}

export function getPendingKeyToken(): string {
  hydrateFromStorage();
  return memPendingToken;
}

export function setPendingKeyToken(token: string): void {
  memPendingToken = token ? token.trim() : '';
  writeStorage(PENDING_STORAGE_KEY, memPendingToken);
}

export function getAccessKeyToken(): string {
  hydrateFromStorage();
  if (!memAccessKey || memAccessKey.expiresAt <= Date.now()) {
    if (memAccessKey) {
      clearAccessKeySession();
    }
    return '';
  }
  return memAccessKey.token;
}

export function getAccessKeyMeta(): {
  hasKey: boolean;
  expiresAt: number;
  remainingMs: number;
  keyId: string;
} {
  hydrateFromStorage();
  if (!memAccessKey || memAccessKey.expiresAt <= Date.now()) {
    if (memAccessKey) {
      clearAccessKeySession();
    }
    return { hasKey: false, expiresAt: 0, remainingMs: 0, keyId: '' };
  }
  return {
    hasKey: true,
    expiresAt: memAccessKey.expiresAt,
    remainingMs: Math.max(0, memAccessKey.expiresAt - Date.now()),
    keyId: memAccessKey.keyId || '',
  };
}

export function hasActiveAccessKey(): boolean {
  return Boolean(getAccessKeyToken());
}

export function setAccessKeySession(token: string, expiresAt: number, keyId: string): void {
  if (!token || !Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
    clearAccessKeySession();
    return;
  }
  memAccessKey = { token: token.trim(), expiresAt, keyId: keyId || '' };
  writeStorage(ACCESS_STORAGE_KEY, JSON.stringify(memAccessKey));
  setPendingKeyToken('');
}

export function clearAccessKeySession(): void {
  memAccessKey = null;
  writeStorage(ACCESS_STORAGE_KEY, '');
}

function buildKeyHeaders(extraShieldHeaders?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'PRIMEFLIX-WebClient',
    ...(extraShieldHeaders || {}),
  };
  const uid = getUidToken();
  const ak = getAccessKeyToken();
  const pending = getPendingKeyToken();
  if (uid) headers['X-Prime-Uid'] = uid;
  if (ak) headers['X-Prime-Access-Key'] = ak;
  if (pending) headers['X-Prime-Key-Pending'] = pending;
  return headers;
}

export async function syncAccessKeyStatus(
  shieldHeaders: Record<string, string>
): Promise<{
  hasKey: boolean;
  expiresAt: number;
  remainingMs: number;
  keyId: string;
  challenge: string;
  arolinksConfigured: boolean;
}> {
  const res = await fetch('/api/key/status', {
    credentials: 'include',
    headers: buildKeyHeaders(shieldHeaders),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || 'Unable to check key status');
  }
  if (data.uidToken) {
    setUidToken(String(data.uidToken));
  }
  if (data.hasKey && data.accessKeyToken && data.expiresAt) {
    setAccessKeySession(
      String(data.accessKeyToken),
      Number(data.expiresAt),
      String(data.keyId || '')
    );
  } else if (!data.hasKey) {
    clearAccessKeySession();
  }
  return {
    hasKey: Boolean(data.hasKey),
    expiresAt: Number(data.expiresAt || 0),
    remainingMs: Number(data.remainingMs || 0),
    keyId: String(data.keyId || ''),
    challenge: String(data.challenge || ''),
    arolinksConfigured: Boolean(data.arolinksConfigured),
  };
}

export async function createArolinksTask(
  shieldHeaders: Record<string, string>,
  world?: WorldId
): Promise<{ shortUrl: string }> {
  const statusRes = await fetch('/api/security/status', {
    credentials: 'include',
    headers: buildKeyHeaders(shieldHeaders),
  });
  const statusData = await statusRes.json().catch(() => null);
  const challenge = String(statusData?.challenge || '');
  if (!challenge) {
    throw new Error('Could not initialize secure key challenge.');
  }
  const powNonce = await solveChallengePow(challenge);
  const res = await fetch('/api/key/create', {
    method: 'POST',
    credentials: 'include',
    headers: {
      ...buildKeyHeaders(shieldHeaders),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      challenge,
      powNonce,
      ...(world ? { world } : {}),
      clientSignals: { userInteracted: true },
    }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success || !data?.shortUrl) {
    throw new Error(data?.error || 'Failed to generate Arolinks verification link.');
  }
  if (data.uidToken) setUidToken(String(data.uidToken));
  if (data.pendingToken) setPendingKeyToken(String(data.pendingToken));
  return { shortUrl: String(data.shortUrl) };
}

export async function claimArolinksKey(
  claimToken: string,
  shieldHeaders: Record<string, string>
): Promise<{ unlocked: boolean; expiresAt: number; keyId: string }> {
  const statusRes = await fetch('/api/security/status', {
    credentials: 'include',
    headers: buildKeyHeaders(shieldHeaders),
  });
  const statusData = await statusRes.json().catch(() => null);
  const challenge = String(statusData?.challenge || '');
  if (!challenge) {
    throw new Error('Could not verify key claim challenge.');
  }
  const powNonce = await solveChallengePow(challenge);
  const res = await fetch('/api/key/claim', {
    method: 'POST',
    credentials: 'include',
    headers: {
      ...buildKeyHeaders(shieldHeaders),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      claimToken,
      pendingToken: getPendingKeyToken(),
      challenge,
      powNonce,
    }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.unlocked || !data?.accessKeyToken) {
    throw new Error(data?.error || 'Task verification incomplete or link expired.');
  }
  if (data.uidToken) setUidToken(String(data.uidToken));
  setAccessKeySession(
    String(data.accessKeyToken),
    Number(data.expiresAt),
    String(data.keyId || '')
  );
  return {
    unlocked: true,
    expiresAt: Number(data.expiresAt),
    keyId: String(data.keyId || ''),
  };
}

export interface OpenKeyModalDetail {
  world?: WorldId;
  title?: string;
  onUnlocked?: () => void;
}

export function requestPlayWithAccessKey(
  onAllowed: () => void,
  meta?: { world?: WorldId; title?: string }
): void {
  if (hasActiveAccessKey()) {
    onAllowed();
    return;
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent<OpenKeyModalDetail>('pf:open-key-modal', {
        detail: {
          world: meta?.world,
          title: meta?.title,
          onUnlocked: onAllowed,
        },
      })
    );
  }
}
