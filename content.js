// The button and popups drawn on top of TradingView.
(() => {
  const host = document.createElement("div");
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = `<style>
    *{box-sizing:border-box;font:13px system-ui,sans-serif;color:#e8ecf6}
    .bar{position:fixed;left:70px;bottom:60px;z-index:2147483646;display:flex;gap:4px;background:#111726;padding:4px;border-radius:12px;box-shadow:0 8px 30px #0008}
    button{cursor:pointer;border:0;border-radius:9px;padding:8px 14px;background:#2a2e39}
    button.go{background:#2962ff;animation:pulse 2s infinite}@keyframes pulse{50%{box-shadow:0 0 14px #5b8cff}}
    .box{position:fixed;right:80px;top:90px;z-index:2147483647;width:320px;max-height:85vh;overflow:auto;background:#fff;border-radius:20px;padding:18px;box-shadow:0 24px 60px #0009;animation:in .35s cubic-bezier(.2,.8,.2,1)}
    .box *{color:#141824}
    @keyframes in{from{opacity:0;transform:translateY(-16px) scale(.96)}}
    h2{font-size:15px;font-weight:700;margin:0 0 12px;display:flex;align-items:center;gap:8px}h2 .x{margin-left:auto;background:none;padding:0 4px;color:#9aa1b2}p{margin:0 0 10px;white-space:pre-line}
    .sym{display:flex;align-items:center;gap:10px;margin-bottom:8px}.sym b{font-size:24px;font-weight:800}
    .pill{font-size:12px;font-weight:800;padding:4px 9px;border-radius:99px;background:#dcfbee;color:#0a8f63}.pill.short{background:#ffe3e9;color:#d12f4f}
    .rr{margin-left:auto;font-size:16px;font-weight:800;color:#0a8f63}
    .prices{font-size:14px;color:#596078;margin-bottom:12px}
    .chips{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px}.chips span{font-size:12px;background:#eef0f6;border-radius:99px;padding:6px 10px}
    label{display:grid;grid-template-columns:96px 1fr;align-items:center;margin:5px 0}label,label:first-child{color:#596078}
    input,select{background:#f4f5f9;border:1px solid #dfe2ec;border-radius:9px;padding:7px 9px;width:100%}
    .row{display:flex;gap:8px;margin-top:4px}.row button{flex:1;padding:11px;border-radius:12px;font-weight:700;font-size:14px;background:#eef0f6}
    .box button.go{flex:2;background:#141824;color:#fff;animation:none}
    .box button.more{display:block;width:100%;margin-top:8px;background:none;color:#7c849a;font-size:12px}
    :host(.dark) .box{background:#111726;border:1px solid #2a3350}:host(.dark) .box *{color:#e8ecf6}
    :host(.dark) .prices,:host(.dark) label,:host(.dark) .box button.more{color:#8b93a7}
    :host(.dark) .chips span,:host(.dark) .row button{background:#ffffff14}:host(.dark) .box button.go{background:#22e3a1;color:#06140f}
    :host(.dark) input,:host(.dark) select{background:#1b2236;border-color:#2a3350}:host(.dark) .details{border-color:#ffffff14}
    :host(.dark) h2 path[stroke]:last-child{stroke:#fff}:host(.dark) .pill{background:#22e3a126;color:#22e3a1}:host(.dark) .rr{color:#22e3a1}:host(.dark) .pill.short{background:#ff5c7a26;color:#ff5c7a}
    :host(.light) .bar{background:#fff}:host(.light) .bar button{background:#eef0f6;color:#141824}:host(.light) .bar button.go{background:#2962ff;color:#fff}
    .details{margin-top:6px;border-top:1px solid #eef0f6;padding-top:8px}[hidden]{display:none!important}
  </style><div class="bar"><button class="go">+ Journal</button><button class="auto">Auto: On</button><button class="mine">My trades</button></div>`;
  // Keep TradingView's keyboard shortcuts from reacting while you type.
  for (const type of ["keydown", "keyup", "keypress"]) host.addEventListener(type, (e) => e.stopPropagation());
  document.documentElement.append(host);

  let latest = { tools: [], error: "Chart not read yet" };
  let auto = true, box = null, busy = false;
  const seen = new Map(); // symbol -> { scans, ids, pending }
  const dismissed = new Set();

  // After you reload the extension, this old copy is orphaned: Chrome throws "Extension context invalidated" from its timers. Detect that and go quiet.
  const alive = () => { try { return !!chrome.runtime?.id; } catch { return false; } };
  const send = async (op, data) => {
    if (!alive()) throw Error("Recap was reloaded. Refresh this tab.");
    let answer;
    try { answer = await chrome.runtime.sendMessage({ op, ...data }); }
    catch (e) { throw Error("Recap was reloaded. Refresh this tab."); }
    if (!answer) throw Error("Recap is waking up, try again");
    if (answer.error) throw Error(answer.error);
    return answer.result;
  };
  const el = (tag, props = {}, ...children) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  };
  const close = () => { box?.remove(); box = null; };
  const popup = (title, ...children) => {
    close();
    const mark = el("span");
    mark.innerHTML = '<svg width="18" height="20" viewBox="30 25 130 150"><path d="M62 32V168" stroke="#0fbf85" stroke-width="6"/><rect x="47" y="50" width="30" height="100" rx="6" fill="#0fbf85"/><path d="M62 56h38a29 29 0 0 1 0 58H78M104 114l40 38" stroke="#141824" stroke-width="18" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    box = el("div", { className: "box" }, el("h2", {}, mark, el("span", { textContent: title }), el("button", { textContent: "✕", className: "x", onclick: close })), ...children);
    root.append(box);
  };
  const buttons = (...list) => el("div", { className: "row" }, ...list.map(([label, run, main]) =>
    el("button", { textContent: label, className: main ? "go" : "", onclick: run })));

  async function ask(tool) {
    if (busy) return;
    busy = true;
    try {
      close();
      host.style.visibility = "hidden"; // keep our button out of the screenshot
      await new Promise((r) => setTimeout(r, 120));
      const shot = await send("capture").catch(() => null);
      host.style.visibility = "";
      const accounts = await send("accounts");
      const active = accounts.find((a) => a.active) || accounts[0];
      const t = tool || { symbol: latest.symbol || document.title.split(" ")[0], side: "Long" };
      const fields = {};
      const when = new Date(Math.min(t.time ? t.time * 1000 : Date.now(), Date.now()));
      const two = (n) => String(n).padStart(2, "0");
      const values = { ...t, date: `${when.getFullYear()}-${two(when.getMonth() + 1)}-${two(when.getDate())}`, result: "Open" };
      const rows = [["symbol", "Symbol"], ["side", "Long / Short"], ["entry", "Entry"], ["stop", "Stop loss"], ["target", "Target"],
        ["date", "Trade date"], ["result", "Result"], ["rr", "Risk : Reward"], ["risk", "Money at risk"], ["notes", "Notes"]].map(([key, label]) => {
        const choices = { result: ["Open", "Win", "Loss", "Breakeven"], side: ["Long", "Short"] }[key];
        fields[key] = choices
          ? el("select", {}, ...choices.map((v) => el("option", { value: v, textContent: v })))
          : el("input", { value: (key === "risk" ? active?.risk || "" : values[key]) ?? "", type: key === "date" ? "date" : key === "symbol" || key === "notes" ? "text" : "text" });
        if (key === "side") fields.side.value = values.side === "Short" ? "Short" : "Long";
        return el("label", {}, label, fields[key]);
      });
      const account = el("select", {}, ...(accounts.length ? accounts.map((a) =>
        el("option", { value: a.id, textContent: `${a.name} (${a.kind})` })) : [el("option", { value: "", textContent: "No account yet" })]));
      if (active) account.value = active.id;
      account.onchange = () => (fields.risk.value = accounts.find((a) => a.id == account.value)?.risk || "");
      const note = tool ? "" : "No Long/Short tool could be read. Type the details.";
      const symbol = el("b"), side = el("span"), rr = el("span", { className: "rr" }), prices = el("div", { className: "prices" }), chips = el("div", { className: "chips" });
      const actions = buttons(["Skip", close], ["Save trade", async () => {
          const trade = Object.fromEntries(Object.entries(fields).map(([k, i]) => [k, i.value.trim().replaceAll(k === "notes" || k === "symbol" ? "\u0000" : ",", "")]));
          try {
            await send("add", { trade: { ...trade, account_id: account.value, at: when.getTime() }, shot });
            popup("Saved to Recap ✓");
            setTimeout(close, 1500);
          } catch (error) {
            popup("Couldn't save", el("p", { textContent: error.message }), buttons(["Close", close]));
          }
        }, true]);
      const details = el("div", { className: "details", hidden: !!tool }, ...rows, el("label", {}, "Save to", account));
      const more = el("button", { className: "more", textContent: tool ? "Edit details ▾" : "Hide details ▴", onclick: () => {
        details.hidden = !details.hidden;
        more.textContent = details.hidden ? "Edit details ▾" : "Hide details ▴";
      } });
      const summary = () => {
        const v = (k) => fields[k].value.trim();
        symbol.textContent = v("symbol") || "New trade";
        const short = /short/i.test(v("side"));
        side.textContent = (short ? "▼ " : "▲ ") + (v("side") || "Long").toUpperCase();
        side.className = short ? "pill short" : "pill";
        rr.textContent = v("rr") ? v("rr") + " R" : "";
        prices.textContent = `${v("entry") || "–"} → ${v("target") || "–"}  ·  stop ${v("stop") || "–"}`;
        const cur = accounts.find((a) => a.id == account.value)?.currency || "";
        const shown = v("date") && new Date(v("date") + "T12:00").toLocaleDateString("en-GB", { day: "numeric", month: "short" });
        chips.replaceChildren(...[account.selectedOptions[0]?.textContent, v("risk") && cur + Number(v("risk")).toLocaleString() + " risk", v("result"), shown]
          .filter(Boolean).map((textContent) => el("span", { textContent })));
      };
      popup("Journal this trade?", ...(note ? [el("p", { textContent: note })] : []),
        el("div", { className: "sym" }, symbol, side, rr), prices, chips, actions, more, details);
      box.addEventListener("input", summary);
      box.addEventListener("change", summary);
      summary();
    } finally {
      host.style.visibility = "";
      busy = false;
    }
  }

  function watchTools() {
    if (!latest.symbol) return;
    let s = seen.get(latest.symbol);
    if (!s) seen.set(latest.symbol, (s = { scans: 0, ids: new Set(), pending: new Map() }));
    s.scans++;
    for (const tool of latest.tools) {
      if (s.ids.has(tool.id)) continue;
      // Drawings already on a chart when it loads are not new trades.
      if (s.scans <= 3) { s.ids.add(tool.id); continue; }
      const key = [tool.entry, tool.stop, tool.target].join();
      if (s.pending.get(tool.id) === key && auto && !box && !busy) {
        s.ids.add(tool.id);
        ask(tool);
      }
      s.pending.set(tool.id, key); // wait until it stops being dragged
    }
  }

  addEventListener("message", (e) => {
    if (e.source !== window || e.data?.source !== "trade-journal-page") return;
    latest = { tools: [], ...e.data };
    watchTools();
  });

  async function tick() {
    const m = document.title.match(/^\s*(\S+)\s+(\d[\d,]*(?:\.\d+)?)(?=\s|$)/);
    const { hits, limits, lock, theme } = await send("tick", { symbol: latest.symbol || m?.[1], price: m ? +m[2].replaceAll(",", "") : 0, bars: latest.bars || [] });
    host.classList.toggle("dark", theme === "dark");
    host.classList.toggle("light", theme === "light");
    if (lock) return lockScreen(lock);
    if (box || busy) return;
    const limit = limits[0];
    if (limit) {
      await send("seen", { key: limit.key });
      const cash = (v) => limit.currency + Math.round(v).toLocaleString();
      popup(limit.level === "hit" ? `🛑 ${limit.name} limit HIT` : `⚠ About to hit ${limit.name.toLowerCase()} limit`,
        el("p", { textContent: `${limit.account}: ${cash(limit.used)} of ${cash(limit.limit)} used.\n${limit.level === "hit" ? "Stop trading this account." : "Cut size or stop now."}` }),
        buttons(["I understand", close, true]));
      return;
    }
    const hit = hits.find((h) => !dismissed.has(h.id + h.result));
    if (hit) {
      const answer = async (yes) => {
        dismissed.add(hit.id + hit.result);
        close();
        if (yes) await send("api", { path: "/api/update", body: { id: hit.id, fields: { result: hit.result, exit: hit.level, closed: dayOf(hit.when) } } });
      };
      const when = hit.when ? new Date(hit.when * 1000).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
      if (hit.unsure) {
        const set = async (result, level) => {
          dismissed.add(hit.id + hit.result);
          close();
          await send("api", { path: "/api/update", body: { id: hit.id, fields: { result, exit: level, closed: dayOf(hit.when) } } });
        };
        popup("Check this trade", el("p", { textContent: `${hit.symbol} ${hit.side} | entry ${hit.entry}\nOne candle${when ? " (" + when + ")" : ""} touched your ${hit.unsure}. The candle can't show which came first.` }),
          buttons(["Win", () => set("Win", hit.target)], ["Loss", () => set("Loss", hit.stop)], ["Still open", () => answer(false)]));
        return;
      }
      popup(hit.result === "Win" ? "🎯 Target reached" : "🛑 Stop reached",
        el("p", { textContent: `${hit.symbol} ${hit.side} | entry ${hit.entry}\nLevel ${hit.level}, ${when ? "reached " + when : "price now " + hit.price}\nMark this trade as a ${hit.result}?` }),
        buttons([`Yes, ${hit.result}`, () => answer(true), true], ["No, keep open", () => answer(false)]));
    }
  }
  function dayOf(seconds) {
    if (!seconds) return "";
    const d = new Date(seconds * 1000);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }
  let locked = false;
  function lockScreen({ reason, seconds }) {
    if (locked) return;
    locked = true;
    close();
    root.querySelector(".bar").remove();
    const count = el("p", { style: "font-size:64px;font-weight:800" });
    root.append(el("div", { style: "position:fixed;inset:0;z-index:2147483647;background:#0b0f1af5;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;gap:8px" },
      el("h2", { textContent: "🔒 Done for today", style: "font-size:34px" }), el("p", { textContent: reason }),
      el("p", { textContent: "Close any open position now, using your broker. This tab closes in" }), count));
    const end = Date.now() + seconds * 1000;
    const step = () => {
      if (!alive()) return;
      const left = Math.max(0, Math.ceil((end - Date.now()) / 1000));
      count.textContent = left + "s";
      if (left) setTimeout(step, 500);
      else send("close").catch(() => {});
    };
    step();
  }
  tick().catch(() => {});
  // After the extension is reloaded, old tabs can no longer reach it.
  const timer = setInterval(() => { if (!alive()) return clearInterval(timer); tick().catch(() => alive() || clearInterval(timer)); }, 2000);

  root.querySelector(".go").onclick = () => ask(latest.tools.at(-1));
  root.querySelector(".auto").onclick = (e) => (e.target.textContent = (auto = !auto) ? "Auto: On" : "Auto: Off");
  root.querySelector(".mine").onclick = () => { try { window.open(chrome.runtime.getURL("app.html")); } catch { alert("Recap was reloaded. Refresh this tab."); } };
})();
