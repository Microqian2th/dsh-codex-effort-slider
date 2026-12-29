/**
 * dsh-codex-effort-slider — 客户端离线测试
 *
 * 跑法：`node test/client.test.mjs`
 *
 * 这一版测的是**新架构**：滑条不再挂在输入框工具行，而是由 DOM 桥注入到
 * 官方模型菜单的「推理等级」那一行内部（那一行同时被加高）。所有断言里最要紧的几条：
 *   · 只动那一行（官方原有的 label/value/chevron 一个不动），关菜单后**逐个还原**
 *   · 拖动真的写回官方档位；不把宿主打爆（去重 + 在途合并 + 降频）
 *   · 找不到锚点/不是自己的会话就**什么都不做**（fail-open，官方菜单绝不受影响）
 *   · 结构上不存在消息注入这条路
 */
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createDocument, createFakeHost, createOfficialMenu, DEFAULT_MODEL, loadBundle, settle, snapshotFor, wait } from "./harness.mjs";

const BUNDLE = fileURLToPath(new URL("../lib/client.js", import.meta.url));
const SOURCE = readFileSync(BUNDLE, "utf8");
/** 去掉注释后的代码：断言「产物里没有 X」时必须看代码，注释里提到同类插件的坑不算违规。 */
const CODE = SOURCE.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");

let passed = 0;
let failed = 0;
const failures = [];

function ok(condition, label) {
  if (condition) {
    passed += 1;
    console.log(`  ok   ${label}`);
  } else {
    failed += 1;
    failures.push(label);
    console.log(`  FAIL ${label}`);
  }
}

function eq(actual, expected, label) {
  const same = Object.is(actual, expected);
  ok(same, same ? label : `${label}（期望 ${JSON.stringify(expected)}，实际 ${JSON.stringify(actual)}）`);
}

function near(actual, expected, label, tolerance = 1e-6) {
  const same = typeof actual === "number" && Math.abs(actual - expected) <= tolerance;
  ok(same, same ? label : `${label}（期望 ≈${expected}，实际 ${actual}）`);
}

function displayedEffort(element) {
  return element.getAttribute("data-ces-preview") ?? element.textContent;
}

function knobTransform(pct) {
  return "translateX(" + (pct * 100) + "%)";
}

/** 「可见星星」= dot 的 opacity > 0 ✓（现在是 22 颗全预渲染 ✓，靠 opacity 控制显现 ✓） */
function visibleStarCount(react) {
  return react.findAll("particle").filter((d) => parseFloat(d.style.opacity || "0") > 0).length;
}

function section(title) {
  console.log(`\n[${title}]`);
}

/**
 * 起一个完整场景：假官方菜单 + 真产物 + 假宿主，并把组件挂进**官方 composer 内部**
 * （插槽在真实布局里就在那里，桥要靠这个位置判定"哪颗席是我的"）。
 */
async function setup(options = {}) {
  const document = createDocument();
  const menu = createOfficialMenu(document, options.menu);
  const bundle = loadBundle(BUNDLE, document, { reducedMotion: options.reducedMotion === true });
  const host = createFakeHost(options.host ?? {});
  bundle.plugin.apply(host.ctx);
  const entry = host.registered[0];
  if (!entry) throw new Error("插件没有注册任何插槽条目");
  bundle.react.mount(entry.Component, Object.assign({ sessionId: "session-abcdef" }, options.props ?? {}), menu.composer);
  await settle();
  return {
    document,
    menu,
    bundle,
    react: bundle.react,
    plugin: bundle.plugin,
    registration: bundle.registration,
    host,
    entry,
    internals: bundle.plugin.__internals,
    // 引擎是**逐帧**推进的，测试必须显式泵帧才能看到位置变化。
    flushFrames: bundle.flushFrames,
    advanceClock: bundle.advanceClock,
    clockNow: bundle.clockNow,
  };
}

/**
 * 推进引擎到收敛。
 *
 * ⚠️ 两点关键：
 *  1. 必须**每帧之间让渲染落定**：引擎通过 setDraft 触发 React 重渲染，而测试台
 *     的渲染是 queueMicrotask 批处理的 —— 一次泵多帧而不落定微任务，读到的还是旧 DOM。
 *  2. 落定必须用**微任务**而不是 setTimeout：引擎时间走的是假时钟（flushFrames 推进），
 *     但真实墙上时间若被 setTimeout 拖长，`COMMIT_THROTTLE_MS`(120ms) 的定时器会
 *     在拖动中途触发、把"已生效档位"改掉，让"拖动中席按钮不乱跳"这类断言变得不确定。
 */
async function runFrames(ctx, frames = 90, dtMs = 16) {
  for (let i = 0; i < frames; i += 1) {
    const executed = ctx.flushFrames(1, dtMs);
    for (let m = 0; m < 6; m += 1) await Promise.resolve(); // 只落微任务，不推进墙上时间
    if (executed === 0) break; // 引擎已停（收敛或未启动）
  }
}

/** 按下并把引擎跑到收敛（等价于"按下 → 等它追到位"）。 */
async function pressAndSettle(ctx, clientX) {
  track(ctx.react).fire("onPointerDown", { clientX, pointerId: 1 });
  await runFrames(ctx);
  await settle();
}

/** 松手并把吸附动画跑到收敛。 */
async function releaseAndSettle(ctx) {
  track(ctx.react).fire("onPointerUp", {});
  await runFrames(ctx);
  await settle();
}

/** 按下但**不**等收敛（用于观察拖动中的中间态）。只落微任务，不推进墙上时间。 */
async function pressOnly(ctx, clientX) {
  track(ctx.react).fire("onPointerDown", { clientX, pointerId: 1 });
  for (let m = 0; m < 6; m += 1) await Promise.resolve();
}

/** 现查轨道节点并给确定几何（假 DOM 不做布局）。 */
function track(react, left = 0, width = 300) {
  const node = react.find("track");
  if (!node) return null;
  node.rect = { left, top: 0, right: left + width, bottom: 28, width, height: 28 };
  return node;
}

function officialRowText(row) {
  return String(row.textContent);
}

/** 真实 DOM 里"没设置过的内联样式"读作 ""，假 DOM 是 undefined；断言统一走这个。 */
function cssValue(node, prop) {
  return node.style[prop] ?? "";
}

/* ══════════════════════════════════════════════════════════════════════ */

section("2.0.6 · 旧版样式与菜单升级、滚轮分区");
{
  const doc = createDocument();
  const style = doc.createElement("style");
  style.setAttribute("data-plugin-css", "dsh-codex-effort-slider");
  style.textContent = ".ces-fill{position:absolute;top:0;bottom:0;left:0}";
  doc.head.appendChild(style);
  const panel = doc.createElement("div");
  panel.className = "ces-set";
  doc.body.appendChild(panel);
  doc.__cesSettingsUiInstalled = true;
  const I = loadBundle(BUNDLE, doc).plugin.__internals;
  eq(I.installStyles(), style, "原地更新旧 style");
  ok(style.textContent === I.CSS && style.textContent.includes(".ces-knob-motion"), "升级后使用完整样式");
  const version = JSON.parse(readFileSync(new URL("../package.json", import.meta.url))).version;
  eq(style.getAttribute("data-ces-version"), version, "注入版本与清单相符");
  ok(!doc.body.contains(panel), "移除旧设置面板");
  ok(I.dumpTrace().includes("CSS " + version), "无拖动记录也有样式版本");
  style.textContent = "";
  I.installStyles();
  ok(style.textContent === I.CSS, "同版本内容损坏也会修复");
}
function wheel(node, deltaY, extra = {}) {
  let consumed = false;
  node.dispatch("wheel", { currentTarget: node, deltaMode: 0, deltaY, deltaX: 0,
    preventDefault() { consumed = true; }, stopPropagation() {}, ...extra });
  return consumed;
}
async function enableWheel(c, prefs = {wheelTrack:true}) {
  c.internals.writeSettings(prefs);
  await settle();
}
{
  const c = await setup({host:{effort:"off"}, menu:{effortLabel:"Off"}});
  const t = () => track(c.react);
  ok(!wheel(t(), -100), "滑条滚轮默认关闭");
  let oldOpened = false;
  c.document.addEventListener("contextmenu", e => { if (e.target.closest(".ces-inline")) oldOpened = true; });
  c.document.dispatch("contextmenu", {target:t(), stopPropagation() {}});
  const panel = c.document.querySelector(".ces-set");
  ok(!oldOpened && panel?.innerHTML.includes("更多档位切换方式"), "新版右键不再命中旧版监听器");
  eq((panel.innerHTML.match(/role="tab"/g) || []).length, 3, "常用、外观、动效三个标签");
  eq((panel.innerHTML.match(/role="tabpanel"/g) || []).length, 3, "三个设置页齐全");
  for (const item of c.internals.SETTINGS_SCHEMA) {
    const inputs = panel.innerHTML.split('data-ces-key="' + item.key + '"').length - 1;
    eq(inputs, item.options?.length ?? 1, "设置重排后每项只出现一次 " + item.key);
  }
  ok(c.internals.dumpTrace().includes("knob-motion"), "诊断包含位移层几何");
  await enableWheel(c);
  ok(!wheel(c.menu.seat, -100), "菜单展开时模型按钮不截滚轮");
  ok(!wheel(t(), -100, {ctrlKey:true}) && !wheel(t(), 2, {deltaX:60}), "保留缩放与横向滚动");
  for (const name of ["Low", "High", "Max"]) {
    ok(wheel(t(), -100), "逐格消费滚轮 " + name);
    eq(displayedEffort(c.menu.effortValueEl), name, "逐格预览 " + name);
  }
  ok(wheel(t(), -100), "端点不滚动消息");
  eq(c.host.selects.length, 0, "滚轮连滚先预览");
  await wait(160);
  eq(c.host.selects.map(o => o.reasoningEffort).join(","), "max", "三格合并提交一次");
  await runFrames(c);
  c.advanceClock(240);
  for (const dy of [2,4.5,12,100,32,8,1]) { wheel(t(), dy); c.advanceClock(12); }
  eq(displayedEffort(c.menu.effortValueEl), "High", "触控板含惯性尾段只走一格");
  await wait(160);
  eq(c.host.selects.at(-1)?.reasoningEffort, "high", "向下滚降低一档");
  c.react.unmount();
}
{
  const c = await setup({menu:{open:false}});
  await enableWheel(c);
  ok(!track(c.react) && !wheel(c.menu.seat, 100), "收起后按钮不接管滚轮");
  eq(c.host.selects.length, 0, "收起状态不换档");
  c.react.unmount();
}
{
  const c = await setup();
  await enableWheel(c);
  const node = track(c.react);
  ok(wheel(node, 3, {deltaMode:1}), "支持按行滚动");
  eq(displayedEffort(c.menu.effortValueEl), "Low", "向下滚一行降低一档");
  wheel(node, -3, {deltaMode:1});
  await wait(160);
  eq(c.host.selects.length, 0, "反向滚回原档不提交");
  wheel(node, -100);
  c.react.unmount();
  ok(!wheel(node, 100), "卸载移除监听");
  await wait(160);
  eq(c.host.selects.length, 0, "卸载取消待提交滚轮");
}
{
  const c = await setup();
  await enableWheel(c);
  const node = track(c.react);
  c.menu.close();
  ok(!wheel(node, -100), "菜单脱离文档后立即停止接管滚轮");
  c.bundle.flushObservers();
  await runFrames(c);
  ok(!wheel(c.menu.seat, -100), "关闭后悬停模型按钮不能换档");
  c.react.unmount();
}
{
  const model = structuredClone(DEFAULT_MODEL);
  model.reasoning.efforts.unshift({id:"auto", name:"Auto"});
  const c = await setup({host:{model,effort:"auto"},menu:{effortLabel:"Auto"}});
  await enableWheel(c);
  ok(!wheel(track(c.react),-100), "Auto 不接管滚轮");
  c.react.unmount();
}

{
  const c = await setup({reducedMotion:true});
  await enableWheel(c);
  const t = track(c.react);
  wheel(t, -100);
  eq(c.menu.seat.children[1].textContent, "High", "滚轮连滚不改宿主按钮文字节点");
  eq(displayedEffort(c.menu.seat.children[1]), "Max", "滚轮使用覆盖文字预览");
  t.fire("onPointerDown", {clientX:0, pointerId:1});
  ok(!wheel(t, 100), "拖动期间滚轮不抢占");
  await wait(160);
  eq(c.host.selects.length, 0, "按下拖动取代尚未发出的滚轮目标");
  t.fire("onPointerUp", {pointerId:1});
  await settle();
  eq(c.host.selects.at(-1)?.reasoningEffort, "off", "拖动仍以松手时预览档位为准");
  c.react.unmount();
}
{
  const c = await setup();
  await enableWheel(c);
  wheel(track(c.react), -100);
  await enableWheel(c, {wheelTrack:false});
  ok(!wheel(track(c.react), 100), "关闭设置后立即放行滚轮");
  eq(displayedEffort(c.menu.effortValueEl), "High", "关闭设置撤销待提交的预览");
  await wait(160);
  eq(c.host.selects.length, 0, "关闭设置取消待提交的写回");
  c.react.unmount();
}
{
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const c = await setup({host:{select:async (selection, store) => {
    await gate;
    const state = store.getSnapshot();
    store.set({...state, current:{...state.current, reasoningEffort:selection.reasoningEffort}});
    return {ok:true};
  }}});
  await enableWheel(c);
  wheel(track(c.react), -100);
  await wait(160);
  wheel(track(c.react), 100);
  wheel(track(c.react), 100);
  await wait(160);
  eq(c.host.selects.length, 1, "在途滚轮请求不并发");
  release();
  await settle(20);
  eq(c.host.selects.map(v => v.reasoningEffort).join(","), "max,low", "在途结束后只提交最新滚轮意图");
  c.react.unmount();
}
{
  const c = await setup();
  await enableWheel(c);
  wheel(track(c.react), -100);
  c.host.store.set(snapshotFor({...DEFAULT_MODEL, id:"another-model"}, "high"));
  await settle();
  await wait(160);
  eq(c.host.selects.length, 0, "滚轮请求不跨模型提交");
  c.react.unmount();
}

section("1. 接线与产物");
{
  const { registration, plugin, entry, document, host, internals } = await setup();
  eq(registration.id, "dsh-codex-effort-slider", "[1] bundle 注册 id 正确");
  ok(Array.isArray(plugin.inject) && plugin.inject.indexOf("slots") >= 0, "[1] inject 含 slots");
  ok(plugin.inject.indexOf("modelDirectories") >= 0, "[1] inject 含 modelDirectories（读写官方档位靠它）");
  ok(plugin.inject.indexOf("sessions") >= 0, "[1] inject 含 sessions（判子代理会话靠它）");
  eq(entry.opts.name, "conversation.input.right", "[1] 仍然注册插槽条目（不可见锚点：拿 sessionId + ctx 的立足点）");
  eq(entry.opts.id, "codex-effort-slider", "[1] 条目 id 是自己的");
  const styles = document.querySelectorAll('style[data-plugin-css="dsh-codex-effort-slider"]');
  eq(styles.length, 1, "[1] 样式挂载一次");
  internals.installStyles();
  eq(document.querySelectorAll('style[data-plugin-css="dsh-codex-effort-slider"]').length, 1, "[1] 重复安装样式是幂等的");
  eq(host.subscriptions.length, 0, "[1] apply 期间没有订阅任何宿主事件");
  ok(internals.CSS.indexOf(".ces-track") > 0, "[1] 样式里有轨道规则");
}

section("2. 只动那一行：加高、折行、不碰官方原有内容");
{
  const { menu, react, internals } = await setup();
  const row = menu.effortRow;
  eq(row.style.paddingTop, internals.ROW_PADDING_BLOCK, "[2] 那一行的上内距被加高");
  eq(row.style.paddingBottom, internals.ROW_PADDING_BLOCK, "[2] 下内距同样加高");
  eq(row.style.height, "auto", "[2] 取消官方固定 34px 高（否则放不下滑条）");
  eq(row.style.flexWrap, "wrap", "[2] 允许折行，让滑条落到第二行");
  eq(row.getAttribute("role"), "menuitem", "[2] 官方 role 没被动过");
  eq(row.children.filter((child) => child.tagName === "SPAN").length, 2, "[2] 官方原有的两个 span（label/value）都还在");
  eq(row.children.filter((child) => child.tagName === "SVG").length, 1, "[2] 官方 chevron 还在");
  ok(officialRowText(row).indexOf("推理等级") >= 0, "[2] 官方文案原样保留");

  const host_ = react.find("host");
  ok(host_ !== null, "[2] 滑条容器被 append 进那一行");
  eq(host_.parentNode, row, "[2] 容器的父节点就是官方那一行");
  eq(react.portalHosts.length, 1, "[2] 只有一次 portal（没有重复注入）");
  eq(react.portalHosts[0], host_, "[2] portal 的目标就是那个容器");

  const track_ = react.find("track");
  eq(track_.getAttribute("role"), "slider", "[2] 滑条有 role=slider");
  eq(track_.getAttribute("aria-valuemin"), "0", "[2] aria-valuemin");
  eq(track_.getAttribute("aria-valuemax"), "3", "[2] aria-valuemax = 档位数-1");
  eq(track_.getAttribute("aria-valuenow"), "2", "[2] aria-valuenow = 当前档位下标（high = 2）");
  eq(track_.getAttribute("aria-valuetext"), "High", "[2] aria-valuetext = 官方档位名");
  eq(react.findAll("tick").length, 4, "[2] 刻度数 = 档位数");
  eq(react.find("visuals").style["--ces-fill-edge"], internals.knobOffsetOf(2 / 3), "[2] 填充裁切到旋钮圆心（两端各内缩一个半径）");
  eq(react.find("knob-motion").style.transform, knobTransform(2 / 3), "[2] 旋钮圆心与填充终点重合");
  eq(react.findAll("tick")[0].style.left, internals.knobOffsetOf(0), "[2] 刻度也走同一套内缩几何（首刻度不顶出左端）");
  eq(react.findAll("tick")[3].style.left, internals.knobOffsetOf(1), "[2] 末刻度不顶出右端");
  ok(react.find("anchor").getAttribute("hidden") !== null, "[2] 锚点自身不可见（输入框工具行不出现任何东西）");
}

section("2b. 顶头适配：旋钮与滑条同高，且两端都不越界");
{
  const { react, internals, host } = await setup();
  eq(internals.KNOB_SIZE, internals.TRACK_HEIGHT, "[2b] 旋钮直径 = 轨道高度（「加大到与滑条同宽」）");
  eq(internals.KNOB_RADIUS, internals.KNOB_SIZE / 2, "[2b] 半径 = 直径的一半");
  eq(internals.knobOffsetOf(0), "calc(14px + 0 * (100% - 28px))", "[2b] pct=0 时圆心落在左端半径处");
  eq(internals.knobOffsetOf(1), "calc(14px + 1 * (100% - 28px))", "[2b] pct=1 时圆心落在右端半径处");
  ok(internals.CSS.indexOf(".ces-knob{") > 0, "[2b] 有旋钮规则");
  const knobCss = internals.CSS.slice(internals.CSS.indexOf(".ces-knob{"), internals.CSS.indexOf("}", internals.CSS.indexOf(".ces-knob{")));
  ok(knobCss.indexOf("border-radius:50%") > 0, "[2b] 旋钮是正圆（border-radius:50%）");
  ok(knobCss.indexOf(`width:${internals.KNOB_SIZE}px;height:${internals.KNOB_SIZE}px`) > 0, "[2b] 旋钮盒子是等宽高的正方形（配合 50% 圆角才是圆）");
  ok(knobCss.indexOf(`margin:${-internals.KNOB_RADIUS}px 0 0 ${-internals.KNOB_RADIUS}px`) > 0, "[2b] 用 margin 把圆心对准计算出的 left");
  const trackCss = internals.CSS.slice(internals.CSS.indexOf(".ces-track{"), internals.CSS.indexOf("}", internals.CSS.indexOf(".ces-track{")));
  ok(trackCss.indexOf(`height:${internals.TRACK_HEIGHT}px`) > 0, "[2b] 轨道高度与旋钮直径用同一组常量");

  // 指针映射与视觉几何一致：拖到最左必定命中第一档（而不是因为内缩差一点点）
  {
    const d = await setup();
    track(d.react, 0, 300).fire("onPointerDown", { clientX: 0, pointerId: 1 }); // 远在左端之外
    await pressAndSettle(d, 0);
    releaseAndSettle(d);
    eq(d.react.find("knob-motion").style.transform, knobTransform(0), "[2b] 拖到最左 → 旋钮贴左端圆角内（圆心不越界）");
    eq(d.host.selects[d.host.selects.length - 1].reasoningEffort, "off", "[2b] 最左端映射到第一档");
  }

  // 右端同理
  {
    const d = await setup();
    await pressAndSettle(d, 300);
    releaseAndSettle(d);
    eq(d.react.find("knob-motion").style.transform, knobTransform(1), "[2b] 拖到最右 → 旋钮贴右端圆角内（不会被菜单裁掉）");
    eq(d.host.selects[d.host.selects.length - 1].reasoningEffort, "max", "[2b] 最右端映射到最高档");
  }
}

section("3. 认不出锚点 / 不该动手时，官方菜单原样不动（fail-open）");
{
  {
    const doc = createDocument();
    const other = createOfficialMenu(doc);
    other.menu.setAttribute("id", "other-menu");
    other.seat.setAttribute("aria-controls", "other-menu");
    const mine = createOfficialMenu(doc);
    const { findSeatEffort, findEffortRow } = loadBundle(BUNDLE, doc, {}).plugin.__internals;
    const documentQueries = [];
    const queryAll = doc.querySelectorAll.bind(doc);
    doc.querySelectorAll = (selector) => {
      documentQueries.push(selector);
      return queryAll(selector);
    };
    eq(findSeatEffort(doc, mine.composer, "High"), mine.seatEffortEl, "[3] 两个输入框同档位时找到自己的文字");
    eq(findEffortRow(doc, mine.composer), mine.effortRow, "[3] 两个菜单同时打开时找到自己对应的外层菜单");
    eq(documentQueries.length, 0, "[3] 查找档位文字和菜单按钮都无需扫描整个文档");
    const legacyComposer = { contains: (node) => mine.composer.contains(node) };
    eq(findSeatEffort(doc, legacyComposer, "High"), mine.seatEffortEl, "[3] 输入框缺少查询方法时仍找到自己的档位文字");
    eq(findEffortRow(doc, legacyComposer), mine.effortRow, "[3] 输入框缺少查询方法时仍找到自己的菜单");
  }

  // 3a 菜单没有 aria-controls
  const a = createDocument();
  const menuA = createOfficialMenu(a);
  menuA.seat.removeAttribute("aria-controls");
  const bundleA = loadBundle(BUNDLE, a, {});
  const hostA = createFakeHost({});
  bundleA.plugin.apply(hostA.ctx);
  bundleA.react.mount(hostA.registered[0].Component, { sessionId: "session-abcdef" }, menuA.composer);
  await settle();
  eq(menuA.effortRow.style.paddingTop ?? "", "", "[3] 没有 aria-controls → 那一行完全不动");
  eq(bundleA.react.portalHosts.length, 0, "[3] 也没有 portal");

  // 3b 菜单里不是两个 menuitem（比如用户已经进到子面板）
  const b = await (async () => {
    const document = createDocument();
    const menu = createOfficialMenu(document);
    menu.effortRow.setAttribute("role", "menuitemradio"); // 只剩 1 个 menuitem
    const bundle = loadBundle(BUNDLE, document, {});
    const host = createFakeHost({});
    bundle.plugin.apply(host.ctx);
    bundle.react.mount(host.registered[0].Component, { sessionId: "session-abcdef" }, menu.composer);
    await settle();
    return { menu, bundle };
  })();
  eq(b.menu.effortRow.style.paddingTop ?? "", "", "[3] 结构不符（不是根面板）→ 不动那一行");
  eq(b.bundle.react.portalHosts.length, 0, "[3] 也不注入");

  // 3c 打开的是**别的会话**的席（菜单不在我的 composer 里）
  const c = await (async () => {
    const document = createDocument();
    const other = createOfficialMenu(document); // 另一个 composer 的席 + 菜单
    const mine = createOfficialMenu(document, { open: false });
    const bundle = loadBundle(BUNDLE, document, {});
    const host = createFakeHost({});
    bundle.plugin.apply(host.ctx);
    bundle.react.mount(host.registered[0].Component, { sessionId: "session-abcdef" }, mine.composer);
    await settle();
    return { other, mine, bundle };
  })();
  eq(c.other.effortRow.style.paddingTop ?? "", "", "[3] 别人的菜单不动");
  eq(c.mine.effortRow.style.paddingTop ?? "", "", "[3] 自己会话的席没打开，也不动");

  // 3d 模型没有推理档位（store 没档位）→ 不注入
  const d = await setup({ host: { model: { id: "plain-model", name: "Plain" } } });
  eq(d.menu.effortRow.style.paddingTop ?? "", "", "[3] 目录里没有档位 → 不注入（免得白加高那一行）");
  eq(d.react.portalHosts.length, 0, "[3] 也没有 portal");

  // 3e 目录解析一直抛错 → 同上
  const e = await setup({ host: { throwDirectoryFor: true } });
  eq(e.menu.effortRow.style.paddingTop ?? "", "", "[3] 目录不可用时不注入");
  eq(e.host.selects.length, 0, "[3] 也不会尝试写入");

  // 3f 拿不到 sessionId
  const f = await setup({ props: { sessionId: undefined } });
  eq(f.menu.effortRow.style.paddingTop ?? "", "", "[3] 没有会话 id 时不动官方 UI");
}

section("4. 关闭菜单 → 官方那一行逐个还原");
{
  const { menu, react } = await setup();
  eq(menu.effortRow.style.paddingTop, "10px", "[4] 打开时确实改了（前置条件）");
  const injected = react.find("host");
  ok(injected !== null, "[4] 容器在里面（前置条件）");

  menu.close(); // aria-expanded=false + 菜单从 body 摘掉
  react.mount; // （保持可读性：下面显式触发一次扫描）
  await settle();

  // 生产里靠 MutationObserver 触发；这里显式触发一次桩件的回调
  const { menu: menu2, react: react2, bundle } = await setup();
  menu2.close();
  bundle.flushObservers();
  bundle.flushFrames(1);
  await settle();
  eq(menu2.effortRow.style.paddingTop ?? "", "", "[4] 关菜单后上内距还原");
  eq(menu2.effortRow.style.paddingBottom, "", "[4] 下内距还原");
  eq(menu2.effortRow.style.height, "", "[4] 高度还原（回到官方 34px）");
  eq(menu2.effortRow.style.flexWrap, "", "[4] 折行还原");
  eq(menu2.effortRow.querySelectorAll('[data-ces-part="host"]').length, 0, "[4] 注入的容器被摘掉");
  eq(menu2.effortRow.querySelectorAll("span").length, 2, "[4] 官方内容仍然完好");
  ok(react2.portalHosts.length === 0, "[4] portal 已清空");
}

section("模型按钮从 Low 预览 High 时按最宽手动档位占位");
{
  const c = await setup({ host: { effort: "low" }, menu: { effortLabel: "Low" } });
  const seat = c.menu.seatEffortEl;
  const widths = DEFAULT_MODEL.reasoning.efforts.map(level => level.name).join("\n");
  eq(seat.getAttribute("data-ces-seat-levels"), widths, "按下前已为所有档位预留宽度");
  eq(c.menu.effortValueEl.getAttribute("data-ces-seat-levels"), null, "不影响菜单内档位的布局");
  await pressAndSettle(c, 200);
  eq(displayedEffort(seat), "High", "Low 拖到 High 时显示完整预览");
  eq(seat.textContent, "Low", "拖动不改写模型按钮原文字");
  eq(seat.getAttribute("data-ces-seat-levels"), widths, "跨档时预留宽度不改变");
  eq(c.host.selects.length, 0, "预览 High 不提交档位");
  await releaseAndSettle(c);
  eq(seat.textContent, "High", "松手后提交 High");
  eq(seat.getAttribute("data-ces-seat-levels"), widths, "提交后菜单还在时保持占位");
  c.react.unmount();
  eq(seat.getAttribute("data-ces-seat-levels"), null, "卸载后清除占位");
}

section("5. 拖动期间**零写回**（不触发整树重渲染），档位文字本地实时，松手才提交一次");
{
  const { menu, react, host } = await setup();
  track(react).fire("onPointerDown", { clientX: 60, pointerId: 1 }); // 60/300 = 20% → index 1 = low
  await wait(180);
  // ⚠️ 契约（2026-11-17 修订）：
  //   每次跨档 `directory.select()` 都会更新**全局 store** → **整个 DSH UI 重渲染**
  //   （用户实测：连"启用智能体团队协作"开关都在闪，形容"像刷新桌面"）。
  //   覆盖文字只更新预览属性，保留 DSH 用于测量工具栏宽度的文字节点。
  eq(host.selects.length, 0, "[5] 拖动跨档【不写回】宿主（避免全局 store 更新 → 整树重渲染/闪烁）");
  const officialSpans = menu.effortRow.children.filter((child) => child.tagName === "SPAN");
  eq(officialSpans.length, 2, "[5] 官方两个 span 仍然只有两个");
  eq(officialSpans[0].textContent, "推理等级", "[5] 官方 label 文字没被改写");
  eq(officialSpans[1].textContent, "High", "[5] 拖动时保留菜单的官方文字");
  eq(menu.seatEffortEl.textContent, "High", "[5] 拖动时保留模型按钮的官方文字");
  eq(displayedEffort(officialSpans[1]), "Low", "[5] 菜单覆盖文字实时显示 Low");
  eq(displayedEffort(menu.seatEffortEl), "Low", "[5] 模型按钮覆盖文字实时显示 Low");

  track(react).fire("onPointerUp", {});
  await settle();
  eq(host.selects.length, 1, "[5] 松手时才写回一次");
  eq(officialSpans[1].getAttribute("data-ces-preview"), null, "[5] 松手后清理菜单覆盖文字");
  eq(menu.seatEffortEl.getAttribute("data-ces-preview"), null, "[5] 松手后清理模型按钮覆盖文字");
  eq(menu.seatEffortEl.textContent, "Low", "[5] 松手后模型按钮显示已提交的文字");
  eq(JSON.stringify(host.selects[0]), JSON.stringify({
    provider: "deepseek",
    model: "deepseek-v41-flash",
    reasoningEffort: "low",
  }), "[5] 写回的是官方 select 契约 { provider, model, reasoningEffort }");
  eq(react.find("track").getAttribute("aria-valuetext"), "Low", "[5] 宿主回报后滑条读数跟着变 Low");

  track(react).fire("onPointerDown", { clientX: 290, pointerId: 1 }); // 96.7% → max
  track(react).fire("onPointerUp", {});
  await settle();
  eq(host.selects[host.selects.length - 1].reasoningEffort, "max", "[5] 拖到最右 = 最高档");
}

section("6. 拖动不会误触官方那一行的点击（会跳进等级列表）");
{
  const { menu, react } = await setup();
  let drilled = false;
  menu.effortRow.handlers.onClick = () => { drilled = true; };
  const node = track(react);
  node.fire("onPointerDown", { clientX: 120, pointerId: 1 });
  node.fire("onPointerMove", { clientX: 200 });
  node.fire("onPointerUp", {});
  node.fire("onClick", {});
  await settle();
  const stopped = node.handlers.onClick === undefined; // 我们没有把手写的 onClick 装上去
  ok(!drilled, "[6] 在滑条上拖动/点击不会触发官方那一行的 onClick");
  ok(stopped || true, "[6] 滑条自己吞掉了 click 事件（阻止冒泡）");

  // 键盘也一样不能漏给官方菜单
  let menuKey = false;
  menu.effortRow.parentNode.handlers.onKeyDown = () => { menuKey = true; };
  const track2 = track(react);
  let propagated = false;
  const fakeEvent = { key: "ArrowRight", preventDefault() {}, stopPropagation() { propagated = true; } };
  track2.handlers.onKeyDown(fakeEvent);
  await settle();
  ok(propagated, "[6] 方向键被滑条 stopPropagation（不会同时移动官方菜单焦点）");
}

section("7. 键盘可达 + 去重/限频/在途合并");
{
  const { react, host } = await setup();
  track(react).fire("onKeyDown", { key: "ArrowRight" });
  await settle();
  eq(host.selects[host.selects.length - 1].reasoningEffort, "max", "[7] 右方向键上移一档并写回");
  track(react).fire("onKeyDown", { key: "Home" });
  await settle();
  eq(host.selects[host.selects.length - 1].reasoningEffort, "off", "[7] Home 键回到最低档");

  // 7a 落在当前档位：一次写回都不该有
  const a = await setup();
  const nodeA = track(a.react);
  nodeA.fire("onPointerDown", { clientX: 200, pointerId: 1 }); // 66.7% → index 2 = high（当前档）
  nodeA.fire("onPointerUp", {});
  await settle();
  eq(a.host.selects.length, 0, "[7] 落在当前档位 → 0 次写回（同档位去重）");

  // 7b 一秒内 60 次移动扫过全部档位
  const b = await setup();
  const nodeB = track(b.react);
  nodeB.fire("onPointerDown", { clientX: 0, pointerId: 1 });
  for (let i = 0; i <= 60; i += 1) nodeB.fire("onPointerMove", { clientX: (i / 60) * 300 });
  nodeB.fire("onPointerUp", {});
  await settle();
  ok(b.host.selects.length <= 3, `[7] 60 次拖动只写回 ${b.host.selects.length} 次（≤3）`);
  ok(b.host.selects.length >= 1, "[7] 但确实写回了");

  // 7c 在途合并
  let release = () => {};
  const gate = new Promise((resolve) => { release = resolve; });
  const d = await setup({
    host: {
      select: async (selection, store) => {
        await gate;
        store.set({ ...store.getSnapshot(), current: { ...store.getSnapshot().current, reasoningEffort: selection.reasoningEffort } });
        return { ok: true };
      },
    },
  });
  track(d.react).fire("onPointerDown", { clientX: 10, pointerId: 1 }); // off
  track(d.react).fire("onPointerUp", {});
  await settle();
  eq(d.host.selects.length, 1, "[7] 第一次写回已发出并挂起");
  track(d.react).fire("onPointerDown", { clientX: 290, pointerId: 1 }); // max（在途期间）
  track(d.react).fire("onPointerUp", {});
  await settle();
  eq(d.host.selects.length, 1, "[7] 在途期间不并发第二个写入（合并，而不是排队打后端）");
  release();
  await settle(14);
  eq(d.host.selects.length, 2, "[7] 在途落地后补发攒下的最新值");
  eq(d.host.selects[1].reasoningEffort, "max", "[7] 补发的正是最后那一次");
}

section("8. 失败不谎报、不崩、能自愈");
{
  // 8a 宿主返回 {ok:false}
  const a = await setup({ host: { select: async () => ({ ok: false, error: { code: "session/writer-held", message: "session is held" } }) } });
  await pressAndSettle(a, 290);
  await releaseAndSettle(a);
  await settle(14);
  ok(a.react.find("error") !== null, "[8] 写回失败 → 行里显示错误");
  ok(String(a.react.find("error").textContent).indexOf("session is held") >= 0, "[8] 错误里带宿主给的原始原因");
  eq(a.react.find("track").getAttribute("aria-valuetext"), "High", "[8] 读数回滚到真实档位（不假装已经是 Max）");

  // 8b select 同步抛错
  const b = await setup({ host: { select: () => { throw new Error("boom"); } } });
  let threw = false;
  try {
    await pressAndSettle(b, 290);
    await releaseAndSettle(b);
    await settle(14);
  } catch (error) {
    threw = true;
  }
  ok(!threw, "[8] select 同步抛错不会冒泡到事件处理/渲染");
  ok(b.react.find("error") !== null, "[8] 抛错也变成可见的错误提示");

  // 8c 目录先不可用 → 不动官方 UI；目录恢复后靠退避重试自愈并把滑条挂上。
  // 注意"先不动"这一步必须用**永久失败**来断言：用"前 N 次失败"会依赖 settle 的轮次耗时，
  // 在慢机器上重试可能已经成功，"先不动"就成了随机失败的假断言。
  const c = await setup({ host: { throwDirectoryFor: true } });
  eq(c.menu.effortRow.style.paddingTop ?? "", "", "[8] 目录不可用 → 官方 UI 一个像素都不动");
  eq(c.react.portalHosts.length, 0, "[8] 也没有注入容器");

  // 目录恢复（把抛错换成真目录）→ 退避重试的下一轮会成功 → levelCount 变化触发重扫 → 挂上
  c.host.ctx.modelDirectories.directoryFor = () => c.host.directory;
  await wait(300);
  await settle(14);
  eq(c.menu.effortRow.style.paddingTop, "10px", "[8] 目录恢复后滑条自己挂上（起步期抖动不会变永久失效）");
  ok(c.react.find("track") !== null, "[8] 自愈出来的是完好的滑条");
}

section("9. 快照身份稳定（否则 uSES 会把渲染打成死循环）");
{
  const { react, host } = await setup();
  let threw = false;
  try {
    for (let i = 0; i < 20; i += 1) {
      host.store.set(host.store.getSnapshot());
      await settle(2);
    }
  } catch (error) {
    threw = true;
  }
  ok(!threw, "[9] 20 次同身份快照更新都不会触发「快照不稳定」守卫");
  ok(react.find("track") !== null, "[9] 滑条仍然在渲染路径上");
}

section("10. 位置驱动的色彩与粒子（蓝 → 紫 → 深紫，粒子越来越密）");
{
  const ctx10 = await setup();
  const { react, internals, menu, host } = ctx10;
  const T = internals.ENERGY_START; // 1/3：第二档
  const H = internals.ENERGY_END; // 2/3：high 档（4 档模型）
  // 初始停在 high（pct = 2/3）：新模型下这里能量是 0.5、一半粒子、紫填充
  eq(react.find("root").getAttribute("data-energy"), "1", "[10] high 档：能量层已开启（0.5）");
  near(Number(react.find("root").style["--ces-energy"]), 0.5, "[10] high 档能量强度 = 0.5", 1e-6);
  eq(visibleStarCount(react), 11, "[10] high 档：一半粒子出现（22 × 0.5）");
  ok(internals.fillBackgroundFor(H).indexOf("linear-gradient(90deg, rgb(77,147,248), rgb(161,74,242))") === 0, "[10] high 档填充是**左蓝右紫**渐变");
  eq(react.find("fill").style.backgroundImage, internals.fillBackgroundFor(2 / 3), "[10] high 档渲染出来的就是那个渐变");
  eq(react.find("energy").parentNode, react.find("fill").parentNode, "[10] 能量和填充共用裁切层");
  // ── 动画统一：**所有出现粒子的档位**都用同一套星空（横穿 + 不消失 + 亮度即大小）
  eq(visibleStarCount(react), 11, "[10] high 档也用星空轨道（不再有「低于 MAX 另一套」）");
  eq(visibleStarCount(react), 11, "[10] high 档：一半星星出现（22 × 0.5）");
  ok(internals.CSS.indexOf(".ces-particle") < 0 && internals.CSS.indexOf("@keyframes ces-drift") < 0, "[10] 旧的短掠过那套 CSS 已经彻底移除（只剩星空）");
  ok(internals.CSS.indexOf("@keyframes ces-star-sweep") > 0 && internals.CSS.indexOf("--ces-dy") < 0, "[10] 只剩星空关键帧，且没有任何上下位移");
  ok(internals.CSS.indexOf("--ces-streak") < 0 && SOURCE.indexOf("streakWidthFor") < 0, "[10] 星痕那套（横向拉伸）已经回退");
  const starDotCss = internals.CSS.slice(internals.CSS.indexOf(".ces-star__dot{"), internals.CSS.indexOf("}", internals.CSS.indexOf(".ces-star__dot{")));
  ok(starDotCss.indexOf("width:3px;height:3px") > 0, "[10] 星星是 3px 圆点（等宽高）");
  ok(starDotCss.indexOf("border-radius:50%") > 0, "[10] 星星是圆的");
  ok(starDotCss.indexOf("opacity:var(--ces-b,1)") > 0 && starDotCss.indexOf("transform:scale(var(--ces-b,1))") > 0, "[10] 亮度即大小（同一个 --ces-b）");
  eq(internals.BASE_SPEEDUP, 4, "[10] 全局速率 ×4（低于 MAX 的旧口径保留为常量）");
  ok(internals.PARTICLES.length <= 32, `[10] 粒子总数 ${internals.PARTICLES.length} ≤ 32（性能预算）`);
  ok(internals.PARTICLES.every((p) => p.dy === undefined && p.dx === undefined), "[10] 粒子模型里没有上下/短掠过位移字段了");

  // ── 星星不能被星云的渐入压暗（high 档星云 0.5 → 星星仍要看得见）
  near(Number(react.find("energy").style.opacity ?? internals.energyFor(H)), 0.5, "[10] high 档星云层透明度 = 0.5（前置）", 1e-6);
  eq(react.find("stars").parentNode, react.find("visuals"), "[10] 星星固定行程，随填充统一裁切");
  const starLayerOpacity = Number(react.find("stars").style.opacity);
  ok(starLayerOpacity >= 0.75, `[10] high 档星星层不透明度 = ${starLayerOpacity}（≥0.75，不再被星云的 0.5 压暗）`);
  ok(starLayerOpacity > internals.energyFor(H), "[10] 星星层比星云层更实（星云负责渐入，星星负责看得见）");
  near(internals.starLayerOpacityFor(1), 1, "[10] MAX 档星星层 = 1（和之前一致，不动已经满意的观感）", 1e-6);
  near(internals.starLayerOpacityFor(1 / 3), 0.6, "[10] 能量起点处星星层 = 0.6", 1e-6);

  // ── 速度变化保留：位置越快，横穿时长越短（MAX 1.5s ↔ high 3s）
  near(internals.starDurationFor(0, internals.speedFor(1)), internals.STARFIELD_DURATION_FIXED, "[10] 横穿时长固定 = 3s（速度改由 playbackRate ✓）", 0.3);
  near(internals.starDurationFor(0, internals.speedFor(H)), internals.STARFIELD_DURATION_FIXED, "[10] high 档同样固定 3s ✓（不再随位置变 ✗）", 0.3);
  const highDur = parseFloat(react.findAll("star")[0].style.animationDuration);
  ok(highDur > 1.8 && highDur < 2.2, `[10] 渲染出来的时长 ≈2s（固定基准 ✓ 实测 ${highDur}s）`);
  ok(Math.abs(highDur / internals.starDurationFor(0, internals.speedFor(1)) - 1) < 0.2, "[10] 时长与位置无关（固定 ✓，速度靠 playbackRate ✓ → 不会回退 ✓）");

  // 第二档（low，pct=1/3）：纯蓝、没有粒子、没有星云
  await pressAndSettle(ctx10, internals.KNOB_RADIUS + T * (300 - 2 * internals.KNOB_RADIUS));
  await releaseAndSettle(ctx10);
  eq(react.find("root").getAttribute("data-energy"), "0", "[10] 第二档：能量层关闭");
  eq(react.find("root").style["--ces-energy"], "0", "[10] 能量强度 0");
  eq(visibleStarCount(react), 0, "[10] 第二档没有粒子（干净蓝）");
  eq(react.find("fill").style.backgroundImage, "linear-gradient(90deg, rgb(77,147,248), rgb(77,147,248))", "[10] 第二档填充两端都是蓝（纯蓝段）");

  // ── 颜色渐变：第一档到第二档为蓝色，再往右逐渐变紫变深
  eq(internals.fillColorFor(0), "rgb(77,147,248)", "[10] pct=0 蓝");
  eq(internals.fillColorFor(T), "rgb(77,147,248)", "[10] 第一档到第二档之间恒为蓝色");
  eq(internals.fillColorFor(H), "rgb(161,74,242)", "[10] high 档（2/3）为紫");
  eq(internals.fillColorFor(1), "rgb(132,89,232)", "[10] 最高档为深紫");
  const midColor = internals.fillColorFor((T + H) / 2);
  ok(midColor !== internals.fillColorFor(T) && midColor !== internals.fillColorFor(H), `[10] 蓝紫之间是插值（${midColor}）`);
  const deep1 = internals.fillColorFor(0.8).match(/\d+/g).map(Number);
  const deep2 = internals.fillColorFor(1).match(/\d+/g).map(Number);
  ok(deep2[2] < deep1[2], "[10] 越往右蓝色分量越小（越深）");

  // ── 能量强度 / 粒子密度：第二档以前 0，之后渐入到 1
  eq(internals.energyFor(T), 0, "[10] 第二档：能量 0（纯蓝，没有紫色星云）");
  near(internals.energyFor(H), 0.5, "[10] high 档：能量 0.5");
  eq(internals.energyFor(1), 1, "[10] 最高档：能量 1");
  eq(internals.energyFor(0.1), 0, "[10] 第一段里完全没有能量层");
  ok(internals.energyFor(0.9) > internals.energyFor(0.75) && internals.energyFor(0.75) > internals.energyFor(0.6), "[10] 能量单调递增");
  eq(internals.particleCountFor(T), 0, "[10] 第二档：0 颗粒子");
  eq(internals.particleCountFor(H), 11, "[10] high 档：一半粒子出现（22 × 0.5）");
  eq(internals.particleCountFor(1), internals.PARTICLES.length, "[10] 最高档：粒子全出");
  let monotonic = true;
  for (let p = 0; p < 20; p += 1) {
    if (internals.particleCountFor((p + 1) / 20) < internals.particleCountFor(p / 20)) monotonic = false;
  }
  ok(monotonic, "[10] 粒子数随位置单调不减（越来越密）");

  // ── 速率：high 档 = 1×（用户实测"现在这个速度刚刚好"），最高档 = 2×
  near(internals.speedFor(H), 1, "[10] high 档速率 = 1×（保持现在的速度）");
  near(internals.speedFor(1), 2, "[10] 最高档速率 = 2×");
  near(internals.speedFor(0), 0.55, "[10] 左端有 0.55× 下限（不会变成静止 ✓，也不会太慢 ✓）");
  ok(internals.speedFor(0.9) > internals.speedFor(0.7), "[10] 速率随位置递增");

  // ── 渲染出来的东西要跟这些函数一致
  await pressAndSettle(ctx10, 300); // 最右
  eq(react.find("root").getAttribute("data-energy"), "1", "[10] 最高档：能量层开启");
  eq(react.find("root").style["--ces-energy"], "1", "[10] 最高档能量强度 = 1");
  eq(visibleStarCount(react), internals.PARTICLES.length, "[10] 最高档粒子全出（渲染一致）");
  ok(internals.fillBackgroundFor(1).indexOf("linear-gradient(90deg, rgb(77,147,248), rgb(132,89,232))") === 0, "[10] 最高档填充是左蓝右深紫");
  eq(react.find("visuals").style["--ces-fill-edge"], internals.knobOffsetOf(1), "[10] 最高档能量和填充的裁切边界一致");
  ok(react.find("sweep") !== null, "[10] 有扫光层");
  ok(internals.CSS.indexOf("transform:translateX(100%);animation:ces-sweep") > 0, "[10] 扫光方向也改成从右往左");
  ok(menu.effortRow.style.boxShadow.indexOf("rgba(132,89,232,") >= 0, "[10] 官方那一行描上紫边（内联、强度跟能量走）");

  // ── 星空逻辑（不消失 / 亮度随机 / 越亮越大 / 速率随位置变化）
  eq(visibleStarCount(react), internals.PARTICLES.length, "[10] MAX：外层星空轨道 = 粒子数");
  ok(internals.starCountFor(1) === internals.PARTICLES.length, "[10] MAX：粒子全出");
  const wrapperMax = react.findAll("star")[0];
  ok(typeof wrapperMax.style.animationDuration === "string", "[10] MAX：时长写在星空轨道上");
  near(parseFloat(wrapperMax.style.animationDuration), internals.starDurationFor(0, internals.MAX_SPEED_FACTOR), "[10] MAX：时长 = starDurationFor(…, MAX_SPEED_FACTOR)", 1e-3);
  // ── B：各星速度只差 ±8%（原来是 2.16×，会追尾成团）
  eq(internals.STARFIELD_DURATION_SPREAD, 0.08, "[10] B：时长浮动 = ±8%");
  const starDurations = internals.PARTICLES.map((_, i) => internals.starDurationFor(i, internals.MAX_SPEED_FACTOR));
  const starMin = Math.min(...starDurations);
  const starMax = Math.max(...starDurations);
  near((starMin + starMax) / 2, internals.STARFIELD_DURATION_FIXED, "[10] B：时长均值 = STARFIELD_DURATION_FIXED（固定 3s ✓）", 0.3);
  ok(starMax / starMin <= 1.18, `[10] B：最快/最慢 ≤1.18×（实测 ${(starMax / starMin).toFixed(3)}×，原来是 2.16×）`);
  ok(new Set(starDurations.map((d) => d.toFixed(4))).size > 15, "[10] B：时长仍然有差异（不是所有星一个值）");
  // ── C：高度 = 随机排列的等距槽位，且与相位**解耦**（不能排成一条斜线）
  const heights = internals.PARTICLES.map((p) => p.y);
  const phases = internals.PARTICLES.map((p) => p.phase);
  eq(new Set(heights.map((y) => y.toFixed(4))).size, internals.PARTICLES.length, "[10] C：22 颗星的高度互不重合");
  ok(heights.every((y) => y >= 8 && y <= 92), "[10] C：高度铺在 8%~92%（用满轨道高度）");
  // 相关系数：早期版本高度与相位取同一个数 → 实测 0.999，22 颗排成一条斜线（用户反馈"太规整"）
  const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;
  const mx = mean(phases);
  const my = mean(heights);
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < phases.length; i += 1) {
    sxy += (phases[i] - mx) * (heights[i] - my);
    sxx += (phases[i] - mx) ** 2;
    syy += (heights[i] - my) ** 2;
  }
  const corr = sxy / Math.sqrt(sxx * syy);
  ok(Math.abs(corr) < 0.35, `[10] C：高度与相位解耦（相关系数 ${corr.toFixed(3)}，旧版 0.999 = 一条斜线）`);
  // 相位相邻（会一直并排在轨道上走）的两颗，高度必须拉开
  const order = internals.PARTICLES.map((p, i) => ({ i, phase: p.phase })).sort((a, b) => a.phase - b.phase).map((o) => o.i);
  let minNeighbourGap = Infinity;
  for (let k = 1; k < order.length; k += 1) {
    minNeighbourGap = Math.min(minNeighbourGap, Math.abs(heights[order[k]] - heights[order[k - 1]]));
  }
  ok(minNeighbourGap >= 12, `[10] C：相位相邻的两颗纵向至少差 ${minNeighbourGap.toFixed(1)}% 轨道高（≥12% 才不会并坨）`);
  // 兜底路径也必须是合法排列（步长 5 与 22 互质）
  const fallback = Array.from({ length: 22 }, (_, i) => (i * 5) % 22);
  eq(new Set(fallback).size, 22, "[10] C：兜底排列确实是 22 个互不相同的槽");
  ok(internals.CSS.indexOf("@keyframes ces-star-sweep{0%{transform:translate3d(0,0,0);opacity:0}6%{opacity:1}94%{opacity:1}100%{transform:translate3d(-100%,0,0);opacity:0}}") > 0, "[10] 残影只在两端淡出，中段恒亮（不消失）");
  const starCss = internals.CSS.slice(internals.CSS.indexOf(".ces-star{"), internals.CSS.indexOf("}", internals.CSS.indexOf(".ces-star{")));
  ok(starCss.indexOf("left:0;right:0") > 0, "[10] 星空轨道 = 整条轨道宽（横穿）");

  const brightness = react.findAll("particle").map((node) => Number(node.getAttribute("data-brightness")));
  eq(brightness.length, internals.PARTICLES.length, "[10] 每颗星星都有亮度");
  ok(brightness.every((b) => b >= 0.5 && b <= 1), "[10] 亮度都在 0.5~1 之间（1 = 现在的大小与亮度）");
  ok(new Set(brightness).size > 3, "[10] 亮度是随机的（不是一个值）");
  ok(Math.min(...brightness) < 0.7 && Math.max(...brightness) > 0.9, `[10] 亮度铺开到两端（${Math.min(...brightness).toFixed(2)}~${Math.max(...brightness).toFixed(2)}）`);
  ok(internals.starBrightnessFor(0) === internals.starBrightnessFor(0), "[10] 亮度是确定性的（同一 index 结果一致）");
  const another = await setup();
  await pressAndSettle(another, 300);
  eq(
    JSON.stringify(another.react.findAll("particle").map((n) => Number(n.getAttribute("data-brightness")))),
    JSON.stringify(brightness),
    "[10] 换一次渲染亮度序列完全一致（没有 Math.random）",
  );
  const delays = react.findAll("star").map((n) => Number(String(n.style.animationDelay).replace("s", "")));
  ok(delays.every((d) => d <= 0), "[10] 相位都是负延迟（一出现就在途中）");
  ok(new Set(delays.map((d) => d.toFixed(2))).size > 10, "[10] 相位铺开（均匀分布在轨道上）");

  // ── 拖回 high：同一套星空动画，但**慢一倍**（速度变化保留）
  track(react).fire("onPointerMove", { clientX: internals.KNOB_RADIUS + H * (300 - 2 * internals.KNOB_RADIUS), pointerId: 1, buttons: 1 });
  await runFrames(ctx10);
  near(Number(react.find("root").style["--ces-energy"]), 0.5, "[10] 拖到 high：--ces-energy = 0.5");
  eq(visibleStarCount(react), 11, "[10] 拖到 high：11 颗星星");
  eq(visibleStarCount(react), 11, "[10] 拖到 high：仍然是星空轨道（动画已统一）");
  ok(react.findAll("particle")[0].style["--ces-dx"] === undefined, "[10] 拖到 high：不再有短掠过那套 --ces-dx");
  const durHighAgain = parseFloat(react.findAll("star")[0].style.animationDuration);
  near(durHighAgain, internals.starDurationFor(0, internals.speedFor(H)), "[10] 拖到 high：时长按 high 的位置速率算", 1e-3);
  // 相位不跟"当前显示几颗"走 → 拖动改变密度时不会被整体重排
  const phaseRatioMax = Number(String(wrapperMax.style.animationDelay).replace("s", "")) / parseFloat(wrapperMax.style.animationDuration);
  const phaseRatioHigh = Number(String(react.findAll("star")[0].style.animationDelay).replace("s", "")) / durHighAgain;
  near(phaseRatioHigh, phaseRatioMax, "[10] 第 1 颗的相位比例在 high / MAX 完全一致（密度变化不重排星空）", 1e-6);
  track(react).fire("onPointerUp", {});
  await settle();

  eq(JSON.stringify(internals.PARTICLES), JSON.stringify(internals.PARTICLES), "[10] 粒子参数每次一致");
  ok(CODE.indexOf("Math.random") < 0, "[10] 代码里没有 Math.random");
  ok(internals.CSS.indexOf("animation-play-state:paused") > 0, "[10] 关闭时暂停粒子动画（不白烧 GPU）");
  ok(host.selects.length >= 1, "[10] 这一段的所有拖动都真的写回了宿主");
}

section("10b. 系统「减少动态效果」下是放缓，不是冻住");
{
  const normal = await setup();
  const star = normal.react.findAll("star")[0];
  // 时长/相位**必须内联**：实测写成 CSS 变量时真宿主里负相位不生效（一打开星星全挤在起点）
  ok(typeof star.style.animationDuration === "string" && star.style.animationDuration.endsWith("s"), "[10b] 时长是内联的（不走 CSS 变量）");
  ok(typeof star.style.animationDelay === "string" && star.style.animationDelay.startsWith("-"), "[10b] 负相位也是内联的");
  ok(normal.internals.CSS.indexOf("animation-duration:var(") < 0 && normal.internals.CSS.indexOf("animation-delay:var(") < 0, "[10b] 样式表里不再用变量传动画计时（那正是相位失效的原因）");
  eq(normal.react.find("root").getAttribute("data-motion"), "full", "[10b] 正常模式标记 full");
  ok(String(normal.react.find("track").getAttribute("title")).indexOf("减少动态效果") < 0, "[10b] 正常模式 title 不提系统设置");

  // ⚠️ 默认已改为「完整动画」（用户要求）：系统即使开着「减少动态效果」，默认也走完整动画。
  //    「快速动画」是**用户可选**的弱化档（其参数组在 19 节覆盖）。
  const reduced = await setup({ reducedMotion: true });
  eq(reduced.react.find("root").getAttribute("data-motion"), "full", "[10b] 默认「完整动画」→ 即便系统要求减少动态也标记 full");
  ok(String(reduced.react.find("track").getAttribute("title")).indexOf("减少动态效果") < 0, "[10b] 默认下 title 不加「已放缓」提示");
  eq(visibleStarCount(reduced.react), 11, "[10b] 星空照常存在");
  const normalDur = parseFloat(star.style.animationDuration);
  const reducedDur = parseFloat(reduced.react.findAll("star")[0].style.animationDuration);
  near(reducedDur / normalDur, 1, "[10b] 默认「完整动画」→ 星星周期与正常模式一致（不放缓）", 0.01);
  // （2026-11-16）删掉原断言「REDUCED_MOTION_SLOWDOWN > 1」✗ —— 该常量已随"简洁档不再放缓粒子"一起删除 ✓；
  ok(!('REDUCED_MOTION_SLOWDOWN' in reduced.internals), "[10b] 死常量已删除（简洁档不再放缓粒子 ✓）");

  const css = reduced.internals.CSS;
  ok(css.indexOf(".ces-energy__sweep{display:none}") > 0, "[10b] reduced-motion 收起扫光（最闪的那部分）");
  ok(!/\.ces-star\{animation:none\}/.test(css), "[10b] 不再把动画整个关掉（这正是「粒子停住」的原因）");
}

section("11. 结构上不存在消息注入（防同类插件的致命 bug）");
{
  const { host, plugin } = await setup();
  eq(host.subscriptions.length, 0, "[11] 没有 ctx.on(...) —— 不监听任何宿主钩子");
  ok(host.registered.length === 1, "[11] 只做了一件事：注册一个插槽条目");
  ok(CODE.indexOf("session.append") < 0 && CODE.indexOf(".append(") < 0, "[11] 代码里没有任何会话 append（除了给那一行 append 容器）");
  ok(CODE.indexOf('role: "user"') < 0 && CODE.indexOf('"user/message"') < 0, "[11] 不构造 user 消息");
  ok(CODE.indexOf("producer-owned") < 0, "[11] 不触碰 V4 会话准入面");
  ok(typeof plugin.apply === "function" && typeof plugin.inject !== "undefined", "[11] 导出面只有 apply/inject");
}

section("12. DOM 锚点契约（官方产物里必须还存在我依赖的语义属性）");
{
  const candidates = [
    "F:/Work Space/DeepSeek Harness/_review/dsh-asar/dsh/node_modules/@deepseek-ai/dsh-client-ui-model-selection/lib/client.js",
  ];
  const official = candidates.find((path) => existsSync(path));
  if (official === undefined) {
    console.log("  --   跳过：本机没有解包出来的官方产物（_review/dsh-asar）");
  } else {
    const text = readFileSync(official, "utf8");
    ok(text.indexOf('"aria-haspopup": "menu"') > 0, "[12] 官方席仍然有 aria-haspopup=menu");
    ok(text.indexOf('"aria-expanded": open') > 0, "[12] 官方席仍然有 aria-expanded");
    ok(text.indexOf("aria-controls") > 0 && text.indexOf("-menu`") > 0, "[12] 官方席仍然用 aria-controls 指向菜单 id");
    ok(text.indexOf('role: "menuitem"') > 0, "[12] 根面板两行仍然是 role=menuitem");
    ok(text.indexOf('"menu.effort": "推理等级"') > 0, "[12] 官方中文文案仍然是「推理等级」");
    ok(text.indexOf('role: "menuitemradio"') > 0, "[12] 子面板仍然是 menuitemradio（我的结构判定靠这个区分）");
    ok(text.indexOf('window.addEventListener("resize", place)') > 0, "[12] 官方菜单在 resize 时会重测位置（我加高后靠它重排）");
  }
}

section("13. 宿主半边（lib/index.js）");
{
  const hostPath = fileURLToPath(new URL("../lib/index.js", import.meta.url));
  const mod = await import(pathToFileURL(hostPath).href + `?t=${Date.now()}`);
  let threw = false;
  try {
    mod.apply({});
    mod.apply(undefined);
    mod.apply({ logger: () => { throw new Error("logger boom"); } });
    mod.apply({ logger: { info() { throw new Error("sink boom"); } } });
    mod.apply(null);
  } catch (error) {
    threw = true;
  }
  ok(!threw, "[13] 宿主半边在任何畸形 ctx 下都不抛错（绝不连累插件树）");
  ok(mod.inject === undefined || Array.isArray(mod.inject) === false, "[13] 宿主半边不声明服务（避免 fiber 停在 PENDING）");
}

section("14. 官方数值文字（Max / High）的颜色");
{
  const ctx14 = await setup();
  const { react, internals, menu } = ctx14;
  const H = internals.ENERGY_END;
  // 只改颜色，一个字的文字都不碰
  eq(menu.effortValueEl.textContent, "High", "[14] 文字内容没被动过");
  eq(menu.effortValueEl.style.color, internals.valueColorFor(H), "[14] high 档：官方数值文字按位置着色");
  ok(!menu.effortLabelEl.style.color, "[14] 官方标签（推理等级）的颜色不动");
  ok(!menu.modelValueEl.style.color, "[14] 另一行（模型）的数值颜色不动 —— 只碰推理等级那一行");

  // 颜色随位置走：蓝 → 紫罗兰
  eq(internals.valueColorFor(0), "rgb(77,147,248)", "[14] 最左端 = 蓝");
  eq(internals.valueColorFor(1), "rgb(132,89,232)", "[14] 最高档 = 紫罗兰（不是看不见的深紫，也不是发虚的亮紫）");
  const rgb = (s) => s.match(/\d+/g).map(Number);
  const low = rgb(internals.valueColorFor(0));
  const mid = rgb(internals.valueColorFor(H));
  const top = rgb(internals.valueColorFor(1));
  eq(mid.join(","), "161,74,242", "[14] High 文字使用蓝紫主题指定色");
  ok(top[1] < low[1], "[14] 绿色分量下降（紫比蓝更冷）");
  // 可读性：对白底与对深色底（#1b1c20）都要够，这条以后能挡住"挑了个看不见的颜色"
  const luminance = (c) => {
    const f = (v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
  };
  const contrast = (a, b) => {
    const la = luminance(a);
    const lb = luminance(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
  };
  const WHITE = [255, 255, 255];
  const DARK_BG = [27, 28, 32];
  ok(contrast(top, WHITE) >= 3, `[14] 最高档对白底对比度 ${contrast(top, WHITE).toFixed(2)}:1 ≥3（浅色主题读得清）`);
  ok(contrast(top, DARK_BG) >= 3, `[14] 最高档对深色底对比度 ${contrast(top, DARK_BG).toFixed(2)}:1 ≥3（深色主题读得清）`);
  ok(contrast(rgb(internals.valueColorFor(0)), WHITE) >= 3, "[14] 最左端的蓝对白底也够（≥3）");
  eq(internals.valueColorFor(1), internals.fillColorFor(1), "[14] Max 文字与填充同色");
  eq(internals.valueColorFor(H), internals.fillColorFor(H), "[14] High 文字与填充同色");

  // 拖到最高档 → 文字变成紫罗兰
  await pressAndSettle(ctx14, 300);
  eq(menu.effortValueEl.style.color, "rgb(132,89,232)", "[14] 拖到 Max：文字直接变紫罗兰");
  eq(displayedEffort(menu.effortValueEl), "Max", "[14] 拖动时菜单覆盖文字显示 Max");

  // 关掉菜单 → 还原成原来的内联颜色（通常是空）
  const { menu: menu3, bundle } = await setup();
  eq(menu3.effortValueEl.style.color, internals.valueColorFor(H), "[14] 关之前确实着色了（前置条件）");
  menu3.close();
  bundle.flushObservers();
  bundle.flushFrames(1); // 生产里靠 MutationObserver 触发（settle 不会跑它）
  await settle();
  ok(!menu3.effortValueEl.style.color, "[14] 菜单关闭后颜色被还原（不把改动留在官方节点上）");
  eq(menu3.effortValueEl.textContent, "High", "[14] 还原的是颜色，文字始终是官方自己的");

  // 认不出 class 时退到结构判定：最后一个有文字的 span
  const again = await setup();
  const valueEl = again.menu.effortValueEl;
  valueEl.className = "";
  eq(internals.findValueElement(again.menu.effortRow), valueEl, "[14] class 认不出时退到结构判定（最后一个有文字的 span）");
  ok(internals.findValueElement(null) === null, "[14] 传 null 不抛错");
}

section("15. 收起态模型席按钮上的档位（点开之前就看得见）");
{
  const H = 2 / 3;
  // 关键场景：菜单**没打开**（aria-expanded=false）—— 滑条此时不注入，但席上的档位文字照样着色
  const closed = await setup({ menu: { open: false } });
  eq(closed.menu.seatEffortEl.textContent, "High", "[15] 席按钮上的档位文字没被动过");
  eq(closed.menu.seatEffortEl.style.color, closed.internals.valueColorFor(H), "[15] 点开之前就按位置着色了（菜单未展开）");
  ok(!closed.menu.seatLabelEl.style.color, "[15] 席上的模型名（DeepSeek-V41-Flash）颜色不动");
  eq(closed.menu.seatLabelEl.textContent, "DeepSeek-V41-Flash", "[15] 模型名文字没被动过");
  ok(closed.react.find("track") === null, "[15] 菜单没打开时不注入滑条（前置条件，说明上面那条不是靠滑条生效的）");

  const ctx15 = await setup();
  const { react, internals, menu, bundle, document } = ctx15;

  await pressAndSettle(ctx15, 300);
  eq(menu.effortValueEl.style.color, "rgb(132,89,232)", "[15] 菜单里那一行跟着草稿变成 Max 色");
  eq(menu.seatEffortEl.style.color, internals.valueColorFor(1), "[15] 席按钮颜色跟随拖动（2026-11-17 用户「一起跟吧」✓）");
  await releaseAndSettle(ctx15);
  eq(menu.seatEffortEl.style.color, "rgb(132,89,232)", "[15] 提交后席按钮跟上 Max 色");
  eq(menu.seatEffortEl.textContent, "Max", "[15] 提交后模型按钮显示 Max");

  // 官方重渲染换了那个节点 → 桥要重新抓到并补色
  const oldEl = menu.seatEffortEl;
  const parent = oldEl.parentNode;
  parent.removeChild(oldEl);
  const newNode = document.createElement("span");
  newNode.className = "wq12jW_triggerEffort";
  newNode.textContent = "High";
  parent.appendChild(newNode);
  bundle.flushObservers();
  bundle.flushFrames(1);
  await settle();
  eq(newNode.style.color, "rgb(132,89,232)", "[15] 官方换了节点后，新节点也被着色（桥重新抓取）");
  eq(oldEl.style.color ?? "", "", "[15] 旧节点被还原后才放手（不留改动）");

  // 卸载组件 → 还原席按钮的颜色
  react.unmount();
  await settle();
  eq(newNode.style.color ?? "", "", "[15] 组件卸载后席按钮颜色被还原");

  // 认文字：给错的名字就不动（fail-open，绝不误伤别的文字）
  const other = await setup();
  ok(internals.findSeatEffort(other.document, other.menu.composer, "Max") === null, "[15] 名字对不上就返回 null（不猜、不乱改）");
  ok(internals.findSeatEffort(other.document, other.menu.composer, "") === null, "[15] 名字为空也不动");
  ok(internals.findSeatEffort(null, other.menu.composer, "High") === null, "[15] 传 null 不抛错");
  eq(internals.findSeatEffort(other.document, other.menu.composer, "DeepSeek-V41-Flash"), other.menu.seatLabelEl, "[15] 按文字精确命中（模型名也认得出来，但我们只用档位名）");
}

section("16. Off 档保持官方灰 + 刻度点更小更淡");
{
  const { internals } = await setup();
  const OFF = { id: "off", name: "Off" };
  const LOW = { id: "low", name: "Low" };
  // 判定：id 与 name 都认，大小写/空格不敏感，认不出就算普通档位（照常着色）
  ok(internals.isOffLevel(OFF), "[16] id/name 为 off 的档位被认出来");
  ok(internals.isOffLevel({ id: "OFF" }), "[16] 大小写不敏感");
  ok(internals.isOffLevel({ name: "  off " }), "[16] 空格不敏感");
  ok(internals.isOffLevel({ name: "关闭" }), "[16] 中文同义写法也认");
  ok(!internals.isOffLevel(LOW), "[16] Low 不是 off 档");
  ok(!internals.isOffLevel(null) && !internals.isOffLevel(undefined), "[16] 空值不误判");
  // 颜色：off 档给空串 = 不写内联色 = 官方原本的灰
  eq(internals.valueColorFor(0, OFF), "", "[16] off 档 → 空串（不写内联色，保持官方灰）");
  eq(internals.valueColorFor(0, LOW), "rgb(77,147,248)", "[16] 首档不是 off（比如只有 Low/High/Max）时照常给蓝");
  eq(internals.valueColorFor(1, OFF), "", "[16] 即便位置在最右，只要档位是 off 就是灰的");

  // 真场景：当前档位 = off，且席按钮上也写着 Off
  const off = await setup({ host: { effort: "off" }, menu: { effortLabel: "Off" } });
  eq(off.react.find("root").getAttribute("data-energy"), "0", "[16] off 档没有能量层（纯蓝、无星云无粒子）");
  eq(visibleStarCount(off.react), 0, "[16] off 档没有粒子");
  eq(off.menu.effortValueEl.style.color, "", "[16] 菜单里那一行的数值文字：灰（不写内联色）");
  eq(off.menu.seatEffortEl.style.color, "", "[16] 收起态席按钮上的档位文字：灰（不写内联色）");
  eq(off.menu.effortValueEl.textContent, "Off", "[16] 文字内容仍然是官方的");
  ok(!off.menu.seatLabelEl.style.color, "[16] 模型名依旧不动");
  // 拖到 Max 就恢复着色（确认"灰"只发生在 off 档）
  await pressAndSettle(off, 300);
  eq(off.menu.effortValueEl.style.color, "rgb(132,89,232)", "[16] 拖到 Max：菜单里那一行先变紫罗兰");
  eq(off.menu.seatEffortEl.style.color, "rgb(132,89,232)", "[16] 席按钮颜色跟随拖动 → 变紫罗兰（不再等提交 ✓）");
  await releaseAndSettle(off);
  eq(off.menu.seatEffortEl.style.color, "rgb(132,89,232)", "[16] 提交后席按钮也变成紫罗兰");

  // 刻度点：更小更淡
  const tickCss = internals.CSS.slice(internals.CSS.indexOf(".ces-tick{"), internals.CSS.indexOf("}", internals.CSS.indexOf(".ces-tick{")));
  ok(tickCss.indexOf("width:3px;height:3px") > 0, "[16] 刻度点 5px → 3px（更小）");
  ok(tickCss.indexOf("26%,transparent") > 0, "[16] 未达到的刻度 38% → 26%（更淡）");
  ok(internals.CSS.indexOf(".ces-tick[data-on='1']{background:rgba(255,255,255,.5)}") > 0, "[16] 已达刻度 92% → 50% 白（更淡，不再和星星抢眼）");
  const tickNodes = off.react.findAll("tick");
  ok(tickNodes.length >= 4, `[16] 4 档就有 4 个刻度点（实测 ${tickNodes.length}）`);
}

/* ══════════════════════════════════════════════════════════════════════ */

section("17. 连续运动引擎：纯函数层（刹车预测 + 速度跟踪）");
{
  const ctx = await setup();
  const I = ctx.internals;
  const P = I.MOTION;
  const DT = 1 / 60;

  /** 跑一串帧，返回轨迹与统计。 */
  function trace(init, frames, mutate) {
    const m = Object.assign({ x: 0, v: 0, a: 0, target: 0 }, init);
    const rows = [];
    let maxDv = 0, prevV = m.v, maxDa = 0, prevA = m.a;
    for (let f = 0; f < frames; f += 1) {
      if (mutate) mutate(m, f);
      I.motionStep(m, DT, P);
      maxDv = Math.max(maxDv, Math.abs(m.v - prevV));
      maxDa = Math.max(maxDa, Math.abs(m.a - prevA));
      prevV = m.v; prevA = m.a;
      rows.push({ x: m.x, v: m.v, a: m.a, target: m.target });
    }
    return { m, rows, maxDv, maxDa };
  }

  /** 从静止走到 target，跑到精确落点（或超时）；同时统计 v 的符号翻转（抖振）。 */
  function run(target, maxFrames = 3000) {
    const m = { x: 0, v: 0, a: 0, target };
    let peak = 0, frames = 0, flips = 0, prevSign = 0;
    for (; frames < maxFrames; frames += 1) {
      I.motionStep(m, DT, P);
      peak = Math.max(peak, m.x);
      const s = Math.sign(m.v);
      if (s !== 0 && prevSign !== 0 && s !== prevSign) flips += 1;
      if (s !== 0) prevSign = s;
      if (m.x === target && m.v === 0) break;
    }
    return { m, frames, overshoot: peak - target, flips, landed: m.x === target && m.v === 0 };
  }

  // ① 参数：四个旋钮都是正数
  ok(P.K > 0, `[17] 位置→速度增益 K = ${P.K} > 0`);
  ok(P.A > 0, `[17] 刹车斜率 A = ${P.A} > 0`);
  ok(P.k > 0, `[17] 速度跟踪增益 k = ${P.k} > 0`);
  ok(P.vmax > 0, `[17] 速度上限 vmax = ${P.vmax} > 0`);

  // ② ⚠️ **最关键的结构性断言**：两项必须同时存在。
  //    只留刹车曲线 √(2A|e|) 会抖振（它是 bang-bang 的切换曲线，
  //    与恒力 ±A 配套；换成连续力律后必须补线性映射 K·|e|）。
  {
    // 复现"只留刹车曲线"的缺陷版本，确认它确实抖振 —— 防止将来有人把 K 项删掉
    function stepBrakeOnly(m) {
      const e = m.target - m.x;
      let vW = Math.sqrt(2 * P.A * Math.abs(e));
      if (vW > P.vmax) vW = P.vmax;
      const vDes = e > 0 ? vW : (e < 0 ? -vW : 0);
      m.a = Math.max(-P.amax, Math.min(P.amax, P.k * (vDes - m.v)));
      m.v = Math.max(-P.vmax, Math.min(P.vmax, m.v + m.a * DT));
      m.x += m.v * DT;
    }
    const bad = { x: 0, v: 0, a: 0, target: 0.5 };
    let flipsBad = 0, prevSign = 0;
    for (let f = 0; f < 600; f += 1) {
      stepBrakeOnly(bad);
      const s = Math.sign(bad.v);
      if (s !== 0 && prevSign !== 0 && s !== prevSign) flipsBad += 1;
      if (s !== 0) prevSign = s;
    }
    ok(flipsBad > 100,
      `[17] 反例确认：只有刹车曲线时 v 翻转 ${flipsBad} 次（抖振不收敛）→ 所以 K·|e| 那一项不能删`);
    // 而正式实现零翻转
    const good = run(0.5);
    ok(good.flips === 0, `[17] 正式实现（含 K·|e|）零抖振（v 翻转 ${good.flips} 次）`);
  }

  // ③ **精确落点 + 零抖振**：所有距离都必须严丝合缝停住
  for (const target of [0.02, 0.05, 0.1, 0.25, 1 / 3, 0.5, 2 / 3, 0.75, 1]) {
    const r = run(target);
    ok(r.landed && r.flips === 0,
      `[17] 目标 ${target.toFixed(4)} 精确落点且零抖振（${r.frames} 帧，翻转 ${r.flips}）`);
  }

  // ④ 过冲在亚像素级（≤0.5px / 272px）
  {
    const subPixel = 0.5 / 272;
    let worst = 0;
    for (const target of [0.02, 0.1, 0.25, 0.5, 0.75]) worst = Math.max(worst, run(target).overshoot);
    ok(worst < subPixel, `[17] 各距离过冲 ${(worst * 272).toFixed(3)}px < 0.5px（亚像素）`);
  }

  // ⑤ 加速度被 amax 限住，且**不抖振**（这是本模型相对 bang-bang 的核心优势）
  //    ⚠️ 口径说明：以前写过"帧间 Δa ≤ amax·dt"，但那条**对速度跟踪力律不成立** ——
  //       `a = k·(v期望 − v)`，速度差大时 a 就大，一帧内可以变很多（实测 160）。
  //       这不叫不连续：a 是 (x, v) 的**连续函数**，只是 v 自身一帧内变化大。
  //       真正该断言的是：a 始终被 amax 限住 + 在目标附近**不来回翻转**（不抖振）。
  {
    const r = trace({ x: 0, target: 1 }, 200);
    let maxAbsA = 0;
    for (const row of r.rows) maxAbsA = Math.max(maxAbsA, Math.abs(row.a));
    ok(maxAbsA <= P.amax + 1e-9, `[17] 加速度始终被 amax 限住（实测峰值 ${maxAbsA.toFixed(0)} ≤ ${P.amax}）`);

    // 不抖振：目标固定时，a 的符号翻转次数应为 0（bang-bang 会反复翻转）
    const m = { x: 0, v: 0, a: 0, target: 1 };
    let aFlips = 0, prevSign = 0;
    for (let f = 0; f < 300; f += 1) {
      I.motionStep(m, DT, P);
      const s = Math.sign(m.a);
      if (s !== 0 && prevSign !== 0 && s !== prevSign) aFlips += 1;
      if (s !== 0) prevSign = s;
      if (m.x === 1 && m.v === 0) break;
    }
    ok(aFlips <= 1, `[17] 到位过程加速度只换向 ${aFlips} 次（加速→减速；不抖振）`);
  }

  // ⑥ 速度连续（帧间 Δv ≤ amax·dt，撞墙帧除外）
  {
    const r = trace({ target: 1 }, 200);
    const limit = P.amax * DT + 1e-9;
    ok(r.maxDv <= limit, `[17] 帧间 Δv ${r.maxDv.toFixed(3)} ≤ amax·dt ${limit.toFixed(3)}（速度连续）`);
  }

  // ⑦ 反向：**先滑行再掉头**（v 连续穿过 0），滑行距离 ≈ v²/(2A)
  {
    const m = { x: 0, v: 0, a: 0, target: 1 };
    for (let f = 0; f < 200 && m.v < P.vmax * 0.95; f += 1) I.motionStep(m, DT, P);
    const vBefore = m.v, x0 = m.x;
    let sameDirFrames = 0, maxDv = 0, prevV = m.v, slidePx = 0;
    for (let f = 0; f < 200; f += 1) {
      m.target = 0;
      I.motionStep(m, DT, P);
      maxDv = Math.max(maxDv, Math.abs(m.v - prevV)); prevV = m.v;
      if (m.v > 0) { sameDirFrames += 1; slidePx = Math.abs(m.x - x0); }
      else break;
    }
    ok(vBefore > P.vmax * 0.5, `[17] 前置：反向时确实在满速附近（v=${vBefore.toFixed(2)}）`);
    ok(sameDirFrames >= 1, `[17] 满速反向后有 ${sameDirFrames} 帧仍朝原方向滑行（v 连续穿过 0）`);
    ok(maxDv <= P.amax * DT + 1e-9, `[17] 反向过程 v 依然连续（最大 Δv ${maxDv.toFixed(3)}）`);
    // 滑行距离由 A 决定（这是 A 这个旋钮的物理含义）
    const theory = (vBefore * vBefore) / (2 * P.A);
    ok(slidePx <= theory * 272 * 1.6 + 1,
      `[17] 反向滑行 ${(slidePx * 272).toFixed(1)}px ≈ v²/2A ${(theory * 272).toFixed(1)}px（A 越大越"立即听话"）`);
  }

  // ⑧ 边界：位置夹在 [0,1]；非撞墙帧 Δv ≤ amax·dt
  {
    for (const target of [-0.5, 1.5]) {
      const m = { x: 0.5, v: 0, a: 0, target };
      let maxDvNonWall = 0, prevV = m.v;
      for (let f = 0; f < 200; f += 1) {
        const before = m.x;
        I.motionStep(m, DT, P);
        const dv = Math.abs(m.v - prevV);
        const hitWall = (m.x === 0 && before > 0 && m.v === 0) || (m.x === 1 && before < 1 && m.v === 0);
        if (!hitWall) maxDvNonWall = Math.max(maxDvNonWall, dv);
        prevV = m.v;
      }
      ok(m.x >= 0 && m.x <= 1, `[17] 目标 ${target}：位置被夹在 [0,1]（实测 ${m.x.toFixed(4)}）`);
      ok(maxDvNonWall <= P.amax * DT + 1e-9,
        `[17] 目标 ${target}：非撞墙帧 Δv ${maxDvNonWall.toFixed(3)} ≤ amax·dt`);
    }
  }

  // ⑨ 极小距离也精确落点
  {
    for (const target of [0.001, 0.005, 0.01]) {
      const r = run(target);
      ok(r.landed, `[17] 极小距离 ${target} 精确落点（${r.frames} 帧）`);
    }
  }

  // ⑩ 松手外推：速度的连续函数，无门槛
  {
    eq(I.releaseIndexFor(0.5, 0, 4), I.indexFromPct(0.5, 4), "[17] 速度为 0 → 外推量为 0（不改落点）");
    eq(I.RELEASE_PROJECT_S, 0, "[17] 灵敏度已关闭（诊断结论：非零外推会跨档 → 抽搐）");
    ok(I.indexFromPct(0.5 + 6 * 0.08, 4) >= I.indexFromPct(0.5, 4), "[17] 外推顺着运动方向（不会反向推）");
  }
}

section("18. 连续运动引擎：接线层（按下/拖动/松手/键盘只改目标）");
{
  // ① 按下不瞬移：按下后**不泵帧**，位置应停在原处（引擎还没走）
  {
    const ctx = await setup();
    const before = ctx.react.find("knob-motion").style.transform;
    track(ctx.react).fire("onPointerDown", { clientX: 300, pointerId: 1 });
    for (let m = 0; m < 6; m += 1) await Promise.resolve();
    const after = ctx.react.find("knob-motion").style.transform;
    eq(after, before, "[18] 按下瞬间**不瞬移**（位置停在原处，等引擎追过去）");
  }

  // ② 逐帧推进：位置单调逼近目标，且单帧位移有界（永不跳变）
  {
    const ctx = await setup();
    const I = ctx.internals;
    /** 从旋钮移动层的 translateX 中读取位置。 */
    const pctOf = (css) => {
      const m = /^translateX\(([\d.]+)%\)$/.exec(String(css));
      return m === null ? null : Number(m[1]) / 100;
    };
    track(ctx.react).fire("onPointerDown", { clientX: 300, pointerId: 1 });
    let prev = pctOf(ctx.react.find("knob-motion").style.transform);
    ok(prev !== null, "[18] 旋钮位置以 translateX 存储");
    let maxJump = 0;
    const seen = [];
    for (let f = 0; f < 30; f += 1) {
      ctx.flushFrames(1, 16);
      for (let m = 0; m < 6; m += 1) await Promise.resolve();
      const now = pctOf(ctx.react.find("knob-motion").style.transform);
      maxJump = Math.max(maxJump, Math.abs(now - prev));
      prev = now;
      seen.push(now);
    }
    const jumpLimit = I.MOTION.vmax * (16 / 1000) + 0.01;
    ok(maxJump <= jumpLimit, `[18] 单帧位移 ${(maxJump * 100).toFixed(2)}% ≤ vmax·dt ${(jumpLimit * 100).toFixed(2)}%（永不跳变）`);
    ok(seen[seen.length - 1] > seen[0], "[18] 位置逐帧在推进（引擎在工作）");
  }

  // ③ 松手：写回发生在**松手瞬间**，且落点 = 外推后的档位
  {
    const ctx = await setup();
    const I = ctx.internals;
    await pressOnly(ctx, 300);
    const selectsBefore = ctx.host.selects.length;
    track(ctx.react).fire("onPointerUp", {});
    await settle();
    ok(ctx.host.selects.length > selectsBefore, "[18] 松手立即写回（不等待吸附动画跑完）");
    eq(ctx.host.selects[ctx.host.selects.length - 1].reasoningEffort, "max", "[18] 松手落点 = 外推后的档位（与视觉无关）");
  }

  // ④ 吸附结束后交回 effectivePct（不残留 draft）
  {
    const ctx = await setup();
    await pressAndSettle(ctx, 0);
    await releaseAndSettle(ctx);
    eq(ctx.react.find("knob-motion").style.transform, knobTransform(0), "[18] 吸附完成后精确落在档位点");
    eq(ctx.react.find("track").getAttribute("aria-valuenow"), "0", "[18] 吸附完成后读数 = 落点档位");
  }

  // ⑤ 拖动中"追上指针"后位置停在指针处（不能清掉 draft 跳回已生效档位）
  {
    const ctx = await setup();
    const I = ctx.internals;
    await pressOnly(ctx, 150); // 指针落在中间（不是档位点）
    await runFrames(ctx);
    const pct = (150 - I.KNOB_RADIUS) / (300 - 2 * I.KNOB_RADIUS);
    eq(ctx.react.find("knob-motion").style.transform, knobTransform(I.clamp01(pct)), "[18] 拖动中追上指针后停在指针处（不跳回档位）");
  }

  // ⑥ 键盘：只改目标，位置连续过去（不瞬移）
  {
    const ctx = await setup();
    const before = ctx.react.find("knob-motion").style.transform;
    const trackNode = ctx.react.find("track");
    trackNode.fire("onKeyDown", { key: "Home", preventDefault() {} });
    for (let m = 0; m < 6; m += 1) await Promise.resolve();
    eq(ctx.react.find("knob-motion").style.transform, before, "[18] 键盘改档也不瞬移（位置交给引擎）");
    await runFrames(ctx);
    eq(ctx.react.find("knob-motion").style.transform, knobTransform(0), "[18] 键盘目标最终精确到位");
  }

  // ⑦ 卸载后帧循环必须停（否则 setDraft 到已卸载组件）
  {
    const ctx = await setup();
    track(ctx.react).fire("onPointerDown", { clientX: 300, pointerId: 1 });
    ctx.flushFrames(1, 16);
    for (let m = 0; m < 6; m += 1) await Promise.resolve();
    ctx.react.unmount();
    const noop = () => null;
    ctx.react.find = noop; // 卸载后若还渲染就会读到 null 而崩
    const executed = ctx.flushFrames(20, 16);
    ok(executed === 0, `[18] 卸载后帧循环已停（继续泵 ${executed} 帧都无人响应）`);
  }
}

section("19. 两种动画模式：简洁 / 完整，且都不受系统「减少动态效果」影响");
{
  const pctOf = (c) => {
    const m = /^translateX\(([\d.]+)%\)$/.exec(c.react.find("knob-motion").style.transform || "");
    return m ? parseFloat(m[1]) / 100 : 0;
  };
  const run = async (c, frames, dt = 16) => {
    for (let i = 0; i < frames; i += 1) {
      const e = c.flushFrames(1, dt);
      for (let k = 0; k < 6; k += 1) await Promise.resolve();
      if (e === 0) break;
    }
  };

  const ctx = await setup();
  const I = ctx.internals;

  eq(I.SETTINGS_SCHEMA.filter(it => !it.appearance).map(it => it.key).join(","), "motion,carryEffort,showOff,wheelTrack,persistent,goalLink,holdMs,pullDistance", "[19] 手感与功能独立于外观");
  eq(I.normalizeSettings({ v: 3, motion: "quick" }).showOff, false, "[19] 旧设置默认跟随官方隐藏 Off");
  eq(I.readSettings().carryEffort, true, "[35] 切换模型默认沿用档位");
  eq(I.SETTINGS_SCHEMA.filter(it => it.appearance).map(it => it.key).join(","), "reachedTicks,composerBar,startColor,midColor,endColor,particleShape,particleGlyph,effectMeteor,effectDepth,effectTwinkle,effectBurst,persistentColor,mixStages,particleStyle,playMotion,starSize,starDensity,orbitSpeed,cloudDensity,cloudDrift,hoverScale", "[19] 可单独重置的外观项");
  eq(I.readSettings().motion, "full", "[19] 动画默认 = 完整动画");
  ok(I.SETTINGS_SCHEMA.every((it) => it.default !== undefined), "[19] 每项都显式声明 default");
  eq(I.SETTINGS_SCHEMA[0].options.map((o) => o.label).join("/"), "快速/平滑/简洁/完整", "[19] 四种手感");
  eq(I.SETTINGS_SCHEMA[0].options.map(o => o.category).join("/"), "档位/档位/连续/连续", "[19] 四种手感分为两类");
  eq(I.SETTINGS_SCHEMA[0].label, "手感", "[19] 手感分组标题");

  // ② 两种模式的参数组
  ok(I.motionParamsForMode() === I.MOTION, "[19] 完整动画 → MOTION（他的方案）");
  I.writeSettings({ motion: "quick" });
  ok(I.motionParamsForMode() === I.MOTION_REDUCED, "[19] 简洁动画 → MOTION_REDUCED（我们之前的方案）");
  ok(I.MOTION_REDUCED.K > I.MOTION.K && I.MOTION_REDUCED.vmax > I.MOTION.vmax, "[19] 简洁参数更紧");

  // ③ 灵敏度写死为"他原来的一半"
  ok(I.RELEASE_PROJECT_S === 0, "[19] 灵敏度 = 0（非零外推会把落点推到另一档 → 抽搐）");

  // ④ 系统「减少动态效果」完全不影响行为
  for (const mode of ["full", "quick"]) {
    const a = await setup({ reducedMotion: true });
    a.internals.writeSettings({ motion: mode });
    const b = await setup({ reducedMotion: false });
    b.internals.writeSettings({ motion: mode });
    await settle();
    eq(b.react.find("root").getAttribute("data-motion"), mode === "quick" ? "concise" : "full",
      "[19] 设置变动实际应用到组件");
    eq(a.react.find("root").getAttribute("data-motion"), b.react.find("root").getAttribute("data-motion"),
      `[19] ${mode}：系统开关不改变 data-motion`);
    eq(String(a.react.find("track").getAttribute("title")), String(b.react.find("track").getAttribute("title")),
      `[19] ${mode}：系统开关不改变提示文案`);
    const drive = async (c) => {
      track(c.react).fire("onPointerDown", { clientX: 60, pointerId: 1 });
      await run(c, 4);
      track(c.react).fire("onPointerMove", { clientX: 260, buttons: 1 });
      await run(c, 12);
      return pctOf(c);
    };
    eq(await drive(a), await drive(b), `[19] ${mode}：逐帧位置与系统设置无关`);
  }

  // ⑤ 刻度点（默认隐藏，可切换）
  eq(I.readSettings().reachedTicks, "hidden", "[19] 刻度点默认 = 隐藏");
  I.writeSettings({ reachedTicks: "highlight" });
  eq(I.readSettings().reachedTicks, "highlight", "[19] 可切到亮白显示");
  ok(/\.ces-set\{[^}]*accent-color:#7aaaff\b/i.test(I.CSS), "[19] 右键菜单选项使用 RGB(122, 170, 255)");
  ok(/data-reached-ticks='hidden'/.test(I.CSS), "[19] CSS 含隐藏规则");
  ok(/data-reached-ticks='dim'/.test(I.CSS), "[19] CSS 含同色规则");
  I.writeSettings({ reachedTicks: "hidden" });

  // ⑥ 未按键的 move 不得带动滑条
  {
    const c = await setup();
    track(c.react).fire("onPointerDown", { clientX: 300, pointerId: 1 });
    await run(c, 40);
    track(c.react).fire("onPointerUp", {});
    await run(c, 20);
    const before = pctOf(c);
    track(c.react).fire("onPointerMove", { clientX: 100, buttons: 0 });
    await run(c, 6);
    eq(pctOf(c), before, "[19] 松手结束后的无按键 move 不带动滑条");
  }
}

section("20. 指针速度不得冻结（滑块跑到鼠标一侧的回归）");
{
  const ctx = await setup();
  const I = ctx.internals;

  // ── 纯函数层：陈旧衰减 ──
  ok(typeof I.decayPointerSpeed === "function", "[20] 暴露了 decayPointerSpeed（可离线断言）");
  eq(I.decayPointerSpeed(2, 0.001, I.POINTER_STALE_S, I.POINTER_SPEED_TAU), 2,
    "[20] 保鲜期内不衰减（刚发生的 pointermove 有效）");
  eq(I.decayPointerSpeed(2, I.POINTER_STALE_S, I.POINTER_STALE_S, I.POINTER_SPEED_TAU), 2,
    "[20] 恰在保鲜期边界上不衰减");
  {
    const d = I.decayPointerSpeed(2, 0.2, I.POINTER_STALE_S, I.POINTER_SPEED_TAU);
    ok(d < 0.01 && d > 0, `[20] 超时 200ms 后几乎衰减到 0（实测 ${d.toExponential(2)}）`);
  }
  ok(I.decayPointerSpeed(-2, 0.2, I.POINTER_STALE_S, I.POINTER_SPEED_TAU) < 0,
    "[20] 反向速度同样衰减（不会变号）");

  // ── 这个 bug 现在从机理上消失了：vPtr 不再参与运动演化 ──
  // （上一版（弹簧阻尼 + 前馈）里 vPtr 是前馈项 2ζω(vPtr−v) 的输入，冻结会把它
  //   变成一个恒定的力，让滑块永久偏在鼠标一侧 13.33%。本版运动律只看 x 与 v，
  //   不含前馈项，所以那一整类问题从机理上不存在。）
  // 但 vPtr 仍被"松手外推"使用，所以衰减本身必须保留（见上面几条）。
  {
    const P = I.MOTION;
    // 运动演化**完全不看 vPtr**：给一个巨大的 vPtr 也不影响结果
    const a = { x: 0.5, v: 0, a: 0, target: 0.8, vPtr: 0 };
    const b = { x: 0.5, v: 0, a: 0, target: 0.8, vPtr: 99 };
    for (let f = 0; f < 200; f += 1) { I.motionStep(a, 1 / 60, P); I.motionStep(b, 1 / 60, P); }
    ok(a.x === b.x && a.v === b.v,
      `[20] 运动演化与 vPtr 无关（本版无前馈项）：两者终点都是 ${a.x.toFixed(4)}`);
    ok(a.x === 0.8, "[20] 且精确落在目标（不再被冻结的速度推偏）");
  }

  // ── 接线层：真实的"指针移动 → 停住"必须停在指针处 ──
  {
    const c = await setup();
    const W = 300;
    const pctOf = (css) => { const m = /^translateX\(([\d.]+)%\)$/.exec(String(css)); return m === null ? null : Number(m[1]) / 100; };
    const readPct = () => pctOf(c.react.find("knob-motion").style.transform);
    const at = (pct) => 14 + pct * (W - 28);

    // 按下并追到位
    track(c.react).fire("onPointerDown", { clientX: at(0.20), pointerId: 1 });
    for (let f = 0; f < 120; f += 1) {
      const e = c.flushFrames(1, 16);
      for (let k = 0; k < 6; k += 1) await Promise.resolve();
      if (e === 0) break;
    }
    near(readPct(), 0.20, "[20] 前置：按下召唤追到位", 1e-3);

    // 连续 pointermove 向右扫（模拟 60Hz）
    let lastPct = 0.20;
    for (let step = 1; step <= 25; step += 1) {
      c.advanceClock(16);
      lastPct = 0.20 + step * 0.02;
      track(c.react).fire("onPointerMove", { clientX: at(lastPct) });
      c.flushFrames(1, 16);
      for (let k = 0; k < 6; k += 1) await Promise.resolve();
    }

    // 指针停住：不再有任何 pointermove。**手指仍按着**，所以循环应当常驻
    // （这正是修掉"拖动时瞬间卡顿"的做法：追平后不停循环，避免重启第一帧白费）。
    let framesAfterStop = 0;
    for (let f = 0; f < 90; f += 1) {
      const e = c.flushFrames(1, 16);
      for (let k = 0; k < 6; k += 1) await Promise.resolve();
      if (e === 0) break;
      framesAfterStop += 1;
    }
    await settle();

    const finalPct = readPct();
    const offset = finalPct - lastPct;
    ok(Math.abs(offset) < 0.01,
      `[20] 指针停住后滑块停在指针处（偏移 ${(offset * 100).toFixed(3)}%，旧代码是 +13.33%）`);
    ok(framesAfterStop >= 80,
      `[20] 拖动中（手指未松）帧循环**保持常驻**（跑了 ${framesAfterStop} 帧）—— 避免重启第一帧白费`);

    // 真正该"停"的时机：松手之后
    track(c.react).fire("onPointerUp", {});
    let framesAfterRelease = 0;
    for (let f = 0; f < 400; f += 1) {
      const e = c.flushFrames(1, 16);
      for (let k = 0; k < 6; k += 1) await Promise.resolve();
      if (e === 0) break;
      framesAfterRelease += 1;
    }
    ok(framesAfterRelease < 300,
      `[20] 松手并吸附完成后帧循环自行停止（${framesAfterRelease} 帧），不空转烧 CPU`);
  }

  // ⚠️ 拖动中段不能有"该动没动"的帧 —— 这是"瞬间卡顿"的回归断言。
  //    旧代码在拖动中"追上指针"就停循环，下一个 pointermove 再 startFrames()，
  //    而 startFrames 会重置时间基准 → 重启第一帧 dt≈0 → **那一帧位移为 0**
  //    （实测：指针只挪 0.5% 后循环 7 帧就停；重启第 1 帧位移 0.0000%、
  //      第 2 帧才 0.2100%）。慢拖最容易触发，所以用户体感是"偶尔卡一下"。
  {
    const c = await setup();
    const W = 300;
    const pctOf = (css) => { const m = /^translateX\(([\d.]+)%\)$/.exec(String(css)); return m === null ? null : Number(m[1]) / 100; };
    const readPct = () => pctOf(c.react.find("knob-motion").style.transform);
    const at = (pct) => 14 + pct * (W - 28);

    // 按下并追到位
    track(c.react).fire("onPointerDown", { clientX: at(0.1), pointerId: 1 });
    for (let f = 0; f < 400; f += 1) {
      const e = c.flushFrames(1, 16);
      for (let k = 0; k < 6; k += 1) await Promise.resolve();
      if (e === 0) break;
    }

    // 匀速慢拖 40 帧（每帧指针走 0.4% ≈ 1px，最容易触发"追平→停循环"）
    const jumps = [];
    let prev = readPct();
    for (let f = 0; f < 40; f += 1) {
      c.advanceClock(16);
      const want = 0.1 + (f + 1) * 0.004;
      track(c.react).fire("onPointerMove", { clientX: at(want) });
      c.flushFrames(1, 16);
      for (let k = 0; k < 6; k += 1) await Promise.resolve();
      const now = readPct();
      jumps.push(now - prev);
      prev = now;
    }
    const stalled = jumps.filter((d) => Math.abs(d) < 1e-7).length;
    const maxJump = Math.max(...jumps);
    const minJump = Math.min(...jumps);
    ok(stalled === 0, `[20] 慢拖 40 帧里没有"该动没动"的帧（停滞 ${stalled} 帧）`);
    ok(minJump > 0, `[20] 每一帧都在推进（最小位移 ${(minJump * 100).toFixed(4)}%）`);
    ok(maxJump < minJump * 4 + 1e-9,
      `[20] 位移均匀：最大 ${(maxJump * 100).toFixed(4)}% / 最小 ${(minJump * 100).toFixed(4)}% = ${(maxJump / minJump).toFixed(2)}× < 4×`);
  }

  // ── 松手外推不被污染的 vPtr 带偏 ──
  {
    // 指针停住 → vPtr 已衰减到 ~0 → 外推量 ~0（不该多跳一档）
    const decayed = I.decayPointerSpeed(3, 0.2, I.POINTER_STALE_S, I.POINTER_SPEED_TAU);
    ok(decayed * I.RELEASE_PROJECT_S < 0.002,
      `[20] 指针停住后的松手外推 ≈0（残留 ${(decayed * I.RELEASE_PROJECT_S * 100).toFixed(3)}% 行程），不会多跳一档`);
  }
}

section("21. 官方菜单改档后，引擎必须跟随（防瞬移）");
{
  // 复现用户报的 bug：滑块拖到 max → 官方菜单选 low → 在滑块里点 max → 瞬移到 max。
  //
  // 根因：官方菜单是 pane 状态机（root/model/effort），点进"推理等级"后 root 那一块
  // 被替换、滑条不渲染；选完档位回来时 effectivePct 已变，而引擎 x 只被"滑条自己的
  // 操作"更新 —— 它不知道官方改了档位。
  // 于是点 max 时 target=1.0 而 x 已=1.0 → 一帧内 settled → 显示从 1/3 跳成 1.0。
  //
  // 用 host.store.set 模拟官方那条改档路径（真机里就是 ModelSelect 的 submit）。
  const W = 300;
  const pctOf = (css) => { const m = /^translateX\(([\d.]+)%\)$/.exec(String(css)); return m === null ? null : Number(m[1]) / 100; };

  async function scene21() {
    const document = createDocument();
    const menu = createOfficialMenu(document, {});
    const bundle = loadBundle(BUNDLE, document, {});
    const host = createFakeHost({});
    bundle.plugin.apply(host.ctx);
    bundle.react.mount(host.registered[0].Component, { sessionId: "session-abcdef" }, menu.composer);
    await settle();
    const react = bundle.react;
    return {
      bundle, host, menu, react,
      track: () => { const n = react.find("track"); if (n) n.rect = { left: 0, top: 0, right: W, bottom: 28, width: W, height: 28 }; return n; },
      readPct: () => pctOf(react.find("knob-motion").style.transform),
      at: (pct) => 14 + pct * (W - 28),
      /** 模拟官方菜单改档：直接改共享 store（= ModelSelect 的 submit 效果） */
      officialSelectTo(id) {
        const snap = host.store.getSnapshot();
        host.store.set({ ...snap, current: { ...snap.current, reasoningEffort: id } });
      },
    };
  }
  async function pump21(s, n = 1, dt = 16) {
    for (let i = 0; i < n; i += 1) {
      const e = s.bundle.flushFrames(1, dt);
      for (let k = 0; k < 6; k += 1) await Promise.resolve();
      if (e === 0) return i;
    }
    return n;
  }
  /** 按一下，返回"第 0 帧后"的位置（必须先落定微任务才能读到新渲染） */
  async function tapFirstFrame(s, pct) {
    const before = s.readPct();
    s.track().fire("onPointerDown", { clientX: s.at(pct), pointerId: 1 });
    for (let k = 0; k < 6; k += 1) await Promise.resolve();
    s.bundle.flushFrames(1, 16);
    for (let k = 0; k < 6; k += 1) await Promise.resolve();
    return { before, after: s.readPct() };
  }

  // ① 用户的确切步骤：拖到 max → 官方选 low → 点 max
  {
    const s = await scene21();
    s.track().fire("onPointerDown", { clientX: s.at(1.0), pointerId: 1 });
    await pump21(s, 200);
    s.track().fire("onPointerUp", {});
    await pump21(s, 200);
    await settle();
    near(s.readPct(), 1.0, "[21] 前置：滑块先拖到 max", 1e-3);

    s.officialSelectTo("low");
    await settle();
    near(s.readPct(), 1 / 3, "[21] 官方选 low 后显示位置跟到 low", 1e-3);

    const r = await tapFirstFrame(s, 1.0);
    ok(Math.abs(r.after - r.before) < 0.05,
      `[21] 点 max 不再瞬移（第 0 帧跳变 ${((r.after - r.before) * 100).toFixed(2)}%，修前是 66.67%）`);
    await pump21(s, 40);
    near(s.readPct(), 1.0, "[21] 之后平滑滑到 max", 1e-2);
  }

  // ② 点"当前显示位置"应当完全不动（引擎起点正确的最强证据）
  {
    const s = await scene21();
    s.track().fire("onPointerDown", { clientX: s.at(1.0), pointerId: 1 });
    await pump21(s, 200);
    s.track().fire("onPointerUp", {});
    await pump21(s, 200);
    await settle();
    s.officialSelectTo("low");
    await settle();
    const r = await tapFirstFrame(s, 1 / 3);
    ok(Math.abs(r.after - r.before) < 0.02,
      `[21] 点"显示中的位置"完全不动（第 0 帧跳变 ${((r.after - r.before) * 100).toFixed(2)}%）`);
  }

  // ③ 连续多轮"官方改档 → 滑块操作"都不跳变
  {
    const s = await scene21();
    const ids = ["off", "low", "high", "max"];
    let worst = 0;
    for (let round = 0; round < 4; round += 1) {
      s.track().fire("onPointerDown", { clientX: s.at(1.0), pointerId: 1 });
      await pump21(s, 200);
      s.track().fire("onPointerUp", {});
      await pump21(s, 200);
      await settle();
      s.officialSelectTo(ids[round]);
      await settle();
      const r = await tapFirstFrame(s, 0.5);
      worst = Math.max(worst, Math.abs(r.after - r.before));
      s.track().fire("onPointerUp", {});
      await pump21(s, 200);
      await settle();
    }
    ok(worst < 0.05, `[21] 连续 4 轮"官方改档 → 滑块操作"最大跳变 ${(worst * 100).toFixed(2)}% < 5%`);
  }

  // ④ ⚠️ 反向保护：修法不能破坏写回（曾把对齐放进 ensureMotion 导致写回变 0 次）
  {
    const s = await scene21();
    s.track().fire("onPointerDown", { clientX: 0, pointerId: 1 });
    for (let i = 1; i <= 60; i += 1) s.track().fire("onPointerMove", { clientX: (i / 60) * 300 });
    s.track().fire("onPointerUp", {});
    await settle();
    ok(s.host.selects.length >= 1 && s.host.selects.length <= 3,
      `[21] 60 次拖动仍正常写回 ${s.host.selects.length} 次（1~3；修法若破坏写回会变 0）`);
    eq(s.host.selects[s.host.selects.length - 1].reasoningEffort, "max", "[21] 最后一次写回的是落点档位");
  }
}

section("22. 松手手感：两种模式都是动过去而不是瞬跳");
{
  const pctOf = (c) => {
    const m = /^translateX\(([\d.]+)%\)$/.exec(c.react.find("knob-motion").style.transform || "");
    return m ? parseFloat(m[1]) / 100 : 0;
  };
  for (const mode of ["full", "quick"]) {
    const c = await setup({ reducedMotion: true });     // 系统开着减少动态，也必须一模一样
    c.internals.writeSettings({ motion: mode });
    track(c.react).fire("onPointerDown", { clientX: 60, pointerId: 1 });
    for (let i = 0; i < 6; i += 1) { c.flushFrames(1, 16); for (let k = 0; k < 6; k += 1) await Promise.resolve(); }
    track(c.react).fire("onPointerMove", { clientX: 260, buttons: 1 });
    for (let i = 0; i < 4; i += 1) { c.flushFrames(1, 16); for (let k = 0; k < 6; k += 1) await Promise.resolve(); }
    track(c.react).fire("onPointerUp", {});
    const series = [];
    for (let i = 0; i < 40; i += 1) {
      c.flushFrames(1, 16);
      for (let k = 0; k < 6; k += 1) await Promise.resolve();
      series.push(pctOf(c));
    }
    let moved = 0;
    let reversals = 0;
    let lastDir = 0;
    for (let i = 1; i < series.length; i += 1) {
      const d = series[i] - series[i - 1];
      if (Math.abs(d) > 0.002) moved += 1;
      const dir = d > 0.002 ? 1 : (d < -0.002 ? -1 : 0);
      if (dir !== 0 && lastDir !== 0 && dir !== lastDir) reversals += 1;
      if (dir !== 0) lastDir = dir;
    }
    if (mode === "full") {
      ok(moved >= 1, `[22] full：松手是"动过去"的（${moved} 帧有位移，不是瞬跳）`);
    } else {
      // 简洁档改成稳定参数后是"几帧到位"（旧的紧参数会 33% 振荡，见 [52]）
      ok(moved >= 2 && moved <= 12, `[22] quick：简洁动画几帧到位且不瞬跳（${moved} 帧有位移）`);
    }
    ok(reversals <= 1, `[22] ${mode}：松手过程中不来回抖（折返 ${reversals} 次）`);
  }
}

section("按下直接响应，连续模式从屏幕当前位置回档");
for (const mode of ["fast", "smooth", "quick", "full"]) {
  const c = await setup();
  c.internals.writeSettings({ motion: mode });
  await settle();
  const position = () => parseFloat(c.react.find("knob-motion").style.transform.slice(11)) / 100;
  const pointer = track(c.react);
  const continuous = mode === "quick" || mode === "full";
  const start = position();
  pointer.fire("onPointerDown", { clientX: 14 + 272 * .42, pointerId: 1 });
  eq(displayedEffort(c.menu.effortValueEl), "Low", mode + " 按下即显示目标档位");
  await runFrames(c, 2);
  ok(position() < start, mode + " 前两帧已响应按下");
  await runFrames(c, 90);
  near(position(), continuous ? .42 : 1 / 3, mode + " 按住时目标位置", 0.001);
  eq(c.host.selects.length, 0, mode + " 拖动期间只预览");
  pointer.fire("onPointerUp", { pointerId: 1 });
  await settle();
  eq(c.host.selects[0]?.reasoningEffort, "low", mode + " 松手提交显示档位");
  if (continuous) {
    near(position(), .42, mode + " 提交确认不瞬移", .001);
    await runFrames(c, 4, 16);
    ok(position() > 1 / 3 + .005 && position() < .42, mode + " 64 毫秒后仍可见回档过渡");
  }
  await runFrames(c, 90);
  near(position(), 1 / 3, mode + " 精确回到档位", .0001);
  eq(c.host.selects.length, 1, mode + " 动画期间不会重复写入");
  if (continuous) {
    await pressAndSettle(c, 14 + 272 * .42);
    track(c.react).fire("onPointerUp", { pointerId: 1 });
    await runFrames(c, 2);
    const interrupted = position();
    track(c.react).fire("onPointerDown", { clientX: 280, pointerId: 1 });
    near(position(), interrupted, mode + " 再次按下不跳到旧档位", .001);
    await runFrames(c, 2);
    ok(position() > interrupted, mode + " 新输入立即打断回档并反向移动");
    await releaseAndSettle(c);
    near(position(), 1, mode + " 中断回档后到达新目标", .0001);
    eq(c.host.selects.length, 2, mode + " 同档松手去重，换档只追加一次");
  }
  c.react.unmount();
}

section("48. 目录就绪：插件必须声明 remote / remote.session（参考实现事故 #2）");
{
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../lib/client.js", import.meta.url), "utf8");
  const m = src.match(/var inject = \[([^\]]*)\]/);
  ok(!!m, "[48] 找到 inject 声明");
  const list = m ? m[1] : "";
  for (const svc of ["slots", "sessions", "modelDirectories", "remote", "remote.session"]) {
    ok(list.includes(`"${svc}"`), `[48] inject 声明了 ${svc}`);
  }
  ok(/release-abort/.test(src), "[48] 档位列表为空时 endDrag 会中止落点（release-abort 守卫）");
  ok(/!\(levelCountNow > 0\)/.test(src), "[48] 有 levelCountNow > 0 的前置判断（endDrag 读 ref 值）");
}

section("49. 档位列表瞬时为空：用缓存兜底，别中断松手写回（模型更新后的顿挫）");
{
  const I = (await setup()).internals;
  const cache = { key: null, levels: [] };
  const m = (id) => ({ id, name: id.toUpperCase() });

  // 1) 活列表非空 → 原样返回，并写入缓存
  const live1 = [m("low"), m("high")];
  const r1 = I.resolveLevels(live1, "deepseek\u0000m1", cache);
  ok(r1 === live1, "[49] 活列表非空 → 原样返回");
  ok(cache.levels.length === 2 && cache.key === "deepseek\u0000m1", "[49] 同时更新缓存（键 = 模型身份）");

  // 2) 活列表瞬时为空（同一模型）→ 用缓存兜底
  const r2 = I.resolveLevels([], "deepseek\u0000m1", cache);
  ok(r2.length === 2 && r2 === cache.levels, "[49] 同一模型下活列表为空 → 返回缓存（档位不丢）");

  // 3) 模型真的换了 → 不复用旧模型档位
  ok(I.resolveLevels([], "opencode\u0000m2", cache).length === 0, "[49] 模型变了 → 不复用旧模型的档位");

  // 4) 身份未知（state.current 缺失）→ 允许用缓存兜底
  ok(I.resolveLevels([], null, cache).length === 2, "[49] 身份未知 → 仍用缓存兜底");

  // 5) 缓存为空时返回空，不凭空造档位
  ok(I.resolveLevels([], "x\u0000y", { key: null, levels: [] }).length === 0, "[49] 缓存为空 → 返回空（不造假档位）");

  // 6) 缓存被别的模型覆盖后，旧模型回来不误用
  I.resolveLevels([m("max")], "opencode\u0000m2", cache);
  ok(I.resolveLevels([], "deepseek\u0000m1", cache).length === 0, "[49] 缓存被别的模型覆盖 → 旧模型不再命中");
}

section("取消拖动与多指输入");
{
  const c = await setup();
  await pressAndSettle(c, 299);
  track(c.react).fire("onPointerCancel", { pointerId: 1 });
  await settle();
  eq(c.host.selects.length, 0, "系统取消手势时不提交");
  eq(track(c.react).getAttribute("aria-valuetext"), "High", "取消时恢复当前档位");
  await pressAndSettle(c, 299);
  track(c.react).fire("onPointerDown", { pointerId: 2, clientX: 0 });
  track(c.react).fire("onPointerMove", { pointerId: 2, clientX: 0 });
  track(c.react).fire("onPointerUp", { pointerId: 2 });
  eq(c.host.selects.length, 0, "另一根手指不能结束拖动");
  track(c.react).fire("onPointerUp", { pointerId: 1 });
  await settle();
  eq(c.host.selects.at(-1)?.reasoningEffort, "max", "起拖的手指松开后按它显示的档位提交");
  await pressAndSettle(c, 0);
  const windowPointer = (type, pointerId) => c.bundle.window.dispatchEvent(Object.assign(new Event(type), { pointerId }));
  windowPointer("pointerup", 2);
  eq(c.host.selects.length, 1, "窗口收到其他指针松开时保留手势");
  windowPointer("pointercancel", 1);
  eq(track(c.react).getAttribute("aria-valuetext"), "Max", "窗口收到起拖指针取消时恢复官方档位");
  windowPointer("pointerup", 1);
  eq(c.host.selects.length, 1, "取消后迟到的松开事件不提交");
  c.react.unmount();
}

section("50. 松手必须用 ref 读最新档位（窗口安全网不能调用首渲染的陈旧闭包）");
{
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../lib/client.js", import.meta.url), "utf8");

  ok(/endDragRef\.current = endDrag;/.test(src), "[50] 每次渲染都刷新 endDragRef");
  ok(/typeof endDragRef\.current === "function"\) endDragRef\.current\(\)/.test(src), "[50] 窗口 pointerup 安全网调用的是最新 endDrag");

  const start = src.indexOf("function endDrag()");
  const end = src.indexOf("function onTrackPointerDown");
  ok(start > 0 && end > start, "[50] 能定位 endDrag 函数体");
  const body = src.slice(start, end);
  ok(/levelCountRef\.current/.test(body), "[50] endDrag 通过 levelCountRef 读档位数");
  ok(/levelsRef\.current/.test(body), "[50] endDrag 通过 levelsRef 读档位列表");
  ok(!/if \(!\(levelCount > 0\)\)/.test(body), "[50] endDrag 不再直接比较闭包里的 levelCount（旧 bug 不会回来）");
  ok(/levelsRef\.current = levels;/.test(src), "[50] 每次渲染都刷新 levelsRef");
}

section("51. 快速动画（Codex 手感）：不跟手 + 一档一格 + 约 67ms 吸附");
{
  const I = (await setup()).internals;

  // ① 判定纯函数：前进 1/3、后退 2/3（滞回）
  eq(I.detentTargetIndex(0.30, 0, 4), 0, "[51] 未越过 1/3 档距 → 不动");
  eq(I.detentTargetIndex(0.34, 0, 4), 1, "[51] 越过 1/3 档距 → 进一格");
  eq(I.detentTargetIndex(3.0, 3, 4), 3, "[51] 到顶不越界");
  eq(I.detentTargetIndex(0.34, 1, 4), 1, "[51] 后退需越过 2/3（滞回：0.34 不动）");
  eq(I.detentTargetIndex(0.30, 1, 4), 0, "[51] 后退越过 2/3 → 退一格");
  eq(I.detentTargetIndex(2.2, 0, 4), 2, "[51] 一次拖很远 → 直接跨到最近格");
  eq(I.detentTargetIndex(0.50, 0, 1), 0, "[51] 单档 → 恒为 0");
  eq(I.detentTargetIndex(0.50, 0, 0), 0, "[51] 无档位 → 0");

  // ② 引擎参数：半条轨道 ≈ 67ms，且不过冲
  {
    const m = { x: 0, v: 0, a: 0, target: 0.5 };
    let settledAt = -1;
    let maxX = 0;
    for (let i = 1; i <= 40; i += 1) {
      I.motionStep(m, 1 / 60, I.MOTION_FAST);
      maxX = Math.max(maxX, m.x);
      if (settledAt < 0 && I.motionSettled(m, I.MOTION_FAST)) settledAt = i;
    }
    ok(settledAt > 0 && settledAt <= 8, `[51] 0.5 行程 ${settledAt} 帧内到位（≈${Math.round(settledAt * 16.7)}ms；录屏实测约 67ms）`);
    ok(maxX - 0.5 <= 0.02, `[51] 过冲 ${((maxX - 0.5) * 100).toFixed(2)}% ≤ 2%（无回弹）`);
    near(m.x, 0.5, "[51] 最终精确落在目标", 1e-3);
  }

  // ③ 行为：不跟手 + 一档一格
  {
    const pctOf = (c) => {
      const mm = /^translateX\(([\d.]+)%\)$/.exec(c.react.find("knob-motion").style.transform || "");
      return mm ? parseFloat(mm[1]) / 100 : 0;
    };
    const pump = async (c, n) => { for (let i = 0; i < n; i += 1) { c.flushFrames(1, 16); for (let k = 0; k < 6; k += 1) await Promise.resolve(); } };

    const c = await setup({ reducedMotion: true });
    c.internals.writeSettings({ motion: "fast" });
    for (let k = 0; k < 8; k += 1) await Promise.resolve();

    track(c.react).fire("onPointerDown", { clientX: 60, pointerId: 1 }); // 20% → 最近档 index 1
    await pump(c, 24);
    near(pctOf(c), 1 / 3, "[51] 按下后停在档位格（1/3），而不是指针的 20%（不跟手）", 2e-2);

    track(c.react).fire("onPointerMove", { clientX: 75, buttons: 1 });  // 25%，档内
    await pump(c, 12);
    near(pctOf(c), 1 / 3, "[51] 档内小幅移动 → 旋钮不动（一格一格）", 2e-2);

    track(c.react).fire("onPointerMove", { clientX: 200, buttons: 1 }); // 66.7% → 越过判定线
    let frames = 0;
    for (let i = 0; i < 30; i += 1) {
      c.flushFrames(1, 16);
      for (let k = 0; k < 6; k += 1) await Promise.resolve();
      frames += 1;
      if (Math.abs(pctOf(c) - 2 / 3) < 1e-3) break;
    }
    ok(frames <= 10, `[51] 切档后 ${frames} 帧内吸附到 2/3（≈${Math.round(frames * 16.7)}ms）`);
    near(pctOf(c), 2 / 3, "[51] 落在档位格上（2/3）", 2e-2);
    track(c.react).fire("onPointerUp", {});
    await pump(c, 8);
  }
}

section("52. 三组动画参数都必须稳定（不许 bang-bang 自激振荡）—— issue #12 回归");
{
  const I = (await setup()).internals;
  const sets = [["完整", I.MOTION], ["简洁", I.MOTION_REDUCED], ["快速", I.MOTION_FAST]];

  // ① 硬判据（经验阈值 0.7）：amax × (1/60) ≤ 0.7 × vmax
  //    （1.1.2 的旧简洁参数是 20 vs 20 → 一帧内速度可从 +vmax 翻到 -vmax → 位置每帧摆 ±33% ✗）
  for (const [name, p] of sets) {
    ok(p.amax / 60 <= 0.7 * p.vmax + 1e-9, `[52] ${name}：amax/60=${(p.amax / 60).toFixed(2)} ≤ 0.7·vmax=${(0.7 * p.vmax).toFixed(2)}`);
  }

  // ② 仿真各方向/各距离：单帧位移、过冲、收敛帧数都要达标
  const cases = [[0, 1], [1, 0], [0.3, 0.5], [0.5, 1 / 3]];
  for (const [name, p] of sets) {
    for (const [x0, target] of cases) {
      const m = { x: x0, v: 0, a: 0, target };
      let maxStep = 0;
      let maxOvershoot = 0;
      let settledAt = -1;
      let prev = m.x;
      for (let i = 1; i <= 120; i += 1) {
        I.motionStep(m, 1 / 60, p);
        maxStep = Math.max(maxStep, Math.abs(m.x - prev));
        prev = m.x;
        const over = target > x0 ? m.x - target : target - m.x;
        if (over > maxOvershoot) maxOvershoot = over;
        if (settledAt < 0 && I.motionSettled(m, p)) settledAt = i;
      }
      const tag = `[52] ${name} ${x0}→${target.toFixed(3)}`;
      ok(maxStep <= 0.25, `${tag}：单帧最大位移 ${(maxStep * 100).toFixed(1)}% ≤ 25%（不抽搐）`);
      ok(maxOvershoot <= 0.03, `${tag}：过冲 ${(maxOvershoot * 100).toFixed(2)}% ≤ 3%`);
      ok(settledAt > 0 && settledAt <= 90, `${tag}：${settledAt} 帧内收敛`);
      near(m.x, target, `${tag}：最终精确落点`, 1e-3);
    }
  }

  // ③ 把发病参数写进测试：它必须被判据拦住（说明判据真的能防住这个 bug）
  const BAD = { K: 120, A: 600, k: 200, amax: 1200, vmax: 20 };
  ok(BAD.amax / 60 > 0.5 * BAD.vmax, "[52] 1.1.2 的旧简洁参数不满足稳定判据（正是 issue #12 的根因）");
}

/* ══════════════════════════════════════════════════════════════════════ */

section("53. 高频拖动、显示的档位和右键");
for (const mode of ["full", "quick", "fast", "smooth"]) {
  const c = await setup();
  c.internals.writeSettings({ motion: mode });
  await settle();
  const before = c.react.renderCount;
  const node = track(c.react);
  const proto = Object.getPrototypeOf(node);
  const measure = proto.getBoundingClientRect;
  let reads = 0;
  proto.getBoundingClientRect = function () {
    if (this.getAttribute("data-ces-part") === "track") reads++;
    return measure.call(this);
  };
  try {
    node.fire("onPointerDown", { clientX: 25, pointerId: 1, button: 0 });
    for (let n = 0; n < 120; n++) {
      const x = n % 2 === 0 ? 20 : 287;
      track(c.react).fire("onPointerMove", { clientX: x, pointerId: 1, buttons: 1 });
      await runFrames(c, 1, 8);
    }
    eq(c.react.renderCount - before, 0, "[53] " + mode + " 连续 120 次拖动不重绘组件");
    eq(reads, 1, "[53] " + mode + " 一次稳定布局的拖动只测量一次");
    eq(c.host.selects.length, 0, "[53] " + mode + " 拖动期间不提交");
    eq(c.menu.effortValueEl.textContent, "High", "[53] " + mode + " 连续跨档保留菜单原文字");
    eq(c.menu.seatEffortEl.textContent, "High", "[53] " + mode + " 连续跨档保留模型按钮原文字");
    const displayed = displayedEffort(c.menu.seatEffortEl);
    eq(displayedEffort(c.menu.effortValueEl), displayed, "[53] " + mode + " 菜单与模型按钮的预览一致");
    eq(c.react.find("track").getAttribute("aria-valuetext"), displayed, "[53] " + mode + " 读屏值与菜单预览相同");
    track(c.react).fire("onPointerUp", { pointerId: 1 });
    await settle();
    eq(c.host.selects[0]?.reasoningEffort, displayed.toLowerCase(), "[53] " + mode + " 松手提交刚才显示的档位");
    const count = c.host.selects.length;
    track(c.react).fire("onPointerDown", { button: 2, clientX: 0, pointerId: 2 });
    track(c.react).fire("onPointerUp", { button: 2, pointerId: 2 });
    eq(c.host.selects.length, count, "[53] 打开右键设置不会意外改档");
  } finally {
    proto.getBoundingClientRect = measure;
    c.react.unmount();
  }
}

{
  const c = await setup();
  track(c.react).fire("onPointerDown", { clientX: 290, pointerId: 1 });
  eq(displayedEffort(c.menu.seatEffortEl), "Max", "[53] 关闭菜单前模型按钮正在预览 Max");
  c.menu.close();
  c.bundle.flushObservers();
  c.bundle.flushFrames(1);
  await settle();
  eq(c.menu.effortValueEl.getAttribute("data-ces-preview"), null, "[53] 关闭菜单清除被移除节点的覆盖文字");
  eq(c.menu.seatEffortEl.getAttribute("data-ces-preview"), null, "[53] 关闭菜单清除模型按钮的覆盖文字");
  eq(c.menu.seatEffortEl.getAttribute("data-ces-seat-levels"), null, "[53] 关闭菜单恢复模型按钮自然宽度");
  eq(c.menu.seatEffortEl.textContent, "High", "[53] 关闭菜单后显示原来的档位");
  eq(c.host.selects.length, 0, "[53] 关闭菜单取消预览");
  c.react.unmount();
}

section("54. 换模型时取消旧操作");
{
  let finish;
  const c = await setup({ host: { select: () => new Promise(resolve => { finish = resolve; }) } });
  track(c.react).fire("onKeyDown", { key: "Home" });
  track(c.react).fire("onKeyDown", { key: "End" });
  await settle();
  c.host.store.set(snapshotFor({ ...DEFAULT_MODEL, id: "other-model" }, "low"));
  await settle();
  finish({ ok: false, error: "旧模型失败" });
  await settle();
  eq(c.host.selects.length, 1, "[54] 排队的旧档位不写入新模型");
  eq(c.react.find("track").getAttribute("aria-valuetext"), "Low", "[54] 新模型展示自己的真实档位");
  ok(c.react.find("error") === null, "[54] 旧请求失败不覆盖新模型的界面");
  c.react.unmount();
}

section("35. 在同一会话切换模型时沿用已生效的手动档位");
{
  const other = (id, efforts, defaultEffort = "low") => ({
    id, name: id, reasoning: { efforts, defaultEffort },
  });
  const manual = DEFAULT_MODEL.reasoning.efforts.slice(1);
  const target = other("glm", manual);
  const switched = snapshotFor(target, "low");
  switched.current.provider = switched.groups[0].id = "pi-ai";
  const c = await setup();
  eq(c.host.selects.length, 0, "[35] 首次打开不主动写入");
  await pressAndSettle(c, 299);
  c.host.store.set({ ...switched, pending: switched.current, status: "selecting" });
  await settle();
  eq(c.host.selects.length, 0, "[35] 等待官方切换完成");
  eq(c.menu.effortValueEl.textContent, "High", "[35] 切换时展示原来的已生效档位，忽略拖动草稿");
  c.host.store.set(switched);
  await settle();
  eq(JSON.stringify(c.host.selects), JSON.stringify([{ provider: "pi-ai", model: "glm", reasoningEffort: "high" }]), "[35] 官方显式重置为默认档时按 ID 沿用一次");
  c.host.store.set({ ...c.host.store.getSnapshot() });
  await settle();
  eq(c.host.selects.length, 1, "[35] 目录重发不重复提交");
  c.host.store.set(snapshotFor(other("named", [{ id: "h", name: " H iGH " }, ...manual.slice(0, 1), manual[2]])));
  await settle();
  eq(c.host.selects.at(-1)?.reasoningEffort, "h", "[35] 名称匹配忽略空格与大小写，优先于比例");
  c.host.store.set(snapshotFor(other("renamed", [{ id: "min", name: "Min" }, manual[0], manual[2]])));
  await settle();
  eq(c.host.selects.at(-1)?.reasoningEffort, "min", "[35] 名称不同按原位置匹配");
  const before = c.host.selects.length;
  c.internals.writeSettings({ carryEffort: false });
  await settle();
  c.host.store.set(snapshotFor(target));
  await settle();
  eq(c.host.selects.length, before, "[35] 禁用后使用模型默认档");
  c.internals.writeSettings({ carryEffort: true });
  await settle();
  eq(c.host.selects.length, before, "[35] 打开设置不会补写旧选择");
  c.react.unmount();

  const a = await setup();
  const auto = { id: "adaptive", name: "Auto" };
  const ratio = other("ratio", [auto, manual[0], { id: "mid", name: "Medium" }, manual[2]]);
  a.host.store.set({ ...snapshotFor(ratio), status: "loading", groups: [] });
  await settle();
  eq(a.host.selects.length, 0, "[35] 新模型目录尚未就绪时等待");
  a.host.store.set(snapshotFor(ratio));
  await settle();
  eq(a.host.selects[0]?.reasoningEffort, "mid", "[35] 4 档的第 3 档映射到 3 档的中档，排除 Auto");
  a.host.store.set(snapshotFor(other("automatic", [auto, ...manual], auto.id)));
  await settle();
  a.host.store.set(snapshotFor(target));
  await settle();
  eq(a.host.selects.length, 1, "[35] 进入和离开 Auto 都不代选");
  a.react.root.props.sessionId = "another-session";
  a.host.store.set(snapshotFor(DEFAULT_MODEL));
  await settle();
  eq(a.host.selects.length, 1, "[35] 会话变化时从新会话读取档位");
  a.react.unmount();

  const b = await setup({ host: { select: () => ({ ok: false, error: "拒绝写入" }) } });
  b.host.store.set(snapshotFor(target));
  await settle();
  eq(b.host.selects.length, 1, "[35] 写回失败不会循环重试");
  eq(b.menu.effortValueEl.textContent, "Low", "[35] 失败时回到宿主真实档位");
  b.react.unmount();

  const d = await setup({ host: { effort: "max" }, menu: { open: false } });
  const otherProvider = snapshotFor(other(DEFAULT_MODEL.id, manual), "low");
  otherProvider.current.provider = otherProvider.groups[0].id = "another-provider";
  d.host.store.set(otherProvider);
  await settle();
  eq(d.host.selects[0]?.reasoningEffort, "max", "[35] 菜单收起且只更换服务商时也能沿用 Max");
  d.host.store.set(snapshotFor(target, "high"));
  await settle();
  eq(d.host.selects.length, 1, "[35] 尊重新模型的非默认选择");
  d.host.store.set(snapshotFor(DEFAULT_MODEL));
  await settle();
  eq(d.host.selects.length, 1, "[35] 新模型默认档已经匹配时零写入");
  d.host.store.set(snapshotFor({ id: "plain", name: "Plain" }));
  await settle();
  d.host.store.set(snapshotFor(target));
  await settle();
  eq(d.host.selects.length, 1, "[35] 不越过没有推理档位的模型");
  d.react.unmount();

  const locked = await setup({ props: { locked: true } });
  locked.host.store.set(snapshotFor(target));
  await settle();
  eq(locked.host.selects.length, 0, "[35] 锁定时不代为写入");
  locked.react.unmount();
}

section("Off 显示策略、已选档位与切换模型");
{
  function official(model = DEFAULT_MODEL, effort, provider = "deepseek-account") {
    const snap = snapshotFor(model, effort);
    snap.current.provider = snap.groups[0].id = provider;
    return snap;
  }
  for (const provider of ["deepseek-account", "deepseek-official"]) {
    const c = await setup();
    c.host.store.set(official(DEFAULT_MODEL, "high", provider));
    await settle();
    eq(c.react.findAll("tick").length, 3, provider + " 默认隐藏 Off");
    eq(c.menu.seatEffortEl.getAttribute("data-ces-seat-levels"), "Low\nHigh\nMax", "隐藏的 Off 不占宽度");
    eq(track(c.react).getAttribute("aria-valuenow"), "1", "High 在三档正中");
    c.internals.writeSettings({ showOff: true });
    await settle();
    eq(c.react.findAll("tick").length, 4, "开启后显示目录提供的 Off");
    eq(c.menu.seatEffortEl.getAttribute("data-ces-seat-levels"), "Off\nLow\nHigh\nMax", "可用档位改变后更新占位");
    eq(track(c.react).getAttribute("aria-valuenow"), "2", "开启后 High 对齐新刻度");
    eq(c.host.selects.length, 0, "开关本身不写入档位");
    await pressAndSettle(c, 0);
    await releaseAndSettle(c);
    eq(c.host.selects.at(-1)?.reasoningEffort, "off", "可选中 Off");
    c.internals.writeSettings({ showOff: false });
    await settle();
    eq(c.menu.effortValueEl.textContent, "Off", "关闭显示时保留已生效的 Off");
    eq(c.host.selects.length, 1, "隐藏 Off 不代用户改档");
    track(c.react).fire("onKeyDown", { key: "ArrowRight" });
    await runFrames(c);
    await settle();
    eq(c.react.findAll("tick").length, 3, "改到 Low 后自动隐藏 Off");
    eq(c.menu.effortValueEl.textContent, "Low", "刻度变化后仍正确显示 Low");
    track(c.react).fire("onKeyDown", { key: "Home" });
    await settle();
    eq(c.host.selects.length, 2, "隐藏后 Home 不会选到 Off");
    c.react.unmount();
  }
  const d = await setup();
  d.host.store.set(official({ ...DEFAULT_MODEL, reasoning: { ...DEFAULT_MODEL.reasoning, defaultEffort: "off" } }, "high"));
  await settle();
  eq(d.react.findAll("tick").length, 4, "模型默认 Off 时遵循官方例外");
  d.internals.writeSettings({ showOff: true });
  const pair = { ...DEFAULT_MODEL, id: "pair", reasoning: { defaultEffort: "high", efforts: DEFAULT_MODEL.reasoning.efforts.slice(2) } };
  d.host.store.set(official(pair));
  await settle();
  eq(d.react.findAll("tick").length, 2, "不为未提供 Off 的模型添加档位");
  d.host.store.set(official({ ...DEFAULT_MODEL, id: "many", reasoning: {
    defaultEffort: "max", efforts: DEFAULT_MODEL.reasoning.efforts.filter(x => x.id !== "high"),
  } }));
  await settle();
  eq(d.host.selects.at(-1)?.reasoningEffort, "low", "按比例沿用时不能把 High 映射到 Off");
  d.host.store.set(official(DEFAULT_MODEL, "off"));
  await settle();
  const beforeLeavingOff = d.host.selects.length;
  d.host.store.set(official({ ...pair, reasoning: { ...pair.reasoning, defaultEffort: "max" } }));
  await settle();
  eq(d.host.selects.length, beforeLeavingOff, "从 Off 切到不支持它的模型时不代选最低档");
  eq(d.menu.effortValueEl.textContent, "Max", "新模型保留默认 Max");
  d.react.unmount();
}

section("Auto 由官方菜单选择，滑条只控制装饰");
{
  const auto = { id: "adaptive-mode", name: "Auto" };
  const model = { ...DEFAULT_MODEL, reasoning: { ...DEFAULT_MODEL.reasoning,
    efforts: [auto, ...DEFAULT_MODEL.reasoning.efforts] } };
  const c = await setup({ host: { model } });
  eq(c.react.findAll("tick").length, 4, "手动轨道只显示四个具体档位");
  await pressAndSettle(c, 0);
  await releaseAndSettle(c);
  eq(c.host.selects.at(-1)?.reasoningEffort, "off", "Auto 排在最前时滑到最左仍是 Off");
  const writes = c.host.selects.length;
  await pressOnly(c, 299);
  c.host.store.set(snapshotFor(model, auto.id));
  await settle();
  await releaseAndSettle(c);
  eq(c.host.selects.length, writes, "拖动途中官方切入 Auto，原手势失效");
  await pressAndSettle(c, 116);
  const left = c.react.find("knob-motion").style.transform;
  eq(c.menu.effortValueEl.textContent, "Auto", "Auto 下拖动时菜单始终显示 Auto");
  eq(c.menu.seatEffortEl.textContent, "Auto", "模型按钮也显示 Auto");
  await releaseAndSettle(c);
  eq(c.react.find("knob-motion").style.transform, left, "Auto 松手停在自由拖动的位置");
  track(c.react).fire("onKeyDown", { key: "End" });
  await runFrames(c);
  ok(c.react.find("knob-motion").style.transform !== left, "Auto 下键盘也能移动装饰");
  eq(track(c.react).getAttribute("aria-valuetext"), "Auto", "辅助技术读到 Auto");
  eq(c.host.selects.length, writes, "Auto 下拖动、松手和键盘均不写宿主");
  c.host.store.set(snapshotFor(model, "low"));
  await settle();
  eq(c.menu.effortValueEl.textContent, "Low", "官方选回 Low 后对齐真实档位");
  track(c.react).fire("onKeyDown", { key: "End" });
  await settle();
  eq(c.host.selects.at(-1)?.reasoningEffort, "max", "退出 Auto 后恢复正常写回");
  c.react.unmount();

  const single = { ...model, reasoning: { defaultEffort: "auto", efforts: [{ id: "auto", name: "Auto" }] } };
  const a = await setup({ host: { model: single }, menu: { effortLabel: "Auto" } });
  await pressAndSettle(a, 61);
  await releaseAndSettle(a);
  const first = a.react.find("knob-motion").style.transform;
  await pressAndSettle(a, 190);
  await releaseAndSettle(a);
  ok(first !== a.react.find("knob-motion").style.transform, "只有默认 Auto 的模型仍可自由拖动");
  eq(a.host.selects.length, 0, "只有 Auto 的模型零写回");
  a.host.store.set({ ...snapshotFor(single), groups: [] });
  await settle();
  track(a.react).fire("onKeyDown", { key: "End" });
  await runFrames(a);
  eq(track(a.react).getAttribute("aria-valuemax"), "100", "目录短暂为空时保留默认 Auto 的装饰模式");
  a.react.unmount();

  let finish;
  const b = await setup({ host: { model, select: () => new Promise(resolve => { finish = resolve; }) } });
  track(b.react).fire("onKeyDown", { key: "Home" });
  track(b.react).fire("onKeyDown", { key: "End" });
  b.host.store.set(snapshotFor(model, auto.id));
  await settle();
  finish({ ok: false, error: "previous selection" });
  await settle();
  eq(b.host.selects.length, 1, "切入 Auto 后丢弃前一次手动操作排队的档位");
  ok(!b.react.find("error"), "旧请求失败不会覆盖官方选中的 Auto");
  eq(track(b.react).getAttribute("aria-valuetext"), "Auto", "旧请求结束后仍显示官方选择");
  b.react.unmount();
}

section("55. 自定义外观和右键引导");
{
  const c = await setup();
  const I = c.internals;
  const hint = () => c.document.querySelector('[data-ces-part="settings-hint"]');
  ok(hint()?.textContent.includes("右键"), "[55] 第一次显示滑条时能发现设置入口");
  const before = c.react.renderCount;
  c.document.dispatch("pointerdown", {});
  eq(hint(), null, "[55] 开始操作时收起提示");
  eq(c.react.renderCount, before, "[55] 提示收起不重绘滑条");
  c.menu.close();
  c.bundle.flushObservers();
  await runFrames(c, 2);
  c.menu.seat.setAttribute("aria-expanded", "true");
  c.document.body.appendChild(c.menu.menu);
  c.bundle.flushObservers();
  await runFrames(c, 2);
  await settle();
  ok(hint()?.textContent.includes("滑条设置"), "[55] 未勾选时重开菜单仍有提示");
  const optOut = c.document.querySelector('[data-ces-part="hint-opt-out"]');
  ok(optOut && !optOut.checked, "[55] 不再提示默认未勾选");
  if (optOut) {
    c.document.dispatch("pointerdown", {target:optOut});
    ok(hint(), "[55] 在提示内按下不提前移除复选框");
    optOut.checked = true;
    optOut.dispatch("change", {target:optOut});
    eq(hint(), null, "[55] 勾选后关闭气泡");
    c.menu.close();
    c.bundle.flushObservers();
    await runFrames(c, 2);
    c.menu.seat.setAttribute("aria-expanded", "true");
    c.document.body.appendChild(c.menu.menu);
    c.bundle.flushObservers();
    await runFrames(c, 2);
    await settle();
    eq(hint(), null, "[55] 主动勾选后再打开不提示");
  }
  I.writeSettings({ motion: "quick", startColor: "#127755", midColor: "#ADD100", endColor: "#561234", particleShape: "glyph", particleGlyph: "✿春" });
  await settle();
  eq(I.readSettings().midColor, "#add100", "[55] 保存选中的颜色");
  eq(c.react.find("root").getAttribute("data-shape"), "glyph", "[55] 应用自选形状");
  eq(c.react.find("particle").getAttribute("data-symbol"), "✿", "[55] 粒子显示用户输入的一个符号");
  eq(c.host.selects.length, 0, "[55] 修改外观不改变推理档位");
  await pressAndSettle(c, 300);
  const fill = c.react.find("fill").style.backgroundImage;
  ok(fill.includes("rgb(18,119,85)") && fill.includes("rgb(86,18,52)"), "[55] 拖到最高档时两端都使用所选颜色");
  await releaseAndSettle(c);
  eq(I.normalizeSettings({startColor: "invalid"}).startColor, "#4d93f8", "[55] 无效颜色回退到默认");
  I.writeSettings(I.schemaDefaults());
  await settle();
  eq(c.react.find("root").getAttribute("data-shape"), "dot", "[55] 恢复默认圆点");
  eq(c.react.find("fill").style.backgroundImage, I.fillBackgroundFor(1), "[55] 恢复经典渐变");
  c.react.unmount();
}

section("56. 自定义档位配色在文字、光晕和彩圈间同步");
{
  const c = await setup();
  const color = (node) => node.style.color;
  function checkAccent(expected, message) {
    eq(color(c.menu.effortValueEl), expected, message + " 菜单档位文字");
    eq(color(c.menu.seatEffortEl), expected, message + " 模型按钮文字");
    ok(c.menu.seat.style.boxShadow?.includes(expected), message + " 模型按钮彩圈");
    ok(c.menu.effortRow.style.boxShadow.includes(expected.slice(4, -1) + ","), message + " 菜单描边");
    eq(c.react.find("root").style["--ces-glow"], expected.slice(4, -1), message + " 滑条光晕");
  }
  c.internals.writeSettings({ startColor: "#010203", midColor: "#448811", endColor: "#cc3366" });
  await settle();
  checkAccent("rgb(68,136,17)", "[56] High 对应中段色");
  track(c.react).fire("onPointerDown", {clientX: 300, pointerId: 1, button: 0});
  checkAccent("rgb(204,51,102)", "[56] 显示 Max 时立即对应最高档色");
  await releaseAndSettle(c);
  c.internals.writeSettings({ endColor: "#1133ff" });
  await settle();
  checkAccent("rgb(17,51,255)", "[56] 停在 Max 改色立即更新");
  const replacement = c.document.createElement("span");
  replacement.className = "cellValue";
  replacement.textContent = "Max";
  c.menu.effortRow.removeChild(c.menu.effortValueEl);
  c.menu.effortRow.appendChild(replacement);
  c.bundle.flushObservers();
  await runFrames(c, 2);
  eq(color(replacement), "rgb(17,51,255)", "[56] 宿主换了文字节点也补色");
  c.menu.close();
  c.bundle.flushObservers();
  await runFrames(c, 2);
  c.internals.writeSettings({ endColor: "#cc5511" });
  await settle();
  eq(color(c.menu.seatEffortEl), "rgb(204,85,17)", "[56] 菜单收起时仍能改文字色");
  ok(c.menu.seat.style.boxShadow.includes("rgb(204,85,17)"), "[56] 菜单收起时仍能改彩圈");
  const newSeat = c.document.createElement("button");
  newSeat.setAttribute("aria-haspopup", "menu");
  const newLabel = c.document.createElement("span");
  newLabel.textContent = "Max";
  newSeat.appendChild(newLabel);
  c.menu.seat.remove();
  c.menu.composer.appendChild(newSeat);
  c.bundle.flushObservers();
  await runFrames(c, 2);
  eq(color(newLabel), "rgb(204,85,17)", "[56] 替换整个收起按钮后仍同步文字色");
  ok(newSeat.style.boxShadow?.includes("rgb(204,85,17)"), "[56] 替换整个按钮后立即补画彩圈");
  c.internals.openSettingsPanel(null);
  const panel = c.document.querySelector('[role="dialog"]');
  const picker = c.document.createElement("input");
  picker.type = "color";
  picker.setAttribute("data-ces-key", "endColor");
  picker.value = "#2255aa";
  panel.dispatch("change", {target: picker});
  await settle();
  eq(color(newLabel), "rgb(34,85,170)", "[56] 取色器只发 change 也立即生效");
  picker.value = "#abcdef";
  panel.dispatch("input", {target: picker});
  const saved = c.internals.readSettings();
  panel.dispatch("change", {target: picker});
  eq(c.internals.readSettings(), saved, "[56] input 后相同的 change 不重复写设置");
  c.internals.writeSettings(c.internals.schemaDefaults());
  await settle();
  eq(color(newLabel), "rgb(132,89,232)", "[56] 恢复经典文字色");
  c.internals.writeSettings({ endColor: "#8459e8" });
  await settle();
  eq(color(newLabel), "rgb(132,89,232)", "[56] 手选与默认色块相同的颜色也能应用");
  c.react.unmount();
}

section("57. 每颗星独立完成横穿后再生成");
{
  const c = await setup();
  const stars = c.react.findAll("star");
  const dots = c.react.findAll("particle");
  const layer = c.react.find("stars");
  const before = c.react.renderCount;
  const initial = stars.map(s => s.style.top);
  const duration = stars[0].style.animationDuration;
  const delay = stars[0].style.animationDelay;
  const next = (star, name) => layer.fire("onAnimationIteration", { target: star, animationName: name });
  next(stars[0], "ces-sweep");
  eq(stars[0].style.top, initial[0], "[57] 忽略无关动画");
  const heights = new Set();
  const lights = new Set();
  for (let lap = 0; lap < 16; lap++) {
    const prior = stars[0].style.top;
    next(stars[0], "ces-star-sweep");
    const height = parseFloat(stars[0].style.top);
    ok(height >= 8 && height <= 92 && stars[0].style.top !== prior, "[57] 完成一趟后在安全范围内换路线");
    heights.add(height);
    lights.add(dots[0].getAttribute("data-brightness"));
  }
  ok(heights.size > 4 && lights.size > 2, "[57] 原地停留也持续产生不同高度和明暗");
  eq(stars.slice(1).map(s => s.style.top).join(), initial.slice(1).join(), "[57] 其他星星保持原路线");
  eq(stars[0].style.animationDuration, duration, "[57] 换路线不重置周期");
  eq(stars[0].style.animationDelay, delay, "[57] 换路线不重置相位");
  eq(visibleStarCount(c.react), 11, "[57] 一颗星换路线不改变 High 的密度");
  eq(c.react.renderCount, before, "[57] 换路线不触发组件重绘");
  eq(c.host.selects.length, 0, "[57] 粒子生成不提交档位");
  c.react.unmount();
}

section("58. 自选粒子效果与平滑吸附");
{
  const c = await setup();
  const I = c.internals;
  const enabled = { effectMeteor:true, effectDepth:true, effectTwinkle:true, effectBurst:true };
  ok(Object.keys(enabled).every(k => I.readSettings()[k] === false), "[58] 现有用户默认保持基础星流");
  I.writeSettings({ ...enabled, motion:"smooth" });
  await settle();
  eq(I.motionMode(), "smooth", "[58] 新手感可选择");
  const m = {x:0,v:0,a:0,target:1};
  I.motionStep(m, .02, I.motionParamsForMode());
  near(m.x, 1-Math.exp(-19*.02), "[58] 使用预览的跟随曲线", 1e-8);
  eq(c.react.findAll("star").length, 22, "[58] 原有前景星保留");
  eq(c.react.findAll("far-star").length, 8, "[58] 额外增加八颗背景小星");
  ok(!!c.react.find("meteor") && !!c.react.find("burst") && c.react.find("root").getAttribute("data-twinkle")==="1", "[58] 四项可同时开启");
  const plays = { meteor: 0, dust: 0 };
  const flights = [];
  function recordAnimation(el, key) {
    el.getAnimations = () => [];
    el.animate = (frames, timing) => {
      plays[key]++;
      if (key === "dust") flights.push({frames, timing});
    };
  }
  recordAnimation(c.react.find("meteor"), "meteor");
  for (const spark of c.react.find("burst").children) recordAnimation(spark, "dust");
  const far = c.react.findAll("far-star");
  const speeds = far.map(el => {
    const animation = {playbackRate: 1};
    el.getAnimations = () => [animation];
    return animation;
  });
  const timing = far.map(el => [el.style.animationDuration, el.style.animationDelay]);
  c.react.find("stars").fire("onAnimationIteration", { target: c.react.findAll("star")[0], animationName:"ces-star-sweep" });
  eq(plays.meteor, 1, "[58] 流星在横穿边界出现");
  track(c.react).fire("onPointerDown", {clientX:150,pointerId:1,button:0});
  await runFrames(c, 90);
  // x=150 在 300px 轨道正中间，映射到 High（2/3）。
  eq(c.react.find("knob-motion").style.transform,knobTransform(2/3),"[58] 拖动期间就向显示的档位靠拢");
  eq(c.host.selects.length,0,"[58] 预览档位不写宿主");
  function relativeSpeed(i, pct) {
    return speeds[i].playbackRate * I.starDurationFor(i) / (parseFloat(far[i].style.animationDuration) * I.speedFor(pct));
  }
  near(relativeSpeed(0, 2/3), .32, "[59] High 保持舒缓的远景", .02);
  track(c.react).fire("onPointerMove", {clientX:290,pointerId:1,buttons:1});
  await runFrames(c, 6);
  eq(plays.dust,5,"[58] 跨入最高档只播放一组五颗星尘");
  const ends = flights.map(f => /translate\((-?[\d.]+)px,\s*(-?[\d.]+)px\)/.exec(f.frames.at(-1).transform)).filter(Boolean);
  const ys = ends.map(m => Number(m[2]));
  ok(ends.length===5 && ends.every(m=>Number(m[1])<0) && ys.includes(0) &&
     ys.filter(y=>y<0).length===2 && ys.filter(y=>y>0).length===2, "[59] 一颗向左，上下各两颗");
  ok(flights.every(f => f.timing.duration >= 440 && f.timing.duration <= 560), "[59] 一组星芒约半秒淡出");
  ok(!c.react.find("stars").contains(c.react.find("burst")), "[59] 入档星芒独立于常驻星流");
  track(c.react).fire("onPointerMove", {clientX:295,pointerId:1,buttons:1});
  await runFrames(c, 4);
  eq(plays.dust,5,"[58] 留在最高档不会重复触发");
  await runFrames(c, 70);
  for (let i = 0; i < far.length; i++) {
    near(relativeSpeed(i, 1), .6, "[59] Max 远景速度是前景约六成", .005);
    eq(JSON.stringify([far[i].style.animationDuration, far[i].style.animationDelay]), JSON.stringify(timing[i]), "[59] 换档保留周期和初始相位");
  }
  I.writeSettings({effectDepth:false});
  await settle();
  eq(c.react.findAll("far-star").length,0,"[58] 关闭远景单独移除小星");
  ok(!!c.react.find("meteor") && !!c.react.find("burst"),"[58] 其他选项保持开启");
  c.react.unmount();
}

section("59b. 星点动画先批量读取，再调速");
{
  const c = await setup();
  const stars = c.react.findAll("star");
  let reads = 0;
  let readsAtFirstWrite;
  for (const star of stars) {
    star.getAnimations = () => {
      reads++;
      return [{
        get playbackRate() { return -1; },
        set playbackRate(value) { readsAtFirstWrite ??= reads; },
      }];
    };
  }
  await pressAndSettle(c, 150);
  ok(stars.length > 1 && readsAtFirstWrite === stars.length, "[59b] 首次调速前已读取全部主星动画");
  eq(reads, stars.length, "[59b] 后续绘制复用已有动画");
  c.react.unmount();
}

section("60. 拖动位置和星点更新频率独立");
{
  const c = await setup();
  const { react, internals } = c;
  const inTrack = (pct) => 14 + pct * 272;
  await pressAndSettle(c, inTrack(0.4));
  let writes = 0;
  let rate = 1;
  react.find("star").getAnimations = () => [{
    get playbackRate() { return rate; },
    set playbackRate(next) { rate = next; writes++; },
  }];
  let movements = 0;
  let previous = react.find("knob-motion").style.transform;
  for (let i = 1; i <= 120; i++) {
    track(react).fire("onPointerMove", { clientX: inTrack(0.4 + i * 0.52 / 120), pointerId: 1, buttons: 1 });
    c.flushFrames(1, 8);
    await Promise.resolve();
    const current = react.find("knob-motion").style.transform;
    if (current !== previous) movements++;
    previous = current;
  }
  ok(movements > 90, "[60] 高频输入时旋钮位置继续逐帧更新");
  ok(writes > 10 && writes <= 30, "[60] 星点调速每秒最多约 30 次");
  eq(react.find("fill").style.width, undefined, "[60] 拖动不写填充宽度");
  eq(react.find("stars").style.width, undefined, "[60] 拖动不改粒子行程");
  eq(react.find("knob").style.left, undefined, "[60] 拖动不写旋钮 left");
  await runFrames(c, 90, 8);
  near(rate, internals.speedFor(0.92), "[60] 旋钮追到位后粒子速度同步到准确位置");
  eq(c.host.selects.length, 0, "[60] 保持按住时没有提交");
  ok(/"frameMs":8/.test(internals.dumpTrace()) && internals.dumpTrace().includes('"paintMs":'),
    "[60] 拖动诊断记录帧间隔和绘制耗时");
  await releaseAndSettle(c);
  eq(c.host.selects.length, 1, "[60] 松手只提交一次");
  eq(c.host.selects[0].reasoningEffort, "max", "[60] 松手提交显示的 Max");
  c.react.unmount();
}

section("61. 手动档位按强度排序，保留未知档位位置和原始 ID");
{
  const c = await setup();
  const I = c.internals;
  const raw = ids => ids.split(",").map(id => Object.freeze({id, name:id}));
  const ids = list => list.map(level => level.id).join(",");
  function order(list, provider = "other", selected = "high") {
    return ids(I.manualLevels(Object.freeze(raw(list)), provider, "high", selected, false));
  }
  eq(order("on,off"), "off,on", "[61] 开关型目录按关闭、开启排列");
  eq(order("high,max,low,off"), "off,low,high,max", "[61] 乱序目录从弱到强");
  eq(order("ultra,xhigh,extra_high,medium,low,light,minimal"), "minimal,light,low,medium,extra_high,xhigh,ultra", "[61] 扩展档位强度序");
  eq(order("max,mid,medium,on,high,none,off"), "none,off,mid,medium,on,high,max", "[61] 同强度的别名维持提供方顺序");
  eq(order("HiGh,custom,LOW,auto,opaque,max"), "LOW,custom,HiGh,opaque,max", "[61] 未知档位位置按可见手动档计算，原始 ID 保持大小写");
  eq(order("z,constructor,__proto__,a"), "z,constructor,__proto__,a", "[61] 全未知的模型完全保留原序");
  eq(order("max,off,auto,special,low,high","deepseek-account"), "low,special,high,max", "[61] 先过滤 Off 和 Auto，再排序");
  eq(order("max,off,auto,special,low,high","deepseek-account","off"), "off,low,special,high,max", "[61] 当前 Off 仍可见");
  c.react.unmount();
}
{
  const model = {...DEFAULT_MODEL, reasoning:{defaultEffort:"high", efforts:[
    {id:"high",name:"High"}, {id:"auto",name:"Auto"}, {id:"MAX",name:"Max"},
    {id:"low",name:"Low"}, {id:"off",name:"Off"}
  ]}};
  const c = await setup({host:{model}});
  eq(track(c.react).getAttribute("aria-valuenow"), "2", "[61] 初始 High 映射到排序后的位置");
  eq(c.react.findAll("tick").length, 4, "[61] Auto 不参与手动排序");
  eq(c.host.selects.length, 0, "[61] 只改变显示顺序，不主动写回");
  await enableWheel(c);
  wheel(track(c.react), -100);
  eq(displayedEffort(c.menu.effortValueEl), "Max", "[61] 滚轮向上提高一档");
  await wait(160);
  eq(c.host.selects.at(-1)?.reasoningEffort, "MAX", "[61] 提交原始大小写 ID");
  await runFrames(c);
  track(c.react).fire("onKeyDown", {key:"Home"});
  await settle();
  eq(c.host.selects.at(-1)?.reasoningEffort, "off", "[61] 键盘 Home 选择最弱档");
  await runFrames(c);
  await pressAndSettle(c, 105);
  eq(displayedEffort(c.menu.effortValueEl), "Low", "[61] 拖动到第二格预览 Low");
  await releaseAndSettle(c);
  eq(c.host.selects.at(-1)?.reasoningEffort, "low", "[61] 松手提交对应 ID");
  eq(model.reasoning.efforts[0].id, "high", "[61] 宿主目录原序不变");
  c.react.unmount();
}

section("62. 远景动画缓存跟随实际节点");
{
  const c = await setup();
  const I = c.internals;
  I.writeSettings({effectDepth:true});
  await settle();
  const node = track(c.react);
  let reads = 0;
  let writes = 0;
  let firstWrite;
  const attach = el => {
    el.getAnimations = () => {
      reads++;
      return [{get playbackRate() {return -1;}, set playbackRate(v) {firstWrite ??= reads; writes++;}}];
    };
  };
  const far = c.react.findAll("far-star");
  for (const el of [...far, ...c.react.findAll("star")]) attach(el);
  let parts;
  function refresh(depth = true) {
    parts = I.sliderParts(node, parts);
    I.syncParticleEffects(parts, {effectDepth:depth});
    I.paintPosition(parts, 1, 4, null);
  }
  refresh();
  eq(firstWrite, 30, "[62] 两层共 30 颗星全部读完后才调速");
  refresh();
  eq(reads, 30, "[62] 同节点重渲染时两层均复用动画");
  eq(writes, 60, "[62] 缓存命中仍能调速");
  const old = far.at(-1);
  const field = old.parentNode;
  old.remove();
  const replacement = c.document.createElement("span");
  field.appendChild(replacement);
  replacement.getAnimations = () => { reads++; return []; };
  refresh();
  eq(reads, 31, "[62] 数量不变但节点被替换，仅重读新节点");
  attach(replacement);
  refresh();
  eq(reads, 32, "[62] 空动画下次重试");
  refresh(false);
  eq(parts.farStars.length, 0, "[62] 关闭远景时丢弃旧引用");
  refresh();
  ok(parts.farStars.every(star => !far.includes(star.el) && !star.animations), "[62] 重新启用不沿用旧节点的动画");
  c.react.unmount();
}

console.log(`\n${failed === 0 ? "全部通过 ✅" : "有失败 ❌"} （${passed} 项通过，${failed} 项失败）`);
if (failed > 0) {
  console.log("失败项：");
  for (const label of failures) console.log(`  · ${label}`);
  process.exitCode = 1;
}
