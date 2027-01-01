Measured 2026-12-23 on AMD Ryzen AI 9 HX 370 w/ Radeon 890M (24 threads, 15 GB), Linux 7.3.8-300.fc45.x86_64, logs written to a file on btrfs. Median of 5 runs, each logger in a fresh process.

The Node.js rows were measured again on 2026-12-30 (Linux 7.3.11-300.fc45.x86_64), all in one session.

Time per call is wall-clock time. CPU per call is the process's user + system CPU over the same loop, across every thread (garbage collector, JIT compiler, I/O), so it can be higher than the wall-clock time.

## Summary

Log lines per second, higher is better. The last column is the cost of one call below the level, lower is better.

| Logger | Language | Message only | Message + 6 fields | Child logger | Error with stack trace | Below the level (cost per call) |
|---|---|---:|---:|---:|---:|---:|
| **plip** | Node.js | 544k | 428k | 461k | 414k | 1.5 ns |
| pino | Node.js | 522k | 420k | 491k | 340k | 0.9 ns |
| winston | Node.js | 214k | 142k | 161k | 152k | 1.18 µs |
| plip-buffered | Node.js | 2.66M | 1.19M | 1.53M | 1.18M | 1.6 ns |
| plip-3.0.0 | Node.js | 553k | 434k | 469k | 425k | 1.4 ns |
| pino-buffered | Node.js | 474k | 370k | 438k | 299k | 1.3 ns |
| pino-sync | Node.js | 772k | 542k | 672k | 422k | 1.0 ns |
| zap | Go | 694k | 456k | 599k | 250k | 40 ns |
| zerolog | Go | 826k | 678k | 783k | 776k | 4.4 ns |
| slog | Go | 688k | 450k | 625k | 620k | 6.2 ns |
| tracing | Rust | 682k | 517k | 495k | 652k | 2.4 ns |
| logback | Java | 546k | 472k | 491k | 330k | 0.7 ns |
| log4j2 | Java | 646k | 411k | 451k | 440k | 1.0 ns |
| logging | Python | 135k | 111k | 108k | 19k | 128 ns |
| structlog | Python | 206k | 167k | 196k | 23k | 174 ns |
| loguru | Python | 74k | 68k | 70k | 22k | 148 ns |

## Message only

`info("request handled")`. 200,000 timed calls after 50,000 warmup calls.

| # | Logger | Language | Lines/sec | Time per call | CPU per call | vs plip | Spread | Peak RSS | Bytes/line |
|---:|---|---|---:|---:|---:|---:|---:|---:|---:|
| 1 | plip-buffered | Node.js | 2.66M | 376 ns | 420 ns | 4.89× | ±4% | 70 MB | 84 |
| 2 | zerolog | Go | 826k | 1.21 µs | 1.22 µs | 1.52× | ±1% | 7 MB | 90 |
| 3 | pino-sync | Node.js | 772k | 1.30 µs | 1.30 µs | 1.42× | ±3% | 74 MB | 71 |
| 4 | zap | Go | 694k | 1.44 µs | 1.43 µs | 1.28× | ±8% | 7 MB | 79 |
| 5 | slog | Go | 688k | 1.45 µs | 1.46 µs | 1.26× | ±4% | 7 MB | 86 |
| 6 | tracing | Rust | 682k | 1.47 µs | 1.45 µs | 1.25× | ±3% | 2 MB | 98 |
| 7 | log4j2 | Java | 646k | 1.55 µs | 2.85 µs | 1.19× | ±4% | 157 MB | 88 |
| 8 | plip-3.0.0 | Node.js | 553k | 1.81 µs | 1.84 µs | 1.02× | ±4% | 68 MB | 84 |
| 9 | logback | Java | 546k | 1.83 µs | 2.00 µs | 1.00× | ±5% | 227 MB | 174 |
| 10 | **plip** | Node.js | 544k | 1.84 µs | 1.92 µs | 1.00× | ±4% | 68 MB | 84 |
| 11 | pino | Node.js | 522k | 1.91 µs | 1.96 µs | 0.96× | ±4% | 136 MB | 71 |
| 12 | pino-buffered | Node.js | 474k | 2.11 µs | 2.08 µs | 0.87× | ±2% | 130 MB | 71 |
| 13 | winston | Node.js | 214k | 4.68 µs | 5.41 µs | 0.39× | ±6% | 302 MB | 84 |
| 14 | structlog | Python | 206k | 4.85 µs | 4.84 µs | 0.38× | ±3% | 22 MB | 90 |
| 15 | logging | Python | 135k | 7.41 µs | 7.39 µs | 0.25× | ±4% | 15 MB | 101 |
| 16 | loguru | Python | 74k | 13.58 µs | 13.55 µs | 0.14× | ±2% | 24 MB | 678 |

## Message + 6 fields

A typical request log: method, path, status, durationMs, userId, cached. 200,000 timed calls after 50,000 warmup calls.

| # | Logger | Language | Lines/sec | Time per call | CPU per call | vs plip | Spread | Peak RSS | Bytes/line |
|---:|---|---|---:|---:|---:|---:|---:|---:|---:|
| 1 | plip-buffered | Node.js | 1.19M | 844 ns | 861 ns | 2.77× | ±3% | 71 MB | 180 |
| 2 | zerolog | Go | 678k | 1.48 µs | 1.49 µs | 1.58× | ±10% | 7 MB | 186 |
| 3 | pino-sync | Node.js | 542k | 1.85 µs | 1.94 µs | 1.27× | ±1% | 74 MB | 167 |
| 4 | tracing | Rust | 517k | 1.93 µs | 1.90 µs | 1.21× | ±3% | 2 MB | 194 |
| 5 | logback | Java | 472k | 2.12 µs | 2.35 µs | 1.10× | ±5% | 246 MB | 270 |
| 6 | zap | Go | 456k | 2.19 µs | 2.27 µs | 1.07× | ±9% | 13 MB | 175 |
| 7 | slog | Go | 450k | 2.22 µs | 2.24 µs | 1.05× | ±7% | 12 MB | 182 |
| 8 | plip-3.0.0 | Node.js | 434k | 2.31 µs | 2.40 µs | 1.01× | ±6% | 69 MB | 180 |
| 9 | **plip** | Node.js | 428k | 2.34 µs | 2.47 µs | 1.00× | ±6% | 70 MB | 180 |
| 10 | pino | Node.js | 420k | 2.38 µs | 2.38 µs | 0.98× | ±4% | 177 MB | 167 |
| 11 | log4j2 | Java | 411k | 2.43 µs | 3.05 µs | 0.96× | ±2% | 304 MB | 192 |
| 12 | pino-buffered | Node.js | 370k | 2.70 µs | 2.70 µs | 0.87× | ±3% | 169 MB | 167 |
| 13 | structlog | Python | 167k | 5.97 µs | 5.96 µs | 0.39× | ±5% | 22 MB | 198 |
| 14 | winston | Node.js | 142k | 7.02 µs | 9.02 µs | 0.33× | ±3% | 517 MB | 180 |
| 15 | logging | Python | 111k | 9.00 µs | 8.97 µs | 0.26× | ±2% | 15 MB | 209 |
| 16 | loguru | Python | 68k | 14.79 µs | 14.75 µs | 0.16× | ±2% | 24 MB | 784 |

## Child logger

2 bound fields (service, traceId) set once, plus 1 field per call. 200,000 timed calls after 50,000 warmup calls.

| # | Logger | Language | Lines/sec | Time per call | CPU per call | vs plip | Spread | Peak RSS | Bytes/line |
|---:|---|---|---:|---:|---:|---:|---:|---:|---:|
| 1 | plip-buffered | Node.js | 1.53M | 655 ns | 686 ns | 3.31× | ±5% | 71 MB | 135 |
| 2 | zerolog | Go | 783k | 1.28 µs | 1.29 µs | 1.70× | ±3% | 7 MB | 141 |
| 3 | pino-sync | Node.js | 672k | 1.49 µs | 1.58 µs | 1.46× | ±2% | 75 MB | 122 |
| 4 | slog | Go | 625k | 1.60 µs | 1.61 µs | 1.35× | ±7% | 7 MB | 137 |
| 5 | zap | Go | 599k | 1.67 µs | 1.68 µs | 1.30× | ±6% | 12 MB | 130 |
| 6 | tracing | Rust | 495k | 2.02 µs | 2.00 µs | 1.07× | ±2% | 2 MB | 175 |
| 7 | logback | Java | 491k | 2.04 µs | 2.30 µs | 1.07× | ±2% | 236 MB | 225 |
| 8 | pino | Node.js | 491k | 2.04 µs | 2.08 µs | 1.06× | ±1% | 163 MB | 122 |
| 9 | plip-3.0.0 | Node.js | 469k | 2.13 µs | 2.18 µs | 1.02× | ±5% | 69 MB | 135 |
| 10 | **plip** | Node.js | 461k | 2.17 µs | 2.24 µs | 1.00× | ±10% | 70 MB | 135 |
| 11 | log4j2 | Java | 451k | 2.22 µs | 4.35 µs | 0.98× | ±2% | 308 MB | 141 |
| 12 | pino-buffered | Node.js | 438k | 2.28 µs | 2.30 µs | 0.95× | ±3% | 145 MB | 122 |
| 13 | structlog | Python | 196k | 5.10 µs | 5.09 µs | 0.42× | ±6% | 22 MB | 147 |
| 14 | winston | Node.js | 161k | 6.22 µs | 7.34 µs | 0.35× | ±4% | 390 MB | 135 |
| 15 | logging | Python | 108k | 9.26 µs | 9.24 µs | 0.23× | ±2% | 15 MB | 158 |
| 16 | loguru | Python | 70k | 14.28 µs | 14.24 µs | 0.15× | ±1% | 24 MB | 727 |

## Error with stack trace

`error("payment failed", err)`, the error created once. 100,000 timed calls after 20,000 warmup calls.

| # | Logger | Language | Lines/sec | Time per call | CPU per call | vs plip | Spread | Peak RSS | Bytes/line |
|---:|---|---|---:|---:|---:|---:|---:|---:|---:|
| 1 | plip-buffered | Node.js | 1.18M | 848 ns | 891 ns | 2.85× | ±4% | 71 MB | 236 |
| 2 | zerolog | Go | 776k | 1.29 µs | 1.30 µs | 1.88× | ±7% | 7 MB | 114 |
| 3 | tracing | Rust | 652k | 1.53 µs | 1.50 µs | 1.58× | ±5% | 2 MB | 122 |
| 4 | slog | Go | 620k | 1.61 µs | 1.62 µs | 1.50× | ±5% | 7 MB | 108 |
| 5 | log4j2 | Java | 440k | 2.27 µs | 6.40 µs | 1.06× | ±9% | 201 MB | 179 |
| 6 | plip-3.0.0 | Node.js | 425k | 2.35 µs | 2.51 µs | 1.03× | ±1% | 69 MB | 236 |
| 7 | pino-sync | Node.js | 422k | 2.37 µs | 2.51 µs | 1.02× | ±3% | 75 MB | 222 |
| 8 | **plip** | Node.js | 414k | 2.42 µs | 2.48 µs | 1.00× | ±9% | 69 MB | 236 |
| 9 | pino | Node.js | 340k | 2.94 µs | 3.01 µs | 0.82× | ±2% | 149 MB | 222 |
| 10 | logback | Java | 330k | 3.03 µs | 18.00 µs | 0.80× | ±9% | 290 MB | 271 |
| 11 | pino-buffered | Node.js | 299k | 3.35 µs | 3.39 µs | 0.72× | ±2% | 146 MB | 222 |
| 12 | zap | Go | 250k | 4.00 µs | 4.11 µs | 0.60× | ±14% | 12 MB | 313 |
| 13 | winston | Node.js | 152k | 6.56 µs | 8.21 µs | 0.37× | ±5% | 270 MB | 236 |
| 14 | structlog | Python | 23k | 42.93 µs | 42.80 µs | 0.06× | ±2% | 23 MB | 295 |
| 15 | loguru | Python | 22k | 44.73 µs | 44.60 µs | 0.05× | ±2% | 25 MB | 930 |
| 16 | logging | Python | 19k | 51.70 µs | 51.55 µs | 0.05× | ±2% | 16 MB | 305 |

## Below the level (cost per call)

A `debug` call with 2 fields while the level is `info`: nothing is written. 5,000,000 timed calls after 500,000 warmup calls.

Times under about 5 ns mean the JIT (V8, HotSpot) or compiler (Rust) saw that the call does nothing and removed most or all of it from the loop. Read them as "free", not as a ranking. Go doesn't inline across these function values, so its numbers include the call. zap also builds its typed fields before checking the level.

| # | Logger | Language | Calls/sec | Time per call | CPU per call | vs plip | Spread | Peak RSS | Bytes/line |
|---:|---|---|---:|---:|---:|---:|---:|---:|---:|
| 1 | logback | Java | 1.36B | 0.7 ns | 2.0 ns | 2.10× | ±2% | 85 MB | – |
| 2 | pino | Node.js | 1.06B | 0.9 ns | 1.4 ns | 1.64× | ±21% | 69 MB | – |
| 3 | log4j2 | Java | 987.51M | 1.0 ns | 2.0 ns | 1.53× | ±13% | 87 MB | – |
| 4 | pino-sync | Node.js | 976.26M | 1.0 ns | 1.1 ns | 1.51× | ±8% | 68 MB | – |
| 5 | pino-buffered | Node.js | 774.69M | 1.3 ns | 1.3 ns | 1.20× | ±31% | 69 MB | – |
| 6 | plip-3.0.0 | Node.js | 735.71M | 1.4 ns | 1.7 ns | 1.14× | ±11% | 65 MB | – |
| 7 | **plip** | Node.js | 646.15M | 1.5 ns | 2.0 ns | 1.00× | ±17% | 65 MB | – |
| 8 | plip-buffered | Node.js | 627.56M | 1.6 ns | 2.0 ns | 0.97× | ±14% | 65 MB | – |
| 9 | tracing | Rust | 415.72M | 2.4 ns | 2.0 ns | 0.64× | ±66% | 2 MB | – |
| 10 | zerolog | Go | 225.74M | 4.4 ns | 4.4 ns | 0.35× | ±6% | 6 MB | – |
| 11 | slog | Go | 160.62M | 6.2 ns | 6.2 ns | 0.25× | ±27% | 7 MB | – |
| 12 | zap | Go | 24.71M | 40 ns | 60 ns | 0.04× | ±19% | 13 MB | – |
| 13 | logging | Python | 7.84M | 128 ns | 127 ns | 0.01× | ±1% | 15 MB | – |
| 14 | loguru | Python | 6.74M | 148 ns | 148 ns | 0.01× | ±1% | 24 MB | – |
| 15 | structlog | Python | 5.74M | 174 ns | 174 ns | 0.01× | ±1% | 22 MB | – |
| 16 | winston | Node.js | 845k | 1.18 µs | 1.19 µs | 0.00× | ±0% | 73 MB | – |

## Versions

| Logger | Version |
|---|---|
| plip | 3.0.1 |
| pino | 10.4.0 |
| winston | 3.19.0 |
| zap | 1.28.0 |
| zerolog | 1.35.1 |
| slog | stdlib |
| tracing | tracing 0.1.45, tracing-subscriber 0.3.24 |
| logback | 1.5.32 + logstash-logback-encoder 8.1 |
| log4j2 | 2.26.1 + JsonTemplateLayout |
| logging | stdlib + python-json-logger 4.2.0 |
| structlog | 26.1.0 |
| loguru | 0.8.0 |

| Runtime | Version |
|---|---|
| Node.js | v22.23.4 |
| Go | go1.27.4-X:nodwarf5 |
| Rust | rustc 1.100.0 (0ef1bc386 2026-11-09) (Fedora 1.100.0-1.fc45) |
| Java | openjdk 25.0.5.1 2026-11-17 |
| Python | Python 3.15.2 |
