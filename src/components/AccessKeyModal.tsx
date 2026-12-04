import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  KeyRound,
  Loader2,
  Lock,
  Sparkles,
  X,
} from 'lucide-react';
import { WorldId } from '../types';
import {
  createArolinksTask,
  hasActiveAccessKey,
  syncAccessKeyStatus,
} from '../utils/accessKey';
import { getShieldHeaders } from '../utils/apiCache';

interface AccessKeyModalProps {
  open: boolean;
  title?: string;
  world?: WorldId;
  onClose: () => void;
  onUnlocked: () => void;
}

export const AccessKeyModal: React.FC<AccessKeyModalProps> = ({
  open,
  title,
  world,
  onClose,
  onUnlocked,
}) => {
  const [loading, setLoading] = useState(false);
  const [taskUrl, setTaskUrl] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!open) {
      setLoading(false);
      setTaskUrl('');
      setErrorMsg('');
      return;
    }

    const checkIfUnlockedElsewhere = async () => {
      if (hasActiveAccessKey()) {
        onUnlocked();
        return;
      }
      try {
        const st = await syncAccessKeyStatus(getShieldHeaders());
        if (st.hasKey) {
          onUnlocked();
        }
      } catch {
        // ignore background check error
      }
    };

    const handleFocusOrStorage = () => {
      void checkIfUnlockedElsewhere();
    };

    window.addEventListener('focus', handleFocusOrStorage);
    window.addEventListener('storage', handleFocusOrStorage);
    return () => {
      window.removeEventListener('focus', handleFocusOrStorage);
      window.removeEventListener('storage', handleFocusOrStorage);
    };
  }, [open, onUnlocked]);

  if (!open) return null;

  const isInIframe =
    typeof window !== 'undefined' &&
    (() => {
      try {
        return window.self !== window.top;
      } catch {
        return true;
      }
    })();

  const handleGenerateKeyTask = async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const { shortUrl } = await createArolinksTask(getShieldHeaders(), world);
      setTaskUrl(shortUrl);
      if (!isInIframe) {
        window.location.assign(shortUrl);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Unable to start task right now. Please try again.'
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[125] bg-black/80 backdrop-blur-xl flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pf-key-modal-title"
    >
      <div className="relative w-full max-w-md rounded-3xl bg-[#101118] border border-white/[0.14] shadow-[0_28px_90px_rgba(0,0,0,0.85)] p-6 sm:p-7 overflow-hidden">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-20 left-1/2 -translate-x-1/2 w-72 h-40 rounded-full blur-3xl opacity-35"
          style={{ background: 'radial-gradient(circle, #E50914, transparent 70%)' }}
        />

        <button
          type="button"
          onClick={onClose}
          aria-label="Close popup"
          className="absolute top-4 right-4 w-9 h-9 rounded-full bg-white/[0.06] hover:bg-white/[0.14] border border-white/[0.1] flex items-center justify-center text-neutral-300 hover:text-white transition cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="relative z-10 flex flex-col items-center text-center space-y-5">
          <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-[#2a090d] to-[#11121a] border border-[#E50914]/40 flex items-center justify-center shadow-[0_12px_36px_rgba(229,9,20,0.28)]">
            <KeyRound className="w-7 h-7 text-[#FF4B55]" />
          </div>

          <div className="space-y-2 max-w-sm">
            <p className="text-xs font-semibold text-[#FF6B73] tracking-wide">
              24-Hour Free Access Key
            </p>
            <h2
              id="pf-key-modal-title"
              className="text-2xl font-bold text-white tracking-tight text-balance"
            >
              Get Key to Watch
            </h2>
            {title && (
              <p className="text-xs font-medium text-white/75 truncate max-w-[280px] mx-auto">
                Selected: <span className="text-white font-semibold">{title}</span>
              </p>
            )}
            <p className="text-sm text-neutral-400 leading-relaxed">
              Play karne ke liye chhota sa task complete karein. Task complete hote hi aap wapas website par redirect honge aur aapko <strong className="text-white">24 ghante</strong> ka full access milega.
            </p>
          </div>

          <div className="w-full rounded-2xl bg-white/[0.03] border border-white/[0.08] p-4 text-left space-y-2.5 text-xs text-neutral-300">
            <div className="flex items-center gap-2.5">
              <Sparkles className="w-4 h-4 text-[#FF6B73] shrink-0" />
              <span>Har user ke liye unique random Arolinks task link banta hai</span>
            </div>
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>Task poora karne par automatic redirect hokar key unlock hogi</span>
            </div>
            <div className="flex items-center gap-2.5">
              <Clock className="w-4 h-4 text-sky-400 shrink-0" />
              <span>24 ghante baad key expire hogi aur phir naya Get Key task aayega</span>
            </div>
          </div>

          {!taskUrl ? (
            <button
              type="button"
              disabled={loading}
              onClick={handleGenerateKeyTask}
              className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-[#E50914] hover:bg-[#f0131f] text-white text-sm font-bold shadow-[0_12px_32px_rgba(229,9,20,0.35)] transition active:scale-[0.98] flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Generating Your Unique Key Link...</span>
                </>
              ) : (
                <>
                  <KeyRound className="w-4 h-4" />
                  <span>Get Key (24 Hours Access)</span>
                </>
              )}
            </button>
          ) : (
            <div className="w-full space-y-2.5">
              <a
                href={taskUrl}
                target={isInIframe ? '_blank' : '_self'}
                rel="noopener noreferrer"
                className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black text-sm font-bold transition active:scale-[0.98] flex items-center justify-center gap-2"
              >
                <ExternalLink className="w-4 h-4" />
                <span>Open Task Link & Unlock Key</span>
              </a>
              <p className="text-[11px] text-neutral-400">
                Task complete karne ke baad aap automatically wapas website par aa jayenge.
              </p>
            </div>
          )}

          {errorMsg && (
            <p className="text-xs text-red-400 font-medium">{errorMsg}</p>
          )}

          <div className="flex items-center justify-center gap-1.5 text-[11px] text-neutral-500">
            <Lock className="w-3 h-3" />
            <span>Anti-bypass protected · Single-use per user key</span>
          </div>
        </div>
      </div>
    </div>
  );
};
