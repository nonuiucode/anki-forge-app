import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { DecksView } from './components/DecksView';
import { AppMark, type ResolvedTheme } from './components/DeckThemeArt';
import { Icon } from './components/Icons';
import { LeechView } from './components/LeechView';
import { StatsView } from './components/StatsView';
import { StudyView } from './components/StudyView';
import { exportApkg, exportLeechJson, importApkg, importDeckJson } from './engine/apkgCodec';
import { buildStudyQueue, computeDeckTodayCounts, scheduleCardWithPreview } from './engine/fsrs';
import { buildReminderPayload } from './engine/reminder';
import {
  checkReminderPermission,
  requestReminderBackgroundPermission,
  requestReminderPermission,
  sendTestReminderNotification,
  shareOrDownloadBytes,
  shareOrDownloadText,
  subscribeIncomingFiles,
  syncReviewReminders,
} from './native/androidBridge';
import {
  DEFAULT_SETTINGS,
  deleteDeckAndCards,
  exportFullBackupJson,
  importFullBackupJson,
  loadAllCards,
  loadAllDecks,
  loadAllMediaMap,
  loadDeckMedia,
  loadReviewLogs,
  loadSettings,
  restoreCardAndDeleteLog,
  saveCardAndLog,
  saveDeckRecord,
  saveSettings,
  upsertDeckImport,
} from './storage/db';
import type {
  AppSettings,
  DeckRecord,
  FrequencyTier,
  Rating,
  ReviewLogEntry,
  StudyCard,
  StudyMode,
} from './types';

type TabKey = 'decks' | 'study' | 'leech' | 'stats';
type TabDir = 'left' | 'right' | 'none';

const TAB_ORDER: Record<TabKey, number> = {
  decks: 0,
  study: 1,
  leech: 2,
  stats: 3,
};

function isZipMagic(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
}

export function App() {
  const globalImportRef = useRef<HTMLInputElement | null>(null);
  const [tab, setTab] = useState<TabKey>('decks');
  const [tabDir, setTabDir] = useState<TabDir>('none');
  const [statsSubTab, setStatsSubTab] = useState<'overview' | 'settings'>('overview');
  const [launchDone, setLaunchDone] = useState(() =>
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
  );

  const [decks, setDecks] = useState<DeckRecord[]>([]);
  const [cards, setCards] = useState<StudyCard[]>([]);
  const [logs, setLogs] = useState<ReviewLogEntry[]>([]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [mediaUrls, setMediaUrls] = useState<Map<string, string>>(new Map());
  const [toast, setToast] = useState<string | null>(null);

  const [activeDeckId, setActiveDeckId] = useState<string | null>(null);
  const [studyMode, setStudyMode] = useState<StudyMode>('fsrs');
  const [tierFilter, setTierFilter] = useState<FrequencyTier | 'all'>('all');
  const [sessionId, setSessionId] = useState(1);
  const [sessionQueue, setSessionQueue] = useState<StudyCard[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [needsBackgroundPermission, setNeedsBackgroundPermission] = useState(false);
  const [systemDark, setSystemDark] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches,
  );

  const showToast = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (launchDone) return undefined;
    const t = setTimeout(() => setLaunchDone(true), 520);
    return () => clearTimeout(t);
  }, [launchDone]);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(timer);
  }, [toast]);

  const navigateTab = useCallback(
    (next: TabKey, opts?: { statsSection?: 'overview' | 'settings' }) => {
      if (opts?.statsSection) setStatsSubTab(opts.statsSection);
      if (next !== tab) {
        setTabDir(TAB_ORDER[next] > TAB_ORDER[tab] ? 'left' : 'right');
        setTab(next);
      } else {
        setTabDir('none');
      }
      window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    },
    [tab],
  );

  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  }, [tab, sessionId]);

  const refreshAll = useCallback(async () => {
    const [dList, cList, rLogs, appSet, mediaMap] = await Promise.all([
      loadAllDecks(),
      loadAllCards(),
      loadReviewLogs(),
      loadSettings(),
      loadAllMediaMap(),
    ]);
    setDecks(dList);
    setCards(cList);
    setLogs(rLogs);
    setSettings(appSet);
    setMediaUrls((prev) => {
      for (const url of prev.values()) URL.revokeObjectURL(url);
      const next = new Map<string, string>();
      for (const [fname, blob] of mediaMap.entries()) {
        next.set(fname, URL.createObjectURL(blob));
      }
      return next;
    });
    setLoaded(true);
  }, []);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  const resolvedTheme: ResolvedTheme = useMemo(() => {
    if (settings.theme === 'paper') return 'paper';
    if (settings.theme === 'dark') return 'dark';
    if (settings.theme === 'light') return 'light';
    return systemDark ? 'dark' : 'light';
  }, [settings.theme, systemDark]);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => setSystemDark(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', resolvedTheme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      const color =
        resolvedTheme === 'dark' ? '#060E1C' : resolvedTheme === 'paper' ? '#F7F2E8' : '#F3F6F9';
      meta.setAttribute('content', color);
    }
  }, [resolvedTheme]);

  const ingestFileBytes = useCallback(
    async (filename: string, bytes: Uint8Array) => {
      try {
        const lower = filename.toLowerCase();
        if (lower.endsWith('.apkg') || isZipMagic(bytes)) {
          const parsed = await importApkg(bytes, filename.replace(/\.(apkg|zip)$/i, ''));
          const res = await upsertDeckImport(parsed.deckName, parsed.cards, parsed.mediaBlobs);
          await refreshAll();
          setActiveDeckId(res.deck.id);
          showToast(
            `已导入「${res.deck.name}」：新增 ${res.addedCount} 张，更新 ${res.updatedCount} 张${
              res.mediaCount ? `，图片 ${res.mediaCount} 个` : ''
            }`,
          );
          return;
        }

        const text = new TextDecoder('utf-8').decode(bytes);
        const maybeObj = JSON.parse(text) as { format?: string };
        if (maybeObj.format === 'anki-forge-backup-v1') {
          const backupRes = await importFullBackupJson(text);
          await refreshAll();
          showToast(`已恢复备份：${backupRes.deckCount} 个牌组，${backupRes.cardCount} 张卡片`);
          return;
        }

        const parsed = importDeckJson(text, filename.replace(/\.json$/i, ''));
        const res = await upsertDeckImport(parsed.deckName, parsed.cards);
        await refreshAll();
        setActiveDeckId(res.deck.id);
        showToast(`已导入「${res.deck.name}」：新增 ${res.addedCount} 张，原地更新 ${res.updatedCount} 张`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        showToast(`导入失败：${msg}`);
      }
    },
    [refreshAll, showToast],
  );

  useEffect(() => {
    return subscribeIncomingFiles((incoming) => {
      void ingestFileBytes(incoming.filename, incoming.bytes);
    });
  }, [ingestFileBytes]);

  const handleImportFiles = useCallback(
    async (files: FileList) => {
      for (const file of Array.from(files)) {
        const buf = new Uint8Array(await file.arrayBuffer());
        await ingestFileBytes(file.name, buf);
      }
    },
    [ingestFileBytes],
  );

  const handleLoadDemo = useCallback(async () => {
    try {
      const resp = await fetch('./demo-medical-deck.json');
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const text = await resp.text();
      const parsed = importDeckJson(text);
      const res = await upsertDeckImport(parsed.deckName, parsed.cards);
      await refreshAll();
      setActiveDeckId(res.deck.id);
      showToast(`已载入医学示例牌组（${res.addedCount + res.updatedCount} 张）`);
    } catch (err) {
      showToast(`载入示例失败：${err instanceof Error ? err.message : String(err)}`);
    }
  }, [refreshAll, showToast]);

  const startStudySession = useCallback(
    (
      deckId: string,
      mode: StudyMode,
      overrideTier: FrequencyTier | 'all' = 'all',
      focusGuid?: string,
    ) => {
      const nowMs = Date.now();
      const deckCards = cards.filter((c) => c.deckId === deckId);
      const counts = computeDeckTodayCounts(deckCards, logs, settings.dailyNewLimit, nowMs);
      const effectiveNewLimit = mode === 'fsrs' ? counts.remainingNewToday : settings.dailyNewLimit;
      let q = buildStudyQueue(deckCards, mode, {
        nowMs,
        dailyNewLimit: effectiveNewLimit,
        tierFilter: overrideTier,
        leechThreshold: settings.leechThreshold,
        shuffle: settings.shuffleQuestions,
        seed: nowMs,
      });
      if (focusGuid) {
        const focused = deckCards.find((c) => c.guid === focusGuid);
        if (focused) {
          q = [focused, ...q.filter((c) => c.guid !== focusGuid)];
        }
      }
      setActiveDeckId(deckId);
      setStudyMode(mode);
      setTierFilter(overrideTier);
      setSessionId((prev) => prev + 1);
      setSessionQueue(q);
      navigateTab('study');
    },
    [
      cards,
      logs,
      navigateTab,
      settings.dailyNewLimit,
      settings.leechThreshold,
      settings.shuffleQuestions,
    ],
  );

  const handleChangeTierFilter = useCallback(
    (nextTier: FrequencyTier | 'all') => {
      setTierFilter(nextTier);
      if (activeDeckId) {
        const nowMs = Date.now();
        const deckCards = cards.filter((c) => c.deckId === activeDeckId);
        const counts = computeDeckTodayCounts(deckCards, logs, settings.dailyNewLimit, nowMs);
        setSessionId((prev) => prev + 1);
        setSessionQueue(
          buildStudyQueue(deckCards, studyMode, {
            nowMs,
            dailyNewLimit: studyMode === 'fsrs' ? counts.remainingNewToday : settings.dailyNewLimit,
            tierFilter: nextTier,
            leechThreshold: settings.leechThreshold,
            shuffle: settings.shuffleQuestions,
            seed: nowMs,
          }),
        );
      }
    },
    [
      activeDeckId,
      cards,
      logs,
      studyMode,
      settings.dailyNewLimit,
      settings.leechThreshold,
      settings.shuffleQuestions,
    ],
  );

  const handleRateCard = useCallback(
    async (
      baseCard: StudyCard,
      rating: Rating,
      elapsedMs: number,
      overridePrevLogId?: string,
    ): Promise<{ label: string; logId: string; updatedCard: StudyCard }> => {
      const nowMs = Date.now();
      const { card: updated, label } = scheduleCardWithPreview(
        baseCard,
        rating,
        nowMs,
        settings.leechThreshold,
      );
      const log: ReviewLogEntry = {
        id: `${nowMs}-${Math.random().toString(36).slice(2, 7)}-${baseCard.guid}`,
        guid: baseCard.guid,
        deckId: baseCard.deckId,
        rating,
        elapsedMs,
        reviewedAt: nowMs,
      };
      setCards((prev) => prev.map((c) => (c.guid === updated.guid ? updated : c)));
      setSessionQueue((prev) => prev.map((c) => (c.guid === updated.guid ? updated : c)));
      setLogs((prev) => [
        ...(overridePrevLogId ? prev.filter((l) => l.id !== overridePrevLogId) : prev),
        log,
      ]);
      if (overridePrevLogId) {
        await restoreCardAndDeleteLog(baseCard, overridePrevLogId);
      }
      await saveCardAndLog(updated, log);
      return { label, logId: log.id, updatedCard: updated };
    },
    [settings.leechThreshold],
  );

  const handleUndoRateCard = useCallback(
    async (prevCard: StudyCard, logId?: string) => {
      setCards((prev) => prev.map((c) => (c.guid === prevCard.guid ? prevCard : c)));
      setSessionQueue((prev) => prev.map((c) => (c.guid === prevCard.guid ? prevCard : c)));
      if (logId) {
        setLogs((prev) => prev.filter((l) => l.id !== logId));
      }
      await restoreCardAndDeleteLog(prevCard, logId);
      showToast('已撤销本次评分');
    },
    [showToast],
  );

  const handleUpdateMnemonic = useCallback(
    async (card: StudyCard, mnemonic: string) => {
      const updated: StudyCard = {
        ...card,
        mnemonic,
        tags: mnemonic && !card.tags.includes('mnemonic::added') ? [...card.tags, 'mnemonic::added'] : card.tags,
        updatedAt: Date.now(),
      };
      setCards((prev) => prev.map((c) => (c.guid === updated.guid ? updated : c)));
      setSessionQueue((prev) => prev.map((c) => (c.guid === updated.guid ? updated : c)));
      await saveCardAndLog(updated);
      showToast('助记已保存');
    },
    [showToast],
  );

  const handleExportApkg = useCallback(
    async (deck: DeckRecord) => {
      try {
        const deckCards = cards.filter((c) => c.deckId === deck.id);
        const media = await loadDeckMedia(deck.id);
        const bytes = await exportApkg(deck.name, deckCards, media);
        const safeName = `${deck.name.replace(/[^\w\u4e00-\u9fff-]+/g, '_')}.apkg`;
        const action = await shareOrDownloadBytes(safeName, 'application/octet-stream', bytes);
        showToast(action === 'shared' ? `已调起分享：${safeName}` : `已导出 ${safeName}`);
      } catch (err) {
        showToast(`导出失败：${err instanceof Error ? err.message : String(err)}`);
      }
    },
    [cards, showToast],
  );

  const handleExportLeechJson = useCallback(
    async (deckName: string, leechCards: StudyCard[]) => {
      const jsonText = exportLeechJson(deckName, leechCards);
      const safeName = `leech-${deckName.replace(/[^\w\u4e00-\u9fff-]+/g, '_')}.json`;
      const action = await shareOrDownloadText(safeName, 'application/json', jsonText);
      showToast(action === 'shared' ? `已调起分享：${safeName}` : `已导出 ${safeName}`);
    },
    [showToast],
  );

  const handleUpdateExamDate = useCallback(
    async (deck: DeckRecord, examDate: string | null) => {
      const updated = { ...deck, examDate, updatedAt: Date.now() };
      setDecks((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));
      await saveDeckRecord(updated);
    },
    [],
  );

  const handleDeleteDeck = useCallback(
    async (deck: DeckRecord) => {
      await deleteDeckAndCards(deck.id);
      if (activeDeckId === deck.id) setActiveDeckId(null);
      await refreshAll();
      showToast(`已删除「${deck.name}」`);
    },
    [activeDeckId, refreshAll, showToast],
  );

  const handleUpdateSettings = useCallback(async (next: AppSettings) => {
    setSettings(next);
    await saveSettings(next);
  }, []);

  const reminderPayload = useMemo(
    () => buildReminderPayload(cards, decks, settings),
    [cards, decks, settings],
  );

  const refreshReminderPermStatus = useCallback(async () => {
    const perm = await checkReminderPermission();
    setNeedsBackgroundPermission(
      perm.native && (!perm.canExactAlarm || !perm.ignoringBatteryOptimizations),
    );
  }, []);

  useEffect(() => {
    void refreshReminderPermStatus();
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void refreshReminderPermStatus();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [refreshReminderPermStatus]);

  useEffect(() => {
    if (!loaded) return;
    void syncReviewReminders(reminderPayload);
  }, [loaded, reminderPayload]);

  const handleToggleReminder = useCallback(
    async (enabled: boolean) => {
      if (enabled) {
        const granted = await requestReminderPermission();
        if (!granted) {
          showToast('未获得通知权限，请在系统设置中允许「玖记」发送通知');
          return;
        }
        await handleUpdateSettings({ ...settings, reminderEnabled: true });
        await refreshReminderPermStatus();
        showToast(`已开启每日 ${settings.reminderTime} 复习提醒`);
      } else {
        await handleUpdateSettings({ ...settings, reminderEnabled: false });
        showToast('已关闭复习提醒');
      }
    },
    [handleUpdateSettings, refreshReminderPermStatus, settings, showToast],
  );

  const handleTestReminder = useCallback(async () => {
    const perm = await checkReminderPermission();
    let granted = perm.granted;
    if (!granted) {
      granted = await requestReminderPermission();
    }
    if (!granted) {
      showToast('未获得通知权限，请先允许通知权限');
      return;
    }
    await refreshReminderPermStatus();
    const res = await sendTestReminderNotification();
    if (!res.sent) {
      showToast('当前环境不支持系统通知，请安装安卓 APK 后使用');
    } else if (res.delayedSeconds && res.delayedSeconds > 0) {
      showToast(`已排程，${res.delayedSeconds} 秒后后台触发测试通知（可切回桌面验证）`);
    } else {
      showToast('测试通知已发送，请查看通知栏');
    }
  }, [refreshReminderPermStatus, showToast]);

  const handleRequestBackgroundPermission = useCallback(async () => {
    const opened = await requestReminderBackgroundPermission();
    if (!opened) {
      await refreshReminderPermStatus();
      showToast('后台定时与电池豁免权限已开启');
    }
  }, [refreshReminderPermStatus, showToast]);

  const handleExportBackup = useCallback(async () => {
    const json = await exportFullBackupJson();
    const fname = `anki-forge-backup-${new Date().toISOString().slice(0, 10)}.json`;
    const action = await shareOrDownloadText(fname, 'application/json', json);
    showToast(action === 'shared' ? `已分享备份：${fname}` : `已下载备份：${fname}`);
  }, [showToast]);

  const handleImportBackup = useCallback(
    async (file: File) => {
      const bytes = new Uint8Array(await file.arrayBuffer());
      await ingestFileBytes(file.name, bytes);
    },
    [ingestFileBytes],
  );

  const activeDeck = useMemo(
    () => decks.find((d) => d.id === activeDeckId) ?? decks[0] ?? null,
    [decks, activeDeckId],
  );

  const todayReviewed = useMemo(() => {
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    const cutoff = startOfDay.getTime();
    return logs.filter((l) => l.reviewedAt >= cutoff).length;
  }, [logs]);

  const cycleTheme = () => {
    const nextMap: Record<ResolvedTheme, AppSettings['theme']> = {
      light: 'paper',
      paper: 'dark',
      dark: 'light',
    };
    const next = nextMap[resolvedTheme];
    const nameMap: Record<'light' | 'paper' | 'dark', string> = {
      light: '晴海',
      paper: '暖纸护眼',
      dark: '深海夜览',
    };
    void handleUpdateSettings({ ...settings, theme: next });
    showToast(`主题：${nameMap[next as 'light' | 'paper' | 'dark']}`);
  };

  const themeIcon = resolvedTheme === 'paper' ? 'bookOpen' : resolvedTheme === 'dark' ? 'moon' : 'sun';
  const nextThemeTitle =
    resolvedTheme === 'light' ? '切到暖纸护眼' : resolvedTheme === 'paper' ? '切到深海夜览' : '切到晴海白';

  return (
    <div
      className={`app-shell${tab === 'study' ? ' is-studying' : ''}`}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        if (e.dataTransfer.files.length > 0) {
          void handleImportFiles(e.dataTransfer.files);
        }
      }}
    >
      {!launchDone && (
        <div className="launch-veil" aria-hidden="true">
          <div className="launch-badge">
            <AppMark size={52} />
            <div className="launch-name">玖记</div>
          </div>
        </div>
      )}

      <input
        ref={globalImportRef}
        type="file"
        accept=".apkg,.json,application/octet-stream,application/zip,application/json"
        multiple
        style={{ display: 'none' }}
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            void handleImportFiles(e.target.files);
            e.target.value = '';
          }
        }}
      />

      <header className="top-bar">
        <div className="top-brand">
          <AppMark size={28} />
          <h1 className="top-title">玖记</h1>
        </div>
        <div className="top-actions">
          {tab === 'decks' && (
            <button
              type="button"
              className="icon-btn"
              aria-label="导入卡片包"
              title="导入 .apkg / deck.json"
              onClick={() => globalImportRef.current?.click()}
            >
              <Icon name="plus" size={20} />
            </button>
          )}
          <button
            type="button"
            className={`chip-btn${settings.reminderEnabled ? ' is-active' : ''}`}
            aria-label={settings.reminderEnabled ? `复习提醒 ${settings.reminderTime}` : '复习提醒与设置'}
            onClick={() => navigateTab('stats', { statsSection: 'settings' })}
          >
            <Icon name="bell" size={16} />
            <span>{settings.reminderEnabled ? settings.reminderTime : '提醒'}</span>
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-label={nextThemeTitle}
            title={nextThemeTitle}
            onClick={cycleTheme}
          >
            <Icon name={themeIcon} size={19} />
          </button>
        </div>
      </header>

      {toast && (
        <div key={toast} className="toast-banner" role="status" aria-live="polite">
          {toast}
        </div>
      )}

      <main className="page-body">
        <div key={tab} className={`page-stage dir-${tabDir}`}>
          {tab === 'decks' && (
            <DecksView
              decks={decks}
              cards={cards}
              logs={logs}
              mediaUrls={mediaUrls}
              dailyNewLimit={settings.dailyNewLimit}
              todayReviewed={todayReviewed}
              shuffleQuestions={settings.shuffleQuestions}
              shuffleOptions={settings.shuffleOptions}
              instantSingleMcq={settings.instantSingleMcq}
              onToggleShuffleQuestions={() =>
                void handleUpdateSettings({
                  ...settings,
                  shuffleQuestions: !settings.shuffleQuestions,
                })
              }
              onToggleShuffleOptions={() =>
                void handleUpdateSettings({
                  ...settings,
                  shuffleOptions: !settings.shuffleOptions,
                })
              }
              onToggleInstantSingleMcq={() =>
                void handleUpdateSettings({
                  ...settings,
                  instantSingleMcq: !settings.instantSingleMcq,
                })
              }
              onOpenImport={() => globalImportRef.current?.click()}
              onLoadDemo={() => void handleLoadDemo()}
              onStartStudy={(id, mode, focusGuid) => startStudySession(id, mode, 'all', focusGuid)}
              onExportApkg={(d) => void handleExportApkg(d)}
              onUpdateExamDate={(d, dt) => void handleUpdateExamDate(d, dt)}
              onDeleteDeck={(d) => void handleDeleteDeck(d)}
              onUpdateMnemonic={(c, mn) => void handleUpdateMnemonic(c, mn)}
              themeMode={resolvedTheme}
            />
          )}

          {tab === 'study' && (
            <StudyView
              deckName={activeDeck?.name ?? '复习'}
              sessionId={sessionId}
              mode={studyMode}
              queue={sessionQueue}
              mediaUrls={mediaUrls}
              tierFilter={tierFilter}
              showIntervals={settings.showIntervals}
              shuffleOptions={settings.shuffleOptions}
              instantSingleMcq={settings.instantSingleMcq}
              onChangeTierFilter={handleChangeTierFilter}
              onRateCard={(c, r, ms, prevLogId) => handleRateCard(c, r, ms, prevLogId)}
              onUndoRateCard={(prevCard, logId) => handleUndoRateCard(prevCard, logId)}
              onUpdateMnemonic={(c, mn) => void handleUpdateMnemonic(c, mn)}
              onExit={() => navigateTab('decks')}
            />
          )}

          {tab === 'leech' && (
            <LeechView
              decks={decks}
              cards={cards}
              mediaUrls={mediaUrls}
              leechThreshold={settings.leechThreshold}
              onStartLeechStudy={(id) => startStudySession(id, 'leech')}
              onExportLeechJson={(name, lc) => void handleExportLeechJson(name, lc)}
              onExportApkg={(d) => void handleExportApkg(d)}
              onUpdateMnemonic={(c, mn) => void handleUpdateMnemonic(c, mn)}
            />
          )}

          {tab === 'stats' && (
            <StatsView
              subTab={statsSubTab}
              onChangeSubTab={setStatsSubTab}
              cards={cards}
              logs={logs}
              settings={settings}
              reminderPayload={reminderPayload}
              onUpdateSettings={(s) => void handleUpdateSettings(s)}
              onToggleReminder={(en) => void handleToggleReminder(en)}
              onTestReminder={() => void handleTestReminder()}
              onExportBackup={() => void handleExportBackup()}
              onImportBackup={(f) => void handleImportBackup(f)}
              needsBackgroundPermission={needsBackgroundPermission}
              onRequestBackgroundPermission={() => void handleRequestBackgroundPermission()}
              onShowToast={showToast}
            />
          )}
        </div>
      </main>

      {tab !== 'study' && (
        <nav className="bottom-nav" aria-label="主导航">
          <div className="bottom-nav-inner">
            <button
              type="button"
              className={`nav-item ${tab === 'decks' ? 'active' : ''}`}
              aria-current={tab === 'decks' ? 'page' : undefined}
              onClick={() => navigateTab('decks')}
            >
              <span className="nav-pill">
                <Icon name="decks" strokeWidth={tab === 'decks' ? 2 : 1.75} />
              </span>
              <span>牌组</span>
            </button>
            <button
              type="button"
              className="nav-item"
              onClick={() => {
                if (sessionQueue.length > 0) {
                  navigateTab('study');
                } else if (activeDeck) {
                  startStudySession(activeDeck.id, 'fsrs');
                } else {
                  navigateTab('decks');
                  showToast('请先导入或选择一个牌组');
                }
              }}
            >
              <span className="nav-pill">
                <Icon name="study" strokeWidth={1.75} />
              </span>
              <span>复习</span>
            </button>
            <button
              type="button"
              className={`nav-item ${tab === 'leech' ? 'active' : ''}`}
              aria-current={tab === 'leech' ? 'page' : undefined}
              onClick={() => navigateTab('leech')}
            >
              <span className="nav-pill">
                <Icon name="target" strokeWidth={tab === 'leech' ? 2 : 1.75} />
              </span>
              <span>卡壳本</span>
            </button>
            <button
              type="button"
              className={`nav-item ${tab === 'stats' ? 'active' : ''}`}
              aria-current={tab === 'stats' ? 'page' : undefined}
              onClick={() => navigateTab('stats')}
            >
              <span className="nav-pill">
                <Icon name="stats" strokeWidth={tab === 'stats' ? 2 : 1.75} />
              </span>
              <span>统计</span>
            </button>
          </div>
        </nav>
      )}
    </div>
  );
}
