# 配置修改指南

本项目所有可调整参数均集中在 `config.js` 中。修改该文件后，页面会自动使用新配置，无需改动其他代码。

## 文件位置

```
d:\ROG\Desktop\生日网页\config.js
```

---

## 1. 好友信息与祝福文案

位置：`CONFIG.friend`（config.js 第 13-18 行）

| 配置项 | 说明 | 示例 |
|---|---|---|
| `nickname` | 卡片顶部昵称 | `"亲爱的朋友"` |
| `age` | 蛋糕顶层显示的年龄数字 | `25` |
| `blessing` | 祝福卡片正文 | `"愿你的每一天都如蛋糕般甜蜜..."` |
| `date` | 日期签名 | `"2026.07.06"` |

修改示例：

```js
friend: {
  nickname: "小明",
  age: 18,
  blessing: "生日快乐！愿你永远开心，万事顺遂！",
  date: "2026.07.06"
}
```

---

## 2. 蛋糕参数

位置：`CONFIG.cake`（config.js 第 25-43 行）

| 配置项 | 说明 | 默认值 |
|---|---|---|
| `sliceCount` | 蛋糕分块数 | `8` |
| `candleCount` | 顶层蜡烛数量 | `5` |
| `widthRatio` | 蛋糕底层宽度占屏幕宽度比例 | `0.65` |
| `heightRatio.bottom` | 底层蛋糕胚高度相对比例 | `2` |
| `heightRatio.top` | 顶层奶油层高度相对比例 | `1.5` |
| `breathing.amplitude` | 蛋糕呼吸浮动幅度（像素） | `5` |
| `breathing.period` | 呼吸周期（秒） | `2` |
| `drip.min / drip.max` | 奶油滴落数量范围 | `6-8` |
| `beadCount` | 糖珠总数 | `24` |
| `innerText` | 长按切蛋糕时露出的内部文字 | `"生日快乐"` |

> 底层与顶层高度比为 `bottom : top = 2 : 1.5`，即顶层高度为底层的 `1.5 / 2 = 75%`。

---

## 3. 配色方案

位置：`CONFIG.colors`（config.js 第 51-120 行）

### 3.1 背景与星空

位置：`CONFIG.colors.background`（第 53-59 行）

| 配置项 | 说明 |
|---|---|
| `deep` | 最外层深色 `#0a0518` |
| `mid` | 中间层 `#1a0f3c` |
| `light` | 径向渐变高光 `#2d1b69` |
| `nebula` | 星云叠加色 `rgba(255, 120, 200, 0.12)` |
| `star` | 星星主色 `rgba(255, 255, 255, 0.9)` |

### 3.2 双层蛋糕

位置：`CONFIG.colors.cake`（第 62-68 行）

| 配置项 | 说明 |
|---|---|
| `base` | 蛋糕胚主色 `#f5c878` |
| `baseShadow` | 蛋糕胚阴影 `#c68e3a` |
| `side` | 蛋糕侧面 `#e0a64b` |
| `cream` | 奶油主色 `#fff5e6` |
| `creamShadow` | 奶油阴影 `#e6d5c0` |

### 3.3 蜡烛火焰

位置：`CONFIG.colors.flame`（第 71-76 行）

| 配置项 | 说明 |
|---|---|
| `core` | 焰心 `#ffffff` |
| `inner` | 内焰 `#ffe66d` |
| `outer` | 外焰 `#ff8c42` |
| `glow` | 火焰光晕 `rgba(255, 140, 66, 0.55)` |

### 3.4 糖珠与年龄数字

位置：`CONFIG.colors.decoration`（第 79-84 行）

### 3.5 UI 与卡片

位置：`CONFIG.colors.ui`（第 87-92 行）和 `CONFIG.colors.card`（第 95-99 行）

### 3.6 特效粒子

位置：`CONFIG.colors.effects`（第 102-119 行）

| 配置项 | 说明 |
|---|---|
| `fireworkPalette` | 烟花配色数组 |
| `confettiPalette` | 彩屑配色数组 |
| `smoke` | 烟雾颜色 |
| `splash` | 飞溅粒子颜色 |

---

## 4. 粒子系统参数

位置：`CONFIG.particles`（config.js 第 127-139 行）

| 配置项 | 说明 | 默认值 |
|---|---|---|
| `maxCount.high` | 高端机总粒子上限 | `900` |
| `maxCount.mid` | 中端机总粒子上限 | `550` |
| `maxCount.low` | 低端机总粒子上限 | `250` |
| `glow.blur` | 柔光边缘模糊 | `8` |
| `glow.radius` | 外发光半径 | `14` |
| `easing` | 目标点缓动系数 | `0.08` |
| `starCount` | 背景星星数量 | `80` |

---

## 5. 音频参数

位置：`CONFIG.audio`（config.js 第 146-162 行）

| 配置项 | 说明 | 默认值 |
|---|---|---|
| `volume` | 默认音量（0-1） | `0.3` |
| `assets.bgm` | 背景音乐文件名 | `"bgm.mp3"` |
| `assets.blow` | 吹蜡烛音效文件名 | `"blow.mp3"` |
| `assets.firework` | 烟花音效文件名 | `"firework.mp3"` |
| `assets.cut` | 切蛋糕音效文件名 | `"cut.mp3"` |
| `assets.bite` | 啃食音效文件名 | `"bite.mp3"` |

> 将对应文件放入 `assets/` 目录即可自动使用；文件缺失时自动使用 Web Audio API 合成音效，无需额外配置。

---

## 6. 祝福卡片参数

位置：`CONFIG.card`（config.js 第 169-176 行）

| 配置项 | 说明 | 默认值 |
|---|---|---|
| `widthRatio` | 卡片宽度占屏幕比例 | `0.8` |
| `borderRadius` | 圆角（像素） | `20` |
| `bgAlpha` | 背景透明度 | `0.1` |
| `shadowAlpha` | 投影透明度 | `0.45` |
| `animationDuration` | 弹出动画时长（秒） | `0.8` |
| `easing` | 弹出缓动 | `"ease-out"` |

---

## 7. 交互参数

位置：`CONFIG.interaction`（config.js 第 203-207 行）

| 配置项 | 说明 | 默认值 |
|---|---|---|
| `tapDebounce` | 点击防抖（毫秒） | `200` |
| `longPressDuration` | 长按触发时长（毫秒） | `600` |
| `climaxConfettiDuration` | 高潮彩屑持续时间（秒） | `8` |

---

## 8. 开场动画参数

位置：`CONFIG.intro`（config.js 第 214-222 行）

| 配置项 | 说明 | 默认值 |
|---|---|---|
| `gatherDuration` | 开场汇聚总时长（秒） | `3.5` |
| `layerOrder` | 依次成型层级 | `["base", "top", "flame", "text"]` |

---

## 修改流程

1. 打开 `config.js`。
2. 找到对应配置项所在位置。
3. 修改数值或文案。
4. 保存文件。
5. 刷新浏览器即可看到效果。

> 提示：修改颜色时，建议同时同步 `css/style.css` 中的 CSS 变量，以保持非 Canvas 元素（如卡片、按钮）风格一致。
