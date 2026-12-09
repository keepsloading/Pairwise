export const EMPTY_CELL = -2;
export const VOID_CELL = -1;

export type BoardIndex = 0 | 1 | 2;

export interface BoardSpec {
  index: BoardIndex;
  name: string;
  rows: number;
  cols: number;
  colors: number;
  anchorCount: number;
  voidCount: number;
}

export interface DailyBoard {
  index: BoardIndex;
  name: string;
  rows: number;
  cols: number;
  colors: number;
  /** Initial grid with anchors (>= 0), voids (-1), and empty (-2) cells. */
  initialGrid: number[];
  /** Indices in the grid that are locked daily anchor tiles. */
  anchors: number[];
  /** Indices in the grid that are void (-1) cells. */
  voids: number[];
  totalPairs: number;
  /** Target move count equal to unlocked empty tiles. */
  par: number;
}

export interface BoardEvaluation {
  foundPairs: string[];
  totalPairs: number;
  solved: boolean;
  missingPairs: string[];
}

export interface ValidationResult {
  valid: boolean;
  reason?: string;
  evaluation: BoardEvaluation;
}

export interface UserBoardProgress {
  solved: boolean;
  moves: number;
  elapsedMs: number;
  grid: number[];
}

export interface LeaderboardEntry {
  userId: string;
  username: string;
  score: number;
  boardsSolved: number;
  totalMoves: number;
  totalMs: number;
  rank: number;
}

export interface InitResponse {
  dateKey: string;
  dayNumber: number;
  username: string;
  boards: DailyBoard[];
  progress: Record<number, UserBoardProgress>;
  leaderboard: LeaderboardEntry[];
  playerRank: number | null;
  totalCompletions: number;
  avgMoves: number | null;
  sharedToday: boolean;
  seenTutorial?: boolean;
}

export interface SubmitRequest {
  boardIndex: BoardIndex;
  grid: number[];
  moves: number;
  elapsedMs: number;
}

export interface SubmitResponse {
  ok: boolean;
  boardIndex: BoardIndex;
  alreadySolved: boolean;
  progress: Record<number, UserBoardProgress>;
  leaderboard: LeaderboardEntry[];
  playerRank: number | null;
  totalCompletions: number;
  avgMoves: number | null;
}

export interface ShareResponse {
  ok: boolean;
  alreadyShared: boolean;
  commentText: string;
}
