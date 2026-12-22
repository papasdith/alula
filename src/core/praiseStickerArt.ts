/**
 * 內建 6 款「插畫圖像版」靚靚讚賞貼紙（高解析透明底 SVG DataURL）：
 * - 真實圖像貼紙，與普通文字評語膠囊徹底區分
 * - 支援任意縮放不失真、零網路流量、離線可用、匯出 PDF 原汁原味高清印出
 */

export interface BuiltinPraiseStickerArt {
  id: string;
  label: string;
  imageUrl: string;
  aspectRatio: number;
}

function toSvgDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.trim())}`;
}

export const BUILTIN_PRAISE_STICKERS: readonly BuiltinPraiseStickerArt[] = [
  {
    id: 'praise_flower',
    label: '小紅花・好棒',
    aspectRatio: 1,
    imageUrl: toSvgDataUrl(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160">
        <defs>
          <radialGradient id="fg" cx="50%" cy="40%" r="60%">
            <stop offset="0%" stop-color="#FF7A7A"/>
            <stop offset="100%" stop-color="#E11D48"/>
          </radialGradient>
        </defs>
        <g transform="translate(80,74)">
          <circle cx="0" cy="-36" r="24" fill="url(#fg)" stroke="#BE123C" stroke-width="3"/>
          <circle cx="34" cy="-11" r="24" fill="url(#fg)" stroke="#BE123C" stroke-width="3"/>
          <circle cx="21" cy="29" r="24" fill="url(#fg)" stroke="#BE123C" stroke-width="3"/>
          <circle cx="-21" cy="29" r="24" fill="url(#fg)" stroke="#BE123C" stroke-width="3"/>
          <circle cx="-34" cy="-11" r="24" fill="url(#fg)" stroke="#BE123C" stroke-width="3"/>
          <circle cx="0" cy="0" r="26" fill="#FDE047" stroke="#CA8A04" stroke-width="3.5"/>
          <circle cx="-8" cy="-4" r="3" fill="#713F12"/>
          <circle cx="8" cy="-4" r="3" fill="#713F12"/>
          <circle cx="-13" cy="2" r="3.5" fill="#FCA5A5" opacity="0.85"/>
          <circle cx="13" cy="2" r="3.5" fill="#FCA5A5" opacity="0.85"/>
          <path d="M-8 6 Q0 14 8 6" fill="none" stroke="#713F12" stroke-width="3" stroke-linecap="round"/>
        </g>
        <rect x="34" y="120" width="92" height="28" rx="14" fill="#FFF1F2" stroke="#E11D48" stroke-width="3"/>
        <text x="80" y="140" text-anchor="middle" font-family="PingFang HK, Noto Sans TC, sans-serif" font-size="16" font-weight="900" fill="#BE123C">好棒！</text>
      </svg>
    `),
  },
  {
    id: 'praise_star',
    label: '金星獎章・佳作',
    aspectRatio: 1,
    imageUrl: toSvgDataUrl(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160">
        <defs>
          <linearGradient id="sg" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="#FEF08A"/>
            <stop offset="55%" stop-color="#FACC15"/>
            <stop offset="100%" stop-color="#EA580C"/>
          </linearGradient>
        </defs>
        <path d="M80 12 L98 52 L142 57 L109 87 L118 131 L80 109 L42 131 L51 87 L18 57 L62 52 Z" fill="url(#sg)" stroke="#B45309" stroke-width="4" stroke-linejoin="round"/>
        <circle cx="67" cy="72" r="3.5" fill="#78350F"/>
        <circle cx="93" cy="72" r="3.5" fill="#78350F"/>
        <circle cx="59" cy="80" r="4" fill="#FDA4AF" opacity="0.8"/>
        <circle cx="101" cy="80" r="4" fill="#FDA4AF" opacity="0.8"/>
        <path d="M71 84 Q80 93 89 84" fill="none" stroke="#78350F" stroke-width="3.2" stroke-linecap="round"/>
        <rect x="36" y="122" width="88" height="28" rx="14" fill="#FEF9C3" stroke="#CA8A04" stroke-width="3"/>
        <text x="80" y="142" text-anchor="middle" font-family="PingFang HK, Noto Sans TC, sans-serif" font-size="16" font-weight="900" fill="#92400E">佳作！</text>
      </svg>
    `),
  },
  {
    id: 'praise_seal',
    label: '硃砂印章・妙筆生花',
    aspectRatio: 1,
    imageUrl: toSvgDataUrl(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160">
        <rect x="14" y="14" width="132" height="132" rx="18" fill="#FFF5F5" fill-opacity="0.92" stroke="#C81E1E" stroke-width="7"/>
        <rect x="24" y="24" width="112" height="112" rx="11" fill="none" stroke="#C81E1E" stroke-width="2.5" stroke-dasharray="6 3"/>
        <line x1="80" y1="28" x2="80" y2="132" stroke="#C81E1E" stroke-width="1.5" opacity="0.35"/>
        <line x1="28" y1="80" x2="132" y2="80" stroke="#C81E1E" stroke-width="1.5" opacity="0.35"/>
        <text x="106" y="65" text-anchor="middle" font-family="STKaiti, Kaiti TC, PingFang HK, serif" font-size="36" font-weight="900" fill="#B91C1C">妙</text>
        <text x="106" y="119" text-anchor="middle" font-family="STKaiti, Kaiti TC, PingFang HK, serif" font-size="36" font-weight="900" fill="#B91C1C">筆</text>
        <text x="54" y="65" text-anchor="middle" font-family="STKaiti, Kaiti TC, PingFang HK, serif" font-size="36" font-weight="900" fill="#B91C1C">生</text>
        <text x="54" y="119" text-anchor="middle" font-family="STKaiti, Kaiti TC, PingFang HK, serif" font-size="36" font-weight="900" fill="#B91C1C">花</text>
      </svg>
    `),
  },
  {
    id: 'praise_sprout',
    label: '嫩芽徽章・進步顯著',
    aspectRatio: 1,
    imageUrl: toSvgDataUrl(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160">
        <circle cx="80" cy="76" r="60" fill="#ECFDF5" stroke="#10B981" stroke-width="5"/>
        <circle cx="80" cy="76" r="50" fill="none" stroke="#6EE7B7" stroke-width="2.5" stroke-dasharray="5 4"/>
        <path d="M80 104 L80 62" stroke="#15803D" stroke-width="5" stroke-linecap="round"/>
        <path d="M80 74 C52 72 44 46 66 42 C78 40 82 58 80 74 Z" fill="#34D399" stroke="#047857" stroke-width="3"/>
        <path d="M80 68 C108 66 116 40 94 36 C82 34 78 52 80 68 Z" fill="#4ADE80" stroke="#047857" stroke-width="3"/>
        <ellipse cx="80" cy="106" rx="22" ry="6" fill="#A7F3D0"/>
        <rect x="26" y="120" width="108" height="28" rx="14" fill="#D1FAE5" stroke="#059669" stroke-width="3"/>
        <text x="80" y="140" text-anchor="middle" font-family="PingFang HK, Noto Sans TC, sans-serif" font-size="15" font-weight="900" fill="#065F46">進步顯著</text>
      </svg>
    `),
  },
  {
    id: 'praise_trophy',
    label: '金盃獎章・滿分表現',
    aspectRatio: 1,
    imageUrl: toSvgDataUrl(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160">
        <circle cx="80" cy="76" r="60" fill="#FEFCE8" stroke="#EAB308" stroke-width="5"/>
        <path d="M52 44 H108 V66 C108 86 96 96 80 96 C64 96 52 86 52 66 Z" fill="#FACC15" stroke="#A16207" stroke-width="3.5"/>
        <path d="M52 52 H38 C38 70 46 78 55 76" fill="none" stroke="#A16207" stroke-width="3.5" stroke-linecap="round"/>
        <path d="M108 52 H122 C122 70 114 78 105 76" fill="none" stroke="#A16207" stroke-width="3.5" stroke-linecap="round"/>
        <rect x="74" y="96" width="12" height="14" fill="#EAB308" stroke="#A16207" stroke-width="3"/>
        <rect x="58" y="108" width="44" height="10" rx="4" fill="#CA8A04" stroke="#854D0E" stroke-width="2.5"/>
        <text x="80" y="75" text-anchor="middle" font-family="ui-sans-serif, sans-serif" font-size="20" font-weight="900" fill="#854D0E">100</text>
        <rect x="26" y="122" width="108" height="28" rx="14" fill="#FEF08A" stroke="#CA8A04" stroke-width="3"/>
        <text x="80" y="142" text-anchor="middle" font-family="PingFang HK, Noto Sans TC, sans-serif" font-size="15" font-weight="900" fill="#854D0E">滿分表現</text>
      </svg>
    `),
  },
  {
    id: 'praise_heart',
    label: '暖心印章・用心佳作',
    aspectRatio: 1,
    imageUrl: toSvgDataUrl(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160">
        <defs>
          <linearGradient id="hg" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="#FDA4AF"/>
            <stop offset="100%" stop-color="#E11D48"/>
          </linearGradient>
        </defs>
        <path d="M80 124 C36 96 22 70 24 50 C26 30 44 20 60 24 C70 26 76 34 80 42 C84 34 90 26 100 24 C116 20 134 30 136 50 C138 70 124 96 80 124 Z" fill="url(#hg)" stroke="#9F1239" stroke-width="4" stroke-linejoin="round"/>
        <path d="M44 46 C46 38 54 34 62 36" fill="none" stroke="#FFF1F2" stroke-width="4.5" stroke-linecap="round" opacity="0.85"/>
        <text x="80" y="78" text-anchor="middle" font-family="PingFang HK, Noto Sans TC, sans-serif" font-size="22" font-weight="900" fill="#FFFFFF">用心！</text>
        <rect x="30" y="122" width="100" height="26" rx="13" fill="#FFF1F2" stroke="#E11D48" stroke-width="3"/>
        <text x="80" y="140" text-anchor="middle" font-family="PingFang HK, Noto Sans TC, sans-serif" font-size="14" font-weight="900" fill="#9F1239">抒情真摯</text>
      </svg>
    `),
  },
] as const;

export function getBuiltinPraiseSticker(id: string): BuiltinPraiseStickerArt | undefined {
  return BUILTIN_PRAISE_STICKERS.find((s) => s.id === id);
}
