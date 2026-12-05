/**
 * Client-side Web Audio utilities for Gemini Live API (16kHz PCM input / 24kHz PCM gapless output)
 * and Gemini 3.8 TTS WAV playback, with real-time RMS level extraction for the acoustic orb.
 */

function floatToInt16Base64(float32: Float32Array): string {
  const int16 = new Int16Array(float32.length);
  for (let i = 0; i < float32.length; i++) {
    const clamped = Math.max(-1, Math.min(1, float32[i]));
    int16[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
  }
  const bytes = new Uint8Array(int16.buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function downsampleTo16k(input: Float32Array, sourceRate: number): Float32Array {
  if (sourceRate === 16000) return input;
  const ratio = sourceRate / 16000;
  const outputLength = Math.floor(input.length / ratio);
  const output = new Float32Array(outputLength);
  for (let i = 0; i < outputLength; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(input.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    const count = Math.max(1, end - start);
    for (let j = start; j < end; j++) {
      sum += input[j];
    }
    output[i] = sum / count;
  }
  return output;
}

function computeRms(samples: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < samples.length; i++) {
    sum += samples[i] * samples[i];
  }
  return Math.sqrt(sum / Math.max(1, samples.length));
}

function base64Pcm24kToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const sampleCount = Math.floor(bytes.byteLength / 2);
  const view = new DataView(bytes.buffer, bytes.byteOffset, sampleCount * 2);
  const float32 = new Float32Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    float32[i] = view.getInt16(i * 2, true) / 32768;
  }
  return float32;
}

export class PcmPlayer24k {
  private ctx: AudioContext | null = null;
  private nextStartTime = 0;
  private activeSources = new Set<AudioBufferSourceNode>();
  private analyser: AnalyserNode | null = null;
  private rafId: number | null = null;
  private onLevel?: (level: number) => void;
  private onPlayingChange?: (playing: boolean) => void;
  private isPlaying = false;

  constructor(opts?: {
    onLevel?: (level: number) => void;
    onPlayingChange?: (playing: boolean) => void;
  }) {
    this.onLevel = opts?.onLevel;
    this.onPlayingChange = opts?.onPlayingChange;
  }

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx({ sampleRate: 24000 });
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 256;
      this.analyser.connect(this.ctx.destination);
      this.startMeter();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private startMeter() {
    if (this.rafId !== null) return;
    const data = new Float32Array(128);
    const tick = () => {
      if (this.analyser && this.activeSources.size > 0) {
        this.analyser.getFloatTimeDomainData(data);
        const rms = Math.min(1, computeRms(data) * 4.5);
        this.onLevel?.(rms);
      } else {
        this.onLevel?.(0);
      }
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  public enqueue(base64Pcm: string) {
    const ctx = this.ensureContext();
    const samples = base64Pcm24kToFloat32(base64Pcm);
    if (samples.length === 0) return;

    const buffer = ctx.createBuffer(1, samples.length, 24000);
    buffer.getChannelData(0).set(samples);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(this.analyser || ctx.destination);

    const now = ctx.currentTime;
    const startAt = Math.max(now + 0.02, this.nextStartTime);
    source.start(startAt);
    this.nextStartTime = startAt + buffer.duration;

    this.activeSources.add(source);
    if (!this.isPlaying) {
      this.isPlaying = true;
      this.onPlayingChange?.(true);
    }

    source.onended = () => {
      this.activeSources.delete(source);
      if (this.activeSources.size === 0 && this.isPlaying) {
        this.isPlaying = false;
        this.onPlayingChange?.(false);
      }
    };
  }

  public interrupt() {
    for (const src of this.activeSources) {
      try {
        src.stop();
      } catch {
        // already stopped
      }
    }
    this.activeSources.clear();
    if (this.ctx) {
      this.nextStartTime = this.ctx.currentTime;
    }
    if (this.isPlaying) {
      this.isPlaying = false;
      this.onPlayingChange?.(false);
    }
    this.onLevel?.(0);
  }

  public dispose() {
    this.interrupt();
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
      this.analyser = null;
    }
  }
}

export class MicPcmCapture16k {
  private ctx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private processor: ScriptProcessorNode | null = null;
  private muted = false;

  private consecutiveSpeechFrames = 0;

  public async start(opts: {
    deviceId?: string;
    noiseSuppression: boolean;
    echoCancellation: boolean;
    onChunk: (base64Pcm: string) => void;
    onLevel: (level: number) => void;
    onSpeechStart?: () => void;
  }) {
    const audioConstraints: MediaTrackConstraints = {
      channelCount: 1,
      noiseSuppression: opts.noiseSuppression,
      echoCancellation: opts.echoCancellation,
      autoGainControl: true,
    };
    if (opts.deviceId) {
      audioConstraints.deviceId = { exact: opts.deviceId };
    }

    this.stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints });
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    this.ctx = new AudioCtx({ sampleRate: 16000 });
    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }

    this.source = this.ctx.createMediaStreamSource(this.stream);
    this.processor = this.ctx.createScriptProcessor(4096, 1, 1);

    const silentGain = this.ctx.createGain();
    silentGain.gain.value = 0;

    this.processor.onaudioprocess = (e) => {
      if (this.muted || !this.ctx) {
        this.consecutiveSpeechFrames = 0;
        opts.onLevel(0);
        return;
      }
      const raw = e.inputBuffer.getChannelData(0);
      const downsampled = downsampleTo16k(raw, this.ctx.sampleRate);
      const rms = Math.min(1, computeRms(downsampled) * 6);
      if (rms > 0.19) {
        this.consecutiveSpeechFrames += 1;
        if (this.consecutiveSpeechFrames === 2) {
          opts.onSpeechStart?.();
        }
      } else {
        this.consecutiveSpeechFrames = 0;
      }
      opts.onLevel(rms);
      const base64 = floatToInt16Base64(downsampled);
      opts.onChunk(base64);
    };

    this.source.connect(this.processor);
    this.processor.connect(silentGain);
    silentGain.connect(this.ctx.destination);
  }

  public setMuted(muted: boolean) {
    this.muted = muted;
    if (this.stream) {
      this.stream.getAudioTracks().forEach((t) => {
        t.enabled = !muted;
      });
    }
  }

  public stop() {
    if (this.processor) {
      this.processor.onaudioprocess = null;
      try {
        this.processor.disconnect();
      } catch {
        // ignore
      }
      this.processor = null;
    }
    if (this.source) {
      try {
        this.source.disconnect();
      } catch {
        // ignore
      }
      this.source = null;
    }
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}

export async function playWavBase64(
  base64Wav: string,
  onStart?: () => void,
  onEnd?: () => void,
): Promise<HTMLAudioElement> {
  const audio = new Audio(`data:audio/wav;base64,${base64Wav}`);
  audio.onended = () => onEnd?.();
  audio.onerror = () => onEnd?.();
  onStart?.();
  await audio.play();
  return audio;
}
