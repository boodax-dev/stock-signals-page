// 設定頁：只顯示，不觸發任何抓取。本機讀 /api/settings，雲端讀上次執行存下的 settings.json。
(() => {
"use strict";
const box = document.getElementById("main");
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
const when = (s) => s ? `${+s.slice(5, 7)}/${+s.slice(8, 10)} ${s.slice(11, 16)}` : "今天還沒有";
const day = (s) => s ? s.replaceAll("-", "/") : "沒有資料";
const safeUrl = (u) => /^https:\/\//.test(u) ? u : "#";

function source(s) {
  const state = s.backoff ? `<span class="warn">暫停連線（${esc(s.reason)}），預計 ${when(s.resume_at)} 恢復</span>`
    : s.key === "mis" ? "只計次，不限制" : '<span class="ok">正常</span>';
  const extra = s.backfill ? `。另外補歷史 ${s.backfill} 次，上限分開算；成功和失敗含補歷史` : "";
  return `<div><h3>${esc(s.name)}</h3><span>今天 <b>${s.requests - (s.backfill || 0)}</b> 次${s.cap ? `<span class="hint">／每日上限 ${s.cap}</span>` : ""}</span>
    <span>成功 ${s.ok}，失敗 ${s.fail}</span><span>${state}</span>
    <span class="hint" style="grid-column:1/-1">最後一次請求：${when(s.last_at)}${extra}</span></div>`;
}
function changes(c) {
  if (!c) return "";
  const one = (k, label) => [["add", "納入"], ["remove", "刪除"]].map(([f, w]) => c[k][f].length ? `${label}${w} ${c[k][f].map((x) => `${x[1]}（${x[0]}）`).join("、")}` : "").filter(Boolean);
  return [...one("tw50", "台灣 50 "), ...one("mid100", "中型 100 ")].join("；");
}
function render(d) {
  const cloud = d.where === "cloud", L = d.list, D = d.data;
  let h = `<section><h2>資料來源</h2><p class="hint">${cloud
    ? `這是雲端（GitHub）上次執行結束時的紀錄：${day(d.at.slice(0, 10))} ${d.at.slice(11, 16)}，不是即時。次數是雲端當天各次執行的合計，和本機分開計。`
    : `這台電腦今天的紀錄，${when(d.at)} 讀取。雲端（GitHub）用的是別的網路位址，次數分開計。`}</p>
    <div class="src">${d.sources.map(source).join("")}</div></section>`;
  if (d.cloud) h += `<section><h2>雲端（GitHub）上次執行</h2><p class="hint">這台電腦手上最新的一筆紀錄：${esc(d.cloud.at)}，可能不是最近一次。</p>
    <dl>${d.cloud.sources.map((s) => `<dt>${esc(s.name)}</dt><dd>成功 ${s.ok}，失敗 ${s.fail}</dd>`).join("")}</dl></section>`;
  h += `<section><h2>證交所官方日 K</h2><dl><dt>資料到</dt><dd>${day(D.to)}</dd>
    <dt>使用範圍</dt><dd>${L ? `${esc(L.label)} 共 ${D.total} 檔，${D.official} 檔用官方資料，${D.yahoo.length} 檔用 Yahoo` : "沒有名單"}</dd>
    ${D.compared ? `<dt>和 Yahoo 比對</dt><dd>${day(D.compared)}</dd>` : ""}</dl>
    ${D.yahoo.length ? `<details><summary>用 Yahoo 的 ${D.yahoo.length} 檔和原因</summary><ul>${D.yahoo.map((x) => `<li>${esc(x.name)}（${esc(x.code)}）：${esc(x.why)}</li>`).join("")}</ul></details>` : ""}</section>`;
  if (L) h += `<section><h2>成分股名單</h2><dl><dt>名單</dt><dd>${esc(L.label)}，共 ${L.count} 檔</dd><dt>生效日</dt><dd>${day(L.effective)}</dd>
    <dt>公告日</dt><dd>${day(L.announced)}</dd><dt>取得日</dt><dd>${day(L.fetched)}</dd>
    ${L.next ? `<dt>下一版</dt><dd>${day(L.next.effective)} 生效，現在還沒套用。${esc(changes(L.next.changes))}</dd>` : ""}
    <dt>上次檢查公告</dt><dd>${L.checked_at ? when(L.checked_at) : "還沒檢查過"}</dd>
    <dt>來源</dt><dd>${L.sources.map((s) => `<a href="${esc(safeUrl(s.url))}" target="_blank" rel="noopener noreferrer">${esc(s.name)}</a>`).join("<br>")}</dd></dl>
    ${L.notes.map((n) => `<p class="warn">${esc(n)}</p>`).join("")}<p class="hint" style="margin-top:8px">${esc(L.bias)}</p></section>`;
  box.innerHTML = h;
}
fetch(document.body.dataset.src, {cache: "no-store"}).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }).then(render)
  .catch(() => { box.innerHTML = '<p class="warn">讀不到設定資料，請重新整理再試。</p>'; });
})();
