import { LOWER_CANON_HEXAGRAMS } from './hexagrams-lower';
import {
  TRIGRAMS,
  UPPER_CANON_HEXAGRAMS,
  type Hexagram,
  type TrigramInfo,
  type TrigramKey,
} from './hexagrams-upper';
import { LOWER_CANON_TRANSLATIONS } from './translations-lower';
import {
  UPPER_CANON_TRANSLATIONS,
  type HexagramTranslation,
} from './translations-upper';

export { TRIGRAMS, type Hexagram, type HexagramTranslation, type TrigramInfo, type TrigramKey };

const ALL_TRANSLATIONS: Readonly<Record<number, HexagramTranslation>> = {
  ...UPPER_CANON_TRANSLATIONS,
  ...LOWER_CANON_TRANSLATIONS,
};

export const HEXAGRAMS: readonly Hexagram[] = [
  ...UPPER_CANON_HEXAGRAMS,
  ...LOWER_CANON_HEXAGRAMS,
].map((raw) => {
  const translation = ALL_TRANSLATIONS[raw.number];
  if (!translation) {
    throw new Error(`缺少第 ${raw.number} 卦白话译文`);
  }
  return {
    ...raw,
    code: `${TRIGRAMS[raw.lower].code}${TRIGRAMS[raw.upper].code}`,
    // Unicode 易经六十四卦区块 U+4DC0..U+4DFF 严格按文王卦序排列
    unicodeSymbol: String.fromCodePoint(0x4dc0 + raw.number - 1),
    translation,
  };
});

const HEXAGRAM_BY_CODE = new Map<string, Hexagram>(
  HEXAGRAMS.map((hexagram) => [hexagram.code, hexagram]),
);

export function getHexagramByCode(code: string): Hexagram {
  const found = HEXAGRAM_BY_CODE.get(code);
  if (!found) {
    throw new Error(`无效卦象编码: ${code}`);
  }
  return found;
}
