# Nonogram Solver

[![make.fun · nonogram-solver-01-run-20261202](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)

Entry for make.fun bounty **nonogram-solver-01-run-20261202** ($150, 50 places).
Referral: `s11m3687`.

`main.ts` (Node 22, no dependencies) answers all 10 puzzles of a set in one
run: exact-DP line solving to a fixpoint, loopy belief propagation, then a
complete single-cell DFS (probe both values of the most certain cell, branch
BP-preferred-first, refresh BP at shallow depths). Work is budgeted by line
solves (400.000/puzzle), never by the clock, so runs are byte-identical.
