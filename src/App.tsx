import { useCallback, useEffect, useRef, useState } from 'react';
import { formatPuzzleDate, localDateKey } from './lib/puzzle';
import { cachedDaily, estimatedPuzzleNumber, loadDaily, photoUrl, type Daily } from './lib/daily';
import { MAX_TRIES } from './lib/guessing';
import { loadState, recordFor, recordResult, saveState, type GameState, type PuzzleRecord, type Settings } from './lib/storage';
import { applyUpdate, keepPhoto, onUpdateAvailable } from './lib/pwa';
import { loadRules, type Rules } from './game/rules';
import { setMuted } from './game/round.js';
import { Toolbar } from './components/Toolbar';
import { Game } from './components/Game';
import { Placeholder } from './components/Placeholder';
import { HelpModal } from './components/HelpModal';
import { StatsModal } from './components/StatsModal';
import { SettingsModal } from './components/SettingsModal';
import { ToastList, type ToastMessage } from './components/Toast';

type ModalName = 'help' | 'stats' | 'settings' | null;

/** Without it there are no rules to play by. iPhones in Lockdown Mode turn it off, for one. */
const CAN_PLAY = typeof WebAssembly === 'object';

/** How long the reveal is left alone before stats slide in over it: the glass takes about three seconds to clear. */
const STATS_DELAY_MS = 4200;

export function App() {
  const [now, setNow] = useState(() => new Date());
  const date = localDateKey(now);
  const [daily, setDaily] = useState<Daily>(() => cachedDaily(date) ?? { status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  const [state, setState] = useState<GameState>(loadState);
  const [modal, setModal] = useState<ModalName>(() => (state.seenHelp ? null : 'help'));
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [rules, setRules] = useState<{ run: Rules } | 'failed' | null>(null);

  useEffect(() => saveState(state), [state]);

  // Theme and contrast live on <html> so CSS tokens can switch.
  useEffect(() => {
    const root = document.documentElement;
    if (state.settings.theme === 'system') delete root.dataset.theme;
    else root.dataset.theme = state.settings.theme;
    if (state.settings.highContrast) root.dataset.contrast = 'high';
    else delete root.dataset.contrast;
    setMuted(!state.settings.sound);
  }, [state.settings]);

  const refreshDate = useCallback(() => setNow(new Date()), []);
  const retry = useCallback(() => setAttempt((a) => a + 1), []);

  // Roll over at local midnight, and whenever the app comes back from the background.
  useEffect(() => {
    const onVisible = () => document.visibilityState === 'visible' && refreshDate();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', refreshDate);
    window.addEventListener('online', retry);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', refreshDate);
      window.removeEventListener('online', retry);
    };
  }, [refreshDate, retry]);

  const photo = daily.status === 'ready' ? photoUrl(daily.puzzle) : null;
  useEffect(() => {
    if (photo) void keepPhoto(photo);
  }, [photo]);

  // Fetch the Puzzle for the local date, unless it's already loaded.
  const dailyRef = useRef(daily);
  dailyRef.current = daily;
  useEffect(() => {
    const current = dailyRef.current;
    if (current.status === 'ready' && current.date === date) return;
    let cancelled = false;
    setDaily(cachedDaily(date) ?? { status: 'loading' });
    void loadDaily(date).then((next) => {
      if (!cancelled) setDaily(next);
    });
    return () => {
      cancelled = true;
    };
  }, [date, attempt]);

  useEffect(() => {
    let cancelled = false;
    setRules((prev) => (prev === 'failed' ? null : prev));
    loadRules().then(
      (ready) => !cancelled && setRules({ run: ready }),
      () => !cancelled && setRules('failed'),
    );
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const toast = useCallback((message: string) => {
    const id = Date.now() + Math.random();
    setToasts((list) => [...list, { id, content: message }]);
    window.setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), 2400);
  }, []);

  // A new service worker is waiting: offer the reload rather than forcing it mid-game.
  useEffect(
    () =>
      onUpdateAvailable(() => {
        setToasts((list) =>
          list.some((t) => t.id === 0)
            ? list
            : [
                ...list,
                {
                  id: 0,
                  persistent: true,
                  content: (
                    <>
                      A new version is ready.{' '}
                      <button type="button" className="toast-action" onClick={applyUpdate}>
                        Reload
                      </button>
                    </>
                  ),
                },
              ],
        );
      }),
    [],
  );

  const puzzleNumber = daily.status === 'ready' ? daily.number : estimatedPuzzleNumber(date);
  const record = daily.status === 'ready' ? recordFor(state, daily.number) : null;

  // Show stats shortly after the reveal, once per finished Puzzle, unless the player has opened something else by then.
  const celebrated = useRef<number | null>(null);
  useEffect(() => {
    if (daily.status !== 'ready' || !record || record.status === 'playing') return;
    if (celebrated.current === daily.number) return;
    celebrated.current = daily.number;
    const id = window.setTimeout(() => setModal((open) => open ?? 'stats'), STATS_DELAY_MS);
    return () => window.clearTimeout(id);
  }, [daily, record]);

  const onRecord = useCallback(
    (next: PuzzleRecord) => {
      if (daily.status !== 'ready') return;
      setState((prev) => recordResult(prev, daily.number, next));
    },
    [daily],
  );

  const onSettings = useCallback((settings: Settings) => setState((prev) => ({ ...prev, settings })), []);

  const closeHelp = useCallback(() => {
    setModal(null);
    setState((prev) => (prev.seenHelp ? prev : { ...prev, seenHelp: true }));
  }, []);

  const highlight = record && record.status !== 'playing' ? (record.status === 'won' ? record.guesses.length - 1 : MAX_TRIES) : null;

  return (
    <div className="app">
      <Toolbar onHelp={() => setModal('help')} onStats={() => setModal('stats')} onSettings={() => setModal('settings')} />

      {daily.status === 'ready' && rules && rules !== 'failed' ? (
        <Game
          key={daily.number}
          rules={rules.run}
          puzzle={daily.puzzle}
          puzzleNumber={daily.number}
          date={formatPuzzleDate(now)}
          record={recordFor(state, daily.number)}
          onRecord={onRecord}
          onToast={toast}
          onExpire={refreshDate}
        />
      ) : (
        <Placeholder status={!CAN_PLAY ? 'unsupported' : daily.status !== 'ready' ? daily.status : rules === 'failed' ? 'offline' : 'loading'} onRetry={retry} />
      )}

      <ToastList toasts={toasts} />

      <HelpModal open={modal === 'help'} onClose={closeHelp} />
      <StatsModal open={modal === 'stats'} onClose={() => setModal(null)} stats={state.stats} today={puzzleNumber} highlight={highlight} />
      <SettingsModal open={modal === 'settings'} onClose={() => setModal(null)} settings={state.settings} onChange={onSettings} />
    </div>
  );
}
