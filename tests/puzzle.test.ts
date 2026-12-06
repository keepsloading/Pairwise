import { describe, expect, it } from 'vitest';
import {
  evaluateBoard,
  generateDailyBoards,
  getDayNumber,
  mulberry32,
  fnv1a32,
  validateSubmission,
} from '../src/shared/puzzle.ts';
import { DailyBoard, EMPTY_CELL, VOID_CELL } from '../src/shared/types.ts';

/**
 * Verifies a board with given locked anchors and voids is solvable by finding
 * a complete coloring that satisfies all required orthogonal pairs.
 */
function findSolutionForBoard(board: DailyBoard, seedStr: string): number[] | null {
  const totalCells = board.rows * board.cols;
  const anchorSet = new Set(board.anchors);
  const voidSet = new Set(board.voids);
  const freeIndices: number[] = [];
  for (let i = 0; i < totalCells; i++) {
    if (!anchorSet.has(i) && !voidSet.has(i)) {
      freeIndices.push(i);
    }
  }

  const rand = mulberry32(fnv1a32(`solve:${seedStr}:${board.index}`));
  const grid = board.initialGrid.slice();

  for (let restart = 0; restart < 300; restart++) {
    for (const idx of freeIndices) {
      grid[idx] = Math.floor(rand() * board.colors);
    }
    let evalRes = evaluateBoard(board, grid);
    if (evalRes.solved) return grid.slice();

    for (let step = 0; step < 220; step++) {
      const idx = freeIndices[Math.floor(rand() * freeIndices.length)];
      const prev = grid[idx];
      let bestColor = prev;
      let bestCount = evalRes.foundPairs.length;

      for (let c = 0; c < board.colors; c++) {
        if (c === prev) continue;
        grid[idx] = c;
        const candidate = evaluateBoard(board, grid);
        if (candidate.foundPairs.length > bestCount) {
          bestCount = candidate.foundPairs.length;
          bestColor = c;
        }
      }

      if (bestCount > evalRes.foundPairs.length) {
        grid[idx] = bestColor;
        evalRes = evaluateBoard(board, grid);
        if (evalRes.solved) return grid.slice();
      } else if (rand() < 0.25) {
        grid[idx] = Math.floor(rand() * board.colors);
        evalRes = evaluateBoard(board, grid);
        if (evalRes.solved) return grid.slice();
      } else {
        grid[idx] = prev;
      }
    }
  }

  return null;
}

describe('Pairwise deterministic puzzle engine', () => {
  it('generates deterministic daily boards for the same UTC date', () => {
    const a = generateDailyBoards('2026-12-06');
    const b = generateDailyBoards('2026-12-06');
    expect(a).toEqual(b);
    expect(getDayNumber('2026-12-06')).toBe(1);
    expect(getDayNumber('2026-12-07')).toBe(2);
  });

  it('generates 100% solvable boards across 365 consecutive UTC dates starting 2026-12-06', () => {
    const start = new Date(Date.UTC(2026, 11, 6));
    for (let d = 0; d < 365; d++) {
      const cur = new Date(start.getTime() + d * 86_400_000);
      const dateKey = cur.toISOString().slice(0, 10);
      const boards = generateDailyBoards(dateKey);

      expect(boards).toHaveLength(3);
      expect(boards[0].rows).toBe(1);
      expect(boards[0].cols).toBe(7);
      expect(boards[0].anchors).toHaveLength(1);
      expect(boards[0].totalPairs).toBe(6);
      expect(boards[0].par).toBe(6);

      expect(boards[1].rows).toBe(3);
      expect(boards[1].cols).toBe(3);
      expect(boards[1].anchors).toHaveLength(4);
      expect(boards[1].totalPairs).toBe(10);
      expect(boards[1].par).toBe(5);

      expect(boards[2].rows).toBe(3);
      expect(boards[2].cols).toBe(5);
      expect(boards[2].anchors).toHaveLength(5);
      expect(boards[2].voids).toHaveLength(2);
      expect(boards[2].totalPairs).toBe(15);
      expect(boards[2].par).toBe(8);

      for (const board of boards) {
        const solution = findSolutionForBoard(board, dateKey);
        expect(solution, `Failed to solve ${dateKey} board ${board.index}`).not.toBeNull();
        const validation = validateSubmission(dateKey, board.index, solution!);
        expect(validation.valid).toBe(true);
        expect(validation.evaluation.solved).toBe(true);
      }
    }
  });

  it('evaluateBoard counts unordered orthogonal pairs including same-color and ignores voids', () => {
    const board = { rows: 2, cols: 3, colors: 3 };
    // Grid:
    // [0, 0, -1]
    // [1, 2, -2]
    // Orthogonal pairs: (0,0)=0-0, (0,1)=0-1, (0,2)=0-2, (1,2)=1-2
    const grid = [0, 0, VOID_CELL, 1, 2, EMPTY_CELL];
    const res = evaluateBoard(board, grid);

    expect(res.foundPairs).toEqual(['0-0', '0-1', '0-2', '1-2']);
    expect(res.totalPairs).toBe(6);
    expect(res.solved).toBe(false);
    expect(res.missingPairs).toEqual(['1-1', '2-2']);
  });

  it('validateSubmission rejects modified anchor tiles and unsolved boards', () => {
    const dateKey = '2026-12-06';
    const boards = generateDailyBoards(dateKey);
    const board0 = boards[0];
    const solution0 = findSolutionForBoard(board0, dateKey)!;

    // Modify locked anchor tile
    const tampered = solution0.slice();
    const anchorIdx = board0.anchors[0];
    tampered[anchorIdx] = (tampered[anchorIdx] + 1) % board0.colors;
    const tamperedRes = validateSubmission(dateKey, 0, tampered);
    expect(tamperedRes.valid).toBe(false);
    expect(tamperedRes.reason).toMatch(/anchor/i);

    // Unsolved board (all non-anchor cells empty)
    const unsolvedRes = validateSubmission(dateKey, 0, board0.initialGrid);
    expect(unsolvedRes.valid).toBe(false);
    expect(unsolvedRes.evaluation.solved).toBe(false);
  });
});
