import { runBars, type BarsState, type OrderInput } from './vendor/makefun-bars.ts';

// Split-Capital Trend Rider + Dip Harvester. Closed-bar signals only;
// execution and account updates belong to the next minute's open.
const ASSET = 'CBBTC';
const LOT = 100_000_000n; // $100 USDC, six decimal places.
const CORE_LIMIT = 7;
const DIP_LIMIT = 3;
const PERIOD = 60;
const ENTRY_BPS = 35;
const EXIT_BPS = 50;
const DIP_BPS = -2;
const BOUNCE_BPS = 14;
const HOLD_BARS = 45;
const CORE_INTERVAL = 2;
const MAX_SLIPPAGE = 200;

// A bounded ring keeps the SMA update constant-time, including warm-up.
const window: number[] = [];
let cursor = 0;
let sum = 0;
let previous: number | undefined;
let coreLots = 0;
let coreBoughtAt = -CORE_INTERVAL;
let coreSoldAt = -CORE_INTERVAL;
const dips: number[] = [];

// Reserve quantities and cash within the reply, since the sleeves share BTC.
// Sell proceeds cannot fund this reply's buys under the harness cash rule.
function makePlan(state: BarsState, close: bigint) {
  let spendable = state.cash;
  let remaining = state.positions.get(ASSET)?.qty ?? 0n;
  const orders: OrderInput[] = [];
  return {
    orders,
    cash: () => spendable,
    buy() {
      orders.push({
        symbol: ASSET, side: 'buy', notional_quote_units: LOT,
        max_slippage_bps: MAX_SLIPPAGE,
      });
      spendable -= LOT;
    },
    sell(): boolean {
      const worth = state.value(ASSET, remaining, close);
      if (remaining <= 0n || worth <= 0n) return false;
      // Ceiling division keeps a partial sell at or above $100. Use the
      // SDK's scaled valuation: quantity and price have different decimals.
      const amount = worth <= LOT
        ? remaining
        : (remaining * LOT + worth - 1n) / worth;
      orders.push({
        symbol: ASSET, side: 'sell', qty: amount,
        max_slippage_bps: MAX_SLIPPAGE,
      });
      remaining -= amount;
      return true;
    },
  };
}

await runBars({
  onBatch(state, batch): OrderInput[] {
    const candle = batch.bars.find(({ symbol }) => symbol === ASSET);
    if (!candle) return [];

    const price = Number(candle.c);
    const prior = previous;
    previous = price;
    if (window.length < PERIOD) {
      window.push(price);
    } else {
      sum -= window[cursor];
      window[cursor] = price;
      cursor = (cursor + 1) % PERIOD;
    }
    sum += price;
    if (state.warmingUp || window.length < PERIOD || prior === undefined) return [];

    const average = sum / PERIOD;
    const entering = price > average * (1 + ENTRY_BPS / 10_000);
    const exiting = price < average * (1 - EXIT_BPS / 10_000);
    const changeBps = (price - prior) / prior * 10_000;
    const plan = makePlan(state, BigInt(candle.c));

    // First, close at most the oldest dip slot on a bounce or 45-bar age.
    const oldest = dips[0];
    if (oldest !== undefined &&
        (changeBps >= BOUNCE_BPS || batch.seq - oldest >= HOLD_BARS)) {
      if (plan.sell()) dips.shift();
    }

    // Next, scale the trend sleeve. Buys and sells have separate clocks,
    // and the two trend branches are mutually exclusive for this candle.
    if (entering) {
      if (coreLots < CORE_LIMIT && batch.seq - coreBoughtAt >= CORE_INTERVAL && plan.cash() >= LOT) {
        plan.buy();
        coreLots += 1;
        coreBoughtAt = batch.seq;
      }
    } else if (exiting) {
      if (coreLots > 0 && batch.seq - coreSoldAt >= CORE_INTERVAL && plan.sell()) {
        coreLots -= 1;
        coreSoldAt = batch.seq;
      }
    }

    // Finally, open one dip slot only with cash above the core's reserve.
    const reserved = BigInt(CORE_LIMIT - coreLots) * LOT;
    if (!exiting && changeBps <= DIP_BPS && dips.length < DIP_LIMIT && plan.cash() - reserved >= LOT) {
      plan.buy();
      dips.push(batch.seq);
    }
    return plan.orders;
  },
});
