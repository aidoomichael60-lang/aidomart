import React from 'react';

interface PromoTagGraphicProps {
  discountPercent: number;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

/**
 * Automatically generated vector discount tag badge overlaid on promoted product imagery
 * so buyers can immediately spot active seller percentage deals at a glance.
 */
export function PromoTagGraphic({
  discountPercent,
  size = 'sm',
  className = '',
}: PromoTagGraphicProps) {
  const gradId = React.useId();
  const pct = Math.max(1, Math.min(99, Math.round(discountPercent)));
  const dimensions =
    size === 'lg'
      ? 'w-[72px] h-[72px] sm:w-[86px] sm:h-[86px]'
      : size === 'md'
        ? 'w-12 h-12 sm:w-14 sm:h-14'
        : 'w-10 h-10 sm:w-14 sm:h-14';

  const pctFontSize = pct >= 10 ? 22 : 24;

  return (
    <div
      className={`pointer-events-none select-none ${dimensions} ${className}`}
      aria-label={`${pct}% off promotion`}
    >
      <svg
        viewBox="0 0 80 80"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="w-full h-full drop-shadow-[0_3px_8px_rgba(11,31,58,0.35)]"
      >
        <defs>
          <linearGradient id={gradId} x1="6" y1="6" x2="74" y2="74" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#F97316" />
            <stop offset="100%" stopColor="#C2410C" />
          </linearGradient>
        </defs>
        {/* Die-cut corner tag silhouette with clean white stroke for separation over any photo */}
        <path
          d="M10 4H70C73.3137 4 76 6.68629 76 10V56.5C76 58.38 74.98 60.11 73.34 61.03L42.54 78.28C40.96 79.16 39.04 79.16 37.46 78.28L6.66 61.03C5.02 60.11 4 58.38 4 56.5V10C4 6.68629 6.68629 4 10 4Z"
          fill={`url(#${gradId})`}
          stroke="#FFFFFF"
          strokeWidth="2.5"
        />
        {/* Crisp navy header strip */}
        <path
          d="M5.5 10C5.5 7.51472 7.51472 5.5 10 5.5H70C72.4853 5.5 74.5 7.51472 74.5 10V21H5.5V10Z"
          fill="#0B1F3A"
        />
        <text
          x="40"
          y="16.2"
          textAnchor="middle"
          fill="#FDBA74"
          fontSize="8.5"
          fontWeight="800"
          letterSpacing="1.1"
          fontFamily="Plus Jakarta Sans, Inter, system-ui, sans-serif"
        >
          PROMO
        </text>
        <text
          x="40"
          y="46"
          textAnchor="middle"
          fill="#FFFFFF"
          fontSize={pctFontSize}
          fontWeight="800"
          fontFamily="JetBrains Mono, monospace"
        >
          -{pct}%
        </text>
        <text
          x="40"
          y="61"
          textAnchor="middle"
          fill="#FFF7ED"
          fontSize="10"
          fontWeight="800"
          letterSpacing="1.6"
          fontFamily="Plus Jakarta Sans, Inter, system-ui, sans-serif"
        >
          OFF
        </text>
      </svg>
    </div>
  );
}
