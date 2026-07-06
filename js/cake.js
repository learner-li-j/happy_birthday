/**
 * 双层蛋糕模块
 * 负责蛋糕静态粒子生成、离屏缓存、呼吸旋转、啃食重置、蜡烛吹灭、切蛋糕等核心逻辑。
 * 不处理烟花、彩屑、音频、祝福卡片与主循环。
 */

import { CONFIG } from '../config.js';
import { Particle, ParticlePool, LayeredRenderer } from './particleSystem.js';
import {
  clamp,
  lerp,
  rand,
  randInt,
  easeOut,
  sinEase,
  getDistance,
  hexToRgba,
  toRad,
} from './utils.js';

/**
 * 蛋糕类
 */
export class Cake {
  /**
   * @param {Object} opts
   * @param {CanvasRenderingContext2D} opts.ctx - 蛋糕层 canvas 2D context
   * @param {LayeredRenderer} opts.renderer - 分层渲染器实例
   * @param {ParticlePool} opts.pool - 粒子对象池实例
   * @param {'high'|'mid'|'low'} opts.deviceTier - 设备性能等级
   */
  constructor({ ctx, renderer, pool, deviceTier }) {
    this.ctx = ctx;
    this.renderer = renderer;
    this.pool = pool;
    this.deviceTier = deviceTier || 'mid';

    // 画布与蛋糕中心
    this.width = 0;
    this.height = 0;
    this.dpr = 1;
    this.centerX = 0;
    this.centerY = 0;

    // 旋转与呼吸
    this.rotation = 0;
    this.breathingOffset = 0;

    // 蛋糕尺寸
    this.bottomWidth = 0;
    this.bottomHeight = 0;
    this.topWidth = 0;
    this.topHeight = 0;
    this.candleHeight = 0;
    this.candleWidth = 4;

    // 分块与蜡烛
    this.sliceCount = CONFIG.cake.sliceCount;
    this.candleCount = CONFIG.cake.candleCount;
    this.eatenSlices = new Set();

    // 静态蛋糕粒子模板（含底层、顶层、滴落、糖珠、年龄数字点）
    this.cakeParticles = [];

    // 蜡烛与火焰
    this.candles = [];
    this.flames = [];

    // 动态粒子：飞溅、烟雾、消散、汇聚
    this.dynamicParticles = [];

    // 离屏缓存
    this.offscreen = null;
    this.offCtx = null;
    this.cacheDirty = true;

    // 状态：idle / dissolving / regathering
    this.state = 'idle';
    this.dissolveTime = 0;
    this.regatherTime = 0;

    // 切蛋糕
    this.cutting = false;
    this.cutProgress = 0;
  }

  /**
   * 构建蛋糕：生成所有静态粒子并绘制到离屏缓存。
   */
  build() {
    this._resize();
    this._generateCake();
    this._createOffscreenCache();
    this._redrawCache();
  }

  /**
   * 更新蛋糕状态。
   * @param {number} dt - 时间步长（秒）
   * @param {number} totalTime - 程序累计运行时间（秒）
   */
  update(dt, totalTime) {
    if (dt <= 0) return;

    // 1. 呼吸浮动
    this.breathingOffset =
      sinEase(totalTime, CONFIG.cake.breathing.period) * CONFIG.cake.breathing.amplitude;

    // 2. 切蛋糕进度动画
    const cutSpeed = this.cutting ? 1 / 0.3 : -1 / 0.5;
    this.cutProgress = clamp(this.cutProgress + cutSpeed * dt, 0, 1);

    // 3. 火焰与烛身
    this._updateFlames(dt, totalTime);

    // 4. 动态粒子（飞溅、烟雾、消散、汇聚）
    this._updateDynamicParticles(dt);

    // 5. 消散 / 汇聚 状态机
    this._updateState(dt);

    // 6. 缓存需要时重绘
    if (this.cacheDirty && this.state === 'idle') {
      this._redrawCache();
    }
  }

  /**
   * 绘制蛋糕层。
   */
  draw() {
    if (!this.ctx) return;

    this.ctx.clearRect(0, 0, this.width, this.height);

    const fxCtx = this.renderer ? this.renderer.getFxCtx() : null;

    // 进入蛋糕局部坐标系：中心点 + 呼吸偏移 + 旋转
    this.ctx.save();
    this.ctx.translate(this.centerX, this.centerY + this.breathingOffset);
    this.ctx.rotate(this.rotation);

    if (this.state === 'idle') {
      if (this.cutProgress <= 0.01) {
        this.ctx.drawImage(this.offscreen, -this.centerX, -this.centerY);
      } else {
        this._drawCutCake(this.ctx);
      }
      this._drawCandlesAndFlames(this.ctx);
    }

    this.ctx.restore();

    // 动态粒子绘制在特效层，若不可用则叠加在蛋糕层
    const targetCtx = fxCtx || this.ctx;
    for (const p of this.dynamicParticles) {
      p.draw(targetCtx);
    }
  }

  /**
   * 处理点击/触摸坐标，返回命中信息。
   * @param {number} x - 屏幕坐标 x
   * @param {number} y - 屏幕坐标 y
   * @returns {{type:'candle',index:number}|{type:'slice',sliceId:number}|null}
   */
  handlePointer(x, y) {
    // 屏幕坐标 -> 以蛋糕中心为原点的局部坐标，并撤销旋转
    const dx = x - this.centerX;
    const dy = y - (this.centerY + this.breathingOffset);
    const cos = Math.cos(-this.rotation);
    const sin = Math.sin(-this.rotation);
    const localX = dx * cos - dy * sin;
    const localY = dx * sin + dy * cos;

    // 1. 优先判定蜡烛热区
    for (let i = 0; i < this.candles.length; i++) {
      const c = this.candles[i];
      const dist = getDistance(localX, localY, c.x, c.baseY - c.height / 2);
      if (dist < c.height * 1.5) {
        return { type: 'candle', index: i };
      }
    }

    // 2. 判定是否在蛋糕底层椭圆内
    const bottomCy = this.topHeight / 2;
    const rx = this.bottomWidth / 2;
    const ry = this.bottomHeight / 2;
    const edx = localX;
    const edy = localY - bottomCy;
    const hitBottom = (edx * edx) / (rx * rx) + (edy * edy) / (ry * ry) <= 1.1;

    // 3. 判定是否在顶层奶油椭圆内
    const topCy = -this.bottomHeight / 2;
    const topRx = this.topWidth / 2;
    const topRy = this.topHeight / 2;
    const tdx = localX;
    const tdy = localY - topCy;
    const hitTop = (tdx * tdx) / (topRx * topRx) + (tdy * tdy) / (topRy * topRy) <= 1.1;

    if (hitBottom || hitTop) {
      const angle = Math.atan2(localY, localX);
      const sliceId = this._angleToSliceId(angle);
      return { type: 'slice', sliceId };
    }

    return null;
  }

  /**
   * 吹灭指定蜡烛。
   * @param {number} index
   */
  extinguishCandle(index) {
    if (index < 0 || index >= this.candles.length) return;
    const candle = this.candles[index];
    if (!candle.lit) return;

    candle.lit = false;

    // 火焰向上消散
    const flame = this.flames[index];
    if (flame) {
      flame.vx = rand(-30, 30);
      flame.vy = rand(-120, -220);
      flame.life = 0.4;
      flame.maxLife = 0.4;
      flame.targetSize = flame.size * 0.4;
    }

    // 烛身晃动 300ms
    candle.swayTimer = 0.3;

    // 烟雾粒子
    const smokeCount = randInt(5, 8);
    for (let i = 0; i < smokeCount; i++) {
      const pos = this._localToScreen(candle.flameX, candle.flameY);
      const smoke = this.pool.obtain('smoke', () => new Particle({ type: 'smoke' }));
      smoke.reset({
        x: pos.x + rand(-3, 3),
        y: pos.y + rand(-3, 3),
        vx: rand(-15, 15),
        vy: rand(-40, -90),
        size: rand(3, 7),
        color: CONFIG.colors.effects.smoke,
        alpha: 0.5,
        life: 0.6,
        maxLife: 0.6,
        type: 'smoke',
        active: true,
        drag: 0.97,
      });
      this.dynamicParticles.push(smoke);
    }
  }

  /**
   * 啃食指定分块。
   * @param {number} sliceId
   */
  bite(sliceId) {
    if (this.eatenSlices.has(sliceId)) return;
    this.eatenSlices.add(sliceId);

    // 将该分块静态粒子转为飞溅粒子
    for (const p of this.cakeParticles) {
      if (p.sliceId !== sliceId) continue;

      const pos = this._localToScreen(p.x, p.y);
      const baseAngle = Math.atan2(p.y, p.x) + this.rotation;
      const angle = baseAngle + toRad(rand(-15, 15));
      const speed = rand(60, 180);

      const splash = this.pool.obtain('splash', () => new Particle({ type: 'splash' }));
      splash.reset({
        x: pos.x,
        y: pos.y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        size: p.size,
        color: p.color,
        alpha: 1,
        life: rand(0.3, 0.6),
        maxLife: rand(0.3, 0.6),
        type: 'splash',
        active: true,
        glow: p.glow && this.deviceTier !== 'low',
        gravity: 100,
        drag: 0.96,
      });
      this.dynamicParticles.push(splash);
    }

    // 额外细碎飞溅
    const crumbCount = randInt(6, 12);
    const sliceAngle = (Math.PI * 2) / this.sliceCount;
    const midAngle = sliceId * sliceAngle + sliceAngle / 2 + this.rotation;
    for (let i = 0; i < crumbCount; i++) {
      const r = rand(this.bottomWidth * 0.15, this.bottomWidth * 0.35);
      const localAngle = midAngle - this.rotation + toRad(rand(-25, 25));
      const lx = Math.cos(localAngle) * r;
      const ly = Math.sin(localAngle) * r;
      const pos = this._localToScreen(lx, ly);
      const angle = midAngle + toRad(rand(-20, 20));
      const speed = rand(80, 220);

      const splash = this.pool.obtain('splash', () => new Particle({ type: 'splash' }));
      splash.reset({
        x: pos.x,
        y: pos.y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        size: rand(2, 4),
        color: Math.random() > 0.5 ? CONFIG.colors.cake.base : CONFIG.colors.cake.cream,
        alpha: 1,
        life: rand(0.3, 0.6),
        maxLife: rand(0.3, 0.6),
        type: 'splash',
        active: true,
        gravity: 120,
        drag: 0.95,
      });
      this.dynamicParticles.push(splash);
    }

    this.cacheDirty = true;

    if (this.isAllSlicesEaten()) {
      this.startDissolve();
    }
  }

  /**
   * 是否所有分块都被吃完。
   * @returns {boolean}
   */
  isAllSlicesEaten() {
    return this.eatenSlices.size >= this.sliceCount;
  }

  /**
   * 是否所有蜡烛已熄灭。
   * @returns {boolean}
   */
  isAllCandlesOut() {
    return this.candles.every((c) => !c.lit);
  }

  /**
   * 开始整体消散动画。
   */
  startDissolve() {
    if (this.state === 'dissolving' || this.state === 'regathering') return;
    this.state = 'dissolving';
    this.dissolveTime = 0;

    // 剩余蛋糕粒子向上飘散
    for (const p of this.cakeParticles) {
      if (this.eatenSlices.has(p.sliceId)) continue;
      const pos = this._localToScreen(p.x, p.y);
      const dissolve = this.pool.obtain('splash', () => new Particle({ type: 'splash' }));
      dissolve.reset({
        x: pos.x,
        y: pos.y,
        vx: rand(-40, 40),
        vy: rand(-120, -300),
        size: p.size,
        color: p.color,
        alpha: 1,
        life: 0.5,
        maxLife: 0.5,
        type: 'splash',
        active: true,
        glow: p.glow && this.deviceTier !== 'low',
        drag: 0.96,
      });
      this.dynamicParticles.push(dissolve);
    }

    // 蜡烛本体也一起飘散
    for (const c of this.candles) {
      const pos = this._localToScreen(c.x, c.baseY - c.height / 2);
      const dissolve = this.pool.obtain('splash', () => new Particle({ type: 'splash' }));
      dissolve.reset({
        x: pos.x,
        y: pos.y,
        vx: rand(-40, 40),
        vy: rand(-120, -300),
        size: c.width * 2,
        color: CONFIG.colors.cake.cream,
        alpha: 1,
        life: 0.5,
        maxLife: 0.5,
        type: 'splash',
        active: true,
        drag: 0.96,
      });
      this.dynamicParticles.push(dissolve);
    }

    // 点亮中的火焰也消散
    for (let i = 0; i < this.candles.length; i++) {
      const candle = this.candles[i];
      const flame = this.flames[i];
      if (candle.lit && flame) {
        flame.vx = rand(-30, 30);
        flame.vy = rand(-150, -250);
        flame.life = 0.4;
        flame.maxLife = 0.4;
      }
    }
  }

  /**
   * 从上方重新汇聚为完整蛋糕。
   */
  startRegather() {
    if (this.state === 'regathering') return;
    this.state = 'regathering';
    this.regatherTime = 0;
    this.eatenSlices.clear();

    // 清理旧动态粒子
    for (const p of this.dynamicParticles) {
      this.pool.release(p);
    }
    this.dynamicParticles = [];

    const gatherDuration = 0.8;

    // 蛋糕粒子从上方回归
    for (const p of this.cakeParticles) {
      const target = this._localToScreen(p.x, p.y);
      const startX = target.x + rand(-60, 60);
      const startY = target.y - this.height * 0.6;

      const gp = this.pool.obtain('splash', () => new Particle({ type: 'splash' }));
      gp.reset({
        x: startX,
        y: startY,
        tx: target.x,
        ty: target.y,
        size: p.size,
        targetSize: p.size,
        color: p.color,
        alpha: 0,
        type: 'regather',
        active: true,
        glow: p.glow && this.deviceTier !== 'low',
        easing: 0.08,
      });
      gp.regatherTime = 0;
      gp.regatherMaxTime = gatherDuration;
      this.dynamicParticles.push(gp);
    }

    // 蜡烛本体回归
    for (const c of this.candles) {
      const target = this._localToScreen(c.x, c.baseY - c.height / 2);
      const startX = target.x + rand(-40, 40);
      const startY = target.y - this.height * 0.6;

      const gp = this.pool.obtain('splash', () => new Particle({ type: 'splash' }));
      gp.reset({
        x: startX,
        y: startY,
        tx: target.x,
        ty: target.y,
        size: c.width * 2,
        targetSize: c.width * 2,
        color: CONFIG.colors.cake.cream,
        alpha: 0,
        type: 'regather',
        active: true,
        easing: 0.08,
      });
      gp.regatherTime = 0;
      gp.regatherMaxTime = gatherDuration;
      this.dynamicParticles.push(gp);
    }
  }

  /**
   * 设置旋转增量（弧度）。
   * @param {number} delta
   */
  setRotation(delta) {
    this.rotation += delta;
  }

  /**
   * 获取当前旋转角度（弧度）。
   * @returns {number}
   */
  getRotation() {
    return this.rotation;
  }

  /**
   * 设置切蛋糕状态。
   * @param {boolean} isCutting
   */
  setCutting(isCutting) {
    this.cutting = isCutting;
  }

  // ============================================================
  // 私有方法
  // ============================================================

  /**
   * 根据当前 renderer 尺寸计算蛋糕布局参数。
   */
  _resize() {
    this.width = this.renderer ? this.renderer.width : 0;
    this.height = this.renderer ? this.renderer.height : 0;
    this.dpr = (this.renderer ? this.renderer.dpr : window.devicePixelRatio) || 1;

    this.centerX = this.width / 2;
    this.centerY = this.height * 0.55;

    this.bottomWidth = this.width * CONFIG.cake.widthRatio;
    this.bottomHeight = this.bottomWidth * 0.5;

    this.topWidth = this.bottomWidth * 0.8;
    // 底层:顶层高度比 = 2 : 1.5
    this.topHeight = this.bottomHeight * (CONFIG.cake.heightRatio.top / CONFIG.cake.heightRatio.bottom);

    this.candleHeight = this.topHeight * 0.55;
    this.candleWidth = 4;
  }

  /**
   * 生成完整蛋糕数据。
   */
  _generateCake() {
    this.cakeParticles = [];
    this.candles = [];
    this.flames = [];
    this.eatenSlices.clear();

    this._generateBottomLayer();
    this._generateTopLayer();
    this._generateDrips();
    this._generateBeads();
    this._generateAgeDots();
    this._generateCandles();
  }

  /**
   * 获取根据设备等级调整的粒子间距。
   */
  _getSpacing() {
    if (this.deviceTier === 'high') return 5;
    if (this.deviceTier === 'mid') return 7;
    return 10;
  }

  /**
   * 生成底层蛋糕胚粒子。
   */
  _generateBottomLayer() {
    const cx = 0;
    const cy = this.topHeight / 2;
    const rx = this.bottomWidth / 2;
    const ry = this.bottomHeight / 2;
    const spacing = this._getSpacing();

    const cols = Math.ceil(this.bottomWidth / spacing);
    const rows = Math.ceil(this.bottomHeight / spacing);

    for (let i = 0; i < cols; i++) {
      for (let j = 0; j < rows; j++) {
        const x = -rx + (i + 0.5) * spacing + rand(-1, 1);
        const y = cy - ry + (j + 0.5) * spacing + rand(-1, 1);
        const dx = x - cx;
        const dy = y - cy;

        if ((dx * dx) / (rx * rx) + (dy * dy) / (ry * ry) > 1) continue;

        let color = CONFIG.colors.cake.base;
        let size = rand(2.5, 4);

        // 下部与边缘使用深色，增强立体感
        if (dy > ry * 0.15 || Math.abs(dx) > rx * 0.82) {
          color = Math.random() > 0.5 ? CONFIG.colors.cake.side : CONFIG.colors.cake.baseShadow;
          size = rand(2.5, 3.5);
        }

        const sliceId = this._angleToSliceId(Math.atan2(y, x));
        this.cakeParticles.push({ x, y, color, size, type: 'cake', sliceId, glow: false });
      }
    }
  }

  /**
   * 生成顶层奶油层粒子。
   */
  _generateTopLayer() {
    const cx = 0;
    const cy = -this.bottomHeight / 2;
    const rx = this.topWidth / 2;
    const ry = this.topHeight / 2;
    const spacing = this._getSpacing();

    const cols = Math.ceil(this.topWidth / spacing);
    const rows = Math.ceil(this.topHeight / spacing);

    for (let i = 0; i < cols; i++) {
      for (let j = 0; j < rows; j++) {
        const x = -rx + (i + 0.5) * spacing + rand(-1, 1);
        const y = cy - ry + (j + 0.5) * spacing + rand(-1, 1);
        const dx = x - cx;
        const dy = y - cy;

        if ((dx * dx) / (rx * rx) + (dy * dy) / (ry * ry) > 1) continue;

        let color = CONFIG.colors.cake.cream;
        let size = rand(2.5, 4);

        if (dy > ry * 0.25 || Math.abs(dx) > rx * 0.85) {
          color = CONFIG.colors.cake.creamShadow;
          size = rand(2.5, 3.5);
        }

        const sliceId = this._angleToSliceId(Math.atan2(y, x));
        this.cakeParticles.push({ x, y, color, size, type: 'cream', sliceId, glow: false });
      }
    }
  }

  /**
   * 生成奶油滴落粒子。
   */
  _generateDrips() {
    const dripCount = randInt(CONFIG.cake.drip.min, CONFIG.cake.drip.max);
    const topCy = -this.bottomHeight / 2;
    const topRx = this.topWidth / 2;
    const topRy = this.topHeight / 2;
    const bottomEdgeY = topCy + topRy;

    for (let i = 0; i < dripCount; i++) {
      const angle = rand(0, Math.PI * 2);
      const xTop = Math.cos(angle) * topRx;
      const length = rand(0.25, 0.4) * this.topHeight;
      const steps = Math.max(3, Math.floor(length / 3));

      for (let s = 0; s < steps; s++) {
        const t = s / (steps - 1);
        const y = bottomEdgeY + t * length;
        const widthFactor = 1 - t * 0.7;
        const px = xTop * widthFactor + rand(-1, 1);
        const sliceId = this._angleToSliceId(angle);

        this.cakeParticles.push({
          x: px,
          y,
          color: CONFIG.colors.cake.cream,
          size: rand(2, 3.5) * (1 - t * 0.4),
          type: 'drip',
          sliceId,
          glow: false,
        });
      }
    }
  }

  /**
   * 生成糖珠粒子。
   */
  _generateBeads() {
    const total = CONFIG.cake.beadCount;
    const bottomCount = Math.floor(total * 0.667);
    const topCount = total - bottomCount;

    const bottomCy = this.topHeight / 2;
    const bottomRx = this.bottomWidth / 2;
    const bottomRy = this.bottomHeight / 2;

    for (let i = 0; i < bottomCount; i++) {
      const angle = (i / bottomCount) * Math.PI * 2 + rand(-0.05, 0.05);
      const x = Math.cos(angle) * bottomRx;
      const y = bottomCy + Math.sin(angle) * bottomRy;
      const sliceId = this._angleToSliceId(angle);
      this.cakeParticles.push({
        x,
        y,
        color: CONFIG.colors.decoration.bead,
        size: rand(3, 4),
        type: 'bead',
        sliceId,
        glow: true,
      });
    }

    const topCy = -this.bottomHeight / 2;
    const topRx = this.topWidth / 2;
    const topRy = this.topHeight / 2;

    for (let i = 0; i < topCount; i++) {
      const angle = (i / topCount) * Math.PI * 2 + rand(-0.05, 0.05);
      const x = Math.cos(angle) * topRx;
      const y = topCy + Math.sin(angle) * topRy;
      const sliceId = this._angleToSliceId(angle);
      this.cakeParticles.push({
        x,
        y,
        color: CONFIG.colors.decoration.bead,
        size: rand(3, 4),
        type: 'bead',
        sliceId,
        glow: true,
      });
    }
  }

  /**
   * 生成年龄数字点阵粒子。
   */
  _generateAgeDots() {
    const age = CONFIG.friend.age;
    const text = String(age);
    const fontSize = this.topHeight * 0.4;
    const centerX = 0;
    const centerY = -this.bottomHeight / 2;

    const tempCanvas = document.createElement('canvas');
    const tempCtx = tempCanvas.getContext('2d');
    if (!tempCtx) return;

    tempCtx.font = `bold ${fontSize}px sans-serif`;
    const metrics = tempCtx.measureText(text);
    const textWidth = metrics.width;
    const textHeight = fontSize;

    tempCanvas.width = Math.ceil(textWidth + 20);
    tempCanvas.height = Math.ceil(textHeight + 20);

    tempCtx.font = `bold ${fontSize}px sans-serif`;
    tempCtx.textAlign = 'center';
    tempCtx.textBaseline = 'middle';
    tempCtx.fillStyle = '#ffffff';
    tempCtx.fillText(text, tempCanvas.width / 2, tempCanvas.height / 2);

    const imageData = tempCtx.getImageData(0, 0, tempCanvas.width, tempCanvas.height);
    const data = imageData.data;
    const step = 3;

    for (let py = 0; py < tempCanvas.height; py += step) {
      for (let px = 0; px < tempCanvas.width; px += step) {
        const idx = (py * tempCanvas.width + px) * 4;
        if (data[idx + 3] <= 128) continue;

        const x = centerX + (px - tempCanvas.width / 2);
        const y = centerY + (py - tempCanvas.height / 2);
        const sliceId = this._angleToSliceId(Math.atan2(y, x));
        this.cakeParticles.push({
          x,
          y,
          color: CONFIG.colors.decoration.ageNumber,
          size: rand(2, 3),
          type: 'age',
          sliceId,
          glow: true,
        });
      }
    }
  }

  /**
   * 生成蜡烛与火焰。
   */
  _generateCandles() {
    const topCy = -this.bottomHeight / 2;
    const topRy = this.topHeight / 2;
    const radius = (this.topWidth / 2) * 0.55;
    const candleBaseY = topCy - topRy;
    const candleCy = candleBaseY - this.candleHeight / 2;
    const flameCy = candleBaseY - this.candleHeight - 8;

    for (let i = 0; i < this.candleCount; i++) {
      const angle = (i / this.candleCount) * Math.PI * 2;
      const x = Math.cos(angle) * radius;

      this.candles.push({
        index: i,
        x,
        y: candleCy,
        baseY: candleBaseY,
        flameX: x,
        flameY: flameCy,
        angle,
        lit: true,
        sway: 0,
        swayTimer: 0,
        height: this.candleHeight,
        width: this.candleWidth,
        flameWidth: rand(6, 9),
      });

      const flame = new Particle({
        x,
        y: flameCy,
        size: rand(6, 9),
        color: CONFIG.colors.flame.outer,
        type: 'flame',
        glow: true,
        customDraw: (ctx, p) => this._drawFlame(ctx, p),
        active: true,
      });
      this.flames.push(flame);
    }
  }

  /**
   * 创建离屏缓存画布。
   */
  _createOffscreenCache() {
    this.offscreen = document.createElement('canvas');
    this.offscreen.width = Math.floor(this.width * this.dpr);
    this.offscreen.height = Math.floor(this.height * this.dpr);
    this.offCtx = this.offscreen.getContext('2d');
    if (this.offCtx) {
      this.offCtx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      this.offCtx.imageSmoothingEnabled = true;
    }
  }

  /**
   * 重绘离屏缓存（仅包含未被啃食分块的静态粒子）。
   */
  _redrawCache() {
    if (!this.offCtx) return;

    this.offCtx.clearRect(0, 0, this.width, this.height);
    this.offCtx.save();
    this.offCtx.translate(this.centerX, this.centerY);

    for (const p of this.cakeParticles) {
      if (this.eatenSlices.has(p.sliceId)) continue;

      this.offCtx.beginPath();
      this.offCtx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      this.offCtx.fillStyle = p.color;

      if (p.glow && this.deviceTier !== 'low') {
        this.offCtx.shadowBlur = 6;
        this.offCtx.shadowColor = p.type === 'bead'
          ? CONFIG.colors.decoration.beadGlow
          : CONFIG.colors.decoration.ageGlow;
      } else {
        this.offCtx.shadowBlur = 0;
      }

      this.offCtx.fill();
    }

    this.offCtx.restore();
    this.cacheDirty = false;
  }

  /**
   * 绘制三层火焰。
   */
  _drawFlame(ctx, p) {
    const h = p.size * 1.8;
    const w = p.size;

    ctx.save();
    ctx.rotate(p.rotation);
    ctx.globalCompositeOperation = 'lighter';

    // 外层光晕
    ctx.shadowBlur = 12;
    ctx.shadowColor = CONFIG.colors.flame.glow;

    // 外焰
    ctx.beginPath();
    ctx.ellipse(0, -h * 0.25, w, h, 0, 0, Math.PI * 2);
    ctx.fillStyle = hexToRgba(CONFIG.colors.flame.outer, p.alpha);
    ctx.fill();

    // 内焰
    ctx.beginPath();
    ctx.ellipse(0, -h * 0.3, w * 0.55, h * 0.65, 0, 0, Math.PI * 2);
    ctx.fillStyle = hexToRgba(CONFIG.colors.flame.inner, p.alpha);
    ctx.fill();

    // 焰心
    ctx.beginPath();
    ctx.ellipse(0, -h * 0.4, w * 0.25, h * 0.35, 0, 0, Math.PI * 2);
    ctx.fillStyle = hexToRgba(CONFIG.colors.flame.core, p.alpha);
    ctx.fill();

    ctx.restore();
  }

  /**
   * 绘制蜡烛与火焰，支持切蛋糕时随半区偏移。
   */
  _drawCandlesAndFlames(ctx) {
    const offset = this.cutProgress * this.bottomWidth * 0.2;

    for (let i = 0; i < this.candles.length; i++) {
      const candle = this.candles[i];
      const sideOffset = candle.x < 0 ? -offset : offset;

      // 烛身
      ctx.save();
      ctx.translate(candle.x + sideOffset, candle.baseY);
      ctx.rotate(candle.sway);

      ctx.fillStyle = CONFIG.colors.cake.cream;
      ctx.fillRect(-candle.width / 2, -candle.height, candle.width, candle.height);

      // 烛芯
      ctx.fillStyle = '#1a1a1a';
      ctx.fillRect(-0.5, -candle.height - 2, 1, 2);

      ctx.restore();

      // 火焰
      const flame = this.flames[i];
      if (flame && flame.active) {
        ctx.save();
        ctx.translate(sideOffset, 0);
        flame.draw(ctx);
        ctx.restore();
      }
    }
  }

  /**
   * 绘制切蛋糕状态下的左右分开动画与内部文字。
   */
  _drawCutCake(ctx) {
    const offset = this.cutProgress * this.bottomWidth * 0.2;

    // 左半区
    ctx.save();
    ctx.beginPath();
    ctx.rect(-this.bottomWidth, -this.height, this.bottomWidth, this.height * 2);
    ctx.clip();
    ctx.translate(-offset, 0);
    ctx.drawImage(this.offscreen, -this.centerX, -this.centerY);
    ctx.restore();

    // 右半区
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, -this.height, this.bottomWidth, this.height * 2);
    ctx.clip();
    ctx.translate(offset, 0);
    ctx.drawImage(this.offscreen, -this.centerX, -this.centerY);
    ctx.restore();

    // 内部祝福文字
    ctx.save();
    ctx.font = `bold ${this.topHeight * 0.5}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = CONFIG.colors.decoration.ageNumber;
    ctx.shadowBlur = 8;
    ctx.shadowColor = CONFIG.colors.decoration.ageGlow;
    ctx.globalAlpha = this.cutProgress;
    ctx.fillText(CONFIG.cake.innerText, 0, 0);
    ctx.restore();
  }

  /**
   * 更新火焰与烛身晃动。
   */
  _updateFlames(dt, totalTime) {
    for (let i = 0; i < this.candles.length; i++) {
      const candle = this.candles[i];
      const flame = this.flames[i];
      if (!flame) continue;

      if (candle.lit) {
        // 点亮状态：摇曳、脉动、光晕
        flame.active = true;
        flame.rotation += toRad(rand(-6, 6));
        flame.rotation *= 0.9;

        const pulsePeriod = rand(0.2, 0.4);
        const pulse = (Math.sin((totalTime * Math.PI * 2) / pulsePeriod) + 1) / 2;
        flame.targetSize = lerp(candle.flameWidth, candle.flameWidth * 1.35, pulse);
        flame.size = flame.targetSize;

        const glowPulse = (Math.sin((totalTime * Math.PI * 2) / 0.3) + 1) / 2;
        flame.alpha = lerp(0.82, 1, glowPulse);

        flame.x = candle.flameX;
        flame.y = candle.flameY;
      } else if (flame.active) {
        // 熄灭后向上消散，由 Particle.update 接管
        flame.update(dt);
      }

      // 烛身晃动
      if (candle.swayTimer > 0) {
        candle.swayTimer -= dt;
        const progress = clamp(1 - candle.swayTimer / 0.3, 0, 1);
        candle.sway = Math.sin(progress * Math.PI * 4) * toRad(4) * (1 - easeOut(progress));
      } else {
        candle.sway = 0;
      }
    }
  }

  /**
   * 更新动态粒子数组。
   */
  _updateDynamicParticles(dt) {
    for (let i = this.dynamicParticles.length - 1; i >= 0; i--) {
      const p = this.dynamicParticles[i];

      if (p.type === 'regather') {
        p.regatherTime += dt;
        const progress = clamp(p.regatherTime / p.regatherMaxTime, 0, 1);
        p.alpha = progress;
        p.update(dt);
      } else {
        p.update(dt);
      }

      if (!p.active) {
        this.pool.release(p);
        this.dynamicParticles.splice(i, 1);
      }
    }
  }

  /**
   * 更新消散 / 汇聚状态机。
   */
  _updateState(dt) {
    if (this.state === 'dissolving') {
      this.dissolveTime += dt;
      if (this.dissolveTime >= 0.5) {
        this.startRegather();
      }
    } else if (this.state === 'regathering') {
      this.regatherTime += dt;
      if (this.regatherTime >= 0.8) {
        this.state = 'idle';
        this.cacheDirty = true;
        this._redrawCache();
        // 清理汇聚粒子
        for (const p of this.dynamicParticles) {
          this.pool.release(p);
        }
        this.dynamicParticles = [];
      }
    }
  }

  /**
   * 局部坐标 -> 屏幕坐标。
   */
  _localToScreen(x, y) {
    const cos = Math.cos(this.rotation);
    const sin = Math.sin(this.rotation);
    return {
      x: this.centerX + x * cos - y * sin,
      y: this.centerY + this.breathingOffset + x * sin + y * cos,
    };
  }

  /**
   * 弧度 -> 分块 ID。
   */
  _angleToSliceId(angle) {
    let a = angle;
    while (a < 0) a += Math.PI * 2;
    while (a >= Math.PI * 2) a -= Math.PI * 2;
    return Math.floor(a / ((Math.PI * 2) / this.sliceCount)) % this.sliceCount;
  }
}

export default Cake;
