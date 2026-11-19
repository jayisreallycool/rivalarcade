/**
 * Live 1v1 link between the two fighters of a room.
 *
 * Direct peer-to-peer first (WebRTC data channel — lowest delay). Connection setup (offer, answer,
 * network candidates) travels through the game server's versusSync channel. If a direct
 * connection can't be made within a few seconds (strict networks), the fight messages are relayed
 * through that same server channel instead — slower, but the match still happens.
 *
 * The host runs the fight; the guest sends its controls and draws the host's snapshots.
 */

export type LinkState = 'connecting' | 'p2p' | 'relay' | 'closed';
type Call = <T>(fn: string, args: Record<string, unknown>) => Promise<T>;
interface SyncReply {
  msgs: { n: number; d: Wire }[];
  last: number;
  seen: number | null;
}
type Wire = { k: 'offer' | 'answer'; sdp: string } | { k: 'ice'; c: RTCIceCandidateInit } | { k: 'm'; m: unknown[] } | { k: 'hi' };

const ICE: RTCIceServer[] = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }, { urls: 'stun:stun.cloudflare.com:3478' }];

export class VersusLink {
  state: LinkState = 'connecting';
  /** Seconds since we last heard from the opponent (any route). */
  silence = 0;
  private pc: RTCPeerConnection | null = null;
  private dc: RTCDataChannel | null = null;
  private since = 0;
  private outbox: Wire[] = [];
  private relayOut: unknown[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;
  private dead = false;
  private started = 0;
  private lastHeard = 0;
  private pendingIce: RTCIceCandidateInit[] = [];
  private remoteSet = false;

  constructor(
    private code: string,
    private host: boolean,
    private call: Call,
    private onMessage: (m: unknown) => void,
    private onState: (s: LinkState) => void,
    private opts: { relayAfterMs?: number; forceRelay?: boolean } = {},
  ) {}

  start() {
    this.started = Date.now();
    this.lastHeard = Date.now();
    if (!this.opts.forceRelay && typeof RTCPeerConnection !== 'undefined') {
      try {
        this.setupPeer();
      } catch {
        this.pc = null;
      }
    }
    this.outbox.push({ k: 'hi' });
    void this.poll();
  }

  /** Send one fight message (batched per frame by the caller). */
  send(m: unknown) {
    if (this.state === 'closed') return;
    if (this.state === 'p2p' && this.dc?.readyState === 'open') {
      try {
        this.dc.send(JSON.stringify(m));
        return;
      } catch {
        /* fall through to the relay */
      }
    }
    if (this.state === 'relay' || this.state === 'connecting') {
      this.relayOut.push(m);
      if (this.relayOut.length > 30) this.relayOut.splice(0, this.relayOut.length - 30);
    }
  }

  close() {
    this.dead = true;
    this.state = 'closed';
    if (this.timer) clearTimeout(this.timer);
    try {
      this.dc?.close();
      this.pc?.close();
    } catch {
      /* already closed */
    }
  }

  tick() {
    this.silence = (Date.now() - this.lastHeard) / 1000;
  }

  private heard() {
    this.lastHeard = Date.now();
  }

  private setState(s: LinkState) {
    if (this.state === s || this.state === 'closed') return;
    this.state = s;
    this.onState(s);
  }

  private setupPeer() {
    const pc = new RTCPeerConnection({ iceServers: ICE });
    this.pc = pc;
    pc.onicecandidate = (e) => {
      if (e.candidate) this.outbox.push({ k: 'ice', c: e.candidate.toJSON() });
    };
    const bind = (dc: RTCDataChannel) => {
      this.dc = dc;
      dc.onopen = () => {
        this.heard();
        this.setState('p2p');
      };
      dc.onmessage = (e) => {
        this.heard();
        try {
          this.onMessage(JSON.parse(String(e.data)));
        } catch {
          /* bad packet */
        }
      };
      dc.onclose = () => {
        if (!this.dead && this.state === 'p2p') this.setState('relay');
      };
    };
    if (this.host) {
      bind(pc.createDataChannel('fight', { ordered: true }));
      void (async () => {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        this.outbox.push({ k: 'offer', sdp: offer.sdp ?? '' });
      })();
    } else pc.ondatachannel = (e) => bind(e.channel);
    pc.onconnectionstatechange = () => {
      if ((pc.connectionState === 'failed' || pc.connectionState === 'disconnected') && this.state === 'p2p') this.setState('relay');
    };
  }

  private async onWire(w: Wire) {
    const pc = this.pc;
    if (w.k === 'm') {
      for (const m of w.m) this.onMessage(m);
      return;
    }
    if (w.k === 'hi' || !pc) return;
    try {
      if (w.k === 'offer' && !this.host) {
        await pc.setRemoteDescription({ type: 'offer', sdp: w.sdp });
        this.remoteSet = true;
        const ans = await pc.createAnswer();
        await pc.setLocalDescription(ans);
        this.outbox.push({ k: 'answer', sdp: ans.sdp ?? '' });
      } else if (w.k === 'answer' && this.host) {
        await pc.setRemoteDescription({ type: 'answer', sdp: w.sdp });
        this.remoteSet = true;
      } else if (w.k === 'ice') {
        if (!this.remoteSet) this.pendingIce.push(w.c);
        else await pc.addIceCandidate(w.c).catch(() => {});
      }
      if (this.remoteSet && this.pendingIce.length) {
        const list = this.pendingIce.splice(0);
        for (const c of list) await pc.addIceCandidate(c).catch(() => {});
      }
    } catch {
      /* setup failed: the relay takes over */
    }
  }

  private async poll() {
    if (this.dead) return;
    // no direct connection in time → relay the fight through the server
    if (this.state === 'connecting' && Date.now() - this.started > (this.opts.forceRelay ? 0 : (this.opts.relayAfterMs ?? 7000))) this.setState('relay');
    const out = this.outbox.splice(0);
    if (this.state === 'relay' && this.relayOut.length) out.push({ k: 'm', m: this.relayOut.splice(0) });
    try {
      const r = await this.call<SyncReply>('versusSync', { code: this.code, out, since: this.since });
      this.since = Math.max(this.since, r.last);
      if (r.msgs.length) this.heard();
      // the server also tells us how long since they last checked in
      if (r.seen != null && r.seen < 3000 && this.state !== 'p2p') this.heard();
      for (const m of r.msgs) await this.onWire(m.d);
    } catch {
      // keep what we couldn't send
      this.outbox.unshift(...out.filter((w) => w.k !== 'm'));
    }
    if (this.dead) return;
    const wait = this.state === 'relay' ? 90 : this.state === 'p2p' ? 2500 : 350;
    this.timer = setTimeout(() => void this.poll(), wait);
  }
}
