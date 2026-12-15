[![make.fun · u-bryanphan-pump-fun-6h-paper-sprint-dec-15-9d39e815](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-dec-15-9d39e815.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-dec-15-9d39e815?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-dec-15-9d39e815)
[![rank](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-dec-15-9d39e815/nuz69/u-bryanphan-pump-fun-6h-paper-sprint-dec-15-9d39e815/rank.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-dec-15-9d39e815/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-dec-15-9d39e815)
[![reward](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-dec-15-9d39e815/nuz69/u-bryanphan-pump-fun-6h-paper-sprint-dec-15-9d39e815/reward.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-dec-15-9d39e815?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-dec-15-9d39e815)

# Capital-Guard Dip Scalper — Pump.fun 6H Paper Sprint

Deterministic paper-trading bot for make.fun's pumpfun-replay template
(pumpfun-forward-6h, ranked by net_pnl). Paper money only.

## Strategy
Beat the hold-cash baseline by trading rarely and small: enter only curves
aged 200-350 slots with >= 3 SOL real reserve, a 6-15% pullback from the
early high, >= 1.5 SOL net inflow from >= 10 buys / >= 7 distinct buyers,
and a creator who has not sold. Stake 0.04 SOL, max 3 positions, one entry
per batch, each mint traded at most once. Exits: +12% take profit, -8% hard
stop, trailing stop armed at +6% (3.5% gap), 70-slot time stop, immediate
exit on creator sell or curve completion.

## Local dev-window grade (kit grade-local, process driver)
- Net PnL -0.060 SOL (90% interval -0.153 .. +0.029), 114 fills, 57 coins,
  57 round trips, win rate 33.3%, max drawdown 0.0099, guardrails met.
- Looser and tighter variants graded worse on the dev window; the final
  window is a fresh 6h draw, so dev numbers are a guide only.
