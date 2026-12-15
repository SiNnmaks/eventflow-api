# Optimized performance report

Commit SHA: 9b5521d
Generated: 2026-12-15T09:38:50.353Z
Database: PostgreSQL 17.12 on x86_64-pc-linux-musl, compiled by gcc (Alpine 15.2.0) 15.2.0, 64-bit

## Scenario metrics

| Scenario          | p50 ms | p95 ms | p99 ms |      RPS min / median / max | Errors |
| ----------------- | -----: | -----: | -----: | --------------------------: | -----: |
| S1 bookings       |   5.94 |   7.80 |   9.05 | 1234.55 / 1313.11 / 1353.85 |      0 |
| S1 events         | 502.10 | 607.74 | 659.59 |       15.30 / 15.93 / 15.95 |      0 |
| S2 booking writes |   6.34 |   7.97 |   9.37 |    612.30 / 616.80 / 643.26 |      0 |
| S3 venue summary  | 102.66 | 124.28 | 128.92 |       77.59 / 77.86 / 80.11 |      0 |

## EXPLAIN (ANALYZE, BUFFERS)

### S1

```text
Limit  (cost=0.42..8.45 rows=100 width=32) (actual time=0.073..0.094 rows=100 loops=1)
  Buffers: shared hit=4
  ->  Index Only Scan using idx_bookings_status_created_id on bookings  (cost=0.42..3023.50 rows=37636 width=32) (actual time=0.071..0.082 rows=100 loops=1)
        Index Cond: (status = 'confirmed'::text)
        Heap Fetches: 0
        Buffers: shared hit=4
Planning:
  Buffers: shared hit=175
Planning Time: 1.736 ms
Execution Time: 0.135 ms
```

### S2

```text
Limit  (cost=0.00..0.37 rows=1 width=16) (actual time=0.009..0.010 rows=1 loops=1)
  Buffers: shared hit=2
  ->  Seq Scan on bookings  (cost=0.00..4530.19 rows=12321 width=16) (actual time=0.008..0.009 rows=1 loops=1)
        Filter: ((venue_id = '00000000-0000-4000-8000-000000000001'::uuid) AND (status = 'confirmed'::text))
        Buffers: shared hit=2
Planning Time: 0.166 ms
Execution Time: 0.022 ms
```

### S3

```text
HashAggregate  (cost=5439.19..5439.39 rows=20 width=32) (actual time=80.626..80.633 rows=20 loops=1)
  Group Key: v.id
  Batches: 1  Memory Usage: 24kB
  Buffers: shared hit=2135
  ->  Hash Right Join  (cost=1.45..4241.10 rows=159746 width=36) (actual time=0.041..52.744 rows=159615 loops=1)
        Hash Cond: (b.venue_id = v.id)
        Buffers: shared hit=2135
        ->  Seq Scan on bookings b  (cost=0.00..3731.46 rows=159746 width=36) (actual time=0.004..15.515 rows=159615 loops=1)
              Buffers: shared hit=2134
        ->  Hash  (cost=1.20..1.20 rows=20 width=16) (actual time=0.018..0.019 rows=20 loops=1)
              Buckets: 1024  Batches: 1  Memory Usage: 9kB
              Buffers: shared hit=1
              ->  Seq Scan on venues v  (cost=0.00..1.20 rows=20 width=16) (actual time=0.005..0.008 rows=20 loops=1)
                    Buffers: shared hit=1
Planning:
  Buffers: shared hit=48
Planning Time: 0.651 ms
Execution Time: 80.770 ms
```

CPU vs pool wait: request-level CPU and pool acquisition timing are not available in the current postgres.js instrumentation.
