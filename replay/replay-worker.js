// 雲端版策略回放的運算執行緒：下載需要的股價檔，交給 replay-engine.js 計算。只讀同網站的 data/*.json，不送出任何東西。
"use strict";
importScripts("replay-engine.js" + self.location.search);
const E = self.ReplayEngine, bars = new Map(), TIMEOUT = 30e3;

async function download(st) {
  let last;
  for (let k = 0; k < 2; k++) {
    const c = new AbortController(), t = setTimeout(() => c.abort(), TIMEOUT);
    try {
      const r = await fetch(`data/${st.file}?v=${st.v}`, {signal: c.signal, credentials: "omit"});
      if (!r.ok) throw new Error(r.status);
      return E.parseBars(await r.json());
    } catch (e) { last = e; } finally { clearTimeout(t); }
  }
  throw new E.ReplayError(last instanceof E.ReplayError ? `${st.symbol} 的${last.message}，請重新整理再試` : `下載 ${st.symbol} 的股價失敗，請確認網路後再試`);
}
function load(st) { // 同一檔只下載一次；失敗的下次可以重試
  if (!st.file) return Promise.reject(new E.ReplayError(`雲端還沒有 ${st.symbol} 的股價資料`));
  if (!bars.has(st.file)) {
    const p = download(st);
    bars.set(st.file, p);
    p.catch(() => bars.delete(st.file));
  }
  return bars.get(st.file);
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
    const data = await E.run(req, meta, load, today, progress);
    self.postMessage({id, data, sec: Math.round((performance.now() - t0) / 100) / 10});
  } catch (e) { self.postMessage({id, error: E.friendly(e, req && req.symbol || "")}); }
};
