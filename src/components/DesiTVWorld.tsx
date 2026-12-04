import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  ArrowLeft,
  Maximize2,
  Minimize2,
  Play,
  RefreshCw,
  Search,
  ShieldCheck,
  Tv,
  X,
} from 'lucide-react';
import { DesiEpisode, DesiShow } from '../types';
import { fetchJsonCached, getMediaTicket } from '../utils/apiCache';
import { getAccessKeyToken, getUidToken, requestPlayWithAccessKey } from '../utils/accessKey';
import {
  enterFullscreenLandscape,
  exitFullscreenLandscape,
} from '../utils/fullscreenRotate';

interface DesiTVWorldProps {
  onBackToHub: () => void;
}

export const DesiTVWorld: React.FC<DesiTVWorldProps> = ({ onBackToHub }) => {
  const [episodes, setEpisodes] = useState<DesiEpisode[]>([]);
  const [shows, setShows] = useState<DesiShow[]>([]);
  const [channels, setChannels] = useState<Record<string, { name: string; color: string }>>({});
  const [activeChannel, setActiveChannel] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);
  const [playingEp, setPlayingEp] = useState<DesiEpisode | null>(null);
  const [activeServerIdx, setActiveServerIdx] = useState<number>(0);
  const [reloadNonce, setReloadNonce] = useState<number>(0);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [cssLandscape, setCssLandscape] = useState<boolean>(false);
  const playerBoxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onFs = () => {
      const fsEl =
        document.fullscreenElement ||
        (document as Document & { webkitFullscreenElement?: Element | null }).webkitFullscreenElement;
      const active = Boolean(fsEl);
      setIsFullscreen(active);
      if (!active) {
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

  const toggleDesiFullscreen = async () => {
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
    const mode = await enterFullscreenLandscape(playerBoxRef.current);
    setIsFullscreen(true);
    setCssLandscape(mode === 'css');
  };

  useEffect(() => {
    const handlePopState = () => {
      if (!window.location.hash.toLowerCase().startsWith('#/desitv/watch')) {
        setPlayingEp(null);
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetchJsonCached('/api/desitv/catalog')
      .then((data) => {
        if (cancelled) return;
        setEpisodes(data.episodes || []);
        setShows(data.shows || []);
        setChannels(data.channels || {});
        setLoading(false);
      })
      .catch(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const filteredEpisodes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return episodes.filter((ep) => {
      if (activeChannel !== 'all' && ep.channel_slug !== activeChannel) return false;
      if (q) {
        const text = `${ep.title} ${ep.show} ${ep.channel_name}`.toLowerCase();
        if (!text.includes(q)) return false;
      }
      return true;
    });
  }, [episodes, activeChannel, searchQuery]);

  const buildStreamUrl = (ep: DesiEpisode, srvIdx: number) => {
    const srv = ep.servers?.[srvIdx] || ep.servers?.[0];
    const srvType = srv?.type || 'jwplayer';
    const tokens = (ep.parts || []).filter((p) => p?.v).map((p) => p.v);
    const mt = getMediaTicket();
    const ak = getAccessKeyToken();
    const uid = getUidToken();
    const authPart = `${mt ? `&mt=${encodeURIComponent(mt)}` : ''}${
      ak ? `&ak=${encodeURIComponent(ak)}` : ''
    }${uid ? `&uid=${encodeURIComponent(uid)}` : ''}`;
    if (tokens.length > 0) {
      return `/api/desitv/stream?v=${encodeURIComponent(tokens[0])}&parts=${encodeURIComponent(
        tokens.join(',')
      )}&type=${encodeURIComponent(srvType)}${authPart}`;
    }
    if (srv?.url) {
      return `/api/desitv/stream?target=${encodeURIComponent(srv.url)}&type=${encodeURIComponent(srvType)}${authPart}`;
    }
    return '';
  };

  useEffect(() => {
    const onExpired = () => setPlayingEp(null);
    window.addEventListener('pf:require-access-key', onExpired);
    return () => window.removeEventListener('pf:require-access-key', onExpired);
  }, []);

  return (
    <div className="min-h-screen bg-[#08080a] text-white pb-16">
      <header className="sticky top-0 z-40 bg-[#08080a]/95 backdrop-blur-md border-b border-white/10 px-4 py-3">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                if (playingEp) {
                  if (window.location.hash.toLowerCase().startsWith('#/desitv/watch')) {
                    window.history.back();
                  } else {
                    setPlayingEp(null);
                  }
                } else {
                  onBackToHub();
                }
              }}
              className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white transition cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2">
              <Tv className="w-5 h-5 text-[#E50914]" />
              <span className="font-display-brand text-2xl tracking-wider">
                <span className="text-white">DESI</span>
                <span className="text-[#E50914]">TV</span>
              </span>
            </div>
          </div>

          <span className="inline-flex items-center gap-1.5 text-xs text-emerald-400 font-semibold">
            <ShieldCheck className="w-4 h-4" />
            Ad-Free Stream
          </span>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 pt-5 space-y-6">
        <AnimatePresence mode="wait">
          {playingEp ? (
            <motion.div
              key="player"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.25 }}
              className="space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  {(playingEp.servers || []).map((srv, idx) => (
                    <button
                      key={srv.name}
                      type="button"
                      onClick={() => setActiveServerIdx(idx)}
                      className={`px-3.5 py-2 rounded-lg text-xs font-bold transition cursor-pointer ${
                        activeServerIdx === idx
                          ? 'bg-[#E50914] text-white shadow-lg shadow-[#E50914]/30'
                          : 'bg-[#14141a] border border-white/10 text-neutral-300 hover:text-white'
                      }`}
                    >
                      {srv.name}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => setReloadNonce((n) => n + 1)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#14141a] border border-white/10 text-xs font-semibold text-neutral-300 hover:text-white cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Reload
                </button>
              </div>

              <div
                ref={playerBoxRef}
                className={
                  cssLandscape
                    ? 'fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 rotate-90 w-[100dvh] h-[100dvw] z-[9999] bg-black overflow-hidden'
                    : 'rounded-2xl overflow-hidden border border-white/15 bg-black shadow-2xl relative'
                }
              >
                <div className={cssLandscape ? 'w-full h-full bg-black relative' : 'aspect-video bg-black relative'}>
                  <iframe
                    key={`${playingEp.id}-${activeServerIdx}-${reloadNonce}`}
                    src={buildStreamUrl(playingEp, activeServerIdx)}
                    title={playingEp.title}
                    className="w-full h-full border-0"
                    allowFullScreen
                    allow="autoplay; fullscreen"
                    referrerPolicy="same-origin"
                  />
                  <button
                    type="button"
                    onClick={toggleDesiFullscreen}
                    title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen & Rotate'}
                    className="absolute bottom-3 right-3 z-20 w-9 h-9 rounded-lg bg-black/75 hover:bg-[#E50914] border border-white/20 text-white flex items-center justify-center transition cursor-pointer shadow-lg"
                  >
                    {isFullscreen ? (
                      <Minimize2 className="w-4 h-4" />
                    ) : (
                      <Maximize2 className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>

              <div>
                <span className="text-xs font-bold text-[#E50914]">{playingEp.channel_name}</span>
                <h1 className="text-xl sm:text-2xl font-extrabold text-white mt-1">
                  {playingEp.title}
                </h1>
              </div>
            </motion.div>
          ) : (
            <motion.div
              key="catalog"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="space-y-6"
            >
              {/* Search & Channel Filters */}
              <div className="relative">
                <Search className="w-4 h-4 text-neutral-500 absolute left-4 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search Star Plus, Colors TV, Bigg Boss, Anupama, YRKKH..."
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

              <div className="flex items-center gap-2 overflow-x-auto hide-scrollbar pb-1">
                <button
                  type="button"
                  onClick={() => setActiveChannel('all')}
                  className={`px-4 py-2 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition ${
                    activeChannel === 'all'
                      ? 'bg-[#E50914] text-white'
                      : 'bg-[#14141a] border border-white/10 text-neutral-300'
                  }`}
                >
                  All Channels ({episodes.length})
                </button>
                {Object.entries(channels).map(([slug, ch]) => (
                  <button
                    key={slug}
                    type="button"
                    onClick={() => setActiveChannel(slug)}
                    style={
                      activeChannel === slug && ch.color
                        ? { backgroundColor: ch.color, borderColor: ch.color }
                        : undefined
                    }
                    className={`px-4 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition ${
                      activeChannel === slug
                        ? 'bg-[#E50914] text-white'
                        : 'bg-[#14141a] border border-white/10 text-neutral-300 hover:text-white'
                    }`}
                  >
                    {ch.name}
                  </button>
                ))}
              </div>

              {/* Popular Shows Strip */}
              {shows.length > 0 && !searchQuery && (
                <section>
                  <h2 className="text-lg font-extrabold mb-3">Popular Serials</h2>
                  <div className="flex gap-3 overflow-x-auto hide-scrollbar pb-2">
                    {shows.slice(0, 15).map((s) => (
                      <motion.button
                        key={s.show}
                        whileHover={{ y: -3 }}
                        whileTap={{ scale: 0.97 }}
                        type="button"
                        onClick={() => setSearchQuery(s.show)}
                        className="w-44 shrink-0 text-left rounded-xl overflow-hidden bg-[#111116] border border-white/10 hover:border-white/30 transition cursor-pointer"
                      >
                        <div className="aspect-video bg-neutral-900">
                          <img
                            src={s.thumbnail}
                            alt={s.show}
                            referrerPolicy="no-referrer"
                            loading="lazy"
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <div className="p-2.5">
                          <p className="text-xs font-bold text-white truncate">{s.show}</p>
                          <p className="text-[10px] text-neutral-400">{s.channel_name}</p>
                        </div>
                      </motion.button>
                    ))}
                  </div>
                </section>
              )}

              {/* Latest Daily Episodes */}
              <section>
                <h2 className="text-xl font-extrabold mb-4">
                  Latest Daily Episodes ({filteredEpisodes.length})
                </h2>
                {loading ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
                    {Array.from({ length: 8 }).map((_, i) => (
                      <div key={i} className="aspect-video rounded-xl bg-white/5 animate-pulse" />
                    ))}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
                    {filteredEpisodes.slice(0, 48).map((ep) => (
                      <motion.button
                        key={ep.id}
                        whileHover={{ y: -4 }}
                        whileTap={{ scale: 0.98 }}
                        type="button"
                        onClick={() => {
                          requestPlayWithAccessKey(
                            () => {
                              setActiveServerIdx(0);
                              window.history.pushState(
                                { world: 'desitv', layer: 'watch', id: ep.id },
                                '',
                                `#/desitv/watch/${encodeURIComponent(ep.id)}`
                              );
                              setPlayingEp(ep);
                              window.scrollTo({ top: 0, behavior: 'smooth' });
                            },
                            { world: 'desitv', title: ep.title }
                          );
                        }}
                        className="group text-left rounded-xl overflow-hidden bg-[#111116] border border-white/10 hover:border-[#E50914]/60 transition cursor-pointer flex flex-col justify-between"
                      >
                        <div>
                          <div className="relative aspect-video bg-neutral-900 overflow-hidden">
                            <img
                              src={ep.thumbnail}
                              alt={ep.title}
                              referrerPolicy="no-referrer"
                              loading="lazy"
                              className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
                            />
                            <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition flex items-center justify-center">
                              <div className="w-10 h-10 rounded-full bg-[#E50914] flex items-center justify-center">
                                <Play className="w-4 h-4 fill-white text-white ml-0.5" />
                              </div>
                            </div>
                            <span className="absolute top-2 left-2 px-2 py-0.5 rounded bg-black/75 border border-white/15 text-[10px] font-bold">
                              {ep.channel_name}
                            </span>
                            {ep.date && (
                              <span className="absolute bottom-2 right-2 px-2 py-0.5 rounded bg-black/80 text-[10px] font-semibold">
                                {ep.date}
                              </span>
                            )}
                          </div>
                          <div className="p-3">
                            <span className="text-[11px] font-bold text-[#ff6b6b]">{ep.show}</span>
                            <h3 className="text-xs sm:text-sm font-bold text-white line-clamp-2 mt-1">
                              {ep.title}
                            </h3>
                          </div>
                        </div>
                      </motion.button>
                    ))}
                  </div>
                )}
              </section>
            </motion.div>
          )}
        </AnimatePresence>
      </main>
    </div>
  );
};
