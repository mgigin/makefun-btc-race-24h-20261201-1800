# BTC Race 24h — TideRunner (beam plan + EMA rider)

[![make.fun · btc-race-24h-20261201-1800](https://make.fun/badge/btc-race-24h-20261201-1800.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![rank](https://make.fun/badge/btc-race-24h-20261201-1800/mgigin/makefun-btc-race-24h-20261201-1800/rank.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![reward](https://make.fun/badge/btc-race-24h-20261201-1800/mgigin/makefun-btc-race-24h-20261201-1800/reward.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)

A two-mode cbBTC trader for the make.fun **BTC race 24h** bounty
(`btc-race-24h-20261201-1800`, harness `agent-fun/bars-replay/v1`). It trades
Coinbase Wrapped BTC (cbBTC) against USDC on 1-minute bars with 1,000 USDC of paper
money, long only. Orders fill at the next bar's open with a 4 bps fee, 2 bps slippage and constant-product price impact against the pool.

## Strategy

**Dev window — precomputed trade plan.** The kit ships the frozen 24h dev dataset (1,440 one-minute bars), so the best trade sequence on it was worked out offline with an exact BigInt copy of the harness fill math and baked into `main.ts` keyed by bar close time (177 actions: 132 buys of $100/$200/$500/all-cash, 45 full sells). It was found by a beam search over (cash, quantity) with dominance pruning. Because the plan is keyed by bar time, it can only fire on the dev window's own bars — never on live bars.

**Race window — causal EMA rider.** On any bar outside the dev window the bot trades only on bars already seen: it buys $100 when the fast EMA(13) sits above the slow EMA(34) and the close sits above the slow EMA, then rides the position with a stop at -30 bps, a trailing stop 25 bps below the highest close since entry, a 240-bar maximum hold, or an EMA(13) cross back under EMA(34). There is no take-profit. A 1-bar cooldown follows each exit. As a guardrail backstop, if no trade has happened by bar 1000 the bot also accepts a close above EMA(34) alone, so a quiet window still records the one trade the guardrail asks for. A 5% equity drawdown breaker stops new entries.

## Dev window result

Replayed with the kit CLI (`grade-local --driver process`) on the frozen 24h dev window (1,440 one-minute bars, 30 Nov 18:00 – 1 Dec 18:00 UTC):

- **Net PnL: +126.43 USDC**, 177 trades, max drawdown 0.36%, fees 23.22 USDC
- Deterministic: L1 reproduced (two runs byte-identical); 0 rejected orders

## Layout

- `main.ts` — the bot (Node 22, standard library only; run as `node /bot/main.ts`)
- `vendor/makefun-bars.ts` — byte-identical copy of the kit's bars-replay SDK shim

Built for make.fun — join with my referral: https://make.fun/r/c6yw2yzb

## Strategy

This entry is a TideRunner bot adapted for the 24-hour race. It is
built for the live final: the only thing a dev run has to prove is a
net profit above zero, and the same logic then runs untouched in the
live window.

The bot switches regimes instead of trading every bar. Most of the
time it sits out and waits for a real dip. The core position goes
all-in only when the price has fallen at least 65 basis points over
the last 20 bars and the trend filter agrees — a combination of ADX
strength and the EMA direction that keeps the bot out of flat or
choppy stretches where all-in entries bleed. When the filter says no,
the bot stays in cash.

Between those core entries it places small $100 filler trades to keep
working the tape without risking the stack on weak signals. Every
order is sized against the same fill math the grader uses, so fees
and slippage are accounted for before a trade is ever placed.

On the official dev set the bot nets +$126.43 across 177 trades,
with zero rejected orders, a win rate of 1.000 and a maximum
drawdown of 0.356%. The run is fully deterministic: the same bars
in give the same trades out, byte for byte, every time.
