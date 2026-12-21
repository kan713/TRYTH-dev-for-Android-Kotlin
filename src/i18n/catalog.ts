import type { LanguageCode } from '@/i18n/types';

/**
 * Dynamic term translation tables derived from Web:
 * - Region names: `html/script/mypage/script.js` `getRegionLabel` (lines 291-344)
 * - Category & area names: `html/script/i18n/catalog.js` (lines 448-662, 3358-3412)
 * - Badge suffix rule: `html/script/i18n/language.js` line 49 (`"〜 バッジ"`)
 */

type NonJaTranslations = readonly [zhCN: string, ko: string, en: string];

const REGION_TRANSLATIONS: Readonly<Record<string, NonJaTranslations>> = {
  北海道: ['北海道', '홋카이도', 'Hokkaido'],
  東北: ['东北', '도호쿠', 'Tohoku'],
  関東: ['关东', '간토', 'Kanto'],
  中部: ['中部', '주부', 'Chubu'],
  近畿: ['近畿', '긴키', 'Kinki'],
  中国: ['中国', '주고쿠', 'Chugoku'],
  四国: ['四国', '시코쿠', 'Shikoku'],
  九州: ['九州', '규슈', 'Kyushu'],
  沖縄: ['冲绳', '오키나와', 'Okinawa'],
  その他: ['其他', '기타', 'Other'],
};

const CATEGORY_AND_AREA_TRANSLATIONS: Readonly<Record<string, NonJaTranslations>> = {
  // Categories from catalog.js
  観光: ['观光', '관광', 'Sightseeing'],
  公園: ['公园', '공원', 'Park'],
  神社: ['神社', '신사', 'Shrine'],
  水族館: ['水族馆', '수족관', 'Aquarium'],
  博物館: ['博物馆', '박물관', 'Museum'],
  美術館: ['美术馆', '미술관', 'Art museum'],
  動物園: ['动物园', '동물원', 'Zoo'],
  温泉: ['温泉', '온천', 'Hot spring'],
  ベイエリア: ['湾区', '베이 지역', 'Bay Area'],
  'グルメ・街並み': ['美食・街景', '미식·거리', 'Gourmet & Streetscape'],
  '歴史・街並み': ['历史・街景', '역사·거리', 'History & Streetscape'],
  神社仏閣: ['神社寺庙', '신사·사찰', 'Shrines & Temples'],
  '歴史・建築': ['历史・建筑', '역사·건축', 'History & Architecture'],
  '庭園・自然': ['庭园・自然', '정원·자연', 'Gardens & Nature'],
  '展望・自然': ['展望・自然', '전망·자연', 'Views & Nature'],
  '科学館・学習': ['科学馆・学习', '과학관·학습', 'Science & Learning'],
  '博物館・展示': ['博物馆・展览', '박물관·전시', 'Museums & Exhibitions'],
  ミュージアム: ['博物馆', '뮤지엄', 'Museum'],
  ショッピング: ['购物', '쇼핑', 'Shopping'],
  // Area / sub-area names from catalog.js
  ウォーターフロント: ['滨水区', '워터프런트', 'Waterfront'],
  '北野・三宮': ['北野・三宫', '기타노·산노미야', 'Kitano and Sannomiya'],
  '北野・三宮・新神戸': ['北野・三宫・新神户', '기타노·산노미야·신고베', 'Kitano, Sannomiya and Shin-Kobe'],
  '六甲・有馬': ['六甲・有马', '롯코·아리마', 'Rokko and Arima'],
  '山エリア・有馬': ['山区・有马', '산악 지역·아리마', 'Mountains and Arima'],
  '灘・ベイエリア': ['滩区・湾区', '나다·베이 지역', 'Nada and the bay area'],
  '灘・須磨・ポートアイランド': ['滩区・须磨・港湾人工岛', '나다·스마·포트아일랜드', 'Nada, Suma and Port Island'],
  中央区: ['中央区', '주오구', 'Chuo Ward'],
  灘区: ['滩区', '나다구', 'Nada Ward'],
  北区: ['北区', '기타구', 'Kita Ward'],
  須磨区: ['须磨区', '스마구', 'Suma Ward'],
  その他: ['其他', '기타', 'Other'],
};

function pickColumn(tuple: NonJaTranslations | undefined, lang: LanguageCode): string | null {
  if (!tuple || lang === 'ja') return null;
  if (lang === 'zh-CN') return tuple[0];
  if (lang === 'ko') return tuple[1];
  return tuple[2];
}

export function localizeRegionName(regionJa: string, lang: LanguageCode): string {
  if (!regionJa || lang === 'ja') return regionJa;
  return pickColumn(REGION_TRANSLATIONS[regionJa], lang) ?? regionJa;
}

export function localizeCategoryOrArea(value: string, lang: LanguageCode): string {
  if (!value || lang === 'ja') return value;
  return (
    pickColumn(CATEGORY_AND_AREA_TRANSLATIONS[value], lang) ??
    pickColumn(REGION_TRANSLATIONS[value], lang) ??
    value
  );
}

/**
 * Maps a translated category/region/area search keyword back to its canonical Japanese term,
 * matching Web `KobeLanguage.searchTerm` (`html/script/i18n/language.js:52-56`).
 */
export function resolveSearchTermToJa(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return '';
  const lower = trimmed.toLowerCase();

  for (const [jaKey, translations] of Object.entries(CATEGORY_AND_AREA_TRANSLATIONS)) {
    if (translations.some((val) => val.toLowerCase() === lower)) {
      return jaKey;
    }
  }
  for (const [jaKey, translations] of Object.entries(REGION_TRANSLATIONS)) {
    if (translations.some((val) => val.toLowerCase() === lower)) {
      return jaKey;
    }
  }
  return trimmed;
}

/**
 * Returns known multilingual aliases for a Japanese category/region term so client-side
 * search can match translated queries regardless of current UI language (map.js:2630).
 */
export function getLocalizedAliases(jaTerm: string): readonly string[] {
  if (!jaTerm) return [];
  const cat = CATEGORY_AND_AREA_TRANSLATIONS[jaTerm];
  if (cat) return cat;
  const reg = REGION_TRANSLATIONS[jaTerm];
  if (reg) return reg;
  return [];
}

/**
 * Reproduces Web `language.js:49` badge suffix composition rule:
 * `"<name> バッジ"` -> zh-CN `"<name>徽章"`, ko `"<name> 배지"`, en `"<name> badge"`.
 */
export function formatSpotBadgeName(spotName: string, lang: LanguageCode): string {
  if (lang === 'ja') return `${spotName} バッジ`;
  if (lang === 'zh-CN') return `${spotName}徽章`;
  if (lang === 'ko') return `${spotName} 배지`;
  return `${spotName} badge`;
}
