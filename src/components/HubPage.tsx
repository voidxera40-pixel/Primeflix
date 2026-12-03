import React, { useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  ArrowUpRight,
  ChevronRight,
  Menu,
  Play,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import { NetMovie, WorldId } from '../types';
import { fetchJsonCached } from '../utils/apiCache';
import desiTvIcon from '../assets/images/desitv_apple_icon_1795507882195.jpg';
import primeAnimeIcon from '../assets/images/primeanime_apple_icon_1795507881896.jpg';

interface HubPageProps {
  onSelectWorld: (world: WorldId, initialMovie?: NetMovie) => void;
}

const TELEGRAM_URL = 'https://t.me/PrimeFlixVexo';
const PRIME_VERSE_URL = 'https://primeverse.eu.cc/';

interface PlatformItem {
  id: WorldId | 'primeverse';
  category: string;
  title: string;
  description: string;
  highlights: string;
  externalUrl?: string;
  glowColor: string;
  accentText: string;
}

const PLATFORMS: PlatformItem[] = [
  {
    id: 'net',
    category: 'Cinema · Movies & Series',
    title: 'Netflix',
    description: 'Award-winning series, theatrical blockbusters, and curated cinema.',
    highlights: '4K Streams · Originals · Instant Playback',
    glowColor: 'rgba(229, 9, 20, 0.28)',
    accentText: 'text-[#FF5A63]',
  },
  {
    id: 'sony',
    category: 'Originals · Live Sports',
    title: 'Sony LIV',
    description: 'Championship cricket, acclaimed Indian originals, and hit shows.',
    highlights: 'Live Matches · Indian Originals · Series',
    glowColor: 'rgba(139, 92, 246, 0.28)',
    accentText: 'text-[#A5B4FC]',
  },
  {
    id: 'desitv',
    category: 'Serials · Regional Cinema',
    title: 'DesiTV',
    description: 'Daily Hindi TV dramas and regional cinema without interruptions.',
    highlights: 'Daily Episodes · Regional · Ad-Free',
    glowColor: 'rgba(236, 72, 153, 0.26)',
    accentText: 'text-[#F472B6]',
  },
  {
    id: 'spotify',
    category: 'Music · Studio Audio',
    title: 'Spotify',
    description: 'Trending hits, romantic mixes, and high-bitrate curated playlists.',
    highlights: 'Trending Hits · Mixes · Crisp Audio',
    glowColor: 'rgba(30, 215, 96, 0.24)',
    accentText: 'text-[#4ADE80]',
  },
  {
    id: 'primeanime',
    category: 'Anime · Dubbed & Sub',
    title: 'PrimeAnime',
    description: 'Hindi-dubbed and subbed anime series, new episodes, and films.',
    highlights: 'Hindi Dub · SubAnime · Theatrical Films',
    glowColor: 'rgba(56, 189, 248, 0.26)',
    accentText: 'text-[#7DD3FC]',
  },
  {
    id: 'primeverse',
    category: 'Portal · Learning & Drops',
    title: 'PRIME VERSE',
    description: 'Dedicated portal for study hubs, anime worlds, and curated releases.',
    highlights: 'Study Hub · Exclusive Drops · primeverse.eu.cc',
    externalUrl: PRIME_VERSE_URL,
    glowColor: 'rgba(59, 130, 246, 0.28)',
    accentText: 'text-[#93C5FD]',
  },
];

function PlatformSquircle({ id }: { id: WorldId | 'primeverse' }) {
  if (id === 'net') {
    return (
      <div className="relative w-14 h-14 sm:w-16 sm:h-16 rounded-[18px] bg-gradient-to-br from-[#23070b] via-[#0e090b] to-[#060608] border border-white/[0.14] flex items-center justify-center shadow-[0_10px_28px_rgba(229,9,20,0.3)] overflow-hidden shrink-0">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_30%_25%,rgba(255,90,98,0.22),transparent_65%)] pointer-events-none" />
        <svg
          viewBox="0 0 40 52"
          className="relative z-10 w-7 h-9 drop-shadow-[0_4px_12px_rgba(229,9,20,0.55)]"
          aria-label="Netflix"
        >
          <path fill="#9E060E" d="M4 2h9.5v48c-3.2-.5-6.4-.8-9.5-.8V2z" />
          <path fill="#B80710" d="M26.5 2H36v47.2c-3.1 0-6.3.3-9.5.8V2z" />
          <path fill="#E50914" d="M4 2h9.5l22.5 47.2c-3.2 0-6.4.3-9.5.8L4 2z" />
        </svg>
      </div>
    );
  }

  if (id === 'sony') {
    return (
      <div className="relative w-14 h-14 sm:w-16 sm:h-16 rounded-[18px] bg-[#08061a] border border-white/[0.14] flex items-center justify-center shadow-[0_10px_28px_rgba(99,102,241,0.28)] overflow-hidden shrink-0">
        <img
          src="/assets/aistudio/images_bceceb72.jpeg"
          alt="Sony LIV"
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover"
        />
      </div>
    );
  }

  if (id === 'desitv') {
    return (
      <div className="relative w-14 h-14 sm:w-16 sm:h-16 rounded-[18px] bg-[#2a0924] border border-white/[0.14] flex items-center justify-center shadow-[0_10px_28px_rgba(236,72,153,0.28)] overflow-hidden shrink-0">
        <img
          src={desiTvIcon}
          alt="DesiTV"
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover scale-[1.46]"
        />
      </div>
    );
  }

  if (id === 'spotify') {
    return (
      <div className="relative w-14 h-14 sm:w-16 sm:h-16 rounded-[18px] bg-[#060907] border border-white/[0.14] flex items-center justify-center shadow-[0_10px_28px_rgba(30,215,96,0.24)] p-2.5 overflow-hidden shrink-0">
        <img
          src="/assets/aistudio/spotify_clean.png"
          alt="Spotify"
          referrerPolicy="no-referrer"
          className="w-full h-full object-contain rounded-full"
        />
      </div>
    );
  }

  if (id === 'primeanime') {
    return (
      <div className="relative w-14 h-14 sm:w-16 sm:h-16 rounded-[18px] bg-[#160e3a] border border-white/[0.14] flex items-center justify-center shadow-[0_10px_28px_rgba(56,189,248,0.28)] overflow-hidden shrink-0">
        <img
          src={primeAnimeIcon}
          alt="PrimeAnime"
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover scale-[1.42]"
        />
      </div>
    );
  }

  return (
    <div className="relative w-14 h-14 sm:w-16 sm:h-16 rounded-[18px] bg-[#041236] border border-white/[0.14] flex items-center justify-center shadow-[0_10px_28px_rgba(37,99,235,0.3)] overflow-hidden shrink-0">
      <img
        src="/assets/aistudio/IMG_20261122_170428_613_eeb4005f.jpg"
        alt="PRIME VERSE"
        referrerPolicy="no-referrer"
        className="w-full h-full object-cover"
      />
    </div>
  );
}

function PosterCard({
  movie,
  onClick,
}: {
  movie: NetMovie;
  onClick: () => void;
}) {
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <motion.button
      type="button"
      whileHover={{ y: -4 }}
      whileTap={{ scale: 0.98 }}
      transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
      onClick={onClick}
      className="group shrink-0 w-36 sm:w-44 text-left cursor-pointer focus:outline-none"
    >
      <div className="relative aspect-[2/3] rounded-2xl overflow-hidden bg-white/[0.04] ring-1 ring-white/[0.1] group-hover:ring-white/30 transition-all duration-300 shadow-[0_16px_36px_rgba(0,0,0,0.55)] mb-2.5">
        {!imgFailed && movie.poster ? (
          <img
            src={movie.poster}
            alt={movie.name}
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover group-hover:scale-[1.04] transition-transform duration-500 ease-out"
          />
        ) : (
          <div className="w-full h-full bg-gradient-to-br from-[#181820] to-[#0c0c10] flex items-center justify-center p-3 text-center">
            <span className="text-xs font-semibold text-white/60 line-clamp-3">{movie.name}</span>
          </div>
        )}

        <div className="absolute inset-0 bg-gradient-to-t from-black/65 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300" />
        <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-300">
          <div className="w-11 h-11 rounded-full bg-white/20 backdrop-blur-2xl border border-white/35 flex items-center justify-center shadow-xl">
            <Play className="w-4 h-4 fill-white text-white ml-0.5" />
          </div>
        </div>
      </div>

      <p className="text-[13px] font-semibold text-white/95 truncate group-hover:text-white transition-colors">
        {movie.name}
      </p>
      <p className="text-xs text-white/50 truncate tabular-nums mt-0.5">
        {[movie.year, movie.imdbRating ? `★ ${movie.imdbRating}` : null]
          .filter(Boolean)
          .join(' · ')}
      </p>
    </motion.button>
  );
}

export const HubPage: React.FC<HubPageProps> = ({ onSelectWorld }) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [showcaseMovies, setShowcaseMovies] = useState<NetMovie[]>([]);
  const [animeShowcase, setAnimeShowcase] = useState<NetMovie[]>([]);
  const [spotlightIdx, setSpotlightIdx] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const loadShowcase = (attempt = 0) => {
      fetchJsonCached('/api/net/home')
        .then((data) => {
          if (cancelled || !data) return;
          const movies: NetMovie[] = [
            ...(Array.isArray(data.trending) ? data.trending : []),
            ...(Array.isArray(data.top) ? data.top : []),
            ...(Array.isArray(data.bollywood) ? data.bollywood : []),
          ].filter((m) => Boolean(m?.poster));

          const seen = new Set<string>();
          const uniqueMovies: NetMovie[] = [];
          for (const m of movies) {
            const k = m.imdb_id || m.id;
            if (k && !seen.has(k)) {
              seen.add(k);
              uniqueMovies.push(m);
            }
          }
          setShowcaseMovies(uniqueMovies.slice(0, 14));

          const anim = (Array.isArray(data.animation) ? data.animation : []).filter((m: NetMovie) =>
            Boolean(m?.poster)
          );
          setAnimeShowcase(anim.slice(0, 12));
        })
        .catch(() => {
          if (!cancelled && attempt < 1) {
            setTimeout(() => loadShowcase(attempt + 1), 1100);
          }
        });
    };
    loadShowcase(0);
    return () => {
      cancelled = true;
    };
  }, []);

  const featuredSlides = useMemo(() => {
    const withBackdrop = showcaseMovies.filter((m) => Boolean(m.background || m.poster));
    return withBackdrop.slice(0, 5);
  }, [showcaseMovies]);

  useEffect(() => {
    if (featuredSlides.length <= 1) return;
    if (
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }
    const timer = setInterval(() => {
      setSpotlightIdx((prev) => (prev + 1) % featuredSlides.length);
    }, 7000);
    return () => clearInterval(timer);
  }, [featuredSlides.length]);

  const activeFeatured = featuredSlides[spotlightIdx] || null;
  const activeHeroImage = activeFeatured?.background || activeFeatured?.poster || '';

  const scrollToSection = (id: string) => {
    setMenuOpen(false);
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: 'smooth' });
  };

  return (
    <div className="min-h-screen bg-[#060608] text-white relative overflow-x-hidden">
      {/* Subtle Apple-Style Ambient Stage Illumination */}
      <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
        {activeHeroImage ? (
          <img
            src={activeHeroImage}
            alt=""
            referrerPolicy="no-referrer"
            className="w-full h-[540px] object-cover scale-125 blur-[130px] opacity-25 saturate-150 transition-all duration-1000"
          />
        ) : (
          <div
            className="w-full h-[520px]"
            style={{
              background:
                'radial-gradient(ellipse 65% 55% at 50% 0%, rgba(229, 9, 20, 0.16), rgba(37, 99, 235, 0.06) 55%, transparent 80%)',
            }}
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-b from-black/30 via-[#060608]/85 to-[#060608]" />
      </div>

      {/* Floating Apple Liquid Glass Top Navigation (Clean 3-Zone Contract) */}
      <header className="sticky top-0 z-40 px-4 sm:px-6 pt-3 pb-2">
        <div className="max-w-6xl mx-auto">
          <div className="relative flex items-center justify-between gap-8 px-4 sm:px-5 h-14 rounded-full bg-[#121218]/65 backdrop-blur-3xl backdrop-saturate-[1.8] border border-white/[0.14] shadow-[0_14px_40px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(255,255,255,0.2)]">
            <button
              type="button"
              onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
              className="font-display-brand text-2xl tracking-wider text-white cursor-pointer whitespace-nowrap shrink-0 pl-1"
            >
              PRIME<span className="text-[#FF3B47]">FLIX</span>
            </button>

            <nav className="hidden md:flex items-center gap-7 text-[13px] font-medium text-white/70">
              <button
                type="button"
                onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
                className="hover:text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                Home
              </button>
              <button
                type="button"
                onClick={() => scrollToSection('platforms')}
                className="hover:text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                Platforms
              </button>
              <button
                type="button"
                onClick={() => scrollToSection('cinema-reel')}
                className="hover:text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                Showcase
              </button>
              <button
                type="button"
                onClick={() => scrollToSection('updates')}
                className="hover:text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                Updates
              </button>
              <a
                href={PRIME_VERSE_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 hover:text-white transition-colors whitespace-nowrap shrink-0"
              >
                <span>PRIME VERSE</span>
                <ArrowUpRight className="w-3.5 h-3.5 text-white/60" />
              </a>
            </nav>

            <div className="flex items-center gap-2 shrink-0">
              <a
                href={TELEGRAM_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="hidden md:inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white hover:bg-neutral-200 text-black text-xs font-semibold transition active:scale-95 whitespace-nowrap shrink-0 shadow-sm"
              >
                <Send className="w-3.5 h-3.5" />
                Join Telegram
              </a>

              <button
                type="button"
                onClick={() => setMenuOpen((v) => !v)}
                aria-label="Toggle Menu"
                className="md:hidden w-10 h-10 rounded-full bg-white/[0.08] border border-white/[0.16] flex items-center justify-center text-white hover:bg-white/[0.16] transition active:scale-95 cursor-pointer"
              >
                {menuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <AnimatePresence>
            {menuOpen && (
              <motion.div
                initial={{ opacity: 0, y: -8, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -8, scale: 0.98 }}
                transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                className="md:hidden mt-2 p-5 rounded-3xl bg-[#121218]/90 backdrop-blur-3xl border border-white/[0.15] shadow-2xl space-y-3.5"
              >
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className="block w-full text-left text-sm font-medium text-white/85 hover:text-white py-1.5"
                >
                  Home
                </button>
                <button
                  type="button"
                  onClick={() => scrollToSection('platforms')}
                  className="block w-full text-left text-sm font-medium text-white/85 hover:text-white py-1.5"
                >
                  Platforms
                </button>
                <button
                  type="button"
                  onClick={() => scrollToSection('cinema-reel')}
                  className="block w-full text-left text-sm font-medium text-white/85 hover:text-white py-1.5"
                >
                  Showcase
                </button>
                <button
                  type="button"
                  onClick={() => scrollToSection('updates')}
                  className="block w-full text-left text-sm font-medium text-white/85 hover:text-white py-1.5"
                >
                  Updates
                </button>
                <a
                  href={PRIME_VERSE_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setMenuOpen(false)}
                  className="flex items-center justify-between w-full text-left text-sm font-medium text-white/85 hover:text-white py-1.5"
                >
                  <span>PRIME VERSE</span>
                  <ArrowUpRight className="w-4 h-4 text-white/60" />
                </a>
                <a
                  href={TELEGRAM_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full py-3 rounded-full bg-white text-black font-semibold text-sm flex items-center justify-center gap-2 mt-2"
                >
                  <Send className="w-4 h-4" />
                  Join Telegram
                </a>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </header>

      {/* Main Container */}
      <main className="relative z-10 max-w-6xl mx-auto px-4 sm:px-6 pt-3 pb-16 space-y-16 sm:space-y-20">
        {/* APPLE TV+ STYLE CINEMATIC HERO STAGE */}
        <section className="relative rounded-[28px] sm:rounded-[34px] overflow-hidden border border-white/[0.13] bg-[#0b0b0f] shadow-[0_32px_90px_rgba(0,0,0,0.85),inset_0_1px_0_rgba(255,255,255,0.16)] min-h-[460px] sm:min-h-[540px] lg:min-h-[580px] flex flex-col justify-end">
          {/* Dynamic Featured Film / Studio Backdrop */}
          <AnimatePresence mode="wait">
            {activeHeroImage ? (
              <motion.div
                key={activeFeatured?.id || 'hero-img'}
                initial={{ opacity: 0, scale: 1.04 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.9, ease: [0.16, 1, 0.3, 1] }}
                className="absolute inset-0 pointer-events-none"
              >
                <img
                  src={activeHeroImage}
                  alt={activeFeatured?.name || ''}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover object-center opacity-75"
                />
              </motion.div>
            ) : (
              <div
                key="hero-fallback"
                className="absolute inset-0 pointer-events-none"
                style={{
                  background:
                    'radial-gradient(circle at 72% 28%, rgba(229, 9, 20, 0.22), transparent 52%), radial-gradient(circle at 20% 80%, rgba(56, 189, 248, 0.14), transparent 50%), linear-gradient(135deg, #101017 0%, #07070a 100%)',
                }}
              />
            )}
          </AnimatePresence>

          {/* Calibrated Apple Cinema Scrims (High Contrast Without Harsh Lines) */}
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#060608] via-[#060608]/55 to-black/20" />
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#060608]/95 via-[#060608]/55 to-transparent" />

          {/* Hero Editorial Stage Content */}
          <div className="relative z-10 p-6 sm:p-10 lg:p-14 flex flex-col lg:flex-row lg:items-end justify-between gap-8">
            <div className="max-w-2xl space-y-4">
              <p className="text-xs sm:text-[13px] font-medium text-white/70 tracking-wide">
                PRIMEFLIX Cinema · Movies · Anime · Live TV · Audio
              </p>

              <h1 className="text-[clamp(2.2rem,4.8vw,3.9rem)] font-extrabold tracking-[-0.03em] leading-[1.05] text-white [text-wrap:balance]">
                Your Entertainment. Your Learning.{' '}
                <span className="text-white/75 font-bold">One PRIME.</span>
              </h1>

              <p className="text-sm sm:text-base text-white/70 max-w-xl leading-relaxed">
                Blockbuster films, Hindi-dubbed anime, live cricket, regional dramas, and lossless music in one calm, distraction-free space.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => onSelectWorld('net')}
                  className="inline-flex items-center gap-2.5 px-6 py-3.5 rounded-full bg-white hover:bg-neutral-200 text-black text-sm font-semibold transition active:scale-[0.98] cursor-pointer shadow-[0_12px_32px_rgba(255,255,255,0.18)] whitespace-nowrap shrink-0"
                >
                  <Play className="w-4 h-4 fill-black" />
                  <span>Start Watching</span>
                </button>

                <button
                  type="button"
                  onClick={() => scrollToSection('platforms')}
                  className="inline-flex items-center gap-2 px-6 py-3.5 rounded-full bg-white/[0.12] hover:bg-white/[0.2] backdrop-blur-2xl border border-white/[0.22] text-white text-sm font-medium transition active:scale-[0.98] cursor-pointer whitespace-nowrap shrink-0"
                >
                  <span>Explore Platforms</span>
                </button>
              </div>
            </div>

            {/* Interactive Apple Glass Spotlight Selector */}
            {activeFeatured && (
              <div className="flex flex-col items-start lg:items-end gap-3 shrink-0">
                <button
                  type="button"
                  onClick={() => onSelectWorld('net', activeFeatured)}
                  className="group flex items-center gap-3.5 p-2.5 pr-4 rounded-2xl bg-white/[0.1] hover:bg-white/[0.16] backdrop-blur-3xl border border-white/[0.18] shadow-[0_16px_40px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.22)] transition text-left cursor-pointer max-w-[300px]"
                >
                  <img
                    src={activeFeatured.poster}
                    alt={activeFeatured.name}
                    referrerPolicy="no-referrer"
                    className="w-12 h-16 rounded-xl object-cover shrink-0 ring-1 ring-white/20"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-medium text-white/60">Featured Now</p>
                    <p className="text-sm font-semibold text-white truncate mt-0.5">
                      {activeFeatured.name}
                    </p>
                    <p className="text-xs text-white/55 tabular-nums truncate mt-0.5">
                      {[
                        activeFeatured.year,
                        activeFeatured.imdbRating ? `★ ${activeFeatured.imdbRating}` : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </div>
                  <ChevronRight className="w-4 h-4 text-white/60 group-hover:text-white group-hover:translate-x-0.5 transition shrink-0" />
                </button>

                {featuredSlides.length > 1 && (
                  <div className="flex items-center gap-1.5 px-1" aria-label="Featured slides">
                    {featuredSlides.map((slide, i) => (
                      <button
                        key={slide.id}
                        type="button"
                        onClick={() => setSpotlightIdx(i)}
                        aria-label={`Show ${slide.name}`}
                        className={`h-1.5 rounded-full transition-all duration-300 cursor-pointer ${
                          i === spotlightIdx
                            ? 'w-6 bg-white'
                            : 'w-1.5 bg-white/30 hover:bg-white/60'
                        }`}
                      />
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </section>

        {/* SIX WORLDS: APPLE LIQUID GLASS BENTO SHOWCASE */}
        <section id="platforms" className="space-y-8">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-white/55">Destinations</p>
              <h2 className="text-2xl sm:text-4xl font-bold tracking-[-0.025em] text-white">
                Six worlds. One PRIME.
              </h2>
            </div>
            <p className="text-sm text-white/55">
              Select a destination to launch immediately.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
            {PLATFORMS.map((p, idx) => {
              const isPrimeVerse = p.id === 'primeverse';
              const cardClasses =
                'group relative rounded-[26px] p-6 bg-white/[0.04] hover:bg-white/[0.075] backdrop-blur-2xl border border-white/[0.1] hover:border-white/[0.22] shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_18px_40px_rgba(0,0,0,0.45)] transition-all duration-300 cursor-pointer flex flex-col justify-between gap-6 overflow-hidden';

              const cardContent = (
                <>
                  {/* Subtle Brand Ambient Glow Behind Icon */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute -top-12 -left-12 w-44 h-44 rounded-full blur-3xl opacity-55 group-hover:opacity-90 transition-opacity duration-300"
                    style={{ background: p.glowColor }}
                  />

                  <div className="relative z-10 flex items-start justify-between gap-4">
                    <PlatformSquircle id={p.id} />
                    <span className="w-9 h-9 rounded-full bg-white/[0.07] group-hover:bg-white text-white/75 group-hover:text-black border border-white/[0.12] flex items-center justify-center transition-all duration-200 shrink-0">
                      <ArrowUpRight className="w-4 h-4" />
                    </span>
                  </div>

                  <div className="relative z-10 space-y-2">
                    <p className={`text-xs font-medium ${p.accentText}`}>{p.category}</p>
                    <h3 className="text-xl sm:text-2xl font-bold tracking-tight text-white flex items-center gap-2">
                      <span>{p.title}</span>
                      {isPrimeVerse && <Sparkles className="w-4 h-4 text-[#FACC15]" />}
                    </h3>
                    <p className="text-sm text-white/65 leading-relaxed">{p.description}</p>
                  </div>

                  <p className="relative z-10 text-xs text-white/45 pt-2 border-t border-white/[0.07] truncate">
                    {p.highlights}
                  </p>
                </>
              );

              if (p.externalUrl) {
                return (
                  <motion.a
                    key={p.id}
                    href={p.externalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    initial={{ opacity: 0, y: 16 }}
                    whileInView={{ opacity: 1, y: 0 }}
                    viewport={{ once: true, amount: 0.15 }}
                    transition={{ duration: 0.35, delay: idx * 0.04, ease: [0.16, 1, 0.3, 1] }}
                    whileHover={{ y: -3 }}
                    className={cardClasses}
                  >
                    {cardContent}
                  </motion.a>
                );
              }

              return (
                <motion.button
                  key={p.id}
                  type="button"
                  initial={{ opacity: 0, y: 16 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.15 }}
                  transition={{ duration: 0.35, delay: idx * 0.04, ease: [0.16, 1, 0.3, 1] }}
                  whileHover={{ y: -3 }}
                  onClick={() => onSelectWorld(p.id as WorldId)}
                  className={`${cardClasses} text-left`}
                >
                  {cardContent}
                </motion.button>
              );
            })}
          </div>
        </section>

        {/* APPLE TV+ STYLE CURATED CINEMA & ANIME SHOWCASE */}
        {(showcaseMovies.length > 0 || animeShowcase.length > 0) && (
          <section id="cinema-reel" className="space-y-12">
            {showcaseMovies.length > 0 && (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-4">
                  <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-white">
                    Trending Cinema & Series
                  </h2>
                  <button
                    type="button"
                    onClick={() => onSelectWorld('net')}
                    className="text-xs sm:text-sm font-medium text-white/65 hover:text-white inline-flex items-center gap-1 transition cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <span>See all</span>
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex gap-4 overflow-x-auto hide-scrollbar pb-2">
                  {showcaseMovies.slice(0, 12).map((m) => (
                    <PosterCard
                      key={`reel-m-${m.imdb_id || m.id}`}
                      movie={m}
                      onClick={() => onSelectWorld('net', m)}
                    />
                  ))}
                </div>
              </div>
            )}

            {animeShowcase.length > 0 && (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-4">
                  <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-white">
                    Anime & Animated Worlds
                  </h2>
                  <button
                    type="button"
                    onClick={() => onSelectWorld('primeanime')}
                    className="text-xs sm:text-sm font-medium text-white/65 hover:text-white inline-flex items-center gap-1 transition cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <span>Open PrimeAnime</span>
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex gap-4 overflow-x-auto hide-scrollbar pb-2">
                  {animeShowcase.slice(0, 12).map((m) => (
                    <PosterCard
                      key={`reel-a-${m.imdb_id || m.id}`}
                      movie={m}
                      onClick={() => onSelectWorld('net', m)}
                    />
                  ))}
                </div>
              </div>
            )}
          </section>
        )}

        {/* SERENE APPLE GLASS TELEGRAM UPDATES CARD */}
        <section id="updates">
          <div className="relative rounded-[28px] p-6 sm:p-10 bg-white/[0.04] backdrop-blur-3xl border border-white/[0.12] shadow-[inset_0_1px_0_rgba(255,255,255,0.14),0_20px_50px_rgba(0,0,0,0.45)] overflow-hidden">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -right-20 -top-20 w-72 h-72 rounded-full blur-3xl opacity-30"
              style={{ background: 'radial-gradient(circle, rgba(229,9,20,0.35), transparent 70%)' }}
            />

            <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
              <div className="space-y-2 max-w-xl">
                <p className="text-xs font-medium text-white/55">Community · Official Channel</p>
                <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
                  Stay connected with PRIMEFLIX.
                </h2>
                <p className="text-sm text-white/65 leading-relaxed">
                  Get instant release notices, platform updates, and channel announcements directly on Telegram.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3 shrink-0">
                <a
                  href={TELEGRAM_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 px-6 py-3 rounded-full bg-white hover:bg-neutral-200 text-black text-sm font-semibold transition active:scale-[0.98] whitespace-nowrap"
                >
                  <Send className="w-4 h-4" />
                  <span>Join Telegram</span>
                </a>
                <a
                  href={TELEGRAM_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center px-5 py-3 rounded-full bg-white/[0.08] hover:bg-white/[0.15] border border-white/[0.16] text-white text-sm font-medium transition whitespace-nowrap"
                >
                  @PrimeFlixVexo
                </a>
              </div>
            </div>
          </div>
        </section>

        {/* QUIET APPLE-STYLE FOOTER */}
        <footer className="border-t border-white/[0.08] pt-8 pb-4 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-6">
              <span className="font-display-brand text-xl tracking-wider text-white">
                PRIME<span className="text-[#FF3B47]">FLIX</span>
              </span>
              <div className="flex flex-wrap items-center gap-5 text-xs font-medium text-white/60">
                <button
                  type="button"
                  onClick={() => scrollToSection('platforms')}
                  className="hover:text-white transition cursor-pointer"
                >
                  Platforms
                </button>
                <a
                  href={PRIME_VERSE_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:text-white transition"
                >
                  PRIME VERSE
                </a>
                <a
                  href={TELEGRAM_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:text-white transition"
                >
                  Telegram Updates
                </a>
              </div>
            </div>

            <p className="text-xs text-white/50">PRIMEFLIX Vexo</p>
          </div>

          <p className="text-xs text-white/40 leading-relaxed max-w-3xl">
            PRIMEFLIX is an independent platform hub. It is not affiliated with, endorsed by, or officially associated with Netflix, Sony LIV or any other third-party platform or brand. All platform names, logos and trademarks are the property of their respective owners and are used solely to identify the respective platforms.
          </p>

          <p className="text-xs text-white/40">© 2026 PRIMEFLIX Vexo. All rights reserved.</p>
        </footer>
      </main>
    </div>
  );
};
