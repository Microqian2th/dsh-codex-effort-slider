/**
 * 生成独立试玩页 `preview/panel.html`。复用插件的设置、粒子与运动代码，
 * 以 DSH 实机中的尺寸和旋钮轮廓展示可交互的滑条。
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const BUNDLE = join(ROOT, "lib", "client.js");
const OUT = join(ROOT, "preview", "panel.html");
const PREVIEW_TRACK_HEIGHT = 42;

const source = readFileSync(BUNDLE, "utf8");

/**
 * 取 `var CSS = [ ... ].join("\n");` —— **真求值**，不做文本抽取。
 *
 * 为什么必须求值：有几条规则用了字符串拼接（`"...height:" + TRACK_HEIGHT + "px;..."`），
 * 纯文本抽取会在拼接处断掉，把 `.ces-track` 的 height 截成空值 —— 轨道就变成 0px 高、
 * 预览页上根本看不见（这个 bug 真实发生过：实测 `track rect=254x0`）。
 */
function extractCss(text, constantsSource) {
  const start = text.indexOf("var CSS = [");
  if (start < 0) throw new Error("产物里找不到 CSS 数组");
  const end = text.indexOf('].join("\\n");', start);
  if (end < 0) throw new Error("产物里 CSS 数组的结尾形状变了");
  const expression = text.slice(start + "var CSS = ".length, end + '].join("\\n")'.length);
  const css = Function(`"use strict";\n${constantsSource}\nreturn ${expression};`)();
  if (typeof css !== "string" || css.length === 0) throw new Error("CSS 数组求值结果异常");
  if (css.includes('" +') || css.includes('+ "')) throw new Error("CSS 里残留拼接片段（求值没走对）");
  return css;
}

/** 在无 DOM 的模块实例里取原函数，字符串、注释和正则由 JS 引擎解析。 */
function extractFunctions(names) {
  const entry = "return module.exports;";
  if (!source.includes(entry)) throw new Error("找不到插件导出");
  const exposed = source.replace(entry, "return { PARTICLES," + names.join(",") + " };");
  let fns;
  const loader = { load(registration) { fns = registration.factory(() => ({})); } };
  runInNewContext(exposed, { window: { __ModuleLoader__: loader } });
  return { fns: names.map(name => fns[name].toString()).join("\n\n"), particles: fns.PARTICLES };
}

/**
 * 抽一组 `var NAME = <表达式>;` 并**在同一个作用域里按顺序求值**（因为常量之间会互相引用，
 * 例如 `KNOB_SIZE = TRACK_HEIGHT`）。求值的是产物里我自己的常量声明，不涉及外部输入。
 */
function extractConstants(text, names) {
  const declarations = names.map((name) => {
    const match = new RegExp(`var ${name} = ([^;]+);`).exec(text);
    if (!match) throw new Error(`产物里找不到常量 ${name}`);
    const value = name === "TRACK_HEIGHT" ? PREVIEW_TRACK_HEIGHT : match[1];
    return `var ${name} = ${value};`;
  });
  const source = declarations.join("\n");
  const body = `${source}\nreturn { ${names.join(", ")} };`;
  return { values: Function(`"use strict";\n${body}`)(), source };
}

const { fns, particles } = extractFunctions([
  "clamp01",
  "pctFromIndex",
  "indexFromPct",
  "mixColor",
  "rgbOf",
  "paletteFor",
  "fillChannelsFor",
  "levelColorsFor",
  "setEffortText",
  "clearEffortPreview",
  "seatRingShadow",
  "cssVariable",
  "paintPosition",
  "cacheStarAnimations",
  "setStarRate",
  "starSlot",
  "paintStar",
  "nextStarPass",
  "playStarEffect",
  "effectElement",
  "syncParticleEffects",
  "burstOnEntry",
  "fillColorFor",
  "fillBackgroundFor",
  "energyFor",
  "speedFor",
  "particleCountFor",
  "starCountFor",
  "starLayerOpacityFor",
  "starBrightnessFor",
  "starDurationFor",
  "starDelayFor",
  "starHash01",
  "knobOffsetOf",
  "isOffLevel",
  "studioColor",
  "mountPersistent",
  "valueColorFor",
  // 连续运动引擎：预览页用**同一份**函数跑，观感才与真插件逐帧一致
  "clampAbs",
  "indexOfLevel",
  "orderManualLevels",
  "manualLevels",
  "isAutoLevel",
  "carriedLevelIndex",
  "setSeatLevels",
  "snapOnRelease",
  "motionStep",
  "motionSettled",
  "decayPointerSpeed",
  "releaseIndexFor",
  // 设置模块：预览页按模式取参数/校验设置
  "readSettings",
  "normalizeSettings",
  "schemaDefaults",
  // readSettings 的依赖链（缺一个就 ReferenceError → 页面里 motionMode() 抛错 → 拖不动）
  "cacheGet",
  "cacheSet",
  "settingsKey",
  "settingsEventName",
  "writeSettings",
  "renderKind",
  "buildSettingsPanel",
  "disposeSettingsPanel",
  "syncSettingsPanel",
  "closeSettingsPanel",
  "dumpTrace",
  "layoutDiagnostics",
  "wheelStep",
  "systemReducedMotion",
  "motionMode",
  "motionParamsForMode",
  // 快速动画（Codex 手感）的"一档一格"判定：预览页也要按同一规则走
  "detentTargetIndex",
]);
const constantNames = [
  "PLUGIN_VERSION",
  "PACKAGE_ID",
  "STYLE_MARKER",
  "ROW_PADDING_BLOCK",
  "PARTICLE_UPDATE_MS",
  "TRACK_HEIGHT",
  "KNOB_SIZE",
  "KNOB_RADIUS",
  // PR #1：CSS 数组里用到（左端 = 旋钮半径的真半圆 + 右端直角），必须排在 KNOB_RADIUS 之后。
  "FILL_RADIUS",
  // 连续运动引擎的参数（预览页的拖动逻辑要用同一套，否则观感与真插件不一致）
  // 设置 schema 与版本号（normalizeSettings / readSettings 依赖）
  "EFFORT_STRENGTH",
  "SETTINGS_SCHEMA",
  "SETTINGS_VERSION",
  // readSettings 用到的常量/可变缓存（缺了同样会 ReferenceError）
  "SETTINGS_KEY",
  "SETTINGS_EVENT",
  "settingsCache",
  "settingsUiState",
  "traceBuf",
  "MOTION",
  "MOTION_REDUCED",
  // 快速动画（Codex 手感）：不跟手 + 一档一格，需与插件同一套参数
  "MOTION_FAST",
  "MOTION_SMOOTH",
  "DETENT_THIRD",
  "RELEASE_PROJECT_S",
  "POINTER_SPEED_EMA",
  "POINTER_STALE_S",
  "POINTER_SPEED_TAU",
  "MAX_FRAME_DT",
  "BASE_SPEEDUP",
  "STARFIELD_DURATION_MEAN",
  "STARFIELD_DURATION_FIXED",
  "STARFIELD_DURATION_SPREAD",
  "STARFIELD_MIN",
  "GOLDEN_RATIO",
  "MAX_SPEED_FACTOR",
  "MIN_HEIGHT_SLOTS",
  "ENERGY_START",
  "ENERGY_END",
  "COLOR_BLUE",
  "COLOR_VIOLET",
  "COLOR_DEEP",
];
const { values: constants, source: constantsSource } = extractConstants(source, constantNames);
const css = extractCss(source, constantsSource);
if (constants.KNOB_SIZE !== constants.TRACK_HEIGHT) {
  throw new Error("产物里旋钮直径 ≠ 轨道高度（用户要求「与滑条同宽」）");
}
if (!css.includes(".ces-energy") || !css.includes(".ces-star__dot")) {
  throw new Error("抽出来的 CSS 里没有能量层/星空规则（产物结构变了）");
}

/* ── 生成期守卫：抽出来的函数引用到的每个大写常量，预览页里都必须声明过 ──
   漏一个就是 `ReferenceError`，而它会让**整个页面脚本**挂掉（滑条都不出现）。
   这个 bug 真的发生过一次（COLOR_BLUE 没发出去），所以在这里钉死。 */
{
  const declared = new Set([
    ...constantNames,
    "PARTICLES", "CSS",
  ]);
  const BUILTINS = new Set([
    "Math", "JSON", "Object", "String", "Array", "Number", "Boolean", "Date", "RegExp",
    "Error", "Infinity", "NaN", "Function", "Set", "Map", "WeakMap", "URLSearchParams", "DOMMatrixReadOnly",
  ]);
  const referenced = new Set();
  for (const match of fns.matchAll(/(?<!["'])\b([A-Z][A-Z0-9_]{2,})\b(?!["'])/g)) referenced.add(match[1]);
  const missing = [...referenced].filter((name) => !declared.has(name) && !BUILTINS.has(name));
  if (missing.length > 0) {
    throw new Error(`预览页缺常量声明：${missing.join("、")} —— 会 ReferenceError 让整页脚本挂掉`);
  }
}

// 直接执行抽取出的代码，避免漏掉函数依赖时生成成功、打开却白屏。
{
  const preview = { ...constants, PARTICLES: particles };
  runInNewContext(fns, preview);
  const el = () => ({ style: {}, setAttribute() {} });
  const parts = {
    root: el(), visuals: el(), knobMotion: el(), stars: el(), fill: el(),
    farStars: [{ el: el() }], particles: [preview.starSlot(el(), el(), 0)],
  };
  const levels = preview.manualLevels([{ id: "on", name: "On" }, { id: "off", name: "Off" }], "test", "on", "on", true);
  preview.paintPosition(parts, 1, levels.length, null);
  if (levels[0].id !== "off" || !parts.knobMotion.style.transform) throw new Error("预览页排序或首次绘制失败");
}

// Package the artwork, styles and interactions inline for GitHub HTML Preview and offline use.
const studio = (file) => join(ROOT, "preview", "studio", file);
const inline = (file, type = 'webp') => "data:image/" + type + ";base64," + readFileSync(file).toString("base64");
const styleCards = constants.SETTINGS_SCHEMA.find(item => item.key === "particleStyle").options.map(({value,label}) =>
  '<button type="button" data-style="' + value + '" aria-pressed="false"><img alt="" src="' + inline(studio(value+".webp")) +
  '"><svg class="ico" aria-hidden="true"><use href="#i-check"/></svg><b>' + label + '</b></button>').join("");
const layout = readFileSync(studio("layout.html"), "utf8")
  .replace("@version@", constants.PLUGIN_VERSION)
  .replace("@icon@", inline(join(ROOT,"icon.png"), "png"))
  .replace("@styles@", styleCards);
const studioCSS = readFileSync(studio("studio.css"), "utf8").replace("@sky@", inline(studio("studio-sky.webp")));
const controls = readFileSync(studio("controls.js"), "utf8");
// Our standalone track is drawn at the 44 px design height, without DSH's 1.5x downscale.
// Keep the canvas and pointer distance in CSS pixels, including on dense displays.
const demoFunctions = fns.replace("const unitScale=1.5,", "const unitScale=1,");
if(demoFunctions === fns) throw new Error("请检查 Persistent 的画布比例");
const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>DSH 推理等级滑条 · 在线试玩</title>
<style data-plugin-css="${constants.STYLE_MARKER}" data-ces-version="${constants.PLUGIN_VERSION}">${css}</style>
<style>${studioCSS}</style>
</head>
<body data-ds-dark-theme>
${layout}
<script>
/* ── 以下函数体从 lib/client.js 抽取（数学与真插件逐字一致）── */
${demoFunctions}

/* ⚠️ 这里**由 constantNames 自动生成**，不再手写清单 ——
   早先手写过，结果新增常量忘了加，预览页一按下就 ReferenceError 整页挂掉。
   手写清单与 constantNames 必须同步，这种"两处维护"迟早漏一侧。 */
${constantNames.map((n) => `var ${n} = ${JSON.stringify(constants[n])};`).join("\n")}
/* 星尘参数表：抽出来的 starDelayFor 会读 PARTICLES，这里必须真的建出来
   （少了它预览页会 ReferenceError 整个脚本挂掉 —— 生成期有守卫盯着这件事）。 */
var CSS = document.querySelector("style[data-plugin-css]").textContent;
var PARTICLES = ${JSON.stringify(particles)};
// Isolate the demo from installed settings, including when opened via file://.
SETTINGS_KEY += ".playground-208";
SETTINGS_EVENT += ":playground-208";
var firstVisit = true;
try { firstVisit = localStorage.getItem(SETTINGS_KEY) === null; } catch {}
if(firstVisit)writeSettings({persistent:true, showOff:true, effectDepth:true, playMotion:!systemReducedMotion()});
var CATALOGS = {
  "4": [{id:"off",name:"Off"},{id:"low",name:"Low"},{id:"high",name:"High"},{id:"max",name:"Max"}],
  "2": [{id:"high",name:"High"},{id:"max",name:"Max"}],
  "6": [{id:"off",name:"Off"},{id:"minimal",name:"Minimal"},{id:"low",name:"Low"},{id:"medium",name:"Medium"},{id:"xhigh",name:"XHigh"},{id:"max",name:"Max"}]
};
var current = "4", autoDemo = false, autoPosition = 0, beforeAutoDrag = 0;
var LEVELS = {};
function previewLevels(key, selectedId) {
  return manualLevels(CATALOGS[key], "deepseek-account", "high", selectedId, readSettings().showOff);
}
function refreshLevels(selectedId) {
  Object.keys(CATALOGS).forEach(function (key) {
    var list = previewLevels(key, key === current ? selectedId : null);
    LEVELS[key] = list;
    if (key === current) setSeatLevels(document.getElementById("seatEffort"), list.map(function (level) { return level.name; }).join("\\n"));
    document.querySelector('#levels option[value="' + key + '"]').textContent = list.length + " 档（" + list.map(function (level) { return level.name; }).join("/") + "）";
  });
}
refreshLevels(null);
var index = indexOfLevel(LEVELS[current], "high");
var activePointerId = null;

/* ── 复刻插件的 DOM 桥：同样 4 个内联样式 + append 一个容器 ── */
var row = document.getElementById("effortRow");
row.style.height = "auto";
row.style.flexWrap = "wrap";
row.style.paddingTop = ROW_PADDING_BLOCK;
row.style.paddingBottom = ROW_PADDING_BLOCK;

var host = document.createElement("div");
host.className = "ces-slider-root";
host.setAttribute("data-energy", "0");
row.appendChild(host);

var track = document.createElement("div");
track.className = "ces-track";
track.setAttribute("role", "slider");
track.setAttribute("tabindex", "0");
track.setAttribute("aria-labelledby", "effortLabel");
track.setAttribute("aria-valuemin", "0");
var fill = document.createElement("div");
fill.className = "ces-fill";
var visuals = document.createElement("div");
visuals.className = "ces-visuals";
var energy = document.createElement("div");
energy.className = "ces-energy";
var sweep = document.createElement("div");
sweep.className = "ces-energy__sweep";
energy.appendChild(sweep);
var ticks = document.createElement("span");
var knob = document.createElement("div");
knob.className = "ces-knob";
var knobMotion = document.createElement("div");
knobMotion.className = "ces-knob-motion";
knobMotion.appendChild(knob);
visuals.append(fill, energy);
track.appendChild(visuals);
track.appendChild(ticks);
track.appendChild(knobMotion);
host.appendChild(track);
var valueSpan = document.getElementById("effortValue");
var seatEffortSpan = document.getElementById("seatEffort");

/* 星空（所有出现粒子的档位共用）：外层是整轨宽度的轨道（自己在横穿），内层圆点带亮度。 */
var starDefs = PARTICLES.map(function (p, i) {
  return { top: p.y, brightness: starBrightnessFor(i) };
});
/* 星星单独一层（与真组件同结构）：不跟星云淡入，否则 high 档会被星云的 0.5 透明度压暗。 */
var starHost = document.createElement("span");
starHost.className = "ces-stars";
starHost.setAttribute("data-ces-part", "stars");
visuals.appendChild(starHost);
var effectsHost = effectElement(starHost, "effects", "ces-effects");
effectsHost.setAttribute("aria-hidden", "true");
var burstPlane = effectElement(track, "burst-plane", "ces-burst-plane");
burstPlane.setAttribute("aria-hidden", "true");
track.insertBefore(burstPlane, knobMotion);
var starEls = starDefs.map(function (def, i) {
  var star = document.createElement("span");
  star.className = i % 3 === 0 ? "ces-star ces-glint" : "ces-star";
  star.style.setProperty("--ces-glint-period", (1.7 + 1.4 * starHash01(i, 47)) + "s");
  star.style.setProperty("--ces-glint-delay", (-3 * starHash01(i, 79)) + "s");
  star.style.top = def.top + "%";
  var dot = document.createElement("span");
  dot.className = "ces-star__dot";
  dot.style.setProperty("--ces-b", def.brightness.toFixed(3));
  star.appendChild(dot);
  var duration = starDurationFor(i);
  star.style.animationDuration = duration.toFixed(3) + "s";
  star.style.animationDelay = starDelayFor(i, duration).toFixed(3) + "s";
  starHost.appendChild(star);
  return star;
});

var parts = { root:host, track:track, visuals:visuals, fill:fill, knobMotion:knobMotion, energy:energy, stars:starHost, effectsHost:effectsHost, burstPlane:burstPlane,
  particles:starEls.map(function (el,i) { return starSlot(el, el.firstChild, i); }) };
starHost.addEventListener("animationiteration", function (event) { nextStarPass(parts, event); });
var palette;
function applyAppearance() {
  var settings = readSettings();
  syncParticleEffects(parts, settings);
  palette = paletteFor(settings, LEVELS[current]);
  host.dataset.shape = settings.particleShape;
  host.dataset.motion = settings.motion === "smooth" ? "smooth" : settings.motion === "quick" ? "concise" : "full";
  host.dataset.reachedTicks = settings.reachedTicks;
  energy.style.backgroundImage = palette ? "linear-gradient(90deg," + [settings.startColor,settings.midColor,settings.endColor].join(",") + ")" : "";
  parts.particles.forEach(function (p) { p.dot.dataset.symbol = settings.particleGlyph; });
}

function renderTicks() {
  paintedIndex=-1;
  var levels = LEVELS[current];
  ticks.innerHTML = "";
  levels.forEach(function (level, i) {
    var tick = document.createElement("span");
    tick.className = "ces-tick";
    tick.style.left = knobOffsetOf(pctFromIndex(i, levels.length));
    tick.dataset.on = i <= index ? "1" : "0";
    ticks.appendChild(tick);
  });
}

var paintedIndex = -1, orbitGeometry, studioPad, studioInstance, studioIdentity, studioActive = false;
function refreshStudio(levels) {
  var settings=readSettings();
  var identity=current+":"+levels.map(function(l){return l.id}).join(",");
  if(studioInstance && (autoDemo || !settings.persistent || identity!==studioIdentity)){
    studioInstance.dispose();
    studioPad.remove();
    studioInstance=null;
    studioActive=false;
    setSeatLevels(seatEffortSpan,levels.map(l=>l.name).join("\\n"));
  }
  track.hidden=settings.persistent && !autoDemo;
  if(!track.hidden)return false;
  if(!studioInstance){
    studioIdentity=identity;
    studioPad=document.createElement("div");
    studioPad.className="ces-p-track";
    host.appendChild(studioPad);
    // Some touch browsers dispatch a zero-detail click after the handled pointerup.
    // Keyboard/assistive activations and deliberate programmatic clicks have no pointer type.
    studioPad.addEventListener("click",function(e){
      if(e.detail===0 && e.pointerType && e.target.closest(".ces-p-button")) e.stopPropagation();
    },true);

    studioInstance=mountPersistent(studioPad,levels,index,false,settings,{
      start:function(){},
      commit:function(i,on){
        var entered=on&&!studioActive;
        index=i;studioActive=on;motion.x=motion.target=pctFromIndex(i,levels.length);
        if(entered)showGoal();
        if(!on && syncVisibleLevels())showCatalog();
        setHelp();
      },
      paint:function(i,on,dragging,text){
        var s=readSettings();
        var color=on?s.persistentColor:studioColor(levels,i,s);
        var shadow=color?"inset 0 0 0 1px "+color:"";
        row.style.boxShadow=shadow;
        document.getElementById("seat").style.boxShadow=s.composerBar?shadow:"";
        valueSpan.style.color=seatEffortSpan.style.color=color;
        setSeatLevels(seatEffortSpan,on||dragging&&studioActive?"Persistent":levels.map(l=>l.name).join("\\n"));
        setEffortText(valueSpan,text,dragging);
        setEffortText(seatEffortSpan,on?"Persistent":levels[i].name,dragging);
      }
    });
  }else{
    studioInstance.sync(settings,index,studioActive,false,false);
    studioInstance.refresh();
  }
  return true;
}
function render(pct, time) {
  var levels = LEVELS[current];
  if((studioInstance || readSettings().persistent && !autoDemo) && refreshStudio(levels))return;
  var shownPct = autoDemo ? autoPosition : typeof pct === "number" ? pct : pctFromIndex(index, levels.length);
  var strength = energyFor(shownPct);
  var shown = autoDemo ? {id:"auto",name:"Auto"} : levels[index];
  paintPosition(parts, shownPct, levels.length, palette, time);
  var colorPct = palette && !autoDemo ? pctFromIndex(index, levels.length) : shownPct;
  var colors = levelColorsFor(colorPct, shown, palette);
  host.style.setProperty("--ces-glow", colors.glow);
  row.style.boxShadow = strength > 0 ? "inset 0 0 0 1px rgba(" + colors.glow + "," + (0.16 + 0.34 * strength).toFixed(2) + ")" : "";
  setEffortText(valueSpan, shown.name, activePointerId !== null);
  valueSpan.style.color = colors.text;
  setEffortText(seatEffortSpan, shown.name, activePointerId !== null);
  seatEffortSpan.style.color = valueSpan.style.color;
  document.getElementById("seat").style.boxShadow = strength > 0 && readSettings().composerBar
    ? seatRingShadow(strength, colors.text || "rgb(168,85,247)") : "";
  track.setAttribute("aria-valuemax", String(autoDemo ? 100 : levels.length - 1));
  track.setAttribute("aria-valuenow", String(autoDemo ? Math.round(autoPosition*100) : index));
  track.setAttribute("aria-valuetext", shown.name);
  var highlight = autoDemo ? indexFromPct(autoPosition, levels.length) : index;
  if (paintedIndex !== highlight) {
    Array.from(ticks.children).forEach(function (tick, i) { tick.dataset.on = i <= highlight ? "1" : "0"; });
    paintedIndex = highlight;
  }
}

function pctAt(clientX) {
  var rect = dragRect || track.getBoundingClientRect();
  var r = KNOB_RADIUS * dragScale;
  var usable = rect.width - r * 2;
  if (!(usable > 0)) return null;
  return clamp01((clientX - rect.left - r) / usable);
}

/* ── 连续运动引擎（与真插件同一份函数 + 同一套参数）──
   预览页也要逐帧跑引擎，否则观感与真插件不一致（这正是当初踩过的坑：
   预览页"看起来好了"但真插件不一样）。 */
var motion = { x: index / (LEVELS[current].length - 1), v: 0, a: 0, target: 0, vPtr: 0 };
var frameHandle = null;
var lastTs = 0;
var lastPtrPct = null;
/** 上次 pointermove 的时刻（衰减判定与指针速度都用它，不能用帧时刻 lastTs）。 */
var lastPointerAt = 0;
var snapIndex = null;

function nowMs() {
  return (typeof performance !== "undefined" && typeof performance.now === "function")
    ? performance.now() : Date.now();
}
function scheduleFrame(cb) {
  if (typeof requestAnimationFrame === "function") return { raf: true, id: requestAnimationFrame(cb) };
  return { raf: false, id: setTimeout(function () { cb(nowMs()); }, 16) };
}
function cancelFrame(h) {
  if (!h) return;
  if (h.raf) { if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(h.id); }
  else clearTimeout(h.id);
}
function startFrames() {
  if (frameHandle !== null) return;
  lastTs = nowMs();
  var step = function (ts) {
    frameHandle = null;
    var dt = Math.min(MAX_FRAME_DT, Math.max(0.001, (ts - lastTs) / 1000));
    lastTs = ts;
    // 指针速度保鲜：指针停下后不再有 pointermove，不衰减就会冻结成恒定的力
    // （实测会让滑块永久停在鼠标一侧 13% 处，且帧循环永不退出）。
    // 注意用**距上次 pointermove 的实际时长**，不是帧间隔 dt。
    motion.vPtr = decayPointerSpeed(motion.vPtr, (ts - lastPointerAt) / 1000, POINTER_STALE_S, POINTER_SPEED_TAU);
    var params = motionParamsForMode();
    motionStep(motion, dt, params);
    if (motionSettled(motion, params)) {
      motion.x = motion.target; motion.v = 0; motion.a = 0;
      if (activePointerId !== null) { render(motion.x); return; }
      index = snapIndex !== null ? snapIndex : index;
      snapIndex = null;
      render();
      return;
    }
    render(motion.x, ts);
    frameHandle = scheduleFrame(step);
  };
  frameHandle = scheduleFrame(step);
}

function onMove(event) {
  // Pointer capture lets a drag continue above and below the track.
  // Vertical movement and repeated events beyond an endpoint keep the same target.
  var pct = pctAt(event.clientX);
  if (pct === null || pct === lastPtrPct) return;
  if (autoDemo) {autoPosition=lastPtrPct=pct;render();return}
  // 指针速度（EMA 平滑）→ 前馈 + 松手外推
  // ⚠️ 时间基准用**上次 pointermove 的时刻**，不能用帧时刻 lastTs（两者间可能夹着若干帧）
  var now = nowMs();
  var dtPtr = (now - lastPointerAt) / 1000;
  if (lastPtrPct !== null && dtPtr > 0.001) {
    var raw = (pct - lastPtrPct) / dtPtr;
    motion.vPtr = motion.vPtr * (1 - POINTER_SPEED_EMA) + clampAbs(raw, MOTION.vmax) * POINTER_SPEED_EMA;
  }
  motion.snap = null;
  lastPtrPct = pct;
  lastPointerAt = now;
  var count = LEVELS[current].length;
  var mode = motionMode();
  if (mode === "fast") {
    // 快速动画（Codex 手感）：不跟手 —— 目标永远是档位格，越过 1/3 档距才进一格（后退 2/3）。
    var pos = pct * Math.max(1, count - 1);
    if (detentIndex < 0) detentIndex = indexFromPct(pct, count);
    detentIndex = detentTargetIndex(pos, detentIndex, count, DETENT_THIRD);
    motion.target = pctFromIndex(detentIndex, count);
  } else {
    motion.target = pct;   // ← 只改目标
  }
  var next = mode === "fast" ? detentIndex : indexFromPct(pct, count);
  if (mode === "smooth") motion.target = pctFromIndex(next, count);
  if (next !== index) {
    burstOnEntry(parts, index, next, count);
    index = next;
    render(motion.x);
  }
  if (motion.x !== motion.target) startFrames();
}

var detentIndex = -1;
var dragStartIndex = 0, dragRect=null, dragScale=1;
function invalidate(){dragRect=null}
window.addEventListener("resize",invalidate);
window.addEventListener("scroll",invalidate,true);

track.addEventListener("pointerdown", function (event) {
  if (event.button !== 0 || activePointerId !== null) return;
  dragRect=track.getBoundingClientRect();
  dragScale=dragRect.width / Math.max(1,track.clientWidth);
  beforeAutoDrag=autoPosition;
  track.setPointerCapture(event.pointerId);
  activePointerId = event.pointerId;
  dragStartIndex = index;
  snapIndex = null;
  lastPtrPct = null;
  detentIndex = -1;
  onMove(event);
});
track.addEventListener("pointermove", function (event) {
  if (event.pointerId !== activePointerId) return;
  if (event.pointerType === "mouse" && (event.buttons & 1) === 0) end(event);
  else onMove(event);
});
function end(event) {
  if (activePointerId === null || (event && event.pointerId !== activePointerId)) return;
  dragRect=null;
  activePointerId = null;
  if(autoDemo){render();return}
  if (syncVisibleLevels()) {showCatalog();return}
  var count = LEVELS[current].length;
  snapIndex = index;
  snapOnRelease(motion, pctFromIndex(index, count), motionMode());
  if (motion.snap) lastTs = nowMs();
  motion.vPtr = 0;
  render(motion.x);
  startFrames();
}
track.addEventListener("pointerup", end);
function cancelDrag(event) {
  if (activePointerId === null || (event.pointerId !== undefined && event.pointerId !== activePointerId)) return;
  activePointerId = null;
  dragRect=null;
  if(autoDemo)autoPosition=beforeAutoDrag;
  resetPosition(dragStartIndex);
}
track.addEventListener("pointercancel", cancelDrag);
track.addEventListener("lostpointercapture", cancelDrag);
window.addEventListener("blur", cancelDrag);
track.addEventListener("keydown", function (event) {
  var levels = LEVELS[current];
  if(autoDemo){
    var moves = {ArrowLeft:-.05,ArrowDown:-.05,ArrowRight:.05,ArrowUp:.05,Home:-1,End:1};
    if(Object.hasOwn(moves,event.key)){event.preventDefault();autoPosition=clamp01(autoPosition+moves[event.key]);render()}
    return;
  }
  var next = null;
  if (event.key === "ArrowLeft" || event.key === "ArrowDown") next = Math.max(0, index - 1);
  else if (event.key === "ArrowRight" || event.key === "ArrowUp") next = Math.min(levels.length - 1, index + 1);
  else if (event.key === "Home") next = 0;
  else if (event.key === "End") next = levels.length - 1;
  else return;
  event.preventDefault();
  moveByStep(next);
});
var wheelGesture = {};
track.addEventListener("wheel", function (event) {
  if (autoDemo || !readSettings().wheelTrack || activePointerId !== null || LEVELS[current].length < 2) return;
  var step = wheelStep(event, wheelGesture, nowMs());
  var next = index + step;
  if (step && next >= 0 && next < LEVELS[current].length) moveByStep(next);
}, { passive: false });

function moveByStep(next) {
  var levels = LEVELS[current];
  burstOnEntry(parts, index, next, levels.length);
  index = next;
  if (syncVisibleLevels()) {showCatalog();return}
  if(studioInstance){motion.x=motion.target=pctFromIndex(index,levels.length);render();return}
  motion.snap = null;
  snapIndex = next;
  motion.target = pctFromIndex(next, levels.length);
  render(motion.x);
  startFrames();
}

function setLevels(key) {
  wheelGesture = {};
  if (current === key) return;
  autoDemo=false;
  var previous = LEVELS[current][index];
  var next = previewLevels(key, null);
  var nextIndex = readSettings().carryEffort
    ? carriedLevelIndex({ id: previous.id, name: previous.name, index: index, count: LEVELS[current].length }, next)
    : Math.floor(next.length / 2);
  current = key;
  refreshLevels(null);
  resetPosition(nextIndex < 0 ? Math.floor(next.length / 2) : nextIndex);
}

function syncVisibleLevels() {
  var old = LEVELS[current];
  var selectedId = old[index].id;
  if (old.length === previewLevels(current, selectedId).length) return false;
  refreshLevels(selectedId);
  resetPosition(indexOfLevel(LEVELS[current], selectedId));
  return true;
}

function resetPosition(nextIndex) {
  index = nextIndex;
  motion.snap = null;
  cancelFrame(frameHandle);
  frameHandle = null;
  motion.x = pctFromIndex(index, LEVELS[current].length);
  motion.v = 0; motion.a = 0; motion.target = motion.x; motion.vPtr = 0;
  snapIndex = null;
  applyAppearance();
  renderTicks();
  render();
}

/* 支持 ?level=off|low|high|max（无头截图和自查都用它定位到具体档位） */
(function applyQuery() {
  var wanted = (new URLSearchParams(location.search).get("level") || "").toLowerCase();
  if (wanted === "") return;
  refreshLevels(wanted);
  var levels = LEVELS[current];
  for (var i = 0; i < levels.length; i += 1) {
    if (levels[i].id === wanted) { index = i; return; }
  }
})();

${controls}
</script>
</body>
</html>
`;

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, html, "utf8");
console.log(`预览页已生成：${OUT}`);
console.log(`（CSS ${css.length} 字符 + ${fns.split("function ").length - 1} 个抽自产物的函数 + ROW_PADDING_BLOCK=${constants.ROW_PADDING_BLOCK}）`);
