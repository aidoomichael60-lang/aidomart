import React from 'react';

export function VerifiedBadge({ size = 'sm' }: { size?: 'sm' | 'md' }) {
  const dim = size === 'md' ? 'w-5 h-5' : 'w-4 h-4';
  return (
    <span
      title="Verified Seller — Approved by AIDOOMART Administration"
      aria-label="Verified Seller"
      className="inline-flex items-center justify-center shrink-0 align-middle"
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        className={dim}
        aria-hidden="true"
      >
        <path
          d="M12 2L14.8 4.1L18.3 3.7L19.6 7L22.6 8.9L21.8 12.3L23.1 15.5L20.4 17.8L19.6 21.2L16.1 21.3L13.5 23.6L10.5 22.1L7.1 23.1L5.2 20.1L1.9 19.3L2 15.8L0.3 12.9L2.2 10L1.8 6.5L4.9 4.9L6.7 1.9L10.1 2.7L12 2Z"
          fill="#F97316"
        />
        <path
          d="M8.7 12.3L11 14.6L15.6 9.8"
          stroke="#FFFFFF"
          strokeWidth="2.3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <span className="sr-only">Verified Seller</span>
    </span>
  );
}

