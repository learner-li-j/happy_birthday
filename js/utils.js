/**
 * 通用工具函数模块
 * 提供数学运算、颜色转换、坐标变换、设备分级、防抖、缓动等基础能力。
 */

import { CONFIG } from '../config.js';

/**
 * 将数值限制在 [min, max] 区间内。
 * @param {number} v - 输入值
 * @param {number} min - 最小值
 * @param {number} max - 最大值
 * @returns {number}
 */
export function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

/**
 * 线性插值：在 a 与 b 之间按 t 插值。
 * @param {number} a
 * @param {number} b
 * @param {number} t - 插值系数 [0, 1]
 * @returns {number}
 */
export function lerp(a, b, t) {
  return a + (b - a) * t;
}

/**
 * 生成 [min, max) 范围内的随机浮点数。
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
export function rand(min, max) {
  return Math.random() * (max - min) + min;
}

/**
 * 生成 [min, max] 范围内的随机整数。
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
export function randInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

/**
 * 从颜色数组中随机选取一个颜色值。
 * @param {string[]} arr
 * @returns {string}
 */
export function randColor(arr) {
  if (!arr || arr.length === 0) return '#ffffff';
  return arr[Math.floor(Math.random() * arr.length)];
}

/**
 * 将十六进制颜色转换为 rgba 字符串。
 * 支持 #rgb、#rrggbb、#rgba、#rrggbbaa 四种格式。
 * @param {string} hex
 * @param {number} alpha - 透明度 [0, 1]
 * @returns {string}
 */
export function hexToRgba(hex, alpha) {
  if (!hex || typeof hex !== 'string') return `rgba(255,255,255,${alpha})`;

  // 若已是 rgba/rgb 格式则直接替换 alpha
  if (hex.startsWith('rgba(') || hex.startsWith('rgb(')) {
    const parts = hex.match(/[\d.]+/g);
    if (!parts || parts.length < 3) return `rgba(255,255,255,${alpha})`;
    return `rgba(${parts[0]}, ${parts[1]}, ${parts[2]}, ${alpha})`;
  }

  let c = hex.replace('#', '');
  if (c.length === 3 || c.length === 4) {
    c = c.split('').map((ch) => ch + ch).join('');
  }
  if (c.length !== 6 && c.length !== 8) return `rgba(255,255,255,${alpha})`;

  const r = parseInt(c.substring(0, 2), 16);
  const g = parseInt(c.substring(2, 4), 16);
  const b = parseInt(c.substring(4, 6), 16);
  const a = c.length === 8 ? parseInt(c.substring(6, 8), 16) / 255 : alpha;

  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

/**
 * 角度转弧度。
 * @param {number} deg
 * @returns {number}
 */
export function toRad(deg) {
  return (deg * Math.PI) / 180;
}

/**
 * 弧度转角度。
 * @param {number} rad
 * @returns {number}
 */
export function toDeg(rad) {
  return (rad * 180) / Math.PI;
}

/**
 * 极坐标转笛卡尔坐标。
 * @param {number} cx - 圆心 x
 * @param {number} cy - 圆心 y
 * @param {number} r - 半径
 * @param {number} angleRad - 弧度
 * @returns {{x: number, y: number}}
 */
export function polarToCartesian(cx, cy, r, angleRad) {
  return {
    x: cx + r * Math.cos(angleRad),
    y: cy + r * Math.sin(angleRad),
  };
}

/**
 * 笛卡尔坐标转极坐标，角度归一化到 [0, 2π)。
 * @param {number} cx - 圆心 x
 * @param {number} cy - 圆心 y
 * @param {number} x
 * @param {number} y
 * @returns {{r: number, angle: number}}
 */
export function cartesianToPolar(cx, cy, x, y) {
  const dx = x - cx;
  const dy = y - cy;
  let angle = Math.atan2(dy, dx);
  if (angle < 0) angle += Math.PI * 2;
  return {
    r: Math.sqrt(dx * dx + dy * dy),
    angle,
  };
}

/**
 * 计算两点之间的欧几里得距离。
 * @param {number} x1
 * @param {number} y1
 * @param {number} x2
 * @param {number} y2
 * @returns {number}
 */
export function getDistance(x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  return Math.sqrt(dx * dx + dy * dy);
}

/**
 * 根据设备内存与逻辑核心数返回性能等级。
 * 优先读取 CONFIG.performance 中的阈值。
 * @returns {'high' | 'mid' | 'low'}
 */
export function getDeviceTier() {
  const perf = CONFIG.performance || {};
  const high = perf.highEndThreshold || { memoryGB: 8, cores: 8 };
  const low = perf.lowEndThreshold || { memoryGB: 4, cores: 4 };

  const memory = navigator.deviceMemory || 4;
  const cores = navigator.hardwareConcurrency || 4;

  if (memory >= high.memoryGB && cores >= high.cores) {
    return 'high';
  }
  if (memory <= low.memoryGB || cores <= low.cores) {
    return 'low';
  }
  return 'mid';
}

/**
 * 防抖函数：指定等待时间内多次调用只执行最后一次。
 * @param {Function} fn
 * @param {number} wait - 等待毫秒数
 * @returns {Function}
 */
export function debounce(fn, wait) {
  let timer = null;
  return function (...args) {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      fn.apply(this, args);
      timer = null;
    }, wait);
  };
}

/**
 * easeOut 缓动：先快后慢。
 * @param {number} t - [0, 1]
 * @returns {number}
 */
export function easeOut(t) {
  return 1 - Math.pow(1 - clamp(t, 0, 1), 3);
}

/**
 * easeInOut 缓动：两端慢、中间快。
 * @param {number} t - [0, 1]
 * @returns {number}
 */
export function easeInOut(t) {
  const v = clamp(t, 0, 1);
  return v < 0.5 ? 4 * v * v * v : 1 - Math.pow(-2 * v + 2, 3) / 2;
}

/**
 * 正弦周期缓动，可用于周期性呼吸、摇摆等效果。
 * @param {number} t - 时间输入，通常为秒
 * @param {number} period - 周期长度（秒），默认 2
 * @returns {number}
 */
export function sinEase(t, period = 2) {
  if (period <= 0) period = 2;
  return Math.sin((t * Math.PI * 2) / period);
}
