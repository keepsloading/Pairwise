# Pairwise

A daily color puzzle where every pair of colors has to touch.

[![Pairwise Demo Video](https://img.youtube.com/vi/1m94j5dLsKU/maxresdefault.jpg)](https://www.youtube.com/watch?v=1m94j5dLsKU)

**Links:** [Play on Reddit](https://www.reddit.com/r/pairwise_game_dev/comments/1yeawuo/pairwise_1/) | [Demo video](https://www.youtube.com/watch?v=1m94j5dLsKU)

## Overview

I made Pairwise for Reddit. Everyone in the subreddit gets the same three boards each day, and you solve a board by making every pair of colors on the list touch somewhere.

## How it works

Fill the board with colors so every pair on the list touches up, down, left or right. Same-color pairs count too.

- Board 1: 1 × 7 strip, 3 colors (6 pairs), 1 locked anchor tile.
- Board 2: 3 × 3 grid, 4 colors (10 pairs), 4 locked anchor tiles.
- Board 3: 3 × 5 grid, 5 colors (15 pairs), 5 locked anchor tiles, 2 void cells.

## Features

- Each board has a par move count (`★`) you can try to beat. The game keeps track of your total moves and time.
- See how your score compares with other players and the subreddit average.
- Post your daily result to the Reddit thread without showing the solution.
- Practice Mode gives you unlimited random boards at any of the three difficulty levels.
- Every color has its own shape, and there is an interactive tutorial, keyboard support and synthesized Web Audio sound effects.

## Built with

Devvit Web (`@devvit/web`), TypeScript, React, Express, Redis and the Web Audio API.

## Notes

**License:** [Proprietary](LICENSE). Copyright 2026 Sujay Sudhir (keepsloading).
