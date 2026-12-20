import type { CoinImpactEvent } from './coinPhysics';

/**
 * 基于 Web Audio API 实时物理建模合成：
 * 1. 黄铜钱币撞击瓷盘：极短硬质敲击噪声瞬态 + 瓷盘清脆非谐波模态 + 铜钱高频金属泛音
 * 2. 铜钱互撞：明亮高频金属叮当声
 * 3. 瓷面滑行摩擦：双段带通滤波循环白噪，随贴盘滑行速度连续起伏
 */
export class CoinAudioEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private scrapeSource: AudioBufferSourceNode | null = null;
  private scrapeGain: GainNode | null = null;
  private scrapeFilterMain: BiquadFilterNode | null = null;
  private muted = false;
  private lastImpactTime: [number, number, number] = [0, 0, 0];

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted) {
      this.updateScrape(0);
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
        this.initSharedNodes();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  private initSharedNodes(): void {
    if (!this.ctx) return;

    // 预生成 1.5 秒白噪声缓冲，供敲击瞬态与连续瓷面摩擦复用
    const length = Math.floor(this.ctx.sampleRate * 1.5);
    const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i += 1) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;

    // 搭建连续瓷盘摩擦声链：循环白噪 -> 主/次带通滤波（瓷面细砂感）-> 平滑增益
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;

    const bandMain = this.ctx.createBiquadFilter();
    bandMain.type = 'bandpass';
    bandMain.frequency.value = 3400;
    bandMain.Q.value = 2.8;

    const bandAir = this.ctx.createBiquadFilter();
    bandAir.type = 'bandpass';
    bandAir.frequency.value = 7200;
    bandAir.Q.value = 4.2;

    const airGain = this.ctx.createGain();
    airGain.gain.value = 0.45;

    const masterGain = this.ctx.createGain();
    masterGain.gain.value = 0;

    source.connect(bandMain);
    source.connect(bandAir);
    bandMain.connect(masterGain);
    bandAir.connect(airGain);
    airGain.connect(masterGain);
    masterGain.connect(this.ctx.destination);
    source.start();

    this.scrapeSource = source;
    this.scrapeFilterMain = bandMain;
    this.scrapeGain = masterGain;
  }

  /** 实时更新铜钱在瓷盘上滑行/翻倒时的摩擦声强度 [0, 1] */
  updateScrape(intensity: number): void {
    if (!this.ctx || !this.scrapeGain || !this.scrapeFilterMain) return;
    const now = this.ctx.currentTime;
    const clamped = this.muted || this.ctx.state !== 'running' ? 0 : Math.max(0, Math.min(1, intensity));
    const targetGain = clamped > 0.03 ? clamped * 0.085 : 0;
    this.scrapeGain.gain.setTargetAtTime(targetGain, now, 0.025);
    // 滑行速度越快，瓷面擦音中心频率略微抬高
    const targetFreq = 2900 + clamped * 1650;
    this.scrapeFilterMain.frequency.setTargetAtTime(targetFreq, now, 0.03);
  }

  playImpact(event: CoinImpactEvent): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;

    const now = this.ctx.currentTime;
    // 保留极短间隔（22ms），允许连续细碎的“叮-哒-哒”拍平节奏自然响起
    if (now - this.lastImpactTime[event.coinIndex] < 0.022) {
      return;
    }
    this.lastImpactTime[event.coinIndex] = now;

    const intensity = Math.max(0.12, Math.min(1, event.intensity));
    // 三枚铜钱各自有微妙固有音高差，避免叠成单一电子音
    const coinPitch = 0.94 + event.coinIndex * 0.062 + (Math.random() - 0.5) * 0.028;

    if (event.kind === 'coin') {
      // 铜钱互撞：极短清脆碰撞点击 + 高频黄铜金属叮当
      this.synthTransientClick(now, intensity * 0.18, 5600, 0.008);
      this.synthPartials(
        now,
        intensity * 0.2,
        [
          { freq: 4920, weight: 0.55, decay: 0.14 },
          { freq: 7680, weight: 0.42, decay: 0.11 },
          { freq: 10850, weight: 0.26, decay: 0.075 },
        ],
        coinPitch,
      );
    } else {
      // 铜钱落瓷盘：
      // 1) 硬金属触硬瓷釉面的清脆瞬态冲击
      this.synthTransientClick(now, intensity * 0.28, 3800 + intensity * 1400, 0.011);
      // 2) 石瓷浅盘非谐波清脆瓷韵（略带微颤的玻璃/瓷器感）
      const dishPitch = 0.985 + (Math.random() - 0.5) * 0.03;
      this.synthPartials(
        now,
        intensity * 0.22,
        [
          { freq: 1460, weight: 0.52, decay: 0.16 },
          { freq: 2740, weight: 0.62, decay: 0.19 },
          { freq: 4390, weight: 0.36, decay: 0.13 },
          { freq: 6580, weight: 0.22, decay: 0.085 },
        ],
        dishPitch,
      );
      // 3) 铜钱本体高频金属余韵
      this.synthPartials(
        now,
        intensity * 0.16,
        [
          { freq: 5280, weight: 0.45, decay: 0.12 },
          { freq: 8340, weight: 0.32, decay: 0.09 },
        ],
        coinPitch,
      );
      // 4) 轻度厚重低频盘体底座顿感
      this.synthBodyTap(now, intensity * 0.2, 260 * dishPitch, 0.055);
    }
  }

  private synthTransientClick(
    startTime: number,
    volume: number,
    centerFreq: number,
    duration: number,
  ): void {
    if (!this.ctx || !this.noiseBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const offset = Math.random() * 0.8;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(centerFreq, startTime);
    filter.Q.setValueAtTime(1.6, startTime);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(volume, startTime);
    gain.gain.exponentialRampToValueAtTime(0.0008, startTime + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    src.start(startTime, offset, duration + 0.01);
  }

  private synthPartials(
    startTime: number,
    volume: number,
    partials: ReadonlyArray<{ freq: number; weight: number; decay: number }>,
    pitchShift: number,
  ): void {
    if (!this.ctx) return;
    const master = this.ctx.createGain();
    master.gain.setValueAtTime(volume, startTime);
    master.connect(this.ctx.destination);

    let maxDecay = 0.05;
    partials.forEach((p) => {
      if (!this.ctx) return;
      maxDecay = Math.max(maxDecay, p.decay);
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(p.freq * pitchShift, startTime);

      gain.gain.setValueAtTime(p.weight, startTime);
      gain.gain.exponentialRampToValueAtTime(0.0008, startTime + p.decay);

      osc.connect(gain);
      gain.connect(master);
      osc.start(startTime);
      osc.stop(startTime + p.decay + 0.015);
    });

    master.gain.setValueAtTime(volume, startTime + maxDecay + 0.02);
  }

  private synthBodyTap(
    startTime: number,
    volume: number,
    freq: number,
    decay: number,
  ): void {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, startTime);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.58, startTime + decay);

    gain.gain.setValueAtTime(volume, startTime);
    gain.gain.exponentialRampToValueAtTime(0.0008, startTime + decay);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(startTime);
    osc.stop(startTime + decay + 0.015);
  }

  dispose(): void {
    try {
      this.scrapeSource?.stop();
    } catch {
      // ignore if already stopped
    }
    this.scrapeSource = null;
    this.scrapeGain = null;
    this.scrapeFilterMain = null;
    this.noiseBuffer = null;
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
