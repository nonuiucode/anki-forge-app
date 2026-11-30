import { useEffect, useMemo, useRef, useState } from 'react';

import { computeDeckTodayCounts, computeExamPace } from '../engine/fsrs';
import { parseAnswerLetters, resolveCardAnswerSummary, stripOptionPrefix } from '../engine/mcq';
import type { DeckRecord, ReviewLogEntry, StudyCard, StudyMode } from '../types';
import { ExplanationContent, ExplanationMediaGallery, MnemonicContent } from './CardRichBlocks';
import { HeroCover, type ResolvedTheme } from './DeckThemeArt';
import { Icon } from './Icons';
import { ImageLightbox } from './ImageLightbox';

interface DecksViewProps {
  decks: DeckRecord[];
  cards: StudyCard[];
  logs: ReviewLogEntry[];
  mediaUrls: Map<string, string>;
  dailyNewLimit: number;
  todayReviewed: number;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  instantSingleMcq: boolean;
  onToggleShuffleQuestions: () => void;
  onToggleShuffleOptions: () => void;
  onToggleInstantSingleMcq: () => void;
  onOpenImport: () => void;
  onLoadDemo: () => void;
  onStartStudy: (deckId: string, mode: StudyMode, focusGuid?: string) => void;
  onExportApkg: (deck: DeckRecord) => void;
  onUpdateExamDate: (deck: DeckRecord, examDate: string | null) => void;
  onDeleteDeck: (deck: DeckRecord) => void;
  onUpdateMnemonic: (card: StudyCard, mnemonic: string) => void;
  themeMode: ResolvedTheme;
}

export function DecksView({
  decks,
  cards,
  logs,
  mediaUrls,
  dailyNewLimit,
  todayReviewed,
  shuffleQuestions,
  shuffleOptions,
  instantSingleMcq,
  onToggleShuffleQuestions,
  onToggleShuffleOptions,
  onToggleInstantSingleMcq,
  onOpenImport,
  onLoadDemo,
  onStartStudy,
  onExportApkg,
  onUpdateExamDate,
  onDeleteDeck,
  onUpdateMnemonic,
  themeMode,
}: DecksViewProps) {
  const [editingDateId, setEditingDateId] = useState<string | null>(null);
  const [searchDeckId, setSearchDeckId] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [previewCard, setPreviewCard] = useState<StudyCard | null>(null);
  const [previewEditingMn, setPreviewEditingMn] = useState(false);
  const [previewMnDraft, setPreviewMnDraft] = useState('');
  const [lightboxSrc, setLightboxSrc] = useState<string | null>(null);

  const drawerRef = useRef<HTMLDivElement | null>(null);
  const inlineRef = useRef<HTMLDivElement | null>(null);

  const nowMs = Date.now();

  const perDeckCounts = useMemo(() => {
    const map = new Map<string, ReturnType<typeof computeDeckTodayCounts>>();
    for (const d of decks) {
      const dc = cards.filter((c) => c.deckId === d.id);
      map.set(d.id, computeDeckTodayCounts(dc, logs, dailyNewLimit, nowMs));
    }
    return map;
  }, [decks, cards, logs, dailyNewLimit, nowMs]);

  const dueTotal = useMemo(() => {
    let sum = 0;
    for (const c of perDeckCounts.values()) sum += c.todayDue;
    return sum;
  }, [perDeckCounts]);

  useEffect(() => {
    if (!openMenuId && !searchDeckId && !editingDateId) return;
    requestAnimationFrame(() => {
      const target = inlineRef.current ?? drawerRef.current;
      target?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  }, [openMenuId, searchDeckId, editingDateId]);

  useEffect(() => {
    if (!previewCard) return undefined;
    const latest = cards.find((c) => c.guid === previewCard.guid);
    if (latest && latest !== previewCard) setPreviewCard(latest);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !lightboxSrc) setPreviewCard(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cards, lightboxSrc, previewCard]);

  return (
    <>
      <HeroCover
        themeMode={themeMode}
        totalCards={cards.length}
        todayReviewed={todayReviewed}
        dueTotal={dueTotal}
      />

      {decks.length > 0 && (
        <div className="deck-quick-bar" role="group" aria-label="快捷设置与导入">
          <button
            type="button"
            className={`quick-pill${shuffleQuestions ? ' is-on' : ''}`}
            aria-pressed={shuffleQuestions}
            onClick={onToggleShuffleQuestions}
          >
            <Icon name="shuffle" size={14} />
            题目乱序
          </button>
          <button
            type="button"
            className={`quick-pill${shuffleOptions ? ' is-on' : ''}`}
            aria-pressed={shuffleOptions}
            onClick={onToggleShuffleOptions}
          >
            选项乱序
          </button>
          <button
            type="button"
            className={`quick-pill${instantSingleMcq ? ' is-on' : ''}`}
            aria-pressed={instantSingleMcq}
            onClick={onToggleInstantSingleMcq}
          >
            <Icon name="zap" size={14} />
            单选直判
          </button>
          <button
            type="button"
            className="quick-pill is-import"
            onClick={onOpenImport}
          >
            <Icon name="upload" size={14} />
            导入
          </button>
        </div>
      )}

      {decks.length === 0 ? (
        <div className="card-panel empty-state is-compact">
          <img
            className="empty-art is-compact"
            src="./art/empty-vignette.webp"
            alt=""
            aria-hidden="true"
            loading="lazy"
            decoding="async"
          />
          <h2 className="empty-title">还没有牌组</h2>
          <p className="empty-desc">导入 .apkg / deck.json，或先体验临床真题示例</p>
          <div className="empty-actions">
            <button type="button" className="btn btn-primary btn-block" onClick={onLoadDemo}>
              <Icon name="sparkles" size={17} />
              体验临床医学高频真题示例
            </button>
            <button
              type="button"
              className="btn btn-subtle btn-block"
              onClick={onOpenImport}
            >
              <Icon name="upload" size={17} />
              从文件导入 (.apkg / .json)
            </button>
          </div>
        </div>
      ) : (
        decks.map((deck) => {
          const deckCards = cards.filter((c) => c.deckId === deck.id);
          const counts = perDeckCounts.get(deck.id) ?? computeDeckTodayCounts(deckCards, logs, dailyNewLimit, nowMs);
          const highCount = deckCards.filter((c) => c.frequencyTier === 'high').length;
          const medCount = deckCards.filter((c) => c.frequencyTier === 'medium').length;
          const suppCount = deckCards.filter((c) => c.frequencyTier === 'supplement').length;
          const leechCount = deckCards.filter((c) => c.isLeech).length;
          const pace = computeExamPace(deckCards, deck.examDate, nowMs);

          const masteredPct = counts.total > 0 ? Math.round((counts.mastered / counts.total) * 100) : 0;
          const learningPct = counts.total > 0 ? Math.round((counts.learning / counts.total) * 100) : 0;

          const isSearching = searchDeckId === deck.id;
          const filteredSearch =
            isSearching && searchTerm.trim()
              ? deckCards.filter((c) => {
                  const q = searchTerm.trim().toLowerCase();
                  return (
                    c.front.toLowerCase().includes(q) ||
                    c.stem.toLowerCase().includes(q) ||
                    c.text.toLowerCase().includes(q) ||
                    c.back.toLowerCase().includes(q) ||
                    c.options.some((o) => o.toLowerCase().includes(q)) ||
                    c.topic.toLowerCase().includes(q) ||
                    c.explanation.toLowerCase().includes(q)
                  );
                })
              : [];

          const menuOpen = openMenuId === deck.id;
          const editingDate = editingDateId === deck.id;
          const hasTags = highCount + medCount + suppCount + leechCount > 0;

          return (
            <article key={deck.id} className="card-panel deck-card">
              <div className="deck-head">
                <div className="grow">
                  <h3 className="deck-name">{deck.name}</h3>
                  <div className="deck-meta num-tab">
                    共 <b>{counts.total}</b> 张 · 待复习 <b>{counts.dueReview}</b> · 今日新卡{' '}
                    <b>{counts.remainingNewToday}</b>/{counts.totalNew}
                  </div>
                </div>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="更多操作"
                  aria-expanded={menuOpen}
                  onClick={() => {
                    setOpenMenuId(menuOpen ? null : deck.id);
                    setConfirmDeleteId(null);
                  }}
                >
                  <Icon name="more" />
                </button>
              </div>

              <div className="deck-progress-wrap" aria-label={`已掌握 ${masteredPct}%`}>
                <div className="deck-progress-bar">
                  {masteredPct > 0 && (
                    <span className="deck-progress-seg is-mastered" style={{ width: `${masteredPct}%` }} />
                  )}
                  {learningPct > 0 && (
                    <span className="deck-progress-seg is-learning" style={{ width: `${learningPct}%` }} />
                  )}
                </div>
                <span className="deck-progress-label num-tab">已掌握 {masteredPct}%</span>
              </div>

              {pace.daysLeft !== null && (
                <button
                  type="button"
                  className="deck-exam"
                  onClick={() => setEditingDateId(editingDate ? null : deck.id)}
                >
                  <Icon name="calendar" size={14} />
                  距考试 {pace.daysLeft} 天 · 建议 {pace.suggestedDaily} 张/天
                </button>
              )}

              {hasTags && (
                <div className="deck-tags">
                  {highCount > 0 && <span className="pill pill-high num-tab">高频 {highCount}</span>}
                  {medCount > 0 && <span className="pill num-tab">中频 {medCount}</span>}
                  {suppCount > 0 && (
                    <span className="pill pill-topic num-tab">课件补充 {suppCount}</span>
                  )}
                  {leechCount > 0 && <span className="pill pill-leech num-tab">卡壳 {leechCount}</span>}
                </div>
              )}

              <div className="deck-actions">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => onStartStudy(deck.id, 'fsrs')}
                >
                  {counts.todayDue > 0 ? '开始复习' : '继续刷卡'}
                  <span className="btn-count">{counts.todayDue}</span>
                </button>
                <button
                  type="button"
                  className="btn btn-subtle"
                  onClick={() => onStartStudy(deck.id, 'sprint')}
                >
                  <Icon name="zap" size={18} />
                  考前冲刺
                </button>
              </div>

              {menuOpen && (
                <div
                  ref={drawerRef}
                  className="deck-drawer"
                  role="group"
                  aria-label={`${deck.name} 更多操作`}
                >
                  <button
                    type="button"
                    className={`drawer-btn${isSearching ? ' is-active' : ''}`}
                    onClick={() => {
                      setSearchDeckId(isSearching ? null : deck.id);
                      setSearchTerm('');
                    }}
                  >
                    <Icon name="search" />
                    检索
                  </button>
                  <button
                    type="button"
                    className={`drawer-btn${editingDate ? ' is-active' : ''}`}
                    onClick={() => setEditingDateId(editingDate ? null : deck.id)}
                  >
                    <Icon name="calendar" />
                    考试倒计时
                  </button>
                  <button
                    type="button"
                    className="drawer-btn"
                    onClick={() => onExportApkg(deck)}
                  >
                    <Icon name="download" />
                    导出
                  </button>
                  {confirmDeleteId === deck.id ? (
                    <button
                      type="button"
                      className="drawer-btn is-confirm"
                      onClick={() => {
                        onDeleteDeck(deck);
                        setConfirmDeleteId(null);
                        setOpenMenuId(null);
                      }}
                    >
                      <Icon name="trash" />
                      确认删除
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="drawer-btn is-danger"
                      onClick={() => setConfirmDeleteId(deck.id)}
                    >
                      <Icon name="trash" />
                      删除
                    </button>
                  )}
                </div>
              )}

              {editingDate && (
                <div ref={inlineRef} className="deck-inline">
                  <div className="deck-inline-label">考试日期</div>
                  <div className="row-wrap">
                    <input
                      type="date"
                      className="input-field is-compact grow"
                      value={deck.examDate ?? ''}
                      onChange={(e) => onUpdateExamDate(deck, e.target.value || null)}
                    />
                    {deck.examDate && (
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        onClick={() => {
                          onUpdateExamDate(deck, null);
                          setEditingDateId(null);
                        }}
                      >
                        清除
                      </button>
                    )}
                  </div>
                </div>
              )}

              {isSearching && (
                <div ref={inlineRef} className="deck-inline">
                  <input
                    type="search"
                    className="input-field"
                    autoFocus
                    placeholder="输入知识点、症状、药名或选项关键词检索…"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                  />
                  {searchTerm.trim() && (
                    <>
                      {filteredSearch.slice(0, 12).map((c) => (
                        <button
                          key={c.guid}
                          type="button"
                          className="search-hit"
                          onClick={() => {
                            setPreviewCard(c);
                            setPreviewEditingMn(false);
                            setPreviewMnDraft(c.mnemonic);
                          }}
                        >
                          <div className="search-hit-q">{c.front || c.stem || c.text}</div>
                          <div className="search-hit-a">{resolveCardAnswerSummary(c)}</div>
                        </button>
                      ))}
                      {filteredSearch.length === 0 && (
                        <div className="search-empty">没有匹配卡片。</div>
                      )}
                    </>
                  )}
                </div>
              )}
            </article>
          );
        })
      )}

      {previewCard && (
        <div
          className="sheet-backdrop"
          role="presentation"
          onClick={() => setPreviewCard(null)}
        >
          <div
            className="sheet-panel preview-modal"
            role="dialog"
            aria-modal="true"
            aria-label="卡片详情预览"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sheet-handle" aria-hidden="true" />
            <div className="sheet-head">
              <div className="study-meta">
                {previewCard.frequencyBadge && (
                  <span className={`pill ${previewCard.frequencyTier === 'high' ? 'pill-high' : ''}`}>
                    {previewCard.frequencyBadge}
                  </span>
                )}
                {previewCard.topic && <span className="pill pill-topic">{previewCard.topic}</span>}
              </div>
              <button
                type="button"
                className="icon-btn"
                aria-label="关闭预览"
                onClick={() => setPreviewCard(null)}
              >
                <Icon name="x" size={18} />
              </button>
            </div>

            <div className="preview-scroll">
              <div className="preview-stem">{previewCard.front || previewCard.stem || previewCard.text}</div>

              {previewCard.media.length > 0 && (
                <div className="media-figure">
                  {previewCard.media
                    .map((m) => ({ m, src: mediaUrls.get(m) }))
                    .filter((x): x is { m: string; src: string } => Boolean(x.src))
                    .map(({ m, src }) => (
                      <button
                        key={m}
                        type="button"
                        className="media-thumb-btn"
                        aria-label="点击放大附图"
                        onClick={() => setLightboxSrc(src)}
                      >
                        <img src={src} alt={m} className="media-thumb" />
                        <span className="media-zoom-badge">
                          <Icon name="maximize" size={12} />
                          放大
                        </span>
                      </button>
                    ))}
                </div>
              )}

              {previewCard.cardType === 'mcq' && previewCard.options.length > 0 ? (
                <div className="preview-opts">
                  {(() => {
                    const ansSet = new Set(parseAnswerLetters(previewCard.answer, previewCard.options));
                    return previewCard.options.map((opt, idx) => {
                      const { letter, body } = stripOptionPrefix(opt);
                      const isAns = ansSet.has(letter);
                      return (
                        <div key={idx} className={`preview-opt${isAns ? ' is-correct' : ''}`}>
                          <span>{letter}. {body}</span>
                          {isAns && <Icon name="check" size={15} />}
                        </div>
                      );
                    });
                  })()}
                </div>
              ) : (
                <div className="study-answer-box" style={{ marginTop: 12 }}>
                  {resolveCardAnswerSummary(previewCard)}
                </div>
              )}

              {(previewCard.explanation ||
                (previewCard.explanationMedia ?? []).some((m) => Boolean(mediaUrls.get(m)))) && (
                <div className="study-info-box">
                  <div className="box-label">
                    <Icon name="info" size={14} />
                    解析 / 考点说明
                  </div>
                  {previewCard.explanation && <ExplanationContent text={previewCard.explanation} />}
                  <ExplanationMediaGallery
                    files={previewCard.explanationMedia}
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
                    onClick={() => setPreviewEditingMn(!previewEditingMn)}
                  >
                    {previewEditingMn ? '取消' : previewCard.mnemonic ? '编辑' : '添加助记'}
                  </button>
                </div>
                {previewEditingMn ? (
                  <div className="box-edit">
                    <textarea
                      className="textarea-field"
                      value={previewMnDraft}
                      placeholder="输入口诀、对比记忆或谐音联想…"
                      onChange={(e) => setPreviewMnDraft(e.target.value)}
                    />
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      onClick={() => {
                        onUpdateMnemonic(previewCard, previewMnDraft.trim());
                        setPreviewEditingMn(false);
                      }}
                    >
                      保存助记
                    </button>
                  </div>
                ) : previewCard.mnemonic ? (
                  <MnemonicContent text={previewCard.mnemonic} />
                ) : (
                  <div className="box-empty">暂无助记</div>
                )}
              </div>
            </div>

            <div className="preview-foot">
              <button
                type="button"
                className="btn btn-primary btn-block"
                onClick={() => {
                  const target = previewCard;
                  setPreviewCard(null);
                  onStartStudy(target.deckId, 'fsrs', target.guid);
                }}
              >
                从此卡开始复习
              </button>
            </div>
          </div>
        </div>
      )}

      {lightboxSrc && (
        <ImageLightbox src={lightboxSrc} onClose={() => setLightboxSrc(null)} />
      )}
    </>
  );
}
