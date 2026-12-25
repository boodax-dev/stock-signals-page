// 網頁配色（第441項）：白／黑／自選。首頁、交易明細、單股回測、策略回放、設定共用。
// 只要一個底色，其餘自動算：一般文字、漲跌、燈號和底色的對比至少 4.5，不夠就只調明暗，不換色相。
// 放在 <head> 直接執行，畫面出來前就換好，不會閃。沒選過＝原本的粉色（裝置是深色時也一樣）；回放和設定頁沒選過就維持原本的深色。
(() => {
"use strict";
if (typeof document === "undefined") return;
const KEY = "stock-page-theme", COLOR = "stock-page-theme-color", PINK = "#ffe3dc", root = document.documentElement;
const kind = document.currentScript?.dataset.page || "main", HEX = /^#[0-9a-f]{6}$/i;
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const hex = (a) => "#" + a.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0")).join("");
const mix = (a, b, k) => { const x = rgb(a), y = rgb(b); return hex(x.map((v, i) => v + (y[i] - v) * k)); };
const lum = (h) => { const [r, g, b] = rgb(h).map((v) => { v /= 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
function shade(h, l) {  // 同色相、同飽和度，只換明暗
  const [r, g, b] = rgb(h).map((v) => v / 255), hi = Math.max(r, g, b), lo = Math.min(r, g, b), d = hi - lo, m = (hi + lo) / 2;
  const s = d ? d / (1 - Math.abs(2 * m - 1)) : 0, c = (1 - Math.abs(2 * l - 1)) * s;
  return hex([r, g, b].map((v) => 255 * (l - c / 2 + (d ? (v - lo) / d * c : 0))));
}
function fix(c, on, need = 4.9) {  // 對每一種底都要夠清楚；留一點餘裕給淡色底
  const ok = (x) => on.every((b) => ratio(x, b) >= need);
  if (ok(c)) return c;
  const [r, g, b] = rgb(c), up = lum(on[0]) < .18;
  for (let l = (Math.max(r, g, b) + Math.min(r, g, b)) / 510; l >= 0 && l <= 1; l += up ? .005 : -.005) if (ok(shade(c, l))) return shade(c, l);
  return up ? "#ffffff" : "#000000";
}
function settle(c) {  // 明暗剛好在中間的底色，紅和綠不可能同時看得清楚：往較近的一邊調亮或調暗
  const l = lum(c);
  if (l <= .06 || l >= .42) return c;
  for (let k = .01; k < 1; k += .01) { const x = mix(c, l > .184 ? "#ffffff" : "#000000", k); if (l > .184 ? lum(x) >= .42 : lum(x) <= .06) return x; }
  return c;
}
const FIXED = {  // 底色: 卡片、文字、次要文字、框線（前兩組是原本網頁的顏色）
  [PINK]: ["#fff1ec", "#1a1817", "#5e5450", "#e9c4ba"], "#1c1512": ["#261d19", "#f3e9e4", "#b9aaa3", "#43352f"],
  "#ffffff": ["#f5f5f4", "#1a1817", "#57534e", "#d6d3d1"], "#121212": ["#1e1e1e", "#f2f2f2", "#b4b4b4", "#3d3d3d"]};
function palette(pick) {
  const bg = settle(pick.toLowerCase()), dark = lum(bg) < .18, f = FIXED[bg];
  const ink = f ? f[1] : dark ? "#f5f3f0" : "#1a1817";
  const panel = f ? f[0] : dark ? mix(bg, "#ffffff", .07) : lum(bg) > .9 ? mix(bg, "#000000", .04) : mix(bg, "#ffffff", .5), on = [bg, panel];
  const t = (light, night, need) => fix(dark ? night : light, on, need);
  const gain0 = t("#c3202f", "#ff7a75"), loss0 = t("#146c36", "#57cb84"), gb = mix(panel, gain0, .12), lb = mix(panel, loss0, .12);
  return {pick: pick.toLowerCase(), bg, panel, ink, dark, on, moved: bg !== pick.toLowerCase(), mute: f ? f[2] : fix(mix(ink, bg, .3), on), rule: f ? f[3] : mix(bg, ink, dark ? .24 : .18),
    gainBg: gb, lossBg: lb, gain: fix(gain0, [...on, gb]), loss: fix(loss0, [...on, lb]),
    up: t("#0d7680", "#3fb6bf"), dn: t("#990f3d", "#ef5d8a"), warn: t("#b88a00", "#e2b62e"), red: t("#d1242f", "#ff6b6b"), pp: t("#7a3fb0", "#bd95ec"),
    late: t("#9a3412", "#fdba74"), focus: t("#1d5fbf", "#7db4ff"), lv: ["#2563eb", "#0ea5e9", "#eab308", "#f97316", "#dc2626"].map((c) => fix(c, on)),
    s: ["#3987e5", "#d95926", "#199e70", "#c98500", "#d55181"].map((c) => fix(c, on, 3.1)), line: (c) => fix(c, on, 3.1)};
}
const black = (c) => ratio("#ffffff", c) >= 4.5 ? "#ffffff" : "#111111";  // 色塊上的字
const VARS = {
  main: (p) => ({bg: p.bg, panel: p.panel, ink: p.ink, mute: p.mute, rule: p.rule, up: p.up, dn: p.dn, warn: p.warn, hold: p.ink, gain: p.gain, loss: p.loss,
    "t-red": p.red, "t-pp": p.pp, "t-late": p.late, ...Object.fromEntries(p.lv.map((c, i) => ["t-l" + (i + 1), c]))}),
  trades: (p) => ({bg: p.bg, card: p.panel, fg: p.ink, muted: p.mute, line: p.rule, accent: p.ink, up: p.gain, dn: p.loss, "up-bg": p.gainBg, "dn-bg": p.lossBg,
    chart: p.mute, grid: p.rule, "on-accent": p.bg}),
  replay: (p) => ({bg: p.bg, panel: p.panel, raise: mix(p.panel, p.ink, .06), rule: p.rule, ink: p.ink, mute: p.mute, up: p.gain, dn: p.loss, act: p.ink, "on-act": p.bg,
    bh: p.mute, focus: p.focus, amber: p.warn, bad: p.red, "warn-bg": p.panel, "warn-rule": p.warn, "tip-bg": p.panel, "bd-ink": p.ink,
    "mk-tw": p.up, "mk-us": p.focus, "mk-other": p.warn, ...Object.fromEntries(p.s.flatMap((c, i) => [["s" + (i + 1), c], ["on" + (i + 1), black(c)]]))}),
  settings: (p) => ({bg: p.bg, panel: p.panel, rule: p.rule, ink: p.ink, mute: p.mute, up: p.up, dn: p.dn, focus: p.focus})};
const get = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
let live = null, used = [];
function state() {
  const m = live ? live.mode : get(KEY), c = live ? live.color : get(COLOR), color = HEX.test(c || "") ? c.toLowerCase() : PINK;
  return {mode: ["white", "black", "custom"].includes(m) ? m : "auto", color};
}
function apply() {
  const s = state(), auto = s.mode === "auto", old = auto && (kind === "replay" || kind === "settings");  // 這兩頁原本就是深色，沒選過就不動
  const p = old ? null : palette(auto ? PINK : {white: "#ffffff", black: "#121212", custom: s.color}[s.mode]);
  used.forEach((k) => root.style.removeProperty(k));
  used = [];
  root.dataset.skin = s.mode;
  root.style.colorScheme = p ? p.dark ? "dark" : "light" : "";
  if (p) for (const [k, v] of Object.entries(VARS[kind](p))) { root.style.setProperty("--" + k, v); used.push("--" + k); }
  Object.assign(api, s, {now: p});
  document.dispatchEvent(new Event("pagetheme"));
}
const api = window.PageTheme = {PINK, palette, ratio, black, fix, mix, now: null, mode: "auto", color: PINK,
  set(mode, color) {
    live = {mode, color: HEX.test(color || "") ? color : state().color};
    try { localStorage.setItem(COLOR, live.color); localStorage.setItem(KEY, mode); live = null; } catch { /* 存不了就只換這一次 */ }
    apply();
  }};
apply();
addEventListener("storage", (e) => { if (e.key === KEY || e.key === COLOR || e.key === null) apply(); });  // 內嵌的交易明細、其他分頁一起換
})();
