// 由 tools/standalone.mjs 生成，请勿直接修改（源码在 src/）
(() => {
"use strict";
const __defs = {}, __cache = {};
function __req(id) {
  if (__cache[id]) return __cache[id];
  const __exports = (__cache[id] = {});
  __defs[id](__exports);
  return __exports;
}
__defs["src/main.js"] = function (__exports) {
(async () => {

/* global spine */
// 整屏即书：canvas 铺满视口，横屏左右两页、竖屏上下两页。
const { SPREAD_CONTENT, CHAPTERS, chapterSpread } = __req("src/content.js");
const { assetURL, loadJSON, PACK } = __req("src/asset.js");
const CONTENT = SPREAD_CONTENT; // 页签、文案按跨页计
const { composePage, loadFonts, STAMP_SPOT, homeSlots, setHomeMap } = __req("src/pagetext.js");
const { artTransform, pageRects, reservedScreen, layoutCards } = __req("src/layout.js");
const { LAYOUT } = __req("src/zones.js");
const { store } = __req("src/store.js");
const { drawStamp } = __req("src/ui/index.js");
const { createHomeOverlay } = __req("src/ui/homemap.js");
const { createMechs } = __req("src/mechs.js");
const { CARD_INFO } = __req("src/content.js");

const meta = await loadJSON("assets/book.meta.json");
const PAGE_TIME = meta.pageTime;
const PEEK_T = 0.16; // 指针停在外侧页边时，书页微微掀起

const $ = (id) => document.getElementById(id);
const canvas = $("book");

// ---------- 朝向与尺寸 ----------
let orient = null; // "landscape" | "portrait"
const M = () => meta[orient];
const dur = (name) => M().durations[name] ?? 0;
const has = (name) => name in M().durations;
const view = { W: 1, H: 1, sx: 1, sy: 1, sc: 1, dpr: 1 }; // sx/sy：书页平面 → CSS 像素；sc：卡片等比缩放

const detectOrient = () => (innerWidth < innerHeight * 0.9 ? "portrait" : "landscape");

// ---------- 书本状态 ----------
const book = { cur: 0, anim: "open_0", t: 0, target: 0, speed: 1, shown: -1, drag: null, queue: [] };
const isTurn = (a) => a.startsWith("next_") || a.startsWith("prev_");
const turnTarget = (a) => { const k = +a.split("_")[1]; return a.startsWith("next_") ? k + 1 : k - 1; };
const peeking = () => isTurn(book.anim) && !book.drag && book.target <= PEEK_T && book.t <= PEEK_T + 1e-6;

function settle(index) {
  book.cur = index;
  book.anim = `spread_${index}`;
  book.t = book.target = 0;
  if (book.queue.length) go(book.queue.shift());
}

function go(dir) {
  if (book.drag) return false;
  const name = dir > 0 ? `next_${book.cur}` : `prev_${book.cur}`;
  if (!has(name)) return false;
  if (isTurn(book.anim) && book.anim !== name) {
    if (!peeking()) return false;
    book.anim = name; book.t = 0;
  }
  if (book.anim !== name) { book.anim = name; book.t = 0; }
  book.target = dur(name);
  book.speed = book.queue.length ? 1.6 : 1;
  hideHint();
  return true;
}

function jumpTo(i) {
  if (i === book.cur || book.drag) return;
  const dir = i > book.cur ? 1 : -1;
  book.queue = Array(Math.abs(i - book.cur) - 1).fill(dir);
  if (!go(dir)) book.queue = [];
}

// ---------- Spine ----------
let renderer, atlas, glContext;
const skel = {};
const composed = new Set(); // 运行时合成的贴图（重新合成时释放旧的）

function loadSkeleton(c, name) {
  const json = new spine.SkeletonJson(new spine.AtlasAttachmentLoader(atlas));
  const data = json.readSkeletonData(c.assetManager.require(`book_${name}.json`));
  const skeleton = new spine.Skeleton(data);
  const state = new spine.AnimationState(new spine.AnimationStateData(data));
  state.setAnimation(0, "ambient", true);
  return { skeleton, state, data };
}

// ---------- 布局：底图换算 + 纸卡定位 ----------
// 每个跨页一份 artTransform；纸卡、平贴精灵都按它从底图坐标换算到屏幕，再由布局引擎避让文字区
const art = {}; // `${i}_${orient}` → HTMLImageElement
const placed = {}; // 卡片 id → { x, y, s, rect }（屏幕坐标）
const tfs = []; // 当前朝向下每个跨页的 artTransform
const artKey = (i) => `${i}_${orient}`;
function loadArt(o) {
  return Promise.all(meta.art.map((a, i) => {
    const key = `${i}_${o}`;
    if (art[key]) return art[key].decode?.().catch(() => {});
    const img = new Image();
    img.src = assetURL(a[o === "landscape" ? "land" : "port"]);
    art[key] = img;
    return img.decode().catch(() => {});
  }));
}
function spreadTf(i) {
  const img = art[artKey(i)];
  const iw = img?.naturalWidth || (orient === "landscape" ? 1536 : 1024), ih = img?.naturalHeight || (orient === "landscape" ? 1024 : 1536);
  const f = meta.art[i].focus?.[orient === "landscape" ? "land" : "port"] ?? [0.5, 0.5];
  return artTransform(view.W, view.H, iw, ih, f);
}
function applyView() {
  const { data } = skel[orient];
  const paper = data.findBone("paper");
  paper.scaleX = view.sx; paper.scaleY = view.sy;
  const Mo = M();
  meta.art.forEach((_, i) => {
    const tf = (tfs[i] = spreadTf(i));
    const zones = reservedScreen(orient, SPREAD_CONTENT[i].type, view.W, view.H);
    Object.assign(placed, layoutCards(Mo, Mo.spreadCards[i], tf, zones, view.W, view.H));
    const s = tf.dw / Mo.art.w;
    for (const id of Mo.spreadFlats[i]) {
      const f = Mo.flats[id], b = data.findBone(`${id}_o`), [x, y] = tf.toScreen(f.u, f.v);
      b.x = x - view.W / 2; b.y = view.H - y; b.scaleX = b.scaleY = s;
    }
  });
  for (const [id, p] of Object.entries(placed)) {
    if (!Mo.cards[id]) continue;
    const b = data.findBone(id), sh = data.findBone(`${id}_sh`);
    b.x = p.x - view.W / 2; b.y = view.H - p.y; b.scaleX = b.scaleY = p.s;
    sh.x = b.x; sh.y = b.y + 8 * p.s; sh.scaleX = sh.scaleY = p.s;
  }
}

// 重新合成书页贴图：整幅底图按 artTransform 裁切 + 印上文字（文字随纸翻动）
let composeToken = 0;
const itemImgs = {};
const itemsReady = Promise.all(Object.entries(meta.items).map(([k, src]) => { const im = new Image(); im.src = assetURL(src); itemImgs[k] = im; return im.decode().catch(() => {}); }));
async function composeAll(only = null) {
  if (!atlas || !orient) return;
  const token = ++composeToken, o = orient;
  await Promise.all([loadArt(o), itemsReady]);
  if (token !== composeToken || o !== orient) return;
  const pr = pageRects(orient, view.W, view.H);
  const px = Math.min(view.dpr, 2048 / Math.max(pr.first.w, pr.first.h));
  const checkins = store.all();
  M().pages.forEach((s, i) => {
    if (only !== null && i !== only) return;
    const sc = SPREAD_CONTENT[i], tf = spreadTf(i), img = art[artKey(i)];
    for (const [role, id] of [["first", s.L], ["second", s.R]]) {
      const cv = composePage({ img, tf, page: pr[role], px, spread: i, role, orient, checkin: role === "second" && sc.chapter !== undefined ? store.get(sc.chapter) : null, checkins,
        mstate: mechs.composeState(i), flaps: meta.flaps[i], wheel: meta.wheels[i], imgs: itemImgs });
      const page = atlas.pages.find((p) => p.name === `img/${id}.png`);
      const old = page.texture;
      page.setTexture(new spine.GLTexture(glContext, cv, true));
      if (composed.has(old)) { old.dispose(); composed.delete(old); }
      composed.add(page.texture);
    }
  });
  if (!document.body.classList.contains("ready")) {
    // 首次合成完成：揭开加载层，从头播放首页的立起动画
    $("loading").classList.add("gone");
    document.body.classList.add("ready");
    if (book.anim === "open_0") book.t = 0;
  }
  if (only === null || only === 0) homeOverlay.refresh();
}

function measure() {
  view.W = canvas.clientWidth; view.H = canvas.clientHeight;
  view.dpr = Math.min(2.5, window.devicePixelRatio || 1);
  const { w, h } = M().spread;
  view.sx = view.W / w; view.sy = view.H / h;
  view.sc = Math.min(view.sx, view.sy);
  document.documentElement.style.setProperty("--u", Math.max(0.62, Math.min(1.25, Math.min(view.W, view.H) / 720)).toFixed(3));
}

function setOrientation(next) {
  const first = orient === null;
  orient = next;
  document.body.classList.toggle("is-portrait", orient === "portrait");
  measure();
  applyView();
  if (first) { book.anim = "open_0"; book.t = 0; book.target = dur("open_0"); }
  else { book.queue = []; book.drag = null; settle(book.cur); }
  composeAll();
  layoutOverlays(true);
}

const app = {
  loadAssets(c) {
    // 发布版：素材从内嵌数据加载（Spine 的 setRawDataURI，键为去掉 pathPrefix 的相对路径）
    if (PACK) for (const [k, v] of Object.entries(PACK)) if (k.startsWith("assets/")) c.assetManager.setRawDataURI(k.slice(7), v);
    c.assetManager.loadTextureAtlas("book.atlas");
    c.assetManager.loadJson("book_landscape.json");
    c.assetManager.loadJson("book_portrait.json");
  },
  initialize(c) {
    renderer = c.renderer;
    glContext = c.context;
    atlas = c.assetManager.require("book.atlas");
    skel.landscape = loadSkeleton(c, "landscape");
    skel.portrait = loadSkeleton(c, "portrait");
    renderer.resize(spine.ResizeMode.Expand);
    setOrientation(detectOrient());
    loadFonts().then(() => composeAll()); // 网络字体就绪后重新印一遍
    setTimeout(hideHint, 8000);
  },
  update(c, delta) {
    delta = Math.min(delta, 1 / 20);
    if (!book.drag && book.t !== book.target) {
      const step = delta * book.speed;
      book.t = book.t < book.target ? Math.min(book.target, book.t + step) : Math.max(book.target, book.t - step);
      if (book.t === book.target) onArrive();
      // 连续跳页：书页一落下就翻下一页
      else if (book.queue.length && isTurn(book.anim) && book.target > PAGE_TIME && book.t >= PAGE_TIME) settle(turnTarget(book.anim));
    }
    let showing = book.cur;
    if (isTurn(book.anim) && book.t > PAGE_TIME * 0.5) showing = turnTarget(book.anim);
    if (showing !== book.shown) showContent(showing);
    const idle = book.anim.startsWith("spread_") && book.drag === null;
    const isChapter = SPREAD_CONTENT[book.shown]?.type === "chapter";
    homeOverlay.setVisible(idle && book.shown === 0 && !sheetOpen());
    document.body.classList.toggle("turning", isTurn(book.anim) && book.t > PEEK_T);
    if (idle && mechsBuilt !== `${book.shown}_${orient}`) { mechsBuilt = `${book.shown}_${orient}`; mechs.build(book.shown); buildDots(); }
    mechs.setVisible(idle);
    $("dots").classList.toggle("off", !idle);
    $("stamp-spot").classList.toggle("off", !idle || stamping || !isChapter);
    $("tips").toggle(idle && isChapter);
    $("view-spot").classList.toggle("off", !idle || !meta.views?.[book.shown]);

    const { skeleton, state, data } = skel[orient];
    skeleton.setToSetupPose();
    state.update(delta);
    state.apply(skeleton);
    data.findAnimation(book.anim).apply(skeleton, book.t, book.t, false, null, 1, spine.MixBlend.setup, spine.MixDirection.mixIn);
    mechs.update(delta);
    mechs.applyBones(skeleton, data);
    if (mechs.dragging()) placeDots();
    skeleton.updateWorldTransform(spine.Physics.update);
  },
  render(c) {
    renderer.resize(spine.ResizeMode.Expand);
    const cam = renderer.camera;
    cam.zoom = 1 / (canvas.width / canvas.clientWidth); // 1 世界单位 = 1 CSS 像素
    cam.position.x = 0;
    cam.position.y = view.H / 2;
    cam.update();
    c.clear(0, 0, 0, 0);
    renderer.begin();
    renderer.drawSkeleton(skel[orient].skeleton, false);
    renderer.end();
  },
  error(c, errors) {
    $("loading").textContent = "素材加载失败：" + Object.keys(errors).join(", ");
    console.error(errors);
  },
};

function onArrive() {
  const a = book.anim;
  if (a.startsWith("open_")) return settle(book.cur);
  if (!isTurn(a)) return;
  if (book.t >= dur(a) - 1e-6) settle(turnTarget(a));
  else if (book.t <= 0) settle(book.cur);
}

// ---------- 坐标换算 ----------
function toPlane(e) {
  const r = canvas.getBoundingClientRect();
  const wx = e.clientX - r.left - r.width / 2, wy = r.height - (e.clientY - r.top);
  return { x: wx / view.sx, y: wy / view.sy };
}
// 指针在哪一页（dir: 1=第二页/下一页方向，-1=第一页）以及距书脊的远近（0~1）
function zoneOf(p) {
  const { hinge, page } = M();
  const along = orient === "landscape" ? p.x - hinge[0] : hinge[1] - p.y;
  return { dir: along > 0 ? 1 : -1, edge: Math.abs(along) / page };
}
const axis = (p) => (orient === "landscape" ? -p.x : p.y); // 朝“向后翻”方向拖动时增大

// ---------- 页签 ----------
const tabsEl = $("tabs");
const tabs = CONTENT.map((c, i) => {
  const b = document.createElement("button");
  b.className = "tab";
  b.style.setProperty("--tab", c.tab);
  b.innerHTML = `<span class="tab-num">${c.num}</span><span class="tab-name">${c.short}</span>`;
  b.title = c.place;
  b.setAttribute("aria-label", `跳到第${c.num}章 ${c.place}`);
  b.addEventListener("click", () => jumpTo(i));
  tabsEl.appendChild(b);
  return b;
});

function layoutOverlays(instant = false) {
  if (!orient) return;
  if (instant) document.body.classList.add("no-anim");
  // 页签按可用高度均分：横屏在 42%–96% 屏高之间（翻过的在左、未翻的在右，高度不变），竖屏统一在左侧 27%–97%
  const n = tabs.length, [y0, y1] = orient === "landscape" ? [0.42, 0.96] : [0.27, 0.97];
  const step = ((y1 - y0) * view.H) / Math.max(1, n - 1);
  document.documentElement.style.setProperty("--tab-h", `${Math.min(64 * parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--u") || 1), step - 6)}px`);
  tabs.forEach((el, i) => {
    const turned = i === 0 || book.shown >= i;
    const side = orient === "landscape" && !turned ? "right" : "left";
    const y = y0 * view.H + i * step;
    el.classList.toggle("turned", turned && i !== book.shown);
    el.dataset.side = side;
    el.style.top = `${y}px`;
    el.style.left = side === "left" ? "0px" : `${view.W}px`;
    el.classList.toggle("on", i === book.shown);
  });
  // 工具签：横屏贴右侧书口上部，竖屏贴左侧书口上部
  [$("open-map"), $("open-passport"), $("open-index")].forEach((el, k) => {
    const side = orient === "landscape" ? "right" : "left";
    el.dataset.side = side;
    el.style.left = side === "right" ? `${view.W}px` : "0px";
    el.style.top = `${view.H * (orient === "landscape" ? 0.15 + k * 0.155 : 0.1 + k * 0.09)}px`;
  });
  placeStampSpot();
  placeViewSpot();
  mechs.place();
  placeDots();
  // 拉签：第二页下沿（横屏右页，竖屏下页），位于简介与盖章处之间
  $("tips").place(orient === "landscape" ? { x: view.W / 2 + (view.W / 2) * 0.45, left: view.W / 2, w: view.W / 2 } : { x: view.W * 0.3, left: 0, w: view.W });
  if (instant) requestAnimationFrame(() => requestAnimationFrame(() => document.body.classList.remove("no-anim")));
}

// 盖章处在屏幕上的位置（第二页：横屏右半屏，竖屏下半屏）
function stampSpotRect() {
  const sp = STAMP_SPOT[orient];
  const pw = orient === "landscape" ? view.W / 2 : view.W, ph = orient === "landscape" ? view.H : view.H / 2;
  const ox = orient === "landscape" ? view.W / 2 : 0, oy = orient === "landscape" ? 0 : view.H / 2;
  return { x: ox + sp.u * pw, y: oy + sp.v * ph, d: sp.d * Math.min(pw, ph) };
}
// 框景卡窗洞在屏幕上的位置（卡片静止立起时，取布局引擎的结果）
function viewSpotRect(i = book.shown) {
  const v = meta.views?.[i], p = v && placed[v.id];
  if (!p) return null;
  const { x0, y0, x1, y1 } = p.rect, w = x1 - x0, h = y1 - y0;
  const [bx, by, bw, bh] = v.box, [fw, fh] = v.size;
  return { x: x0 + (bx / fw) * w, y: y0 + (by / fh) * h, w: (bw / fw) * w, h: (bh / fh) * h };
}
function placeViewSpot() {
  const el = $("view-spot"), r = viewSpotRect();
  if (!r) return el.classList.add("off");
  Object.assign(el.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` });
}
function placeStampSpot() {
  const el = $("stamp-spot"), r = stampSpotRect();
  Object.assign(el.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.d}px`, height: `${r.d}px` });
  const ch = SPREAD_CONTENT[book.shown]?.chapter;
  const rec = ch === undefined ? null : store.get(ch);
  el.classList.toggle("done", !!rec);
  el.setAttribute("aria-label", rec ? `${CHAPTERS[ch].place} 已打卡，查看` : "在此盖章打卡");
}

// ---------- 指针：拖动翻页 + 页边 peek ----------
canvas.addEventListener("pointerdown", (e) => {
  if (!renderer) return;
  if (mechs.pointerDown(e)) { canvas.setPointerCapture(e.pointerId); canvas.classList.add("grabbing"); hideHint(); return; }
  const p = toPlane(e), z = zoneOf(p);
  const name = z.dir > 0 ? `next_${book.cur}` : `prev_${book.cur}`;
  if (!has(name)) return;
  if (isTurn(book.anim) && book.anim !== name && !peeking()) return;
  if (book.anim !== name) { book.anim = name; book.t = 0; }
  book.queue = [];
  book.drag = { dir: z.dir, a0: axis(p), t0: book.t, x0: e.clientX, y0: e.clientY, moved: 0, last: axis(p), v: 0, time: performance.now() };
  canvas.setPointerCapture(e.pointerId);
  canvas.classList.add("grabbing");
  hideHint();
});

canvas.addEventListener("pointermove", (e) => {
  if (!renderer) return;
  if (mechs.pointerMove(e)) return;
  const p = toPlane(e), d = book.drag;
  if (d) {
    const a = axis(p), now = performance.now();
    d.moved = Math.max(d.moved, Math.hypot(e.clientX - d.x0, e.clientY - d.y0));
    d.v = (((a - d.last) * d.dir) / Math.max(1, now - d.time)) * (orient === "landscape" ? view.sx : view.sy); // CSS 像素/毫秒
    d.last = a; d.time = now;
    book.t = Math.max(0, Math.min(PAGE_TIME, d.t0 + (((a - d.a0) * d.dir) / 900) * PAGE_TIME));
    return;
  }
  if (e.pointerType !== "mouse") return;
  const z = zoneOf(p), k = book.cur;
  const name = z.edge > 0.72 ? (z.dir > 0 ? `next_${k}` : `prev_${k}`) : null;
  canvas.classList.toggle("can-turn", !!name && has(name));
  if (name && has(name) && (book.anim === `spread_${k}` || (peeking() && book.anim === name))) {
    book.anim = name; book.target = PEEK_T; book.speed = 0.6;
  } else if (peeking()) {
    book.target = 0; book.speed = 0.6;
  }
});

function endDrag() {
  if (mechs.pointerUp()) { canvas.classList.remove("grabbing"); return; }
  const d = book.drag;
  if (!d) return;
  book.drag = null;
  canvas.classList.remove("grabbing");
  const commit = d.moved < 6 || d.v > 0.5 || book.t > PAGE_TIME * 0.35;
  book.target = commit ? dur(book.anim) : 0;
  book.speed = commit ? 1 : 1.6;
}
canvas.addEventListener("pointerup", endDrag);
canvas.addEventListener("pointercancel", endDrag);
canvas.addEventListener("pointerleave", () => { if (peeking()) book.target = 0; });

window.addEventListener("keydown", (e) => {
  if (sheetOpen()) return;
  const fwd = ["ArrowRight", "ArrowDown", "PageDown", " "], back = ["ArrowLeft", "ArrowUp", "PageUp"];
  if (fwd.includes(e.key)) { e.preventDefault(); go(1); }
  if (back.includes(e.key)) { e.preventDefault(); go(-1); }
});
$("next").addEventListener("click", () => go(1));
$("prev").addEventListener("click", () => go(-1));

let resizeTimer = 0;
window.addEventListener("resize", () => {
  if (!renderer) return;
  renderer.resize(spine.ResizeMode.Expand);
  const next = detectOrient();
  if (next !== orient) return setOrientation(next);
  measure(); applyView(); layoutOverlays(true);
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => composeAll(), 160); // 合成贴图较重，窗口停止变化后再做
});

// ---------- 打卡：盖章 ----------
let stamping = false;
$("stamp-spot").addEventListener("click", () => {
  const i = SPREAD_CONTENT[book.shown]?.chapter;
  if (i === undefined) return;
  const rec = store.get(i);
  if (rec) return $("toast").show({ place: i, date: rec.date, fresh: false });
  if (stamping) return;
  stamping = true;
  const r = stampSpotRect(), size = r.d * 0.98;
  const date = new Date().toISOString();
  // 落章动画：与书页上最终的印完全同位、同角度，落定后无缝换成纸上的印
  const drop = document.createElement("div");
  drop.className = "stamp-drop";
  Object.assign(drop.style, { left: `${r.x}px`, top: `${r.y}px` });
  const cv = document.createElement("canvas");
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  cv.width = cv.height = Math.round(size * 1.3 * dpr);
  cv.style.width = cv.style.height = `${size * 1.3}px`;
  const ctx = cv.getContext("2d");
  ctx.scale(dpr, dpr);
  drawStamp(ctx, i, size * 0.65, size * 0.65, size, { date, alpha: 0.92 });
  drop.appendChild(cv);
  document.body.appendChild(drop);
  setTimeout(() => { canvas.classList.add("thump"); navigator.vibrate?.(18); }, 430);
  setTimeout(() => {
    canvas.classList.remove("thump");
    const saved = store.checkin(i); // 触发重新合成书页（印落在纸上）
    requestAnimationFrame(() => { drop.classList.add("fade"); setTimeout(() => drop.remove(), 400); });
    stamping = false;
    $("toast").show({ place: i, date: saved.date, fresh: true });
  }, 700);
});

function updateStampCount() { $("stamp-count").textContent = `${store.count()}/${CHAPTERS.length}`; }
store.subscribe(() => { composeAll(); updateStampCount(); placeStampSpot(); });
// 换朝向时另一套底图在后台预载
setTimeout(() => loadArt(orient === "landscape" ? "portrait" : "landscape"), 4000);
updateStampCount();

// 推窗见景：以窗洞为圆心展开实景
$("view-spot").addEventListener("click", () => {
  const i = book.shown, r = viewSpotRect(i);
  if (!r) return;
  $("view").open(SPREAD_CONTENT[i].chapter, { x: r.x + r.w / 2, y: r.y + r.h / 2, r: Math.min(r.w, r.h) / 2 }, meta.views[i].photo);
});

// 组件事件
const sheets = () => [$("map"), $("passport"), $("postcard"), $("view"), $("cardpost")];
window.addEventListener("keydown", (e) => { if (e.key === "Escape") $("tips").close(); });
$("open-map").addEventListener("click", () => $("map").open());
$("open-passport").addEventListener("click", () => $("passport").open());
document.addEventListener("sz-jump", (e) => { sheets().forEach((s) => s.close()); $("tips").close(); jumpTo(chapterSpread(e.detail)); });
document.addEventListener("sz-map-focus", (e) => $("map").open(e.detail));
document.addEventListener("sz-passport", () => $("passport").open());
document.addEventListener("sz-postcard", (e) => $("postcard").open(e.detail));
window.addEventListener("keydown", (e) => { if (e.key === "Escape") sheets().forEach((s) => s.close()); });
const sheetOpen = () => sheets().some((s) => !s.hidden);

// ---------- 提示与无障碍 ----------
function hideHint() { $("hint").classList.add("gone"); }

function showContent(i) {
  book.shown = i;
  const c = CONTENT[i];
  $("sr").textContent = c.type === "chapter" ? `第${c.num}章 ${c.place}。${c.poem}${c.by}。${c.desc}` : c.place;
  $("tips").setChapter(c.chapter);
  document.title = `${c.place} · 姑苏立体游记`;
  $("prev").disabled = i === 0;
  $("next").disabled = i === CONTENT.length - 1;
  layoutOverlays();
}

// ---------- 首页叠层：实时游览图 + 集章格热区 ----------
const homeOverlay = createHomeOverlay({
  getRects() {
    if (!orient) return null;
    const pr = pageRects(orient, view.W, view.H), L = LAYOUT[orient].home, f = pr.first, sc = pr.second;
    const map = { x: f.x + L.map.u0 * f.w, y: f.y + L.map.v0 * f.h, w: (L.map.u1 - L.map.u0) * f.w, h: (L.map.v1 - L.map.v0) * f.h };
    const slots = homeSlots(orient, sc.w, sc.h).map((sl) => ({ x: sc.x + sl.cx, y: sc.y + sl.cy, d: sl.d }));
    return { map, slots };
  },
  onJump: (ci) => jumpTo(chapterSpread(ci)),
  onSnapshot: (snap) => { setHomeMap(snap); composeAll(0); },
});
setTimeout(() => homeOverlay.preload(), 300);

// ---------- 目录（手机竖屏） ----------
const GROUPS = [["首页", (c) => c.type === "home"], ["景点", (c) => c.type === "chapter"], ["风物", (c) => c.type === "culture"], ["路线", (c) => c.type === "back"]];
function openIndex() {
  const box = $("idx-list");
  box.innerHTML = GROUPS.map(([g, f]) => `<h4>${g}</h4>` + SPREAD_CONTENT.map((c, i) => f(c) ? `<button data-i="${i}" class="${i === book.shown ? "on" : ""}"><span class="ix-num" style="--tab:${c.tab}">${c.num}</span><span class="ix-name">${c.place}</span><span class="ix-sub">${c.chapter !== undefined && store.get(c.chapter) ? "已打卡" : ""}</span></button>` : "").join("")).join("");
  const sh = $("index");
  sh.hidden = false; sh.classList.remove("closing"); void sh.offsetWidth; sh.classList.add("opening");
}
function closeIndex() { const sh = $("index"); if (sh.hidden) return; sh.classList.remove("opening"); sh.hidden = true; }
$("open-index").addEventListener("click", openIndex);
$("index").addEventListener("click", (e) => {
  const b = e.target.closest("[data-i]");
  if (b) { closeIndex(); jumpTo(+b.dataset.i); }
  else if (e.target.closest("[data-close]")) closeIndex();
});

// ---------- 交互机关 ----------
let mechsBuilt = "";
const mechs = createMechs({
  meta,
  env: {
    orient: () => orient, view, tfs, placed,
    shown: () => book.shown,
    idle: () => book.anim.startsWith("spread_") && !book.drag,
  },
  onRecompose: (i) => composeAll(i),
  openCard: (info) => $("cardpost").open(info),
});

// ---------- 纸卡小点 → 明信片 ----------
function cardInfo(id) {
  const ci = CARD_INFO[id];
  if (!ci) return null;
  const sc = SPREAD_CONTENT[book.shown];
  return { title: ci.title, text: ci.text, sub: `${sc.place}`, img: assetURL(`assets/cards/${id}.png`), photo: ci.photo ? assetURL(`assets/refs/${ci.photo}.jpg`) : null, credit: ci.photo ? meta.refCredits[ci.photo] : null };
}
function buildDots() {
  const box = $("dots");
  box.innerHTML = "";
  for (const id of M().spreadCards[book.shown] ?? []) {
    // 分层场景：每层上标出具体景物（spots）
    for (const sp of meta.spots?.[id] ?? []) {
      if (!CARD_INFO[sp.id]) continue;
      const b = document.createElement("button");
      b.className = "card-dot"; b.dataset.id = id; b.dataset.sx = sp.x; b.dataset.sy = sp.y;
      b.setAttribute("aria-label", `${CARD_INFO[sp.id].title} · 查看明信片`);
      b.innerHTML = `<span>${CARD_INFO[sp.id].title}</span>`;
      b.addEventListener("click", () => $("cardpost").open(cardInfo(sp.id)));
      box.appendChild(b);
    }
    if (!CARD_INFO[id]) continue;
    const b = document.createElement("button");
    b.className = "card-dot"; b.dataset.id = id;
    b.setAttribute("aria-label", `${CARD_INFO[id].title} · 查看明信片`);
    b.innerHTML = `<span>${CARD_INFO[id].title}</span>`;
    b.addEventListener("click", () => $("cardpost").open(cardInfo(id)));
    box.appendChild(b);
  }
  placeDots();
}
function placeDots() {
  for (const b of $("dots").children) {
    const r = mechs.cardRect(b.dataset.id);
    if (!r) continue;
    if (b.dataset.sx) {
      const x = r.x0 + (r.x1 - r.x0) * +b.dataset.sx, y = r.y0 + (r.y1 - r.y0) * +b.dataset.sy;
      b.style.left = `${x}px`; b.style.top = `${y}px`;
      b.hidden = x < 18 || x > view.W - 18 || y < 18 || y > view.H - 18; // 景物被裁出屏幕时不显示小点
      continue;
    }
    // 小点放在卡片顶部偏右（避开顶端尖角），并保证在屏幕内
    b.style.left = `${Math.min(view.W - 16, (r.x0 + r.x1) / 2 + (r.x1 - r.x0) * 0.18)}px`;
    b.style.top = `${Math.max(16, r.y0 + (r.y1 - r.y0) * 0.16)}px`;
  }
}

window.__book = book; // 调试用（tools/qa.mjs 逐区域检查依赖以下接口）
window.__placed = placed;
Object.defineProperty(window, "__spreadCards", { get: () => M().spreadCards[book.shown] });
new spine.SpineCanvas(canvas, { pathPrefix: "assets/", app });


})();
};
__defs["src/content.js"] = function (__exports) {

// 文案与运营内容（苏州文旅宣传 · 立体书）
//   CHAPTERS：景点章节（纪念章、打卡、游览图、集章册都以章节为单位）
//   HOME / BACK：首页（游览图 + 集章有礼 + 时令活动）与封底（推荐路线 + 官方渠道）
//   SPREAD_CONTENT：书里每个跨页的内容，顺序与 scenes.mjs 中 SPREADS 一致
// ⚠ verify: true 的条目（开放时间、门票、交通、活动、坐标）为示例数据，上线前须以景区官方公告核实。
const BOOK_TITLE = "姑苏";
const EDITION = "二〇二六 · 冬";
const DISCLAIMER = "开放时间、票价、活动以景区官方公告为准";

// ink: "light" 表示书页底色深，文字用浅色印刷
const CHAPTERS = [
  {
    key: "b",
    num: "壹",
    short: "拙政",
    tab: "#2c4a7c",
    place: "拙政园",
    poem: "江南园林甲天下，苏州园林甲江南。",
    by: "民谚",
    desc: "以水为心，亭台临池。清晨入园，看见山楼倒影，过小飞虹，远望北寺塔借景入画。",
    intro: "拙政园始建于明正德年间，御史王献臣辞官归里所筑，取晋人潘岳《闲居赋》“拙者之为政”之意得名。全园以水为中心，分东、中、西三部，亭台楼榭皆临水而筑，是江南古典园林的代表作，与留园、颐和园、避暑山庄并称中国四大名园，1997 年列入世界文化遗产名录。",
    highlights: [
      ["见山楼", "中部西北隅的临水楼阁，三面环水，旧时登楼可望城外诸山。"],
      ["小飞虹", "跨水廊桥，朱栏映水，是苏州园林中少见的廊桥形式。"],
      ["与谁同坐轩", "扇面形小轩，名取苏轼“与谁同坐？明月清风我”。"],
      ["借景北寺塔", "立于中部池东远眺，北寺塔恰好落入园景之中，是借景手法的范例。"],
    ],
    tips: {
      verify: true,
      rows: [
        ["开放", "旺季 7:30–17:30，淡季 7:30–17:00"],
        ["门票", "旺季 90 元，淡季 70 元；需提前实名预约"],
        ["交通", "地铁 4 号线 北寺塔站，步行约 15 分钟"],
        ["建议", "开园即入，游览约 2 小时；夏季看荷，冬日看雪后残荷"],
      ],
      tags: ["世界文化遗产", "中国四大名园", "需预约"],
    },
    stamp: { shape: "square", color: "#2c4a7c", title: "拙政园", sub: "ZHUOZHENG GARDEN", motif: "moongate" },
    photo: { title: "拙政园 · 月洞门", credit: "Jakub Hałun", license: "CC BY-SA 4.0", url: "https://commons.wikimedia.org/wiki/File:20090905_Suzhou_Humble_Administrator%27s_Garden_4550.jpg" },
    map: { lng: 120.6287, lat: 31.3247, label: "拙政园", side: "left" },
  },
  {
    key: "a",
    num: "贰",
    short: "平江",
    tab: "#5d8a7a",
    place: "平江路",
    poem: "君到姑苏见，人家尽枕河。",
    by: "唐 · 杜荀鹤《送人游吴》",
    desc: "一河一街，粉墙黛瓦。沿河慢走，过石桥，听评弹，摇橹声里是古城的日常。",
    intro: "平江路傍平江河而行，是苏州古城中保存最完整的历史街区之一。街巷河道的格局与南宋《平江图》所绘大体相合，“水陆并行、河街相邻”的双棋盘格局延续至今。沿河是白墙黛瓦的临水人家，石桥横跨，巷口通向深宅老院。",
    highlights: [
      ["河街并行", "一条平江河、一条石板街，河上有桥，街边枕河，是古城水巷的典型格局。"],
      ["古桥", "沿河多座单孔石拱桥，桥洞与倒影合成满月。"],
      ["评弹茶馆", "坐一盏茶的工夫，听一段吴侬软语的弹词开篇。"],
      ["小巷深处", "丁香巷、大儒巷等横街小巷，藏着老宅与故居。"],
    ],
    tips: {
      verify: true,
      rows: [
        ["开放", "街区全天开放，沿街店铺约 9:00–22:00"],
        ["门票", "免费"],
        ["交通", "地铁 1 号线 相门站 / 临顿路站，步行约 10 分钟"],
        ["建议", "清晨人少时沿河散步；傍晚坐一程摇橹船"],
      ],
      tags: ["历史街区", "摇橹船", "评弹"],
    },
    stamp: { shape: "circle", color: "#b8423a", title: "平江历史街区", sub: "PINGJIANG · SUZHOU", motif: "bridge" },
    photo: { title: "平江路 · 小桥人家", credit: "kevinmcgill", license: "CC BY-SA 2.0", url: "https://commons.wikimedia.org/wiki/File:A_stone_arch_bridge_in_Pingjiang_Road,_Suzhou.jpg" },
    map: { lng: 120.6335, lat: 31.3165, label: "平江路" },
  },
  {
    key: "p",
    num: "叁",
    short: "盘门",
    tab: "#8a5a2b",
    place: "盘门",
    poem: "水陆萦回，盘门三景。",
    by: "苏州俗称",
    desc: "水门与陆门并列，城楼、瑞光塔、吴门桥同框，古城西南角的千年风景。",
    intro: "盘门是苏州古城的西南门，相传始建于春秋吴国阖闾筑城之时，现存城门为元代重建、后世修缮。城门由水门与陆门并列组成，是现存罕见的完整水陆城门。门内瑞光塔、门外吴门桥与城门相映，合称“盘门三景”。",
    highlights: [
      ["水陆城门", "水门可通舟楫，陆门供人马出入，两道瓮城层层设防。"],
      ["瑞光塔", "始建于三国东吴，现存为宋代砖木结构，七级八面，塔影映水。"],
      ["吴门桥", "跨古运河的单孔石拱桥，桥高拱圆，是登高望城的好去处。"],
    ],
    tips: {
      verify: true,
      rows: [
        ["开放", "约 8:00–17:00"],
        ["门票", "盘门景区约 40 元"],
        ["交通", "公交至 盘门站；或沿环古城河步道骑行抵达"],
        ["建议", "登城墙看水门全貌，再上吴门桥回望三景"],
      ],
      tags: ["古城门", "盘门三景", "环古城河"],
    },
    stamp: { shape: "circle", color: "#8a5a2b", title: "盘门三景", sub: "PANMEN GATE", motif: "gate" },
    photo: { title: "盘门 · 水城门", credit: "Jakub Hałun", license: "CC BY-SA 4.0", url: "https://commons.wikimedia.org/wiki/File:20090926_Suzhou_Pan_Men_5941.jpg" },
    map: { lng: 120.6077, lat: 31.2932, label: "盘门" },
  },
  {
    key: "h",
    num: "肆",
    short: "虎丘",
    tab: "#3f6b4f",
    place: "虎丘",
    poem: "到苏州而不游虎丘，乃憾事也。",
    by: "宋 · 苏轼（传）",
    desc: "千人石上坐一坐，剑池边看一看，抬头便是千年斜塔——吴中第一名胜。",
    intro: "虎丘位于古城西北，素有“吴中第一名胜”之称。相传吴王阖闾葬于此，葬后有白虎蹲踞其上，故名虎丘。山不高而景多，山顶的云岩寺塔建于北宋初年，因地基不均而向西北倾斜，被称作“东方比萨斜塔”；山间千人石、剑池等古迹相传与吴王故事有关。",
    highlights: [
      ["云岩寺塔", "七级八面砖塔，塔身倾斜千年而不倒，是苏州的标志之一。"],
      ["剑池", "两崖如削、池水幽深，相传吴王阖闾墓与三千宝剑藏于池下。"],
      ["千人石", "山中一片暗红色巨石平台，相传可坐千人，传有生公说法、顽石点头的故事。"],
    ],
    tips: {
      verify: true,
      rows: [
        ["开放", "约 7:30–17:00（旺季延长）"],
        ["门票", "旺季约 70 元，淡季约 60 元"],
        ["交通", "地铁 2 号线 山塘街站后换乘公交；或乘游船经山塘河抵达"],
        ["建议", "下午游山，傍晚出山门接山塘街夜游"],
      ],
      tags: ["吴中第一名胜", "斜塔", "可接山塘街"],
    },
    stamp: { shape: "square", color: "#3f6b4f", title: "虎丘", sub: "TIGER HILL", motif: "hill" },
    photo: { title: "虎丘 · 云岩寺塔", credit: "Chainwit.", license: "CC BY 4.0", url: "https://commons.wikimedia.org/wiki/File:2024-Apr_Suzhou_-_Tiger_Hill_Pagoda_%E8%99%8E%E4%B8%98%E5%A1%94_(Huqiu_Ta)_-_img_04.jpg" },
    map: { lng: 120.5768, lat: 31.3366, label: "虎丘" },
  },
  {
    key: "s",
    num: "伍",
    short: "山塘",
    tab: "#b8723a",
    place: "七里山塘",
    poem: "自开山寺路，水陆往来频。",
    by: "唐 · 白居易《武丘寺路》",
    desc: "傍晚灯笼次第亮起，一河两街，从阊门一路走到虎丘，七里灯影七里桥。",
    intro: "唐宝历年间，白居易任苏州刺史，开凿山塘河、筑堤成路，东起阊门，西至虎丘，全长约七里，人称“七里山塘”。此后河街并行、商贾云集，有“姑苏第一名街”之称。如今东段街市热闹，入夜灯笼映水，最宜乘船夜游。",
    highlights: [
      ["山塘河夜景", "两岸灯笼与楼阁倒映水中，乘画舫沿河缓行最有味道。"],
      ["通贵桥", "山塘街上的古石桥，站在桥上看一河两街的灯影。"],
      ["白居易与山塘", "开河筑堤的白公，至今仍被山塘街的人们纪念。"],
    ],
    tips: {
      verify: true,
      rows: [
        ["开放", "街区全天开放；夜游船约 18:00 起"],
        ["门票", "街区免费；游船另行购票"],
        ["交通", "地铁 2 号线 山塘街站"],
        ["建议", "黄昏入街，天黑后坐船看灯；可与虎丘同日游"],
      ],
      tags: ["姑苏第一名街", "夜游", "游船"],
    },
    stamp: { shape: "circle", color: "#b8723a", title: "七里山塘", sub: "SHANTANG STREET", motif: "lantern" },
    photo: { title: "山塘河 · 两岸人家", credit: "Windmemories", license: "CC BY-SA 4.0", url: "https://commons.wikimedia.org/wiki/File:2017-04-17_Shantang_River,_Suzhou_02.jpg" },
    map: { lng: 120.5975, lat: 31.3228, label: "山塘街" },
  },
  {
    key: "c",
    num: "陆",
    short: "枫桥",
    tab: "#3d4f7a",
    ink: "light",
    place: "枫桥夜泊",
    poem: "姑苏城外寒山寺，夜半钟声到客船。",
    by: "唐 · 张继《枫桥夜泊》",
    desc: "月落乌啼，江枫渔火。枫桥边泊一叶客船，等一声穿越千年的钟响。",
    intro: "寒山寺始建于南朝梁天监年间，相传唐代诗僧寒山曾居于此而得名。唐人张继途经苏州，夜泊枫桥写下《枫桥夜泊》，寺与桥从此名扬天下。枫桥横跨古运河，桥头的铁铃关为明代抗倭时所建关隘。每逢岁末，寒山寺的新年钟声吸引各地游人前来聆听。",
    highlights: [
      ["寒山寺", "明黄院墙、普明宝塔，一座因一首诗而闻名千年的古刹。"],
      ["枫桥", "单孔石拱桥跨古运河，《枫桥夜泊》的诗中之桥。"],
      ["铁铃关", "桥头关楼，明代为抵御倭寇而建，可登楼远眺运河。"],
      ["新年听钟声", "岁末夜里的钟声，是许多人辞旧迎新的仪式。"],
    ],
    tips: {
      verify: true,
      rows: [
        ["开放", "寒山寺约 7:30–17:00；枫桥景区另行售票"],
        ["门票", "寒山寺约 20 元"],
        ["交通", "公交至 寒山寺站；或乘古运河夜游船"],
        ["建议", "黄昏登枫桥看运河落日；岁末关注听钟声活动"],
      ],
      tags: ["千年古刹", "运河夜游", "听钟声"],
    },
    stamp: { shape: "bell", color: "#6a3b6e", title: "寒山寺", sub: "HANSHAN TEMPLE", motif: "pagoda" },
    photo: { title: "寒山寺 · 黄墙", credit: "Windmemories", license: "CC BY-SA 4.0", url: "https://commons.wikimedia.org/wiki/File:20240203_Hanshan_Temple_01.jpg" },
    map: { lng: 120.5657, lat: 31.3108, label: "枫桥 · 寒山寺" },
  },
];

// 组件（纪念章、游览图、集章册、明信片）只关心章节
const CONTENT = CHAPTERS;

// ---------- 风物：三个专题跨页 ----------
// items：翻翻页 / 转盘 / 节令纸卡的内容；每项都可点开明信片
const CULTURE = [
  {
    key: "f",
    type: "culture",
    mech: "flaps",
    num: "味",
    short: "味道",
    tab: "#b0602f",
    place: "苏州味道",
    poem: "不时，不食。",
    by: "《论语 · 乡党》",
    desc: "苏州人吃东西讲究“不时不食”：春笋、夏荷、秋蟹、冬酿，掀开食盒，尝一口当季的姑苏。",
    hint: "点食盒，掀开盖子",
    items: [
      { id: "f_fish", name: "松鼠桂鱼", when: "四季 · 苏帮菜馆", text: "苏帮菜的代表。鳜鱼剞花后油炸，形似松鼠，浇上酸甜卤汁，外脆里嫩。" },
      { id: "f_noodle", name: "苏式汤面", when: "四季 · 清晨“头汤面”", text: "红汤或白汤，配焖肉、爆鱼等浇头；“宽汤、重青、过桥”是熟客的点法。" },
      { id: "f_tea", name: "碧螺春", when: "春分至谷雨 · 洞庭东山、西山", text: "产于太湖洞庭山，条索纤细、卷曲成螺，花果香清幽，是中国名茶之一。" },
      { id: "f_crab", name: "阳澄湖大闸蟹", when: "九至十一月 · 阳澄湖", text: "秋风起，蟹脚痒。青背白肚、金爪黄毛，清蒸蘸姜醋最见本味。" },
      { id: "f_cake", name: "苏式糕点", when: "随四时 · 老字号", text: "海棠糕、梅花糕、定胜糕……讲究时令，有“春饼、夏糕、秋酥、冬糖”之说。" },
      { id: "f_jitou", name: "鸡头米", when: "八至九月 · 南荡", text: "即芡实，南荡鸡头米最负盛名，剥出来颗颗如珠，清甜软糯，配桂花糖水。" },
    ],
  },
  {
    key: "x",
    type: "culture",
    mech: "wheel",
    num: "艺",
    short: "非遗",
    tab: "#7a3b5c",
    place: "指尖非遗",
    poem: "四方重吴服，而吴益工于服。",
    by: "明 · 张瀚《松窗梦语》",
    desc: "一针一线、一刀一凿，苏州的手艺人把精细做到了极致。转动圆盘，看六项苏州手艺。",
    hint: "拖动圆盘，转一转",
    items: [
      { id: "x_xiu", name: "苏绣", when: "镇湖 · 绣娘", text: "中国四大名绣之一，以针细、线密、色雅著称，双面绣两面皆可观。" },
      { id: "x_songjin", name: "宋锦", when: "吴江 · 织造", text: "盛行于宋代而得名，色泽古雅、质地柔软；“中国蚕桑丝织技艺”的组成部分，2009 年列入人类非遗。" },
      { id: "x_kesi", name: "缂丝", when: "“通经断纬”", text: "以通经断纬的织法织出图案，正反如一，有“一寸缂丝一寸金”之说。" },
      { id: "x_hediao", name: "核雕", when: "光福 · 舟山村", text: "在橄榄核、桃核上雕出人物、舟船，方寸之间见乾坤，舟山村被称为核雕之乡。" },
      { id: "x_nianhua", name: "桃花坞木版年画", when: "桃花坞", text: "与天津杨柳青年画并称“南桃北杨”，色彩明艳，题材多吉祥喜庆。" },
      { id: "x_shan", name: "苏扇", when: "折扇 · 檀香扇 · 绢宫扇", text: "扇骨扇面兼工，素有“怀袖雅物”之称，是文人雅士的随身之物。" },
    ],
  },
  {
    key: "y",
    type: "culture",
    mech: "stage",
    num: "俗",
    short: "风俗",
    tab: "#a3423a",
    place: "岁时风俗",
    poem: "不到园林，怎知春色如许。",
    by: "明 · 汤显祖《牡丹亭》",
    desc: "百戏之祖的昆曲、吴侬软语的评弹，和一年到头的节令习俗。拉开戏台帷幕，看一出《牡丹亭》。",
    hint: "拉动拉条，拉开帷幕",
    items: [],
  },
];

// 每张纸卡的明信片内容（纸卡上的小点点开）；photo 为 art/refs 下的参考照片 key（有则正面用实景照片）
const CARD_INFO = {
  b_jianshan: { title: "见山楼", text: "拙政园中部西北隅的两层楼阁，三面临水。相传旧时登楼可远眺城外诸山，故名。", photo: "b_jianshan" },
  b_yushui: { title: "与谁同坐轩", text: "扇面形小轩，窗、桌、匾皆作扇形。名取苏轼词“与谁同坐？明月清风我”。", photo: "b_yushui" },
  b_feihong: { title: "小飞虹", text: "横跨水面的廊桥，朱红栏杆倒映池中如一道飞虹，是苏州园林中少见的廊桥。", photo: "b_feihong" },
  b_pagoda: { title: "北寺塔（借景）", text: "报恩寺塔，九层八面。在拙政园中部可远眺塔影入园，是园林“借景”的范例。", photo: "b_pagoda" },
  b_lotus: { title: "荷", text: "中部以荷为题，远香堂取“香远益清”之意。夏季荷花节，满池风荷。" },
  b_rock: { title: "太湖石", text: "产自太湖的石灰岩，讲究“瘦、皱、漏、透”，是江南园林叠山置石的主角。" },
  b_frame: { title: "花窗框景", text: "苏州园林的漏窗图案各不相同，透过花窗看景，景随步移，即“框景”之法。" },
  a_houses: { title: "临河人家", text: "平江河两岸民居前门临街、后门临水，旧时从后门石阶下河洗涤、登船。", photo: "a_houses" },
  a_house: { title: "枕河民居", text: "白墙黛瓦、木格花窗的二层小楼，屋檐挂着红灯笼，是古城民居的典型样子。" },
  a_willow: { title: "河岸垂柳", text: "垂柳拂水是江南水巷的标志，春天柳絮飞时最有意境。" },
  a_bridge: { title: "平江古桥", text: "平江河上有多座单孔石拱桥，桥洞与水中倒影合成一轮满月。", photo: "a_bridge" },
  a_boat: { title: "摇橹船", text: "船娘摇橹、吴歌声声。拖动小船，沿平江河走一程。" },
  p_gate: { title: "盘门水陆城门", text: "水门与陆门并列，两道瓮城层层设防；水门可通舟楫，是现存罕见的水陆城门。", photo: "p_gate2" },
  p_pagoda: { title: "瑞光塔", text: "始建于三国东吴，现存为宋代砖木结构塔，七级八面。", photo: "p_pagoda" },
  p_bridge: { title: "吴门桥", text: "横跨古运河的单孔石拱桥，桥身高大，登桥可回望盘门城楼与瑞光塔。", photo: "p_bridge" },
  p_willow: { title: "护城河柳", text: "环古城河两岸柳色青青，沿河步道可骑行、散步一圈古城。" },
  h_pagoda: { title: "云岩寺塔", text: "建于北宋初年的七级八面砖塔，塔身向西北倾斜，被称为“东方比萨斜塔”。", photo: "h_pagoda" },
  h_pond: { title: "剑池", text: "两崖如削、一泓深池。相传吴王阖闾葬于池下，陪葬宝剑三千，故名。", photo: "h_pond" },
  h_pine: { title: "山间古松", text: "虎丘山石间古木参天，松柏点缀在登山路旁。" },
  h_gate: { title: "虎丘山门", text: "由此拾级上山，沿途可见断梁殿、憨憨泉、千人石等古迹。", photo: "h_gate" },
  s_pagoda: { title: "远望虎丘塔", text: "七里山塘西头就是虎丘，沿河望去，塔影就在街巷尽头。", photo: "h_pagoda" },
  s_house_near: { title: "枕河人家", text: "山塘河边的人家，门前挂着红灯笼，后窗推开就是河。" },
  s_houses: { title: "山塘临河楼阁", text: "山塘街傍河而建，河街并行、楼阁临水，入夜灯笼映在河面。", photo: "s_river" },
  s_bridge: { title: "通贵桥", text: "山塘街上的古石桥，站在桥上看一河两街的灯影。" },
  s_boat: { title: "山塘夜游船", text: "乘船沿山塘河夜游，从阊门一路摇到虎丘。拖动小船试试。" },
  s_shop: { title: "山塘老铺", text: "老铺面里卖苏式糕团、小吃和手工艺品，傍晚时分最热闹。", },
  c_temple: { title: "寒山寺", text: "明黄院墙是寒山寺的标志。寺始建于南朝梁天监年间，因《枫桥夜泊》名扬天下。点一点，听钟声。" },
  c_pagoda: { title: "普明宝塔", text: "寒山寺内的五层楼阁式塔，夜色中塔影映着月光。", photo: "c_pagoda" },
  c_tieling: { title: "铁铃关", text: "枫桥桥头的关楼，明代为抵御倭寇而建，是苏州现存的古关隘。", photo: "c_tieling" },
  c_bridge: { title: "枫桥", text: "横跨古运河的单孔石拱桥，张继诗中“江枫渔火”的所在。", photo: "c_bridge" },
  c_boat: { title: "客船", text: "“夜半钟声到客船”——古运河上的夜泊之舟。" },
  c_maple: { title: "江枫", text: "“江枫渔火对愁眠”，深秋枫叶染红运河两岸。" },
  c_moon: { title: "月落乌啼", text: "“月落乌啼霜满天”。拖动月亮，让它慢慢落下。" },
  f_shop: { title: "苏式面馆", text: "苏州人的一天从一碗面开始，“头汤面”讲究赶早，汤清面细。" },
  x_embroider: { title: "绣娘与绣架", text: "镇湖是苏绣之乡，绣娘劈丝可细至几十分之一，一幅双面绣要绣上数月。" },
  y_stage: { title: "古戏台", text: "苏州的古戏台多在会馆、园林之中，台前一方水榭，台上一出昆曲。" },
  y_kunqu: { title: "昆曲《牡丹亭》", text: "昆曲发源于昆山，被誉为“百戏之祖”，2001 年列入首批人类口头和非物质遗产代表作。" },
  y_pingtan: { title: "评弹", text: "苏州评话与苏州弹词的合称，三弦琵琶伴奏，吴侬软语，茶馆里一坐就是一个下午。" },
  y_dragon: { title: "端午龙舟", text: "端午划龙舟，苏州民间相传为纪念伍子胥，胥江、金鸡湖等地都有龙舟赛。" },
  y_moonbridge: { title: "石湖串月", text: "农历八月十八夜，在石湖行春桥可见桥洞中串起一串月影。" },
  y_wine: { title: "冬至夜 · 冬酿酒", text: "“冬至大如年”，冬至夜苏州人要喝桂花冬酿酒、吃一顿团圆饭。" },
  y_basket: { title: "轧神仙", text: "农历四月十四，相传是吕洞宾诞辰，苏州人到神仙庙“轧神仙”，买花草、讨个好运。" },
};

// 首页：品牌 + 游览图 + 集章有礼 + 时令活动
const HOME = {
  type: "home",
  num: "首",
  short: "首页",
  tab: "#8a7656",
  place: "姑苏",
  slogan: "苏州文旅 · 冬季游园集章",
  campaign: {
    verify: true,
    title: "集章有礼",
    period: "活动时间 2026.12.01 – 2027.02.28",
    rules: [
      "游览书中景点，在每一章的“盖章处”打卡",
      "集齐任意三枚，可领姑苏纸雕书签；集齐全部六枚，加赠限定帆布包",
      "打开“集章册”向各景区游客中心出示即可兑换（每人限领一次，送完即止）",
    ],
  },
  season: {
    verify: true,
    title: "时令活动",
    items: [
      ["冬", "寒山寺新年听钟声", "岁末"],
      ["冬", "七里山塘灯会", "春节前后"],
      ["春", "拙政园杜鹃花节", "四月"],
      ["夏", "拙政园荷花节", "六至八月"],
    ],
  },
};

// 封底：推荐路线 + 官方渠道
const BACK = {
  type: "back",
  num: "游",
  short: "路线",
  tab: "#a07a3a",
  place: "姑苏一日",
  poem: "上有天堂，下有苏杭。",
  by: "民谚",
  route: {
    title: "姑苏一日",
    stops: [
      ["08:00", "拙政园", "开园即入，园中看水"],
      ["11:00", "平江路", "沿河午餐，一碗面一盏茶"],
      ["13:30", "盘门", "登城看水陆城门"],
      ["15:30", "虎丘", "千人石、剑池、云岩寺塔"],
      ["18:00", "七里山塘", "灯笼初上，乘船夜游"],
      ["20:30", "枫桥 · 寒山寺", "运河夜色，夜半钟声"],
    ],
  },
  channel: { title: "关注官方渠道", note: "扫码获取实时开放信息、门票预约与活动通知" },
  service: [
    ["游客咨询", "（待定）"],
    ["官方网站", "（待定）"],
  ],
  organizer: "主办：（待定）  承办：（待定）",
};

// 每个跨页的内容，与 scenes.mjs 的 SPREADS 一一对应
const SPREAD_CONTENT = [
  HOME,
  ...CHAPTERS.map((c, i) => ({ ...c, type: "chapter", chapter: i })),
  ...CULTURE,
  BACK,
];
const chapterSpread = (ci) => SPREAD_CONTENT.findIndex((s) => s.chapter === ci);

__exports.BOOK_TITLE = BOOK_TITLE;
__exports.EDITION = EDITION;
__exports.DISCLAIMER = DISCLAIMER;
__exports.CHAPTERS = CHAPTERS;
__exports.CONTENT = CONTENT;
__exports.CULTURE = CULTURE;
__exports.CARD_INFO = CARD_INFO;
__exports.HOME = HOME;
__exports.BACK = BACK;
__exports.SPREAD_CONTENT = SPREAD_CONTENT;
__exports.chapterSpread = chapterSpread;
};
__defs["src/asset.js"] = function (__exports) {

// 素材加载：发布版（dist，双击 index.html 直接打开）里所有素材内嵌在 data/*.js 中（window.__ASSETS），
// 开发模式下没有内嵌数据，按原路径从服务器加载。
const PACK = window.__ASSETS || null;
const assetURL = (p) => (p && PACK && PACK[p]) || p;
async function loadJSON(p) {
  if (PACK && PACK[p] !== undefined) return JSON.parse(PACK[p].slice(PACK[p].indexOf(",") + 1));
  return fetch(p).then((r) => r.json());
}

__exports.PACK = PACK;
__exports.assetURL = assetURL;
__exports.loadJSON = loadJSON;
};
__defs["src/pagetext.js"] = function (__exports) {

// 书页合成：把书页底图按屏幕比例裁切（cover），再“印”上文字，输出给 Spine 当贴图。
// 文字印在纸上，所以翻页时会跟着纸一起翻。
const { SPREAD_CONTENT, CHAPTERS, CULTURE, BOOK_TITLE, EDITION, DISCLAIMER } = __req("src/content.js");
const { FONTS, loadFonts } = __req("src/fonts.js");
const { drawStamp, drawStampSlot } = __req("src/ui/stamp.js");


const RED = "#b8423a";
const CN_NUM = ["〇", "一", "二", "三", "四", "五", "六", "七", "八", "九", "十", "十一", "十二", "十三", "十四", "十五", "十六"];


const { ZONES, STAMP_SPOT, LAYOUT } = __req("src/zones.js");


const ROTATE = new Set("《》〈〉（）()—–-…");
const PUNCT = new Set("，。、；：！？");

// 竖排一列：cx 为列中心，y 为顶部
function vColumn(ctx, text, cx, y, size, lh = 1.12) {
  let i = 0;
  for (const ch of text) {
    const cy = y + (i + 0.5) * size * lh;
    if (ROTATE.has(ch)) {
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(Math.PI / 2); ctx.fillText(ch, 0, 0); ctx.restore();
    } else if (PUNCT.has(ch)) {
      ctx.fillText(ch, cx + size * 0.32, cy - size * 0.32);
    } else ctx.fillText(ch, cx, cy);
    i++;
  }
  return i * size * lh;
}

function wash(ctx, x, y, w, h, color) {
  // 文字下方一层淡淡的“留白”，像宣纸上晕开的底色，保证文字在插画上可读
  const r = Math.max(w, h) * 0.6;
  ctx.save();
  ctx.filter = `blur(${Math.round(Math.min(w, h) * 0.12)}px)`;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r * 0.2);
  ctx.fill();
  ctx.restore();
}

function seal(ctx, text, cx, cy, s, paper) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-0.06);
  ctx.fillStyle = RED;
  ctx.beginPath(); ctx.roundRect(-s / 2, -s / 2, s, s, s * 0.12); ctx.fill();
  ctx.strokeStyle = paper; ctx.lineWidth = s * 0.05;
  ctx.beginPath(); ctx.roundRect(-s * 0.4, -s * 0.4, s * 0.8, s * 0.8, s * 0.08); ctx.stroke();
  ctx.fillStyle = paper;
  ctx.font = `${s * 0.6}px ${FONTS.brush}`;
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText(text, 0, s * 0.03);
  ctx.restore();
}

// 避头点：这些标点不能出现在行首，遇到时挤进上一行
const NO_START = new Set("，。、；：！？）》」』”’…·");
function wrapLines(ctx, text, maxW) {
  const lines = [];
  let line = "";
  for (const ch of text) {
    if (ctx.measureText(line + ch).width > maxW * 0.96 && line && !NO_START.has(ch)) { lines.push(line); line = ch; }
    else line += ch;
  }
  if (line) lines.push(line);
  return lines;
}

// 二维码占位：3 个定位块 + 伪随机模块，中间写“示例”
function qrPlaceholder(ctx, x, y, size, ink, paper) {
  const n = 25, m = size / n;
  ctx.save();
  ctx.fillStyle = paper; ctx.fillRect(x - m, y - m, size + 2 * m, size + 2 * m);
  ctx.fillStyle = ink;
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const finder = (i, j) => i < 8 && j < 8 || i > n - 9 && j < 8 || i < 8 && j > n - 9;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (!finder(i, j) && rnd() > 0.52) ctx.fillRect(x + i * m, y + j * m, m * 0.96, m * 0.96);
  for (const [i, j] of [[0, 0], [n - 7, 0], [0, n - 7]]) {
    ctx.fillRect(x + i * m, y + j * m, 7 * m, 7 * m);
    ctx.fillStyle = paper; ctx.fillRect(x + (i + 1) * m, y + (j + 1) * m, 5 * m, 5 * m);
    ctx.fillStyle = ink; ctx.fillRect(x + (i + 2) * m, y + (j + 2) * m, 3 * m, 3 * m);
  }
  ctx.fillStyle = paper; ctx.fillRect(x + size * 0.34, y + size * 0.4, size * 0.32, size * 0.2);
  ctx.fillStyle = RED; ctx.font = `600 ${size * 0.11}px ${FONTS.serif}`;
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText("示例", x + size / 2, y + size / 2);
  ctx.restore();
}

// 竖排标题块：自右向左 —— 印章 + 标题 | 若干行（毛笔）| 落款
function titleBlock(ctx, T, { num, place, lines, by }, z) {
  const { w, h, S, ink, inkDim, paper, washColor } = T;
  const x1 = z.u1 * w, y0 = z.v0 * h;
  const sPlace = S * 0.062, sPoem = S * 0.043, sBy = S * 0.02, gap = S * 0.024;
  const cols = [x1 - sPlace / 2];
  lines.forEach((_, i) => cols.push(i === 0 ? cols[0] - sPlace / 2 - gap - sPoem / 2 : cols[i] - sPoem - gap * 0.5));
  const byCol = cols[cols.length - 1] - (lines.length ? sPoem / 2 : sPlace / 2) - gap - sBy / 2;
  const left = byCol - sBy, poemTop = y0 + S * 0.1;
  const tall = Math.max(sPlace * 1.25 + place.length * sPlace * 1.12, S * 0.1 + Math.max(0, ...lines.map((l) => l.length)) * sPoem * 1.12);
  wash(ctx, left - S * 0.03, y0 - S * 0.03, x1 - left + S * 0.06, tall + S * 0.06, washColor);
  seal(ctx, num, cols[0], y0 + sPlace * 0.5, sPlace * 0.92, paper);
  ctx.fillStyle = ink;
  ctx.font = `900 ${sPlace}px ${FONTS.serif}`;
  vColumn(ctx, place, cols[0], y0 + sPlace * 1.25, sPlace);
  ctx.font = `${sPoem}px ${FONTS.brush}`;
  lines.forEach((l, i) => vColumn(ctx, l, cols[1 + i], poemTop + i * sPoem * 1.12, sPoem));
  ctx.fillStyle = inkDim;
  ctx.font = `${sBy}px ${FONTS.serif}`;
  vColumn(ctx, by, byCol, poemTop + sPoem * 2.6, sBy, 1.25);
}

// 横排段落（自动换行），返回占用高度
function para(ctx, text, x, y, maxW, size, color, { font = FONTS.serif, weight = 400, lh = 1.7, align = "left" } = {}) {
  ctx.font = `${weight} ${size}px ${font}`;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  const lines = wrapLines(ctx, text, maxW);
  lines.forEach((l, i) => ctx.fillText(l, x, y + (i + 0.5) * size * lh));
  return lines.length * size * lh;
}

// ---------- 首页：品牌 + 游览图 + 集章有礼 + 时令活动 ----------
// 集章格的位置（页内像素，供页面上的可点击热区复用）
function homeSlots(orient, w, h) {
  const z = LAYOUT[orient].home.campaign, S = Math.min(w, h);
  const n = CHAPTERS.length, cols = 3, rows = Math.ceil(n / cols);
  const x0 = z.u0 * w, x1 = z.u1 * w, top = z.v0 * h + S * 0.13;
  const cw = (x1 - x0) / cols, d = Math.min(cw * 0.62, S * 0.15), rh = d * 1.42;
  return CHAPTERS.map((c, i) => ({ chapter: i, cx: x0 + cw * (i % cols + 0.5), cy: top + rh * Math.floor(i / cols) + d / 2, d, labelY: top + rh * Math.floor(i / cols) + d + S * 0.022 }))
    .map((sl) => ({ ...sl, bottom: top + rh * rows }));
}

// 游览图截图（由 main.js 在实时地图渲染完后提供）
let homeMap = null;
function setHomeMap(m) { homeMap = m; }

function drawHome(ctx, T, role, orient, checkins) {
  const { w, h, S, ink, inkDim, paper, washColor, c } = T;
  const L = LAYOUT[orient].home;
  if (role === "first") {
    // 品牌：大字“姑苏”竖排 + 口号 + 版次
    const t = L.title, size = S * 0.15;
    const x = t.u1 * w - size / 2, y = t.v0 * h;
    ctx.fillStyle = ink; ctx.font = `${size}px ${FONTS.brush}`;
    vColumn(ctx, BOOK_TITLE, x, y, size, 1.02);
    const sy = y + BOOK_TITLE.length * size * 1.02 + S * 0.02;
    seal(ctx, "姑苏", x, sy + S * 0.035, S * 0.07, paper);
    ctx.fillStyle = inkDim; ctx.font = `${S * 0.028}px ${FONTS.serif}`;
    vColumn(ctx, c.slogan, x - size * 0.78, y + size * 0.15, S * 0.028, 1.25);
    ctx.font = `${S * 0.02}px ${FONTS.serif}`;
    vColumn(ctx, EDITION, x - size * 1.15, y + size * 0.15, S * 0.02, 1.3);
    // 游览图：截图 + 纸框；截图到位前画一个“展图中”的空框
    const m = L.map, mx = m.u0 * w, my = m.v0 * h, mw = (m.u1 - m.u0) * w, mh = (m.v1 - m.v0) * h;
    ctx.save();
    ctx.shadowColor = "rgba(60,40,10,0.28)"; ctx.shadowBlur = S * 0.02; ctx.shadowOffsetY = S * 0.006;
    ctx.fillStyle = "#f6efdf"; ctx.fillRect(mx - S * 0.012, my - S * 0.012, mw + S * 0.024, mh + S * 0.024);
    ctx.restore();
    if (homeMap?.img) {
      ctx.drawImage(homeMap.img, mx, my, mw, mh);
      for (const p of homeMap.pins) seal(ctx, p.num, mx + p.x * mw, my + p.y * mh - S * 0.025, S * 0.045, paper);
    } else {
      ctx.fillStyle = "#ece2c8"; ctx.fillRect(mx, my, mw, mh);
      ctx.fillStyle = inkDim; ctx.font = `${S * 0.04}px ${FONTS.brush}`; ctx.textAlign = "center";
      ctx.fillText("展 图 中", mx + mw / 2, my + mh / 2);
    }
    ctx.strokeStyle = "rgba(120,90,40,0.45)"; ctx.lineWidth = Math.max(1, S * 0.002);
    ctx.strokeRect(mx, my, mw, mh);
    // 图签
    ctx.fillStyle = "rgba(246,238,219,0.94)"; ctx.fillRect(mx + S * 0.015, my + S * 0.015, S * 0.06, S * 0.22);
    ctx.strokeStyle = RED; ctx.lineWidth = Math.max(1, S * 0.003); ctx.strokeRect(mx + S * 0.02, my + S * 0.02, S * 0.05, S * 0.21);
    ctx.fillStyle = ink; ctx.font = `${S * 0.034}px ${FONTS.brush}`; ctx.textAlign = "center";
    vColumn(ctx, "游览图", mx + S * 0.045, my + S * 0.05, S * 0.034, 1.3);
  } else {
    // 集章有礼
    const z = L.campaign, x0 = z.u0 * w, x1 = z.u1 * w;
    const cp = c.campaign;
    ctx.textAlign = "left"; ctx.fillStyle = ink; ctx.font = `${S * 0.06}px ${FONTS.brush}`;
    ctx.fillText(cp.title, x0, z.v0 * h + S * 0.04);
    const tw = ctx.measureText(cp.title).width;
    const n = Object.keys(checkins).length;
    ctx.fillStyle = RED; ctx.font = `600 ${S * 0.024}px ${FONTS.serif}`;
    ctx.fillText(`已集 ${n} / ${CHAPTERS.length}`, x0 + tw + S * 0.03, z.v0 * h + S * 0.045);
    ctx.fillStyle = inkDim; ctx.font = `${S * 0.019}px ${FONTS.serif}`;
    ctx.fillText(cp.period, x0, z.v0 * h + S * 0.09);
    const slots = homeSlots(orient, w, h);
    for (const sl of slots) {
      const rec = checkins[sl.chapter], ch = CHAPTERS[sl.chapter];
      if (rec) drawStamp(ctx, sl.chapter, sl.cx, sl.cy, sl.d, { date: rec.date });
      else {
        ctx.save(); ctx.strokeStyle = "rgba(43,38,32,0.35)"; ctx.setLineDash([S * 0.008, S * 0.007]); ctx.lineWidth = Math.max(1, S * 0.0025);
        ctx.beginPath(); ctx.arc(sl.cx, sl.cy, sl.d * 0.46, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
        seal(ctx, ch.num, sl.cx, sl.cy, sl.d * 0.32, paper);
      }
      ctx.textAlign = "center"; ctx.fillStyle = ink; ctx.font = `600 ${S * 0.02}px ${FONTS.serif}`;
      ctx.fillText(ch.place, sl.cx, sl.labelY);
    }
    let y = slots[0].bottom + S * 0.01;
    cp.rules.forEach((r, i) => {
      ctx.textAlign = "left"; ctx.fillStyle = RED; ctx.font = `600 ${S * 0.019}px ${FONTS.serif}`;
      ctx.fillText(CN_NUM[i + 1], x0, y + S * 0.016);
      y += para(ctx, r, x0 + S * 0.032, y, x1 - x0 - S * 0.032, S * 0.019, ink, { lh: 1.6 }) + S * 0.004;
    });
    // 时令活动
    const sz = L.season, sx0 = sz.u0 * w, sw = (sz.u1 - sz.u0) * w;
    let sy = Math.max(sz.v0 * h, y + S * 0.02);
    ctx.strokeStyle = "rgba(43,38,32,0.2)"; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(sx0, sy); ctx.lineTo(sx0 + sw, sy); ctx.stroke();
    sy += S * 0.04;
    ctx.textAlign = "left"; ctx.fillStyle = ink; ctx.font = `${S * 0.036}px ${FONTS.brush}`;
    ctx.fillText(c.season.title, sx0, sy);
    sy += S * 0.035;
    c.season.items.forEach(([k, name, when], i) => {
      const gx = sx0 + (i % 2) * (sw / 2), gy = sy + Math.floor(i / 2) * S * 0.07;
      seal(ctx, k, gx + S * 0.018, gy + S * 0.022, S * 0.036, paper);
      ctx.textAlign = "left"; ctx.fillStyle = ink; ctx.font = `600 ${S * 0.02}px ${FONTS.serif}`;
      ctx.fillText(name, gx + S * 0.048, gy + S * 0.012);
      ctx.fillStyle = inkDim; ctx.font = `${S * 0.016}px ${FONTS.serif}`;
      ctx.fillText(when, gx + S * 0.048, gy + S * 0.04);
    });
    para(ctx, DISCLAIMER, sx0, h - S * 0.05, sw, S * 0.014, inkDim);
  }
}

// ---------- 封底：姑苏一日 + 官方渠道 ----------
function drawBack(ctx, T, role, orient) {
  const { w, h, S, ink, inkDim, paper, c } = T;
  const L = LAYOUT[orient].back;
  if (role === "first") {
    const lines = c.poem.split("，").map((l, i, a) => l + (i < a.length - 1 ? "，" : ""));
    titleBlock(ctx, T, { num: c.num, place: c.place, lines, by: c.by }, ZONES[orient].title);
    const r = L.route, x0 = r.u0 * w, y0 = r.v0 * h, y1 = r.v1 * h;
    const stops = c.route.stops, rh = (y1 - y0) / stops.length;
    stops.forEach(([time, name, note], i) => {
      const cy = y0 + rh * (i + 0.5);
      ctx.fillStyle = RED; ctx.beginPath(); ctx.arc(x0 + S * 0.01, cy, S * 0.009, 0, Math.PI * 2); ctx.fill();
      if (i < stops.length - 1) { ctx.strokeStyle = RED; ctx.lineWidth = Math.max(1, S * 0.003); ctx.setLineDash([S * 0.008, S * 0.006]); ctx.beginPath(); ctx.moveTo(x0 + S * 0.01, cy + S * 0.014); ctx.lineTo(x0 + S * 0.01, cy + rh - S * 0.014); ctx.stroke(); ctx.setLineDash([]); }
      ctx.textAlign = "left"; ctx.fillStyle = inkDim; ctx.font = `${S * 0.022}px ${FONTS.serif}`;
      ctx.fillText(time, x0 + S * 0.035, cy - S * 0.016);
      ctx.fillStyle = ink; ctx.font = `600 ${S * 0.03}px ${FONTS.serif}`;
      ctx.fillText(name, x0 + S * 0.15, cy - S * 0.016);
      ctx.fillStyle = inkDim; ctx.font = `${S * 0.02}px ${FONTS.serif}`;
      ctx.fillText(note, x0 + S * 0.15, cy + S * 0.022);
    });
  } else {
    const z = L.channel, x0 = z.u0 * w, x1 = z.u1 * w, y0 = z.v0 * h;
    const qs = Math.min((x1 - x0) * 0.55, S * 0.2);
    qrPlaceholder(ctx, x0, y0, qs, "#2b2620", "#f6efe0");
    ctx.textAlign = "left"; ctx.fillStyle = ink; ctx.font = `${S * 0.034}px ${FONTS.brush}`;
    ctx.fillText(c.channel.title, x0, y0 + qs + S * 0.05);
    let y = y0 + qs + S * 0.07;
    y += para(ctx, c.channel.note, x0, y, x1 - x0, S * 0.018, inkDim, { lh: 1.6 }) + S * 0.01;
    for (const [k, v] of c.service) {
      ctx.fillStyle = RED; ctx.font = `${S * 0.018}px ${FONTS.serif}`; ctx.fillText(k, x0, y + S * 0.014);
      ctx.fillStyle = ink; ctx.fillText(v, x0 + S * 0.1, y + S * 0.014);
      y += S * 0.032;
    }
    para(ctx, `${c.organizer}　${DISCLAIMER}`, S * 0.03, h - S * 0.03, w * 0.9, S * 0.013, inkDim);
  }
}

// ---------- 机关的静态印刷：翻翻页（盖着 / 掀开）、转盘（当前角度）与当前项说明 ----------
// 静止时由 HTML 叠层交互；翻页时书页贴图需要印出当前状态
const WHEEL_CAPTION = {
  landscape: { page: "first", u0: 0.4, u1: 0.94, v0: 0.66, v1: 0.86 },
  portrait: { page: "second", u0: 0.08, u1: 0.92, v0: 0.71, v1: 0.82 },
};
function drawMechs(ctx, T, role, orient, M) {
  const { tf, page, px, mstate, flaps, wheel, imgs, c } = M;
  const toPx = (u, v) => [(tf.ox + u * tf.dw - page.x) * px, (tf.oy + v * tf.dh - page.y) * px];
  const key = orient === "landscape" ? "land" : "port";
  const items = Object.fromEntries(CULTURE.flatMap((cc) => cc.items.map((it) => [it.id, it])));
  for (const f of flaps ?? []) {
    const { at, w } = f[key], fw = w * tf.dw * px, fh = fw / f.aspect, [cx, cy] = toPx(...at);
    const open = mstate?.[f.id]?.open;
    if (!open) { const lid = imgs[f.lid]; if (lid) ctx.drawImage(lid, cx - fw / 2, cy - fh / 2, fw, fh); continue; }
    if (f.under) {
      // 文字翻页：掀开后是一段说明
      ctx.save(); ctx.fillStyle = "rgba(246,239,226,0.92)"; ctx.fillRect(cx - fw / 2, cy - fh / 2, fw, fh);
      ctx.strokeStyle = "rgba(120,90,40,0.4)"; ctx.lineWidth = Math.max(1, fw * 0.004); ctx.strokeRect(cx - fw / 2, cy - fh / 2, fw, fh); ctx.restore();
      ctx.textAlign = "left"; ctx.fillStyle = RED; ctx.font = `${fw * 0.085}px ${FONTS.brush}`;
      ctx.fillText(f.under.title, cx - fw * 0.44, cy - fh * 0.34);
      para(ctx, f.under.text, cx - fw * 0.44, cy - fh * 0.2, fw * 0.88, fw * 0.052, T.ink, { lh: 1.6 });
    } else {
      const dish = imgs[f.id], it = items[f.id];
      let bottom = cy + fh * 0.46;
      if (dish) { const k = Math.min(fw / dish.width, fh / dish.height) * 0.92; ctx.drawImage(dish, cx - (dish.width * k) / 2, cy - (dish.height * k) / 2, dish.width * k, dish.height * k); bottom = cy + (dish.height * k) / 2; }
      if (it) {
        // 名字签紧贴菜品下沿
        ctx.textAlign = "center"; ctx.font = `600 ${fw * 0.11}px ${FONTS.serif}`;
        const tw = ctx.measureText(it.name).width, ty = bottom + fw * 0.02;
        ctx.fillStyle = "rgba(246,239,226,0.9)"; ctx.fillRect(cx - tw / 2 - fw * 0.04, ty, tw + fw * 0.08, fw * 0.16);
        ctx.fillStyle = T.ink; ctx.fillText(it.name, cx, ty + fw * 0.08);
      }
    }
  }
  if (wheel) {
    const { at, w } = wheel[key], d = w * tf.dw * px, [cx, cy] = toPx(...at);
    const disk = imgs[`${wheel.id}_disk`], cover = imgs[`${wheel.id}_cover`];
    if (disk) { ctx.save(); ctx.translate(cx, cy); ctx.rotate(((mstate?.wheel?.angle ?? 0) * Math.PI) / 180); ctx.drawImage(disk, -d / 2, -d / 2, d, d); ctx.restore(); }
    if (cover) ctx.drawImage(cover, cx - d / 2, cy - d / 2, d, d);
    const z = WHEEL_CAPTION[orient];
    if (z.page === role) {
      const it = c.items[mstate?.wheel?.index ?? 0], S = T.S, x0 = z.u0 * T.w, mw = (z.u1 - z.u0) * T.w;
      let y = z.v0 * T.h;
      wash(ctx, x0 - S * 0.03, y - S * 0.02, mw + S * 0.06, (z.v1 - z.v0) * T.h + S * 0.03, T.washColor);
      ctx.textAlign = "left"; ctx.fillStyle = T.ink; ctx.font = `${S * 0.05}px ${FONTS.brush}`;
      ctx.fillText(it.name, x0, y + S * 0.03);
      const nw = ctx.measureText(it.name).width;
      ctx.fillStyle = RED; ctx.font = `${S * 0.018}px ${FONTS.serif}`;
      ctx.fillText(it.when, x0 + nw + S * 0.02, y + S * 0.035);
      y += S * 0.065;
      para(ctx, it.text, x0, y, mw, S * 0.021, T.inkDim, { lh: 1.7 });
    }
  }
}

/**
 * 合成一页书页贴图。
 * @param img    跨页底图（整幅）
 * @param tf     artTransform（屏幕 CSS 像素）
 * @param page   该页在屏幕上的矩形 { x, y, w, h }（CSS 像素）
 * @param px     贴图像素 / CSS 像素
 */
function composePage({ img, tf, page, px, spread, role, orient, checkin = null, checkins = {}, mstate = null, flaps = null, wheel = null, imgs = {} }) {
  const w = Math.round(page.w * px), h = Math.round(page.h * px);
  const cv = document.createElement("canvas");
  cv.width = w; cv.height = h;
  const ctx = cv.getContext("2d");
  const c = SPREAD_CONTENT[spread];
  const dark = c.ink === "light";
  const Z = ZONES[orient];
  const S = Math.min(w, h);
  const T = {
    c, w, h, S,
    ink: dark ? "#efe6d2" : "#2b2620",
    inkDim: dark ? "rgba(239,230,210,0.72)" : "rgba(43,38,32,0.68)",
    paper: "#f3ead8",
    washColor: dark ? "rgba(18,24,42,0.62)" : "rgba(243,236,222,0.78)",
  };
  const { inkDim, paper, washColor } = T;

  // 底图：整幅跨页按与纸卡相同的换算画上，再取这一页的部分
  ctx.fillStyle = dark ? "#1f2638" : "#efe8d8";
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, (tf.ox - page.x) * px, (tf.oy - page.y) * px, tf.dw * px, tf.dh * px);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  if (c.type === "home") drawHome(ctx, T, role, orient, checkins);
  else if (c.type === "back") drawBack(ctx, T, role, orient);
  else if (c.type === "culture") {
    if (role === "first") {
      const lines = c.poem.split("，").map((l, i, a) => l + (i < a.length - 1 ? "，" : ""));
      titleBlock(ctx, T, { num: c.num, place: c.place, lines, by: c.by }, Z.title);
    } else {
      const d = Z.desc, size = S * 0.022;
      ctx.font = `${size}px ${FONTS.serif}`;
      const lines = wrapLines(ctx, c.desc, (d.u1 - d.u0) * w), lh = size * 1.75, yTop = d.v1 * h - lines.length * lh;
      const widest = Math.max(...lines.map((l) => ctx.measureText(l).width));
      const zc = ((d.u0 + d.u1) / 2) * w, bx = d.align === "center" ? zc - widest / 2 : d.u0 * w;
      wash(ctx, bx - size, yTop - size * 0.6, widest + size * 2, lines.length * lh + size * 1.2, washColor);
      ctx.fillStyle = inkDim; ctx.textAlign = d.align === "center" ? "center" : "left";
      lines.forEach((l, i) => ctx.fillText(l, d.align === "center" ? zc : d.u0 * w, yTop + (i + 0.5) * lh));
    }
  }
  else if (role === "first") {
    const lines = c.poem.split("，").map((l, i, a) => l + (i < a.length - 1 ? "，" : ""));
    titleBlock(ctx, T, { num: c.num, place: c.place, lines, by: c.by }, Z.title);
  } else {
    const d = Z.desc;
    const size = S * 0.024;
    ctx.font = `${size}px ${FONTS.serif}`;
    const maxW = (d.u1 - d.u0) * w;
    const lines = wrapLines(ctx, c.desc, maxW);
    const lh = size * 1.75;
    const yTop = d.v1 * h - lines.length * lh;
    const widest = Math.max(...lines.map((l) => ctx.measureText(l).width));
    const zc = ((d.u0 + d.u1) / 2) * w;
    const bx = d.align === "right" ? d.u1 * w - widest : d.align === "center" ? zc - widest / 2 : d.u0 * w;
    wash(ctx, bx - size, yTop - size * 0.6, widest + size * 2, lines.length * lh + size * 1.2, washColor);
    ctx.fillStyle = inkDim;
    ctx.textAlign = d.align === "right" ? "right" : d.align === "center" ? "center" : "left";
    const ax = d.align === "right" ? d.u1 * w : d.align === "center" ? zc : d.u0 * w;
    lines.forEach((l, i) => ctx.fillText(l, ax, yTop + (i + 0.5) * lh));
    const sp = STAMP_SPOT[orient];
    const cx = sp.u * w, cy = sp.v * h, dd = sp.d * S;
    if (checkin) drawStamp(ctx, c.chapter, cx, cy, dd, { date: checkin.date, dark });
    else drawStampSlot(ctx, cx, cy, dd, inkDim);
  }

  if (flaps?.length || wheel) drawMechs(ctx, T, role, orient, { tf, page, px, mstate, flaps, wheel, imgs, c });

  // 书眉（首页不印）
  if (Z.head.page === role && c.type !== "home") {
    const size = S * 0.019;
    ctx.font = `${size}px ${FONTS.serif}`;
    ctx.textAlign = Z.head.align;
    const txt = `${BOOK_TITLE} · ${c.place}`.split("").join(" ").replace(/ {3}/g, "  ");
    const x = Z.head.u * w, y = Z.head.v * h;
    const tw = ctx.measureText(txt).width;
    wash(ctx, (Z.head.align === "right" ? x - tw : x) - size * 2.4, y - size * 1.2, tw + size * 4.8, size * 2.4, washColor);
    ctx.fillStyle = inkDim;
    ctx.fillText(txt, x, y);
    const sx = Z.head.align === "right" ? x - tw - size * 1.1 : x + tw + size * 1.1;
    seal(ctx, "苏", sx, y, size * 1.35, paper);
  }

  // 页码
  const f = Z.folio[role];
  const n = spread * 2 + (role === "first" ? 1 : 2);
  ctx.font = `${S * 0.018}px ${FONTS.serif}`;
  ctx.fillStyle = inkDim;
  ctx.textAlign = f.align;
  ctx.textBaseline = "middle";
  ctx.fillText(`· ${CN_NUM[n] ?? n} ·`, f.u * w, f.v * h);
  return cv;
}

__exports.loadFonts = loadFonts;
__exports.STAMP_SPOT = STAMP_SPOT;
__exports.homeSlots = homeSlots;
__exports.setHomeMap = setHomeMap;
__exports.composePage = composePage;
};
__defs["src/fonts.js"] = function (__exports) {

// 字体栈与加载（Canvas 绘制文字前需要确保网络字体已就绪）
const FONTS = {
  brush: '"Ma Shan Zheng", "STXingkai", "KaiTi", serif',
  serif: '"Noto Serif SC", "Source Han Serif CN", "Noto Serif CJK SC", "Songti SC", serif',
};

let pending;
function loadFonts() {
  pending ??= Promise.all([
    document.fonts.load(`40px ${FONTS.brush}`, "姑苏君到见人家尽枕河"),
    document.fonts.load(`900 40px ${FONTS.serif}`, "平江水巷拙政园枫桥夜泊寒山寺"),
    document.fonts.load(`400 40px ${FONTS.serif}`, "平江路傍河而行"),
  ]).catch(() => {});
  return pending;
}

__exports.FONTS = FONTS;
__exports.loadFonts = loadFonts;
};
__defs["src/ui/stamp.js"] = function (__exports) {

// 纪念章渲染器：一套 Canvas 绘制，页面上的 <sz-stamp>、书页上的印、明信片共用。
const { CONTENT } = __req("src/content.js");
const { FONTS, loadFonts } = __req("src/fonts.js");
const { fmtDate } = __req("src/store.js");

// 线描图案（100×100 坐标）
const pagoda = (() => {
  let d = "M40 8 V18 ";
  let y = 84;
  for (let i = 0; i < 5; i++) {
    const w = 30 - i * 4.5, h = 9 - i * 0.6, x0 = 40 - w / 2, x1 = 40 + w / 2;
    d += `M${x0 + 2} ${y} V${y - h} H${x1 - 2} V${y} `; // 塔身
    d += `M${x0 - 4} ${y - h + 1} Q40 ${y - h - 6} ${x1 + 4} ${y - h + 1} `; // 翘檐
    y -= h + 3;
  }
  return d;
})();

// 虎丘：山丘 + 向一侧倾斜的七级塔（按高度做剪切，模拟斜塔）
const hill = (() => {
  const lean = 0.12, base = 66;
  const X = (x, y) => (x + (base - y) * lean).toFixed(1);
  let d = "M4 88 Q24 58 44 64 Q62 54 96 88 ";
  let y = base;
  for (let i = 0; i < 7; i++) {
    const w = 16 - i * 1.6, h = 6.2 - i * 0.3, x0 = 54 - w / 2, x1 = 54 + w / 2;
    d += `M${X(x0, y)} ${y} L${X(x0, y - h)} ${y - h} L${X(x1, y - h)} ${y - h} L${X(x1, y)} ${y} `;
    d += `M${X(x0 - 3, y - h)} ${y - h} L${X(x1 + 3, y - h)} ${y - h} `;
    y -= h + 1.2;
  }
  return d + "M10 94 H90";
})();

const MOTIFS = {
  gate:
    "M4 92 q6 -4 12 0 t12 0 t12 0 t12 0 t12 0 t12 0 t12 0 t12 0 " +
    "M8 84 H92 M10 84 V48 H90 V84 " +
    "M10 48 v-6 h8 v6 M26 48 v-6 h8 v6 M66 48 v-6 h8 v6 M82 48 v-6 h8 v6 " +
    "M38 84 V68 A12 12 0 0 1 62 68 V84 " +
    "M30 42 V32 H70 V42 M22 32 Q50 18 78 32 M28 24 Q50 12 72 24 M36 24 V18 H64 V24",
  hill,
  lantern:
    "M50 6 V16 M38 16 H62 M34 22 Q18 50 34 78 H66 Q82 50 66 22 Z M34 22 H66 " +
    "M43 22 Q34 50 43 78 M57 22 Q66 50 57 78 M50 22 V78 " +
    "M40 78 V84 H60 V78 M44 84 V96 M50 84 V98 M56 84 V96",
  bridge:
    "M6 40 Q14 30 22 40 Q30 33 40 40 " +
    "M10 62 Q50 20 90 62 M14 58 Q50 26 86 58 M30 64 A20 20 0 0 1 70 64 M4 64 H96 " +
    "M24 50 v-5 M36 41 v-5 M50 38 v-5 M64 41 v-5 M76 50 v-5 " +
    "M8 74 q6 -4 12 0 t12 0 t12 0 t12 0 t12 0 t12 0 t12 0 " +
    "M56 88 H88 L82 94 H62 Z M61 88 Q72 79 83 88 M86 88 L94 78",
  moongate:
    "M4 30 Q50 16 96 30 M8 34 H92 M10 34 V86 M90 34 V86 M4 86 H96 " +
    "M62 62 A18 18 0 1 1 26 62 A18 18 0 1 1 62 62 M28 80 H60 " +
    "M70 48 h14 v14 h-14 z M77 48 v14 M70 55 h14 " +
    "M18 86 V42 M23 86 V50 M18 50 l-7 -5 M18 58 l-7 -3 M23 56 l7 -5 M23 64 l7 -3",
  pagoda: pagoda + "M88 24 A10 10 0 1 1 68 24 A10 10 0 1 1 88 24 M60 44 q3 -3 6 0 q3 -3 6 0 M70 52 q2.5 -2.5 5 0 q2.5 -2.5 5 0 M4 90 H96 M56 96 H92",
};

// 可复现的随机数（同一枚章每次盖出来的斑驳一致）
function rng(seed) {
  let a = seed * 2654435761;
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const stampRotation = (i) => (rng(i + 7)() - 0.5) * 0.32;

function arcText(ctx, text, r, center, span, size, bottom = false) {
  const chars = [...text];
  const step = chars.length > 1 ? span / (chars.length - 1) : 0;
  chars.forEach((ch, k) => {
    const a = bottom ? center + span / 2 - k * step : center - span / 2 + k * step;
    ctx.save();
    ctx.translate(Math.cos(a) * r, Math.sin(a) * r);
    ctx.rotate(bottom ? a - Math.PI / 2 : a + Math.PI / 2);
    ctx.font = `${bottom ? 600 : 900} ${size}px ${FONTS.serif}`;
    ctx.fillText(ch, 0, 0);
    ctx.restore();
  });
}

function motif(ctx, name, x, y, box, lw) {
  ctx.save();
  ctx.translate(x - box / 2, y - box / 2);
  ctx.scale(box / 100, box / 100);
  ctx.lineWidth = lw;
  ctx.lineCap = ctx.lineJoin = "round";
  ctx.stroke(new Path2D(MOTIFS[name]));
  if (name === "pagoda") ctx.fill(new Path2D("M88 24 A10 10 0 1 1 68 24 A10 10 0 1 1 88 24"));
  ctx.restore();
}

function bellPath(S) {
  // 寒山寺大钟的轮廓：钮、肩、向下外撇的钟口
  const p = new Path2D();
  p.moveTo(-0.2 * S, -0.3 * S);
  p.bezierCurveTo(-0.22 * S, -0.44 * S, 0.22 * S, -0.44 * S, 0.2 * S, -0.3 * S);
  p.bezierCurveTo(0.26 * S, -0.1 * S, 0.3 * S, 0.22 * S, 0.43 * S, 0.36 * S);
  p.quadraticCurveTo(0, 0.48 * S, -0.43 * S, 0.36 * S);
  p.bezierCurveTo(-0.3 * S, 0.22 * S, -0.26 * S, -0.1 * S, -0.2 * S, -0.3 * S);
  p.closePath();
  return p;
}

/** 把第 i 个景点的章画到一张透明画布上（尺寸 S×S，纯色，带斑驳） */
function stampImage(i, S, date) {
  const { stamp: st } = CONTENT[i];
  const cv = document.createElement("canvas");
  cv.width = cv.height = Math.ceil(S);
  const ctx = cv.getContext("2d");
  ctx.translate(S / 2, S / 2);
  ctx.strokeStyle = ctx.fillStyle = st.color;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const dateText = date ? fmtDate(date) : "";

  if (st.shape === "circle") {
    const R = S * 0.47;
    ctx.lineWidth = S * 0.034; ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); ctx.stroke();
    ctx.lineWidth = S * 0.01; ctx.beginPath(); ctx.arc(0, 0, R * 0.74, 0, Math.PI * 2); ctx.stroke();
    arcText(ctx, st.title, R * 0.865, -Math.PI / 2, Math.PI * 0.78, S * 0.085);
    arcText(ctx, st.sub, R * 0.87, Math.PI / 2, Math.PI * 0.62, S * 0.038, true);
    for (const a of [Math.PI * 0.05, Math.PI * 0.95]) { ctx.beginPath(); ctx.arc(Math.cos(a) * R * 0.87, Math.sin(a) * R * 0.87, S * 0.011, 0, Math.PI * 2); ctx.fill(); }
    motif(ctx, st.motif, 0, -S * 0.045, S * 0.5, 3);
    ctx.font = `600 ${S * 0.05}px ${FONTS.serif}`;
    ctx.fillText(dateText || "姑 苏", 0, S * 0.235);
  } else if (st.shape === "square") {
    const h = S * 0.46, r = S * 0.06;
    ctx.lineWidth = S * 0.034; ctx.beginPath(); ctx.roundRect(-h, -h, 2 * h, 2 * h, r); ctx.stroke();
    ctx.lineWidth = S * 0.01; ctx.beginPath(); ctx.roundRect(-h * 0.86, -h * 0.86, 2 * h * 0.86, 2 * h * 0.86, r * 0.6); ctx.stroke();
    ctx.font = `900 ${S * 0.12}px ${FONTS.serif}`;
    ctx.fillText(st.title, 0, -h * 0.6);
    ctx.lineWidth = S * 0.008;
    ctx.beginPath(); ctx.moveTo(-h * 0.7, -h * 0.38); ctx.lineTo(h * 0.7, -h * 0.38); ctx.stroke();
    motif(ctx, st.motif, 0, S * 0.03, S * 0.44, 3.2);
    ctx.font = `600 ${S * 0.032}px ${FONTS.serif}`;
    ctx.fillText(st.sub.split("").join(" "), 0, h * 0.56);
    ctx.font = `600 ${S * 0.05}px ${FONTS.serif}`;
    ctx.fillText(dateText || "姑 苏", 0, h * 0.72);
  } else {
    const p = bellPath(S);
    ctx.lineWidth = S * 0.032; ctx.stroke(p);
    ctx.save(); ctx.scale(0.86, 0.86); ctx.translate(0, S * 0.02); ctx.lineWidth = S * 0.012; ctx.stroke(p); ctx.restore();
    ctx.lineWidth = S * 0.03;
    ctx.beginPath(); ctx.arc(0, -S * 0.43, S * 0.045, Math.PI, 0); ctx.stroke(); // 钟钮
    ctx.font = `900 ${S * 0.085}px ${FONTS.serif}`;
    ctx.fillText(st.title, 0, -S * 0.2);
    motif(ctx, st.motif, 0, S * 0.04, S * 0.3, 3.4);
    ctx.font = `600 ${S * 0.03}px ${FONTS.serif}`;
    ctx.fillText(st.sub.split("").join(" "), 0, S * 0.225);
    ctx.font = `600 ${S * 0.046}px ${FONTS.serif}`;
    ctx.fillText(dateText || "姑 苏", 0, S * 0.3);
  }

  // 斑驳：用可复现的随机点“吃掉”部分印泥
  const rand = rng(i + 1);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = "destination-out";
  for (let k = 0; k < 340; k++) {
    ctx.globalAlpha = 0.25 + rand() * 0.75;
    ctx.beginPath(); ctx.arc(rand() * S, rand() * S, S * (0.002 + rand() * 0.008), 0, Math.PI * 2); ctx.fill();
  }
  for (let k = 0; k < 7; k++) {
    const x = rand() * S, y = rand() * S, r = S * (0.04 + rand() * 0.09);
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, "rgba(0,0,0,0.38)"); g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.globalAlpha = 1; ctx.fillStyle = g; ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  return cv;
}

/** 在 ctx 上以 (cx, cy) 为中心盖一枚章；dark=true 时用于深色纸面 */
function drawStamp(ctx, i, cx, cy, size, { date, rotate = stampRotation(i), alpha = 0.9, dark = false } = {}) {
  const k = Math.hypot(ctx.getTransform().a, ctx.getTransform().b) || 1; // 按目标分辨率生成，避免发虚
  const img = stampImage(i, size * k, date);
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rotate);
  ctx.globalAlpha = alpha;
  ctx.globalCompositeOperation = dark ? "screen" : "multiply";
  if (dark) ctx.filter = "brightness(1.9) saturate(0.8)";
  ctx.drawImage(img, -size / 2, -size / 2, size, size);
  ctx.restore();
}

/** 未打卡的空位：虚线圈 + “盖章处” */
function drawStampSlot(ctx, cx, cy, size, ink) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = ctx.fillStyle = ink;
  ctx.lineWidth = Math.max(1, size * 0.012);
  ctx.setLineDash([size * 0.035, size * 0.03]);
  ctx.beginPath(); ctx.arc(0, 0, size * 0.46, 0, Math.PI * 2); ctx.stroke();
  ctx.setLineDash([]);
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.font = `${size * 0.15}px ${FONTS.brush}`;
  ctx.fillText("盖章处", 0, -size * 0.04);
  ctx.font = `${size * 0.07}px ${FONTS.serif}`;
  ctx.globalAlpha = 0.75;
  ctx.fillText("点 此 打 卡", 0, size * 0.15);
  ctx.restore();
}

// ---------- <sz-stamp place="0" size="120" date="..." empty> ----------
class SzStamp extends HTMLElement {
  static observedAttributes = ["place", "size", "date", "empty"];
  connectedCallback() { this.render(); loadFonts().then(() => this.render()); }
  attributeChangedCallback() { if (this.isConnected) this.render(); }
  render() {
    const i = +this.getAttribute("place") || 0;
    const size = +this.getAttribute("size") || 120;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    let cv = this.querySelector("canvas");
    if (!cv) { cv = document.createElement("canvas"); this.appendChild(cv); }
    cv.width = cv.height = Math.round(size * dpr);
    cv.style.width = cv.style.height = `${size}px`;
    const ctx = cv.getContext("2d");
    ctx.scale(dpr, dpr);
    if (this.hasAttribute("empty")) drawStampSlot(ctx, size / 2, size / 2, size * 0.92, "rgba(43,38,32,0.45)");
    else drawStamp(ctx, i, size / 2, size / 2, size * 0.96, { date: this.getAttribute("date"), alpha: 0.95, rotate: this.hasAttribute("straight") ? 0 : undefined });
    this.setAttribute("role", "img");
    this.setAttribute("aria-label", this.hasAttribute("empty") ? "未打卡" : `${CONTENT[i].stamp.title}纪念章`);
  }
}
customElements.define("sz-stamp", SzStamp);

__exports.stampRotation = stampRotation;
__exports.drawStamp = drawStamp;
__exports.drawStampSlot = drawStampSlot;
};
__defs["src/store.js"] = function (__exports) {

// 打卡记录（localStorage），按景点 key 存储，调整章节顺序或增删景点不会错位。
// 对外接口仍以章节序号（CHAPTERS 下标）调用：store.get(i) / store.checkin(i) / store.all() → { [i]: { date } }
const { CHAPTERS } = __req("src/content.js");

const KEY = "suzhou-popup-checkins-v2";
const listeners = new Set();
const keyOf = (i) => CHAPTERS[i]?.key;

function readRaw() {
  try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; }
}
function all() {
  const raw = readRaw(), out = {};
  CHAPTERS.forEach((c, i) => { if (raw[c.key]) out[i] = raw[c.key]; });
  return out;
}

const store = {
  all,
  get: (i) => readRaw()[keyOf(i)] || null,
  count: () => Object.keys(all()).length,
  checkin(i) {
    const raw = readRaw(), k = keyOf(i);
    if (!raw[k]) {
      raw[k] = { date: new Date().toISOString() };
      localStorage.setItem(KEY, JSON.stringify(raw));
      listeners.forEach((fn) => fn(i, raw));
    }
    return raw[k];
  },
  reset() {
    localStorage.removeItem(KEY);
    listeners.forEach((fn) => fn(null, {}));
  },
  subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
};

const fmtDate = (iso, sep = ".") => {
  const d = new Date(iso);
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join(sep);
};

__exports.store = store;
__exports.fmtDate = fmtDate;
};
__defs["src/zones.js"] = function (__exports) {

// 版面区域（书页排版、构图指引图、运行时布局共用）
// 坐标均为“页内归一化”：u 0→1 从左到右，v 0→1 从上到下；first = 跨页第一页（横屏左页 / 竖屏上页）

// 章节页文字区
const ZONES = {
  landscape: {
    title: { u0: 0.03, u1: 0.3, v0: 0.04, v1: 0.62 }, // 第一页左上：印章 + 地名 + 诗句（竖排）
    head: { page: "second", u: 0.955, v: 0.045, align: "right" }, // 书眉
    desc: { u0: 0.06, u1: 0.62, v0: 0.875, v1: 0.955, align: "left" }, // 第二页左下：简介
    folio: { first: { u: 0.045, v: 0.965, align: "left" }, second: { u: 0.955, v: 0.965, align: "right" } },
  },
  portrait: {
    title: { u0: 0.72, u1: 0.965, v0: 0.035, v1: 0.63 }, // 第一页右上
    head: { page: "first", u: 0.17, v: 0.05, align: "left" },
    desc: { u0: 0.08, u1: 0.8, v0: 0.84, v1: 0.91, align: "center" }, // 第二页底部（右下角留给翻页折角）
    folio: { first: { u: 0.17, v: 0.09, align: "left" }, second: { u: 0.5, v: 0.965, align: "center" } },
  },
};

// 盖章处（第二页）：中心 + 直径（相对页面短边）
const STAMP_SPOT = {
  landscape: { u: 0.78, v: 0.8, d: 0.2 },
  portrait: { u: 0.82, v: 0.69, d: 0.19 },
};

// 首页 / 封底的版面
//   home.title：品牌（竖排大字）；home.map：游览图窗口（实时地图叠在这里，翻页时用截图印在纸上）
//   home.campaign：集章有礼（第二页上部，含集章格）；home.season：时令活动（第二页下部）
//   back.route：推荐路线；back.channel：官方渠道（二维码 + 服务信息）
const LAYOUT = {
  landscape: {
    home: {
      title: { u0: 0.04, u1: 0.3, v0: 0.05, v1: 0.6 },
      map: { page: "first", u0: 0.34, u1: 0.95, v0: 0.07, v1: 0.93 },
      campaign: { u0: 0.08, u1: 0.92, v0: 0.07, v1: 0.66 },
      season: { u0: 0.08, u1: 0.92, v0: 0.7, v1: 0.93 },
    },
    back: {
      route: { page: "first", u0: 0.36, u1: 0.95, v0: 0.08, v1: 0.92 },
      channel: { page: "second", u0: 0.55, u1: 0.95, v0: 0.5, v1: 0.93 },
    },
  },
  portrait: {
    home: {
      title: { u0: 0.74, u1: 0.965, v0: 0.05, v1: 0.75 },
      map: { page: "first", u0: 0.12, u1: 0.7, v0: 0.06, v1: 0.94 },
      campaign: { u0: 0.13, u1: 0.94, v0: 0.06, v1: 0.66 },
      season: { u0: 0.13, u1: 0.94, v0: 0.7, v1: 0.95 },
    },
    back: {
      route: { page: "first", u0: 0.15, u1: 0.7, v0: 0.13, v1: 0.95 },
      channel: { page: "second", u0: 0.5, u1: 0.95, v0: 0.45, v1: 0.93 },
    },
  },
};

/** 某种跨页上需要避让的区域（页内归一化矩形）。pageAspect = 页宽 / 页高，用于把圆形区域换成矩形 */
function reservedRects(orient, type, pageAspect) {
  const Z = ZONES[orient], L = LAYOUT[orient], out = [];
  const add = (page, r, kind, pad = 0.015) => out.push({ page, kind, u0: r.u0 - pad, v0: r.v0 - pad, u1: r.u1 + pad, v1: r.v1 + pad });
  const circle = (page, c, kind) => {
    // d 相对页面短边：换算成 u / v 方向的半径
    const ruN = pageAspect >= 1 ? c.d / 2 / pageAspect : c.d / 2, rvN = pageAspect >= 1 ? c.d / 2 : (c.d / 2) * pageAspect;
    add(page, { u0: c.u - ruN, u1: c.u + ruN, v0: c.v - rvN, v1: c.v + rvN }, kind, 0.01);
  };
  const headRect = { u0: Z.head.align === "right" ? Z.head.u - 0.32 : Z.head.u - 0.02, u1: Z.head.align === "right" ? Z.head.u + 0.02 : Z.head.u + 0.34, v0: Z.head.v - 0.03, v1: Z.head.v + 0.03 };
  if (type === "chapter") {
    add("first", Z.title, "title");
    add("second", Z.desc, "desc");
    circle("second", STAMP_SPOT[orient], "stamp");
    add(Z.head.page, headRect, "head", 0);
  } else if (type === "culture") {
    add("first", Z.title, "title");
    add("second", Z.desc, "desc");
    add(Z.head.page, headRect, "head", 0);
  } else if (type === "home") {
    const H = L.home;
    add("first", H.title, "title");
    add("first", H.map, "map", 0);
    add("second", H.campaign, "campaign");
    add("second", H.season, "season");
  } else if (type === "back") {
    add("first", Z.title, "title");
    add("first", L.back.route, "route");
    add("second", L.back.channel, "channel");
    add(Z.head.page, headRect, "head", 0);
  }
  return out;
}

__exports.ZONES = ZONES;
__exports.STAMP_SPOT = STAMP_SPOT;
__exports.LAYOUT = LAYOUT;
__exports.reservedRects = reservedRects;
};
__defs["src/layout.js"] = function (__exports) {

// 运行时布局引擎：书页底图与纸卡使用同一套“底图 → 屏幕”换算，任何屏幕比例下都保持对齐。
//   1. artTransform：跨页底图按 cover 方式铺满屏幕（可设焦点，决定裁切时保留哪里）
//   2. layoutSpread：把每张纸卡的立足点（底图坐标）换算到屏幕，并按版面避让文字区、屏幕边缘
const { reservedRects } = __req("src/zones.js");

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** 底图（iw×ih 像素）铺满 W×H 屏幕的换算 */
function artTransform(W, H, iw, ih, focus = [0.5, 0.5]) {
  const k = Math.max(W / iw, H / ih), dw = iw * k, dh = ih * k;
  const ox = clamp(W / 2 - focus[0] * dw, W - dw, 0), oy = clamp(H / 2 - focus[1] * dh, H - dh, 0);
  return { k, dw, dh, ox, oy, toScreen: (u, v) => [ox + u * dw, oy + v * dh] };
}

/** 书页在屏幕上的矩形：横屏左右两页，竖屏上下两页 */
function pageRects(orient, W, H) {
  return orient === "landscape"
    ? { first: { x: 0, y: 0, w: W / 2, h: H }, second: { x: W / 2, y: 0, w: W / 2, h: H } }
    : { first: { x: 0, y: 0, w: W, h: H / 2 }, second: { x: 0, y: H / 2, w: W, h: H / 2 } };
}

/** 版面避让区（屏幕坐标） */
function reservedScreen(orient, type, W, H) {
  const pr = pageRects(orient, W, H), aspect = pr.first.w / pr.first.h;
  return reservedRects(orient, type, aspect).map((r) => {
    const p = pr[r.page];
    return { kind: r.kind, x0: p.x + r.u0 * p.w, y0: p.y + r.v0 * p.h, x1: p.x + r.u1 * p.w, y1: p.y + r.v1 * p.h };
  });
}

const overlap = (a, b) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));

/**
 * 计算一个跨页上所有纸卡的屏幕位置。
 * @param M     meta[orient]（cards: { id: { u, v, w, h, fixed, air } }，art: { w }）
 * @param ids   该跨页的卡片 id
 * @param tf    artTransform 结果
 * @param zones reservedScreen 结果
 * @returns { id: { x, y, s, rect } }  x/y：立足点（屏幕），s：底图单位 → 像素的缩放，rect：卡片外框
 */
function layoutCards(M, ids, tf, zones, W, H, { margin = 10, sideGutter = 44 } = {}) {
  const base = tf.dw / M.art.w;
  const out = {};
  const bounds = { x0: sideGutter, y0: margin, x1: W - sideGutter, y1: H - margin };
  // 先排 fixed（与地形绑定）的，再排可挪动的
  const order = [...ids].sort((a, b) => (M.cards[b].fixed ? 1 : 0) - (M.cards[a].fixed ? 1 : 0));
  for (const id of order) {
    const c = M.cards[id];
    let [x, y] = tf.toScreen(c.u, c.v);
    let s = base;
    const rectAt = (x, y, s) => ({ x0: x - (c.w * s) / 2, x1: x + (c.w * s) / 2, y0: y - c.h * s, y1: y });
    // 1) 立足点必须在屏幕内（被裁掉时拉回可见范围）
    x = clamp(x, bounds.x0 + 4, bounds.x1 - 4);
    y = clamp(y, bounds.y0 + c.h * s * 0.35, bounds.y1);
    // 2) 卡片顶端不能超出屏幕：缩小（最多到 60%）
    const top = y - c.h * s;
    if (top < bounds.y0) s = Math.max(base * 0.6, (y - bounds.y0) / c.h);
    // 3) 左右超出：可挪动的平移回来，fixed 的缩小
    let r = rectAt(x, y, s);
    if (!c.bleed && (r.x0 < bounds.x0 || r.x1 > bounds.x1)) {
      if (!c.fixed) x += r.x0 < bounds.x0 ? bounds.x0 - r.x0 : bounds.x1 - r.x1;
      else s = Math.max(base * 0.6, Math.min(s, (2 * Math.min(x - bounds.x0, bounds.x1 - x)) / c.w));
    }
    // 4) 避让文字区：可挪动的先试平移（±12% 屏宽），再缩小；fixed 的只缩小
    const cost = (x, y, s) => { const rr = rectAt(x, y, s); const a = (rr.x1 - rr.x0) * (rr.y1 - rr.y0); return zones.reduce((t, z) => t + overlap(rr, z), 0) / a; };
    if (cost(x, y, s) > 0.04) {
      let best = { x, s, c: cost(x, y, s) };
      if (!c.fixed && !c.air) {
        for (let k = 1; k <= 12; k++) for (const dir of [-1, 1]) {
          const nx = x + dir * k * 0.01 * W, rr = rectAt(nx, y, s);
          if (rr.x0 < bounds.x0 || rr.x1 > bounds.x1) continue;
          const cc = cost(nx, y, s) + k * 0.004;
          if (cc < best.c) best = { x: nx, s, c: cc };
        }
      }
      for (let f = 0.95; f >= 0.7 && best.c > 0.04; f -= 0.05) {
        const cc = cost(best.x, y, s * f);
        if (cc < best.c) best = { ...best, s: s * f, c: cc };
      }
      x = best.x; s = best.s;
    }
    out[id] = { x, y, s, rect: rectAt(x, y, s) };
  }
  return out;
}

__exports.artTransform = artTransform;
__exports.pageRects = pageRects;
__exports.reservedScreen = reservedScreen;
__exports.layoutCards = layoutCards;
};
__defs["src/ui/index.js"] = function (__exports) {
const __re0 = __req("src/ui/stamp.js"); __exports.drawStamp = __re0.drawStamp; __exports.drawStampSlot = __re0.drawStampSlot;
const __re1 = __req("src/ui/postcard.js"); __exports.renderPostcard = __re1.renderPostcard;
const __re2 = __req("src/ui/mapstyle.js"); __exports.mapStyle = __re2.mapStyle; __exports.PALETTE = __re2.PALETTE;
// 风格化组件入口：纪念章、游览图、集章册、打卡提示、明信片
__req("src/ui/stamp.js");
__req("src/ui/map.js");
__req("src/ui/passport.js");
__req("src/ui/toast.js");
__req("src/ui/postcard.js");
__req("src/ui/view.js");
__req("src/ui/tips.js");
__req("src/ui/cardpost.js");





};
__defs["src/ui/map.js"] = function (__exports) {

// <sz-map>：游览图。底图用 MapLibre GL + OpenFreeMap 矢量瓦片，样式见 mapstyle.js。
// open() 展开（首次打开时才加载地图库）；点地标派发 "sz-jump" 事件（detail: 章节序号）。
const { CONTENT } = __req("src/content.js");
const { store, fmtDate } = __req("src/store.js");
const { mapStyle } = __req("src/ui/mapstyle.js");
__req("src/ui/stamp.js");

const LIB_JS = "vendor/maplibre-gl.js", LIB_CSS = "vendor/maplibre-gl.css";
const SERIF = "'Noto Serif SC', 'Source Han Serif CN', 'Noto Serif CJK SC', 'Songti SC', serif";
const BOUNDS = [[120.42, 31.2], [120.82, 31.42]]; // 可拖动范围：姑苏区及周边

let libP;
function loadMapLib() {
  if (window.maplibregl) return Promise.resolve(window.maplibregl);
  libP ??= new Promise((res, rej) => {
    const css = document.createElement("link");
    css.rel = "stylesheet"; css.href = LIB_CSS;
    document.head.appendChild(css);
    const s = document.createElement("script");
    s.src = LIB_JS; s.onload = () => res(window.maplibregl); s.onerror = rej;
    document.head.appendChild(s);
  });
  return libP;
}

// 推荐路线：平江路 → 拙政园 → 寒山寺，用二次贝塞尔画出柔和的弧线
function arc(a, b, bend, n = 24) {
  const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const cx = mx - dy * bend, cy = my + dx * bend; // 控制点：在中垂线上偏移
  return Array.from({ length: n + 1 }, (_, k) => {
    const t = k / n, u = 1 - t;
    return [u * u * a[0] + 2 * u * t * cx + t * t * b[0], u * u * a[1] + 2 * u * t * cy + t * t * b[1]];
  });
}
function routeGeoJSON() {
  const pts = CONTENT.map((p) => [p.map.lng, p.map.lat]);
  const coords = [pts[0]];
  for (let i = 0; i < pts.length - 1; i++) coords.push(...arc(pts[i], pts[i + 1], i % 2 ? 0.2 : -0.2).slice(1));
  return { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: coords } };
}

class SzMap extends HTMLElement {
  connectedCallback() {
    this.className = "sheet map-sheet";
    this.hidden = true;
    this.innerHTML = `
      <div class="sheet-backdrop" data-close></div>
      <div class="sheet-body" role="dialog" aria-label="姑苏游览图">
        <div class="map-frame">
          <div class="map-canvas"></div>
          <div class="map-grain" aria-hidden="true"></div>
          <i class="crease v" data-k="0.3333"></i><i class="crease v" data-k="0.6667"></i><i class="crease h" data-k="0.5"></i>
          <div class="map-vignette" aria-hidden="true"></div>
          <div class="map-title" aria-hidden="true"><span>姑苏游览图</span></div>
          <div class="map-compass" aria-hidden="true"><i></i><b>北</b></div>
          <p class="map-status">展 图 中</p>
        </div>
        <ol class="map-legend"></ol>
        <button class="sheet-close" data-close aria-label="合上游览图">合 上</button>
      </div>`;
    this.addEventListener("click", (e) => {
      if (e.target.closest("[data-close]")) return this.close();
      const j = e.target.closest("[data-jump]");
      if (j) { this.close(); this.dispatchEvent(new CustomEvent("sz-jump", { bubbles: true, detail: +j.dataset.jump })); }
    });
    store.subscribe(() => this.renderDynamic());
  }

  async open(focus) {
    this.classList.toggle("portrait", innerWidth < innerHeight * 0.9);
    this.hidden = false;
    this.classList.remove("closing");
    void this.offsetWidth;
    this.classList.add("opening");
    this.renderDynamic();
    try {
      const gl = await loadMapLib();
      if (!this.map) this.createMap(gl);
      else { this.map.resize(); this.fit(false); }
      this.focusOn(focus);
    } catch (err) {
      console.error(err);
      this.querySelector(".map-status").textContent = "地图加载失败，请检查网络";
    }
  }

  createMap(gl) {
    const map = (this.map = new gl.Map({
      container: this.querySelector(".map-canvas"),
      style: mapStyle,
      bounds: this.pointsBounds(gl),
      fitBoundsOptions: this.fitOptions(),
      maxBounds: BOUNDS,
      minZoom: 10.5,
      maxZoom: 17,
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
      localIdeographFontFamily: SERIF,
      attributionControl: { compact: true },
    }));
    map.touchZoomRotate.disableRotation();
    // 折痕与纸纹固定在“纸”上：纸 = 可拖动范围 BOUNDS，地图移动/缩放时同步跟随
    const grain = this.querySelector(".map-grain"), creases = [...this.querySelectorAll(".crease")];
    const syncPaper = () => {
      const nw = map.project([BOUNDS[0][0], BOUNDS[1][1]]), se = map.project([BOUNDS[1][0], BOUNDS[0][1]]);
      grain.style.backgroundPosition = `${nw.x}px ${nw.y}px`;
      for (const c of creases) {
        const k = +c.dataset.k;
        c.style.transform = c.classList.contains("v") ? `translateX(${nw.x + (se.x - nw.x) * k}px)` : `translateY(${nw.y + (se.y - nw.y) * k}px)`;
      }
    };
    map.on("move", syncPaper);
    map.on("resize", syncPaper);
    syncPaper();
    map.on("load", () => {
      this.classList.add("map-ready");
      map.addSource("route", { type: "geojson", data: routeGeoJSON() });
      map.addLayer({ id: "route-glow", type: "line", source: "route", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#efe5cc", "line-width": 7, "line-opacity": 0.8 } });
      map.addLayer({ id: "route", type: "line", source: "route", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#b8423a", "line-width": 3, "line-dasharray": [1.6, 1.4] } });
    });
    map.on("error", (e) => console.warn("map:", e.error?.message || e));
    this.markers = CONTENT.map((c) => {
      const el = document.createElement("div");
      el.className = "pin-wrap";
      return new gl.Marker({ element: el, anchor: "bottom" }).setLngLat([c.map.lng, c.map.lat]).addTo(map);
    });
    this.renderDynamic();
  }

  // 飞到某个章节的地标并让它闪一下
  focusOn(ci) {
    this.querySelectorAll(".pin.focus").forEach((p) => p.classList.remove("focus"));
    if (ci === undefined || ci === null || !CONTENT[ci]) return;
    const c = CONTENT[ci];
    const go = () => {
      this.map.flyTo({ center: [c.map.lng, c.map.lat], zoom: 14.6, duration: 1600, essential: true });
      this.markers[ci].getElement().querySelector(".pin")?.classList.add("focus");
    };
    this.map.loaded() ? setTimeout(go, 700) : this.map.once("load", () => setTimeout(go, 700));
  }

  pointsBounds(gl) {
    const b = new gl.LngLatBounds();
    CONTENT.forEach((c) => b.extend([c.map.lng, c.map.lat]));
    return b;
  }
  fitOptions() {
    const portrait = innerWidth < innerHeight * 0.9;
    return { padding: portrait ? { top: 110, bottom: 70, left: 40, right: 110 } : { top: 110, bottom: 70, left: 120, right: 120 } };
  }
  fit(animate = true) {
    this.map.fitBounds(this.pointsBounds(window.maplibregl), { ...this.fitOptions(), animate });
  }

  close() {
    if (this.hidden) return;
    this.classList.remove("opening");
    this.classList.add("closing");
    setTimeout(() => { this.hidden = true; this.classList.remove("closing"); }, 380);
  }

  renderDynamic() {
    const data = store.all();
    this.markers?.forEach((m, i) => {
      const c = CONTENT[i], rec = data[i];
      m.getElement().innerHTML = `<button class="pin${rec ? " done" : ""}" data-side="${c.map.side || "right"}" style="--d:${0.7 + i * 0.12}s" data-jump="${i}" aria-label="前往${c.place}">
        <span class="pin-seal">${c.num}</span><span class="pin-label">${c.map.label}</span>
        ${rec ? `<sz-stamp place="${i}" size="58" date="${rec.date}"></sz-stamp>` : ""}
      </button>`;
    });
    this.querySelector(".map-legend").innerHTML = CONTENT.map((c, i) => {
      const rec = data[i];
      return `<li><button data-jump="${i}"><span class="lg-num" style="--tab:${c.tab}">${c.num}</span><span class="lg-name">${c.place}</span>
        <span class="lg-state">${rec ? `已打卡 · ${fmtDate(rec.date)}` : "未打卡"}</span></button></li>`;
    }).join("");
  }
}
customElements.define("sz-map", SzMap);

__exports.SERIF = SERIF;
__exports.BOUNDS = BOUNDS;
__exports.loadMapLib = loadMapLib;
__exports.routeGeoJSON = routeGeoJSON;
};
__defs["src/ui/mapstyle.js"] = function (__exports) {

// 游览图的地图样式（MapLibre Style Spec，数据：OpenFreeMap / OpenMapTiles 矢量瓦片）
// 配色与立体书一致：宣纸底、青绿水系、淡墨道路、宋体地名。改颜色只需改 PALETTE。
const PALETTE = {
  paper: "#efe5cc",
  green: "#dcdcbe",
  park: "#d3d9b8",
  town: "#eadfc4",
  water: "#a9c6b8",
  waterLine: "#5f8f7f",
  building: "#e2d5b7",
  buildingLine: "#bfae8b",
  roadMinor: "#d9cba9",
  roadMajor: "#c2ad84",
  rail: "#9c8a68",
  ink: "#3a332a",
  inkDim: "#7d6e52",
  waterInk: "#45736a",
};

const P = PALETTE;
const NAME = ["coalesce", ["get", "name:zh-Hans"], ["get", "name:zh"], ["get", "name"]];
const FONT = ["Noto Sans Regular"]; // 拉丁字形；中文由 localIdeographFontFamily 用本地宋体渲染
const halo = { "text-halo-color": P.paper, "text-halo-width": 1.4, "text-halo-blur": 0.5 };
const z = (...stops) => ["interpolate", ["linear"], ["zoom"], ...stops];
const cls = (...c) => ["in", ["get", "class"], ["literal", c]];

const mapStyle = {
  version: 8,
  glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
  sources: {
    omt: { type: "vector", url: "https://tiles.openfreemap.org/planet", attribution: '<a href="https://openfreemap.org" target="_blank">OpenFreeMap</a> © <a href="https://www.openmaptiles.org/" target="_blank">OpenMapTiles</a> © <a href="https://www.openstreetmap.org/copyright" target="_blank">OSM</a>' },
  },
  layers: [
    { id: "paper", type: "background", paint: { "background-color": P.paper } },
    { id: "landcover", type: "fill", source: "omt", "source-layer": "landcover", filter: cls("grass", "wood", "farmland", "wetland", "scrub"), paint: { "fill-color": P.green, "fill-opacity": 0.55 } },
    { id: "town", type: "fill", source: "omt", "source-layer": "landuse", filter: cls("residential", "suburb", "neighbourhood", "commercial"), paint: { "fill-color": P.town, "fill-opacity": 0.7 } },
    { id: "park", type: "fill", source: "omt", "source-layer": "park", paint: { "fill-color": P.park, "fill-opacity": 0.75 } },
    { id: "water", type: "fill", source: "omt", "source-layer": "water", paint: { "fill-color": P.water } },
    { id: "water-edge", type: "line", source: "omt", "source-layer": "water", paint: { "line-color": P.waterLine, "line-width": z(10, 0.4, 15, 1.2), "line-opacity": 0.55 } },
    { id: "waterway", type: "line", source: "omt", "source-layer": "waterway", paint: { "line-color": P.water, "line-width": z(10, 0.8, 13, 2, 16, 6) } },
    { id: "building", type: "fill", source: "omt", "source-layer": "building", minzoom: 14, paint: { "fill-color": P.building, "fill-outline-color": P.buildingLine, "fill-opacity": z(14, 0, 15, 0.8) } },
    { id: "rail", type: "line", source: "omt", "source-layer": "transportation", filter: cls("rail", "transit"), paint: { "line-color": P.rail, "line-width": 0.9, "line-dasharray": [3, 3] } },
    { id: "road-minor", type: "line", source: "omt", "source-layer": "transportation", minzoom: 12, filter: cls("minor", "service", "tertiary"), layout: { "line-cap": "round" }, paint: { "line-color": P.roadMinor, "line-width": z(12, 0.4, 16, 2.4) } },
    { id: "road-major", type: "line", source: "omt", "source-layer": "transportation", filter: cls("primary", "secondary", "trunk", "motorway"), layout: { "line-cap": "round" }, paint: { "line-color": P.roadMajor, "line-width": z(9, 0.5, 13, 1.6, 16, 4) } },
    { id: "road-name", type: "symbol", source: "omt", "source-layer": "transportation_name", minzoom: 14, layout: { "symbol-placement": "line", "text-field": NAME, "text-font": FONT, "text-size": 11, "text-letter-spacing": 0.2 }, paint: { "text-color": P.inkDim, ...halo } },
    { id: "waterway-name", type: "symbol", source: "omt", "source-layer": "waterway", minzoom: 12, layout: { "symbol-placement": "line", "text-field": NAME, "text-font": FONT, "text-size": 12, "text-letter-spacing": 0.4 }, paint: { "text-color": P.waterInk, ...halo } },
    { id: "water-name", type: "symbol", source: "omt", "source-layer": "water_name", layout: { "text-field": NAME, "text-font": FONT, "text-size": z(9, 13, 13, 16), "text-letter-spacing": 0.5 }, paint: { "text-color": P.waterInk, ...halo } },
    { id: "place-minor", type: "symbol", source: "omt", "source-layer": "place", minzoom: 12, filter: cls("suburb", "neighbourhood", "quarter"), layout: { "text-field": NAME, "text-font": FONT, "text-size": 12, "text-letter-spacing": 0.3 }, paint: { "text-color": P.inkDim, ...halo } },
    { id: "place-major", type: "symbol", source: "omt", "source-layer": "place", filter: cls("city", "town"), layout: { "text-field": NAME, "text-font": FONT, "text-size": z(9, 15, 13, 20), "text-letter-spacing": 0.6 }, paint: { "text-color": P.ink, ...halo } },
  ],
};

__exports.PALETTE = PALETTE;
__exports.mapStyle = mapStyle;
};
__defs["src/ui/passport.js"] = function (__exports) {

// <sz-passport>：经折装集章册。每折一个景点的盖章位；集齐后解锁“姑苏游毕”。
// 派发事件：sz-jump（前往章节）、sz-postcard（生成明信片）
const { CONTENT } = __req("src/content.js");
const { store, fmtDate } = __req("src/store.js");
__req("src/ui/stamp.js");

class SzPassport extends HTMLElement {
  connectedCallback() {
    this.className = "sheet passport-sheet";
    this.hidden = true;
    this.innerHTML = `
      <div class="sheet-backdrop" data-close></div>
      <div class="sheet-body" role="dialog" aria-label="集章册">
        <div class="folds"></div>
        <button class="sheet-close" data-close aria-label="合上集章册">合 上</button>
      </div>`;
    this.addEventListener("click", (e) => {
      if (e.target.closest("[data-close]")) return this.close();
      const jump = e.target.closest("[data-jump]");
      if (jump) { this.close(); this.emit("sz-jump", +jump.dataset.jump); }
      const card = e.target.closest("[data-postcard]");
      if (card) this.emit("sz-postcard", +card.dataset.postcard);
    });
    store.subscribe(() => !this.hidden && this.render());
  }
  emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { bubbles: true, detail })); }

  render() {
    const data = store.all();
    const n = Object.keys(data).length, total = CONTENT.length, done = n === total;
    const cover = `
      <section class="fold cover">
        <div class="cv-title">姑苏</div>
        <div class="cv-sub">集 章 册</div>
        <div class="cv-progress" aria-label="已集 ${n} 枚，共 ${total} 枚">
          ${CONTENT.map((c, i) => `<i class="${data[i] ? "on" : ""}" style="--tab:${c.stamp.color}"></i>`).join("")}
          <span>已集 <b>${n}</b> / ${total}</span>
        </div>
      </section>`;
    const places = CONTENT.map((c, i) => {
      const rec = data[i];
      return `
      <section class="fold place${rec ? " done" : ""}" style="--tab:${c.tab}">
        <header><span class="pl-num">${c.num}</span><h3>${c.place}</h3></header>
        <div class="pl-slot">${rec ? `<sz-stamp place="${i}" size="128" date="${rec.date}"></sz-stamp>` : `<sz-stamp place="${i}" size="128" empty></sz-stamp>`}</div>
        <p class="pl-date">${rec ? `${fmtDate(rec.date)} 打卡` : "尚未打卡"}</p>
        <div class="pl-actions">
          <button data-jump="${i}">${rec ? "重游" : "前往"}</button>
          ${rec ? `<button data-postcard="${i}">明信片</button>` : ""}
        </div>
      </section>`;
    }).join("");
    const end = `
      <section class="fold end${done ? " done" : ""}">
        ${done
          ? `<div class="end-seal">游<br/>毕</div><p>${total} 枚印章已集齐<br/>姑苏一梦，后会有期</p>`
          : `<div class="end-seal ghost">游<br/>毕</div><p>再集 <b>${total - n}</b> 枚印章<br/>解锁「姑苏游毕」</p>`}
      </section>`;
    this.querySelector(".folds").innerHTML = cover + places + end;
    this.querySelectorAll(".fold").forEach((f, k) => f.style.setProperty("--k", k));
  }

  open() {
    this.render();
    this.hidden = false;
    this.classList.remove("closing");
    void this.offsetWidth;
    this.classList.add("opening");
  }
  close() {
    if (this.hidden) return;
    this.classList.remove("opening");
    this.classList.add("closing");
    setTimeout(() => { this.hidden = true; this.classList.remove("closing"); }, 380);
  }
}
customElements.define("sz-passport", SzPassport);


};
__defs["src/ui/toast.js"] = function (__exports) {

// <sz-toast>：打卡结果的小纸条。show({ place, date, fresh })
const { CONTENT } = __req("src/content.js");
const { store, fmtDate } = __req("src/store.js");
__req("src/ui/stamp.js");

class SzToast extends HTMLElement {
  connectedCallback() {
    this.className = "toast";
    this.setAttribute("role", "status");
    this.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      this.hide();
      if (b.dataset.act !== "close") this.dispatchEvent(new CustomEvent(b.dataset.act, { bubbles: true, detail: this.place }));
    });
  }
  show({ place, date, fresh = true }) {
    this.place = place;
    const c = CONTENT[place];
    const n = store.count(), total = CONTENT.length;
    this.innerHTML = `
      <sz-stamp place="${place}" size="64" date="${date}"></sz-stamp>
      <div class="toast-text">
        <strong>${fresh ? "打卡成功" : "已在此打卡"}</strong>
        <span>${c.place} · ${fmtDate(date)}</span>
        <em>${n === total ? `${total} 枚印章已全部集齐` : `已集 ${n} / ${total} 枚`}</em>
      </div>
      <div class="toast-actions">
        <button data-act="sz-passport">集章册</button>
        <button data-act="sz-postcard">明信片</button>
      </div>
      <button class="toast-x" data-act="close" aria-label="关闭">×</button>`;
    this.classList.remove("show");
    void this.offsetWidth;
    this.classList.add("show");
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.hide(), 7000);
  }
  hide() { this.classList.remove("show"); }
}
customElements.define("sz-toast", SzToast);


};
__defs["src/ui/postcard.js"] = function (__exports) {

// 打卡明信片：把该章的立体书场景重新“拍”成一张照片，配上诗句、日期与纪念章。
// renderPostcard(i) → Promise<HTMLCanvasElement>；<sz-postcard> 负责展示与保存。
const { CHAPTERS: CONTENT, BOOK_TITLE } = __req("src/content.js");
const { assetURL, loadJSON } = __req("src/asset.js");
const { FONTS, loadFonts } = __req("src/fonts.js");
const { store, fmtDate } = __req("src/store.js");
const { drawStamp } = __req("src/ui/stamp.js");

const imgCache = new Map();
const loadImg = (src) => {
  if (!imgCache.has(src)) imgCache.set(src, new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = assetURL(src); }));
  return imgCache.get(src);
};
let metaP;
const loadMeta = () => (metaP ??= loadJSON("assets/book.meta.json"));

async function renderPostcard(i) {
  await loadFonts();
  const meta = await loadMeta();
  const c = CONTENT[i];
  const scene = await loadImg(`assets/scenes/${c.key}.jpg`); // 构建时导出：该章底图 + 四层场景叠合
  const rec = store.get(i);
  const date = rec?.date ?? new Date().toISOString();

  const W = 1080, H = 1440;
  const cv = document.createElement("canvas");
  cv.width = W; cv.height = H;
  const ctx = cv.getContext("2d");
  ctx.fillStyle = "#f2ead8";
  ctx.fillRect(0, 0, W, H);
  // 纸面颗粒
  for (let k = 0; k < 2600; k++) {
    ctx.fillStyle = `rgba(120,90,40,${Math.random() * 0.05})`;
    ctx.fillRect(Math.random() * W, Math.random() * H, 2, 2);
  }

  // ---- 照片：重绘立体书场景 ----
  const P = { x: 84, y: 84, w: 912, h: 800 };
  ctx.save();
  ctx.shadowColor = "rgba(60,40,10,0.35)"; ctx.shadowBlur = 30; ctx.shadowOffsetY = 10;
  ctx.fillStyle = "#fbf7ee";
  ctx.fillRect(P.x - 18, P.y - 18, P.w + 36, P.h + 36);
  ctx.restore();
  ctx.save();
  ctx.beginPath(); ctx.rect(P.x, P.y, P.w, P.h); ctx.clip();
  { // cover 方式铺满照片框，取景略偏下（场景主体在画面中下部）
    const k = Math.max(P.w / scene.width, P.h / scene.height);
    ctx.drawImage(scene, P.x + (P.w - scene.width * k) / 2, P.y + (P.h - scene.height * k) * 0.7, scene.width * k, scene.height * k);
  }
  // 暗角
  const v = ctx.createRadialGradient(P.x + P.w / 2, P.y + P.h / 2, P.h * 0.4, P.x + P.w / 2, P.y + P.h / 2, P.h * 0.85);
  v.addColorStop(0, "rgba(0,0,0,0)"); v.addColorStop(1, "rgba(30,20,5,0.28)");
  ctx.fillStyle = v; ctx.fillRect(P.x, P.y, P.w, P.h);
  ctx.restore();
  // 相角
  ctx.fillStyle = "#2f2a24";
  for (const [x, y, sx, sy] of [[P.x - 18, P.y - 18, 1, 1], [P.x + P.w + 18, P.y - 18, -1, 1], [P.x - 18, P.y + P.h + 18, 1, -1], [P.x + P.w + 18, P.y + P.h + 18, -1, -1]]) {
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 70 * sx, y); ctx.lineTo(x, y + 70 * sy); ctx.closePath(); ctx.fill();
  }

  // ---- 文字 ----
  const ink = "#2b2620", dim = "rgba(43,38,32,0.66)";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = ink;
  ctx.font = `92px ${FONTS.brush}`;
  ctx.fillText(c.place, 96, 1030);
  ctx.font = `44px ${FONTS.brush}`;
  ctx.fillStyle = "#4b6f62";
  ctx.fillText(c.poem, 96, 1112);
  ctx.font = `26px ${FONTS.serif}`;
  ctx.fillStyle = dim;
  ctx.fillText(`—— ${c.by}`, 96, 1162);
  ctx.font = `600 30px ${FONTS.serif}`;
  ctx.fillStyle = ink;
  ctx.fillText(`${fmtDate(date, " . ")}   打卡于 ${c.place}`, 96, 1262);
  ctx.strokeStyle = dim; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(96, 1300); ctx.lineTo(W - 96, 1300); ctx.stroke();
  ctx.font = `24px ${FONTS.serif}`;
  ctx.fillStyle = dim;
  ctx.fillText(BOOK_TITLE.split("").join("  "), 96, 1352);
  ctx.textAlign = "right";
  ctx.fillText("POSTCARD · 明信片", W - 96, 1352);

  // ---- 纪念章：压在照片下沿 ----
  drawStamp(ctx, i, 840, 940, 300, { date, alpha: 0.92 });
  return cv;
}

class SzPostcard extends HTMLElement {
  connectedCallback() {
    this.className = "sheet postcard-sheet";
    this.hidden = true;
    this.innerHTML = `
      <div class="sheet-backdrop" data-close></div>
      <div class="sheet-body" role="dialog" aria-label="打卡明信片">
        <figure class="pc-figure"><div class="pc-loading">冲 印 中</div><img alt="" /></figure>
        <div class="pc-actions">
          <a class="btn primary" download>保存图片</a>
          <button class="btn" data-close>收 起</button>
        </div>
        <p class="pc-tip">手机上可长按图片保存</p>
      </div>`;
    this.addEventListener("click", (e) => { if (e.target.closest("[data-close]")) this.close(); });
  }
  async open(i) {
    const img = this.querySelector("img"), a = this.querySelector("a");
    img.removeAttribute("src");
    this.classList.add("loading");
    this.hidden = false;
    this.classList.remove("closing");
    void this.offsetWidth;
    this.classList.add("opening");
    const cv = await renderPostcard(i);
    const blob = await new Promise((r) => cv.toBlob(r, "image/png"));
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = URL.createObjectURL(blob);
    img.src = a.href = this.url;
    img.alt = `${CONTENT[i].place} 打卡明信片`;
    a.download = `姑苏打卡-${CONTENT[i].place}.png`;
    this.classList.remove("loading");
  }
  close() {
    if (this.hidden) return;
    this.classList.remove("opening");
    this.classList.add("closing");
    setTimeout(() => { this.hidden = true; this.classList.remove("closing"); }, 380);
  }
}
customElements.define("sz-postcard", SzPostcard);

__exports.renderPostcard = renderPostcard;
};
__defs["src/ui/view.js"] = function (__exports) {

// <sz-view>：推窗见景。open(i, { x, y, r }) —— 以窗洞为圆心，把原色实景照片“推开”到整屏。
const { CONTENT } = __req("src/content.js");
const { assetURL } = __req("src/asset.js");

class SzView extends HTMLElement {
  connectedCallback() {
    this.className = "sheet view-sheet";
    this.hidden = true;
    this.innerHTML = `
      <div class="sheet-backdrop" data-close></div>
      <figure class="view-figure" data-close>
        <img alt="" />
        <figcaption class="view-caption">
          <span class="vc-seal"></span>
          <div><strong></strong><small></small></div>
        </figcaption>
      </figure>
      <button class="sheet-close" data-close aria-label="合上">合 上</button>`;
    this.addEventListener("click", (e) => { if (e.target.closest("[data-close]") && !e.target.closest("a")) this.close(); });
  }

  open(i, origin, src) {
    const c = CONTENT[i], p = c.photo;
    const img = this.querySelector("img");
    img.src = assetURL(src);
    img.alt = p.title;
    this.querySelector(".vc-seal").textContent = c.num;
    this.querySelector("strong").textContent = p.title;
    this.querySelector("small").innerHTML = `摄影 ${p.credit} · <a href="${p.url}" target="_blank" rel="noopener">${p.license}</a> · Wikimedia Commons`;
    const o = origin ?? { x: innerWidth / 2, y: innerHeight / 2, r: 40 };
    this.style.setProperty("--ox", `${o.x}px`);
    this.style.setProperty("--oy", `${o.y}px`);
    this.style.setProperty("--or", `${o.r}px`);
    this.hidden = false;
    this.classList.remove("closing");
    void this.offsetWidth;
    this.classList.add("opening");
  }

  close() {
    if (this.hidden || this.classList.contains("closing")) return;
    this.classList.remove("opening");
    this.classList.add("closing");
    setTimeout(() => { this.hidden = true; this.classList.remove("closing"); }, 560);
  }
}
customElements.define("sz-view", SzView);


};
__defs["src/ui/tips.js"] = function (__exports) {

// <sz-tips>：立体书“拉签”。纸条藏在书页下沿，只露出一枚“拉”字小签；点或向上拖，纸条被拉出来。
// 内容：景点简介 / 看点 / 游览贴士（开放、门票、交通、建议）+ 标签 + 免责声明；“在游览图中查看”派发 sz-map-focus（detail: 章节序号）。
const { CHAPTERS, DISCLAIMER } = __req("src/content.js");

class SzTips extends HTMLElement {
  connectedCallback() {
    this.className = "tips hidden";
    this.innerHTML = `
      <section class="tips-slip" role="dialog" aria-label="景点导览">
        <button class="pull-tab" aria-label="拉出景点导览"><b>拉</b><span>景点导览</span><i aria-hidden="true">︿</i></button>
        <div class="ts-body"></div>
      </section>`;
    this.slip = this.querySelector(".tips-slip");
    this.tab = this.querySelector(".pull-tab");
    this.open = false;
    this.bindDrag();
    // 点纸条以外的地方收起
    // 这一下只用来收起，不传给书页（否则会顺带翻页）
    document.addEventListener("pointerdown", (e) => {
      if (!this.open || this.slip.contains(e.target)) return;
      e.stopPropagation(); e.preventDefault();
      this.close();
      const swallow = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
      window.addEventListener("click", swallow, { capture: true, once: true });
      window.addEventListener("pointerup", swallow, { capture: true, once: true });
    }, true);
    this.addEventListener("click", (e) => {
      const act = e.target.closest("[data-act]")?.dataset.act;
      if (act === "close") this.close();
      if (act === "map") { this.close(); this.dispatchEvent(new CustomEvent("sz-map-focus", { bubbles: true, detail: this.chapter })); }
    });
  }

  setChapter(ci) {
    if (ci === this.chapter) return;
    this.chapter = ci;
    this.close();
    const c = CHAPTERS[ci];
    if (!c) return;
    this.style.setProperty("--tab", c.tab);
    this.querySelector(".ts-body").innerHTML = `
      <header><span class="ts-num">${c.num}</span><h3>${c.place}<small>景点导览</small></h3></header>
      <div class="ts-scroll">
        <p class="ts-intro">${c.intro}</p>
        <h4>看点</h4>
        <ol class="ts-hl">${c.highlights.map(([k, v]) => `<li><b>${k}</b><span>${v}</span></li>`).join("")}</ol>
        <h4>游览贴士</h4>
        <dl>${c.tips.rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("")}</dl>
      <ul class="ts-tags">${c.tips.tags.map((t) => `<li>${t}</li>`).join("")}</ul>
      <p class="ts-note">${c.tips.verify ? "示例数据 · " : ""}${DISCLAIMER}</p>
      </div>
      <div class="ts-actions"><button data-act="map">在游览图中查看</button><button data-act="close">收 起</button></div>`;
  }

  // x：小签在屏幕上的横坐标；left/w：纸条所在书页的范围
  place({ x, left, w }) {
    const sw = Math.min(w - 32, 460);
    const sl = Math.max(left + 16, Math.min(x - sw / 2, left + w - sw - 16));
    Object.assign(this.slip.style, { left: `${sl}px`, width: `${sw}px` });
    this.tab.style.left = `${Math.max(12, Math.min(sw - 120, x - sl - 60))}px`;
  }

  toggle(visible) {
    const hide = !visible && !this.open;
    if (hide !== this.classList.contains("hidden")) this.classList.toggle("hidden", hide);
  }
  setOpen(v) {
    this.open = v;
    this.slip.style.transform = "";
    this.classList.toggle("open", v);
    this.tab.setAttribute("aria-label", v ? "收起景点导览" : "拉出景点导览");
  }
  close() { if (this.open) this.setOpen(false); }

  bindDrag() {
    let drag = null;
    this.tab.addEventListener("pointerdown", (e) => {
      drag = { y0: e.clientY, h: this.slip.offsetHeight, moved: 0, start: this.open ? 1 : 0, t: performance.now() };
      this.tab.setPointerCapture(e.pointerId);
      this.slip.classList.add("dragging");
    });
    this.tab.addEventListener("pointermove", (e) => {
      if (!drag) return;
      const dy = e.clientY - drag.y0;
      drag.moved = Math.max(drag.moved, Math.abs(dy));
      const p = Math.max(0, Math.min(1, drag.start - dy / drag.h));
      drag.p = p;
      this.slip.style.transform = `translateY(${(1 - p) * 100}%)`;
    });
    const end = () => {
      if (!drag) return;
      this.slip.classList.remove("dragging");
      const click = drag.moved < 6;
      this.setOpen(click ? !this.open : (drag.p ?? drag.start) > 0.3);
      drag = null;
    };
    this.tab.addEventListener("pointerup", end);
    this.tab.addEventListener("pointercancel", end);
  }
}
customElements.define("sz-tips", SzTips);


};
__defs["src/ui/cardpost.js"] = function (__exports) {

// <sz-card>：纸卡明信片。open({ title, text, sub, img, photo, credit })
// 正面：实景照片（有则用）或插画；背面：介绍、出处与邮戳。点击翻面。
const { FONTS } = __req("src/fonts.js");
const { assetURL } = __req("src/asset.js");

class SzCard extends HTMLElement {
  connectedCallback() {
    this.className = "sheet card-sheet";
    this.hidden = true;
    this.innerHTML = `
      <div class="sheet-backdrop" data-close></div>
      <div class="sheet-body">
        <div class="pc-flip" role="button" tabindex="0" aria-label="点击翻面">
          <figure class="pc-face pc-front"><div class="pc-photo"><img alt=""/></div><figcaption><b></b><small></small></figcaption></figure>
          <div class="pc-face pc-back">
            <div class="pc-back-text"><h3></h3><p class="pc-sub"></p><p class="pc-text"></p><p class="pc-credit"></p></div>
            <div class="pc-back-side"><div class="pc-stampbox">姑苏</div><div class="pc-postmark"><span></span></div><i></i><i></i><i></i></div>
          </div>
        </div>
        <p class="pc-hint">点击明信片翻面</p>
        <button class="sheet-close" data-close aria-label="关闭">合 上</button>
      </div>`;
    this.flip = this.querySelector(".pc-flip");
    this.flip.addEventListener("click", () => this.flip.classList.toggle("flipped"));
    this.flip.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); this.flip.classList.toggle("flipped"); } });
    this.addEventListener("click", (e) => { if (e.target.closest("[data-close]")) this.close(); });
  }
  open(info) {
    if (!info) return;
    const $ = (s) => this.querySelector(s);
    $(".pc-photo img").src = assetURL(info.photo || info.img);
    $(".pc-photo").classList.toggle("illus", !info.photo);
    $(".pc-front b").textContent = info.title;
    $(".pc-front small").textContent = info.sub || "姑苏 · 立体游记";
    $(".pc-back h3").textContent = info.title;
    $(".pc-sub").textContent = info.sub || "";
    $(".pc-text").textContent = info.text;
    $(".pc-credit").innerHTML = info.credit ? `照片：${info.credit.author} · <a href="${info.credit.url}" target="_blank" rel="noopener">${info.credit.license}</a>` : "";
    const d = new Date();
    $(".pc-postmark span").textContent = `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, "0")}.${String(d.getDate()).padStart(2, "0")}`;
    this.flip.classList.remove("flipped");
    this.hidden = false;
    this.classList.remove("closing");
    void this.offsetWidth;
    this.classList.add("opening");
    void FONTS;
  }
  close() {
    if (this.hidden) return;
    this.classList.remove("opening");
    this.classList.add("closing");
    setTimeout(() => { this.hidden = true; this.classList.remove("closing"); }, 380);
  }
}
customElements.define("sz-card", SzCard);


};
__defs["src/ui/homemap.js"] = function (__exports) {

// 首页叠层：
//   1. 实时游览图（MapLibre）叠在首页左页的地图窗口上，可拖动、点地标前往章节；
//      地图停稳后截图交给书页合成（setHomeMap），翻页时纸上显示的就是这张截图，与实时地图无缝衔接。
//   2. 集章格热区：点击首页右页的集章格，前往对应章节。
const { CHAPTERS } = __req("src/content.js");
const { mapStyle } = __req("src/ui/mapstyle.js");
const { loadMapLib, routeGeoJSON, BOUNDS, SERIF } = __req("src/ui/map.js");

function createHomeOverlay({ getRects, onJump, onSnapshot }) {
  const box = document.createElement("div");
  box.className = "home-map off";
  box.setAttribute("aria-label", "游览图");
  document.body.appendChild(box);
  const slotsEl = document.createElement("div");
  slotsEl.className = "home-slots off";
  document.body.appendChild(slotsEl);
  slotsEl.innerHTML = CHAPTERS.map((c, i) => `<button data-i="${i}" aria-label="前往${c.place}"></button>`).join("");
  slotsEl.addEventListener("click", (e) => { const b = e.target.closest("[data-i]"); if (b) onJump(+b.dataset.i); });

  let map = null, rects = null, snapTimer = 0, visible = false, lastSize = "";
  let bounds = null;

  async function ensureMap() {
    if (map) return map;
    const gl = await loadMapLib();
    const b = (bounds = new gl.LngLatBounds());
    CHAPTERS.forEach((c) => b.extend([c.map.lng, c.map.lat]));
    map = new gl.Map({
      container: box, style: mapStyle, bounds: b, fitBoundsOptions: { padding: 46 }, maxBounds: BOUNDS,
      minZoom: 10, maxZoom: 16, dragRotate: false, pitchWithRotate: false, touchPitch: false,
      localIdeographFontFamily: SERIF, attributionControl: { compact: true },
      canvasContextAttributes: { preserveDrawingBuffer: true }, // 允许截图
    });
    map.touchZoomRotate.disableRotation();
    map.on("load", () => {
      map.addSource("route", { type: "geojson", data: routeGeoJSON() });
      map.addLayer({ id: "route-glow", type: "line", source: "route", layout: { "line-cap": "round" }, paint: { "line-color": "#efe5cc", "line-width": 6, "line-opacity": 0.8 } });
      map.addLayer({ id: "route", type: "line", source: "route", layout: { "line-cap": "round" }, paint: { "line-color": "#b8423a", "line-width": 2.5, "line-dasharray": [1.6, 1.4] } });
    });
    CHAPTERS.forEach((c, i) => {
      const el = document.createElement("button");
      el.className = "home-pin";
      el.innerHTML = `<span>${c.num}</span><em>${c.map.label}</em>`;
      el.addEventListener("click", () => onJump(i));
      new gl.Marker({ element: el, anchor: "bottom" }).setLngLat([c.map.lng, c.map.lat]).addTo(map);
    });
    // 地图停稳后截图（拖动结束、瓦片加载完都会触发 idle）
    map.on("idle", () => { clearTimeout(snapTimer); snapTimer = setTimeout(snapshot, 120); });
    return map;
  }

  function snapshot() {
    if (!map) return;
    const cv = map.getCanvas(), img = new Image();
    img.onload = () => {
      const w = box.clientWidth, h = box.clientHeight;
      const pins = CHAPTERS.map((c) => { const p = map.project([c.map.lng, c.map.lat]); return { x: p.x / w, y: p.y / h, num: c.num }; });
      onSnapshot({ img, pins });
    };
    img.src = cv.toDataURL("image/jpeg", 0.9);
  }

  function place() {
    rects = getRects();
    if (!rects) return;
    const m = rects.map;
    Object.assign(box.style, { left: `${m.x}px`, top: `${m.y}px`, width: `${m.w}px`, height: `${m.h}px` });
    // 窗口尺寸变了才重新取景（保留用户拖动后的视野）
    const size = `${Math.round(m.w)}x${Math.round(m.h)}`;
    if (map && size !== lastSize) {
      lastSize = size;
      map.resize();
      // 地标标签在右侧，右边距留得更大；左侧留出印章宽度
      map.fitBounds(bounds, { padding: { top: 44, bottom: 40, left: Math.min(64, m.w * 0.16), right: Math.min(110, m.w * 0.3) }, animate: false });
    }
    [...slotsEl.children].forEach((b, i) => {
      const s = rects.slots[i];
      Object.assign(b.style, { left: `${s.x - s.d / 2}px`, top: `${s.y - s.d / 2}px`, width: `${s.d}px`, height: `${s.d}px` });
    });
  }

  return {
    // 首页静止时显示实时地图与热区；翻页、拖动时隐藏（纸上的截图接替）
    setVisible(v) {
      if (v === visible) return;
      visible = v;
      box.classList.toggle("off", !v);
      slotsEl.classList.toggle("off", !v);
      if (v) ensureMap().then(() => place());
    },
    refresh() { place(); },
    preload() { ensureMap().then(() => place()); },
  };
}

__exports.createHomeOverlay = createHomeOverlay;
};
__defs["src/mechs.js"] = function (__exports) {

// 立体书交互机关（每个跨页的“主机关”）：
//   parallax 隧道书视差 · slider 拖动卡片沿路径移动 · night 黄昏→入夜拉条 · tap 点寺听钟 · stage 拉开帷幕（Spine 骨骼，由 JS 驱动）
//   flaps 翻翻页 · wheel 转盘（平铺在书页上，静止时用 HTML 叠层交互，翻页时由书页贴图印出当前状态）
const { CHAPTERS, CULTURE, CARD_INFO } = __req("src/content.js");
const { assetURL } = __req("src/asset.js");

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const CULT = Object.fromEntries(CULTURE.flatMap((c) => c.items.map((it) => [it.id, { ...it, place: c.place }])));

// 折线：按弧长参数化
function polyline(pts) {
  const seg = [], total = pts.slice(1).reduce((t, p, i) => { const l = Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]); seg.push(l); return t + l; }, 0);
  return {
    at(t) {
      let d = clamp(t, 0, 1) * total;
      for (let i = 0; i < seg.length; i++) {
        if (d <= seg[i] || i === seg.length - 1) { const k = seg[i] ? d / seg[i] : 0; return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * k, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * k]; }
        d -= seg[i];
      }
      return pts.at(-1);
    },
    nearest(x, y) {
      let best = { t: 0, d: Infinity }, acc = 0;
      for (let i = 0; i < seg.length; i++) {
        const [ax, ay] = pts[i], [bx, by] = pts[i + 1], dx = bx - ax, dy = by - ay;
        const k = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1), 0, 1);
        const d = Math.hypot(ax + dx * k - x, ay + dy * k - y);
        if (d < best.d) best = { t: (acc + seg[i] * k) / total, d };
        acc += seg[i];
      }
      return best;
    },
  };
}

// 钟声：几组衰减的非谐泛音合成（无需音频文件）
let audio;
function bell() {
  try {
    audio ??= new (window.AudioContext || window.webkitAudioContext)();
    const t0 = audio.currentTime, out = audio.createGain();
    out.gain.value = 0.22; out.connect(audio.destination);
    for (const [f, a, d] of [[110, 1, 6], [220.6, 0.6, 4.5], [302, 0.4, 3.2], [418, 0.25, 2.4], [563, 0.15, 1.6]]) {
      const o = audio.createOscillator(), g = audio.createGain();
      o.frequency.value = f; o.type = "sine";
      g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(a, t0 + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t0 + d);
      o.connect(g); g.connect(out); o.start(t0); o.stop(t0 + d);
    }
  } catch { /* 无音频环境忽略 */ }
}

function createMechs({ meta, env, onRecompose, openCard }) {
  // env：{ orient(), view, tfs, placed, shown(), idle(), skeleton() }
  const state = meta.mechs.map(() => ({}));
  meta.mechs.forEach((list, i) => list.forEach((m) => {
    if (m.type === "slider") state[i][m.card] = { t: null };
    if (m.type === "night") state[i].night = { v: 0 };
    if (m.type === "stage") state[i].stage = { v: 0 };
    if (m.type === "tap") state[i].bell = { t: Infinity };
  }));
  meta.flaps.forEach((list, i) => list.forEach((f) => (state[i][f.id] = { open: false })));
  meta.wheels.forEach((w, i) => { if (w) state[i].wheel = { angle: 0, index: 0 }; });
  const parallax = { x: 0, y: 0, tx: 0, ty: 0 };
  const O = () => (env.orient() === "landscape" ? "land" : "port");

  // ---------- HTML 叠层 ----------
  const root = document.createElement("div");
  root.className = "mechs";
  document.body.appendChild(root);
  const items = meta.items;

  function toScreen(i, [u, v]) { return env.tfs[i].toScreen(u, v); }
  function flapRect(i, f) {
    const { at, w } = f[O()], tf = env.tfs[i], [cx, cy] = toScreen(i, at), fw = w * tf.dw, fh = fw / f.aspect;
    return { x: cx - fw / 2, y: cy - fh / 2, w: fw, h: fh };
  }
  function wheelRect(i) {
    const wl = meta.wheels[i], { at, w } = wl[O()], tf = env.tfs[i], [cx, cy] = toScreen(i, at), d = w * tf.dw;
    return { x: cx - d / 2, y: cy - d / 2, w: d, h: d, cx, cy, r: d / 2 };
  }
  const itemInfo = (id) => CULT[id] ? { title: CULT[id].name, text: CULT[id].text, sub: `${CULT[id].place} · ${CULT[id].when}`, img: items[id] } : null;

  let built = -1;
  function build(i) {
    built = i;
    root.innerHTML = "";
    if (i < 0) return;
    // 翻翻页
    for (const f of meta.flaps[i]) {
      const el = document.createElement("button");
      el.className = "flap" + (state[i][f.id].open ? " open" : "");
      el.dataset.id = f.id;
      el.setAttribute("aria-label", state[i][f.id].open ? "合上" : "掀开");
      el.innerHTML = `<span class="flap-lid"><img src="${assetURL(items[f.lid])}" alt=""/><i class="flap-back"></i></span>`;
      el.addEventListener("click", () => toggleFlap(i, f));
      root.appendChild(el);
      if (CULT[f.id]) {
        const dot = document.createElement("button");
        dot.className = "card-dot flap-dot"; dot.dataset.flap = f.id;
        dot.setAttribute("aria-label", `查看${CULT[f.id].name}明信片`);
        dot.addEventListener("click", () => openCard(itemInfo(f.id)));
        root.appendChild(dot);
      }
    }
    // 转盘
    const wl = meta.wheels[i];
    if (wl) {
      const el = document.createElement("div");
      el.className = "wheel";
      el.innerHTML = `<img class="wheel-disk" src="${assetURL(items[`${wl.id}_disk`])}" alt="" draggable="false"/><img class="wheel-cover" src="${assetURL(items[`${wl.id}_cover`])}" alt="" draggable="false"/><button class="wheel-window" aria-label="查看当前手艺的明信片"></button>`;
      root.appendChild(el);
      bindWheel(i, el);
    }
    // 拉条：入夜 / 帷幕
    for (const m of meta.mechs[i]) {
      if (m.type === "night" || m.type === "stage") {
        const el = document.createElement("div");
        el.className = `pull-slider ${m.type}`;
        el.innerHTML = `<span class="ps-track"></span><button class="ps-tab" aria-label="${m.label}"><b>拉</b></button><em>${m.label}</em>`;
        root.appendChild(el);
        bindSlider(i, m, el);
      }
      if (m.type === "slider" || m.type === "tap") {
        const el = document.createElement("span");
        el.className = "mech-hint"; el.dataset.card = m.card;
        el.textContent = m.type === "tap" ? "点一点，听钟声" : m.label;
        root.appendChild(el);
      }
    }
    place();
  }

  function place() {
    const i = built;
    if (i < 0 || !env.tfs[i]) return;
    for (const f of meta.flaps[i]) {
      const r = flapRect(i, f), el = root.querySelector(`.flap[data-id="${f.id}"]`);
      Object.assign(el.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` });
      const dot = root.querySelector(`[data-flap="${f.id}"]`);
      if (dot) Object.assign(dot.style, { left: `${r.x + r.w * 0.85}px`, top: `${r.y + r.h * 0.15}px` });
    }
    const wl = meta.wheels[i], wel = root.querySelector(".wheel");
    if (wl && wel) { const r = wheelRect(i); Object.assign(wel.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` }); wel.querySelector(".wheel-disk").style.transform = `rotate(${state[i].wheel.angle}deg)`; }
    for (const m of meta.mechs[i]) {
      if (m.type === "night") {
        // 放在第一页（横屏左页 / 竖屏上页）下方空白处，避开简介、盖章与导览拉签
        const L = env.orient() === "landscape";
        const sw = L ? env.view.W * 0.18 : env.view.W * 0.36, cx = L ? env.view.W * 0.34 : env.view.W * 0.36;
        const top = L ? env.view.H - 52 : env.view.H * 0.2;
        const el = root.querySelector(".pull-slider.night");
        Object.assign(el.style, { left: `${cx - sw / 2}px`, top: `${top}px`, width: `${sw}px` });
        setSliderUI(el, state[i].night.v);
      }
      if (m.type === "stage") {
        const r = env.placed["y_stage"]?.rect, el = root.querySelector(".pull-slider.stage");
        if (r) Object.assign(el.style, { left: `${r.x0 + (r.x1 - r.x0) * 0.2}px`, top: `${r.y1 + 34}px`, width: `${(r.x1 - r.x0) * 0.6}px` });
        setSliderUI(el, state[i].stage.v);
      }
      if (m.type === "slider" || m.type === "tap") {
        const r = cardRect(m.card), el = root.querySelector(`.mech-hint[data-card="${m.card}"]`);
        if (m.spot) { const p = spotXY(m); if (p && el) Object.assign(el.style, { left: `${p[0]}px`, top: `${p[1] + p[2] * 0.6}px` }); }
        else if (r && el) Object.assign(el.style, { left: `${(r.x0 + r.x1) / 2}px`, top: `${r.y1 + 6}px` });
      }
    }
  }
  const setSliderUI = (el, v) => el.style.setProperty("--v", v.toFixed(3));

  // ---------- 翻翻页 ----------
  function toggleFlap(i, f) {
    const st = state[i][f.id];
    st.open = !st.open;
    const el = root.querySelector(`.flap[data-id="${f.id}"]`);
    el.classList.toggle("open", st.open);
    el.setAttribute("aria-label", st.open ? "合上" : "掀开");
    onRecompose(i);
  }

  // ---------- 转盘 ----------
  function bindWheel(i, el) {
    const n = CULTURE.find((c) => c.key === meta.keys[i]).items.length, step = 360 / n;
    const disk = el.querySelector(".wheel-disk");
    let drag = null;
    const angleOf = (e) => { const r = el.getBoundingClientRect(); return (Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2)) * 180) / Math.PI; };
    el.addEventListener("pointerdown", (e) => {
      if (e.target.closest(".wheel-window")) return;
      drag = { a0: angleOf(e), start: state[i].wheel.angle, moved: 0 };
      el.setPointerCapture(e.pointerId); el.classList.add("dragging");
    });
    el.addEventListener("pointermove", (e) => {
      if (!drag) return;
      let d = angleOf(e) - drag.a0; if (d > 180) d -= 360; if (d < -180) d += 360;
      drag.moved = Math.max(drag.moved, Math.abs(d));
      state[i].wheel.angle = drag.start + d;
      disk.style.transform = `rotate(${state[i].wheel.angle}deg)`;
    });
    const end = () => {
      if (!drag) return;
      el.classList.remove("dragging");
      // 吸附到扇区：第 k 项中心在 (k+0.5)·step，转到正上方需要 angle = -(k+0.5)·step
      const w = state[i].wheel, a = drag.moved < 3 ? w.angle - step : w.angle;
      const k = Math.round(-a / step - 0.5);
      w.angle = -(k + 0.5) * step;
      w.index = ((k % n) + n) % n;
      disk.style.transform = `rotate(${w.angle}deg)`;
      drag = null;
      onRecompose(i);
    };
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
    el.querySelector(".wheel-window").addEventListener("click", () => {
      const it = CULTURE.find((c) => c.key === meta.keys[i]).items[state[i].wheel.index];
      openCard(itemInfo(it.id));
    });
    state[i].wheel.angle ||= -0.5 * step;
    disk.style.transform = `rotate(${state[i].wheel.angle}deg)`;
  }

  // ---------- 拉条（入夜 / 帷幕）：拖动或点击 ----------
  function bindSlider(i, m, el) {
    const key = m.type === "night" ? "night" : "stage";
    let drag = null;
    const tab = el.querySelector(".ps-tab");
    tab.addEventListener("pointerdown", (e) => { drag = { x0: e.clientX, v0: state[i][key].v, moved: 0, w: el.clientWidth }; tab.setPointerCapture(e.pointerId); el.classList.add("dragging"); });
    tab.addEventListener("pointermove", (e) => {
      if (!drag) return;
      drag.moved = Math.max(drag.moved, Math.abs(e.clientX - drag.x0));
      state[i][key].v = clamp(drag.v0 + (e.clientX - drag.x0) / drag.w, 0, 1);
      setSliderUI(el, state[i][key].v);
    });
    const end = () => {
      if (!drag) return;
      el.classList.remove("dragging");
      if (drag.moved < 4) state[i][key].v = state[i][key].v > 0.5 ? 0 : 1; // 点击：拉到底 / 推回去
      state[i][key].target = state[i][key].v;
      setSliderUI(el, state[i][key].v);
      drag = null;
    };
    tab.addEventListener("pointerup", end);
    tab.addEventListener("pointercancel", end);
  }

  // ---------- 在画布上拖动卡片（船、月亮）与点击（寺钟） ----------
  let cardDrag = null;
  function cardRect(id) {
    const p = env.placed[id];
    if (!p) return null;
    const off = sliderOffset(env.shown(), id);
    return off ? { x0: p.rect.x0 + off.dx, x1: p.rect.x1 + off.dx, y0: p.rect.y0 + off.dy, y1: p.rect.y1 + off.dy } : p.rect;
  }
  function sliderPath(i, m) { return polyline(m[O()].map((uv) => toScreen(i, uv))); }
  function sliderOffset(i, id) {
    const m = meta.mechs[i]?.find((x) => x.type === "slider" && x.card === id), st = m && state[i][id];
    if (!m || st.t === null) return null;
    const p = env.placed[id], [x, y] = sliderPath(i, m).at(st.t);
    return { dx: x - p.x, dy: y - p.y };
  }
  const spotXY = (m) => { const r = cardRect(m.card); return r && [r.x0 + (r.x1 - r.x0) * m.spot.x, r.y0 + (r.y1 - r.y0) * m.spot.y, (r.x1 - r.x0) * 0.09]; };
  const nearSpot = (m, x, y) => { const p = spotXY(m); return p && Math.hypot(x - p[0], y - p[1]) < p[2]; };
  const inside = (r, x, y, pad = 6) => r && x > r.x0 - pad && x < r.x1 + pad && y > r.y0 - pad && y < r.y1 + pad;

  function pointerDown(e) {
    const i = env.shown();
    if (!env.idle() || i < 0) return false;
    const x = e.clientX, y = e.clientY;
    for (const m of meta.mechs[i]) {
      if (m.type === "slider" && inside(cardRect(m.card), x, y)) {
        const path = sliderPath(i, m), st = state[i][m.card];
        if (st.t === null) st.t = path.nearest(env.placed[m.card].x, env.placed[m.card].y).t;
        cardDrag = { i, m, path, moved: 0, x0: x, y0: y };
        root.querySelector(`.mech-hint[data-card="${m.card}"]`)?.classList.add("used");
        return true;
      }
      if (m.type === "tap" && (m.spot ? nearSpot(m, x, y) : inside(cardRect(m.card), x, y))) {
        state[i].bell.t = 0;
        bell();
        root.querySelector(`.mech-hint[data-card="${m.card}"]`)?.classList.add("used");
        return true;
      }
    }
    return false;
  }
  function pointerMove(e) {
    const W = env.view.W, H = env.view.H;
    parallax.tx = clamp((e.clientX / W - 0.5) * 2, -1, 1);
    parallax.ty = clamp((e.clientY / H - 0.5) * 2, -1, 1);
    if (!cardDrag) return false;
    const n = cardDrag.path.nearest(e.clientX, e.clientY);
    state[cardDrag.i][cardDrag.m.card].t = n.t;
    cardDrag.moved = Math.max(cardDrag.moved, Math.hypot(e.clientX - cardDrag.x0, e.clientY - cardDrag.y0));
    return true;
  }
  function pointerUp() { if (!cardDrag) return false; cardDrag = null; return true; }

  // ---------- 每帧：动画缓动 + 写入骨骼 ----------
  function update(dt) {
    parallax.x += (parallax.tx - parallax.x) * Math.min(1, dt * 4);
    parallax.y += (parallax.ty - parallax.y) * Math.min(1, dt * 4);
    for (const st of state) {
      if (st.bell && st.bell.t < 10) st.bell.t += dt;
    }
  }

  function applyBones(sk, data) {
    const W = env.view.W, H = env.view.H;
    meta.mechs.forEach((list, i) => {
      for (const m of list) {
        if (m.type === "slider") {
          const off = sliderOffset(i, m.card);
          if (!off) continue;
          for (const n of [m.card, `${m.card}_sh`]) { const b = sk.findBone(n); if (b) { b.x += off.dx; b.y -= off.dy; } }
        } else if (m.type === "parallax" && i === env.shown()) {
          for (const [id, d] of Object.entries(m.depth)) {
            const b = sk.findBone(id), sh = sk.findBone(`${id}_sh`);
            const dx = -parallax.x * d * Math.min(W, H) * 0.018, dy = parallax.y * d * Math.min(W, H) * 0.008;
            if (b) { b.x += dx; b.y += dy; }
            if (sh) sh.x += dx;
          }
        } else if (m.type === "stage") {
          // 帷幕以戏台的实际台口为基准（台口约占戏台宽 26%–74%、高 43.5%–79%），拉开后藏到两侧墙后
          const st = env.placed[m.stage ?? "y_stage"];
          if (!st) continue;
          const { x0, x1, y0, y1 } = st.rect, sw = x1 - x0, shh = y1 - y0;
          const ox0 = x0 + 0.26 * sw, ox1 = x0 + 0.74 * sw, top = y0 + 0.435 * shh, bottom = y0 + 0.79 * shh;
          const tw = (ox1 - ox0) * 0.66, v = state[i].stage.v; // 帷幕素材两侧有透明边，加宽后在中间交叠
          for (const [id, dir] of [[m.curtains[0], -1], [m.curtains[1], 1]]) {
            const b = sk.findBone(id), c = meta[env.orient()].cards[id], p = env.placed[id];
            if (!b || !c || !p) continue;
            // 拉开时向台口两侧收拢成褶（宽度缩到约 28%），宽、高分别缩放
            const cw = tw * (1 - 0.72 * v);
            b.scaleX *= cw / c.w / p.s; b.scaleY *= (bottom - top) / c.h / p.s;
            const cx = dir < 0 ? ox0 + cw / 2 : ox1 - cw / 2;
            b.x = cx - W / 2; b.y = H - bottom;
          }
        } else if (m.type === "tap") {
          const t = state[i].bell.t;
          m.rings.forEach((id, k) => {
            const b = sk.findBone(id), sl = sk.findSlot(id);
            if (!b || !sl) return;
            const u = (t - k * 0.45) / 2.2;
            if (u < 0 || u > 1) { sl.color.a = 0; return; }
            b.scaleX = b.scaleY = 0.2 + 1.5 * u;
            sl.color.a = 0.95 * (1 - u) * Math.min(1, u * 8);
          });
        } else if (m.type === "night" && i === env.shown()) {
          const v = state[i].night.v;
          const tint = (sl) => { if (sl) { sl.color.r *= 1 - 0.5 * v; sl.color.g *= 1 - 0.45 * v; sl.color.b *= 1 - 0.18 * v; } };
          for (const n of ["pageFirst", "pageSecond"]) tint(sk.findSlot(n));
          for (const id of meta[env.orient()].spreadCards[i]) tint(sk.findSlot(id));
          for (const id of m.glow) {
            const sl = sk.findSlot(id);
            if (!sl) continue;
            if (sl.data.blendMode === 1) sl.color.a = Math.min(1, sl.color.a * (0.35 + 1.2 * v));
            else { sl.color.r = Math.min(1, sl.color.r * (1 + v * 0.3)); sl.color.g = Math.min(1, sl.color.g * (1 + v * 0.1)); }
          }
        }
      }
    });
    void data;
  }

  return {
    state,
    build, place, update, applyBones, pointerDown, pointerMove, pointerUp, cardRect,
    wheelRect, flapRect,
    // 给书页合成用：翻翻页开合、转盘角度与当前项
    composeState: (i) => state[i],
    hasCard: (id) => !!CARD_INFO[id],
    dragging: () => !!cardDrag,
    setVisible(v) { root.classList.toggle("off", !v); },
  };
}

const CARD_EXTRA = { CHAPTERS };

__exports.createMechs = createMechs;
__exports.CARD_EXTRA = CARD_EXTRA;
};
__req("src/main.js");
})();
