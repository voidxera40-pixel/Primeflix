import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence } from 'motion/react';
import { NetMovie, WorldId } from './types';
import { HubPage } from './components/HubPage';
import { NetflixWorld } from './components/NetflixWorld';
import { SonyWorld } from './components/SonyWorld';
import { DesiTVWorld } from './components/DesiTVWorld';
import { SpotifyWorld } from './components/SpotifyWorld';
import { PrimeAnimeWorld } from './components/PrimeAnimeWorld';
import { StudyHubWorld } from './components/StudyHubWorld';
import { SplashLoader } from './components/SplashLoader';
import { TurnstileShield } from './components/TurnstileShield';
import { CloneGuardScreen } from './components/CloneGuardScreen';
import { AccessKeyModal } from './components/AccessKeyModal';
import { checkCloneEnvironment, installAntiCloneGuards } from './utils/antiClone';
import { getShieldHeaders, warmJsonCache } from './utils/apiCache';
import {
  claimArolinksKey,
  OpenKeyModalDetail,
  syncAccessKeyStatus,
} from './utils/accessKey';

interface InitialClaimRedirect {
  claimToken: string;
  world: WorldId | null;
}

function captureInitialClaimFromUrl(): InitialClaimRedirect | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const claimToken = params.get('pf_claim')?.trim() || '';
  if (!claimToken) return null;
  const rawW = (params.get('pf_world') || '').trim().toLowerCase();
  const validWorld: WorldId | null =
    rawW === 'net' ||
    rawW === 'sony' ||
    rawW === 'desitv' ||
    rawW === 'spotify' ||
    rawW === 'primeanime' ||
    rawW === 'study'
      ? (rawW as WorldId)
      : null;

  params.delete('pf_claim');
  params.delete('pf_world');
  const nextSearch = params.toString();
  const cleanUrl =
    window.location.pathname +
    (nextSearch ? `?${nextSearch}` : '') +
    (window.location.hash || '');
  window.history.replaceState(window.history.state, '', cleanUrl);
  return { claimToken, world: validWorld };
}

function detectInitialWorld(): WorldId {
  const host = window.location.hostname.toLowerCase();
  if (host.startsWith('net.')) return 'net';
  if (host.startsWith('sony.')) return 'sony';
  if (host.startsWith('spotify.')) return 'spotify';
  if (host.startsWith('desitv.')) return 'desitv';
  if (host.startsWith('anime.') || host.startsWith('primeanime.')) return 'primeanime';
  if (host.startsWith('study.')) return 'study';

  const hash = window.location.hash.replace(/^#\/?/, '').toLowerCase();
  const rootSeg = hash.split('/')[0];
  if (
    rootSeg === 'net' ||
    rootSeg === 'sony' ||
    rootSeg === 'desitv' ||
    rootSeg === 'spotify' ||
    rootSeg === 'primeanime' ||
    rootSeg === 'study'
  ) {
    return rootSeg;
  }

  const params = new URLSearchParams(window.location.search);
  const p = params.get('platform')?.toLowerCase();
  if (
    p === 'net' ||
    p === 'sony' ||
    p === 'desitv' ||
    p === 'spotify' ||
    p === 'primeanime' ||
    p === 'study'
  ) {
    return p;
  }
  return 'hub';
}

function detectInitialWatchMovie(): NetMovie | null {
  const params = new URLSearchParams(window.location.search);
  const watch = params.get('watch')?.trim();
  if (!watch) return null;

  let isTv = false;
  let idPart = '';
  let season = 1;
  let episode = 1;

  if (watch.startsWith('tv_')) {
    isTv = true;
    const parts = watch.split('_');
    idPart = parts[1] || '';
    season = Math.max(1, Number(parts[2] || 1) || 1);
    episode = Math.max(1, Number(parts[3] || 1) || 1);
  } else if (watch.startsWith('m_')) {
    idPart = watch.slice(2);
  } else {
    idPart = watch;
  }

  const isImdb = /^tt\d+$/i.test(idPart);
  const isTmdb = /^\d+$/.test(idPart);
  if (!isImdb && !isTmdb) return null;

  return {
    id: isTmdb ? (isTv ? `tmdb-tv-${idPart}` : `tmdb-m-${idPart}`) : idPart,
    imdb_id: isImdb ? idPart : '',
    tmdb_id: isTmdb ? idPart : '',
    name: 'Loading...',
    year: '',
    imdbRating: '8.0',
    poster: '',
    background: '',
    genres: [],
    description: '',
    type: isTv ? 'series' : 'movie',
    ...(isTv ? { initialSeason: season, initialEpisode: episode } : {}),
  };
}

export default function App() {
  const [pendingMovie, setPendingMovie] = useState<NetMovie | null>(detectInitialWatchMovie);
  const [world, setWorld] = useState<WorldId>(() =>
    detectInitialWatchMovie() ? 'net' : detectInitialWorld()
  );
  const [splashKey, setSplashKey] = useState<number>(1);
  const [showSplash, setShowSplash] = useState<boolean>(() =>
    detectInitialWatchMovie() ? false : detectInitialWorld() === 'net'
  );

  const [entryVerified, setEntryVerified] = useState<boolean>(false);
  const [pendingSection, setPendingSection] = useState<{
    target: WorldId;
    initialMovie?: NetMovie;
  } | null>(null);

  const [cloneBlockReason, setCloneBlockReason] = useState<string>(() => {
    const check = checkCloneEnvironment();
    return check.blocked ? check.reason : '';
  });

  const [initialClaim] = useState<InitialClaimRedirect | null>(captureInitialClaimFromUrl);
  const claimAttemptedRef = useRef(false);
  const [keyModal, setKeyModal] = useState<{
    open: boolean;
    title?: string;
    world?: WorldId;
  }>({ open: false });
  const pendingPlayCallbackRef = useRef<(() => void) | null>(null);
  const [keyNotice, setKeyNotice] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    const cleanup = installAntiCloneGuards((reason) => {
      setCloneBlockReason(reason || 'Unauthorized clone or scraper detected.');
    });
    const handleServerBlock = (ev: Event) => {
      const custom = ev as CustomEvent<{ reason?: string }>;
      setCloneBlockReason(
        custom?.detail?.reason || 'Unauthorized API scraping or cloning blocked.'
      );
    };
    window.addEventListener('pf:clone-blocked', handleServerBlock);
    return () => {
      cleanup();
      window.removeEventListener('pf:clone-blocked', handleServerBlock);
    };
  }, []);

  useEffect(() => {
    const handleOpenKey = (ev: Event) => {
      const detail = (ev as CustomEvent<OpenKeyModalDetail>).detail || {};
      pendingPlayCallbackRef.current = detail.onUnlocked || null;
      setKeyModal({
        open: true,
        title: detail.title,
        world: detail.world,
      });
    };
    const handleRequireKey = () => {
      pendingPlayCallbackRef.current = null;
      setKeyModal({ open: true });
    };
    window.addEventListener('pf:open-key-modal', handleOpenKey);
    window.addEventListener('pf:require-access-key', handleRequireKey);
    return () => {
      window.removeEventListener('pf:open-key-modal', handleOpenKey);
      window.removeEventListener('pf:require-access-key', handleRequireKey);
    };
  }, []);

  const handleSplashComplete = useCallback(() => {
    setShowSplash(false);
  }, []);

  const handleEntryVerified = useCallback(() => {
    setEntryVerified(true);
  }, []);

  // Warm primary catalogs & sync/claim 24h Access Key once browser Turnstile shield passes
  useEffect(() => {
    if (!entryVerified) return;
    warmJsonCache('/api/net/home');
    warmJsonCache('/api/anime/home');
    warmJsonCache('/api/subanime/home');
    warmJsonCache('/api/music/home');
    warmJsonCache('/api/sony/catalog');
    warmJsonCache('/api/desitv/catalog');

    const headers = getShieldHeaders();
    if (initialClaim?.claimToken && !claimAttemptedRef.current) {
      claimAttemptedRef.current = true;
      claimArolinksKey(initialClaim.claimToken, headers)
        .then((res) => {
          setKeyNotice({
            type: 'success',
            text: `24-Hour Access Key (${res.keyId}) unlocked! Enjoy unlimited streaming.`,
          });
          if (initialClaim.world) {
            setWorld(initialClaim.world);
            window.history.replaceState(
              { world: initialClaim.world, fromHub: true },
              '',
              `#/${initialClaim.world}`
            );
          }
          window.setTimeout(() => setKeyNotice(null), 6500);
        })
        .catch((err) => {
          setKeyNotice({
            type: 'error',
            text:
              err instanceof Error
                ? err.message
                : 'Key verification expired or invalid. Please tap Get Key again.',
          });
          window.setTimeout(() => setKeyNotice(null), 7000);
        });
    } else {
      syncAccessKeyStatus(headers).catch(() => {});
    }
  }, [entryVerified, initialClaim]);

  const commitNavigateTo = useCallback(
    (target: WorldId, initialMovie?: NetMovie) => {
      setPendingMovie(initialMovie || null);
      if (target === 'net' && world !== 'net') {
        setSplashKey((k) => k + 1);
        setShowSplash(true);
      } else if (target !== 'net') {
        setShowSplash(false);
      }

      setWorld(target);
      window.scrollTo({ top: 0, behavior: 'auto' });

      if (target === 'hub') {
        setShowSplash(false);
        window.history.replaceState(
          { world: 'hub' },
          '',
          window.location.pathname + window.location.search
        );
      } else {
        window.history.pushState({ world: target, fromHub: true }, '', `#/${target}`);
      }
    },
    [world]
  );

  const navigateTo = useCallback(
    (target: WorldId, initialMovie?: NetMovie) => {
      if (target === 'hub') {
        setPendingSection(null);
        commitNavigateTo('hub', initialMovie);
        return;
      }
      if (!entryVerified) {
        setPendingSection({ target, initialMovie });
        return;
      }
      setPendingSection(null);
      commitNavigateTo(target, initialMovie);
    },
    [commitNavigateTo, entryVerified]
  );

  const handleSectionVerified = useCallback(
    (verifiedSection: WorldId) => {
      setPendingSection((prev) => {
        const movie = prev?.target === verifiedSection ? prev.initialMovie : undefined;
        commitNavigateTo(verifiedSection, movie);
        return null;
      });
    },
    [commitNavigateTo]
  );

  const handleCancelSection = useCallback(() => {
    setPendingSection(null);
  }, []);

  useEffect(() => {
    const handleRequireTurnstile = (ev: Event) => {
      const custom = ev as CustomEvent<{ section?: WorldId | null }>;
      const reqSec = custom?.detail?.section;
      if (reqSec && reqSec !== 'hub') {
        setPendingSection({ target: reqSec });
      } else {
        setEntryVerified(false);
      }
    };
    window.addEventListener('pf:require-turnstile', handleRequireTurnstile);
    return () => window.removeEventListener('pf:require-turnstile', handleRequireTurnstile);
  }, []);

  useEffect(() => {
    const syncWorldFromUrl = () => {
      const next = detectInitialWorld();
      if (next === 'hub') {
        setPendingSection(null);
        setShowSplash(false);
        setWorld('hub');
        return;
      }
      setWorld((prev) => {
        if (prev === next) return prev;
        setPendingSection({ target: next });
        return prev;
      });
    };
    window.addEventListener('popstate', syncWorldFromUrl);
    window.addEventListener('hashchange', syncWorldFromUrl);
    return () => {
      window.removeEventListener('popstate', syncWorldFromUrl);
      window.removeEventListener('hashchange', syncWorldFromUrl);
    };
  }, []);

  let content = <HubPage onSelectWorld={(w, m) => navigateTo(w, m)} />;
  if (world === 'net')
    content = (
      <NetflixWorld
        initialMovie={pendingMovie}
        onBackToHub={() => {
          setPendingMovie(null);
          navigateTo('hub');
        }}
      />
    );
  else if (world === 'sony') content = <SonyWorld onBackToHub={() => navigateTo('hub')} />;
  else if (world === 'desitv') content = <DesiTVWorld onBackToHub={() => navigateTo('hub')} />;
  else if (world === 'spotify') content = <SpotifyWorld onBackToHub={() => navigateTo('hub')} />;
  else if (world === 'primeanime')
    content = (
      <PrimeAnimeWorld
        initialAnime={pendingMovie}
        onBackToHub={() => {
          setPendingMovie(null);
          navigateTo('hub');
        }}
      />
    );
  else if (world === 'study') content = <StudyHubWorld onBackToHub={() => navigateTo('hub')} />;

  if (cloneBlockReason) {
    return <CloneGuardScreen reason={cloneBlockReason} />;
  }

  return (
    <>
      <TurnstileShield
        entryVerified={entryVerified}
        pendingSection={pendingSection?.target || null}
        activeWorld={world}
        onEntryVerified={handleEntryVerified}
        onSectionVerified={handleSectionVerified}
        onCancelSection={handleCancelSection}
      />
      <AccessKeyModal
        open={entryVerified && keyModal.open}
        title={keyModal.title}
        world={keyModal.world}
        onClose={() => {
          pendingPlayCallbackRef.current = null;
          setKeyModal({ open: false });
        }}
        onUnlocked={() => {
          setKeyModal({ open: false });
          const cb = pendingPlayCallbackRef.current;
          pendingPlayCallbackRef.current = null;
          if (cb) cb();
        }}
      />
      {keyNotice && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-[128] max-w-md w-[92vw] pointer-events-auto">
          <div
            className={`px-4 py-3 rounded-2xl border backdrop-blur-xl shadow-2xl text-xs sm:text-sm font-semibold text-center ${
              keyNotice.type === 'success'
                ? 'bg-emerald-950/90 border-emerald-500/40 text-emerald-200'
                : 'bg-red-950/90 border-red-500/40 text-red-200'
            }`}
          >
            {keyNotice.text}
          </div>
        </div>
      )}
      <AnimatePresence>
        {entryVerified && showSplash && world === 'net' && (
          <SplashLoader
            key={splashKey}
            durationMs={520}
            onComplete={handleSplashComplete}
          />
        )}
      </AnimatePresence>
      {entryVerified ? content : <div className="min-h-screen bg-[#060608]" />}
    </>
  );
}
