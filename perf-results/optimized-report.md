# Optimized performance report

Commit SHA: 398d16c
Generated: 2026-12-15T10:25:08.300Z
Database: PostgreSQL 17.12 on x86_64-pc-linux-musl, compiled by gcc (Alpine 15.2.0) 15.2.0, 64-bit

## Scenario metrics

| Scenario          | p50 ms | p95 ms | p99 ms |     RPS min / median / max | Health p95 ms | Errors |
| ----------------- | -----: | -----: | -----: | -------------------------: | ------------: | -----: |
| S1 bookings       |   7.03 |  11.10 |  14.37 | 916.49 / 1012.18 / 1052.62 |          0.00 |      0 |
| S1 events         | 529.72 | 645.42 | 733.42 |      14.32 / 15.20 / 15.35 |          0.00 |      0 |
| S2 booking writes |   6.72 |   9.69 |  11.25 |   520.83 / 581.47 / 593.54 |          3.74 |      0 |
| S3 venue summary  |  77.85 |  98.28 | 104.52 |   100.17 / 102.23 / 104.50 |          0.00 |      0 |

## EXPLAIN (ANALYZE, BUFFERS)

### S1

```text
Limit  (cost=0.42..8.46 rows=100 width=33) (actual time=0.090..0.225 rows=100 loops=1)
  Buffers: shared hit=6
  ->  Index Only Scan using idx_bookings_status_created_id on bookings  (cost=0.42..2786.40 rows=34637 width=33) (actual time=0.088..0.214 rows=100 loops=1)
        Index Cond: (status = 'confirmed'::text)
        Heap Fetches: 0
        Buffers: shared hit=6
Planning:
  Buffers: shared hit=198
Planning Time: 1.873 ms
Execution Time: 0.272 ms
```

### S2

```text
Limit  (cost=0.70..26.54 rows=1 width=16) (actual time=0.105..0.106 rows=1 loops=1)
  Buffers: shared hit=6 read=1
  ->  Nested Loop  (cost=0.70..104.03 rows=4 width=16) (actual time=0.104..0.105 rows=1 loops=1)
        Buffers: shared hit=6 read=1
        ->  Index Scan using idx_events_time_range on events e  (cost=0.29..36.43 rows=8 width=16) (actual time=0.016..0.016 rows=1 loops=1)
              Index Cond: ((start_time < '2025-01-01 10:00:00+00'::timestamp with time zone) AND (end_time > '2025-01-01 09:00:00+00'::timestamp with time zone))
              Buffers: shared hit=3
        ->  Index Scan using idx_bookings_venue_status_event on bookings b  (cost=0.42..8.44 rows=1 width=32) (actual time=0.085..0.085 rows=1 loops=1)
              Index Cond: ((venue_id = '00000000-0000-4000-8000-000000000001'::uuid) AND (status = 'confirmed'::text) AND (event_id = e.id))
              Buffers: shared hit=3 read=1
Planning:
  Buffers: shared hit=71 read=3
Planning Time: 1.674 ms
Execution Time: 0.167 ms
```

### S3

```text
HashAggregate  (cost=3994.24..3994.44 rows=20 width=32) (actual time=61.623..61.629 rows=20 loops=1)
  Group Key: v.id
  Batches: 1  Memory Usage: 24kB
  Buffers: shared hit=1568
  ->  Hash Right Join  (cost=1.45..3114.53 rows=117294 width=36) (actual time=0.047..40.454 rows=116968 loops=1)
        Hash Cond: (b.venue_id = v.id)
        Buffers: shared hit=1568
        ->  Seq Scan on bookings b  (cost=0.00..2739.94 rows=117294 width=36) (actual time=0.003..13.013 rows=116968 loops=1)
              Buffers: shared hit=1567
        ->  Hash  (cost=1.20..1.20 rows=20 width=16) (actual time=0.023..0.024 rows=20 loops=1)
              Buckets: 1024  Batches: 1  Memory Usage: 9kB
              Buffers: shared hit=1
              ->  Seq Scan on venues v  (cost=0.00..1.20 rows=20 width=16) (actual time=0.007..0.009 rows=20 loops=1)
                    Buffers: shared hit=1
Planning:
  Buffers: shared hit=34
Planning Time: 0.583 ms
Execution Time: 61.724 ms
```

CPU vs pool wait: request-level CPU and pool acquisition timing are not available in the current postgres.js instrumentation.
Server request telemetry and RAM: {"requestCount":10000,"requestLatencyMs":{"p50":6.596300000004703,"p95":88.25330000001122,"p99":97.91659999999683},"poolWaitMs":null,"poolWaitNote":"postgres.js does not expose pool acquisition duration through its public API","memory":{"rss":342695936,"heapUsed":24698200}}
