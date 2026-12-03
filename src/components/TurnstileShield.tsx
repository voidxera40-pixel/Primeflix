import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Loader2,
  Lock,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { WorldId } from '../types';
import { setMediaTicket, setSectionToken, setShieldToken } from '../utils/apiCache';
import { solveChallengePow } from '../utils/antiClone';
import primeflixLogo from '../assets/images/primeflix_main_logo_1795700832603.jpg';
import desiTvIcon from '../assets/images/desitv_apple_icon_1795507882195.jpg';
import primeAnimeIcon from '../assets/images/primeanime_apple_icon_1795507881896.jpg';

interface TurnstileApi {
  render: (
    container: HTMLElement,
    options: {
      sitekey: string;
      action?: string;
      theme?: 'dark' | 'light' | 'auto';
      appearance?: 'always' | 'execute' | 'interaction-only';
      callback?: (token: string) => void;
      'before-interactive-callback'?: () => void;
      'after-interactive-callback'?: () => void;
      'error-callback'?: (code?: string) => void;
      'expired-callback'?: () => void;
    }
  ) => string;
  reset: (widgetId?: string) => void;
  remove: (widgetId?: string) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const DEFAULT_TURNSTILE_SITE_KEY = '0x4AAAAAAGB3dW4ex-wgqrG7';

interface SectionTheme {
  label: string;
  subtitle: string;
  accentHex: string;
  glowBg: string;
  borderTint: string;
}

const SECTION_THEMES: Record<WorldId, SectionTheme> = {
  hub: {
    label: 'PRIMEFLIX',
    subtitle: 'Confirming your browser before opening PRIMEFLIX',
    accentHex: '#E50914',
    glowBg: 'radial-gradient(circle at 50% 0%, rgba(229, 9, 20, 0.24), transparent 62%)',
    borderTint: 'rgba(229, 9, 20, 0.34)',
  },
  net: {
    label: 'Netflix',
    subtitle: 'Quick security check before loading Netflix Cinema',
    accentHex: '#E50914',
    glowBg: 'radial-gradient(circle at 50% 0%, rgba(229, 9, 20, 0.28), transparent 62%)',
    borderTint: 'rgba(229, 9, 20, 0.38)',
  },
  primeanime: {
    label: 'PrimeAnime',
    subtitle: 'Quick security check before opening PrimeAnime',
    accentHex: '#38BDF8',
    glowBg: 'radial-gradient(circle at 50% 0%, rgba(56, 189, 248, 0.26), transparent 62%)',
    borderTint: 'rgba(56, 189, 248, 0.38)',
  },
  sony: {
    label: 'Sony LIV',
    subtitle: 'Quick security check before opening Sony LIV',
    accentHex: '#818CF8',
    glowBg: 'radial-gradient(circle at 50% 0%, rgba(129, 140, 248, 0.26), transparent 62%)',
    borderTint: 'rgba(129, 140, 248, 0.38)',
  },
  desitv: {
    label: 'DesiTV',
    subtitle: 'Quick security check before opening DesiTV',
    accentHex: '#EC4899',
    glowBg: 'radial-gradient(circle at 50% 0%, rgba(236, 72, 153, 0.26), transparent 62%)',
    borderTint: 'rgba(236, 72, 153, 0.38)',
  },
  spotify: {
    label: 'Spotify',
    subtitle: 'Quick security check before opening Spotify Audio',
    accentHex: '#1ED760',
    glowBg: 'radial-gradient(circle at 50% 0%, rgba(30, 215, 96, 0.24), transparent 62%)',
    borderTint: 'rgba(30, 215, 96, 0.36)',
  },
  study: {
    label: 'StudyHub',
    subtitle: 'Quick security check before opening StudyHub',
    accentHex: '#60A5FA',
    glowBg: 'radial-gradient(circle at 50% 0%, rgba(96, 165, 250, 0.25), transparent 62%)',
    borderTint: 'rgba(96, 165, 250, 0.36)',
  },
};

function SectionCrest({ section }: { section: WorldId }) {
  if (section === 'net') {
    return (
      <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-[#23070b] via-[#0e090b] to-[#060608] border border-white/15 flex items-center justify-center shadow-lg">
        <svg viewBox="0 0 40 52" className="w-7 h-9" aria-label="Netflix">
          <path fill="#9E060E" d="M4 2h9.5v48c-3.2-.5-6.4-.8-9.5-.8V2z" />
          <path fill="#B80710" d="M26.5 2H36v47.2c-3.1 0-6.3.3-9.5.8V2z" />
          <path fill="#E50914" d="M4 2h9.5l22.5 47.2c-3.2 0-6.4.3-9.5.8L4 2z" />
        </svg>
      </div>
    );
  }
  if (section === 'primeanime') {
    return (
      <div className="w-16 h-16 rounded-2xl bg-[#160e3a] border border-white/15 overflow-hidden shadow-lg">
        <img
          src={primeAnimeIcon}
          alt="PrimeAnime"
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover scale-[1.4]"
        />
      </div>
    );
  }
  if (section === 'desitv') {
    return (
      <div className="w-16 h-16 rounded-2xl bg-[#2a0924] border border-white/15 overflow-hidden shadow-lg">
        <img
          src={desiTvIcon}
          alt="DesiTV"
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover scale-[1.4]"
        />
      </div>
    );
  }
  if (section === 'sony') {
    return (
      <div className="w-16 h-16 rounded-2xl bg-[#08061a] border border-white/15 overflow-hidden shadow-lg">
        <img
          src="/assets/aistudio/images_bceceb72.jpeg"
          alt="Sony LIV"
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover"
        />
      </div>
    );
  }
  if (section === 'spotify') {
    return (
      <div className="w-16 h-16 rounded-2xl bg-[#060907] border border-white/15 p-2.5 overflow-hidden shadow-lg">
        <img
          src="/assets/aistudio/spotify_clean.png"
          alt="Spotify"
          referrerPolicy="no-referrer"
          className="w-full h-full object-contain rounded-full"
        />
      </div>
    );
  }

  return (
    <div className="w-16 h-16 rounded-2xl bg-[#100a0d] border border-white/15 overflow-hidden shadow-lg">
      <img
        src={primeflixLogo}
        alt="PRIMEFLIX"
        referrerPolicy="no-referrer"
        className="w-full h-full object-cover"
      />
    </div>
  );
}

function detectAutomationSignals(userInteracted: boolean) {
  const nav =
    typeof navigator !== 'undefined'
      ? (navigator as Navigator & { webdriver?: boolean })
      : null;
  const win =
    typeof window !== 'undefined'
      ? (window as unknown as Record<string, unknown>)
      : ({} as Record<string, unknown>);
  const hasBotGlobals = Boolean(
    win.__playwright ||
      win.__pw_manual ||
      win.callPhantom ||
      win._phantom ||
      win.domAutomation ||
      win.domAutomationController ||
      Object.keys(win).some((k) => k.startsWith('cdc_') || k.startsWith('__webdriver'))
  );
  return {
    webdriver: Boolean(nav?.webdriver),
    automationDetected: hasBotGlobals,
    userInteracted,
    screenWidth: typeof window !== 'undefined' ? window.screen?.width || 0 : 0,
    screenHeight: typeof window !== 'undefined' ? window.screen?.height || 0 : 0,
  };
}

interface TurnstileShieldProps {
  entryVerified: boolean;
  pendingSection: WorldId | null;
  activeWorld: WorldId;
  onEntryVerified: () => void;
  onSectionVerified: (section: WorldId) => void;
  onCancelSection: () => void;
}

export const TurnstileShield: React.FC<TurnstileShieldProps> = ({
  entryVerified,
  pendingSection,
  activeWorld,
  onEntryVerified,
  onSectionVerified,
  onCancelSection,
}) => {
  const [siteKey, setSiteKey] = useState<string>(
    String(import.meta.env.VITE_TURNSTILE_SITE_KEY || DEFAULT_TURNSTILE_SITE_KEY).trim()
  );
  const [turnstileEnabled, setTurnstileEnabled] = useState<boolean>(false);
  const [challengeToken, setChallengeToken] = useState<string>('');
  const [checking, setChecking] = useState<boolean>(false);
  const [passedSuccess, setPassedSuccess] = useState<boolean>(false);
  const [fallbackReady, setFallbackReady] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [recheckTrigger, setRecheckTrigger] = useState<number>(0);

  const widgetContainerRef = useRef<HTMLDivElement>(null);
  const widgetIdRef = useRef<string | null>(null);
  const turnstileEnabledRef = useRef(turnstileEnabled);
  turnstileEnabledRef.current = turnstileEnabled;
  const challengeRef = useRef(challengeToken);
  challengeRef.current = challengeToken;
  const hasTurnstileCallbackRef = useRef(false);
  const completingRef = useRef(false);

  const isSectionMode = entryVerified && pendingSection !== null;
  const isGateActive = !entryVerified || pendingSection !== null;
  const targetSection: WorldId = pendingSection || (activeWorld !== 'hub' ? activeWorld : 'hub');
  const effectiveVerifySection: WorldId | null =
    pendingSection || (!entryVerified && activeWorld !== 'hub' ? activeWorld : null);
  const theme = SECTION_THEMES[targetSection] || SECTION_THEMES.hub;

  const callbacksRef = useRef({
    onEntryVerified,
    onSectionVerified,
    pendingSection,
  });
  callbacksRef.current = { onEntryVerified, onSectionVerified, pendingSection };

  const completeVerification = useCallback(
    (sectionToCommit: WorldId | null, wasEntryPending: boolean) => {
      if (completingRef.current) return;
      completingRef.current = true;
      setPassedSuccess(true);
      setErrorMsg('');

      window.setTimeout(() => {
        setPassedSuccess(false);
        setFallbackReady(false);
        completingRef.current = false;
        if (wasEntryPending) {
          callbacksRef.current.onEntryVerified();
        }
        if (sectionToCommit && callbacksRef.current.pendingSection) {
          callbacksRef.current.onSectionVerified(sectionToCommit);
        }
      }, 320);
    },
    []
  );

  const verifyWithServer = useCallback(
    async (
      turnstileToken: string | undefined,
      sectionToSend: WorldId | null,
      wasEntryPending: boolean,
      userInteracted = false
    ) => {
      setChecking(true);
      setErrorMsg('');
      try {
        const currentChallenge = challengeRef.current;
        const powNonce = currentChallenge ? await solveChallengePow(currentChallenge) : '';
        const res = await fetch('/api/security/turnstile/verify', {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'PRIMEFLIX-WebClient',
          },
          body: JSON.stringify({
            ...(turnstileToken ? { token: turnstileToken } : {}),
            ...(currentChallenge ? { challenge: currentChallenge } : {}),
            ...(powNonce ? { powNonce } : {}),
            ...(sectionToSend ? { section: sectionToSend } : {}),
            clientSignals: detectAutomationSignals(userInteracted),
          }),
        });
        const data = await res.json().catch(() => null);
        if (res.ok && data?.verified) {
          if (data.shieldToken) {
            setShieldToken(String(data.shieldToken));
          }
          if (data.sectionToken) {
            setSectionToken(String(data.sectionToken));
          }
          if (data.mediaTicket) {
            setMediaTicket(String(data.mediaTicket));
          }
          completeVerification(sectionToSend, wasEntryPending);
        } else {
          if (data?.cloneBlocked) {
            window.dispatchEvent(
              new CustomEvent('pf:clone-blocked', {
                detail: { reason: data?.error || 'Unauthorized cloning or automation blocked.' },
              })
            );
          }
          setErrorMsg(
            data?.error || 'Security verification failed. Please retry the check.'
          );
          if (widgetIdRef.current && window.turnstile) {
            window.turnstile.reset(widgetIdRef.current);
          }
        }
      } catch {
        setErrorMsg('Connection interrupted during verification. Please retry.');
      } finally {
        setChecking(false);
      }
    },
    [completeVerification]
  );

  useEffect(() => {
    const handleRequire = () => {
      setShieldToken('');
      setSectionToken('');
      setErrorMsg('');
      setFallbackReady(false);
      setRecheckTrigger((n) => n + 1);
    };
    window.addEventListener('pf:require-turnstile', handleRequire);
    return () => window.removeEventListener('pf:require-turnstile', handleRequire);
  }, []);

  useEffect(() => {
    if (!isGateActive) return;

    let cancelled = false;
    completingRef.current = false;
    hasTurnstileCallbackRef.current = false;
    setPassedSuccess(false);
    setFallbackReady(false);
    setErrorMsg('');

    const sectionSnapshot = effectiveVerifySection;
    const entryWasPending = !entryVerified;
    const turnstileAction = sectionSnapshot ? `section_${sectionSnapshot}` : 'entry';

    const cleanupWidget = () => {
      if (widgetIdRef.current && window.turnstile) {
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch {
          // ignore
        }
        widgetIdRef.current = null;
      }
    };

    const mountWidget = () => {
      if (cancelled) return;
      const el = widgetContainerRef.current;
      if (!el || !window.turnstile || !siteKey) return;
      cleanupWidget();

      widgetIdRef.current = window.turnstile.render(el, {
        sitekey: siteKey,
        action: turnstileAction,
        theme: 'dark',
        appearance: 'always',
        callback: (token: string) => {
          hasTurnstileCallbackRef.current = true;
          if (!cancelled) {
            void verifyWithServer(token, sectionSnapshot, entryWasPending, true);
          }
        },
        'expired-callback': () => {
          hasTurnstileCallbackRef.current = false;
          setShieldToken('');
          if (widgetIdRef.current && window.turnstile) {
            window.turnstile.reset(widgetIdRef.current);
          }
        },
        'error-callback': () => {
          if (cancelled) return;
          if (!turnstileEnabledRef.current) {
            setFallbackReady(true);
          } else {
            setErrorMsg('Cloudflare security check could not complete. Tap Retry Check.');
          }
        },
      });
    };

    const loadScriptAndMount = () => {
      if (window.turnstile) {
        mountWidget();
        return;
      }
      const existing = document.querySelector<HTMLScriptElement>(
        'script[data-pf-turnstile="1"]'
      );
      if (existing) {
        existing.addEventListener('load', mountWidget, { once: true });
        return;
      }
      const script = document.createElement('script');
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      script.async = true;
      script.defer = true;
      script.dataset.pfTurnstile = '1';
      script.onload = () => {
        if (!cancelled) mountWidget();
      };
      script.onerror = () => {
        if (cancelled) return;
        if (!turnstileEnabledRef.current) {
          setFallbackReady(true);
        } else {
          setErrorMsg('Cloudflare security script blocked. Disable ad-blockers and retry.');
        }
      };
      document.head.appendChild(script);
    };

    fetch('/api/security/status', {
      credentials: 'include',
      headers: { 'X-Requested-With': 'PRIMEFLIX-WebClient' },
    })
      .then((r) => r.json())
      .then((data) => {
        if (cancelled) return;
        if (data?.cloneBlocked) {
          window.dispatchEvent(
            new CustomEvent('pf:clone-blocked', {
              detail: { reason: data?.error || 'Unauthorized cloning or scraping blocked.' },
            })
          );
          return;
        }
        if (data?.siteKey) {
          setSiteKey(String(data.siteKey));
        }
        if (data?.challenge) {
          setChallengeToken(String(data.challenge));
          challengeRef.current = String(data.challenge);
        }
        setTurnstileEnabled(Boolean(data?.turnstileEnabled));
        turnstileEnabledRef.current = Boolean(data?.turnstileEnabled);
        loadScriptAndMount();
      })
      .catch(() => {
        if (!cancelled) {
          loadScriptAndMount();
        }
      });

    // Never stick indefinitely on a spinning Cloudflare iframe
    const slowTimer = window.setTimeout(() => {
      if (cancelled || hasTurnstileCallbackRef.current) return;
      if (!turnstileEnabledRef.current) {
        setFallbackReady(true);
      } else {
        setErrorMsg('Verification is taking longer than expected. Tap Retry Check.');
      }
    }, 2800);

    return () => {
      cancelled = true;
      window.clearTimeout(slowTimer);
      cleanupWidget();
    };
  }, [
    isGateActive,
    effectiveVerifySection,
    entryVerified,
    recheckTrigger,
    siteKey,
    verifyWithServer,
  ]);

  if (!isGateActive) return null;

  return (
    <div
      className="fixed inset-0 z-[130] bg-[#060608]/95 backdrop-blur-2xl flex items-center justify-center p-4 sm:p-6 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pf-security-heading"
    >
      <div
        className="pointer-events-none fixed inset-0 transition-opacity duration-300"
        style={{ background: theme.glowBg }}
        aria-hidden="true"
      />

      <div
        className="relative w-full max-w-md rounded-3xl bg-[#0e0f14]/95 border p-6 sm:p-8 shadow-[0_24px_80px_rgba(0,0,0,0.75)] overflow-hidden"
        style={{ borderColor: passedSuccess ? 'rgba(34, 197, 94, 0.45)' : theme.borderTint }}
      >
        {!passedSuccess && (
          <div
            className="pointer-events-none absolute inset-x-0 top-0 h-[2px] overflow-hidden"
            aria-hidden="true"
          >
            <div
              className="w-1/2 h-full prime-beam-ltr"
              style={{
                background: `linear-gradient(90deg, transparent, ${theme.accentHex}, transparent)`,
              }}
            />
          </div>
        )}

        <div className="flex flex-col items-center text-center space-y-5">
          <div className="relative">
            <SectionCrest section={targetSection} />
            <div
              className="absolute -bottom-1.5 -right-1.5 w-7 h-7 rounded-full bg-[#0e0f14] border flex items-center justify-center shadow-md"
              style={{
                borderColor: passedSuccess ? '#22C55E' : theme.accentHex,
              }}
            >
              {passedSuccess ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              ) : checking ? (
                <Loader2 className="w-3.5 h-3.5 text-white animate-spin" />
              ) : (
                <Lock className="w-3.5 h-3.5 text-white" />
              )}
            </div>
          </div>

          <div className="space-y-2 max-w-sm">
            <p className="text-xs font-semibold text-neutral-400 tracking-wide">
              Cloudflare Turnstile <span aria-hidden="true">·</span> Bot Protection
            </p>
            <h2
              id="pf-security-heading"
              className="text-2xl font-bold text-white tracking-tight text-balance"
            >
              {passedSuccess
                ? isSectionMode
                  ? `Opening ${theme.label}`
                  : 'Browser Verified'
                : isSectionMode
                  ? `Security Check — ${theme.label}`
                  : 'PRIMEFLIX Security Check'}
            </h2>
            <p className="text-sm text-neutral-400 leading-relaxed">
              {passedSuccess
                ? 'Verification complete. Loading your experience.'
                : theme.subtitle}
            </p>
          </div>

          {!passedSuccess && (
            <div className="w-full flex flex-col items-center justify-center gap-3 pt-1">
              <div
                ref={widgetContainerRef}
                className="min-h-[68px] flex items-center justify-center w-full"
              />

              {fallbackReady && !turnstileEnabled && (
                <button
                  type="button"
                  disabled={checking}
                  onClick={() =>
                    void verifyWithServer(undefined, effectiveVerifySection, !entryVerified, true)
                  }
                  className="w-full min-h-[46px] px-5 py-2.5 rounded-xl text-sm font-semibold text-white transition-transform active:scale-[0.98] flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                  style={{ backgroundColor: theme.accentHex }}
                >
                  {checking ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Verifying browser...</span>
                    </>
                  ) : (
                    <>
                      <ShieldCheck className="w-4 h-4" />
                      <span>
                        {isSectionMode ? `Verify & Open ${theme.label}` : 'Verify & Enter PRIMEFLIX'}
                      </span>
                    </>
                  )}
                </button>
              )}

              {errorMsg && (
                <div className="w-full space-y-3 pt-1">
                  <p className="text-xs text-red-400 font-medium">{errorMsg}</p>
                  <button
                    type="button"
                    onClick={() => {
                      setErrorMsg('');
                      if (widgetIdRef.current && window.turnstile) {
                        window.turnstile.reset(widgetIdRef.current);
                      } else {
                        setRecheckTrigger((n) => n + 1);
                      }
                    }}
                    className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2 rounded-xl bg-white text-black text-xs font-bold hover:bg-neutral-200 transition-colors cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Retry Check</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {passedSuccess && (
            <div className="flex items-center gap-2 text-sm font-semibold text-emerald-400 py-2">
              <CheckCircle2 className="w-5 h-5" />
              <span>Security passed</span>
            </div>
          )}

          {isSectionMode && !passedSuccess && (
            <div className="w-full pt-2 border-t border-white/[0.08] flex items-center justify-center">
              <button
                type="button"
                onClick={onCancelSection}
                className="min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold text-neutral-400 hover:text-white hover:bg-white/[0.06] transition-colors inline-flex items-center gap-1.5 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back to Hub</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
