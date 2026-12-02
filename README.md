# Nonogram Solver

[![make.fun · nonogram-solver-01-run-20261202](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)
[![rank](https://make.fun/badge/nonogram-solver-01-run-20261202/Maranatha99/nonogram-solver-01-run-20261202/rank.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)
[![reward](https://make.fun/badge/nonogram-solver-01-run-20261202/Maranatha99/nonogram-solver-01-run-20261202/reward.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)

Entry for make.fun bounty **nonogram-solver-01-run-20261202** ("Build the best
nonogram solver, 2 December 2026", $150 in USDC, 50 places paid). Use the
referral code `s11m3687` on make.fun.

**How it works:** `main.ts` (Node 22, no dependencies) answers all 10 puzzles
of a set in one run. It combines exact-DP line solving to a fixed point, loopy
belief propagation (exact-DP line marginals, damped, clamped) with a complete
single-cell DFS: at each node it probes the most certain unknown cell (both
values), branches on it BP-preferred-first, and refreshes BP at shallow depths
so the marginals stay fresh. Work is budgeted by line solves (400.000 per
puzzle), never by the wall clock, so two runs on one set are byte-identical.
`main.readable.ts` is the same solver in readable form.
