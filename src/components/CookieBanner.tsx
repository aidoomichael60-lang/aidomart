import React, { useState } from 'react';
import { getCookieConsent, setCookieConsent, trackPageView } from '../lib/analytics';

interface CookieBannerProps {
  onNavigate: (path: string) => void;
}

export function CookieBanner({ onNavigate }: CookieBannerProps) {
  const [visible, setVisible] = useState(() => getCookieConsent() === null);

  if (!visible) return null;

  const choose = (choice: 'accepted' | 'essential') => {
    setCookieConsent(choice);
    setVisible(false);
    if (choice === 'accepted') {
      trackPageView(window.location.pathname + window.location.search);
    }
  };

  return (
    <div
      role="region"
      aria-label="Cookie preferences"
      className="fixed bottom-0 inset-x-0 z-40 bg-white border-t border-slate-200 shadow-lg"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <p className="text-xs text-slate-700 leading-relaxed">
          We use essential cookies for sign-in, security, and your cart. Optional analytics cookies help us improve AIDOOMART.{' '}
          <button
            type="button"
            onClick={() => onNavigate('/privacy-policy')}
            className="font-semibold text-[#0B1F3A] underline hover:text-[#F97316]"
          >
            Privacy &amp; Cookie Policy
          </button>
          .
        </p>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => choose('essential')}
            className="flex-1 sm:flex-none min-h-[38px] px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-[#0B1F3A] text-xs font-semibold whitespace-nowrap"
          >
            Essential Only
          </button>
          <button
            type="button"
            onClick={() => choose('accepted')}
            className="flex-1 sm:flex-none min-h-[38px] px-3.5 py-2 rounded-lg bg-[#0B1F3A] hover:bg-[#122E53] text-white text-xs font-semibold whitespace-nowrap"
          >
            Accept Analytics
          </button>
        </div>
      </div>
    </div>
  );
}
