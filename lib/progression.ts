import { hashSeed, mulberry32 } from './rng';

/**
 * Weekly challenges and achievements. Shared by the server (which tracks progress and pays) and
 * the app (which shows them). Rewards are Rival Coins; skill and consistency count, not time
 * spent online.
 */

// ------------------------------------------------------------------ weekly challenges

/** Weekly counters the server keeps per player (reset each ISO week, Monday UTC). */
export interface WeeklyStats {
  week: string;
  runs: number;
  contests: number;
  h2hWins: number;
  cupRuns: number;
  quests: number;
  days: string[];
  claimed: string[];
}

export interface WeeklyDef {
  id: string;
  title: string;
  description: string;
  target: number;
  reward: number;
  metric: 'runs' | 'contests' | 'h2hWins' | 'cupRuns' | 'quests' | 'days';
}

const WEEKLY_POOL: WeeklyDef[] = [
  { id: 'w-duels', title: 'Duelist', description: 'Win 10 1v1 duels this week', target: 10, reward: 600, metric: 'h2hWins' },
  { id: 'w-contests', title: 'Competitor', description: 'Finish 20 competitive matches', target: 20, reward: 450, metric: 'contests' },
  { id: 'w-cups', title: 'Cup Run', description: 'Play 3 cup runs', target: 3, reward: 450, metric: 'cupRuns' },
  { id: 'w-days', title: 'Regular', description: 'Play on 5 different days', target: 5, reward: 450, metric: 'days' },
  { id: 'w-quests', title: 'Taskmaster', description: 'Claim 12 daily challenges', target: 12, reward: 450, metric: 'quests' },
  { id: 'w-runs', title: 'Grinder', description: 'Finish 40 runs in any mode', target: 40, reward: 400, metric: 'runs' },
];

export const WEEKLY_TITLES: Record<string, string> = Object.fromEntries(WEEKLY_POOL.map((w) => [w.id, w.title]));

/** ISO week key, e.g. "2026-W46" (weeks start Monday, UTC). */
export function isoWeek(now: number): string {
  const d = new Date(now);
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7) + 3); // Thursday of this week
  const jan4 = new Date(Date.UTC(t.getUTCFullYear(), 0, 4));
  const week = 1 + Math.round(((t.getTime() - jan4.getTime()) / 86_400_000 - 3 + ((jan4.getUTCDay() + 6) % 7)) / 7);
  return `${t.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

/** Milliseconds until the next Monday 00:00 UTC. */
export function msUntilWeekReset(now: number) {
  const d = new Date(now);
  const day = (d.getUTCDay() + 6) % 7;
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day + 7) - now;
}

/** The week's 3 challenges, the same for everyone. Always includes the duel challenge. */
export function weeklyFor(week: string): WeeklyDef[] {
  const rng = mulberry32(hashSeed(`weekly:${week}`));
  const others = WEEKLY_POOL.filter((w) => w.id !== 'w-duels');
  for (let i = others.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [others[i], others[j]] = [others[j], others[i]];
  }
  return [WEEKLY_POOL[0], ...others.slice(0, 2)];
}

export const freshWeekly = (week: string): WeeklyStats => ({ week, runs: 0, contests: 0, h2hWins: 0, cupRuns: 0, quests: 0, days: [], claimed: [] });

export function weeklyProgress(w: WeeklyStats, def: WeeklyDef) {
  return def.metric === 'days' ? w.days.length : w[def.metric];
}

// ------------------------------------------------------------------ achievements

export interface AchievementStats {
  wins: number;
  matches: number;
  bestStreak: number;
  cupsWon: number;
  rating: number;
  crowns: number;
  level: number;
  peakRating: number;
  friends: number;
}

export interface AchievementDef {
  id: string;
  title: string;
  description: string;
  metric: keyof AchievementStats;
  target: number;
  reward: number;
  group: 'Victories' | 'Streaks' | 'Participation' | 'Cups' | 'Ranked' | 'Progression' | 'Elite' | 'Social';
}

export const ACHIEVEMENTS: AchievementDef[] = [
  { id: 'wins-1', title: 'First Victory', description: 'Win your first competitive match', metric: 'wins', target: 1, reward: 100, group: 'Victories' },
  { id: 'wins-10', title: 'Contender', description: 'Win 10 competitive matches', metric: 'wins', target: 10, reward: 250, group: 'Victories' },
  { id: 'wins-50', title: 'Veteran', description: 'Win 50 competitive matches', metric: 'wins', target: 50, reward: 600, group: 'Victories' },
  { id: 'wins-100', title: 'Centurion', description: 'Win 100 competitive matches', metric: 'wins', target: 100, reward: 1000, group: 'Victories' },
  { id: 'wins-200', title: 'Champion', description: 'Win 200 competitive matches', metric: 'wins', target: 200, reward: 1500, group: 'Victories' },
  { id: 'streak-3', title: 'Heating Up', description: 'Win 3 matches in a row', metric: 'bestStreak', target: 3, reward: 150, group: 'Streaks' },
  { id: 'streak-7', title: 'Unstoppable', description: 'Win 7 matches in a row', metric: 'bestStreak', target: 7, reward: 500, group: 'Streaks' },
  { id: 'streak-12', title: 'Untouchable', description: 'Win 12 matches in a row', metric: 'bestStreak', target: 12, reward: 1200, group: 'Streaks' },
  { id: 'matches-1', title: 'First Competition', description: 'Finish your first competitive match', metric: 'matches', target: 1, reward: 50, group: 'Participation' },
  { id: 'matches-10', title: 'Getting Started', description: 'Finish 10 competitive matches', metric: 'matches', target: 10, reward: 150, group: 'Participation' },
  { id: 'matches-25', title: 'Regular', description: 'Finish 25 competitive matches', metric: 'matches', target: 25, reward: 200, group: 'Participation' },
  { id: 'matches-50', title: 'Committed', description: 'Finish 50 competitive matches', metric: 'matches', target: 50, reward: 300, group: 'Participation' },
  { id: 'matches-100', title: 'Dedicated', description: 'Finish 100 competitive matches', metric: 'matches', target: 100, reward: 500, group: 'Participation' },
  { id: 'matches-500', title: 'Lifer', description: 'Finish 500 competitive matches', metric: 'matches', target: 500, reward: 1500, group: 'Participation' },
  { id: 'level-10', title: 'Level 10', description: 'Reach player level 10', metric: 'level', target: 10, reward: 300, group: 'Progression' },
  { id: 'level-25', title: 'Level 25', description: 'Reach player level 25', metric: 'level', target: 25, reward: 750, group: 'Progression' },
  { id: 'level-50', title: 'Level 50', description: 'Reach player level 50', metric: 'level', target: 50, reward: 1500, group: 'Progression' },
  { id: 'level-100', title: 'Level 100', description: 'Reach player level 100', metric: 'level', target: 100, reward: 2000, group: 'Progression' },
  { id: 'elite-master', title: 'Master', description: 'Reach the Master RivalRank', metric: 'peakRating', target: 1550, reward: 1000, group: 'Elite' },
  { id: 'elite-grandmaster', title: 'Grandmaster', description: 'Reach the Grandmaster RivalRank', metric: 'peakRating', target: 1700, reward: 1500, group: 'Elite' },
  { id: 'elite-rival', title: 'Rival Elite', description: 'Reach the Rival Elite RivalRank', metric: 'peakRating', target: 1850, reward: 2000, group: 'Elite' },
  { id: 'friends-1', title: 'First Friend', description: 'Make your first friend on RivalArcade', metric: 'friends', target: 1, reward: 100, group: 'Social' },
  { id: 'friends-10', title: 'Squad', description: 'Have 10 friends', metric: 'friends', target: 10, reward: 300, group: 'Social' },
  { id: 'cups-1', title: 'Cup Winner', description: 'Win a cup', metric: 'cupsWon', target: 1, reward: 400, group: 'Cups' },
  { id: 'cups-5', title: 'Cup Dynasty', description: 'Win 5 cups', metric: 'cupsWon', target: 5, reward: 1200, group: 'Cups' },
  { id: 'rating-1400', title: 'Rising Star', description: 'Reach a 1,400 rating', metric: 'rating', target: 1400, reward: 400, group: 'Ranked' },
  { id: 'rating-1600', title: 'Elite', description: 'Reach a 1,600 rating', metric: 'rating', target: 1600, reward: 1000, group: 'Ranked' },
  { id: 'crowns-50', title: 'Crowned', description: 'Earn 50 crowns', metric: 'crowns', target: 50, reward: 500, group: 'Ranked' },
];
