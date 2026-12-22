// 共用固定配對研究。一般表單保留在 DOM，取消勾選即恢復。
(() => {
  "use strict";
  const host = document.getElementById("wang");
  if (!host) return;
  const data = {"previous":"2025-12-22","start":"2025-12-23","end":"2026-12-22","days":241,"excluded":[],"cases":["2049","6285"],"pairs":{"1216":[{"wins":1,"closed":1,"open":0,"halves":1,"delays":0},{"wins":6,"closed":15,"open":0,"halves":4,"delays":0}],"1303":[{"wins":3,"closed":7,"open":0,"halves":4,"delays":0},{"wins":8,"closed":21,"open":0,"halves":8,"delays":0}],"2049":[{"wins":0,"closed":4,"open":1,"halves":1,"delays":0},{"wins":4,"closed":13,"open":1,"halves":5,"delays":0}],"2059":[{"wins":0,"closed":1,"open":0,"halves":0,"delays":0},{"wins":4,"closed":11,"open":0,"halves":5,"delays":0}],"2301":[{"wins":0,"closed":5,"open":0,"halves":1,"delays":0},{"wins":4,"closed":18,"open":0,"halves":4,"delays":0}],"2303":[{"wins":1,"closed":1,"open":0,"halves":1,"delays":0},{"wins":4,"closed":7,"open":0,"halves":4,"delays":0}],"2308":[{"wins":2,"closed":6,"open":0,"halves":3,"delays":0},{"wins":4,"closed":10,"open":0,"halves":5,"delays":0}],"2330":[{"wins":1,"closed":3,"open":0,"halves":2,"delays":0},{"wins":5,"closed":18,"open":0,"halves":9,"delays":0}],"2344":[{"wins":2,"closed":4,"open":0,"halves":1,"delays":0},{"wins":6,"closed":16,"open":0,"halves":5,"delays":0}],"2345":[{"wins":1,"closed":5,"open":0,"halves":2,"delays":0},{"wins":3,"closed":17,"open":1,"halves":4,"delays":0}],"2357":[{"wins":3,"closed":4,"open":0,"halves":1,"delays":0},{"wins":7,"closed":11,"open":0,"halves":4,"delays":0}],"2382":[{"wins":1,"closed":4,"open":0,"halves":2,"delays":0},{"wins":2,"closed":15,"open":0,"halves":3,"delays":0}],"2383":[{"wins":0,"closed":1,"open":0,"halves":0,"delays":0},{"wins":6,"closed":17,"open":0,"halves":4,"delays":0}],"2395":[{"wins":0,"closed":3,"open":0,"halves":0,"delays":0},{"wins":7,"closed":16,"open":1,"halves":7,"delays":0}],"2408":[{"wins":2,"closed":7,"open":0,"halves":0,"delays":0},{"wins":7,"closed":17,"open":0,"halves":4,"delays":0}],"2412":[{"wins":3,"closed":5,"open":0,"halves":3,"delays":0},{"wins":8,"closed":19,"open":1,"halves":8,"delays":0}],"2454":[{"wins":0,"closed":3,"open":0,"halves":0,"delays":0},{"wins":6,"closed":13,"open":0,"halves":7,"delays":0}],"2880":[{"wins":2,"closed":2,"open":0,"halves":2,"delays":0},{"wins":7,"closed":12,"open":0,"halves":7,"delays":0}],"2881":[{"wins":1,"closed":3,"open":0,"halves":1,"delays":0},{"wins":5,"closed":14,"open":0,"halves":4,"delays":0}],"2882":[{"wins":0,"closed":3,"open":0,"halves":0,"delays":0},{"wins":3,"closed":25,"open":0,"halves":4,"delays":0}],"2883":[{"wins":1,"closed":4,"open":0,"halves":2,"delays":0},{"wins":5,"closed":16,"open":0,"halves":8,"delays":0}],"2885":[{"wins":2,"closed":3,"open":0,"halves":2,"delays":0},{"wins":10,"closed":16,"open":0,"halves":10,"delays":0}],"2886":[{"wins":1,"closed":4,"open":0,"halves":1,"delays":0},{"wins":4,"closed":17,"open":0,"halves":5,"delays":0}],"2890":[{"wins":2,"closed":6,"open":0,"halves":1,"delays":0},{"wins":7,"closed":17,"open":0,"halves":3,"delays":0}],"2891":[{"wins":3,"closed":4,"open":0,"halves":3,"delays":0},{"wins":9,"closed":22,"open":0,"halves":7,"delays":0}],"2892":[{"wins":1,"closed":3,"open":0,"halves":1,"delays":0},{"wins":5,"closed":13,"open":0,"halves":6,"delays":0}],"3008":[{"wins":1,"closed":1,"open":0,"halves":1,"delays":0},{"wins":4,"closed":10,"open":0,"halves":6,"delays":0}],"3017":[{"wins":3,"closed":8,"open":0,"halves":1,"delays":0},{"wins":6,"closed":10,"open":0,"halves":6,"delays":0}],"3045":[{"wins":1,"closed":3,"open":0,"halves":2,"delays":0},{"wins":8,"closed":12,"open":0,"halves":8,"delays":0}],"3231":[{"wins":2,"closed":6,"open":0,"halves":3,"delays":0},{"wins":4,"closed":11,"open":0,"halves":5,"delays":0}],"3443":[{"wins":1,"closed":4,"open":0,"halves":2,"delays":0},{"wins":5,"closed":15,"open":0,"halves":6,"delays":0}],"3653":[{"wins":0,"closed":0,"open":0,"halves":0,"delays":0},{"wins":5,"closed":11,"open":0,"halves":5,"delays":2}],"3711":[{"wins":1,"closed":5,"open":0,"halves":2,"delays":0},{"wins":5,"closed":15,"open":0,"halves":6,"delays":0}],"4904":[{"wins":2,"closed":4,"open":0,"halves":3,"delays":0},{"wins":7,"closed":16,"open":0,"halves":8,"delays":0}],"4958":[{"wins":3,"closed":7,"open":0,"halves":3,"delays":0},{"wins":6,"closed":17,"open":0,"halves":6,"delays":0}],"5880":[{"wins":1,"closed":2,"open":0,"halves":1,"delays":0},{"wins":4,"closed":7,"open":0,"halves":5,"delays":0}],"6285":[{"wins":0,"closed":3,"open":0,"halves":0,"delays":0},{"wins":3,"closed":14,"open":1,"halves":3,"delays":0}],"6505":[{"wins":3,"closed":4,"open":0,"halves":3,"delays":0},{"wins":5,"closed":12,"open":0,"halves":5,"delays":0}],"6669":[{"wins":1,"closed":3,"open":0,"halves":1,"delays":0},{"wins":4,"closed":11,"open":0,"halves":4,"delays":0}],"8046":[{"wins":3,"closed":5,"open":0,"halves":2,"delays":0},{"wins":8,"closed":16,"open":0,"halves":5,"delays":0}]}};
  const codes = Object.keys(data.pairs).sort();
  const control = codes.filter(k => !data.cases.includes(k));
  const original = document.getElementById("standard");
  const symbol = document.querySelector("#btSym, #sym");
  host.innerHTML = `
    <style>
      #wang {line-height:1.65;font-size:15px;font-variant-numeric:tabular-nums}
      #wang label {cursor:pointer;display:inline-flex;align-items:center;gap:9px;min-height:44px}
      #wang input {width:20px;height:20px;accent-color:#3076cf;margin:0}
      #wang select {font:inherit;color:inherit;background:var(--panel);border:1px solid var(--mute,currentColor);border-radius:6px;padding:7px}
      #wang p {margin:8px 0;font-size:inherit}
      #wang .pair {display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,260px),1fr));gap:12px}
      #wang article {border:1px solid var(--rule);border-left:4px solid #3987e5;padding:12px 16px;border-radius:6px}
      #wang article+article {border-left-color:#919baa}
      #wang strong {font-size:21px;display:block}
      #wang summary {cursor:pointer}
    </style>
    <label><input type="checkbox" id="wangToggle" autocomplete="off" aria-controls="wangBody"><b>老王策略</b> · 台股固定規則</label>
    <div id="wangBody" hidden>
      <p>研究版 · 僅限台灣上市樣本。勾選後立即比較，原有策略、期間與進階設定暫停套用。</p>
      <label>比較範圍 <select>
        <option value="control">對照組（${control.length} 檔）</option>
        <option value="all">全部（${codes.length} 檔）</option>
        ${codes.map(k => `<option value="${k}">${k}</option>`).join("")}
      </select></label>
      <div aria-live="polite" id="wangResult"></div>
      <p><b>進場</b>　收盤首次站上 5、10、20、60 日線（前一交易日未全站上）。同日外資（不含外資自營商）與投信買超各為正且高於前一交易日，成交股數也增加。四線對照只移除這三項條件。</p>
      <p><b>共同出場</b>　收盤低於 10 日線優先全賣。持有期間最高價曾超過進場成交價後，首次收盤低於 5 日線且仍高於進場成交價，賣半一次（高點代理，研究版）。</p>
      <p><b>成交與成本</b>　盤後判斷，次日開盤成交。單一價漲停不買、跌停不賣，順延（研究以單一價上漲／下跌代理）。各檔獨立、空倉起算，本金各 100 萬，買賣各 0.1425%（最低 20 元），賣稅 0.3%，滑價 0。分批扣成本後合併整筆，未平倉不計勝率。</p>
      <details><summary>研究樣本與資料限制</summary>
        <p>研究快照使用還原日 K、成交股數與證交所盤後 T86 原始欄位預先計算。首日 ${data.previous} 僅作前日比較。法人歷史只涵蓋所列期間，和每日燈號分開更新。勝率按交易筆數合計，短期樣本無法推論未來績效。</p>
        <p>對照組排除個案 ${data.cases.join("、")}。完整樣本為 ${codes.join("、")}。資料不足排除 ${data.excluded.join("、") || "無"}。</p>
      </details>
    </div>`;
  const toggle = host.querySelector("input"), select = host.querySelector("select");
  const body = host.querySelector("#wangBody"), result = host.querySelector("#wangResult");
  function render() {
    const key = select.value;
    const list = key === "control" ? control : key === "all" ? codes : codes.includes(key) ? [key] : [];
    if (!list.length) {
      result.textContent = "資料不足或市場不支援。僅限有完整 T86 的上市樣本，請另選比較範圍。";
      return;
    }
    const rates = [];
    const cards = ["老王策略", "四線對照"].map((title, i) => {
      const sum = field => list.reduce((s, k) => s + data.pairs[k][i][field], 0);
      const closed = sum("closed"), wins = sum("wins");
      const rate = closed ? 100 * wins / closed : null;
      rates.push(rate);
      return `<article><b>${title}</b><strong>${rate == null ? "尚無結清交易" : "勝率 " + rate.toFixed(2) + "%"}</strong>
        獲利／結清　${wins}／${closed} 筆<br>未平倉　${sum("open")} 筆</article>`;
    });
    const diff = rates.includes(null) ? null : rates[0] - rates[1];
    result.innerHTML = `<p>共同資料（空倉起算） ${data.start} 至 ${data.end} · 每檔 ${data.days} 個交易日，合計 ${list.length * data.days} 筆</p>
      <div class="pair">${cards.join("")}</div>
      <p><b>勝率差（老王減四線）　${diff == null ? "無法計算" : (diff > 0 ? "+" : "") + diff.toFixed(2) + " 個百分點"}</b></p>`;
  }
  toggle.checked = false;
  toggle.onchange = () => {
    original.hidden = toggle.checked;
    original.inert = toggle.checked;
    body.hidden = !toggle.checked;
    if (!toggle.checked) return;
    const code = symbol?.value.trim().toUpperCase().replace(/\.TW$/, "");
    select.value = code || "control";
    if (code && !codes.includes(code)) select.selectedIndex = -1;
    render();
  };
  select.onchange = render;
})();
