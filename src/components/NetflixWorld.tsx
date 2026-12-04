import React, { useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  ArrowLeft,
  ArrowUp,
  Bell,
  Bookmark,
  Check,
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Film,
  Flame,
  Info,
  Play,
  Plus,
  Search,
  Star,
  Tv,
  X,
} from 'lucide-react';
import { NetMovie } from '../types';
import { NetPlayerView, buildNetStreamsUrl } from './NetPlayerView';
import { fetchJsonCached, warmJsonCache } from '../utils/apiCache';
import { hasActiveAccessKey, requestPlayWithAccessKey } from '../utils/accessKey';
import {
  formatShortTime,
  getContinueWatchingList,
  getLastWatchedForShow,
  removeFromContinueWatching,
  WatchHistoryEntry,
} from '../utils/watchProgress';

interface NetflixWorldProps {
  onBackToHub: () => void;
  initialMovie?: NetMovie | null;
}

type NetTab = 'home' | 'tv' | 'movies' | 'new' | 'mylist';

export const NetflixWorld: React.FC<NetflixWorldProps> = ({ onBackToHub, initialMovie }) => {
  const [activeTab, setActiveTab] = useState<NetTab>('home');
  const [topMovies, setTopMovies] = useState<NetMovie[]>([]);
  const [trendingMovies, setTrendingMovies] = useState<NetMovie[]>([]);
  const [seriesList, setSeriesList] = useState<NetMovie[]>([]);
  const [bollywoodList, setBollywoodList] = useState<NetMovie[]>([]);
  const [animeList, setAnimeList] = useState<NetMovie[]>([]);
  const [horrorList, setHorrorList] = useState<NetMovie[]>([]);
  const [scifiList, setScifiList] = useState<NetMovie[]>([]);
  const [loading, setLoading] = useState<boolean>(true);

  const [heroIndex, setHeroIndex] = useState<number>(0);
  const [searchOpen, setSearchOpen] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [searchResults, setSearchResults] = useState<NetMovie[]>([]);
  const [searching, setSearching] = useState<boolean>(false);

  const [notifOpen, setNotifOpen] = useState<boolean>(false);
  const [detailMovie, setDetailMovie] = useState<NetMovie | null>(null);
  const [detailRelated, setDetailRelated] = useState<NetMovie[]>([]);
  const [playingMovie, setPlayingMovie] = useState<NetMovie | null>(null);
  const [continueWatching, setContinueWatching] = useState<WatchHistoryEntry[]>(() =>
    getContinueWatchingList('net')
  );
  const refreshContinueWatching = () => {
    setContinueWatching(getContinueWatchingList('net'));
  };
  const [myList, setMyList] = useState<NetMovie[]>(() => {
    try {
      const saved =
        localStorage.getItem('primeflix_mylist') || localStorage.getItem('nexusflix_mylist');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem('primeflix_mylist', JSON.stringify(myList));
    } catch {
      // ignore
    }
  }, [myList]);

  const [actionList, setActionList] = useState<NetMovie[]>([]);

  useEffect(() => {
    let cancelled = false;
    async function loadCatalogs() {
      setLoading(true);
      try {
        const data = await fetchJsonCached('/api/net/home');
        if (cancelled) return;

        setTopMovies(data.top || []);
        setTrendingMovies(data.trending?.length ? data.trending : data.top || []);
        setSeriesList(data.series || []);
        setBollywoodList(data.bollywood || []);
        setActionList(data.action || []);
        setAnimeList(data.animation || []);
        setHorrorList(data.horror || []);
        setScifiList(data.scifi || []);
      } catch {
        // ignore
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    loadCatalogs();
    return () => {
      cancelled = true;
    };
  }, []);

  const heroSlides = useMemo(() => {
    const base = trendingMovies.length > 0 ? trendingMovies.slice(0, 5) : topMovies.slice(0, 5);
    return base;
  }, [trendingMovies, topMovies]);

  useEffect(() => {
    if (heroSlides.length <= 1) return;
    const id = setInterval(() => {
      setHeroIndex((i) => (i + 1) % heroSlides.length);
    }, 6500);
    return () => clearInterval(id);
  }, [heroSlides.length]);

  useEffect(() => {
    const q = searchQuery.trim();
    if (!q) {
      setSearchResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const data = await fetchJsonCached(`/api/net/search?q=${encodeURIComponent(q)}`, 2 * 60 * 1000);
        setSearchResults(data.movies || []);
      } catch {
        setSearchResults([]);
      } finally {
        setSearching(false);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const lastDetailRef = React.useRef<NetMovie | null>(null);

  // Sync sub-layers (player -> detail modal -> search -> catalog) with mobile Back / browser popstate
  useEffect(() => {
    const handlePopState = () => {
      const h = window.location.hash.toLowerCase();
      if (!h.startsWith('#/net/watch')) {
        setPlayingMovie(null);
        refreshContinueWatching();
      }
      if (h.startsWith('#/net/detail')) {
        if (lastDetailRef.current) setDetailMovie(lastDetailRef.current);
      } else if (!h.startsWith('#/net/watch')) {
        setDetailMovie(null);
      }
      if (!h.startsWith('#/net/search')) {
        setSearchOpen(false);
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const closeDetailLayer = () => {
    if (window.location.hash.toLowerCase().startsWith('#/net/detail')) {
      window.history.back();
    } else {
      setDetailMovie(null);
    }
  };

  const closePlayerLayer = () => {
    refreshContinueWatching();
    if (window.location.hash.toLowerCase().startsWith('#/net/watch')) {
      window.history.back();
    } else {
      setPlayingMovie(null);
    }
  };

  const openDetails = async (movie: NetMovie) => {
    const id = movie.imdb_id || movie.id;
    lastDetailRef.current = movie;
    window.history.pushState(
      { world: 'net', layer: 'detail', id },
      '',
      `#/net/detail/${encodeURIComponent(id)}`
    );
    setDetailMovie(movie);
    setDetailRelated(topMovies.filter((m) => m.imdb_id !== movie.imdb_id).slice(0, 8));
    // Warm Server 1 stream resolution in background only if user already holds a valid 24h Access Key
    if (hasActiveAccessKey()) {
      const isSeries = movie.type === 'series' || (Array.isArray(movie.videos) && movie.videos.length > 0);
      warmJsonCache(
        buildNetStreamsUrl({
          tmdbId: movie.tmdb_id || '',
          imdbId: movie.imdb_id || movie.id || '',
          title: movie.name || '',
          isTv: isSeries,
          season: movie.initialSeason || 1,
          episode: movie.initialEpisode || 1,
        }),
        15 * 60 * 1000
      );
    }
    try {
      const data = await fetchJsonCached(
        `/api/net/movie/${encodeURIComponent(id)}?type=${encodeURIComponent(movie.type || 'movie')}`,
        10 * 60 * 1000
      );
      if (data?.success && data.movie) {
        setDetailMovie((prev) => {
          const merged = prev ? { ...prev, ...data.movie } : data.movie;
          lastDetailRef.current = merged;
          return merged;
        });
        if (Array.isArray(data.related) && data.related.length > 0) {
          setDetailRelated(data.related);
        }
      }
    } catch {
      // ignore
    }
  };

  const openPlayer = (movie: NetMovie) => {
    requestPlayWithAccessKey(
      async () => {
        const saved = getLastWatchedForShow(movie);
        const startSeason = movie.initialSeason || saved?.season || 1;
        const startEpisode = movie.initialEpisode || saved?.episode || 1;
        const targetMovie: NetMovie = {
          ...movie,
          initialSeason: startSeason,
          initialEpisode: startEpisode,
        };
        const id = targetMovie.imdb_id || targetMovie.id;
        if (!window.location.hash.toLowerCase().startsWith('#/net/detail')) {
          lastDetailRef.current = null;
        }
        window.history.pushState(
          { world: 'net', layer: 'watch', id },
          '',
          `#/net/watch/${encodeURIComponent(id)}`
        );
        setDetailMovie(null);
        setPlayingMovie(targetMovie);
        try {
          const data = await fetchJsonCached(
            `/api/net/movie/${encodeURIComponent(id)}?type=${encodeURIComponent(targetMovie.type || 'movie')}`,
            10 * 60 * 1000
          );
          if (data?.success && data.movie) {
            setPlayingMovie((prev) =>
              prev
                ? {
                    ...prev,
                    ...data.movie,
                    initialSeason: prev.initialSeason || startSeason,
                    initialEpisode: prev.initialEpisode || startEpisode,
                  }
                : data.movie
            );
            if (Array.isArray(data.related) && data.related.length > 0) {
              setDetailRelated(data.related);
            }
          }
        } catch {
          // ignore
        }
      },
      { world: 'net', title: movie.name }
    );
  };

  useEffect(() => {
    const onExpired = () => setPlayingMovie(null);
    window.addEventListener('pf:require-access-key', onExpired);
    return () => window.removeEventListener('pf:require-access-key', onExpired);
  }, []);

  const initialHandledRef = React.useRef<string | null>(null);
  useEffect(() => {
    if (!initialMovie) return;
    const key = initialMovie.imdb_id || initialMovie.id;
    if (initialHandledRef.current === key) return;
    initialHandledRef.current = key;
    openPlayer(initialMovie);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialMovie]);

  const toggleMyList = (movie: NetMovie) => {
    const id = movie.imdb_id || movie.id;
    setMyList((prev) =>
      prev.some((m) => (m.imdb_id || m.id) === id)
        ? prev.filter((m) => (m.imdb_id || m.id) !== id)
        : [movie, ...prev]
    );
  };

  const isInMyList = (movie: NetMovie) =>
    myList.some((m) => (m.imdb_id || m.id) === (movie.imdb_id || movie.id));

  const top10List = useMemo(() => topMovies.slice(0, 10), [topMovies]);

  const resolvedActionList = useMemo(() => {
    if (actionList.length > 0) return actionList;
    return topMovies
      .filter((m) => m.genres?.some((g) => /action|adventure/i.test(g)))
      .slice(0, 15);
  }, [actionList, topMovies]);

  const dedupedAllMovies = useMemo(() => {
    const map = new Map<string, NetMovie>();
    [...topMovies, ...trendingMovies, ...bollywoodList].forEach((m) => {
      const k = m.imdb_id || m.id;
      if (k && !map.has(k)) map.set(k, m);
    });
    return Array.from(map.values());
  }, [topMovies, trendingMovies, bollywoodList]);

  if (playingMovie) {
    return (
      <NetPlayerView
        movie={playingMovie}
        related={detailRelated.length > 0 ? detailRelated : topMovies.slice(0, 10)}
        onBack={closePlayerLayer}
        onSelectMovie={(m) => openPlayer(m)}
      />
    );
  }

  const activeHero = heroSlides[heroIndex] || topMovies[0];

  return (
    <div className="min-h-screen bg-[#08080a] text-white pb-28 relative overflow-x-hidden">
      {/* Subtle floating ember particles matching screenshot */}
      <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden opacity-40">
        <div className="absolute top-[22%] left-[12%] w-1 h-1 rounded-full bg-amber-300 animate-pulse" />
        <div className="absolute top-[38%] right-[18%] w-1.5 h-1.5 rounded-full bg-white/40 animate-ping" />
        <div className="absolute top-[64%] left-[44%] w-1 h-1 rounded-full bg-red-400 animate-pulse" />
        <div className="absolute top-[78%] right-[25%] w-1 h-1 rounded-full bg-amber-200/70 animate-pulse" />
      </div>

      {/* Top Navbar */}
      <header className="fixed top-0 inset-x-0 z-40 bg-gradient-to-b from-black/95 via-black/75 to-transparent px-4 py-3">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onBackToHub}
              className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white transition cursor-pointer"
              title="Back to PRIMEFLIX Hub"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="relative inline-flex flex-col leading-none select-none overflow-hidden px-0.5 py-0.5">
              <span className="font-display-brand text-2xl sm:text-3xl tracking-wider flex items-center">
                <span className="bg-gradient-to-b from-white via-neutral-100 to-neutral-300 bg-clip-text text-transparent drop-shadow-[0_2px_10px_rgba(255,255,255,0.2)]">
                  PRIME
                </span>
                <span className="bg-gradient-to-b from-[#FF3B47] via-[#E50914] to-[#B20710] bg-clip-text text-transparent drop-shadow-[0_0_14px_rgba(229,9,20,0.65)]">
                  FLIX
                </span>
              </span>
              <div className="mt-0.5 h-[2px] w-full rounded-full bg-gradient-to-r from-white/80 via-[#E50914] to-transparent overflow-hidden">
                <div
                  className="prime-beam-ltr w-full h-full"
                  style={{
                    background:
                      'linear-gradient(90deg, transparent 20%, rgba(255,255,255,0.9) 48%, rgba(229,9,20,0.95) 56%, transparent 80%)',
                  }}
                />
              </div>
              <span
                aria-hidden="true"
                className="prime-sheen-ltr pointer-events-none absolute inset-0 w-full h-full"
                style={{
                  background:
                    'linear-gradient(90deg, transparent 22%, rgba(255,255,255,0.25) 50%, transparent 78%)',
                }}
              />
            </div>

            {/* Desktop / Laptop inline navigation */}
            <nav className="hidden md:flex items-center gap-6 ml-6 text-sm font-semibold">
              {[
                { id: 'home' as NetTab, label: 'Home' },
                { id: 'tv' as NetTab, label: 'TV Shows' },
                { id: 'movies' as NetTab, label: 'Movies' },
                { id: 'new' as NetTab, label: 'New & Popular' },
                { id: 'mylist' as NetTab, label: 'My List' },
              ].map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.id);
                    setSearchOpen(false);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className={`transition cursor-pointer ${
                    activeTab === item.id ? 'text-white font-bold' : 'text-neutral-400 hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </nav>
          </div>

          <div className="flex items-center gap-3 relative">
            <button
              type="button"
              onClick={() => {
                setSearchOpen((v) => {
                  const next = !v;
                  if (next) {
                    window.history.pushState({ world: 'net', layer: 'search' }, '', '#/net/search');
                  } else if (window.location.hash.toLowerCase().startsWith('#/net/search')) {
                    window.history.back();
                  }
                  return next;
                });
              }}
              aria-label="Search Movies and Series"
              className="w-10 h-10 rounded-full hover:bg-white/10 flex items-center justify-center transition cursor-pointer"
            >
              <Search className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => setNotifOpen((v) => !v)}
              aria-label="New Releases"
              className="relative w-10 h-10 rounded-full hover:bg-white/10 flex items-center justify-center transition cursor-pointer"
            >
              <Bell className="w-5 h-5" />
              <span className="absolute top-1.5 right-1 w-4 h-4 rounded-full bg-[#E50914] text-[10px] font-bold flex items-center justify-center">
                {Math.min(12, trendingMovies.length || 12)}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('mylist')}
              className="w-9 h-9 rounded-md bg-[#E50914] font-bold text-sm flex items-center justify-center cursor-pointer"
              title="My List"
            >
              P
            </button>

            <AnimatePresence>
              {notifOpen && (
                <motion.div
                  initial={{ opacity: 0, y: -8, scale: 0.96 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -8, scale: 0.96 }}
                  transition={{ duration: 0.16 }}
                  className="absolute right-0 top-12 w-80 rounded-2xl bg-[#121218] border border-white/15 shadow-2xl p-4 z-50"
                >
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-sm font-bold text-white">Latest Additions</span>
                    <button
                      type="button"
                      onClick={() => setNotifOpen(false)}
                      className="text-neutral-400 hover:text-white cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="space-y-2.5 max-h-72 overflow-y-auto">
                    {trendingMovies.slice(0, 5).map((m) => (
                      <button
                        key={m.imdb_id}
                        type="button"
                        onClick={() => {
                          setNotifOpen(false);
                          openDetails(m);
                        }}
                        className="w-full flex items-center gap-3 p-2 rounded-xl hover:bg-white/5 text-left transition cursor-pointer"
                      >
                        <img
                          src={m.poster}
                          alt={m.name}
                          referrerPolicy="no-referrer"
                          className="w-10 h-14 rounded object-cover shrink-0 bg-neutral-900"
                        />
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-white truncate">{m.name}</p>
                          <p className="text-[11px] text-neutral-400">
                            {m.year} · ★ {m.imdbRating || '7.5'}
                          </p>
                        </div>
                      </button>
                    ))}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>

        <AnimatePresence>
          {searchOpen && (
            <motion.div
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              className="max-w-3xl mx-auto mt-3"
            >
              <div className="relative">
                <Search className="w-4 h-4 text-neutral-400 absolute left-4 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  autoFocus
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search 350,000+ movies, series, anime, Bollywood, or IMDb ID..."
                  className="w-full pl-11 pr-10 py-3 rounded-xl bg-[#14141b] border border-white/20 text-sm text-white placeholder-neutral-500 focus:outline-none focus:border-[#E50914]"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-white cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </header>

      {/* Content Views */}
      {searchOpen && searchQuery.trim().length > 0 ? (
        <main className="max-w-7xl mx-auto px-4 pt-32 relative z-10">
          <h2 className="text-lg font-bold mb-4">
            {searching ? 'Searching IMDb catalog...' : `Results for "${searchQuery}" (${searchResults.length})`}
          </h2>
          {searchResults.length === 0 && !searching ? (
            <p className="text-neutral-400 text-sm py-12 text-center">
              No titles found. Try another movie name or IMDb ID (e.g. Inception, Animal, tt0371746).
            </p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7 gap-4">
              {searchResults.map((m) => (
                <MovieCard key={`${m.imdb_id}-${m.name}`} movie={m} onClick={() => openDetails(m)} />
              ))}
            </div>
          )}
        </main>
      ) : activeTab === 'mylist' ? (
        <main className="max-w-7xl mx-auto px-4 pt-24 relative z-10">
          <h1 className="text-2xl font-extrabold mb-2">My List</h1>
          <p className="text-sm text-neutral-400 mb-6">
            Saved movies and series for instant playback ({myList.length} titles)
          </p>
          {myList.length === 0 ? (
            <div className="rounded-2xl bg-[#101015] border border-white/10 p-12 text-center">
              <Bookmark className="w-10 h-10 text-neutral-600 mx-auto mb-3" />
              <p className="text-neutral-300 font-semibold">Your list is empty</p>
              <p className="text-xs text-neutral-500 mt-1">
                Open any movie or show and click "+ My List" to save it here.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7 gap-4">
              {myList.map((m) => (
                <MovieCard key={m.imdb_id} movie={m} onClick={() => openDetails(m)} />
              ))}
            </div>
          )}
        </main>
      ) : activeTab === 'tv' ? (
        <main className="max-w-7xl mx-auto px-4 pt-24 relative z-10">
          <h1 className="text-2xl font-extrabold mb-4">TV Shows & Web Series</h1>
          <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7 gap-4">
            {seriesList.map((m) => (
              <MovieCard key={m.imdb_id} movie={m} onClick={() => openDetails(m)} />
            ))}
          </div>
        </main>
      ) : activeTab === 'movies' ? (
        <main className="max-w-7xl mx-auto px-4 pt-24 relative z-10">
          <h1 className="text-2xl font-extrabold mb-4">All Movies</h1>
          <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7 gap-4">
            {dedupedAllMovies.map((m) => (
              <MovieCard key={m.imdb_id || m.id} movie={m} onClick={() => openDetails(m)} />
            ))}
          </div>
        </main>
      ) : activeTab === 'new' ? (
        <main className="max-w-7xl mx-auto px-4 pt-24 relative z-10">
          <h1 className="text-2xl font-extrabold mb-4">New & Popular</h1>
          <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7 gap-4">
            {trendingMovies.map((m) => (
              <MovieCard key={m.imdb_id} movie={m} onClick={() => openDetails(m)} />
            ))}
          </div>
        </main>
      ) : (
        <>
          {/* Hero Banner with smooth AnimatePresence Crossfade */}
          {activeHero && (
            <section className="relative h-[78vh] min-h-[520px] max-h-[760px] w-full overflow-hidden">
              <AnimatePresence mode="wait">
                <motion.div
                  key={activeHero.imdb_id}
                  initial={{ opacity: 0, scale: 1.04 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
                  className="absolute inset-0"
                >
                  <img
                    src={activeHero.background || activeHero.poster}
                    alt={activeHero.name}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover object-center"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#08080a] via-[#08080a]/35 to-black/60" />
                </motion.div>
              </AnimatePresence>

              <div className="absolute inset-x-0 bottom-0 max-w-7xl mx-auto px-4 pb-8 flex flex-col items-center text-center sm:items-start sm:text-left z-10">
                <div className="flex items-center gap-3 text-[11px] font-bold tracking-[0.35em] text-neutral-300 uppercase mb-2">
                  <span className="w-6 h-0.5 bg-[#E50914]" />
                  <span>primeflix</span>
                  <span className="w-6 h-0.5 bg-[#E50914]" />
                </div>

                <motion.h1
                  key={`title-${activeHero.imdb_id}`}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.35 }}
                  className="font-display-brand text-4xl sm:text-6xl tracking-wide text-white leading-none mb-3 max-w-2xl"
                >
                  {activeHero.name}
                </motion.h1>

                <div className="flex items-center gap-3 text-xs sm:text-sm font-semibold mb-5">
                  <span className="text-emerald-400 font-bold">
                    {Math.min(98, Math.max(72, Math.round(Number(activeHero.imdbRating || 7.6) * 10)))}% Match
                  </span>
                  <span className="text-neutral-300">{activeHero.year || '2026'}</span>
                  <span className="px-2 py-0.5 rounded bg-black/50 border border-white/20 text-white">
                    {activeHero.imdbRating || '7.6'}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-black/50 border border-white/20 text-white">
                    HD
                  </span>
                </div>

                <div className="flex items-center gap-3 w-full max-w-md">
                  <button
                    type="button"
                    onClick={() => openPlayer(activeHero)}
                    className="flex-1 py-3 px-6 rounded-lg bg-white hover:bg-neutral-200 text-black font-bold text-sm flex items-center justify-center gap-2 transition active:scale-95 cursor-pointer"
                  >
                    <Play className="w-4 h-4 fill-black" />
                    Play
                  </button>
                  <button
                    type="button"
                    onClick={() => openDetails(activeHero)}
                    className="flex-1 py-3 px-6 rounded-lg bg-white/15 hover:bg-white/25 backdrop-blur-md border border-white/15 text-white font-bold text-sm flex items-center justify-center gap-2 transition active:scale-95 cursor-pointer"
                  >
                    <Info className="w-4 h-4" />
                    More Info
                  </button>
                </div>

                <div className="flex items-center gap-2 mt-5 self-center sm:self-start">
                  {heroSlides.map((s, idx) => (
                    <button
                      key={s.imdb_id || idx}
                      type="button"
                      onClick={() => setHeroIndex(idx)}
                      aria-label={`Slide ${idx + 1}`}
                      className={`h-1 rounded-full transition-all cursor-pointer ${
                        idx === heroIndex ? 'w-7 bg-[#E50914]' : 'w-4 bg-white/30'
                      }`}
                    />
                  ))}
                </div>
              </div>
            </section>
          )}

          {/* Horizontal Shelves */}
          <main className="max-w-7xl mx-auto px-4 space-y-8 -mt-2 relative z-10">
            {loading && topMovies.length === 0 ? (
              <div className="py-16 text-center text-neutral-400 text-sm">
                Loading live PRIMEFLIX catalog...
              </div>
            ) : (
              <>
                {continueWatching.length > 0 && (
                  <section className="relative">
                    <div className="flex items-center justify-between mb-3">
                      <h2 className="text-xl font-extrabold text-white">Continue Watching</h2>
                    </div>
                    <div className="flex gap-3 overflow-x-auto hide-scrollbar pb-2">
                      {continueWatching.map((entry) => {
                        const pct =
                          entry.duration > 0
                            ? Math.min(100, Math.max(4, Math.round((entry.currentTime / entry.duration) * 100)))
                            : 12;
                        const isSeriesItem = entry.movie.type === 'series';
                        return (
                          <div
                            key={entry.key}
                            className="relative group w-48 sm:w-56 shrink-0 bg-[#121217] rounded-xl overflow-hidden border border-white/10 hover:border-white/35 transition"
                          >
                            <button
                              type="button"
                              onClick={() =>
                                openPlayer({
                                  ...entry.movie,
                                  initialSeason: entry.season,
                                  initialEpisode: entry.episode,
                                })
                              }
                              className="w-full text-left cursor-pointer block"
                            >
                              <div className="relative aspect-video bg-neutral-900 overflow-hidden">
                                {(entry.movie.background || entry.movie.poster) && (
                                  <img
                                    src={entry.movie.background || entry.movie.poster}
                                    alt={entry.movie.name}
                                    referrerPolicy="no-referrer"
                                    loading="lazy"
                                    className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
                                  />
                                )}
                                <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/20 to-transparent" />
                                <div className="absolute inset-0 flex items-center justify-center opacity-85 group-hover:opacity-100 transition">
                                  <div className="w-9 h-9 rounded-full bg-black/70 border border-white/25 flex items-center justify-center">
                                    <Play className="w-4 h-4 fill-white text-white ml-0.5" />
                                  </div>
                                </div>
                                <span className="absolute bottom-2 left-2 px-1.5 py-0.5 rounded bg-black/75 border border-white/15 text-[10px] font-bold text-white">
                                  {isSeriesItem ? `S${entry.season} E${entry.episode}` : 'Movie'}
                                  {entry.currentTime >= 4 ? ` · ${formatShortTime(entry.currentTime)}` : ''}
                                </span>
                                <div className="absolute bottom-0 inset-x-0 h-1 bg-white/20">
                                  <div
                                    className="h-full bg-[#E50914]"
                                    style={{ width: `${pct}%` }}
                                  />
                                </div>
                              </div>
                              <div className="p-2.5 pr-7">
                                <p className="text-xs sm:text-sm font-bold text-white truncate">
                                  {entry.movie.name}
                                </p>
                              </div>
                            </button>
                            <button
                              type="button"
                              aria-label={`Remove ${entry.movie.name}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                removeFromContinueWatching(entry.movie);
                                refreshContinueWatching();
                              }}
                              className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-black/75 hover:bg-[#E50914] text-neutral-300 hover:text-white flex items-center justify-center opacity-80 sm:opacity-0 group-hover:opacity-100 transition cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                )}

                <ShelfRow
                  title="Trending Now"
                  movies={trendingMovies.slice(0, 15)}
                  onSelect={openDetails}
                />

                {/* Top 10 on primeflix with Giant Outlined Numbers */}
                <section>
                  <button
                    type="button"
                    onClick={() => setActiveTab('movies')}
                    className="flex items-center gap-1.5 text-xl font-extrabold text-white mb-4 cursor-pointer"
                  >
                    <span>Top on primeflix</span>
                    <ChevronRight className="w-5 h-5 text-neutral-400" />
                  </button>
                  <div className="flex gap-4 overflow-x-auto hide-scrollbar pb-2">
                    {top10List.map((m, idx) => (
                      <motion.button
                        key={m.imdb_id}
                        type="button"
                        whileHover={{ y: -4 }}
                        transition={{ duration: 0.18 }}
                        onClick={() => openDetails(m)}
                        className="group relative flex items-end shrink-0 cursor-pointer pl-7"
                      >
                        <span className="rank-number-outline text-[125px] absolute left-0 bottom-0 z-0 pointer-events-none">
                          {idx + 1}
                        </span>
                        <div className="relative z-10 w-36 sm:w-40 aspect-[2/3] rounded-xl overflow-hidden border border-white/10 group-hover:border-white/40 transition bg-neutral-900 shadow-xl">
                          <img
                            src={m.poster}
                            alt={m.name}
                            referrerPolicy="no-referrer"
                            loading="lazy"
                            className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
                          />
                        </div>
                      </motion.button>
                    ))}
                  </div>
                </section>

                <ShelfRow
                  title="Action & Adventure"
                  movies={resolvedActionList.slice(0, 15)}
                  onSelect={openDetails}
                />

                <ShelfRow title="Animation & Anime" movies={animeList.slice(0, 15)} onSelect={openDetails} />

                <ShelfRow
                  title="Horror & Thrillers"
                  movies={horrorList.slice(0, 15)}
                  onSelect={openDetails}
                />

                <ShelfRow
                  title="Sci-Fi & Fantasy"
                  movies={scifiList.slice(0, 15)}
                  onSelect={openDetails}
                />

                <ShelfRow
                  title="Bollywood & Hindi"
                  movies={bollywoodList.slice(0, 15)}
                  onSelect={openDetails}
                />

                <ShelfRow
                  title="Web Series & Shows"
                  movies={seriesList.slice(0, 15)}
                  onSelect={openDetails}
                />
              </>
            )}
          </main>
        </>
      )}

      {/* Detail Modal with Spring Animation (Matching Iron Man Screenshot) */}
      <AnimatePresence>
        {detailMovie && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto"
            onClick={closeDetailLayer}
          >
            <motion.div
              initial={{ opacity: 0, y: 40, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 40, scale: 0.97 }}
              transition={{ type: 'spring', damping: 28, stiffness: 320 }}
              className="w-full max-w-2xl bg-[#111116] rounded-t-3xl sm:rounded-3xl border border-white/15 overflow-hidden shadow-2xl max-h-[92vh] overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="relative h-72 sm:h-80 bg-neutral-900">
                <img
                  src={detailMovie.background || detailMovie.poster}
                  alt={detailMovie.name}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#111116] via-[#111116]/30 to-transparent" />
                <button
                  type="button"
                  onClick={closeDetailLayer}
                  aria-label="Close Details"
                  className="absolute top-4 right-4 w-10 h-10 rounded-full bg-black/60 border border-white/25 flex items-center justify-center text-white hover:bg-black transition cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>

                <div className="absolute bottom-4 left-5 right-5">
                  <h2 className="text-2xl sm:text-3xl font-extrabold text-white mb-3">
                    {detailMovie.name}
                  </h2>
                  <div className="flex items-center gap-2.5">
                    {(() => {
                      const savedProg = getLastWatchedForShow(detailMovie);
                      const isSeriesModal =
                        detailMovie.type === 'series' ||
                        (Array.isArray(detailMovie.videos) && detailMovie.videos.length > 0);
                      const resumeLabel = savedProg
                        ? isSeriesModal
                          ? `Resume S${savedProg.season} E${savedProg.episode}${
                              savedProg.currentTime >= 4
                                ? ` · ${formatShortTime(savedProg.currentTime)}`
                                : ''
                            }`
                          : savedProg.currentTime >= 4
                          ? `Resume · ${formatShortTime(savedProg.currentTime)}`
                          : 'Play'
                        : 'Play';
                      return (
                        <motion.button
                          whileTap={{ scale: 0.96 }}
                          type="button"
                          onClick={() =>
                            openPlayer(
                              savedProg
                                ? {
                                    ...detailMovie,
                                    initialSeason: savedProg.season,
                                    initialEpisode: savedProg.episode,
                                  }
                                : detailMovie
                            )
                          }
                          className="px-7 py-2.5 rounded-lg bg-white hover:bg-neutral-200 text-black font-bold text-sm inline-flex items-center gap-2 transition cursor-pointer shadow-lg"
                        >
                          <Play className="w-4 h-4 fill-black" />
                          {resumeLabel}
                        </motion.button>
                      );
                    })()}
                    <motion.button
                      whileTap={{ scale: 0.92 }}
                      type="button"
                      onClick={() => toggleMyList(detailMovie)}
                      aria-label={isInMyList(detailMovie) ? 'Remove from My List' : 'Add to My List'}
                      className="w-10 h-10 rounded-lg bg-white/15 hover:bg-white/25 backdrop-blur-md text-white flex items-center justify-center transition cursor-pointer"
                    >
                      {isInMyList(detailMovie) ? (
                        <Check className="w-4 h-4 text-emerald-400" />
                      ) : (
                        <Plus className="w-4 h-4" />
                      )}
                    </motion.button>
                  </div>
                </div>
              </div>

              <div className="p-5 sm:p-6 space-y-5">
                <div className="flex flex-wrap items-center gap-3 text-sm">
                  <span className="text-emerald-400 font-bold">
                    {Math.min(98, Math.max(72, Math.round(Number(detailMovie.imdbRating || 7.7) * 10)))}% Match
                  </span>
                  <span className="text-neutral-300">{detailMovie.year || '2026'}</span>
                  <span className="px-2 py-0.5 rounded border border-white/20 text-xs font-semibold">
                    {detailMovie.imdbRating || '7.7'}
                  </span>
                  {detailMovie.runtime && (
                    <span className="text-neutral-300">{detailMovie.runtime}</span>
                  )}
                </div>

                <p className="text-sm text-neutral-300 leading-relaxed">
                  {detailMovie.description}
                </p>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 py-4 border-y border-white/10 text-xs">
                  <div>
                    <span className="block text-[10px] font-bold tracking-wider text-neutral-500 uppercase mb-1">
                      STATUS
                    </span>
                    <span className="font-semibold text-white">{detailMovie.status || 'Released'}</span>
                  </div>
                  <div>
                    <span className="block text-[10px] font-bold tracking-wider text-neutral-500 uppercase mb-1">
                      LANGUAGE
                    </span>
                    <span className="font-semibold text-white">
                      {detailMovie.audio_languages?.[0]?.includes('Hindi') ? 'HI' : 'EN'}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[10px] font-bold tracking-wider text-neutral-500 uppercase mb-1">
                      BUDGET
                    </span>
                    <span className="font-semibold text-white">{detailMovie.budget || 'Studio'}</span>
                  </div>
                  <div>
                    <span className="block text-[10px] font-bold tracking-wider text-neutral-500 uppercase mb-1">
                      REVENUE
                    </span>
                    <span className="font-semibold text-white">{detailMovie.revenue || 'Box Office'}</span>
                  </div>
                </div>

                {detailMovie.genres?.length > 0 && (
                  <div>
                    <span className="block text-[10px] font-bold tracking-wider text-neutral-500 uppercase mb-1">
                      GENRES
                    </span>
                    <p className="text-sm text-neutral-200">{detailMovie.genres.join(', ')}</p>
                  </div>
                )}

                <div>
                  <span className="block text-[10px] font-bold tracking-wider text-neutral-500 uppercase mb-1">
                    TYPE
                  </span>
                  <p className="text-sm text-neutral-200 capitalize">{detailMovie.type || 'Movie'}</p>
                </div>

                {detailMovie.cast && detailMovie.cast.length > 0 && (
                  <div className="pt-2 border-t border-white/10">
                    <h3 className="text-sm font-bold text-white mb-1.5">Top Billed Cast</h3>
                    <p className="text-xs text-neutral-400 leading-relaxed">
                      {detailMovie.cast.join(', ')}
                    </p>
                  </div>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Scroll to Top FAB */}
      <button
        type="button"
        onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
        aria-label="Scroll to top"
        className="fixed bottom-20 md:bottom-6 right-4 z-30 w-11 h-11 rounded-full bg-[#E50914] hover:bg-[#f6121d] text-white shadow-xl flex items-center justify-center transition cursor-pointer"
      >
        <ArrowUp className="w-5 h-5" />
      </button>

      {/* Bottom Floating Pill Navigation Bar (Mobile & Tablet) */}
      <nav className="md:hidden fixed bottom-3 left-1/2 -translate-x-1/2 z-40 w-[94%] max-w-md rounded-full bg-[#14141a]/95 backdrop-blur-xl border border-white/15 px-2 py-1.5 shadow-2xl grid grid-cols-5">
        {[
          { id: 'home' as NetTab, label: 'Home', icon: Clapperboard },
          { id: 'tv' as NetTab, label: 'TV', icon: Tv },
          { id: 'movies' as NetTab, label: 'Movies', icon: Film },
          { id: 'new' as NetTab, label: 'New', icon: Flame },
          { id: 'mylist' as NetTab, label: 'My List', icon: Bookmark },
        ].map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setActiveTab(item.id);
                setSearchOpen(false);
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className={`relative flex flex-col items-center justify-center py-1.5 rounded-full transition cursor-pointer ${
                active ? 'text-[#E50914]' : 'text-neutral-400 hover:text-white'
              }`}
            >
              {active && (
                <motion.span
                  layoutId="netBottomActive"
                  transition={{ type: 'spring', stiffness: 380, damping: 30 }}
                  className="absolute inset-0 rounded-full bg-[#E50914]/15"
                />
              )}
              <Icon className="w-4 h-4 mb-0.5 relative z-10" />
              <span className="text-[10px] font-semibold relative z-10">{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
};

function ShelfRow({
  title,
  movies,
  onSelect,
}: {
  title: string;
  movies: NetMovie[];
  onSelect: (m: NetMovie) => void;
}) {
  const rowRef = React.useRef<HTMLDivElement>(null);
  if (!movies.length) return null;

  const scrollRow = (dir: number) => {
    rowRef.current?.scrollBy({ left: dir * 480, behavior: 'smooth' });
  };

  return (
    <section className="relative group/shelf">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-1.5 text-xl font-extrabold text-white">
          <h2>{title}</h2>
          <ChevronRight className="w-5 h-5 text-neutral-400" />
        </div>
        <div className="hidden md:flex items-center gap-1.5 opacity-0 group-hover/shelf:opacity-100 transition-opacity">
          <button
            type="button"
            onClick={() => scrollRow(-1)}
            aria-label={`Scroll ${title} left`}
            className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => scrollRow(1)}
            aria-label={`Scroll ${title} right`}
            className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>
      <div ref={rowRef} className="flex gap-3 overflow-x-auto hide-scrollbar pb-2">
        {movies.map((m) => (
          <div key={`${title}-${m.imdb_id || m.id}`} className="w-36 sm:w-40 md:w-44 shrink-0">
            <MovieCard movie={m} onClick={() => onSelect(m)} />
          </div>
        ))}
      </div>
    </section>
  );
}

function MovieCard({ movie, onClick }: { movie: NetMovie; onClick: () => void }) {
  return (
    <motion.button
      type="button"
      whileHover={{ y: -4, scale: 1.02 }}
      transition={{ duration: 0.18 }}
      onClick={onClick}
      className="group w-full text-left bg-[#121217] rounded-xl overflow-hidden border border-white/10 hover:border-white/30 transition cursor-pointer"
    >
      <div className="aspect-[2/3] bg-neutral-900 overflow-hidden">
        {movie.poster && (
          <img
            src={movie.poster}
            alt={movie.name}
            referrerPolicy="no-referrer"
            loading="lazy"
            className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
          />
        )}
      </div>
      <div className="p-2.5">
        <p className="text-xs sm:text-sm font-bold text-white truncate">{movie.name}</p>
        <p className="text-[11px] text-neutral-400 flex items-center gap-1 mt-0.5">
          <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
          <span className="text-amber-400 font-semibold">{movie.imdbRating || '?'}</span>
          <span>{movie.year}</span>
        </p>
      </div>
    </motion.button>
  );
}
