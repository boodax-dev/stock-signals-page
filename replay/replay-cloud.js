// 雲端版的資料來源：meta.json＋Web Worker。介面和 replay.js 內建的本機版（打 /api/replay）相同，畫面共用同一份 replay.js。
(() => {
"use strict";
const v = new URL(document.currentScript.src).search, TIMEOUT = 180e3;
let meta = null, worker = null, seq = 0, drop = null; // drop＝放棄還在算的那一次
const pad = (n) => String(n).padStart(2, "0");

window.ReplayBackend = {
  async meta() {
    try {
      const r = await fetch("meta.json", {cache: "no-cache", credentials: "omit"});
      if (!r.ok) throw new Error(r.status);
      meta = await r.json();
      return {ok: true, data: meta};
    } catch (e) { return {ok: false, error: "下載失敗，請確認網路後重新整理"}; }
  },
  cancel() { if (drop) drop(); },
  run(req, onStage) {
    this.cancel();
    return new Promise((resolve) => {
      const id = ++seq, d = new Date();
      const end = (r, kill) => { clearTimeout(timer); drop = null; if (kill && worker) { worker.terminate(); worker = null; } resolve(r); };
      const timer = setTimeout(() => end({ok: false, error: "等太久了，已停止。請確認網路，或減少策略再試"}, true), TIMEOUT);
      drop = () => end({ok: false, error: "已取消"}, true);
      try { worker = worker || new Worker("replay-worker.js" + v); } catch (e) { end({ok: false, error: "這個瀏覽器不支援背景運算，請更新瀏覽器"}); return; }
      worker.onerror = () => end({ok: false, error: "運算程式載入失敗，請重新整理再試"}, true);
      worker.onmessage = ({data: m}) => {
        if (m.id !== id) return;
        if (m.stage) onStage(m.stage);
        else end(m.error ? {ok: false, error: m.error} : {ok: true, data: m.data, sec: m.sec});
      };
      worker.postMessage({id, meta, req, today: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`});
    });
  },
};
})();
