# 姑苏 · 立体游记

苏州立体书互动网页，纯静态站点（无构建、无后端）。

**在线访问：https://komaeda307.github.io/suzhou-popup-book/**

## 说明

- 入口为根目录 `index.html`，所有素材内嵌在 `data/*.js`，直接以静态文件发布即可。
- 根目录已放置 `.nojekyll`，GitHub Pages 跳过 Jekyll，按原样发布。
- 字体（Google Fonts）与地图底图（OpenFreeMap）需联网；断网时自动降级为系统字体、地图仅显示景点与路线。
- 本地预览：任意静态服务器指向仓库根目录，例如 `npx serve .`。
- 素材与照片版权信息见页面内「图片出处」，实景照片来自 Wikimedia Commons（CC BY / CC BY-SA）。

## 目录

```
index.html
app.js            # 应用主逻辑（含内嵌模块）
css/style.css
css/ui.css
data/*.js         # 内嵌素材包：书页、卡片、照片、场景等
vendor/           # Spine 运行时、MapLibre GL
使用说明.txt
```
