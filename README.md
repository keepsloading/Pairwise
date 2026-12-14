# Pairwise

A daily color puzzle where every pair of colors has to touch.

[![Pairwise Demo Video](https://img.youtube.com/vi/1m94j5dLsKU/maxresdefault.jpg)](https://www.youtube.com/watch?v=1m94j5dLsKU)

**Links:** [Play on Reddit](https://www.reddit.com/r/pairwise_game_dev/comments/1yeawuo/pairwise_1/) | [Demo video](https://www.youtube.com/watch?v=1m94j5dLsKU)

## Overview

Pairwise is a daily color puzzle made for Reddit. Everyone in the subreddit gets the same three boards each day, and every pair of colors on the list has to touch somewhere on the board.

## How it works

Fill the board with colors so every pair on the list touches up, down, left or right. Same-color pairs count too.

- **Board 1:** 1 × 7 strip, 3 colors (6 pairs), 1 locked anchor tile.
- **Board 2:** 3 × 3 grid, 4 colors (10 pairs), 4 locked anchor tiles.
- **Board 3:** 3 × 5 grid, 5 colors (15 pairs), 5 locked anchor tiles, 2 void cells.

## Features

- **Par targets (`★`):** Try to beat each board's par move count. Your total moves and time are tracked.
- **Daily leaderboard and subreddit average:** See how your score compares with other players and the subreddit average.
- **Spoiler-free sharing:** Post your daily result to the Reddit thread without showing the solution.
- **Practice Mode:** Unlimited random boards at any of the three difficulty levels.
- **Accessibility:** Every color has its own shape, and there is an interactive tutorial, keyboard support and synthesized Web Audio sound effects.

## Built with

Devvit Web (`@devvit/web`), TypeScript, React, Express, Redis and the Web Audio API.
