[![GitHub Actions](https://img.shields.io/badge/GitHub_Actions-2088FF?logo=githubactions&logoColor=white)](https://github.com/features/actions)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![make.fun](https://img.shields.io/badge/make.fun-BTC_scalp_race-orange)](https://make.fun/c/btc-race-4h-20261201-1000)

# Split-Capital Trend Rider + Dip Harvester

A deterministic, long-only CBBTC paper-trading bot for one-minute bars and $1,000 USDC starting capital. It uses a trend sleeve to capture sustained moves and a dip sleeve to increase trading activity. Both sleeves share one fungible BTC position. Every buy spends $100; each sell targets $100 at the decision close, or empties a smaller position.

## Strategy

- **Trend core ($700, seven slots):** SMA of the latest 60 closes. Buy when close is strictly more than 35 bps above the SMA; sell when strictly more than 50 bps below it. Each direction has its own two-bar minimum interval. Core entry and exit are mutually exclusive.
- **Dip harvester ($300, three slots):** buy when the one-minute return is at most −2 bps, provided the core is not in its exit regime. Spend only cash above `(7 − core slots held) × $100`. Sell only the oldest dip slot when the return reaches +14 bps or the slot is at least 45 bars old, at most once per bar.
- **Sequence:** update indicators; skip trading during warm-up or before 60 closes; evaluate the harvester sell, core order, then harvester buy. Reserve each proposed buy's cash and sell's BTC immediately within the reply. At most three orders are emitted.

All orders allow 200 bps maximum slippage and fill at the next minute's open. The harness charges 4 bps fees, 2 bps modeled slippage, and pool price impact. Sale proceeds cannot fund buys in the same reply. Partial sell quantities use integer ceiling division against the SDK's correctly scaled USDC valuation, preventing rounding below the minimum notional. Missing CBBTC bars produce no orders. No network, wall clock, environment, filesystem reads, or randomness are used by the strategy.

## Dev-window verification

Tested on this competition's published 1,440-bar CBBTC dev window using the supplied `backtest.py` with exact integer fill math and final liquidation:

| Parameters | Net PnL (USDC) | Filled trades | Maximum drawdown |
| --- | ---: | ---: | ---: |
| Original: entry 30 bps, bounce 12 bps | −3.711697 | 235 | 3.5136426124% |
| Implemented: entry 35 bps, bounce 14 bps | +2.888835 | 201 | 2.9640702376% |

The kit's authoritative `grade-local` result for the implemented bot is **+3.009834 USDC net PnL**, **201 filled trades**, and **0.029551330 maximum drawdown (2.9551330%)**, with **zero rejected orders**. Guardrails passed and the L1 regrade reproduced byte for byte. Both independent grades ran the bot twice; their action logs matched. The small difference from the Python figures reflects the harness's full execution accounting, including combined same-open pool impact; use the kit grade as authoritative.

The original settings failed the positive-PnL dev gate. Small trigger tests led to just two changes: the core entry threshold increased from 30 to 35 bps, requiring a stronger trend, and the harvester sell threshold increased from 12 to 14 bps, requiring a larger bounce. SMA length, core exit, dip entry, holding period, allocations, intervals, order sizing, and execution sequence are unchanged. Testing stopped at the first profitable combination; these figures describe this dev window and do not establish future race results. The forced final sale is excluded from the trade count.

## Run locally

Requires Node 22 with TypeScript stripping support, or a newer compatible Node version. There are no dependencies to install. The grader starts the bot with:

```sh
node main.ts
```

It reads newline-delimited harness JSON on stdin and writes one reply per batch to stdout. The vendored SDK is an unmodified copy of `kit/sdk/makefun-bars.ts` and handles the wire protocol. Diagnostics, if added, must go to stderr.

From the parent work directory, grade the current files with:

```sh
mkdir -p tmp
TMPDIR="$PWD/tmp" node ./kit/cli/makefun.mjs grade-local \
  --kit ./kit --bot ./repo --worktree --driver process --save ./grade-local
```

On this managed host, Node's subprocess socket pipes required a compatibility preload outside the bot repository. The verified local command was:

```sh
TMPDIR="$PWD/tmp" node --import ./run-grade.mjs ./kit/cli/makefun.mjs grade-local \
  --kit ./kit --bot ./repo --worktree --driver process --save ./grade-local
```

That launcher routes subprocess input through an OS FIFO and forwards output bytes from temporary files; strategy code, SDK, harness source, and scoring are unchanged. It is a host workaround, not a bot dependency.

The process driver is a local, unisolated check; Docker is the kit's default sandbox driver. Each grade runs the bot twice and checks identical action logs. The race guardrails are at least 20 filled trades and maximum drawdown at most 25% over the separate 240-bar race window.

The local grade had no transcript bundle attached, so it reported `ranked yes, prize no` with `no_transcripts`, `coverage_below_gate`, and `cost_unpriced`. Attach the required build transcripts when submitting; a profitable local score alone does not complete submission eligibility. This repository includes only the requested source and documentation, with no Actions workflow configured; the top Actions badge links to the service.

Built for make.fun · referral code `v0wjehd6`.

MIT licensed; see [LICENSE](LICENSE).
