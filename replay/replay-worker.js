// 雲端版策略回放的運算執行緒：下載需要的股價檔，交給 replay-engine.js 計算。只讀同網站的 data/*.json，不送出任何東西。
"use strict";
importScripts("replay-engine.js" + self.location.search);
const E = self.ReplayEngine, bars = new Map(), TIMEOUT = 30e3;

async function download(url, parse, name) {
  let last;
  for (let k = 0; k < 2; k++) {
    const c = new AbortController(), t = setTimeout(() => c.abort(), TIMEOUT);
    try {
      const r = await fetch(url, {signal: c.signal, credentials: "omit"});
      if (!r.ok) throw new Error(r.status);
      return parse(await r.json());
    } catch (e) { last = e; } finally { clearTimeout(t); }
  }
  throw new E.ReplayError(last instanceof E.ReplayError ? `${name}：${last.message}，請重新整理再試` : `下載${name}失敗，請確認網路後再試`);
}
function once(file, v, parse, name) { // 同一檔只下載一次；失敗的下次可以重試
  const url = `data/${file}?v=${v}`;
  if (!bars.has(url)) {
    const p = download(url, parse, name);
    bars.set(url, p);
    p.catch(() => bars.delete(url));
  }
  return bars.get(url);
}
function load(st) {
  if (!st.file) return Promise.reject(new E.ReplayError(`雲端還沒有 ${st.symbol} 的股價資料`));
  return once(st.file, st.v, E.parseBars, ` ${st.symbol} 的股價`);
}
self.onmessage = async (ev) => {
  const {id, meta, req, today} = ev.data, t0 = performance.now(), progress = (stage) => self.postMessage({id, stage});
  try {
    if (req.batch) { // 先一起下載（最多同時 5 檔），再逐檔計算
      const todo = meta.stocks.filter((s) => s.group === "watch" && s.file), n = todo.length;
      let done = 0;
      await Promise.all(Array.from({length: 5}, async () => {
        while (todo.length) { await load(todo.shift()).catch(() => {}); progress(`下載股價 ${++done}/${n} 檔`); }
      }));
    }
    const loadExtra = (kind, code) => { // 勾了進階選項才下載
      const x = kind === "margin" ? meta.advanced.margin : meta.advanced.chips[code];
      return once(x.file, x.v, E.parseExtra, kind === "margin" ? "大盤融資維持率" : ` ${code} 的外資／投信資料`);
    };
    const data = await E.run(req, meta, load, today, progress, loadExtra);
    self.postMessage({id, data, sec: Math.round((performance.now() - t0) / 100) / 10});
  } catch (e) { self.postMessage({id, error: E.friendly(e, req && req.symbol || "")}); }
};
