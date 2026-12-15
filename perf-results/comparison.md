# Baseline vs Optimized

Baseline SHA: unknown; optimized SHA: 398d16c

| Scenario          | Metric | Baseline | Optimized |
| ----------------- | ------ | -------: | --------: |
| S1 bookings       | p50    |  5914.86 |      7.03 |
| S1 bookings       | p95    |  6959.36 |     11.10 |
| S1 bookings       | p99    |  6959.36 |     14.37 |
| S1 bookings       | rps    |     1.28 |   1012.18 |
| S1 events         | p50    |   507.63 |    529.72 |
| S1 events         | p95    |   604.58 |    645.42 |
| S1 events         | p99    |   717.48 |    733.42 |
| S1 events         | rps    |    15.39 |     15.20 |
| S2 booking writes | p50    |     4.99 |      6.72 |
| S2 booking writes | p95    |     6.22 |      9.69 |
| S2 booking writes | p99    |     7.38 |     11.25 |
| S2 booking writes | rps    |   784.09 |    581.47 |
| S3 venue summary  | p50    |    78.12 |     77.85 |
| S3 venue summary  | p95    |    99.13 |     98.28 |
| S3 venue summary  | p99    |   112.13 |    104.52 |
| S3 venue summary  | rps    |   101.18 |    102.23 |

## EXPLAIN comparison

| Query | Baseline                                                     | Optimized                                                                                                       |
| ----- | ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| S1    | Parallel Seq Scan + top-N sort; 32.269 ms; 1,686 shared hits | Index Only Scan `idx_bookings_status_created_id`; 0.172 ms; 6 shared hits, 0 heap fetches                       |
| S2    | Seq Scan venue/status probe; 0.023 ms; 2 shared hits         | Nested Loop with `idx_events_time_range` and `idx_bookings_venue_status_event`; 0.167 ms; 6 shared hits, 1 read |
| S3    | Hash Right Join + Seq Scan; 68.305 ms; 1,643 shared hits     | Hash Right Join + Seq Scan; 61.724 ms; 1,568 shared hits                                                        |

The S2 predicates differ: the baseline plan is a venue/status probe; optimized S2 uses the actual venue and event time-overlap join. Read these plans in context. Full plans are in baseline-report.md and optimized-report.md.
