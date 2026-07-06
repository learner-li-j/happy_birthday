# 3D 生日蛋糕照片球 - 部署详细教程

本项目为纯静态 H5 单页应用（SPA），核心文件仅一个 `index.html`，通过 CDN 引入 Three.js。部署到任意静态文件服务器即可访问。

## 项目文件清单

```
d:\ROG\Desktop\生日网页\
├── index.html              【核心文件】主页面（必须上传）
├── 生日快乐歌.mp3           【背景音乐】背景音乐文件（必须上传，与 index.html 同目录）
├── server.js               本地测试用 Node 服务器（部署不需要）
├── docs/
│   ├── deploy.md           本文档
│   └── ...
└── assets/                 可选资源目录（可选上传）
```

> **注意**：本项目为单文件 HTML + 一个 mp3 音频，CDN 引入 Three.js，无需 npm install、无需构建。
> 部署时必须同时上传 `index.html` 和 `生日快乐歌.mp3`，放在同一目录下。

---

## 一、本地预览（开发测试）

### 方式一：Node.js 服务器（推荐）

```bash
# 进入项目目录
cd d:\ROG\Desktop\生日网页

# 启动服务器（已配置好 server.js）
node server.js

# 浏览器访问
http://localhost:8080
```

### 方式二：Python 临时服务器

```bash
# Python 3
cd d:\ROG\Desktop\生日网页
python -m http.server 8080

# 浏览器访问
http://localhost:8080
```

### 方式三：VS Code Live Server 插件

1. 在 VS Code 中安装 **Live Server** 插件
2. 右键 `index.html` → **Open with Live Server**
3. 自动打开浏览器访问

---

## 二、免费快速部署（无需服务器）

### 2.1 Vercel 部署（推荐，微信可直接访问）

**优点**：免费、自动 HTTPS、全球 CDN、支持自定义域名

1. 注册 [Vercel](https://vercel.com/) 账号（可用 GitHub 登录）
2. 将项目推送到 GitHub 仓库
3. 登录 Vercel → 点击 **Add New Project**
4. 导入你的 GitHub 仓库
5. Framework Preset 选择 **Other**
6. Build Command 留空
7. Output Directory 留空（或填 `.`）
8. 点击 **Deploy**
9. 等待 1-2 分钟，获得 `https://xxx.vercel.app` 地址

**测试微信访问**：复制地址发送到微信聊天窗口，点击打开即可。

### 2.2 Netlify 部署

1. 注册 [Netlify](https://www.netlify.com/) 账号
2. 点击 **Sites** → **Add new site** → **Import an existing project**
3. 连接 GitHub 仓库
4. Build command 留空
5. Publish directory 填 `.`
6. 点击 **Deploy site**
7. 获得 `https://xxx.netlify.app` 地址

### 2.3 GitHub Pages 部署

1. 将项目推送到 GitHub 仓库
2. 进入仓库 → **Settings** → **Pages**
3. Source 选择 **Deploy from a branch**
4. Branch 选择 `main`，目录选择 `/ (root)`
5. 点击 **Save**
6. 等待 1-2 分钟，访问 `https://<用户名>.github.io/<仓库名>/`

> **注意**：GitHub Pages 国内访问速度可能较慢，不推荐作为微信分享主链接。

### 2.4 腾讯云 COS 静态网站（国内访问快）

1. 登录 [腾讯云 COS 控制台](https://console.cloud.tencent.com/cos)
2. 创建存储桶（地域选就近地域，权限选「公有读私有写」）
3. 进入存储桶 → **基础配置** → **静态网站**
4. 开启「静态网站」，索引文档填 `index.html`
5. 进入 **文件列表** → 上传 `index.html`
6. 通过「访问域名」访问

> 建议绑定自有域名并配置 SSL 证书，微信分享更稳定。

---

## 三、自有服务器部署（Nginx）

### 3.1 上传文件

将 `index.html` 上传到服务器目录，例如：
```
/var/www/birthday-cake/index.html
```

### 3.2 Nginx 配置

```nginx
server {
    listen 80;
    server_name your-domain.com;
    root /var/www/birthday-cake;
    index index.html;

    # 强制跳转 HTTPS（推荐）
    return 301 https://$server_name$request_uri;
}

server {
    listen 443 ssl http2;
    server_name your-domain.com;
    root /var/www/birthday-cake;
    index index.html;

    # SSL 证书（需替换为你的证书路径）
    ssl_certificate /path/to/cert.pem;
    ssl_certificate_key /path/to/key.pem;

    # 安全头
    add_header X-Frame-Options "SAMEORIGIN";
    add_header X-Content-Type-Options "nosniff";

    # 静态资源缓存
    location ~* \.(js|css|png|jpg|jpeg|gif|ico|svg|woff|woff2)$ {
        expires 7d;
        add_header Cache-Control "public, immutable";
    }

    # 单页应用：所有路由指向 index.html
    location / {
        try_files $uri $uri/ /index.html;
    }

    # 禁止访问隐藏文件
    location ~ /\. {
        deny all;
    }
}
```

### 3.3 重启 Nginx

```bash
sudo nginx -t
sudo systemctl reload nginx
```

---

## 四、微信分享专项配置

### 4.1 必须：HTTPS

微信内置浏览器要求所有分享页面必须使用 **HTTPS** 协议。
- ✅ Vercel / Netlify / GitHub Pages 自动提供 HTTPS
- ✅ 腾讯云 COS + CDN 可配置 HTTPS
- ⚠️ 自有服务器需自行配置 SSL 证书（推荐免费 Let's Encrypt）

### 4.2 分享卡片设置（标题 + 描述 + 缩略图）

当前页面已配置基础 Open Graph 标签。要自定义微信分享卡片，需要：

1. **准备分享缩略图**：建议尺寸 500×400px，格式 JPG/PNG，大小 < 300KB
2. 将图片上传到服务器，例如 `https://your-domain.com/share-thumb.jpg`
3. 修改 `index.html` 中的 meta 标签：

```html
<!-- 替换成你的域名和图片地址 -->
<meta property="og:title" content="19岁生日快乐">
<meta property="og:description" content="送给你的专属生日祝福，点开查看惊喜">
<meta property="og:image" content="https://your-domain.com/share-thumb.jpg">

<meta itemprop="name" content="19岁生日快乐">
<meta itemprop="description" content="送给你的专属生日祝福，点开查看惊喜">
<meta itemprop="image" content="https://your-domain.com/share-thumb.jpg">
```

### 4.3 微信分享高级定制（需公众号）

如果需要完全自定义分享标题、描述、缩略图、回调，需要使用微信 JS-SDK：

1. 注册微信公众号，获取 AppID
2. 后端配置 `jsapi_ticket` 签名接口
3. 前端引入微信 JS-SDK 并调用相关 API

> 对于普通生日祝福场景，使用 Open Graph 标签已足够，无需公众号。

---

## 五、照片配置方法

### 5.1 方法一：网页内在线配置（最简单）

1. 打开网页
2. 点击右上角 ⚙️ 配置按钮
3. 有两种添加照片的方式：
   - **URL 方式**：输入图片链接，点击「添加」
   - **本地上传**：点击上传区域，选择本地图片（支持多选）
4. 添加满 33 张照片（少于 33 张时，剩余位置显示白底序号）
5. 点击「应用配置」按钮

> 缺点：刷新页面后配置丢失，仅当前会话有效。适合临时预览。

### 5.2 方法二：修改代码永久配置（推荐）

在 `index.html` 中找到照片球创建函数，修改默认图片数组：

```javascript
// 在 createPhotoSphere 函数中，找到以下位置
const defaultImages = [
  'https://your-domain.com/photo1.jpg',
  'https://your-domain.com/photo2.jpg',
  // ... 添加共 33 张
];
```

**步骤**：
1. 将 33 张照片上传到你的服务器（或图床）
2. 获取每张图片的直链 URL
3. 编辑 `index.html`，替换 `defaultImages` 数组
4. 保存并重新部署

### 5.3 方法三：使用本地图片

如果想使用本地图片而不依赖外链：

1. 在项目根目录创建 `photos` 文件夹
2. 将 33 张图片命名为 `1.jpg`、`2.jpg`... `33.jpg`
3. 修改代码中的图片路径为相对路径：

```javascript
const defaultImages = [];
for (let i = 1; i <= 33; i++) {
  defaultImages.push(`photos/${i}.jpg`);
}
```

4. 将 `photos` 文件夹一起上传到服务器

> **注意**：照片建议压缩到每张 200KB 以内，避免加载过慢。

---

## 六、部署验证清单

部署完成后，请按以下清单检查：

### 基础功能检查
- [ ] 访问域名能正常打开页面
- [ ] 页面加载后显示 Loading 动画
- [ ] Loading 结束后显示 3D 蛋糕和照片球
- [ ] 蛋糕自动旋转
- [ ] 照片球缓慢旋转

### 交互检查
- [ ] 鼠标/手指拖拽可以旋转视角
- [ ] 电脑端滚轮可以缩放
- [ ] 右下角 + / − 按钮可以缩放视角
- [ ] 左上角 🏠 按钮可以恢复默认视角
- [ ] 点击照片可以放大/缩小
- [ ] 右上角配置按钮可以打开面板
- [ ] 配置面板可以添加 URL 和上传图片
- [ ] 右下角 🔊 按钮可以静音/取消静音
- [ ] 音量滑块可以调节音量
- [ ] 背景音乐自动循环播放（首次交互后开始）

### 手机端检查
- [ ] 微信中点击链接能正常打开
- [ ] 页面自适应手机屏幕尺寸
- [ ] 刘海屏/灵动岛区域不遮挡内容
- [ ] 底部手势条不遮挡提示文字
- [ ] 手指滑动流畅，无卡顿
- [ ] 点击照片可以放大/缩小

### 微信专项检查
- [ ] 微信中能正常显示页面
- [ ] 页面加载速度 < 3 秒
- [ ] 分享到聊天窗口有标题和描述
- [ ] 分享到朋友圈有标题和缩略图（可选）

---

## 七、常见问题

### Q1：微信中打开白屏怎么办？

**原因**：可能是 CDN 加载失败或 JS 报错。
**解决**：
1. 确保使用 HTTPS 访问
2. 检查手机网络是否正常
3. 在微信中点击右上角「...」→「在浏览器打开」看是否正常
4. 如果浏览器正常但微信白屏，可能是微信缓存问题，清缓存重试

### Q2：图片加载不出来怎么办？

**原因**：图片 URL 无效、跨域限制、网络问题。
**解决**：
1. 检查图片 URL 在浏览器中能否直接打开
2. 确保图片服务器支持 HTTPS
3. 确保图片服务器配置了 CORS（跨域资源共享）
4. 建议将图片上传到同一服务器，使用相对路径

### Q3：手机上卡顿怎么办？

**原因**：粒子数量过多或设备性能不足。
**解决**：
1. 可以减少粒子数量（修改 `createCakeLayer` 中的粒子数）
2. 减少星星数量（修改 `starCount`）
3. 降低 `setPixelRatio` 最大值

### Q4：如何修改年龄数字？

在 `index.html` 中找到 `createAgeNumber` 函数，修改：
```javascript
ctx.fillText('19', canvas.width / 2, canvas.height / 2);
// 将 '19' 改成你想要的数字
```

### Q5：如何修改 Happy Birthday 文字？

在 `index.html` 中找到 `createHappyBirthdayText` 函数，修改：
```javascript
ctx.fillText('Happy Birthday', canvas.width / 2, canvas.height / 2);
// 改成你想要的文字
```

---

## 八、性能优化建议

1. **图片压缩**：所有照片压缩到 200KB 以内，推荐使用 [TinyPNG](https://tinypng.com/)
2. **CDN 加速**：使用 Vercel / Netlify / 腾讯云 COS 等带 CDN 的服务
3. **缓存策略**：配置静态资源长期缓存
4. **粒子数量**：根据目标设备调整粒子密度
5. **预加载**：可添加首屏关键资源预加载

---

## 九、安全建议

1. 不要在页面中包含敏感个人信息
2. 私人照片建议设置访问权限或加水印
3. 分享链接仅发给指定人员
4. 如需更安全的访问控制，可接入密码验证或登录系统

---

> 如有其他部署问题，可参考各平台官方文档或搜索「静态网站部署」相关教程。
