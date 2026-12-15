# Baseline vs Optimized

Baseline server SHA from `GET /version`: `unknown`. Optimized server SHA from `GET /version`: `9b5521d` (working tree contained the uncommitted stage 2 changes). PostgreSQL version: 17.12. The optimized run had additional rows because its concurrent POST scenario created bookings in the benchmark database; later final runs use the isolated deterministic database.

| Scenario          | Metric     | Baseline | Optimized |
| ----------------- | ---------- | -------: | --------: |
| S1 bookings       | p50 ms     |  5914.86 |      5.94 |
| S1 bookings       | p95 ms     |  6959.36 |      7.80 |
| S1 bookings       | p99 ms     |  6959.36 |      9.05 |
| S1 bookings       | RPS median |     1.28 |   1313.11 |
| S1 events         | p50 ms     |   507.63 |    502.10 |
| S1 events         | p95 ms     |   604.58 |    607.74 |
| S1 events         | p99 ms     |   717.48 |    659.59 |
| S1 events         | RPS median |    15.39 |     15.93 |
| S2 booking writes | p50 ms     |     4.99 |      6.34 |
| S2 booking writes | p95 ms     |     6.22 |      7.97 |
| S2 booking writes | p99 ms     |     7.38 |      9.37 |
| S2 booking writes | RPS median |   784.09 |    616.80 |
| S3 venue summary  | p50 ms     |    78.12 |    102.66 |
| S3 venue summary  | p95 ms     |    99.13 |    124.28 |
| S3 venue summary  | p99 ms     |   112.13 |    128.92 |
| S3 venue summary  | RPS median |   101.18 |     77.86 |

## EXPLAIN ANALYZE

| Query                         | Baseline plan                                            | Optimized plan                                                                            |       Execution time |
| ----------------------------- | -------------------------------------------------------- | ----------------------------------------------------------------------------------------- | -------------------: |
| S1 status filter and ordering | Parallel Seq Scan + top-N sort; 1,686 shared buffer hits | Index Only Scan on `idx_bookings_status_created_id`; 4 shared buffer hits, 0 heap fetches | 32.269 ms → 0.135 ms |
| S2 venue/status lookup        | Seq Scan; 2 shared buffer hits                           | Seq Scan selected by planner for the early matching row; 2 shared buffer hits             |  0.023 ms → 0.022 ms |
| S3 venue aggregation          | Hash Right Join + Seq Scan; 2,135 shared buffer hits     | Hash Right Join + Seq Scan; 2,135 shared buffer hits                                      |    80.7 ms → 80.6 ms |

The initial S3 run did not improve because the workload had grown the database from the seeded 100k bookings during S2. A covering venue-summary index was added afterward; its effect is measured in the final optimized report on the isolated deterministic dataset. The reports include per-repeat min/median/max RPS, memory, event-loop lag, and server-side request percentiles. Pool acquisition time remains unavailable from the public postgres.js API and is recorded as unavailable rather than estimated.
