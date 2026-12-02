# PTC Chart

<p>
  <img alt="forex, 5m and 15m" src="https://img.shields.io/badge/forex-5m%20%2F%2015m-ff2d8f?labelColor=30363d">
  <img alt="limit entry, SL and TP" src="https://img.shields.io/badge/levels-entry%20%C2%B7%20SL%20%C2%B7%20TP-2ea043?labelColor=30363d">
  <img alt="twelve pairs" src="https://img.shields.io/badge/pairs-12-1f6feb?labelColor=30363d">
  <img alt="no build step" src="https://img.shields.io/badge/build-none-8957e5?labelColor=30363d">
  <br>
  <img alt="no API key" src="https://img.shields.io/badge/key-none-3fb950?labelColor=30363d">
  <img alt="sample data offline" src="https://img.shields.io/badge/offline-sample%20data-e3b341?labelColor=30363d">
  <img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2ea043?labelColor=30363d">
  <img alt="price, free" src="https://img.shields.io/badge/price-free-2ea043?labelColor=30363d">
</p>

**One forex chart, twelve pairs, and a limit order already worked out.** Pick a pair, read the entry, the stop and the target, copy the ticket.

<h3 align="center">
  <a href="https://moonspiid.github.io/ptc-chart/">▶️ Open the app</a>
</h3>

<p align="center">
  No account, no install, no build step, no server, no API key — one HTML file that runs in the browser.
  <br>
  Works the same on a phone and on a desktop.
</p>

## Contents

- [Why](#why)
- [Features](#features)
- [Quick start](#quick-start)
- [What the panel shows](#what-the-panel-shows)
- [How it works](#how-it-works)
- [Good to know](#good-to-know)
- [Support this project](#support-this-project)
- [License](#license)

## Why

A limit order needs three numbers, and none of them should be guessed: where you get in, where you are wrong, and where you take profit. Doing that by hand on every pair means an EMA here, an ATR there, and a stop that drifts because you were in a hurry. This page computes all three from the candles on screen and puts them in buttons you can copy.

## Features

- **Twelve pairs, one selector** — EUR/USD, GBP/USD, USD/JPY, USD/CHF, AUD/USD, USD/CAD, NZD/USD, EUR/GBP, EUR/JPY, GBP/JPY and XAU/USD, on 5 or 15 minute candles.
- **A limit entry, not a market call** — the entry sits at the EMA 20, at least 0.25x ATR away from the current price, on the trend's side; the stop is 1.5x ATR on the other side and the target is 2R.
- **Click any number to copy it** — entry, stop and target each copy with one tap, and **Copy order ticket** puts the whole thing on the clipboard as six plain lines.
- **Live or sample, never an empty chart** — candles come from biquote.io; if the feed is blocked or offline, a deterministic series seeded by pair and timeframe fills in, and the pill in the header says `live feed` or `sample (feed offline)`.
- **Refreshes itself** — every 15 seconds while the tab is visible, with the chart following the live edge unless you have scrolled back. The **Refresh** button is there for now.
- **Levels drawn on the candles** — dashed entry, dotted stop and target lines with their prices on the right axis.
- **Panel you can hide** — the ⬜ button collapses the levels sidebar; on a phone the panel moves below the chart instead.
- **Dark by default** — tabular numerals, coloured green/red for direction, no theme switch to fiddle with.

## Quick start

1. Open **[the online version](https://moonspiid.github.io/ptc-chart/)** (or `index.html` from this repository; double-clicking the file works).
2. Pick a pair and **5 min** or **15 min** at the top.
3. Read the **Levels** block: click the entry, SL or TP value to copy it, or hit **Copy order ticket** for all of them at once.

No key, no sign-in, nothing to configure. The pair and its last close are kept in `localStorage`, so the page reopens where you left it.

## What the panel shows

| Field | Meaning |
| --- | --- |
| Limit entry (buy / sell) | The EMA 20, pulled 0.25x ATR away from price in the trend's direction |
| Stop loss (SL) | 1.5x ATR beyond the entry |
| Take profit (TP) | 2x the distance to the stop (1:2) |
| Last price / Change | Latest close and the % move across the visible candles |
| Trend (EMA 20) | Price above or below the 20-period EMA: bullish or bearish |
| Risk / R:R | Distance from entry to stop, in pips, and the fixed 1:2 ratio |
| Limit validity | Roughly 30 bars before the setup is stale |
| Backtest (gold) | Static reference result for gold M5/M15 over 60 days and H1 over 2 years |
| ATR 14 | Average true range in pips, the unit the stop is built from |
| 40-bar range | Highest high and lowest low of the last 40 candles |

## How it works

`index.html` is the whole app: markup, CSS and one `<script>` block. The only external piece is the Lightweight Charts library from unpkg; there is no framework and nothing to compile.

- `GET https://biquote.io/api/SYMBOL/ohlc?interval=5m&limit=300` returns the candles; they are de-duplicated, checked for finite values and sorted by time.
- `analyse()` walks the closes for the EMA 20 and the last 14 candles for the ATR, takes the 40-bar high/low, and derives entry, stop and target from them.
- The three levels are drawn as price lines on the candle series, and the panel is rendered from the same object, so chart and numbers cannot disagree.
- If the request fails, a seeded generator rebuilds a plausible series around the last close stored in `localStorage`; the page says so instead of pretending it is live.
- Everything else is browser APIs: `fetch`, `localStorage`, `navigator.clipboard` with a `textarea` fallback.

## Good to know

- These are computed levels, not signals and not financial advice. Nothing here knows your account size or your risk.
- biquote.io is a free public endpoint: it can rate-limit, change shape or block browser requests. When it does, you get sample data, clearly labelled.
- The sample series is a seeded random walk, not market history. It exists so the page and the maths still work offline.
- The backtest row is a fixed reference figure for gold, not a live backtest of the pair you are looking at.
- The first load needs a network connection for the chart library on the CDN.

## Support this project

The page is free, has no account, no ads and no tracking, and there is no paid tier to upsell. If it saves you time at the chart, a donation pays for the hours behind it and the next features.

**Donate in USDT →** one crypto address, no card, no account, no payment processor in between.

<p align="center">
  <img src="donate-usdt-qr.png" alt="QR code of the EVM donation address" width="200">
  <br>
  <sub>Scan with any wallet app</sub>
</p>

```
0xA2700896E16BE762467D458F2b45260f8FAC9F3e
```

This is a plain EVM address, so **the same address works on every EVM network**. Send USDT on whichever one suits you:

| Network | Token |
| --- | --- |
| BNB Smart Chain (BEP20) | USDT |
| Ethereum (ERC20) | USDT |
| Polygon | USDT |
| Arbitrum One | USDT |
| Base | USDT |
| Optimism | USDT |

Two rules: send **USDT only** (another token sent to this address cannot be recovered), and keep a little of the network's own coin (BNB, ETH, POL) in your wallet to pay the transfer fee. A non-EVM network such as Tron (TRC20) uses a different address format, so nothing sent there reaches this one.

## License

[MIT](LICENSE) © 2026 moonspiid — use it, modify it, ship it.
