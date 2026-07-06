/**
 * 粒子系统核心引擎
 * 包含 Particle 基类、ParticlePool 对象池、LayeredRenderer 分层渲染器。
 * 所有业务无关的粒子运动、绘制、回收、分层逻辑均集中于此。
 */

import { CONFIG } from '../config.js';
import {
  clamp,
  lerp,
  rand,
  randInt,
  randColor,
  hexToRgba,
  getDistance,
  easeOut,
} from './utils.js';

/**
 * 粒子基类，描述一个通用粒子的状态与行为。
 */
export class Particle {
  /**
   * @param {Object} opts - 粒子初始属性
   */
  constructor(opts = {}) {
    this.x = opts.x ?? 0;
    this.y = opts.y ?? 0;

    // 目标坐标：存在时粒子会朝目标点缓动移动
    this.tx = opts.tx ?? null;
    this.ty = opts.ty ?? null;

    this.size = opts.size ?? 3;
    this.color = opts.color ?? '#ffffff';
    this.alpha = opts.alpha ?? 1;

    this.vx = opts.vx ?? 0;
    this.vy = opts.vy ?? 0;
    this.speed = opts.speed ?? 0;

    // 缓动系数优先读取 CONFIG，未定义时使用默认值
    this.easing = opts.easing ?? (CONFIG.particles && CONFIG.particles.easing) ?? 0.08;

    this.type = opts.type ?? 'generic';
    this.sliceId = opts.sliceId ?? -1;

    // 生命周期：秒为单位
    this.life = opts.life ?? 1;
    this.maxLife = opts.maxLife ?? this.life;
    this.active = opts.active !== false;

    // 是否发光：低端机可由外部传入 false 关闭
    this.glow = opts.glow ?? false;

    // 自定义绘制扩展：允许外部注入自定义绘制函数
    this.customDraw = opts.customDraw || null;

    // 旋转相关：主要用于 confetti 等矩形粒子
    this.rotation = opts.rotation ?? 0;
    this.rotationSpeed = opts.rotationSpeed ?? 0;

    // 重力与空气阻力，可由子类或工厂设置
    this.gravity = opts.gravity ?? 0;
    this.drag = opts.drag ?? 1;

    // 缩放动画目标值
    this.targetSize = opts.targetSize ?? this.size;
  }

  /**
   * 重置粒子属性，便于对象池复用。
   * @param {Object} opts
   */
  reset(opts = {}) {
    this.x = opts.x ?? 0;
    this.y = opts.y ?? 0;
    this.tx = opts.tx ?? null;
    this.ty = opts.ty ?? null;

    this.size = opts.size ?? 3;
    this.color = opts.color ?? '#ffffff';
    this.alpha = opts.alpha ?? 1;

    this.vx = opts.vx ?? 0;
    this.vy = opts.vy ?? 0;
    this.speed = opts.speed ?? 0;

    this.easing = opts.easing ?? (CONFIG.particles && CONFIG.particles.easing) ?? 0.08;
    this.type = opts.type ?? 'generic';
    this.sliceId = opts.sliceId ?? -1;

    this.life = opts.life ?? 1;
    this.maxLife = opts.maxLife ?? this.life;
    this.active = opts.active !== false;
    this.glow = opts.glow ?? false;

    this.customDraw = opts.customDraw || null;
    this.rotation = opts.rotation ?? 0;
    this.rotationSpeed = opts.rotationSpeed ?? 0;
    this.gravity = opts.gravity ?? 0;
    this.drag = opts.drag ?? 1;
    this.targetSize = opts.targetSize ?? this.size;
  }

  /**
   * 更新粒子状态。
   * @param {number} dt - 时间步长，单位秒
   */
  update(dt) {
    if (!this.active) return;

    // 1. 运动更新
    if (this.tx !== null && this.ty !== null) {
      // 朝目标点做带速度上限的缓动，距离越远速度越快
      const dx = this.tx - this.x;
      const dy = this.ty - this.y;
      const dist = Math.sqrt(dx * dx + dy * dy);
      const step = Math.min(dist, dist * this.easing + this.speed * dt);

      if (dist > 0.5) {
        this.x += (dx / dist) * step;
        this.y += (dy / dist) * step;
      } else {
        this.x = this.tx;
        this.y = this.ty;
      }
    } else {
      // 无目标点时按速度移动
      this.x += this.vx * dt;
      this.y += this.vy * dt;
    }

    // 2. 物理修正：重力、空气阻力、旋转
    this.vy += this.gravity * dt;
    this.vx *= this.drag;
    this.vy *= this.drag;
    this.rotation += this.rotationSpeed * dt;

    // 3. 大小向目标值过渡
    this.size = lerp(this.size, this.targetSize, 0.1);

    // 4. 生命周期与透明度
    if (this.maxLife > 0) {
      this.life -= dt;
      const progress = clamp(1 - this.life / this.maxLife, 0, 1);
      // 生命周期后半段快速淡出
      this.alpha = clamp(1 - easeOut(progress), 0, 1);
      if (this.life <= 0) {
        this.active = false;
      }
    }
  }

  /**
   * 在画布上绘制粒子。
   * @param {CanvasRenderingContext2D} ctx
   */
  draw(ctx) {
    if (!this.active || this.alpha <= 0.01) return;

    ctx.save();
    ctx.globalAlpha = this.alpha;

    if (this.glow) {
      const glowConfig = CONFIG.particles ? CONFIG.particles.glow : null;
      ctx.shadowBlur = (glowConfig && glowConfig.blur) ?? 8;
      ctx.shadowColor = this.color;
    }

    if (typeof this.customDraw === 'function') {
      ctx.translate(this.x, this.y);
      this.customDraw(ctx, this);
    } else if (this.type === 'confetti') {
      // 彩屑使用矩形并带旋转
      ctx.translate(this.x, this.y);
      ctx.rotate(this.rotation);
      ctx.fillStyle = this.color;
      ctx.fillRect(-this.size / 2, -this.size / 4, this.size, this.size / 2);
    } else if (this.type === 'smoke') {
      // 烟雾使用稍大的柔边圆形
      ctx.beginPath();
      ctx.arc(this.x, this.y, this.size, 0, Math.PI * 2);
      ctx.fillStyle = this.color;
      ctx.fill();
    } else {
      // 默认绘制圆形粒子：cake / flame / firework / splash / star 等均适用
      ctx.beginPath();
      ctx.arc(this.x, this.y, this.size, 0, Math.PI * 2);
      ctx.fillStyle = this.color;
      ctx.fill();
    }

    ctx.restore();
  }
}

/**
 * 粒子对象池，按类型缓存粒子实例以减少运行时 GC 压力。
 */
export class ParticlePool {
  /**
   * @param {Object} opts - 配置选项
   * @param {number} opts.initialCapacity - 每类初始容量
   */
  constructor(opts = {}) {
    this.pools = new Map();
    this.initialCapacity = opts.initialCapacity ?? 64;
  }

  /**
   * 预分配常用类型池。
   * @param {string[]} types - 需要预分配的类型数组
   */
  preallocate(types = ['firework', 'confetti', 'splash', 'smoke']) {
    types.forEach((type) => {
      const pool = this._getPool(type);
      for (let i = 0; i < this.initialCapacity; i++) {
        pool.push(new Particle({ type }));
      }
    });
  }

  /**
   * 获取指定类型的对象池数组。
   * @param {string} type
   * @returns {Particle[]}
   */
  _getPool(type) {
    if (!this.pools.has(type)) {
      this.pools.set(type, []);
    }
    return this.pools.get(type);
  }

  /**
   * 从池中获取一个粒子，若池空则调用 factory 创建。
   * @param {string} type - 粒子类型
   * @param {Function} factory - 新建粒子的工厂函数
   * @returns {Particle}
   */
  obtain(type, factory) {
    const pool = this._getPool(type);
    if (pool.length > 0) {
      const p = pool.pop();
      p.active = true;
      return p;
    }
    if (typeof factory === 'function') {
      return factory();
    }
    return new Particle({ type });
  }

  /**
   * 将粒子回收到池中。
   * @param {Particle} particle
   */
  release(particle) {
    if (!particle) return;
    particle.active = false;
    const pool = this._getPool(particle.type);
    pool.push(particle);
  }

  /**
   * 清空所有对象池。
   */
  clear() {
    this.pools.clear();
  }
}

/**
 * 分层渲染器，管理背景层、蛋糕主体层、特效层三个 Canvas。
 * 通过 DPR 缩放提升移动端清晰度。
 */
export class LayeredRenderer {
  /**
   * @param {Object} canvases - 三个 canvas 元素
   * @param {HTMLCanvasElement} canvases.bgCanvas
   * @param {HTMLCanvasElement} canvases.cakeCanvas
   * @param {HTMLCanvasElement} canvases.fxCanvas
   */
  constructor({ bgCanvas, cakeCanvas, fxCanvas }) {
    this.bgCanvas = bgCanvas;
    this.cakeCanvas = cakeCanvas;
    this.fxCanvas = fxCanvas;

    this.bgCtx = bgCanvas ? bgCanvas.getContext('2d') : null;
    this.cakeCtx = cakeCanvas ? cakeCanvas.getContext('2d') : null;
    this.fxCtx = fxCanvas ? fxCanvas.getContext('2d') : null;

    this.dpr = window.devicePixelRatio || 1;
    this.width = 0;
    this.height = 0;
  }

  /**
   * 设置三个 canvas 的尺寸，并按 DPR 缩放以保证清晰。
   * @param {number} width - CSS 像素宽度
   * @param {number} height - CSS 像素高度
   */
  resize(width, height) {
    this.width = width;
    this.height = height;
    this.dpr = window.devicePixelRatio || 1;

    const setCanvasSize = (canvas) => {
      if (!canvas) return;
      canvas.width = Math.floor(width * this.dpr);
      canvas.height = Math.floor(height * this.dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;

      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
        ctx.imageSmoothingEnabled = true;
      }
    };

    setCanvasSize(this.bgCanvas);
    setCanvasSize(this.cakeCanvas);
    setCanvasSize(this.fxCanvas);
  }

  /**
   * 清空背景层。
   */
  clearBg() {
    if (this.bgCtx) {
      this.bgCtx.clearRect(0, 0, this.width, this.height);
    }
  }

  /**
   * 清空蛋糕主体层。
   */
  clearCake() {
    if (this.cakeCtx) {
      this.cakeCtx.clearRect(0, 0, this.width, this.height);
    }
  }

  /**
   * 清空特效层。
   */
  clearFx() {
    if (this.fxCtx) {
      this.fxCtx.clearRect(0, 0, this.width, this.height);
    }
  }

  /**
   * 清空所有层。
   */
  clearAll() {
    this.clearBg();
    this.clearCake();
    this.clearFx();
  }

  /**
   * 获取特效层的绘制上下文，供外部使用。
   * @returns {CanvasRenderingContext2D | null}
   */
  getFxCtx() {
    return this.fxCtx;
  }

  /**
   * 获取蛋糕层的绘制上下文。
   * @returns {CanvasRenderingContext2D | null}
   */
  getCakeCtx() {
    return this.cakeCtx;
  }

  /**
   * 获取背景层的绘制上下文。
   * @returns {CanvasRenderingContext2D | null}
   */
  getBgCtx() {
    return this.bgCtx;
  }
}

/**
 * 便捷函数：批量更新并绘制一组粒子。
 * @param {CanvasRenderingContext2D} ctx
 * @param {Particle[]} particles
 * @param {number} dt
 * @param {ParticlePool} [pool] - 可选的对象池，用于回收非活跃粒子
 */
export function updateAndDrawParticles(ctx, particles, dt, pool) {
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.update(dt);
    p.draw(ctx);

    if (!p.active && pool) {
      pool.release(p);
      particles.splice(i, 1);
    }
  }
}
