# Baseline performance report

Commit SHA: unknown
Generated: 2026-12-15T09:31:41.162Z
Database: PostgreSQL 17.12 on x86_64-pc-linux-musl, compiled by gcc (Alpine 15.2.0) 15.2.0, 64-bit

## Scenario metrics

| Scenario          |  p50 ms |  p95 ms |  p99 ms |   RPS min / median / max | Errors |
| ----------------- | ------: | ------: | ------: | -----------------------: | -----: |
| S1 bookings       | 5914.86 | 6959.36 | 6959.36 |       1.20 / 1.28 / 1.56 |      0 |
| S1 events         |  507.63 |  604.58 |  717.48 |    14.89 / 15.39 / 15.82 |      0 |
| S2 booking writes |    4.99 |    6.22 |    7.38 | 717.87 / 784.09 / 789.63 |      0 |
| S3 venue summary  |   78.12 |   99.13 |  112.13 |  96.98 / 101.18 / 147.48 |      0 |

## EXPLAIN (ANALYZE, BUFFERS)

### S1

```text
Limit  (cost=4467.35..4478.85 rows=100 width=33) (actual time=28.388..31.982 rows=100 loops=1)
  Buffers: shared hit=1686
  ->  Gather Merge  (cost=4467.35..7236.44 rows=24079 width=33) (actual time=28.384..31.966 rows=100 loops=1)
        Workers Planned: 1
        Workers Launched: 1
        Buffers: shared hit=1686
        ->  Sort  (cost=3467.34..3527.54 rows=24079 width=33) (actual time=14.400..14.408 rows=100 loops=2)
              Sort Key: created_at, id
              Sort Method: top-N heapsort  Memory: 32kB
              Buffers: shared hit=1686
              Worker 0:  Sort Method: top-N heapsort  Memory: 32kB
              ->  Parallel Seq Scan on bookings  (cost=0.00..2547.06 rows=24079 width=33) (actual time=0.017..9.607 rows=16667 loops=2)
                    Filter: (status = 'confirmed'::text)
                    Rows Removed by Filter: 44795
                    Buffers: shared hit=1642
Planning:
  Buffers: shared hit=109
Planning Time: 1.406 ms
Execution Time: 32.269 ms
```

### S2

```text
Limit  (cost=0.00..1.62 rows=1 width=16) (actual time=0.010..0.011 rows=1 loops=1)
  Buffers: shared hit=2
  ->  Seq Scan on bookings  (cost=0.00..3488.32 rows=2156 width=16) (actual time=0.009..0.009 rows=1 loops=1)
        Filter: ((venue_id = '00000000-0000-4000-8000-000000000001'::uuid) AND (status = 'confirmed'::text))
        Buffers: shared hit=2
Planning Time: 0.095 ms
Execution Time: 0.023 ms
```

### S3

```text
HashAggregate  (cost=4189.06..4189.26 rows=20 width=32) (actual time=68.177..68.184 rows=20 loops=1)
  Group Key: v.id
  Batches: 1  Memory Usage: 24kB
  Buffers: shared hit=1643
  ->  Hash Right Join  (cost=1.45..3265.90 rows=123088 width=36) (actual time=0.053..43.893 rows=122924 loops=1)
        Hash Cond: (b.venue_id = v.id)
        Buffers: shared hit=1643
        ->  Seq Scan on bookings b  (cost=0.00..2872.88 rows=123088 width=36) (actual time=0.004..11.403 rows=122924 loops=1)
              Buffers: shared hit=1642
        ->  Hash  (cost=1.20..1.20 rows=20 width=16) (actual time=0.020..0.021 rows=20 loops=1)
              Buckets: 1024  Batches: 1  Memory Usage: 9kB
              Buffers: shared hit=1
              ->  Seq Scan on venues v  (cost=0.00..1.20 rows=20 width=16) (actual time=0.007..0.009 rows=20 loops=1)
                    Buffers: shared hit=1
Planning:
  Buffers: shared hit=51
Planning Time: 0.744 ms
Execution Time: 68.305 ms
```

CPU vs pool wait: request-level CPU and pool acquisition timing are not available in the current postgres.js instrumentation.
