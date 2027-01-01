// Speaking live: the microphone's sound goes to the speakers as it is heard (talk.py passes it on). Nothing is recorded.

import { CRError, ERR, defineModule } from "../core/contracts.js";

const RATE = 24000;
const PIECE = 960; // 40 ms

// Runs beside the page: turns what the microphone hears into 16 bit pieces.
const WORKLET = `registerProcessor("cr-talk", class extends AudioWorkletProcessor {
  constructor() { super(); this.out = new Int16Array(${PIECE}); this.n = 0; this.top = 0; }
  process([[heard]]) {
    if (heard) for (const v of heard) {
      const s = Math.max(-1, Math.min(1, v));
      this.top = Math.max(this.top, Math.abs(s));
      this.out[this.n++] = s * 32767;
      if (this.n === ${PIECE}) { this.port.postMessage({ piece: this.out.slice().buffer, top: this.top }); this.n = 0; this.top = 0; }
    }
    return true;
  }
});`;

export default defineModule({
  id: "talk",
  kind: "service",
  description: "Speaks live through the speakers, from this device's microphone.",
  provides: ["talk.can", "talk.start", "talk.stop"],
  requires: ["ha.subscribe", "ha.sendBinary"],
  emits: ["talk.changed"],
  create(ctx) {
    let now = null; // {speakers, stream, audio, unsubscribe, state}
    const say = (change) => ctx.emit("talk.changed", now ? { ...Object.assign(now.state, change) } : { on: false, ...change });
    const can = () => (navigator.mediaDevices?.getUserMedia ? { can: true } : { can: false, why: window.isSecureContext ? "no_microphone" : "not_secure" });

    const stop = async (change = {}) => {
      const was = now;
      now = null;
      if (!was) return;
      for (const track of was.stream?.getTracks() ?? []) track.stop();
      was.audio?.close().catch(() => {});
      say(change);
      await was.unsubscribe?.();
    };

    const start = async ({ speakers, volume = null, resume = [] } = {}) => {
      if (!Array.isArray(speakers) || !speakers.length) throw new CRError(ERR.INVALID, "talk.start needs speakers");
      if (now) await stop();
      if (!can().can) throw new CRError(ERR.UNAVAILABLE, "A browser only gives a page its microphone over https");
      const mine = (now = { state: { on: true, speakers, listening: 0, failed: [], level: 0 } });
      const gone = () => now !== mine;
      try {
        mine.stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
        if (gone()) return void mine.stream.getTracks().forEach((t) => t.stop());
        mine.audio = new AudioContext({ sampleRate: RATE, latencyHint: "interactive" });
        const url = URL.createObjectURL(new Blob([WORKLET], { type: "text/javascript" }));
        await mine.audio.audioWorklet.addModule(url).finally(() => URL.revokeObjectURL(url));
        await mine.audio.resume();
        const node = new AudioWorkletNode(mine.audio, "cr-talk", { numberOfOutputs: 0 });
        mine.audio.createMediaStreamSource(mine.stream).connect(node);
        let handler = null;
        node.port.onmessage = ({ data }) => {
          if (gone() || handler === null) return;
          const message = new Uint8Array(data.piece.byteLength + 1);
          message[0] = handler;
          message.set(new Uint8Array(data.piece), 1);
          ctx.request("ha.sendBinary", { data: message }).catch(() => {});
          mine.loud = Math.max(mine.loud ?? 0, data.top);
          if (Date.now() - (mine.told ?? 0) > 120) {
            mine.told = Date.now();
            say({ level: mine.loud });
            mine.loud = 0;
          }
        };
        mine.stream.getTracks()[0].addEventListener("ended", () => !gone() && stop({ why: "microphone" }));
        const { unsubscribe } = await ctx.request(
          "ha.subscribe",
          {
            message: { type: "control_room/talk/start", speakers, rate: RATE, resume, ...(volume !== null && { volume }) },
            onMessage: (event) => {
              if (gone()) return;
              if (event.handler) handler = event.handler;
              if (event.listening !== undefined) say({ listening: event.listening });
              if (event.failed) say({ failed: [...mine.state.failed, event.failed] });
              if (event.over) stop({ why: event.over });
            },
          },
          { timeout: 20000 },
        );
        mine.unsubscribe = unsubscribe;
        if (gone()) return void unsubscribe();
        say({});
      } catch (err) {
        if (!gone()) await stop();
        throw err?.name === "NotAllowedError" ? new CRError(ERR.UNAVAILABLE, "This browser wasn't allowed to use the microphone") : err;
      }
    };
    return { actions: { "talk.can": can, "talk.start": start, "talk.stop": () => stop() } };
  },
});
