import fs from 'node:fs';
import path from 'node:path';
import type { GameId, LeaderboardEntry } from '@arcade/shared';

const DATA_DIR = process.env.DATA_DIR || path.resolve(process.cwd(), 'data');
const FILE = path.join(DATA_DIR, 'leaderboard.json');

type Store = Record<string, LeaderboardEntry[]>;

let store: Store = { pong: [], snake: [], breakout: [] };
let saveTimer: ReturnType<typeof setTimeout> | null = null;

function load() {
  try {
    const raw = fs.readFileSync(FILE, 'utf8');
    const parsed = JSON.parse(raw) as Store;
    if (parsed && typeof parsed === 'object') store = parsed;
  } catch {
    /* 首次启动没有存档，忽略 */
  }
}

function save() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(FILE, JSON.stringify(store, null, 2), 'utf8');
    } catch (err) {
      console.error('[leaderboard] save failed', err);
    }
  }, 400);
}

export function addScore(game: GameId, name: string, score: number) {
  if (!Number.isFinite(score) || score <= 0) return;
  const list = store[game] ?? (store[game] = []);
  list.push({ name, score: Math.round(score), ts: Date.now() });
  list.sort((a, b) => b.score - a.score || a.ts - b.ts);
  store[game] = list.slice(0, 30);
  save();
}

export function topScores(game: GameId, n = 10): LeaderboardEntry[] {
  return (store[game] ?? []).slice(0, n);
}

load();
