'use client';

import { frameTaps } from '../engine/frame-tap';
import { userStore } from '../user-store';

let videoOn: Promise<boolean> | null = null;
/** Whether this deployment stores replay videos (asked once per page load). */
export function replayVideoEnabled() {
  return (videoOn ??= userStore
    .social<{ video: boolean }>('replayConfig')
    .then((r) => r.video)
    .catch(() => false));
}

/**
 * Records a coin match on the player's device, Triumph-style:
 *  - a small video of the game screen (portrait, ~360 px wide, 15 fps, low bitrate) with the
 *    score, game name and player burned in, made by copying each drawn 3D frame into a little
 *    canvas and encoding that with MediaRecorder;
 *  - the score once a second (the timeline behind the analytics chart).
 * Phones that can't record video still send the timeline. Recording never blocks or slows the
 * game: frames are copied at most 15 times a second and any failure just stops the video.
 */
const FPS = 15;
const WIDTH = 360;
const BITRATE = 220_000;
export const MAX_BYTES = 4_000_000;

export function canRecordVideo() {
  return typeof window !== 'undefined' && typeof MediaRecorder !== 'undefined' && typeof HTMLCanvasElement !== 'undefined' && 'captureStream' in HTMLCanvasElement.prototype && !!pickMime();
}

function pickMime() {
  if (typeof MediaRecorder === 'undefined') return null;
  // MP4 first: it plays everywhere, including iPhones.
  for (const m of ['video/mp4;codecs=avc1.42E01E', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm']) {
    try {
      if (MediaRecorder.isTypeSupported(m)) return m;
    } catch {
      /* keep looking */
    }
  }
  return null;
}

export interface Recording {
  video: Blob | null;
  mime: string | null;
  timeline: number[];
  durMs: number;
}

export class MatchRecorder {
  private timeline: number[] = [];
  private score = 0;
  private t0 = 0;
  private sampler: ReturnType<typeof setInterval> | null = null;
  private rec: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private bytes = 0;
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private lastDraw = 0;
  private stopped = false;
  private mime: string | null = null;
  private readonly tap = (src: HTMLCanvasElement) => this.draw(src);

  constructor(
    private label: { game: string; player: string; accent: string },
    private wantVideo: boolean,
  ) {}

  /** Video storage is off on this deployment: keep the timeline only. */
  disableVideo() {
    this.wantVideo = false;
    this.endVideo();
    this.chunks = [];
  }

  start() {
    if (this.t0) return;
    this.t0 = performance.now();
    this.timeline = [0];
    this.sampler = setInterval(() => this.timeline.length < 600 && this.timeline.push(this.score), 1000);
    if (!this.wantVideo || !canRecordVideo()) return;
    try {
      this.mime = pickMime();
      this.canvas = document.createElement('canvas');
      this.canvas.width = WIDTH;
      this.canvas.height = Math.round(WIDTH * Math.min(2.2, Math.max(1.2, window.innerHeight / Math.max(1, window.innerWidth))) / 2) * 2;
      this.ctx = this.canvas.getContext('2d', { alpha: false });
      if (!this.ctx) return;
      this.ctx.fillStyle = '#000';
      this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
      const stream = this.canvas.captureStream(FPS);
      this.rec = new MediaRecorder(stream, { mimeType: this.mime!, videoBitsPerSecond: BITRATE });
      this.rec.ondataavailable = (e) => {
        if (!e.data.size) return;
        this.chunks.push(e.data);
        this.bytes += e.data.size;
        if (this.bytes > MAX_BYTES * 0.92) this.endVideo(); // long run: keep what fits
      };
      this.rec.start(1000);
      frameTaps.add(this.tap);
    } catch {
      this.endVideo();
      this.rec = null;
    }
  }

  setScore(n: number) {
    this.score = n;
  }

  private draw(src: HTMLCanvasElement) {
    const now = performance.now();
    if (!this.ctx || !this.canvas || now - this.lastDraw < 1000 / FPS - 4) return;
    this.lastDraw = now;
    const c = this.ctx;
    const W = this.canvas.width;
    const H = this.canvas.height;
    // Cover-fit the game frame.
    const s = Math.max(W / src.width, H / src.height);
    const w = src.width * s;
    const h = src.height * s;
    c.drawImage(src, (W - w) / 2, (H - h) / 2, w, h);
    // HUD burned into the video: game, player, score, time.
    const g = c.createLinearGradient(0, 0, 0, 64);
    g.addColorStop(0, 'rgba(0,0,0,0.75)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, W, 64);
    c.textBaseline = 'top';
    c.font = '700 11px system-ui, sans-serif';
    c.fillStyle = this.label.accent;
    c.fillText(this.label.game.toUpperCase(), 10, 8);
    c.fillStyle = 'rgba(255,255,255,0.85)';
    c.fillText(this.label.player, 10, 24);
    c.font = '900 26px system-ui, sans-serif';
    c.textAlign = 'right';
    c.fillStyle = '#fff';
    c.fillText(this.score.toLocaleString(), W - 10, 6);
    c.font = '700 10px system-ui, sans-serif';
    c.fillStyle = 'rgba(255,255,255,0.6)';
    const sec = Math.floor((now - this.t0) / 1000);
    c.fillText(`${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`, W - 10, 36);
    c.textAlign = 'left';
  }

  private endVideo() {
    frameTaps.delete(this.tap);
    try {
      if (this.rec && this.rec.state !== 'inactive') this.rec.stop();
    } catch {
      /* already stopped */
    }
  }

  /** Stop and hand back the recording. Safe to call more than once. */
  async stop(): Promise<Recording> {
    if (this.sampler) clearInterval(this.sampler);
    this.sampler = null;
    const durMs = Math.round(performance.now() - this.t0);
    if (!this.stopped) {
      this.stopped = true;
      this.timeline.push(this.score);
    }
    const rec = this.rec;
    if (rec && rec.state !== 'inactive') {
      await new Promise<void>((resolve) => {
        rec.addEventListener('stop', () => resolve(), { once: true });
        this.endVideo();
        setTimeout(resolve, 2500);
      });
    } else this.endVideo();
    const type = (this.mime ?? '').split(';')[0] || null;
    const video = this.chunks.length && type ? new Blob(this.chunks, { type }) : null;
    return { video: video && video.size <= MAX_BYTES ? video : null, mime: type, timeline: this.timeline, durMs };
  }

  /** Abandon without returning anything (player left the match). */
  cancel() {
    if (this.sampler) clearInterval(this.sampler);
    this.endVideo();
    this.chunks = [];
  }
}

/** Send a finished recording: the timeline always, the video when there is one. Never throws. */
export async function uploadRecording(runToken: string, r: Recording, token: string | null) {
  const auth: Record<string, string> = token ? { authorization: `Bearer ${token}` } : {};
  try {
    await fetch('/api/rpc', { method: 'POST', headers: { 'content-type': 'application/json', ...auth }, body: JSON.stringify({ fn: 'replayTimeline', args: { runToken, timeline: r.timeline, durMs: r.durMs } }) });
  } catch {
    /* analytics only */
  }
  if (!r.video || !r.mime) return false;
  try {
    const res = await fetch('/api/replay/upload', { method: 'POST', headers: { 'content-type': r.mime, 'x-run-token': runToken, ...auth }, body: r.video });
    return res.ok;
  } catch {
    return false;
  }
}
