import { LOWER_CANON_HEXAGRAMS } from './hexagrams-lower';
import {
  TRIGRAMS,
  UPPER_CANON_HEXAGRAMS,
  type Hexagram,
  type TrigramInfo,
  type TrigramKey,
} from './hexagrams-upper';

export { TRIGRAMS, type Hexagram, type TrigramInfo, type TrigramKey };

export const HEXAGRAMS: readonly Hexagram[] = [
  ...UPPER_CANON_HEXAGRAMS,
  ...LOWER_CANON_HEXAGRAMS,
].map((raw) => ({
  ...raw,
  code: `${TRIGRAMS[raw.lower].code}${TRIGRAMS[raw.upper].code}`,
  // Unicode 易经六十四卦区块 U+4DC0..U+4DFF 严格按文王卦序排列
  unicodeSymbol: String.fromCodePoint(0x4dc0 + raw.number - 1),
}));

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
