import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  Clock,
  Disc3,
  Heart,
  Home,
  Library,
  ListMusic,
  Loader2,
  Music2,
  PanelRight,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Search,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { MusicTrack } from '../types';
import { fetchJsonCached } from '../utils/apiCache';
import { requestPlayWithAccessKey } from '../utils/accessKey';

interface SpotifyWorldProps {
  onBackToHub: () => void;
}

type SpotifyTab = 'home' | 'search' | 'library';
type RepeatMode = 'off' | 'all' | 'one';

const MOODS = [
  'All',
  'Romantic',
  'Dance',
  'Party',
  'Sad',
  'Pop',
  'Hip Hop',
  'Classical',
  'Rock',
  'Latest',
];

const BROWSE_CARDS = [
  { title: 'Music', subtitle: 'India Top 50', bg: 'from-[#166534] to-[#052e16]' },
  { title: 'Trending', subtitle: 'Viral Right Now', bg: 'from-[#be123c] to-[#4c0519]' },
  { title: 'Hindi', subtitle: 'Bollywood Hits', bg: 'from-[#0f766e] to-[#042f2e]' },
  { title: 'English', subtitle: 'Global Charts', bg: 'from-[#1d4ed8] to-[#172554]' },
  { title: 'Punjabi', subtitle: 'Bhangra & Pop', bg: 'from-[#b45309] to-[#451a03]' },
  { title: 'Tamil', subtitle: 'Kollywood Beats', bg: 'from-[#6d28d9] to-[#2e1065]' },
  { title: 'Telugu', subtitle: 'Tollywood Hits', bg: 'from-[#a21caf] to-[#4a044e]' },
  { title: 'Pop', subtitle: 'Fresh Pop Picks', bg: 'from-[#334155] to-[#0f172a]' },
];

const SIDEBAR_PLAYLISTS = [
  { label: 'Romantic Hits', subtitle: 'Arijit & Love Mix', category: 'Romantic' },
  { label: 'Punjabi Bangers', subtitle: 'High Energy Mix', category: 'Punjabi' },
  { label: 'Bollywood Party', subtitle: 'Club & Dance', category: 'Party' },
  { label: 'Desi Hip Hop', subtitle: 'Rap & Underground', category: 'Hip Hop' },
  { label: 'Classical & Soul', subtitle: 'Acoustic & Devotional', category: 'Classical' },
  { label: 'Latest 2026', subtitle: 'Fresh Releases', category: 'Latest' },
];

function formatDuration(sec: number): string {
  if (!sec || !Number.isFinite(sec)) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

function getTimeGreeting(): string {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

export const SpotifyWorld: React.FC<SpotifyWorldProps> = ({ onBackToHub }) => {
  const [activeTab, setActiveTab] = useState<SpotifyTab>('home');
  const [activeMood, setActiveMood] = useState<string>('All');
  const [quickPicks, setQuickPicks] = useState<MusicTrack[]>([]);
  const [trending, setTrending] = useState<MusicTrack[]>([]);
  const [punjabi, setPunjabi] = useState<MusicTrack[]>([]);
  const [romantic, setRomantic] = useState<MusicTrack[]>([]);
  const [party, setParty] = useState<MusicTrack[]>([]);
  const [moodTracks, setMoodTracks] = useState<MusicTrack[]>([]);
  const [loadingMood, setLoadingMood] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);
  const [showAllQuickPicks, setShowAllQuickPicks] = useState<boolean>(false);

  const [searchQuery, setSearchQuery] = useState<string>('');
  const [searchResults, setSearchResults] = useState<MusicTrack[]>([]);
  const [searching, setSearching] = useState<boolean>(false);
  const [browseCategory, setBrowseCategory] = useState<string | null>(null);
  const [browseTracks, setBrowseTracks] = useState<MusicTrack[]>([]);
  const [loadingBrowse, setLoadingBrowse] = useState<boolean>(false);

  // Audio player state
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [queue, setQueue] = useState<MusicTrack[]>([]);
  const [currentTrack, setCurrentTrack] = useState<MusicTrack | null>(null);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [isBuffering, setIsBuffering] = useState<boolean>(false);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [duration, setDuration] = useState<number>(0);
  const [volume, setVolume] = useState<number>(0.9);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [shuffle, setShuffle] = useState<boolean>(false);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>('all');
  const [playerExpanded, setPlayerExpanded] = useState<boolean>(false);
  const [fullPlayerView, setFullPlayerView] = useState<'cover' | 'queue'>('cover');
  const [queueOpen, setQueueOpen] = useState<boolean>(false);
  const [rightPanelOpen, setRightPanelOpen] = useState<boolean>(true);

  const [likedTracks, setLikedTracks] = useState<MusicTrack[]>(() => {
    try {
      const saved =
        localStorage.getItem('primeflix_music_likes') ||
        localStorage.getItem('nexusflix_music_likes');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem('primeflix_music_likes', JSON.stringify(likedTracks));
    } catch {
      // ignore
    }
  }, [likedTracks]);

  useEffect(() => {
    const handlePopState = () => {
      const h = window.location.hash.toLowerCase();
      if (!h.startsWith('#/spotify/player')) {
        setPlayerExpanded(false);
      }
      if (!h.startsWith('#/spotify/browse')) {
        setBrowseCategory(null);
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Load Home Music API
  useEffect(() => {
    let cancelled = false;
    fetchJsonCached('/api/music/home')
      .then((data) => {
        if (cancelled) return;
        const qp = data.quickPicks || [];
        const tr = data.trending || [];
        setQuickPicks(qp);
        setTrending(tr);
        setPunjabi(data.punjabi || []);
        setRomantic(data.romantic || []);
        setParty(data.party || []);
        setQueue(qp.length > 0 ? qp : tr);
        setLoading(false);
      })
      .catch(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Load mood tracks when mood changes
  useEffect(() => {
    if (activeMood === 'All') {
      setMoodTracks([]);
      return;
    }
    let cancelled = false;
    setLoadingMood(true);
    fetchJsonCached(`/api/music/browse?category=${encodeURIComponent(activeMood)}`)
      .then((data) => {
        if (!cancelled) setMoodTracks(data.tracks || []);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingMood(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeMood]);

  // Search debounce
  useEffect(() => {
    const q = searchQuery.trim();
    if (!q) {
      setSearchResults([]);
      return;
    }
    const t = setTimeout(async () => {
      setSearching(true);
      try {
        const data = await fetchJsonCached(`/api/music/search?q=${encodeURIComponent(q)}`, 2 * 60 * 1000);
        setSearchResults(data.tracks || []);
      } catch {
        setSearchResults([]);
      } finally {
        setSearching(false);
      }
    }, 250);
    return () => clearTimeout(t);
  }, [searchQuery]);

  // Audio Element Sync
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !currentTrack) return;
    setIsBuffering(true);
    setCurrentTime(0);
    audio.src = currentTrack.audioUrl;
    audio.volume = isMuted ? 0 : volume;
    audio
      .play()
      .then(() => {
        setIsPlaying(true);
        setIsBuffering(false);
      })
      .catch(() => {
        setIsPlaying(false);
        setIsBuffering(false);
      });
  }, [currentTrack?.id]);

  const playTrack = (track: MusicTrack, list?: MusicTrack[]) => {
    requestPlayWithAccessKey(
      () => {
        if (list && list.length > 0) setQueue(list);
        if (currentTrack?.id === track.id && audioRef.current) {
          if (isPlaying) {
            audioRef.current.pause();
            setIsPlaying(false);
          } else {
            audioRef.current.play().catch(() => {});
            setIsPlaying(true);
          }
          return;
        }
        setCurrentTrack(track);
      },
      { world: 'spotify', title: track.title }
    );
  };

  useEffect(() => {
    const onExpired = () => {
      if (audioRef.current) {
        audioRef.current.pause();
      }
      setIsPlaying(false);
    };
    window.addEventListener('pf:require-access-key', onExpired);
    return () => window.removeEventListener('pf:require-access-key', onExpired);
  }, []);

  const togglePlayPause = () => {
    if (!audioRef.current) return;
    if (!currentTrack && quickPicks.length > 0) {
      playTrack(quickPicks[0], quickPicks);
      return;
    }
    if (isPlaying) {
      audioRef.current.pause();
      setIsPlaying(false);
    } else {
      audioRef.current.play().catch(() => {});
      setIsPlaying(true);
    }
  };

  const playNext = (autoEnded = false) => {
    if (!queue.length) return;
    if (autoEnded && repeatMode === 'one' && audioRef.current) {
      audioRef.current.currentTime = 0;
      audioRef.current.play().catch(() => {});
      return;
    }
    if (shuffle && queue.length > 1) {
      let randIdx = Math.floor(Math.random() * queue.length);
      if (queue[randIdx]?.id === currentTrack?.id) {
        randIdx = (randIdx + 1) % queue.length;
      }
      setCurrentTrack(queue[randIdx]);
      return;
    }
    const idx = queue.findIndex((t) => t.id === currentTrack?.id);
    if (autoEnded && repeatMode === 'off' && idx === queue.length - 1) {
      setIsPlaying(false);
      return;
    }
    const nextIdx = idx >= 0 ? (idx + 1) % queue.length : 0;
    setCurrentTrack(queue[nextIdx]);
  };

  const playPrev = () => {
    if (!queue.length) return;
    if (audioRef.current && audioRef.current.currentTime > 3) {
      audioRef.current.currentTime = 0;
      return;
    }
    const idx = queue.findIndex((t) => t.id === currentTrack?.id);
    const prevIdx = idx > 0 ? idx - 1 : queue.length - 1;
    setCurrentTrack(queue[prevIdx]);
  };

  const toggleLike = (track: MusicTrack) => {
    setLikedTracks((prev) =>
      prev.some((t) => t.id === track.id)
        ? prev.filter((t) => t.id !== track.id)
        : [track, ...prev]
    );
  };

  const isLiked = (id: string) => likedTracks.some((t) => t.id === id);

  const openBrowseCategory = async (cat: string) => {
    setActiveTab('search');
    window.history.pushState(
      { world: 'spotify', layer: 'browse', cat },
      '',
      `#/spotify/browse/${encodeURIComponent(cat)}`
    );
    setBrowseCategory(cat);
    setBrowseTracks([]);
    setLoadingBrowse(true);
    try {
      const data = await fetchJsonCached(`/api/music/browse?category=${encodeURIComponent(cat)}`, 5 * 60 * 1000);
      setBrowseTracks(data.tracks || []);
    } catch {
      setBrowseTracks([]);
    } finally {
      setLoadingBrowse(false);
    }
  };

  const greeting = useMemo(() => getTimeGreeting(), []);
  const effectiveDuration = duration || currentTrack?.duration || 180;
  const progressPct =
    effectiveDuration > 0 ? Math.min(100, (currentTime / effectiveDuration) * 100) : 0;

  const activeStageImage =
    currentTrack?.image || quickPicks[0]?.image || trending[0]?.image || '';

  const nextInQueue = useMemo(() => {
    if (!queue.length) return null;
    if (!currentTrack) return queue[0];
    const idx = queue.findIndex((t) => t.id === currentTrack.id);
    if (idx < 0) return queue[0];
    return queue[(idx + 1) % queue.length];
  }, [queue, currentTrack]);

  const openFullscreenPlayer = () => {
    if (!currentTrack) return;
    setFullPlayerView('cover');
    window.history.pushState({ world: 'spotify', layer: 'player' }, '', '#/spotify/player');
    setPlayerExpanded(true);
  };

  return (
    <div className="min-h-screen bg-[#000000] text-white flex flex-col lg:h-screen lg:overflow-hidden select-none">
      <audio
        ref={audioRef}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)}
        onWaiting={() => setIsBuffering(true)}
        onPlaying={() => {
          setIsBuffering(false);
          setIsPlaying(true);
        }}
        onEnded={() => playNext(true)}
      />

      {/* Desktop Spotify + Apple Glass Top Header Bar */}
      <header className="hidden lg:flex items-center justify-between gap-6 px-4 h-16 shrink-0 bg-[#000000]">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBackToHub}
            className="w-9 h-9 rounded-full bg-[#161618] hover:bg-[#242428] border border-white/[0.08] flex items-center justify-center text-neutral-300 hover:text-white transition cursor-pointer"
            title="Back to Hub"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('home');
              setBrowseCategory(null);
            }}
            className="flex items-center gap-2.5 cursor-pointer group"
          >
            <span className="w-9 h-9 rounded-full bg-[#1ED760] flex items-center justify-center text-black shadow-lg shadow-[#1ED760]/20 group-hover:scale-105 transition">
              <Music2 className="w-4 h-4 stroke-[2.5]" />
            </span>
            <span className="font-bold tracking-tight text-base whitespace-nowrap">
              Spotify <span className="text-neutral-400 font-medium text-xs ml-1">Audio</span>
            </span>
          </button>
        </div>

        {/* Center Spotify Home + Global Search Capsule */}
        <div className="flex items-center gap-2.5 flex-1 max-w-xl">
          <button
            type="button"
            onClick={() => {
              setActiveTab('home');
              setBrowseCategory(null);
              setSearchQuery('');
            }}
            className={`w-11 h-11 rounded-full flex items-center justify-center shrink-0 transition cursor-pointer ${
              activeTab === 'home' && !searchQuery
                ? 'bg-[#28282c] text-white ring-1 ring-white/15'
                : 'bg-[#16161a] text-neutral-400 hover:text-white hover:bg-[#222228]'
            }`}
            title="Home"
          >
            <Home className="w-5 h-5" />
          </button>

          <div className="relative flex-1">
            <Search className="w-4 h-4 text-neutral-400 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onFocus={() => setActiveTab('search')}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setActiveTab('search');
                setBrowseCategory(null);
              }}
              placeholder="What do you want to play?"
              className="w-full h-11 pl-11 pr-10 rounded-full bg-[#18181c] hover:bg-[#202026] focus:bg-[#24242b] border border-white/[0.08] focus:border-white/25 text-sm text-white placeholder-neutral-400 focus:outline-none transition"
            />
            {searchQuery ? (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-3.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-white cursor-pointer"
                aria-label="Clear search"
              >
                <X className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setActiveTab('search');
                  setBrowseCategory(null);
                }}
                className="absolute right-3.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-white cursor-pointer"
                title="Browse Genres"
              >
                <Disc3 className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Right Quick Library & Panel Trigger */}
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setRightPanelOpen((v) => !v)}
            className={`px-3.5 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5 border transition cursor-pointer whitespace-nowrap ${
              rightPanelOpen
                ? 'bg-white/15 border-white/20 text-white'
                : 'bg-[#16161a] border-white/[0.08] text-neutral-300 hover:text-white'
            }`}
          >
            <PanelRight className="w-3.5 h-3.5" />
            Now Playing
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('library')}
            className="w-9 h-9 rounded-full bg-gradient-to-br from-[#1ED760] to-[#0f766e] text-black font-extrabold text-xs flex items-center justify-center cursor-pointer shadow-md"
            title="Your Liked Songs"
          >
            P
          </button>
        </div>
      </header>

      {/* Main 3-Pane Workspace (Spotify Layout + Apple Frosted Surfaces) */}
      <div className="flex-1 flex gap-2 px-0 lg:px-2 pb-36 lg:pb-0 min-h-0">
        {/* LEFT SIDEBAR: Spotify Your Library Rail */}
        <aside className="hidden lg:flex lg:flex-col w-72 shrink-0 rounded-2xl bg-[#121215]/95 backdrop-blur-2xl border border-white/[0.07] overflow-hidden">
          <div className="px-4 pt-4 pb-3 flex items-center justify-between border-b border-white/[0.06]">
            <button
              type="button"
              onClick={() => setActiveTab('library')}
              className="flex items-center gap-2.5 text-neutral-200 hover:text-white transition cursor-pointer"
            >
              <Library className="w-5 h-5 text-neutral-300" />
              <span className="font-bold text-sm">Your Library</span>
            </button>
            <span className="text-[11px] font-medium text-neutral-400 tabular-nums">
              {likedTracks.length + SIDEBAR_PLAYLISTS.length} items
            </span>
          </div>

          <div className="flex-1 overflow-y-auto p-2 space-y-1 hide-scrollbar">
            {/* Pinned Liked Songs Card */}
            <button
              type="button"
              onClick={() => setActiveTab('library')}
              className={`w-full flex items-center gap-3 p-2 rounded-xl transition cursor-pointer text-left ${
                activeTab === 'library'
                  ? 'bg-white/[0.12] ring-1 ring-white/15'
                  : 'hover:bg-white/[0.06]'
              }`}
            >
              <div className="w-12 h-12 rounded-lg bg-gradient-to-br from-[#450af5] via-[#7c3aed] to-[#c4efd9] flex items-center justify-center shrink-0 shadow-md">
                <Heart className="w-5 h-5 fill-white text-white" />
              </div>
              <div className="min-w-0 flex-1">
                <p
                  className={`text-sm font-semibold truncate ${
                    activeTab === 'library' ? 'text-[#1ED760]' : 'text-white'
                  }`}
                >
                  Liked Songs
                </p>
                <p className="text-xs text-neutral-400 truncate tabular-nums">
                  Playlist · {likedTracks.length} songs
                </p>
              </div>
            </button>

            {/* Curated Mixes in Spotify Library Row Format */}
            {SIDEBAR_PLAYLISTS.map((pl, idx) => {
              const isSelected = browseCategory === pl.category && activeTab === 'search';
              const thumb =
                idx === 0
                  ? romantic[0]?.image
                  : idx === 1
                  ? punjabi[0]?.image
                  : idx === 2
                  ? party[0]?.image
                  : trending[idx % Math.max(1, trending.length)]?.image || quickPicks[0]?.image;
              return (
                <button
                  key={pl.category}
                  type="button"
                  onClick={() => openBrowseCategory(pl.category)}
                  className={`w-full flex items-center gap-3 p-2 rounded-xl transition cursor-pointer text-left ${
                    isSelected
                      ? 'bg-white/[0.12] ring-1 ring-white/15'
                      : 'hover:bg-white/[0.06]'
                  }`}
                >
                  <TrackCover
                    src={thumb || ''}
                    alt={pl.label}
                    className="w-12 h-12 rounded-lg shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <p
                      className={`text-sm font-semibold truncate ${
                        isSelected ? 'text-[#1ED760]' : 'text-white'
                      }`}
                    >
                      {pl.label}
                    </p>
                    <p className="text-xs text-neutral-400 truncate">
                      Mix · {pl.subtitle}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </aside>

        {/* CENTER STAGE: Spotify Content + Apple Music Ambient Backdrop */}
        <div className="flex-1 min-w-0 lg:rounded-2xl bg-[#121215] lg:border lg:border-white/[0.07] relative overflow-y-auto hide-scrollbar">
          {/* Cinematic Apple-Style Living Backdrop Bleed */}
          <div className="pointer-events-none absolute inset-x-0 top-0 h-[420px] overflow-hidden z-0">
            {activeStageImage ? (
              <img
                src={activeStageImage}
                alt=""
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover scale-125 blur-[95px] opacity-30 saturate-150 transition-all duration-700"
              />
            ) : (
              <div className="w-full h-full bg-gradient-to-b from-[#14532d]/40 to-transparent" />
            )}
            <div className="absolute inset-0 bg-gradient-to-b from-black/20 via-[#121215]/75 to-[#121215]" />
          </div>

          {/* Mobile Compact Apple Glass Header */}
          <header className="sticky top-0 z-30 bg-[#121215]/70 backdrop-blur-2xl backdrop-saturate-150 px-4 py-2.5 border-b border-white/[0.08] lg:hidden">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={onBackToHub}
                  className="w-10 h-10 rounded-full bg-white/[0.1] hover:bg-white/[0.18] border border-white/[0.16] shadow-[inset_0_1px_0_rgba(255,255,255,0.2)] text-white flex items-center justify-center transition active:scale-95 cursor-pointer"
                  title="Back to Hub"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
                <div className="flex items-center gap-2">
                  <span className="w-7 h-7 rounded-full bg-[#1ED760] flex items-center justify-center text-black shadow-md shadow-[#1ED760]/25">
                    <Music2 className="w-3.5 h-3.5 stroke-[2.5]" />
                  </span>
                  <span className="font-bold tracking-tight text-sm whitespace-nowrap">
                    Spotify
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setActiveTab('search')}
                  className="w-10 h-10 rounded-full bg-white/[0.1] hover:bg-white/[0.18] border border-white/[0.16] shadow-[inset_0_1px_0_rgba(255,255,255,0.2)] flex items-center justify-center text-white transition active:scale-95 cursor-pointer"
                  aria-label="Search"
                >
                  <Search className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('library')}
                  className="w-10 h-10 rounded-full bg-gradient-to-br from-[#1ED760] to-[#0f766e] border border-white/25 text-black font-extrabold text-xs flex items-center justify-center shadow-md active:scale-95 transition cursor-pointer"
                  title="Your Library"
                >
                  P
                </button>
              </div>
            </div>
          </header>

          {/* Main Scroll Content */}
          <main className="relative z-10 max-w-6xl mx-auto px-4 sm:px-6 pt-5 pb-10 space-y-8">
            <AnimatePresence mode="wait">
              {activeTab === 'home' && (
                <motion.div
                  key="home"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.2 }}
                  className="space-y-8"
                >
                  {/* Sticky Mood Filter Chips (Spotify Top Bar Style + Apple Frosted Pill) */}
                  <div className="flex items-center gap-2 overflow-x-auto hide-scrollbar pb-1">
                    {MOODS.map((mood) => {
                      const active = activeMood === mood;
                      return (
                        <button
                          key={mood}
                          type="button"
                          onClick={() => setActiveMood(mood)}
                          className={`px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 transition cursor-pointer ${
                            active
                              ? 'bg-white text-black shadow-sm'
                              : 'bg-white/[0.1] hover:bg-white/[0.18] backdrop-blur-md text-neutral-100'
                          }`}
                        >
                          {mood}
                        </button>
                      );
                    })}
                  </div>

                  {/* Spotify Greeting + 2x3 / 2x4 Compact Quick Access Grid */}
                  <section className="space-y-4">
                    <div className="flex items-end justify-between gap-4">
                      <div>
                        <p className="text-xs font-medium text-neutral-300/80 mb-1">
                          Lossless · 320kbps Audio
                        </p>
                        <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight text-white">
                          {greeting}
                        </h1>
                      </div>
                      {quickPicks.length > 0 && (
                        <button
                          type="button"
                          onClick={() => playTrack(quickPicks[0], quickPicks)}
                          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#1ED760] hover:bg-[#3be477] text-black text-xs font-bold transition hover:scale-[1.03] active:scale-95 cursor-pointer shadow-lg shadow-[#1ED760]/20 whitespace-nowrap shrink-0"
                        >
                          <Play className="w-3.5 h-3.5 fill-black" />
                          Play Mix
                        </button>
                      )}
                    </div>

                    {!loading && quickPicks.length > 0 && (
                      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-2.5">
                        {quickPicks.slice(0, 8).map((t) => {
                          const isCurr = currentTrack?.id === t.id;
                          return (
                            <button
                              key={`qa-${t.id}`}
                              type="button"
                              onClick={() => playTrack(t, quickPicks)}
                              className={`group flex items-center gap-3 rounded-lg overflow-hidden pr-2.5 transition cursor-pointer text-left backdrop-blur-xl ${
                                isCurr
                                  ? 'bg-white/[0.2] ring-1 ring-[#1ED760]/50'
                                  : 'bg-white/[0.08] hover:bg-white/[0.16]'
                              }`}
                            >
                              <TrackCover
                                src={t.image}
                                alt={t.title}
                                className="w-12 h-12 sm:w-14 sm:h-14 shrink-0"
                              />
                              <div className="min-w-0 flex-1">
                                <p
                                  className={`text-xs sm:text-[13px] font-bold truncate ${
                                    isCurr ? 'text-[#1ED760]' : 'text-white'
                                  }`}
                                >
                                  {t.title}
                                </p>
                                <p className="text-[11px] text-neutral-300/80 truncate hidden sm:block">
                                  {t.artist}
                                </p>
                              </div>
                              <div
                                className={`w-8 h-8 rounded-full bg-[#1ED760] text-black flex items-center justify-center transition shrink-0 shadow-lg ${
                                  isCurr && isPlaying
                                    ? 'opacity-100 scale-100'
                                    : 'opacity-0 scale-90 group-hover:opacity-100 group-hover:scale-100'
                                }`}
                              >
                                {isCurr && isPlaying ? (
                                  <Pause className="w-3.5 h-3.5 fill-black" />
                                ) : (
                                  <Play className="w-3.5 h-3.5 fill-black ml-0.5" />
                                )}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </section>

                  {/* Apple Music-Inspired Cinematic Hero Feature Card */}
                  {!loading && trending[0] && activeMood === 'All' && (
                    <section className="relative rounded-2xl overflow-hidden bg-[#18181c] border border-white/[0.08] shadow-2xl">
                      <div className="absolute inset-0">
                        <img
                          src={trending[0].image}
                          alt={trending[0].title}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover scale-110 blur-2xl opacity-45 saturate-150"
                        />
                        <div className="absolute inset-0 bg-gradient-to-r from-black/85 via-black/60 to-black/30" />
                      </div>
                      <div className="relative z-10 p-5 sm:p-7 flex flex-col sm:flex-row sm:items-center gap-5 sm:gap-7">
                        <TrackCover
                          src={trending[0].image}
                          alt={trending[0].title}
                          className="w-28 h-28 sm:w-36 sm:h-36 rounded-xl shadow-2xl ring-1 ring-white/15 shrink-0"
                        />
                        <div className="min-w-0 flex-1 space-y-2.5">
                          <p className="text-xs font-semibold text-[#1ED760]">
                            Featured Spotlight · Top Chart
                          </p>
                          <h2 className="text-xl sm:text-3xl font-extrabold tracking-tight text-white truncate">
                            {trending[0].title}
                          </h2>
                          <p className="text-xs sm:text-sm text-neutral-300 truncate">
                            {trending[0].artist}
                            {trending[0].album ? ` · ${trending[0].album}` : ''}
                          </p>
                          <div className="flex items-center gap-2.5 pt-1">
                            <button
                              type="button"
                              onClick={() => playTrack(trending[0], trending)}
                              className="px-5 py-2.5 rounded-full bg-white hover:bg-neutral-200 text-black text-xs font-bold inline-flex items-center gap-2 transition active:scale-95 cursor-pointer"
                            >
                              {currentTrack?.id === trending[0].id && isPlaying ? (
                                <>
                                  <Pause className="w-3.5 h-3.5 fill-black" />
                                  Pause
                                </>
                              ) : (
                                <>
                                  <Play className="w-3.5 h-3.5 fill-black" />
                                  Listen Now
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => toggleLike(trending[0])}
                              className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 backdrop-blur-md flex items-center justify-center transition cursor-pointer"
                              aria-label="Save spotlight track"
                            >
                              <Heart
                                className={`w-4 h-4 ${
                                  isLiked(trending[0].id)
                                    ? 'fill-[#1ED760] text-[#1ED760]'
                                    : 'text-white'
                                }`}
                              />
                            </button>
                          </div>
                        </div>
                      </div>
                    </section>
                  )}

                  {/* Mood Filtered Results */}
                  {activeMood !== 'All' && (
                    <section className="space-y-3">
                      <div className="flex items-center justify-between">
                        <h2 className="text-xl font-extrabold tracking-tight text-white">
                          {activeMood} Mix
                        </h2>
                        {moodTracks.length > 0 && (
                          <button
                            type="button"
                            onClick={() => playTrack(moodTracks[0], moodTracks)}
                            className="text-xs font-bold text-[#1ED760] hover:underline cursor-pointer"
                          >
                            Play all
                          </button>
                        )}
                      </div>
                      {loadingMood ? (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                          {Array.from({ length: 6 }).map((_, i) => (
                            <div key={i} className="h-16 rounded-xl bg-white/5 animate-pulse" />
                          ))}
                        </div>
                      ) : (
                        <div className="space-y-1">
                          {moodTracks.slice(0, 14).map((t, idx) => (
                            <TrackRow
                              key={t.id}
                              index={idx + 1}
                              track={t}
                              active={currentTrack?.id === t.id}
                              playing={isPlaying && currentTrack?.id === t.id}
                              liked={isLiked(t.id)}
                              onPlay={() => playTrack(t, moodTracks)}
                              onLike={() => toggleLike(t)}
                            />
                          ))}
                        </div>
                      )}
                    </section>
                  )}

                  {/* Horizontal Spotify Album / Mix Shelves */}
                  <AlbumShelf
                    title="Made For You"
                    tracks={trending}
                    currentId={currentTrack?.id}
                    isPlaying={isPlaying}
                    onPlay={(t) => playTrack(t, trending)}
                    onSeeAll={() => openBrowseCategory('Trending')}
                  />

                  <AlbumShelf
                    title="Romantic & Arijit Hits"
                    tracks={romantic}
                    currentId={currentTrack?.id}
                    isPlaying={isPlaying}
                    onPlay={(t) => playTrack(t, romantic)}
                    onSeeAll={() => openBrowseCategory('Romantic')}
                  />

                  <AlbumShelf
                    title="Punjabi Bangers"
                    tracks={punjabi}
                    currentId={currentTrack?.id}
                    isPlaying={isPlaying}
                    onPlay={(t) => playTrack(t, punjabi)}
                    onSeeAll={() => openBrowseCategory('Punjabi')}
                  />

                  <AlbumShelf
                    title="Party & Dance Mix"
                    tracks={party}
                    currentId={currentTrack?.id}
                    isPlaying={isPlaying}
                    onPlay={(t) => playTrack(t, party)}
                    onSeeAll={() => openBrowseCategory('Party')}
                  />

                  {/* Top Tracks List (Spotify Track Table Style) */}
                  <section className="space-y-3">
                    <div className="flex items-center justify-between">
                      <h2 className="text-xl font-extrabold tracking-tight text-white">
                        Popular Right Now
                      </h2>
                      <button
                        type="button"
                        onClick={() => setShowAllQuickPicks((v) => !v)}
                        className="text-xs font-semibold text-neutral-400 hover:text-white cursor-pointer"
                      >
                        {showAllQuickPicks ? 'Show less' : 'Show all'}
                      </button>
                    </div>

                    {loading ? (
                      <div className="space-y-2">
                        {Array.from({ length: 6 }).map((_, i) => (
                          <div key={i} className="h-14 rounded-xl bg-white/5 animate-pulse" />
                        ))}
                      </div>
                    ) : (
                      <div className="space-y-1">
                        {(showAllQuickPicks ? [...quickPicks, ...trending.slice(8)] : quickPicks).map(
                          (t, idx) => (
                            <TrackRow
                              key={`pop-${t.id}`}
                              index={idx + 1}
                              track={t}
                              active={currentTrack?.id === t.id}
                              playing={isPlaying && currentTrack?.id === t.id}
                              liked={isLiked(t.id)}
                              onPlay={() => playTrack(t, quickPicks)}
                              onLike={() => toggleLike(t)}
                            />
                          )
                        )}
                      </div>
                    )}
                  </section>
                </motion.div>
              )}

              {activeTab === 'search' && (
                <motion.div
                  key="search"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.2 }}
                  className="space-y-6"
                >
                  {/* Mobile Search Bar */}
                  <div className="flex items-center gap-2.5 lg:hidden">
                    <div className="relative flex-1">
                      <Search className="w-4 h-4 text-neutral-400 absolute left-4 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => {
                          setSearchQuery(e.target.value);
                          setBrowseCategory(null);
                        }}
                        placeholder="What do you want to play?"
                        className="w-full pl-11 pr-10 py-3 rounded-full bg-white/[0.1] backdrop-blur-xl border border-white/10 text-sm text-white placeholder-neutral-400 focus:outline-none focus:border-white/30"
                      />
                      {searchQuery && (
                        <button
                          type="button"
                          onClick={() => setSearchQuery('')}
                          className="absolute right-3.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-white cursor-pointer"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>

                  {searchQuery.trim() ? (
                    <div className="space-y-3">
                      <h2 className="text-xl font-extrabold">
                        {searching ? 'Searching tracks...' : `Songs matching "${searchQuery}"`}
                      </h2>
                      <div className="space-y-1">
                        {searchResults.map((t, idx) => (
                          <TrackRow
                            key={t.id}
                            index={idx + 1}
                            track={t}
                            active={currentTrack?.id === t.id}
                            playing={isPlaying && currentTrack?.id === t.id}
                            liked={isLiked(t.id)}
                            onPlay={() => playTrack(t, searchResults)}
                            onLike={() => toggleLike(t)}
                          />
                        ))}
                      </div>
                    </div>
                  ) : browseCategory ? (
                    <div className="space-y-6">
                      {/* Spotify Playlist / Genre Hero Header */}
                      <div className="flex flex-col sm:flex-row sm:items-end gap-5 pb-4 border-b border-white/[0.08]">
                        <TrackCover
                          src={browseTracks[0]?.image || ''}
                          alt={browseCategory}
                          className="w-36 h-36 sm:w-44 sm:h-44 rounded-2xl shadow-2xl ring-1 ring-white/15 shrink-0"
                        />
                        <div className="space-y-2 min-w-0 flex-1">
                          <p className="text-xs font-semibold text-neutral-300">Playlist</p>
                          <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-white">
                            {browseCategory}
                          </h1>
                          <p className="text-xs text-neutral-300 tabular-nums">
                            PRIMEFLIX Audio · {browseTracks.length} songs
                          </p>
                          <div className="flex items-center gap-3 pt-2">
                            {browseTracks.length > 0 && (
                              <button
                                type="button"
                                onClick={() => playTrack(browseTracks[0], browseTracks)}
                                className="w-12 h-12 rounded-full bg-[#1ED760] hover:bg-[#3be477] text-black flex items-center justify-center shadow-xl hover:scale-105 transition cursor-pointer"
                                aria-label="Play playlist"
                              >
                                <Play className="w-5 h-5 fill-black ml-0.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setBrowseCategory(null)}
                              className="px-4 py-2 rounded-full bg-white/10 hover:bg-white/20 text-xs font-semibold text-white transition cursor-pointer"
                            >
                              Browse all
                            </button>
                          </div>
                        </div>
                      </div>

                      {loadingBrowse ? (
                        <div className="space-y-2">
                          {Array.from({ length: 8 }).map((_, i) => (
                            <div key={i} className="h-14 rounded-xl bg-white/5 animate-pulse" />
                          ))}
                        </div>
                      ) : (
                        <div className="space-y-1">
                          <div className="hidden sm:flex items-center justify-between px-3 pb-2 text-xs font-medium text-neutral-400 border-b border-white/[0.06]">
                            <div className="flex items-center gap-4">
                              <span className="w-6 text-center">#</span>
                              <span>Title</span>
                            </div>
                            <Clock className="w-4 h-4 mr-14" />
                          </div>
                          {browseTracks.map((t, idx) => (
                            <TrackRow
                              key={t.id}
                              index={idx + 1}
                              track={t}
                              active={currentTrack?.id === t.id}
                              playing={isPlaying && currentTrack?.id === t.id}
                              liked={isLiked(t.id)}
                              onPlay={() => playTrack(t, browseTracks)}
                              onLike={() => toggleLike(t)}
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-4">
                      <h2 className="text-xl font-extrabold tracking-tight">Browse all</h2>
                      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3.5">
                        {BROWSE_CARDS.map((card) => (
                          <motion.button
                            key={card.title}
                            whileHover={{ scale: 1.02 }}
                            whileTap={{ scale: 0.98 }}
                            type="button"
                            onClick={() => openBrowseCategory(card.title)}
                            className={`relative h-32 rounded-xl bg-gradient-to-br ${card.bg} p-4 text-left overflow-hidden transition cursor-pointer border border-white/10 flex flex-col justify-between shadow-lg`}
                          >
                            <div>
                              <p className="text-lg font-extrabold text-white">{card.title}</p>
                              <p className="text-xs text-white/75 mt-0.5">{card.subtitle}</p>
                            </div>
                            <Disc3 className="w-16 h-16 text-white/15 rotate-12 absolute -bottom-3 -right-3" />
                          </motion.button>
                        ))}
                      </div>
                    </div>
                  )}
                </motion.div>
              )}

              {activeTab === 'library' && (
                <motion.div
                  key="library"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.2 }}
                  className="space-y-6"
                >
                  {/* Spotify Liked Songs Header */}
                  <div className="flex flex-col sm:flex-row sm:items-end gap-5 pb-5 border-b border-white/[0.08]">
                    <div className="w-36 h-36 sm:w-44 sm:h-44 rounded-2xl bg-gradient-to-br from-[#450af5] via-[#7c3aed] to-[#c4efd9] flex items-center justify-center shadow-2xl shrink-0">
                      <Heart className="w-16 h-16 fill-white text-white" />
                    </div>
                    <div className="space-y-2 flex-1">
                      <p className="text-xs font-semibold text-neutral-300">Playlist</p>
                      <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight">
                        Liked Songs
                      </h1>
                      <p className="text-xs text-neutral-300 tabular-nums">
                        Your collection · {likedTracks.length} songs
                      </p>
                      {likedTracks.length > 0 && (
                        <div className="pt-2">
                          <button
                            type="button"
                            onClick={() => playTrack(likedTracks[0], likedTracks)}
                            className="w-12 h-12 rounded-full bg-[#1ED760] hover:bg-[#3be477] text-black flex items-center justify-center shadow-xl hover:scale-105 transition cursor-pointer"
                            aria-label="Play Liked Songs"
                          >
                            <Play className="w-5 h-5 fill-black ml-0.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  {likedTracks.length === 0 ? (
                    <div className="rounded-2xl bg-white/[0.04] border border-white/[0.08] p-12 text-center">
                      <Heart className="w-10 h-10 text-neutral-500 mx-auto mb-3" />
                      <p className="text-sm font-semibold text-neutral-200">
                        Songs you like will appear here
                      </p>
                      <p className="text-xs text-neutral-400 mt-1">
                        Save songs by tapping the heart icon.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-1">
                      {likedTracks.map((t, idx) => (
                        <TrackRow
                          key={t.id}
                          index={idx + 1}
                          track={t}
                          active={currentTrack?.id === t.id}
                          playing={isPlaying && currentTrack?.id === t.id}
                          liked
                          onPlay={() => playTrack(t, likedTracks)}
                          onLike={() => toggleLike(t)}
                        />
                      ))}
                    </div>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </main>
        </div>

        {/* RIGHT PANE: Apple-Inspired Cinematic Now Playing View (Spotify Right Panel) */}
        {rightPanelOpen && (
          <aside className="hidden xl:flex xl:flex-col w-80 shrink-0 rounded-2xl bg-[#121215]/95 backdrop-blur-2xl border border-white/[0.07] p-4 overflow-y-auto hide-scrollbar relative">
            <div className="flex items-center justify-between mb-4">
              <span className="text-xs font-bold text-neutral-200">Now Playing</span>
              <button
                type="button"
                onClick={() => setRightPanelOpen(false)}
                className="p-1.5 rounded-full hover:bg-white/10 text-neutral-400 hover:text-white cursor-pointer"
                title="Hide Now Playing"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {currentTrack ? (
              <div className="space-y-5">
                <div className="relative group cursor-pointer" onClick={openFullscreenPlayer}>
                  <img
                    src={currentTrack.image}
                    alt=""
                    referrerPolicy="no-referrer"
                    className="absolute inset-4 blur-2xl opacity-50 scale-105 rounded-2xl pointer-events-none"
                  />
                  <TrackCover
                    src={currentTrack.image}
                    alt={currentTrack.title}
                    className="relative z-10 w-full aspect-square rounded-2xl shadow-2xl ring-1 ring-white/15"
                  />
                </div>

                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={openFullscreenPlayer}
                      className="text-lg font-extrabold text-white hover:underline truncate block text-left w-full cursor-pointer"
                    >
                      {currentTrack.title}
                    </button>
                    <p className="text-xs text-neutral-400 truncate mt-0.5">
                      {currentTrack.artist}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => toggleLike(currentTrack)}
                    className="p-2 rounded-full hover:bg-white/10 text-neutral-300 cursor-pointer shrink-0"
                    aria-label="Like current track"
                  >
                    <Heart
                      className={`w-4 h-4 ${
                        isLiked(currentTrack.id) ? 'fill-[#1ED760] text-[#1ED760]' : ''
                      }`}
                    />
                  </button>
                </div>

                {/* Next in Queue Card */}
                {nextInQueue && (
                  <div className="rounded-xl bg-white/[0.05] border border-white/[0.06] p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-neutral-200">Next in queue</span>
                      <button
                        type="button"
                        onClick={() => setQueueOpen(true)}
                        className="text-xs font-semibold text-neutral-400 hover:text-white cursor-pointer"
                      >
                        Open queue
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => playTrack(nextInQueue)}
                      className="w-full flex items-center gap-3 p-1.5 -mx-1.5 rounded-lg hover:bg-white/[0.06] text-left transition cursor-pointer"
                    >
                      <TrackCover
                        src={nextInQueue.image}
                        alt={nextInQueue.title}
                        className="w-10 h-10 rounded-md shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold text-white truncate">
                          {nextInQueue.title}
                        </p>
                        <p className="text-[11px] text-neutral-400 truncate">
                          {nextInQueue.artist}
                        </p>
                      </div>
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center text-center px-4 py-12">
                <div className="w-16 h-16 rounded-2xl bg-white/[0.05] border border-white/[0.08] flex items-center justify-center mb-3">
                  <Music2 className="w-7 h-7 text-neutral-400" />
                </div>
                <p className="text-sm font-bold text-neutral-200">Nothing playing yet</p>
                <p className="text-xs text-neutral-400 mt-1">
                  Tap any song or playlist to start streaming in crisp audio.
                </p>
              </div>
            )}
          </aside>
        )}
      </div>

      {/* Queue Floating Drawer */}
      <AnimatePresence>
        {queueOpen && (
          <motion.div
            initial={{ opacity: 0, y: 12, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.97 }}
            className="fixed right-4 bottom-36 lg:bottom-24 z-50 w-80 max-w-[calc(100vw-2rem)] max-h-[60vh] rounded-2xl bg-[#18181e]/85 backdrop-blur-3xl border border-white/20 shadow-[0_24px_48px_rgba(0,0,0,0.75)] p-4 flex flex-col"
          >
            <div className="flex items-center justify-between pb-3 border-b border-white/10">
              <span className="text-sm font-bold text-white tabular-nums">
                Play Queue ({queue.length})
              </span>
              <button
                type="button"
                onClick={() => setQueueOpen(false)}
                className="text-neutral-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="overflow-y-auto pt-2 space-y-1 hide-scrollbar">
              {queue.map((t) => (
                <button
                  key={`q-${t.id}`}
                  type="button"
                  onClick={() => playTrack(t)}
                  className={`w-full flex items-center gap-2.5 p-2 rounded-xl text-left transition cursor-pointer ${
                    currentTrack?.id === t.id
                      ? 'bg-white/[0.12] text-[#1ED760]'
                      : 'hover:bg-white/[0.06] text-white'
                  }`}
                >
                  <TrackCover src={t.image} alt={t.title} className="w-10 h-10 rounded-lg shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold truncate">{t.title}</p>
                    <p className="text-[11px] text-neutral-400 truncate">{t.artist}</p>
                  </div>
                </button>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* APPLE MUSIC-INSPIRED CINEMATIC FULLSCREEN NOW PLAYING SHEET */}
      <AnimatePresence>
        {playerExpanded && currentTrack && (
          <motion.div
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', damping: 32, stiffness: 300 }}
            className="fixed inset-0 z-50 bg-[#08080a] flex flex-col justify-between p-5 sm:p-8 overflow-y-auto"
          >
            {/* Living Fluid Ambient Artwork Background */}
            <div className="pointer-events-none fixed inset-0 overflow-hidden z-0">
              <img
                src={currentTrack.image}
                alt=""
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover scale-150 blur-[100px] opacity-55 saturate-150 transition-all duration-700"
              />
              <div className="absolute inset-0 bg-gradient-to-b from-black/45 via-black/40 to-black/80" />
            </div>

            {/* Sheet Top Grabber & Controls */}
            <div className="relative z-10 max-w-lg w-full mx-auto space-y-3">
              <div className="w-10 h-1 rounded-full bg-white/30 mx-auto sm:hidden" />
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => {
                    if (window.location.hash.toLowerCase().startsWith('#/spotify/player')) {
                      window.history.back();
                    } else {
                      setPlayerExpanded(false);
                    }
                  }}
                  className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 backdrop-blur-md flex items-center justify-center cursor-pointer transition"
                  aria-label="Close player"
                >
                  <ChevronDown className="w-5 h-5" />
                </button>

                <div className="flex items-center gap-1 p-1 rounded-full bg-white/10 backdrop-blur-md">
                  <button
                    type="button"
                    onClick={() => setFullPlayerView('cover')}
                    className={`px-3.5 py-1 rounded-full text-xs font-semibold transition cursor-pointer ${
                      fullPlayerView === 'cover'
                        ? 'bg-white text-black'
                        : 'text-white/80 hover:text-white'
                    }`}
                  >
                    Artwork
                  </button>
                  <button
                    type="button"
                    onClick={() => setFullPlayerView('queue')}
                    className={`px-3.5 py-1 rounded-full text-xs font-semibold transition cursor-pointer ${
                      fullPlayerView === 'queue'
                        ? 'bg-white text-black'
                        : 'text-white/80 hover:text-white'
                    }`}
                  >
                    Up Next
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => toggleLike(currentTrack)}
                  className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 backdrop-blur-md flex items-center justify-center cursor-pointer transition"
                  aria-label="Like track"
                >
                  <Heart
                    className={`w-4 h-4 ${
                      isLiked(currentTrack.id) ? 'fill-[#1ED760] text-[#1ED760]' : 'text-white'
                    }`}
                  />
                </button>
              </div>
            </div>

            {/* Center Artwork or Up Next Queue */}
            <div className="relative z-10 max-w-md w-full mx-auto my-auto py-5 space-y-6">
              {fullPlayerView === 'cover' ? (
                <motion.div
                  animate={{ scale: isPlaying ? 1 : 0.92 }}
                  transition={{ type: 'spring', stiffness: 260, damping: 24 }}
                  className="relative"
                >
                  <TrackCover
                    src={currentTrack.image}
                    alt={currentTrack.title}
                    className="w-full aspect-square rounded-3xl shadow-[0_30px_70px_rgba(0,0,0,0.7)] ring-1 ring-white/20"
                  />
                </motion.div>
              ) : (
                <div className="h-[340px] rounded-3xl bg-black/35 backdrop-blur-2xl border border-white/15 p-3 overflow-y-auto space-y-1 hide-scrollbar">
                  {queue.map((t) => (
                    <button
                      key={`fp-q-${t.id}`}
                      type="button"
                      onClick={() => playTrack(t)}
                      className={`w-full flex items-center gap-3 p-2 rounded-xl text-left transition cursor-pointer ${
                        currentTrack.id === t.id
                          ? 'bg-white/15 text-[#1ED760]'
                          : 'hover:bg-white/10 text-white'
                      }`}
                    >
                      <TrackCover
                        src={t.image}
                        alt={t.title}
                        className="w-11 h-11 rounded-lg shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-bold truncate">{t.title}</p>
                        <p className="text-xs text-neutral-300 truncate">{t.artist}</p>
                      </div>
                    </button>
                  ))}
                </div>
              )}

              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="text-2xl font-extrabold tracking-tight text-white truncate">
                    {currentTrack.title}
                  </h2>
                  <p className="text-sm text-white/75 truncate mt-0.5">
                    {currentTrack.artist}
                    {currentTrack.album ? ` — ${currentTrack.album}` : ''}
                  </p>
                </div>
              </div>

              {/* Apple-Style Sleek Scrubber */}
              <div className="space-y-2">
                <input
                  type="range"
                  min={0}
                  max={effectiveDuration}
                  value={currentTime}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    if (audioRef.current) audioRef.current.currentTime = val;
                    setCurrentTime(val);
                  }}
                  className="w-full accent-white cursor-pointer h-1.5"
                />
                <div className="flex justify-between text-xs font-mono-id tabular-nums text-white/70">
                  <span>{formatDuration(currentTime)}</span>
                  <span>-{formatDuration(Math.max(0, effectiveDuration - currentTime))}</span>
                </div>
              </div>

              {/* Tactile Transport Controls */}
              <div className="flex items-center justify-between gap-4 pt-1">
                <button
                  type="button"
                  onClick={() => setShuffle((s) => !s)}
                  className={`p-2.5 rounded-full cursor-pointer transition ${
                    shuffle ? 'text-[#1ED760] bg-white/10' : 'text-white/70 hover:text-white'
                  }`}
                  title="Shuffle"
                >
                  <Shuffle className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  onClick={playPrev}
                  className="p-2 text-white hover:scale-110 transition cursor-pointer"
                  aria-label="Previous"
                >
                  <SkipBack className="w-8 h-8 fill-white" />
                </button>
                <button
                  type="button"
                  onClick={togglePlayPause}
                  className="w-18 h-18 rounded-full bg-white text-black flex items-center justify-center shadow-2xl hover:scale-105 active:scale-95 transition cursor-pointer"
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                >
                  {isBuffering ? (
                    <Loader2 className="w-8 h-8 animate-spin text-black" />
                  ) : isPlaying ? (
                    <Pause className="w-8 h-8 fill-black" />
                  ) : (
                    <Play className="w-8 h-8 fill-black ml-1" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => playNext(false)}
                  className="p-2 text-white hover:scale-110 transition cursor-pointer"
                  aria-label="Next"
                >
                  <SkipForward className="w-8 h-8 fill-white" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setRepeatMode((m) => (m === 'off' ? 'all' : m === 'all' ? 'one' : 'off'))
                  }
                  className={`p-2.5 rounded-full cursor-pointer transition ${
                    repeatMode !== 'off'
                      ? 'text-[#1ED760] bg-white/10'
                      : 'text-white/70 hover:text-white'
                  }`}
                  title={`Repeat: ${repeatMode}`}
                >
                  {repeatMode === 'one' ? (
                    <Repeat1 className="w-5 h-5" />
                  ) : (
                    <Repeat className="w-5 h-5" />
                  )}
                </button>
              </div>
            </div>

            <div className="h-2" />
          </motion.div>
        )}
      </AnimatePresence>

      {/* PERSISTENT BOTTOM PLAYER: Apple Liquid Glass Floating Dock (Mobile) + 3-Zone Glass Bar (Desktop) */}
      <footer className="fixed lg:static bottom-0 inset-x-0 z-40 shrink-0 px-3 pb-[max(0.65rem,env(safe-area-inset-bottom))] pt-3 lg:pt-2 lg:px-2 lg:pb-2 pointer-events-none">
        {/* Soft Bottom Atmospheric Scrim on Mobile so floating glass capsules pop cleanly */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-36 bg-gradient-to-t from-black via-black/65 to-transparent lg:hidden" />

        <div className="relative flex flex-col gap-2 lg:block">
          {/* Player Dock: Floating Apple Liquid Glass Pill (Mobile) & 3-Zone Frosted Bar (Desktop) */}
          <div className="pointer-events-auto relative lg:h-20 rounded-[22px] lg:rounded-2xl bg-[#191920]/70 lg:bg-[#14141a]/78 backdrop-blur-3xl backdrop-saturate-[1.8] border border-white/[0.2] lg:border-white/[0.12] shadow-[0_14px_38px_rgba(0,0,0,0.7),inset_0_1px_0_rgba(255,255,255,0.24)] overflow-hidden">
            {/* Ambient Album Art Glow Inside Glass Capsule */}
            {currentTrack?.image && (
              <img
                src={currentTrack.image}
                alt=""
                referrerPolicy="no-referrer"
                className="pointer-events-none absolute inset-0 w-full h-full object-cover scale-150 blur-3xl opacity-25 saturate-150"
              />
            )}
            {/* Top Specular Glass Rim */}
            <div className="pointer-events-none absolute inset-x-5 top-0 h-px bg-gradient-to-r from-transparent via-white/40 to-transparent" />

            <div
              onClick={openFullscreenPlayer}
              className="relative z-10 h-full px-3 sm:px-4 py-1.5 lg:py-0 flex items-center justify-between gap-2.5 lg:gap-3 cursor-pointer"
            >
              {/* Left Track Info */}
              <div className="flex items-center gap-2.5 lg:gap-3 min-w-0 flex-1 lg:max-w-[30%]">
                {currentTrack ? (
                  <TrackCover
                    src={currentTrack.image}
                    alt={currentTrack.title}
                    className="w-10 h-10 lg:w-13 lg:h-13 rounded-xl shrink-0 shadow-lg ring-1 ring-white/20"
                  />
                ) : (
                  <div className="w-10 h-10 lg:w-13 lg:h-13 rounded-xl bg-white/[0.08] border border-white/15 flex items-center justify-center shrink-0">
                    <Music2 className="w-4 h-4 lg:w-5 lg:h-5 text-white/60" />
                  </div>
                )}
                <div className="min-w-0">
                  <p className="text-[13px] sm:text-sm font-bold text-white truncate leading-tight">
                    {currentTrack ? currentTrack.title : 'Pick a song to play'}
                  </p>
                  {currentTrack && (
                    <p className="text-[11px] sm:text-xs text-white/65 truncate leading-tight mt-0.5">
                      {currentTrack.artist}
                    </p>
                  )}
                </div>
                {currentTrack && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleLike(currentTrack);
                    }}
                    className="hidden sm:inline-flex w-9 h-9 rounded-full items-center justify-center hover:bg-white/10 text-neutral-300 hover:text-[#1ED760] transition cursor-pointer shrink-0"
                    aria-label="Like current track"
                  >
                    <Heart
                      className={`w-4 h-4 ${
                        isLiked(currentTrack.id) ? 'fill-[#1ED760] text-[#1ED760]' : ''
                      }`}
                    />
                  </button>
                )}
              </div>

              {/* Center Playback Controls + Desktop Scrubber */}
              <div
                className="flex flex-col items-center gap-1.5 shrink-0 lg:flex-1 lg:max-w-xl"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center gap-1.5 sm:gap-3.5">
                  <button
                    type="button"
                    onClick={() => setShuffle((s) => !s)}
                    className={`hidden lg:inline-flex w-8 h-8 rounded-full items-center justify-center cursor-pointer transition ${
                      shuffle
                        ? 'text-[#1ED760] bg-white/[0.12] border border-white/15'
                        : 'text-neutral-400 hover:text-white hover:bg-white/[0.08]'
                    }`}
                    title="Shuffle"
                  >
                    <Shuffle className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={playPrev}
                    className="hidden sm:inline-flex w-9 h-9 rounded-full items-center justify-center text-white/80 hover:text-white hover:bg-white/[0.1] active:scale-95 transition cursor-pointer"
                    title="Previous"
                  >
                    <SkipBack className="w-4 h-4 fill-current" />
                  </button>
                  <button
                    type="button"
                    onClick={togglePlayPause}
                    className="w-9 h-9 lg:w-9 lg:h-9 rounded-full bg-white text-black flex items-center justify-center hover:scale-105 active:scale-95 transition cursor-pointer shadow-[0_4px_16px_rgba(255,255,255,0.28)]"
                    aria-label={isPlaying ? 'Pause' : 'Play'}
                  >
                    {isBuffering ? (
                      <Loader2 className="w-4 h-4 animate-spin text-black" />
                    ) : isPlaying ? (
                      <Pause className="w-4 h-4 fill-black" />
                    ) : (
                      <Play className="w-4 h-4 fill-black ml-0.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => playNext(false)}
                    className="w-9 h-9 rounded-full flex items-center justify-center text-white/85 hover:text-white hover:bg-white/[0.1] active:scale-95 transition cursor-pointer"
                    title="Next"
                  >
                    <SkipForward className="w-4 h-4 fill-current" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setRepeatMode((m) => (m === 'off' ? 'all' : m === 'all' ? 'one' : 'off'))
                    }
                    className={`hidden lg:inline-flex w-8 h-8 rounded-full items-center justify-center cursor-pointer transition ${
                      repeatMode !== 'off'
                        ? 'text-[#1ED760] bg-white/[0.12] border border-white/15'
                        : 'text-neutral-400 hover:text-white hover:bg-white/[0.08]'
                    }`}
                    title={`Repeat: ${repeatMode}`}
                  >
                    {repeatMode === 'one' ? (
                      <Repeat1 className="w-3.5 h-3.5" />
                    ) : (
                      <Repeat className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>

                {/* Desktop Spotify Timeline Bar */}
                <div className="hidden lg:flex items-center gap-2.5 w-full">
                  <span className="text-[11px] font-mono-id tabular-nums text-neutral-300/80 w-9 text-right">
                    {formatDuration(currentTime)}
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={effectiveDuration}
                    value={currentTime}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      if (audioRef.current) audioRef.current.currentTime = val;
                      setCurrentTime(val);
                    }}
                    className="flex-1 accent-white hover:accent-[#1ED760] h-1 cursor-pointer"
                    aria-label="Seek track"
                  />
                  <span className="text-[11px] font-mono-id tabular-nums text-neutral-300/80 w-9">
                    {formatDuration(effectiveDuration)}
                  </span>
                </div>
              </div>

              {/* Right Controls (Desktop Queue, Now Playing Panel, Volume) */}
              <div
                className="hidden lg:flex items-center justify-end gap-1.5 lg:w-[30%]"
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  onClick={() => setRightPanelOpen((v) => !v)}
                  className={`w-8 h-8 rounded-full flex items-center justify-center cursor-pointer transition ${
                    rightPanelOpen
                      ? 'text-[#1ED760] bg-white/[0.12] border border-white/15'
                      : 'text-neutral-400 hover:text-white hover:bg-white/[0.08]'
                  }`}
                  title="Now Playing View"
                >
                  <PanelRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setQueueOpen((v) => !v)}
                  className={`w-8 h-8 rounded-full flex items-center justify-center cursor-pointer transition ${
                    queueOpen
                      ? 'text-[#1ED760] bg-white/[0.12] border border-white/15'
                      : 'text-neutral-400 hover:text-white hover:bg-white/[0.08]'
                  }`}
                  title="Queue"
                >
                  <ListMusic className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const nextMuted = !isMuted;
                    setIsMuted(nextMuted);
                    if (audioRef.current) audioRef.current.muted = nextMuted;
                  }}
                  className="w-8 h-8 rounded-full flex items-center justify-center text-neutral-300 hover:text-white hover:bg-white/[0.08] cursor-pointer transition"
                  title="Mute / Unmute"
                >
                  {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                </button>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={isMuted ? 0 : volume}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    setVolume(val);
                    setIsMuted(val === 0);
                    if (audioRef.current) {
                      audioRef.current.volume = val;
                      audioRef.current.muted = val === 0;
                    }
                  }}
                  className="w-24 accent-white hover:accent-[#1ED760] h-1 cursor-pointer ml-1"
                  aria-label="Volume"
                />
              </div>
            </div>

            {/* Mobile Hairline Progress at Capsule Bottom */}
            <div className="relative z-10 w-full h-[2px] bg-white/10 lg:hidden">
              <div
                className="h-full bg-white/90 transition-[width] duration-150"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>

          {/* Mobile Floating Apple Liquid Glass Bottom Navigation Pill */}
          <nav
            aria-label="Spotify Navigation"
            className="lg:hidden pointer-events-auto relative mx-auto w-full max-w-[336px] p-1 rounded-full bg-white/[0.09] backdrop-blur-3xl backdrop-saturate-[1.8] border border-white/[0.22] shadow-[0_16px_42px_rgba(0,0,0,0.78),inset_0_1px_0_rgba(255,255,255,0.28)] grid grid-cols-3 items-center"
          >
            {/* Top Specular Glass Arc */}
            <span className="pointer-events-none absolute inset-x-7 top-0 h-px bg-gradient-to-r from-transparent via-white/45 to-transparent" />
            {[
              { id: 'home' as SpotifyTab, label: 'Home', icon: Home },
              { id: 'search' as SpotifyTab, label: 'Search', icon: Search },
              { id: 'library' as SpotifyTab, label: 'Library', icon: Library },
            ].map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.id);
                    if (item.id === 'home') setBrowseCategory(null);
                  }}
                  className={`relative flex flex-col items-center justify-center min-h-[46px] px-2 py-1 rounded-full transition-colors duration-150 cursor-pointer whitespace-nowrap ${
                    active ? 'text-white' : 'text-white/60 hover:text-white/90'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="appleBottomTabGlassPill"
                      transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                      className="absolute inset-0 rounded-full bg-white/[0.17] border border-white/[0.24] shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_4px_14px_rgba(0,0,0,0.35)]"
                    />
                  )}
                  <Icon
                    className={`relative z-10 w-[19px] h-[19px] mb-0.5 transition-transform duration-150 ${
                      active ? 'scale-105 stroke-[2.25]' : 'stroke-[1.9]'
                    }`}
                  />
                  <span className="relative z-10 text-[10px] font-semibold tracking-tight leading-none">
                    {item.label}
                  </span>
                </button>
              );
            })}
          </nav>
        </div>
      </footer>
    </div>
  );
};

function TrackCover({ src, alt, className }: { src: string; alt: string; className?: string }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) {
    return (
      <div
        className={`bg-gradient-to-br from-[#1b2e22] to-[#111116] flex items-center justify-center ${
          className || ''
        }`}
      >
        <Music2 className="w-6 h-6 text-[#1ED760]/70" />
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      loading="lazy"
      onError={() => setFailed(true)}
      className={`object-cover bg-neutral-900 ${className || ''}`}
    />
  );
}

function AlbumShelf({
  title,
  tracks,
  currentId,
  isPlaying,
  onPlay,
  onSeeAll,
}: {
  title: string;
  tracks: MusicTrack[];
  currentId?: string;
  isPlaying: boolean;
  onPlay: (t: MusicTrack) => void;
  onSeeAll?: () => void;
}) {
  if (!tracks.length) return null;
  return (
    <section className="space-y-3.5">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onSeeAll}
          className="flex items-center gap-1 text-xl font-extrabold tracking-tight text-white hover:underline cursor-pointer"
        >
          <span>{title}</span>
          {onSeeAll && <ChevronRight className="w-4 h-4 text-neutral-400" />}
        </button>
        {onSeeAll && (
          <button
            type="button"
            onClick={onSeeAll}
            className="text-xs font-semibold text-neutral-400 hover:text-white cursor-pointer whitespace-nowrap"
          >
            Show all
          </button>
        )}
      </div>
      <div className="flex gap-3.5 overflow-x-auto hide-scrollbar pb-2">
        {tracks.map((t) => {
          const active = currentId === t.id;
          return (
            <button
              key={`${title}-${t.id}`}
              type="button"
              onClick={() => onPlay(t)}
              className="w-36 sm:w-44 shrink-0 text-left group p-2.5 -m-1 rounded-xl hover:bg-white/[0.07] transition cursor-pointer"
            >
              <div className="aspect-square rounded-xl overflow-hidden bg-neutral-900 mb-2.5 relative shadow-lg ring-1 ring-white/[0.08]">
                <TrackCover
                  src={t.image}
                  alt={t.title}
                  className="w-full h-full group-hover:scale-105 transition duration-300"
                />
                <div
                  className={`absolute bottom-2.5 right-2.5 w-11 h-11 rounded-full bg-[#1ED760] text-black flex items-center justify-center transition-all duration-200 shadow-xl ${
                    active
                      ? 'opacity-100 translate-y-0'
                      : 'opacity-0 translate-y-2 group-hover:opacity-100 group-hover:translate-y-0'
                  }`}
                >
                  {active && isPlaying ? (
                    <Pause className="w-5 h-5 fill-black" />
                  ) : (
                    <Play className="w-5 h-5 fill-black ml-0.5" />
                  )}
                </div>
              </div>
              <p
                className={`text-sm font-bold truncate ${
                  active ? 'text-[#1ED760]' : 'text-white'
                }`}
              >
                {t.title}
              </p>
              <p className="text-xs text-neutral-400 truncate mt-0.5">{t.artist}</p>
            </button>
          );
        })}
      </div>
    </section>
  );
}

function TrackRow({
  index,
  track,
  active,
  playing,
  liked,
  onPlay,
  onLike,
}: {
  index?: number;
  track: MusicTrack;
  active: boolean;
  playing: boolean;
  liked: boolean;
  onPlay: () => void;
  onLike: () => void;
}) {
  return (
    <div
      onClick={onPlay}
      className={`group flex items-center justify-between gap-3 px-3 py-2 rounded-xl transition cursor-pointer ${
        active ? 'bg-white/[0.12]' : 'hover:bg-white/[0.07]'
      }`}
    >
      <div className="flex items-center gap-3.5 min-w-0 flex-1">
        {typeof index === 'number' && (
          <div className="w-6 text-center shrink-0">
            <span
              className={`text-xs font-mono-id tabular-nums group-hover:hidden ${
                active ? 'text-[#1ED760] font-bold' : 'text-neutral-400'
              }`}
            >
              {playing ? '▶' : index}
            </span>
            <span className="hidden group-hover:inline-flex items-center justify-center text-white">
              {playing ? (
                <Pause className="w-3.5 h-3.5 fill-current" />
              ) : (
                <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
              )}
            </span>
          </div>
        )}
        <TrackCover src={track.image} alt={track.title} className="w-11 h-11 rounded-lg shrink-0" />
        <div className="min-w-0 flex-1">
          <p className={`text-sm font-semibold truncate ${active ? 'text-[#1ED760]' : 'text-white'}`}>
            {track.title}
          </p>
          <p className="text-xs text-neutral-400 truncate">
            {track.artist}
            {track.album ? ` · ${track.album}` : ''}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-3 shrink-0" onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          onClick={onLike}
          className={`p-2 cursor-pointer transition ${
            liked ? 'text-[#1ED760]' : 'text-neutral-400 opacity-70 group-hover:opacity-100 hover:text-white'
          }`}
          aria-label="Like song"
        >
          <Heart className={`w-4 h-4 ${liked ? 'fill-[#1ED760] text-[#1ED760]' : ''}`} />
        </button>
        <span className="text-xs font-mono-id tabular-nums text-neutral-400 w-10 text-right">
          {track.duration ? formatDuration(track.duration) : '—'}
        </span>
      </div>
    </div>
  );
}
