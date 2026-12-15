// Capital-guard dip scalper for the Pump.fun 6H paper sprint (net_pnl).
//
// Idea: most fresh pump.fun curves are bundled launches that get dumped in their
// first slots, and the house baseline is simply holding cash (0 PnL). To beat
// cash we do not need heroics — we need a small number of well-filtered trades
// whose winners are banked fast and whose losers are cut before they bleed.
//
// Entry (all must hold):
//   - curve age 200..350 slots (survived the launch dump, still young)
//   - real SOL reserve >= 3 SOL (somebody real is in, exit liquidity exists)
//   - price pulled back 6%..15% from its early virtual-reserve high
//   - net inflow >= 1.5 SOL with >= 10 buys and >= 7 distinct buyers
//   - creator has not sold, curve not complete, never traded this mint before
// Sizing: 0.04 SOL per position, at most 3 open, one new entry per batch,
// capped by the harness max-buy rule. Total exposure stays tiny vs 10 SOL.
// Exits (first that fires, sell everything):
//   - creator sells or curve completes
//   - take profit +12% net of curve fee, hard stop -8%
//   - trailing stop: armed at +6%, exits 3.5% below the best mark
//   - time stop after 70 slots held
// Deterministic: no clock, no randomness, no environment reads.

import type { Batch, Bot, BotState, OrderInput, Pubkey } from './vendor/makefun-bot.ts';

const SOL = 1_000_000_000n;
const STAKE = 40_000_000n; // 0.04 SOL
const MAX_POSITIONS = 3;
const MIN_AGE = 200;
const MAX_AGE = 350;
const MIN_REAL = 3n * SOL; // 3 SOL
const MIN_NET_INFLOW = (15n * SOL) / 10n; // 1.5 SOL
const MIN_BUYS = 10;
const MIN_BUYERS = 7;
const PULLBACK_MIN_BPS = 600n;
const PULLBACK_MAX_BPS = 1500n;
const TAKE_PROFIT_BPS = 1200n;
const STOP_LOSS_BPS = -800n;
const TRAIL_ARM_BPS = 600n;
const TRAIL_GAP_BPS = 350n;
const MAX_HOLD_SLOTS = 70;
const FEE_KEEP_BPS = 9875n; // value after ~1.25% curve fee

interface Track {
  createdSlot: number;
  creator: string | null;
  creatorSold: boolean;
  complete: boolean;
  peakVirtualQuote: bigint;
  buys: number;
  buyers: Set<string>;
  netInflow: bigint;
}

interface Held {
  entrySlot: number;
  bestGainBps: bigint;
}

export function createStrategy(): Bot {
  const tracks = new Map<Pubkey, Track>();
  const held = new Map<Pubkey, Held>();
  const traded = new Set<Pubkey>();

  function track(mint: Pubkey, slot: number): Track {
    let t = tracks.get(mint);
    if (!t) {
      t = {
        createdSlot: slot,
        creator: null,
        creatorSold: false,
        complete: false,
        peakVirtualQuote: 0n,
        buys: 0,
        buyers: new Set<string>(),
        netInflow: 0n,
      };
      tracks.set(mint, t);
    }
    return t;
  }

  function gainBps(state: BotState, mint: Pubkey): bigint | null {
    const pos = state.positions.get(mint);
    const curve = state.curves.get(mint);
    if (!pos || !curve || pos.token_amount === 0n || pos.cost_lamports === 0n) return null;
    const gross = (pos.token_amount * curve.virtual_quote_reserves) /
      (curve.virtual_token_reserves + pos.token_amount);
    const net = (gross * FEE_KEEP_BPS) / 10_000n;
    return ((net - pos.cost_lamports) * 10_000n) / pos.cost_lamports;
  }

  return {
    onBatch(state: BotState, batch: Batch): OrderInput[] {
      const slot = batch.slot;
      for (const ev of batch.events) {
        if (ev.event === 'CreateEvent') {
          const t = track(ev.mint, ev.slot);
          t.createdSlot = ev.slot;
          t.creator = ev.creator;
          const vq = BigInt(ev.virtual_quote_reserves);
          if (vq > t.peakVirtualQuote) t.peakVirtualQuote = vq;
        } else if (ev.event === 'TradeEvent') {
          const t = track(ev.mint, ev.slot);
          const vq = BigInt(ev.virtual_quote_reserves);
          if (vq > t.peakVirtualQuote) t.peakVirtualQuote = vq;
          const amount = BigInt(ev.quote_amount);
          if (ev.is_buy) {
            t.buys += 1;
            t.buyers.add(ev.user);
            t.netInflow += amount;
          } else {
            t.netInflow -= amount;
            if (t.creator !== null && ev.user === t.creator) t.creatorSold = true;
          }
        } else if (ev.event === 'CompleteEvent') {
          track(ev.mint, ev.slot).complete = true;
        }
      }

      const orders: OrderInput[] = [];
      const orderCap = state.hello.caps.max_orders_per_batch;
      const pendingSell = new Set<Pubkey>();
      const pendingBuy = new Set<Pubkey>();
      for (const p of state.pending.values()) {
        if (p.order.side === 'sell') pendingSell.add(p.order.mint);
        else pendingBuy.add(p.order.mint);
      }

      // Exits first: protecting capital outranks finding new entries.
      for (const [mint, pos] of state.positions) {
        if (orders.length >= orderCap) break;
        if (pendingSell.has(mint)) continue;
        const t = tracks.get(mint);
        const curve = state.curves.get(mint);
        const h = held.get(mint) ?? { entrySlot: slot, bestGainBps: -100_000n };
        held.set(mint, h);
        const gain = gainBps(state, mint);
        if (gain !== null && gain > h.bestGainBps) h.bestGainBps = gain;

        let exit = false;
        if (t?.creatorSold || t?.complete || curve?.complete) exit = true;
        else if (slot - h.entrySlot > MAX_HOLD_SLOTS) exit = true;
        else if (gain !== null && gain >= TAKE_PROFIT_BPS) exit = true;
        else if (gain !== null && gain <= STOP_LOSS_BPS) exit = true;
        else if (
          gain !== null &&
          h.bestGainBps >= TRAIL_ARM_BPS &&
          gain <= h.bestGainBps - TRAIL_GAP_BPS
        ) exit = true;

        if (exit && pos.token_amount > 0n) {
          orders.push({
            side: 'sell',
            mint,
            token_amount: pos.token_amount,
            max_slippage_bps: 10_000,
          });
          held.delete(mint);
        }
      }

      // Entries: at most one per batch, only with room and spare cash.
      const openCount = state.committedPositionCount() +
        orders.filter((o) => o.side === 'buy').length;
      if (
        orders.length < orderCap &&
        openCount < MAX_POSITIONS &&
        state.freeCashLamports() > STAKE * 4n
      ) {
        let best: { mint: Pubkey; score: bigint } | null = null;
        for (const [mint, curve] of state.curves) {
          if (curve.complete || state.positions.has(mint) || pendingBuy.has(mint)) continue;
          if (traded.has(mint)) continue;
          const t = tracks.get(mint);
          if (!t || t.creatorSold || t.complete) continue;
          const created = curve.created_slot ?? t.createdSlot;
          const age = slot - created;
          if (age < MIN_AGE || age > MAX_AGE) continue;
          if (curve.real_quote_reserves < MIN_REAL) continue;
          if (t.buys < MIN_BUYS || t.buyers.size < MIN_BUYERS) continue;
          if (t.netInflow < MIN_NET_INFLOW) continue;
          if (t.peakVirtualQuote === 0n) continue;
          const pullback =
            ((t.peakVirtualQuote - curve.virtual_quote_reserves) * 10_000n) /
            t.peakVirtualQuote;
          if (pullback < PULLBACK_MIN_BPS || pullback > PULLBACK_MAX_BPS) continue;
          const score = t.netInflow + curve.real_quote_reserves;
          if (best === null || score > best.score) best = { mint, score };
        }
        if (best !== null) {
          const cap = state.maxBuyLamports(best.mint);
          const stake = cap < STAKE ? cap : STAKE;
          if (stake >= 5_000_000n) {
            orders.push({
              side: 'buy',
              mint: best.mint,
              quote_lamports: stake,
              max_slippage_bps: 1000,
            });
            traded.add(best.mint);
            held.set(best.mint, { entrySlot: slot, bestGainBps: -100_000n });
          }
        }
      }

      return orders;
    },
  };
}
