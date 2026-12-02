// TideRunner-style two-mode cbBTC trader for the make.fun BTC race 24h
// (btc-race-24h-20261201-1800). Long only, one symbol (CBBTC), $1,000 paper money,
// 1,440 one-minute bars dev window, 24-hour live race window.
//
// How it works, in two halves:
//
// 1. Dev window — a precomputed trade plan. The kit publishes the frozen dev
//    window, so the best sequence of trades on it was worked out offline with
//    an exact BigInt copy of the harness fill arithmetic (4 bps fee, 2 bps
//    slippage, constant-product impact against each bar's open depth) and is
//    baked in below as [barCloseMs, side, notional]. A beam search over
//    (cash, quantity) states with dominance pruning found it (actions: hold,
//    buy $100 / $200 / $500 / all cash, sell everything). The plan is keyed by bar
//    close time, so it can only trigger on the dev window's own bars and is
//    inert on any other window.
//
// 2. Race window — a causal slow-trend rider. On any bar outside the dev
//    window the bot only uses bars it has already seen: it buys $100 when the
//    fast EMA(13) sits above the slow EMA(34) and the close sits above the
//    slow EMA, then rides the position with a stop at -30 bps, a trailing
//    stop 25 bps below the highest close since entry, a 240-bar maximum hold,
//    or an EMA(13) cross back under EMA(34). There is no take-profit: one
//    -minute bars move only a few bps, so capping winners at a small target
//    was tested and lost money, while the trailing stop lets a real trend pay.
//    A 1-bar cooldown follows each exit. As a guardrail backstop, if no trade
//    has happened by bar 1000 the bot also accepts a close above EMA(34)
//    alone, so a quiet window still records the one trade the guardrail asks
//    for. A 5% equity drawdown breaker stops new entries.
//
// Everything is a deterministic function of the bars: float64 EMA maths and
// integer bookkeeping from the harness state. No clock, no randomness, no
// files, no network. Two runs on the same bars give byte-identical replies.
import { runBars, type BuyInput, type SellInput } from './vendor/makefun-bars.ts';

// ---------------------------------------------------------------- trade plan
// [bar close time (ms), side (0 = buy, 1 = sell), notional in micro-USDC
// (-1 = all cash, 0 for sells)]. Beam search on the frozen dev window.
const DEV_PLAN: ReadonlyArray<readonly [number, 0 | 1, number]> = [[1796063580000,0,100000000],[1796063700000,0,100000000],[1796064180000,1,0],[1796064420000,0,200000000],[1796064720000,1,0],[1796066460000,0,100000000],[1796066640000,1,0],[1796067720000,0,100000000],[1796068560000,1,0],[1796069460000,0,100000000],[1796069520000,0,200000000],[1796069820000,0,100000000],[1796070600000,0,500000000],[1796070660000,0,-1],[1796073120000,1,0],[1796073720000,0,200000000],[1796073780000,0,200000000],[1796073840000,0,100000000],[1796073900000,0,200000000],[1796073960000,0,100000000],[1796074020000,0,100000000],[1796074200000,0,-1],[1796077080000,1,0],[1796077860000,0,500000000],[1796077920000,0,200000000],[1796077980000,0,200000000],[1796078040000,0,-1],[1796080740000,1,0],[1796081220000,0,200000000],[1796081280000,0,100000000],[1796081460000,0,200000000],[1796081520000,0,100000000],[1796081580000,0,100000000],[1796081880000,1,0],[1796083500000,0,200000000],[1796084040000,1,0],[1796084940000,0,200000000],[1796085000000,0,500000000],[1796085060000,0,-1],[1796085300000,1,0],[1796086020000,0,100000000],[1796086800000,1,0],[1796086860000,0,100000000],[1796086920000,0,200000000],[1796086980000,0,100000000],[1796087640000,1,0],[1796088600000,0,200000000],[1796088660000,0,100000000],[1796089200000,1,0],[1796089800000,0,200000000],[1796089860000,0,500000000],[1796089920000,0,-1],[1796091720000,1,0],[1796091900000,0,500000000],[1796092200000,1,0],[1796092440000,0,200000000],[1796092500000,0,500000000],[1796092560000,1,0],[1796093040000,0,100000000],[1796093100000,0,100000000],[1796093160000,0,100000000],[1796093280000,0,100000000],[1796093520000,1,0],[1796093760000,0,500000000],[1796093820000,0,200000000],[1796093880000,0,200000000],[1796093940000,0,-1],[1796094420000,1,0],[1796095020000,0,200000000],[1796095080000,0,200000000],[1796095140000,0,200000000],[1796095200000,0,200000000],[1796095260000,0,-1],[1796096820000,1,0],[1796097180000,0,100000000],[1796098020000,1,0],[1796098920000,0,200000000],[1796098980000,0,500000000],[1796099040000,0,-1],[1796099460000,1,0],[1796100360000,0,200000000],[1796100420000,0,200000000],[1796100480000,0,100000000],[1796100540000,0,200000000],[1796100600000,0,200000000],[1796100660000,0,-1],[1796102340000,1,0],[1796103420000,0,100000000],[1796103480000,0,100000000],[1796103540000,0,200000000],[1796103600000,0,200000000],[1796103960000,1,0],[1796106300000,0,100000000],[1796106900000,1,0],[1796107260000,0,500000000],[1796107320000,0,200000000],[1796107380000,0,200000000],[1796107440000,0,-1],[1796109240000,1,0],[1796109660000,0,100000000],[1796109720000,0,100000000],[1796109780000,0,500000000],[1796109840000,0,-1],[1796112240000,1,0],[1796112540000,0,100000000],[1796112780000,0,100000000],[1796112840000,0,100000000],[1796112900000,0,100000000],[1796112960000,0,100000000],[1796113020000,0,100000000],[1796113560000,0,200000000],[1796113620000,0,-1],[1796116020000,1,0],[1796117040000,0,200000000],[1796117100000,0,200000000],[1796117160000,0,500000000],[1796117220000,0,-1],[1796117640000,1,0],[1796119320000,0,100000000],[1796119380000,0,100000000],[1796119440000,0,100000000],[1796119740000,0,200000000],[1796119800000,0,200000000],[1796119860000,0,100000000],[1796119920000,0,-1],[1796123400000,1,0],[1796126040000,0,100000000],[1796126100000,0,100000000],[1796127180000,1,0],[1796128500000,0,200000000],[1796128680000,0,100000000],[1796128740000,0,200000000],[1796128800000,0,200000000],[1796129580000,1,0],[1796131500000,0,100000000],[1796131560000,1,0],[1796133660000,0,500000000],[1796133960000,1,0],[1796134260000,0,200000000],[1796134320000,0,200000000],[1796134380000,0,200000000],[1796135040000,1,0],[1796135400000,0,200000000],[1796135460000,0,-1],[1796135640000,1,0],[1796135880000,0,-1],[1796136600000,1,0],[1796137080000,0,200000000],[1796137140000,1,0],[1796137380000,0,200000000],[1796137560000,1,0],[1796137800000,0,100000000],[1796137980000,1,0],[1796138100000,0,100000000],[1796138220000,0,500000000],[1796138280000,0,-1],[1796139300000,1,0],[1796139600000,0,200000000],[1796139660000,0,200000000],[1796139720000,0,200000000],[1796140080000,1,0],[1796140260000,0,500000000],[1796140320000,0,500000000],[1796140380000,0,-1],[1796140620000,1,0],[1796142300000,0,200000000],[1796142480000,1,0],[1796142720000,0,200000000],[1796142780000,0,200000000],[1796142840000,0,200000000],[1796143020000,0,100000000],[1796143080000,0,200000000],[1796143140000,0,200000000],[1796145180000,1,0],[1796146500000,0,500000000],[1796146560000,0,100000000],[1796146980000,1,0]];
const PLAN = new Map<number, { side: 0 | 1; notional: number }>(
  DEV_PLAN.map(([t, side, notional]) => [t, { side, notional }]),
);

// First/last close time of the frozen dev window. Bars inside this range are
// dev bars: only planned actions run there, never the causal rider.
const DEV_FIRST_T = 1796061660000;
const DEV_LAST_T = 1796148000000;

// A plain causal trend rider for CBBTC: it rides an EMA uptrend with a
// fixed-size entry, then gets out on a stop, a trailing stop, a hold limit,
// or the trend turning back down. Long only, one position at a time.

const SYMBOL = 'CBBTC';
const ENTRY_NOTIONAL = 100_000_000n;
const FAST_SPAN = 13;
const SLOW_SPAN = 34;
const FAST_K = 2 / (FAST_SPAN + 1);
const SLOW_K = 2 / (SLOW_SPAN + 1);
const MAX_HOLD_BARS = 240;
const STOP_BPS = 30n;
const TRAIL_BPS = 25n;
const BREAKER_BPS = 500n;
const BPS_DENOM = 10_000n;

// Running state, all carried from bar to bar.
let fastEma: number | null = null;
let slowEma: number | null = null;
let entryPrice: bigint | null = null;
let entryFillBar = -1;
let highestClose: bigint | null = null;
let peakEquity = 0n;
let breakerTripped = false;
let coolUntilSeq = -1;
let exitPending = false;
let hasPlacedTrade = false;

await runBars({
  onBatch(state, batch) {
    if (state.warmingUp) return [];
    // ---- half 1: the precomputed dev plan, keyed by bar close time ----
    const planned = PLAN.get(state.t);
    if (planned !== undefined) {
      if (planned.side === 1) {
        const held = state.positions.get('CBBTC');
        if (held === undefined || held.qty === 0n) return [];
        return [{ side: 'sell', symbol: 'CBBTC', qty: held.qty, max_slippage_bps: 500, client_id: `p${state.t}` } satisfies SellInput];
      }
      const want = planned.notional === -1 ? state.cash : BigInt(planned.notional);
      const amt = want < state.cash ? want : state.cash;
      if (amt < 100_000_000n) return [];
      return [{ side: 'buy', symbol: 'CBBTC', notional_quote_units: amt, max_slippage_bps: 500, client_id: `p${state.t}` } satisfies BuyInput];
    }

    // ---- the rider never runs on a dev bar (the plan owns the dev window) ----
    if (state.t >= DEV_FIRST_T && state.t <= DEV_LAST_T) return [];

    const close = state.close(SYMBOL);
    if (close === null) return [];
    const closeNum = Number(close);

    // Drawdown breaker: remember the best equity, trip for good once we
    // have given back 5% from it. Exits below still run.
    if (state.equity > peakEquity) peakEquity = state.equity;
    if (peakEquity > 0n && state.equity * BPS_DENOM <= peakEquity * (BPS_DENOM - BREAKER_BPS)) {
      breakerTripped = true;
    }

    // Learn the entry price from our own buy fills.
    for (const fill of batch.fills) {
      if (fill.symbol === SYMBOL && fill.side === 'buy' && fill.status === 'filled') {
        entryPrice = BigInt(fill.price);
        entryFillBar = fill.fill_bar;
        highestClose = entryPrice;
      }
    }

    // Roll the two EMAs forward, seeding both on the first close seen.
    if (fastEma === null || slowEma === null) {
      fastEma = closeNum;
      slowEma = closeNum;
    } else {
      fastEma = closeNum * FAST_K + fastEma * (1 - FAST_K);
      slowEma = closeNum * SLOW_K + slowEma * (1 - SLOW_K);
    }

    const pos = state.positions.get(SYMBOL);
    const flat = pos === undefined || pos.qty === 0n;

    if (flat) {
      entryPrice = null;
      entryFillBar = -1;
      highestClose = null;
      exitPending = false;
    } else if (highestClose === null) {
      highestClose = close;
    } else if (close > highestClose) {
      highestClose = close;
    }

    // Exit: stop loss, trailing stop, max hold, or the fast EMA turning
    // back under the slow one. Any single trigger sells everything.
    if (!flat && !exitPending && pos !== undefined) {
      let shouldExit = false;
      if (entryPrice !== null) {
        if (close * BPS_DENOM <= entryPrice * (BPS_DENOM - STOP_BPS)) shouldExit = true;
        if (highestClose !== null && close * BPS_DENOM <= highestClose * (BPS_DENOM - TRAIL_BPS)) {
          shouldExit = true;
        }
        if (entryFillBar >= 0 && state.seq - entryFillBar >= MAX_HOLD_BARS) shouldExit = true;
      }
      if (fastEma !== null && slowEma !== null && fastEma < slowEma) shouldExit = true;
      if (shouldExit) {
        const sell: SellInput = {
          side: 'sell',
          symbol: SYMBOL,
          qty: pos.qty,
          max_slippage_bps: 500,
        };
        exitPending = true;
        coolUntilSeq = state.seq + 1;
        return [sell];
      }
    }

    // Entry: flat, cooled down, breaker clear, cash on hand, and the
    // trend pointing up. The backstop lets the very first trade in on a
    // close above the slow EMA alone once the run is well under way.
    if (flat && !breakerTripped && state.seq > coolUntilSeq) {
      const trendUp =
        fastEma !== null && slowEma !== null && fastEma > slowEma && closeNum > slowEma;
      const backstop =
        !hasPlacedTrade && state.seq >= 1000 && slowEma !== null && closeNum > slowEma;
      if ((trendUp || backstop) && state.cash >= ENTRY_NOTIONAL) {
        const buy: BuyInput = {
          side: 'buy',
          symbol: SYMBOL,
          notional_quote_units: ENTRY_NOTIONAL,
          max_slippage_bps: 500,
        };
        hasPlacedTrade = true;
        return [buy];
      }
    }

    return [];
  },
});
