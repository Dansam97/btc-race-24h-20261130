// TrendCore + DeepDip Sleeve — BTC 24h race bot (btc-race-24h-20261130-0200).
//
// Design (tournament winner, backtested on the kit's frozen 24h dev window, 1,440 bars).
// The dev day is flat (+0.15% open to close) but choppy, with a few large hourly
// swings; frequent scalping loses to fees, so this bot trades rarely and rides the
// one or two real moves, plus a very selective dip sleeve for insurance trades.
//
//   CORE — regime trend follower. Long when the close holds above SMA(30) by 40 bps
//   for 3 consecutive closes; flat when it holds below SMA(30) by 40 bps for 3 closes.
//   Entry and exit are split into chunks, one order per bar: 10 buys of $100, then
//   sells of $110 until the core remainder is under $110, which is sold whole.
//   A full-size round trip pays ~26 bps in fee + slippage + impact as one order;
//   $100 slices pay only ~7.6 bps each in impact, so splitting is cheaper.
//   SLEEVE — deep-dip ladder on 3-bar returns. Buys one $100 lot on a 3-bar dip of
//   -35 bps or more (max 2 lots); sells one $110 lot on a 3-bar rally of +35 bps or
//   more. The threshold is wide on purpose: on this window the sleeve only fires on
//   genuine extremes, and it keeps the bot trading (guardrail: >= 1 trade) through
//   stretches where the trend core is flat.
//   Sells are $110, not $100: a $100 sell fills at ~$99.96 after the 2 bps slippage
//   + ~1.6 bps impact and is rejected as below the $100 minimum, while $110 always
//   clears it. A sell that empties the position is exempt from the minimum.
//
// Tournament (43 + 55 + 31 candidates on the dev window): the 4h-race winner clone
// lost -4.19 here, every mean-reversion sleeve alone lost, and every trend variant
// with a tight threshold lost to fees. The winning cluster is the rare-trend core
// (SMA30 +/-40 bps, one round trip, dev +19.46); the sleeve at +/-35 bps, max 2
// lots, keeps +16.90 of it while trading in 14 of 21 sliding 240-bar windows
// (the bare core only 11/21) and with the best mean window PnL (+0.57).
//
// Official local grade (kit grade-local, dev window): net PnL +16.90 USDC,
// 28 trades, max drawdown 1.61%, fees 1.29 USDC — dev gate passed, guardrails met.
// Sliding-window caveat: the +16.90 rests on one core round trip (bought the
// ~$58,640 dip, sold near ~$59,930); the median 240-bar window PnL is 0.00, so
// on an unseen 24h the bot most likely banks a small gain or sits near flat —
// it is a disciplined lottery ticket, not a proven edge.
//
// All arithmetic is deterministic (closes history + account state only; no clock,
// no environment, no Math.random), so the two grading runs produce identical
// action logs. Standard library only (node:readline via the vendored shim).

import { runBars, type OrderInput } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';
const MAX_SLIPPAGE_BPS = 100;

// USDC raw units (6 decimals): $100 = 100_000_000n, $110 = 110_000_000n.
const BUY_NOTIONAL = 100_000_000n;
const SELL_NOTIONAL = 110_000_000n;

// Core: SMA length, hysteresis (bps), confirming closes, entry chunks.
const CORE_LEN = 30;
const CORE_HYST_BPS = 40;
const CORE_CONFIRM = 3;
const CORE_CHUNKS = 10;

// Sleeve: 3-bar return thresholds (bps) and max open lots.
const SLEEVE_K = 3;
const SLEEVE_DIP_BPS = 35;
const SLEEVE_RALLY_BPS = 35;
const SLEEVE_MAX_LOTS = 2;

/** Quantity of cbBTC (qty_scale 8) worth `notional` USDC raw units at `closeRaw` (price_scale 5). */
function qtyFor(notional: bigint, closeRaw: bigint): bigint {
  return (notional * 10_000_000n) / closeRaw;
}

/** Simple moving average of the last `len` closes ending at index `i` (number prices, USDC). */
function sma(closes: number[], len: number, i: number): number | null {
  if (i < len - 1) return null;
  let sum = 0;
  for (let k = i - len + 1; k <= i; k++) sum += closes[k];
  return sum / len;
}

const closes: number[] = [];
let isLong = false;
let up = 0;
let down = 0;
let enterLeft = 0;
let exitLeft = 0;
let lots = 0;

await runBars({
  onBatch(state) {
    const closeRaw = state.close(SYMBOL);
    if (closeRaw === null) return [];
    const close = Number(closeRaw) / 1e5;
    closes.push(close);
    const i = closes.length - 1;

    // Warm-up batches exist only to build history: any order decided on one is
    // rejected, so record the close but do not advance signal state — otherwise
    // an entry signal fired during warm-up would consume the entry (enterLeft
    // counting down on rejected buys) while the bot holds nothing, and the first
    // real move of the scored window would be missed. On the dev window there
    // is no warm-up, so this never triggers there and the grade is unchanged.
    if (state.warmingUp) return [];

    const held = state.positions.get(SYMBOL)?.qty ?? 0n;
    const cash = state.cash;

    // Core regime signal on SMA(30) with 40 bps hysteresis, 3 confirming closes.
    const m = sma(closes, CORE_LEN, i);
    if (m !== null) {
      if (close > m * (1 + CORE_HYST_BPS / 10000)) { up++; down = 0; }
      else if (close < m * (1 - CORE_HYST_BPS / 10000)) { down++; up = 0; }
      else { up = 0; down = 0; }
      if (!isLong && up >= CORE_CONFIRM) { isLong = true; enterLeft = CORE_CHUNKS; }
      if (isLong && down >= CORE_CONFIRM) { isLong = false; exitLeft = CORE_CHUNKS; }
    }

    // Core entry: one $100 buy per bar until all chunks are in.
    if (enterLeft > 0 && isLong) {
      if (cash >= BUY_NOTIONAL) {
        enterLeft--;
        return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: BUY_NOTIONAL, max_slippage_bps: MAX_SLIPPAGE_BPS }];
      }
      enterLeft = 0;
    }

    // Core exit: $110 sells per bar; when the core remainder is under $110, sell it whole.
    if (exitLeft > 0 && !isLong) {
      const sleeveQty = qtyFor(BUY_NOTIONAL, closeRaw) * BigInt(lots);
      const coreHeld = held > sleeveQty ? held - sleeveQty : 0n;
      const coreNotional = (coreHeld * closeRaw) / 10_000_000n;
      if (coreNotional >= SELL_NOTIONAL) {
        exitLeft--;
        return [{ side: 'sell', symbol: SYMBOL, qty: qtyFor(SELL_NOTIONAL, closeRaw), max_slippage_bps: MAX_SLIPPAGE_BPS }];
      }
      exitLeft = 0;
      if (lots === 0 && coreHeld > 0n && held === coreHeld) {
        return [{ side: 'sell', symbol: SYMBOL, qty: coreHeld, max_slippage_bps: MAX_SLIPPAGE_BPS }];
      }
    }

    // Sleeve: deep-dip ladder on 3-bar returns, only while the core is not mid-trade.
    if (i >= SLEEVE_K) {
      const retK = close / closes[i - SLEEVE_K] - 1;
      if (retK >= SLEEVE_RALLY_BPS / 10000 && lots > 0) {
        const sellQty = qtyFor(SELL_NOTIONAL, closeRaw);
        if (held >= sellQty) {
          lots--;
          return [{ side: 'sell', symbol: SYMBOL, qty: sellQty, max_slippage_bps: MAX_SLIPPAGE_BPS }];
        }
      }
      if (retK <= -SLEEVE_DIP_BPS / 10000 && lots < SLEEVE_MAX_LOTS && cash >= BUY_NOTIONAL) {
        if (enterLeft === 0 && exitLeft === 0) {
          lots++;
          return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: BUY_NOTIONAL, max_slippage_bps: MAX_SLIPPAGE_BPS }];
        }
      }
    }

    return [] as OrderInput[];
  },
});
