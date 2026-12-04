import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  ArrowLeft,
  Info,
  Maximize2,
  Minimize2,
  Play,
  RefreshCw,
  Search,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { SonyCategory, SonyEpisode, SonyShow } from '../types';
import { fetchJsonCached, getMediaTicket } from '../utils/apiCache';
import { getAccessKeyToken, getUidToken, requestPlayWithAccessKey } from '../utils/accessKey';
import {
  enterFullscreenLandscape,
  exitFullscreenLandscape,
  lockLandscapeIfFullscreen,
} from '../utils/fullscreenRotate';

interface SonyWorldProps {
  onBackToHub: () => void;
}

type MasterSection = 'free' | 'premium' | 'all';

const HERO_SLIDES = [
  {
    id: '1700000004',
    title: 'Bhakharwadi',
    genre: 'COMEDY',
    seasons: '4 SEASONS',
    isFree: true,
    desc: 'The story of Bhakharwadi revolves around two families that hail from different cultures living in the same city, Pune as neighbors.',
    masthead:
      'https://origin-staticv2.sonyliv.com/videoasset_images/bhakharwadi_9nov_web_detail_coverbg.jpg',
    fallbackPoster:
      'https://origin-staticv2.sonyliv.com/videoasset_images/blitz_assets/1700000004/portraitThumb/1768497104706_1767177837466102_Bhakarwadi_30dec_1400x2100_portrait_thumb.jpg',
  },
  {
    id: '1700000180',
    title: 'Mere Dad Ki Dulhan',
    genre: 'DRAMA',
    seasons: '2 SEASONS',
    isFree: true,
    desc: 'Set in Ghaziabad, Mere Dad Ki Dulhan is a slice of life story that every Father and Daughter duo would relate to.',
    masthead:
      'https://origin-staticv2.sonyliv.com/videoasset_images/mere_dad_ki_dulhan_9nov_web_detail_coverbg.jpg',
    fallbackPoster:
      'https://origin-staticv2.sonyliv.com/videoasset_images/blitz_assets/1700000180/portraitThumb/1768497106557_1767183513328102_Mere_Dad_Ki_Dulhan_30dec_1400x2100_portrait_thumb.jpg',
  },
  {
    id: '1700000001',
    title: 'Aladdin Naam Toh Suna Hoga',
    genre: 'FANTASY',
    seasons: '6 SEASONS',
    isFree: true,
    desc: 'Aladdin is an absolute family entertainer show.',
    masthead:
      'https://origin-staticv2.sonyliv.com/videoasset_images/aladdin_naam_toh_suna_hoga_9nov_web_detail_coverbg.jpg',
    fallbackPoster:
      'https://origin-staticv2.sonyliv.com/videoasset_images/blitz_assets/1700000001/portraitThumb/1768497103715_1767100753821168_Aladdin_30dec_1400x2100_portrait_thumb.jpg',
  },
  {
    id: '1700000084',
    title: 'Taarak Mehta Ka Ooltah Chashmah',
    genre: 'COMEDY',
    seasons: '49 SEASONS',
    isFree: true,
    desc: 'Inspired by a popular humor column, this long-running comedy follows the Gada family and their colorful neighbors in Gokuldham Society.',
    masthead:
      'https://origin-staticv2.sonyliv.com/videoasset_images/tmkoc23_9_masthead_web_v1_1.jpg',
    fallbackPoster:
      'https://origin-staticv2.sonyliv.com/videoasset_images/manage_file/1000023233/1788163007499777_TMKOC25_Portrait_Thumb.jpg',
  },
];

async function resolveShaka(): Promise<any> {
  const mod: any = await import('shaka-player');
  return mod?.default || (window as any).shaka || mod;
}

export const SonyWorld: React.FC<SonyWorldProps> = ({ onBackToHub }) => {
  const [shows, setShows] = useState<SonyShow[]>([]);
  const [categories, setCategories] = useState<SonyCategory[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [masterSection, setMasterSection] = useState<MasterSection>('free');
  const [activeCategoryId, setActiveCategoryId] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [heroIdx, setHeroIdx] = useState<number>(0);

  // Selected show & episodes
  const [selectedShow, setSelectedShow] = useState<SonyShow | null>(null);
  const [episodes, setEpisodes] = useState<SonyEpisode[]>([]);
  const [seasons, setSeasons] = useState<Array<{ id: string; title: string }>>([]);
  const [selectedSeasonId, setSelectedSeasonId] = useState<string>('');
  const [loadingEpisodes, setLoadingEpisodes] = useState<boolean>(false);

  // Active playing episode via Shaka Player
  const [playingEpisode, setPlayingEpisode] = useState<SonyEpisode | null>(null);
  const [streamStatus, setStreamStatus] = useState<string>('');
  const [streamError, setStreamError] = useState<string | null>(null);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [retryToken, setRetryToken] = useState<number>(0);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [cssLandscape, setCssLandscape] = useState<boolean>(false);
  const playerBoxRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const shakaInstanceRef = useRef<any>(null);

  useEffect(() => {
    const onFs = () => {
      const fsEl =
        document.fullscreenElement ||
        (document as Document & { webkitFullscreenElement?: Element | null }).webkitFullscreenElement;
      const active = Boolean(fsEl);
      setIsFullscreen(active);
      if (active) {
        lockLandscapeIfFullscreen();
      } else {
        setCssLandscape(false);
        try {
          screen?.orientation?.unlock?.();
        } catch {
          // ignore
        }
      }
    };
    document.addEventListener('fullscreenchange', onFs);
    document.addEventListener('webkitfullscreenchange', onFs);
    return () => {
      document.removeEventListener('fullscreenchange', onFs);
      document.removeEventListener('webkitfullscreenchange', onFs);
      try {
        screen?.orientation?.unlock?.();
      } catch {
        // ignore
      }
    };
  }, []);

  const toggleSonyFullscreen = async () => {
    const fsActive =
      Boolean(document.fullscreenElement) ||
      Boolean((document as Document & { webkitFullscreenElement?: Element | null }).webkitFullscreenElement) ||
      cssLandscape;
    if (fsActive) {
      setCssLandscape(false);
      setIsFullscreen(false);
      await exitFullscreenLandscape();
      return;
    }
    const mode = await enterFullscreenLandscape(playerBoxRef.current, videoRef.current);
    setIsFullscreen(true);
    setCssLandscape(mode === 'css');
  };

  useEffect(() => {
    let cancelled = false;
    fetchJsonCached('/api/sony/catalog')
      .then((data) => {
        if (cancelled) return;
        setShows(data.shows || []);
        setCategories(data.categories || []);
        setLoading(false);
      })
      .catch(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const t = setInterval(() => {
      setHeroIdx((i) => (i + 1) % HERO_SLIDES.length);
    }, 6000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const handlePopState = () => {
      const h = window.location.hash.toLowerCase();
      if (!h.startsWith('#/sony/watch')) {
        setPlayingEpisode(null);
      }
      if (!h.startsWith('#/sony/show') && !h.startsWith('#/sony/watch')) {
        setSelectedShow(null);
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const startPlayingEpisode = (ep: SonyEpisode, showId: string) => {
    requestPlayWithAccessKey(
      () => {
        window.history.pushState(
          { world: 'sony', layer: 'watch', showId, epId: ep.contentId },
          '',
          `#/sony/watch/${encodeURIComponent(showId)}/${encodeURIComponent(ep.contentId)}`
        );
        setPlayingEpisode(ep);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      },
      { world: 'sony', title: ep.title }
    );
  };

  useEffect(() => {
    const onExpired = () => setPlayingEpisode(null);
    window.addEventListener('pf:require-access-key', onExpired);
    return () => window.removeEventListener('pf:require-access-key', onExpired);
  }, []);

  const openShow = async (show: SonyShow, autoPlayFirst = false) => {
    window.history.pushState(
      { world: 'sony', layer: 'show', showId: show.id },
      '',
      `#/sony/show/${encodeURIComponent(show.id)}`
    );
    setSelectedShow(show);
    setPlayingEpisode(null);
    setStreamError(null);
    setLoadingEpisodes(true);
    setEpisodes([]);
    setSeasons([]);
    try {
      const data = await fetchJsonCached(`/api/sony/episodes?show=${encodeURIComponent(show.id)}`);
      const eps: SonyEpisode[] = data.episodes || [];
      setEpisodes(eps);
      setSeasons(data.seasons || []);
      if (data.seasonId) setSelectedSeasonId(data.seasonId);
      if (autoPlayFirst && eps.length > 0) {
        startPlayingEpisode(eps[0], show.id);
      }
    } catch {
      setEpisodes([]);
    } finally {
      setLoadingEpisodes(false);
    }
  };

  const switchSeason = async (seasonId: string) => {
    if (!selectedShow) return;
    setSelectedSeasonId(seasonId);
    setLoadingEpisodes(true);
    try {
      const data = await fetchJsonCached(
        `/api/sony/episodes?show=${encodeURIComponent(selectedShow.id)}&season=${encodeURIComponent(seasonId)}`
      );
      setEpisodes(data.episodes || []);
    } finally {
      setLoadingEpisodes(false);
    }
  };

  // Initialize Shaka Player when playingEpisode or retryToken changes
  useEffect(() => {
    if (!playingEpisode || !videoRef.current) return;
    const episodeContentId = playingEpisode.contentId;
    let active = true;

    async function startShaka() {
      setStreamError(null);
      setStreamStatus('Connecting HD stream...');
      try {
        const shaka = await resolveShaka();
        if (!shaka || !shaka.Player) {
          throw new Error('Video player engine unavailable');
        }
        shaka.polyfill?.installAll?.();

        if (!active || !videoRef.current) return;

        if (shakaInstanceRef.current) {
          await shakaInstanceRef.current.destroy().catch(() => {});
          shakaInstanceRef.current = null;
        }

        const player = new shaka.Player();
        await player.attach(videoRef.current);
        shakaInstanceRef.current = player;

        player.configure({
          streaming: {
            bufferingGoal: 45,
            rebufferingGoal: 1.5,
            bufferBehind: 20,
            ignoreTextStreamFailures: true,
            stallEnabled: true,
            stallThreshold: 1,
            stallSkip: 0.25,
            retryParameters: {
              maxAttempts: 5,
              baseDelay: 400,
              backoffFactor: 1.5,
              fuzzFactor: 0.3,
              timeout: 22000,
            },
          },
          abr: {
            enabled: true,
            defaultBandwidthEstimate: 1_500_000,
            switchInterval: 4,
          },
        });

        player.addEventListener('error', (event: any) => {
          if (!active) return;
          const code = event?.detail?.code;
          setStreamError(`Stream error (${code || 'network'}). Tap Retry to reconnect.`);
          setStreamStatus('Error');
        });

        player.addEventListener('buffering', (event: any) => {
          if (!active) return;
          setStreamStatus(event?.buffering ? 'Buffering...' : 'Playing HD');
        });

        const mt = getMediaTicket();
        const ak = getAccessKeyToken();
        const uid = getUidToken();
        const mpdUrl = `/api/sony/stream.mpd?id=${encodeURIComponent(episodeContentId)}${
          mt ? `&mt=${encodeURIComponent(mt)}` : ''
        }${ak ? `&ak=${encodeURIComponent(ak)}` : ''}${
          uid ? `&uid=${encodeURIComponent(uid)}` : ''
        }`;
        await player.load(mpdUrl);
        if (!active || !videoRef.current) return;

        setStreamStatus('Playing HD');
        videoRef.current.muted = isMuted;
        videoRef.current.play().catch(() => {
          // Autoplay may need user gesture if unmuted; mute and retry cleanly
          if (videoRef.current) {
            videoRef.current.muted = true;
            setIsMuted(true);
            videoRef.current.play().catch(() => {});
          }
        });
      } catch (err: any) {
        if (!active) return;
        const msg = err?.message || `Code ${err?.code || 'unknown'}`;
        setStreamError(`Unable to start episode stream (${msg}).`);
        setStreamStatus('Unavailable');
      }
    }

    startShaka();

    return () => {
      active = false;
      if (shakaInstanceRef.current) {
        shakaInstanceRef.current.destroy().catch(() => {});
        shakaInstanceRef.current = null;
      }
    };
  }, [playingEpisode?.contentId, retryToken]);

  const freeCount = useMemo(() => shows.filter((s) => s.is_free).length || 65, [shows]);
  const premiumCount = useMemo(() => shows.filter((s) => !s.is_free).length || 49, [shows]);

  const visibleSubCategories = useMemo(() => {
    if (masterSection === 'free') return categories.filter((c) => c.section === 'free');
    if (masterSection === 'premium') return categories.filter((c) => c.section === 'premium');
    return categories;
  }, [categories, masterSection]);

  const filteredShows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    let list = shows;

    if (!q) {
      if (activeCategoryId !== 'all') {
        const cat = categories.find((c) => c.id === activeCategoryId);
        if (cat) return cat.shows;
      }
      if (masterSection === 'free') list = shows.filter((s) => s.is_free);
      else if (masterSection === 'premium') list = shows.filter((s) => !s.is_free);
    } else {
      list = shows.filter(
        (s) =>
          s.title.toLowerCase().includes(q) ||
          s.genre.toLowerCase().includes(q) ||
          s.desc.toLowerCase().includes(q)
      );
    }
    return list;
  }, [shows, categories, masterSection, activeCategoryId, searchQuery]);

  const activeHero = HERO_SLIDES[heroIdx];

  // Show Episode & Player View
  if (selectedShow) {
    return (
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.2 }}
        className="min-h-screen bg-[#08080a] text-white pb-16"
      >
        <header className="sticky top-0 z-40 bg-[#08080a]/95 backdrop-blur-md border-b border-white/10 px-4 py-3">
          <div className="max-w-6xl mx-auto flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  const h = window.location.hash.toLowerCase();
                  if (h.startsWith('#/sony/watch') || h.startsWith('#/sony/show')) {
                    window.history.back();
                  } else {
                    setPlayingEpisode(null);
                    setSelectedShow(null);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold cursor-pointer transition"
              >
                <ArrowLeft className="w-4 h-4" />
                {playingEpisode ? 'Back to Episodes' : 'Back to Catalog'}
              </button>
              <span className="font-display-brand text-2xl text-[#E50914] tracking-wider">
                PRIMEFLIX
              </span>
            </div>
            <span className="px-2.5 py-0.5 rounded border border-[#E50914]/50 text-[#ff6b6b] text-xs font-bold">
              HD
            </span>
          </div>
        </header>

        <main className="max-w-6xl mx-auto px-4 pt-5 space-y-6">
          {playingEpisode ? (
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              className="space-y-3"
            >
              <div className="rounded-2xl overflow-hidden border border-white/15 bg-black shadow-2xl">
                <div className="flex items-center justify-between px-4 py-2.5 bg-[#121218] border-b border-white/10">
                  <div className="min-w-0">
                    <p className="text-xs text-[#E50914] font-bold">{selectedShow.title}</p>
                    <h2 className="text-sm font-bold text-white truncate">
                      {playingEpisode.title}
                    </h2>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[11px] font-mono-id text-emerald-400">
                      {streamStatus}
                    </span>
                    <button
                      type="button"
                      onClick={() => setRetryToken((t) => t + 1)}
                      className="p-2 rounded-lg bg-white/10 hover:bg-white/20 cursor-pointer"
                      title="Reload Stream"
                    >
                      <RefreshCw className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (videoRef.current) {
                          videoRef.current.muted = !videoRef.current.muted;
                          setIsMuted(videoRef.current.muted);
                        }
                      }}
                      className="p-2 rounded-lg bg-white/10 hover:bg-white/20 cursor-pointer"
                    >
                      {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
                <div
                  ref={playerBoxRef}
                  className={
                    cssLandscape
                      ? 'fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 rotate-90 w-[100dvh] h-[100dvw] z-[9999] bg-black'
                      : 'relative aspect-video bg-black'
                  }
                >
                  <video
                    ref={videoRef}
                    controls
                    autoPlay
                    playsInline
                    className="w-full h-full"
                  />
                  <button
                    type="button"
                    onClick={toggleSonyFullscreen}
                    title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen & Rotate'}
                    className="absolute bottom-12 right-3 z-20 w-9 h-9 rounded-lg bg-black/75 hover:bg-[#E50914] border border-white/20 text-white flex items-center justify-center transition cursor-pointer shadow-lg"
                  >
                    {isFullscreen ? (
                      <Minimize2 className="w-4 h-4" />
                    ) : (
                      <Maximize2 className="w-4 h-4" />
                    )}
                  </button>
                  {streamError && (
                    <div className="absolute inset-0 bg-black/85 flex flex-col items-center justify-center p-6 text-center gap-3">
                      <p className="text-sm font-semibold text-red-400 max-w-md">{streamError}</p>
                      <button
                        type="button"
                        onClick={() => setRetryToken((t) => t + 1)}
                        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#E50914] hover:bg-[#f6121d] text-white text-xs font-bold cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        Retry Stream
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </motion.div>
          ) : (
            <div className="relative rounded-2xl overflow-hidden border border-white/10 bg-[#101015]">
              <div className="relative h-64 sm:h-80">
                <img
                  src={selectedShow.masthead || selectedShow.poster}
                  alt={selectedShow.title}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#101015] via-[#101015]/45 to-transparent" />
              </div>
              <div className="p-5 sm:p-6 -mt-16 relative z-10 flex flex-col sm:flex-row gap-5 items-start">
                <img
                  src={selectedShow.poster}
                  alt={selectedShow.title}
                  referrerPolicy="no-referrer"
                  className="w-28 sm:w-36 rounded-xl border border-white/15 shadow-2xl aspect-[2/3] object-cover shrink-0"
                />
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`px-2.5 py-0.5 rounded text-[11px] font-bold ${
                        selectedShow.is_free ? 'bg-[#E50914] text-white' : 'bg-amber-500 text-black'
                      }`}
                    >
                      {selectedShow.is_free ? 'FREE STREAM' : 'PREMIUM'}
                    </span>
                    <span className="px-2.5 py-0.5 rounded bg-white/10 text-xs text-neutral-200">
                      {selectedShow.genre}
                    </span>
                    <span className="px-2.5 py-0.5 rounded bg-white/10 text-xs text-neutral-200">
                      {selectedShow.seasons} Seasons
                    </span>
                  </div>
                  <h1 className="text-2xl sm:text-3xl font-extrabold text-white">
                    {selectedShow.title}
                  </h1>
                  <p className="text-sm text-neutral-300 leading-relaxed max-w-2xl">
                    {selectedShow.desc}
                  </p>
                  {episodes.length > 0 && (
                    <button
                      type="button"
                      onClick={() => startPlayingEpisode(episodes[0], selectedShow.id)}
                      className="inline-flex items-center gap-2 px-6 py-2.5 rounded-lg bg-white hover:bg-neutral-200 text-black font-bold text-sm cursor-pointer transition"
                    >
                      <Play className="w-4 h-4 fill-black" />
                      Play Latest Episode
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Seasons Selector */}
          {seasons.length > 0 && (
            <div className="flex items-center gap-2 overflow-x-auto hide-scrollbar pb-1">
              {seasons.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => switchSeason(s.id)}
                  className={`px-4 py-2 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 transition cursor-pointer ${
                    selectedSeasonId === s.id
                      ? 'bg-[#E50914] text-white'
                      : 'bg-[#14141a] border border-white/10 text-neutral-300 hover:text-white'
                  }`}
                >
                  Episodes {s.title}
                </button>
              ))}
            </div>
          )}

          {/* Episodes Grid */}
          <div>
            <h2 className="text-lg font-extrabold mb-3">
              Episodes ({episodes.length})
            </h2>
            {loadingEpisodes ? (
              <p className="text-sm text-neutral-400 py-8">Loading live SonyLIV episodes...</p>
            ) : episodes.length === 0 ? (
              <p className="text-sm text-neutral-400 py-8">
                No episodes returned for this season. Try selecting another episode range above.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {episodes.map((ep) => {
                  const isActive = playingEpisode?.contentId === ep.contentId;
                  return (
                    <motion.button
                      key={ep.contentId}
                      whileHover={{ y: -2 }}
                      whileTap={{ scale: 0.98 }}
                      type="button"
                      onClick={() => startPlayingEpisode(ep, selectedShow.id)}
                      className={`group text-left rounded-xl overflow-hidden border transition cursor-pointer ${
                        isActive
                          ? 'bg-[#1a1014] border-[#E50914]'
                          : 'bg-[#111116] border-white/10 hover:border-white/30'
                      }`}
                    >
                      <div className="relative aspect-video bg-neutral-900 overflow-hidden">
                        <img
                          src={ep.thumbnail || selectedShow.masthead || selectedShow.poster}
                          alt={ep.title}
                          referrerPolicy="no-referrer"
                          loading="lazy"
                          className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
                        />
                        {ep.episodeNumber && (
                          <span className="absolute top-2 left-2 px-2 py-0.5 rounded bg-[#E50914] text-[10px] font-bold">
                            EP {ep.episodeNumber}
                          </span>
                        )}
                        {ep.duration && (
                          <span className="absolute bottom-2 right-2 px-2 py-0.5 rounded bg-black/80 text-[10px] font-mono-id">
                            {ep.duration}
                          </span>
                        )}
                      </div>
                      <div className="p-3">
                        <p className="text-xs sm:text-sm font-bold text-white line-clamp-2 group-hover:text-[#ff6b6b] transition">
                          {ep.title}
                        </p>
                      </div>
                    </motion.button>
                  );
                })}
              </div>
            )}
          </div>
        </main>
      </motion.div>
    );
  }

  // Main SonyLIV Catalog View (Matching sony.nexusflix.eu.cc screenshots)
  return (
    <div className="min-h-screen bg-[#08080a] text-white pb-16">
      {/* Header */}
      <header className="sticky top-0 z-40 bg-[#08080a]/90 backdrop-blur-md border-b border-white/5 px-4 py-3">
        <div className="max-w-7xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onBackToHub}
              className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white transition cursor-pointer"
              title="Back to PRIMEFLIX Hub"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <span className="font-display-brand text-2xl sm:text-3xl text-[#E50914] tracking-wider">
              PRIMEFLIX
            </span>
          </div>

          <span className="px-2.5 py-0.5 rounded border border-[#E50914]/50 bg-[#E50914]/10 text-[#ff6b6b] text-xs font-bold">
            HD
          </span>
        </div>
      </header>

      {/* Hero Carousel with AnimatePresence Crossfade */}
      <section className="relative h-[58vh] min-h-[410px] max-h-[580px] w-full overflow-hidden">
        <AnimatePresence mode="wait">
          <motion.img
            key={activeHero.id}
            initial={{ opacity: 0, scale: 1.05 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.7, ease: 'easeOut' }}
            src={activeHero.masthead}
            alt={activeHero.title}
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover object-center"
          />
        </AnimatePresence>
        <div className="absolute inset-0 bg-gradient-to-t from-[#08080a] via-[#08080a]/50 to-black/30" />

        <div className="absolute inset-x-0 bottom-0 max-w-7xl mx-auto px-4 pb-6 space-y-3">
          <AnimatePresence mode="wait">
            <motion.div
              key={activeHero.id}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.35 }}
              className="space-y-3"
            >
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
                <span className="px-2.5 py-1 rounded bg-[#E50914] text-white uppercase tracking-wider">
                  FREE STREAM
                </span>
                <span className="px-2.5 py-1 rounded bg-black/55 border border-white/20 text-neutral-200 uppercase">
                  {activeHero.genre}
                </span>
                <span className="px-2.5 py-1 rounded bg-black/55 border border-white/20 text-neutral-200 uppercase">
                  {activeHero.seasons}
                </span>
              </div>

              <h1 className="text-3xl sm:text-5xl font-extrabold text-white tracking-tight">
                {activeHero.title}
              </h1>

              <p className="text-sm text-neutral-200 max-w-xl line-clamp-3 leading-relaxed">
                {activeHero.desc}
              </p>
            </motion.div>
          </AnimatePresence>

          <div className="flex items-center gap-3 pt-1">
            <motion.button
              whileTap={{ scale: 0.96 }}
              type="button"
              onClick={() => {
                const match =
                  shows.find((s) => s.id === activeHero.id) || {
                    id: activeHero.id,
                    title: activeHero.title,
                    genre: activeHero.genre,
                    desc: activeHero.desc,
                    poster: activeHero.fallbackPoster,
                    masthead: activeHero.masthead,
                    seasons: 4,
                    is_free: activeHero.isFree,
                  };
                openShow(match, true);
              }}
              className="px-7 py-3 rounded-lg bg-white hover:bg-neutral-200 text-black font-bold text-sm inline-flex items-center gap-2 transition cursor-pointer"
            >
              <Play className="w-4 h-4 fill-black" />
              Play
            </motion.button>
            <motion.button
              whileTap={{ scale: 0.96 }}
              type="button"
              onClick={() => {
                const match =
                  shows.find((s) => s.id === activeHero.id) || {
                    id: activeHero.id,
                    title: activeHero.title,
                    genre: activeHero.genre,
                    desc: activeHero.desc,
                    poster: activeHero.fallbackPoster,
                    masthead: activeHero.masthead,
                    seasons: 4,
                    is_free: activeHero.isFree,
                  };
                openShow(match, false);
              }}
              className="px-6 py-3 rounded-lg bg-white/15 hover:bg-white/25 backdrop-blur-md border border-white/15 text-white font-bold text-sm inline-flex items-center gap-2 transition cursor-pointer"
            >
              <Info className="w-4 h-4" />
              More Info
            </motion.button>
          </div>

          <div className="flex items-center gap-2 pt-2">
            {HERO_SLIDES.map((s, idx) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setHeroIdx(idx)}
                className={`h-1 rounded-full transition-all duration-300 cursor-pointer ${
                  idx === heroIdx ? 'w-8 bg-[#E50914]' : 'w-3 bg-white/30'
                }`}
              />
            ))}
          </div>
        </div>
      </section>

      {/* Search + Tabs + Catalog Grid */}
      <main className="max-w-7xl mx-auto px-4 pt-4 space-y-5">
        {/* Search Bar */}
        <div className="relative">
          <Search className="w-4 h-4 text-neutral-500 absolute left-4 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Titles, genres..."
            className="w-full pl-11 pr-10 py-3 rounded-xl bg-[#111116] border border-white/10 text-sm text-white placeholder-neutral-500 focus:outline-none focus:border-[#E50914]"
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

        {/* Section Tabs with Animated Red Underline */}
        <div className="flex items-center gap-6 border-b border-white/10 overflow-x-auto hide-scrollbar">
          {[
            { id: 'free' as MasterSection, label: `Free Shows (${freeCount})` },
            { id: 'premium' as MasterSection, label: `Premium Originals (${premiumCount})` },
            { id: 'all' as MasterSection, label: `All Catalog (${shows.length || 114})` },
          ].map((tab) => {
            const active = masterSection === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setMasterSection(tab.id);
                  setActiveCategoryId('all');
                }}
                className={`relative pb-3 text-sm font-bold whitespace-nowrap shrink-0 transition cursor-pointer ${
                  active ? 'text-white' : 'text-neutral-400 hover:text-neutral-200'
                }`}
              >
                {tab.label}
                {active && (
                  <motion.div
                    layoutId="sonyTabUnderline"
                    transition={{ type: 'spring', stiffness: 450, damping: 32 }}
                    className="absolute bottom-0 inset-x-0 h-0.5 bg-[#E50914] rounded-full"
                  />
                )}
              </button>
            );
          })}
        </div>

        {/* Genre Filter Pills */}
        <div className="flex items-center gap-2.5 overflow-x-auto hide-scrollbar pb-1">
          <button
            type="button"
            onClick={() => setActiveCategoryId('all')}
            className={`px-4 py-2 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 transition cursor-pointer ${
              activeCategoryId === 'all'
                ? 'bg-white text-black'
                : 'bg-[#14141a] border border-white/10 text-neutral-300 hover:text-white'
            }`}
          >
            All Genres
          </button>
          {visibleSubCategories.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setActiveCategoryId(cat.id)}
              className={`px-4 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition cursor-pointer ${
                activeCategoryId === cat.id
                  ? 'bg-white text-black'
                  : 'bg-[#14141a] border border-white/10 text-neutral-300 hover:text-white'
              }`}
            >
              {cat.title.split('(')[0].trim()}
            </button>
          ))}
        </div>

        {/* Section Heading */}
        <div>
          <h2 className="text-2xl font-extrabold text-white">
            {searchQuery
              ? 'Search Results'
              : masterSection === 'free'
              ? 'Free Shows'
              : masterSection === 'premium'
              ? 'Premium Originals'
              : 'Complete Catalog'}
          </h2>
          <p className="text-xs text-neutral-400 mt-0.5">
            {filteredShows.length} titles · instant playback
          </p>
        </div>

        {/* Shows Grid */}
        {loading ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
            {Array.from({ length: 10 }).map((_, idx) => (
              <div key={idx} className="aspect-[2/3] rounded-xl bg-white/5 animate-pulse" />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
            {filteredShows.map((show) => (
              <motion.button
                key={show.id}
                whileHover={{ y: -4 }}
                whileTap={{ scale: 0.97 }}
                type="button"
                onClick={() => openShow(show, false)}
                className="group relative rounded-xl overflow-hidden bg-[#111116] border border-white/10 hover:border-white/30 text-left transition cursor-pointer"
              >
                <div className="relative aspect-[2/3] bg-neutral-900 overflow-hidden">
                  <img
                    src={show.poster}
                    alt={show.title}
                    referrerPolicy="no-referrer"
                    loading="lazy"
                    className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/95 via-black/20 to-transparent" />

                  <span
                    className={`absolute top-2.5 left-2.5 px-2 py-0.5 rounded text-[10px] font-extrabold uppercase tracking-wider ${
                      show.is_free
                        ? 'bg-[#E50914] text-white'
                        : 'bg-[#1c1c24]/90 text-white border border-white/25'
                    }`}
                  >
                    {show.is_free ? 'FREE' : 'PREMIUM'}
                  </span>

                  <span className="absolute top-2.5 right-2.5 px-2 py-0.5 rounded bg-black/75 border border-white/15 text-[10px] font-bold text-white">
                    {show.seasons || 1}S
                  </span>

                  <div className="absolute bottom-2.5 left-2.5 right-2.5">
                    <h3 className="text-sm font-bold text-white line-clamp-1">{show.title}</h3>
                    <p className="text-[11px] text-neutral-300 truncate">{show.genre}</p>
                  </div>
                </div>
              </motion.button>
            ))}
          </div>
        )}
      </main>
    </div>
  );
};
