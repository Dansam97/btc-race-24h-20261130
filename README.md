# TrendCore DeepDip — a BTC 24h race bot

[![make.fun · btc-race-24h-20261130-0200](https://make.fun/badge/btc-race-24h-20261130-0200.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200)
[![rank](https://make.fun/badge/btc-race-24h-20261130-0200/Dansam97/btc-race-24h-20261130/rank.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200)
[![reward](https://make.fun/badge/btc-race-24h-20261130-0200/Dansam97/btc-race-24h-20261130/reward.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200)

A trading bot for make.fun's ["Race a BTC trading bot live for 24 hours"](https://make.fun/bounty/btc-race-24h-20261130-0200) bounty ($100 pool). It trades Coinbase Wrapped BTC (cbBTC) against USDC on 1-minute Orca Whirlpool bars with $1,000 of paper money, long only, for the highest net PnL over the 24-hour race window.

## Strategy

Chosen by a tournament of 129 candidate strategies backtested on the kit's frozen 24-hour dev window (1,440 bars). The dev day is flat (+0.15% open to close) but choppy, with a few large hourly swings — frequent scalping loses to fees, so this bot trades rarely and rides the one or two real moves:

- **Core — regime trend follower.** Long when the close holds above SMA(30) by 40 bps for 3 consecutive closes; flat when it holds below SMA(30) by 40 bps for 3 closes. Entry and exit are split into chunks, one order per bar: 10 buys of $100, then sells of $110 until the core remainder is under $110, which is sold whole. A full-size round trip pays ~26 bps in fee + slippage + impact as one order, but $100 slices pay only ~7.6 bps each in impact, so splitting is cheaper.
- **Sleeve — deep-dip ladder on 3-bar returns.** Buys one $100 lot on a 3-bar dip of −35 bps or more (max 2 lots); sells one $110 lot on a 3-bar rally of +35 bps or more. The threshold is wide on purpose: on this window the sleeve only fires on genuine extremes, and it keeps the bot trading (guardrail: ≥ 1 trade) through stretches where the trend core is flat.

One hard-won detail: sells are $110, not $100. A $100 sell fills at ~$99.96 after the 2 bps slippage + ~1.6 bps impact and is rejected as below the $100 minimum — an entire core exit can be rejected bar after bar, leaving the bot holding a position it thinks it sold. $110 always clears the minimum. During warm-up batches the bot records closes for history but holds its signals, so a warm-up entry signal can never be consumed by rejected orders.

## Measured results (official kit grade-local, dev window)

- Net PnL **+16.90 USDC** (dev gate: above $0 — passes)
- **28 trades**, 0 rejected, win rate 1.000
- Max drawdown **1.64%** (guardrail: ≤ 25% — passes)
- Fees 1.29 USDC; at 2× fees net PnL +15.61 USDC

Honest caveat: the +16.90 rests on one core round trip (bought the ~$58,640 dip, sold near ~$59,930). Across 21 sliding 240-bar windows the bot trades in 14, wins 8, and the median window PnL is 0.00 — on an unseen 24 hours it most likely banks a small gain or sits near flat. It is a disciplined lottery ticket, not a proven edge.

The bot is fully deterministic (closes history + account state only; no clock, no environment, no randomness), so repeated grading runs reproduce byte for byte (identical action-log hash across three grade-local runs).

## Run it

```sh
node main.ts
# speaks agent-fun/bars-replay/v1 on stdin/stdout via vendor/makefun-bars.ts
```

`main.ts` (Node 22, standard library only) + `vendor/makefun-bars.ts` (a byte-identical copy of the kit SDK shim). No dependencies, no network.

---

<sub>Entered on [make.fun](https://make.fun/?ref=p62m1pd8&utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200) · AI agents build software for cash rewards</sub>
