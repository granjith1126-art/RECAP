# Recap for TradingView

A trading journal that works on top of TradingView in Chrome. Works on Windows and Mac (Chrome, Edge, Brave).

- Draw a Long or Short Position tool on a chart and a popup asks if you want to journal it (entry, stop, target, R and a chart screenshot are filled in).
- Auto tracking marks wins and losses when price hits your target or stop.
- Prop and live accounts: drawdown types, payouts, deposits and withdrawals, daily and max loss limits, optional lockout.
- Dashboard, calendar, sessions, analytics, achievements and a weekly share card.

Your data stays in your own browser. Nothing is sent anywhere.

## Install (Windows and Mac)

1. Click the green **Code** button on this page, then **Download ZIP**.
2. Unzip it and put the folder somewhere you will keep it (Chrome reads it from there, so do not move or delete it).
3. Open Chrome and go to `chrome://extensions`.
4. Turn on **Developer mode** (top right).
5. Click **Load unpacked** and choose the unzipped folder (the one that contains `manifest.json`).
6. Open a TradingView chart. If it was already open, refresh it.
7. Click the Recap icon (puzzle piece menu, then pin Recap) and add your first account.

Chrome may show a "Disable developer mode extensions" message when it starts. You can dismiss it.

## Update

Download the ZIP again, replace the old folder's files with the new ones (keep the same folder name and location so your saved trades stay), then open `chrome://extensions`, click the reload icon on Recap and refresh your TradingView tab.

## Good to know

- Works in the browser version of TradingView, not the TradingView desktop app.
- The lockout only closes TradingView tabs in the browser that has Recap.
- It reads TradingView's page to find your position tools, so a TradingView change can break it. Open an issue if something stops working.
- Needs access to all sites only because Chrome requires that to take chart screenshots. Its scripts run only on tradingview.com.
- Not affiliated with TradingView. Not financial advice.
