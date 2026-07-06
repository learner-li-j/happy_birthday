/**
 * 特效系统模块
 * 负责背景星空、星云、烟花、彩屑、烟雾等全屏特效的生成、更新与绘制。
 */

import { CONFIG } from '../config.js';
import { Particle, ParticlePool } from './particleSystem.js';
import {
  rand,
  randInt,
  randColor,
  clamp,
  easeOut,
  hexToRgba,
} from './utils.js';

/**
 * 烟花控制器：管理上升 → 爆炸 → 下落 的完整生命周期。
 */
class Firework {
  /**
   * @param {Object} opts
   * @param {number} opts.x 爆炸目标点 x
   * @param {number} opts.y 爆炸目标点 y
   * @param {string} [opts.color] 主题色，未指定则随机
   * @param {ParticlePool} opts.pool 粒子对象池
   * @param {Particle[]} opts.particles 外部粒子数组引用
   * @param {boolean} opts.enableGlow 是否发光
   */
  constructor({ x, y, color, pool, particles, enableGlow }) {
    this.pool = pool;
    this.particles = particles;
    this.enableGlow = enableGlow;
    this.state = 'rising';
    this.color = color || randColor(CONFIG.colors.effects.fireworkPalette);

    // 从屏幕底部偏下位置发射，给足上升空间
    const startX = x + rand(-30, 30);
    const startY = Math.max(window.innerHeight, y + 200);
    const riseDuration = rand(0.6, 0.9);

    this.rocket = pool.obtain('firework', () => new Particle({ type: 'firework' }));
    this.rocket.reset({
      x: startX,
      y: startY,
      tx: x,
      ty: y,
      size: rand(3, 5),
      color: this.color,
      alpha: 1,
      life: riseDuration,
      maxLife: riseDuration,
      type: 'firework',
      active: true,
      glow: enableGlow,
      easing: 0.08,
    });
    particles.push(this.rocket);
  }

  /**
   * 检查是否已完成全部生命周期。
   * @returns {boolean}
   */
  get done() {
    return this.state === 'done';
  }

  /**
   * 更新烟花状态。
   * @param {number} dt
   */
  update(dt) {
    if (this.state === 'rising') {
      // 火箭到达目标附近或生命周期结束即爆炸
      const reachedTarget =
        (this.rocket.tx !== null &&
          this.rocket.ty !== null &&
          Math.hypot(this.rocket.tx - this.rocket.x, this.rocket.ty - this.rocket.y) < 6) ||
        this.rocket.life <= 0;

      if (reachedTarget) {
        this._explode();
      }
    } else if (this.state === 'exploded') {
      let allInactive = true;
      for (const p of this.explosionParticles) {
        if (p.active) {
          allInactive = false;
          break;
        }
      }
      if (allInactive) {
        this.state = 'done';
      }
    }
  }

  /**
   * 执行爆炸：生成向四周抛物线扩散的粒子。
   */
  _explode() {
    if (this.state !== 'rising') return;
    this.state = 'exploded';
    this.rocket.active = false;

    const count = randInt(24, 36);
    const radius = rand(60, 100);
    const life = rand(1.2, 1.8);
    const baseColor = this.color;

    this.explosionParticles = [];
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2 + rand(-0.15, 0.15);
      const speed = rand(radius * 2.5, radius * 4);
      const vx = Math.cos(angle) * speed;
      const vy = Math.sin(angle) * speed;
      const color = Math.random() > 0.65 ? randColor(CONFIG.colors.effects.fireworkPalette) : baseColor;

      const p = this.pool.obtain('firework', () => new Particle({ type: 'firework' }));
      p.reset({
        x: this.rocket.x,
        y: this.rocket.y,
        vx,
        vy,
        size: rand(2, 4),
        color,
        alpha: 1,
        life,
        maxLife: life,
        type: 'firework',
        active: true,
        glow: this.enableGlow,
        gravity: 180,
        drag: 0.96,
      });
      this.particles.push(p);
      this.explosionParticles.push(p);
    }
  }
}

/**
 * 特效总控类
 */
export class Effects {
  /**
   * @param {Object} opts
   * @param {LayeredRenderer} opts.renderer 分层渲染器
   * @param {ParticlePool} opts.pool 粒子对象池
   * @param {'high'|'mid'|'low'} opts.deviceTier 设备性能等级
   */
  constructor({ renderer, pool, deviceTier }) {
    this.renderer = renderer;
    this.pool = pool;
    this.deviceTier = deviceTier || 'mid';
    this.enableGlow = this.deviceTier !== 'low';

    this.bgCtx = renderer ? renderer.getBgCtx() : null;
    this.fxCtx = renderer ? renderer.getFxCtx() : null;

    this.width = 0;
    this.height = 0;

    // 背景星星
    this.stars = [];
    // 星云配置（位置与半径固定，避免每帧抖动）
    this.nebulas = [];
    // 烟花控制器
    this.fireworks = [];
    // 通用特效粒子：爆炸粒子、彩屑、烟雾、飞溅
    this.particles = [];
  }

  /**
   * 初始化背景星空与星云，粒子位置按屏幕随机分布。
   */
  init() {
    this.width = this.renderer ? this.renderer.width : (typeof window !== 'undefined' ? window.innerWidth : 0);
    this.height = this.renderer ? this.renderer.height : (typeof window !== 'undefined' ? window.innerHeight : 0);
    this._createStars();
    this._createNebulas();
    this._drawBackground();
  }

  /**
   * 屏幕尺寸变化时重新分布星星并重绘背景。
   */
  resize() {
    this.width = this.renderer ? this.renderer.width : (typeof window !== 'undefined' ? window.innerWidth : 0);
    this.height = this.renderer ? this.renderer.height : (typeof window !== 'undefined' ? window.innerHeight : 0);
    this._createStars();
    this._createNebulas();
    this._drawBackground();
  }

  /**
   * 更新所有特效对象，回收不活跃粒子。
   * @param {number} dt 时间步长（秒）
   */
  update(dt) {
    // 1. 更新星星闪烁与漂移
    for (const star of this.stars) {
      star.phase += dt * star.twinkleSpeed;
      star.alpha = 0.35 + Math.sin(star.phase) * 0.25 + rand(-0.05, 0.05);
      star.alpha = clamp(star.alpha, 0.2, 0.9);
      star.x += star.vx * dt;
      star.y += star.vy * dt;

      // 边界环绕
      if (star.x < 0) star.x += this.width;
      if (star.x > this.width) star.x -= this.width;
      if (star.y < 0) star.y += this.height;
      if (star.y > this.height) star.y -= this.height;
    }

    // 2. 更新烟花控制器（负责上升触发爆炸）
    for (let i = this.fireworks.length - 1; i >= 0; i--) {
      const fw = this.fireworks[i];
      fw.update(dt);
      if (fw.done) {
        this.fireworks.splice(i, 1);
      }
    }

    // 3. 更新并回收通用特效粒子
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.update(dt);
      if (!p.active) {
        this.pool.release(p);
        this.particles.splice(i, 1);
      }
    }
  }

  /**
   * 绘制背景层与特效层。
   */
  draw() {
    this._drawBackground();
    this._drawFx();
  }

  /**
   * 在指定位置生成一组烟花。
   * @param {number} x
   * @param {number} y
   * @param {string} [color] 指定主题色
   */
  spawnFirework(x, y, color) {
    const fw = new Firework({
      x,
      y,
      color,
      pool: this.pool,
      particles: this.particles,
      enableGlow: this.enableGlow,
    });
    this.fireworks.push(fw);
  }

  /**
   * 生成左右对称的两组烟花。
   * @param {number} x
   * @param {number} y
   */
  spawnDualFireworks(x, y) {
    const offset = Math.min(this.width, this.height) * 0.18;
    this.spawnFirework(x - offset, y);
    this.spawnFirework(x + offset, y);
  }

  /**
   * 生成全屏彩屑雨，持续约 8 秒后淡出。
   */
  spawnConfetti() {
    const count = randInt(80, 120);
    for (let i = 0; i < count; i++) {
      const x = rand(0, this.width);
      const y = rand(-this.height * 0.3, -10);
      const size = rand(4, 8);
      const color = randColor(CONFIG.colors.effects.confettiPalette);
      const life = CONFIG.interaction.climaxConfettiDuration || 8;

      const p = this.pool.obtain('confetti', () => new Particle({ type: 'confetti' }));
      p.reset({
        x,
        y,
        vx: rand(-20, 20),
        vy: rand(40, 120),
        size,
        color,
        alpha: 1,
        life,
        maxLife: life,
        type: 'confetti',
        active: true,
        rotation: rand(0, Math.PI * 2),
        rotationSpeed: rand(-5, 5),
        drag: 0.99,
      });
      this.particles.push(p);
    }
  }

  /**
   * 高潮特效：全屏多组烟花 + 彩屑飘落。
   */
  spawnClimax() {
    // 多组烟花，覆盖屏幕中上区域
    const cols = 4;
    const rows = 2;
    const marginX = this.width * 0.12;
    const marginY = this.height * 0.1;
    for (let c = 0; c < cols; c++) {
      for (let r = 0; r < rows; r++) {
        const x = marginX + (this.width - marginX * 2) * (c / (cols - 1 || 1));
        const y = marginY + (this.height * 0.5 - marginY) * (r / (rows - 1 || 1));
        const delay = (c * rows + r) * 120;
        setTimeout(() => this.spawnFirework(x + rand(-30, 30), y + rand(-30, 30)), delay);
      }
    }

    this.spawnConfetti();
  }

  /**
   * 生成背景星空粒子。
   */
  _createStars() {
    this.stars = [];
    const count = CONFIG.particles.starCount || 80;
    for (let i = 0; i < count; i++) {
      const star = new Particle({
        x: rand(0, this.width),
        y: rand(0, this.height),
        size: rand(0.5, 2),
        color: CONFIG.colors.background.star,
        alpha: rand(0.2, 0.9),
        type: 'star',
        active: true,
        glow: false,
      });
      star.vx = rand(-2, 2);
      star.vy = rand(-1, 1);
      star.twinkleSpeed = rand(0.5, 2);
      star.phase = rand(0, Math.PI * 2);
      this.stars.push(star);
    }
  }

  /**
   * 生成固定位置的星云。
   */
  _createNebulas() {
    this.nebulas = [];
    const nebulaCount = 3;
    for (let i = 0; i < nebulaCount; i++) {
      const seed = (i + 1) * 137.5;
      const nx = ((Math.sin(seed) * 0.5 + 0.5) * 0.7 + 0.15) * this.width;
      const ny = ((Math.cos(seed * 1.3) * 0.5 + 0.5) * 0.6 + 0.2) * this.height;
      const radius = rand(80, 240);
      this.nebulas.push({ x: nx, y: ny, radius, phase: rand(0, Math.PI * 2) });
    }
  }

  /**
   * 绘制背景层：径向渐变 + 星云 + 星星。
   */
  _drawBackground() {
    if (!this.bgCtx) return;
    const ctx = this.bgCtx;
    ctx.clearRect(0, 0, this.width, this.height);

    // 底层径向渐变
    const gradient = ctx.createRadialGradient(
      this.width / 2,
      this.height * 0.45,
      0,
      this.width / 2,
      this.height * 0.5,
      Math.max(this.width, this.height) * 0.8
    );
    gradient.addColorStop(0, CONFIG.colors.background.light);
    gradient.addColorStop(0.5, CONFIG.colors.background.mid);
    gradient.addColorStop(1, CONFIG.colors.background.deep);
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, this.width, this.height);

    // 中层星云，使用 lighter 混合
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const nebula of this.nebulas) {
      const breathing = 1 + Math.sin(nebula.phase) * 0.05;
      const radius = nebula.radius * breathing;
      const nebulaGradient = ctx.createRadialGradient(nebula.x, nebula.y, 0, nebula.x, nebula.y, radius);
      nebulaGradient.addColorStop(0, CONFIG.colors.background.nebula);
      nebulaGradient.addColorStop(1, hexToRgba(CONFIG.colors.background.deep, 0));
      ctx.fillStyle = nebulaGradient;
      ctx.beginPath();
      ctx.arc(nebula.x, nebula.y, radius, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // 顶层星星
    for (const star of this.stars) {
      ctx.globalAlpha = star.alpha;
      ctx.beginPath();
      ctx.arc(star.x, star.y, star.size, 0, Math.PI * 2);
      ctx.fillStyle = star.color;
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  /**
   * 绘制特效层：烟花、彩屑、烟雾等。
   */
  _drawFx() {
    if (!this.fxCtx) return;
    const ctx = this.fxCtx;
    ctx.clearRect(0, 0, this.width, this.height);

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const p of this.particles) {
      p.draw(ctx);
    }
    ctx.restore();
  }
}

export default Effects;
