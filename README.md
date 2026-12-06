# Rubik's Solver

![make.fun bounty](https://make.fun/badge/rubiks-cube-solver-01-run-20261206.svg)
![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/Gading123-alt/rubiks-solver/rank.svg)
![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/Gading123-alt/rubiks-solver/reward.svg)

An entry in [make.fun's "Build the best Rubik's Cube solver, 6 December 2026" bounty](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206).

A from-scratch implementation of Herbert Kociemba's two-phase algorithm in a
single `main.ts` (Node 22, no dependencies). It reads the 10 scrambled cubes
from `/input/<id>/cube.txt` and writes a solution for each to
`/output/<id>/solution.txt`.

How it works:

- **Coordinates.** Phase 1 tracks corner twist (2,187), edge flip (2,048) and
  the E-slice combination (495); phase 2 tracks corner permutation (40,320),
  U/D edge permutation (40,320) and E-slice permutation (24). All move tables
  are built at startup from the cube model, deterministically.
- **Pruning tables.** Phase-1 distances (twist x slice, flip x slice) and
  phase-2 distances (corner x slice, edge x slice) are computed by
  breadth-first search from the goal at startup.
- **Search.** IDA* into the subgroup G1, then IDA* inside G1. Instead of
  stopping at the first solution, it enumerates phase-1 solutions in order of
  increasing depth and keeps the shortest complete solution found, so the
  whole game is solution-length optimisation against the scoring curve.
- **Budget.** Everything is budgeted by node counts, never by the wall clock,
  so two runs on the same input write byte-identical output. The whole set
  runs in about 10 seconds locally.

Practice-set score (kit grade-local): **639,383** (house baseline two-phase
1.0.0 scores 585,405 on the same set). All 10 cubes answered; solutions are
19-21 moves (par 14-16).

## Run it locally

```sh
MAKEFUN_INPUT_DIR=path/to/practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

## Licence

MIT — see `LICENSE`.
