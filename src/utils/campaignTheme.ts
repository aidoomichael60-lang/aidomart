export type CampaignMotif =
  | 'christmas'
  | 'newyear'
  | 'valentine'
  | 'ghana'
  | 'eid'
  | 'easter'
  | 'blackfriday'
  | 'flash'
  | 'anniversary'
  | 'school'
  | 'special'
  | 'welcome'
  | 'general';

export interface CampaignTheme {
  id: CampaignMotif;
  label: string;
  badgeTag: string;
  shortSaleLabel: string;
  tagline: string;
  gradientStart: string;
  gradientMid: string;
  gradientEnd: string;
  strokeAccent: string;
  pillBg: string;
  pillText: string;
  footerText: string;
  confettiColors: string[];
  bannerClass: string;
  iconBoxClass: string;
  titleTextClass: string;
  chipClass: string;
}

export const OCCASION_CAMPAIGN_OPTIONS: Array<{
  value: string;
  label: string;
  forNewBuyers?: boolean;
}> = [
  { value: 'Christmas / New Year', label: 'Christmas / Festive Season' },
  { value: 'New Year', label: 'New Year Celebration' },
  { value: "Valentine's Day", label: "Valentine's Day" },
  { value: 'Easter', label: 'Easter Celebration' },
  { value: 'Independence Day', label: 'Ghana Independence Day' },
  { value: 'Eid / Ramadan', label: 'Eid / Ramadan' },
  { value: 'Black Friday', label: 'Black Friday / Cyber Deal' },
  { value: 'Flash Sale', label: 'Flash Sale' },
  { value: "Mother's / Father's Day", label: "Mother's / Father's Day" },
  { value: 'Back to School', label: 'Back to School' },
  { value: 'Anniversary Sale', label: 'Anniversary / Birthday Sale' },
  { value: 'Newcomer Welcome', label: 'Newcomer Welcome', forNewBuyers: true },
  { value: 'First-Time Customers', label: 'First-Time Customers', forNewBuyers: true },
  { value: 'Holiday / Seasonal', label: 'Holiday / Seasonal Sale' },
  { value: 'General Promotion', label: 'General Sale' },
];

const THEMES: Record<CampaignMotif, CampaignTheme> = {
  christmas: {
    id: 'christmas',
    label: 'Christmas Celebration',
    badgeTag: 'XMAS',
    shortSaleLabel: 'Christmas Sale',
    tagline: 'Festive Christmas savings live! Applied automatically at checkout — no code needed.',
    gradientStart: '#B91C1C',
    gradientMid: '#DC2626',
    gradientEnd: '#14532D',
    strokeAccent: '#FDE047',
    pillBg: '#14532D',
    pillText: '#FEF08A',
    footerText: 'JOY',
    confettiColors: ['#FFFFFF', '#FDE047', '#22C55E', '#EF4444'],
    bannerClass: 'border-emerald-300 bg-gradient-to-r from-red-50 via-white to-emerald-50',
    iconBoxClass: 'bg-gradient-to-br from-red-600 to-emerald-800 text-amber-200',
    titleTextClass: 'text-emerald-950',
    chipClass: 'bg-emerald-900 text-amber-200',
  },
  newyear: {
    id: 'newyear',
    label: 'New Year Celebration',
    badgeTag: 'NEW YR',
    shortSaleLabel: 'New Year Deal',
    tagline: 'Ring in the New Year with automatic checkout savings — no promo code needed.',
    gradientStart: '#1E1B4B',
    gradientMid: '#0F172A',
    gradientEnd: '#312E81',
    strokeAccent: '#FCD34D',
    pillBg: '#F59E0B',
    pillText: '#0F172A',
    footerText: 'OFF',
    confettiColors: ['#FCD34D', '#FDE68A', '#38BDF8', '#E0E7FF'],
    bannerClass: 'border-amber-300 bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white',
    iconBoxClass: 'bg-gradient-to-br from-amber-400 to-yellow-600 text-slate-950',
    titleTextClass: 'text-amber-300',
    chipClass: 'bg-amber-400 text-slate-950',
  },
  valentine: {
    id: 'valentine',
    label: "Valentine's Day",
    badgeTag: 'LOVE',
    shortSaleLabel: "Valentine's Deal",
    tagline: 'Share the love with special automatic savings applied straight at checkout.',
    gradientStart: '#E11D48',
    gradientMid: '#BE123C',
    gradientEnd: '#881337',
    strokeAccent: '#FECDD3',
    pillBg: '#FFF1F2',
    pillText: '#9F1239',
    footerText: 'OFF',
    confettiColors: ['#FB7185', '#FDA4AF', '#FDE047', '#F43F5E'],
    bannerClass: 'border-rose-300 bg-gradient-to-r from-rose-50 via-pink-50 to-red-50',
    iconBoxClass: 'bg-gradient-to-br from-rose-500 to-red-700 text-white',
    titleTextClass: 'text-rose-900',
    chipClass: 'bg-rose-700 text-rose-50',
  },
  ghana: {
    id: 'ghana',
    label: 'Ghana Independence Day',
    badgeTag: 'GHANA',
    shortSaleLabel: 'Ghana Day Sale',
    tagline: 'Celebrating Ghana! Automatic Independence savings apply right at checkout.',
    gradientStart: '#CE1126',
    gradientMid: '#B91C1C',
    gradientEnd: '#006B3F',
    strokeAccent: '#FCD116',
    pillBg: '#FCD116',
    pillText: '#111827',
    footerText: 'OFF',
    confettiColors: ['#CE1126', '#FCD116', '#006B3F', '#111827'],
    bannerClass: 'border-yellow-400 bg-gradient-to-r from-red-50 via-yellow-50 to-emerald-50',
    iconBoxClass: 'bg-gradient-to-br from-[#CE1126] via-amber-500 to-[#006B3F] text-white',
    titleTextClass: 'text-slate-900',
    chipClass: 'bg-[#111827] text-[#FCD116]',
  },
  eid: {
    id: 'eid',
    label: 'Eid / Ramadan',
    badgeTag: 'EID',
    shortSaleLabel: 'Eid Mubarak Sale',
    tagline: 'Blessed seasonal savings applied automatically at checkout — no code required.',
    gradientStart: '#065F46',
    gradientMid: '#047857',
    gradientEnd: '#0F766E',
    strokeAccent: '#FBBF24',
    pillBg: '#FBBF24',
    pillText: '#064E3B',
    footerText: 'OFF',
    confettiColors: ['#FBBF24', '#FDE68A', '#34D399', '#CCFBF1'],
    bannerClass: 'border-emerald-300 bg-gradient-to-r from-emerald-50 via-teal-50 to-amber-50',
    iconBoxClass: 'bg-gradient-to-br from-emerald-800 to-teal-700 text-amber-300',
    titleTextClass: 'text-emerald-950',
    chipClass: 'bg-emerald-900 text-amber-300',
  },
  easter: {
    id: 'easter',
    label: 'Easter Celebration',
    badgeTag: 'EASTER',
    shortSaleLabel: 'Easter Special',
    tagline: 'Fresh Easter savings auto-applied at checkout — enjoy the celebration!',
    gradientStart: '#7C3AED',
    gradientMid: '#8B5CF6',
    gradientEnd: '#0D9488',
    strokeAccent: '#FDE047',
    pillBg: '#FEF08A',
    pillText: '#4C1D95',
    footerText: 'OFF',
    confettiColors: ['#FDE047', '#6EE7B7', '#C4B5FD', '#F9A8D4'],
    bannerClass: 'border-violet-300 bg-gradient-to-r from-violet-50 via-amber-50 to-emerald-50',
    iconBoxClass: 'bg-gradient-to-br from-violet-600 to-teal-500 text-yellow-200',
    titleTextClass: 'text-violet-950',
    chipClass: 'bg-violet-800 text-yellow-200',
  },
  blackfriday: {
    id: 'blackfriday',
    label: 'Black Friday Deal',
    badgeTag: 'DEAL',
    shortSaleLabel: 'Black Friday',
    tagline: 'Mega deal unlocked! Savings apply automatically at checkout — no code needed.',
    gradientStart: '#09090B',
    gradientMid: '#18181B',
    gradientEnd: '#EA580C',
    strokeAccent: '#FACC15',
    pillBg: '#F97316',
    pillText: '#FFFFFF',
    footerText: 'OFF',
    confettiColors: ['#F97316', '#FACC15', '#FB923C', '#FFFFFF'],
    bannerClass: 'border-slate-800 bg-gradient-to-r from-slate-950 via-zinc-900 to-orange-950 text-white',
    iconBoxClass: 'bg-gradient-to-br from-orange-500 to-amber-500 text-slate-950',
    titleTextClass: 'text-amber-300',
    chipClass: 'bg-[#F97316] text-white',
  },
  flash: {
    id: 'flash',
    label: 'Flash Sale',
    badgeTag: 'FLASH',
    shortSaleLabel: 'Flash Sale',
    tagline: 'Limited-time flash drop! Auto-applied at checkout while the clock runs.',
    gradientStart: '#EA580C',
    gradientMid: '#F97316',
    gradientEnd: '#B91C1C',
    strokeAccent: '#FEF08A',
    pillBg: '#111827',
    pillText: '#FDE047',
    footerText: 'OFF',
    confettiColors: ['#FDE047', '#FB923C', '#EF4444', '#FEF08A'],
    bannerClass: 'border-orange-300 bg-gradient-to-r from-orange-50 via-amber-50 to-red-50',
    iconBoxClass: 'bg-gradient-to-br from-orange-500 to-red-600 text-yellow-200',
    titleTextClass: 'text-orange-950',
    chipClass: 'bg-red-700 text-yellow-200',
  },
  anniversary: {
    id: 'anniversary',
    label: 'Anniversary Celebration',
    badgeTag: 'PARTY',
    shortSaleLabel: 'Anniversary Sale',
    tagline: 'Celebrating together with special savings automatically applied at checkout!',
    gradientStart: '#7E22CE',
    gradientMid: '#A21CAF',
    gradientEnd: '#DB2777',
    strokeAccent: '#FDE047',
    pillBg: '#0B1F3A',
    pillText: '#FDE047',
    footerText: 'OFF',
    confettiColors: ['#FDE047', '#F472B6', '#C084FC', '#38BDF8'],
    bannerClass: 'border-fuchsia-300 bg-gradient-to-r from-purple-50 via-fuchsia-50 to-amber-50',
    iconBoxClass: 'bg-gradient-to-br from-purple-700 to-pink-600 text-amber-200',
    titleTextClass: 'text-purple-950',
    chipClass: 'bg-purple-900 text-amber-200',
  },
  school: {
    id: 'school',
    label: 'Back to School',
    badgeTag: 'CAMPUS',
    shortSaleLabel: 'School Sale',
    tagline: 'Smart campus savings applied automatically at checkout — no code required.',
    gradientStart: '#1D4ED8',
    gradientMid: '#0369A1',
    gradientEnd: '#0B1F3A',
    strokeAccent: '#FACC15',
    pillBg: '#FACC15',
    pillText: '#0B1F3A',
    footerText: 'OFF',
    confettiColors: ['#38BDF8', '#FACC15', '#60A5FA', '#34D399'],
    bannerClass: 'border-sky-300 bg-gradient-to-r from-blue-50 via-sky-50 to-amber-50',
    iconBoxClass: 'bg-gradient-to-br from-blue-700 to-sky-600 text-amber-200',
    titleTextClass: 'text-blue-950',
    chipClass: 'bg-blue-900 text-amber-200',
  },
  special: {
    id: 'special',
    label: 'Special Appreciation',
    badgeTag: 'SPECIAL',
    shortSaleLabel: 'Special Offer',
    tagline: 'A special treat for the occasion — discount applies automatically at checkout.',
    gradientStart: '#831843',
    gradientMid: '#BE185D',
    gradientEnd: '#9D174D',
    strokeAccent: '#FDE68A',
    pillBg: '#FEF3C7',
    pillText: '#831843',
    footerText: 'OFF',
    confettiColors: ['#FDE68A', '#F9A8D4', '#FBCFE8', '#F59E0B'],
    bannerClass: 'border-pink-300 bg-gradient-to-r from-pink-50 via-rose-50 to-amber-50',
    iconBoxClass: 'bg-gradient-to-br from-pink-800 to-rose-600 text-amber-200',
    titleTextClass: 'text-pink-950',
    chipClass: 'bg-pink-900 text-amber-200',
  },
  welcome: {
    id: 'welcome',
    label: 'Welcome Offer',
    badgeTag: 'WELCOME',
    shortSaleLabel: 'Welcome Offer',
    tagline: 'Your special welcome savings are ready — auto-applied at checkout, no code needed!',
    gradientStart: '#0B1F3A',
    gradientMid: '#0F4C5C',
    gradientEnd: '#0D9488',
    strokeAccent: '#FBBF24',
    pillBg: '#FBBF24',
    pillText: '#0B1F3A',
    footerText: 'OFF',
    confettiColors: ['#FBBF24', '#2DD4BF', '#38BDF8', '#FB7185'],
    bannerClass: 'border-teal-300 bg-gradient-to-r from-slate-50 via-teal-50 to-amber-50',
    iconBoxClass: 'bg-gradient-to-br from-[#0B1F3A] to-teal-700 text-amber-300',
    titleTextClass: 'text-[#0B1F3A]',
    chipClass: 'bg-[#0B1F3A] text-amber-300',
  },
  general: {
    id: 'general',
    label: 'Special Sale',
    badgeTag: 'SALE!',
    shortSaleLabel: 'Special Sale',
    tagline: 'Special sale live! Applied automatically at checkout — no promo code needed.',
    gradientStart: '#FB923C',
    gradientMid: '#F97316',
    gradientEnd: '#DC2626',
    strokeAccent: '#FDE047',
    pillBg: '#0B1F3A',
    pillText: '#FDE047',
    footerText: 'OFF',
    confettiColors: ['#FACC15', '#34D399', '#38BDF8', '#F43F5E'],
    bannerClass: 'border-amber-300 bg-gradient-to-r from-amber-50 via-orange-50 to-rose-50',
    iconBoxClass: 'bg-gradient-to-br from-[#F97316] to-red-600 text-white',
    titleTextClass: 'text-[#9A3412]',
    chipClass: 'bg-[#0B1F3A] text-amber-300',
  },
};

export function getCampaignTheme(
  campaignType?: string | null,
  title?: string | null
): CampaignTheme {
  const haystack = `${campaignType || ''} ${title || ''}`.toLowerCase();

  if (/christmas|xmas|yuletide|santa|noel|december sale/.test(haystack)) {
    return THEMES.christmas;
  }
  if (/new year|nye|happy new/.test(haystack)) {
    return THEMES.newyear;
  }
  if (/valentine|lover|romance|heart/.test(haystack)) {
    return THEMES.valentine;
  }
  if (/independence|ghana|6th march|march 6|founders/.test(haystack)) {
    return THEMES.ghana;
  }
  if (/\beid\b|ramadan|sallah|salah|mubarak/.test(haystack)) {
    return THEMES.eid;
  }
  if (/easter|resurrection|spring/.test(haystack)) {
    return THEMES.easter;
  }
  if (/black friday|cyber monday|cyber deal/.test(haystack)) {
    return THEMES.blackfriday;
  }
  if (/flash|lightning|quick drop|hours only/.test(haystack)) {
    return THEMES.flash;
  }
  if (/anniversary|birthday|bday|party|celebration|jubilee/.test(haystack)) {
    return THEMES.anniversary;
  }
  if (/school|campus|student|grad|back to/.test(haystack)) {
    return THEMES.school;
  }
  if (/mother|father|mama|papa|dad|women's|men's|valour/.test(haystack)) {
    return THEMES.special;
  }
  if (/welcome|newcomer|first-time|first time|new buyer/.test(haystack)) {
    return THEMES.welcome;
  }
  return THEMES.general;
}
