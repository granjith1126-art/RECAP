// All reads and writes go through here, one at a time, so nothing is overwritten.
const WARN = 0.8;
const pad = (n) => String(n).padStart(2, "0");
const day = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const load = async () => ({ trades: [], accounts: [], nextId: 1, ...(await chrome.storage.local.get(["trades", "accounts", "nextId"])) });
const num = (v) => (v === "" || v == null || !Number.isFinite(+v) ? null : +v);
const text = (v) => (v == null ? "" : String(v).slice(0, 2000));

function money(t) {
  if (!t.risk || t.result === "Open") return 0;
  if (t.exit != null && t.entry != null && t.stop != null && t.entry !== t.stop)
    return ((t.exit - t.entry) / (t.entry - t.stop)) * t.risk;
  return (t.result === "Win" ? t.rr || 0 : t.result === "Loss" ? -1 : 0) * t.risk;
}

// Has this trade reached its stop or target? Reads every candle since the entry.
function check(t, bars, price) {
  const long = t.side === "Long";
  const at = (t.at || 0) / 1000;
  const reached = (high, low) => ({ win: long ? high >= t.target : low <= t.target, loss: long ? low <= t.stop : high >= t.stop });
  // Candles only count if they go back to the day of the trade.
  if (at && t.entry != null && bars.length && bars[0][0] <= at) {
    let i = bars.findLastIndex((b) => b[0] <= at);
    const saved = i;
    while (i < bars.length && !(bars[i][2] <= t.entry && bars[i][1] >= t.entry)) i++; // entry not filled yet
    const filled = i;
    for (; i < bars.length; i++) {
      const [when, high, low] = bars[i];
      const { win, loss } = reached(high, low);
      if (!win && !loss) continue;
      // In the candle that filled the entry, or one that touched both, the order is unknown.
      const unsure = win && loss ? "stop and target" : i === filled || i === saved ? (win ? "entry and target" : "entry and stop") : "";
      return { result: loss ? "Loss" : "Win", when, unsure };
    }
    return null;
  }
  if (!price) return null;
  const { win, loss } = reached(price, price);
  return win ? { result: "Win" } : loss ? { result: "Loss" } : null;
}

// Balance and drawdown: trades plus payouts, deposits and withdrawals, in date order.
function ledger(a, mine, money, today) {
  const prop = a.kind === "prop", start = prop ? a.balance || 0 : 0, max = a.max_loss || 0;
  const events = [
    ...mine.filter((t) => t.result !== "Open").map((t) => ({ d: t.closed || t.created.slice(0, 10), at: t.at || 0, v: money(t), trade: true })),
    ...(a.moves || []).map((m) => ({ d: m.date, at: Infinity, v: m.type === "deposit" ? m.amount : -m.amount })),
  ].sort((x, y) => x.d.localeCompare(y.d) || (x.at === y.at ? 0 : x.at - y.at));
  let balance = start, peak = start, blown = false, out = 0, put = 0;
  const floorAt = (p) => !a.dd || a.dd === "static" ? start - max : Math.min(p - max, a.stopAtStart === 0 ? Infinity : start);
  events.forEach((e, i) => {
    balance += e.v;
    if (!e.trade) e.v < 0 ? (out -= e.v) : (put += e.v);
    if (prop && max && e.trade && balance <= floorAt(peak)) blown = true;
    if (a.dd === "intraday" && e.trade) peak = Math.max(peak, balance);
    // End-of-day trailing moves only once a day is over.
    if (a.dd === "eod" && e.d < today && events[i + 1]?.d !== e.d) peak = Math.max(peak, balance);
  });
  if (a.dd === "eod" || a.dd === "intraday") peak = Math.max(peak, a.peak || 0);
  const floor = floorAt(peak), room = balance - floor;
  return { balance, peak, floor, room, out, put, used: blown ? max : Math.max(0, max - room) };
}

function alerts(acc, trades) {
  const mine = trades.filter((t) => t.account_id === acc.id);
  const sum = (list, f) => list.reduce((x, t) => x + f(t), 0);
  const open = sum(mine.filter((t) => t.result === "Open"), (t) => t.risk || 0);
  const limits = [["Daily loss", -sum(mine.filter((t) => t.closed === day()), money), acc.daily_loss]];
  if (acc.kind === "prop") limits.push(["Max loss", ledger(acc, mine, money, day()).used, acc.max_loss]);
  return limits.flatMap(([name, lost, limit]) => {
    const used = Math.max(0, lost);
    if (!limit) return [];
    if (used >= limit) return [{ level: "hit", name, used, limit }];
    return used >= limit * WARN || (open && used + open >= limit) ? [{ level: "near", name, used, limit }] : [];
  });
}

// The first account whose limit was hit today, if its lock is on.
function lockReason({ accounts, trades }) {
  for (const a of accounts) {
    if (a.lock === 0) continue;
    const lostToday = trades.some((t) => t.account_id === a.id && t.closed === day() && money(t) < 0);
    const hit = alerts(a, trades).find((x) => x.level === "hit" && (x.name === "Daily loss" || lostToday));
    if (hit) return `${a.name}: ${hit.name.toLowerCase()} limit hit`;
  }
  return null;
}

const warned = new Set(); // shown once per day while the extension stays awake

const ops = {
  async api({ path, body }) {
    if (path === "/api/theme") {
      if (body) await chrome.storage.local.set({ theme: body.theme === "light" ? "light" : "dark" });
      return (await chrome.storage.local.get("theme")).theme || "dark";
    }
    const data = await load();
    const url = new URL(path, "https://x");
    if (url.pathname === "/api/trades") return [...data.trades].reverse();
    if (url.pathname === "/api/accounts") return data.accounts;
    if (url.pathname === "/api/shot") {
      const key = "shot:" + Number(url.searchParams.get("id"));
      const shot = (await chrome.storage.local.get(key))[key];
      if (!shot) throw Error("no screenshot");
      return shot;
    }
    // No loosening limits or rewriting losses while locked.
    if (lockReason(data)) {
      const t = url.pathname === "/api/update" && data.trades.find((t) => t.id === body.id);
      const rewrite = t && ["result", "exit", "risk", "account_id"].some((k) => k in body.fields &&
        (k === "result" ? body.fields[k] !== t[k] : num(body.fields[k]) !== (t[k] ?? null)));
      if (rewrite || ["/api/delete", "/api/account", "/api/account/delete", "/api/account/move/delete"].includes(url.pathname)) throw Error("locked for today");
    }
    if (url.pathname === "/api/update") {
      const t = data.trades.find((t) => t.id === body.id);
      if (!t) throw Error("no such trade");
      const f = body.fields;
      for (const k of ["result", "notes", "setup", "mistake", "emotion"]) if (k in f) t[k] = text(f[k]);
      for (const k of ["exit", "risk", "rating", "account_id"]) if (k in f) t[k] = num(f[k]);
      t.closed = t.result === "Open" ? null : t.closed || (/^\d{4}-\d\d-\d\d$/.test(f.closed) ? f.closed : day());
    } else if (url.pathname === "/api/delete") {
      data.trades = data.trades.filter((t) => t.id !== body.id);
      await chrome.storage.local.remove("shot:" + Number(body.id));
    } else if (url.pathname === "/api/account/move") {
      const a = data.accounts.find((a) => a.id === body.account_id);
      const amount = num(body.amount);
      const allowed = a?.kind === "prop" ? ["payout"] : ["deposit", "withdraw"];
      if (!a || !allowed.includes(body.type) || !(amount > 0) || !/^\d{4}-\d\d-\d\d$/.test(body.date)) throw Error("bad entry");
      if (body.type !== "deposit" && amount > ledger(a, data.trades.filter((t) => t.account_id === a.id), money, day()).balance) throw Error("more than the balance");
      (a.moves ||= []).push({ id: data.nextId++, type: body.type, amount, date: body.date });
    } else if (url.pathname === "/api/account/move/delete") {
      const a = data.accounts.find((a) => a.id === body.account_id);
      if (a) a.moves = (a.moves || []).filter((m) => m.id !== body.id);
    } else if (url.pathname === "/api/account") {
      const a = { name: text(body.name).trim().slice(0, 40), kind: body.kind === "live" ? "live" : "prop",
        currency: body.currency === "$" ? "$" : "₹" };
      for (const k of ["balance", "max_loss", "daily_loss", "risk", "goal"]) a[k] = Math.max(0, num(body[k]) || 0);
      a.lock = Number(body.lock) === 0 && body.lock !== "" ? 0 : 1;
      a.dd = ["eod", "intraday"].includes(body.dd) ? body.dd : "static";
      a.stopAtStart = Number(body.stopAtStart) === 0 && body.stopAtStart !== "" ? 0 : 1;
      a.peak = Math.max(0, num(body.peak) || 0);
      if (!a.name) throw Error("name needed");
      const old = data.accounts.find((x) => x.id === body.id);
      if (old) Object.assign(old, a);
      else data.accounts.push({ ...a, id: data.nextId++, active: data.accounts.some((x) => x.active) ? 0 : 1 });
    } else if (url.pathname === "/api/account/use") {
      data.accounts.forEach((a) => (a.active = a.id === body.id ? 1 : 0));
    } else if (url.pathname === "/api/account/delete") {
      data.accounts = data.accounts.filter((a) => a.id !== body.id);
      data.trades.forEach((t) => t.account_id === body.id && (t.account_id = null));
    } else throw Error("unknown request");
    await chrome.storage.local.set(data);
    return {};
  },

  async accounts() {
    return (await load()).accounts;
  },

  async capture(_, sender) {
    return chrome.tabs.captureVisibleTab(sender.tab.windowId, { format: "jpeg", quality: 80 });
  },

  async add({ trade, shot }) {
    const data = await load();
    const now = new Date();
    const account = data.accounts.find((a) => a.id === num(trade.account_id));
    const t = { id: data.nextId++, created: `${day(now)} ${pad(now.getHours())}:${pad(now.getMinutes())}`,
      symbol: text(trade.symbol).slice(0, 30), side: trade.side === "Short" ? "Short" : "Long", notes: text(trade.notes),
      result: "Open", exit: null, setup: "", mistake: "", emotion: "", rating: null, closed: null,
      account_id: account ? account.id : null };
    for (const k of ["entry", "stop", "target", "rr", "risk"]) t[k] = num(trade[k]);
    // A past trade keeps its own date, and a known result closes it straight away.
    t.at = num(trade.at) || now.getTime();
    if (/^\d{4}-\d\d-\d\d$/.test(trade.date) && trade.date < day(now)) {
      const at = new Date(t.at);
      t.created = `${trade.date} ${pad(at.getHours())}:${pad(at.getMinutes())}`;
    }
    if (["Win", "Loss", "Breakeven"].includes(trade.result)) {
      t.result = trade.result;
      t.exit = trade.result === "Win" ? t.target : trade.result === "Loss" ? t.stop : t.entry;
      t.closed = t.created.slice(0, 10);
    }
    data.trades.push(t);
    if (account) data.accounts.forEach((a) => (a.active = a.id === account.id ? 1 : 0));
    await chrome.storage.local.set({ ...data, ...(shot ? { ["shot:" + t.id]: shot } : {}) });
    return t.id;
  },

  // Called every few seconds by a chart tab: anything to tell the user?
  async tick({ symbol, price, bars = [] }) {
    const data = await load();
    const { trades, accounts } = data;
    let hits = trades.flatMap((t) => {
      if (t.result !== "Open" || t.symbol !== symbol || t.stop == null || t.target == null) return [];
      const found = check(t, bars, price);
      return found ? [{ id: t.id, symbol, side: t.side, entry: t.entry, stop: t.stop, target: t.target, ...found,
        level: found.result === "Win" ? t.target : t.stop, price }] : [];
    });
    // With the lock on, a stop hit on today's trade counts at once: saying "no" must not dodge it.
    let marked = false;
    hits = hits.filter((h) => {
      const t = trades.find((t) => t.id === h.id);
      const a = accounts.find((a) => a.id === t.account_id);
      if (h.result !== "Loss" || h.unsure || !a || a.lock === 0 || (h.when ? day(new Date(h.when * 1000)) : t.created.slice(0, 10)) !== day()) return true;
      Object.assign(t, { result: "Loss", exit: h.level, closed: day() });
      marked = true;
      return false;
    });
    if (marked) await chrome.storage.local.set(data);
    let lock = null;
    const reason = lockReason(data);
    if (reason) {
      let { lockDay, lockAt } = await chrome.storage.local.get(["lockDay", "lockAt"]);
      if (lockDay !== day()) await chrome.storage.local.set({ lockDay: day(), lockAt: (lockAt = Date.now()) });
      // 60 seconds the first time, to close open positions. After that, 5.
      lock = { reason, seconds: Math.max(5, Math.ceil((lockAt + 60000 - Date.now()) / 1000)) };
    }
    const limits = accounts.flatMap((a) => alerts(a, trades).flatMap((x) => {
      const key = [a.id, x.name, x.level, day()].join();
      return warned.has(key) ? [] : [{ ...x, key, account: a.name, currency: a.currency }];
    }));
    return { hits, limits, lock, theme: undefined };
  },

  async close(_, sender) {
    await chrome.tabs.remove(sender.tab.id);
  },

  async seen({ key }) {
    warned.add(key);
  },
};

let queue = Promise.resolve();
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  const run = queue.then(() => ops[message.op](message, sender));
  queue = run.catch(() => {});
  run.then((result) => respond({ result }), (error) => respond({ error: String(error.message || error) }));
  return true;
});

chrome.action.onClicked.addListener(() => chrome.tabs.create({ url: chrome.runtime.getURL("app.html") }));
