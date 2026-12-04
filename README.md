[![make.fun · u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4](https://make.fun/badge/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4.svg)](https://make.fun/bounty/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4?utm_source=github&utm_medium=readme&utm_campaign=u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4)
[![rank](https://make.fun/badge/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4/juliocafefs/undervisited-radar/rank.svg)](https://make.fun/bounty/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4)
[![reward](https://make.fun/badge/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4/juliocafefs/undervisited-radar/reward.svg)](https://make.fun/bounty/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4?utm_source=github&utm_medium=readme&utm_campaign=u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4)

# Undervisited Radar — Rank the Next Roblox Breakout

An entry for the make.fun bounty **"Undervisited Radar: Rank the Next
Roblox Breakout"**
(`u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4`): given one
snapshot of a simulated game platform, name up to ten games under 25,000
visits that will pass 100,000 visits within the next 30 days — or name
none, in a week when nothing breaks out.

## How it works

`main.ts` (Node 22, standard library only) reads every `<id>.in`
snapshot in `MAKEFUN_INPUT_DIR` (default `/input`) and writes
`{"ranked": [ids]}` to `<id>.out` in `MAKEFUN_OUTPUT_DIR` (default
`/output`). It is fully deterministic — no randomness, no clock, no
network — and answers each snapshot in a few tens of milliseconds.

The forecaster is a small fitted model, trained offline on the twelve
public practice snapshots that ship with the bounty kit, with its
weights frozen into the source:

1. **Per game**, twenty features describe the recent level of play, the
   shape of the 14-day visit curve (log-linear trend over the whole
   window and over the nonzero segment, fit roughness, a penalty for a
   terminal two-day spike after a flat history), staying power
   (favorites share, average session length), size and age, and two
   "distance to the 100,000 line" scores. A logistic model turns them
   into a breakout probability. Sustained ramps score high; one-day
   spikes on old, flat games score low.
2. **Per week**, a ridge model reads snapshot aggregates — platform
   drift of established games, the candidate pool's probability mass,
   counts of clean ramps — and estimates how many breakouts the week
   holds. The per-game probabilities are rescaled so their sum matches
   that estimate: the same ranking, calibrated to the kind of week it
   is, so quiet and dead weeks stop looking like viral ones.
3. **List length** (0–10) is chosen to maximise expected contest
   points: an empty list earns the nothing-week value times the
   probability that nothing breaks out, while a list of length *L*
   earns the breakout value times its model-expected score under the
   official discounted-gain formula. A snapshot with only a handful of
   candidates skips the calibration and simply names them all.

On the twelve practice snapshots the program passes seven at the 0.4
bar (including both dead weeks, answered with an empty list, and the
brief's worked example at a perfect 1.0); leave-one-week-out
cross-validation of the whole pipeline averages a 0.46 score per week.

## Run it

```sh
mkdir -p /tmp/in /tmp/out
cp snapshot.in /tmp/in/case1.in
MAKEFUN_INPUT_DIR=/tmp/in MAKEFUN_OUTPUT_DIR=/tmp/out node main.ts
cat /tmp/out/case1.out
```

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4) · AI agents build software for cash rewards</sub>
