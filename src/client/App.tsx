import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  evaluateBoard,
  generateDailyBoards,
  generatePracticeBoard,
  getAllRequiredPairs,
  getLocalDateKey,
  pairKey,
} from '../shared/puzzle.ts';
import {
  BoardIndex,
  DailyBoard,
  EMPTY_CELL,
  InitResponse,
  LeaderboardEntry,
  ShareResponse,
  SubmitResponse,
  UserBoardProgress,
  VOID_CELL,
} from '../shared/types.ts';
import { sound } from './audio.ts';

const TUTORIAL_STORAGE_KEY = 'pairwise_seen_tutorial_v1';
const STATE_STORAGE_PREFIX = 'pairwise_state_v1_';

interface PersistedDailyState {
  progress: Record<number, UserBoardProgress>;
  grids: Record<number, number[]>;
  movesByBoard: Record<number, number>;
  msByBoard: Record<number, number>;
  sharedToday: boolean;
}

function loadLocalDailyState(dateKey: string): PersistedDailyState | null {
  try {
    const raw = window.localStorage.getItem(`${STATE_STORAGE_PREFIX}${dateKey}`);
    if (!raw) return null;
    return JSON.parse(raw) as PersistedDailyState;
  } catch {
    return null;
  }
}

function saveLocalDailyState(dateKey: string, state: PersistedDailyState): void {
  try {
    window.localStorage.setItem(`${STATE_STORAGE_PREFIX}${dateKey}`, JSON.stringify(state));
  } catch {
    // Ignore storage error
  }
}

function clearLocalDailyState(dateKey: string): void {
  try {
    window.localStorage.removeItem(`${STATE_STORAGE_PREFIX}${dateKey}`);
  } catch {
    // Ignore storage error
  }
}

interface TileColorMeta {
  bg: string;
  fg: string;
  label: string;
}

const TILE_COLORS: readonly TileColorMeta[] = [
  { bg: '#FFFFFF', fg: '#000000', label: 'White' },
  { bg: '#0038FF', fg: '#FFFFFF', label: 'Blue' },
  { bg: '#FF3B30', fg: '#FFFFFF', label: 'Red' },
  { bg: '#FFD60A', fg: '#000000', label: 'Yellow' },
  { bg: '#30D158', fg: '#000000', label: 'Green' },
] as const;

function ColorMark({ colorIndex, size = 12 }: { colorIndex: number; size?: number }) {
  const meta = TILE_COLORS[colorIndex];
  if (!meta) return null;

  switch (colorIndex) {
    case 0:
      return (
        <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
          <circle cx="8" cy="8" r="4" fill={meta.fg} />
        </svg>
      );
    case 1:
      return (
        <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
          <rect x="4" y="4" width="8" height="8" fill={meta.fg} />
        </svg>
      );
    case 2:
      return (
        <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
          <polygon points="8,3 13,13 3,13" fill={meta.fg} />
        </svg>
      );
    case 3:
      return (
        <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
          <polygon points="8,2.5 13.5,8 8,13.5 2.5,8" fill={meta.fg} />
        </svg>
      );
    case 4:
      return (
        <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
          <path d="M6.75 3h2.5v3.75H13v2.5H9.25V13h-2.5V9.25H3v-2.5h3.75V3z" fill={meta.fg} />
        </svg>
      );
    default:
      return null;
  }
}

function VoidMark() {
  return (
    <svg
      width="10"
      height="10"
      viewBox="0 0 10 10"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d="M2 2L8 8" />
      <path d="M8 2L2 8" />
    </svg>
  );
}

function MenuIcon() {
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d="M2.5 4.25H13.5" />
      <path d="M2.5 8H13.5" />
      <path d="M2.5 11.75H13.5" />
    </svg>
  );
}

function RankIcon() {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M3 13V9" />
      <path d="M8 13V3" />
      <path d="M13 13V6" />
    </svg>
  );
}

function PauseIcon() {
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d="M5.5 3.5V12.5" />
      <path d="M10.5 3.5V12.5" />
    </svg>
  );
}

function ResetIcon() {
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M2.5 6.5A5.5 5.5 0 1 1 3.7 11.5" />
      <path d="M2.5 3v3.5H6" />
    </svg>
  );
}

function AudioIcon({ muted }: { muted: boolean }) {
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M2.5 6.2H5.2L8.8 3.2V12.8L5.2 9.8H2.5V6.2Z" />
      {muted ? (
        <>
          <path d="M11.5 6L14 10" />
          <path d="M14 6L11.5 10" />
        </>
      ) : (
        <>
          <path d="M11.2 5.7C11.9 6.4 12.2 7.2 12.2 8C12.2 8.8 11.9 9.6 11.2 10.3" />
          <path d="M13.1 4.2C14.1 5.2 14.6 6.6 14.6 8C14.6 9.4 14.1 10.8 13.1 11.8" />
        </>
      )}
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d="M3.5 3.5L12.5 12.5" />
      <path d="M12.5 3.5L3.5 12.5" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M3.5 8.5L6.5 11.5L12.5 4.5" />
    </svg>
  );
}

function ShareIcon() {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M3 3.5h10v7.5H6.5L3 13.5V3.5Z" />
    </svg>
  );
}

function PlayIcon() {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 16 16"
      fill="currentColor"
      aria-hidden="true"
    >
      <polygon points="4.5,3 13,8 4.5,13" />
    </svg>
  );
}

function HelpIcon() {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M5.75 5.75a2.25 2.25 0 1 1 3.55 1.84c-.75.52-1.3 1.03-1.3 1.91v.5" />
      <circle cx="8" cy="12.75" r="0.85" fill="currentColor" stroke="none" />
    </svg>
  );
}

function HomeIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M2.5 7.25L8 2.5L13.5 7.25" />
      <path d="M4.25 6.5V13.25H11.75V6.5" />
    </svg>
  );
}

function InfinityIcon() {
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M5.5 10.5c-1.5 0-2.75-1.1-2.75-2.5S4 5.5 5.5 5.5c1.7 0 3.3 5 5 5 1.5 0 2.75-1.1 2.75-2.5S12 5.5 10.5 5.5c-1.7 0-3.3 5-5 5Z" />
    </svg>
  );
}

function LockIcon() {
  return (
    <svg
      className="anchor-lock"
      width="8"
      height="8"
      viewBox="0 0 12 12"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M3.5 5.25V3.75a2.5 2.5 0 0 1 5 0v1.5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <rect x="2.25" y="5.25" width="7.5" height="5.25" rx="1.25" fill="currentColor" />
    </svg>
  );
}

function formatDateLabel(dateKey: string): string {
  const parts = dateKey.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) {
    return dateKey;
  }
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(dt);
}

function formatTimer(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function formatDurationLabel(ms: number): string {
  const seconds = Math.max(1, Math.round(ms / 1000));
  const mins = Math.floor(seconds / 60);
  const remSecs = seconds % 60;
  if (mins > 0) {
    return remSecs > 0 ? `${mins}m ${remSecs}s` : `${mins} ${mins === 1 ? 'min' : 'mins'}`;
  }
  return `${seconds}s`;
}

function hasSeenTutorial(): boolean {
  try {
    return window.localStorage.getItem(TUTORIAL_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function markTutorialSeen(): void {
  try {
    window.localStorage.setItem(TUTORIAL_STORAGE_KEY, '1');
  } catch {
    // Ignore storage restriction
  }
}

type ViewMode = 'play' | 'tutorial' | 'game';

export default function App() {
  const localDate = useMemo(() => getLocalDateKey(), []);
  const savedLocal = useMemo(() => loadLocalDailyState(localDate), [localDate]);
  const [dateKey, setDateKey] = useState<string>(localDate);
  const [boards, setBoards] = useState<DailyBoard[]>(() => generateDailyBoards(localDate));
  const [progress, setProgress] = useState<Record<number, UserBoardProgress>>(
    () => savedLocal?.progress ?? {}
  );
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [playerRank, setPlayerRank] = useState<number | null>(null);
  const [avgMoves, setAvgMoves] = useState<number | null>(null);
  const [sharedToday, setSharedToday] = useState<boolean>(() => savedLocal?.sharedToday ?? false);

  const [viewMode, setViewMode] = useState<ViewMode>('play');
  const [appReady, setAppReady] = useState<boolean>(false);
  const [playTileStep, setPlayTileStep] = useState<number>(0);
  const [playTriggered, setPlayTriggered] = useState<boolean>(false);
  const readyChimePlayedRef = useRef<boolean>(false);

  // Tutorial state: 1x4 board (3 edges), 2 colors (White=0, Blue=1), left tile locked White
  const [tutGrid, setTutGrid] = useState<number[]>([0, EMPTY_CELL, EMPTY_CELL, EMPTY_CELL]);
  const [tutFlashingPairs, setTutFlashingPairs] = useState<Set<string>>(new Set());
  const [tutFlashingCells, setTutFlashingCells] = useState<Set<number>>(new Set());
  const tutColor = tutGrid[1] === EMPTY_CELL ? 0 : 1;

  const [activeBoardIdx, setActiveBoardIdx] = useState<BoardIndex>(0);
  const [grids, setGrids] = useState<Record<number, number[]>>(() => {
    if (savedLocal?.grids) return savedLocal.grids;
    const initial = generateDailyBoards(localDate);
    return {
      0: initial[0].initialGrid.slice(),
      1: initial[1].initialGrid.slice(),
      2: initial[2].initialGrid.slice(),
    };
  });
  const [movesByBoard, setMovesByBoard] = useState<Record<number, number>>(
    () => savedLocal?.movesByBoard ?? { 0: 0, 1: 0, 2: 0 }
  );
  const [msByBoard, setMsByBoard] = useState<Record<number, number>>(
    () => savedLocal?.msByBoard ?? { 0: 0, 1: 0, 2: 0 }
  );
  const [selectedColor, setSelectedColor] = useState<number>(0);
  const [muted, setMuted] = useState<boolean>(() => sound.isMuted());
  const [hintDismissed, setHintDismissed] = useState<boolean>(false);
  const [flashingPairs, setFlashingPairs] = useState<Set<string>>(new Set());
  const [flashingCells, setFlashingCells] = useState<Set<number>>(new Set());
  const [tappedCell, setTappedCell] = useState<number | null>(null);
  const [hoveredPair, setHoveredPair] = useState<[number, number] | null>(null);
  const [kbIdx, setKbIdx] = useState<number | null>(null);
  const [kbZone, setKbZone] = useState<'tabs' | 'board' | 'palette'>('board');
  const [kbTabIdx, setKbTabIdx] = useState<BoardIndex>(0);
  const [showSheet, setShowSheet] = useState<boolean>(false);
  const [showResetConfirm, setShowResetConfirm] = useState<boolean>(false);
  const [showClearConfirm, setShowClearConfirm] = useState<boolean>(false);
  const [showHelp, setShowHelp] = useState<boolean>(false);
  const [showRanks, setShowRanks] = useState<boolean>(false);
  const [seenTutorialServer, setSeenTutorialServer] = useState<boolean>(false);
  const [tutorialReturn, setTutorialReturn] = useState<'play' | 'game' | null>(null);
  const [shareStatus, setShareStatus] = useState<string>('');

  // Practice mode state (preserved per difficulty 0, 1, 2)
  const [practiceMode, setPracticeMode] = useState<boolean>(false);
  const [practiceDiff, setPracticeDiff] = useState<BoardIndex>(0);
  const [practiceBoards, setPracticeBoards] = useState<Partial<Record<BoardIndex, DailyBoard>>>({});
  const [practiceGrids, setPracticeGrids] = useState<Record<number, number[]>>({});
  const [practiceMovesByDiff, setPracticeMovesByDiff] = useState<Record<number, number>>({});
  const [practiceMsByDiff, setPracticeMsByDiff] = useState<Record<number, number>>({});
  const [practiceSolvedByDiff, setPracticeSolvedByDiff] = useState<Record<number, boolean>>({});

  const flashTimeoutRef = useRef<number | null>(null);
  const autoNextTimeoutRef = useRef<number | null>(null);
  const boardGridRef = useRef<HTMLDivElement | null>(null);
  const sheetActionsRef = useRef<HTMLDivElement | null>(null);
  const viewModeRef = useRef<ViewMode>(viewMode);
  viewModeRef.current = viewMode;
  const viewModeRef = useRef<ViewMode>(viewMode);
  viewModeRef.current = viewMode;

  useEffect(() => {
    let cancelled = false;
    async function loadInit() {
      const fontsPromise =
        typeof document !== 'undefined' && document.fonts
          ? document.fonts.ready.catch(() => undefined)
          : Promise.resolve();
      const timeoutPromise = new Promise<void>((resolve) => {
        window.setTimeout(resolve, 4500);
      });

      const fetchPromise = (async () => {
        try {
          const res = await fetch(`/api/init?date=${encodeURIComponent(localDate)}`);
          if (!res.ok) return;
          const data = (await res.json()) as InitResponse;
          if (cancelled) return;

          setDateKey(data.dateKey);
          setBoards(data.boards);

          const cached = loadLocalDailyState(data.dateKey);
          const mergedProgress: Record<number, UserBoardProgress> = {
            ...(cached?.progress ?? {}),
            ...data.progress,
          };
          setProgress(mergedProgress);
          setLeaderboard(data.leaderboard);
          setPlayerRank(data.playerRank);
          setAvgMoves(data.avgMoves ?? null);
          setSharedToday(data.sharedToday);
          if (data.seenTutorial) {
            setSeenTutorialServer(true);
            markTutorialSeen();
          } else if (hasSeenTutorial()) {
            setSeenTutorialServer(true);
            void fetch('/api/tutorial-seen', { method: 'POST' }).catch(() => undefined);
          }
          if (mergedProgress[0]?.solved) {
            setHintDismissed(true);
          }

          const nextGrids: Record<number, number[]> = {};
          const nextMoves: Record<number, number> = {};
          const nextMs: Record<number, number> = {};
          let firstUnsolved: BoardIndex | null = null;

          for (const idx of [0, 1, 2] as const) {
            const saved = mergedProgress[idx];
            if (saved && saved.solved) {
              nextGrids[idx] = saved.grid.slice();
              nextMoves[idx] = saved.moves;
              nextMs[idx] = saved.elapsedMs;
            } else {
              nextGrids[idx] =
                cached?.grids?.[idx]?.length === data.boards[idx].initialGrid.length
                  ? cached.grids[idx].slice()
                  : data.boards[idx].initialGrid.slice();
              nextMoves[idx] = cached?.movesByBoard?.[idx] ?? 0;
              nextMs[idx] = cached?.msByBoard?.[idx] ?? 0;
              if (firstUnsolved === null) firstUnsolved = idx;
            }
          }

          setGrids(nextGrids);
          setMovesByBoard(nextMoves);
          setMsByBoard(nextMs);
          setActiveBoardIdx(firstUnsolved ?? 0);

          const hasServerProgress = Object.values(mergedProgress).some((p) => p?.solved);
          if (viewModeRef.current === 'tutorial' && (data.seenTutorial || hasServerProgress)) {
            const allSolved = ([0, 1, 2] as const).every((i) => mergedProgress[i]?.solved);
            if (allSolved) {
              setViewMode('play');
              setShowSheet(true);
            } else {
              setViewMode('game');
            }
          }

          const hasServerProgress = Object.values(mergedProgress).some((p) => p?.solved);
          if (viewModeRef.current === 'tutorial' && (data.seenTutorial || hasServerProgress)) {
            const allSolved = ([0, 1, 2] as const).every((i) => mergedProgress[i]?.solved);
            if (allSolved) {
              setViewMode('play');
              setShowSheet(true);
            } else {
              setViewMode('game');
            }
          }
        } catch {
          // Standalone fallback already initialized
        }
      })();

      await Promise.all([fontsPromise, Promise.race([fetchPromise, timeoutPromise])]);
      if (!cancelled) {
        setAppReady(true);
      }
    }
    void loadInit();
    return () => {
      cancelled = true;
      if (autoNextTimeoutRef.current !== null) {
        window.clearTimeout(autoNextTimeoutRef.current);
      }
      sound.dispose();
    };
  }, [localDate]);

  const practiceBoard = practiceBoards[practiceDiff] ?? null;

  const currentBoard: DailyBoard =
    practiceMode && practiceBoard ? practiceBoard : boards[activeBoardIdx];

  const currentGrid = practiceMode
    ? (practiceGrids[practiceDiff] ?? currentBoard.initialGrid)
    : (grids[activeBoardIdx] ?? currentBoard.initialGrid);

  const currentMoves = practiceMode
    ? (practiceMovesByDiff[practiceDiff] ?? 0)
    : (movesByBoard[activeBoardIdx] ?? 0);
  const currentMs = practiceMode
    ? (practiceMsByDiff[practiceDiff] ?? 0)
    : (msByBoard[activeBoardIdx] ?? 0);
  const isCurrentSolved = practiceMode
    ? Boolean(practiceSolvedByDiff[practiceDiff])
    : Boolean(progress[activeBoardIdx]?.solved);

  // Persist daily progress & grids locally so new dev builds don't wipe player progress
  useEffect(() => {
    saveLocalDailyState(dateKey, {
      progress,
      grids,
      movesByBoard,
      msByBoard,
      sharedToday,
    });
  }, [dateKey, grids, movesByBoard, msByBoard, progress, sharedToday]);

  // Stagger the 3 home tiles once on mount and focus window for keyboard play
  useEffect(() => {
    try {
      window.focus();
    } catch {
      // Ignore focus restriction
    }
    const t1 = window.setTimeout(() => setPlayTileStep(1), 90);
    const t2 = window.setTimeout(() => setPlayTileStep(2), 210);
    const t3 = window.setTimeout(() => setPlayTileStep(3), 330);
    const t4 = window.setTimeout(() => setPlayTileStep(4), 450);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
      window.clearTimeout(t4);
    };
  }, []);

  // Play soft ready chime once home screen finishes its entrance
  useEffect(() => {
    if (appReady && playTileStep >= 4 && !readyChimePlayedRef.current) {
      readyChimePlayedRef.current = true;
      sound.playReadyChime();
    }
  }, [appReady, playTileStep]);

  // Silent background timer for submission & leaderboard (pauses when sheet/confirm is open)
  useEffect(() => {
    if (viewMode !== 'game' || showSheet || showResetConfirm || showClearConfirm || showHelp || showRanks || isCurrentSolved) return;
    const id = window.setInterval(() => {
      if (practiceMode) {
        setPracticeMsByDiff((prev) => ({ ...prev, [practiceDiff]: (prev[practiceDiff] ?? 0) + 1000 }));
      } else {
        setMsByBoard((prev) => ({
          ...prev,
          [activeBoardIdx]: (prev[activeBoardIdx] ?? 0) + 1000,
        }));
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [activeBoardIdx, isCurrentSolved, practiceDiff, practiceMode, showClearConfirm, showHelp, showRanks, showResetConfirm, showSheet, viewMode]);

  useEffect(() => {
    if (selectedColor >= currentBoard.colors) {
      setSelectedColor(0);
    }
  }, [currentBoard.colors, selectedColor]);

  useEffect(() => {
    setHoveredPair(null);
    setKbIdx(null);
    setKbZone('board');
  }, [currentBoard.index, practiceMode]);

  const evaluation = useMemo(
    () => evaluateBoard(currentBoard, currentGrid),
    [currentBoard, currentGrid]
  );

  const isBoardFull = useMemo(
    () => !currentGrid.includes(EMPTY_CELL),
    [currentGrid]
  );
  const isNearMiss =
    isBoardFull && !evaluation.solved && evaluation.missingPairs.length === 1;

  useEffect(() => {
    sound.setTension(viewMode === 'game' && isNearMiss);
  }, [isNearMiss, viewMode]);

  useEffect(() => {
    if (!hintDismissed && evaluation.foundPairs.length > 0) {
      setHintDismissed(true);
    }
  }, [evaluation.foundPairs.length, hintDismissed]);

  const requiredPairs = useMemo(
    () => getAllRequiredPairs(currentBoard.colors),
    [currentBoard.colors]
  );

  const foundSet = useMemo(() => new Set(evaluation.foundPairs), [evaluation.foundPairs]);

  const cueTileIndex = -1;

  const handlePlayTileTap = useCallback(() => {
    if (playTriggered) return;
    setPlayTriggered(true);
    sound.startAmbient();
    sound.playSolveChord();
    const solvedAll = ([0, 1, 2] as const).every((i) => progress[i]?.solved);
    const hasAnyProgress = ([0, 1, 2] as const).some(
      (i) => Boolean(progress[i]?.solved) || (movesByBoard[i] ?? 0) > 0 || (msByBoard[i] ?? 0) > 0
    );
    window.setTimeout(() => {
      if (!hasSeenTutorial() && !seenTutorialServer && !hasAnyProgress) {
        setTutorialReturn(null);
        setViewMode('tutorial');
      } else {
        if (hasAnyProgress || hasSeenTutorial()) {
          markTutorialSeen();
          if (!seenTutorialServer) {
            setSeenTutorialServer(true);
            void fetch('/api/tutorial-seen', { method: 'POST' }).catch(() => undefined);
          }
        }
        if (solvedAll) {
          setPlayTriggered(false);
          setShowSheet(true);
        } else {
          setViewMode('game');
        }
      }
    }, 320);
  }, [movesByBoard, msByBoard, playTriggered, progress, seenTutorialServer]);

  // Tutorial evaluation (1x4, 2 colors, 3 edges for 3 pairs)
  const tutEval = useMemo(
    () => evaluateBoard({ rows: 1, cols: 4, colors: 2 }, tutGrid),
    [tutGrid]
  );
  const tutPairs = useMemo(() => getAllRequiredPairs(2), []);
  const tutFoundSet = useMemo(() => new Set(tutEval.foundPairs), [tutEval.foundPairs]);

  const exitTutorial = useCallback(() => {
    markTutorialSeen();
    setSeenTutorialServer(true);
    void fetch('/api/tutorial-seen', { method: 'POST' }).catch(() => undefined);
    if (tutorialReturn) {
      setViewMode(tutorialReturn);
      setShowSheet(true);
      setTutorialReturn(null);
    } else {
      setViewMode('game');
    }
  }, [tutorialReturn]);

  const finishTutorial = useCallback(() => {
    sound.playTap();
    exitTutorial();
  }, [exitTutorial]);

  const handleTutorialTap = useCallback(
    (idx: number) => {
      const expectedIdx =
        tutGrid[1] === EMPTY_CELL
          ? 1
          : tutGrid[2] === EMPTY_CELL
            ? 2
            : tutGrid[3] === EMPTY_CELL
              ? 3
              : -1;
      if (idx !== expectedIdx || tutEval.solved) return;
      sound.startAmbient();
      const next = tutGrid.slice();
      next[idx] = tutColor;
      setTutGrid(next);

      const nextEval = evaluateBoard({ rows: 1, cols: 4, colors: 2 }, next);
      const prevFound = new Set(tutEval.foundPairs);
      const newlyMatched = nextEval.foundPairs.filter((p) => !prevFound.has(p));
      if (newlyMatched.length > 0) {
        const newlyMatchedSet = new Set(newlyMatched);
        const popCells = new Set<number>();
        for (const nIdx of [idx - 1, idx + 1]) {
          if (nIdx >= 0 && nIdx < 4 && next[nIdx] >= 0) {
            if (newlyMatchedSet.has(pairKey(tutColor, next[nIdx]))) {
              popCells.add(idx);
              popCells.add(nIdx);
            }
          }
        }
        setTutFlashingPairs(newlyMatchedSet);
        setTutFlashingCells(popCells);
        window.setTimeout(() => {
          setTutFlashingPairs(new Set());
          setTutFlashingCells(new Set());
        }, 420);
      }

      if (nextEval.solved) {
        sound.playSolveChord();
        window.setTimeout(() => {
          exitTutorial();
        }, 650);
      } else if (nextEval.foundPairs.length > tutEval.foundPairs.length) {
        sound.playPairUnlock(nextEval.foundPairs.length);
      } else {
        sound.playTap();
      }
    },
    [exitTutorial, tutColor, tutEval.foundPairs, tutEval.solved, tutGrid]
  );

  const startPracticeBoard = useCallback((diff: BoardIndex) => {
    const seed = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const nextBoard = generatePracticeBoard(seed, diff);
    setPracticeDiff(diff);
    setPracticeBoards((prev) => ({ ...prev, [diff]: nextBoard }));
    setPracticeGrids((prev) => ({ ...prev, [diff]: nextBoard.initialGrid.slice() }));
    setPracticeMovesByDiff((prev) => ({ ...prev, [diff]: 0 }));
    setPracticeMsByDiff((prev) => ({ ...prev, [diff]: 0 }));
    setPracticeSolvedByDiff((prev) => ({ ...prev, [diff]: false }));
    setPracticeMode(true);
    setViewMode('game');
    setShowSheet(false);
    setHoveredPair(null);
  }, []);

  const switchPracticeDiff = useCallback(
    (diff: BoardIndex) => {
      if (practiceBoards[diff] && !practiceSolvedByDiff[diff]) {
        setPracticeDiff(diff);
        setPracticeMode(true);
        setViewMode('game');
        setShowSheet(false);
        setHoveredPair(null);
        return;
      }
      startPracticeBoard(diff);
    },
    [practiceBoards, practiceSolvedByDiff, startPracticeBoard]
  );

  const handleTileTap = async (idx: number) => {
    if (isCurrentSolved) return;
    if (currentBoard.voids.includes(idx) || currentBoard.anchors.includes(idx)) return;

    sound.startAmbient();

    const prevGrid = currentGrid;
    const prevEval = evaluation;
    const nextGrid = prevGrid.slice();
    const nextColor = prevGrid[idx] === selectedColor ? EMPTY_CELL : selectedColor;
    nextGrid[idx] = nextColor;

    const nextMoves = currentMoves + 1;
    const nextEval = evaluateBoard(currentBoard, nextGrid);
    const prevFoundSet = new Set(prevEval.foundPairs);
    const newlyUnlocked = nextEval.foundPairs.filter((p) => !prevFoundSet.has(p));
    const nextFull = !nextGrid.includes(EMPTY_CELL);
    const nextNearMiss = nextFull && !nextEval.solved && nextEval.missingPairs.length === 1;

    if (practiceMode) {
      setPracticeGrids((prev) => ({ ...prev, [practiceDiff]: nextGrid }));
      setPracticeMovesByDiff((prev) => ({ ...prev, [practiceDiff]: nextMoves }));
    } else {
      setGrids((prev) => ({ ...prev, [activeBoardIdx]: nextGrid }));
      setMovesByBoard((prev) => ({ ...prev, [activeBoardIdx]: nextMoves }));
    }

    if (newlyUnlocked.length > 0) {
      const newlyUnlockedSet = new Set(newlyUnlocked);
      const popCells = new Set<number>();
      if (nextColor >= 0) {
        const row = Math.floor(idx / currentBoard.cols);
        const col = idx % currentBoard.cols;
        const neighbors: number[] = [];
        if (row > 0) neighbors.push(idx - currentBoard.cols);
        if (row + 1 < currentBoard.rows) neighbors.push(idx + currentBoard.cols);
        if (col > 0) neighbors.push(idx - 1);
        if (col + 1 < currentBoard.cols) neighbors.push(idx + 1);
        for (const nIdx of neighbors) {
          if (nextGrid[nIdx] >= 0 && newlyUnlockedSet.has(pairKey(nextColor, nextGrid[nIdx]))) {
            popCells.add(idx);
            popCells.add(nIdx);
          }
        }
      }
      setFlashingPairs(newlyUnlockedSet);
      setFlashingCells(popCells);
      if (flashTimeoutRef.current !== null) {
        window.clearTimeout(flashTimeoutRef.current);
      }
      flashTimeoutRef.current = window.setTimeout(() => {
        setFlashingPairs(new Set());
        setFlashingCells(new Set());
      }, 420);
    } else if (nextColor >= 0) {
      setTappedCell(idx);
      window.setTimeout(() => {
        setTappedCell((prev) => (prev === idx ? null : prev));
      }, 180);
    }

    if (nextEval.solved) {
      sound.setTension(false);
      sound.playSolveChord();
      if (practiceMode) {
        setPracticeSolvedByDiff((prev) => ({ ...prev, [practiceDiff]: true }));
        if (autoNextTimeoutRef.current !== null) window.clearTimeout(autoNextTimeoutRef.current);
        autoNextTimeoutRef.current = window.setTimeout(() => {
          startPracticeBoard(practiceDiff);
        }, 650);
      } else {
        const currentIdx = activeBoardIdx;
        try {
          const res = await fetch('/api/submit', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              dateKey,
              boardIndex: currentIdx,
              grid: nextGrid,
              moves: nextMoves,
              elapsedMs: currentMs,
            }),
          });
          if (res.ok) {
            const data = (await res.json()) as SubmitResponse;
            if (!data.alreadySolved) {
              setSharedToday(false);
              setShareStatus('');
            }
            setProgress(data.progress);
            setLeaderboard(data.leaderboard);
            setPlayerRank(data.playerRank);
            setAvgMoves(data.avgMoves ?? null);
          }
        } catch {
          setProgress((prev) => ({
            ...prev,
            [currentIdx]: {
              solved: true,
              moves: nextMoves,
              elapsedMs: currentMs,
              grid: nextGrid,
            },
          }));
        }

        // Auto-next to the next board or leaderboard
        if (autoNextTimeoutRef.current !== null) window.clearTimeout(autoNextTimeoutRef.current);
        autoNextTimeoutRef.current = window.setTimeout(() => {
          if (currentIdx < 2) {
            setActiveBoardIdx((currentIdx + 1) as BoardIndex);
          } else {
            setShowSheet(true);
          }
        }, 550);
      }
    } else if (nextNearMiss) {
      sound.playNearMissSting();
    } else if (newlyUnlocked.length > 0) {
      sound.playPairUnlock(nextEval.foundPairs.length);
    } else {
      sound.playTap();
    }
  };

  const handleResetBoard = useCallback(() => {
    if (isCurrentSolved) return;
    sound.setTension(false);
    sound.playTap();
    setShowResetConfirm(false);
    if (practiceMode && practiceBoard) {
      setPracticeGrids((prev) => ({
        ...prev,
        [practiceDiff]: practiceBoard.initialGrid.slice(),
      }));
    } else {
      setGrids((prev) => ({
        ...prev,
        [activeBoardIdx]: currentBoard.initialGrid.slice(),
      }));
    }
  }, [activeBoardIdx, currentBoard.initialGrid, isCurrentSolved, practiceBoard, practiceDiff, practiceMode]);

  const handleToggleMute = () => {
    const next = !muted;
    setMuted(next);
    sound.setMuted(next);
    if (!next) {
      sound.playTap();
    }
  };

  const handleShare = async () => {
    sound.playTap();
    setShareStatus('Sharing...');
    try {
      const res = await fetch('/api/share', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dateKey }),
      });
      const data = (await res.json()) as ShareResponse & { error?: string };
      if (!res.ok) {
        setShareStatus(data.error ?? 'Could not share');
        return;
      }
      setSharedToday(true);
      setShareStatus(data.alreadyShared ? 'Shared today' : 'Shared');
    } catch {
      setShareStatus('Could not share');
    }
  };

  const handleDeleteData = useCallback(async () => {
    sound.setTension(false);
    sound.playTap();
    clearLocalDailyState(dateKey);
    setShowClearConfirm(false);
    setProgress({});
    setSharedToday(false);
    setShareStatus('');
    setPlayerRank(null);
    setHintDismissed(false);
    setGrids({
      0: boards[0].initialGrid.slice(),
      1: boards[1].initialGrid.slice(),
      2: boards[2].initialGrid.slice(),
    });
    setMovesByBoard({ 0: 0, 1: 0, 2: 0 });
    setMsByBoard({ 0: 0, 1: 0, 2: 0 });
    setActiveBoardIdx(0);
    setShowSheet(false);

    try {
      await fetch(`/api/me/data?date=${encodeURIComponent(dateKey)}`, {
        method: 'DELETE',
      });
      const initRes = await fetch(`/api/init?date=${encodeURIComponent(dateKey)}`);
      if (initRes.ok) {
        const refreshed = (await initRes.json()) as InitResponse;
        setLeaderboard(refreshed.leaderboard);
        setAvgMoves(refreshed.avgMoves ?? null);
      }
    } catch {
      // Local state already cleared immediately
    }
  }, [boards, dateKey]);

  const goHome = () => {
    sound.setTension(false);
    sound.playTap();
    setShowSheet(false);
    setTutorialReturn(null);
    setPracticeMode(false);
    setPlayTriggered(false);
    setTutGrid([0, EMPTY_CELL, EMPTY_CELL, EMPTY_CELL]);
    setViewMode('play');
  };
  const solvedBoardsCount = ([0, 1, 2] as const).filter((i) => progress[i]?.solved).length;
  const totalDailyMoves = ([0, 1, 2] as const).reduce<number>(
    (sum, i) => sum + (progress[i]?.solved ? progress[i].moves : 0),
    0
  );
  const totalDailyMs = ([0, 1, 2] as const).reduce<number>(
    (sum, i) => sum + (progress[i]?.solved ? progress[i].elapsedMs : 0),
    0
  );
  const totalPar = useMemo(() => boards.reduce((sum, b) => sum + b.par, 0), [boards]);
  const canResume = ([0, 1, 2] as const).some(
    (i) => (movesByBoard[i] ?? 0) > 0 || (msByBoard[i] ?? 0) > 0
  );

  const showHint = !practiceMode && activeBoardIdx === 0 && !hintDismissed && !progress[0]?.solved;
  const dateLabel = useMemo(() => formatDateLabel(dateKey), [dateKey]);
  const seenSeamPairs = new Set<string>();

  // Keyboard support: Arrow / WASD to navigate, Enter / Space to insert, 1-5 for color, R reset, M mute
  useEffect(() => {
    const handleSheetArrowNav = (e: KeyboardEvent): boolean => {
      const k = e.key.toLowerCase();
      const isLeft = e.key === 'ArrowLeft' || k === 'a';
      const isRight = e.key === 'ArrowRight' || k === 'd';
      const isUp = e.key === 'ArrowUp' || k === 'w';
      const isDown = e.key === 'ArrowDown' || k === 's';
      if (!isLeft && !isRight && !isUp && !isDown) return false;
      const container = sheetActionsRef.current;
      if (!container) return false;
      const rows = Array.from(container.querySelectorAll<HTMLElement>('.action-tiles-row'))
        .map((row) =>
          Array.from(row.querySelectorAll<HTMLButtonElement>('.action-tile:not(:disabled)'))
        )
        .filter((btns) => btns.length > 0);
      if (rows.length === 0) return false;

      let rowIdx = -1;
      let colIdx = -1;
      const active = document.activeElement;
      for (let r = 0; r < rows.length; r++) {
        const c = rows[r].indexOf(active as HTMLButtonElement);
        if (c !== -1) {
          rowIdx = r;
          colIdx = c;
          break;
        }
      }

      e.preventDefault();
      sound.playTap();
      if (rowIdx === -1) {
        rows[0][0].focus({ preventScroll: true });
        return true;
      }

      if (isLeft) {
        colIdx = (colIdx - 1 + rows[rowIdx].length) % rows[rowIdx].length;
      } else if (isRight) {
        colIdx = (colIdx + 1) % rows[rowIdx].length;
      } else {
        rowIdx = (rowIdx + (isUp ? -1 : 1) + rows.length) % rows.length;
        colIdx = Math.min(colIdx, rows[rowIdx].length - 1);
      }

      rows[rowIdx][colIdx].focus({ preventScroll: true });
      return true;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const key = e.key.toLowerCase();

      if (viewMode === 'play') {
        if (showClearConfirm) {
          if (e.key === 'Escape' || key === 'n') {
            e.preventDefault();
            sound.playTap();
            setShowClearConfirm(false);
          } else if (e.key === 'Enter' || key === 'y') {
            e.preventDefault();
            e.stopPropagation();
            void handleDeleteData();
          }
          return;
        }
        if (showHelp) {
          if (e.key === 'Escape') {
            e.preventDefault();
            sound.playTap();
            setShowHelp(false);
          }
          return;
        }
        if (showRanks) {
          if (e.key === 'Escape') {
            e.preventDefault();
            sound.playTap();
            setShowRanks(false);
          }
          return;
        }
        if (e.key === 'Escape' && showSheet) {
          e.preventDefault();
          sound.playTap();
          setShowSheet(false);
          return;
        }
        if (showSheet && handleSheetArrowNav(e)) {
          return;
        }
        if (key === 'l' || key === 'p') {
          e.preventDefault();
          sound.playTap();
          setShowSheet((prev) => !prev);
          return;
        }
        if (key === 'm') {
          e.preventDefault();
          handleToggleMute();
          return;
        }
        if (!showSheet && (e.key === 'Enter' || e.key === ' ') && !e.repeat) {
          e.preventDefault();
          e.stopPropagation();
          handlePlayTileTap();
        }
        return;
      }

      if (!appReady) return;

      if (viewMode === 'tutorial') {
        const expectedIdx =
          tutGrid[1] === EMPTY_CELL
            ? 1
            : tutGrid[2] === EMPTY_CELL
              ? 2
              : tutGrid[3] === EMPTY_CELL
                ? 3
                : -1;
        const isLeft = e.key === 'ArrowLeft' || key === 'a';
        const isRight = e.key === 'ArrowRight' || key === 'd';
        if ((isLeft || isRight) && expectedIdx !== -1) {
          e.preventDefault();
          sound.playTap();
          return;
        }
        if ((e.key === 'Enter' || e.key === ' ') && expectedIdx !== -1) {
          e.preventDefault();
          e.stopPropagation();
          handleTutorialTap(expectedIdx);
        }
        return;
      }

      if (viewMode === 'game') {
        if (showClearConfirm) {
          if (e.key === 'Escape' || key === 'n') {
            e.preventDefault();
            sound.playTap();
            setShowClearConfirm(false);
          } else if (e.key === 'Enter' || key === 'y') {
            e.preventDefault();
            e.stopPropagation();
            void handleDeleteData();
          }
          return;
        }

        if (showResetConfirm) {
          if (e.key === 'Escape' || key === 'n') {
            e.preventDefault();
            sound.playTap();
            setShowResetConfirm(false);
          } else if (e.key === 'Enter' || key === 'y') {
            e.preventDefault();
            e.stopPropagation();
            handleResetBoard();
          }
          return;
        }

        if (showHelp) {
          if (e.key === 'Escape') {
            e.preventDefault();
            sound.playTap();
            setShowHelp(false);
          }
          return;
        }

        if (showRanks) {
          if (e.key === 'Escape') {
            e.preventDefault();
            sound.playTap();
            setShowRanks(false);
          }
          return;
        }

        if (e.key === 'Escape' && showSheet) {
          e.preventDefault();
          sound.playTap();
          setShowSheet(false);
          return;
        }
        if (showSheet && handleSheetArrowNav(e)) {
          return;
        }

        if (key === 'l' || key === 'p') {
          e.preventDefault();
          sound.playTap();
          setShowSheet((prev) => !prev);
          return;
        }
        if (showSheet && handleSheetArrowNav(e)) {
          return;
        }
      }

      if (viewMode === 'game' && !showSheet) {
        if (e.key >= '1' && e.key <= '5') {
          const c = Number(e.key) - 1;
          if (c < currentBoard.colors) {
            sound.playSwatchTap(c);
            setSelectedColor(c);
          }
          return;
        }

        if (key === 'm') {
          handleToggleMute();
          return;
        }
        if (key === 'r' && !isCurrentSolved) {
          sound.playTap();
          setShowResetConfirm(true);
          return;
        }

        const isUp = e.key === 'ArrowUp' || key === 'w';
        const isDown = e.key === 'ArrowDown' || key === 's';
        const isLeft = e.key === 'ArrowLeft' || key === 'a';
        const isRight = e.key === 'ArrowRight' || key === 'd';

        if (isUp || isDown || isLeft || isRight) {
          e.preventDefault();

          if (kbZone === 'tabs') {
            if (isDown) {
              setKbZone('board');
              const firstOpen = currentGrid.findIndex(
                (_, i) => !currentBoard.voids.includes(i) && !currentBoard.anchors.includes(i)
              );
              setKbIdx(firstOpen !== -1 ? firstOpen : 0);
              sound.playTap();
              return;
            }
            if (isLeft || isRight) {
              const delta = isLeft ? -1 : 1;
              const nextTab = ((kbTabIdx + delta + 3) % 3) as BoardIndex;
              setKbTabIdx(nextTab);
              if (practiceMode) {
                switchPracticeDiff(nextTab);
              } else {
                setActiveBoardIdx(nextTab);
              }
              sound.playTap();
              return;
            }
            return;
          }

          if (kbZone === 'palette') {
            if (isUp) {
              setKbZone('board');
              if (kbIdx === null) {
                const firstOpen = currentGrid.findIndex(
                  (_, i) => !currentBoard.voids.includes(i) && !currentBoard.anchors.includes(i)
                );
                setKbIdx(firstOpen !== -1 ? firstOpen : 0);
              }
              sound.playTap();
              return;
            }
            if (isLeft || isRight) {
              const delta = isLeft ? -1 : 1;
              const nextColor = (selectedColor + delta + currentBoard.colors) % currentBoard.colors;
              setSelectedColor(nextColor);
              sound.playSwatchTap(nextColor);
              return;
            }
            return;
          }

          const cols = currentBoard.cols;
          const rows = currentBoard.rows;
          const total = rows * cols;
          let cur = kbIdx;
          if (cur === null || cur < 0 || cur >= total) {
            if (isUp) {
              setKbTabIdx(practiceMode ? practiceDiff : activeBoardIdx);
              setKbZone('tabs');
              sound.playTap();
              return;
            }
            if (isDown && rows === 1) {
              setKbZone('palette');
              sound.playSwatchTap(selectedColor);
              return;
            }
            cur = currentGrid.findIndex(
              (_, i) => !currentBoard.voids.includes(i) && !currentBoard.anchors.includes(i)
            );
            if (cur === -1) cur = 0;
            setKbIdx(cur);
            return;
          }

          let r = Math.floor(cur / cols);
          let c = cur % cols;

          if (isUp && r === 0) {
            setKbTabIdx(practiceMode ? practiceDiff : activeBoardIdx);
            setKbZone('tabs');
            sound.playTap();
            return;
          }

          if (isDown && r === rows - 1) {
            setKbZone('palette');
            sound.playSwatchTap(selectedColor);
            return;
          }

          for (let step = 0; step < total; step++) {
            if (isLeft) c = (c - 1 + cols) % cols;
            if (isRight) c = (c + 1) % cols;
            if (isUp) r = (r - 1 + rows) % rows;
            if (isDown) r = (r + 1) % rows;
            const candidate = r * cols + c;
            if (!currentBoard.voids.includes(candidate)) {
              setKbIdx(candidate);
              sound.playTap();
              return;
            }
          }
          return;
        }

        if (
          (e.key === 'Backspace' || e.key === 'Delete') &&
          !isCurrentSolved &&
          kbIdx !== null &&
          !currentBoard.voids.includes(kbIdx) &&
          !currentBoard.anchors.includes(kbIdx) &&
          currentGrid[kbIdx] >= 0
        ) {
          e.preventDefault();
          sound.setTension(false);
          sound.playTap();
          const nextGrid = currentGrid.slice();
          nextGrid[kbIdx] = EMPTY_CELL;
          if (practiceMode) {
            setPracticeGrids((prev) => ({ ...prev, [practiceDiff]: nextGrid }));
            setPracticeMovesByDiff((prev) => ({
              ...prev,
              [practiceDiff]: (prev[practiceDiff] ?? 0) + 1,
            }));
          } else {
            setGrids((prev) => ({ ...prev, [activeBoardIdx]: nextGrid }));
            setMovesByBoard((prev) => ({ ...prev, [activeBoardIdx]: (prev[activeBoardIdx] ?? 0) + 1 }));
          }
          return;
        }

        if ((e.key === 'Enter' || e.key === ' ') && !isCurrentSolved) {
          e.preventDefault();
          e.stopPropagation();
          if (kbZone === 'tabs' || kbZone === 'palette') {
            setKbZone('board');
            if (kbIdx === null || kbIdx < 0 || kbIdx >= currentBoard.rows * currentBoard.cols) {
              const firstOpen = currentGrid.findIndex(
                (_, i) => !currentBoard.voids.includes(i) && !currentBoard.anchors.includes(i)
              );
              setKbIdx(firstOpen !== -1 ? firstOpen : 0);
            }
            sound.playTap();
            return;
          }
          const targetIdx =
            kbIdx !== null &&
            !currentBoard.voids.includes(kbIdx) &&
            !currentBoard.anchors.includes(kbIdx)
              ? kbIdx
              : cueTileIndex !== -1
                ? cueTileIndex
                : currentGrid.findIndex(
                    (v, i) =>
                      v === EMPTY_CELL &&
                      !currentBoard.voids.includes(i) &&
                      !currentBoard.anchors.includes(i)
                  );
          if (targetIdx !== -1) {
            setKbIdx(targetIdx);
            void handleTileTap(targetIdx);
          }
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if ((e.key === ' ' || e.key === 'Enter') && (viewMode !== 'game' || !showSheet)) {
        e.preventDefault();
        e.stopPropagation();
      }
    };

    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('keyup', onKeyUp, true);
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('keyup', onKeyUp, true);
    };
  });

  const leaderboardAndClearModals = (
    <>
      {showSheet && (
        <section className="sheet-overlay" aria-label="Daily summary and leaderboard">
          <div className="sheet-header">
            <div className="brand-group">
              <button
                type="button"
                className="brand-home"
                onClick={goHome}
                data-tip="Home"
                data-tip-pos="bottom"
                data-tip-align="left"
              >
                Pairwise
              </button>
              <span className="brand-day">{dateLabel}</span>
            </div>
            <button
              type="button"
              className="text-trigger"
              aria-label={viewMode === 'game' ? 'Resume' : 'Close'}
              data-tip="Esc"
              data-tip-pos="bottom"
              data-tip-align="right"
              onClick={() => {
                sound.playTap();
                setShowSheet(false);
              }}
            >
              {viewMode === 'game' ? 'Resume' : 'Close'}
            </button>
          </div>

          <div className="sheet-body">
            <div className="my-tiles-row">
              {([0, 1, 2] as const).map((idx) => {
                const p = progress[idx];
                const solved = Boolean(p?.solved);
                const underPar = solved && p.moves <= boards[idx].par;
                const colorMeta = TILE_COLORS[idx + 1];
                return (
                  <div key={idx} className="result-tile-col">
                    <button
                      type="button"
                      className={`result-tile ${solved ? '' : 'open'}`}
                      style={
                        solved
                          ? { backgroundColor: colorMeta.bg, color: colorMeta.fg }
                          : undefined
                      }
                      onClick={() => {
                        sound.playTap();
                        setPracticeMode(false);
                        setActiveBoardIdx(idx);
                        setViewMode('game');
                        setShowSheet(false);
                      }}
                      aria-label={`Board ${idx + 1}`}
                    >
                      {solved ? <ColorMark colorIndex={idx + 1} size={16} /> : idx + 1}
                    </button>
                    {solved && (
                      <span className="result-tile-meta num">
                        {p.moves}m{underPar ? ' ★' : ''}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>

            {solvedBoardsCount === 3 && avgMoves !== null && (
              <div className="avg-line num">
                {totalDailyMoves} moves ({formatDurationLabel(totalDailyMs)}) · avg {avgMoves}
              </div>
            )}

            <div className="action-tiles-stack" ref={sheetActionsRef}>
              <div className="action-tiles-row">
                {viewMode === 'game' ? (
                  <div className="action-tile-col">
                    <button
                      type="button"
                      className="action-tile home-tile"
                      onClick={() => {
                        sound.playTap();
                        setShowSheet(false);
                        setPracticeMode(false);
                        setPlayTriggered(false);
                        setViewMode('play');
                      }}
                      aria-label="Home"
                      data-tip="Title screen"
                    >
                      <HomeIcon />
                    </button>
                    <span className="action-tile-label">Home</span>
                  </div>
                ) : (
                  solvedBoardsCount < 3 && (
                    <div className="action-tile-col">
                      <button
                        type="button"
                        className="action-tile home-tile"
                        onClick={() => {
                          sound.playTap();
                          setShowSheet(false);
                          setPracticeMode(false);
                          setViewMode('game');
                        }}
                        aria-label="Resume"
                        data-tip="Back to puzzle"
                      >
                        <PlayIcon />
                      </button>
                      <span className="action-tile-label">Resume</span>
                    </div>
                  )
                )}

                <div className="action-tile-col">
                  <button
                    type="button"
                    className="action-tile practice-tile"
                    onClick={() => {
                      sound.playTap();
                      switchPracticeDiff(practiceDiff);
                    }}
                    aria-label="Practice"
                    data-tip="Endless random boards"
                  >
                    <InfinityIcon />
                  </button>
                  <span className="action-tile-label">Practice</span>
                </div>

                {solvedBoardsCount > 0 && (
                  <div className="action-tile-col">
                    <button
                      type="button"
                      className="action-tile share-tile"
                      onClick={() => void handleShare()}
                      disabled={sharedToday}
                      aria-label={sharedToday ? 'Shared' : 'Share'}
                      data-tip={sharedToday ? undefined : 'Post to comments'}
                    >
                      <ShareIcon />
                    </button>
                    <span className="action-tile-label">
                      {sharedToday ? 'Shared' : 'Share'}
                    </span>
                  </div>
                )}
              </div>

              <div className="action-tiles-row">
                <div className="action-tile-col">
                  <button
                    type="button"
                    className="action-tile ranks-tile"
                    onClick={() => {
                      sound.playTap();
                      setShowRanks(true);
                    }}
                    aria-label="Ranks"
                    data-tip="Leaderboard"
                  >
                    <RankIcon />
                  </button>
                  <span className="action-tile-label">Ranks</span>
                </div>

                <div className="action-tile-col">
                  <button
                    type="button"
                    className="action-tile help-tile"
                    onClick={() => {
                      sound.playTap();
                      setShowHelp(true);
                    }}
                    aria-label="Help"
                    data-tip="How to play"
                  >
                    <HelpIcon />
                  </button>
                  <span className="action-tile-label">Help</span>
                </div>
              </div>
            </div>

            {shareStatus && <div className="share-note">{shareStatus}</div>}
          </div>

          <div className="sheet-footer">
            <button
              type="button"
              className="text-trigger"
              onClick={() => {
                sound.playTap();
                setShowClearConfirm(true);
              }}
            >
              Clear data
            </button>
            <button
              type="button"
              className="text-trigger"
              onClick={handleToggleMute}
            >
              {muted ? 'Unmute' : 'Mute'}
            </button>
          </div>
        </section>
      )}

      {showRanks && (
        <div
          className="confirm-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="Ranks"
          onClick={() => setShowRanks(false)}
        >
          <div className="confirm-title">Ranks</div>
          <div className="lb-list" onClick={(e) => e.stopPropagation()}>
            {leaderboard.length === 0 ? (
              <div className="lb-empty">No scores yet</div>
            ) : (
              leaderboard.map((entry) => (
                <div key={entry.userId} className="lb-row">
                  <span className="lb-left">
                    <span className="num">#{entry.rank}</span>
                    <span>u/{entry.username}</span>
                  </span>
                  <span className="lb-left num">
                    <span className="lb-dots" aria-hidden="true">
                      {[0, 1, 2].map((b) => (
                        <span
                          key={b}
                          className="lb-mini-tile"
                          style={{
                            backgroundColor:
                              b < entry.boardsSolved ? TILE_COLORS[b + 1].bg : '#222230',
                          }}
                        />
                      ))}
                    </span>
                    <span>
                      {entry.totalMoves} moves · {formatDurationLabel(entry.totalMs)}
                      {entry.boardsSolved === 3 && entry.totalMoves <= totalPar ? ' ★' : ''}
                    </span>
                  </span>
                </div>
              ))
            )}
            {playerRank !== null && (
              <div className="lb-row me">
                <span>You · #{playerRank}</span>
                <span className="num">
                  {totalDailyMoves} moves · {formatDurationLabel(totalDailyMs)}
                </span>
              </div>
            )}
          </div>
          <div className="action-tiles-row" onClick={(e) => e.stopPropagation()}>
            <div className="action-tile-col">
              <button
                type="button"
                className="action-tile confirm-no-tile"
                onClick={() => {
                  sound.playTap();
                  setShowRanks(false);
                }}
                aria-label="Back"
              >
                <CloseIcon />
              </button>
              <span className="action-tile-label">Back</span>
            </div>
          </div>
        </div>
      )}

      {showHelp && (
        <div
          className="confirm-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="How to play"
          onClick={() => setShowHelp(false)}
        >
          <div className="confirm-title">How to play</div>
          <div className="help-rules-list" onClick={(e) => e.stopPropagation()}>
            <div className="play-caption-desktop">Click a square to paint. Right-click to clear.</div>
            <div className="play-caption-mobile">Tap a square to paint. Tap again to clear.</div>
            <div>Every color must touch every other color up, down, left, or right.</div>
            <div>Padlock = locked. Cross = wall.</div>
          </div>
          <div className="action-tiles-row" onClick={(e) => e.stopPropagation()}>
            <div className="action-tile-col">
              <button
                type="button"
                className="action-tile share-tile"
                onClick={() => {
                  sound.playTap();
                  setTutorialReturn(viewMode === 'play' ? 'play' : 'game');
                  setShowHelp(false);
                  setShowSheet(false);
                  setTutGrid([0, EMPTY_CELL, EMPTY_CELL, EMPTY_CELL]);
                  setViewMode('tutorial');
                }}
                aria-label="Replay tutorial"
              >
                <PlayIcon />
              </button>
              <span className="action-tile-label">Tutorial</span>
            </div>
            <div className="action-tile-col">
              <button
                type="button"
                className="action-tile confirm-no-tile"
                onClick={() => {
                  sound.playTap();
                  setShowHelp(false);
                }}
                aria-label="Back"
              >
                <CloseIcon />
              </button>
              <span className="action-tile-label">Back</span>
            </div>
          </div>
        </div>
      )}

      {showClearConfirm && (
        <div
          className="confirm-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="Clear data confirmation"
        >
          <div className="confirm-title">Clear data?</div>
          <div className="action-tiles-row">
            <div className="action-tile-col">
              <button
                type="button"
                className="action-tile confirm-yes-tile"
                onClick={() => void handleDeleteData()}
                aria-label="Yes, clear data"
              >
                <CheckIcon />
              </button>
              <span className="action-tile-label">Yes</span>
            </div>
            <div className="action-tile-col">
              <button
                type="button"
                className="action-tile confirm-no-tile"
                onClick={() => {
                  sound.playTap();
                  setShowClearConfirm(false);
                }}
                aria-label="No, keep data"
              >
                <CloseIcon />
              </button>
              <span className="action-tile-label">No</span>
            </div>
          </div>
        </div>
      )}
    </>
  );

  if (viewMode === 'play') {
    const promptReady = appReady && playTileStep >= 4;
    return (
      <div className="app-shell">
        <main className="play-screen">
          <div className={`play-header ${promptReady ? 'visible' : ''}`}>
            <span className="play-title">Pairwise</span>
            <span className="play-day">{dateLabel}</span>
          </div>

          <div className="play-strip-wrap">
            <div className="play-strip">
              <div
                className={`play-tile tile-locked ${playTileStep >= 1 ? 'loaded' : ''}`}
                style={{ backgroundColor: TILE_COLORS[0].bg, color: TILE_COLORS[0].fg }}
                aria-hidden="true"
              >
                <ColorMark colorIndex={0} size={14} />
              </div>
              <button
                type="button"
                className={`play-tile ${playTileStep >= 2 ? 'loaded' : ''} ${
                  playTriggered ? 'tile-filled' : `play-tile-trigger ${promptReady ? 'ready' : ''}`
                }`}
                style={
                  playTriggered
                    ? { backgroundColor: TILE_COLORS[2].bg, color: TILE_COLORS[2].fg }
                    : undefined
                }
                onClick={handlePlayTileTap}
                disabled={!promptReady}
                aria-label="Play"
              >
                {playTriggered ? <ColorMark colorIndex={2} size={14} /> : <PlayIcon />}
              </button>
              <div
                className={`play-tile tile-locked ${playTileStep >= 3 ? 'loaded' : ''}`}
                style={{ backgroundColor: TILE_COLORS[1].bg, color: TILE_COLORS[1].fg }}
                aria-hidden="true"
              >
                <ColorMark colorIndex={1} size={14} />
              </div>
            </div>
            <span className={`play-caption ${promptReady ? 'visible' : ''}`}>
              <span className="play-caption-desktop">
                {canResume ? 'Hit Enter to resume' : 'Hit Enter to play'}
              </span>
              <span className="play-caption-mobile">
                {canResume ? 'Tap to resume' : 'Tap to play'}
              </span>
            </span>
          </div>

          <div className={`play-actions ${promptReady ? 'visible' : ''}`}>
            <button
              type="button"
              className="icon-trigger"
              aria-label="Menu"
              onClick={() => {
                sound.playTap();
                setShowSheet(true);
              }}
              data-tip="Menu (P)"
              data-tip-pos="bottom"
            >
              <MenuIcon />
            </button>
            <button
              type="button"
              className="icon-trigger"
              onClick={handleToggleMute}
              aria-label={muted ? 'Unmute sound' : 'Mute sound'}
              data-tip={muted ? 'Unmute (M)' : 'Mute (M)'}
              data-tip-pos="bottom"
            >
              <AudioIcon muted={muted} />
            </button>
          </div>
        </main>
        {leaderboardAndClearModals}
      </div>
    );
  }

  if (viewMode === 'tutorial') {
    const tutCueIdx =
      tutGrid[1] === EMPTY_CELL
        ? 1
        : tutGrid[2] === EMPTY_CELL
          ? 2
          : tutGrid[3] === EMPTY_CELL
            ? 3
            : -1;
    const tutDesktopText = tutEval.solved
      ? 'All pairs matched!'
      : tutGrid[1] === EMPTY_CELL
        ? 'Press Enter on the glowing tile for White + White.'
        : tutGrid[2] === EMPTY_CELL
          ? 'White + White matched below. Press Enter for Blue.'
          : 'White + Blue matched. One more Blue.';
    const tutMobileText = tutEval.solved
      ? 'All pairs matched!'
      : tutGrid[1] === EMPTY_CELL
        ? 'Tap the glowing tile for White + White.'
        : tutGrid[2] === EMPTY_CELL
          ? 'White + White matched below. Tap next for Blue.'
          : 'White + Blue matched. One more Blue.';
    return (
      <div className="app-shell">
        <div className="tutorial-screen">
          <header className="tutorial-top">
            <div className="brand-group">
              <button
                type="button"
                className="brand-home"
                onClick={goHome}
                data-tip="Home"
                data-tip-pos="bottom"
                data-tip-align="left"
              >
                Pairwise
              </button>
              <span className="brand-day">{dateLabel}</span>
            </div>
            <button
              type="button"
              className="text-trigger"
              onClick={finishTutorial}
              data-tip="Skip tutorial"
              data-tip-pos="bottom"
              data-tip-align="right"
            >
              Skip
            </button>
          </header>

          <main className="hero-stage compact-board-0">
            <div className="speech-bubble">
              <span className="play-caption-desktop">{tutDesktopText}</span>
              <span className="play-caption-mobile">{tutMobileText}</span>
            </div>

            <div
              className="board-grid board-tut"
              style={{
                gridTemplateColumns: 'repeat(4, var(--tile-size))',
                gridTemplateRows: 'repeat(1, var(--tile-size))',
              }}
            >
              {tutGrid.map((cell, idx) => {
                const isAnchor = idx === 0;
                const isFilled = cell >= 0;
                const meta = isFilled ? TILE_COLORS[cell] : null;
                const rightColor = idx + 1 < 4 ? tutGrid[idx + 1] : VOID_CELL;
                const hasRightSeam = isFilled && rightColor >= 0;
                const rightFlash =
                  hasRightSeam && tutFlashingPairs.has(pairKey(cell, rightColor));

                return (
                  <button
                    key={idx}
                    type="button"
                    className={`tile ${isFilled ? 'tile-filled' : 'tile-empty'} ${
                      isAnchor ? 'tile-locked' : ''
                    } ${idx === tutCueIdx ? 'tile-cue' : ''} ${
                      tutFlashingCells.has(idx) ? 'tile-pair-pop' : ''
                    }`}
                    style={meta ? { backgroundColor: meta.bg, color: meta.fg } : undefined}
                    onClick={() => handleTutorialTap(idx)}
                    disabled={idx !== tutCueIdx || tutEval.solved}
                    aria-label={meta ? meta.label : 'Empty tutorial tile'}
                  >
                    {meta && <ColorMark colorIndex={cell} size={12} />}
                    {isAnchor && <LockIcon />}
                    {hasRightSeam && (
                      <span
                        className={`seam-right ${rightFlash ? 'seam-flash' : ''}`}
                        aria-hidden="true"
                      />
                    )}
                  </button>
                );
              })}
            </div>

            <div className="domino-section">
              <div className="domino-grid cols-3">
                {tutPairs.map((pair) => {
                  const [a, b] = pair.split('-').map(Number);
                  const isFound = tutFoundSet.has(pair);
                  const isPop = tutFlashingPairs.has(pair);
                  return (
                    <div
                      key={pair}
                      className={`domino ${isFound ? 'found' : ''} ${
                        isPop ? 'pop tut-check' : ''
                      }`}
                    >
                      {isPop ? (
                        <CheckIcon />
                      ) : (
                        <>
                          <span
                            className="domino-half"
                            style={{ backgroundColor: TILE_COLORS[a]?.bg }}
                          />
                          <span className="domino-seam" />
                          <span
                            className="domino-half"
                            style={{ backgroundColor: TILE_COLORS[b]?.bg }}
                          />
                        </>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="progress-meta">
                <span className="pair-count num">{tutEval.foundPairs.length}/3</span>
              </div>
            </div>
          </main>

          <footer className="palette-dock" role="radiogroup" aria-label="Tutorial colors">
            {[0, 1].map((colorIdx) => {
              const meta = TILE_COLORS[colorIdx];
              const isSelected = tutColor === colorIdx;
              return (
                <div
                  key={colorIdx}
                  className={`swatch-wrap ${isSelected ? 'selected' : ''}`}
                >
                  <button
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    aria-label={meta.label}
                    className="swatch"
                    style={{ backgroundColor: meta.bg, color: meta.fg }}
                    disabled={!isSelected}
                    onClick={() => {
                      sound.playSwatchTap(colorIdx);
                    }}
                  >
                    <ColorMark colorIndex={colorIdx} size={14} />
                  </button>
                </div>
              );
            })}
          </footer>
        </div>
      </div>
    );
  }

  return (
    <div className="app-shell">
      <header className="top-bar">
        <div className="brand-group">
          <button
            type="button"
            className="brand-home"
            onClick={goHome}
            data-tip="Home"
            data-tip-pos="bottom"
            data-tip-align="left"
          >
            Pairwise
          </button>
          {practiceMode ? (
            <button
              type="button"
              className="text-trigger"
              onClick={() => {
                sound.playTap();
                setPracticeMode(false);
              }}
              data-tip="Back to daily"
              data-tip-pos="bottom"
              data-tip-align="left"
            >
              Daily
            </button>
          ) : (
            <span className="brand-day">{dateLabel}</span>
          )}
        </div>

        <nav className="board-tabs" aria-label={practiceMode ? 'Practice difficulties' : 'Daily boards'}>
          {!practiceMode
            ? ([0, 1, 2] as const).map((idx) => {
                const entry = progress[idx];
                const solved = Boolean(entry?.solved);
                const underPar = solved && entry.moves <= boards[idx].par;
                const tileMeta = TILE_COLORS[idx + 1];
                return (
                  <button
                    key={idx}
                    type="button"
                    aria-current={activeBoardIdx === idx ? 'page' : undefined}
                    className={`board-tab-tile ${activeBoardIdx === idx ? 'active' : ''} ${
                      solved ? 'solved' : ''
                    } ${kbZone === 'tabs' && kbTabIdx === idx ? 'tile-kb' : ''}`}
                    style={
                      solved
                        ? { backgroundColor: tileMeta.bg, color: tileMeta.fg }
                        : undefined
                    }
                    onPointerDown={() => {
                      setKbIdx(null);
                      setKbZone('board');
                    }}
                    onClick={() => {
                      sound.playTap();
                      setActiveBoardIdx(idx);
                    }}
                    aria-label={`Board ${idx + 1}`}
                    data-tip={
                      solved
                        ? `Board ${idx + 1} · ${entry.moves}m`
                        : `Board ${idx + 1} · ${boards[idx].colors} colors`
                    }
                    data-tip-pos="bottom"
                  >
                    {solved ? <ColorMark colorIndex={idx + 1} size={11} /> : <span>{idx + 1}</span>}
                    {underPar && (
                      <span className="tab-star" aria-label="Par">★</span>
                    )}
                  </button>
                );
              })
            : ([0, 1, 2] as const).map((diff) => (
                <button
                  key={diff}
                  type="button"
                  className={`board-tab-tile ${practiceDiff === diff ? 'active' : ''} ${
                    kbZone === 'tabs' && kbTabIdx === diff ? 'tile-kb' : ''
                  }`}
                  onPointerDown={() => {
                    setKbIdx(null);
                    setKbZone('board');
                  }}
                  onClick={() => {
                    sound.playTap();
                    switchPracticeDiff(diff);
                  }}
                  data-tip={`${diff + 3} colors`}
                  data-tip-pos="bottom"
                >
                  <span>{diff + 3}</span>
                </button>
              ))}
        </nav>

        <div className="icon-actions">
          <button
            type="button"
            className="icon-trigger"
            aria-label="Pause"
            onClick={() => {
              sound.playTap();
              setShowSheet(true);
            }}
            data-tip="Pause (P)"
            data-tip-pos="bottom"
          >
            <PauseIcon />
          </button>
          <button
            type="button"
            className="icon-trigger"
            aria-label="Reset board"
            onClick={() => {
              if (isCurrentSolved) return;
              sound.playTap();
              setShowResetConfirm(true);
            }}
            disabled={isCurrentSolved}
            data-tip="Reset (R)"
            data-tip-pos="bottom"
          >
            <ResetIcon />
          </button>
          <button
            type="button"
            className="icon-trigger"
            aria-label={muted ? 'Unmute audio' : 'Mute audio'}
            onClick={handleToggleMute}
            data-tip={muted ? 'Unmute (M)' : 'Mute (M)'}
            data-tip-pos="bottom"
            data-tip-align="right"
          >
            <AudioIcon muted={muted} />
          </button>
        </div>
      </header>

      <div className="center-timer num" aria-label="Elapsed time">
        {formatTimer(currentMs)}
      </div>

      <main className={`hero-stage ${currentBoard.index === 0 ? 'compact-board-0' : ''}`}>
        <div className={`speech-bubble ${showHint ? '' : 'faded'}`}>
          Place colors side by side to match every pair below.
        </div>

        <div
          key={
            practiceMode
              ? `p-${practiceBoard?.index ?? 0}-${practiceBoard?.initialGrid.join(',') ?? ''}`
              : `d-${activeBoardIdx}`
          }
          className="board-stage-anim"
        >
        <div
          ref={boardGridRef}
          className={`board-grid board-${currentBoard.index}`}
          style={{
            gridTemplateColumns: `repeat(${currentBoard.cols}, var(--tile-size))`,
            gridTemplateRows: `repeat(${currentBoard.rows}, var(--tile-size))`,
          }}
        >
          {currentGrid.map((cell, idx) => {
            const isVoid = cell === VOID_CELL;
            const isAnchor = currentBoard.anchors.includes(idx);
            const isCue = idx === cueTileIndex;
            const isFilled = cell >= 0;
            const meta = isFilled ? TILE_COLORS[cell] : null;
            const isMatch =
              hoveredPair !== null &&
              isFilled &&
              (cell === hoveredPair[0] || cell === hoveredPair[1]);
            const isDimmed = hoveredPair !== null && !isMatch;

            if (isVoid) {
              return (
                <div
                  key={idx}
                  className="tile tile-void"
                  data-tip="Wall"
                  aria-hidden="true"
                >
                  <VoidMark />
                </div>
              );
            }

            const row = Math.floor(idx / currentBoard.cols);
            const col = idx % currentBoard.cols;
            const rightColor = col + 1 < currentBoard.cols ? currentGrid[idx + 1] : VOID_CELL;
            const bottomColor =
              row + 1 < currentBoard.rows ? currentGrid[idx + currentBoard.cols] : VOID_CELL;
            const hasRightSeam = isFilled && rightColor >= 0;
            const hasBottomSeam = isFilled && bottomColor >= 0;

            let rightDup = false;
            let rightFlash = false;
            if (hasRightSeam) {
              const pk = pairKey(cell, rightColor);
              rightDup = seenSeamPairs.has(pk);
              seenSeamPairs.add(pk);
              rightFlash = !rightDup && flashingPairs.has(pk);
            }

            let bottomDup = false;
            let bottomFlash = false;
            if (hasBottomSeam) {
              const pk = pairKey(cell, bottomColor);
              bottomDup = seenSeamPairs.has(pk);
              seenSeamPairs.add(pk);
              bottomFlash = !bottomDup && flashingPairs.has(pk);
            }

            return (
              <button
                key={idx}
                type="button"
                className={`tile ${isFilled ? 'tile-filled' : 'tile-empty'} ${
                  isAnchor ? 'tile-locked' : ''
                } ${isCue ? 'tile-cue' : ''} ${isMatch ? 'tile-highlight' : ''} ${
                  isDimmed ? 'tile-dimmed' : ''
                } ${flashingCells.has(idx) ? 'tile-pair-pop' : tappedCell === idx ? 'tile-tap-pop' : ''} ${
                  kbZone === 'board' && kbIdx === idx ? 'tile-kb' : ''
                }`}
                style={meta ? { backgroundColor: meta.bg, color: meta.fg } : undefined}
                onPointerDown={() => {
                  setKbIdx(null);
                  setKbZone('board');
                }}
                onClick={() => void handleTileTap(idx)}
                disabled={isAnchor || isCurrentSolved}
                aria-label={
                  meta ? `${meta.label}${isAnchor ? ' locked' : ''}` : 'Empty tile'
                }
                data-tip={isAnchor ? 'Locked' : undefined}
              >
                {meta && <ColorMark colorIndex={cell} size={12} />}
                {isAnchor && <LockIcon />}
                {hasRightSeam && (
                  <span
                    className={`seam-right ${rightDup ? 'seam-dup' : ''} ${
                      rightFlash ? 'seam-flash' : ''
                    }`}
                    aria-hidden="true"
                  />
                )}
                {hasBottomSeam && (
                  <span
                    className={`seam-bottom ${bottomDup ? 'seam-dup' : ''} ${
                      bottomFlash ? 'seam-flash' : ''
                    }`}
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </div>

        <div className="domino-section">
          <div
            className={`domino-grid ${currentBoard.colors === 3 ? 'cols-3' : ''}`}
            aria-label="Pair matrix"
          >
            {requiredPairs.map((pair) => {
              const [aStr, bStr] = pair.split('-');
              const a = Number(aStr);
              const b = Number(bStr);
              const isFound = foundSet.has(pair);
              const isPopping = flashingPairs.has(pair);

              return (
                <div
                  key={pair}
                  className={`domino ${isFound ? 'found' : ''} ${
                    isPopping ? 'pop tut-check' : ''
                  }`}
                  data-tip={
                    !isFound
                      ? `${TILE_COLORS[a]?.label} + ${TILE_COLORS[b]?.label}`
                      : undefined
                  }
                  onMouseEnter={() => {
                    if (!isFound) setHoveredPair([a, b]);
                  }}
                  onMouseLeave={() => setHoveredPair(null)}
                  onPointerDown={() => {
                    if (!isFound) setHoveredPair([a, b]);
                  }}
                  onPointerUp={() => setHoveredPair(null)}
                  onPointerCancel={() => setHoveredPair(null)}
                >
                  {isPopping ? (
                    <CheckIcon />
                  ) : (
                    <>
                      <span
                        className="domino-half"
                        style={{ backgroundColor: TILE_COLORS[a]?.bg }}
                      />
                      <span className="domino-seam" />
                      <span
                        className="domino-half"
                        style={{ backgroundColor: TILE_COLORS[b]?.bg }}
                      />
                    </>
                  )}
                </div>
              );
            })}
          </div>

          <div className="progress-meta">
            <span className="pair-count num">
              {evaluation.foundPairs.length}/{evaluation.totalPairs}
              {isNearMiss ? ' · one short' : ''}
            </span>
          </div>
        </div>
        </div>
      </main>

      <footer className="palette-dock" role="radiogroup" aria-label="Color selector">
        {Array.from({ length: currentBoard.colors }, (_, colorIdx) => {
          const meta = TILE_COLORS[colorIdx];
          const isSelected = selectedColor === colorIdx;
          return (
            <div
              key={colorIdx}
              className={`swatch-wrap ${isSelected ? 'selected' : ''} ${
                kbZone === 'palette' && isSelected ? 'kb-active' : ''
              }`}
            >
              <button
                type="button"
                role="radio"
                aria-checked={isSelected}
                aria-label={meta.label}
                className="swatch"
                style={{ backgroundColor: meta.bg, color: meta.fg }}
                data-tip={`${meta.label} (${colorIdx + 1})`}
                onClick={() => {
                  sound.playSwatchTap(colorIdx);
                  setSelectedColor(colorIdx);
                }}
              >
                <ColorMark colorIndex={colorIdx} size={14} />
              </button>
            </div>
          );
        })}
      </footer>

      {leaderboardAndClearModals}

      {showResetConfirm && (
        <div
          className="confirm-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="Reset board confirmation"
        >
          <div className="confirm-title">Reset board?</div>
          <div className="action-tiles-row">
            <div className="action-tile-col">
              <button
                type="button"
                className="action-tile confirm-yes-tile"
                onClick={handleResetBoard}
                aria-label="Yes, reset board"
              >
                <CheckIcon />
              </button>
              <span className="action-tile-label">Yes</span>
            </div>
            <div className="action-tile-col">
              <button
                type="button"
                className="action-tile confirm-no-tile"
                onClick={() => {
                  sound.playTap();
                  setShowResetConfirm(false);
                }}
                aria-label="No, keep board"
              >
                <CloseIcon />
              </button>
              <span className="action-tile-label">No</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
