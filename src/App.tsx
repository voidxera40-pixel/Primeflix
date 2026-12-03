import { useCallback, useEffect, useState } from 'react';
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
import { checkCloneEnvironment, installAntiCloneGuards } from './utils/antiClone';
import { warmJsonCache } from './utils/apiCache';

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

  const handleSplashComplete = useCallback(() => {
    setShowSplash(false);
  }, []);

  const handleEntryVerified = useCallback(() => {
    setEntryVerified(true);
  }, []);

  // Warm primary catalogs into shared client cache once browser security shield passes
  useEffect(() => {
    if (!entryVerified) return;
    warmJsonCache('/api/net/home');
    warmJsonCache('/api/anime/home');
    warmJsonCache('/api/subanime/home');
    warmJsonCache('/api/music/home');
    warmJsonCache('/api/sony/catalog');
    warmJsonCache('/api/desitv/catalog');
  }, [entryVerified]);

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
      // Require section security check when clicking any world section (Netflix, PrimeAnime, etc.)
      setPendingSection({ target, initialMovie });
    },
    [commitNavigateTo]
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
