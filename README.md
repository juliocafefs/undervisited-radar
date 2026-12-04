[![make.fun · u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4](https://make.fun/badge/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4.svg)](https://make.fun/bounty/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4?utm_source=github&utm_medium=readme&utm_campaign=u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4)
[![rank](https://make.fun/badge/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4/juliocafefs/undervisited-radar/rank.svg)](https://make.fun/bounty/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4)
[![reward](https://make.fun/badge/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4/juliocafefs/undervisited-radar/reward.svg)](https://make.fun/bounty/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4?utm_source=github&utm_medium=readme&utm_campaign=u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4)

# Undervisited Radar

A deterministic forecaster that reads one snapshot of small games and
ranks the ones most likely to break out — passing 100,000 total visits
within the next 30 days — starting from fewer than 25,000 visits today.

## How it works

Every eligible game (under 25,000 visits) is described by twenty
features built from its 14 days of daily visits:

- **Trend fits.** A least-squares line over `log(daily + 1)` gives a
  growth slope, residual noise, and fit quality. The same fit is
  repeated on the last seven days and on only the days that had any
  visits at all, which separates a steady climb from a one-day spike.
- **Level and staying power.** Recent averages (last 3 and last 7
  days), the favorite rate, average session length, and how often
  daily visits hold at least half of the recent level.
- **Crossing estimates.** The fitted trend is projected 30 days
  forward with a damped, capped growth rate, and the recent level is
  extrapolated directly; both are compared against the distance still
  left to 100,000 visits.

A logistic model turns those features into a per-game breakout
probability. A second, week-level model then reads the whole snapshot
— including how established games drifted between the first and second
week — and estimates how many breakouts the week contains. The
per-game probabilities are rescaled to match that estimate, and the
program chooses how many names to output (from zero to ten) by
comparing the expected discounted gain of each list length against
the value of staying silent in a week where nothing breaks out. When
a snapshot holds five or fewer candidates, all of them are listed.

The program uses only the Node.js standard library, contains no
randomness, clock, or network access, and always produces identical
output bytes for identical input.

## Running it

```sh
MAKEFUN_INPUT_DIR=/input MAKEFUN_OUTPUT_DIR=/output node main.ts
```

`MAKEFUN_INPUT_DIR` defaults to `/input` and `MAKEFUN_OUTPUT_DIR` to
`/output`. For every `<id>.in` file in the input directory — a JSON
object with a `games` array — the program writes `<id>.out` holding
`{"ranked":[...]}` with at most ten game ids, likeliest first.
Requires Node.js 22 or newer.
