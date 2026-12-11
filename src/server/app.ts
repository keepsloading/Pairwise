import express, { Express } from 'express';
import { context as defaultContext, reddit as defaultReddit, redis as defaultRedis } from '@devvit/web/server';
import {
  computeLeaderboardScore,
  generateDailyBoards,
  getDayNumber,
  getUtcDateKey,
  isValidDateKey,
  validateSubmission,
} from '../shared/puzzle.ts';
import type {
  BoardIndex,
  InitResponse,
  LeaderboardEntry,
  ShareResponse,
  SubmitRequest,
  SubmitResponse,
  UserBoardProgress,
} from '../shared/types.ts';

export interface RedisLike {
  get(key: string): Promise<string | undefined>;
  set(key: string, value: string): Promise<unknown>;
  del(...keys: string[]): Promise<unknown>;
  expire(key: string, seconds: number): Promise<unknown>;
  incrBy(key: string, value: number): Promise<number>;
  hGet(key: string, field: string): Promise<string | undefined>;
  hGetAll(key: string): Promise<Record<string, string>>;
  hSet(key: string, fieldValues: Record<string, string>): Promise<number>;
  hIncrBy(key: string, field: string, value: number): Promise<number>;
  hDel(key: string, fields: string[]): Promise<number>;
  zAdd(key: string, ...members: Array<{ member: string; score: number }>): Promise<number>;
  zRange(
    key: string,
    start: number,
    stop: number,
    options?: { by?: 'rank' | 'score' | 'lex'; reverse?: boolean }
  ): Promise<Array<{ member: string; score: number }>>;
  zRank(key: string, member: string): Promise<number | undefined>;
  zCard(key: string): Promise<number>;
  zRem(key: string, members: string[]): Promise<number>;
}

export interface RedditLike {
  getCurrentUsername(): Promise<string | undefined>;
  submitComment(opts: {
    id: `t3_${string}` | `t1_${string}`;
    text: string;
    runAs?: 'USER' | 'APP';
  }): Promise<unknown>;
  submitCustomPost?(opts: {
    subredditName: string;
    title: string;
    entry?: string;
    splash?: {
      appDisplayName?: string;
      heading?: string;
      description?: string;
      buttonLabel?: string;
    };
  }): Promise<{ id: string; approve?: () => Promise<void> }>;
}

export interface ContextLike {
  userId?: string;
  postId?: string;
  subredditName?: string;
}

export interface ServerDeps {
  redis: RedisLike;
  reddit: RedditLike;
  context: ContextLike;
  getNow?: () => Date;
}

const TTL_30_DAYS = 30 * 86400;

function userKey(dateKey: string, userId: string): string {
  return `pw:user:${dateKey}:${userId}`;
}

function leaderboardKey(dateKey: string): string {
  return `pw:lb:${dateKey}`;
}

function leaderboardMetaKey(dateKey: string): string {
  return `pw:lbmeta:${dateKey}`;
}

function statsKey(dateKey: string): string {
  return `pw:stats:${dateKey}`;
}

function stickyCommentKey(postId: string): string {
  return `pw:sticky:${postId}`;
}

function tutorialKey(userId: string): string {
  return `pw:tut:${userId}`;
}

function prevUtcDateKey(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d - 1));
  return dt.toISOString().slice(0, 10);
}

function parseUserProgress(hash: Record<string, string>): {
  progress: Record<number, UserBoardProgress>;
  sharedBoards: number;
} {
  const progress: Record<number, UserBoardProgress> = {};
  for (const idx of [0, 1, 2] as const) {
    const raw = hash[`b${idx}`];
    if (raw) {
      try {
        progress[idx] = JSON.parse(raw) as UserBoardProgress;
      } catch {
        // Ignore malformed entry
      }
    }
  }
  const sharedBoards = Math.max(
    0,
    Number(hash.sharedBoards ?? (hash.shared === '1' ? 1 : 0)) || 0
  );
  return {
    progress,
    sharedBoards,
  };
}

function summarizeProgress(progress: Record<number, UserBoardProgress>): {
  boardsSolved: number;
  totalMoves: number;
  totalMs: number;
} {
  let boardsSolved = 0;
  let totalMoves = 0;
  let totalMs = 0;
  for (const idx of [0, 1, 2] as const) {
    const entry = progress[idx];
    if (entry && entry.solved) {
      boardsSolved++;
      totalMoves += entry.moves;
      totalMs += entry.elapsedMs;
    }
  }
  return { boardsSolved, totalMoves, totalMs };
}

async function fetchLeaderboard(
  redis: RedisLike,
  dateKey: string,
  currentUserId?: string
): Promise<{ leaderboard: LeaderboardEntry[]; playerRank: number | null }> {
  const lbKey = leaderboardKey(dateKey);
  const metaKey = leaderboardMetaKey(dateKey);
  const topMembers = await redis.zRange(lbKey, 0, 4, { by: 'rank', reverse: true });

  const leaderboard: LeaderboardEntry[] = [];
  for (let i = 0; i < topMembers.length; i++) {
    const item = topMembers[i];
    const metaRaw = await redis.hGet(metaKey, item.member);
    let username = 'redditor';
    let boardsSolved = 0;
    let totalMoves = 0;
    let totalMs = 0;
    if (metaRaw) {
      try {
        const parsed = JSON.parse(metaRaw) as {
          username?: string;
          boardsSolved?: number;
          totalMoves?: number;
          totalMs?: number;
        };
        username = parsed.username || 'redditor';
        boardsSolved = parsed.boardsSolved ?? 0;
        totalMoves = parsed.totalMoves ?? 0;
        totalMs = parsed.totalMs ?? 0;
      } catch {
        // Ignore malformed meta
      }
    }
    leaderboard.push({
      userId: item.member,
      username,
      score: item.score,
      boardsSolved,
      totalMoves,
      totalMs,
      rank: i + 1,
    });
  }

  let playerRank: number | null = null;
  if (currentUserId) {
    const ascRank = await redis.zRank(lbKey, currentUserId);
    if (ascRank !== undefined && ascRank !== null) {
      const total = await redis.zCard(lbKey);
      playerRank = Math.max(1, total - ascRank);
    }
  }

  return { leaderboard, playerRank };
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

export function formatShareReceipt(
  dateKey: string,
  progress: Record<number, UserBoardProgress>,
  totalPar = 19
): string {
  const { boardsSolved, totalMoves, totalMs } = summarizeProgress(progress);
  const seconds = Math.max(1, Math.round(totalMs / 1000));
  const mins = Math.floor(seconds / 60);
  const remSecs = seconds % 60;
  const timeLabel =
    mins > 0
      ? remSecs > 0
        ? `${mins}m ${remSecs}s`
        : `${mins} ${mins === 1 ? 'min' : 'mins'}`
      : `${seconds}s`;
  const dateLabel = formatDateLabel(dateKey);
  const totals = [6, 10, 15];
  const emojis = ['⚪', '🔵', '🔴'];
  const boardSummary = ([0, 1, 2] as const)
    .map((idx) => {
      const solved = Boolean(progress[idx]?.solved);
      return solved ? `${emojis[idx]} ${totals[idx]}/${totals[idx]}` : `⚫ 0/${totals[idx]}`;
    })
    .join('  ');

  const star = boardsSolved === 3 && totalMoves <= totalPar ? ' ★' : '';
  const headline =
    boardsSolved === 3
      ? `Cleared Pairwise ${dateLabel} in ${totalMoves} moves (${timeLabel})${star}`
      : `${boardsSolved}/3 on Pairwise ${dateLabel} in ${totalMoves} moves (${timeLabel})`;

  return [headline, boardSummary].join('\n');
}

async function fetchDailyStats(
  redis: RedisLike,
  dateKey: string
): Promise<{ totalCompletions: number; avgMoves: number | null }> {
  const hash = await redis.hGetAll(statsKey(dateKey));
  const totalCompletions = Math.max(0, Number(hash.totalCompletions ?? 0) || 0);
  const totalMovesSum = Math.max(0, Number(hash.totalMovesSum ?? 0) || 0);
  const avgMoves =
    totalCompletions > 0 ? Math.round(totalMovesSum / totalCompletions) : null;
  return { totalCompletions, avgMoves };
}

export function createApp(customDeps?: Partial<ServerDeps>): Express {
  const deps: ServerDeps = {
    redis: customDeps?.redis ?? (defaultRedis as unknown as RedisLike),
    reddit: customDeps?.reddit ?? (defaultReddit as unknown as RedditLike),
    context: customDeps?.context ?? (defaultContext as unknown as ContextLike),
    getNow: customDeps?.getNow ?? (() => new Date()),
  };

  const app = express();
  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));

  app.get('/api/init', async (req, res) => {
    try {
      const requestedDate = req.query.date;
      const dateKey = isValidDateKey(requestedDate)
        ? requestedDate
        : getUtcDateKey(deps.getNow!());
      const dayNumber = getDayNumber(dateKey);
      const boards = generateDailyBoards(dateKey);
      const userId = deps.context.userId;

      let username = 'redditor';
      let progress: Record<number, UserBoardProgress> = {};
      let sharedToday = false;
      let seenTutorial = false;

      if (userId) {
        try {
          username = (await deps.reddit.getCurrentUsername()) ?? 'redditor';
        } catch {
          username = 'redditor';
        }
        const userHash = await deps.redis.hGetAll(userKey(dateKey, userId));
        const parsed = parseUserProgress(userHash);
        progress = parsed.progress;
        const solvedCount = summarizeProgress(progress).boardsSolved;
        sharedToday = solvedCount > 0 && parsed.sharedBoards >= solvedCount;
        const tutRaw = await deps.redis.get(tutorialKey(userId));
        if (tutRaw === '1' || solvedCount > 0) {
          seenTutorial = true;
          if (tutRaw !== '1') {
            await deps.redis.set(tutorialKey(userId), '1');
          }
        } else {
          const prevHash = await deps.redis.hGetAll(userKey(prevUtcDateKey(dateKey), userId));
          if (prevHash.b0 || prevHash.b1 || prevHash.b2) {
            seenTutorial = true;
            await deps.redis.set(tutorialKey(userId), '1');
          }
        }
      }

      const { leaderboard, playerRank } = await fetchLeaderboard(
        deps.redis,
        dateKey,
        userId
      );
      const { totalCompletions, avgMoves } = await fetchDailyStats(deps.redis, dateKey);

      if (deps.context.subredditName && deps.reddit.submitCustomPost) {
        void createDailyPost(true).catch((err) => {
          console.error('Fallback daily post error:', err);
        });
      }

      const payload: InitResponse = {
        dateKey,
        dayNumber,
        username,
        boards,
        progress,
        leaderboard,
        playerRank,
        totalCompletions,
        avgMoves,
        sharedToday,
        seenTutorial,
      };
      res.json(payload);
    } catch (err) {
      console.error('GET /api/init error:', err);
      res.status(500).json({ error: 'Failed to initialize daily puzzle' });
    }
  });

  app.post('/api/submit', async (req, res) => {
    try {
      const userId = deps.context.userId;
      if (!userId) {
        res.status(401).json({ error: 'Authentication required' });
        return;
      }

      const body = req.body as Partial<SubmitRequest> & { dateKey?: string };
      if (
        !body ||
        (body.boardIndex !== 0 && body.boardIndex !== 1 && body.boardIndex !== 2) ||
        !Array.isArray(body.grid) ||
        typeof body.moves !== 'number' ||
        !Number.isFinite(body.moves) ||
        body.moves < 0 ||
        typeof body.elapsedMs !== 'number' ||
        !Number.isFinite(body.elapsedMs) ||
        body.elapsedMs < 0
      ) {
        res.status(400).json({ error: 'Invalid submission payload' });
        return;
      }

      const dateKey = isValidDateKey(body.dateKey)
        ? body.dateKey
        : getUtcDateKey(deps.getNow!());
      const boardIndex: BoardIndex = body.boardIndex;
      const validation = validateSubmission(dateKey, boardIndex, body.grid);

      if (!validation.valid) {
        res.status(400).json({ error: validation.reason ?? 'Invalid board solution' });
        return;
      }

      const uKey = userKey(dateKey, userId);
      const existingHash = await deps.redis.hGetAll(uKey);
      const { progress } = parseUserProgress(existingHash);
      const prevSolvedCount = summarizeProgress(progress).boardsSolved;

      const alreadySolved = Boolean(progress[boardIndex]?.solved);
      if (!alreadySolved) {
        let username = 'redditor';
        try {
          username = (await deps.reddit.getCurrentUsername()) ?? 'redditor';
        } catch {
          username = 'redditor';
        }

        const record: UserBoardProgress = {
          solved: true,
          moves: Math.round(body.moves),
          elapsedMs: Math.round(body.elapsedMs),
          grid: body.grid,
        };
        progress[boardIndex] = record;

        await deps.redis.hSet(uKey, {
          [`b${boardIndex}`]: JSON.stringify(record),
          username,
        });
        await deps.redis.expire(uKey, TTL_30_DAYS);

        const summary = summarizeProgress(progress);
        const score = computeLeaderboardScore(
          summary.boardsSolved,
          summary.totalMoves,
          summary.totalMs
        );

        const lbKey = leaderboardKey(dateKey);
        const metaKey = leaderboardMetaKey(dateKey);
        await deps.redis.zAdd(lbKey, { member: userId, score });
        await deps.redis.expire(lbKey, TTL_30_DAYS);
        await deps.redis.hSet(metaKey, {
          [userId]: JSON.stringify({
            username,
            boardsSolved: summary.boardsSolved,
            totalMoves: summary.totalMoves,
            totalMs: summary.totalMs,
          }),
        });
        await deps.redis.expire(metaKey, TTL_30_DAYS);

        if (prevSolvedCount < 3 && summary.boardsSolved === 3) {
          const sKey = statsKey(dateKey);
          await deps.redis.hIncrBy(sKey, 'totalCompletions', 1);
          await deps.redis.hIncrBy(sKey, 'totalMovesSum', summary.totalMoves);
          await deps.redis.expire(sKey, TTL_30_DAYS);
        }
        await deps.redis.set(tutorialKey(userId), '1');
      }

      const { leaderboard, playerRank } = await fetchLeaderboard(
        deps.redis,
        dateKey,
        userId
      );
      const { totalCompletions, avgMoves } = await fetchDailyStats(deps.redis, dateKey);

      const payload: SubmitResponse = {
        ok: true,
        boardIndex,
        alreadySolved,
        progress,
        leaderboard,
        playerRank,
        totalCompletions,
        avgMoves,
      };
      res.json(payload);
    } catch (err) {
      console.error('POST /api/submit error:', err);
      res.status(500).json({ error: 'Failed to submit board' });
    }
  });

  app.post('/api/tutorial-seen', async (_req, res) => {
    try {
      const userId = deps.context.userId;
      if (userId) {
        await deps.redis.set(tutorialKey(userId), '1');
      }
      res.json({ ok: true });
    } catch (err) {
      console.error('POST /api/tutorial-seen error:', err);
      res.status(500).json({ error: 'Failed to save tutorial state' });
    }
  });

  app.post('/api/share', async (req, res) => {
    try {
      const userId = deps.context.userId;
      const postId = deps.context.postId;
      if (!userId) {
        res.status(401).json({ error: 'Authentication required' });
        return;
      }

      const reqDate = (req.body as { dateKey?: string } | undefined)?.dateKey;
      const dateKey = isValidDateKey(reqDate)
        ? reqDate
        : getUtcDateKey(deps.getNow!());
      const uKey = userKey(dateKey, userId);
      const userHash = await deps.redis.hGetAll(uKey);
      const { progress, sharedBoards } = parseUserProgress(userHash);
      const summary = summarizeProgress(progress);

      if (summary.boardsSolved === 0) {
        res.status(400).json({ error: 'Solve at least one board before sharing' });
        return;
      }

      const boards = generateDailyBoards(dateKey);
      const totalPar = boards.reduce((sum, b) => sum + b.par, 0);
      const commentText = formatShareReceipt(dateKey, progress, totalPar);

      if (sharedBoards >= summary.boardsSolved) {
        const payload: ShareResponse = {
          ok: true,
          alreadyShared: true,
          commentText,
        };
        res.json(payload);
        return;
      }

      if (!postId) {
        res.status(400).json({ error: 'Missing post context for comment' });
        return;
      }

      const stickyId = await deps.redis.get(stickyCommentKey(postId));
      const sharedComment = (await deps.reddit.submitComment({
        id: (stickyId || postId) as `t3_${string}` | `t1_${string}`,
        text: commentText,
        runAs: 'USER',
      })) as { approve?: () => Promise<void> } | undefined;
      try {
        await sharedComment?.approve?.();
      } catch (err) {
        console.error('Failed to auto-approve shared comment:', err);
      }

      await deps.redis.hSet(uKey, {
        shared: '1',
        sharedBoards: String(summary.boardsSolved),
      });
      await deps.redis.expire(uKey, TTL_30_DAYS);

      const payload: ShareResponse = {
        ok: true,
        alreadyShared: false,
        commentText,
      };
      res.json(payload);
    } catch (err) {
      console.error('POST /api/share error:', err);
      res.status(500).json({ error: 'Failed to share receipt' });
    }
  });

  app.delete('/api/me/data', async (req, res) => {
    try {
      const userId = deps.context.userId;
      if (!userId) {
        res.status(401).json({ error: 'Authentication required' });
        return;
      }

      const reqDate = req.query.date;
      const dateKey = isValidDateKey(reqDate)
        ? reqDate
        : getUtcDateKey(deps.getNow!());
      await deps.redis.del(userKey(dateKey, userId));
      await deps.redis.zRem(leaderboardKey(dateKey), [userId]);
      await deps.redis.hDel(leaderboardMetaKey(dateKey), [userId]);

      res.json({ ok: true });
    } catch (err) {
      console.error('DELETE /api/me/data error:', err);
      res.status(500).json({ error: 'Failed to delete user data' });
    }
  });

  async function createDailyPost(dedupeByDay: boolean): Promise<{ id: string } | null> {
    const subredditName = deps.context.subredditName;
    if (!subredditName || !deps.reddit.submitCustomPost) {
      return null;
    }
    const dateKey = getUtcDateKey(deps.getNow!());
    const postLockKey = `pw:dailypost:${dateKey}:${subredditName}`;
    if (dedupeByDay) {
      const existing = await deps.redis.get(postLockKey);
      if (existing) return { id: existing };
      await deps.redis.set(postLockKey, 'pending');
      await deps.redis.expire(postLockKey, 120);
    }
    const dayNumber = getDayNumber(dateKey);
    let post: { id: string; approve?: () => Promise<void> };
    try {
      post = await deps.reddit.submitCustomPost({
        subredditName,
        title: `Pairwise · #${dayNumber}`,
        entry: 'default',
        splash: {
          appDisplayName: 'Pairwise',
          heading: `Pairwise · #${dayNumber}`,
          description: 'Place colors side by side to match every pair.',
          buttonLabel: 'Play',
        },
      });
    } catch (err) {
      if (dedupeByDay) {
        await deps.redis.del(postLockKey);
      }
      throw err;
    }
    await deps.redis.set(postLockKey, post.id);
    await deps.redis.expire(postLockKey, TTL_30_DAYS);

    try {
      await post.approve?.();
    } catch (err) {
      console.error('Failed to approve daily post:', err);
    }

    try {
      const sticky = (await deps.reddit.submitComment({
        id: post.id as `t3_${string}`,
        text: "Drop your spoiler-free **Pairwise** scores below! (Reply here to keep the thread tidy, or hit Share in-game.)",
        runAs: 'APP',
      })) as
        | {
            id?: string;
            distinguish?: (makeSticky?: boolean) => Promise<void>;
            approve?: () => Promise<void>;
          }
        | undefined;
      if (sticky?.distinguish) {
        await sticky.distinguish(true);
      }
      await sticky?.approve?.();
      if (sticky?.id) {
        await deps.redis.set(stickyCommentKey(post.id), sticky.id);
        await deps.redis.expire(stickyCommentKey(post.id), TTL_30_DAYS);
      }
    } catch (err) {
      console.error('Failed to post sticky comment:', err);
    }

    return post;
  }

  app.post('/internal/daily-post', async (_req, res) => {
    try {
      const post = await createDailyPost(true);
      if (!post) {
        res.status(400).json({ error: 'Missing subreddit context' });
        return;
      }
      res.json({ ok: true, postId: post.id });
    } catch (err) {
      console.error('POST /internal/daily-post error:', err);
      res.status(500).json({ error: 'Failed to create daily post' });
    }
  });

  app.post('/internal/menu/daily-post', async (_req, res) => {
    try {
      const subredditName = deps.context.subredditName;
      const post = await createDailyPost(false);
      if (!subredditName || !post) {
        res.status(400).json({ error: 'Missing subreddit context' });
        return;
      }
      res.json({ navigateTo: `https://reddit.com/r/${subredditName}/comments/${post.id}` });
    } catch (err) {
      console.error('POST /internal/menu/daily-post error:', err);
      res.status(500).json({ error: 'Failed to create post' });
    }
  });

  return app;
}
