import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  ArrowLeft,
  ArrowUp,
  Bell,
  Bookmark,
  Captions,
  Check,
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Film,
  Info,
  Languages,
  Loader2,
  Play,
  Plus,
  Search,
  Sparkles,
  Star,
  X,
} from 'lucide-react';
import { NetMovie } from '../types';
import { NetPlayerView } from './NetPlayerView';
import { fetchJsonCached } from '../utils/apiCache';
import { requestPlayWithAccessKey } from '../utils/accessKey';
import {
  formatShortTime,
  getContinueWatchingList,
  getEpisodeProgress,
  getLastWatchedForShow,
  removeFromContinueWatching,
  WatchHistoryEntry,
} from '../utils/watchProgress';

interface PrimeAnimeWorldProps {
  onBackToHub: () => void;
  initialAnime?: NetMovie | null;
}

type AnimeTab = 'home' | 'subanime' | 'movies' | 'dubbed' | 'mylist';
type DubFilter = 'hindi' | 'tamil' | 'telugu' | 'anime' | 'cartoon';
type SubAnimeCategory =
  | 'all'
  | 'series'
  | 'movies'
  | 'shounen'
  | 'action'
  | 'fantasy'
  | 'romance'
  | 'adventure'
  | 'comedy'
  | 'drama'
  | 'sci-fi';

export const PrimeAnimeWorld: React.FC<PrimeAnimeWorldProps> = ({
  onBackToHub,
  initialAnime,
}) => {
  const [activeTab, setActiveTab] = useState<AnimeTab>('home');
  const [heroSlides, setHeroSlides] = useState<NetMovie[]>([]);
  const [latestEpisodes, setLatestEpisodes] = useState<NetMovie[]>([]);
  const [newSeries, setNewSeries] = useState<NetMovie[]>([]);
  const [newMovies, setNewMovies] = useState<NetMovie[]>([]);
  const [topSeries, setTopSeries] = useState<NetMovie[]>([]);
  const [topMovies, setTopMovies] = useState<NetMovie[]>([]);
  const [topRated, setTopRated] = useState<NetMovie[]>([]);
  const [hindiDub, setHindiDub] = useState<NetMovie[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string>('');

  const [browseMovies, setBrowseMovies] = useState<NetMovie[]>([]);
  const [dubFilter, setDubFilter] = useState<DubFilter>('hindi');
  const [dubItems, setDubItems] = useState<NetMovie[]>([]);
  const [tabLoading, setTabLoading] = useState<boolean>(false);

  // SubAnime (hindisubanime.co) state
  const [subHeroSlides, setSubHeroSlides] = useState<NetMovie[]>([]);
  const [subRecentSeries, setSubRecentSeries] = useState<NetMovie[]>([]);
  const [subPopularSeries, setSubPopularSeries] = useState<NetMovie[]>([]);
  const [subMovies, setSubMovies] = useState<NetMovie[]>([]);
  const [subTopSeries, setSubTopSeries] = useState<NetMovie[]>([]);
  const [subTopMovies, setSubTopMovies] = useState<NetMovie[]>([]);
  const [subHomeLoading, setSubHomeLoading] = useState<boolean>(false);
  const [subHomeError, setSubHomeError] = useState<string>('');
  const [subHeroIndex, setSubHeroIndex] = useState<number>(0);
  const [subCategory, setSubCategory] = useState<SubAnimeCategory>('all');
  const [subCatItems, setSubCatItems] = useState<NetMovie[]>([]);
  const [subCatPage, setSubCatPage] = useState<number>(1);
  const [subCatHasMore, setSubCatHasMore] = useState<boolean>(false);
  const [subCatLoading, setSubCatLoading] = useState<boolean>(false);

  const [heroIndex, setHeroIndex] = useState<number>(0);
  const [searchOpen, setSearchOpen] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [searchResults, setSearchResults] = useState<NetMovie[]>([]);
  const [searching, setSearching] = useState<boolean>(false);

  const [notifOpen, setNotifOpen] = useState<boolean>(false);
  const [detailMovie, setDetailMovie] = useState<NetMovie | null>(null);
  const [detailLoading, setDetailLoading] = useState<boolean>(false);
  const [detailRelated, setDetailRelated] = useState<NetMovie[]>([]);
  const [selectedSeason, setSelectedSeason] = useState<number>(1);
  const [episodesLoading, setEpisodesLoading] = useState<boolean>(false);
  const [playingMovie, setPlayingMovie] = useState<NetMovie | null>(null);
  const [continueWatching, setContinueWatching] = useState<WatchHistoryEntry[]>(() =>
    getContinueWatchingList('anime')
  );
  const refreshContinueWatching = () => {
    setContinueWatching(getContinueWatchingList('anime'));
  };

  const [myList, setMyList] = useState<NetMovie[]>(() => {
    try {
      const saved = localStorage.getItem('primeanime_mylist');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem('primeanime_mylist', JSON.stringify(myList));
    } catch {
      // ignore
    }
  }, [myList]);

  useEffect(() => {
    let cancelled = false;
    async function loadAnimeHome() {
      setLoading(true);
      setLoadError('');
      try {
        const data = await fetchJsonCached('/api/anime/home');
        if (cancelled) return;
        setHeroSlides(Array.isArray(data?.hero) ? data.hero : []);
        setLatestEpisodes(Array.isArray(data?.latestEpisodes) ? data.latestEpisodes : []);
        setNewSeries(Array.isArray(data?.newSeries) ? data.newSeries : []);
        setNewMovies(Array.isArray(data?.newMovies) ? data.newMovies : []);
        setTopSeries(Array.isArray(data?.topSeries) ? data.topSeries : []);
        setTopMovies(Array.isArray(data?.topMovies) ? data.topMovies : []);
        setTopRated(Array.isArray(data?.topRated) ? data.topRated : []);
        setHindiDub(Array.isArray(data?.hindiDub) ? data.hindiDub : []);
      } catch {
        if (!cancelled) setLoadError('Anime catalog is currently busy. Please retry.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    loadAnimeHome();
    return () => {
      cancelled = true;
    };
  }, []);

  // Load SubAnime (hindisubanime.co) home + lazy load browse tabs
  useEffect(() => {
    let cancelled = false;
    if (activeTab === 'subanime' && subRecentSeries.length === 0) {
      setSubHomeLoading(true);
      setSubHomeError('');
      fetchJsonCached('/api/subanime/home', 10 * 60 * 1000)
        .then((d) => {
          if (cancelled) return;
          setSubHeroSlides(Array.isArray(d?.hero) ? d.hero : []);
          setSubRecentSeries(Array.isArray(d?.recentSeries) ? d.recentSeries : []);
          setSubPopularSeries(Array.isArray(d?.popularSeries) ? d.popularSeries : []);
          setSubMovies(Array.isArray(d?.recentMovies) ? d.recentMovies : []);
          setSubTopSeries(Array.isArray(d?.topSeries) ? d.topSeries : []);
          setSubTopMovies(Array.isArray(d?.topMovies) ? d.topMovies : []);
        })
        .catch(() => {
          if (!cancelled) setSubHomeError('SubAnime catalog is currently busy. Please retry.');
        })
        .finally(() => {
          if (!cancelled) setSubHomeLoading(false);
        });
    } else if (activeTab === 'movies' && browseMovies.length === 0) {
      setTabLoading(true);
      fetchJsonCached('/api/anime/browse?category=movies', 15 * 60 * 1000)
        .then((d) => {
          if (!cancelled) setBrowseMovies(Array.isArray(d?.items) ? d.items : []);
        })
        .catch(() => {})
        .finally(() => {
          if (!cancelled) setTabLoading(false);
        });
    } else if (activeTab === 'dubbed') {
      if (dubFilter === 'hindi' && hindiDub.length > 0 && dubItems.length === 0) {
        setDubItems(hindiDub);
        return;
      }
      setTabLoading(true);
      fetchJsonCached(`/api/anime/browse?category=${encodeURIComponent(dubFilter)}`, 15 * 60 * 1000)
        .then((d) => {
          if (!cancelled) setDubItems(Array.isArray(d?.items) ? d.items : []);
        })
        .catch(() => {})
        .finally(() => {
          if (!cancelled) setTabLoading(false);
        });
    }
    return () => {
      cancelled = true;
    };
  }, [activeTab, dubFilter, subRecentSeries.length, browseMovies.length, hindiDub, dubItems.length]);

  // Load SubAnime category grid when a category filter other than 'all' is selected
  useEffect(() => {
    let cancelled = false;
    if (activeTab !== 'subanime' || subCategory === 'all') return;
    setSubCatLoading(true);
    fetchJsonCached(
      `/api/subanime/browse?category=${encodeURIComponent(subCategory)}&page=${subCatPage}`,
      15 * 60 * 1000
    )
      .then((d) => {
        if (cancelled) return;
        const incoming: NetMovie[] = Array.isArray(d?.items) ? d.items : [];
        setSubCatItems((prev) => (subCatPage === 1 ? incoming : [...prev, ...incoming]));
        setSubCatHasMore(incoming.length >= 12);
      })
      .catch(() => {
        if (!cancelled && subCatPage === 1) setSubCatItems([]);
      })
      .finally(() => {
        if (!cancelled) setSubCatLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, subCategory, subCatPage]);

  useEffect(() => {
    if (heroSlides.length <= 1) return;
    const id = setInterval(() => {
      setHeroIndex((i) => (i + 1) % heroSlides.length);
    }, 6500);
    return () => clearInterval(id);
  }, [heroSlides.length]);

  useEffect(() => {
    if (subHeroSlides.length <= 1) return;
    const id = setInterval(() => {
      setSubHeroIndex((i) => (i + 1) % subHeroSlides.length);
    }, 6500);
    return () => clearInterval(id);
  }, [subHeroSlides.length]);

  useEffect(() => {
    const q = searchQuery.trim();
    if (q.length < 2) {
      setSearchResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const endpoint =
          activeTab === 'subanime'
            ? `/api/subanime/search?q=${encodeURIComponent(q)}`
            : `/api/anime/search?q=${encodeURIComponent(q)}`;
        const data = await fetchJsonCached(endpoint, 5 * 60 * 1000);
        setSearchResults(Array.isArray(data?.items) ? data.items : []);
      } catch {
        setSearchResults([]);
      } finally {
        setSearching(false);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [searchQuery, activeTab]);

  const lastDetailRef = useRef<NetMovie | null>(null);

  useEffect(() => {
    const handlePopState = () => {
      const h = window.location.hash.toLowerCase();
      if (!h.startsWith('#/primeanime/watch')) {
        setPlayingMovie(null);
        refreshContinueWatching();
      }
      if (h.startsWith('#/primeanime/detail')) {
        if (lastDetailRef.current) setDetailMovie(lastDetailRef.current);
      } else if (!h.startsWith('#/primeanime/watch')) {
        setDetailMovie(null);
      }
      if (!h.startsWith('#/primeanime/search')) {
        setSearchOpen(false);
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const closeDetailLayer = () => {
    if (window.location.hash.toLowerCase().startsWith('#/primeanime/detail')) {
      window.history.back();
    } else {
      setDetailMovie(null);
    }
  };

  const closePlayerLayer = () => {
    refreshContinueWatching();
    if (window.location.hash.toLowerCase().startsWith('#/primeanime/watch')) {
      window.history.back();
    } else {
      setPlayingMovie(null);
    }
  };

  const fetchDetailForAnime = useCallback(async (anime: NetMovie) => {
    if (anime.id?.startsWith('subanime:')) {
      const kind = anime.animeKind === 'movie' || anime.type === 'movie' ? 'movie' : 'series';
      const slug = anime.animeSlug || anime.id.split(':').slice(2).join(':');
      if (!slug) return null;
      const qs = new URLSearchParams({
        kind,
        slug,
        title: anime.name || '',
      });
      return fetchJsonCached(`/api/subanime/detail?${qs.toString()}`, 15 * 60 * 1000);
    }

    const kind =
      anime.animeKind ||
      (anime.type === 'movie' ? 'movie' : anime.id?.startsWith('anime:epi:') ? 'epi' : 'series');
    const slug =
      anime.animeSlug ||
      (anime.id?.startsWith('anime:') ? anime.id.split(':').slice(2).join(':') : '');
    if (!slug) return null;
    const qs = new URLSearchParams({
      kind,
      slug,
      title: anime.name || '',
      season: String(anime.initialSeason || 1),
    });
    return fetchJsonCached(`/api/anime/detail?${qs.toString()}`, 15 * 60 * 1000);
  }, []);

  const mergeSeasonVideos = useCallback(
    (
      existing: NetMovie['videos'] | undefined,
      incoming: NonNullable<NetMovie['videos']>
    ): NonNullable<NetMovie['videos']> => {
      const map = new Map<string, NonNullable<NetMovie['videos']>[number]>();
      (existing || []).forEach((v) => {
        const k = `${v.season || 1}:${v.episode || 1}`;
        map.set(k, v);
      });
      incoming.forEach((v) => {
        const k = `${v.season || 1}:${v.episode || 1}`;
        map.set(k, v);
      });
      return Array.from(map.values()).sort((a, b) =>
        a.season !== b.season
          ? Number(a.season || 1) - Number(b.season || 1)
          : Number(a.episode || 1) - Number(b.episode || 1)
      );
    },
    []
  );

  const loadSeasonEpisodes = useCallback(
    async (seriesId: number | undefined, seasonNum: number, tmdbId?: string) => {
      if (!seriesId && !tmdbId) return;
      setEpisodesLoading(true);
      try {
        const qs = new URLSearchParams({ season: String(seasonNum) });
        if (seriesId) qs.set('seriesId', String(seriesId));
        if (tmdbId) qs.set('tmdbId', String(tmdbId));
        const data = await fetchJsonCached(`/api/anime/episodes?${qs.toString()}`, 15 * 60 * 1000);
        const eps = Array.isArray(data?.episodes) ? data.episodes : [];
        if (eps.length > 0) {
          setDetailMovie((prev) =>
            prev ? { ...prev, videos: mergeSeasonVideos(prev.videos, eps) } : prev
          );
          setPlayingMovie((prev) =>
            prev ? { ...prev, videos: mergeSeasonVideos(prev.videos, eps) } : prev
          );
        }
      } catch {
        // ignore
      } finally {
        setEpisodesLoading(false);
      }
    },
    [mergeSeasonVideos]
  );

  const openDetails = async (anime: NetMovie) => {
    const id = anime.imdb_id || anime.id;
    lastDetailRef.current = anime;
    window.history.pushState(
      { world: 'primeanime', layer: 'detail', id },
      '',
      `#/primeanime/detail/${encodeURIComponent(id)}`
    );
    const saved = getLastWatchedForShow(anime);
    const preferredSeason = saved?.season || anime.initialSeason || 1;
    setSelectedSeason(preferredSeason);
    setDetailMovie(anime);
    setDetailRelated(newSeries.filter((m) => m.id !== anime.id).slice(0, 8));
    setDetailLoading(true);
    try {
      const data = await fetchDetailForAnime(anime);
      if (data?.success && data.movie) {
        setDetailMovie((prev) => {
          const merged: NetMovie = {
            ...(prev || anime),
            ...data.movie,
            initialSeason: prev?.initialSeason || data.movie.initialSeason,
            initialEpisode: prev?.initialEpisode || data.movie.initialEpisode,
            poster: data.movie.poster || prev?.poster || anime.poster,
            background: data.movie.background || prev?.background || anime.background,
          };
          lastDetailRef.current = merged;
          return merged;
        });
        const nextSeason =
          saved?.season ||
          (!anime.initialSeason && data.movie.seasonTabs?.length
            ? data.movie.seasonTabs[0].season
            : preferredSeason);
        setSelectedSeason(nextSeason);
        const alreadyHasSeason =
          Array.isArray(data.movie.videos) &&
          data.movie.videos.some((v: { season?: number }) => Number(v.season || 1) === nextSeason);
        if (!alreadyHasSeason && (data.movie.seriesId || data.movie.tmdb_id)) {
          void loadSeasonEpisodes(data.movie.seriesId, nextSeason, data.movie.tmdb_id);
        }
        if (Array.isArray(data.related) && data.related.length > 0) {
          setDetailRelated(data.related);
        }
      }
    } catch {
      // keep base metadata
    } finally {
      setDetailLoading(false);
    }
  };

  const openPlayer = (
    anime: NetMovie,
    overrideSeason?: number,
    overrideEpisode?: number
  ) => {
    requestPlayWithAccessKey(
      async () => {
        const saved = getLastWatchedForShow(anime);
        const startSeason = overrideSeason || saved?.season || anime.initialSeason || 1;
        const startEpisode = overrideEpisode || saved?.episode || anime.initialEpisode || 1;
        const targetMovie: NetMovie = {
          ...anime,
          initialSeason: startSeason,
          initialEpisode: startEpisode,
        };
        const id = targetMovie.imdb_id || targetMovie.id;
        if (!window.location.hash.toLowerCase().startsWith('#/primeanime/detail')) {
          lastDetailRef.current = null;
        }
        window.history.pushState(
          { world: 'primeanime', layer: 'watch', id },
          '',
          `#/primeanime/watch/${encodeURIComponent(id)}`
        );
        setDetailMovie(null);
        setPlayingMovie(targetMovie);
        try {
          const data = await fetchDetailForAnime(targetMovie);
          if (data?.success && data.movie) {
            setPlayingMovie((prev) => {
              if (!prev) return data.movie;
              return {
                ...prev,
                ...data.movie,
                videos: mergeSeasonVideos(prev.videos, data.movie.videos || []),
                initialSeason: startSeason,
                initialEpisode: startEpisode,
                poster: data.movie.poster || prev.poster,
                background: data.movie.background || prev.background,
              };
            });
            if (Array.isArray(data.related) && data.related.length > 0) {
              setDetailRelated(data.related);
            }
          }
        } catch {
          // NetPlayerView also resolves by title directly via /api/net/streams
        }
      },
      { world: 'primeanime', title: anime.name }
    );
  };

  useEffect(() => {
    const onExpired = () => setPlayingMovie(null);
    window.addEventListener('pf:require-access-key', onExpired);
    return () => window.removeEventListener('pf:require-access-key', onExpired);
  }, []);

  const initialHandledRef = useRef<string | null>(null);
  useEffect(() => {
    if (!initialAnime) return;
    const key = initialAnime.imdb_id || initialAnime.id;
    if (initialHandledRef.current === key) return;
    initialHandledRef.current = key;
    openPlayer(initialAnime);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialAnime]);

  const toggleMyList = (anime: NetMovie) => {
    const id = anime.imdb_id || anime.id;
    setMyList((prev) =>
      prev.some((m) => (m.imdb_id || m.id) === id)
        ? prev.filter((m) => (m.imdb_id || m.id) !== id)
        : [anime, ...prev]
    );
  };

  const isInMyList = (anime: NetMovie) =>
    myList.some((m) => (m.imdb_id || m.id) === (anime.imdb_id || anime.id));

  const top10Series = useMemo(() => {
    const base = topSeries.length > 0 ? topSeries : newSeries;
    return base.slice(0, 10);
  }, [topSeries, newSeries]);

  const top10Movies = useMemo(() => {
    const base = topMovies.length > 0 ? topMovies : newMovies;
    return base.slice(0, 10);
  }, [topMovies, newMovies]);

  const detailSeasonTabs = useMemo(() => {
    if (!detailMovie || detailMovie.type === 'movie') return [];
    const bySeason = new Map<number, { season: number; label: string }>();
    if (Array.isArray(detailMovie.seasonTabs)) {
      detailMovie.seasonTabs.forEach((tab) => {
        const s = Number(tab.season || 1);
        if (s > 0) bySeason.set(s, { season: s, label: tab.label || `Season ${s}` });
      });
    }
    if (Array.isArray(detailMovie.videos)) {
      detailMovie.videos.forEach((v) => {
        const s = Number(v.season || 1);
        if (s > 0 && !bySeason.has(s)) {
          bySeason.set(s, { season: s, label: `Season ${s}` });
        }
      });
    }
    if (selectedSeason > 0 && !bySeason.has(selectedSeason)) {
      bySeason.set(selectedSeason, { season: selectedSeason, label: `Season ${selectedSeason}` });
    }
    if (bySeason.size === 0) {
      bySeason.set(1, { season: 1, label: 'Season 1' });
    }
    return Array.from(bySeason.values()).sort((a, b) => a.season - b.season);
  }, [detailMovie, selectedSeason]);

  const detailEpisodesForSeason = useMemo(() => {
    if (!detailMovie || detailMovie.type === 'movie') return [];
    const matched = (detailMovie.videos || [])
      .filter((v) => Number(v.season || 1) === selectedSeason)
      .sort((a, b) => Number(a.episode || 1) - Number(b.episode || 1));
    if (matched.length > 0) return matched;
    if (episodesLoading || detailLoading) return [];
    const fallbackCount = Math.max(12, detailMovie.initialEpisode || 1);
    return Array.from({ length: fallbackCount }, (_, idx) => {
      const epNum = idx + 1;
      return {
        id: `${detailMovie.id}-s${selectedSeason}-e${epNum}`,
        season: selectedSeason,
        episode: epNum,
        name: `Episode ${epNum}`,
        overview: `Stream Season ${selectedSeason} Episode ${epNum} on Server 1–6.`,
        thumbnail: detailMovie.background || detailMovie.poster || '',
      };
    });
  }, [detailMovie, selectedSeason, episodesLoading, detailLoading]);

  if (playingMovie) {
    return (
      <NetPlayerView
        movie={playingMovie}
        brandSuffix={playingMovie.id?.startsWith('subanime:') ? 'SUBANIME' : 'ANIME'}
        related={detailRelated.length > 0 ? detailRelated : newSeries.slice(0, 10)}
        onBack={closePlayerLayer}
        onSelectMovie={(m) => openPlayer(m)}
        onSeasonChange={(nextS) =>
          loadSeasonEpisodes(playingMovie.seriesId, nextS, playingMovie.tmdb_id)
        }
      />
    );
  }

  const activeHero = heroSlides[heroIndex] || newSeries[0] || topSeries[0];
  const activeSubHero =
    subHeroSlides[subHeroIndex] || subRecentSeries[0] || subTopSeries[0];
  const isSubTheme = activeTab === 'subanime';
  const isSubDetail = Boolean(detailMovie?.id?.startsWith('subanime:') || isSubTheme);

  return (
    <div className="min-h-screen bg-[#08080a] text-white pb-28 relative overflow-x-hidden">
      {/* Subtle Ambient Stage Glow (Emerald/Lime Green in SubAnime, Violet/Crimson in PrimeAnime) */}
      <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden opacity-65 transition-all duration-500">
        <div
          className="absolute -top-32 left-1/2 -translate-x-1/2 w-[110vw] max-w-5xl h-[440px]"
          style={{
            background: isSubTheme
              ? 'radial-gradient(ellipse 65% 55% at 50% 10%, rgba(34, 197, 94, 0.24), rgba(16, 185, 129, 0.11) 52%, transparent 78%)'
              : 'radial-gradient(ellipse 65% 55% at 50% 10%, rgba(168, 85, 247, 0.16), rgba(229, 9, 20, 0.08) 52%, transparent 78%)',
          }}
        />
      </div>

      {/* Top Sticky Navbar (Netflix UI Pattern) */}
      <header className="fixed top-0 inset-x-0 z-40 bg-gradient-to-b from-black/95 via-black/75 to-transparent px-4 py-3">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onBackToHub}
              className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white transition cursor-pointer shrink-0"
              title="Back to PRIMEFLIX Hub"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>

            <div className="relative inline-flex flex-col leading-none select-none overflow-hidden px-0.5 py-0.5 shrink-0">
              <span className="font-display-brand text-2xl sm:text-3xl tracking-wider flex items-center">
                <span className="bg-gradient-to-b from-white via-neutral-100 to-neutral-300 bg-clip-text text-transparent">
                  PRIME
                </span>
                {isSubTheme ? (
                  <span className="bg-gradient-to-b from-[#86EFAC] via-[#22C55E] to-[#15803D] bg-clip-text text-transparent drop-shadow-[0_0_14px_rgba(34,197,94,0.65)]">
                    SUBANIME
                  </span>
                ) : (
                  <span className="bg-gradient-to-b from-[#FF3B47] via-[#E50914] to-[#B20710] bg-clip-text text-transparent drop-shadow-[0_0_14px_rgba(229,9,20,0.65)]">
                    ANIME
                  </span>
                )}
              </span>
              <div
                className={`mt-0.5 h-[2px] w-full rounded-full overflow-hidden ${
                  isSubTheme
                    ? 'bg-gradient-to-r from-[#cae962]/85 via-[#22C55E] to-transparent'
                    : 'bg-gradient-to-r from-[#38BDF8]/80 via-[#E50914] to-transparent'
                }`}
              >
                <div
                  className="prime-beam-ltr w-full h-full"
                  style={{
                    background: isSubTheme
                      ? 'linear-gradient(90deg, transparent 20%, rgba(255,255,255,0.9) 48%, rgba(34,197,94,0.95) 56%, transparent 80%)'
                      : 'linear-gradient(90deg, transparent 20%, rgba(255,255,255,0.9) 48%, rgba(229,9,20,0.95) 56%, transparent 80%)',
                  }}
                />
              </div>
            </div>

            {/* Desktop Inline Tabs */}
            <nav className="hidden md:flex items-center gap-5 ml-5 text-sm font-semibold">
              {[
                { id: 'home' as AnimeTab, label: 'Home' },
                { id: 'subanime' as AnimeTab, label: 'SubAnime' },
                { id: 'movies' as AnimeTab, label: 'Anime Movies' },
                { id: 'dubbed' as AnimeTab, label: 'Hindi Dub' },
                { id: 'mylist' as AnimeTab, label: 'My List' },
              ].map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.id);
                    setSearchOpen(false);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className={`transition cursor-pointer whitespace-nowrap shrink-0 ${
                    activeTab === item.id
                      ? item.id === 'subanime'
                        ? 'text-[#4ADE80] font-bold'
                        : 'text-white font-bold'
                      : 'text-neutral-400 hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </nav>
          </div>

          <div className="flex items-center gap-2.5 relative">
            <button
              type="button"
              onClick={() => {
                setSearchOpen((v) => {
                  const next = !v;
                  if (next) {
                    window.history.pushState(
                      { world: 'primeanime', layer: 'search' },
                      '',
                      '#/primeanime/search'
                    );
                  } else if (
                    window.location.hash.toLowerCase().startsWith('#/primeanime/search')
                  ) {
                    window.history.back();
                  }
                  return next;
                });
              }}
              aria-label="Search Anime"
              className="w-10 h-10 rounded-full hover:bg-white/10 flex items-center justify-center transition cursor-pointer"
            >
              <Search className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => setNotifOpen((v) => !v)}
              aria-label="Latest Episodes"
              className="relative w-10 h-10 rounded-full hover:bg-white/10 flex items-center justify-center transition cursor-pointer"
            >
              <Bell className="w-5 h-5" />
              <span className="absolute top-1.5 right-1 w-4 h-4 rounded-full bg-[#E50914] text-[10px] font-bold flex items-center justify-center">
                {Math.min(12, latestEpisodes.length || 10)}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('mylist')}
              className="w-9 h-9 rounded-md bg-gradient-to-br from-[#E50914] to-[#9333EA] font-bold text-sm flex items-center justify-center cursor-pointer"
              title="My Anime List"
            >
              A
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
                    <span className="text-sm font-bold text-white">New Dubbed Episodes</span>
                    <button
                      type="button"
                      onClick={() => setNotifOpen(false)}
                      className="text-neutral-400 hover:text-white cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="space-y-2.5 max-h-72 overflow-y-auto">
                    {latestEpisodes.slice(0, 6).map((m) => (
                      <button
                        key={m.id}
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
                          className="w-12 h-14 rounded object-cover shrink-0 bg-neutral-900"
                        />
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-white truncate">{m.name}</p>
                          <p className="text-[11px] text-neutral-400 truncate">
                            {m.episodeBadge || `S${m.initialSeason || 1} E${m.initialEpisode || 1}`}{' '}
                            · {m.audioBadge || 'Hindi Dub'}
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
                  placeholder={
                    isSubTheme
                      ? 'Search Hindi Sub anime, Solo Leveling, Naruto, Shounen...'
                      : 'Search Hindi dubbed anime, Naruto, Solo Leveling, Demon Slayer...'
                  }
                  className={`w-full pl-11 pr-10 py-3 rounded-xl bg-[#14141b] border border-white/20 text-sm text-white placeholder-neutral-500 focus:outline-none ${
                    isSubTheme ? 'focus:border-[#22C55E]' : 'focus:border-[#E50914]'
                  }`}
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

      {/* Main Content */}
      {searchOpen && searchQuery.trim().length >= 2 ? (
        <main className="max-w-7xl mx-auto px-4 pt-32 relative z-10">
          <h2 className="text-lg font-bold mb-4">
            {searching
              ? isSubTheme
                ? 'Searching HindiSubAnime catalog...'
                : 'Searching AnimeDekho catalog...'
              : `${isSubTheme ? 'SubAnime' : 'Anime'} results for "${searchQuery}" (${searchResults.length})`}
          </h2>
          {searchResults.length === 0 && !searching ? (
            <p className="text-neutral-400 text-sm py-12 text-center">
              No anime matched "{searchQuery}". Try Naruto, Jujutsu Kaisen, One Piece, or Ben 10.
            </p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7 gap-4">
              {searchResults.map((m) => (
                <AnimeCard
                  key={`${m.id}-${m.name}`}
                  anime={m}
                  accent={isSubTheme ? 'green' : 'red'}
                  onClick={() => openDetails(m)}
                />
              ))}
            </div>
          )}
        </main>
      ) : activeTab === 'mylist' ? (
        <main className="max-w-7xl mx-auto px-4 pt-24 relative z-10">
          <h1 className="text-2xl font-extrabold mb-2">My Anime List</h1>
          <p className="text-sm text-neutral-400 mb-6">
            Saved series & movies for instant playback ({myList.length} titles)
          </p>
          {myList.length === 0 ? (
            <div className="rounded-2xl bg-[#101015] border border-white/10 p-12 text-center">
              <Bookmark className="w-10 h-10 text-neutral-600 mx-auto mb-3" />
              <p className="text-neutral-300 font-semibold">Your anime list is empty</p>
              <p className="text-xs text-neutral-500 mt-1">
                Open any anime and click "+ My List" to bookmark it here.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7 gap-4">
              {myList.map((m) => (
                <AnimeCard key={m.id} anime={m} onClick={() => openDetails(m)} />
              ))}
            </div>
          )}
        </main>
      ) : activeTab === 'subanime' ? (
        <>
          {/* Green-Themed SubAnime Hero Spotlight (hindisubanime.co clone) */}
          {activeSubHero && subCategory === 'all' && (
            <section className="relative h-[74vh] min-h-[480px] max-h-[720px] w-full overflow-hidden">
              <AnimatePresence mode="wait">
                <motion.div
                  key={activeSubHero.id}
                  initial={{ opacity: 0, scale: 1.04 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
                  className="absolute inset-0"
                >
                  <img
                    src={activeSubHero.background || activeSubHero.poster}
                    alt={activeSubHero.name}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover object-center"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#08080a] via-[#08080a]/40 to-black/60" />
                  <div className="absolute inset-0 bg-gradient-to-r from-[#051a0d]/85 via-[#08080a]/30 to-transparent" />
                </motion.div>
              </AnimatePresence>

              <div className="absolute inset-x-0 bottom-0 max-w-7xl mx-auto px-4 pb-8 flex flex-col items-center text-center sm:items-start sm:text-left z-10">
                <div className="flex items-center gap-3 text-[11px] font-bold tracking-[0.32em] text-[#86EFAC] uppercase mb-2">
                  <span className="w-6 h-0.5 bg-[#22C55E]" />
                  <span>hindisubanime · subanime</span>
                  <span className="w-6 h-0.5 bg-[#cae962]" />
                </div>

                <motion.h1
                  key={`sub-title-${activeSubHero.id}`}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.35 }}
                  className="font-display-brand text-3xl sm:text-5xl md:text-6xl tracking-wide text-white leading-tight mb-2.5 max-w-2xl"
                >
                  {activeSubHero.name}
                </motion.h1>

                {activeSubHero.description && (
                  <p className="text-xs sm:text-sm text-neutral-200/90 max-w-xl line-clamp-2 mb-4">
                    {activeSubHero.description}
                  </p>
                )}

                <div className="flex items-center gap-3 text-xs sm:text-sm font-semibold mb-5">
                  <span className="text-[#4ADE80] font-bold">
                    {Math.min(
                      99,
                      Math.max(76, Math.round(Number(activeSubHero.imdbRating || 8.5) * 10))
                    )}
                    % Match
                  </span>
                  <span className="text-neutral-300">{activeSubHero.year || '2026'}</span>
                  <span className="text-neutral-400">·</span>
                  <span className="text-white font-semibold">
                    ★ {activeSubHero.imdbRating || '8.5'}
                  </span>
                  <span className="text-neutral-400">·</span>
                  <span className="text-[#cae962] font-bold">Hindi Sub</span>
                </div>

                <div className="flex items-center gap-3 w-full max-w-md">
                  <button
                    type="button"
                    onClick={() => openPlayer(activeSubHero)}
                    className="flex-1 py-3 px-6 rounded-lg bg-[#22C55E] hover:bg-[#16A34A] text-black font-extrabold text-sm flex items-center justify-center gap-2 transition active:scale-95 cursor-pointer shadow-lg shadow-[#22C55E]/25"
                  >
                    <Play className="w-4 h-4 fill-black" />
                    Watch Now
                  </button>
                  <button
                    type="button"
                    onClick={() => openDetails(activeSubHero)}
                    className="flex-1 py-3 px-6 rounded-lg bg-white/15 hover:bg-white/25 backdrop-blur-md border border-[#22C55E]/35 text-white font-bold text-sm flex items-center justify-center gap-2 transition active:scale-95 cursor-pointer"
                  >
                    <Info className="w-4 h-4" />
                    More Info
                  </button>
                </div>

                <div className="flex items-center gap-2 mt-5 self-center sm:self-start">
                  {subHeroSlides.map((s, idx) => (
                    <button
                      key={s.id || idx}
                      type="button"
                      onClick={() => setSubHeroIndex(idx)}
                      aria-label={`SubAnime slide ${idx + 1}`}
                      className={`h-1 rounded-full transition-all cursor-pointer ${
                        idx === subHeroIndex ? 'w-7 bg-[#22C55E]' : 'w-4 bg-white/30'
                      }`}
                    />
                  ))}
                </div>
              </div>
            </section>
          )}

          <main
            className={`max-w-7xl mx-auto px-4 space-y-8 relative z-10 ${
              activeSubHero && subCategory === 'all' ? '-mt-2' : 'pt-24'
            }`}
          >
            {/* SubAnime Green Category / Genre Navigation */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-2">
              <div>
                <h2 className="text-xl sm:text-2xl font-extrabold flex items-center gap-2">
                  <span className="w-2 h-6 rounded-full bg-[#22C55E]" />
                  <span>Hindi SubAnime</span>
                </h2>
                <p className="text-xs text-neutral-400 mt-0.5">
                  Live Hindi-subtitled anime series & movies synced from hindisubanime.co
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 overflow-x-auto hide-scrollbar pb-1">
              {(
                [
                  { id: 'all', label: 'All Home' },
                  { id: 'series', label: 'All Series' },
                  { id: 'movies', label: 'Movies' },
                  { id: 'shounen', label: 'Shounen' },
                  { id: 'action', label: 'Action' },
                  { id: 'fantasy', label: 'Fantasy' },
                  { id: 'romance', label: 'Romance' },
                  { id: 'adventure', label: 'Adventure' },
                  { id: 'comedy', label: 'Comedy' },
                  { id: 'drama', label: 'Drama' },
                  { id: 'sci-fi', label: 'Sci-Fi' },
                ] as Array<{ id: SubAnimeCategory; label: string }>
              ).map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => {
                    setSubCategory(cat.id);
                    setSubCatPage(1);
                    if (cat.id !== subCategory) setSubCatItems([]);
                  }}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap shrink-0 ${
                    subCategory === cat.id
                      ? 'bg-[#22C55E] text-black shadow-lg shadow-[#22C55E]/25'
                      : 'bg-white/10 hover:bg-[#22C55E]/20 text-neutral-300 hover:text-white border border-white/5'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>

            {subCategory !== 'all' ? (
              subCatLoading && subCatItems.length === 0 ? (
                <div className="py-16 flex items-center justify-center gap-2 text-sm text-neutral-400">
                  <Loader2 className="w-5 h-5 animate-spin text-[#22C55E]" />
                  Loading SubAnime {subCategory} catalog...
                </div>
              ) : (
                <div className="space-y-6">
                  <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7 gap-4">
                    {subCatItems.map((m) => (
                      <AnimeCard
                        key={`${subCategory}-${m.id}`}
                        anime={m}
                        accent="green"
                        onClick={() => openDetails(m)}
                      />
                    ))}
                  </div>
                  {subCatHasMore && (
                    <div className="flex justify-center pt-2">
                      <button
                        type="button"
                        disabled={subCatLoading}
                        onClick={() => setSubCatPage((p) => p + 1)}
                        className="px-6 py-2.5 rounded-xl bg-[#22C55E]/15 hover:bg-[#22C55E]/25 border border-[#22C55E]/40 text-[#4ADE80] font-bold text-xs flex items-center gap-2 transition cursor-pointer disabled:opacity-50"
                      >
                        {subCatLoading ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : null}
                        Load More SubAnime
                      </button>
                    </div>
                  )}
                </div>
              )
            ) : subHomeLoading && subRecentSeries.length === 0 ? (
              <div className="py-16 flex flex-col items-center gap-3 text-neutral-400 text-sm">
                <Loader2 className="w-6 h-6 animate-spin text-[#22C55E]" />
                <span>Loading live Hindi SubAnime catalog...</span>
              </div>
            ) : subHomeError && subRecentSeries.length === 0 ? (
              <div className="py-16 text-center text-neutral-400 text-sm">{subHomeError}</div>
            ) : (
              <>
                {/* Top 10 SubAnime Series Today */}
                {subTopSeries.length > 0 && (
                  <section>
                    <button
                      type="button"
                      onClick={() => {
                        setSubCategory('series');
                        setSubCatPage(1);
                      }}
                      className="flex items-center gap-1.5 text-xl font-extrabold text-white mb-4 cursor-pointer"
                    >
                      <span>Top 10 SubAnime Series Today</span>
                      <ChevronRight className="w-5 h-5 text-[#4ADE80]" />
                    </button>
                    <div className="flex gap-4 overflow-x-auto hide-scrollbar pb-2">
                      {subTopSeries.slice(0, 10).map((m, idx) => (
                        <motion.button
                          key={`sub-top-${m.id}`}
                          type="button"
                          whileHover={{ y: -4 }}
                          transition={{ duration: 0.18 }}
                          onClick={() => openDetails(m)}
                          className="group relative flex items-end shrink-0 cursor-pointer pl-7"
                        >
                          <span
                            className="rank-number-outline text-[125px] absolute left-0 bottom-0 z-0 pointer-events-none"
                            style={{ WebkitTextStrokeColor: 'rgba(74, 222, 128, 0.45)' }}
                          >
                            {idx + 1}
                          </span>
                          <div className="relative z-10 w-36 sm:w-40 aspect-[2/3] rounded-xl overflow-hidden border border-[#22C55E]/25 group-hover:border-[#4ADE80] transition bg-neutral-900 shadow-xl">
                            <img
                              src={m.poster}
                              alt={m.name}
                              referrerPolicy="no-referrer"
                              loading="lazy"
                              className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
                            />
                            {m.episodeBadge && (
                              <span className="absolute top-2 right-2 px-1.5 py-0.5 rounded bg-[#22C55E] text-black text-[10px] font-extrabold">
                                {m.episodeBadge}
                              </span>
                            )}
                          </div>
                        </motion.button>
                      ))}
                    </div>
                  </section>
                )}

                <AnimeShelfRow
                  title="Recent Hindi Sub Series"
                  items={subRecentSeries.slice(0, 18)}
                  accent="green"
                  onSelect={openDetails}
                  onSeeAll={() => {
                    setSubCategory('series');
                    setSubCatPage(1);
                  }}
                />

                <AnimeShelfRow
                  title="Popular SubAnime Series"
                  items={subPopularSeries.slice(0, 18)}
                  accent="green"
                  onSelect={openDetails}
                  onSeeAll={() => {
                    setSubCategory('shounen');
                    setSubCatPage(1);
                  }}
                />

                <AnimeShelfRow
                  title="Hindi Sub Anime Movies"
                  items={subMovies.slice(0, 18)}
                  accent="green"
                  onSelect={openDetails}
                  onSeeAll={() => {
                    setSubCategory('movies');
                    setSubCatPage(1);
                  }}
                />

                {subTopMovies.length > 0 && (
                  <AnimeShelfRow
                    title="Top 10 SubAnime Movies Today"
                    items={subTopMovies.slice(0, 10)}
                    accent="green"
                    onSelect={openDetails}
                    onSeeAll={() => {
                      setSubCategory('movies');
                      setSubCatPage(1);
                    }}
                  />
                )}
              </>
            )}
          </main>
        </>
      ) : activeTab === 'movies' ? (
        <main className="max-w-7xl mx-auto px-4 pt-24 relative z-10">
          <div className="mb-5">
            <h1 className="text-2xl font-extrabold">Anime Movies</h1>
            <p className="text-xs sm:text-sm text-neutral-400 mt-0.5">
              Theatrical anime films in Hindi, English & Japanese audio
            </p>
          </div>
          {tabLoading && browseMovies.length === 0 ? (
            <div className="py-16 flex items-center justify-center gap-2 text-sm text-neutral-400">
              <Loader2 className="w-5 h-5 animate-spin text-[#E50914]" />
              Loading anime movies...
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7 gap-4">
              {(browseMovies.length > 0 ? browseMovies : newMovies).map((m) => (
                <AnimeCard key={m.id} anime={m} onClick={() => openDetails(m)} />
              ))}
            </div>
          )}
        </main>
      ) : activeTab === 'dubbed' ? (
        <main className="max-w-7xl mx-auto px-4 pt-24 relative z-10">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
            <div>
              <h1 className="text-2xl font-extrabold">Dubbed & Regional Anime</h1>
              <p className="text-xs sm:text-sm text-neutral-400 mt-0.5">
                Switch audio catalog by language or animation category
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {[
                { id: 'hindi' as DubFilter, label: 'Hindi Dub' },
                { id: 'tamil' as DubFilter, label: 'Tamil Dub' },
                { id: 'telugu' as DubFilter, label: 'Telugu Dub' },
                { id: 'anime' as DubFilter, label: 'All Anime' },
                { id: 'cartoon' as DubFilter, label: 'Cartoon' },
              ].map((btn) => (
                <button
                  key={btn.id}
                  type="button"
                  onClick={() => {
                    setDubFilter(btn.id);
                    setDubItems([]);
                  }}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                    dubFilter === btn.id
                      ? 'bg-[#E50914] text-white shadow-lg shadow-[#E50914]/30'
                      : 'bg-white/10 hover:bg-white/20 text-neutral-300'
                  }`}
                >
                  {btn.label}
                </button>
              ))}
            </div>
          </div>

          {tabLoading ? (
            <div className="py-16 flex items-center justify-center gap-2 text-sm text-neutral-400">
              <Loader2 className="w-5 h-5 animate-spin text-[#E50914]" />
              Loading catalog...
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7 gap-4">
              {(dubItems.length > 0 ? dubItems : hindiDub).map((m) => (
                <AnimeCard key={m.id} anime={m} onClick={() => openDetails(m)} />
              ))}
            </div>
          )}
        </main>
      ) : (
        <>
          {/* Netflix-style Hero Banner */}
          {activeHero && (
            <section className="relative h-[78vh] min-h-[520px] max-h-[760px] w-full overflow-hidden">
              <AnimatePresence mode="wait">
                <motion.div
                  key={activeHero.id}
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
                  <div className="absolute inset-0 bg-gradient-to-r from-[#08080a]/85 via-transparent to-transparent" />
                </motion.div>
              </AnimatePresence>

              <div className="absolute inset-x-0 bottom-0 max-w-7xl mx-auto px-4 pb-8 flex flex-col items-center text-center sm:items-start sm:text-left z-10">
                <div className="flex items-center gap-3 text-[11px] font-bold tracking-[0.35em] text-neutral-300 uppercase mb-2">
                  <span className="w-6 h-0.5 bg-[#E50914]" />
                  <span>primeanime</span>
                  <span className="w-6 h-0.5 bg-[#38BDF8]" />
                </div>

                <motion.h1
                  key={`title-${activeHero.id}`}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.35 }}
                  className="font-display-brand text-3xl sm:text-5xl md:text-6xl tracking-wide text-white leading-tight mb-2.5 max-w-2xl"
                >
                  {activeHero.name}
                </motion.h1>

                {activeHero.description && (
                  <p className="text-xs sm:text-sm text-neutral-300/90 max-w-xl line-clamp-2 mb-4">
                    {activeHero.description}
                  </p>
                )}

                <div className="flex items-center gap-3 text-xs sm:text-sm font-semibold mb-5">
                  <span className="text-emerald-400 font-bold">
                    {Math.min(
                      99,
                      Math.max(76, Math.round(Number(activeHero.imdbRating || 8.5) * 10))
                    )}
                    % Match
                  </span>
                  <span className="text-neutral-300">{activeHero.year || '2026'}</span>
                  <span className="text-neutral-400">·</span>
                  <span className="text-white font-semibold">
                    ★ {activeHero.imdbRating || '8.6'}
                  </span>
                  <span className="text-neutral-400">·</span>
                  <span className="text-cyan-300 font-semibold">
                    {activeHero.audioBadge || 'Hindi Dub'}
                  </span>
                </div>

                <div className="flex items-center gap-3 w-full max-w-md">
                  <button
                    type="button"
                    onClick={() => openPlayer(activeHero)}
                    className="flex-1 py-3 px-6 rounded-lg bg-white hover:bg-neutral-200 text-black font-bold text-sm flex items-center justify-center gap-2 transition active:scale-95 cursor-pointer"
                  >
                    <Play className="w-4 h-4 fill-black" />
                    Watch Now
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
                      key={s.id || idx}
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

          {/* Horizontal Netflix-Style Shelves */}
          <main className="max-w-7xl mx-auto px-4 space-y-8 -mt-2 relative z-10">
            {loading && newSeries.length === 0 ? (
              <div className="py-16 flex flex-col items-center gap-3 text-neutral-400 text-sm">
                <Loader2 className="w-6 h-6 animate-spin text-[#E50914]" />
                <span>Loading live PrimeAnime catalog...</span>
              </div>
            ) : loadError && newSeries.length === 0 ? (
              <div className="py-16 text-center text-neutral-400 text-sm">{loadError}</div>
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
                            ? Math.min(
                                100,
                                Math.max(4, Math.round((entry.currentTime / entry.duration) * 100))
                              )
                            : 12;
                        const isSeriesItem = entry.movie.type !== 'movie';
                        return (
                          <div
                            key={entry.key}
                            className="relative group w-48 sm:w-56 shrink-0 bg-[#121217] rounded-xl overflow-hidden border border-white/10 hover:border-white/35 transition"
                          >
                            <button
                              type="button"
                              onClick={() => openPlayer(entry.movie, entry.season, entry.episode)}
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

                <EpisodeShelfRow
                  title="Latest Dubbed Episodes"
                  items={latestEpisodes.slice(0, 18)}
                  onSelect={openDetails}
                />

                {/* Top 10 Ranked Anime Series */}
                {top10Series.length > 0 && (
                  <section>
                    <button
                      type="button"
                      onClick={() => setActiveTab('subanime')}
                      className="flex items-center gap-1.5 text-xl font-extrabold text-white mb-4 cursor-pointer"
                    >
                      <span>Top 10 Anime Series</span>
                      <ChevronRight className="w-5 h-5 text-neutral-400" />
                    </button>
                    <div className="flex gap-4 overflow-x-auto hide-scrollbar pb-2">
                      {top10Series.map((m, idx) => (
                        <motion.button
                          key={m.id}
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
                )}

                <AnimeShelfRow
                  title="Hindi Dubbed Anime"
                  items={hindiDub.slice(0, 18)}
                  onSelect={openDetails}
                  onSeeAll={() => setActiveTab('dubbed')}
                />

                <AnimeShelfRow
                  title="New Anime Series"
                  items={newSeries.slice(0, 18)}
                  onSelect={openDetails}
                  onSeeAll={() => setActiveTab('subanime')}
                />

                <AnimeShelfRow
                  title="Anime Movies"
                  items={newMovies.slice(0, 18)}
                  onSelect={openDetails}
                  onSeeAll={() => setActiveTab('movies')}
                />

                {top10Movies.length > 0 && (
                  <AnimeShelfRow
                    title="Top Movies Today"
                    items={top10Movies}
                    onSelect={openDetails}
                    onSeeAll={() => setActiveTab('movies')}
                  />
                )}

                <AnimeShelfRow
                  title="Top Rated Anime"
                  items={topRated.slice(0, 18)}
                  onSelect={openDetails}
                />
              </>
            )}
          </main>
        </>
      )}

      {/* Detail Modal with Season & Episode Selector */}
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
              <div className="relative h-64 sm:h-76 bg-neutral-900">
                <img
                  src={detailMovie.background || detailMovie.poster}
                  alt={detailMovie.name}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#111116] via-[#111116]/35 to-transparent" />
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
                      const playSeason = savedProg?.season || detailMovie.initialSeason || selectedSeason;
                      const playEpisode = savedProg?.episode || detailMovie.initialEpisode || 1;
                      const isAnimeSeries = detailMovie.type !== 'movie';
                      const label = savedProg
                        ? isAnimeSeries
                          ? `Resume S${playSeason} E${playEpisode}${
                              savedProg.currentTime >= 4
                                ? ` · ${formatShortTime(savedProg.currentTime)}`
                                : ''
                            }`
                          : savedProg.currentTime >= 4
                          ? `Resume · ${formatShortTime(savedProg.currentTime)}`
                          : 'Play'
                        : detailMovie.initialEpisode
                        ? `Play S${detailMovie.initialSeason || 1} E${detailMovie.initialEpisode}`
                        : 'Play';
                      return (
                        <motion.button
                          whileTap={{ scale: 0.96 }}
                          type="button"
                          onClick={() => openPlayer(detailMovie, playSeason, playEpisode)}
                          className="px-7 py-2.5 rounded-lg bg-white hover:bg-neutral-200 text-black font-bold text-sm inline-flex items-center gap-2 transition cursor-pointer shadow-lg"
                        >
                          <Play className="w-4 h-4 fill-black" />
                          {label}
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
                <div className="flex flex-wrap items-center gap-2.5 text-sm">
                  <span className="text-emerald-400 font-bold">
                    {Math.min(
                      99,
                      Math.max(76, Math.round(Number(detailMovie.imdbRating || 8.4) * 10))
                    )}
                    % Match
                  </span>
                  <span className="text-neutral-500">·</span>
                  <span className="text-neutral-300">{detailMovie.year || '2026'}</span>
                  <span className="text-neutral-500">·</span>
                  <span className="text-amber-300 font-semibold">
                    ★ {detailMovie.imdbRating || '8.4'}
                  </span>
                  {detailMovie.runtime && (
                    <>
                      <span className="text-neutral-500">·</span>
                      <span className="text-neutral-300">{detailMovie.runtime}</span>
                    </>
                  )}
                </div>

                {detailLoading && (
                  <div className="flex items-center gap-2 text-xs text-neutral-400">
                    <Loader2
                      className={`w-3.5 h-3.5 animate-spin ${
                        isSubDetail ? 'text-[#22C55E]' : 'text-[#E50914]'
                      }`}
                    />
                    Syncing episodes & HD stream ID...
                  </div>
                )}

                <p className="text-sm text-neutral-300 leading-relaxed">
                  {detailMovie.description}
                </p>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 py-3.5 border-y border-white/10 text-xs">
                  <div>
                    <span className="block text-[10px] font-bold tracking-wider text-neutral-500 uppercase mb-1">
                      AUDIO TRACKS
                    </span>
                    <span className="font-semibold text-white">
                      {detailMovie.audio_languages?.join(', ') || 'Hindi Dub, Japanese'}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[10px] font-bold tracking-wider text-neutral-500 uppercase mb-1">
                      GENRES
                    </span>
                    <span className="font-semibold text-white">
                      {detailMovie.genres?.join(', ') || 'Anime, Action'}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[10px] font-bold tracking-wider text-neutral-500 uppercase mb-1">
                      FORMAT
                    </span>
                    <span className="font-semibold text-white capitalize">
                      {detailMovie.type === 'movie' ? 'Anime Movie' : 'Anime Series'}
                    </span>
                  </div>
                </div>

                {/* Seasons & Episodes Picker for Anime Series */}
                {detailMovie.type !== 'movie' && (
                  <div className="space-y-3 rounded-xl bg-white/[0.03] border border-white/10 p-3 sm:p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2.5">
                      <div>
                        <h3 className="text-sm sm:text-base font-bold text-white">
                          Seasons &amp; Episodes
                        </h3>
                        <p className="text-[11px] text-neutral-400">
                          Season {selectedSeason} &middot; {detailEpisodesForSeason.length || 12} Episodes
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {detailSeasonTabs.map((tab) => (
                          <button
                            key={tab.season}
                            type="button"
                            onClick={() => {
                              setSelectedSeason(tab.season);
                              loadSeasonEpisodes(
                                detailMovie.seriesId,
                                tab.season,
                                detailMovie.tmdb_id
                              );
                            }}
                            className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                              selectedSeason === tab.season
                                ? isSubDetail
                                  ? 'bg-[#22C55E] text-black shadow-md shadow-green-500/25'
                                  : 'bg-[#E50914] text-white shadow-md shadow-red-600/25'
                                : 'bg-white/10 hover:bg-white/20 text-neutral-200'
                            }`}
                          >
                            {tab.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {episodesLoading || (detailLoading && detailEpisodesForSeason.length === 0) ? (
                      <div className="py-6 flex items-center justify-center gap-2 text-xs text-neutral-400">
                        <Loader2
                          className={`w-4 h-4 animate-spin ${
                            isSubDetail ? 'text-[#22C55E]' : 'text-[#E50914]'
                          }`}
                        />
                        Loading Season {selectedSeason} episodes...
                      </div>
                    ) : (
                      <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                        {detailEpisodesForSeason.map((ep) => {
                          const epNum = ep.episode || 1;
                          const sNum = ep.season || selectedSeason;
                          const epProg = getEpisodeProgress(detailMovie, sNum, epNum);
                          const epPct =
                            epProg && epProg.duration > 0
                              ? Math.min(
                                  100,
                                  Math.max(4, Math.round((epProg.currentTime / epProg.duration) * 100))
                                )
                              : epProg && epProg.currentTime >= 4
                              ? 20
                              : 0;
                          return (
                            <button
                              key={ep.id}
                              type="button"
                              onClick={() => openPlayer(detailMovie, sNum, epNum)}
                              className="w-full min-h-[56px] flex items-center gap-3 p-2.5 rounded-xl bg-white/[0.04] hover:bg-white/10 border border-white/10 hover:border-white/25 text-left transition cursor-pointer group"
                            >
                              <div className="relative w-24 aspect-video rounded-lg overflow-hidden bg-neutral-900 shrink-0">
                                {ep.thumbnail ? (
                                  <img
                                    src={ep.thumbnail}
                                    alt={ep.name || `Episode ${epNum}`}
                                    referrerPolicy="no-referrer"
                                    className="w-full h-full object-cover"
                                  />
                                ) : (
                                  <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-[#1b1024] to-[#0c0c12]">
                                    <Play className="w-4 h-4 text-white/70" />
                                  </div>
                                )}
                                <div className="absolute inset-0 bg-black/35 opacity-0 group-hover:opacity-100 flex items-center justify-center transition">
                                  <Play className="w-5 h-5 fill-white text-white" />
                                </div>
                                {epPct > 0 && (
                                  <div className="absolute bottom-0 inset-x-0 h-1 bg-white/20">
                                    <div
                                      className="h-full bg-[#E50914]"
                                      style={{ width: `${epPct}%` }}
                                    />
                                  </div>
                                )}
                              </div>
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center justify-between gap-2">
                                  <p className="text-xs font-bold text-white truncate">
                                    S{sNum} E{epNum}: {ep.name || `Episode ${epNum}`}
                                  </p>
                                  {epProg && epProg.currentTime >= 4 && (
                                    <span className="text-[10px] font-semibold text-neutral-400 shrink-0">
                                      {formatShortTime(epProg.currentTime)}
                                    </span>
                                  )}
                                </div>
                                {ep.overview && (
                                  <p className="text-[11px] text-neutral-400 line-clamp-2 mt-0.5">
                                    {ep.overview}
                                  </p>
                                )}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {/* Related Anime inside Modal */}
                {detailRelated.length > 0 && (
                  <div className="pt-2 border-t border-white/10">
                    <h3 className="text-sm font-bold text-white mb-2.5">More Like This</h3>
                    <div className="flex gap-2.5 overflow-x-auto hide-scrollbar pb-1">
                      {detailRelated.slice(0, 8).map((r) => (
                        <button
                          key={r.id}
                          type="button"
                          onClick={() => openDetails(r)}
                          className="w-24 shrink-0 text-left cursor-pointer group"
                        >
                          <div className="aspect-[2/3] rounded-lg overflow-hidden bg-neutral-900 border border-white/10 group-hover:border-white/35">
                            <img
                              src={r.poster}
                              alt={r.name}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          </div>
                          <p className="text-[11px] text-neutral-300 font-semibold truncate mt-1">
                            {r.name}
                          </p>
                        </button>
                      ))}
                    </div>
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
        className={`fixed bottom-20 md:bottom-6 right-4 z-30 w-11 h-11 rounded-full shadow-xl flex items-center justify-center transition cursor-pointer ${
          isSubTheme
            ? 'bg-[#22C55E] hover:bg-[#16A34A] text-black'
            : 'bg-[#E50914] hover:bg-[#f6121d] text-white'
        }`}
      >
        <ArrowUp className="w-5 h-5" />
      </button>

      {/* Mobile Bottom Navigation */}
      <nav className="md:hidden fixed bottom-3 left-1/2 -translate-x-1/2 z-40 w-[94%] max-w-md rounded-full bg-[#14141a]/95 backdrop-blur-xl border border-white/15 px-2 py-1.5 shadow-2xl grid grid-cols-5">
        {[
          { id: 'home' as AnimeTab, label: 'Home', icon: Clapperboard },
          { id: 'subanime' as AnimeTab, label: 'SubAnime', icon: Captions },
          { id: 'movies' as AnimeTab, label: 'Movies', icon: Film },
          { id: 'dubbed' as AnimeTab, label: 'Hindi Dub', icon: Languages },
          { id: 'mylist' as AnimeTab, label: 'My List', icon: Bookmark },
        ].map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          const isGreenTab = item.id === 'subanime';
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
                active
                  ? isGreenTab
                    ? 'text-[#4ADE80]'
                    : 'text-[#E50914]'
                  : 'text-neutral-400 hover:text-white'
              }`}
            >
              {active && (
                <motion.span
                  layoutId="primeAnimeBottomActive"
                  transition={{ type: 'spring', stiffness: 380, damping: 30 }}
                  className={`absolute inset-0 rounded-full ${
                    isGreenTab ? 'bg-[#22C55E]/20' : 'bg-[#E50914]/15'
                  }`}
                />
              )}
              <Icon className="w-4 h-4 mb-0.5 relative z-10" />
              <span className="text-[10px] font-semibold relative z-10 whitespace-nowrap">
                {item.label}
              </span>
            </button>
          );
        })}
      </nav>
    </div>
  );
};

function EpisodeShelfRow({
  title,
  items,
  onSelect,
}: {
  title: string;
  items: NetMovie[];
  onSelect: (m: NetMovie) => void;
}) {
  const rowRef = useRef<HTMLDivElement>(null);
  if (!items.length) return null;

  const scrollRow = (dir: number) => {
    rowRef.current?.scrollBy({ left: dir * 480, behavior: 'smooth' });
  };

  return (
    <section className="relative group/shelf">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-1.5 text-xl font-extrabold text-white">
          <Sparkles className="w-5 h-5 text-[#E50914]" />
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
        {items.map((m) => (
          <motion.button
            key={`${title}-${m.id}`}
            type="button"
            whileHover={{ y: -4, scale: 1.02 }}
            transition={{ duration: 0.18 }}
            onClick={() => onSelect(m)}
            className="group w-56 sm:w-64 shrink-0 text-left bg-[#121217] rounded-xl overflow-hidden border border-white/10 hover:border-white/30 transition cursor-pointer"
          >
            <div className="relative aspect-video bg-gradient-to-br from-[#191426] to-[#0b0b0f] overflow-hidden">
              {m.poster && (
                <img
                  src={m.poster}
                  alt={m.name}
                  referrerPolicy="no-referrer"
                  loading="lazy"
                  className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
                />
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-transparent to-transparent" />
              <div className="absolute bottom-2 left-2.5 right-2.5 flex items-center justify-between text-[11px] font-bold">
                <span className="text-white">
                  {m.episodeBadge || `S${m.initialSeason || 1} E${m.initialEpisode || 1}`}
                </span>
                <span className="text-cyan-300">{m.audioBadge || 'Hindi Dub'}</span>
              </div>
            </div>
            <div className="p-2.5">
              <p className="text-xs sm:text-sm font-bold text-white truncate">{m.name}</p>
            </div>
          </motion.button>
        ))}
      </div>
    </section>
  );
}

function AnimeShelfRow({
  title,
  items,
  onSelect,
  onSeeAll,
  accent = 'red',
}: {
  title: string;
  items: NetMovie[];
  onSelect: (m: NetMovie) => void;
  onSeeAll?: () => void;
  accent?: 'red' | 'green';
}) {
  const rowRef = useRef<HTMLDivElement>(null);
  if (!items.length) return null;

  const scrollRow = (dir: number) => {
    rowRef.current?.scrollBy({ left: dir * 480, behavior: 'smooth' });
  };

  return (
    <section className="relative group/shelf">
      <div className="flex items-center justify-between mb-3">
        <button
          type="button"
          onClick={onSeeAll}
          className="flex items-center gap-1.5 text-xl font-extrabold text-white cursor-pointer"
        >
          <span>{title}</span>
          <ChevronRight
            className={`w-5 h-5 ${accent === 'green' ? 'text-[#4ADE80]' : 'text-neutral-400'}`}
          />
        </button>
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
        {items.map((m) => (
          <div key={`${title}-${m.id}`} className="w-36 sm:w-40 md:w-44 shrink-0">
            <AnimeCard anime={m} accent={accent} onClick={() => onSelect(m)} />
          </div>
        ))}
      </div>
    </section>
  );
}

function AnimeCard({
  anime,
  onClick,
  accent = 'red',
}: {
  anime: NetMovie;
  onClick: () => void;
  accent?: 'red' | 'green';
}) {
  return (
    <motion.button
      type="button"
      whileHover={{ y: -4, scale: 1.02 }}
      transition={{ duration: 0.18 }}
      onClick={onClick}
      className={`group w-full text-left bg-[#121217] rounded-xl overflow-hidden border transition cursor-pointer ${
        accent === 'green'
          ? 'border-[#22C55E]/20 hover:border-[#4ADE80]/60'
          : 'border-white/10 hover:border-white/30'
      }`}
    >
      <div className="relative aspect-[2/3] bg-gradient-to-br from-[#191426] to-[#0b0b0f] overflow-hidden">
        {anime.poster && (
          <img
            src={anime.poster}
            alt={anime.name}
            referrerPolicy="no-referrer"
            loading="lazy"
            className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
          />
        )}
        {accent === 'green' && anime.episodeBadge && (
          <span className="absolute top-2 right-2 px-1.5 py-0.5 rounded bg-[#22C55E] text-black text-[10px] font-extrabold shadow">
            {anime.episodeBadge}
          </span>
        )}
      </div>
      <div className="p-2.5">
        <p className="text-xs sm:text-sm font-bold text-white truncate">{anime.name}</p>
        <p className="text-[11px] text-neutral-400 flex items-center gap-1 mt-0.5 truncate">
          <Star
            className={`w-3 h-3 shrink-0 ${
              accent === 'green'
                ? 'fill-[#4ADE80] text-[#4ADE80]'
                : 'fill-amber-400 text-amber-400'
            }`}
          />
          <span
            className={`font-semibold ${
              accent === 'green' ? 'text-[#4ADE80]' : 'text-amber-400'
            }`}
          >
            {anime.imdbRating || '8.3'}
          </span>
          <span>·</span>
          <span className="truncate">{anime.audioBadge || anime.year || 'Hindi Dub'}</span>
        </p>
      </div>
    </motion.button>
  );
}
