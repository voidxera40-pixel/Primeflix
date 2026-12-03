export interface CloneCheckResult {
  blocked: boolean;
  reason: string;
}

const MIRROR_HOST_RE =
  /(web\.archive\.org|archive\.ph|archive\.is|archive\.today|translate\.goog|googleusercontent\.com|12ft\.io|saveweb2zip|httrack|webcopier|sitesucker)/i;

const AUTHORIZED_APPLETS = ['pj5vo7k6zix62r4qmmvslf'];

function parseExtraAllowedHosts(): string[] {
  const raw = String(import.meta.env.VITE_ALLOWED_HOSTS || '').trim();
  if (!raw) return [];
  return raw
    .split(',')
    .map((h) => h.trim().toLowerCase().replace(/^https?:\/\//, '').split('/')[0])
    .filter(Boolean);
}

export function isAuthorizedClientHost(rawHost: string): boolean {
  const host = String(rawHost || '').toLowerCase().split(':')[0].trim();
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
  if (AUTHORIZED_APPLETS.some((id) => host.includes(id))) {
    return true;
  }
  const extra = parseExtraAllowedHosts();
  return extra.some((allowed) => host === allowed || host.endsWith(`.${allowed}`));
}

function isAllowedParentReferrer(ref: string): boolean {
  if (!ref) return true;
  try {
    const u = new URL(ref);
    const h = u.hostname.toLowerCase();
    return (
      isAuthorizedClientHost(h) ||
      h === 'aistudio.google.com' ||
      h.endsWith('.aistudio.google.com') ||
      h === 'ai.studio' ||
      h.endsWith('.ai.studio') ||
      h.endsWith('.google.com') ||
      h.endsWith('.googleusercontent.com') ||
      h.endsWith('.usercontent.goog')
    );
  } catch {
    return false;
  }
}

export function checkCloneEnvironment(): CloneCheckResult {
  if (typeof window === 'undefined') {
    return { blocked: false, reason: '' };
  }

  const proto = String(window.location?.protocol || '').toLowerCase();
  if (proto === 'file:' || proto === 'blob:' || proto === 'data:') {
    return {
      blocked: true,
      reason: 'Offline / saved local clone blocked.',
    };
  }

  const hostname = String(window.location?.hostname || '').toLowerCase();
  if (MIRROR_HOST_RE.test(hostname)) {
    return {
      blocked: true,
      reason: 'Website mirror & archive proxy blocked.',
    };
  }

  if (!isAuthorizedClientHost(hostname)) {
    return {
      blocked: true,
      reason: `Unauthorized clone domain (${hostname || 'unknown'}).`,
    };
  }

  try {
    if (window.self !== window.top && !isAllowedParentReferrer(document.referrer || '')) {
      return {
        blocked: true,
        reason: 'Unauthorized third-party iframe framing blocked.',
      };
    }
  } catch {
    // Cross-origin frame access throws SecurityError; fall back to referrer check
    if (document.referrer && !isAllowedParentReferrer(document.referrer)) {
      return {
        blocked: true,
        reason: 'Unauthorized cross-origin framing blocked.',
      };
    }
  }

  const nav = navigator as Navigator & { webdriver?: boolean };
  const win = window as unknown as Record<string, unknown>;
  const ua = String(nav?.userAgent || '');
  const hasAutomationGlobals = Boolean(
    nav?.webdriver ||
      win.__playwright ||
      win.__pw_manual ||
      win.callPhantom ||
      win._phantom ||
      win.domAutomation ||
      win.domAutomationController ||
      Object.keys(win).some((k) => k.startsWith('cdc_') || k.startsWith('__webdriver'))
  );

  if (
    hasAutomationGlobals ||
    /(HeadlessChrome|Playwright|Puppeteer|Selenium|PhantomJS|HTTrack|SaveWeb2Zip)/i.test(ua)
  ) {
    return {
      blocked: true,
      reason: 'Automated scraper / headless browser detected.',
    };
  }

  return { blocked: false, reason: '' };
}

export function installAntiCloneGuards(onViolation: (reason: string) => void): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => {};
  }

  const handleContextMenu = (e: MouseEvent) => {
    const target = e.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
    ) {
      return;
    }
    e.preventDefault();
  };

  const handleDragStart = (e: DragEvent) => {
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'IMG' || target.tagName === 'VIDEO' || target.tagName === 'A')) {
      e.preventDefault();
    }
  };

  const handleKeyDown = (e: KeyboardEvent) => {
    const target = e.target as HTMLElement | null;
    const isTyping = Boolean(
      target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
    );
    const key = (e.key || '').toLowerCase();
    const hasCtrlOrMeta = e.ctrlKey || e.metaKey;

    // Block Save Page (Ctrl/Cmd+S) and View Source (Ctrl/Cmd+U) everywhere
    if (hasCtrlOrMeta && (key === 's' || key === 'u')) {
      e.preventDefault();
      return;
    }

    // Block DevTools inspection shortcuts (F12, Ctrl/Cmd+Shift+I/J/C) when not typing
    if (!isTyping) {
      if (e.key === 'F12' || (hasCtrlOrMeta && e.shiftKey && ['i', 'j', 'c'].includes(key))) {
        e.preventDefault();
        return;
      }
    }
  };

  document.addEventListener('contextmenu', handleContextMenu);
  document.addEventListener('dragstart', handleDragStart);
  document.addEventListener('keydown', handleKeyDown);

  const checkTimer = window.setInterval(() => {
    const res = checkCloneEnvironment();
    if (res.blocked) {
      onViolation(res.reason);
    }
  }, 4000);

  return () => {
    document.removeEventListener('contextmenu', handleContextMenu);
    document.removeEventListener('dragstart', handleDragStart);
    document.removeEventListener('keydown', handleKeyDown);
    window.clearInterval(checkTimer);
  };
}

export async function solveChallengePow(challenge: string): Promise<string> {
  if (!challenge || typeof crypto === 'undefined' || !crypto.subtle) {
    return '';
  }
  const encoder = new TextEncoder();
  // 8-bit prefix ('00' hex = first byte === 0): ~256 iterations (~1-4ms on mobile, blocks static HTTP bots)
  for (let i = 0; i < 4096; i++) {
    const nonce = i.toString(36);
    const digest = await crypto.subtle.digest(
      'SHA-256',
      encoder.encode(`${challenge}:${nonce}`)
    );
    const bytes = new Uint8Array(digest);
    if (bytes[0] === 0) {
      return nonce;
    }
  }
  return '';
}
