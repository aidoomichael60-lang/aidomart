import React from 'react';
import { getCampaignTheme } from '../utils/campaignTheme';

interface PromoTagGraphicProps {
  discountPercent: number;
  campaignType?: string | null;
  title?: string | null;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

/**
 * Occasion-aware vector celebration badge overlaid on products and live
 * campaign previews for automatic discounts (no promo code required).
 */
export function PromoTagGraphic({
  discountPercent,
  campaignType,
  title,
  size = 'sm',
  className = '',
}: PromoTagGraphicProps) {
  const gradId = React.useId();
  const shineId = React.useId();
  const pct = Math.max(1, Math.min(99, Math.round(discountPercent)));
  const theme = getCampaignTheme(campaignType, title);

  const dimensions =
    size === 'lg'
      ? 'w-[78px] h-[78px] sm:w-[96px] sm:h-[96px]'
      : size === 'md'
        ? 'w-12 h-12 sm:w-14 sm:h-14'
        : 'w-11 h-11 sm:w-14 sm:h-14';

  const pctFontSize = pct >= 10 ? 21 : 23;
  const tagFontSize = theme.badgeTag.length >= 7 ? 6.2 : theme.badgeTag.length >= 6 ? 6.8 : 7.4;

  // Different badge silhouette per occasion family
  const sealPath =
    theme.id === 'eid'
      ? 'M46 9L56 17L69 17L73 29L83 37L79 50L83 62L71 69L66 80L53 78L46 84L39 78L26 80L21 69L9 62L13 50L9 37L19 29L23 17L36 17L46 9Z'
      : theme.id === 'blackfriday'
        ? 'M46 9L58 14L71 13L76 26L84 36L80 48L84 60L75 70L68 80L55 78L46 83L37 78L24 80L17 70L8 60L12 48L8 36L16 26L21 13L34 14L46 9Z'
        : theme.id === 'christmas' || theme.id === 'easter' || theme.id === 'valentine'
          ? 'M46 10C51 10 54 16 59 17C64 18 69 14 73 19C77 23 73 28 75 33C76 38 82 41 82 46C82 51 76 54 75 59C73 64 77 69 73 73C69 78 64 74 59 75C54 76 51 82 46 82C41 82 38 76 33 75C28 74 23 78 19 73C15 69 19 64 17 59C16 54 10 51 10 46C10 41 16 38 17 33C19 28 15 23 19 19C23 14 28 18 33 17C38 16 41 10 46 10Z'
          : 'M46 10L53.4 17.5L63.8 15.2L66.8 25.3L76.9 28.3L74.6 38.7L82 46L74.6 53.4L76.9 63.8L66.8 66.8L63.8 76.9L53.4 74.6L46 82L38.7 74.6L28.3 76.9L25.3 66.8L15.2 63.8L17.5 53.4L10 46L17.5 38.7L15.2 28.3L25.3 25.3L28.3 15.2L38.7 17.5L46 10Z';

  const [c1, c2, c3, c4] = theme.confettiColors;

  return (
    <div
      className={`pointer-events-none select-none ${dimensions} ${className}`}
      aria-label={`${pct}% off ${theme.shortSaleLabel}`}
    >
      <svg
        viewBox="0 0 92 92"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="w-full h-full drop-shadow-[0_4px_10px_rgba(11,31,58,0.4)]"
      >
        <defs>
          <linearGradient id={gradId} x1="12" y1="10" x2="80" y2="82" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={theme.gradientStart} />
            <stop offset="52%" stopColor={theme.gradientMid} />
            <stop offset="100%" stopColor={theme.gradientEnd} />
          </linearGradient>
          <linearGradient id={shineId} x1="46" y1="8" x2="46" y2="42" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.3" />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
          </linearGradient>
        </defs>

        {/* Occasion-specific floating decorations */}
        {theme.id === 'christmas' && (
          <g>
            {/* Snowflakes */}
            <path d="M12 12V20M8 16H16M9.2 13.2L14.8 18.8M14.8 13.2L9.2 18.8" stroke="#FFFFFF" strokeWidth="1.4" strokeLinecap="round" />
            <path d="M80 68V76M76 72H84M77.2 69.2L82.8 74.8M82.8 69.2L77.2 74.8" stroke="#FFFFFF" strokeWidth="1.3" strokeLinecap="round" />
            {/* Gold star */}
            <path d="M78 8L80 13L85.5 13.4L81.3 17L82.6 22.3L78 19.4L73.4 22.3L74.7 17L70.5 13.4L76 13L78 8Z" fill="#FDE047" stroke="#A16207" strokeWidth="0.6" />
            {/* Holly berries */}
            <circle cx="11" cy="74" r="2.6" fill="#DC2626" stroke="#FFFFFF" strokeWidth="0.7" />
            <circle cx="15.5" cy="76.5" r="2.3" fill="#DC2626" stroke="#FFFFFF" strokeWidth="0.7" />
            <circle cx="14.5" cy="71.5" r="2.1" fill="#16A34A" />
          </g>
        )}

        {theme.id === 'newyear' && (
          <g>
            {/* Firework starbursts */}
            <path d="M14 9V17M10 13H18M11.2 10.2L16.8 15.8M16.8 10.2L11.2 15.8" stroke="#FCD34D" strokeWidth="1.3" strokeLinecap="round" />
            <path d="M78 10V18M74 14H82M75.2 11.2L80.8 16.8M80.8 11.2L75.2 16.8" stroke="#38BDF8" strokeWidth="1.3" strokeLinecap="round" />
            <path d="M79 68L80.6 72L84.5 73.5L80.6 75L79 79L77.4 75L73.5 73.5L77.4 72L79 68Z" fill="#FDE68A" />
            <path d="M12 68L13.3 71.2L16.5 72.5L13.3 73.8L12 77L10.7 73.8L7.5 72.5L10.7 71.2L12 68Z" fill="#FCD34D" />
          </g>
        )}

        {theme.id === 'valentine' && (
          <g>
            {/* Floating hearts */}
            <path d="M14 19C14 19 8 15.2 8 11.6C8 9.7 9.5 8.5 11.1 8.5C12.4 8.5 13.5 9.2 14 10.2C14.5 9.2 15.6 8.5 16.9 8.5C18.5 8.5 20 9.7 20 11.6C20 15.2 14 19 14 19Z" fill="#F43F5E" stroke="#FFFFFF" strokeWidth="0.9" />
            <path d="M79 20C79 20 74.5 17.2 74.5 14.5C74.5 13.1 75.6 12.2 76.8 12.2C77.8 12.2 78.6 12.7 79 13.5C79.4 12.7 80.2 12.2 81.2 12.2C82.4 12.2 83.5 13.1 83.5 14.5C83.5 17.2 79 20 79 20Z" fill="#FB7185" stroke="#FFFFFF" strokeWidth="0.8" />
            <path d="M77 77C77 77 72 74 72 71C72 69.4 73.2 68.4 74.6 68.4C75.7 68.4 76.5 69 77 69.9C77.5 69 78.3 68.4 79.4 68.4C80.8 68.4 82 69.4 82 71C82 74 77 77 77 77Z" fill="#E11D48" stroke="#FFFFFF" strokeWidth="0.8" />
            <circle cx="10" cy="73" r="2.2" fill="#FDE047" />
          </g>
        )}

        {theme.id === 'ghana' && (
          <g>
            {/* Tricolor ribbons */}
            <rect x="6" y="12" width="7" height="3" rx="1" transform="rotate(-24 6 12)" fill="#CE1126" />
            <rect x="78" y="12" width="7" height="3" rx="1" transform="rotate(24 78 12)" fill="#006B3F" />
            <rect x="6" y="72" width="7" height="3" rx="1" transform="rotate(24 6 72)" fill="#FCD116" />
            <rect x="78" y="72" width="7" height="3" rx="1" transform="rotate(-24 78 72)" fill="#CE1126" />
            {/* Iconic Black Star accent */}
            <path d="M46 1L48 6L53.2 6.2L49.1 9.5L50.5 14.5L46 11.7L41.5 14.5L42.9 9.5L38.8 6.2L44 6L46 1Z" fill="#111827" stroke="#FCD116" strokeWidth="0.8" />
          </g>
        )}

        {theme.id === 'eid' && (
          <g>
            {/* Gold crescent moon */}
            <path d="M81 10C77.5 10.6 75 13.7 75 17.3C75 21.4 78.3 24.7 82.4 24.7C83.3 24.7 84.2 24.5 85 24.2C83.6 26.2 81.2 27.4 78.5 27.4C74.1 27.4 70.6 23.9 70.6 19.5C70.6 15.1 74.1 11.6 78.5 11.6C79.4 11.6 80.2 11.8 81 12Z" fill="#FBBF24" stroke="#064E3B" strokeWidth="0.5" />
            {/* Stars */}
            <path d="M13 10L14.5 13.5L18 14L15.3 16.5L16.1 20L13 18.2L9.9 20L10.7 16.5L8 14L11.5 13.5L13 10Z" fill="#FDE68A" />
            <path d="M14 68L15.3 71L18.5 72.2L15.3 73.4L14 76.5L12.7 73.4L9.5 72.2L12.7 71L14 68Z" fill="#FBBF24" />
            <circle cx="82" cy="70" r="2.2" fill="#34D399" />
          </g>
        )}

        {(theme.id === 'blackfriday' || theme.id === 'flash') && (
          <g>
            {/* Lightning bolts */}
            <path d="M17 6L10 17H15L12 26L20 14H15L17 6Z" fill="#FACC15" stroke="#9A3412" strokeWidth="0.6" strokeLinejoin="round" />
            <path d="M81 66L74 77H79L76 86L84 74H79L81 66Z" fill="#FACC15" stroke="#9A3412" strokeWidth="0.6" strokeLinejoin="round" />
            <circle cx="82" cy="14" r="2.2" fill={c1} />
            <circle cx="8" cy="70" r="2" fill={c2} />
          </g>
        )}

        {theme.id === 'easter' && (
          <g>
            {/* Spring blossom dots */}
            <circle cx="13" cy="13" r="3" fill="#F9A8D4" stroke="#FFFFFF" strokeWidth="0.8" />
            <circle cx="79" cy="14" r="3" fill="#6EE7B7" stroke="#FFFFFF" strokeWidth="0.8" />
            <circle cx="12" cy="73" r="3" fill="#FDE047" stroke="#FFFFFF" strokeWidth="0.8" />
            <circle cx="80" cy="73" r="3" fill="#C4B5FD" stroke="#FFFFFF" strokeWidth="0.8" />
            <circle cx="46" cy="5" r="2" fill="#FDE047" />
          </g>
        )}

        {(theme.id === 'anniversary' || theme.id === 'welcome' || theme.id === 'school' || theme.id === 'special' || theme.id === 'general') && (
          <g>
            {/* Festive confetti pieces & sparkles */}
            <rect x="7" y="15" width="5.2" height="2.6" rx="1.2" transform="rotate(-28 7 15)" fill={c1} />
            <rect x="77" y="11" width="5.6" height="2.6" rx="1.2" transform="rotate(30 77 11)" fill={c2} />
            <rect x="80" y="70" width="5.2" height="2.6" rx="1.2" transform="rotate(-22 80 70)" fill={c3} />
            <rect x="6" y="72" width="5.2" height="2.6" rx="1.2" transform="rotate(24 6 72)" fill={c4} />
            <circle cx="14" cy="8" r="2.2" fill={c4} />
            <circle cx="85" cy="40" r="1.9" fill={c1} />
            <path d="M78 23L79.6 26.9L83.5 28.5L79.6 30.1L78 34L76.4 30.1L72.5 28.5L76.4 26.9L78 23Z" fill="#FEF08A" stroke="#CA8A04" strokeWidth="0.5" />
            <path d="M14 61L15.3 64.1L18.4 65.4L15.3 66.7L14 69.8L12.7 66.7L9.6 65.4L12.7 64.1L14 61Z" fill="#FEF08A" stroke="#CA8A04" strokeWidth="0.5" />
          </g>
        )}

        {/* Main festive badge seal */}
        <path
          d={sealPath}
          fill={`url(#${gradId})`}
          stroke="#FFFFFF"
          strokeWidth="2.8"
          strokeLinejoin="round"
        />

        {/* Inner dashed ring & soft sheen */}
        <circle
          cx="46"
          cy="46"
          r="26"
          fill={`url(#${shineId})`}
          stroke={theme.strokeAccent}
          strokeWidth="1.4"
          strokeDasharray={theme.id === 'blackfriday' ? '5 2' : '3 2.4'}
        />

        {/* Top occasion label pill */}
        <rect
          x="22"
          y="21"
          width="48"
          height="12"
          rx="6"
          fill={theme.pillBg}
          stroke="#FFFFFF"
          strokeWidth="1.2"
        />
        <text
          x="46"
          y="29.6"
          textAnchor="middle"
          fill={theme.pillText}
          fontSize={tagFontSize}
          fontWeight="800"
          letterSpacing="0.8"
          fontFamily="Plus Jakarta Sans, system-ui, sans-serif"
        >
          {theme.badgeTag}
        </text>

        {/* Bold percentage figure */}
        <text
          x="46"
          y="53.5"
          textAnchor="middle"
          fill="#FFFFFF"
          fontSize={pctFontSize}
          fontWeight="800"
          fontFamily="JetBrains Mono, monospace"
        >
          -{pct}%
        </text>

        {/* Bottom footer word */}
        <text
          x="46"
          y="65.5"
          textAnchor="middle"
          fill="#FEF9C3"
          fontSize="9"
          fontWeight="800"
          letterSpacing="1.8"
          fontFamily="Plus Jakarta Sans, system-ui, sans-serif"
        >
          {theme.footerText}
        </text>
      </svg>
    </div>
  );
}
