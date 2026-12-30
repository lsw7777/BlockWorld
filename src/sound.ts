import type { BlockId } from './blocks.ts';
import type { ItemId } from './gameplay.ts';
import { miningTool } from './mining.ts';

const VOLUME_KEY = 'blockworld.mining-volume.v1';

export function readSoundVolume(): number {
  try {
    const stored = localStorage.getItem(VOLUME_KEY);
    if (stored === null) return 0.42;
    const value = Number(stored);
    return Number.isFinite(value) && value >= 0 && value <= 1 ? value : 0.42;
  } catch (error) {
    console.error('读取音效音量失败。', error);
    return 0.42;
  }
}

export function storeSoundVolume(value: number): void {
  try {
    localStorage.setItem(VOLUME_KEY, String(value));
  } catch (error) {
    console.error('保存音效音量失败。', error);
  }
}

export class MiningSounds {
  private context: AudioContext | null = null;
  private volume = readSoundVolume();

  getVolume(): number {
    return this.volume;
  }

  setVolume(value: number): void {
    this.volume = Math.max(0, Math.min(1, value));
  }

  unlock(): void {
    if (!this.context) {
      const AudioContextConstructor = window.AudioContext;
      if (!AudioContextConstructor) return;
      this.context = new AudioContextConstructor();
    }
    if (this.context.state === 'suspended') {
      void this.context.resume().catch((error: unknown) => console.error('启动挖掘音效失败。', error));
    }
  }

  play(block: BlockId, item: ItemId | null, breaking = false): void {
    if (this.volume <= 0 || !this.context || this.context.state !== 'running') return;
    const context = this.context;
    const now = context.currentTime;
    const tool = miningTool(item);
    const profile = this.profile(block);
    const duration = breaking ? 0.13 : 0.072;
    const noise = context.createBufferSource();
    const samples = Math.ceil(context.sampleRate * duration);
    const buffer = context.createBuffer(1, samples, context.sampleRate);
    const channel = buffer.getChannelData(0);
    for (let index = 0; index < samples; index += 1) {
      const envelope = 1 - index / samples;
      channel[index] = (Math.random() * 2 - 1) * envelope;
    }
    noise.buffer = buffer;
    noise.playbackRate.setValueAtTime(0.82 + Math.random() * 0.34, now);
    const filter = context.createBiquadFilter();
    filter.type = profile.filter;
    filter.frequency.setValueAtTime(profile.frequency * (tool ? 1.1 : 0.8), now);
    const noiseGain = context.createGain();
    noiseGain.gain.setValueAtTime(0.0001, now);
    noiseGain.gain.exponentialRampToValueAtTime(this.volume * (breaking ? 0.58 : 0.3), now + 0.008);
    noiseGain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    noise.connect(filter).connect(noiseGain).connect(context.destination);
    noise.onended = () => { noise.disconnect(); filter.disconnect(); noiseGain.disconnect(); };
    noise.start(now);
    noise.stop(now + duration);

    const tone = context.createOscillator();
    const toneGain = context.createGain();
    tone.type = tool?.kind === 'pickaxe' || tool?.kind === 'sword' ? 'triangle' : 'sine';
    const pitch = profile.pitch * (tool?.material === 'stone' ? 1.25 : tool?.kind === 'shovel' ? 0.78 : 1);
    tone.frequency.setValueAtTime(pitch * (breaking ? 0.78 : 1), now);
    tone.frequency.exponentialRampToValueAtTime(Math.max(45, pitch * (breaking ? 0.48 : 0.7)), now + duration);
    toneGain.gain.setValueAtTime(0.0001, now);
    toneGain.gain.exponentialRampToValueAtTime(this.volume * (breaking ? 0.24 : 0.15), now + 0.006);
    toneGain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    tone.connect(toneGain).connect(context.destination);
    tone.onended = () => { tone.disconnect(); toneGain.disconnect(); };
    tone.start(now);
    tone.stop(now + duration);
  }

  private profile(block: BlockId): { filter: BiquadFilterType; frequency: number; pitch: number } {
    if (block === 8) return { filter: 'highpass', frequency: 6200, pitch: 980 };
    if (block === 9) return { filter: 'bandpass', frequency: 1350, pitch: 480 };
    if (block === 4 || block === 1 || block === 2 || block === 6) return { filter: 'lowpass', frequency: 2100, pitch: 250 };
    if (block === 5) return { filter: 'bandpass', frequency: 3300, pitch: 360 };
    return { filter: 'lowpass', frequency: 2900, pitch: 190 };
  }
}
