/**
 * 主入口模块
 * 负责初始化渲染器、粒子池、蛋糕、特效、音频，处理交互事件、状态机与动画循环。
 */

import { CONFIG } from '../config.js';
import { getDeviceTier, debounce, getDistance, clamp, lerp, easeOut } from './utils.js';
import { ParticlePool, LayeredRenderer } from './particleSystem.js';
import { Cake } from './cake.js';
import { Effects } from './effects.js';
import { AudioManager } from './audio.js';

/**
 * 应用主类
 */
class BirthdayApp {
  constructor() {
    this.state = 'loading';
    this.totalTime = 0;
    this.lastTime = 0;
    this.gatherTime = 0;
    this.climaxTriggered = false;
    this.audioStarted = false;

    // 设备分级与降级
    this.deviceTier = getDeviceTier();
    this.maxParticles = CONFIG.particles.maxCount[this.deviceTier] ?? 550;

    // 触摸/鼠标状态
    this.pointerStartX = 0;
    this.pointerStartY = 0;
    this.lastPointerX = 0;
    this.lastPointerY = 0;
    this.pointerStartTime = 0;
    this.isLongPress = false;
    this.longPressTimer = null;

    this._bindElements();
    this._initSystems();
    this._initGatherCanvas();
    this._bindEvents();
  }

  /**
   * 绑定 DOM 元素。
   */
  _bindElements() {
    this.bgCanvas = document.getElementById('bgCanvas');
    this.cakeCanvas = document.getElementById('cakeCanvas');
    this.fxCanvas = document.getElementById('fxCanvas');
    this.cardCanvas = document.getElementById('cardCanvas');

    this.loading = document.getElementById('loading');
    this.cardContainer = document.getElementById('cardContainer');
    this.cardNickname = document.getElementById('cardNickname');
    this.cardBlessing = document.getElementById('cardBlessing');
    this.cardDate = document.getElementById('cardDate');
    this.volumeBtn = document.getElementById('volumeBtn');
    this.landscapeTip = document.getElementById('landscapeTip');
  }

  /**
   * 初始化渲染器、对象池、蛋糕、特效、音频。
   */
  _initSystems() {
    this.renderer = new LayeredRenderer({
      bgCanvas: this.bgCanvas,
      cakeCanvas: this.cakeCanvas,
      fxCanvas: this.fxCanvas,
    });

    // 根据设备等级预分配粒子池容量
    const poolCapacity = this.deviceTier === 'low' ? 32 : this.deviceTier === 'high' ? 96 : 64;
    this.pool = new ParticlePool({ initialCapacity: poolCapacity });
    this.pool.preallocate(['firework', 'confetti', 'splash', 'smoke']);

    this.cake = new Cake({
      ctx: this.renderer.getCakeCtx(),
      renderer: this.renderer,
      pool: this.pool,
      deviceTier: this.deviceTier,
    });

    this.effects = new Effects({
      renderer: this.renderer,
      pool: this.pool,
      deviceTier: this.deviceTier,
    });

    this.audio = new AudioManager();
  }

  /**
   * 创建用于开场汇聚效果的临时画布。
   */
  _initGatherCanvas() {
    this.gatherCanvas = document.createElement('canvas');
    this.gatherCtx = this.gatherCanvas.getContext('2d');
  }

  /**
   * 启动应用：设置尺寸、构建蛋糕、初始化特效、隐藏 loading。
   */
  start() {
    this._resize();

    // 开场预计算
    this.cake.build();
    this.effects.init();

    // 隐藏 loading，进入汇聚动画
    setTimeout(() => {
      this.loading.classList.add('hidden');
      this.state = 'gather';
      this.gatherTime = 0;
    }, 300);

    requestAnimationFrame((t) => this._loop(t));
  }

  /**
   * 响应屏幕尺寸变化：调整画布、蛋糕布局、背景、横屏提示。
   */
  _resize() {
    const width = window.innerWidth;
    const height = window.innerHeight;

    this.renderer.resize(width, height);

    // 重新构建蛋糕以适配新尺寸
    if (this.cake) {
      this.cake.build();
    }

    // 重新分布背景星星
    if (this.effects) {
      this.effects.resize();
    }

    // 调整临时画布尺寸
    if (this.gatherCanvas && this.renderer) {
      this.gatherCanvas.width = Math.floor(width * this.renderer.dpr);
      this.gatherCanvas.height = Math.floor(height * this.renderer.dpr);
      this.gatherCanvas.style.width = `${width}px`;
      this.gatherCanvas.style.height = `${height}px`;
      if (this.gatherCtx) {
        this.gatherCtx.setTransform(this.renderer.dpr, 0, 0, this.renderer.dpr, 0, 0);
      }
    }

    this._checkLandscape();
  }

  /**
   * 横屏检测：宽度 > 高度且高度 ≤ 500px 时显示提示。
   */
  _checkLandscape() {
    const width = window.innerWidth;
    const height = window.innerHeight;
    const isLandscape = width > height && height <= 500;
    this.landscapeTip.classList.toggle('visible', isLandscape);
  }

  /**
   * 绑定所有事件监听器。
   */
  _bindEvents() {
    // 首次触摸初始化音频（微信兼容）
    const firstTouchHandler = () => {
      if (this.audioStarted) return;
      this.audioStarted = true;
      this.audio.init();
      this.audio.playBGM();
    };
    document.addEventListener('touchstart', firstTouchHandler, { once: true, passive: true });
    document.addEventListener('click', firstTouchHandler, { once: true, passive: true });

    // 窗口尺寸变化
    window.addEventListener('resize', () => this._resize());
    window.addEventListener('orientationchange', () => setTimeout(() => this._resize(), 100));

    // 音量按钮
    this.volumeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const muted = this.audio.toggleMuted();
      this.volumeBtn.classList.toggle('muted', muted);
    });

    // 防抖的点击处理器（必须在蛋糕事件绑定前创建）
    this.debouncedCakeClick = debounce((x, y) => this._handleCakeClick(x, y), CONFIG.interaction.tapDebounce);
    this.debouncedBlankClick = debounce((x, y) => this._handleBlankClick(x, y), CONFIG.interaction.tapDebounce);

    // 蛋糕区域触摸/鼠标事件
    this._bindCakePointerEvents();

    // 祝福卡片长按保存
    this._bindCardSaveEvents();
  }

  /**
   * 绑定蛋糕区域的 pointer 事件：点击、长按、滑动旋转。
   */
  _bindCakePointerEvents() {
    const onDown = (e) => {
      // 双指点击：触发对称烟花
      if (e.touches && e.touches.length >= 2) {
        e.preventDefault();
        const t1 = e.touches[0];
        const t2 = e.touches[1];
        const x = (t1.clientX + t2.clientX) / 2;
        const y = (t1.clientY + t2.clientY) / 2;
        this.effects.spawnDualFireworks(x, y);
        this.audio.playOneShot('firework');
        // 增强音效：短时间内再播放一次
        setTimeout(() => this.audio.playOneShot('firework'), 80);
        return;
      }

      const touch = e.touches ? e.touches[0] : e;
      const x = touch.clientX;
      const y = touch.clientY;

      this.pointerStartX = x;
      this.pointerStartY = y;
      this.lastPointerX = x;
      this.lastPointerY = y;
      this.pointerStartTime = performance.now();
      this.isLongPress = false;

      // 启动长按计时器
      this.longPressTimer = setTimeout(() => {
        const hit = this.cake.handlePointer(x, y);
        if (hit && (hit.type === 'slice' || hit.type === 'candle')) {
          this.isLongPress = true;
          this.cake.setCutting(true);
        }
      }, CONFIG.interaction.longPressDuration);
    };

    const onMove = (e) => {
      const touch = e.touches ? e.touches[0] : e;
      const x = touch.clientX;
      const y = touch.clientY;

      // 移动超过阈值则取消长按
      if (getDistance(this.pointerStartX, this.pointerStartY, x, y) > 12) {
        clearTimeout(this.longPressTimer);
      }

      // 低端机禁用旋转手势
      if (this.deviceTier !== 'low' && e.touches && e.touches.length === 1) {
        const deltaX = x - this.lastPointerX;
        // 左右滑动调整蛋糕旋转
        this.cake.setRotation(deltaX * 0.004);
      }

      this.lastPointerX = x;
      this.lastPointerY = y;
    };

    const onUp = (e) => {
      clearTimeout(this.longPressTimer);
      const touch = e.changedTouches ? e.changedTouches[0] : e;
      const x = touch.clientX;
      const y = touch.clientY;

      // 长按结束：恢复切蛋糕并播放切蛋糕音效
      if (this.isLongPress) {
        this.cake.setCutting(false);
        this.audio.playOneShot('cut');
        this.isLongPress = false;
        return;
      }

      const duration = performance.now() - this.pointerStartTime;
      if (duration < CONFIG.interaction.longPressDuration) {
        const hit = this.cake.handlePointer(x, y);
        if (hit) {
          this.debouncedCakeClick(x, y);
        } else {
          this.debouncedBlankClick(x, y);
        }
      }
    };

    const options = { passive: false };
    this.cakeCanvas.addEventListener('touchstart', onDown, options);
    this.cakeCanvas.addEventListener('touchmove', onMove, options);
    this.cakeCanvas.addEventListener('touchend', onUp, options);
    this.cakeCanvas.addEventListener('mousedown', onDown);
    this.cakeCanvas.addEventListener('mousemove', onMove);
    this.cakeCanvas.addEventListener('mouseup', onUp);
    this.cakeCanvas.addEventListener('mouseleave', () => {
      clearTimeout(this.longPressTimer);
      if (this.isLongPress) {
        this.cake.setCutting(false);
        this.audio.playOneShot('cut');
        this.isLongPress = false;
      }
    });
  }

  /**
   * 处理蛋糕点击：蜡烛 or 分块。
   * @param {number} x
   * @param {number} y
   */
  _handleCakeClick(x, y) {
    const hit = this.cake.handlePointer(x, y);
    if (!hit) return;

    if (hit.type === 'candle') {
      const candle = this.cake.candles[hit.index];
      if (candle && candle.lit) {
        this.cake.extinguishCandle(hit.index);
        this.audio.playOneShot('blow');
      }
    } else if (hit.type === 'slice') {
      this.cake.bite(hit.sliceId);
      this.audio.playOneShot('bite');
    }
  }

  /**
   * 处理空白区域点击：生成烟花。
   * @param {number} x
   * @param {number} y
   */
  _handleBlankClick(x, y) {
    this.effects.spawnFirework(x, y);
    this.audio.playOneShot('firework');
  }

  /**
   * 显示祝福卡片。
   */
  _showCard() {
    this.cardNickname.textContent = CONFIG.friend.nickname;
    this.cardBlessing.textContent = CONFIG.friend.blessing;
    this.cardDate.textContent = CONFIG.friend.date;
    this.cardContainer.classList.add('visible');
  }

  /**
   * 绑定祝福卡片长按保存事件。
   */
  _bindCardSaveEvents() {
    let saveTimer = null;

    const startSave = () => {
      saveTimer = setTimeout(() => {
        const dataUrl = this._generateCardImage();
        this._showCardImage(dataUrl);
      }, 600);
    };

    const cancelSave = () => {
      clearTimeout(saveTimer);
    };

    this.cardContainer.addEventListener('touchstart', startSave, { passive: true });
    this.cardContainer.addEventListener('touchend', cancelSave);
    this.cardContainer.addEventListener('touchmove', cancelSave);
    this.cardContainer.addEventListener('mousedown', startSave);
    this.cardContainer.addEventListener('mouseup', cancelSave);
    this.cardContainer.addEventListener('mouseleave', cancelSave);
  }

  /**
   * 将祝福卡片内容绘制到 cardCanvas 并导出为 PNG 数据 URL。
   * @returns {string}
   */
  _generateCardImage() {
    const card = this.cardContainer.querySelector('.card');
    if (!card) return '';

    const width = card.offsetWidth;
    const height = card.offsetHeight;
    const dpr = window.devicePixelRatio || 1;

    this.cardCanvas.width = Math.floor(width * dpr);
    this.cardCanvas.height = Math.floor(height * dpr);
    this.cardCanvas.style.width = `${width}px`;
    this.cardCanvas.style.height = `${height}px`;

    const ctx = this.cardCanvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const radius = CONFIG.card.borderRadius || 20;

    // 绘制圆角矩形背景
    ctx.save();
    this._roundRect(ctx, 0, 0, width, height, radius);
    ctx.clip();

    // 卡片背景
    ctx.fillStyle = CONFIG.colors.card.bg;
    ctx.fillRect(0, 0, width, height);

    // 柔和渐变叠加
    const gradient = ctx.createLinearGradient(0, 0, 0, height);
    gradient.addColorStop(0, 'rgba(255,255,255,0.08)');
    gradient.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();

    // 边框
    ctx.save();
    ctx.strokeStyle = CONFIG.colors.card.border;
    ctx.lineWidth = 1;
    this._roundRect(ctx, 0.5, 0.5, width - 1, height - 1, radius);
    ctx.stroke();
    ctx.restore();

    // 绘制小蛋糕缩略图
    const thumbX = width / 2;
    const thumbY = 56;
    const thumbR = 32;
    ctx.save();
    ctx.beginPath();
    ctx.arc(thumbX, thumbY, thumbR, 0, Math.PI * 2);
    ctx.clip();
    const cakeGradient = ctx.createRadialGradient(
      thumbX - thumbR * 0.2,
      thumbY - thumbR * 0.2,
      0,
      thumbX,
      thumbY,
      thumbR
    );
    cakeGradient.addColorStop(0, CONFIG.colors.cake.cream);
    cakeGradient.addColorStop(0.6, CONFIG.colors.cake.base);
    cakeGradient.addColorStop(1, CONFIG.colors.cake.baseShadow);
    ctx.fillStyle = cakeGradient;
    ctx.fillRect(thumbX - thumbR, thumbY - thumbR, thumbR * 2, thumbR * 2);
    // 糖珠点缀
    ctx.fillStyle = CONFIG.colors.decoration.bead;
    for (let i = 0; i < 5; i++) {
      const angle = (i / 5) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(
        thumbX + Math.cos(angle) * thumbR * 0.55,
        thumbY + Math.sin(angle) * thumbR * 0.55,
        3,
        0,
        Math.PI * 2
      );
      ctx.fill();
    }
    ctx.restore();

    // 绘制文字
    ctx.textAlign = 'center';
    ctx.fillStyle = CONFIG.colors.ui.primary;
    ctx.font = 'bold 20px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
    ctx.fillText(CONFIG.friend.nickname, width / 2, 118);

    ctx.fillStyle = CONFIG.colors.ui.secondary;
    ctx.font = '15px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
    this._wrapText(ctx, CONFIG.friend.blessing, width / 2, 150, width - 48, 26);

    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.font = '12px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
    ctx.fillText(CONFIG.friend.date, width / 2, height - 42);

    ctx.fillStyle = CONFIG.colors.ui.accent;
    ctx.font = '11px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
    ctx.fillText('长按保存祝福卡片', width / 2, height - 20);

    return this.cardCanvas.toDataURL('image/png');
  }

  /**
   * 绘制圆角矩形路径。
   */
  _roundRect(ctx, x, y, w, h, r) {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + w - radius, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
    ctx.lineTo(x + w, y + h - radius);
    ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
    ctx.lineTo(x + radius, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
    ctx.closePath();
  }

  /**
   * 自动换行绘制文本。
   */
  _wrapText(ctx, text, x, y, maxWidth, lineHeight) {
    const chars = text.split('');
    let line = '';
    let cy = y;

    for (let i = 0; i < chars.length; i++) {
      const testLine = line + chars[i];
      const metrics = ctx.measureText(testLine);
      if (metrics.width > maxWidth && line) {
        ctx.fillText(line, x, cy);
        line = chars[i];
        cy += lineHeight;
      } else {
        line = testLine;
      }
    }
    ctx.fillText(line, x, cy);
  }

  /**
   * 显示生成的祝福卡片图片覆盖层，适配微信长按保存。
   * @param {string} dataUrl
   */
  _showCardImage(dataUrl) {
    let img = document.getElementById('cardImage');
    if (!img) {
      img = document.createElement('img');
      img.id = 'cardImage';
      img.alt = '祝福卡片';
      img.style.cssText = `
        position: fixed;
        inset: 0;
        z-index: 50;
        width: 100%;
        height: 100%;
        object-fit: contain;
        background: rgba(0,0,0,0.88);
        padding: 24px;
        box-sizing: border-box;
        -webkit-tap-highlight-color: transparent;
      `;
      img.addEventListener('click', () => {
        img.style.display = 'none';
      });
      document.body.appendChild(img);
    }
    img.src = dataUrl;
    img.style.display = 'block';
  }

  /**
   * 更新状态机。
   * @param {number} dt
   */
  _updateState(dt) {
    if (this.state === 'gather') {
      this.gatherTime += dt;
      if (this.gatherTime >= CONFIG.intro.gatherDuration) {
        this.state = 'idle';
      }
    } else if (this.state === 'idle' || this.state === 'climax') {
      // 全部蜡烛熄灭：进入高潮
      if (this.cake.isAllCandlesOut() && !this.climaxTriggered) {
        this.state = 'climax';
        this.climaxTriggered = true;
        this.effects.spawnClimax();
        this._showCard();
      } else if (this.cake.isAllSlicesEaten()) {
        // 全部分块被吃完：进入重置
        this.state = 'reset';
      }
    } else if (this.state === 'reset') {
      // 蛋糕重新汇聚完成后回到 idle
      if (this.cake.state === 'idle') {
        this.state = 'idle';
      }
    }
  }

  /**
   * 对蛋糕画布应用开场汇聚的裁剪/透明度/缩放效果。
   */
  _applyGatherMask() {
    const ctx = this.renderer.getCakeCtx();
    if (!ctx) return;

    const width = this.renderer.width;
    const height = this.renderer.height;
    const progress = clamp(this.gatherTime / CONFIG.intro.gatherDuration, 0, 1);
    const alpha = easeOut(progress);
    const scale = lerp(0.92, 1, easeOut(progress));
    const revealY = height * (1 - progress); // 裁剪线从底部向顶部移动

    // 将当前蛋糕画布内容复制到临时画布
    this.gatherCtx.clearRect(0, 0, width, height);
    this.gatherCtx.drawImage(this.cakeCanvas, 0, 0);

    // 清空蛋糕画布并按汇聚参数重绘
    ctx.clearRect(0, 0, width, height);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(this.cake.centerX, this.cake.centerY);
    ctx.scale(scale, scale);
    ctx.translate(-this.cake.centerX, -this.cake.centerY);
    ctx.beginPath();
    ctx.rect(0, revealY, width, height - revealY);
    ctx.clip();
    ctx.drawImage(this.gatherCanvas, 0, 0);
    ctx.restore();
  }

  /**
   * 动画主循环。
   */
  _loop(timestamp) {
    if (!this.lastTime) this.lastTime = timestamp;
    const dt = Math.min((timestamp - this.lastTime) / 1000, 0.05);
    this.lastTime = timestamp;
    this.totalTime += dt;

    // 更新特效与蛋糕
    this.effects.update(dt);
    this.cake.update(dt, this.totalTime);

    // 更新状态机
    this._updateState(dt);

    // 绘制背景与特效
    this.effects.draw();

    // 绘制蛋糕：gather 状态应用裁剪揭示
    if (this.state === 'gather') {
      this.cake.draw();
      this._applyGatherMask();
    } else {
      this.cake.draw();
    }

    requestAnimationFrame((t) => this._loop(t));
  }
}

// 页面加载完成后启动（Node 静态语法检查时跳过 DOM 操作）
if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      const app = new BirthdayApp();
      app.start();
    });
  } else {
    const app = new BirthdayApp();
    app.start();
  }
}
