import { describe, expect, it } from 'vitest';

import { classifyMnemonicTone, parseMnemonicDisplay, splitRichParagraphs } from './cardText';

describe('cardText', () => {
  it('parses leading 【technique】 badge and preserves multi-paragraph decoding', () => {
    const res = parseMnemonicDisplay(
      '【口诀】“有腿腿正，无腿左正。”\n拆解：接左腿时左腿恒为正极（II、III）；不接腿时左臂正极（I）。',
    );
    expect(res.badge).toBe('口诀');
    expect(res.tone).toBe('rhyme');
    expect(res.paragraphs).toHaveLength(2);
    expect(res.paragraphs[0]).toContain('有腿腿正');
    expect(res.paragraphs[1]).toContain('拆解：');
  });

  it('maps all Carbon mnemonic badges to semantic tones', () => {
    expect(classifyMnemonicTone('小故事')).toBe('story');
    expect(classifyMnemonicTone('谐音梗')).toBe('pun');
    expect(classifyMnemonicTone('直觉秒懂')).toBe('intuition');
    expect(classifyMnemonicTone('对比辨析')).toBe('contrast');
    expect(classifyMnemonicTone('配图记忆')).toBe('diagram');
    expect(classifyMnemonicTone('其他提示')).toBe('default');
  });

  it('handles untagged mnemonics and smart paragraph splitting', () => {
    const plain = parseMnemonicDisplay('无标签助记第一行\n第二行');
    expect(plain.badge).toBeNull();
    expect(plain.tone).toBe('default');
    expect(plain.paragraphs).toEqual(['无标签助记第一行', '第二行']);

    const longLegacy =
      '图中II、III、aVF导联P波高尖，振幅达0.32 mV（≥0.25 mV），而P波宽度仍在正常范围内（约0.09 s，<0.12 s），为典型的肺型P波，确诊右心房肥大。 鉴别诊断：左心房肥大以P波增宽≥0.12 s伴双峰切迹为主。';
    const paras = splitRichParagraphs(longLegacy);
    expect(paras.length).toBe(2);
  });
});
