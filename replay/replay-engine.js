/* 策略回放的瀏覽器端計算引擎（雲端版）。Python 的 replay.py／backtest.py／indicators.py 是標準答案，這裡照同樣的
   運算順序移植，tests/test_replay_cloud.py 會拿同一份股價逐筆、逐日比對；改 Python 規則時這裡要一起改。
   費率、停損、指標參數、內建策略、條件範圍全部由 meta.json 帶進來（cloud_replay.py 從 config 匯出），這裡不寫死。
   純計算：不碰網路、不碰畫面，Web Worker 和 node 都能載入。 */
(function (root) {
"use strict";
class ReplayError extends Error {}
const STOP_TYPES = ["stop_loss", "trailing"];
const fail = (t) => { throw new ReplayError(t); };
const dayNo = (t) => Date.UTC(+t.slice(0, 4), +t.slice(5, 7) - 1, +t.slice(8, 10)) / 864e5;
const isoDay = (n) => new Date(n * 864e5).toISOString().slice(0, 10);

// ---------------------------------------------------------------- 和 Python 相同的取整、加總
function fixed(x, nd) { // Python 的 round／format：剛好一半時取偶數；toFixed 則一律往遠離零取
  const s = x.toFixed(nd), t = x * 2 ** (nd + 1);
  if (Number.isInteger(t) && t % 2 !== 0 && "13579".includes(s[s.length - 1])) return s.slice(0, -1) + (s[s.length - 1] - 1);
  return s;
}
const round = (x, nd) => Number(fixed(x, nd));
const num = (x) => { // Python 的 f"{x:g}"（這裡的數字都在 0.0001 到 100000 之間）
  if (x === 0) return "0";
  return String(round(x, Math.max(0, 5 - Math.floor(Math.log10(Math.abs(x))))));
};
function pairSum(a, s, n) { // numpy 的成對加總
  if (n < 8) { let r = 0; for (let i = 0; i < n; i++) r += a[s + i]; return r; }
  if (n <= 128) {
    const r = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => a[s + k]);
    let i = 8;
    for (; i < n - (n % 8); i += 8) for (let k = 0; k < 8; k++) r[k] += a[s + i + k];
    let res = ((r[0] + r[1]) + (r[2] + r[3])) + ((r[4] + r[5]) + (r[6] + r[7]));
    for (; i < n; i++) res += a[s + i];
    return res;
  }
  let h = Math.floor(n / 2);
  h -= h % 8;
  return pairSum(a, s, h) + pairSum(a, s + h, n - h);
}
const mean = (a) => pairSum(a, 0, a.length) / a.length;
function median(a) { const b = a.slice().sort((x, y) => x - y), m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; }
function fsum(a) { // Python 3.12 起 sum() 對浮點數用補償加總
  let s = 0, c = 0;
  for (const x of a) { const t = s + x; c += Math.abs(s) >= Math.abs(x) ? (s - t) + x : (x - t) + s; s = t; }
  return s + c;
}

// ---------------------------------------------------------------- 指標（和 pandas 同一套算法）
const nans = (n) => new Float64Array(n).fill(NaN);
function sma(a, n) { // pandas rolling.mean：進出分開做 Kahan 補償；整個視窗同一個值就直接回傳那個值
  const N = a.length, o = nans(N);
  let cnt = 0, s = 0, ca = 0, cr = 0, same = 0, prev = NaN;
  for (let i = 0; i < N; i++) {
    if (i >= n && a[i - n] === a[i - n]) { cnt--; const y = -a[i - n] - cr, t = s + y; cr = t - s - y; s = t; }
    const v = a[i];
    if (v === v) { cnt++; const y = v - ca, t = s + y; ca = t - s - y; s = t; same = v === prev ? same + 1 : 1; prev = v; }
    if (cnt >= n) o[i] = same >= cnt ? prev : Math.max(0, s / cnt); // 只用在股價和成交量，不會有負數
  }
  return o;
}
function ewm(a, span) {
  const al = 1 / (1 + (span - 1) / 2), f = 1 - al, o = new Float64Array(a.length);
  let w = o[0] = a[0];
  for (let i = 1; i < a.length; i++) { if (w !== a[i]) w = (f * w + al * a[i]) / (f + al); o[i] = w; }
  return o;
}
function macd(c, fast, slow, signal) {
  const a = ewm(c, fast), b = ewm(c, slow), dif = a.map((x, i) => x - b[i]), dea = ewm(dif, signal);
  dif.fill(NaN, 0, slow - 1);
  dea.fill(NaN, 0, slow - 1);
  return {dif, dea};
}
function wilder(x, n) {
  const o = nans(x.length);
  if (x.length <= n) return o;
  o[n] = pairSum(x, 1, n) / n;
  for (let i = n + 1; i < x.length; i++) o[i] = (o[i - 1] * (n - 1) + x[i]) / n;
  return o;
}
function rsi(c, n) {
  const N = c.length, g = new Float64Array(N), l = new Float64Array(N);
  for (let i = 1; i < N; i++) { const d = c[i] - c[i - 1]; if (d > 0) g[i] = d; if (d < 0) l[i] = -d; }
  const ag = wilder(g, n), al = wilder(l, n);
  return ag.map((a, i) => a !== a ? NaN : al[i] === 0 ? (a > 0 ? 100 : 50) : 100 - 100 / (1 + a / al[i]));
}
function kd(hi, lo, c, n, smooth) {
  const N = c.length, k = nans(N), d = nans(N), w = 1 / smooth;
  let pk = 50, pd = 50;
  for (let i = n - 1; i < N; i++) {
    let hh = -Infinity, ll = Infinity;
    for (let j = i - n + 1; j <= i; j++) { if (hi[j] > hh) hh = hi[j]; if (lo[j] < ll) ll = lo[j]; }
    const rng = hh - ll, v = rng === 0 ? 50 : (c[i] - ll) / rng * 100;
    pk = (1 - w) * pk + w * v;
    pd = (1 - w) * pd + w * pk;
    k[i] = pk;
    d[i] = pd;
  }
  return {k, d};
}
function volumeRatio(v, n) { const m = sma(v, n); return v.map((x, i) => i ? x / m[i - 1] : NaN); }

// ---------------------------------------------------------------- 條件（白名單；文字和 replay.Lab.cond 相同）
const test = (n, f) => { const o = new Uint8Array(n); for (let i = 0; i < n; i++) o[i] = f(i) ? 1 : 0; return o; };
class Lab {
  constructor(d, E) { this.d = d; this.E = E; this.n = d.t.length; this.series = {}; }
  ma(n) { const k = "ma" + n; return this.series[k] || (this.series[k] = sma(this.d.c, n)); }
  get(k) {
    const S = this.series, d = this.d, E = this.E;
    if (!S[k]) {
      if (k === "dif" || k === "dea") Object.assign(S, macd(d.c, E.macd.fast, E.macd.slow, E.macd.signal));
      else if (k === "k" || k === "d") Object.assign(S, kd(d.h, d.l, d.c, E.kd.period, E.kd.smooth));
      else if (k === "rsi") S.rsi = rsi(d.c, E.rsi.period);
      else if (k === "volr") S.volr = volumeRatio(d.v, 20);
    }
    return S[k];
  }
  // 價格比大小要留一點相對誤差：Yahoo 還原價的尾數每次下載都不同
  gt(a, b) { const r = this.E.price_rtol; return (i) => a[i] - b[i] > Math.abs(b[i]) * r; }
  lt(a, b) { const r = this.E.price_rtol; return (i) => b[i] - a[i] > Math.abs(b[i]) * r; }
  up(a, b) { return (i) => i > 0 && a[i] > b[i] && a[i - 1] <= b[i - 1]; }
  down(a, b) { return (i) => i > 0 && a[i] < b[i] && a[i - 1] >= b[i - 1]; }
  cond(c) { const r = this.rule(c); return {flags: test(this.n, r[0]), uses: r[1], label: r[2]}; }
  rule(c) { // [某天是否成立, 用到的數列, 白話說明]
    const C = this.d.c;
    switch (c.type) {
      case "above_ma": return [this.gt(C, this.ma(c.n)), ["ma" + c.n], `收盤站上 ${c.n} 日線`];
      case "below_ma": return [this.lt(C, this.ma(c.n)), ["ma" + c.n], `收盤跌破 ${c.n} 日線`];
      case "ma_stack": {
        const ks = [c.a, c.b, c.c], [a, b, d] = ks.map((n) => this.ma(n)), keys = ks.map((n) => "ma" + n);
        if (c.mode === "close_above") {
          const f = [a, b, d].map((m) => this.gt(C, m));
          return [(i) => f[0](i) && f[1](i) && f[2](i), keys, `收盤同時站上 ${ks.join("／")} 日線`];
        }
        const x = this.gt(a, b), y = this.gt(b, d);
        return [(i) => x(i) && y(i), keys, `均線多頭排列（${c.a} 日線＞${c.b} 日線＞${c.c} 日線）`];
      }
      case "ma_golden":
        return [this.up(this.ma(c.fast), this.ma(c.slow)), ["ma" + c.fast, "ma" + c.slow], `${c.fast} 日線往上穿越 ${c.slow} 日線（金叉）`];
      case "ma_dead":
        return [this.down(this.ma(c.fast), this.ma(c.slow)), ["ma" + c.fast, "ma" + c.slow], `${c.fast} 日線往下跌破 ${c.slow} 日線（死叉）`];
      case "macd_golden": {
        const dif = this.get("dif"), hit = this.up(dif, this.get("dea")), above = c.zero === "above";
        return [above ? (i) => hit(i) && dif[i] > 0 : hit, ["dif", "dea"], "MACD 金叉" + (above ? "（DIF 在零軸上）" : "")];
      }
      case "macd_dead": return [this.down(this.get("dif"), this.get("dea")), ["dif", "dea"], "MACD 死叉"];
      case "kd_low_golden": {
        const k = this.get("k"), hit = this.up(k, this.get("d"));
        return [(i) => hit(i) && k[i] < c.zone, ["k", "d"], `KD 低檔金叉（K 低於 ${num(c.zone)}）`];
      }
      case "kd_high_dead": {
        const k = this.get("k"), hit = this.down(k, this.get("d"));
        return [(i) => hit(i) && k[i] > c.zone, ["k", "d"], `KD 高檔死叉（K 高於 ${num(c.zone)}）`];
      }
      case "rsi": {
        const r = this.get("rsi"), v = c.value;
        if (c.mode === "cross_up") return [(i) => i > 0 && r[i] > v && r[i - 1] <= v, ["rsi"], `RSI 往上穿越 ${num(v)}`];
        if (c.mode === "above") return [(i) => r[i] >= v, ["rsi"], `RSI 高於或等於 ${num(v)}`];
        return [(i) => r[i] <= v, ["rsi"], `RSI 低於或等於 ${num(v)}`];
      }
      case "volume": {
        const r = this.get("volr");
        return [(i) => r[i] >= c.mult, ["volr"], `成交量達前 20 日均量 ${num(c.mult)} 倍`];
      }
    }
    return fail(`不認得的條件：${c.type}`);
  }
}

// ---------------------------------------------------------------- 輸入驗證（規則與訊息和 replay.parse_request 相同）
const isObj = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
function params(kind, raw, table) {
  const T = isObj(raw) && typeof raw.type === "string" ? table.find((x) => x.type === raw.type) : null;
  if (!T) fail(`不認得的${kind}條件`);
  if (Object.keys(raw).some((k) => k !== "type" && !T.params.some((p) => p.key === k))) fail(`${kind}條件「${T.label}」有不認得的欄位`);
  const out = {type: T.type};
  for (const p of T.params) {
    const v = own(raw, p.key) ? raw[p.key] : p.default;
    if (p.choices.length) {
      if (typeof v !== "string" || !p.choices.some(([k]) => k === v)) fail(`「${T.label}」的「${p.label}」選項不正確`);
    } else {
      if (typeof v !== "number" || v !== v) fail(`「${T.label}」的「${p.label}」要填數字`);
      if (!(p.min <= v && v <= p.max)) fail(`「${T.label}」的「${p.label}」要在 ${num(p.min)} 到 ${num(p.max)} 之間`);
      if (p.step === 1 && !Number.isInteger(v)) fail(`「${T.label}」的「${p.label}」要填整數`);
    }
    out[p.key] = v;
  }
  if (out.type === "ma_golden" && !(out.fast < out.slow)) fail("均線金叉的短均線天數要小於長均線");
  if (out.type === "ma_stack" && !(out.a < out.b && out.b < out.c)) fail("均線多頭的天數要由短到長（短＜中＜長）");
  return out;
}
function condList(kind, raw, table) {
  if (!Array.isArray(raw) || !raw.length) fail(`每套自訂策略至少要選一個${kind}條件`);
  if (raw.length > table.length) fail(`${kind}條件太多`);
  const out = raw.map((c) => params(kind, c, table));
  if (new Set(out.map((c) => c.type)).size !== out.length) fail(`同一種${kind}條件只能選一次`);
  return out;
}
const SPACES = /[\t-\r\x1c-\x20\x85\xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+/; // Python str.split() 認得的空白
function cleanName(raw, max) {
  if (typeof raw !== "string") fail("自訂策略要有名稱");
  const n = raw.split(SPACES).filter(Boolean).join(" ");
  if (!n || [...n].length > max || /[\p{C}\p{Z}]/u.test(n.replace(/ /g, ""))) fail(`策略名稱要 1 到 ${max} 個字，不能有控制字元`);
  return n;
}
function date(v, label) {
  if (typeof v !== "string" || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(v)) fail(`${label}格式要是 YYYY-MM-DD`);
  const n = dayNo(v);
  if (n !== n || isoDay(n) !== v) fail(`${label}不是有效的日期`);
  return v;
}
const only = (meta) => `雲端版只有這 ${meta.stocks.length} 檔股票，其他請用本機版`;
function findStock(meta, text) { // 代號（可帶 .TW／.TWO／.T／.KS 或省略後綴）或完整名稱
  const s = text.trim().toUpperCase();
  return meta.stocks.find((x) => x.symbol === s || x.ticker === s || x.name.toUpperCase() === s)
    || meta.stocks.find((x) => x.symbol.split(".")[0] === s);
}
const capitalFor = (meta, mk) => (meta.capital_by_market && meta.capital_by_market[mk] != null) ? meta.capital_by_market[mk] : meta.capital;
const marketMeta = (meta, mk) => (meta.markets && meta.markets[mk]) || (mk === "tw" ? {currency: "TWD", tz: "Asia/Taipei"} : {currency: "USD", tz: "America/New_York"});
function parsePeriod(p, meta, today) {
  if (!isObj(p) || typeof p.kind !== "string") fail("請選擇區間");
  if (own(meta.engine.periods, p.kind)) return {kind: p.kind};
  if (p.kind === "2020") return {kind: p.kind, start: "2020-01-01", end: null};
  if (p.kind !== "custom") fail("不認得的區間選項");
  const s = date(p.start, "開始日期"), e = date(p.end, "結束日期");
  if (s < meta.min_date) fail(`開始日期最早只能到 ${meta.min_date}`);
  if (e > today) fail("結束日期不能是未來");
  if (s >= e) fail("開始日期要早於結束日期");
  return {kind: p.kind, start: s, end: e};
}
function parseRequest(raw, meta, today) {
  if (!isObj(raw) || (own(raw, "batch") && typeof raw.batch !== "boolean")) fail("輸入格式不正確");
  const batch = own(raw, "batch") ? raw.batch : false;
  let symbol = null;
  if (!batch) {
    if (typeof raw.symbol !== "string" || !raw.symbol.trim()) fail("請輸入股票代號");
    const st = findStock(meta, raw.symbol);
    if (!st) fail(only(meta));
    symbol = st.symbol;
  }
  const period = parsePeriod(raw.period, meta, today), items = raw.strategies, max = meta.max_strategies, seen = new Set();
  if (!Array.isArray(items) || items.length < 1 || items.length > max) fail(`策略要選 1 到 ${max} 套`);
  const strategies = items.map((it) => {
    if (!isObj(it)) fail("策略格式不正確");
    let o, id;
    if (own(it, "preset")) {
      if (typeof it.preset !== "string" || !meta.engine.presets.some((x) => x.key === it.preset)) fail("不認得的內建策略");
      o = {preset: it.preset};
      id = "p:" + it.preset;
    } else {
      if (it.logic !== "all" && it.logic !== "any") fail("進場條件要選「全部成立」或「任一成立」");
      o = {name: cleanName(it.name, meta.max_name), logic: it.logic, entry: condList("進場", it.entry, meta.entry), exit: condList("出場", it.exit, meta.exit)};
      id = "c:" + o.name;
    }
    if (seen.has(id)) fail("同一套策略不能重複選，自訂策略名稱也不能相同");
    seen.add(id);
    return o;
  });
  return {batch, symbol, period, strategies};
}
function customSpec(it, k, E) {
  const stop = (t) => { const c = it.exit.find((x) => x.type === t); return c ? c.pct / 100 : 0; };
  const sp = {key: "custom" + k, name: it.name, logic: it.logic, note: "", entry: it.entry, exit: it.exit.filter((c) => !STOP_TYPES.includes(c.type)),
    stop_loss: stop("stop_loss"), trailing: stop("trailing"), stop_fill: "intraday"};
  const z = new Float64Array(2).fill(1), lab = new Lab({t: ["", ""], o: z, h: z, l: z, c: z, v: z}, E), say = (c) => lab.rule(c)[2];
  const ex = sp.exit.map(say), how = "盤中碰到就當天賣";
  if (sp.stop_loss) ex.push(`停損 ${num(round(sp.stop_loss * 100, 4))}%（${how}）`);
  if (sp.trailing) ex.push(`從持有期間最高價回落 ${num(round(sp.trailing * 100, 4))}%（${how}）`);
  sp.rule = {entry: sp.entry.map(say).join(sp.logic === "all" ? "，且" : "，或"), exit: ex.join("，或")};
  return sp;
}
const buildSpecs = (req, E) => req.strategies.map((it, k) => it.preset ? E.presets.find((x) => x.key === it.preset) : customSpec(it, k, E));

// ---------------------------------------------------------------- 訊號與回測（backtest.run_backtest 的移植）
function signals(d, spec, lab) {
  const en = spec.entry.map((c) => lab.cond(c)), ex = spec.exit.map((c) => lab.cond(c)), all = spec.logic === "all";
  const used = [...new Set(en.concat(ex).flatMap((c) => c.uses))].map((k) => lab.series[k]);
  return {spec, entryConds: en, exitConds: ex,
    entry: test(lab.n, (i) => all ? en.every((c) => c.flags[i]) : en.some((c) => c.flags[i])),
    exit: test(lab.n, (i) => ex.some((c) => c.flags[i])),
    ready: test(lab.n, (i) => used.every((a) => a[i] === a[i]))}; // 用到的指標都有值（暖身完成）
}
const feeOf = (K, v) => v <= 0 ? 0 : Math.max(K.min_fee, v * K.fee_rate * K.fee_discount);
const sellCost = (K, v) => feeOf(K, v) + v * K.sell_tax_rate;

// 跑資料序號 a 到 b-1 這一段。en／ex／reason 收資料序號；成交與資金用區間內序號
function backtest(d, a, b, en, ex, K, capital, stopLoss, trailing, stopFill, reason) {
  const {o, h, l, c} = d, n = b - a, equity = new Float64Array(n), trades = [], late = stopFill === "next_open";
  let cash = capital, shares = 0, cur = null, peak = 0, pending = "", why = "", held = 0;
  const sell = (i, px, r) => {
    const v = px * shares, cost = sellCost(K, v);
    cash += v - cost;
    Object.assign(cur, {out: i, outPx: px, outCost: cost, reason: r});
    trades.push(cur);
    shares = 0;
    cur = null;
  };
  for (let i = 0; i < n; i++) {
    const j = a + i;
    // 1) 執行前一天收盤產生的委託（開盤價）
    if (pending === "buy" && shares === 0) {
      const px = o[j];
      let q = Math.floor(cash / (px * (1 + K.fee_rate * K.fee_discount)));
      while (q > 0 && q * px + feeOf(K, q * px) > cash) q--;
      if (q > 0) {
        const cost = feeOf(K, q * px);
        cash -= q * px + cost;
        shares = q;
        cur = {in: i, inPx: px, shares: q, inCost: cost, open: false};
        peak = px;
      }
    } else if (pending === "sell" && shares > 0) sell(i, o[j], why || "策略出場");
    pending = why = "";
    // 2) 盤中停損、移動停損
    let stopPending = "";
    if (shares > 0) {
      let px = null, name = "";
      if (stopLoss > 0) { px = cur.inPx * (1 - stopLoss); name = "停損"; }
      if (trailing > 0) { const t = peak * (1 - trailing); if (px === null || t > px) { px = t; name = "移動停損"; } }
      if (px !== null && l[j] <= px) { if (late) stopPending = name; else sell(i, Math.min(o[j], px), name); } else peak = Math.max(peak, h[j]);
    }
    // 3) 收盤判斷訊號，隔天開盤執行
    if (shares > 0 && stopPending) { pending = "sell"; why = stopPending; }
    else if (shares > 0 && ex(j)) { pending = "sell"; why = reason(j); }
    else if (shares === 0 && en(j)) pending = "buy";
    if (shares > 0) held++;
    equity[i] = cash + shares * c[j];
  }
  if (shares > 0) { // 期末以收盤價估算賣出並扣成本
    const v = c[b - 1] * shares, cost = sellCost(K, v);
    Object.assign(cur, {out: n - 1, outPx: c[b - 1], outCost: cost, reason: "期末未平倉（以收盤價計）", open: true});
    trades.push(cur);
    equity[n - 1] = cash + v - cost;
  }
  for (const t of trades) {
    t.pnl = (t.outPx - t.inPx) * t.shares - t.inCost - t.outCost;
    t.ret = t.pnl / (t.inPx * t.shares + t.inCost);
  }
  return {trades, equity, a, b, exposure: held / n};
}
const simulate = (d, a, b, s, K, cap) => backtest(d, a, b, (j) => s.entry[j], (j) => s.exit[j], K, cap, s.spec.stop_loss, s.spec.trailing, s.spec.stop_fill,
  (j) => s.exitConds.filter((c) => c.flags[j]).map((c) => c.label).join("；") || "策略出場");
const buyHold = (d, a, b, K, cap) => backtest(d, a, b, (j) => j === a, () => false, K, cap, 0, 0, "intraday", () => "");

function underwater(eq, t, a) { // 最長套牢，規則同 replay.longest_underwater
  let best = {days: 0, from: null, to: null, recovered: true}, peak = -Infinity, pk = -1, under = false;
  for (let i = 0; i < eq.length; i++) {
    const back = pk < 0 || eq[i] >= peak * (1 - 1e-12);
    if (under || !back) {
      const days = dayNo(t[a + i]) - dayNo(t[a + pk]);
      if (days > best.days) best = {days, from: t[a + pk], to: t[a + i], recovered: back};
    }
    if (back) { peak = eq[i]; pk = i; under = false; } else under = true;
  }
  return best;
}
const f6 = (x) => Number.isFinite(x) ? round(x, 6) : null;
function metricsOf(r, d, cap, meta) {
  const E = meta.engine, eq = r.equity, T = r.trades, start = d.t[r.a], end = d.t[r.b - 1], days = dayNo(end) - dayNo(start), fin = eq[eq.length - 1];
  const wins = T.filter((t) => t.pnl > 0).map((t) => t.ret), losses = T.filter((t) => t.pnl <= 0).map((t) => t.ret), avgLoss = losses.length ? Math.abs(mean(losses)) : 0;
  let peak = -Infinity, dd = Infinity, payoff = null, why = "";
  for (const v of eq) { if (v > peak) peak = v; dd = Math.min(dd, v / peak - 1); }
  if (!T.length) why = "no_trades";
  else if (avgLoss < 1e-9) why = "no_loss";
  else if (!wins.length) { payoff = 0; why = "no_win"; }
  else payoff = round(mean(wins) / avgLoss, 4);
  return {start, end, total_return: f6(fin / cap - 1), cagr: days >= E.min_cagr_days && fin > 0 ? f6((fin / cap) ** (365.25 / days) - 1) : null, max_drawdown: f6(dd),
    trades: T.length, open_trades: T.filter((t) => t.open).length, win_rate: T.length ? f6(wins.length / T.length) : null, payoff, payoff_note: why,
    underwater: underwater(eq, d.t, r.a), total_costs: round(fsum(T.map((t) => t.inCost + t.outCost)), 2), exposure: f6(r.exposure), few_trades: T.length < meta.few_trades};
}
function tradeRows(r, d, K, stopFill) {
  return r.trades.map((t) => {
    const stop = t.reason === "停損" || t.reason === "移動停損", intraday = stop && stopFill === "intraday", v = t.outPx * t.shares;
    return {in: t.in, sig_in: t.in - 1, in_px: t.inPx, shares: t.shares, in_fee: round(t.inCost, 4),
      out: t.out, sig_out: t.open || intraday ? t.out : t.out - 1, out_px: t.outPx, out_fee: round(feeOf(K, v), 4), tax: round(v * K.sell_tax_rate, 4),
      reason: t.reason, stop, intraday, open: t.open, gap: intraday && t.out > t.in && t.outPx === d.o[r.a + t.out], pnl: round(t.pnl, 2), ret: round(t.ret, 6)};
  });
}
function dailyState(d, a, n, s, trades) { // 規則同 replay.daily_state
  const sp = s.spec, held = new Uint8Array(n), hit = new Uint8Array(n), stop = new Array(n).fill(null);
  for (const t of trades) {
    const last = t.open || t.intraday ? t.out : t.out - 1;
    let peak = t.in_px;
    for (let i = t.in; i <= last; i++) {
      let px = sp.stop_loss > 0 ? t.in_px * (1 - sp.stop_loss) : null;
      if (sp.trailing > 0) { const tr = peak * (1 - sp.trailing); if (px === null || tr > px) px = tr; }
      stop[i] = px === null ? null : round(px, 4);
      if (px !== null && d.l[a + i] <= px) hit[i] = 1; else peak = Math.max(peak, d.h[a + i]);
      held[i] = t.open || i < t.out ? 1 : 0;
    }
  }
  let pos = "", pend = "";
  for (let i = 0; i < n; i++) {
    pos += held[i];
    pend += held[i] ? (s.exit[a + i] || hit[i] ? "s" : ".") : (s.entry[a + i] ? "b" : ".");
  }
  return {pos, pend, stop};
}

// ---------------------------------------------------------------- 單檔、整份清單
function runSymbol(full, st, specs, period, meta) {
  const E = meta.engine;
  let N = full.t.length;
  if (period.end) while (N > 0 && full.t[N - 1] > period.end) N--; // 迄日之後的資料在這裡就丟掉，後面完全看不到
  if (!N) fail(`${st.ticker} 在這段期間沒有資料（資料從 ${full.t[0]} 開始）`);
  const d = {t: full.t.slice(0, N)};
  for (const k of "ohlcv") d[k] = full[k].subarray(0, N);
  const want = own(E.periods, period.kind) ? isoDay(dayNo(d.t[N - 1]) - round(365.25 * E.periods[period.kind], 0)) : period.start;
  const lab = new Lab(d, E), sigs = specs.map((s) => signals(d, s, lab));
  let r0 = 0;
  while (r0 < N && d.t[r0] < want) r0++;
  let a = r0;
  while (a < N && !sigs.every((s) => s.ready[a])) a++;
  const n = N - a;
  if (n < E.min_bars) {
    fail(`${st.ticker} 在這段期間可用的資料不到 ${E.min_bars} 個交易日（資料從 ${d.t[0]} 開始，還要先扣掉均線暖身）。請拉長區間，或換成天數較短的均線`);
  }
  const notes = [], resultNotes = [], cap = capitalFor(meta, st.market), K = st.costs, mid = Math.floor(n / 2);
  if (dayNo(d.t[0]) > dayNo(want) + 10) notes.push(`這檔的資料從 ${d.t[0]} 才有`);
  if (a !== r0) notes.push(`均線暖身資料不足，實際從 ${d.t[a]} 開始，所有策略和買進持有都從這天起算`);
  const parts = {full: [a, N], h1: [a, a + mid], h2: [a + mid, N]}, results = {}, bh = {}, metrics = {};
  for (const k of Object.keys(parts)) {
    const [x, y] = parts[k];
    results[k] = sigs.map((s) => simulate(d, x, y, s, K, cap));
    bh[k] = buyHold(d, x, y, K, cap);
    metrics[k] = {strategies: results[k].map((r) => metricsOf(r, d, cap, meta)), buy_hold: metricsOf(bh[k], d, cap, meta)};
  }
  const gaps = [], gw = E.gap_warn[st.market] != null ? E.gap_warn[st.market] : E.gap_warn.us;
  for (let i = a + 1; i < N; i++) {
    const g = d.o[i] / d.c[i - 1] - 1;
    if (Math.abs(g) > gw) gaps.push(`${d.t[i]}（${g > 0 ? "+" : ""}${fixed(g * 100, 0)}%）`);
  }
  if (gaps.length) {
    resultNotes.push("有幾天開盤跳空很大，可能是股價還原有問題，也可能是真的跳空，績效請保守看待：" + gaps.slice(0, 5).join("、") + (gaps.length > 5 ? "…" : ""));
  }
  return {d, lab, sigs, a, n, mid, results, bh, metrics, notes, resultNotes};
}
const list = (a, s, e, nd) => { const o = new Array(e - s); for (let i = s; i < e; i++) o[i - s] = Number.isFinite(a[i]) ? round(a[i], nd) : null; return o; };
const flags = (f, a, n) => { let s = ""; for (let i = a; i < a + n; i++) s += f[i] ? "1" : "0"; return s; };
function buildPayload(full, st, specs, period, meta) { // 格式見 docs/replay.md
  const r = runSymbol(full, st, specs, period, meta), {d, a, n, lab} = r, N = a + n, E = meta.engine, cap = capitalFor(meta, st.market), K = st.costs;
  const mkMeta = marketMeta(meta, st.market);
  const ctx = Math.min(E.context_bars, a), s0 = a - ctx;
  E.chart_ma.forEach((m) => lab.ma(m));
  const eq = (x) => Array.from(x.equity, (v) => round(v / cap - 1, 6)), cond = (c) => ({label: c.label, uses: c.uses, flags: flags(c.flags, a, n)});
  const strategies = r.sigs.map((s, k) => {
    const sp = s.spec, res = r.results.full[k], trades = tradeRows(res, d, K, sp.stop_fill);
    return {key: sp.key, name: sp.name, logic: sp.logic, note: sp.note, rule: sp.rule, stop_fill: sp.stop_fill, stop_loss: sp.stop_loss, trailing: sp.trailing,
      entry: s.entryConds.map(cond), exit: s.exitConds.map(cond), trades, equity: eq(res), ...dailyState(d, a, n, s, trades)};
  });
  const series = {};
  for (const k of Object.keys(lab.series)) series[k] = list(lab.series[k], s0, N, 4);
  return {format: 1, kind: "single", symbol: st.symbol, ticker: st.ticker, name: st.name, market: st.market, currency: mkMeta.currency,
    start: d.t[a], end: d.t[N - 1], split_date: d.t[a + r.mid], capital: cap,
    costs: {fee_rate: K.fee_rate * K.fee_discount, min_fee: K.min_fee, sell_tax_rate: K.sell_tax_rate, is_etf: K.is_etf},
    notes: r.notes, result_notes: r.resultNotes,
    bars: {tf: "1d", tz: mkMeta.tz, context: ctx, t: d.t.slice(s0), o: list(d.o, s0, N, 4), h: list(d.h, s0, N, 4),
      l: list(d.l, s0, N, 4), c: list(d.c, s0, N, 4), v: list(d.v, s0, N, 0), quotes: null},
    series, strategies, buy_hold: {equity: eq(r.bh.full), trades: tradeRows(r.bh.full, d, K, "intraday")}, metrics: r.metrics};
}
const friendly = (e, sym) => e instanceof ReplayError ? e.message : `${sym} 計算時發生錯誤（${e && e.name || "Error"}）`.trim();
async function buildBatch(stocks, load, specs, period, meta, progress) {
  const rows = [], errors = [];
  for (let k = 0; k < stocks.length; k++) {
    const st = stocks[k];
    progress(`${k + 1}/${stocks.length}：${st.symbol} ${st.name}`.trimEnd());
    try {
      const full = await load(st), t0 = Date.now(), r = runSymbol(full, st, specs, period, meta);
      rows.push({symbol: st.symbol, name: st.name, ticker: st.ticker, start: r.d.t[r.a], end: r.d.t[r.a + r.n - 1],
        notes: r.notes.concat(r.resultNotes, st.note ? [st.note] : []), metrics: r.metrics, ms: Date.now() - t0});
    } catch (e) { errors.push({symbol: st.symbol, name: st.name, error: friendly(e, st.symbol)}); } // 單檔失敗不影響其他檔
  }
  if (!rows.length) fail("觀察清單全部都算不出來：" + errors.slice(0, 3).map((e) => `${e.symbol} ${e.error}`).join("；"));
  const summary = {}, avg = (ms, k) => round(mean(ms.map((m) => m[k])), 6), med = (ms) => round(median(ms.map((m) => m.total_return)), 6);
  for (const p of ["full", "h1", "h2"]) {
    const hold = rows.map((r) => r.metrics[p].buy_hold);
    summary[p] = {strategies: specs.map((s, j) => {
      const ms = rows.map((r) => r.metrics[p].strategies[j]);
      return {avg_return: avg(ms, "total_return"), median_return: med(ms), avg_drawdown: avg(ms, "max_drawdown"), trades: ms.reduce((x, m) => x + m.trades, 0),
        n: ms.length, beat: ms.filter((m, i) => m.total_return > hold[i].total_return).length};
    }), buy_hold: {avg_return: avg(hold, "total_return"), median_return: med(hold), avg_drawdown: avg(hold, "max_drawdown")}};
  }
  return {format: 1, kind: "batch", total: stocks.length, rows, errors, strategies: specs.map((s) => ({key: s.key, name: s.name, rule: s.rule, note: s.note})), summary};
}

function parseBars(j) { // 資料檔（一檔股票一個）→ 欄位陣列
  if (!j || j.format !== 1 || !Array.isArray(j.rows) || !j.rows.length) fail("股價檔格式不對");
  const n = j.rows.length, d = {t: new Array(n)};
  for (const k of "ohlcv") d[k] = new Float64Array(n);
  j.rows.forEach((r, i) => { d.t[i] = r[0]; d.o[i] = r[1]; d.h[i] = r[2]; d.l[i] = r[3]; d.c[i] = r[4]; d.v[i] = r[5]; });
  return d;
}
async function run(raw, meta, load, today, progress = () => {}) { // load(stock) 回傳 parseBars 的結果，可以是 Promise
  const req = parseRequest(raw, meta, today), specs = buildSpecs(req, meta.engine);
  let out;
  if (req.batch) out = await buildBatch(meta.stocks.filter((s) => s.group === "watch"), load, specs, req.period, meta, progress);
  else {
    const st = meta.stocks.find((s) => s.symbol === req.symbol);
    progress(`下載 ${st.symbol} 日 K`);
    const full = await load(st);
    progress(`計算 ${specs.length} 套策略`);
    out = buildPayload(full, st, specs, req.period, meta);
    if (st.note) out.notes.push(st.note);
  }
  out.period = req.period;
  return out;
}
const api = {ReplayError, run, parseRequest, parseBars, friendly, num, round};
if (typeof module !== "undefined" && module.exports) module.exports = api; else root.ReplayEngine = api;
})(typeof self !== "undefined" ? self : this);
