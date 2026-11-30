export type MnemonicTone =
  | 'story'
  | 'pun'
  | 'rhyme'
  | 'intuition'
  | 'contrast'
  | 'diagram'
  | 'default';

export interface ParsedMnemonic {
  badge: string | null;
  tone: MnemonicTone;
  paragraphs: string[];
}

const BADGE_RE = /^\s*【([^】]{1,16})】\s*([\s\S]*)$/;

export function classifyMnemonicTone(badge: string): MnemonicTone {
  const b = badge.trim();
  if (/故事|画面|剧情/.test(b)) return 'story';
  if (/谐音|梗|双关/.test(b)) return 'pun';
  if (/口诀|顺口溜|缩略/.test(b)) return 'rhyme';
  if (/直觉|秒懂|机制|原理/.test(b)) return 'intuition';
  if (/对比|辨析|陷阱/.test(b)) return 'contrast';
  if (/配图|图解|定位|空间|锚点|宫殿/.test(b)) return 'diagram';
  return 'default';
}

export function splitRichParagraphs(text: string): string[] {
  const trimmed = text.replace(/\r\n/g, '\n').trim();
  if (!trimmed) return [];
  const explicit = trimmed
    .split(/\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (explicit.length > 1 || trimmed.length <= 90) {
    return explicit;
  }
  const normalized = trimmed
    .replace(/\s*(?=[①②③④⑤⑥⑦⑧])/g, '\n')
    .replace(/\s*(?=【[^】]{1,12}】)/g, '\n')
    .replace(/\s*(?=(?:鉴别诊断|考点|解析|注意|提示|机制|临床意义)[:：])/g, '\n');
  return normalized
    .split(/\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function parseMnemonicDisplay(raw: string): ParsedMnemonic {
  const trimmed = raw.replace(/\r\n/g, '\n').trim();
  if (!trimmed) {
    return { badge: null, tone: 'default', paragraphs: [] };
  }
  const m = BADGE_RE.exec(trimmed);
  if (m) {
    const badge = m[1].trim();
    const rest = m[2].trim();
    const rawBlocks = rest
      .split(/\n+/)
      .map((s) => s.trim())
      .filter(Boolean);
    return {
      badge,
      tone: classifyMnemonicTone(badge),
      paragraphs: rawBlocks.length > 0 ? rawBlocks : splitRichParagraphs(rest),
    };
  }
  const rawBlocks = trimmed
    .split(/\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
  return {
    badge: null,
    tone: 'default',
    paragraphs: rawBlocks,
  };
}
