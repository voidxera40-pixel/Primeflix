import { NetMovie } from '../types';

export interface WatchHistoryEntry {
  key: string;
  world: 'net' | 'anime';
  movie: NetMovie;
  season: number;
  episode: number;
  currentTime: number;
  duration: number;
  updatedAt: number;
}

interface EpisodeProgressEntry {
  currentTime: number;
  duration: number;
  updatedAt: number;
}

const HISTORY_STORAGE_KEY = 'pf_watch_history_v1';
const EP_TIMES_STORAGE_KEY = 'pf_ep_times_v1';
const MAX_HISTORY_ITEMS = 24;
const MAX_EP_ITEMS = 200;

export function formatShortTime(secs: number): string {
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

export function getShowCandidateKeys(movie: Partial<NetMovie> | null | undefined): string[] {
  if (!movie) return [];
  const raw = [
    movie.imdb_id && !movie.imdb_id.startsWith('tmdb-') ? movie.imdb_id : '',
    movie.tmdb_id ? `tmdb-${movie.tmdb_id}` : '',
    movie.animeSlug ? `anime-${movie.animeSlug}` : '',
    movie.seriesId ? `series-${movie.seriesId}` : '',
    movie.id || '',
  ];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const k of raw) {
    const clean = String(k || '').trim();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
  }
  return out;
}

export function getPrimaryShowKey(movie: Partial<NetMovie> | null | undefined): string {
  const keys = getShowCandidateKeys(movie);
  if (keys.length > 0) return keys[0];
  return movie?.name ? `title-${movie.name.trim().toLowerCase()}` : '';
}

function readHistoryRaw(): WatchHistoryEntry[] {
  try {
    const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeHistoryRaw(list: WatchHistoryEntry[]): void {
  try {
    localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(list.slice(0, MAX_HISTORY_ITEMS)));
  } catch {
    // ignore storage quota errors
  }
}

function readEpTimesRaw(): Record<string, EpisodeProgressEntry> {
  try {
    const raw = localStorage.getItem(EP_TIMES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeEpTimesRaw(map: Record<string, EpisodeProgressEntry>): void {
  try {
    const entries = Object.entries(map);
    if (entries.length > MAX_EP_ITEMS) {
      entries.sort((a, b) => (b[1]?.updatedAt || 0) - (a[1]?.updatedAt || 0));
      const trimmed: Record<string, EpisodeProgressEntry> = {};
      for (const [k, v] of entries.slice(0, MAX_EP_ITEMS)) {
        trimmed[k] = v;
      }
      localStorage.setItem(EP_TIMES_STORAGE_KEY, JSON.stringify(trimmed));
      return;
    }
    localStorage.setItem(EP_TIMES_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

function compactMovieForStorage(movie: NetMovie): NetMovie {
  return {
    id: movie.id,
    imdb_id: movie.imdb_id,
    tmdb_id: movie.tmdb_id,
    name: movie.name,
    year: movie.year,
    imdbRating: movie.imdbRating,
    poster: movie.poster,
    background: movie.background,
    genres: Array.isArray(movie.genres) ? movie.genres.slice(0, 4) : [],
    description: (movie.description || '').slice(0, 260),
    type: movie.type,
    runtime: movie.runtime,
    animeKind: movie.animeKind,
    animeSlug: movie.animeSlug,
    seriesId: movie.seriesId,
    seasonTabs: Array.isArray(movie.seasonTabs) ? movie.seasonTabs.slice(0, 20) : undefined,
    audioBadge: movie.audioBadge,
    audio_languages: movie.audio_languages,
  };
}

export function saveWatchProgress(params: {
  movie: NetMovie;
  season: number;
  episode: number;
  currentTime: number;
  duration: number;
  world?: 'net' | 'anime';
}): void {
  const { movie, season, episode, currentTime, duration } = params;
  const primaryKey = getPrimaryShowKey(movie);
  if (!primaryKey) return;

  const candidateKeys = getShowCandidateKeys(movie);
  if (candidateKeys.length === 0) candidateKeys.push(primaryKey);

  const safeSeason = Math.max(1, Number(season) || 1);
  const safeEpisode = Math.max(1, Number(episode) || 1);
  const safeDuration = Number.isFinite(duration) && duration > 0 ? duration : 0;
  let safeTime = Number.isFinite(currentTime) && currentTime > 0 ? currentTime : 0;

  // If user reached the final credits (>= 96% or last 12s of >60s video), reset episode resume to 0
  const nearEnd =
    safeDuration > 60 && (safeTime >= safeDuration - 12 || safeTime / safeDuration >= 0.96);
  if (nearEnd) {
    safeTime = 0;
  }

  const now = Date.now();

  // Save per-episode timestamp under all candidate keys so search/trending/detail lookups match seamlessly
  if (safeTime >= 3 || nearEnd) {
    const epMap = readEpTimesRaw();
    for (const k of candidateKeys) {
      epMap[`${k}:s${safeSeason}:e${safeEpisode}`] = {
        currentTime: Math.floor(safeTime),
        duration: Math.floor(safeDuration),
        updatedAt: now,
      };
    }
    writeEpTimesRaw(epMap);
  }

  // Update recent Continue Watching history (even if time is 0 when switching episodes on a series!)
  const isSeries =
    movie.type === 'series' || (Array.isArray(movie.videos) && movie.videos.length > 0);
  if (!isSeries && safeTime < 4 && !nearEnd) {
    return;
  }

  const world: 'net' | 'anime' =
    params.world ||
    (movie.id?.startsWith('anime:') || movie.id?.startsWith('subanime:') || movie.animeSlug
      ? 'anime'
      : 'net');

  const history = readHistoryRaw();
  const keySet = new Set(candidateKeys);
  const existing = history.find(
    (item) =>
      keySet.has(item.key) ||
      getShowCandidateKeys(item.movie).some((k) => keySet.has(k))
  );

  // Don't wipe out an existing timestamp with 0 when merely opening episode 1 before playback starts
  const resolvedTime =
    safeTime >= 3 || nearEnd
      ? Math.floor(safeTime)
      : existing && existing.season === safeSeason && existing.episode === safeEpisode
      ? existing.currentTime
      : 0;
  const resolvedDuration =
    safeDuration > 0
      ? Math.floor(safeDuration)
      : existing && existing.season === safeSeason && existing.episode === safeEpisode
      ? existing.duration
      : 0;

  const entry: WatchHistoryEntry = {
    key: primaryKey,
    world,
    movie: compactMovieForStorage(movie),
    season: safeSeason,
    episode: safeEpisode,
    currentTime: resolvedTime,
    duration: resolvedDuration,
    updatedAt: now,
  };

  const filtered = history.filter(
    (item) =>
      !keySet.has(item.key) &&
      !getShowCandidateKeys(item.movie).some((k) => keySet.has(k))
  );
  filtered.unshift(entry);
  writeHistoryRaw(filtered);
}

export function getLastWatchedForShow(movie: Partial<NetMovie> | null | undefined): {
  season: number;
  episode: number;
  currentTime: number;
  duration: number;
  updatedAt: number;
} | null {
  const keys = getShowCandidateKeys(movie);
  if (keys.length === 0) return null;
  const keySet = new Set(keys);
  const history = readHistoryRaw();
  const hit = history.find(
    (item) =>
      keySet.has(item.key) ||
      getShowCandidateKeys(item.movie).some((k) => keySet.has(k))
  );
  if (!hit) return null;
  return {
    season: hit.season || 1,
    episode: hit.episode || 1,
    currentTime: hit.currentTime || 0,
    duration: hit.duration || 0,
    updatedAt: hit.updatedAt || 0,
  };
}

export function getEpisodeProgress(
  movie: Partial<NetMovie> | null | undefined,
  season: number,
  episode: number
): { currentTime: number; duration: number } | null {
  const keys = getShowCandidateKeys(movie);
  if (keys.length === 0) return null;
  const epMap = readEpTimesRaw();
  const s = Math.max(1, Number(season) || 1);
  const e = Math.max(1, Number(episode) || 1);
  for (const k of keys) {
    const hit = epMap[`${k}:s${s}:e${e}`];
    if (hit && hit.currentTime > 0) {
      return { currentTime: hit.currentTime, duration: hit.duration || 0 };
    }
  }
  return null;
}

export function getContinueWatchingList(world?: 'net' | 'anime'): WatchHistoryEntry[] {
  const history = readHistoryRaw();
  return history.filter((item) => {
    if (world && item.world !== world) return false;
    const isSeries = item.movie?.type === 'series';
    return isSeries || item.currentTime >= 4;
  });
}

export function removeFromContinueWatching(movie: Partial<NetMovie>): void {
  const keys = new Set(getShowCandidateKeys(movie));
  if (keys.size === 0) return;
  const history = readHistoryRaw().filter(
    (item) =>
      !keys.has(item.key) &&
      !getShowCandidateKeys(item.movie).some((k) => keys.has(k))
  );
  writeHistoryRaw(history);
}
