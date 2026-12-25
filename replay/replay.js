// 策略回放。資料來源一次給整段資料；畫面一律只讀到游標 cur 為止（買賣點、績效、座標範圍都一樣），
// 最終結果只在播放完或按「直接看結果」後才產生。資料格式見 docs/replay.md。
// 本機版和雲端版共用這一份：本機打 /api/replay，雲端先載入 replay-cloud.js 換成瀏覽器內運算（window.ReplayBackend）。
(() => {
"use strict";
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const COLORS = ["#3987e5", "#d95926", "#199e70", "#c98500", "#d55181"];
let UP = "#ff7a75", DN = "#57cb84", GAIN = UP, LOSS = DN;  // 賺賠一律紅賺綠賠；K 線看市場
let BH = "#9aa5b4", INK = "#e8ecf2", MUTE = "#9aa5b4", RULE = "#232a35", PANEL = "#12161d", ONINK = "#10141a", ZERO = "#4a5564", CROSS = "#8f9bb0", PLAIN = "#7db4ff", WHITE = "#fff", SELL = "#ff6b78";
const TONES = [...COLORS];
const skinned = () => typeof window !== "undefined" && window.PageTheme && window.PageTheme.now;
const onColor = (c) => skinned() ? window.PageTheme.black(c) : "#fff";
function marketTone(market) {  // 台美分開：美股綠漲紅跌，其他市場紅漲綠跌；統一顏色：全部紅漲綠跌
  let v = "split";
  try { if (localStorage.getItem("stock-page-tone") === "unify") v = "unify"; } catch { /* 讀不到就用預設 */ }
  if (typeof document !== "undefined" && document.documentElement) { document.documentElement.dataset.tone = v; if (market) document.documentElement.dataset.mkt = market; }
  [UP, DN] = market === "us" && v === "split" ? [LOSS, GAIN] : [GAIN, LOSS];
}
const CHART_MAS = [
  {key: "ma5", days: 5, label: "5 日線", color: "#f6c945", dash: [2.5, 2.5], lw: 1.4},
  {key: "ma10", days: 10, label: "10 日線", color: "#c084fc", dash: [], lw: 1.5},
  {key: "ma20", days: 20, label: "20 日線", color: "#eef2f7", dash: [], lw: 1.7},
  {key: "ma60", days: 60, label: "60 日線", color: "#94a3b8", dash: [8, 4], lw: 1.4},
];
const CHART_MA_KEYS = CHART_MAS.map((m) => m.key);
const MA_STYLE = Object.fromEntries(CHART_MAS.map((m) => [m.key, [m.color, m.dash, m.lw]]));
const MA_OTHER = ["#6f7c90", [1, 3], 1.3]; // 策略用到的其他天數
const MA_BASE = [...CHART_MAS.map((m) => m.color), MA_OTHER[0]];
const ORIGIN = [BH, INK, MUTE, RULE, PANEL, ONINK, ZERO, CROSS, PLAIN, WHITE, SELL, GAIN, LOSS];
function setSkin() {  // 網頁配色（theme.js 算好）；沒選過就維持原本的深色
  const p = skinned();
  [BH, INK, MUTE, RULE, PANEL, ONINK, ZERO, CROSS, PLAIN, WHITE, SELL, GAIN, LOSS] = p ? [p.mute, p.ink, p.mute, p.rule, p.panel, p.bg, p.mute, p.mute, p.focus, p.ink, p.line("#ff6b78"), p.gain, p.loss] : ORIGIN;
  COLORS.splice(0, 5, ...(p ? p.s : TONES));
  MA_BASE.forEach((c, i) => { const x = p ? p.line(c) : c; if (i < CHART_MAS.length) MA_STYLE[CHART_MAS[i].key][0] = CHART_MAS[i].color = x; else MA_OTHER[0] = x; });
  marketTone();
}
setSkin();
if (typeof document !== "undefined" && document.addEventListener) document.addEventListener("pagetheme", () => { setSkin(); if (D) { renderMaBar(); drawMain(); drawEquity(); if (entry && entry.state === "done") drawEntries(); } });
if (typeof window !== "undefined" && window.addEventListener) window.addEventListener("storage", (e) => { if (e.key === "stock-page-tone" || e.key === null) { marketTone(D && D.market); if (D) drawMain(); } });
const FONT = 'system-ui,"Noto Sans TC","Microsoft JhengHei UI",sans-serif';
const fmt = (x, nd = 2) => x == null ? "—" : x.toLocaleString("en-US", {minimumFractionDigits: nd, maximumFractionDigits: nd});
const price = (x) => fmt(x, x != null && Math.abs(x) >= 1000 ? 0 : 2);
const pct = (x, nd = 1) => {
  if (x == null) return "—";
  const v = Math.abs(x * 100) < 0.5 * Math.pow(10, -nd) ? 0 : x * 100;
  return (v > 0 ? "+" : "") + v.toLocaleString("en-US", {minimumFractionDigits: nd, maximumFractionDigits: nd}) + "%";
};
const cls = (x) => x > 0 ? "pos" : x < 0 ? "neg" : "";
const pcls = (x) => x > 0 ? "pup" : x < 0 ? "pdn" : "";  // 股價漲跌
const badge = (k) => `<span class="bd" style="background:var(--s${k + 1});color:var(--on${k + 1},#fff)">${k + 1}</span>`;
const CIRCLED = ["①", "②", "③", "④", "⑤"];
const circled = (k) => CIRCLED[k] || `${k + 1}`;
const MARKET_SEARCH = {tw: "台股", us: "美股", jp: "日股", kr: "韓股"};
const fmtWinRate = (r) => {
  if (r == null) return "—";
  const v = Math.round(r * 1000) / 10;
  return (Number.isInteger(v) ? v.toFixed(0) : v.toFixed(1)) + "%";
};
const beat = (m, b) => {
  const d = (m.total_return - b.total_return) * 100;
  return Math.abs(d) < 0.05 ? "和買進持有差不多" : `${d > 0 ? "贏" : "輸"}買進持有 ${fmt(Math.abs(d), 1)} 個百分點`;
};
const WD = "日一二三四五六";
const day = (t) => `${t.slice(0, 10)}（${WD[new Date(t.slice(0, 10) + "T00:00:00Z").getUTCDay()]}）`;
const press = (box, b) => box.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
const hexRgba = (hex, a) => `rgba(${parseInt(hex.slice(1, 3), 16)},${parseInt(hex.slice(3, 5), 16)},${parseInt(hex.slice(5, 7), 16)},${a})`;

// ---------------------------------------------------------------- K 線查詢與明細連動（純函式，供測試直接驗證）
function dayDiff(a, b) {
  const toMs = (s) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
  return Math.round((toMs(b) - toMs(a)) / 864e5);
}
function pctNum(r) { return String(Math.round(r * 1e6) / 1e4); }
// 進階選項的數值寫法與白話說明；用字和 replay.adv_text 相同
const signed = (v) => (v > 0 ? "+" : "") + fmt(v, 2) + "%";
const runText = (v) => v ? `連${v > 0 ? "買" : "賣"} ${fmt(Math.abs(v), 0)} 日` : "當天沒有買賣超";
const netText = (v) => v ? `${v > 0 ? "買" : "賣"}超 ${fmt(Math.abs(v), 2)}%` : "買賣超 0%";
const known = (f) => (v) => v == null ? "沒有資料" : f(v);
const ADV_VALUE = {bias20: known((v) => "乖離率 " + signed(v)), bias60: known((v) => "乖離率 " + signed(v)), margin: known((v) => `維持率 ${fmt(v, 2)}%`),
  frun: known(runText), trun: known(runText), fpct: known(netText), tpct: known(netText)};
const chgText = (v) => v == null ? "沒有資料" : `比前一日 ${signed(v)}`;
const ddText = (v, close) => v == null ? "沒有資料" : v > -0.005 ? "就是歷史最高收盤" : `距高點 ${fmt(v, 2)}%（歷史最高收盤 ${price(close / (1 + v / 100))}）`;
const ADV_TEXT = {
  bias_low: (c) => `${c.ma} 日線乖離率 -${c.pct}% 以下`, bias_cap: (c) => `${c.ma} 日線乖離率不高於 +${c.pct}%`, bias_high: (c) => `${c.ma} 日線乖離率 +${c.pct}% 以上`,
  margin: (c) => `大盤融資維持率${c.mode === "below" ? "低於" : "不低於"} ${c.value}%`,
  foreign_run: (c) => `外資連${c.side === "buy" ? "買" : "賣"} ${c.n} 日以上`, trust_run: (c) => `投信連${c.side === "buy" ? "買" : "賣"} ${c.n} 日以上`,
  foreign_pct: (c) => `外資 20 日累計${c.side === "buy" ? "買" : "賣"}超達成交量 ${c.pct}% 以上`, trust_pct: (c) => `投信 20 日累計${c.side === "buy" ? "買" : "賣"}超達成交量 ${c.pct}% 以上`,
};
// 策略進場時，收盤一定在哪幾條均線之上（任一成立的策略要每個條件都要求才算）
function aboveMas(s) {
  const each = s.entry.map((c) => c.type === "above_ma" ? [+c.n] : c.type === "ma_stack" && c.mode === "close_above" ? [+c.a, +c.b, +c.c] : c.type === "sanyang" ? [5, 10, 20] : c.type === "sihai" ? [5, 10, 20, 60] : []); // 同 ma_state.py
  return s.logic === "any" ? each.reduce((x, y) => x.filter((n) => y.includes(n))) : each.flat();
}
// 一定不會有交易的組合。strategies：[{name, logic, entry}]；回傳 [{name, why}]
function advConflicts(strategies, adv) {
  const list = adv && adv.entry || [], out = [];
  if (!list.length) return out;
  const all = adv.logic !== "any";
  for (const who of all ? ["foreign", "trust"] : []) {
    const run = list.find((c) => c.type === who + "_run"), net = list.find((c) => c.type === who + "_pct");
    if (run && net && run.n >= 20 && run.side !== net.side) return strategies.map((s) => ({name: s.name, why: `「${ADV_TEXT[run.type](run)}」和「${ADV_TEXT[net.type](net)}」不可能同時成立`}));
  }
  for (const s of strategies) {
    const above = aboveMas(s), bad = list.filter((c) => (c.type === "bias_low" || (c.type === "bias_cap" && c.pct === 0)) && above.includes(+c.ma));
    if (all ? bad.length : bad.length === list.length) out.push({name: s.name, why: `進場要求收盤站上 ${bad[0].ma} 日線，又要求「${ADV_TEXT[bad[0].type](bad[0])}」`});
  }
  return out;
}
// 自訂策略自己的條件打架。err＝永遠不會買；hint＝買了隔天就會賣
function customTrap(c) {
  const deep = c.entry.some((x) => x.type === "drawdown" || x.type === "plunge"), drop = c.entry.some((x) => x.type === "drawdown"), quick = c.exit.some((x) => x.type === "below_ma" || x.type === "sansheng" || x.type === "simian");
  if (deep && !c.entry.some((x) => x.type === "oversold" || x.type === "under_ma")) {
    return {err: "", hint: (quick ? "跌深時收盤多半在均線下，用「跌破 N 日線」或三聲無奈、四面楚歌賣，常常買了隔天就賣，建議改用「由上往下跌破 N 日線」。" : "")
      + (drop && c.entry.length === 1 ? "自訂策略賣出後，只要還在跌幅門檻以下就會再買；要同一段回落只買一次，請用內建的「高點回落」。" : "")};
  }
  if (c.logic !== "any" && c.entry.some((x) => x.type === "ma_stack" && x.mode === "bear") && quick) {
    return {err: "", hint: "空頭排列時收盤多半在均線下，用「跌破 N 日線」或三聲無奈、四面楚歌賣，常常買了隔天就賣，建議改用「站回 N 日線」。自訂策略只做多；要放空請用內建的「均線空頭放空」。"};
  }
  const below = c.entry.filter((x) => x.type === "oversold" || x.type === "under_ma").map((x) => +(x.ma || x.n)), above = aboveMas(c);
  if (c.logic === "any" || !below.length) return {err: "", hint: ""};
  const n = below.find((x) => above.includes(x)), out = c.exit.find((x) => x.type === "below_ma" && below.includes(+x.n));
  return {err: n ? `買進條件同時要求在 ${n} 日線上和線下，不會有交易，請取消其中一個` : "",
    hint: out ? `在 ${out.n} 日線下買進，隔天就會因為「跌破 ${out.n} 日線」賣掉。賣出建議改用「站回 N 日線」或「由上往下跌破 N 日線」。` : ""};
}
// 這檔股票能不能用這一項：回傳不能用的原因，能用就是空字串。symbol 空白（還沒選）時不擋
function advReason(type, symbol, market, A) {
  if (!symbol || type.startsWith("bias")) return "";
  if (market !== "tw") return `只限台股，${symbol} 不適用`;
  if (type === "margin") return A.margin ? "" : "目前沒有融資維持率資料";
  return A.chips[symbol.replace(/\.TWO?$/, "")] ? "" : `沒有 ${symbol} 的外資、投信資料（目前收錄 ${Object.keys(A.chips).length} 檔台股）`;
}
function marketOfText(m, text) {
  const q = String(text || "").trim().toUpperCase(), s = findStocksIn(m, q).find((x) => isExactStock(x, q));
  if (s) return {symbol: s.ticker || s.symbol, market: s.market};
  return {symbol: q, market: /^\d{4,6}[A-Z]?(\.TWO?)?$/.test(q) ? "tw" : q.endsWith(".T") ? "jp" : /\.K[SQ]$/.test(q) ? "kr" : "us"};
}
function buyReasonOf(s, t) {
  if (t.sig_in >= 0 && Array.isArray(s.entry)) {
    const hit = s.entry.concat(s.filter ? s.filter.conds : []).filter((c) => c.flags && c.flags[t.sig_in] === "1").map((c) => c.label);
    if (hit.length) return hit.join("、");
  }
  return s.rule && s.rule.entry ? s.rule.entry : "策略進場";
}
function sellReasonOf(s, t) {
  if (t.reason === "停損" && s.stop_loss > 0) return `${pctNum(s.stop_loss)}% 停損`;
  if (t.reason === "移動停損" && s.trailing > 0) return `${pctNum(s.trailing)}% 移動停損`;
  return t.reason || "策略出場";
}
// 成交依據：逐項列出條件、數值和是否達標。收盤判斷的看訊號日（成交前一個交易日）的數值；盤中停損看當天的最低價或開盤價。
// 回傳 {date, head, items: [{ok, text}]}；ok 為 null 是單純列數字，不判斷達標
const SERIES_NAME = {k: "K", d: "D", rsi: "RSI", dif: "DIF", dea: "DEA", volr: "量比", dd: "距高點", chg: "單日漲跌"};
const seriesName = (u) => SERIES_NAME[u] || `${u.slice(2)} 日線`;
function showNums(vals, nd) { // 取整後看起來一樣、實際不同時多留幾位小數，免得寫成「2,307 站上 2,307」
  const v = vals.filter((x) => x != null).map((x) => Math.round(x * 1e4) / 1e4), uniq = new Set(v).size, f = (n) => (x) => n == null ? price(x) : fmt(x, n);
  let n = nd;
  while (new Set(v.map(f(n))).size < uniq && (n == null || n < 4)) n = n == null ? 2 : n + 1;
  return vals.map(f(n));
}
const FLOOR = "收盤跌破進場訊號日和前一天的最低價", TURN = "當天止跌：", TURN_TEXT = "當天止跌：收盤高於開盤，且收在當天高低區間的上半部", VOL2 = "當天或前一天成交量";
function condNumbers(d, c, b, ok, s) { // b＝K 棒序號
  const B = d.bars;
  if (c.label === FLOOR && s && s.floor) {
    const [x, y] = showNums([B.c[b], s.floor[b - B.context]], null);
    return `收盤 ${x} ${ok ? "" : "未"}跌破進場訊號日和前一天的最低價 ${y}`;
  }
  if (c.label.startsWith(TURN)) {
    const [x, y] = showNums([B.c[b], B.o[b]], null), r = B.h[b] - B.l[b];
    return `${c.label}：開盤 ${y}、收盤 ${x}${r > 0 ? `，收在當天高低區間由下往上 ${fmt((B.c[b] - B.l[b]) / r * 100, 0)}% 的位置` : "，整天只有一個價"}`;
  }
  if (c.label.startsWith(VOL2)) return `${c.label}：當天量比 ${fmt(d.series.volr[b], 2)}${b > 0 ? `、前一天 ${fmt(d.series.volr[b - 1], 2)}` : ""}`;
  if (!c.uses.length) return c.label;
  if (c.uses[0] === "dd") return `${c.label}：收盤 ${price(d.bars.c[b])}，${ddText(d.series.dd[b], d.bars.c[b])}`;
  if (c.uses[0] === "chg") return `${c.label}：收盤 ${price(d.bars.c[b])}，${chgText(d.series.chg[b])}，量比 ${fmt(d.series.volr[b], 2)}`;
  const round = /^收盤跌破 (\d+) 日線（進場後要先站上過）$/.exec(c.label);
  if (round) {
    const m = d.series[c.uses[0]][b], [x, y] = showNums([d.bars.c[b], m], null), low = d.bars.c[b] < m;
    return `收盤 ${x} ${ok ? "" : low ? "低於" : "未"}${low && !ok ? "" : "跌破"} ${round[1]} 日線 ${y}${ok ? "，進場後曾站上" : low ? "，但進場後還未站上過" : ""}`;
  }
  if (ADV_VALUE[c.uses[0]]) return `${c.label}：${c.uses.map((u) => ADV_VALUE[u] ? ADV_VALUE[u](d.series[u][b]) : `${seriesName(u)} ${fmt(d.series[u][b], 2)}`).join("、")}`;
  const S = d.series, close = d.bars.c[b], ma = c.uses.every((u) => /^ma\d+$/.test(u));
  const one = /^收盤(站上|跌破|站回|低於|由上往下跌破) (\d+) 日線$/.exec(c.label);
  if (one) {
    const m = S[c.uses[0]], down = one[1] === "由上往下跌破" && b > 0, [x, y, x0, y0] = showNums([close, m[b], ...(down ? [d.bars.c[b - 1], m[b - 1]] : [])], null);
    return `收盤 ${x} ${ok ? "" : "未"}${one[1]} ${one[2]} 日線 ${y}${down ? `（前一日收盤 ${x0}、均線 ${y0}）` : ""}`;
  }
  const nd = ma ? null : c.uses.some((u) => u === "dif" || u === "dea" || u === "volr") ? 2 : 1, names = c.uses.map(seriesName);
  const withClose = ma && /^收盤|（收盤都/.test(c.label), cross = /穿越|叉/.test(c.label) && b > 0;
  const now = c.uses.map((u) => S[u][b]), old = cross ? c.uses.map((u) => S[u][b - 1]) : [];
  const t = showNums((withClose ? [close] : []).concat(now, old), nd), cur = withClose ? t.slice(1) : t;
  const say = (from) => names.map((m, j) => `${m} ${cur[from + j]}`).join("、");
  return `${c.label}：${withClose ? `收盤 ${t[0]}、` : ""}${say(0)}${cross ? `（前一日 ${say(names.length)}）` : ""}`;
}
// 現在空手的話：用最新一根收完的日 K，假設沒有過去持倉。訊號由引擎算（s.now）；這裡列出還差什麼
// 回放不是跑到最新資料日時回傳 stale，不判斷；引擎是舊版、沒有這個欄位時回傳 null
function flatNow(d) {
  if (!d || !d.latest || !d.strategies.every((s) => s.now !== undefined)) return null;
  if (d.end !== d.latest) return {stale: true, end: d.end, latest: d.latest};
  const b = d.bars.t.length - 1, i = b - d.bars.context, lost = (c) => c.uses.some((u) => !d.series[u] || d.series[u][b] == null);
  const rows = d.strategies.map((s, k) => {
    const of = (from) => from.filter((c) => c.uses.length || c.label.startsWith(TURN) || c.label.startsWith(VOL2)) // 「這一段回落還沒買過」看的是回放裡的持倉，不列
      .map((c) => { const ok = c.flags[i] === "1"; return {ok: !ok && lost(c) ? null : ok, text: condNumbers(d, c, b, ok, s)}; });
    const main = of(s.entry), f = s.filter, extra = f ? of(f.conds).map((x) => ({...x, text: `篩選：${x.text}`})) : [];
    const need = (items, logic) => logic === "all" || !items.some((x) => x.ok) ? items.filter((x) => !x.ok) : [];
    const miss = need(main, s.logic).concat(need(extra, f ? f.logic : "all")), either = [[main, s.logic], [extra, f && f.logic]].some(([m, g]) => g === "any" && m.length > 1 && need(m, g).length);
    const last = s.trades[s.trades.length - 1];
    return {k, name: s.name, signal: s.now, items: s.now ? main.concat(extra).filter((x) => x.ok) : miss, either, held: last && last.open ? d.bars.t[d.bars.context + last.in] : null};
  });
  return {date: d.end, start: d.start, rows};
}
function tradeEvidence(d, s, t, side) {
  const C = d.bars.context, B = d.bars, conds = side === "buy" ? s.entry : s.exit;
  const list = (i, from = conds) => from.map((c) => { const ok = c.flags[i] === "1"; return {ok, label: c.label, text: condNumbers(d, c, C + i, ok, s)}; });
  const any = (items, act) => { const hit = items.filter((x) => x.ok).map((x) => x.label); return items.length > 1 ? `任一成立就${act}，這次觸發：${hit.join("、")}` : ""; };
  if (side === "buy") {
    const items = list(t.sig_in), f = s.filter;
    const head = [items.length < 2 ? "" : s.logic === "all" ? "全部成立才買" : any(items, "買"),
      f ? `進階篩選${f.conds.length < 2 ? "也要成立" : f.logic === "all" ? "也要全部成立" : "也要有一項成立"}` : ""].filter(Boolean).join("；");
    return {date: B.t[C + t.sig_in], head, items: f ? items.concat(list(t.sig_in, f.conds).map((x) => ({...x, text: `篩選：${x.text}`}))) : items};
  }
  const i = t.sig_out, b = C + i, stop = s.stop ? s.stop[i] : null;
  if (t.target) {
    const [tg, op, hi, px] = showNums([s.target[i], B.o[b], B.h[b], t.out_px], null), up = B.o[b] >= s.target[i];
    return {date: B.t[b], intraday: true, head: "", items: up
      ? [{ok: true, text: `開盤 ${op} 已在 20 日線 ${tg} 以上（前一天算好的）`}, {ok: null, text: `用開盤價 ${px} 成交`}]
      : [{ok: true, text: `當天最高 ${hi} 碰到 20 日線 ${tg}（前一天算好的）`}, {ok: null, text: `用 20 日線的價格 ${px} 成交`}]};
  }
  if (t.intraday && s.side === "short") { // 放空的停損在上方：盤中最高價碰到就回補
    const [sp, op, hi, px] = showNums([stop, B.o[b], B.h[b], t.out_px], null);
    return {date: B.t[b], intraday: true, head: "", items: t.gap
      ? [{ok: true, text: `開盤 ${op} 已漲過${t.reason}價 ${sp}`}, {ok: null, text: `用開盤價 ${px} 回補`}]
      : [{ok: true, text: `當天最高 ${hi} 碰到${t.reason}價 ${sp}`}, {ok: null, text: `用${t.reason}價 ${px} 回補`}]};
  }
  if (t.intraday) {
    const [sp, op, lo, px] = showNums([stop, B.o[b], B.l[b], t.out_px], null);
    return {date: B.t[b], intraday: true, head: "", items: t.gap
      ? [{ok: true, text: `開盤 ${op} 已跌破${t.reason}價 ${sp}`}, {ok: null, text: `用開盤價 ${px} 成交`}]
      : [{ok: true, text: `當天最低 ${lo} 碰到${t.reason}價 ${sp}`}, {ok: null, text: `用${t.reason}價 ${px} 成交`}]};
  }
  const items = list(i);
  if (stop != null && s.side === "short") {
    const [hi, sp] = showNums([B.h[b], stop], null);
    items.unshift({ok: !!t.stop, label: "碰到停損價", text: `訊號日最高 ${hi} ${t.stop ? "碰到" : "未碰到"}停損價 ${sp}`});
  } else if (stop != null) {
    const [lo, sp] = showNums([B.l[b], stop], null), name = t.stop ? t.reason : s.trailing > 0 ? "停損／移動停損" : "停損";
    items.unshift({ok: !!t.stop, label: `碰到${name}價`, text: `訊號日最低 ${lo} ${t.stop ? "碰到" : "未碰到"}${name}價 ${sp}`});
  }
  return {date: B.t[b], head: any(items, "賣"), items};
}
function inspectBar(d, barIdx, curDay) {
  if (!d || !d.bars || !d.bars.t) return null;
  const ctx = d.bars.context, maxIdx = Math.min(d.bars.t.length - 1, ctx + curDay);
  if (barIdx == null || barIdx < 0 || barIdx > maxIdx) return null;
  const B = d.bars, prevC = barIdx > 0 ? B.c[barIdx - 1] : null;
  const base = {barIdx, i: barIdx - ctx, date: B.t[barIdx], o: B.o[barIdx], h: B.h[barIdx], l: B.l[barIdx], c: B.c[barIdx],
    ch: prevC ? B.c[barIdx] / prevC - 1 : null, beforeStart: barIdx < ctx, rows: [], matchedTrades: []};
  if (barIdx < ctx) return base;
  const i = barIdx - ctx;
  d.strategies.forEach((s, k) => {
    const actions = [];
    s.trades.forEach((t, ti) => {
      if (t.in > curDay) return;
      const closedVisible = !t.open && t.out <= curDay;
      if (t.in === i && closedVisible && t.out === i) {
        actions.push({kind: "buy_sell", status: "買進＋賣出", k, ti, trade: t, inPx: t.in_px, buyReason: buyReasonOf(s, t),
          outPx: t.out_px, sellReason: sellReasonOf(s, t), ret: t.ret});
        base.matchedTrades.push({k, ti, exact: "both"});
      } else if (closedVisible && t.out === i) {
        actions.push({kind: "sell", status: "賣出", k, ti, trade: t, outPx: t.out_px, reason: sellReasonOf(s, t), ret: t.ret});
        base.matchedTrades.push({k, ti, exact: "sell"});
      } else if (t.in === i) {
        actions.push({kind: "buy", status: "買進", k, ti, trade: t, inPx: t.in_px, reason: buyReasonOf(s, t)});
        base.matchedTrades.push({k, ti, exact: "buy"});
      } else if (t.in < i && (t.open ? i <= t.out : i < t.out)) {
        actions.push({kind: "hold", status: "持有中", k, ti, trade: t, inDate: B.t[ctx + t.in], inPx: t.in_px,
          ret: B.c[barIdx] / t.in_px - 1, days: dayDiff(B.t[ctx + t.in], B.t[barIdx]), tradeDays: i - t.in});
        base.matchedTrades.push({k, ti, exact: null});
      }
    });
    // 同一天若同時有賣舊單與買新單，先列賣出再列買進，照發生順序
    actions.sort((a, b) => (a.kind === "sell" ? 0 : 1) - (b.kind === "sell" ? 0 : 1));
    if (!actions.length) actions.push({kind: "flat", status: "空手", k});
    base.rows.push({k, name: s.name, actions});
  });
  return base;
}
function matchLogEvent(ev, inspection, pTrade, curDay) {
  if (!ev || ev.i > curDay) return {hit: false, exact: false};
  if (inspection && inspection.matchedTrades.length) {
    let hit = false, exact = false;
    for (const m of inspection.matchedTrades) {
      if (m.k === ev.k && m.ti === ev.ti) {
        hit = true;
        if ((ev.buy && (m.exact === "buy" || m.exact === "both")) || (!ev.buy && (m.exact === "sell" || m.exact === "both"))) exact = true;
      }
    }
    return {hit, exact};
  }
  if (!inspection && pTrade && pTrade.k === ev.k && pTrade.ti === ev.ti) return {hit: true, exact: false};
  return {hit: false, exact: false};
}
function tradeHighlightSpan(d, pTrade, curDay) {
  if (!d || !pTrade) return null;
  const s = d.strategies[pTrade.k], t = s && s.trades[pTrade.ti];
  if (!t || t.in > curDay) return null;
  const ctx = d.bars.context, closed = !t.open && t.out <= curDay;
  return {k: pTrade.k, ti: pTrade.ti, startIdx: ctx + t.in, endIdx: ctx + (closed ? t.out : curDay),
    closed, inDate: d.bars.t[ctx + t.in], outDate: closed ? d.bars.t[ctx + t.out] : null};
}
// 整段資料裡最寬的價格與漲跌幅（1,000 以上不帶小數，所以 999.99 可能比 1,234 寬；正負號取較寬的 +）
function widestQuote(b) {
  let big = 0, small = 0, ch = 0;
  for (const a of [b.o, b.h, b.l, b.c]) for (const x of a) { if (x >= 1000) big = Math.max(big, x); else if (x != null) small = Math.max(small, x); }
  for (let i = 1; i < b.c.length; i++) if (b.c[i] != null && b.c[i - 1]) ch = Math.max(ch, Math.abs(b.c[i] / b.c[i - 1] - 1));
  return {p: price(big).length > price(small).length ? big : small, ch};
}
function catalogStocks(m) {
  if (m && Array.isArray(m.stocks) && m.stocks.length) return m.stocks;
  return (m && Array.isArray(m.watchlist) ? m.watchlist : []).map((w) => ({symbol: w.symbol, name: w.name || "", group: "watch", groups: ["watch"]}));
}
function catLabel(m, key) {
  const c = m && Array.isArray(m.categories) ? m.categories.find((x) => x.key === key) : null;
  return c ? c.label : key;
}
function isExactStock(s, text) {
  const q = String(text || "").trim().toUpperCase();
  if (!s || !q) return false;
  return s.symbol === q || s.ticker === q || s.symbol.split(".")[0] === q || (s.name || "").toUpperCase() === q;
}
function marketCodeOf(s) {
  if (s && s.market) return s.market;
  const q = String((s && (s.ticker || s.symbol)) || "").trim().toUpperCase();
  return /^\d{4,6}[A-Z]?(\.TWO?)?$/.test(q) ? "tw" : q.endsWith(".T") ? "jp" : /\.K[SQ]$/.test(q) ? "kr" : "us";
}
function marketBucket(s) {
  const mk = marketCodeOf(s);
  return mk === "tw" || mk === "us" ? mk : "other";
}
function marketTag(s) {
  return {tw: "台", us: "美", jp: "日", kr: "韓"}[marketCodeOf(s)] || "外";
}
function findStocksIn(m, text) {
  const q = String(text || "").trim().toUpperCase(), list = catalogStocks(m);
  if (!q) return [];
  const exact = list.find((s) => s.symbol === q || s.ticker === q || (s.name || "").toUpperCase() === q);
  if (exact) return [exact];
  const bare = list.find((s) => s.symbol.split(".")[0] === q);
  if (bare) return [bare];
  return list.filter((s) =>
    s.symbol.includes(q)
    || (s.ticker || "").includes(q)
    || (s.name || "").toUpperCase().includes(q)
    || (MARKET_SEARCH[marketCodeOf(s)] || "").includes(q)
    || (s.groups || [s.group]).some((g) => String(g).toUpperCase().includes(q) || catLabel(m, g).toUpperCase().includes(q)));
}
function stocksInCategory(m, catKey) {
  const list = catalogStocks(m);
  if (catKey === "all") return list;
  const bySym = new Map(list.map((s) => [s.symbol, s]));
  const cat = m && Array.isArray(m.categories) ? m.categories.find((c) => c.key === catKey) : null;
  if (cat && Array.isArray(cat.symbols)) return cat.symbols.map((sym) => bySym.get(sym)).filter(Boolean);
  return list.filter((s) => (s.groups || [s.group]).includes(catKey));
}
function stocksInMarket(m, mktKey) {
  const list = catalogStocks(m);
  return mktKey === "all" ? list : list.filter((s) => marketBucket(s) === mktKey);
}
function stocksInMarketAndCategory(m, mktKey, catKey) {
  const list = stocksInCategory(m, catKey);
  return mktKey === "all" ? list : list.filter((s) => marketBucket(s) === mktKey);
}
function categoriesForMarket(m, mktKey) {
  const cats = (m && Array.isArray(m.categories) ? m.categories : []);
  return cats.map((c) => ({key: c.key, label: c.label, items: stocksInMarketAndCategory(m, mktKey, c.key)})).filter((c) => c.items.length > 0);
}
// 策略清單分組：短線／波段／中長期，看賣出規則（分組、順序和天數都是 meta 給的固定資料，不在網頁重算）
const groupPresets = (m) => m.preset_groups.map((g) => ({...g, items: g.presets.map((k) => m.presets.find((p) => p.key === k)).filter(Boolean)}));
// 多頭時用／空頭時用：看進場條件，分類是 meta 給的固定資料（replay.REGIME_GROUPS）。只用來提示、標亮，清單順序照舊；放空的另外標「放空」
const REGIME_TAG = {bull: "多頭時用", bear: "空頭時用", any: "都適用"};
const isShort = (s) => !!s && s.side === "short";
function stratRegime(m, s) { // 結果裡的一套策略屬於哪一類；自訂策略看進場有沒有空頭排列
  const p = m && m.presets && !/^custom/.test(s.key || "") ? m.presets.find((x) => x.key === s.key) : null;
  if (p && p.regime) return p.regime;
  return (s.entry || []).some((c) => /^均線空頭排列/.test(c.label || "") || (c.type === "ma_stack" && c.mode === "bear")) ? "bear" : "any";
}
const REGIME_WORD = {bull: "多頭排列（5 日線＞20 日線＞60 日線）", bear: "空頭排列（5 日線＜20 日線＜60 日線）", range: "盤整（5／20／60 日線沒有排好）"};
const regimeText = (r) => r && REGIME_WORD[r.state] ? `${REGIME_WORD[r.state]}，${r.date} 收盤` : "";
const regimeHint = (r) => r && r.state === "bear" ? `目前空頭排列（5 日線＜20 日線＜60 日線，${r.date} 收盤），可看標「空頭時用」的策略。` : "";
// 這次最賺：多頭時用、都適用的為主；有選空頭時用的另列一行參考。只選了空頭時用的，主行就從它們挑
function bestSplit(M, names, classes, fewLimit = 30) {
  const bear = classes.map((c, k) => c === "bear" ? k : -1).filter((k) => k >= 0), rest = classes.map((c, k) => c === "bear" ? -1 : k).filter((k) => k >= 0);
  if (!rest.length) return {main: bestStrategySummary(M, names, fewLimit), ref: null, mainBear: true};
  return {main: bestStrategySummary(M, names, fewLimit, rest), ref: bear.length ? bestStrategySummary(M, names, fewLimit, bear) : null, mainBear: false};
}
const pickedIn = (items, chosenIds) => items.filter((p) => (chosenIds || []).includes("p:" + p.key)).length;
const groupOpen = (g, chosenIds) => pickedIn(g.items, chosenIds) > 0 || g.items.some((p) => p.key === "hold3"); // 預設展開：有勾選的，和現行三線那一組
const holdText = (p, scope) => `抱多久：全部的單中位數 ${p.hold.median}、平均 ${p.hold.mean} 個交易日，中間一半在 ${p.hold.p25} 到 ${p.hold.p75} 天；賺錢的單中位數 ${p.hold.win_median} 天。統計${scope}、已賣出的 ${p.hold.n.toLocaleString("en-US")} 筆（賺錢 ${p.hold.win_n.toLocaleString("en-US")} 筆）${p.tune ? "；改了上面的數字，天數可能不同" : ""}。分組看的是賣出規則，不代表一定抱那麼久，也不代表比較會賺。`;
// 高點回落、爆量大跌的可調數字：這檔套一般股票還是正2 的門檻（名單在 meta.lev2，不用名稱或代號猜）
const isLev2 = (m, symbol) => (m.lev2 || []).includes(String(symbol || "").toUpperCase().replace(/\.TWO?$/, ""));
const tuneDefaults = (p) => Object.fromEntries(p.tune.map((t) => [t.key, t.default]));
const tuneBad = (p, v) => p.tune.find((t) => t.choices.length ? !t.choices.some(([k]) => k === v[t.key]) : !(typeof v[t.key] === "number" && v[t.key] >= t.min && v[t.key] <= t.max && (t.step !== 1 || Number.isInteger(v[t.key]))));
function tuneRule(p, v) { // 文字和 replay.Spec.rule 相同
  if (p.key === "bounce") return {entry: `20 日線乖離率 -${v.pct}% 以下（正2 用 ${v.lev}%），且當天或前一天成交量達前 20 日均量 ${v.mult} 倍，且${TURN_TEXT}。${p.tail}`,
    exit: p.rule.exit.replace(/持有滿 \d+ 個交易日/, `持有滿 ${v.days} 個交易日`)};
  if (p.key === "plunge") return {entry: `收盤比前一日跌 ${v.drop}% 以上且成交量達前 20 日均量 ${v.mult} 倍。${p.tail}`, exit: p.rule.exit};
  const deep = `收盤距歷史最高收盤跌 ${v.pct}% 以上（正2 用 ${v.lev}%）`;
  return {entry: deep + (v.mult == null ? "" : `，且成交量達前 20 日均量 ${v.mult} 倍`) + `。${p.tail}`, exit: p.rule.exit};
}
const LEV30_NOTE = "正2 選 30%：00631L 歷史上跌這麼深只有約 8 波，次數少，還不能算證實。不能套到其他正2；遇到長空頭可能大賠。"; // 只有「高點回落」有 30% 這個選項
function tuneNow(m, symbol, v) { // 目前套用哪一種門檻
  if (v.lev === "30" && (!symbol || isLev2(m, symbol))) return `${tuneNow(m, symbol, {...v, lev: 30})}。${LEV30_NOTE}`;
  if (v.lev == null) return `所有股票都用這組數字${symbol && isLev2(m, symbol) ? `。${symbol} 是正2，每天漲跌約 2 倍，比較容易達標` : ""}`;
  if (!symbol) return `還沒選股票。一般股票用 ${v.pct}%，正2 用 ${v.lev}%`;
  return isLev2(m, symbol) ? `目前套用：正2 門檻 ${v.lev}%（${symbol} 在 2 倍做多名單裡）`
    : `目前套用：一般股票門檻 ${v.pct}%（${symbol} 不在 2 倍做多名單裡）`;
}
// 圖表下方精簡統計：嚴格只看 0..cur，不讀未來交易與未平倉交易的期末損益（播到最後一天 cur===N-1 才納入期末未賣出部位）
function statsAtDay(s, curDay, isEnd) {
  let closed = 0, wins = 0, holding = false, openEnd = false, endOpenWin = false;
  for (const t of (s && s.trades) || []) {
    if (t.in > curDay) continue;
    if (!t.open && t.out <= curDay) {
      closed++;
      if (t.pnl > 0) wins++;
    } else {
      holding = true;
      if (isEnd && t.open) {
        openEnd = true;
        endOpenWin = t.pnl > 0;
      }
    }
  }
  const trades = openEnd ? closed + 1 : closed;
  const totalWins = openEnd && endOpenWin ? wins + 1 : wins;
  const winRate = trades > 0 ? totalWins / trades : null;
  const ret = s && Array.isArray(s.equity) && curDay >= 0 && curDay < s.equity.length ? s.equity[curDay] : 0;
  return {trades, wins: totalWins, winRate, holding: !openEnd && holding, openEnd, ret};
}
// 結果區排序與總結：依總報酬由高到低排；總結點出最賺的策略並與買進持有對照
function rankResultRows(M, names) {
  const rows = M.strategies.map((m, k) => ({isBh: false, k, key: "s:" + k, name: names[k], m, order: k}));
  rows.push({isBh: true, k: -1, key: "bh", name: "買進持有", m: M.buy_hold, order: 999});
  return rows.sort((a, b) => (b.m.total_return - a.m.total_return) || (a.order - b.order));
}
function bestStrategySummary(M, names, fewLimit = 30, only = null) { // only：只從這幾套裡挑（序號）
  if (!M || !Array.isArray(M.strategies) || !M.strategies.length) return null;
  const ks = only || M.strategies.map((_, k) => k);
  if (!ks.length) return null;
  let best = {k: ks[0], m: M.strategies[ks[0]]};
  for (const k of ks.slice(1)) {
    if (M.strategies[k].total_return > best.m.total_return) best = {k, m: M.strategies[k]};
  }
  const b = M.buy_hold, name = names[best.k], vsBh = beat(best.m, b), few = best.m.trades < fewLimit;
  const text = `這次最賺：${circled(best.k)} ${name} 總報酬 ${pct(best.m.total_return)}（最大回撤 ${pct(best.m.max_drawdown)}），${vsBh}（買進持有 ${pct(b.total_return)}，回撤 ${pct(b.max_drawdown)}）${few ? `；僅 ${best.m.trades} 筆交易，樣本數偏少` : ""}。`;
  return {k: best.k, num: best.k + 1, name, m: best.m, bh: b, vsBh, few, text};
}
// 換不同進場點測試的統計（本機、雲端共用）。points：[{date, strategies: [{total_return, max_drawdown, trades}], buy_hold}]
function median(a) {
  const s = a.slice().sort((x, y) => x - y), h = s.length >> 1;
  return s.length ? s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2 : null;
}
function entrySummary(points, names) {
  const n = points.length, row = (k) => {
    const ms = points.map((p) => k < 0 ? p.buy_hold : p.strategies[k]), rets = ms.map((m) => m.total_return);
    const at = (v) => { const i = rets.indexOf(v); return {i, v, date: points[i].date}; };
    return {k, isBh: k < 0, name: k < 0 ? "買進持有" : names[k], n, median: median(rets), worst: at(Math.min(...rets)), best: at(Math.max(...rets)),
      drawdown: median(ms.map((m) => m.max_drawdown)), none: ms.filter((m) => !m.trades).length,
      beat: k < 0 ? null : points.filter((p, i) => rets[i] > p.buy_hold.total_return).length, // 平手不算贏
      tie: k < 0 ? null : points.filter((p, i) => rets[i] === p.buy_hold.total_return).length};
  };
  if (!n) return {n, rows: [], top: [], beat: 0};
  const all = names.map((_, k) => row(k)), beat = Math.max(...all.map((r) => r.beat));
  const rows = all.concat([row(-1)]).sort((a, b) => (b.median - a.median) || (a.isBh - b.isBh) || (a.k - b.k));
  return {n, rows, top: all.filter((r) => r.beat === beat).map((r) => r.k), beat};
}
const tenths = (x) => x >= 1 ? "全部都贏" : `約 ${x * 10 < 0.1 ? "不到 0.1" : fmt(x * 10, 1).replace(/\.0$/, "")} 成`;
// 一句話總結；tag(k) 決定策略名稱怎麼寫（畫面上是帶編號的 HTML）
function entryVerdict(sum, points, minPoints, tag) {
  const {n, beat, top} = sum;
  if (n < minPoints) return `這段區間太短：可用的進場點只有 ${n} 個，至少要 ${minPoints} 個才看得出差別，這次不給結論。請拉長區間再試。`;
  const head = `測了 ${n} 個進場點（${points[0].date.slice(0, 7)} 到 ${points[n - 1].date.slice(0, 7)}，每月一個）。`, who = top.map(tag).join("、"), tied = top.length > 1 ? "並列，各" : "";
  if (!beat) return `${head}沒有一套策略贏過買進持有，一次都沒有。`;
  const won = `${tied}贏 ${beat} 個（${tenths(beat / n)}）`;
  if (beat * 2 < n) return `${head}${sum.rows.length > 2 ? "每套策略贏買進持有的次數都不到一半，最多的是" : "這套策略贏買進持有的次數不到一半："} ${who}，${won}。`;
  return `${head}最常贏買進持有的是 ${who}，${won}${beat * 2 === n ? "，剛好一半" : ""}。`;
}
// 買賣標記錯開：由舊到新放，和已放的重疊就往外移（買進往下、賣出往上）；到邊界還是放不下，就選離別人最遠的位置
function placeMarks(items, r, lo, hi) {
  const d = 2 * r + 1, done = [];
  for (const m of items.slice().sort((a, b) => a.i - b.i || a.k - b.k)) {
    const near = done.filter((p) => Math.abs(p.x - m.x) < d), dir = m.buy ? 1 : -1, clamp = (y) => Math.min(hi, Math.max(lo, y));
    const gap = (y) => near.reduce((g, p) => Math.min(g, Math.hypot(p.x - m.x, p.y - y)), Infinity);
    let best = clamp(m.y), g = gap(best);
    for (let y = best + dir * 2; g < d && y >= lo && y <= hi; y += dir * 2) { const v = gap(y); if (v > g) { best = y; g = v; } }
    done.push({...m, y: best});
  }
  return done;
}
// 圖上標記的三種顯示方式：分策略（號碼）、整合買賣、加訊號日；舊版存的是「只看買賣點」有沒有勾（onlyTrades）
const MARK_MODES = ["split", "merged", "signals"];
const savedMarkMode = (s) => MARK_MODES.includes(s.markMode) ? s.markMode : s.onlyTrades === false ? "signals" : "split";
// 均線開關（5／10／20／60 日線，預設全開；無效或禁用 localStorage 時安全降級回預設）
const defaultMaVisible = () => ({ma5: true, ma10: true, ma20: true, ma60: true});
function savedMaVisible(raw) {
  const out = defaultMaVisible();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  const src = raw.maVisible && typeof raw.maVisible === "object" && !Array.isArray(raw.maVisible) ? raw.maVisible : raw;
  for (const k of CHART_MA_KEYS) {
    if (Object.prototype.hasOwnProperty.call(src, k) && typeof src[k] === "boolean") out[k] = src[k];
  }
  return out;
}
function toggleMaVisible(state, key) {
  const next = savedMaVisible(state);
  if (CHART_MA_KEYS.includes(key)) next[key] = !next[key];
  return next;
}
const seriesMaKeys = (series) => Object.keys(series || {}).filter((k) => /^ma\d+$/.test(k)).sort((a, b) => a.slice(2) - b.slice(2));
// 策略自己用到的其他天數（例如 120 日線）：一律照畫，按鈕列只標名稱和數值、不給開關
const extraMaKeys = (series) => seriesMaKeys(series).filter((k) => !CHART_MA_KEYS.includes(k));
function activeMaKeys(series, state) {
  const vis = savedMaVisible(state);
  return seriesMaKeys(series).filter((k) => CHART_MA_KEYS.includes(k) ? vis[k] : true);
}
// 瀏覽器儲存空間：傳函式進來，因為隱私模式下連取用 localStorage 本身都可能丟錯
const LS = "stock-replay.v1";
function readStore(getStorage) {
  try {
    const s = JSON.parse(getStorage().getItem(LS) || "{}");
    return s && typeof s === "object" && !Array.isArray(s) ? s : {};
  } catch (e) { return {}; } // 無痕模式或資料壞掉：用預設值
}
function writeStore(getStorage, data) {
  try { getStorage().setItem(LS, JSON.stringify(data)); return true; } catch (e) { return false; } // 存不進去就算了
}
// 整合買賣：同一天不管幾套策略，買進併成一個、賣出併成一個；不同天不合併，訊號日不算
function mergeMarks(items) {
  const seen = new Map();
  for (const m of items) {
    if (m.signal) continue;
    const key = m.i + (m.buy ? "b" : "s"), old = seen.get(key);
    if (old) old.ks.push(m.k); else seen.set(key, {...m, k: 0, ks: [m.k], merged: true});
  }
  return [...seen.values()];
}
// 圖上放幾根：所選天數；整段資料不到那麼多根時用整段的根數，但至少 60，免得上市不久的股票 K 棒過寬
const barsShown = (zoom, total) => Math.min(zoom, Math.max(60, total));
// 棒寬：最右一根到價格軸只留約一根半；很密時改成剛好放得下半個買賣標記，不切掉
const barWidth = (avail, vis, r) => Math.min(avail / (vis + 1.5), (avail - r - 2) / (vis - 0.5));
// 下方最多可以留多少像素，縱軸才不會低於 0（價格本來就 ≤ 0 時不限制）
function zeroRoom(lo, span, plot, roomTop) {
  if (lo <= 0) return plot;
  const q = lo / span;
  return q / (1 + q) * (plot - roomTop);
}
// 自訂區間的檢查（表單設了 novalidate，不靠瀏覽器擋：隱藏欄位被擋時畫面不會有任何反應）。回傳 null 或 {id, text}
function customPeriodError(start, end, min, today, stock) {
  const bad = (id, text) => ({id, text});
  if (!start || !end) return bad(start ? "#d2" : "#d1", "請填有效的開始和結束日期");
  if (stock && stock.first && end < stock.first) return bad("#d2", `${stock.symbol} 的股價從 ${stock.first} 才有，結束日期要晚於這天`);
  if (stock && stock.first && start < stock.first) return bad("#d1", `${stock.symbol} 的股價從 ${stock.first} 才有，開始日期請改成這天或之後`);
  if (start < min) return bad("#d1", `開始日期最早只能到 ${min}`);
  if (end > today) return bad("#d2", "結束日期不能是未來");
  if (start >= end) return bad("#d1", "開始日期要早於結束日期");
  return null;
}
if (typeof module !== "undefined" && module.exports) {
  module.exports = {isLev2, tuneDefaults, tuneBad, tuneRule, tuneNow, customTrap, dayDiff, buyReasonOf, sellReasonOf, inspectBar, matchLogEvent, tradeHighlightSpan, widestQuote,
    catalogStocks, isExactStock, findStocksIn, stocksInCategory, marketCodeOf, marketBucket, marketTag, stocksInMarket, stocksInMarketAndCategory, categoriesForMarket,
    groupPresets, pickedIn, groupOpen, stratRegime, regimeText, regimeHint, bestSplit, REGIME_TAG, holdText, fmtWinRate, statsAtDay, rankResultRows, bestStrategySummary, beat, median, entrySummary, entryVerdict,
    customPeriodError, placeMarks, tradeEvidence, flatNow, advConflicts, advReason, marketOfText, ADV_TEXT, barsShown, barWidth, zeroRoom, MARK_MODES, savedMarkMode, mergeMarks,
    CHART_MAS, CHART_MA_KEYS, defaultMaVisible, savedMaVisible, toggleMaVisible, activeMaKeys, extraMaKeys, readStore, writeStore};
  return;
}

async function api(method, url, body) {
  try {
    const r = await fetch(url, {method, cache: "no-store", headers: {"Content-Type": "application/json", "X-Stock-Signals": "1"},
      body: body === undefined ? undefined : JSON.stringify(body)});
    let data = {};
    try { data = await r.json(); } catch (e) { if (r.ok) return {ok: false, status: r.status, error: "伺服器回應看不懂，請重試"}; }
    return {ok: r.ok, status: r.status, data, error: r.ok ? "" : (typeof data.detail === "string" ? data.detail : `伺服器錯誤（${r.status}）`)};
  } catch (e) { return {ok: false, status: 0, data: {}, error: "連不到小網站，請確認網路"}; }
}
// 資料來源：meta() 回設定；run(request, onStage) 算完回 {ok, data, sec} 或 {ok: false, error}
const backend = window.ReplayBackend || {
  meta: () => api("GET", "/api/replay/meta"),
  async run(req, onStage) {
    const s = await api("POST", "/api/replay/run", req);
    if (!s.ok) return s;
    for (let lost = 0; ;) {
      await sleep(req.batch ? 700 : 300);
      const j = await api("GET", "/api/replay/jobs/" + s.data.id);
      if (j.status === 0 && ++lost < 10) { onStage("連線中斷，重試中"); continue; }
      if (!j.ok) return j;
      lost = 0;
      if (j.data.state === "error") return {ok: false, error: j.data.error};
      if (j.data.state === "done") return {...await api("GET", `/api/replay/jobs/${s.data.id}/result`), sec: j.data.sec};
      onStage(`${j.data.stage}（${Math.round(j.data.sec)} 秒）`);
    }
  },
};

// ================================================================ 設定
let markMode = "split"; // 圖上畫哪些標記，見 MARK_MODES
let maVisible = defaultMaVisible(); // 5／10／20／60 日線開關，存在瀏覽器
let adv = {logic: "all", entry: [], exit: []}, advOpen = false, advErr = ""; // 進階選項：勾選的條件，存在瀏覽器
let meta = null, customs = [], chosen = ["p:hold3", "p:hold3_ma60"], period = "5y", editing = null, busy = false;
const openGroups = {}; // 策略分組是否展開：{short, swing, long}，第一次畫的時候決定
const openPickDetails = new Set();
let tunes = {}; // 跌深進場那一組調過的數字：{策略 key: {pct, lev, mult, drop, days}}，存在瀏覽器
function load() {
  try {
    const s = readStore(() => localStorage);
    if (Array.isArray(s.customs)) customs = s.customs.filter((c) => c && typeof c.name === "string" && Array.isArray(c.entry) && Array.isArray(c.exit)).slice(0, 30);
    if (Array.isArray(s.chosen)) chosen = s.chosen.filter((x) => typeof x === "string").slice(0, 5);
    markMode = savedMarkMode(s);
    maVisible = savedMaVisible(s);
    meta.presets.filter((p) => p.tune).forEach((p) => {
      const v = {...tuneDefaults(p), ...(s.tunes && typeof s.tunes === "object" ? s.tunes[p.key] : null)};
      if (tuneBad(p, v)) return;
      tunes[p.key] = Object.fromEntries(p.tune.map((t) => [t.key, v[t.key]]));
    });
    if (s.adv && Array.isArray(s.adv.entry) && Array.isArray(s.adv.exit)) {
      const ok = (kind) => s.adv[kind].filter((c) => c && meta.advanced[kind].some((t) => t.type === c.type && t.params.every((p) => p.choices.length ? p.choices.some(([k]) => k === c[p.key]) : c[p.key] >= p.min && c[p.key] <= p.max)));
      adv = {logic: s.adv.logic === "any" ? "any" : "all", entry: ok("entry"), exit: ok("exit")};
    }
    if (typeof s.symbol === "string") $("#sym").value = s.symbol.slice(0, 20);
  } catch (e) { /* 某個欄位的內容不合：用預設值 */ }
}
function save() { writeStore(() => localStorage, {customs, chosen, tunes, markMode, symbol: $("#sym").value.trim(), adv, maVisible}); }
const msg = (t, err) => { const m = $("#msg"); m.textContent = t || ""; m.className = "msg" + (err ? " err" : ""); };

// 自訂條件的白話說明；用字和伺服器 replay.Lab.cond 相同
const COND = {
  ma_stack: (c) => c.mode === "arranged" ? `均線多頭排列（${c.a} 日線＞${c.b} 日線＞${c.c} 日線）` : c.mode === "bear" ? `均線空頭排列（${c.a} 日線＜${c.b} 日線＜${c.c} 日線）` : `收盤同時站上 ${c.a}／${c.b}／${c.c} 日線`,
  above_ma: (c) => `收盤站上 ${c.n} 日線`,
  ma_golden: (c) => `${c.fast} 日線往上穿越 ${c.slow} 日線（金叉）`,
  macd_golden: (c) => "MACD 金叉" + (c.zero === "above" ? "（DIF 在零軸上）" : ""),
  kd_low_golden: (c) => `KD 低檔金叉（K 低於 ${c.zone}）`,
  rsi: (c) => `RSI ${{cross_up: "往上穿越", above: "高於或等於", below: "低於或等於"}[c.mode]} ${c.value}`,
  volume: (c) => `成交量達前 20 日均量 ${c.mult} 倍`,
  oversold: (c) => `${c.ma} 日線乖離率 -${c.pct}% 以下`,
  under_ma: (c) => `收盤低於 ${c.n} 日線`,
  hot: (c) => `${c.ma} 日線乖離率 +${c.pct}% 以上` + (c.mult ? `且成交量達前 20 日均量 ${c.mult} 倍` : ""),
  back_ma: (c) => `收盤站回 ${c.n} 日線`,
  lose_ma: (c) => `收盤由上往下跌破 ${c.n} 日線`,
  drawdown: (c) => `收盤距歷史最高收盤跌 ${c.pct}% 以上`,
  plunge: (c) => `收盤比前一日跌 ${c.drop}% 以上且成交量達前 20 日均量 ${c.mult} 倍`,
  below_ma: (c) => `收盤跌破 ${c.n} 日線`,
  stop_loss: (c) => `停損 ${c.pct}%（盤中碰到就當天賣）`,
  trailing: (c) => `從持有期間最高價回落 ${c.pct}%（盤中碰到就當天賣）`,
  macd_dead: () => "MACD 死叉",
  kd_high_dead: (c) => `KD 高檔死叉（K 高於 ${c.zone}）`,
  // 四種均線狀態，定義在 ma_state.py（測試核對字樣）
  sanyang: () => "三陽開泰（收盤都站上 5/10/20 日線）",
  sihai: () => "四海遊龍（收盤都站上 5/10/20/60 日線）",
  sansheng: () => "三聲無奈（收盤都跌破 5/10/20 日線）",
  simian: () => "四面楚歌（收盤都跌破 5/10/20/60 日線）",
};
const condText = (c, table) => table.some((x) => x.type === c.type) && COND[c.type] ? COND[c.type](c) : "（不支援的條件）";
const customRule = (c) => ({
  entry: c.entry.map((x) => condText(x, meta.entry)).join(c.logic === "all" ? "，且" : "，或"),
  exit: c.exit.map((x) => condText(x, meta.exit)).join("，或")});

function pickCard(a) {
  const detOpen = openPickDetails.has(a.id), checked = chosen.includes(a.id);
  const [buy, sell] = a.short ? ["放空", "回補"] : ["買", "賣"], sum = a.summary || `${buy}：${a.rule.entry}；${sell}：${a.rule.exit}`;
  const tags = (a.regime ? `<span class="rtag ${a.regime}">${REGIME_TAG[a.regime]}</span>` : "") + (a.short ? '<span class="rtag short">放空</span>' : "");
  return `<div class="pick${checked ? " on" : ""}${a.regime ? " rg-" + a.regime : ""}">
    <div class="pick-top">
      <label class="pick-chk"><input type="checkbox" value="${esc(a.id)}"${checked ? " checked" : ""}><span class="pick-t"><b>${esc(a.name)}${tags ? `<span class="rtags">${tags}</span>` : ""}</b><span class="pick-sum">${esc(sum)}</span>${a.days ? `<span class="pick-sum">${esc(a.days)}</span>` : ""}</span></label>
      <div class="pick-acts">
        <button type="button" class="btn sm pick-det-btn" data-det="${esc(a.id)}" aria-expanded="${detOpen}">${detOpen ? "收合" : "詳情"}</button>
        ${a.custom ? `<button type="button" class="btn sm" data-e="${esc(a.name)}">修改</button><button type="button" class="btn sm" data-d="${esc(a.name)}">刪除</button>` : ""}
      </div>
    </div>
    ${a.tune ? `<div class="tune" data-tune="${esc(a.id.slice(2))}">${tuneFields(a)}</div>` : ""}
    <div class="pick-detail"${detOpen ? "" : " hidden"}>
      <p><b>${buy}：</b><span class="rule-buy">${esc(a.rule.entry)}</span></p><p><b>${sell}：</b><span class="rule-sell">${esc(a.rule.exit)}</span></p>${a.note ? `<p>${esc(a.note)}</p>` : ""}${a.hold ? `<p>${esc(a.hold)}</p>` : ""}
    </div>
  </div>`;
}
const tuneOf = (p) => tunes[p.key] || tuneDefaults(p);
function tuneFields(a) {
  const v = a.values;
  return a.tune.map((t) => `<label><span>${esc(t.label)}</span>${t.choices.length
    ? `<select class="in" data-t="${t.key}">${t.choices.map(([k, l]) => `<option value="${k}"${k === v[t.key] ? " selected" : ""}>${esc(l)}</option>`).join("")}</select>`
    : `<input type="number" class="in" data-t="${t.key}" value="${esc(v[t.key])}" min="${t.min}" max="${t.max}" step="${t.step}" inputmode="decimal">`}</label>`).join("")
    + '<p class="hint tune-now" role="status"></p>';
}
function readTune(box) { // 讀一張卡片的數字；回傳 {p, v, bad}
  const p = meta.presets.find((x) => x.key === box.dataset.tune), v = {};
  p.tune.forEach((t) => { const el = $(`[data-t="${t.key}"]`, box); v[t.key] = t.choices.length ? el.value : el.value === "" ? NaN : Number(el.value); });
  return {p, v, bad: tuneBad(p, v)};
}
const tuneErrText = (p, t) => `「${p.name}」的「${t.label}」要填 ${t.min} 到 ${t.max}${t.step === 1 ? " 的整數" : ""}`;
function tuneState() { // 每張卡片寫出目前這檔套用哪一種門檻
  const {symbol} = marketOfText(meta, $("#sym").value);
  document.querySelectorAll("#picks .tune").forEach((box) => {
    const {p, v, bad} = readTune(box), now = $(".tune-now", box);
    now.textContent = bad ? tuneErrText(p, bad) : tuneNow(meta, symbol, v);
    now.classList.toggle("err", !!bad);
    if (!bad) { const r = tuneRule(p, v), card = box.closest(".pick"); $(".rule-buy", card).textContent = r.entry; $(".rule-sell", card).textContent = r.exit; }
  });
}
$("#picks").addEventListener("input", (ev) => {
  const box = ev.target.closest(".tune");
  if (!box) return;
  const {p, v, bad} = readTune(box);
  if (!bad) { tunes[p.key] = v; save(); clearErr(); }
  tuneState();
});
$("#picks").addEventListener("keydown", (ev) => { if (ev.key === "Enter" && ev.target.closest(".tune")) ev.preventDefault(); });
function updateGroupCounts() { // 各組已選幾套
  for (const g of groupPresets(meta)) {
    const btn = $(`#picks [data-grp="${g.key}"]`);
    if (!btn) continue;
    const sel = pickedIn(g.items, chosen);
    $(".n", btn).textContent = sel ? `已選 ${sel} 套（共 ${g.items.length} 套）` : `${g.items.length} 套`;
    btn.classList.toggle("on", sel > 0);
  }
}
function renderPicks() {
  const toItem = (p) => ({id: "p:" + p.key, name: p.name, summary: p.summary, rule: p.tune ? tuneRule(p, tuneOf(p)) : p.rule, note: p.note,
    days: `過去每筆約抱 ${p.hold.median} 個交易日，賺錢的單約抱 ${p.hold.win_median} 天`, hold: holdText(p, meta.hold_scope), ...(p.tune ? {tune: p.tune, values: tuneOf(p)} : {}),
    regime: p.regime, short: isShort(p)});
  const cItems = customs.map((c) => ({id: "c:" + c.name, name: c.name, rule: customRule(c), custom: true}));
  const valid = new Set(meta.presets.map((p) => "p:" + p.key).concat(cItems.map((c) => c.id)));
  chosen = chosen.filter((id) => valid.has(id));
  $("#picks").innerHTML = groupPresets(meta).map((g) => {
    const open = openGroups[g.key] ??= groupOpen(g, chosen);
    return `<div class="pick-grp"><button type="button" class="btn advbtn grp-btn" data-grp="${g.key}" aria-expanded="${open}" aria-controls="grp-${g.key}"><b>${esc(g.label)}</b><span>${esc(g.rule)}</span><span class="n"></span></button><div id="grp-${g.key}" class="pick-list"${open ? "" : " hidden"}>${g.items.map((p) => pickCard(toItem(p))).join("")}</div></div>`;
  }).join("") + (cItems.length ? `<div class="pick-grp"><h3>自訂策略</h3><div class="pick-list">${cItems.map(pickCard).join("")}</div></div>` : "");
  $("#count").textContent = `已選 ${chosen.length}／${meta.max_strategies}`;
  updateGroupCounts();
  advState();
  regimeState();
}
// 選的這檔目前是空頭排列：策略清單上方加一行提示，標亮「空頭時用」那幾套、展開它們所在的組；多頭或盤整就不顯示。清單順序不變
const regimeSeen = {}; // 跑過回放的股票：結果裡的盤勢（本機版沒有快取的股票靠這個）
let regimeKey = "";
function stockRegime() {
  const q = $("#sym").value.trim(), hit = q ? findStocks(q) : [], st = hit.length === 1 ? hit[0] : null;
  return (st && st.regime) || regimeSeen[st ? st.symbol : q.toUpperCase()] || null;
}
function regimeState() {
  const box = $("#regimeHint");
  if (!box || !meta) return;
  const r = stockRegime(), text = regimeHint(r), key = text && $("#sym").value.trim().toUpperCase() + r.date;
  box.hidden = !text;
  box.textContent = text;
  document.querySelectorAll("#picks .pick.rg-bear").forEach((x) => x.classList.toggle("hl", !!text));
  if (!text || key === regimeKey) { regimeKey = key; return; }
  regimeKey = key; // 換到一檔空頭排列的股票時才展開一次，使用者之後自己收合就不再打開
  for (const g of groupPresets(meta)) {
    if (!g.items.some((p) => p.regime === "bear")) continue;
    openGroups[g.key] = true;
    const b = $(`#picks [data-grp="${g.key}"]`), list = $(`#grp-${g.key}`);
    if (b) b.setAttribute("aria-expanded", "true");
    if (list) list.hidden = false;
  }
}
$("#picks").addEventListener("change", (ev) => {
  if (ev.target.type !== "checkbox") return;
  const id = ev.target.value;
  if (!ev.target.checked) chosen = chosen.filter((x) => x !== id);
  else if (chosen.length >= meta.max_strategies) { ev.target.checked = false; msg(`最多選 ${meta.max_strategies} 套，先取消一套再選`, true); return; }
  else chosen.push(id);
  const card = ev.target.closest(".pick");
  if (card) card.classList.toggle("on", ev.target.checked);
  msg("");
  $("#count").textContent = `已選 ${chosen.length}／${meta.max_strategies}`;
  updateGroupCounts();
  advState();
  save();
});
$("#picks").addEventListener("click", (ev) => {
  const b = ev.target.closest("button");
  if (!b) return;
  if (b.dataset.grp) {
    const open = openGroups[b.dataset.grp] = !openGroups[b.dataset.grp];
    $("#grp-" + b.dataset.grp).hidden = !open;
    b.setAttribute("aria-expanded", String(open));
    return;
  }
  if (b.dataset.det) {
    const id = b.dataset.det, card = b.closest(".pick"), det = $(".pick-detail", card);
    const open = det.hidden;
    det.hidden = !open;
    if (open) openPickDetails.add(id); else openPickDetails.delete(id);
    b.setAttribute("aria-expanded", String(open));
    b.textContent = open ? "收合" : "詳情";
    return;
  }
  if (b.dataset.e) openEditor(customs.find((c) => c.name === b.dataset.e));
  if (b.dataset.d && confirm(`刪除自訂策略「${b.dataset.d}」？`)) {
    customs = customs.filter((c) => c.name !== b.dataset.d);
    renderPicks(); save();
  }
});

function condRows(table, kind, vals) {
  return table.map((t) => {
    const cur = vals.find((v) => v.type === t.type);
    return `<div class="cond" data-kind="${kind}" data-type="${t.type}"><label><input type="checkbox"${cur ? " checked" : ""}>${esc(t.label)}</label><span class="ps">${t.params.map((p) => {
      const v = cur ? cur[p.key] ?? p.default : p.default;
      return p.choices.length
        ? `<select class="in" data-p="${p.key}" aria-label="${esc(t.label + " " + p.label)}">${p.choices.map(([k, l]) => `<option value="${k}"${k === v ? " selected" : ""}>${esc(l)}</option>`).join("")}</select>`
        : `<label>${esc(p.label)}<input type="number" class="in" data-p="${p.key}" value="${esc(v)}" min="${p.min}" max="${p.max}" step="${p.step}" inputmode="decimal"></label>`;
    }).join("")}</span></div>`;
  }).join("");
}
function openEditor(c) {
  editing = c ? c.name : null;
  const v = c || {name: "", logic: "all", entry: [{type: "above_ma", n: 20}], exit: [{type: "below_ma", n: 20}, {type: "stop_loss", pct: 10}]};
  const e = $("#editor");
  e.innerHTML = `<label>名稱 <input class="in" id="eName" maxlength="${meta.max_name}" value="${esc(v.name)}" placeholder="例 站上月線"></label>
    <h3>買進條件</h3>
    <div class="seg sm" id="eLogic" role="group" aria-label="買進條件的關係"><button type="button" data-l="all" aria-pressed="${v.logic !== "any"}">全部成立才買（且）</button><button type="button" data-l="any" aria-pressed="${v.logic === "any"}">任一成立就買（或）</button></div>
    <p class="hint" style="margin:6px 0">「金叉」和「穿越」只在發生那天成立。選「且」時，所有條件要在同一天收盤都成立。</p>
    <div class="conds">${condRows(meta.entry, "entry", v.entry)}</div>
    <h3>賣出條件：任一成立就賣（或）</h3>
    <div class="conds">${condRows(meta.exit, "exit", v.exit)}</div>
    <p class="sum" id="eSum"></p>
    <div class="row"><button type="button" class="btn primary" id="eSave">存起來並選用</button><button type="button" class="btn" id="eCancel">取消</button><span class="msg" id="eMsg" role="status"></span></div>`;
  e.hidden = false;
  editorSum();
  e.scrollIntoView({block: "nearest"});
  $("#eName").focus({preventScroll: true});
}
function readCond(row, t) { // 讀一列條件的欄位
  const o = {type: t.type};
  let err = "";
  t.params.forEach((p) => {
    const el = $(`[data-p="${p.key}"]`, row);
    if (p.choices.length) { o[p.key] = el.value; return; }
    const n = el.value === "" ? NaN : Number(el.value);
    if (!(n >= p.min && n <= p.max) || (p.step === 1 && !Number.isInteger(n))) err = err || `「${t.label}」的「${p.label}」要填 ${p.min} 到 ${p.max}${p.step === 1 ? " 的整數" : ""}`;
    o[p.key] = n;
  });
  return {o, err};
}
function readEditor() {
  const c = {name: $("#eName").value.trim().replace(/\s+/g, " "), logic: $('#eLogic [aria-pressed="true"]').dataset.l, entry: [], exit: []};
  let err = "";
  $("#editor").querySelectorAll(".cond").forEach((row) => {
    if (!$("input[type=checkbox]", row).checked) return;
    const t = meta[row.dataset.kind].find((x) => x.type === row.dataset.type), r = readCond(row, t), o = r.o;
    err = err || r.err;
    if (t.type === "ma_golden" && o.fast >= o.slow) err = err || "均線金叉的短均線天數要小於長均線";
    if (t.type === "ma_stack" && !(o.a < o.b && o.b < o.c)) err = err || "均線排列的天數要由短到長";
    c[row.dataset.kind].push(o);
  });
  if (!c.entry.length) err = err || "至少要選一個買進條件";
  if (!c.exit.length) err = err || "至少要選一個賣出條件";
  err = err || (c.entry.length ? customTrap(c).err : "");
  return {c, err};
}
function editorSum() {
  const {c, err} = readEditor(), r = customRule(c);
  $("#eSum").innerHTML = `<b>買：</b>${esc(r.entry || "還沒選")}。收盤判斷，隔天開盤買。<br><b>賣：</b>${esc(r.exit || "還沒選")}。` + (c.entry.length && customTrap(c).hint ? `<br>注意：${esc(customTrap(c).hint)}` : "");
  $("#eMsg").textContent = err;
  $("#eMsg").className = "msg" + (err ? " err" : "");
}
$("#editor").addEventListener("input", editorSum);
$("#editor").addEventListener("keydown", (ev) => { if (ev.key === "Enter" && ev.target.tagName === "INPUT") { ev.preventDefault(); $("#eSave").click(); } });
$("#editor").addEventListener("click", (ev) => {
  const b = ev.target.closest("button");
  if (!b) return;
  if (b.dataset.l) { press($("#eLogic"), b); editorSum(); return; }
  if (b.id === "eCancel") { $("#editor").hidden = true; return; }
  if (b.id !== "eSave") return;
  let {c, err} = readEditor();
  if (!c.name) err = "請幫這套策略取個名字";
  else if (customs.some((x) => x.name === c.name && x.name !== editing)) err = "已經有同名的自訂策略，換個名字";
  if (err) { $("#eMsg").textContent = err; $("#eMsg").className = "msg err"; return; }
  const i = customs.findIndex((x) => x.name === editing);
  if (i >= 0) customs[i] = c; else customs.push(c);
  chosen = chosen.map((x) => x === "c:" + editing ? "c:" + c.name : x);
  if (!chosen.includes("c:" + c.name)) {
    if (chosen.length < meta.max_strategies) { chosen.push("c:" + c.name); msg(""); } else msg(`「${c.name}」存好了。已經選滿 ${meta.max_strategies} 套，要用的話先取消一套。`);
  }
  $("#editor").hidden = true;
  renderPicks(); save();
});
$("#newCustom").onclick = () => openEditor(null);

// ---------------------------------------------------------------- 進階選項
const ADV_GROUPS = [["乖離率（收盤離均線多遠）", (t) => t.startsWith("bias")], ["大盤融資維持率（只限台股）", (t) => t === "margin"], ["外資、投信（只限台股）", (t) => /^(foreign|trust)_/.test(t)]];
const advCount = (a) => a.entry.length + a.exit.length;
const picked = () => chosen.map((id) => id.startsWith("p:") ? meta.presets.find((p) => p.key === id.slice(2)) : customs.find((c) => c.name === id.slice(2))).filter(Boolean);
function renderAdv() {
  const A = meta.advanced;
  const group = (kind, [title, has], g) => {
    const rows = A[kind].filter((t) => has(t.type));
    return `<div class="advgrp"><h4>${kind === "entry" ? "進場" : "出場"}：${title}</h4>${rows.map((t, j) => condRows([t], kind, adv[kind])
      + (j + 1 < rows.length && A.hints[t.type] === A.hints[rows[j + 1].type] ? "" : `<p class="hint">${esc(A.hints[t.type])}</p>`)).join("")}<p class="hint na" data-na="${g}" hidden></p></div>`;
  };
  $("#advBody").innerHTML = `<p class="hint" id="advWho"></p>
    <div class="advcols"><div><h3>進場篩選：策略要買，這裡也要成立才買</h3>
      <div class="seg sm" id="advLogic" role="group" aria-label="勾選多項時"><button type="button" data-l="all" aria-pressed="${adv.logic !== "any"}">全部成立</button><button type="button" data-l="any" aria-pressed="${adv.logic === "any"}">任一成立</button></div>
      ${ADV_GROUPS.map((g, i) => group("entry", g, i)).join("")}</div>
    <div><h3>加上出場：任一項成立，隔天開盤就賣</h3><p class="hint">原本的出場和停損照舊。</p>${ADV_GROUPS.map((g, i) => group("exit", g, i)).join("")}</div></div>
    <p class="hint">條件加得越多，越容易只是剛好在過去有效，以後不一定有用。</p>
    <p class="hint" id="advData"></p>`;
  advState();
}
function advState() { // 更新勾選數、套用對象、不適用的原因、互相矛盾的提示
  if (meta) tuneState();
  if (!meta || !$("#advWho")) return;
  const A = meta.advanced, {symbol, market} = marketOfText(meta, $("#sym").value), n = advCount(adv), names = picked().map((s) => s.name);
  const why = (t) => advReason(t, symbol, market, A), na = adv.entry.concat(adv.exit).filter((c) => why(c.type)).length;
  $("#advCount").textContent = n ? `已勾 ${n} 項` : "沒有勾選";
  $("#advToggle").classList.toggle("on", n > 0);
  $("#advClear").hidden = !n;
  const say = (k) => adv[k].map((c) => ADV_TEXT[c.type](c)).join(k === "entry" && adv.logic !== "any" ? "，且" : "，或");
  $("#advSum").textContent = n ? [adv.entry.length ? `進場另外要：${say("entry")}` : "", adv.exit.length ? `出場另外加：${say("exit")}` : "", na ? `其中 ${na} 項這檔股票用不到，不會套用` : ""].filter(Boolean).join("。") + "。"
    : "可以加上乖離率、大盤融資維持率、外資和投信的條件。沒勾就不影響結果。";
  $("#advWho").textContent = `套用到已選的${names.length ? ` ${names.length} 套策略：${names.join("、")}` : "策略（目前還沒選）"}。買進持有不受影響。`;
  document.querySelectorAll("#advBody .cond").forEach((r) => { $("input[type=checkbox]", r).disabled = !!why(r.dataset.type); });
  document.querySelectorAll("#advBody [data-na]").forEach((p) => {
    const t = ["bias_low", "margin", "foreign_run"][p.dataset.na], w = why(t);
    p.textContent = w; p.hidden = !w;
  });
  const c = symbol && A.chips[symbol.replace(/\.TWO?$/, "")], m = A.margin;
  $("#advData").textContent = [m ? `融資維持率的資料從 ${m.first} 到 ${m.last}` : "", c ? `${symbol} 的外資、投信資料從 ${c.first} 到 ${c.last}` : "", "資料開始之前的日子不會拿來回測，實際從哪天開始會寫在結果裡"].filter(Boolean).join("。") + "。";
  const use = {logic: adv.logic, entry: adv.entry.filter((x) => !why(x.type))}, bad = advErr ? [] : advConflicts(picked(), use);
  $("#advWarn").textContent = advErr || conflictText(bad);
  $("#advWarn").hidden = !$("#advWarn").textContent;
}
const conflictText = (bad) => bad.length ? `這個組合不會有交易。${bad.map((x) => `${x.name}：${x.why}`).join("；")}。` : "";
function readAdv() {
  const next = {logic: $('#advLogic [aria-pressed="true"]').dataset.l, entry: [], exit: []};
  advErr = "";
  document.querySelectorAll("#advBody .cond").forEach((row) => {
    if (!$("input[type=checkbox]", row).checked) return;
    const r = readCond(row, meta.advanced[row.dataset.kind].find((x) => x.type === row.dataset.type));
    if (r.err) advErr = advErr || r.err; else next[row.dataset.kind].push(r.o);
  });
  adv = next;
  clearErr(); advState(); save();
}
$("#advBody").addEventListener("input", readAdv);
$("#advBody").addEventListener("keydown", (ev) => { if (ev.key === "Enter" && ev.target.tagName === "INPUT") ev.preventDefault(); });
$("#advBody").addEventListener("click", (ev) => { const b = ev.target.closest("#advLogic button"); if (b) { press($("#advLogic"), b); readAdv(); } });
function openAdv(on) { advOpen = on; $("#advBody").hidden = !on; $("#advToggle").setAttribute("aria-expanded", String(on)); }
$("#advToggle").onclick = () => openAdv(!advOpen);
$("#advClear").onclick = () => { adv = {logic: "all", entry: [], exit: []}; advErr = ""; clearErr(); renderAdv(); save(); $("#advToggle").focus(); };
// 結果頁：寫出加了什麼、篩掉多少、哪些沒套用
function advBox(d) {
  const a = d.advanced;
  if (!a) return "";
  const out = [], single = d.kind === "single";
  if (a.entry.length) out.push(`進場另外要：${a.entry.join(a.logic === "all" ? "，且" : "，或")}`);
  if (a.exit.length) out.push(`出場另外加：${a.exit.join("，或")}`);
  const cut = single ? d.strategies.filter((s) => s.filter) : [], zero = cut.filter((s) => !s.filter.pass);
  const bad = conflictText(d.conflicts || []) || (zero.length ? `${zero.map((s) => s.name).join("、")}：篩選後沒有任何買進訊號，所以這段期間沒有交易。` : "");
  return `<div class="advres"><h3>進階選項</h3><p>${out.length ? esc(out.join("。")) + "。買進持有不受影響。" : "勾選的項目這檔都用不到，結果和沒勾一樣。"}</p>
    ${cut.length ? `<p>買進訊號的天數：${cut.map((s) => esc(`${s.name} ${s.filter.base} 天，篩選後剩 ${s.filter.pass} 天`)).join("；")}。</p>` : ""}
    ${single ? d.notes.map((n) => `<p class="hint">${esc(n)}。</p>`).join("") : ""}
    <p class="hint">條件加得越多，越容易只是剛好在過去有效，以後不一定有用。</p></div>${bad ? `<p class="warnbox">${esc(bad)}</p>` : ""}`;
}

$("#period").onclick = (ev) => {
  const b = ev.target.closest("button");
  if (!b) return;
  period = b.dataset.k;
  press($("#period"), b);
  $("#dates").hidden = period !== "custom";
  clearErr();
};
const clearErr = () => { if (!busy) msg(""); }; // 改了設定，上一次的錯誤說明就不再適用
$("#dates").oninput = clearErr;
$("#chips").onclick = (ev) => {
  const b = ev.target.closest("button");
  if (!b) return;
  $("#sym").value = b.dataset.s;
  clearErr();
  renderChips();
};
const markChip = () => {
  const q = $("#sym").value.trim().toUpperCase();
  $("#chips").querySelectorAll("button").forEach((x) => {
    const s = x.dataset.s;
    x.setAttribute("aria-pressed", String(!!q && (s === q || s.split(".")[0] === q)));
  });
};
$("#sym").oninput = () => { clearErr(); if (meta) renderChips(); };

// 清單與分類選股：本機版與雲端版共用；雲端版（meta.fixed_stocks）限制只能選清單內，本機版可輸入任意代號
let activeMkt = "watch", activeCat = "all"; // watch＝觀察清單；tw／us／other／all＝依市場展開分類
const MKT_LABEL = {tw: "台股", us: "美股", other: "日韓／其他", all: "全部"};
const isFixed = () => Boolean(meta && meta.fixed_stocks);
const fixedOnly = () => `雲端版已收錄 ${catalogStocks(meta).length} 檔股票`;
const mkInfo = (mk) => (meta && meta.markets && meta.markets[mk]) || (mk === "tw" ? {name: "台股", currency: "TWD"} : {name: "美股", currency: "USD"});
const chip = (w, code, showTag = true) => {
  const b = marketBucket(w), tag = showTag ? `<em class="mk mk-${b}">${marketTag(w)}</em>` : "";
  return `<button type="button" data-s="${esc(w.symbol)}" aria-pressed="false">${tag}${esc(w.name || w.symbol)}${code && w.name ? ` <small>${esc(w.symbol)}</small>` : ""}</button>`;
};
const findStocks = (text) => findStocksIn(meta, text);
function renderMkts() {
  const box = $("#mktTabs"), list = catalogStocks(meta), watch = stocksInCategory(meta, "watch");
  const nTw = stocksInMarket(meta, "tw").length, nUs = stocksInMarket(meta, "us").length, nOther = stocksInMarket(meta, "other").length;
  const hasMultiple = (nTw > 0) + (nUs > 0) + (nOther > 0) > 1 || list.length > watch.length;
  if (!hasMultiple) { box.hidden = true; return; }
  const tabs = [];
  if (watch.length) tabs.push({key: "watch", label: "觀察清單", n: watch.length});
  if (nTw) tabs.push({key: "tw", label: "台股", n: nTw});
  if (nUs) tabs.push({key: "us", label: "美股", n: nUs});
  if (nOther) tabs.push({key: "other", label: "日韓／其他", n: nOther});
  if (activeMkt !== "all" && !tabs.some((t) => t.key === activeMkt)) activeMkt = tabs[0] ? tabs[0].key : "all";
  box.innerHTML = tabs.map((t) => `<button type="button" data-mkt="${esc(t.key)}" aria-pressed="${t.key === activeMkt}">${esc(t.label)}<small>${t.n}</small></button>`).join("");
  box.hidden = false;
}
function renderCats() {
  const box = $("#catTabs");
  if (activeMkt === "watch") { box.hidden = true; return; }
  const cats = categoriesForMarket(meta, activeMkt), mktList = stocksInMarket(meta, activeMkt);
  if (cats.length < 2) { activeCat = "all"; box.hidden = true; return; }
  const allLabel = activeMkt === "all" ? "全部" : `全部${MKT_LABEL[activeMkt]}`;
  const tabs = [{key: "all", label: allLabel, n: mktList.length}].concat(cats.map((c) => ({key: c.key, label: c.label, n: c.items.length})));
  if (!tabs.some((t) => t.key === activeCat)) activeCat = "all";
  box.innerHTML = tabs.map((t) => `<button type="button" data-cat="${esc(t.key)}" aria-pressed="${t.key === activeCat}">${esc(t.label)}<small>${t.n}</small></button>`).join("");
  box.hidden = false;
}
function renderGroupedByMarket(items, showCode) {
  const groups = [["tw", "台股"], ["us", "美股"], ["other", "日韓／其他"]].map(([k, label]) => ({k, label, list: items.filter((s) => marketBucket(s) === k)})).filter((g) => g.list.length);
  if (groups.length <= 1) return items.map((s) => chip(s, showCode, true)).join("");
  return groups.map((g) => `<h3>${esc(g.label)} ${g.list.length} 檔</h3>${g.list.map((s) => chip(s, showCode, false)).join("")}`).join("");
}
function renderAllGrouped(mktKey) {
  const list = stocksInMarket(meta, mktKey), cats = categoriesForMarket(meta, mktKey), showTag = mktKey === "all" || mktKey === "other";
  if (cats.length < 2) return list.map((s) => chip(s, true, showTag)).join("");
  const shown = new Set(), parts = [];
  for (const c of cats) {
    const fresh = c.items.filter((s) => !shown.has(s.symbol));
    if (!fresh.length) continue;
    fresh.forEach((s) => shown.add(s.symbol));
    const dup = c.items.length - fresh.length;
    const title = dup > 0 ? `${c.label} ${fresh.length} 檔（另有 ${dup} 檔在上方）` : `${c.label} ${fresh.length} 檔`;
    parts.push(`<h3>${esc(title)}</h3>${fresh.map((s) => chip(s, true, showTag)).join("")}`);
  }
  const rest = list.filter((s) => !shown.has(s.symbol));
  if (rest.length) parts.push(`<h3>其他 ${rest.length} 檔</h3>${rest.map((s) => chip(s, true, showTag)).join("")}`);
  return parts.join("");
}
function renderChips() {
  const list = catalogStocks(meta), q = $("#sym").value.trim(), hit = findStocks(q), exact = hit.length === 1 && isExactStock(hit[0], q);
  const watch = stocksInCategory(meta, "watch"), hasMore = list.length > watch.length;
  if (q && !exact) {
    $("#mktTabs").hidden = true;
    $("#catTabs").hidden = true;
    $("#chips").innerHTML = hit.map((s) => chip(s, true, true)).join("");
  } else {
    renderMkts();
    if (activeMkt === "watch") {
      $("#catTabs").hidden = true;
      const base = watch.length ? watch : list;
      const extra = exact && !base.some((w) => w.symbol === hit[0].symbol) ? hit : [];
      $("#chips").innerHTML = renderGroupedByMarket(base, false) + (extra.length ? `<h3>已選</h3>${extra.map((s) => chip(s, true, true)).join("")}` : "");
    } else {
      renderCats();
      const showTag = activeMkt === "all" || activeMkt === "other";
      $("#chips").innerHTML = activeCat === "all"
        ? renderAllGrouped(activeMkt)
        : stocksInMarketAndCategory(meta, activeMkt, activeCat).map((s) => chip(s, true, showTag)).join("");
    }
  }
  const L = meta && meta.pool_info, listOn = L && !(q && !exact) && (activeMkt === "tw" || activeMkt === "all") && (activeCat === "all" || activeCat === "tw150"); // 成分股名單的日期與偏差說明
  $("#listNote").hidden = !listOn;
  if (listOn) $("#listNote").textContent = `${L.label} 名單：${L.effective} 生效，${L.fetched} 取得。${L.next ? `下一版 ${L.next.effective} 生效，還沒套用。` : ""}${L.notes.map((n) => n + "。").join("")}${L.bias}`;
  $("#allStocks").textContent = activeMkt === "watch" ? `展開全部 ${list.length} 檔` : "回觀察清單";
  $("#allStocks").hidden = !hasMore || (!!q && !exact);
  markChip();
  showDates();
  advState();
  regimeState();
}
function showDates() {
  const list = catalogStocks(meta), q = $("#sym").value.trim(), hit = findStocks(q), s = hit.length === 1 ? hit[0] : null, p = $("#symNote");
  p.hidden = false;
  if (isFixed()) {
    if (!q) {
      p.textContent = `${fixedOnly()}，可展開分類挑選，或輸入代號、名稱、分類搜尋。其他股票請用本機版。`;
    } else if (s) {
      if (s.file) {
        const mi = mkInfo(s.market);
        const shortNote = s.bars > 0 && s.bars < 80 ? ` 歷史僅 ${s.bars} 個交易日，60 日均線策略可能暖身不足，可改用較短均線的自訂策略。` : "";
        p.textContent = `${[s.name, s.symbol].filter(Boolean).join(" ")}（${mi.name} ${mi.currency}）：可選 ${s.first} 到 ${s.last}。${shortNote}${s.note ? " 最近沒有新資料，請留意日期。" : ""}`;
      } else {
        p.textContent = `${s.symbol} 雲端還沒有股價資料。`;
      }
    } else if (hit.length) {
      p.textContent = `找到 ${hit.length} 檔，點一檔。`;
    } else {
      p.textContent = `${fixedOnly()}，沒有「${q}」。其他股票請用本機版。`;
    }
    const mn = s && s.first || meta.min_date;
    for (const id of ["#d1", "#d2"]) {
      const el = $(id);
      el.min = mn;
      if (period !== "custom" && el.value && el.value < mn) el.value = mn; // 自訂中不偷改使用者填的日期，送出時說明
    }
    return;
  }
  if (!q) {
    p.textContent = `可展開分類挑選（共 ${list.length} 檔），或直接輸入任意台／美／日／韓股代號（日股加 .T、韓股加 .KS）。`;
  } else if (s && isExactStock(s, q)) {
    const mi = mkInfo(s.market);
    p.textContent = `${[s.name, s.symbol].filter(Boolean).join(" ")}（${mi.name} ${mi.currency}）— 本機即時抓資料回測。`;
  } else if (hit.length) {
    p.textContent = `找到 ${hit.length} 檔符合，可點選一檔，或直接輸入完整代號按開始回放。`;
  } else {
    p.textContent = `「${q}」不在預設清單內，可直接按「開始回放」即時抓資料試算（日股加 .T、韓股加 .KS）。`;
  }
}
$("#allStocks").onclick = () => { activeMkt = activeMkt === "watch" ? "all" : "watch"; activeCat = "all"; renderChips(); };
$("#mktTabs").onclick = (ev) => {
  const b = ev.target.closest("button[data-mkt]");
  if (!b) return;
  activeMkt = b.dataset.mkt;
  activeCat = "all";
  renderChips();
};
$("#catTabs").onclick = (ev) => {
  const b = ev.target.closest("button[data-cat]");
  if (!b) return;
  activeCat = b.dataset.cat;
  renderChips();
};

function request(batch) {
  const r = {batch, period: period === "custom" ? {kind: period, start: $("#d1").value, end: $("#d2").value} : {kind: period},
    strategies: chosen.map((id) => id.startsWith("p:") ? {preset: id.slice(2), ...(tunes[id.slice(2)] ? {params: tunes[id.slice(2)]} : {})} : customs.find((c) => c.name === id.slice(2)))};
  if (!batch) r.symbol = $("#sym").value.trim();
  if (advCount(adv)) r.advanced = adv;
  return r;
}
async function run(batch, symbol) {
  if (busy) return;
  if (symbol) { $("#sym").value = symbol; renderChips(); }
  if (!batch && !$("#sym").value.trim()) { msg("請輸入股票代號，或點一檔觀察清單", true); $("#sym").focus(); return; }
  if (!batch) {
    const hit = findStocks($("#sym").value);
    if (isFixed()) {
      if (hit.length !== 1) { msg(hit.length ? "有好幾檔符合，請點一檔" : `${fixedOnly()}，其他請用本機版`, true); $("#sym").focus(); return; }
      $("#sym").value = hit[0].symbol;
      renderChips();
    } else if (hit.length === 1 && isExactStock(hit[0], $("#sym").value)) {
      $("#sym").value = hit[0].symbol;
      renderChips();
    }
  }
  if (!chosen.length) { msg("至少選一套策略", true); return; }
  const off = [...document.querySelectorAll("#picks .pick.on .tune")].map((box) => ({box, ...readTune(box)})).find((x) => x.bad);
  if (off) { msg(tuneErrText(off.p, off.bad), true); $(`[data-t="${off.bad.key}"]`, off.box).focus(); return; }
  if (period === "custom") { // 從清單結果按「看回放」時不擋上市較晚的股票，照樣從有資料那天開始
    const st = !batch && !symbol && isFixed() ? findStocks($("#sym").value)[0] : null;
    const e = customPeriodError($("#d1").value, $("#d2").value, meta.min_date, $("#d1").max, st);
    if (e) { msg(e.text, true); $(e.id).focus(); return; }
  }
  if (advErr) { openAdv(true); msg(`進階選項：${advErr}`, true); $("#advWarn").scrollIntoView({block: "center"}); return; }
  save();
  busy = true;
  stop();
  const btns = [$("#run"), $("#batch"), ...document.querySelectorAll("[data-replay]")];
  btns.forEach((b) => { b.disabled = true; });
  const fail = (t) => { showSetup(); msg(t, true); };
  try {
    msg("開始計算…");
    const asked = request(batch), r = await backend.run(asked, (stage) => msg(`計算中：${stage}`));
    if (!r.ok) return fail(r.error);
    msg(`計算完成，花了 ${r.sec} 秒`);
    if (r.data.advanced) {
      const kept = new Set(r.data.advanced.entry);
      r.data.conflicts = advConflicts(picked(), {logic: adv.logic, entry: adv.entry.filter((c) => kept.has(ADV_TEXT[c.type](c)))});
    }
    if (batch) showBatch(r.data); else { r.data.asked = JSON.parse(JSON.stringify(asked)); startPlayer(r.data); }
  } finally {
    busy = false;
    btns.forEach((b) => { b.disabled = false; });
  }
}
$("#form").onsubmit = (ev) => { ev.preventDefault(); run(false); };
$("#batch").onclick = () => run(true);
function showSetup() {
  stop();
  clearEntries();
  hover = pinned = pinnedTrade = null;
  $("#kTip").hidden = true;
  $("#setup").hidden = false; $("#player").hidden = true; $("#result").hidden = true; $("#toSetup").hidden = true;
  window.scrollTo(0, 0);
}
$("#toSetup").onclick = () => { msg(""); showSetup(); };

// ================================================================ 播放器狀態
let widest = null; // 最寬的報價，見 widestQuote
let D = null, N = 0, C = 0, cur = 0, playing = false, speed = 5, acc = 0, last = 0, raf = 0;
let mode = "k", zoom = 120, shown = [], solo = null, focus = 0, revealed = false, hover = null, pinned = null, pinnedTrade = null, touchStart = null;
let events = [], logN = -1, hadHl = false, liveStatsKey = "";
const cardEls = [];
const expandedRes = new Set();
const activeBar = () => hover != null ? hover : pinned;

function startPlayer(d) {
  clearEntries();
  D = d; C = d.bars.context; N = d.bars.t.length - C;
  if (d.regime && d.end === d.latest) regimeSeen[String(d.symbol).toUpperCase()] = d.regime; // 設定頁的空頭提示用（只記到最新資料日的）
  shown = d.strategies.map(() => true);
  solo = null; focus = 0; revealed = false; hover = null; pinned = null; pinnedTrade = null; touchStart = null; logN = -1; hadHl = false; part = "full"; liveStatsKey = "";
  expandedRes.clear();
  $("#kTip").hidden = true;
  events = [];
  d.strategies.forEach((s, k) => s.trades.forEach((t, ti) => {
    events.push({i: t.in, k, ti, t, buy: true});
    if (!t.open) events.push({i: t.out, k, ti, t, buy: false});
  }));
  events.sort((a, b) => a.i - b.i || (b.buy - a.buy) || a.k - b.k || a.ti - b.ti);
  $("#setup").hidden = true; $("#player").hidden = false; $("#toSetup").hidden = false; $("#result").hidden = true; $("#result").innerHTML = "";
  $("#qName").textContent = [d.name, d.ticker].filter(Boolean).join(" ");
  widest = widestQuote(d.bars); layoutQuote();
  $("#seek").max = N - 1;
  $("#pNotes").textContent = d.notes.join("。");
  $("#cards").innerHTML = d.strategies.map((s, k) => `<button type="button" class="card" data-k="${k}" aria-pressed="true" title="點一下在圖上顯示或隱藏">${badge(k)}<span class="nm">${esc(s.name)}</span><span class="st"></span><span class="rt num"></span></button>`).join("")
    + `<div class="card"><span class="bd grey">持</span><span class="nm">買進持有</span><span class="st"></span><span class="rt num"></span></div>`;
  cardEls.length = 0;
  $("#cards").querySelectorAll(".card").forEach((c) => cardEls.push({st: $(".st", c), rt: $(".rt", c), a: "", b: ""}));
  const many = d.strategies.length > 1;
  $("#sayTabs").innerHTML = (many ? '<button type="button" class="all" data-k="all" aria-pressed="true" title="圖上顯示全部策略">全部</button>' : "") + d.strategies.map((s, k) => `<button type="button" data-k="${k}" aria-pressed="${!many}" aria-label="只看 ${esc(s.name)}" title="只看 ${esc(s.name)}">${badge(k)}</button>`).join("");
  renderMaBar();
  paintLegend();
  window.scrollTo(0, 0);
  seek(0);
}
let maValEls = {}, maValCache = {};
function renderMaBar() {
  const box = $("#maBar");
  maValCache = {};
  const swatch = (color, dash, lw) => `<svg class="ma-sw" viewBox="0 0 20 8" width="20" height="8" aria-hidden="true"><line x1="0" y1="4" x2="20" y2="4" stroke="${color}" stroke-width="${lw >= 1.7 ? 2.2 : 1.9}"${dash.length ? ` stroke-dasharray="${dash.join(" ")}"` : ""}/></svg>`;
  const inner = (label, sw) => `${sw}<span class="ma-lb">${label}</span><span class="ma-val num">—</span>`;
  box.innerHTML = CHART_MAS.map((m) => `<button type="button" class="ma-btn" data-ma="${m.key}" aria-pressed="${maVisible[m.key]}" style="--ma-c:${m.color}" title="顯示或隱藏 ${m.label}">${inner(m.label, swatch(m.color, m.dash, m.lw))}</button>`).join("")
    + extraMaKeys(D.series).map((k) => `<span class="ma-extra" data-ma="${k}" title="策略用到的均線">${inner(`${k.slice(2)} 日線`, swatch(...MA_OTHER))}</span>`).join("");
  maValEls = Object.fromEntries([...box.querySelectorAll("[data-ma]")].map((el) => [el.dataset.ma, $(".ma-val", el)]));
}
function paintMaValues(i) {
  for (const k in maValEls) {
    const txt = price(D.series[k]?.[i]);
    if (maValCache[k] !== txt) maValEls[k].textContent = maValCache[k] = txt;
  }
}
$("#maBar").addEventListener("click", (ev) => {
  const b = ev.target.closest("button[data-ma]");
  if (!b) return;
  const k = b.dataset.ma;
  maVisible = toggleMaVisible(maVisible, k);
  b.setAttribute("aria-pressed", String(!!maVisible[k]));
  save();
  if (D) drawMain();
});

function seek(i) {
  cur = Math.max(0, Math.min(N - 1, Math.round(i)));
  acc = 0;
  if (cur < N - 1 && $("#result").hidden === false && !revealed) $("#result").hidden = true;
  refresh();
  if (cur === N - 1) finish();
}
function finish() {
  stop();
  if ($("#result").hidden) { renderResult(); $("#result").hidden = false; }
  $("#bResult").textContent = "看結果 ↓";
}
function play() {
  if (!D || playing) return;
  if (cur >= N - 1) { revealed = false; $("#result").hidden = true; seek(0); }
  playing = true; last = performance.now(); acc = 0;
  $("#bPlay").textContent = "暫停";
  raf = requestAnimationFrame(tick);
}
function stop() {
  playing = false;
  cancelAnimationFrame(raf);
  raf = 0;
  $("#bPlay").textContent = cur >= N - 1 && N ? "重播" : "播放";
}
function tick(now) {
  if (!playing) return;
  acc += Math.min(250, Math.max(0, now - last)) / 1000 * speed; // 1x＝每秒一根 K；切到別的分頁回來不會一次跳很多天
  last = now;
  const n = Math.floor(acc);
  if (n > 0) {
    acc -= n;
    cur = Math.min(N - 1, cur + n);
    refresh();
    if (cur === N - 1) { finish(); return; }
  }
  raf = requestAnimationFrame(tick);
}
function refresh() {
  if (pinned != null && pinned > C + cur) pinned = null;
  if (hover != null && hover > C + cur) hover = null;
  if (pinnedTrade && (!D.strategies[pinnedTrade.k] || !D.strategies[pinnedTrade.k].trades[pinnedTrade.ti] || D.strategies[pinnedTrade.k].trades[pinnedTrade.ti].in > cur)) pinnedTrade = null;
  $("#seek").value = cur;
  $("#seek").setAttribute("aria-valuetext", D.bars.t[C + cur]);
  if (!revealed && cur < N - 1) $("#bResult").textContent = "直接看結果";
  paintLiveStats(); // 先寫統計列：它換行變高會擠到圖，畫圖要用擠過之後的高度
  drawMain(); drawEquity(); paintCards(); paintLog(); paintSay(); syncInspect(false);
}
const toggle = () => playing ? stop() : play();
const step = (n) => { stop(); seek(cur + n); stop(); };
$("#bPlay").onclick = toggle;
$("#bPrev").onclick = () => step(-1);
$("#bNext").onclick = () => step(1);
$("#seek").oninput = (ev) => { const was = playing && cur < N - 1; seek(+ev.target.value); if (!was) stop(); };
function setSpeed(b) { speed = +b.dataset.s; acc = 0; press($("#speed"), b); }
$("#speed").onclick = (ev) => { const b = ev.target.closest("button"); if (b) setSpeed(b); };
function setMode(m) { mode = m; press($("#mode"), $(`#mode [data-m="${m}"]`)); drawMain(); }
$("#mode").onclick = (ev) => { const b = ev.target.closest("button"); if (b) setMode(b.dataset.m); };
function setZoom(z) { zoom = z; press($("#zoom"), $(`#zoom [data-z="${z}"]`)); if (D) { drawMain(); positionTip(); } }
$("#zoom").onclick = (ev) => { const b = ev.target.closest("button"); if (b) setZoom(+b.dataset.z); };
$("#bResult").onclick = () => {
  stop();
  revealed = true;
  if ($("#result").hidden) { renderResult(); $("#result").hidden = false; }
  $("#bResult").textContent = "看結果 ↓";
  $("#result").scrollIntoView({block: "start"});
};
$("#cards").onclick = (ev) => {
  const b = ev.target.closest("button");
  if (!b) return;
  const k = +b.dataset.k;
  if (solo != null) pickStrategy(null);
  shown[k] = !shown[k];
  b.setAttribute("aria-pressed", String(shown[k]));
  drawMain(); drawEquity(); paintLiveStats(); syncInspect(false);
};
$("#sayTabs").onclick = (ev) => {
  const b = ev.target.closest("button");
  if (b) pickStrategy(b.dataset.k === "all" ? null : +b.dataset.k);
};
// 圖上看全部（null）或只看第 k 套。只影響標記、停損線與提示框，不重算，也不動播放進度
function pickStrategy(k) {
  solo = D.strategies.length > 1 ? k : null;
  if (k != null) focus = k;
  if (solo != null && pinnedTrade && pinnedTrade.k !== solo) pinnedTrade = null;
  press($("#sayTabs"), $(`#sayTabs [data-k="${solo == null && D.strategies.length > 1 ? "all" : focus}"]`));
  drawMain(); paintLiveStats(); paintSay(); syncInspect(false);
}
const visible = (k) => solo == null ? shown[k] : solo === k;
document.addEventListener("keydown", (ev) => {
  if ($("#player").hidden || ev.ctrlKey || ev.metaKey || ev.altKey) return;
  const t = ev.target;
  if (t.matches("input:not([type=range]),select,textarea")) return;
  const k = ev.key;
  if (k === "Escape") { if (pinned != null || pinnedTrade != null || hover != null) { pinned = pinnedTrade = hover = null; drawMain(); syncInspect(false); } else return; }
  else if (k === " ") { if (t.tagName === "BUTTON" && !t.closest("#ctl")) return; toggle(); }
  else if (k === "ArrowLeft") step(ev.shiftKey ? -10 : -1);
  else if (k === "ArrowRight") step(ev.shiftKey ? 10 : 1);
  else if (k === "Home") step(-N);
  else if (k === "c" || k === "C") setMode(mode === "k" ? "line" : "k");
  else if (/^[1-4]$/.test(k)) setSpeed($("#speed").children[k - 1]);
  else return;
  ev.preventDefault();
});
document.addEventListener("keyup", (ev) => { if (ev.key === " " && !$("#player").hidden && ev.target.closest && ev.target.closest("#ctl")) ev.preventDefault(); });
document.addEventListener("visibilitychange", () => { last = performance.now(); });

// ================================================================ 畫布
function setup(cv) {
  const r = cv.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.round(r.width), h = Math.round(r.height);
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  const g = cv.getContext("2d");
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  return {g, w, h};
}
function ticks(lo, hi, n) {
  const raw = (hi - lo) / n, p = Math.pow(10, Math.floor(Math.log10(raw))), s = [1, 2, 5, 10].find((m) => m * p >= raw) * p, out = [];
  for (let v = Math.ceil(lo / s) * s; v <= hi; v += s) out.push(Math.abs(v) < s * 1e-6 ? 0 : v);
  return out;
}
function mark(g, x, y, r, k, signal, buy) { // 實心＝買進、空心＝賣出；圓形＋箭頭＝成交，較小的菱形＝訊號日
  const s = buy ? -1 : 1, q = r * 0.98, col = COLORS[k];
  const shape = (d) => {
    g.beginPath();
    if (signal) { g.moveTo(x, y - q - d); g.lineTo(x + q + d, y); g.lineTo(x, y + q + d); g.lineTo(x - q - d, y); g.closePath(); } else g.arc(x, y, r + d, 0, 7);
  };
  g.lineJoin = "miter";
  shape(1.2); g.fillStyle = PANEL; g.fill(); // 深色外圈：和 K 線、相鄰標記分開
  if (!signal) {
    g.beginPath(); g.moveTo(x - 3.5, y + s * (r - 0.5)); g.lineTo(x + 3.5, y + s * (r - 0.5)); g.lineTo(x, y + s * (r + 3.5)); g.closePath();
    g.fillStyle = col; g.fill();
  }
  shape(buy ? 0 : -0.9);
  g.fillStyle = buy ? col : PANEL; g.fill();
  if (!buy) { g.lineWidth = 1.8; g.strokeStyle = col; g.stroke(); }
  g.fillStyle = buy ? onColor(col) : WHITE;
  g.font = `700 ${Math.round(r * (signal ? 1.1 : 1.4))}px ${FONT}`;
  g.textAlign = "center"; g.textBaseline = "middle";
  g.fillText(String(k + 1), x, y + 0.5);
}
const BUY = "#15803d";
function mergedMark(g, x, y, r, buy, lit) { // 綠底「買」、紅框「賣」；白色外框和漲跌 K 棒區分
  const s = buy ? -1 : 1, col = buy ? BUY : SELL;
  const disc = (d, c) => { g.beginPath(); g.arc(x, y, d, 0, 7); g.fillStyle = c; g.fill(); };
  const tip = (d, c) => { g.beginPath(); g.moveTo(x - 3.5 - d, y + s * (r - 1)); g.lineTo(x + 3.5 + d, y + s * (r - 1)); g.lineTo(x, y + s * (r + 3 + d)); g.closePath(); g.fillStyle = c; g.fill(); };
  if (lit) { g.save(); g.shadowColor = "#ffe27a"; g.shadowBlur = 14; disc(r + 4, "#ffe27a"); g.restore(); }
  disc(r + 1.2, PANEL); tip(1, "#fff"); disc(r + 0.4, "#fff"); tip(0, col); disc(r - 0.6, col);
  if (!buy) disc(r - 2.2, PANEL);
  g.fillStyle = buy ? "#fff" : WHITE; g.font = `700 ${Math.round(r * 1.3)}px ${FONT}`; g.textAlign = "center"; g.textBaseline = "middle";
  g.fillText(buy ? "買" : "賣", x, y + 0.5);
}
let geo = null;
function drawMain() {
  if (!D || $("#player").hidden) return;
  marketTone(D.market);
  const {g, w, h} = setup($("#cMain"));
  const B = D.bars, e = C + cur, narrow = w < 600, merged = markMode === "merged", r = (narrow ? 6.5 : 8) + (merged ? 1.5 : 0); // 中文字要大一點才看得清楚
  const vis = barsShown(zoom, B.t.length), v0 = e - vis + 1, s0 = Math.max(0, v0); // v0＝最左邊那一格，資料還不夠時是負的（左邊留白）
  let lo = Infinity, hi = -Infinity, vm = 0;
  for (let i = s0; i <= e; i++) { lo = Math.min(lo, B.l[i]); hi = Math.max(hi, B.h[i]); vm = Math.max(vm, B.v[i]); }
  const span0 = hi - lo || hi * 0.02 || 1;
  // 均線與停損線只用到今天為止的值；離價格太遠的不拉大座標（已關閉的均線不計入）
  const drawnMas = activeMaKeys(D.series, maVisible);
  const reach = (v) => { if (v != null && v > lo - span0 * 0.25 && v < hi + span0 * 0.25) { lo2 = Math.min(lo2, v); hi2 = Math.max(hi2, v); } };
  let lo2 = lo, hi2 = hi;
  for (const k of drawnMas) { const a = D.series[k]; for (let i = s0; i <= e; i++) reach(a[i]); }
  D.strategies.forEach((s, k) => { if (visible(k)) reach(s.stop[cur]); });
  lo = lo2; hi = hi2;
  g.font = `700 12px ${FONT}`;
  const axis = Math.max(narrow ? 48 : 60, Math.ceil(g.measureText(price(hi)).width) + 12);
  const stops = D.strategies.some((s, k) => visible(k) && (s.stop_loss > 0 || s.trailing > 0)); // 會停損的策略固定留一列標籤，不看當天有沒有持倉
  const sw = barWidth(w - axis, vis, r), vh = Math.round(h * 0.16), bottom = 18, top = stops ? 24 : 8;
  const y1 = h - bottom - vh - 8, X = (i) => (i - v0 + 0.5) * sw;
  // 買賣標記要的上下空間：從最小開始，不夠才加；不為了放標記把縱軸拉到 0 以下
  const P = y1 - top, span1 = hi - lo || 1;
  let roomT = 8, roomB = Math.min(8, zeroRoom(lo, span1, P, 8));
  const Y = (v) => top + roomT + (hi - v) / span1 * (P - roomT - roomB), low = h - bottom - r - 4; // 買進標記可以蓋到成交量
  let marks = [];
  const from = s0 - C, first = Math.max(0, from - 60); // 多算左邊 60 根，捲動時標記才不會因為左邊的離開畫面而跳位
  const put = (i, k, signal, buy) => marks.push({i, k, signal, buy, x: X(C + i)});
  D.strategies.forEach((s, k) => {
    if (!visible(k)) return;
    if (markMode === "signals") for (let i = first; i <= cur; i++) if (s.pend[i] !== ".") put(i, k, true, s.pend[i] === "b");
    for (const t of s.trades) { // 只到今天
      if (t.in > cur) break;
      if (t.in >= first) put(t.in, k, false, true);
      if (!t.open && t.out <= cur && t.out >= first) put(t.out, k, false, false);
    }
  });
  if (merged) marks = mergeMarks(marks);
  const place = (a, b) => placeMarks(marks.map((m) => ({...m, y: m.buy ? Y(B.l[C + m.i]) + r + 7 : Y(B.h[C + m.i]) - r - 7})), r, a, b).filter((m) => m.i >= from);
  for (let n = 0; n < 4 && marks.length; n++) {
    let up = 0, down = 0;
    for (const m of place(-1e4, 1e4)) { up = Math.max(up, top + r - m.y); down = Math.max(down, m.y - low); }
    const t = Math.min(Math.max(8, P * 0.3), roomT + up), b = Math.min(Math.max(8, P * 0.25), roomB + down, zeroRoom(lo, span1, P, t));
    if (t - roomT < 1 && b - roomB < 1) break;
    roomT = t; roomB = b;
  }
  geo = {sw, v0, s0, e, w: w - axis, h, top, bottom};

  g.font = `12px ${FONT}`; g.textBaseline = "middle"; g.lineWidth = 1;
  g.textAlign = "left";
  const inv = (y) => hi - (y - top - roomT) / (P - roomT - roomB) * span1;
  for (const v of ticks(Math.max(0, inv(y1)), inv(top), narrow ? 4 : 6)) {
    const y = Math.round(Y(v)) + 0.5;
    if (y < top || y > y1) continue;
    const hide = Math.abs(y - Y(B.c[e])) < 15;
    g.strokeStyle = RULE; g.beginPath(); g.moveTo(0, y); g.lineTo(w - axis, y); g.stroke();
    if (!hide) { g.fillStyle = MUTE; g.fillText(price(v), w - axis + 6, y); }
  }
  // 月份格線
  g.textAlign = "left"; g.textBaseline = "alphabetic";
  let lx = -99;
  for (let i = s0 + 1; i <= e; i++) if (B.t[i].slice(0, 7) !== B.t[i - 1].slice(0, 7)) {
    const x = Math.round(X(i)) + 0.5;
    g.strokeStyle = RULE; g.beginPath(); g.moveTo(x, top); g.lineTo(x, h - bottom); g.stroke();
    if (x - lx > 62 && x + 50 < w - axis) { g.fillStyle = MUTE; g.fillText(B.t[i].slice(0, 7), x + 2, h - 5); lx = x; }
  }
  if (s0 < C) { // 區間開始前的背景資料
    const xs = Math.max(0, X(s0) - sw / 2), x = X(C) - sw / 2;
    g.fillStyle = hexRgba(MUTE, 0.07); g.fillRect(xs, top, x - xs, h - bottom - top);
    if (x - xs > 90) { g.fillStyle = MUTE; g.fillText("區間開始前", xs + 6, top + 16); }
  }
  // 點明細時標出該筆的買進到賣出區間（只到目前游標 cur，不偷看未來）
  const span = tradeHighlightSpan(D, pinnedTrade, cur);
  if (span && span.endIdx >= s0 && span.startIdx <= e) {
    const col = COLORS[span.k], xa = Math.max(0, X(Math.max(s0, span.startIdx)) - sw / 2), xb = Math.min(w - axis, X(Math.min(e, span.endIdx)) + sw / 2);
    g.fillStyle = hexRgba(col, 0.16); g.fillRect(xa, top, Math.max(sw, xb - xa), h - bottom - top);
    g.fillStyle = col; g.fillRect(xa, top, Math.max(sw, xb - xa), 3);
    g.strokeStyle = col; g.lineWidth = 1.5;
    if (span.startIdx >= s0) { g.beginPath(); g.moveTo(X(span.startIdx), top); g.lineTo(X(span.startIdx), h - bottom); g.stroke(); }
    if (span.endIdx <= e) { g.beginPath(); g.moveTo(X(span.endIdx), top); g.lineTo(X(span.endIdx), h - bottom); g.stroke(); }
  }
  // 選取／滑鼠停留的 K 線底色標記
  const act = activeBar();
  if (act != null && act >= s0 && act <= e) {
    const bw0 = Math.max(sw, 6);
    g.fillStyle = hover != null ? hexRgba(INK, 0.08) : hexRgba(INK, 0.14);
    g.fillRect(X(act) - bw0 / 2, top, bw0, h - bottom - top);
  }
  // 成交量
  const bw = Math.max(1, sw * 0.68);
  for (const up of [true, false]) {
    g.fillStyle = hexRgba(up ? UP : DN, 0.45);
    for (let i = s0; i <= e; i++) if ((B.c[i] >= B.o[i]) === up) { const z = vm ? B.v[i] / vm * vh : 0; g.fillRect(X(i) - bw / 2, h - bottom - z, bw, z); }
  }
  // K 線或收盤線
  if (mode === "k") {
    for (const up of [true, false]) {
      g.fillStyle = g.strokeStyle = up ? UP : DN;
      g.beginPath();
      for (let i = s0; i <= e; i++) if ((B.c[i] >= B.o[i]) === up) {
        const x = X(i), a = Y(Math.max(B.o[i], B.c[i])), b = Y(Math.min(B.o[i], B.c[i]));
        g.moveTo(x, Y(B.h[i])); g.lineTo(x, Y(B.l[i]));
        g.fillRect(x - bw / 2, a, bw, Math.max(1, b - a));
      }
      g.stroke();
    }
  } else line(g, B.c, s0, e, X, Y, PLAIN, 2, []);
  for (const k of drawnMas) { const [c, dash, lw] = MA_STYLE[k] || MA_OTHER; line(g, D.series[k], s0, e, X, Y, c, lw, dash, top, y1); }
  g.setLineDash([]);
  // 停損線（持有中的）
  const tags = [];
  D.strategies.forEach((s, k) => {
    if (!visible(k) || s.pos[cur] !== "1" || s.stop[cur] == null) return;
    let a = cur;
    while (a > 0 && s.pos[a - 1] === "1" && s.stop[a - 1] != null) a--;
    a = Math.max(a, s0 - C);
    g.strokeStyle = COLORS[k]; g.lineWidth = 1.5; g.setLineDash([5, 4]); g.beginPath();
    for (let i = a; i <= cur; i++) { const x = X(C + i), y = Math.min(y1, Y(s.stop[i])); if (i === a) g.moveTo(x - sw / 2, y); g.lineTo(x - sw / 2, y); g.lineTo(x + sw / 2, y); }
    g.stroke(); g.setLineDash([]);
    tags.push({k, v: s.stop[cur], out: Y(s.stop[cur]) > y1});
  });
  const placed = place(top + r, low);
  if (merged) { // 點明細時該筆的「買」「賣」發亮，畫在最上層
    const lit = (m) => !!span && (m.buy ? C + m.i === span.startIdx : span.closed && C + m.i === span.endIdx);
    for (const on of [false, true]) for (const m of placed) if (lit(m) === on) mergedMark(g, m.x, m.y, r, m.buy, on);
  } else for (const m of placed) mark(g, m.x, m.y, r, m.k, m.signal, m.buy);
  // 停損價：圖上緣固定一列，不蓋住 K 棒和價格軸；放不下就縮小字
  if (stops) {
    const tx = tags.map((t) => ` ${price(t.v)}${t.out ? "↓" : ""}`);
    let f = 12, total = 0;
    for (; f >= 8; f--) {
      g.font = `600 ${f}px ${FONT}`;
      total = g.measureText("停損").width + tx.reduce((a, t) => a + f + 2 + g.measureText(t).width + 8, 8);
      if (total <= w - 12) break;
    }
    g.textBaseline = "middle"; g.textAlign = "left"; g.fillStyle = MUTE;
    g.fillText(tags.length ? "停損" : "停損：目前沒有持倉", 8, 12);
    let tx0 = 8 + g.measureText("停損").width + 8;
    tags.forEach((t, j) => {
      g.fillStyle = COLORS[t.k]; g.beginPath(); g.arc(tx0 + f / 2 + 0.5, 11.5, f / 2 + 0.5, 0, 7); g.fill();
      g.fillStyle = onColor(COLORS[t.k]); g.textAlign = "center"; g.font = `700 ${f - 2}px ${FONT}`; g.fillText(String(t.k + 1), tx0 + f / 2 + 0.5, 12);
      g.fillStyle = INK; g.textAlign = "left"; g.font = `600 ${f}px ${FONT}`; g.fillText(tx[j], tx0 + f + 1, 12);
      tx0 += f + 2 + g.measureText(tx[j]).width + 8;
    });
  }
  // 現價
  const c = B.c[e], yc = Y(c);
  g.fillStyle = INK; g.fillRect(w - axis, yc - 9, axis, 18);
  g.fillStyle = ONINK; g.textAlign = "left"; g.font = `700 12px ${FONT}`; g.fillText(price(c), w - axis + 6, yc + 0.5);
  // 均線開關列數值同步
  const hi_ = act != null && act >= s0 && act <= e ? act : e;
  paintMaValues(hi_);
  if (span) {
    const col = COLORS[span.k], tx = span.endIdx < s0
      ? `← 策略 ${span.k + 1} 該筆交易在 ${span.inDate}${span.outDate ? "～" + span.outDate : " 起"}`
      : `策略 ${span.k + 1}：${span.inDate} 買 → ${span.closed ? span.outDate + " 賣" : "持有中"}`;
    g.font = `600 12px ${FONT}`; g.textBaseline = "middle"; g.textAlign = "left";
    const tw = g.measureText(tx).width + 12, lx0 = span.endIdx < s0 ? 6 : Math.min(Math.max(6, X(Math.max(s0, span.startIdx))), Math.max(6, w - axis - tw - 4));
    const ly = h - bottom - 20; // 放在成交量區下緣，少蓋到買賣標記
    g.fillStyle = PANEL; g.fillRect(lx0, ly, tw, 18);
    g.fillStyle = col; g.fillRect(lx0, ly, 3, 18);
    g.fillStyle = INK; g.fillText(tx, lx0 + 7, ly + 9.5);
  }
  if (act != null && act >= s0 && act <= e) {
    g.save();
    g.strokeStyle = hover != null ? CROSS : INK;
    g.lineWidth = hover != null ? 1 : 1.5;
    if (hover != null) g.setLineDash([4, 3]);
    g.beginPath(); g.moveTo(X(act), top); g.lineTo(X(act), h - bottom); g.stroke();
    g.restore();
  }
  // 上方報價
  const p = hi_ > 0 ? B.c[hi_ - 1] : null, ch = p ? B.c[hi_] / p - 1 : null;
  $("#qDate").textContent = day(B.t[hi_]);
  $("#ohlc").innerHTML = ohlcHtml(B.o[hi_], B.h[hi_], B.l[hi_], B.c[hi_], ch);
}
function ohlcHtml(o, h, l, c, ch) {
  return `開 <b>${price(o)}</b> 高 <b>${price(h)}</b> 低 <b>${price(l)}</b> 收 <b>${price(c)}</b> <span class="${pcls(ch)}">${pct(ch, 2)}</span>`;
}
// 平板與桌機：用最寬的數字決定開高低收要不要自成一行，只跟資料和視窗寬度有關，播放時列高不會變
function layoutQuote() {
  const box = $(".quote"), o = $("#ohlc");
  box.classList.remove("two");
  if (window.innerWidth <= 700) return;
  const {p, ch} = widest;
  $("#qDate").textContent = day(D.bars.t[0]);
  o.innerHTML = `<span>${ohlcHtml(p, p, p, p, ch)}</span>`;
  const cs = getComputedStyle(box), w = (el) => el.getBoundingClientRect().width;
  const need = w($(".qt", box)) + w(o.firstChild) + w($(".tools", box)) + 2 * parseFloat(cs.columnGap) + 4;
  box.classList.toggle("two", need > box.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight));
}
function line(g, a, s, e, X, Y, color, lw, dash, top, bot) {
  g.save();
  if (top != null) { g.beginPath(); g.rect(0, top, 1e5, bot - top); g.clip(); }
  g.strokeStyle = color; g.lineWidth = lw; g.setLineDash(dash); g.lineJoin = "round";
  g.beginPath();
  let pen = false;
  for (let i = s; i <= e; i++) { if (a[i] == null) { pen = false; continue; } if (pen) g.lineTo(X(i), Y(a[i])); else { g.moveTo(X(i), Y(a[i])); pen = true; } }
  g.stroke();
  g.restore();
}
function barAtClientX(clientX) {
  if (!geo) return null;
  const r = $("#cMain").getBoundingClientRect(), x = clientX - r.left;
  if (x < 0 || x > geo.w) return null;
  const i = geo.v0 + Math.floor(x / geo.sw);
  return i < geo.s0 ? null : Math.min(geo.e, i);
}
$("#cMain").addEventListener("pointermove", (ev) => {
  if (!geo) return;
  if (ev.pointerType === "mouse") {
    const idx = barAtClientX(ev.clientX);
    if (idx !== hover) { hover = idx; drawMain(); syncInspect(idx != null); }
    return;
  }
  if (!touchStart) return;
  const dx = Math.abs(ev.clientX - touchStart.x), dy = Math.abs(ev.clientY - touchStart.y);
  if (dx > 6 && dx > dy) {
    touchStart.scrubbing = true;
    const idx = barAtClientX(ev.clientX);
    if (idx != null && idx !== pinned) { pinned = idx; pinnedTrade = null; hover = null; drawMain(); syncInspect(true); }
  } else if (dy > 8 && !touchStart.scrubbing) touchStart.moved = true;
});
$("#cMain").addEventListener("pointerdown", (ev) => {
  if (!geo) return;
  if (ev.pointerType === "mouse") {
    if (ev.button !== 0) return;
    const idx = barAtClientX(ev.clientX);
    if (idx != null) { pinned = idx; pinnedTrade = null; } else { pinned = null; pinnedTrade = null; }
    drawMain();
    syncInspect(idx != null);
    return;
  }
  touchStart = {x: ev.clientX, y: ev.clientY, idx: barAtClientX(ev.clientX), moved: false, scrubbing: false};
});
$("#cMain").addEventListener("pointerup", (ev) => {
  if (ev.pointerType === "mouse" || !touchStart) return;
  if (!touchStart.moved && !touchStart.scrubbing) {
    if (touchStart.idx != null) { pinned = touchStart.idx; pinnedTrade = null; hover = null; } else { pinned = null; pinnedTrade = null; }
    drawMain();
    syncInspect(pinned != null);
  }
  touchStart = null;
});
$("#cMain").addEventListener("pointercancel", () => { touchStart = null; });
$("#cMain").addEventListener("pointerleave", (ev) => {
  if (ev.pointerType !== "mouse") return;
  hover = null;
  if (D && !playing) drawMain();
  syncInspect(false);
});
document.addEventListener("click", (ev) => {
  if (!D || $("#player").hidden) return;
  if (ev.target.closest("#cMain, #kTip, #log, #marks, #sayTabs, #maBar")) return;
  if (pinned != null || pinnedTrade != null) { pinned = pinnedTrade = hover = null; drawMain(); syncInspect(false); }
});
$("#kTip").addEventListener("click", (ev) => {
  if (ev.target.closest("[data-close]")) { pinned = hover = null; drawMain(); syncInspect(false); return; }
  if (ev.target.closest("[data-jump]")) {
    const ol = $("#log"), hit = ol.querySelector("li.hl-exact") || ol.querySelector("li.hl");
    $(".logbox").scrollIntoView({behavior: "smooth", block: "nearest"});
    if (hit) scrollLogTo(hit);
  }
});
$("#log").addEventListener("click", (ev) => {
  const li = ev.target.closest("li[data-k]");
  if (!li || !D) return;
  const k = +li.dataset.k, ti = +li.dataset.ti;
  pinned = hover = null;
  if (solo != null && solo !== k) pickStrategy(k); // 點到另一套的交易就切過去，才看得到它的標記
  else if (!visible(k)) { shown[k] = true; $(`#cards [data-k="${k}"]`).setAttribute("aria-pressed", "true"); drawEquity(); }
  pinnedTrade = pinnedTrade && pinnedTrade.k === k && pinnedTrade.ti === ti ? null : {k, ti};
  drawMain();
  syncInspect(false);
});

const eqLo = [], eqHi = [];
function drawEquity() {
  if (!D || $("#player").hidden) return;
  const {g, w, h} = setup($("#cEq"));
  const rows = D.strategies.map((s, k) => ({a: s.equity, c: COLORS[k], k, on: shown[k]})).concat([{a: D.buy_hold.equity, c: BH, k: -1, on: true}]).filter((x) => x.on);
  g.font = `11px ${FONT}`;
  const maxPctW = rows.length ? Math.max(...rows.map((r) => g.measureText(pct(r.a[cur], Math.abs(r.a[cur]) >= 1 ? 0 : 1)).width)) : 0;
  const right = Math.max(66, Math.ceil(maxPctW) + 28), top = 34, bot = h - 20;
  let lo = 0, hi = 0;
  for (const r of rows) for (let i = 0; i <= cur; i++) { const v = r.a[i]; if (v < lo) lo = v; if (v > hi) hi = v; }
  if (hi - lo < 0.02) { hi += 0.01; lo -= 0.01; }
  const m = Math.max(cur, 20), X = (i) => 8 + i / m * (w - right - 8), Y = (v) => top + (hi - v) / (hi - lo) * (bot - top);
  g.font = `12px ${FONT}`; g.textBaseline = "middle"; g.textAlign = "left";
  g.fillStyle = MUTE; g.fillText("累積報酬", 8, 12);
  for (const v of ticks(lo, hi, 4)) {
    const y = Math.round(Y(v)) + 0.5;
    g.strokeStyle = v === 0 ? ZERO : RULE; g.lineWidth = 1; g.beginPath(); g.moveTo(8, y); g.lineTo(w - right, y); g.stroke();
    if (w > 300) { g.fillStyle = MUTE; g.fillText(`${Math.round(v * 1000) / 10}%`, 10, y - 8); }
  }
  g.fillText(D.bars.t[C].slice(0, 7), 8, h - 8);
  if (cur > 60) { g.textAlign = "right"; g.fillText(D.bars.t[C + cur].slice(0, 7), w - right, h - 8); }
  const stepN = Math.max(1, Math.floor(cur / (w * 1.5)));
  for (const r of rows.slice().reverse()) {
    g.strokeStyle = r.c; g.lineWidth = r.k < 0 ? 1.6 : 2; g.setLineDash(r.k < 0 ? [5, 4] : []); g.lineJoin = "round";
    g.beginPath(); g.moveTo(X(0), Y(r.a[0]));
    for (let i = stepN; i < cur; i += stepN) g.lineTo(X(i), Y(r.a[i]));
    g.lineTo(X(cur), Y(r.a[cur])); g.stroke();
  }
  g.setLineDash([]);
  const ends = rows.map((r) => ({r, y: Y(r.a[cur])})).sort((a, b) => a.y - b.y);
  for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 15) ends[i].y = ends[i - 1].y + 15;
  let cap = h - 8;
  for (let i = ends.length - 1; i >= 0; i--) { if (ends[i].y > cap) ends[i].y = cap; cap = ends[i].y - 15; }
  const ex = w - right + 10;
  for (const {r, y} of ends) {
    g.beginPath(); g.arc(ex + 4, y, 7, 0, 7); g.fillStyle = r.k < 0 ? "#5d6878" : r.c; g.fill();
    g.fillStyle = r.k < 0 ? "#fff" : onColor(r.c); g.textAlign = "center"; g.font = `700 10px ${FONT}`; g.fillText(r.k < 0 ? "持" : String(r.k + 1), ex + 4, y + 0.5);
    g.fillStyle = INK; g.textAlign = "left"; g.font = `11px ${FONT}`; g.fillText(pct(r.a[cur], Math.abs(r.a[cur]) >= 1 ? 0 : 1), ex + 14, y + 0.5);
  }
}

// ================================================================ 戰況、明細、解說
function tradeAt(s) { for (let j = s.trades.length - 1; j >= 0; j--) { const t = s.trades[j]; if (t.in <= cur) return t.open || t.out > cur ? t : null; } return null; }
function paintCards() {
  const put = (el, st, on, eq) => {
    if (el.a !== st) { el.st.textContent = el.a = st; el.st.className = "st" + (on ? " on" : ""); }
    const rt = pct(eq);
    if (el.b !== rt) { el.rt.textContent = el.b = rt; el.rt.className = "rt num " + cls(eq); }
  };
  const c = D.bars.c[C + cur];
  D.strategies.forEach((s, k) => {
    const t = tradeAt(s);
    const sh = isShort(s);
    put(cardEls[k], t ? (sh ? `空單 ${pct(1 - c / t.in_px)}` : `持倉 ${pct(c / t.in_px - 1)}`) : s.pend[cur] === "b" ? (sh ? "空手，明天放空" : "空手，明天買") : "空手", !!t, s.equity[cur]);
  });
  put(cardEls[D.strategies.length], cur > 0 ? "持倉" : "明天買", cur > 0, D.buy_hold.equity[cur]);
}
// 圖表正下方精簡統計列：只算到 cur 為止，播放中絕不提前暴雷
function paintLiveStats() {
  const box = $("#liveStats");
  if (!box || !D) return;
  const isEnd = cur === N - 1;
  const idxs = D.strategies.map((_, k) => k).filter((k) => visible(k));
  const use = idxs.length ? idxs : D.strategies.map((_, k) => k);
  const items = use.map((k) => {
    const s = D.strategies[k], st = statsAtDay(s, cur, isEnd);
    const holdTag = st.holding ? "（持倉中）" : st.openEnd ? "（含未賣）" : "";
    const wr = st.winRate != null ? `・勝率 ${fmtWinRate(st.winRate)}` : "";
    return `<span class="ls-item">${badge(k)}<span class="ls-nm">${esc(s.name)}</span><span class="ls-met num">${st.trades} 筆${holdTag}${wr}・<b class="${cls(st.ret)}">${pct(st.ret)}</b></span></span>`;
  });
  const bhRet = D.buy_hold.equity[cur];
  items.push(`<span class="ls-item ls-bh"><span class="bd grey">持</span><span class="ls-nm">買進持有</span><span class="ls-met num"><b class="${cls(bhRet)}">${pct(bhRet)}</b></span></span>`);
  const asof = isEnd ? "" : `<span class="ls-asof num">截至 ${D.bars.t[C + cur]}</span>`;
  const html = asof + items.join("");
  if (html !== liveStatsKey) box.innerHTML = liveStatsKey = html;
}
// 圖例跟著圖上標記的選擇變動
function paintLegend() {
  const one = markMode === "merged";
  $("#legendText").innerHTML = `<span>幣別：${esc(D.currency)}</span>`
    + (one ? '<span><span class="bd mbuy">買</span> 買進</span><span><span class="bd msell">賣</span> 賣出</span>'
      : '<span><span class="bd grey">1</span> 買進<span class="pos-note">（K 線下方）</span></span><span><span class="bd hollow">1</span> 賣出<span class="pos-note">（K 線上方）</span></span>')
    + (markMode === "signals" ? '<span><span class="sig buy"></span> 買進訊號日</span><span><span class="sig"></span> 賣出訊號日</span>' : "")
    + (D.strategies.some(isShort) ? `<span>標「放空」的策略：${one ? "「買」是放空、「賣」是回補" : "實心是放空、空心是回補"}</span>` : "")
    + "<span>虛線是停損價</span><span class=\"updn\"></span>";
}
function setMarks(v) {
  markMode = v;
  press($("#marks"), $(`#marks [data-v="${v}"]`));
  save(); paintLegend(); drawMain(); positionTip();
}
$("#marks").onclick = (ev) => { const b = ev.target.closest("button"); if (b) setMarks(b.dataset.v); };
const TAG = {buy: '<span class="tag buy">買進</span>', sell: '<span class="tag sell">賣出</span>'};
const TAG_SHORT = {buy: '<span class="tag sell">放空</span>', sell: '<span class="tag buy">回補</span>'}; // 放空：進場是賣、出場是買
const tagOf = (k) => isShort(D.strategies[k]) ? TAG_SHORT : TAG;
function logItem(ev) {
  const t = ev.t, d = D.bars.t, at = d[C + ev.i], attrs = `data-k="${ev.k}" data-ti="${ev.ti}" data-day="${ev.i}" data-side="${ev.buy ? "buy" : "sell"}" style="--hl:var(--s${ev.k + 1})"`, TAG = tagOf(ev.k);
  if (ev.buy) return `<li ${attrs}>${badge(ev.k)}<span><span class="hl-dp">${at} ${TAG.buy} ${price(t.in_px)}</span><br><span class="w">${fmt(t.shares, 0)} 股，${d[C + t.sig_in].slice(5)} 收盤出現訊號</span></span><span></span></li>`;
  const why = t.intraday ? `${t.reason}，當天盤中${isShort(D.strategies[ev.k]) ? "回補" : "賣"}` : `${t.reason}，${d[C + t.sig_out].slice(5)} 收盤決定`;
  return `<li ${attrs}>${badge(ev.k)}<span><span class="hl-dp">${at} ${TAG.sell} ${price(t.out_px)}</span><br><span class="w">${esc(why)}</span></span><span class="r num ${cls(t.ret)}">${pct(t.ret)}</span></li>`;
}
function paintLog() {
  let n = 0, hiN = events.length;
  while (n < hiN) { const m = (n + hiN) >> 1; if (events[m].i <= cur) n = m + 1; else hiN = m; }
  if (n === logN) return;
  const ol = $("#log");
  if (logN > 0 && n > logN && n - logN < 12) {
    ol.insertAdjacentHTML("afterbegin", events.slice(logN, n).reverse().map(logItem).join(""));
  } else ol.innerHTML = events.slice(0, n).reverse().map(logItem).join("") || '<li><span></span><span class="w">還沒有買賣</span></li>';
  logN = n; // 發亮由 refresh 最後的 syncInspect 更新
}
function scrollLogTo(li) {
  const ol = $("#log");
  if (!ol || !li || ol.scrollHeight <= ol.clientHeight + 1) return;
  const top = li.offsetTop - ol.offsetTop, bot = top + li.offsetHeight;
  if (top < ol.scrollTop) ol.scrollTop = Math.max(0, top - 6);
  else if (bot > ol.scrollTop + ol.clientHeight) ol.scrollTop = bot - ol.clientHeight + 6;
}
function logHiddenOutOfView() {
  const box = $(".logbox");
  if (!box) return false;
  const r = box.getBoundingClientRect();
  return r.top > window.innerHeight - 60 || r.bottom < 40;
}
function evidence(a, side) {
  const e = tradeEvidence(D, D.strategies[a.k], a.trade, side);
  return `<div class="ktip-ev"><div class="ktip-sd">${e.intraday ? `${e.date} 當天盤中成交` : `訊號日 ${e.date}（前一個交易日收盤）`}</div>${e.head ? `<div>${esc(e.head)}</div>` : ""}
    <ul>${e.items.map((x) => `<li class="${x.ok ? "y" : ""}"><span>${x.ok == null ? "・" : x.ok ? "✓" : "✗"}</span><span>${esc(x.text)}</span></li>`).join("")}</ul></div>`;
}
function formatAction(a) {
  if (a.kind === "flat") return `<span class="ktip-st">空手</span>`;
  if (isShort(D.strategies[a.k])) return formatShort(a);
  if (a.kind === "buy") return `${TAG.buy} <span class="ktip-dt">開盤買進 <b>${price(a.inPx)}</b></span>${evidence(a, "buy")}`;
  if (a.kind === "hold") return `<span class="ktip-st hold">持有中</span> <span class="ktip-dt">${a.inDate} 買進 <b>${price(a.inPx)}</b>，未實現 <b class="${cls(a.ret)}">${pct(a.ret)}</b>，持有 ${a.days} 天</span>`;
  if (a.kind === "sell") return `${TAG.sell} <span class="ktip-dt">賣出價 <b>${price(a.outPx)}</b>（${esc(a.reason)}），損益 <b class="${cls(a.ret)}">${pct(a.ret)}</b></span>${evidence(a, "sell")}`;
  return `${TAG.buy} <span class="ktip-dt">開盤買進 <b>${price(a.inPx)}</b></span>${evidence(a, "buy")}${TAG.sell} <span class="ktip-dt">同日賣出 <b>${price(a.outPx)}</b>（${esc(a.sellReason)}），損益 <b class="${cls(a.ret)}">${pct(a.ret)}</b></span>${evidence(a, "sell")}`;
}
function formatShort(a) { // 放空：股價跌是賺
  const T = TAG_SHORT, open = `${T.buy} <span class="ktip-dt">開盤放空 <b>${price(a.inPx)}</b></span>${evidence(a, "buy")}`;
  const cover = (why) => `${T.sell} <span class="ktip-dt">回補價 <b>${price(a.outPx)}</b>（${esc(why)}），損益 <b class="${cls(a.ret)}">${pct(a.ret)}</b></span>${evidence(a, "sell")}`;
  if (a.kind === "buy") return open;
  if (a.kind === "hold") return `<span class="ktip-st hold">空單</span> <span class="ktip-dt">${a.inDate} 放空 <b>${price(a.inPx)}</b>，未實現 <b class="${cls(a.ret)}">${pct(a.ret)}</b>，持有 ${a.days} 天</span>`;
  if (a.kind === "sell") return cover(a.reason);
  return open + cover(a.sellReason);
}
const traded = (r) => r.actions.some((a) => a.kind !== "hold" && a.kind !== "flat") ? 1 : 0; // 當天有買賣的策略排前面
function positionTip() {
  const tip = $("#kTip"), act = activeBar();
  if (!tip || tip.hidden || act == null || !geo) return;
  const cv = $(".cv.main"), cw = cv.clientWidth, ch = cv.clientHeight;
  if (window.innerWidth <= 700) { // 手機：放在圖的下方；下面空間不夠就往上蓋一點，不超出畫面，內容自己捲
    const r = cv.getBoundingClientRect(), vh = window.innerHeight, max = Math.min(Math.max(vh - r.bottom - 12, 260), Math.round(vh * 0.6));
    tip.style.maxHeight = max + "px";
    tip.style.setProperty("--tip-top", Math.round(Math.min(ch + 4, vh - 8 - r.top - tip.offsetHeight)) + "px");
    return;
  }
  tip.style.maxHeight = Math.max(160, ch - 32) + "px";
  const tw = tip.offsetWidth, th = tip.offsetHeight;
  const barX = (act - geo.v0 + 0.5) * geo.sw;
  let left = barX > geo.w * 0.5 ? barX - tw - 14 : barX + 14;
  left = Math.max(8, Math.min(left, Math.max(8, cw - tw - 8)));
  const top = Math.max(24, Math.min(30, Math.max(8, ch - th - 8)));
  tip.style.left = Math.round(left) + "px";
  tip.style.top = Math.round(top) + "px";
}
function applyLogHighlight(info, shouldScroll) {
  const ol = $("#log");
  if (!ol) return;
  const active = !!(info && info.matchedTrades.length) || !!pinnedTrade;
  if (!active && !hadHl) return;
  const isPinned = (hover == null && pinned != null) || (info == null && pinnedTrade != null);
  let firstExact = null, firstHit = null;
  ol.querySelectorAll("li[data-k]").forEach((li) => {
    const ev = {k: +li.dataset.k, ti: +li.dataset.ti, i: +li.dataset.day, buy: li.dataset.side === "buy"};
    const m = matchLogEvent(ev, info, pinnedTrade, cur);
    li.classList.toggle("hl", m.hit);
    li.classList.toggle("pin", m.hit && isPinned);
    li.classList.toggle("hl-exact", m.hit && m.exact);
    if (m.hit && !firstHit) firstHit = li;
    if (m.hit && m.exact && !firstExact) firstExact = li;
  });
  hadHl = active;
  if (shouldScroll && (firstExact || firstHit)) scrollLogTo(firstExact || firstHit);
}
function syncInspect(shouldScroll) {
  const tip = $("#kTip");
  if (!D || $("#player").hidden) { if (tip) tip.hidden = true; return; }
  const act = activeBar();
  const info = act != null ? inspectBar(D, act, cur) : null;
  if (info && solo != null) for (const f of ["rows", "matchedTrades"]) info[f] = info[f].filter((x) => x.k === solo);
  if (!info) {
    if (!tip.hidden) tip.hidden = true;
    applyLogHighlight(null, false);
    return;
  }
  const isPinned = hover == null && pinned != null;
  const rowsHtml = info.beforeStart
    ? `<p class="hint">區間開始前（尚未開始回測）</p>`
    : `<div class="ktip-rows">${info.rows.slice().sort((x, y) => traded(y) - traded(x)).map((r) => `<div class="ktip-row${visible(r.k) ? "" : " dim"}">${badge(r.k)}<div class="ktip-main"><div class="ktip-top"><span class="ktip-nm">${esc(r.name)}</span>${formatAction(r.actions[0])}</div>${r.actions.slice(1).map((a) => `<div class="ktip-top">${formatAction(a)}</div>`).join("")}</div></div>`).join("")}</div>`;
  const needJump = info.matchedTrades.length > 0 && (window.innerWidth <= 1000 || logHiddenOutOfView());
  const old = $(".ktip-body", tip), keep = old && tip.dataset.bar === String(act) ? old.scrollTop : 0;
  tip.dataset.bar = act;
  tip.className = "ktip" + (isPinned ? " pin" : "");
  tip.innerHTML = `<div class="ktip-hd"><strong>${day(info.date)}<span class="ktip-cur">${esc(D.currency)}</span></strong>${isPinned ? '<button type="button" class="ktip-x" data-close="1" aria-label="關閉提示">×</button>' : ""}</div>
    <div class="ktip-ohlc num">開 <b>${price(info.o)}</b> 高 <b>${price(info.h)}</b> 低 <b>${price(info.l)}</b> 收 <b>${price(info.c)}</b> <span class="${pcls(info.ch)}">${pct(info.ch, 2)}</span></div>
    <div class="ktip-body">${rowsHtml}</div>${needJump ? '<div class="ktip-foot"><button type="button" class="btn sm" data-jump="1">看這筆明細</button></div>' : ""}`;
  tip.hidden = false;
  positionTip();
  const body = $(".ktip-body", tip);
  body.scrollTop = keep;
  tip.classList.toggle("more", !isPinned && body.scrollHeight > body.clientHeight + 1);
  applyLogHighlight(info, shouldScroll);
}
const VALUE = {...ADV_VALUE, k: (v) => "K " + fmt(v, 1), d: (v) => "D " + fmt(v, 1), rsi: (v) => "RSI " + fmt(v, 1), dif: (v) => "DIF " + fmt(v, 2), dea: (v) => "DEA " + fmt(v, 2), volr: (v) => "量 " + fmt(v, 1) + " 倍", dd: (v) => ddText(v, D.bars.c[C + cur]), chg: chgText};
const uses = (c) => c.uses.map((u) => { const v = D.series[u][C + cur]; return VALUE[u] ? VALUE[u](v) : `${u.slice(2)} 日線 ${price(v)}`; }).join("、");
const used = (c) => c.label === FLOOR && D.strategies[focus].floor && D.strategies[focus].floor[cur] != null ? `（${price(D.strategies[focus].floor[cur])}）` : c.uses.length ? `（${uses(c)}）` : "";
let sayKey = "";
const words = (s) => isShort(s) ? {buy: "放空", sell: "回補", b: "放空", s: "回補"} : {buy: "買進", sell: "賣出", b: "買", s: "賣"};
const sayMore = () => { const t = $("#sayText"); $(".say").classList.toggle("more", t.scrollHeight - t.scrollTop - t.clientHeight > 4); }; // 說明放不下時提示可以捲
$("#sayText").onscroll = sayMore;
function paintSay() {
  if (solo == null && D.strategies.length > 1) { // 全部：每套一行現況，不逐項列條件
    const now = D.strategies.map((s, k) => {
      const t = tradeAt(s), a = [], w = words(s);
      if (s.trades.some((x) => x.out === cur && !x.open)) a.push("今天" + w.sell);
      if (s.trades.some((x) => x.in === cur)) a.push("今天" + w.buy);
      a.push(t ? (isShort(s) ? `空單 ${pct(1 - D.bars.c[C + cur] / t.in_px)}` : `持有中 ${pct(D.bars.c[C + cur] / t.in_px - 1)}`) : "空手");
      if (s.pend[cur] !== ".") a.push(`${cur === N - 1 ? "下一個開盤" : "明天開盤"}${s.pend[cur] === "b" ? w.b : w.s}`);
      return `<span>${badge(k)} <b>${esc(s.name)}</b> ${a.join("，")}</span>`;
    }).join("");
    const html = `<div class="now">${now}</div>`;
    if (html !== sayKey) { $("#sayText").innerHTML = sayKey = html; sayMore(); }
    return;
  }
  const s = D.strategies[focus], t = tradeAt(s), i = cur, out = [], end = i === N - 1;
  const bought = s.trades.find((x) => x.in === i), sold = s.trades.find((x) => x.out === i && !x.open), sh = isShort(s);
  if (sold && sh) {
    const r = `這筆${sold.pnl > 0 ? "賺" : "賠"} ${pct(Math.abs(sold.ret)).replace("+", "")}`;
    if (sold.intraday && sold.gap) out.push(`今天開盤就漲過停損價，用開盤價 ${price(sold.out_px)} 回補，${r}。`);
    else if (sold.intraday) out.push(`今天盤中碰到${sold.reason}價，用 ${price(sold.out_px)} 回補，${r}。`);
    else out.push(`昨天收盤決定回補（${esc(sold.reason)}），今天開盤以 ${price(sold.out_px)} 成交，${r}。`);
  } else if (sold) {
    const r = `這筆${sold.pnl > 0 ? "賺" : "賠"} ${pct(Math.abs(sold.ret)).replace("+", "")}`;
    if (sold.target) out.push(`今天盤中碰到 20 日線，用 ${price(sold.out_px)} 賣出，${r}。`);
    else if (sold.intraday && sold.gap) out.push(`今天開盤就跌破停損價，用開盤價 ${price(sold.out_px)} 賣出，${r}。`);
    else if (sold.intraday) out.push(`今天盤中碰到${sold.reason}價，用 ${price(sold.out_px)} 賣出，${r}。`);
    else out.push(`昨天收盤決定賣出（${esc(sold.reason)}），今天開盤以 ${price(sold.out_px)} 成交，${r}。`);
  }
  if (bought) out.push(`昨天收盤決定${sh ? "放空" : "買進"}，今天開盤以 ${price(bought.in_px)} 成交 ${fmt(bought.shares, 0)} 股。`);
  const next = end ? "資料到今天為止，接下來會在下一個開盤" : "明天開盤";
  let conds = "";
  if (t) {
    const hit = s.exit.filter((c) => c.flags[i] === "1").map((c) => c.label);
    if (s.pend[i] === "s") {
      const viaStop = s.stop[i] != null && (sh ? D.bars.h[C + i] >= s.stop[i] : D.bars.l[C + i] <= s.stop[i]);
      if (viaStop) hit.push(`盤中碰到停損價 ${price(s.stop[i])}`);
      out.push(`<b>${esc(hit.join("，而且"))}，${next}${sh ? "回補" : "賣出"}。</b>`);
    } else {
      if (!bought) out.push(sh ? `空單，從放空價算 ${pct(1 - D.bars.c[C + i] / t.in_px)}。` : `持有中，從買進價算 ${pct(D.bars.c[C + i] / t.in_px - 1)}。`);
      const w = s.exit.map((c) => `${esc(c.label)}${used(c)}`);
      if (s.target) w.unshift(`盤中碰到 20 日線 ${price(D.series.ma20[C + i])}`);
      if (s.stop[i] != null) w.push(`碰到停損價 ${price(nextStop(s, t))}`);
      out.push(`${sh ? "回補條件還沒出現，空單續抱" : "賣出條件還沒出現，繼續抱"}。接下來看${w.join("，或")}。`);
    }
  } else {
    const yes = s.entry.filter((c) => c.flags[i] === "1").length, ready = s.logic === "all" ? yes === s.entry.length : yes > 0;
    if (s.pend[i] === "b") out.push(`<b>${s.logic === "all" ? (sh ? "放空條件都成立" : "買進條件都成立") : "有買進條件成立"}，${next}${sh ? "放空" : "買進"}。</b>`);
    else out.push(`空手等待。${s.filter && ready ? "策略的買進條件成立，但進階篩選沒過。" : s.entry.length === 1 ? (sh ? "放空條件還沒出現。" : "買進條件還沒出現。") : s.logic === "all" ? `${s.entry.length} 個條件要同時成立，現在有 ${yes} 個。` : `${s.entry.length} 個條件只要一個成立就買，現在都沒有。`}`);
    const F = s.filter, pass = F && F.conds.filter((c) => c.flags[i] === "1").length;
    if (F && s.pend[i] !== "b") out.push(`進階篩選 ${F.conds.length} 項${F.conds.length > 1 ? F.logic === "all" ? "要全部成立" : "要有一項成立" : ""}，現在有 ${pass} 項成立。`);
    conds = s.entry.concat(F ? F.conds : []).map((c) => { const y = c.flags[i] === "1"; return `<span class="c${y ? " y" : ""}">${y ? "✓" : "✗"} ${esc(c.label)}${used(c)}</span>`; }).join("");
  }
  const oth = D.strategies.map((o, k) => {
    if (k === focus) return "";
    const a = [], w = words(o);
    if (o.trades.some((x) => x.out === i && !x.open)) a.push("今天" + w.sell);
    if (o.trades.some((x) => x.in === i)) a.push("今天" + w.buy);
    if (o.pend[i] === "b") a.push("明天開盤" + w.b);
    if (o.pend[i] === "s") a.push("明天開盤" + w.s);
    return a.length ? `${k + 1} ${esc(o.name)} ${a.join("、")}` : "";
  }).filter(Boolean);
  const html = `<div>${badge(focus)} <b>${esc(s.name)}</b>　${out.join("")}</div>${conds ? `<div>${conds}</div>` : ""}${oth.length ? `<div class="others">其他：${oth.join("；")}</div>` : ""}`;
  if (html !== sayKey) { $("#sayText").innerHTML = sayKey = html; sayMore(); }
}
function nextStop(s, t) { // 明天生效的停損價：移動停利要算進今天的最高價
  if (isShort(s)) return t.in_px * (1 + s.stop_loss); // 放空：停損在放空價上方
  let p = s.stop_loss > 0 ? t.in_px * (1 - s.stop_loss) : -Infinity;
  if (s.trailing > 0) { let pk = t.in_px; for (let i = t.in; i <= cur; i++) pk = Math.max(pk, D.bars.h[C + i]); p = Math.max(p, pk * (1 - s.trailing)); }
  return p;
}

// ================================================================ 結果
let part = "full";
const PARTS = [["full", "全期"], ["h1", "前半段"], ["h2", "後半段"]];
const partSeg = () => `<div class="seg sm" id="part" role="group" aria-label="看哪一段">${PARTS.map(([k, l]) => `<button type="button" data-part="${k}" aria-pressed="${k === part}">${l}</button>`).join("")}</div>`;
const payoff = (m) => m.payoff_note === "no_trades" ? "沒有交易" : m.payoff_note === "no_loss" ? "沒有虧損" : m.payoff_note === "no_win" ? "0（沒有賺的）" : fmt(m.payoff, 2);
const uw = (m) => `${fmt(m.underwater.days, 0)} 天${m.underwater.recovered ? "" : "，還沒回來"}`;
const cagr = (m) => m.cagr == null ? "未滿一年" : pct(m.cagr);
const DEFS = (cap, cur_) => `<div class="defs"><p>盈虧比＝賺錢交易的平均報酬率 ÷ 賠錢交易的平均虧損率，扣掉成本後計算。最長套牢＝資金從高點跌下來，到再回到那個高點的最長日曆天數。</p>
  <p>最大回撤用每天收盤的資金計算。年化在不到一年時不換算。${D ? `前半段與後半段依交易日對切（切分日 ${D.split_date}），兩段皆從空手、同樣本金重新開始。` : ""}本金 ${fmt(cap, 0)} ${cur_}，一次買滿。</p></div>`;
function compactWinTrades(m) {
  if (!m.trades) return `<span class="wr-ref">無交易</span>`;
  return `<span class="wr-ref num">${fmtWinRate(m.win_rate)}・${m.trades} 筆</span>${m.open_trades ? `<small class="open-tag">含 ${m.open_trades} 筆未賣出</small>` : ""}`;
}
function detailPanel(row, b) {
  const m = row.m, h1 = row.isBh ? D.metrics.h1.buy_hold : D.metrics.h1.strategies[row.k], h2 = row.isBh ? D.metrics.h2.buy_hold : D.metrics.h2.strategies[row.k];
  const s = row.isBh ? null : D.strategies[row.k];
  const h1Str = `<b class="num ${cls(h1.total_return)}">${pct(h1.total_return)}</b>${row.isBh ? "" : ` <small>${beat(h1, D.metrics.h1.buy_hold)}</small>`}`;
  const h2Str = `<b class="num ${cls(h2.total_return)}">${pct(h2.total_return)}</b>${row.isBh ? "" : ` <small>${beat(h2, D.metrics.h2.buy_hold)}</small>`}`;
  return `<div class="res-det-box">
    <dl class="res-det-grid">
      ${row.isBh ? "" : `<div><dt>對照買進持有</dt><dd>${esc(beat(m, b))}</dd></div>`}
      <div><dt>年化 CAGR</dt><dd class="num">${esc(cagr(m))}</dd></div>
      <div><dt>盈虧比</dt><dd class="num">${esc(payoff(m))}</dd></div>
      <div><dt>最長套牢</dt><dd class="num">${esc(uw(m))}</dd></div>
      <div><dt>勝率與次數</dt><dd class="num">${m.trades} 筆（勝率 ${m.win_rate == null ? "—" : fmtWinRate(m.win_rate)}）${m.open_trades ? `，含 ${m.open_trades} 筆未賣出` : ""}${!row.isBh && m.few_trades ? "；樣本偏少" : ""}</dd></div>
      <div><dt>前半段總報酬</dt><dd>${h1Str}</dd></div>
      <div><dt>後半段總報酬</dt><dd>${h2Str}</dd></div>
    </dl>
    ${s ? `<p class="res-det-rule"><b>${isShort(s) ? "放空" : "買"}：</b>${esc(s.rule.entry)}<br><b>${isShort(s) ? "回補" : "賣"}：</b>${esc(s.rule.exit)}</p>` : ""}
    <div class="res-det-foot">
      <span class="hint">前後半段從 ${D.split_date} 切開重算。</span>
      ${s ? `<button type="button" class="btn sm" data-trades="${row.k}">查看進出明細（${s.trades.length} 筆）</button>` : ""}
    </div>
  </div>`;
}
const shortCost = (d) => d.market === "tw" ? `放空：放空賣出時另收借券費 ${Math.round((d.costs.borrow_rate || 0) * 1e6) / 1e4}%（融券手續費的通行值），證交稅在放空賣出時繳，回補只收手續費；未計融券保證金利息、強制回補與標借。只是回測，不會下單。`
  : "放空：外股以 0 成本估算，未計借券費、保證金利息與強制回補。只是回測，不會下單。";
function nowBox(d) {
  const x = flatNow(d);
  if (!x) return "";
  if (x.stale) return `<section class="nowbox"><h3>現在空手的話</h3><p class="hint">這次只回放到 ${x.end}，不是最新資料日（${x.latest}），所以不判斷現在有沒有訊號。把結束日改成 ${x.latest} 再跑一次就會顯示。</p></section>`;
  const off = d.advanced && d.advanced.dropped.length ? `<p class="hint">這檔用不到的進階選項沒有套用，上面的判斷也沒有算進去。</p>` : "";
  const item = (r) => {
    const sh = isShort(d.strategies[r.k]), [c, say, lead] = r.signal ? ["yes", sh ? "有放空訊號，照規則下一個交易日開盤放空" : "有買進訊號，照規則下一個交易日開盤買", "成立的條件"]
      : r.signal === null ? ["unk", "資料不足，無法判斷", "沒成立或缺資料"] : ["no", "沒有訊號", r.either ? "還差（同一組裡有一項成立就可以）" : "還差"];
    return `<li class="${c}">${badge(r.k)}<div><p class="nw"><strong>${esc(r.name)}${sh ? '<span class="rtag short">放空</span>' : ""}</strong><b>${say}</b></p>
      ${r.items.length ? `<p class="why">${lead}：${r.items.map((i) => esc(i.text)).join("；")}</p>` : ""}${r.held ? `<p class="why">回放裡：${r.held} 已經${sh ? "放空，還沒回補" : "買進，還抱著"}</p>` : ""}</div></li>`;
  };
  // 多頭時用、都適用的為主；空頭時用的另外列成參考（只選了空頭時用的就照常列）
  const cls_ = d.strategies.map((s) => stratRegime(meta, s)), main = x.rows.filter((r) => cls_[r.k] !== "bear"), bear = x.rows.filter((r) => cls_[r.k] === "bear");
  const split = main.length && bear.length, rg = d.regime && d.regime.state ? `<p class="hint">目前盤勢：${esc(regimeText(d.regime))}。</p>` : "";
  const refHead = split ? `<h4>空頭時用（參考）</h4><p class="hint">${d.regime && d.regime.state === "bear" ? "依目前盤勢（空頭排列）列出，" : `目前不是空頭排列，這組通常要等空頭排列才派得上用場，`}標「放空」的是放空：股價跌才賺。</p>` : "";
  return `<section class="nowbox"><h3>現在空手的話</h3>
    <p class="hint">用 ${x.date} 收盤的資料判斷，假設手上沒有股票、從現在才開始。上面的回放是從 ${x.start} 就開始，可能早就買了。</p>${rg}
    <ul>${(split ? main : x.rows).map(item).join("")}</ul>${split ? `${refHead}<ul>${bear.map(item).join("")}</ul>` : ""}${off}<p class="hint">只是規則判斷，不是建議${d.strategies.some(isShort) ? "；放空只是回測，不會下單" : ""}。</p></section>`;
}
function renderResult() {
  const M = D.metrics[part], names = D.strategies.map((s) => s.name), b = M.buy_hold;
  const classes = D.strategies.map((s) => stratRegime(meta, s)), split = bestSplit(M, names, classes, meta.few_trades), best = split.main, rows = rankResultRows(M, names);
  const shortTag = (k) => k >= 0 && isShort(D.strategies[k]) ? '<span class="rtag short">放空</span>' : "";
  const few = M.strategies.map((m, k) => m.few_trades ? `${names[k]} ${m.trades} 筆` : null).filter(Boolean);
  const c = D.costs, p2 = (x) => `${Math.round(x * 1e6) / 1e4}%`, mi = mkInfo(D.market);
  const cost = D.market === "tw"
    ? `台股（${D.currency}）：手續費 ${p2(c.fee_rate)}（每次最低 ${c.min_fee} 元），賣出證交稅 ${p2(c.sell_tax_rate)}${c.is_etf ? "（ETF）" : ""}`
    : `${mi.name}（${D.currency}）：手續費 ${p2(c.fee_rate)}，賣出稅費 ${p2(c.sell_tax_rate)}（外股以 0 費率估算，未計實際券商費、換匯與當地稅費）`;
  const summaryHtml = best
    ? `<div class="best-summary" role="status"><p class="verdict">這次最賺${split.ref ? "（多頭時用、都適用的策略裡）" : ""}：${badge(best.k)} <strong>${esc(best.name)}</strong>${shortTag(best.k)} 總報酬 <b class="num ${cls(best.m.total_return)}">${pct(best.m.total_return)}</b>（最大回撤 <span class="num">${pct(best.m.max_drawdown)}</span>），${esc(best.vsBh)}（買進持有 <span class="num">${pct(b.total_return)}</span>，回撤 <span class="num">${pct(b.max_drawdown)}</span>）${best.few ? `<span class="few-note">；僅 ${best.m.trades} 筆交易，樣本數偏少</span>` : ""}。</p>${split.ref ? refLine(split.ref) : ""}</div>`
    : "";
  function refLine(r) { // 空頭時用的另列一行參考；依目前盤勢說明
    const bear = D.regime && D.regime.state === "bear";
    return `<p class="verdict ref">空頭時用（參考${bear ? `，目前空頭排列，${esc(D.regime.date)} 收盤` : "，目前不是空頭排列"}）：${badge(r.k)} <strong>${esc(r.name)}</strong>${shortTag(r.k)} 總報酬 <b class="num ${cls(r.m.total_return)}">${pct(r.m.total_return)}</b>（最大回撤 <span class="num">${pct(r.m.max_drawdown)}</span>）${r.few ? `<span class="few-note">；僅 ${r.m.trades} 筆交易</span>` : ""}${isShort(D.strategies[r.k]) ? "。放空是股價跌才賺" : ""}。</p>`;
  }
  const bodyHtml = rows.map((row) => {
    const open = expandedRes.has(row.key), bd = row.isBh ? '<span class="bd grey">持</span>' : badge(row.k);
    return `<tr class="res-row${row.isBh ? " bh" : ""}${open ? " open" : ""}" data-row="${esc(row.key)}">
        <th scope="row"><button type="button" class="res-tog" data-row="${esc(row.key)}" aria-expanded="${open}"><span class="chev" aria-hidden="true">${open ? "▾" : "▸"}</span>${bd}<span class="rnm">${esc(row.name)}${shortTag(row.k)}</span></button></th>
        <td class="col-ret num"><span class="ret-hero ${cls(row.m.total_return)}">${pct(row.m.total_return)}</span></td>
        <td class="col-dd num">${pct(row.m.max_drawdown)}</td>
        <td class="col-wr">${compactWinTrades(row.m)}</td>
      </tr>
      <tr class="res-detail" data-detail="${esc(row.key)}"${open ? "" : " hidden"}><td colspan="4">${detailPanel(row, b)}</td></tr>`;
  }).join("");
  $("#result").innerHTML = `<h2>${esc([D.name, D.ticker].filter(Boolean).join(" "))} 結果</h2>
    ${summaryHtml}
    <div class="rhead">${partSeg()}<p class="hint">依總報酬由高到低排序，點任一列展開詳細指標。${M.buy_hold.start} 到 ${M.buy_hold.end}。</p></div>
    <table class="res compact"><thead><tr><th scope="col">策略</th><th scope="col" class="col-ret">總報酬</th><th scope="col" class="col-dd">最大回撤</th><th scope="col" class="col-wr">勝率・次數</th></tr></thead><tbody>${bodyHtml}</tbody></table>
    <p class="hint cost-line">${cost}，買進持有也照扣。${D.strategies.some(isShort) ? esc(shortCost(D)) : ""}</p>
    ${nowBox(D)}
    <section id="entries" class="entries" aria-label="換不同進場點測試"></section>
    ${few.length ? `<p class="warnbox">樣本提醒：${esc(few.join("、"))} 少於 ${meta.few_trades} 筆交易，輸贏可能只是運氣，不能當成策略有效或無效的證據。</p>` : ""}
    ${advBox(D)}
    ${trialBox(D)}${D.result_notes.map((n) => `<p class="warnbox">${esc(n)}</p>`).join("")}
    ${DEFS(D.capital, D.currency)}`;
  redraw = renderResult;
  paintEntries();
}

// ================================================================ 換不同進場點測試（按了才算；重新設定就清掉）
let entry = null, entrySeq = 0; // entry：{state: "run"｜"done"｜"error", stage, error, data, sec, sum, at}
function clearEntries() {
  if (entry && entry.state === "run" && backend.cancel) backend.cancel();
  entry = null;
  entrySeq++; // 還在算的那一次，回來時不再採用
}
async function runEntries() {
  if (!D || busy || (entry && entry.state === "run")) return;
  const seq = ++entrySeq;
  entry = {state: "run", stage: "準備中"};
  paintEntries();
  const r = await backend.run({...D.asked, entry_points: {start: D.start, end: D.end}}, (stage) => {
    if (seq !== entrySeq) return;
    entry.stage = stage;
    const el = $("#etStage");
    if (el) el.textContent = `計算中：${stage}`;
  });
  if (seq !== entrySeq) return;
  entry = r.ok ? {state: "done", data: r.data, sec: r.sec, at: 0, sum: entrySummary(r.data.points, D.strategies.map((s) => s.name))} : {state: "error", error: r.error};
  paintEntries();
}
const tagHtml = (k) => `${badge(k)} <strong>${esc(D.strategies[k].name)}</strong>`;
const pctS = (x) => pct(x, Math.abs(x) >= 1 ? 0 : 1); // 100% 以上不帶小數，手機才放得下
function paintEntries() {
  const box = $("#entries");
  if (!box || !D) return;
  const running = entry && entry.state === "run";
  let body = `<p class="hint">買進持有的成績要看從哪天開始。這裡把區間內每個月的第一個交易日都當成起點，各重跑一次到同一個結束日，看策略是真的比較好，還是剛好起點選得好。</p>
    <div class="row"><button type="button" class="btn" data-entry="run"${running ? " disabled" : ""}>${running ? "計算中…" : entry ? "再算一次" : "換不同進場點測試"}</button><span id="etStage" class="hint" role="status">${running ? `計算中：${esc(entry.stage)}` : entry && entry.state === "done" ? `算完了，花了${entry.sec < 0.1 ? "不到 0.1" : ` ${entry.sec}`} 秒` : ""}</span></div>`;
  if (entry && entry.state === "error") body += `<p class="warnbox">這次沒算出來：${esc(entry.error)}</p>`;
  if (entry && entry.state === "done") body += entriesHtml(entry.data, entry.sum);
  box.innerHTML = `<h3>換不同進場點測試</h3>${body}`;
  if (entry && entry.state === "done" && entry.sum.n >= entry.data.min_points) { drawEntries(); paintEntryAt(); }
}
function entriesHtml(d, sum) {
  const skip = [d.skipped ? `離結束日不到 ${d.min_days} 個交易日的 ${d.skipped} 個進場點沒有列入` : "", d.missing ? `${d.missing} 個月的資料不夠判斷，也沒有列入` : ""].filter(Boolean).join("；");
  const verdict = `<div class="best-summary" role="status"><p class="verdict">${entryVerdict(sum, d.points, d.min_points, tagHtml)}</p>${skip ? `<p class="hint">${skip}。</p>` : ""}</div>`;
  if (sum.n < d.min_points) return verdict;
  const first = d.points[0], full = D.metrics.full, moved = first.date === D.start && first.strategies.concat(first.buy_hold).some((m, k) => Math.abs(m.total_return - (full.strategies[k] || full.buy_hold).total_return) > 1e-5);
  const rows = sum.rows.map((r) => {
    const key = `e:${r.k}`, open = expandedRes.has(key);
    return `<tr class="res-row${r.isBh ? " bh" : ""}${open ? " open" : ""}" data-row="${key}">
        <th scope="row"><button type="button" class="res-tog" aria-expanded="${open}"><span class="chev" aria-hidden="true">${open ? "▾" : "▸"}</span>${r.isBh ? '<span class="bd grey">持</span>' : badge(r.k)}<span class="rnm">${esc(r.name)}</span></button></th>
        <td class="num"><span class="ret-hero ${cls(r.median)}">${pctS(r.median)}</span></td><td class="num ${cls(r.worst.v)}">${pctS(r.worst.v)}</td><td class="num ${cls(r.best.v)}">${pctS(r.best.v)}</td>
        <td class="num">${r.isBh ? "—" : `${r.beat}／${r.n}<small>${fmtWinRate(r.beat / r.n)}</small>`}</td>
      </tr>
      <tr class="res-detail" data-detail="${key}"${open ? "" : " hidden"}><td colspan="5"><div class="res-det-box"><dl class="res-det-grid">
        <div><dt>最差的進場日</dt><dd class="num">${r.worst.date}（<span class="${cls(r.worst.v)}">${pct(r.worst.v)}</span>）</dd></div>
        <div><dt>最好的進場日</dt><dd class="num">${r.best.date}（<span class="${cls(r.best.v)}">${pct(r.best.v)}</span>）</dd></div>
        <div><dt>最大回撤的中間值</dt><dd class="num">${pct(r.drawdown)}</dd></div>
        ${r.isBh ? "" : `<div><dt>對照買進持有</dt><dd class="num">贏 ${r.beat}、平手 ${r.tie}、輸 ${r.n - r.beat - r.tie}</dd></div>`}
        ${r.none ? `<div><dt>整段都沒交易</dt><dd class="num">${r.none} 次，都算 0%</dd></div>` : ""}
      </dl></div></td></tr>`;
  }).join("");
  const none = sum.rows.filter((r) => r.none).map((r) => `${r.name} ${r.none} 次`);
  return `${verdict}
    ${moved ? '<p class="warnbox">股價資料剛剛更新過，和上面的結果會差一點。重新回放一次就會一致。</p>' : ""}
    <p class="hint">總報酬的中間值由高到低排，點任一列看最差、最好各是哪天進場。</p>
    <table class="res compact et"><thead><tr><th scope="col">策略</th><th scope="col">中間值</th><th scope="col">最差</th><th scope="col">最好</th><th scope="col">贏買進持有</th></tr></thead><tbody>${rows}</tbody></table>
    ${none.length ? `<p class="hint">整段都沒交易的進場點算 0%：${esc(none.join("、"))}。</p>` : ""}
    <div class="et-chart"><canvas id="cEnt" role="img" aria-label="各進場月份的總報酬，每套策略一條線，虛線是買進持有"></canvas></div>
    <div class="et-read" id="etRead"></div>
    <div class="warnbox"><b>看的時候要注意</b><ul>
      <li>越晚進場，持有的時間越短，所以不同進場點的總報酬不能直接互比；同一個進場點裡，策略和買進持有互比才公平。</li>
      <li>各次測試的時間大半重疊，不是 ${sum.n} 次各自獨立的證據，贏的比例高不代表把握就那麼高。</li>
      <li>過去的結果不代表未來。</li></ul></div>
    <p class="hint">每個進場點都從空手、同樣本金開始，不沿用之前的持倉。進場日收盤後開始判斷，買進持有在下一個交易日開盤買進，策略等到有訊號才買，規則和上面的回放相同。</p>`;
}
const entryMonth = (t) => +t.slice(0, 4) * 12 + +t.slice(5, 7) - 1;
let entGeo = null;
function drawEntries() {
  const cv = $("#cEnt");
  if (!cv || !entry || !cv.clientWidth) return;
  const {g, w, h} = setup(cv), P = entry.data.points, m0 = entryMonth(P[0].date), m1 = entryMonth(P[P.length - 1].date);
  const lines = D.strategies.map((s, k) => ({k, c: COLORS[k], a: P.map((p) => p.strategies[k].total_return)})).concat([{k: -1, c: BH, a: P.map((p) => p.buy_hold.total_return)}]);
  let lo = 0, hi = 0;
  for (const r of lines) for (const v of r.a) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  if (hi - lo < 0.02) { hi += 0.01; lo -= 0.01; }
  g.font = `12px ${FONT}`; g.textBaseline = "middle";
  const tk = ticks(lo, hi, 5), lab = (v) => `${fmt(Math.round(v * 1000) / 10, 0)}%`, left = Math.ceil(Math.max(...tk.map((v) => g.measureText(lab(v)).width))) + 12, right = 28, top = 30, bot = h - 24;
  const xs = P.map((p) => left + 6 + (entryMonth(p.date) - m0) / Math.max(1, m1 - m0) * (w - left - right - 6)), Y = (v) => top + (hi - v) / (hi - lo) * (bot - top);
  entGeo = {xs};
  g.fillStyle = MUTE; g.textAlign = "left"; g.fillText("總報酬（橫軸是進場月份，虛線是買進持有）", 4, 12);
  for (const v of tk) {
    const y = Math.round(Y(v)) + 0.5;
    g.strokeStyle = v === 0 ? ZERO : RULE; g.lineWidth = 1; g.beginPath(); g.moveTo(left, y); g.lineTo(w - right, y); g.stroke();
    g.fillStyle = MUTE; g.textAlign = "right"; g.fillText(lab(v), left - 6, y);
  }
  let lx = -99;
  P.forEach((p, i) => { // 月份標籤：放得下才寫，不切掉
    const x = Math.min(Math.max(xs[i], left + 24), w - 26);
    if (x - lx < 64 || (i && !/-(01|07)$/.test(p.date.slice(0, 7)) && P.length > 12)) return;
    g.textAlign = "center"; g.fillText(p.date.slice(0, 7), x, h - 9); lx = x;
  });
  const sel = xs[entry.at];
  g.strokeStyle = INK; g.lineWidth = 1; g.beginPath(); g.moveTo(sel, top); g.lineTo(sel, bot); g.stroke();
  for (const r of lines.slice().reverse()) {
    g.strokeStyle = r.c; g.lineWidth = r.k < 0 ? 1.6 : 2; g.setLineDash(r.k < 0 ? [5, 4] : []); g.lineJoin = "round";
    g.beginPath(); r.a.forEach((v, i) => i ? g.lineTo(xs[i], Y(v)) : g.moveTo(xs[i], Y(v))); g.stroke();
    g.setLineDash([]); g.beginPath(); g.arc(sel, Y(r.a[entry.at]), 4, 0, 7); g.fillStyle = r.c; g.fill(); g.strokeStyle = PANEL; g.lineWidth = 1.5; g.stroke();
  }
  const ends = lines.map((r) => ({r, y: Y(r.a[r.a.length - 1])})).sort((a, b) => a.y - b.y);
  for (let i = 1; i < ends.length; i++) ends[i].y = Math.max(ends[i].y, ends[i - 1].y + 17);
  let cap = bot + 4;
  for (let i = ends.length - 1; i >= 0; i--) { ends[i].y = Math.min(ends[i].y, cap); cap = ends[i].y - 17; }
  for (const {r, y} of ends) {
    g.beginPath(); g.arc(w - 13, y, 8, 0, 7); g.fillStyle = r.k < 0 ? "#5d6878" : r.c; g.fill();
    g.fillStyle = r.k < 0 ? "#fff" : onColor(r.c); g.textAlign = "center"; g.font = `700 11px ${FONT}`; g.fillText(r.k < 0 ? "持" : String(r.k + 1), w - 13, y + 0.5);
  }
}
function paintEntryAt() {
  const box = $("#etRead"), P = entry.data.points, p = P[entry.at], b = p.buy_hold;
  const item = (m, k) => `<li>${k < 0 ? '<span class="bd grey">持</span>' : badge(k)}<span>${esc(k < 0 ? "買進持有" : D.strategies[k].name)}${m.trades ? "" : "<small>整段沒交易，算 0%</small>"}</span><b class="num ${cls(m.total_return)}">${pct(m.total_return)}</b><small>${k < 0 ? "" : m.total_return > b.total_return ? "贏" : m.total_return < b.total_return ? "輸" : "平手"}</small></li>`;
  if (!box.firstChild) box.innerHTML = '<div class="et-nav"><button type="button" class="btn" data-entry="prev" aria-label="前一個進場點">‹</button><strong class="num"></strong><button type="button" class="btn" data-entry="next" aria-label="後一個進場點">›</button></div><ul></ul><p class="hint">點圖或左右拖曳，可以看別的月份。</p>';
  $("strong", box).textContent = `${p.date} 進場（${entry.at + 1}／${P.length}）`;
  $("ul", box).innerHTML = p.strategies.map(item).join("") + item(b, -1);
  $('[data-entry="prev"]', box).disabled = entry.at === 0;
  $('[data-entry="next"]', box).disabled = entry.at === P.length - 1;
}
function pickEntry(i) {
  if (!entry || entry.state !== "done" || i < 0 || i >= entry.data.points.length || i === entry.at) return;
  entry.at = i;
  drawEntries(); paintEntryAt();
}
function entryAtPointer(ev) {
  if (ev.target.id !== "cEnt" || !entGeo) return;
  const x = ev.clientX - ev.target.getBoundingClientRect().left;
  pickEntry(entGeo.xs.reduce((best, v, i) => Math.abs(v - x) < Math.abs(entGeo.xs[best] - x) ? i : best, 0));
}
$("#result").addEventListener("click", entryAtPointer);
$("#result").addEventListener("pointermove", entryAtPointer); // 滑鼠經過、手機左右拖曳都看得到；上下滑仍是捲頁面
new ResizeObserver(() => { if (entry && entry.state === "done") drawEntries(); }).observe($("#result"));
let redraw = null, batchD = null;
function showBatch(d) {
  clearEntries();
  batchD = d; D = null; N = 0; part = "full";
  d.rows.forEach((r) => { if (r.regime) regimeSeen[String(r.symbol).toUpperCase()] = r.regime; });
  $("#setup").hidden = true; $("#player").hidden = true; $("#result").hidden = false; $("#toSetup").hidden = false;
  renderBatch();
  window.scrollTo(0, 0);
}
// 搶反彈是實驗策略：結果頁固定寫出說明的第一句
const trialBox = (d) => d.strategies.filter((s) => s.key === "bounce").map((s) => `<p class="warnbox">${esc(`${s.name.replace("（實驗）", "")}是${s.note.split("。").slice(0, 2).join("。").replace("實驗：", "實驗策略：")}。`)}</p>`).join("");
function renderBatch() {
  const d = batchD, names = d.strategies.map((s) => s.name), S = d.summary[part], n = d.rows.length;
  const sh = (k) => isShort(d.strategies[k]) ? '<span class="rtag short">放空</span>' : "", RG = {bull: "多頭", bear: "空頭", range: "盤整"};
  const rg = (r) => r.regime && RG[r.regime.state] ? `<small>目前${RG[r.regime.state]}排列（${r.regime.date}）</small>`.replace("盤整排列", "盤整") : "";
  const cell = (m, b) => `<span class="${cls(m.total_return)}">${pct(m.total_return)}</span><small>${m.total_return > b.total_return ? "贏買進持有" : "輸買進持有"}，${m.trades} 筆，回撤 ${pct(m.max_drawdown, 0)}</small>`;
  const few = d.rows.reduce((a, r) => a + r.metrics[part].strategies.filter((m) => m.few_trades).length, 0);
  const best = S.strategies.filter((s) => s.avg_return > S.buy_hold.avg_return).length;
  $("#result").innerHTML = `<h2>觀察清單 ${d.total} 檔一起測</h2>
    <p class="verdict">${best ? `${names.length} 套裡有 ${best} 套的平均報酬贏過買進持有。` : `${names.length === 1 ? "這套策略" : `${names.length} 套策略`}的平均報酬都輸給買進持有。`}</p>
    ${advBox(d)}
    ${d.errors.length ? `<p class="warnbox">${d.errors.length} 檔沒算出來：${d.errors.map((e) => esc(`${e.symbol} ${e.error}`)).join("；")}</p>` : ""}
    <div class="rhead">${partSeg()}<p class="hint">每檔各自用同樣本金計算，平均是 ${n} 檔的簡單平均，容易被漲最多的一檔拉高，請連中位數一起看。各檔上市時間不同，期間不一定一樣長。</p></div>
    <table class="res"><thead><tr><th scope="col">策略</th><th scope="col">平均總報酬</th><th scope="col">中位數</th><th scope="col">贏過買進持有</th><th scope="col">平均最大回撤</th><th scope="col">交易總數</th></tr></thead><tbody>
      <tr class="bh"><th scope="row"><span class="nmrow"><span class="bd grey">持</span>買進持有</span></th><td data-l="平均總報酬">${pct(S.buy_hold.avg_return)}</td><td data-l="中位數">${pct(S.buy_hold.median_return)}</td><td data-l="贏過買進持有">—</td><td data-l="平均最大回撤">${pct(S.buy_hold.avg_drawdown)}</td><td data-l="交易總數">—</td></tr>
      ${S.strategies.map((s, k) => `<tr><th scope="row"><span class="nmrow">${badge(k)}${esc(names[k])}${sh(k)}</span></th><td data-l="平均總報酬"><span class="${cls(s.avg_return)}">${pct(s.avg_return)}</span></td><td data-l="中位數"><span class="${cls(s.median_return)}">${pct(s.median_return)}</span></td><td data-l="贏過買進持有">${s.beat}／${s.n} 檔</td><td data-l="平均最大回撤">${pct(s.avg_drawdown)}</td><td data-l="交易總數">${s.trades} 筆</td></tr>`).join("")}
    </tbody></table>
    <h3>每一檔</h3>
    <table class="res"><thead><tr><th scope="col">股票</th>${names.map((x, k) => `<th scope="col">${k + 1} ${esc(x)}${sh(k)}</th>`).join("")}<th scope="col">買進持有</th></tr></thead><tbody>
      ${d.rows.map((r) => { const M = r.metrics[part]; return `<tr><th scope="row">${esc([r.name, r.symbol].filter(Boolean).join(" "))}<small>${M.buy_hold.start} 到 ${M.buy_hold.end}</small>${rg(r)}${r.notes.map((x) => `<small>${esc(x)}</small>`).join("")}<button type="button" class="btn sm" data-replay="${esc(r.symbol)}">看回放</button></th>
        ${M.strategies.map((m, k) => `<td data-l="${k + 1} ${esc(names[k])}">${cell(m, M.buy_hold)}</td>`).join("")}<td data-l="買進持有">${pct(M.buy_hold.total_return)}<small>回撤 ${pct(M.buy_hold.max_drawdown, 0)}</small></td></tr>`; }).join("")}
    </tbody></table>
    ${d.strategies.some(isShort) ? `<p class="hint">標「放空」的是放空：股價跌才賺。台股另加借券費 0.08%，外股未計借券費。只是回測，不會下單。</p>` : ""}
    ${trialBox(d)}<p class="warnbox">${few ? `樣本不足：${n * names.length} 組股票和策略裡，有 ${few} 組少於 ${meta.few_trades} 筆交易，單看一檔的輸贏可能只是運氣。` : ""}觀察清單是挑過的股票，平均報酬會比隨便挑高，不能當成以後的預期。</p>
    ${DEFS(meta.capital, "元（美股為美元）")}`;
  redraw = renderBatch;
}
$("#result").addEventListener("click", (ev) => {
  const b = ev.target.closest("button");
  if (b) {
    if (b.dataset.entry) { if (b.dataset.entry === "run") runEntries(); else pickEntry(entry.at + (b.dataset.entry === "next" ? 1 : -1)); return; }
    if (b.dataset.part) { part = b.dataset.part; redraw(); $(`#part [data-part="${part}"]`).focus({preventScroll: true}); return; }
    if (b.dataset.replay) { part = "full"; const s = b.dataset.replay; showSetup(); run(false, s); return; }
    if (b.dataset.trades != null && D) {
      const k = +b.dataset.trades;
      if (cur < N - 1) seek(N - 1);
      if (D.strategies.length > 1) pickStrategy(k);
      else if (!shown[k]) { shown[k] = true; $(`#cards [data-k="${k}"]`).setAttribute("aria-pressed", "true"); drawMain(); drawEquity(); paintLiveStats(); }
      const box = $(".logbox");
      if (box) box.scrollIntoView({behavior: "smooth", block: "center"});
      const first = $(`#log li[data-k="${k}"]`);
      if (first) scrollLogTo(first);
      return;
    }
  }
  const row = ev.target.closest("tr.res-row[data-row]");
  if (!row) return;
  const key = row.dataset.row, det = $(`tr.res-detail[data-detail="${key}"]`, $("#result"));
  if (!det) return;
  const open = det.hidden;
  det.hidden = !open;
  row.classList.toggle("open", open);
  if (open) expandedRes.add(key); else expandedRes.delete(key);
  const tog = $(".res-tog", row);
  if (tog) { tog.setAttribute("aria-expanded", String(open)); $(".chev", tog).textContent = open ? "▾" : "▸"; }
});

// ================================================================ 啟動
new ResizeObserver(() => { if (D && !$("#player").hidden) { layoutQuote(); drawMain(); drawEquity(); positionTip(); sayMore(); } }).observe($("#player"));
(async () => {
  const r = await backend.meta();
  if (!r.ok) { msg("讀不到設定：" + r.error, true); $("#run").disabled = $("#batch").disabled = true; return; }
  meta = r.data;
  load();
  const today = new Date(), iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  $("#d1").min = $("#d2").min = meta.min_date; $("#d1").max = $("#d2").max = $("#d2").value = iso(today);
  $("#d1").value = iso(new Date(today.getFullYear() - 2, today.getMonth(), today.getDate()));
  if (meta.fixed_stocks) $("#sym").placeholder = "搜尋代號或名稱，例 2330、285A.T";
  if (meta.custom_note) { $("#customNote").textContent = meta.custom_note; $("#customNote").hidden = false; }
  if (meta.about) { $("#about").innerHTML = meta.about.map((x) => `<p>${esc(x)}</p>`).join(""); $("#about").hidden = false; }
  press($("#marks"), $(`#marks [data-v="${markMode}"]`));
  renderChips();
  $("#batch").textContent = `觀察清單 ${meta.watchlist.length} 檔一起測`;
  $("#batch").disabled = !meta.watchlist.length;
  const t = meta.costs.tw, u = meta.costs.us, p = (x) => `${Math.round(x * 1e6) / 1e4}%`;
  const caps = meta.capital_by_market || {};
  const capText = `本金預設台／美股 ${fmt(meta.capital, 0)}（TWD／USD）`
    + (caps.jp ? `、日股 ${fmt(caps.jp, 0)} JPY` : "")
    + (caps.kr ? `、韓股 ${fmt(caps.kr, 0)} KRW` : "") + "。";
  $("#costNote").textContent = `台股買賣各收手續費 ${p(t.fee_rate * t.fee_discount)}、最低 ${t.min_fee} 元，賣出另收證交稅 ${p(t.sell_tax_rate)}，ETF ${p(t.etf_sell_tax_rate)}。外股（美股 USD／日股 JPY／韓股 KRW）統一以手續費 ${p(u.fee_rate * u.fee_discount)}、稅費 ${p(u.sell_tax_rate)} 估算（未計實際券商費、換匯與當地稅費）。${capText}買進持有也照扣。`;
  renderPicks();
  renderAdv();
  if (window.innerWidth < 700) setZoom(60);
})();
})();
