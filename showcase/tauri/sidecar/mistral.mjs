// Mistral La Plateforme (api.mistral.ai) for Jarvis — fork addition (same AGPL-3.0 as the repo).
//
// Chat models: a catalog for the provider cards, plus a one-call OpenAI-compatible helper.
// Spoken replies: a Voxtral TTS voice with the same shape as GeminiVoice, so speaker.mjs can use it.
//
// Two ways in:
// 1. Provider card: add 'mistral' to @kenkaiiii/gg-core's provider list (one api-key entry, models from
//    MISTRAL_MODELS below). providers.mjs already links the key page (console.mistral.ai) and reads this
//    catalog for image support (seesImages).
// 2. No package change: use the app's custom-endpoint provider with address https://api.mistral.ai/v1,
//    model mistral-large-latest and your MISTRAL_API_KEY. mistralChat() below is the call shape it makes.
import { plain } from './gemini.mjs';

export const MISTRAL_API = 'https://api.mistral.ai/v1';

// Chat models offered on the Mistral card. supportsImages matters: Jarvis reads screenshots, so a model
// that can't see images is never offered (same rule as providers.mjs seesImages). All of these have
// tool calling and 128k+ context, which the README lists as the requirements.
export const MISTRAL_MODELS = [
  { id: 'mistral-large-latest', name: 'Mistral Large', supportsImages: true },
  { id: 'pixtral-large-latest', name: 'Pixtral Large', supportsImages: true },
  { id: 'mistral-small-latest', name: 'Mistral Small', supportsImages: false },
  { id: 'codestral-latest', name: 'Codestral', supportsImages: false },
];
export const MISTRAL_DEFAULT_MODEL = 'mistral-large-latest';

/** Is the key good? Never throws. Same answer shape as fishAccount / geminiAccount. */
export async function mistralAccount(key, { fetchImpl = fetch, timeout = 6000 } = {}) {
  try {
    const r = await fetchImpl(`${MISTRAL_API}/models`, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(timeout) });
    if (r.status === 401 || r.status === 403) return { ok: false, reason: 'key' };
    if (!r.ok) return { ok: false, reason: 'network' };
    return { ok: true, credit: null }; // La Plateforme bills per token; there is no credit balance to read
  } catch {
    return { ok: false, reason: 'network' };
  }
}

/** One OpenAI-compatible chat call — the shape the custom-endpoint provider and gg-ai adapters make. */
export async function mistralChat({ key, model = MISTRAL_DEFAULT_MODEL, messages, tools, fetchImpl = fetch, timeout = 60000 }) {
  const r = await fetchImpl(`${MISTRAL_API}/chat/completions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify({ model, messages, ...(tools?.length ? { tools, tool_choice: 'auto' } : {}) }),
    signal: AbortSignal.timeout(timeout),
  });
  if (!r.ok) {
    const msg = (await r.text().catch(() => '')).match(/"message"\s*:\s*"((?:\\.|[^"\\])*)"/)?.[1];
    throw Object.assign(new Error(`Mistral: ${msg ?? `error ${r.status}`}`), { status: r.status });
  }
  const j = await r.json();
  const choice = j.choices?.[0];
  return {
    text: choice?.message?.content ?? '',
    toolCalls: (choice?.message?.tool_calls ?? []).map((t) => ({ id: t.id, name: t.function?.name, args: t.function?.arguments })),
  };
}

// --- Voxtral voice (spoken replies) ---------------------------------------------------
// Voxtral Speech (TTS) on La Plateforme: POST /audio/speech, one request per sentence (no live socket), WAV back.
export const VOXTRAL_TTS_MODEL = 'voxtral-mini-tts-3-0';
export const VOXTRAL_MODELS = [VOXTRAL_TTS_MODEL];
export const VOXTRAL_RATE = 24000; // Voxtral speaks 24 kHz 16-bit mono PCM inside the WAV
// The prebuilt voices (Voxtral launch, Oct 2026); any voice id your workspace has also works.
export const VOXTRAL_VOICES = [
  { id: 'sarah', style: 'Warm' },
  { id: 'james', style: 'Steady' },
];
export const VOXTRAL_DEFAULT_VOICE = 'sarah';

// WAV (RIFF) → raw PCM. Voxtral returns a plain PCM WAV, so this is enough; anything else is passed through.
export function wavToPcm(buf) {
  if (buf.length < 44 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') return buf;
  let off = 12, fmt = null, data = null;
  while (off + 8 <= buf.length) {
    const id = buf.toString('ascii', off, off + 4), size = buf.readUInt32LE(off + 4);
    if (id === 'fmt ') fmt = { audioFormat: buf.readUInt16LE(off + 8), channels: buf.readUInt16LE(off + 10), rate: buf.readUInt32LE(off + 12) };
    if (id === 'data') { data = buf.subarray(off + 8, off + 8 + size); break; }
    off += 8 + size + (size % 2);
  }
  if (!data) return buf;
  if (fmt && fmt.audioFormat !== 1) throw new Error('Voxtral sent a non-PCM WAV');
  return data;
}

/**
 * One reply's Voxtral voice. Same shape as GeminiVoice: say() per sentence, then end(); abort() stops at once.
 * Each sentence is its own POST (first audio in ~1-2 s), a couple at a time, handed on strictly in order.
 * onAudio(Uint8Array) gets PCM; onEnd() once after the last sentence; onError(err) instead of onEnd on failure
 * (heard = whether any audio had arrived; status = the HTTP status, if there was one).
 */
export class VoxtralVoice {
  constructor({ key, voice = VOXTRAL_DEFAULT_VOICE, model = VOXTRAL_TTS_MODEL, fetchImpl = fetch, onAudio, onEnd, onError, audioTimeout = 15000, maxInFlight = 2 }) {
    Object.assign(this, { key, voice, model, fetchImpl, onAudio, onEnd, onError, audioTimeout, maxInFlight });
    this.jobs = []; // one per sentence, in the order said: { text, style, pcm, state: waiting → running → done, timer }
    this.head = 0; // the sentence whose audio is being handed on now
    this.state = 'open'; // open → ending → done
    this.heard = false;
    this.stopper = new AbortController();
  }

  open() { return this; } // nothing to connect ahead of time

  say(text) {
    if (this.state !== 'open') return;
    const p = plain(text); // strips Fish-style cues the same way GeminiVoice does
    if (!/[\p{L}\p{N}]/u.test(p.text.replace(/<[^>]*>/g, ''))) return; // nothing to say ("…", a lone cue): asking would get no audio and fail the reply
    this.jobs.push({ ...p, pcm: null, state: 'waiting', timer: null });
    this.pump();
  }

  end() {
    if (this.state !== 'open') return;
    this.state = 'ending';
    this.drain();
  }

  abort() { this.close(); }

  // Start the sentences that are waiting, up to the limit.
  pump() {
    let running = this.jobs.filter((j) => j.state === 'running').length;
    for (const j of this.jobs) {
      if (running >= this.maxInFlight) break;
      if (j.state === 'waiting') { running++; this.run(j); }
    }
  }

  async run(job) {
    job.state = 'running';
    job.timer = setTimeout(() => this.fail(new Error('Voxtral stopped sending audio')), this.audioTimeout);
    try {
      const r = await this.fetchImpl(`${MISTRAL_API}/audio/speech`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${this.key}`, 'content-type': 'application/json' },
        body: JSON.stringify({ model: this.model, input: job.text, voice: this.voice }),
        signal: this.stopper.signal,
      });
      if (!r.ok) {
        const msg = (await r.text().catch(() => '')).match(/"message"\s*:\s*"((?:\\.|[^"\\])*)"/)?.[1];
        throw Object.assign(new Error(r.status === 429 ? 'Mistral is rate limiting' : `Mistral: ${msg ?? `error ${r.status}`}`), { status: r.status });
      }
      const pcm = wavToPcm(Buffer.from(await r.arrayBuffer()));
      clearTimeout(job.timer);
      job.pcm = pcm;
      job.state = 'done';
      this.pump();
      this.drain();
    } catch (e) {
      clearTimeout(job.timer);
      this.fail(e);
    }
  }

  // Hand on what's ready, in the order said; a sentence still being made holds back the ones after it.
  drain() {
    while (this.state !== 'done' && this.head < this.jobs.length) {
      const j = this.jobs[this.head];
      if (j.pcm) { this.heard = true; this.onAudio?.(j.pcm); j.pcm = null; }
      if (j.state !== 'done') return;
      this.head++;
    }
    if (this.state === 'ending') { this.close(); this.onEnd?.(); }
  }

  close() {
    if (this.state === 'done') return;
    this.state = 'done';
    for (const j of this.jobs) if (j.timer) clearTimeout(j.timer);
    this.stopper.abort();
  }

  fail(err) {
    if (this.state === 'done') return;
    this.close();
    err.heard = this.heard;
    this.onError?.(err);
  }
}
