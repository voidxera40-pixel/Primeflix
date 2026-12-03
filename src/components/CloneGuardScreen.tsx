import React from 'react';
import { ShieldAlert, Lock } from 'lucide-react';
import primeflixLogo from '../assets/images/primeflix_main_logo_1795700832603.jpg';

interface CloneGuardScreenProps {
  reason?: string;
}

export const CloneGuardScreen: React.FC<CloneGuardScreenProps> = ({ reason }) => {
  return (
    <div
      className="fixed inset-0 z-[200] bg-[#060608] text-white flex items-center justify-center p-5 overflow-y-auto"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="pf-clone-block-title"
    >
      <div
        className="pointer-events-none fixed inset-0"
        style={{
          background:
            'radial-gradient(circle at 50% 0%, rgba(229, 9, 20, 0.28), transparent 62%)',
        }}
        aria-hidden="true"
      />

      <div className="relative w-full max-w-md rounded-3xl bg-[#0e0f14]/95 border border-red-500/40 p-7 sm:p-8 shadow-[0_24px_80px_rgba(0,0,0,0.85)] text-center space-y-5">
        <div className="flex flex-col items-center space-y-4">
          <div className="relative">
            <div className="w-16 h-16 rounded-2xl bg-[#100a0d] border border-white/15 overflow-hidden shadow-lg">
              <img
                src={primeflixLogo}
                alt="PRIMEFLIX"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
            <div className="absolute -bottom-1.5 -right-1.5 w-7 h-7 rounded-full bg-[#0e0f14] border border-red-500 flex items-center justify-center shadow-md">
              <Lock className="w-3.5 h-3.5 text-red-400" />
            </div>
          </div>

          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-400 tracking-wide uppercase">
            <ShieldAlert className="w-4 h-4" />
            <span>PRIMEFLIX Anti-Clone Shield</span>
          </div>

          <h1
            id="pf-clone-block-title"
            className="text-2xl font-bold text-white tracking-tight text-balance"
          >
            Website &amp; API Cloning Blocked
          </h1>

          <p className="text-sm text-neutral-300 leading-relaxed">
            Apni hadd me raho — yeh website aur iske APIs clone ya copy nahi ho sakte.
            Unauthorized cloning, mirroring, and automated scraping of PRIMEFLIX are
            strictly blocked.
          </p>

          {reason && (
            <div className="w-full rounded-xl bg-red-500/10 border border-red-500/25 px-3.5 py-2.5 text-xs font-medium text-red-300">
              {reason}
            </div>
          )}

          <p className="text-xs text-neutral-500">
            Access is restricted exclusively to the official PRIMEFLIX deployment.
          </p>
        </div>
      </div>
    </div>
  );
};
