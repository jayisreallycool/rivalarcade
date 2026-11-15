import { createHmac, randomBytes } from 'node:crypto';
import type { Store } from './store';
import { fail, P, type ContestDoc, type RunDoc, type UserDoc } from './engine';

/**
 * Match recordings (replays) for player-vs-player coin matches.
 *
 * Which matches: player-vs-player only — 1v1s (incl. Quick Match, challenges, knockouts) and live
 * arenas (`recordable`). Practice (training) and score-attack cups aren't recorded.
 *
 * What's kept per player per match (`replays/{contestId}_{uid}`):
 *   - timeline: the score once a second (drives the analytics chart and the replay's score HUD)
 *   - video: a short, low-bitrate recording of the game screen made on the player's device
 *     (stored in Vercel Blob at an unguessable address, handed only to that match's players)
 *
 * Fair play: in an async 1v1 you only see your opponent's replay after the match has settled,
 * so nobody can study a rival's run before playing the same seed. Replays are deleted after
 * KEEP_DAYS.
 */
export const KEEP_DAYS = 30;
// Same rule as backend.testBackend() (not imported, so this file stays free of server SDKs).
const testBackend = () => process.env.RA_TEST_BACKEND === 'memory' && !process.env.VERCEL && !process.env.FIREBASE_SERVICE_ACCOUNT;
export const MAX_VIDEO_BYTES = 4_200_000; // under Vercel's 4.5 MB request limit
const MAX_POINTS = 600; // 10 minutes at one sample a second
const MIMES = ['video/mp4', 'video/webm'];

export const recordable = (c: Pick<ContestDoc, 'kind'> | null | undefined) => !!c && (c.kind === 'h2h' || c.kind === 'arena');

export interface ReplayDoc {
  contestId: string;
  uid: string;
  gameId: string;
  score: number;
  timeline: number[];
  durMs: number;
  video: { key: string; url: string; bytes: number; mime: string } | null;
  at: number;
}

// ------------------------------------------------------------------ video storage

/** Where recordings are stored: Vercel Blob in production, memory in tests, else video is off. */
export function videoStorage(): 'blob' | 'memory' | null {
  if (process.env.BLOB_READ_WRITE_TOKEN) return 'blob';
  if (testBackend()) return 'memory';
  return null;
}

const mem = new Map<string, { bytes: Buffer; mime: string }>();
export const memVideo = (key: string) => mem.get(key) ?? null;
const memSecret = () => process.env.CRON_SECRET || 'test-replays';
export const memSig = (key: string) => createHmac('sha256', memSecret()).update(key).digest('hex').slice(0, 32);

async function putVideo(key: string, bytes: Buffer, mime: string) {
  if (videoStorage() === 'blob') {
    const { put } = await import('@vercel/blob');
    const r = await put(key, bytes, { access: 'public', contentType: mime, addRandomSuffix: true, cacheControlMaxAge: 86_400 });
    return r.url;
  }
  mem.set(key, { bytes, mime });
  return `/api/replay/file?k=${encodeURIComponent(key)}&s=${memSig(key)}`;
}

async function dropVideo(v: ReplayDoc['video']) {
  if (!v) return;
  try {
    if (videoStorage() === 'blob' && v.url.startsWith('https://')) {
      const { del } = await import('@vercel/blob');
      await del(v.url);
    } else mem.delete(v.key);
  } catch (e) {
    console.warn('[replays] delete failed', (e as Error).message);
  }
}

/** Real video bytes? (MP4 has "ftyp" at byte 4, WebM starts with the EBML magic number.) */
function looksLikeVideo(b: Buffer, mime: string) {
  if (b.length < 16) return false;
  if (mime === 'video/mp4') return b.subarray(4, 8).toString('latin1') === 'ftyp';
  return b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3;
}

// ------------------------------------------------------------------ recording

async function ownRun(store: Store, uid: string, runToken: string) {
  if (typeof runToken !== 'string' || runToken.length > 80) fail('unknown_run', 404);
  const run = await store.get<RunDoc>(P.run(runToken));
  if (!run || run.uid !== uid || !run.contestId) fail('unknown_run', 404);
  if (!run!.finishedAt) fail('run_not_finished', 409);
  const c = await store.get<ContestDoc>(P.contest(run!.contestId!));
  if (!recordable(c)) fail('not_recordable', 409);
  return { run: run!, contest: c! };
}

/** The score-over-time samples for a finished run (sent right after the score is submitted). */
export async function saveTimeline(store: Store, uid: string, runToken: string, timeline: unknown, durMs: unknown, now: number) {
  const { run, contest } = await ownRun(store, uid, runToken);
  const pts = (Array.isArray(timeline) ? timeline : [])
    .slice(0, MAX_POINTS)
    .map((n) => Math.max(0, Math.min(10_000_000, Math.round(Number(n) || 0))));
  // The last point is always the verified score.
  if (pts.length) pts[pts.length - 1] = run.score ?? pts[pts.length - 1];
  const id = `${contest.id}_${uid}`;
  await store.run(async (tx) => {
    const cur = await tx.get<ReplayDoc>(`replays/${id}`);
    tx.set(`replays/${id}`, {
      contestId: contest.id,
      uid,
      gameId: run.gameId,
      score: run.score ?? 0,
      timeline: pts,
      durMs: Math.max(0, Math.min(MAX_POINTS * 1000, Math.round(Number(durMs) || pts.length * 1000))),
      video: cur?.video ?? null,
      at: now,
    } satisfies ReplayDoc as unknown as Record<string, unknown>);
  });
  return { ok: true };
}

/** The screen recording for a finished run. One per player per match. */
export async function saveVideo(store: Store, uid: string, runToken: string, bytes: Buffer, mime: string, now: number) {
  if (!videoStorage()) fail('recording_off', 503);
  const type = mime.split(';')[0].trim().toLowerCase();
  if (!MIMES.includes(type)) fail('bad_video');
  if (bytes.length > MAX_VIDEO_BYTES) fail('video_too_large', 413);
  if (!looksLikeVideo(bytes, type)) fail('bad_video');
  const { run, contest } = await ownRun(store, uid, runToken);
  const id = `${contest.id}_${uid}`;
  const existing = await store.get<ReplayDoc>(`replays/${id}`);
  if (existing?.video) fail('already_uploaded', 409);
  const key = `replays/${contest.id}/${uid}-${randomBytes(12).toString('hex')}.${type === 'video/mp4' ? 'mp4' : 'webm'}`;
  const url = await putVideo(key, bytes, type);
  await store.run(async (tx) => {
    const cur = await tx.get<ReplayDoc>(`replays/${id}`);
    tx.set(`replays/${id}`, {
      ...(cur ?? { contestId: contest.id, uid, gameId: run.gameId, score: run.score ?? 0, timeline: [], durMs: 0, at: now }),
      video: { key, url, bytes: bytes.length, mime: type },
    } as unknown as Record<string, unknown>);
  });
  return { ok: true };
}

// ------------------------------------------------------------------ viewing

/**
 * Replays + analytics for one match, for a player who was in it. Other players' runs appear
 * once the match has settled (never before you've both played).
 */
export async function viewReplays(store: Store, uid: string, contestId: string) {
  if (typeof contestId !== 'string' || contestId.length > 80) fail('not_found', 404);
  const c = (await store.get<ContestDoc>(P.contest(contestId))) ?? fail('not_found', 404);
  if (!c.players.includes(uid)) fail('not_found', 404);
  const settled = c.status === 'settled';
  const result = settled ? await store.get<{ standings: { uid: string; rank: number | null; score: number | null }[] }>(`results/${contestId}`) : null;
  const ids = settled ? c.players : [uid];
  const [docs, users] = await Promise.all([Promise.all(ids.map((p) => store.get<ReplayDoc>(`replays/${contestId}_${p}`))), Promise.all(ids.map((p) => store.get<UserDoc>(P.user(p))))]);
  const players = ids.map((p, i) => {
    const d = docs[i];
    const u = users[i];
    const st = result?.standings.find((s) => s.uid === p);
    return {
      uid: p,
      you: p === uid,
      username: u?.username ?? 'Player',
      avatar: u?.avatar ?? null,
      score: st?.score ?? d?.score ?? null,
      rank: st?.rank ?? null,
      timeline: d?.timeline ?? [],
      durMs: d?.durMs ?? 0,
      video: d?.video ? { url: d.video.url, mime: d.video.mime } : null,
    };
  });
  players.sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99) || Number(b.you) - Number(a.you));
  return { contestId, gameId: c.gameId, kind: c.kind, entry: c.entry, recordable: recordable(c), settled, players, waiting: settled ? 0 : Math.max(0, c.size - 1) };
}

/** Delete replays older than KEEP_DAYS (videos too). */
export async function sweepReplays(store: Store, now: number) {
  const old = await store.query<ReplayDoc>('replays', { where: [['at', '<', now - KEEP_DAYS * 86_400_000]], limit: 100 });
  for (const r of old) await dropVideo(r.data.video);
  if (old.length)
    await store.run(async (tx) => {
      for (const r of old) tx.del(r.path);
    });
  return old.length;
}
