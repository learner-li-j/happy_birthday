/**
 * 音频管理模块
 * 负责背景音乐循环播放、一次性音效、静音控制，并兼容微信自动播放限制。
 * 优先使用 assets/ 目录下的音频文件；缺失时自动使用 Web Audio API 合成。
 */

import { CONFIG } from '../config.js';

/**
 * 音频管理器
 */
export class AudioManager {
  constructor() {
    // 默认音量 30%
    this.volume = CONFIG.audio.volume ?? 0.3;
    this.muted = false;

    // Web Audio API 上下文
    this.ctx = null;
    this.initialized = false;

    // HTMLAudioElement 背景音乐
    this.bgmAudio = null;

    // 合成 BGM 相关节点
    this.bgmGain = null;
    this.bgmInterval = null;
    this.bgmNoteIndex = 0;

    // 白噪声缓存，供一次性音效使用
    this.noiseBuffer = null;

    // 资源存在性缓存
    this.assetCache = new Map();
  }

  /**
   * 初始化音频上下文。首次调用创建 AudioContext；后续调用尝试 resume。
   * 应在用户首次 touchstart 时由主入口调用，以绕过微信自动播放限制。
   */
  init() {
    if (!this.initialized) {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (AudioContext) {
        this.ctx = new AudioContext();
      }
      this.initialized = true;
    }

    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  /**
   * 设置静音状态。
   * @param {boolean} muted
   * @returns {boolean} 当前是否静音
   */
  setMuted(muted) {
    this.muted = muted;

    // 同步 HTMLAudio BGM
    if (this.bgmAudio) {
      this.bgmAudio.muted = muted;
    }

    // 同步合成 BGM 主增益
    if (this.bgmGain) {
      const target = muted ? 0 : this.volume * 0.45;
      this.bgmGain.gain.setTargetAtTime(target, this.ctx ? this.ctx.currentTime : 0, 0.05);
    }

    return this.muted;
  }

  /**
   * 切换静音状态。
   * @returns {boolean}
   */
  toggleMuted() {
    return this.setMuted(!this.muted);
  }

  /**
   * 播放背景音乐。优先使用 assets/bgm.mp3，失败则使用 Web Audio API 合成循环旋律。
   */
  async playBGM() {
    if (this.muted) return;
    this.init();

    const assetName = CONFIG.audio.assets.bgm;
    const assetUrl = `assets/${assetName}`;

    // 尝试 HTMLAudioElement 播放
    try {
      if (!this.bgmAudio) {
        this.bgmAudio = new Audio(assetUrl);
        this.bgmAudio.loop = true;
        this.bgmAudio.volume = this.volume;
        this.bgmAudio.muted = this.muted;
        this.bgmAudio.preload = 'auto';
      }
      await this.bgmAudio.play();
      return;
    } catch (err) {
      // 文件缺失或自动播放被阻止，回退到合成
      this._playSynthesizedBGM();
    }
  }

  /**
   * 停止背景音乐。
   */
  stopBGM() {
    if (this.bgmAudio) {
      this.bgmAudio.pause();
      this.bgmAudio.currentTime = 0;
    }
    this._stopSynthesizedBGM();
  }

  /**
   * 播放一次性音效。
   * @param {'blow'|'firework'|'cut'|'bite'} type
   */
  playOneShot(type) {
    if (this.muted) return;
    this.init();

    const assetName = CONFIG.audio.assets[type];
    const assetUrl = `assets/${assetName}`;

    // 尝试 HTMLAudioElement 播放
    const audio = new Audio(assetUrl);
    audio.volume = this.volume;
    audio.play().then(() => {
      // 播放结束后释放引用
      audio.onended = () => {
        audio.onended = null;
      };
    }).catch(() => {
      // 失败则使用 Web Audio API 合成
      this._synthesizeOneShot(type);
    });
  }

  /**
   * 使用 Web Audio API 合成背景音乐：轻快的琶音循环。
   */
  _playSynthesizedBGM() {
    if (!this.ctx || this.bgmGain) return;

    const notes = [392.0, 493.88, 587.33, 659.25, 587.33, 493.88]; // G4 B4 D5 E5 D5 B4
    const beat = 0.35; // 秒

    this.bgmGain = this.ctx.createGain();
    this.bgmGain.gain.value = this.muted ? 0 : this.volume * 0.45;
    this.bgmGain.connect(this.ctx.destination);

    // 低音铺底，增加温暖感
    this.bassOsc = this.ctx.createOscillator();
    this.bassOsc.type = 'sine';
    this.bassOsc.frequency.value = 196.0; // G3
    const bassGain = this.ctx.createGain();
    bassGain.gain.value = this.muted ? 0 : this.volume * 0.15;
    this.bassOsc.connect(bassGain);
    bassGain.connect(this.ctx.destination);
    this.bassOsc.start();

    this.bgmBassGain = bassGain;

    const scheduleNote = () => {
      if (!this.ctx || !this.bgmGain) return;
      const now = this.ctx.currentTime;
      const freq = notes[this.bgmNoteIndex % notes.length];

      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = freq;

      const noteGain = this.ctx.createGain();
      noteGain.gain.setValueAtTime(0, now);
      noteGain.gain.linearRampToValueAtTime(this.muted ? 0 : this.volume * 0.25, now + 0.03);
      noteGain.gain.exponentialRampToValueAtTime(0.001, now + beat * 0.85);

      osc.connect(noteGain);
      noteGain.connect(this.bgmGain);

      osc.start(now);
      osc.stop(now + beat);

      this.bgmNoteIndex++;
    };

    scheduleNote();
    this.bgmInterval = setInterval(scheduleNote, beat * 1000);
  }

  /**
   * 停止合成背景音乐。
   */
  _stopSynthesizedBGM() {
    if (this.bgmInterval) {
      clearInterval(this.bgmInterval);
      this.bgmInterval = null;
    }
    if (this.bgmGain) {
      try {
        this.bgmGain.disconnect();
      } catch (e) {}
      this.bgmGain = null;
    }
    if (this.bassOsc) {
      try {
        this.bassOsc.stop();
        this.bassOsc.disconnect();
      } catch (e) {}
      this.bassOsc = null;
    }
    this.bgmBassGain = null;
  }

  /**
   * 合成一次性音效。
   * @param {string} type
   */
  _synthesizeOneShot(type) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;

    switch (type) {
      case 'blow':
        this._playNoiseBurst(now, 0.18, 800, 1200, 'bandpass');
        break;
      case 'firework':
        this._playNoiseBurst(now, 0.35, 300, 800, 'lowpass', true);
        break;
      case 'cut':
        this._playTone(now, 660, 0.12, 'sawtooth');
        break;
      case 'bite':
        this._playNoiseBurst(now, 0.08, 1500, 2500, 'bandpass');
        break;
      default:
        break;
    }
  }

  /**
   * 生成白噪声缓冲。
   * @returns {AudioBuffer}
   */
  _getNoiseBuffer() {
    if (this.noiseBuffer) return this.noiseBuffer;
    if (!this.ctx) return null;

    const sampleRate = this.ctx.sampleRate;
    const length = sampleRate * 2; // 2 秒足够覆盖所有音效
    const buffer = this.ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;
    return buffer;
  }

  /**
   * 播放一段带滤波与包络的白噪声。
   * @param {number} now 当前音频时间
   * @param {number} duration 持续秒数
   * @param {number} freqFrom 起始滤波频率
   * @param {number} freqTo 结束滤波频率
   * @param {string} filterType 滤波器类型
   * @param {boolean} [sweepDown] 是否频率向下扫
   */
  _playNoiseBurst(now, duration, freqFrom, freqTo, filterType, sweepDown = false) {
    if (!this.ctx) return;
    const buffer = this._getNoiseBuffer();
    if (!buffer) return;

    const source = this.ctx.createBufferSource();
    source.buffer = buffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(freqFrom, now);
    if (sweepDown) {
      filter.frequency.exponentialRampToValueAtTime(freqTo, now + duration);
    }

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(this.volume * 0.6, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);

    source.start(now);
    source.stop(now + duration);
  }

  /**
   * 播放一个简单振荡器音符。
   * @param {number} now
   * @param {number} frequency
   * @param {number} duration
   * @param {string} waveType
   */
  _playTone(now, frequency, duration, waveType) {
    if (!this.ctx) return;

    const osc = this.ctx.createOscillator();
    osc.type = waveType;
    osc.frequency.value = frequency;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(this.volume * 0.4, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    osc.connect(gain);
    gain.connect(this.ctx.destination);

    osc.start(now);
    osc.stop(now + duration);
  }
}

export default AudioManager;
