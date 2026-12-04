import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import { motion, AnimatePresence } from 'motion/react';
import {
  ArrowLeft,
  Captions,
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Download,
  LayoutGrid,
  Loader2,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Shield,
  ShieldCheck,
  SkipForward,
  SlidersHorizontal,
  Star,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { NetMovie } from '../types';
import { fetchJsonCached } from '../utils/apiCache';
import { hasActiveAccessKey } from '../utils/accessKey';
import {
  enterFullscreenLandscape,
  exitFullscreenLandscape,
} from '../utils/fullscreenRotate';
import {
  formatShortTime,
  getEpisodeProgress,
  getLastWatchedForShow,
  saveWatchProgress,
} from '../utils/watchProgress';

export function buildNetStreamsUrl(params: {
  tmdbId?: string;
  imdbId?: string;
  title?: string;
  isTv: boolean;
  season?: number;
  episode?: number;
}): string {
  const isTv = params.isTv;
  const qs = new URLSearchParams({
    tmdbId: params.tmdbId || '',
    imdbId: params.imdbId || '',
    title: params.title || '',
    type: isTv ? 'tv' : 'movie',
    ...(isTv ? { season: String(params.season || 1), episode: String(params.episode || 1) } : {}),
  });
  return `/api/net/streams?${qs.toString()}`;
}

interface NetPlayerViewProps {
  movie: NetMovie;
  related: NetMovie[];
  onBack: () => void;
  onSelectMovie: (m: NetMovie) => void;
  brandSuffix?: string;
  onSeasonChange?: (season: number) => void;
}

interface ResolvedStream {
  id: string;
  provider: string;
  scraper: string;
  label: string;
  quality: string;
  kind: 'hls' | 'video';
  playUrl: string;
  proxyUrl: string;
  score: number;
}

interface ResolvedSubtitle {
  id: string;
  label: string;
  language: string;
  url: string;
}

interface BackupServerOption {
  key: string;
  label: string;
  badge: string;
  supportsSandbox: boolean;
  requiresTmdb: boolean;
  buildUrl: (ids: {
    imdb: string;
    tmdb: string;
    isTv: boolean;
    season: number;
    episode: number;
  }) => string;
}

const BACKUP_SERVERS: BackupServerOption[] = [
  {
    key: 'vidlink',
    label: 'Server 2 (VidLink HD)',
    badge: 'HD',
    supportsSandbox: false,
    requiresTmdb: true,
    buildUrl: ({ tmdb, isTv, season, episode }) => {
      if (!tmdb) return '';
      return isTv
        ? `https://vidlink.pro/tv/${tmdb}/${season}/${episode}?primaryColor=E50914&secondaryColor=141414&iconColor=ffffff&autoplay=true&nextbutton=true`
        : `https://vidlink.pro/movie/${tmdb}?primaryColor=E50914&secondaryColor=141414&iconColor=ffffff&autoplay=true`;
    },
  },
  {
    key: 'multiaudio',
    label: 'Server 3 (Multi-Audio)',
    badge: 'MULTI',
    supportsSandbox: false,
    requiresTmdb: false,
    buildUrl: ({ imdb, tmdb, isTv, season, episode }) => {
      const id = tmdb || imdb;
      if (!id) return '';
      return isTv
        ? `https://vidsrc.wtf/api/2/tv/?id=${id}&s=${season}&e=${episode}&color=E50914`
        : `https://vidsrc.wtf/api/2/movie/?id=${id}&color=E50914`;
    },
  },
  {
    key: 'vidfast',
    label: 'Server 4 (VidFast 4K)',
    badge: '4K',
    supportsSandbox: false,
    requiresTmdb: true,
    buildUrl: ({ tmdb, isTv, season, episode }) => {
      if (!tmdb) return '';
      return isTv
        ? `https://vidfast.pro/tv/${tmdb}/${season}/${episode}?autoPlay=true&theme=E50914`
        : `https://vidfast.pro/movie/${tmdb}?autoPlay=true&theme=E50914`;
    },
  },
  {
    key: 'videasy',
    label: 'Server 5 (Videasy Clean)',
    badge: 'CLEAN',
    supportsSandbox: true,
    requiresTmdb: true,
    buildUrl: ({ tmdb, isTv, season, episode }) => {
      if (!tmdb) return '';
      return isTv
        ? `https://player.videasy.net/tv/${tmdb}/${season}/${episode}?color=E50914&nextEpisode=true`
        : `https://player.videasy.net/movie/${tmdb}?color=E50914`;
    },
  },
  {
    key: 'vidsrcwtf',
    label: 'Server 6 (Backup HD)',
    badge: 'FAST',
    supportsSandbox: false,
    requiresTmdb: false,
    buildUrl: ({ imdb, tmdb, isTv, season, episode }) => {
      const id = tmdb || imdb;
      if (!id) return '';
      return isTv
        ? `https://vidsrc.wtf/api/1/tv/?id=${id}&s=${season}&e=${episode}&color=E50914`
        : `https://vidsrc.wtf/api/1/movie/?id=${id}&color=E50914`;
    },
  },
];

function formatTime(secs: number): string {
  if (!Number.isFinite(secs) || secs < 0) return '0:00';
  const total = Math.floor(secs);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}

export const NetPlayerView: React.FC<NetPlayerViewProps> = ({
  movie,
  related,
  onBack,
  onSelectMovie,
  brandSuffix = 'FLIX',
  onSeasonChange,
}) => {
  // 'adfree' is Server 1 (Zero-ad native HLS/HTML5 player powered by extracted Nxsha sources)
  const [activeServer, setActiveServer] = useState<string>('adfree');
  const [showMoreServers, setShowMoreServers] = useState<boolean>(false);

  const [popupBlocker, setPopupBlocker] = useState<boolean>(() => {
    try {
      const saved =
        localStorage.getItem('primeflix_popup_blocker') ??
        localStorage.getItem('nexusflix_popup_blocker');
      return saved === null ? true : saved === '1';
    } catch {
      return true;
    }
  });

  const [season, setSeason] = useState<number>(() => {
    if (movie.initialSeason && movie.initialSeason > 0) return movie.initialSeason;
    return getLastWatchedForShow(movie)?.season || 1;
  });
  const [episode, setEpisode] = useState<number>(() => {
    if (movie.initialEpisode && movie.initialEpisode > 0) return movie.initialEpisode;
    return getLastWatchedForShow(movie)?.episode || 1;
  });
  const [iframeKey, setIframeKey] = useState<number>(0);

  const [resolvedTmdbId, setResolvedTmdbId] = useState<string>(
    movie.tmdb_id || (movie.id?.startsWith('tmdb-') ? movie.id.split('-').pop() || '' : '')
  );
  const [resolvedImdbId, setResolvedImdbId] = useState<string>(
    movie.imdb_id?.startsWith('tt') ? movie.imdb_id : ''
  );

  // Server 1 Native Ad-Free Player State
  const [streams, setStreams] = useState<ResolvedStream[]>([]);
  const [subtitles, setSubtitles] = useState<ResolvedSubtitle[]>([]);
  const [streamIndex, setStreamIndex] = useState<number>(0);
  const [loadingStreams, setLoadingStreams] = useState<boolean>(true);
  const [streamError, setStreamError] = useState<string>('');

  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [isBuffering, setIsBuffering] = useState<boolean>(false);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [duration, setDuration] = useState<number>(0);
  const [bufferedPct, setBufferedPct] = useState<number>(0);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [cssLandscape, setCssLandscape] = useState<boolean>(false);
  const [controlsVisible, setControlsVisible] = useState<boolean>(true);
  const [activeDrawer, setActiveDrawer] = useState<'none' | 'settings' | 'subs'>('none');

  // HLS internal tracks (e.g., Hindi/Tamil/Telugu/English tracks & resolution levels)
  const [hlsAudioTracks, setHlsAudioTracks] = useState<Array<{ id: number; name: string; lang: string }>>([]);
  const [activeAudioTrack, setActiveAudioTrack] = useState<number>(0);
  const [hlsLevels, setHlsLevels] = useState<Array<{ id: number; label: string; height: number }>>([]);
  const [activeLevel, setActiveLevel] = useState<number>(-1);
  const [activeSubtitleId, setActiveSubtitleId] = useState<string>('off');

  const playerBoxRef = useRef<HTMLDivElement>(null);
  const backupBoxRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const failedStreamIdsRef = useRef<Set<string>>(new Set());
  const proxyOverrideIdsRef = useRef<Set<string>>(new Set());
  const [proxyAttemptTick, setProxyAttemptTick] = useState<number>(0);
  const activeServerRef = useRef<string>(activeServer);
  activeServerRef.current = activeServer;
  const hasPlaybackStartedRef = useRef<boolean>(false);

  // Permanent locks across mid-movie recovery / level switches
  const lastPlaybackTimeRef = useRef<number>(0);
  const resumeAtTimeRef = useRef<number>(0);
  const lastProgressWallMsRef = useRef<number>(Date.now());
  const lockedAudioPrefRef = useRef<{ lang: string; name: string; id: number } | null>(null);
  const userSelectingAudioRef = useRef<boolean>(false);
  const lockedQualityHeightRef = useRef<number | null>(null);
  const activeLevelRef = useRef<number>(-1);
  activeLevelRef.current = activeLevel;
  const sameStreamRecoveryCountRef = useRef<number>(0);

  // Watch progress save/resume + double-tap seek feedback
  const initialSavedSeekRef = useRef<number>(0);
  const hasInitialSeekAppliedRef = useRef<boolean>(false);
  const lastSavedProgressMsRef = useRef<number>(0);
  const [resumedToast, setResumedToast] = useState<{ time: number } | null>(null);
  const resumedToastTimerRef = useRef<number | null>(null);
  const [seekFeedback, setSeekFeedback] = useState<{
    side: 'left' | 'right';
    seconds: number;
    id: number;
  } | null>(null);
  const seekFeedbackTimerRef = useRef<number | null>(null);
  const lastTapRef = useRef<{ time: number; side: 'left' | 'right' | 'center' }>({
    time: 0,
    side: 'center',
  });
  const singleTapTimerRef = useRef<number | null>(null);
  const [videoEnded, setVideoEnded] = useState<boolean>(false);

  const movieRef = useRef<NetMovie>(movie);
  movieRef.current = movie;
  const seasonRef = useRef<number>(season);
  seasonRef.current = season;
  const episodeRef = useRef<number>(episode);
  episodeRef.current = episode;
  const durationRef = useRef<number>(duration);
  durationRef.current = duration;
  const controlsVisibleRef = useRef<boolean>(controlsVisible);
  controlsVisibleRef.current = controlsVisible;
  const isPlayingRef = useRef<boolean>(isPlaying);
  isPlayingRef.current = isPlaying;
  const activeDrawerRef = useRef<'none' | 'settings' | 'subs'>(activeDrawer);
  activeDrawerRef.current = activeDrawer;
  const lastTouchMsRef = useRef<number>(0);

  const isTv = movie.type === 'series' || (Array.isArray(movie.videos) && movie.videos.length > 0);
  const watchWorld: 'net' | 'anime' = brandSuffix === 'FLIX' ? 'net' : 'anime';

  const persistProgressNow = useCallback(
    (explicitTime?: number, explicitDuration?: number) => {
      const video = videoRef.current;
      const t =
        explicitTime !== undefined
          ? explicitTime
          : video && Number.isFinite(video.currentTime) && video.currentTime > 0
          ? video.currentTime
          : lastPlaybackTimeRef.current;
      const d =
        explicitDuration !== undefined
          ? explicitDuration
          : video && Number.isFinite(video.duration) && video.duration > 0
          ? video.duration
          : durationRef.current;
      saveWatchProgress({
        movie: movieRef.current,
        season: seasonRef.current,
        episode: episodeRef.current,
        currentTime: t || 0,
        duration: d || 0,
        world: watchWorld,
      });
      lastSavedProgressMsRef.current = Date.now();
    },
    [watchWorld]
  );

  const seasonNumbers = useMemo(() => {
    const set = new Set<number>();
    movie.seasonTabs?.forEach((t) => {
      if (t.season && t.season > 0) set.add(t.season);
    });
    movie.videos?.forEach((v) => {
      if (v.season && v.season > 0) set.add(v.season);
    });
    if (set.size > 0) return Array.from(set).sort((a, b) => a - b);
    return [1, 2, 3];
  }, [movie.videos, movie.seasonTabs]);

  const episodesInSeason = useMemo(() => {
    if (!movie.videos || movie.videos.length === 0) {
      return Array.from({ length: 12 }, (_, i) => ({ episode: i + 1, title: `Episode ${i + 1}` }));
    }
    const filtered = movie.videos
      .filter((v) => Number(v.season) === season && Number(v.episode) > 0)
      .sort((a, b) => Number(a.episode) - Number(b.episode))
      .map((v) => ({
        episode: Number(v.episode),
        title: v.name || v.title || `Episode ${v.episode}`,
      }));
    return filtered.length > 0
      ? filtered
      : Array.from({ length: 10 }, (_, i) => ({ episode: i + 1, title: `Episode ${i + 1}` }));
  }, [movie.videos, season]);

  useEffect(() => {
    try {
      localStorage.setItem('primeflix_popup_blocker', popupBlocker ? '1' : '0');
    } catch {
      // ignore
    }
  }, [popupBlocker]);

  useEffect(() => {
    const saved = getLastWatchedForShow(movie);
    const nextSeason =
      movie.initialSeason && movie.initialSeason > 0
        ? movie.initialSeason
        : saved?.season || 1;
    const nextEpisode =
      movie.initialEpisode && movie.initialEpisode > 0
        ? movie.initialEpisode
        : saved?.episode || 1;

    setActiveServer('adfree');
    setSeason(nextSeason);
    setEpisode(nextEpisode);
    setIframeKey((k) => k + 1);
    setVideoEnded(false);
    if (nextSeason > 1) {
      onSeasonChange?.(nextSeason);
    }
    lastPlaybackTimeRef.current = 0;
    resumeAtTimeRef.current = 0;
    lockedAudioPrefRef.current = null;
    lockedQualityHeightRef.current = null;
    sameStreamRecoveryCountRef.current = 0;
    setResolvedTmdbId(
      movie.tmdb_id || (movie.id?.startsWith('tmdb-') ? movie.id.split('-').pop() || '' : '')
    );
    setResolvedImdbId(movie.imdb_id?.startsWith('tt') ? movie.imdb_id : '');
  }, [movie.imdb_id, movie.id, movie.initialSeason, movie.initialEpisode]);

  useEffect(() => {
    if (movie.tmdb_id && !resolvedTmdbId) {
      setResolvedTmdbId(movie.tmdb_id);
    }
    if (movie.imdb_id?.startsWith('tt') && !resolvedImdbId) {
      setResolvedImdbId(movie.imdb_id);
    }
  }, [movie.tmdb_id, movie.imdb_id, resolvedTmdbId, resolvedImdbId]);

  // Host-level Popup & Redirect Shield (protects backup servers; Server 1 already has 0 ads)
  useEffect(() => {
    if (!popupBlocker) return;
    const origOpen = window.open;
    const trappedOpen: typeof window.open = function () {
      return null;
    };
    let patched = false;
    try {
      const desc = Object.getOwnPropertyDescriptor(window, 'open');
      if (!desc || desc.writable || desc.configurable) {
        Object.defineProperty(window, 'open', {
          value: trappedOpen,
          writable: true,
          configurable: true,
        });
        patched = true;
      }
    } catch {
      // ignore if window.open is read-only
    }

    const handleBlur = () => {
      if (document.activeElement?.tagName === 'IFRAME') {
        setTimeout(() => {
          window.focus();
        }, 40);
      }
    };

    window.addEventListener('blur', handleBlur);
    return () => {
      if (patched) {
        try {
          Object.defineProperty(window, 'open', {
            value: origOpen,
            writable: true,
            configurable: true,
          });
        } catch {
          // ignore
        }
      }
      window.removeEventListener('blur', handleBlur);
    };
  }, [popupBlocker]);

  const streamFetchKey = `${movie.imdb_id || movie.id || ''}|${movie.name || ''}|${
    isTv ? 'tv' : 'movie'
  }|${season}|${episode}`;

  // Fetch verified ad-free streams & subtitles for Server 1 (cached + deduplicated, never aborted by late metadata hydration)
  useEffect(() => {
    let cancelled = false;
    failedStreamIdsRef.current.clear();
    proxyOverrideIdsRef.current.clear();
    lastPlaybackTimeRef.current = 0;
    resumeAtTimeRef.current = 0;
    lockedAudioPrefRef.current = null;
    lockedQualityHeightRef.current = null;
    sameStreamRecoveryCountRef.current = 0;
    setVideoEnded(false);

    // Load saved timestamp for this exact episode (or show fallback)
    const epSaved = getEpisodeProgress(movie, season, episode);
    const showSaved = getLastWatchedForShow(movie);
    const restoredSeconds =
      epSaved?.currentTime && epSaved.currentTime >= 4
        ? epSaved.currentTime
        : showSaved &&
          showSaved.season === season &&
          showSaved.episode === episode &&
          showSaved.currentTime >= 4
        ? showSaved.currentTime
        : 0;
    initialSavedSeekRef.current = restoredSeconds;
    hasInitialSeekAppliedRef.current = false;

    if (resumedToastTimerRef.current) window.clearTimeout(resumedToastTimerRef.current);
    if (restoredSeconds >= 4) {
      setResumedToast({ time: restoredSeconds });
      resumedToastTimerRef.current = window.setTimeout(() => {
        setResumedToast(null);
      }, 4500);
    } else {
      setResumedToast(null);
    }

    // Record active season/episode immediately so returning to site opens the same episode
    saveWatchProgress({
      movie,
      season,
      episode,
      currentTime: restoredSeconds,
      duration: epSaved?.duration || 0,
      world: watchWorld,
    });

    if (activeServerRef.current === 'adfree') {
      setLoadingStreams(true);
      setStreamError('');
      setStreams([]);
      setSubtitles([]);
      setStreamIndex(0);
      setActiveDrawer('none');
      setHlsAudioTracks([]);
      setHlsLevels([]);
      setActiveLevel(-1);
      setActiveSubtitleId('off');
    }

    const requestUrl = buildNetStreamsUrl({
      tmdbId: movie.tmdb_id || resolvedTmdbId || '',
      imdbId: movie.imdb_id || movie.id || '',
      title: movie.name || '',
      isTv,
      season,
      episode,
    });

    const streamFetchTimeout = new Promise<never>((_resolve, reject) => {
      window.setTimeout(() => reject(new Error('Stream lookup timeout')), 8500);
    });

    Promise.race([fetchJsonCached(requestUrl, 15 * 60 * 1000), streamFetchTimeout])
      .then((data) => {
        if (cancelled) return;
        if (data?.tmdbId) setResolvedTmdbId(String(data.tmdbId));
        if (data?.imdbId) setResolvedImdbId(String(data.imdbId));

        const list: ResolvedStream[] = Array.isArray(data?.streams) ? data.streams : [];
        const subs: ResolvedSubtitle[] = Array.isArray(data?.subtitles) ? data.subtitles : [];
        setStreams(list);
        setSubtitles(subs);
        if (list.length === 0 && activeServerRef.current === 'adfree') {
          if (!hasActiveAccessKey()) return;
          const hasTmdb = Boolean(data?.tmdbId || movie.tmdb_id || resolvedTmdbId);
          setActiveServer(hasTmdb ? 'vidlink' : 'multiaudio');
          setShowMoreServers(true);
        }
      })
      .catch(() => {
        if (cancelled || activeServerRef.current !== 'adfree') return;
        if (!hasActiveAccessKey()) return;
        const hasTmdb = Boolean(movie.tmdb_id || resolvedTmdbId);
        setActiveServer(hasTmdb ? 'vidlink' : 'multiaudio');
        setShowMoreServers(true);
      })
      .finally(() => {
        if (!cancelled) setLoadingStreams(false);
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [streamFetchKey]);

  // Flush watch progress on tab hide, close, or unmount
  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        persistProgressNow();
      }
    };
    const handlePageHide = () => {
      persistProgressNow();
    };
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('beforeunload', handlePageHide);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('beforeunload', handlePageHide);
      if (resumedToastTimerRef.current) window.clearTimeout(resumedToastTimerRef.current);
      if (seekFeedbackTimerRef.current) window.clearTimeout(seekFeedbackTimerRef.current);
      if (singleTapTimerRef.current) window.clearTimeout(singleTapTimerRef.current);
      persistProgressNow();
    };
  }, [persistProgressNow]);

  const currentStream = streams[streamIndex] || null;
  const effectivePlayUrl = currentStream
    ? proxyOverrideIdsRef.current.has(currentStream.id) && currentStream.proxyUrl
      ? currentStream.proxyUrl
      : currentStream.playUrl
    : '';

  // Recover on the SAME stream when mid-playback; only switch source before first frame
  const recoverOrFallback = useCallback(() => {
    if (!currentStream) return;

    // If the user is already watching (mid-movie), NEVER silently switch to another language/source!
    if (hasPlaybackStartedRef.current && lastPlaybackTimeRef.current > 2) {
      resumeAtTimeRef.current = lastPlaybackTimeRef.current;
      // Try switching same stream to proxy if not already proxied
      if (
        currentStream.proxyUrl &&
        currentStream.playUrl !== currentStream.proxyUrl &&
        !proxyOverrideIdsRef.current.has(currentStream.id)
      ) {
        proxyOverrideIdsRef.current.add(currentStream.id);
        setProxyAttemptTick((n) => n + 1);
        return;
      }
      if (sameStreamRecoveryCountRef.current < 4) {
        sameStreamRecoveryCountRef.current += 1;
        setProxyAttemptTick((n) => n + 1);
        return;
      }
      setStreamError('Playback connection dropped. Tap retry below or try another server.');
      return;
    }

    // Before first frame starts: try proxy on same stream first, then advance to next stream
    if (
      currentStream.proxyUrl &&
      currentStream.playUrl !== currentStream.proxyUrl &&
      !proxyOverrideIdsRef.current.has(currentStream.id)
    ) {
      proxyOverrideIdsRef.current.add(currentStream.id);
      setProxyAttemptTick((n) => n + 1);
      return;
    }

    failedStreamIdsRef.current.add(currentStream.id);
    const nextIdx = streams.findIndex((s) => !failedStreamIdsRef.current.has(s.id));
    if (nextIdx !== -1) {
      setStreamIndex(nextIdx);
    } else {
      setStreamError('All Server 1 streams timed out for this title. Please select a backup server.');
    }
  }, [currentStream, streams]);

  // Attach HLS.js / HTML5 video when currentStream or recovery reload changes
  useEffect(() => {
    const video = videoRef.current;
    if (activeServer !== 'adfree' || !video || !currentStream || !effectivePlayUrl) return;

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    const recoveryResumeTime = resumeAtTimeRef.current;
    const isRecoveryReload = recoveryResumeTime > 2;
    const savedInitialResume =
      !hasInitialSeekAppliedRef.current && initialSavedSeekRef.current >= 4
        ? initialSavedSeekRef.current
        : 0;
    const targetResumeTime = isRecoveryReload ? recoveryResumeTime : savedInitialResume;
    resumeAtTimeRef.current = 0;

    if (!isRecoveryReload) {
      hasPlaybackStartedRef.current = false;
      setCurrentTime(targetResumeTime);
      setDuration(0);
      setBufferedPct(0);
    }
    lastProgressWallMsRef.current = Date.now();
    setIsBuffering(true);
    setHlsAudioTracks([]);
    setHlsLevels([]);

    const applySeekAndPlay = () => {
      if (targetResumeTime > 2 && Number.isFinite(targetResumeTime)) {
        try {
          if (Math.abs(video.currentTime - targetResumeTime) > 1.5) {
            const safeMax =
              Number.isFinite(video.duration) && video.duration > 5
                ? Math.min(targetResumeTime, Math.max(0, video.duration - 2))
                : targetResumeTime;
            video.currentTime = safeMax;
            lastPlaybackTimeRef.current = safeMax;
            setCurrentTime(safeMax);
          }
          if (video.readyState >= 1) {
            hasInitialSeekAppliedRef.current = true;
            initialSavedSeekRef.current = 0;
          }
        } catch {
          // wait until metadata if needed
        }
      }
      video.play().catch(() => {
        // Mobile Safari/Chrome may require user tap if unmuted; keep poster/play button visible
      });
    };

    // Pre-first-frame watchdog ONLY (never kicks in mid-movie!)
    const initialWatchdog = !isRecoveryReload
      ? window.setTimeout(() => {
          if (!hasPlaybackStartedRef.current) {
            recoverOrFallback();
          }
        }, 9000)
      : null;

    if (currentStream.kind === 'hls' && Hls.isSupported()) {
      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: false,
        startLevel: -1,
        testBandwidth: false,
        startFragPrefetch: true,
        progressive: true,
        abrEwmaDefaultEstimate: 1_500_000,
        abrEwmaFastLive: 3.0,
        abrEwmaSlowLive: 9.0,
        abrEwmaFastVoD: 3.0,
        abrEwmaSlowVoD: 9.0,
        abrBandWidthFactor: 0.78,
        abrBandWidthUpFactor: 0.65,
        capLevelToPlayerSize: false,
        backBufferLength: 20,
        maxBufferLength: 60,
        maxMaxBufferLength: 120,
        maxBufferSize: 90 * 1000 * 1000,
        maxBufferHole: 2.0,
        highBufferWatchdogPeriod: 2,
        nudgeOffset: 0.15,
        nudgeMaxRetry: 18,
        manifestLoadingTimeOut: 14000,
        manifestLoadingMaxRetry: 5,
        manifestLoadingRetryDelay: 350,
        levelLoadingTimeOut: 14000,
        levelLoadingMaxRetry: 5,
        levelLoadingRetryDelay: 350,
        fragLoadingTimeOut: 24000,
        fragLoadingMaxRetry: 7,
        fragLoadingRetryDelay: 250,
        fragLoadingMaxRetryTimeout: 10000,
        startPosition: targetResumeTime > 2 ? targetResumeTime : -1,
        xhrSetup: (xhr) => {
          xhr.withCredentials = false;
        },
      });
      hlsRef.current = hls;
      hls.loadSource(effectivePlayUrl);
      hls.attachMedia(video);

      let networkRetryCount = 0;
      let mediaRecoverCount = 0;

      hls.on(Hls.Events.MANIFEST_PARSED, (_e, data) => {
        const rawLvls = data.levels || [];
        const lvls = rawLvls.map((lvl, idx) => ({
          id: idx,
          height: lvl.height || 0,
          label: lvl.height ? `${lvl.height}p` : `Level ${idx + 1}`,
        }));
        setHlsLevels(lvls);

        // Only lock resolution if the user explicitly picked one; otherwise let ABR prevent buffering
        if (lvls.length > 0) {
          const lockedH = lockedQualityHeightRef.current;
          if (lockedH && lockedH > 0) {
            const exactIdx = lvls.findIndex((l) => l.height === lockedH);
            if (exactIdx !== -1) {
              hls.currentLevel = exactIdx;
              hls.nextLevel = exactIdx;
              setActiveLevel(exactIdx);
            }
          }
        }

        hls.startLoad(targetResumeTime > 2 ? targetResumeTime : 0);
        applySeekAndPlay();
      });

      hls.on(Hls.Events.FRAG_BUFFERED, () => {
        hasPlaybackStartedRef.current = true;
        sameStreamRecoveryCountRef.current = 0;
        networkRetryCount = 0;
        mediaRecoverCount = 0;
        lastProgressWallMsRef.current = Date.now();
        setIsBuffering(false);
      });

      const enforceLockedAudio = (tracksList: Array<{ id: number; name: string; lang: string }>) => {
        if (tracksList.length === 0) return;
        const pref = lockedAudioPrefRef.current;
        if (pref) {
          // Match by exact lang+name, then name, then lang
          const match =
            tracksList.find((t) => pref.lang && t.lang === pref.lang && t.name === pref.name) ||
            tracksList.find((t) => pref.name && t.name === pref.name) ||
            tracksList.find((t) => pref.lang && t.lang === pref.lang) ||
            tracksList[pref.id];
          if (match && hls.audioTrack !== match.id) {
            hls.audioTrack = match.id;
          }
          setActiveAudioTrack(match ? match.id : hls.audioTrack);
          return;
        }

        // First-time default selection: prefer Hindi if available on multi-audio streams, else keep default
        const currentIdx = hls.audioTrack >= 0 && hls.audioTrack < tracksList.length ? hls.audioTrack : 0;
        const hindiTrack = tracksList.find(
          (t) => t.lang.toLowerCase() === 'hi' || /hindi|हिन्दी/i.test(t.name)
        );
        const chosen = hindiTrack && !/english/i.test(currentStream.label) ? hindiTrack : tracksList[currentIdx];
        if (chosen) {
          lockedAudioPrefRef.current = { lang: chosen.lang, name: chosen.name, id: chosen.id };
          if (hls.audioTrack !== chosen.id) {
            hls.audioTrack = chosen.id;
          }
          setActiveAudioTrack(chosen.id);
        }
      };

      hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, (_e, data) => {
        const tracks = (data.audioTracks || []).map((tr, idx) => ({
          id: idx,
          name: tr.name || tr.lang || `Audio ${idx + 1}`,
          lang: tr.lang || '',
        }));
        setHlsAudioTracks(tracks);
        enforceLockedAudio(tracks);
      });

      hls.on(Hls.Events.AUDIO_TRACK_SWITCHED, (_e, data) => {
        const switchedId = data.id;
        const pref = lockedAudioPrefRef.current;
        // If HLS unexpectedly switched audio on its own mid-stream, snap right back to locked track
        if (!userSelectingAudioRef.current && pref && switchedId !== pref.id) {
          const all = hls.audioTracks || [];
          const matchIdx = all.findIndex(
            (t) =>
              (pref.lang && t.lang === pref.lang && t.name === pref.name) ||
              (pref.name && t.name === pref.name) ||
              (pref.lang && t.lang === pref.lang)
          );
          const targetIdx = matchIdx !== -1 ? matchIdx : pref.id;
          if (targetIdx >= 0 && targetIdx < all.length && hls.audioTrack !== targetIdx) {
            hls.audioTrack = targetIdx;
            setActiveAudioTrack(targetIdx);
            return;
          }
        }
        userSelectingAudioRef.current = false;
        setActiveAudioTrack(switchedId);
      });

      hls.on(Hls.Events.ERROR, (_e, data) => {
        if (!data.fatal) {
          if (
            data.details === Hls.ErrorDetails.BUFFER_STALLED_ERROR ||
            data.details === Hls.ErrorDetails.BUFFER_NUDGE_ON_STALL ||
            data.details === Hls.ErrorDetails.BUFFER_SEEK_OVER_HOLE
          ) {
            if (video.paused && hasPlaybackStartedRef.current) return;
            // Step across tiny gap if next buffered range exists, otherwise kick loader gently
            try {
              const cur = video.currentTime || 0;
              for (let i = 0; i < video.buffered.length; i++) {
                const start = video.buffered.start(i);
                const end = video.buffered.end(i);
                if (start > cur && start - cur <= 2.5 && end > start + 0.3) {
                  video.currentTime = start + 0.05;
                  return;
                }
              }
            } catch {
              // ignore
            }
            hls.startLoad(video.currentTime || -1);
          }
          return;
        }
        if (data.type === Hls.ErrorTypes.NETWORK_ERROR && networkRetryCount < 3) {
          networkRetryCount += 1;
          window.setTimeout(() => {
            if (hlsRef.current === hls) {
              hls.startLoad(video.currentTime || -1);
            }
          }, 350 * networkRetryCount);
          return;
        }
        if (data.type === Hls.ErrorTypes.MEDIA_ERROR && mediaRecoverCount < 2) {
          mediaRecoverCount += 1;
          if (mediaRecoverCount === 2) {
            hls.swapAudioCodec();
          }
          hls.recoverMediaError();
          return;
        }
        hls.destroy();
        hlsRef.current = null;
        recoverOrFallback();
      });
    } else if (
      currentStream.kind === 'hls' &&
      video.canPlayType('application/vnd.apple.mpegurl')
    ) {
      video.src = effectivePlayUrl;
      video.load();
      video.addEventListener('loadedmetadata', applySeekAndPlay, { once: true });
      applySeekAndPlay();
    } else {
      video.src = effectivePlayUrl;
      video.load();
      video.addEventListener('loadedmetadata', applySeekAndPlay, { once: true });
      applySeekAndPlay();
    }

    // Gentle non-destructive stall healer (never drops healthy buffer during fast segment loads)
    const stallHealer = window.setInterval(() => {
      if (
        !hasPlaybackStartedRef.current ||
        video.paused ||
        video.ended ||
        activeServerRef.current !== 'adfree' ||
        video.readyState >= 3
      ) {
        lastProgressWallMsRef.current = Date.now();
        return;
      }
      const stuckMs = Date.now() - lastProgressWallMsRef.current;
      if (stuckMs >= 20000) {
        lastProgressWallMsRef.current = Date.now();
        recoverOrFallback();
      } else if (stuckMs >= 6500) {
        try {
          const cur = video.currentTime || 0;
          for (let i = 0; i < video.buffered.length; i++) {
            const start = video.buffered.start(i);
            const end = video.buffered.end(i);
            if (start > cur && start - cur <= 3.0 && end > start + 0.3) {
              video.currentTime = start + 0.05;
              lastProgressWallMsRef.current = Date.now();
              break;
            }
          }
          hlsRef.current?.startLoad(video.currentTime || -1);
          video.play().catch(() => {});
        } catch {
          // ignore
        }
      }
    }, 2500);

    return () => {
      if (initialWatchdog) window.clearTimeout(initialWatchdog);
      window.clearInterval(stallHealer);
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    };
  }, [activeServer, currentStream, effectivePlayUrl, proxyAttemptTick, recoverOrFallback]);

  // Sync video textTrack visibility when subtitle selection changes
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const tracks = video.textTracks;
    for (let i = 0; i < tracks.length; i++) {
      const tr = tracks[i];
      tr.mode = activeSubtitleId !== 'off' && tr.label === activeSubtitleId ? 'showing' : 'hidden';
    }
  }, [activeSubtitleId, subtitles]);

  // Auto-hide controls after 3.2s when playing
  const bumpControls = useCallback(() => {
    setControlsVisible(true);
    if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    if (isPlaying && activeDrawer === 'none') {
      hideTimerRef.current = window.setTimeout(() => {
        setControlsVisible(false);
      }, 3200);
    }
  }, [isPlaying, activeDrawer]);

  useEffect(() => {
    bumpControls();
    return () => {
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    };
  }, [isPlaying, activeDrawer, bumpControls]);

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

  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      setVideoEnded(false);
      video.play().catch(() => {});
    } else {
      video.pause();
    }
    bumpControls();
  }, [bumpControls]);

  const seekBy = useCallback(
    (delta: number) => {
      const video = videoRef.current;
      if (!video) return;
      const maxDur =
        Number.isFinite(video.duration) && video.duration > 0 ? video.duration : Infinity;
      const next = Math.max(0, Math.min(maxDur, (video.currentTime || 0) + delta));
      video.currentTime = next;
      lastPlaybackTimeRef.current = next;
      setCurrentTime(next);
      setVideoEnded(false);
      if (Number.isFinite(video.duration) && video.duration > 0) {
        persistProgressNow(next, video.duration);
      }
      if (controlsVisibleRef.current && hideTimerRef.current) {
        window.clearTimeout(hideTimerRef.current);
        if (isPlayingRef.current && activeDrawerRef.current === 'none') {
          hideTimerRef.current = window.setTimeout(() => {
            setControlsVisible(false);
          }, 3200);
        }
      }
    },
    [persistProgressNow]
  );

  const triggerSeek = useCallback(
    (delta: number, explicitSide?: 'left' | 'right') => {
      seekBy(delta);
      const side: 'left' | 'right' = explicitSide || (delta < 0 ? 'left' : 'right');
      const step = Math.abs(delta);
      if (seekFeedbackTimerRef.current) window.clearTimeout(seekFeedbackTimerRef.current);
      setSeekFeedback((prev) => ({
        side,
        seconds: prev && prev.side === side ? prev.seconds + step : step,
        id: Date.now(),
      }));
      seekFeedbackTimerRef.current = window.setTimeout(() => {
        setSeekFeedback(null);
      }, 750);
    },
    [seekBy]
  );

  const handleStageTap = (e: React.MouseEvent<HTMLDivElement>) => {
    if (activeDrawer !== 'none') {
      setActiveDrawer('none');
      return;
    }
    const box = playerBoxRef.current;
    if (!box) return;

    const rect = box.getBoundingClientRect();
    const relX = cssLandscape
      ? rect.height > 0
        ? (e.clientY - rect.top) / rect.height
        : 0.5
      : rect.width > 0
      ? (e.clientX - rect.left) / rect.width
      : 0.5;
    const side: 'left' | 'right' | 'center' =
      relX < 0.4 ? 'left' : relX > 0.6 ? 'right' : 'center';

    const now = Date.now();
    const isDoubleTap =
      (side === 'left' || side === 'right') &&
      lastTapRef.current.side === side &&
      now - lastTapRef.current.time < 350;

    if (isDoubleTap) {
      if (singleTapTimerRef.current) {
        window.clearTimeout(singleTapTimerRef.current);
        singleTapTimerRef.current = null;
      }
      lastTapRef.current = { time: now, side };
      triggerSeek(side === 'right' ? 10 : -10, side);
      return;
    }

    lastTapRef.current = { time: now, side };
    if (singleTapTimerRef.current) window.clearTimeout(singleTapTimerRef.current);

    singleTapTimerRef.current = window.setTimeout(() => {
      singleTapTimerRef.current = null;
      // Single tap anywhere on stage ONLY toggles controls visibility — never pauses/plays video
      setControlsVisible((v) => {
        const next = !v;
        if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
        if (next && isPlayingRef.current && activeDrawerRef.current === 'none') {
          hideTimerRef.current = window.setTimeout(() => {
            setControlsVisible(false);
          }, 3200);
        }
        return next;
      });
    }, 230);
  };

  const toggleFullscreen = async (targetBox?: HTMLDivElement | null) => {
    const box = targetBox ?? (activeServer === 'adfree' ? playerBoxRef.current : backupBoxRef.current);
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

    const mode = await enterFullscreenLandscape(
      box,
      activeServer === 'adfree' ? videoRef.current : null
    );
    setIsFullscreen(true);
    setCssLandscape(mode === 'css');
  };

  const cycleSpeed = () => {
    const speeds = [1, 1.25, 1.5, 2];
    const next = speeds[(speeds.indexOf(playbackRate) + 1) % speeds.length];
    setPlaybackRate(next);
    if (videoRef.current) videoRef.current.playbackRate = next;
  };

  // Keyboard shortcuts for desktop playback & seeking
  useEffect(() => {
    if (activeServer !== 'adfree') return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === 'ArrowLeft' || e.key === 'j' || e.key === 'J') {
        e.preventDefault();
        triggerSeek(-10, 'left');
      } else if (e.key === 'ArrowRight' || e.key === 'l' || e.key === 'L') {
        e.preventDefault();
        triggerSeek(10, 'right');
      } else if (e.key === ' ' || e.key === 'k' || e.key === 'K') {
        e.preventDefault();
        togglePlay();
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        void toggleFullscreen(playerBoxRef.current);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeServer, togglePlay, triggerSeek]);

  const currentEpIdx = episodesInSeason.findIndex((e) => e.episode === episode);
  const currentSeasonIdx = seasonNumbers.indexOf(season);
  const hasPrevEpisode = currentEpIdx > 0 || currentSeasonIdx > 0;
  const hasNextEpisode =
    (currentEpIdx !== -1 && currentEpIdx < episodesInSeason.length - 1) ||
    (currentSeasonIdx !== -1 && currentSeasonIdx < seasonNumbers.length - 1);

  const switchEpisode = (nextS: number, nextE: number) => {
    persistProgressNow();
    if (nextS !== season) {
      setSeason(nextS);
      onSeasonChange?.(nextS);
    }
    setEpisode(nextE);
    setIframeKey((k) => k + 1);
  };

  const goToPrevEpisode = () => {
    if (currentEpIdx > 0) {
      switchEpisode(season, episodesInSeason[currentEpIdx - 1].episode);
    } else if (currentSeasonIdx > 0) {
      switchEpisode(seasonNumbers[currentSeasonIdx - 1], 1);
    }
  };

  const goToNextEpisode = () => {
    if (currentEpIdx !== -1 && currentEpIdx < episodesInSeason.length - 1) {
      switchEpisode(season, episodesInSeason[currentEpIdx + 1].episode);
    } else if (currentSeasonIdx !== -1 && currentSeasonIdx < seasonNumbers.length - 1) {
      switchEpisode(seasonNumbers[currentSeasonIdx + 1], 1);
    }
  };

  const handleBackClick = () => {
    persistProgressNow();
    onBack();
  };

  const activeBackupObj = BACKUP_SERVERS.find((s) => s.key === activeServer);
  const effectiveTmdb = resolvedTmdbId || movie.tmdb_id || '';
  const effectiveImdb = resolvedImdbId || (movie.imdb_id?.startsWith('tt') ? movie.imdb_id : '');
  const backupEmbedUrl = activeBackupObj
    ? activeBackupObj.buildUrl({
        imdb: effectiveImdb,
        tmdb: effectiveTmdb,
        isTv,
        season,
        episode,
      })
    : '';
  const applyBackupSandbox = Boolean(
    popupBlocker && activeBackupObj && activeBackupObj.supportsSandbox
  );

  const botUsername = String(
    import.meta.env.VITE_TELEGRAM_BOT_USERNAME || 'PRIMEMOVIEXFLIXBot'
  )
    .trim()
    .replace(/^@+/, '');
  const effectiveWatchId = (
    effectiveTmdb ||
    effectiveImdb ||
    String(movie.id || '').replace(/^tmdb-(?:tv-|m-)?/i, '')
  ).replace(/[^a-zA-Z0-9_-]/g, '');
  const telegramStartCode = effectiveWatchId
    ? (isTv
        ? `tv_${effectiveWatchId}_${season}_${episode}`
        : `m_${effectiveWatchId}`
      ).slice(0, 64)
    : '';
  const telegramDownloadUrl =
    botUsername && telegramStartCode
      ? `https://t.me/${botUsername}?start=${encodeURIComponent(telegramStartCode)}`
      : '';

  const matchScore = Math.min(98, Math.max(70, Math.round(Number(movie.imdbRating || 7.5) * 10)));

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.25 }}
      className="min-h-screen bg-[#08080a] text-white pb-16"
    >
      {/* Clean Top Bar */}
      <header className="sticky top-0 z-40 bg-[#08080a]/90 backdrop-blur-md border-b border-white/10 px-4 md:px-6 py-3">
        <div className="max-w-5xl lg:max-w-6xl mx-auto flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={handleBackClick}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-white/10 hover:bg-white/15 border border-white/10 text-xs sm:text-sm font-semibold text-white transition cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back</span>
          </button>

          <button
            type="button"
            onClick={handleBackClick}
            className="relative inline-flex flex-col leading-none cursor-pointer select-none overflow-hidden px-0.5 py-0.5"
          >
            <span className="font-display-brand text-xl sm:text-2xl tracking-wider flex items-center">
              <span className="bg-gradient-to-b from-white via-neutral-100 to-neutral-300 bg-clip-text text-transparent">
                PRIME
              </span>
              <span className="bg-gradient-to-b from-[#FF3B47] via-[#E50914] to-[#B20710] bg-clip-text text-transparent">
                {brandSuffix}
              </span>
            </span>
          </button>
        </div>
      </header>

      <main className="max-w-5xl lg:max-w-6xl mx-auto px-4 md:px-6 pt-4 space-y-3">
        {/* Clean Server Switcher Row */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2">
            <motion.button
              whileTap={{ scale: 0.96 }}
              type="button"
              onClick={() => {
                setActiveServer('adfree');
                setShowMoreServers(false);
              }}
              className={`px-4 py-2 rounded-full text-xs sm:text-sm font-bold transition cursor-pointer ${
                activeServer === 'adfree'
                  ? 'bg-[#E50914] text-white shadow-lg shadow-[#E50914]/25'
                  : 'bg-[#14141a] text-neutral-300 border border-white/10 hover:border-white/25'
              }`}
            >
              Server 1
            </motion.button>

            <motion.button
              whileTap={{ scale: 0.96 }}
              type="button"
              onClick={() => setShowMoreServers((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs sm:text-sm font-semibold transition cursor-pointer border ${
                activeServer !== 'adfree'
                  ? 'bg-[#E50914] border-[#E50914] text-white'
                  : 'bg-[#121217] border-white/15 text-neutral-200 hover:border-white/35'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>{activeBackupObj ? activeBackupObj.label.split(' ')[0] + ' ' + activeBackupObj.label.split(' ')[1] : 'More Servers'}</span>
            </motion.button>
          </div>

          {telegramDownloadUrl && (
            <motion.a
              whileTap={{ scale: 0.96 }}
              href={telegramDownloadUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs sm:text-sm font-semibold bg-[#121217] border border-white/15 text-neutral-200 hover:border-white/35 hover:text-white transition cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-[#E50914]" />
              <span>Download</span>
            </motion.a>
          )}
        </div>

        {/* Expandable More Servers Drawer */}
        <AnimatePresence>
          {showMoreServers && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.2 }}
              className="overflow-hidden"
            >
              <div className="p-3 rounded-2xl bg-[#101015] border border-white/10 space-y-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveServer('adfree');
                      setShowMoreServers(false);
                    }}
                    className={`px-3.5 py-2.5 rounded-xl text-xs font-bold flex items-center justify-between transition cursor-pointer ${
                      activeServer === 'adfree'
                        ? 'bg-[#E50914] text-white'
                        : 'bg-[#17171f] text-neutral-300 hover:bg-[#1f1f2a] border border-white/5'
                    }`}
                  >
                    <span className="truncate">Server 1 (Ad-Free HD)</span>
                    <span className="ml-2 text-[10px] opacity-80 shrink-0">NO ADS</span>
                  </button>
                  {BACKUP_SERVERS.map((srv) => (
                    <button
                      key={srv.key}
                      type="button"
                      onClick={() => {
                        setActiveServer(srv.key);
                        setShowMoreServers(false);
                        setIframeKey((k) => k + 1);
                      }}
                      className={`px-3.5 py-2.5 rounded-xl text-xs font-bold flex items-center justify-between transition cursor-pointer ${
                        activeServer === srv.key
                          ? 'bg-[#E50914] text-white'
                          : 'bg-[#17171f] text-neutral-300 hover:bg-[#1f1f2a] border border-white/5'
                      }`}
                    >
                      <span className="truncate">{srv.label}</span>
                      <span className="ml-2 text-[10px] opacity-80 shrink-0">{srv.badge}</span>
                    </button>
                  ))}
                </div>
                <div className="flex items-center justify-between pt-2 border-t border-white/10 px-1">
                  <div className="flex items-center gap-2 text-[11px] font-semibold text-neutral-400">
                    {popupBlocker ? (
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Shield className="w-3.5 h-3.5 text-neutral-500" />
                    )}
                    <span>Ad & Popup Shield (Backup Servers)</span>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={popupBlocker}
                    onClick={() => setPopupBlocker((v) => !v)}
                    className={`relative w-10 h-5 rounded-full transition-colors cursor-pointer shrink-0 ${
                      popupBlocker ? 'bg-[#E50914]' : 'bg-neutral-700'
                    }`}
                  >
                    <span
                      className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white transition-transform ${
                        popupBlocker ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Player Stage: Server 1 uses Native Zero-Ad HLS/MP4 Cinema Player; Backup Servers use clean iframe */}
        {activeServer === 'adfree' ? (
          <div
            ref={playerBoxRef}
            onClick={handleStageTap}
            onTouchStart={() => {
              lastTouchMsRef.current = Date.now();
            }}
            onMouseMove={() => {
              if (Date.now() - lastTouchMsRef.current < 800) return;
              bumpControls();
            }}
            className={
              cssLandscape
                ? 'fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 rotate-90 w-[100dvh] h-[100dvw] z-[9999] bg-black overflow-hidden select-none touch-manipulation'
                : 'relative aspect-video rounded-2xl overflow-hidden border border-white/10 bg-[#050505] shadow-2xl select-none touch-manipulation'
            }
          >
            <video
              ref={videoRef}
              poster={movie.background || movie.poster || undefined}
              playsInline
              preload="auto"
              crossOrigin={
                subtitles.length > 0 ||
                effectivePlayUrl.startsWith('/api/') ||
                currentStream?.kind === 'hls'
                  ? 'anonymous'
                  : undefined
              }
              onPlay={() => {
                setIsPlaying(true);
                setVideoEnded(false);
              }}
              onPause={(e) => {
                setIsPlaying(false);
                const v = e.currentTarget;
                persistProgressNow(v.currentTime || lastPlaybackTimeRef.current, v.duration || 0);
              }}
              onSeeked={(e) => {
                const v = e.currentTarget;
                lastPlaybackTimeRef.current = v.currentTime || 0;
                persistProgressNow(v.currentTime || 0, v.duration || 0);
              }}
              onEnded={(e) => {
                setIsPlaying(false);
                setVideoEnded(true);
                const v = e.currentTarget;
                persistProgressNow(v.duration || v.currentTime || 0, v.duration || 0);
              }}
              onWaiting={() => setIsBuffering(true)}
              onLoadedData={() => {
                hasPlaybackStartedRef.current = true;
                lastProgressWallMsRef.current = Date.now();
                setIsBuffering(false);
              }}
              onPlaying={() => {
                hasPlaybackStartedRef.current = true;
                lastProgressWallMsRef.current = Date.now();
                setIsBuffering(false);
              }}
              onCanPlay={() => {
                hasPlaybackStartedRef.current = true;
                lastProgressWallMsRef.current = Date.now();
                setIsBuffering(false);
              }}
              onProgress={(e) => {
                const v = e.currentTarget;
                if (v.buffered.length > 0) {
                  lastProgressWallMsRef.current = Date.now();
                  if (v.duration > 0) {
                    setBufferedPct((v.buffered.end(v.buffered.length - 1) / v.duration) * 100);
                  }
                }
              }}
              onTimeUpdate={(e) => {
                const v = e.currentTarget;
                const t = v.currentTime || 0;
                const d = v.duration || 0;
                if (t > 0.5) {
                  hasPlaybackStartedRef.current = true;
                  if (Math.abs(t - lastPlaybackTimeRef.current) > 0.05) {
                    lastProgressWallMsRef.current = Date.now();
                    setIsBuffering(false);
                  }
                  lastPlaybackTimeRef.current = t;
                }
                setCurrentTime(t);
                setDuration(d);
                if (v.buffered.length > 0 && d > 0) {
                  setBufferedPct((v.buffered.end(v.buffered.length - 1) / d) * 100);
                }
                if (t >= 3 && Date.now() - lastSavedProgressMsRef.current >= 2500) {
                  persistProgressNow(t, d);
                }
              }}
              onError={() => {
                if (!hlsRef.current && currentStream) recoverOrFallback();
              }}
              className="w-full h-full object-contain bg-black cursor-pointer"
            >
              {subtitles.map((sub) => (
                <track
                  key={sub.id}
                  kind="subtitles"
                  label={sub.label}
                  srcLang={sub.language}
                  src={sub.url}
                />
              ))}
            </video>

            {/* Double-Tap Left/Right Seek Ripple Feedback */}
            <AnimatePresence>
              {seekFeedback && (
                <motion.div
                  key={`${seekFeedback.side}-${seekFeedback.id}`}
                  initial={{ opacity: 0, scale: 0.92 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.18 }}
                  className={`pointer-events-none absolute inset-y-0 z-25 w-[42%] flex flex-col items-center justify-center bg-white/15 backdrop-blur-[2px] ${
                    seekFeedback.side === 'left'
                      ? 'left-0 rounded-r-full'
                      : 'right-0 rounded-l-full'
                  }`}
                >
                  <div className="flex items-center gap-1 text-white drop-shadow-lg">
                    {seekFeedback.side === 'left' ? (
                      <ChevronsLeft className="w-7 h-7 sm:w-9 sm:h-9" />
                    ) : (
                      <ChevronsRight className="w-7 h-7 sm:w-9 sm:h-9" />
                    )}
                  </div>
                  <span className="mt-1 text-xs sm:text-sm font-extrabold tracking-wide text-white drop-shadow">
                    {seekFeedback.side === 'left'
                      ? `-${seekFeedback.seconds}s`
                      : `+${seekFeedback.seconds}s`}
                  </span>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Subtle Auto-Resume Toast */}
            <AnimatePresence>
              {resumedToast && !loadingStreams && !streamError && (
                <motion.div
                  initial={{ opacity: 0, y: -10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -10 }}
                  onClick={(e) => e.stopPropagation()}
                  className="absolute top-12 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2.5 px-3.5 py-1.5 rounded-full bg-black/80 backdrop-blur-md border border-white/15 text-[11px] sm:text-xs font-semibold text-white shadow-xl whitespace-nowrap"
                >
                  <span>Resumed from {formatShortTime(resumedToast.time)}</span>
                  <button
                    type="button"
                    onClick={() => {
                      if (videoRef.current) {
                        videoRef.current.currentTime = 0;
                      }
                      lastPlaybackTimeRef.current = 0;
                      setCurrentTime(0);
                      persistProgressNow(0, duration);
                      setResumedToast(null);
                    }}
                    className="px-2 py-0.5 rounded-full bg-white/15 hover:bg-[#E50914] text-white font-bold transition cursor-pointer"
                  >
                    Start Over
                  </button>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Initial Resolving Spinner / Error State */}
            {(loadingStreams || (isBuffering && !streamError)) && (
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center bg-black/50 backdrop-blur-[2px] z-10">
                <div className="relative w-11 h-11 mb-3">
                  <div className="absolute inset-0 rounded-full border-[3px] border-white/10" />
                  <div
                    className="absolute inset-0 rounded-full border-[3px] border-transparent animate-spin"
                    style={{ borderTopColor: '#E50914' }}
                  />
                </div>
                <p className="text-[11px] font-bold tracking-[0.2em] uppercase text-white/90">
                  {loadingStreams ? 'Loading HD' : 'Buffering'}
                </p>
              </div>
            )}

            {streamError && !loadingStreams && (
              <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-black/90 p-6 text-center space-y-3">
                <p className="text-sm text-neutral-300 max-w-md">{streamError}</p>
                <div className="flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setStreamError('');
                      sameStreamRecoveryCountRef.current = 0;
                      setProxyAttemptTick((n) => n + 1);
                    }}
                    className="px-4 py-2 rounded-full bg-white text-xs font-bold text-black cursor-pointer hover:bg-neutral-200 transition"
                  >
                    Retry Same Stream
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveServer('vidlink');
                      setIframeKey((k) => k + 1);
                    }}
                    className="px-4 py-2 rounded-full bg-[#E50914] text-xs font-bold text-white cursor-pointer hover:bg-[#b80710] transition"
                  >
                    Switch to Server 2
                  </button>
                </div>
              </div>
            )}

            {/* Clean Top Player Overlay */}
            <div
              className={`absolute inset-x-0 top-0 z-20 bg-gradient-to-b from-black/80 via-black/30 to-transparent px-3 sm:px-5 pt-3 pb-6 flex items-center justify-between gap-3 transition-opacity duration-200 ${
                controlsVisible || !isPlaying || activeDrawer !== 'none'
                  ? 'opacity-100 pointer-events-auto'
                  : 'opacity-0 pointer-events-none'
              }`}
            >
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-bold text-white truncate">
                  {movie.name}
                  {isTv ? ` · S${season} E${episode}` : ''}
                </h2>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {subtitles.length > 0 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setActiveDrawer((d) => (d === 'subs' ? 'none' : 'subs'));
                    }}
                    title="Subtitles"
                    className={`w-9 h-9 rounded-full border flex items-center justify-center transition cursor-pointer ${
                      activeDrawer === 'subs' || activeSubtitleId !== 'off'
                        ? 'bg-[#E50914] border-[#E50914] text-white'
                        : 'bg-black/55 border-white/15 text-white hover:bg-black/80'
                    }`}
                  >
                    <Captions className="w-4 h-4" />
                  </button>
                )}

                {(streams.length > 0 || hlsLevels.length > 1 || hlsAudioTracks.length > 1) && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setActiveDrawer((d) => (d === 'settings' ? 'none' : 'settings'));
                    }}
                    title="Quality, Audio & Source"
                    className={`w-9 h-9 rounded-full border flex items-center justify-center transition cursor-pointer ${
                      activeDrawer === 'settings'
                        ? 'bg-[#E50914] border-[#E50914] text-white'
                        : 'bg-black/55 border-white/15 text-white hover:bg-black/80'
                    }`}
                  >
                    <SlidersHorizontal className="w-4 h-4" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleFullscreen();
                  }}
                  title="Fullscreen"
                  className="w-9 h-9 rounded-full bg-black/55 border border-white/15 text-white hover:bg-black/80 flex items-center justify-center transition cursor-pointer"
                >
                  {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {/* Unified Clean Settings / Subtitles Popover */}
            <AnimatePresence>
              {activeDrawer !== 'none' && (
                <motion.div
                  initial={{ opacity: 0, x: 16 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: 16 }}
                  transition={{ duration: 0.16 }}
                  onClick={(e) => e.stopPropagation()}
                  className="absolute top-14 right-3 bottom-16 z-30 w-64 sm:w-72 bg-[#0d0d12]/95 backdrop-blur-md border border-white/15 rounded-2xl p-3.5 overflow-y-auto shadow-2xl space-y-3"
                >
                  {activeDrawer === 'settings' && (
                    <>
                      {hlsLevels.length > 1 && (
                        <div className="space-y-1.5 pb-2.5 border-b border-white/10">
                          <p className="text-[11px] font-bold uppercase tracking-wider text-neutral-400">
                            Quality
                          </p>
                          <div className="flex flex-wrap gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                lockedQualityHeightRef.current = null;
                                if (hlsRef.current) {
                                  hlsRef.current.currentLevel = -1;
                                  hlsRef.current.nextLevel = -1;
                                }
                                setActiveLevel(-1);
                              }}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                                activeLevel === -1
                                  ? 'bg-[#E50914] text-white'
                                  : 'bg-white/10 text-neutral-300 hover:bg-white/15'
                              }`}
                            >
                              Auto HD
                            </button>
                            {hlsLevels.map((lvl) => (
                              <button
                                key={lvl.id}
                                type="button"
                                onClick={() => {
                                  lockedQualityHeightRef.current = lvl.height || null;
                                  if (hlsRef.current) {
                                    hlsRef.current.currentLevel = lvl.id;
                                    hlsRef.current.nextLevel = lvl.id;
                                    hlsRef.current.loadLevel = lvl.id;
                                  }
                                  setActiveLevel(lvl.id);
                                }}
                                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                                  activeLevel === lvl.id
                                    ? 'bg-[#E50914] text-white'
                                    : 'bg-white/10 text-neutral-300 hover:bg-white/15'
                                }`}
                              >
                                {lvl.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {hlsAudioTracks.length > 1 && (
                        <div className="space-y-1.5 pb-2.5 border-b border-white/10">
                          <p className="text-[11px] font-bold uppercase tracking-wider text-neutral-400">
                            Audio Language
                          </p>
                          <div className="space-y-1">
                            {hlsAudioTracks.map((tr) => (
                              <button
                                key={tr.id}
                                type="button"
                                onClick={() => {
                                  userSelectingAudioRef.current = true;
                                  lockedAudioPrefRef.current = {
                                    lang: tr.lang,
                                    name: tr.name,
                                    id: tr.id,
                                  };
                                  if (hlsRef.current) hlsRef.current.audioTrack = tr.id;
                                  setActiveAudioTrack(tr.id);
                                  setActiveDrawer('none');
                                }}
                                className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs flex items-center justify-between cursor-pointer ${
                                  activeAudioTrack === tr.id
                                    ? 'bg-[#E50914] text-white font-bold'
                                    : 'bg-white/5 hover:bg-white/10 text-neutral-200'
                                }`}
                              >
                                <span>{tr.name}</span>
                                {activeAudioTrack === tr.id && <Check className="w-3.5 h-3.5" />}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {streams.length > 1 && (
                        <div className="space-y-1.5">
                          <p className="text-[11px] font-bold uppercase tracking-wider text-neutral-400">
                            Source ({streams.length})
                          </p>
                          <div className="space-y-1">
                            {streams.map((st, idx) => {
                              const selected = idx === streamIndex;
                              return (
                                <button
                                  key={st.id}
                                  type="button"
                                  onClick={() => {
                                    resumeAtTimeRef.current = lastPlaybackTimeRef.current;
                                    lockedAudioPrefRef.current = null;
                                    sameStreamRecoveryCountRef.current = 0;
                                    setStreamIndex(idx);
                                    setActiveDrawer('none');
                                  }}
                                  className={`w-full text-left px-2.5 py-2 rounded-lg text-xs flex items-center justify-between gap-2 transition cursor-pointer ${
                                    selected
                                      ? 'bg-[#E50914] text-white font-bold'
                                      : 'bg-white/5 hover:bg-white/10 text-neutral-200'
                                  }`}
                                >
                                  <div className="min-w-0">
                                    <p className="truncate font-semibold">{st.label}</p>
                                    <p className="text-[10px] opacity-75 truncate">{st.provider}</p>
                                  </div>
                                  {selected && <Check className="w-3.5 h-3.5 shrink-0" />}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </>
                  )}

                  {activeDrawer === 'subs' && (
                    <>
                      <p className="text-[11px] font-bold uppercase tracking-wider text-neutral-400 pb-1 border-b border-white/10">
                        Subtitles
                      </p>
                      <div className="space-y-1">
                        <button
                          type="button"
                          onClick={() => {
                            setActiveSubtitleId('off');
                            setActiveDrawer('none');
                          }}
                          className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs flex items-center justify-between cursor-pointer ${
                            activeSubtitleId === 'off'
                              ? 'bg-[#E50914] text-white font-bold'
                              : 'bg-white/5 hover:bg-white/10 text-neutral-200'
                          }`}
                        >
                          <span>Off</span>
                          {activeSubtitleId === 'off' && <Check className="w-3.5 h-3.5" />}
                        </button>
                        {subtitles.map((sub) => (
                          <button
                            key={sub.id}
                            type="button"
                            onClick={() => {
                              setActiveSubtitleId(sub.label);
                              setActiveDrawer('none');
                            }}
                            className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs flex items-center justify-between cursor-pointer ${
                              activeSubtitleId === sub.label
                                ? 'bg-[#E50914] text-white font-bold'
                                : 'bg-white/5 hover:bg-white/10 text-neutral-200'
                            }`}
                          >
                            <span>{sub.label}</span>
                            {activeSubtitleId === sub.label && <Check className="w-3.5 h-3.5" />}
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                </motion.div>
              )}
            </AnimatePresence>

            {/* Center Play / Pause / Skip Buttons */}
            {!loadingStreams && !streamError && (
              <div
                className={`pointer-events-none absolute inset-0 z-10 flex items-center justify-center gap-6 sm:gap-10 transition-opacity duration-200 ${
                  controlsVisible || !isPlaying ? 'opacity-100' : 'opacity-0'
                }`}
              >
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    triggerSeek(-10, 'left');
                  }}
                  title="Back 10s"
                  className={`${
                    controlsVisible || !isPlaying ? 'pointer-events-auto' : 'pointer-events-none'
                  } w-11 h-11 rounded-full bg-black/55 border border-white/15 flex items-center justify-center text-white hover:bg-black/80 transition cursor-pointer`}
                >
                  <RotateCcw className="w-5 h-5" />
                </button>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    togglePlay();
                  }}
                  title={isPlaying ? 'Pause' : 'Play'}
                  className={`${
                    controlsVisible || !isPlaying ? 'pointer-events-auto' : 'pointer-events-none'
                  } w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-[#E50914] hover:bg-[#ff1622] shadow-xl shadow-[#E50914]/40 flex items-center justify-center text-white transition cursor-pointer`}
                >
                  {isBuffering ? (
                    <Loader2 className="w-7 h-7 animate-spin" />
                  ) : isPlaying ? (
                    <Pause className="w-7 h-7 fill-white" />
                  ) : (
                    <Play className="w-7 h-7 fill-white ml-0.5" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    triggerSeek(10, 'right');
                  }}
                  title="Forward 10s"
                  className={`${
                    controlsVisible || !isPlaying ? 'pointer-events-auto' : 'pointer-events-none'
                  } w-11 h-11 rounded-full bg-black/55 border border-white/15 flex items-center justify-center text-white hover:bg-black/80 transition cursor-pointer`}
                >
                  <RotateCw className="w-5 h-5" />
                </button>
              </div>
            )}

            {/* Floating Next Episode Quick-Jump Pill near end of episode */}
            <AnimatePresence>
              {isTv &&
                hasNextEpisode &&
                !loadingStreams &&
                !streamError &&
                (videoEnded || (duration > 90 && duration - currentTime <= 25)) && (
                  <motion.button
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 10 }}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      goToNextEpisode();
                    }}
                    className="absolute bottom-20 right-4 z-30 inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white text-black hover:bg-neutral-200 font-bold text-xs sm:text-sm shadow-2xl transition cursor-pointer"
                  >
                    <SkipForward className="w-4 h-4 fill-black" />
                    <span>Next Episode</span>
                  </motion.button>
                )}
            </AnimatePresence>

            {/* Bottom Progress & Playback Bar */}
            {!loadingStreams && !streamError && (
              <div
                onClick={(e) => e.stopPropagation()}
                className={`absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/90 via-black/60 to-transparent px-3 sm:px-5 pt-8 pb-3 space-y-2 transition-opacity duration-200 ${
                  controlsVisible || !isPlaying
                    ? 'opacity-100 pointer-events-auto'
                    : 'opacity-0 pointer-events-none'
                }`}
              >
                {/* Seek Bar */}
                <div className="relative h-4 flex items-center group">
                  <div className="w-full h-1.5 bg-white/20 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-white/30"
                      style={{ width: `${Math.min(100, bufferedPct)}%` }}
                    />
                  </div>
                  <div
                    className="absolute left-0 h-1.5 bg-[#E50914] rounded-full pointer-events-none"
                    style={{
                      width: `${duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0}%`,
                    }}
                  />
                  <input
                    type="range"
                    min={0}
                    max={duration || 100}
                    step={0.5}
                    value={currentTime}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      if (videoRef.current) videoRef.current.currentTime = val;
                      setCurrentTime(val);
                    }}
                    className="absolute inset-0 w-full opacity-0 cursor-pointer"
                  />
                </div>

                {/* Time & Action Row */}
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 sm:gap-3">
                    <button
                      type="button"
                      onClick={togglePlay}
                      className="p-1.5 text-white hover:text-[#E50914] transition cursor-pointer"
                    >
                      {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (!videoRef.current) return;
                        const next = !isMuted;
                        videoRef.current.muted = next;
                        setIsMuted(next);
                      }}
                      className="p-1.5 text-white hover:text-[#E50914] transition cursor-pointer"
                    >
                      {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                    </button>
                    <span className="font-mono tabular-nums text-[11px] sm:text-xs text-neutral-200">
                      {formatTime(currentTime)} / {formatTime(duration)}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={cycleSpeed}
                      className="px-2 py-1 rounded bg-white/10 hover:bg-white/20 text-[11px] font-bold text-white cursor-pointer"
                    >
                      {playbackRate}x
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleFullscreen(playerBoxRef.current)}
                      title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen & Rotate'}
                      className="p-1.5 text-white hover:text-[#E50914] transition cursor-pointer"
                    >
                      {isFullscreen ? (
                        <Minimize2 className="w-4 h-4" />
                      ) : (
                        <Maximize2 className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div
            ref={backupBoxRef}
            className={
              cssLandscape
                ? 'fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 rotate-90 w-[100dvh] h-[100dvw] z-[9999] bg-black overflow-hidden'
                : 'rounded-2xl overflow-hidden border border-white/10 bg-black shadow-2xl relative'
            }
          >
            <div className={cssLandscape ? 'relative w-full h-full bg-black' : 'relative aspect-video bg-black'}>
              {backupEmbedUrl ? (
                <iframe
                  key={`${activeServer}-${effectiveTmdb || effectiveImdb}-${season}-${episode}-${iframeKey}-${applyBackupSandbox}`}
                  src={backupEmbedUrl}
                  title={movie.name}
                  className="w-full h-full border-0"
                  allowFullScreen
                  allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
                  referrerPolicy="no-referrer"
                  {...(applyBackupSandbox
                    ? {
                        sandbox:
                          'allow-scripts allow-same-origin allow-forms allow-presentation allow-encrypted-media',
                      }
                    : {})}
                />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center text-center p-6 space-y-2">
                  <Loader2 className="w-7 h-7 animate-spin text-[#E50914]" />
                  <p className="text-xs font-semibold text-neutral-300">
                    Verifying exact movie ID for {activeBackupObj?.label}...
                  </p>
                </div>
              )}
              <button
                type="button"
                onClick={() => toggleFullscreen(backupBoxRef.current)}
                title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen & Rotate'}
                className="absolute bottom-3 right-3 z-20 w-9 h-9 rounded-lg bg-black/75 hover:bg-[#E50914] border border-white/20 text-white flex items-center justify-center transition cursor-pointer shadow-lg"
              >
                {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
              </button>
            </div>
          </div>
        )}

        {/* TV Episodes Selector (shown only for TV Series) */}
        {isTv && (
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-xl bg-[#101016] border border-white/10">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-neutral-400">
                Episodes
              </span>
              <span className="text-[11px] font-semibold text-neutral-500">
                S{season} · E{episode}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={!hasPrevEpisode}
                onClick={goToPrevEpisode}
                title="Previous Episode"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#1b1b24] hover:bg-white/10 border border-white/15 text-xs font-semibold text-white disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Prev</span>
              </button>

              <select
                value={season}
                onChange={(e) => {
                  switchEpisode(Number(e.target.value), 1);
                }}
                className="bg-[#1b1b24] border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-white"
              >
                {seasonNumbers.map((s) => (
                  <option key={s} value={s}>
                    Season {s}
                  </option>
                ))}
              </select>
              <select
                value={episode}
                onChange={(e) => {
                  switchEpisode(season, Number(e.target.value));
                }}
                className="bg-[#1b1b24] border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-white max-w-[200px]"
              >
                {episodesInSeason.map((ep) => (
                  <option key={ep.episode} value={ep.episode}>
                    E{ep.episode}: {ep.title}
                  </option>
                ))}
              </select>

              <button
                type="button"
                disabled={!hasNextEpisode}
                onClick={goToNextEpisode}
                title="Next Episode"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#E50914] hover:bg-[#ff1622] text-xs font-bold text-white disabled:opacity-40 disabled:bg-[#1b1b24] disabled:cursor-not-allowed transition cursor-pointer"
              >
                <span>Next</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Responsive Poster & Metadata Layout */}
        <div className="pt-6 flex flex-col md:flex-row items-center md:items-start text-center md:text-left gap-6 md:gap-8">
          {movie.poster && (
            <motion.img
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              src={movie.poster}
              alt={movie.name}
              referrerPolicy="no-referrer"
              className="w-48 sm:w-52 md:w-56 shrink-0 rounded-2xl shadow-2xl border border-white/15 object-cover aspect-[2/3]"
            />
          )}

          <div className="flex-1 flex flex-col items-center md:items-start space-y-4">
            <h1 className="text-3xl sm:text-4xl font-extrabold text-white tracking-tight">
              {movie.name}
            </h1>

            <div className="flex flex-wrap items-center justify-center md:justify-start gap-3 text-sm">
              <span className="text-emerald-400 font-bold">{matchScore}% Match</span>
              <span className="text-neutral-300">{movie.year || '2026'}</span>
              <span className="px-2 py-0.5 rounded border border-white/25 text-xs font-semibold text-neutral-200 uppercase">
                {movie.type === 'series' ? 'TV-14' : movie.runtime ? 'PG-13' : 'HD'}
              </span>
              <span className="inline-flex items-center gap-1 text-neutral-200 font-semibold">
                {movie.imdbRating || '7.5'}
                <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
              </span>
              {movie.runtime && <span className="text-neutral-400">{movie.runtime}</span>}
            </div>

            {movie.genres?.length > 0 && (
              <p className="text-xs sm:text-sm font-medium text-neutral-400">
                {movie.genres.join(' · ')}
              </p>
            )}

            <p className="text-sm sm:text-base text-neutral-300 leading-relaxed max-w-2xl">
              {movie.description || 'Stream in Full HD with multi-server ad-free playback.'}
            </p>

            {movie.cast && movie.cast.length > 0 && (
              <div className="w-full max-w-2xl pt-4 border-t border-white/10">
                <h3 className="text-base font-bold text-white mb-1.5">Cast</h3>
                <p className="text-xs sm:text-sm text-neutral-400 leading-relaxed">
                  {movie.cast.join(', ')}
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Related Movies Grid */}
        {related.length > 0 && (
          <section className="pt-8 border-t border-white/10">
            <h2 className="text-xl font-bold text-white mb-4">Related Movies</h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3.5">
              {related.slice(0, 10).map((rel) => (
                <button
                  key={rel.imdb_id || rel.id}
                  type="button"
                  onClick={() => onSelectMovie(rel)}
                  className="group text-left bg-[#111116] rounded-xl overflow-hidden border border-white/10 hover:border-white/30 transition cursor-pointer"
                >
                  <div className="aspect-[2/3] bg-neutral-900 overflow-hidden">
                    {rel.poster && (
                      <img
                        src={rel.poster}
                        alt={rel.name}
                        referrerPolicy="no-referrer"
                        loading="lazy"
                        className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
                      />
                    )}
                  </div>
                  <div className="p-2.5">
                    <p className="text-xs font-bold text-white truncate">{rel.name}</p>
                    <p className="text-[11px] text-neutral-400 flex items-center gap-1 mt-0.5">
                      <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                      {rel.imdbRating || '7.5'} · {rel.year}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          </section>
        )}
      </main>
    </motion.div>
  );
};
