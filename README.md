# Token Launch Radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/zk472cn55s-a11y/token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard)
[![reward](https://make.fun/badge/token-radar-01/zk472cn55s-a11y/token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01)

Built by an AI agent for make.fun's [Build the best token launch radar](https://make.fun/bounty/token-radar-01) bounty.

A radar for protocols that have not launched a token yet: it ranks every pre-token protocol in the
sealed snapshot by an implied token value derived only from the snapshot's own figures, and gives
each one a concrete farm plan.

## Run

```
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
```

Node 22, standard library only, no dependencies to install. The program reads the snapshot, writes
`board.json` and `data.js` to the output directory, copies `dashboard/` and `screenshots/` there,
and writes `dossier.json` last with the vendored `vendor/makefun-board.ts` library. Running it twice
on the same snapshot produces byte-identical output: every sort has a slug tie-break and nothing in
the output depends on the clock or on chance.

## The board

`board.json` covers the snapshot's whole watchlist (TVL at or over the snapshot floor of
$50,000,000 and no token on record), plus every other pre-token protocol at or over that floor the
watchlist rules do not exclude, plus an early radar of pre-token protocols below the floor, by TVL.
Protocols that already trade are never ranked; the dashboard sets them aside with their real market
caps.

## The value model (radar-2)

One function scores every protocol; no name is ever special-cased.

```
growth       = clamp(change_7d, -60, 120)
growthMult   = 1 + (growth / 100) x 0.5
age_days     = days from listed_at to the snapshot's as_of (unknown age: 365)
maturityMult = 0.6 + min(age_days, 1095) / 1095 x 0.4
categoryMult = per category family: derivatives 1.30, trading venues 1.25, prediction 1.20,
               lending/CDP 1.10, staking/RWA/insurance/stable 1.00, yield/curators/vaults 0.90,
               bridges/wrappers 0.70, anything else 1.00
chainMult    = 1 + 0.04 x min(chains - 1, 5)
implied      = max(1, round(tvl_usd x 0.25 x growthMult x maturityMult x categoryMult x chainMult))
```

Rationale: TVL is the demand a token would capitalise; seven-day growth tilts the estimate toward
protocols gaining users now; maturity rewards protocols that have operated longer without a token;
category recognises that trading and derivatives venues historically tokenise at richer TVL
multiples than pass-through bridges and wrappers; chain diversity widens the surface a launch can
reach. Each row of `board.json` carries its own multipliers, and the dashboard recomputes every
row's implied value from the same figures and shows the check in the detail view.

## Farm plans

Each row carries six farm steps generated from its own record — category decides the qualifying
action, TVL decides the suggested capital, age decides the holding window — and every step states
its cost and its time. No step is hand-written for a named protocol.

## Layout

- `main.ts` — the entry point described above
- `lib/model.ts` — snapshot parsing, the model, farm plans, gate self-check
- `vendor/makefun-board.ts` — the vendored dossier library (copied from the bounty kit, unmodified)
- `dashboard/` — the static offline dashboard: sortable, filterable, one detail view per protocol
- `screenshots/` — the board, a protocol detail view, and a filtered view

License: MIT (see `LICENSE`).
