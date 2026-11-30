import { useEffect, useMemo, useRef, useState } from 'react';

import { previewIntervals } from '../engine/fsrs';
import {
  decideAutoMcqRating,
  evaluateMcq,
  formatShuffledAnswerMap,
  prepareMcqOptions,
} from '../engine/mcq';
import type { FrequencyTier, Rating, StudyCard, StudyMode } from '../types';
import { ExplanationContent, ExplanationMediaGallery, MnemonicContent } from './CardRichBlocks';
import { OptionPicker } from './Controls';
import { AppMark } from './DeckThemeArt';
import { Icon } from './Icons';
import { ImageLightbox } from './ImageLightbox';

interface RateResult {
  label: string;
  logId?: string;
  updatedCard?: StudyCard;
}

interface StudyViewProps {
  deckName: string;
  sessionId: number;
  mode: StudyMode;
  queue: StudyCard[];
  mediaUrls: Map<string, string>;
  tierFilter: FrequencyTier | 'all';
  showIntervals: boolean;
  shuffleOptions: boolean;
  instantSingleMcq: boolean;
  onChangeTierFilter: (tier: FrequencyTier | 'all') => void;
  onRateCard: (
    card: StudyCard,
    rating: Rating,
    elapsedMs: number,
    overridePrevLogId?: string,
  ) => Promise<RateResult> | RateResult;
  onUndoRateCard: (prevCard: StudyCard, logId?: string) => Promise<void> | void;
  onUpdateMnemonic: (card: StudyCard, mnemonic: string) => void;
  onExit: () => void;
}

interface ClozePart {
  kind: 'text' | 'blank';
  content: string;
  hint?: string;
  idx?: number;
}

interface ArchivedRecord {
  rating: Rating;
  reason: string;
  intervalLabel: string;
  elapsedMs: number;
  preCard: StudyCard;
  logId?: string;
}

interface SessionCardRecord {
  selectedOpts: string[];
  revealed: boolean;
  archived?: ArchivedRecord;
}

function parseClozeSegments(raw: string): ClozePart[] {
  const re = /\{\{c(\d+)::([\s\S]*?)(?:::([\s\S]*?))?\}\}/g;
  const parts: ClozePart[] = [];
  let lastIndex = 0;
  let blankSeq = 0;
  let m: RegExpExecArray | null = re.exec(raw);
  while (m !== null) {
    if (m.index > lastIndex) {
      parts.push({ kind: 'text', content: raw.slice(lastIndex, m.index) });
    }
    parts.push({
      kind: 'blank',
      content: m[2],
      hint: m[3],
      idx: blankSeq,
    });
    blankSeq += 1;
    lastIndex = m.index + m[0].length;
    m = re.exec(raw);
  }
  if (lastIndex < raw.length) {
    parts.push({ kind: 'text', content: raw.slice(lastIndex) });
  }
  return parts;
}

const MANUAL_LABELS: Record<Rating, string> = {
  1: '需重学 · 短期重测',
  2: '稍难 · 巩固记忆',
  3: '正常掌握',
  4: '熟练掌握',
};

export function StudyView({
  deckName,
  sessionId,
  mode,
  queue,
  mediaUrls,
  tierFilter,
  showIntervals,
  shuffleOptions,
  instantSingleMcq,
  onChangeTierFilter,
  onRateCard,
  onUndoRateCard,
  onUpdateMnemonic,
  onExit,
}: StudyViewProps) {
  const [cursor, setCursor] = useState(0);
  const [slideDir, setSlideDir] = useState<'next' | 'prev' | 'none'>('none');
  const [records, setRecords] = useState<Record<string, SessionCardRecord>>({});
  const [peekedBlanks, setPeekedBlanks] = useState<Set<number>>(new Set());
  const [editingMnemonic, setEditingMnemonic] = useState(false);
  const [mnemonicDraft, setMnemonicDraft] = useState('');
  const [overrideOpen, setOverrideOpen] = useState(false);
  const [lightboxSrc, setLightboxSrc] = useState<string | null>(null);
  const [cardStartedAt, setCardStartedAt] = useState(() => Date.now());
  const [dragX, setDragX] = useState(0);

  const touchRef = useRef<{
    x: number;
    y: number;
    t: number;
    locked: 'h' | 'v' | null;
  } | null>(null);

  const card = queue[cursor] ?? null;
  const currentRecord: SessionCardRecord = card
    ? (records[card.guid] ?? { selectedOpts: [], revealed: false })
    : { selectedOpts: [], revealed: false };
  const revealed = currentRecord.revealed;
  const selectedSet = useMemo(
    () => new Set(currentRecord.selectedOpts),
    [currentRecord.selectedOpts],
  );

  useEffect(() => {
    setCursor(0);
    setSlideDir('none');
    setRecords({});
    setDragX(0);
  }, [sessionId, mode, tierFilter]);

  useEffect(() => {
    setPeekedBlanks(new Set());
    setEditingMnemonic(false);
    setOverrideOpen(false);
    setMnemonicDraft(card?.mnemonic ?? '');
    setCardStartedAt(Date.now());
    setDragX(0);
    touchRef.current = null;
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  }, [card?.guid, cursor, sessionId]);

  const intervals = useMemo(
    () => (card ? previewIntervals((currentRecord.archived?.preCard ?? card).fsrs) : null),
    [card?.guid, card?.fsrs.reps, card?.fsrs.lapses, currentRecord.archived?.preCard],
  );

  const preparedMcq = useMemo(() => {
    if (!card || card.cardType !== 'mcq') return null;
    return prepareMcqOptions(
      card.options,
      card.answer,
      shuffleOptions,
      `${sessionId}:${card.guid}`,
    );
  }, [card, shuffleOptions, sessionId]);

  const mcqDisplayTexts = useMemo(
    () => (preparedMcq ? preparedMcq.options.map((o) => o.displayText) : []),
    [preparedMcq],
  );

  const mcqEval = useMemo(() => {
    if (!preparedMcq) return null;
    return evaluateMcq(selectedSet, preparedMcq.answer, mcqDisplayTexts, revealed);
  }, [preparedMcq, selectedSet, mcqDisplayTexts, revealed]);

  const shuffleHint = useMemo(
    () => (preparedMcq ? formatShuffledAnswerMap(preparedMcq) : null),
    [preparedMcq],
  );

  const goPrev = () => {
    setSlideDir('prev');
    setCursor((prev) => Math.max(0, prev - 1));
  };

  const goNext = () => {
    setSlideDir('next');
    setCursor((prev) => Math.min(queue.length, prev + 1));
  };

  const commitMcqReveal = (picked: Set<string>) => {
    if (!card || !preparedMcq) return;
    const prevRec = records[card.guid];
    if (prevRec?.revealed) return;

    const preSnapshot = structuredClone(card);
    const pickedArr = [...picked].sort();
    const ev = evaluateMcq(picked, preparedMcq.answer, mcqDisplayTexts, true);
    const elapsedMs = Math.max(300, Date.now() - cardStartedAt);
    const decision = decideAutoMcqRating(ev.verdict, ev.isMulti, elapsedMs);
    const fallbackLabel = intervals ? intervals[decision.rating].label : '已归档';

    if (prevRec?.archived) {
      setRecords((prev) => ({
        ...prev,
        [card.guid]: {
          selectedOpts: pickedArr,
          revealed: true,
          archived: prevRec.archived,
        },
      }));
      return;
    }

    setRecords((prev) => ({
      ...prev,
      [card.guid]: {
        selectedOpts: pickedArr,
        revealed: true,
        archived: {
          rating: decision.rating,
          reason: decision.reason,
          intervalLabel: fallbackLabel,
          elapsedMs,
          preCard: preSnapshot,
        },
      },
    }));

    void Promise.resolve(onRateCard(preSnapshot, decision.rating, elapsedMs)).then((res) => {
      setRecords((prev) => {
        const cur = prev[card.guid];
        if (!cur?.archived) return prev;
        return {
          ...prev,
          [card.guid]: {
            ...cur,
            archived: {
              ...cur.archived,
              intervalLabel: res?.label || cur.archived.intervalLabel,
              logId: res?.logId ?? cur.archived.logId,
            },
          },
        };
      });
    });
  };

  const handleManualRate = (rating: Rating) => {
    if (!card) return;
    const preSnapshot = structuredClone(card);
    const elapsedMs = Math.max(300, Date.now() - cardStartedAt);
    const fallbackLabel = intervals ? intervals[rating].label : '已归档';

    if (!currentRecord.archived) {
      setRecords((prev) => ({
        ...prev,
        [card.guid]: {
          ...(prev[card.guid] ?? { selectedOpts: [], revealed: true }),
          revealed: true,
          archived: {
            rating,
            reason: MANUAL_LABELS[rating],
            intervalLabel: fallbackLabel,
            elapsedMs,
            preCard: preSnapshot,
          },
        },
      }));
      void Promise.resolve(onRateCard(preSnapshot, rating, elapsedMs)).then((res) => {
        setRecords((prev) => {
          const cur = prev[card.guid];
          if (!cur?.archived) return prev;
          return {
            ...prev,
            [card.guid]: {
              ...cur,
              archived: {
                ...cur.archived,
                intervalLabel: res?.label || cur.archived.intervalLabel,
                logId: res?.logId ?? cur.archived.logId,
              },
            },
          };
        });
      });
    }
    goNext();
  };

  const handleOverrideRating = (rating: Rating) => {
    if (!card || !currentRecord.archived) return;
    const arch = currentRecord.archived;
    const base = arch.preCard;
    const nextLabel = intervals ? intervals[rating].label : arch.intervalLabel;
    const reason = `手动改判 · ${MANUAL_LABELS[rating]}`;

    setOverrideOpen(false);
    setRecords((prev) => ({
      ...prev,
      [card.guid]: {
        ...(prev[card.guid] ?? { selectedOpts: [], revealed: true }),
        archived: {
          ...arch,
          rating,
          reason,
          intervalLabel: nextLabel,
        },
      },
    }));

    void Promise.resolve(onRateCard(base, rating, arch.elapsedMs, arch.logId)).then((res) => {
      setRecords((prev) => {
        const cur = prev[card.guid];
        if (!cur?.archived) return prev;
        return {
          ...prev,
          [card.guid]: {
            ...cur,
            archived: {
              ...cur.archived,
              intervalLabel: res?.label || cur.archived.intervalLabel,
              logId: res?.logId ?? cur.archived.logId,
            },
          },
        };
      });
    });
  };

  const handleUndoCurrent = () => {
    if (!card || !currentRecord.archived) return;
    const { preCard, logId } = currentRecord.archived;
    setOverrideOpen(false);
    setRecords((prev) => ({
      ...prev,
      [card.guid]: { selectedOpts: [], revealed: false },
    }));
    void onUndoRateCard(preCard, logId);
  };

  const toggleMultiOption = (letter: string) => {
    if (!card || revealed) return;
    setRecords((prev) => {
      const cur = prev[card.guid] ?? { selectedOpts: [], revealed: false };
      const nextSet = new Set(cur.selectedOpts);
      if (nextSet.has(letter)) nextSet.delete(letter);
      else nextSet.add(letter);
      return {
        ...prev,
        [card.guid]: {
          ...cur,
          selectedOpts: [...nextSet].sort(),
        },
      };
    });
  };

  const selectSingleOption = (letter: string) => {
    if (!card || revealed) return;
    setRecords((prev) => {
      const cur = prev[card.guid] ?? { selectedOpts: [], revealed: false };
      const alreadyPicked = cur.selectedOpts.length === 1 && cur.selectedOpts[0] === letter;
      return {
        ...prev,
        [card.guid]: {
          ...cur,
          selectedOpts: alreadyPicked ? [] : [letter],
        },
      };
    });
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (editingMnemonic || lightboxSrc) return;
      if (e.key === 'ArrowLeft') {
        if (cursor > 0) {
          e.preventDefault();
          goPrev();
        }
        return;
      }
      if (e.key === 'ArrowRight') {
        if (card) {
          e.preventDefault();
          goNext();
        }
        return;
      }
      if (!card) return;

      if ((e.code === 'Space' || e.code === 'Enter') && !revealed) {
        e.preventDefault();
        if (card.cardType === 'mcq') {
          commitMcqReveal(selectedSet);
        } else {
          setRecords((prev) => ({
            ...prev,
            [card.guid]: {
              ...(prev[card.guid] ?? { selectedOpts: [], revealed: false }),
              revealed: true,
            },
          }));
        }
        return;
      }

      if (!revealed && card.cardType === 'mcq' && preparedMcq && mcqEval && !e.ctrlKey && !e.altKey && !e.metaKey) {
        const keyLetter = e.key.trim().toUpperCase();
        if (/^[A-H]$/.test(keyLetter)) {
          const valid = preparedMcq.options.some((opt) => opt.displayLetter === keyLetter);
          if (valid) {
            e.preventDefault();
            if (mcqEval.isMulti) {
              toggleMultiOption(keyLetter);
            } else if (instantSingleMcq) {
              commitMcqReveal(new Set([keyLetter]));
            } else {
              selectSingleOption(keyLetter);
            }
            return;
          }
        }
      }

      if (revealed && card.cardType !== 'mcq' && !currentRecord.archived) {
        if (e.key === '1') handleManualRate(1);
        if (e.key === '2') handleManualRate(2);
        if (e.key === '3') handleManualRate(3);
        if (e.key === '4') handleManualRate(4);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const modeLabel = mode === 'sprint' ? '考前冲刺' : mode === 'leech' ? '卡壳攻坚' : 'FSRS 复习';
  const shortMode = mode === 'sprint' ? '冲刺' : mode === 'leech' ? '攻坚' : 'FSRS';

  if (!card) {
    return (
      <div className="card-panel empty-state">
        <AppMark size={56} className="empty-mark" />
        <h2 className="empty-title">这一轮已经刷完了</h2>
        <p className="empty-desc">
          {deckName} · {modeLabel}
        </p>
        <div className="empty-actions is-row">
          {queue.length > 0 && (
            <button type="button" className="btn btn-subtle" onClick={goPrev}>
              <Icon name="chevronLeft" size={18} />
              回到上一题
            </button>
          )}
          <button type="button" className="btn btn-primary" onClick={onExit}>
            返回牌组列表
          </button>
        </div>
      </div>
    );
  }

  const clozeParts = card.cardType === 'cloze' ? parseClozeSegments(card.text) : [];
  const resolvedMedia = card.media
    .map((mname) => ({ mname, src: mediaUrls.get(mname) }))
    .filter((item): item is { mname: string; src: string } => Boolean(item.src));
  const hasExpMedia = (card.explanationMedia ?? []).some((mname) => Boolean(mediaUrls.get(mname)));

  const mediaBlock =
    resolvedMedia.length > 0 ? (
      <div className="media-figure">
        {resolvedMedia.map(({ mname, src }) => (
          <button
            key={mname}
            type="button"
            className="media-thumb-btn"
            aria-label="点击放大查看附图"
            onClick={() => setLightboxSrc(src)}
          >
            <img src={src} alt={mname} className="media-thumb" />
            <span className="media-zoom-badge">
              <Icon name="maximize" size={12} />
              放大
            </span>
          </button>
        ))}
      </div>
    ) : null;

  const cardAnimClass =
    slideDir === 'next' ? 'card-enter-next' : slideDir === 'prev' ? 'card-enter-prev' : '';
  const dragOpacity = dragX !== 0 ? Math.max(0.84, 1 - Math.abs(dragX) / 560) : 1;

  return (
    <>
      <div className="study-top">
        <button type="button" className="icon-btn" aria-label="返回" onClick={onExit}>
          <Icon name="arrowLeft" />
        </button>
        <div className="study-top-center">
          <div className="study-deck-row">
            <span className="study-deck-name">{deckName}</span>
            <span className="study-mode-pill">{shortMode}</span>
          </div>
          <div className="study-count num-tab">
            {cursor + 1}
            <small> / {queue.length}</small>
          </div>
        </div>
        {mode === 'sprint' ? (
          <OptionPicker<FrequencyTier | 'all'>
            label="考点范围"
            title="选择考前冲刺范围"
            variant="pill"
            value={tierFilter}
            onChange={onChangeTierFilter}
            options={[
              { value: 'all', label: '全部考点', shortLabel: '全部' },
              { value: 'high', label: '仅高频必背', shortLabel: '高频' },
              { value: 'medium', label: '中频常考', shortLabel: '中频' },
              { value: 'supplement', label: '课件补充', shortLabel: '补充' },
            ]}
          />
        ) : (
          <span className="study-top-spacer" aria-hidden="true" />
        )}
      </div>

      <div
        className="progress-rail"
        role="progressbar"
        aria-valuemin={1}
        aria-valuemax={queue.length}
        aria-valuenow={cursor + 1}
      >
        <div
          className="progress-rail-fill"
          style={{ width: `${Math.round(((cursor + 1) / Math.max(1, queue.length)) * 100)}%` }}
        />
      </div>

      <div
        className="study-swipe-stage"
        onTouchStart={(e) => {
          if (e.touches.length !== 1 || lightboxSrc || editingMnemonic) {
            touchRef.current = null;
            return;
          }
          const t = e.touches[0];
          touchRef.current = { x: t.clientX, y: t.clientY, t: Date.now(), locked: null };
        }}
        onTouchMove={(e) => {
          const st = touchRef.current;
          if (!st || e.touches.length !== 1) return;
          const t = e.touches[0];
          const dx = t.clientX - st.x;
          const dy = t.clientY - st.y;
          if (st.locked === null) {
            if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
            if (Math.abs(dx) > Math.abs(dy) * 1.35) {
              st.locked = 'h';
            } else {
              st.locked = 'v';
              touchRef.current = null;
              return;
            }
          }
          if (st.locked === 'h') {
            const atLeftEdge = cursor === 0 && dx > 0;
            const factor = atLeftEdge ? 0.28 : 1;
            const clamped = Math.max(-140, Math.min(140, dx * factor));
            setDragX(clamped);
          }
        }}
        onTouchEnd={() => {
          const st = touchRef.current;
          if (st && st.locked === 'h') {
            const elapsed = Date.now() - st.t;
            const passed = Math.abs(dragX) >= 58 || (elapsed < 220 && Math.abs(dragX) >= 35);
            if (passed) {
              if (dragX > 0 && cursor > 0) goPrev();
              else if (dragX < 0) goNext();
            }
          }
          touchRef.current = null;
          setDragX(0);
        }}
        onTouchCancel={() => {
          touchRef.current = null;
          setDragX(0);
        }}
      >
        {dragX > 28 && cursor > 0 && (
          <div className="swipe-hint left">
            <Icon name="chevronLeft" size={18} />
            上一题
          </div>
        )}
        {dragX < -28 && (
          <div className="swipe-hint right">
            {cursor + 1 >= queue.length ? '完成本轮' : '下一题'}
            <Icon name={cursor + 1 >= queue.length ? 'check' : 'chevronRight'} size={18} />
          </div>
        )}

        <div
          key={`${sessionId}:${card.guid}:${cursor}`}
          className={`card-panel study-card ${cardAnimClass}`.trim()}
          style={{
            transform:
              dragX !== 0
                ? `translateX(${dragX}px) rotate(${(dragX * 0.015).toFixed(2)}deg)`
                : undefined,
            opacity: dragOpacity,
            transition: dragX === 0 ? 'transform 0.2s var(--ease-out), opacity 0.2s ease' : 'none',
          }}
        >
          <div className="study-meta">
            {card.frequencyBadge && (
              <span className={`pill ${card.frequencyTier === 'high' ? 'pill-high' : ''}`}>
                {card.frequencyBadge}
              </span>
            )}
            {card.cardType === 'mcq' && mcqEval?.isMulti && (
              <span className="pill pill-multi">多选题</span>
            )}
            {card.topic && <span className="pill pill-topic">{card.topic}</span>}
            {card.isLeech && <span className="pill pill-leech">卡壳 ({card.fsrs.lapses}次遗忘)</span>}
          </div>

          {card.cardType === 'basic' && (
            <>
              <div className="study-card-prompt">{card.front}</div>
              {mediaBlock}
            </>
          )}

          {card.cardType === 'mcq' && preparedMcq && mcqEval && (
            <>
              <div className="study-card-prompt">{card.stem}</div>
              {mediaBlock}
              <div className="mcq-list">
                {preparedMcq.options.map((opt) => {
                  const letter = opt.displayLetter;
                  const optState = mcqEval.getOptionState(letter);
                  const cls = optState === 'idle' ? 'mcq-opt' : `mcq-opt ${optState}`;
                  const checkChar =
                    optState === 'selected' || optState === 'correct'
                      ? '✓'
                      : optState === 'wrong'
                        ? '✕'
                        : optState === 'missed'
                          ? '!'
                          : '';
                  const showTag =
                    revealed &&
                    mcqEval.isMulti &&
                    mcqEval.selectedLetters.length > 0 &&
                    (optState === 'correct' || optState === 'missed' || optState === 'wrong');
                  const tagLabel =
                    optState === 'correct' ? '选对' : optState === 'missed' ? '漏选' : '错选';
                  return (
                    <button
                      key={`${card.guid}-${opt.displayLetter}-${opt.originalLetter}`}
                      type="button"
                      className={cls}
                      onClick={() => {
                        if (revealed) return;
                        if (mcqEval.isMulti) {
                          toggleMultiOption(letter);
                        } else if (instantSingleMcq) {
                          commitMcqReveal(new Set([letter]));
                        } else {
                          selectSingleOption(letter);
                        }
                      }}
                    >
                      {mcqEval.isMulti ? (
                        <span className={`mcq-check ${optState}`} aria-hidden="true">
                          {checkChar}
                        </span>
                      ) : (
                        <span className={`mcq-radio ${optState}`} aria-hidden="true">
                          {optState === 'correct' ? '✓' : optState === 'wrong' ? '✕' : ''}
                        </span>
                      )}
                      <span className="mcq-opt-text">{opt.displayText}</span>
                      {showTag && <span className={`mcq-opt-tag ${optState}`}>{tagLabel}</span>}
                    </button>
                  );
                })}
              </div>
            </>
          )}

          {card.cardType === 'cloze' && (
            <>
              <div className="study-card-prompt">
                {clozeParts.map((part, idx) => {
                  if (part.kind === 'text') return <span key={idx}>{part.content}</span>;
                  const isBlankShown = revealed || peekedBlanks.has(part.idx ?? idx);
                  if (isBlankShown) {
                    return (
                      <span key={idx} className="cloze-revealed">
                        {part.content}
                      </span>
                    );
                  }
                  return (
                    <button
                      key={idx}
                      type="button"
                      className="cloze-blank"
                      onClick={() => {
                        const next = new Set(peekedBlanks);
                        next.add(part.idx ?? idx);
                        setPeekedBlanks(next);
                      }}
                    >
                      {part.hint ? `[ ${part.hint} ]` : '[ … ]'}
                    </button>
                  );
                })}
              </div>
              {mediaBlock}
            </>
          )}

          {revealed && (
            <div className="reveal-enter">
              <hr className="study-divider" />
              {card.cardType === 'basic' && <div className="study-answer-box">{card.back}</div>}
              {card.cardType === 'mcq' && preparedMcq && mcqEval && (() => {
                if (mcqEval.verdict === 'correct') {
                  return (
                    <div className="study-answer-box">
                      回答正确 · 参考答案：{preparedMcq.answer}
                    </div>
                  );
                }
                if (mcqEval.verdict === 'partial') {
                  return (
                    <div className="study-answer-box partial">
                      漏选（已选 {mcqEval.selectedLetters.join('')} / 漏选 {mcqEval.missedLetters.join('')}）· 参考答案：{preparedMcq.answer}
                    </div>
                  );
                }
                if (mcqEval.verdict === 'wrong') {
                  return (
                    <div className="study-answer-box wrong">
                      回答有误（已选 {mcqEval.selectedLetters.join('')}）· 参考答案：{preparedMcq.answer}
                    </div>
                  );
                }
                return (
                  <div className="study-answer-box">
                    参考答案：{preparedMcq.answer}
                  </div>
                );
              })()}

              {currentRecord.archived && (
                <div
                  className={`auto-archive-strip ${currentRecord.archived.rating === 1 ? 'lapsed' : ''}`}
                  role="status"
                >
                  <AppMark size={22} />
                  <div className="archive-text grow">
                    <strong>下次复习 · {currentRecord.archived.intervalLabel}</strong>
                    <span>{currentRecord.archived.reason}</span>
                  </div>
                  <div className="archive-actions">
                    <button
                      type="button"
                      className="text-btn"
                      onClick={() => setOverrideOpen((v) => !v)}
                    >
                      {overrideOpen ? '收起' : '改判'}
                    </button>
                    <button
                      type="button"
                      className="text-btn"
                      aria-label="撤销本次作答"
                      onClick={handleUndoCurrent}
                    >
                      <Icon name="undo" size={14} />
                      撤销
                    </button>
                  </div>
                </div>
              )}

              {currentRecord.archived && overrideOpen && intervals && (
                <div className="override-strip" role="group" aria-label="手动改判记忆评分">
                  <button type="button" className="rate-btn rate-again" onClick={() => handleOverrideRating(1)}>
                    <strong>重来</strong>
                    {showIntervals && <span>{intervals[1].label}</span>}
                  </button>
                  <button type="button" className="rate-btn rate-hard" onClick={() => handleOverrideRating(2)}>
                    <strong>困难</strong>
                    {showIntervals && <span>{intervals[2].label}</span>}
                  </button>
                  <button type="button" className="rate-btn rate-good" onClick={() => handleOverrideRating(3)}>
                    <strong>良好</strong>
                    {showIntervals && <span>{intervals[3].label}</span>}
                  </button>
                  <button type="button" className="rate-btn rate-easy" onClick={() => handleOverrideRating(4)}>
                    <strong>简单</strong>
                    {showIntervals && <span>{intervals[4].label}</span>}
                  </button>
                </div>
              )}

              {(card.explanation || hasExpMedia) && (
                <div className="study-info-box">
                  <div className="box-label">
                    <Icon name="info" size={14} />
                    解析 / 考点说明
                  </div>
                  {shuffleHint && <div className="shuffle-note">{shuffleHint}</div>}
                  {card.explanation && <ExplanationContent text={card.explanation} />}
                  <ExplanationMediaGallery
                    files={card.explanationMedia}
                    mediaUrls={mediaUrls}
                    onOpenLightbox={setLightboxSrc}
                  />
                </div>
              )}

              <div className="study-mnemonic-box">
                <div className="box-head">
                  <span className="box-label">
                    <Icon name="bulb" size={14} />
                    记忆法助记
                  </span>
                  <button
                    type="button"
                    className="text-btn"
                    onClick={() => setEditingMnemonic(!editingMnemonic)}
                  >
                    {editingMnemonic ? '取消' : card.mnemonic ? '编辑' : '添加助记'}
                  </button>
                </div>
                {editingMnemonic ? (
                  <div className="box-edit">
                    <textarea
                      className="textarea-field"
                      value={mnemonicDraft}
                      placeholder="输入口诀、对比记忆或谐音联想…"
                      onChange={(e) => setMnemonicDraft(e.target.value)}
                    />
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      onClick={() => {
                        onUpdateMnemonic(card, mnemonicDraft.trim());
                        setEditingMnemonic(false);
                      }}
                    >
                      保存助记
                    </button>
                  </div>
                ) : card.mnemonic ? (
                  <MnemonicContent text={card.mnemonic} />
                ) : (
                  <div className="box-empty">暂无助记</div>
                )}
              </div>

              {card.sourceYears.length > 0 && (
                <div className="source-line">真题年份 / 来源：{card.sourceYears.join(', ')}</div>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="study-dock">
        {!revealed ? (
          <div className="study-dock-primary">
            {card.cardType === 'mcq' && mcqEval ? (
              mcqEval.selectedLetters.length > 0 ? (
                <div className="reveal-actions">
                  <button
                    type="button"
                    className="btn btn-primary btn-lg grow"
                    onClick={() => commitMcqReveal(selectedSet)}
                  >
                    提交判分（已选 {mcqEval.selectedLetters.join('')}）
                  </button>
                  <button
                    type="button"
                    className="btn btn-subtle btn-lg"
                    onClick={() =>
                      setRecords((prev) => ({
                        ...prev,
                        [card.guid]: { selectedOpts: [], revealed: false },
                      }))
                    }
                  >
                    清空
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  className="btn btn-subtle btn-lg btn-block"
                  onClick={() => commitMcqReveal(new Set())}
                >
                  直接显示答案（未选择）
                </button>
              )
            ) : (
              <button
                type="button"
                className="btn btn-primary btn-lg btn-block"
                onClick={() => {
                  setRecords((prev) => ({
                    ...prev,
                    [card.guid]: {
                      ...(prev[card.guid] ?? { selectedOpts: [], revealed: false }),
                      revealed: true,
                    },
                  }));
                }}
              >
                显示答案
              </button>
            )}
          </div>
        ) : card.cardType !== 'mcq' && !currentRecord.archived && intervals ? (
          <div className="rating-bar is-docked">
            <button type="button" className="rate-btn rate-again" onClick={() => handleManualRate(1)}>
              <strong>重来</strong>
              {showIntervals && <span>{intervals[1].label}</span>}
            </button>
            <button type="button" className="rate-btn rate-hard" onClick={() => handleManualRate(2)}>
              <strong>困难</strong>
              {showIntervals && <span>{intervals[2].label}</span>}
            </button>
            <button type="button" className="rate-btn rate-good" onClick={() => handleManualRate(3)}>
              <strong>良好</strong>
              {showIntervals && <span>{intervals[3].label}</span>}
            </button>
            <button type="button" className="rate-btn rate-easy" onClick={() => handleManualRate(4)}>
              <strong>简单</strong>
              {showIntervals && <span>{intervals[4].label}</span>}
            </button>
          </div>
        ) : null}

        <div className="study-nav-bar">
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            disabled={cursor === 0}
            onClick={goPrev}
          >
            <Icon name="chevronLeft" size={18} />
            上一题
          </button>
          <span className="study-nav-tip">左滑下一题</span>
          <button
            type="button"
            className={`btn btn-sm ${revealed && (card.cardType === 'mcq' || currentRecord.archived) ? 'btn-primary' : 'btn-ghost'}`}
            onClick={goNext}
          >
            {cursor + 1 >= queue.length ? '完成本轮' : '下一题'}
            <Icon name={cursor + 1 >= queue.length ? 'check' : 'chevronRight'} size={18} />
          </button>
        </div>
      </div>

      {lightboxSrc && (
        <ImageLightbox src={lightboxSrc} onClose={() => setLightboxSrc(null)} />
      )}
    </>
  );
}
