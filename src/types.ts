export type WorldId = 'hub' | 'net' | 'sony' | 'desitv' | 'spotify' | 'primeanime' | 'study';

export interface NetMovie {
  id: string;
  imdb_id: string;
  tmdb_id?: string;
  name: string;
  year: string;
  imdbRating: string;
  poster: string;
  background: string;
  genres: string[];
  description: string;
  type: 'movie' | 'series' | string;
  country?: string;
  cast?: string[];
  director?: string[];
  runtime?: string;
  status?: string;
  budget?: string;
  revenue?: string;
  audio_languages?: string[];
  animeKind?: 'series' | 'movie' | 'epi';
  animeSlug?: string;
  seriesId?: number;
  initialSeason?: number;
  initialEpisode?: number;
  episodeBadge?: string;
  audioBadge?: string;
  seasonTabs?: Array<{ season: number; label: string }>;
  videos?: Array<{
    id: string;
    title?: string;
    name?: string;
    season?: number;
    episode?: number;
    released?: string;
    thumbnail?: string;
    overview?: string;
  }>;
}

export interface SonyShow {
  id: string;
  title: string;
  genre: string;
  desc: string;
  poster: string;
  masthead: string;
  seasons: number;
  year?: string;
  is_free: boolean;
}

export interface SonyCategory {
  id: string;
  section: 'free' | 'premium';
  title: string;
  icon: string;
  subtitle: string;
  shows: SonyShow[];
}

export interface SonyEpisode {
  contentId: string;
  title: string;
  episodeNumber?: string | number;
  duration?: string;
  thumbnail?: string;
}

export interface DesiEpisode {
  id: string;
  title: string;
  show: string;
  channel_slug: string;
  channel_name: string;
  thumbnail: string;
  url: string;
  date?: string;
  servers: Array<{
    name: string;
    type: string;
    url: string;
  }>;
  parts?: Array<{
    name: string;
    part: number;
    v: string;
  }>;
}

export interface DesiShow {
  show: string;
  channel_slug: string;
  channel_name: string;
  thumbnail: string;
  episodes_count: number;
  latest_date: string;
}

export interface MusicTrack {
  id: string;
  title: string;
  artist: string;
  album: string;
  duration: number;
  year?: string;
  language?: string;
  image: string;
  audioUrl: string;
}
