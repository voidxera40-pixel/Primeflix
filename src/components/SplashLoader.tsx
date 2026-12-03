import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';

interface SplashLoaderProps {
  onComplete: () => void;
  durationMs?: number;
}

export const SplashLoader: React.FC<SplashLoaderProps> = ({
  onComplete,
  durationMs = 1900,
}) => {
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    let rafId = 0;
    let done = false;
    const start = performance.now();

    const finish = () => {
      if (done) return;
      done = true;
      setProgress(100);
      onComplete();
    };

    const hardFallback = window.setTimeout(finish, durationMs + 320);

    const step = (now: number) => {
      if (done) return;
      const elapsed = now - start;
      const ratio = Math.min(1, elapsed / durationMs);
      const eased = 1 - Math.pow(1 - ratio, 2.2);
      setProgress(Math.round(eased * 100));

      if (ratio < 1) {
        rafId = requestAnimationFrame(step);
      } else {
        window.setTimeout(finish, 140);
      }
    };

    rafId = requestAnimationFrame(step);
    return () => {
      done = true;
      cancelAnimationFrame(rafId);
      window.clearTimeout(hardFallback);
    };
  }, [durationMs, onComplete]);

  return (
    <motion.div
      initial={{ opacity: 1 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.3, ease: 'easeOut' }}
      className="fixed inset-0 z-[100] bg-black flex flex-col items-center justify-center px-6 select-none"
      aria-label="Loading PRIMEFLIX"
    >
      <div className="flex flex-col items-center">
        <motion.div
          initial={{
            opacity: 0.45,
            scale: 0.9,
            filter: 'blur(12px)',
          }}
          animate={{
            opacity: 1,
            scale: 1,
            filter: 'blur(0px)',
          }}
          transition={{
            duration: 0.55,
            ease: [0.16, 1, 0.3, 1],
          }}
          className="font-display-brand text-5xl sm:text-6xl tracking-[0.06em] text-[#E50914] leading-none"
          style={{
            textShadow: '0 0 28px rgba(229, 9, 20, 0.7), 0 0 60px rgba(229, 9, 20, 0.28)',
          }}
        >
          PRIMEFLIX
        </motion.div>

        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.15, duration: 0.25 }}
          className="mt-4 w-56 sm:w-64 h-[2.5px] bg-[#2a1214] rounded-full overflow-hidden"
        >
          <div
            className="h-full bg-[#E50914] rounded-full transition-[width] duration-75 ease-linear"
            style={{
              width: `${progress}%`,
              boxShadow: '0 0 10px rgba(229, 9, 20, 0.85)',
            }}
          />
        </motion.div>
      </div>
    </motion.div>
  );
};
