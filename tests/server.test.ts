import http from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp, RedisLike } from '../src/server/app.ts';
import {
  evaluateBoard,
  fnv1a32,
  generateDailyBoards,
  mulberry32,
} from '../src/shared/puzzle.ts';
import { DailyBoard, InitResponse, ShareResponse, SubmitResponse } from '../src/shared/types.ts';

class MockRedis implements RedisLike {
  private kv = new Map<string, string>();
  private hashes = new Map<string, Map<string, string>>();
  private zsets = new Map<string, Map<string, number>>();

  async get(key: string): Promise<string | undefined> {
    return this.kv.get(key);
  }

  async set(key: string, value: string): Promise<string> {
    this.kv.set(key, value);
    return 'OK';
  }

  async del(...keys: string[]): Promise<number> {
    let removed = 0;
    for (const k of keys) {
      if (this.kv.delete(k)) removed++;
      if (this.hashes.delete(k)) removed++;
      if (this.zsets.delete(k)) removed++;
    }
    return removed;
  }

  async expire(_key: string, _seconds: number): Promise<number> {
    return 1;
  }

  async incrBy(key: string, value: number): Promise<number> {
    const cur = Number(this.kv.get(key) ?? 0);
    const next = cur + value;
    this.kv.set(key, String(next));
    return next;
  }

  async hGet(key: string, field: string): Promise<string | undefined> {
    return this.hashes.get(key)?.get(field);
  }

  async hGetAll(key: string): Promise<Record<string, string>> {
    const map = this.hashes.get(key);
    if (!map) return {};
    return Object.fromEntries(map.entries());
  }

  async hSet(key: string, fieldValues: Record<string, string>): Promise<number> {
    let map = this.hashes.get(key);
    if (!map) {
      map = new Map();
      this.hashes.set(key, map);
    }
    let added = 0;
    for (const [f, v] of Object.entries(fieldValues)) {
      if (!map.has(f)) added++;
      map.set(f, v);
    }
    return added;
  }

  async hIncrBy(key: string, field: string, value: number): Promise<number> {
    let map = this.hashes.get(key);
    if (!map) {
      map = new Map();
      this.hashes.set(key, map);
    }
    const cur = Number(map.get(field) ?? 0);
    const next = cur + value;
    map.set(field, String(next));
    return next;
  }

  async hDel(key: string, fields: string[]): Promise<number> {
    const map = this.hashes.get(key);
    if (!map) return 0;
    let removed = 0;
    for (const f of fields) {
      if (map.delete(f)) removed++;
    }
    return removed;
  }

  async zAdd(key: string, ...members: Array<{ member: string; score: number }>): Promise<number> {
    let z = this.zsets.get(key);
    if (!z) {
      z = new Map();
      this.zsets.set(key, z);
    }
    let added = 0;
    for (const { member, score } of members) {
      if (!z.has(member)) added++;
      z.set(member, score);
    }
    return added;
  }

  private sortedAsc(key: string): Array<{ member: string; score: number }> {
    const z = this.zsets.get(key);
    if (!z) return [];
    return Array.from(z.entries())
      .map(([member, score]) => ({ member, score }))
      .sort((a, b) => a.score - b.score || a.member.localeCompare(b.member));
  }

  async zRange(
    key: string,
    start: number,
    stop: number,
    options?: { by?: 'rank' | 'score' | 'lex'; reverse?: boolean }
  ): Promise<Array<{ member: string; score: number }>> {
    const list = this.sortedAsc(key);
    if (options?.reverse) list.reverse();
    const end = stop < 0 ? list.length + stop + 1 : stop + 1;
    return list.slice(start, end);
  }

  async zRank(key: string, member: string): Promise<number | undefined> {
    const list = this.sortedAsc(key);
    const idx = list.findIndex((item) => item.member === member);
    return idx === -1 ? undefined : idx;
  }

  async zCard(key: string): Promise<number> {
    return this.zsets.get(key)?.size ?? 0;
  }

  async zRem(key: string, members: string[]): Promise<number> {
    const z = this.zsets.get(key);
    if (!z) return 0;
    let removed = 0;
    for (const m of members) {
      if (z.delete(m)) removed++;
    }
    return removed;
  }
}

function solveBoard(board: DailyBoard, seedStr: string): number[] {
  const totalCells = board.rows * board.cols;
  const anchorSet = new Set(board.anchors);
  const voidSet = new Set(board.voids);
  const freeIndices: number[] = [];
  for (let i = 0; i < totalCells; i++) {
    if (!anchorSet.has(i) && !voidSet.has(i)) freeIndices.push(i);
  }
  const rand = mulberry32(fnv1a32(`test:${seedStr}:${board.index}`));
  const grid = board.initialGrid.slice();

  for (let restart = 0; restart < 300; restart++) {
    for (const idx of freeIndices) grid[idx] = Math.floor(rand() * board.colors);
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
        const cand = evaluateBoard(board, grid);
        if (cand.foundPairs.length > bestCount) {
          bestCount = cand.foundPairs.length;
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
  throw new Error('Could not solve test board');
}

describe('Pairwise server API with mocked Redis', () => {
  const servers: http.Server[] = [];

  afterEach(async () => {
    await Promise.all(
      servers.map(
        (s) =>
          new Promise<void>((resolve) => {
            s.close(() => resolve());
          })
      )
    );
    servers.length = 0;
  });

  async function startTestServer(userId = 't2_user1', username = 'pixelplayer') {
    const redis = new MockRedis();
    const comments: Array<{ id: string; text: string; runAs?: string }> = [];
    const fixedDate = new Date(Date.UTC(2026, 11, 6, 12, 0, 0));

    const app = createApp({
      redis,
      reddit: {
        async getCurrentUsername() {
          return username;
        },
        async submitComment(opts) {
          comments.push(opts);
          return { id: 't1_mock' };
        },
      },
      context: {
        userId,
        postId: 't3_mockpost',
        subredditName: 'pairwise_dev',
      },
      getNow: () => fixedDate,
    });

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    servers.push(server);
    const addr = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${addr.port}`;
    return { baseUrl, redis, comments };
  }

  it('supports /api/init, /api/submit, /api/share, and DELETE /api/me/data end-to-end', async () => {
    const { baseUrl, comments } = await startTestServer();
    const dateKey = '2026-12-06';
    const boards = generateDailyBoards(dateKey);

    // 1. GET /api/init
    const initRes = await fetch(`${baseUrl}/api/init`);
    expect(initRes.status).toBe(200);
    const initData = (await initRes.json()) as InitResponse;
    expect(initData.dateKey).toBe(dateKey);
    expect(initData.boards).toHaveLength(3);
    expect(initData.leaderboard).toEqual([]);
    expect(initData.totalCompletions).toBe(0);

    // 2. Reject unsolved board
    const badSubmit = await fetch(`${baseUrl}/api/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        boardIndex: 0,
        grid: boards[0].initialGrid,
        moves: 2,
        elapsedMs: 3000,
      }),
    });
    expect(badSubmit.status).toBe(400);

    // 3. Reject tampered anchor
    const sol0 = solveBoard(boards[0], dateKey);
    const tampered = sol0.slice();
    tampered[boards[0].anchors[0]] = (tampered[boards[0].anchors[0]] + 1) % boards[0].colors;
    const tamperedSubmit = await fetch(`${baseUrl}/api/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        boardIndex: 0,
        grid: tampered,
        moves: 5,
        elapsedMs: 4000,
      }),
    });
    expect(tamperedSubmit.status).toBe(400);

    // 4. Submit all 3 valid solutions
    for (const idx of [0, 1, 2] as const) {
      const sol = solveBoard(boards[idx], dateKey);
      const subRes = await fetch(`${baseUrl}/api/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          boardIndex: idx,
          grid: sol,
          moves: 10 + idx * 5,
          elapsedMs: 5000 + idx * 2000,
        }),
      });
      expect(subRes.status).toBe(200);
      const subData = (await subRes.json()) as SubmitResponse;
      expect(subData.ok).toBe(true);
      expect(subData.alreadySolved).toBe(false);
      expect(subData.playerRank).toBe(1);
      if (idx === 2) {
        expect(subData.totalCompletions).toBe(1);
        expect(subData.avgMoves).toBe(45);
      }
    }

    // 5. Repeat submit on board 0 is idempotent (alreadySolved: true)
    const repeatRes = await fetch(`${baseUrl}/api/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        boardIndex: 0,
        grid: sol0,
        moves: 1,
        elapsedMs: 500,
      }),
    });
    const repeatData = (await repeatRes.json()) as SubmitResponse;
    expect(repeatData.alreadySolved).toBe(true);
    expect(repeatData.progress[0].moves).toBe(10);

    // 6. POST /api/share posts receipt comment as USER and deduplicates
    const shareRes1 = await fetch(`${baseUrl}/api/share`, { method: 'POST' });
    expect(shareRes1.status).toBe(200);
    const shareData1 = (await shareRes1.json()) as ShareResponse;
    expect(shareData1.alreadyShared).toBe(false);
    expect(shareData1.commentText).toContain('Cleared Pairwise Dec 6');
    expect(shareData1.commentText).toContain('45 moves (21s)');
    expect(shareData1.commentText).toContain('⚪ 6/6  🔵 10/10  🔴 15/15');
    expect(shareData1.commentText).not.toContain('—');
    expect(comments).toHaveLength(1);
    expect(comments[0].runAs).toBe('USER');

    const shareRes2 = await fetch(`${baseUrl}/api/share`, { method: 'POST' });
    const shareData2 = (await shareRes2.json()) as ShareResponse;
    expect(shareData2.alreadyShared).toBe(true);
    expect(comments).toHaveLength(1);

    // 7. DELETE /api/me/data clears progress and leaderboard entry
    const delRes = await fetch(`${baseUrl}/api/me/data`, { method: 'DELETE' });
    expect(delRes.status).toBe(200);

    const afterDelInit = await fetch(`${baseUrl}/api/init`);
    const afterDelData = (await afterDelInit.json()) as InitResponse;
    expect(afterDelData.progress).toEqual({});
    expect(afterDelData.leaderboard).toEqual([]);
    expect(afterDelData.playerRank).toBeNull();
  });
});
