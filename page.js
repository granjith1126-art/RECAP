// Runs inside TradingView's page and reads Long/Short Position drawings.
// This uses TradingView's internal chart object, which they may change at any time.
(() => {
  function read() {
    const chart = window.TradingViewApi.activeChart();
    let info = chart.symbolExt();
    if (!(info.minmov && info.pricescale)) {
      // The live site leaves the price step out of symbolExt(), so read the main series.
      info = window.TradingViewApi._activeChartWidgetWV.value()._chartWidget.model().mainSeries().symbolInfo();
    }
    const tick = info.minmov / info.pricescale;
    const decimals = Math.max(0, Math.ceil(Math.log10(info.pricescale)));
    const round = (v) => +v.toFixed(decimals);
    const tools = chart.getAllShapes().filter((s) => /long_position|short_position|riskreward/i.test(s.name)).map((s) => {
      const shape = chart.getShapeById(s.id);
      const p = shape.getProperties();
      const side = /short/i.test(s.name) ? "Short" : "Long";
      const sign = side === "Long" ? 1 : -1;
      const { price: entry, time } = shape.getPoints()[0];
      return { id: String(s.id), time, side, symbol: info.name, entry: round(entry),
        stop: round(entry - sign * p.stopLevel * tick), target: round(entry + sign * p.profitLevel * tick),
        rr: +(p.profitLevel / p.stopLevel).toFixed(2) };
    }).filter((t) => [t.entry, t.stop, t.target, t.rr].every(Number.isFinite));
    return { symbol: info.name, tools };
  }
  // The candles the chart has loaded, as [time, high, low].
  function candles() {
    const bars = window.TradingViewApi._activeChartWidgetWV.value()._chartWidget.model().mainSeries().bars();
    const out = [];
    for (let i = bars.firstIndex(); i <= bars.lastIndex(); i++) {
      const v = bars.valueAt(i);
      if (v) out.push([v[0], v[2], v[3]]);
    }
    return out;
  }
  setInterval(() => {
    let data;
    try { data = read(); } catch (error) { data = { error: String(error) }; }
    try { data.bars = candles(); } catch { /* only the latest price is checked then */ }
    window.postMessage({ source: "trade-journal-page", ...data }, location.origin);
  }, 1500);
})();
