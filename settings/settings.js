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

// 僅在本機處理外觀設定。先驗證每一層的欄位和型別，再產生可以確認的變更。
(() => {
"use strict";
const $ = id => document.getElementById(id), prefix = "stock-page-", undoKey = prefix + "appearance-undo";
const message = text => { $("prefsStatus").textContent = text; };
const keys = {view:"首頁版本",theme:"網頁配色","theme-color":"自選底色",tone:"美股漲跌顏色",fonts:"字體","tag-colors":"標籤和訊號顏色","list-mode":"清單排法","card-style":"展開樣式",blocks:"版面"};
const choices = {view:["compact","full"],theme:["auto","white","black","custom"],tone:["split","unify"],"list-mode":["block","list"],"card-style":["tile","chip","list","note","scale"]};
const names = {compact:"精簡版",full:"詳細版",auto:"預設",white:"白",black:"黑",custom:"自選",split:"照美國，漲是綠色",unify:"跟台股一樣，漲是紅色",block:"區塊",list:"清單",tile:"色塊",chip:"標籤",note:"說明",scale:"色塊＋價格尺"};
const fonts = ["px","ch","idx","mood","sim","name","tag","note"];
const blocks = {compact:["top","warn","alert","list","sim"],full:["head","days","pre","intra","macro","alert","scan","indices"]};
const object = (x,allowed) => x && typeof x==="object" && !Array.isArray(x) && Object.keys(x).every(k=>allowed.includes(k));
const subset = (x,allowed) => Array.isArray(x) && x.length<=allowed.length && new Set(x).size===x.length && x.every(k=>allowed.includes(k));
const hex = x => typeof x==="string" && /^#[0-9a-f]{6}$/i.test(x);
const range = (x,a,b) => Number.isFinite(x) && x>=a && x<=b;
function layouts(data) {
  if (!object(data,["compact","full"])) return false;
  return Object.entries(data).every(([v,bySize]) => {
    const ids = [...blocks[v],"mood","twIndex","usIndex"];
    return object(bySize,["wide","phone"]) && Object.entries(bySize).every(([size,x]) => {
      const zones = size==="wide" ? ["top","l","r"] : ["one"];
      return object(x,["z","w","off","h","widths","alertLimit","alertTotal"])
        && (x.alertTotal===undefined || [5,10,15,"all"].includes(x.alertTotal))
        && (x.alertLimit===undefined || [3,5,10,"all"].includes(x.alertLimit)) && object(x.z,zones) && zones.every(k=>Array.isArray(x.z[k]))
        && subset(Object.values(x.z).flat(),ids) && range(x.w,10,90) && subset(x.off,ids)
        && object(x.h,ids) && Object.values(x.h).every(n=>Number.isInteger(n)&&range(n,120,4000))
        && (x.widths===undefined || object(x.widths,["twIndex","usIndex"]) && Object.values(x.widths).every(n=>size==="phone"?[50,100].includes(n):range(n,12,100)));
    });
  });
}
function valid(k,x) {
  if (x===null) return true;
  if (choices[k]) return choices[k].includes(x);
  if (k==="theme-color") return hex(x);
  if (k==="blocks") return layouts(x);
  if (k==="tag-colors") return object(x,["m","k","t","w","p","new","ageMode"]) &&
    Object.entries(x).every(([id,c])=>id==="ageMode"?["pink","gray","color","custom"].includes(c):hex(c));
  return k==="fonts" && object(x,[...fonts,"manual","page"]) && Object.entries(x).every(([id,v])=>
    id==="manual"?subset(v,fonts):id==="page"?[-1,0,2].includes(v):Array.isArray(v)&&v.length===2&&v.every(Number.isInteger)&&range(v[0],1,10)&&range(v[1],0,3));
}
function verify(data) {
  if (!object(data,Object.keys(keys))) throw Error("含有無法辨認的設定欄位。");
  for (const k of Object.keys(keys)) if (!Object.hasOwn(data,k)||!valid(k,data[k])) throw Error("「"+keys[k]+"」格式不符，請重新複製。");
  return data;
}
const structured = ["blocks","fonts","tag-colors"];
function current() {
  return verify(Object.fromEntries(Object.keys(keys).map(k=>{
    const raw=localStorage.getItem(prefix+k);
    return [k,structured.includes(k)?JSON.parse(raw):raw];
  })));
}
function parse(text) {
  if (text.length>24000) throw Error("文字太長，請重新複製。");
  let packet;
  try { packet=JSON.parse(text); } catch { throw Error("無法辨認文字，請貼上完整設定。"); }
  if (!object(packet,["format","version","data"])||packet.format!=="stock-appearance") throw Error("這不是股票頁的外觀設定。");
  if (packet.version!==1) throw Error("設定版本不同，請從新版股票頁重新複製。");
  return verify(packet.data);
}
const encode = data=>JSON.stringify({format:"stock-appearance",version:1,data});
function write(data) {
  for (const [k,x] of Object.entries(verify(data))) {
    if (x===null) localStorage.removeItem(prefix+k);
    else localStorage.setItem(prefix+k,structured.includes(k)?JSON.stringify(x):x);
  }
  dispatchEvent(new StorageEvent("storage",{key:null}));
}
let pending=null;
function reset() {
  pending=null;
  $("prefsReview").hidden=true;
  $("prefsInput").hidden=true;
  $("prefsText").value="";
  message("");
  $("undoPrefs").disabled=!localStorage.getItem(undoKey);
}
function safe(fn) {
  return () => { try { fn(); } catch(e) { pending=null; $("prefsReview").hidden=true; message(e instanceof DOMException?"無法儲存，請檢查瀏覽器儲存空間。":e.message); } };
}
$("copyPrefs").onclick=safe(()=>{
  reset();
  $("prefsInput").hidden=false;
  const text=$("prefsText");
  text.value=encode(current());text.focus();text.select();
  let ok=false;
  try { ok=document.execCommand("copy"); } catch {}
  message(ok?"已複製外觀設定。":"已選取設定文字，請用裝置的複製功能。");
});
$("pastePrefs").onclick=safe(()=>{
  reset();$("prefsInput").hidden=false;$("prefsText").focus();
  message("貼上後按「檢查設定」，確認前不會變更。");
});
$("prefsText").oninput=()=>{pending=null;$("prefsReview").hidden=true;message("");};
$("cancelPrefs").onclick=safe(reset);
$("checkPrefs").onclick=safe(()=>{
  const data=parse($("prefsText").value), before=current(), list=$("prefsReview").querySelector("ul");
  list.replaceChildren();
  const note=t=>{const li=document.createElement("li");li.textContent=t;list.append(li);};
  for (const [k,x] of Object.entries(data)) {
    if (k==="blocks") {
      // 沒有帶來的裝置與檢視保留原本的配置。
      const merged=structuredClone(before.blocks||{});
      for(const [view,layouts] of Object.entries(x||{})) for(const [size,z] of Object.entries(layouts)) {
        if(JSON.stringify(merged[view]?.[size])!==JSON.stringify(z)) note(names[view]+(size==="wide"?"電腦":"手機")+"版面（位置、寬高、隱藏和警示股票檔數）");
        (merged[view]??={})[size]=z;
      }
      data.blocks=Object.keys(merged).length?merged:null;
    } else if (JSON.stringify(x)!==JSON.stringify(before[k])) {
      note(keys[k]+(x===null?"，恢復預設":typeof x==="string"?"，改成"+(names[x]||x):"，套用貼上的設定"));
    }
  }
  pending=list.children.length?{before,data}:null;
  $("prefsReview").hidden=!pending;
  message(pending?"確認後會變更以下項目":"外觀設定相同，不需變更。");
});
$("applyPrefs").onclick=safe(()=>{
  if (!pending) return;
  const {before,data}=pending;
  if (encode(current())!==encode(before)) throw Error("設定剛有變更，請重新檢查。");
  localStorage.setItem(undoKey,encode(before));
  try { write(data); } catch (e) { write(before); throw e; }
  reset();message("已套用。回到首頁即可查看。");
});
$("undoPrefs").onclick=safe(()=>{
  const old=parse(localStorage.getItem(undoKey)||""), now=current();
  try { write(old); } catch(e) {write(now);throw e;}
  localStorage.removeItem(undoKey);reset();message("已復原上一次套用前的外觀。");
});
safe(reset)();
})();
