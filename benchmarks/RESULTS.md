Measured 2026-12-23 on AMD Ryzen AI 9 HX 370 w/ Radeon 890M (24 threads, 15 GB), Linux 7.3.8-300.fc45.x86_64, logs written to a file on btrfs. Median of 5 runs, each logger in a fresh process.

Time per call is wall-clock time. CPU per call is the process's user + system CPU over the same loop, across every thread (garbage collector, JIT compiler, I/O), so it can be higher than the wall-clock time.

## Summary

Log lines per second, higher is better. The last column is the cost of one call below the level, lower is better.

| Logger | Language | Message only | Message + 6 fields | Child logger | Error with stack trace | Below the level (cost per call) |
|---|---|---:|---:|---:|---:|---:|
| **plip** | Node.js | 519k | 415k | 463k | 417k | 1.7 ns |
| pino | Node.js | 529k | 424k | 485k | 339k | 1.0 ns |
| winston | Node.js | 223k | 140k | 156k | 149k | 1.18 µs |
| plip-buffered | Node.js | 2.88M | 1.17M | 1.47M | 1.08M | 1.7 ns |
| plip-3.0.0 | Node.js | 555k | 423k | 459k | 406k | 1.5 ns |
| pino-buffered | Node.js | 488k | 373k | 432k | 290k | 1.1 ns |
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
| 1 | plip-buffered | Node.js | 2.88M | 347 ns | 366 ns | 5.55× | ±7% | 71 MB | 84 |
| 2 | zerolog | Go | 826k | 1.21 µs | 1.22 µs | 1.59× | ±1% | 7 MB | 90 |
| 3 | zap | Go | 694k | 1.44 µs | 1.43 µs | 1.34× | ±8% | 7 MB | 79 |
| 4 | slog | Go | 688k | 1.45 µs | 1.46 µs | 1.33× | ±4% | 7 MB | 86 |
| 5 | tracing | Rust | 682k | 1.47 µs | 1.45 µs | 1.31× | ±3% | 2 MB | 98 |
| 6 | log4j2 | Java | 646k | 1.55 µs | 2.85 µs | 1.24× | ±4% | 157 MB | 88 |
| 7 | plip-3.0.0 | Node.js | 555k | 1.80 µs | 1.83 µs | 1.07× | ±6% | 68 MB | 84 |
| 8 | logback | Java | 546k | 1.83 µs | 2.00 µs | 1.05× | ±5% | 227 MB | 174 |
| 9 | pino | Node.js | 529k | 1.89 µs | 1.94 µs | 1.02× | ±2% | 136 MB | 71 |
| 10 | **plip** | Node.js | 519k | 1.93 µs | 2.02 µs | 1.00× | ±16% | 69 MB | 84 |
| 11 | pino-buffered | Node.js | 488k | 2.05 µs | 2.02 µs | 0.94× | ±1% | 131 MB | 71 |
| 12 | winston | Node.js | 223k | 4.48 µs | 5.27 µs | 0.43× | ±5% | 303 MB | 84 |
| 13 | structlog | Python | 206k | 4.85 µs | 4.84 µs | 0.40× | ±3% | 22 MB | 90 |
| 14 | logging | Python | 135k | 7.41 µs | 7.39 µs | 0.26× | ±4% | 15 MB | 101 |
| 15 | loguru | Python | 74k | 13.58 µs | 13.55 µs | 0.14× | ±2% | 24 MB | 678 |

## Message + 6 fields

A typical request log: method, path, status, durationMs, userId, cached. 200,000 timed calls after 50,000 warmup calls.

| # | Logger | Language | Lines/sec | Time per call | CPU per call | vs plip | Spread | Peak RSS | Bytes/line |
|---:|---|---|---:|---:|---:|---:|---:|---:|---:|
| 1 | plip-buffered | Node.js | 1.17M | 857 ns | 908 ns | 2.81× | ±8% | 71 MB | 180 |
| 2 | zerolog | Go | 678k | 1.48 µs | 1.49 µs | 1.63× | ±10% | 7 MB | 186 |
| 3 | tracing | Rust | 517k | 1.93 µs | 1.90 µs | 1.25× | ±3% | 2 MB | 194 |
| 4 | logback | Java | 472k | 2.12 µs | 2.35 µs | 1.14× | ±5% | 246 MB | 270 |
| 5 | zap | Go | 456k | 2.19 µs | 2.27 µs | 1.10× | ±9% | 13 MB | 175 |
| 6 | slog | Go | 450k | 2.22 µs | 2.24 µs | 1.09× | ±7% | 12 MB | 182 |
| 7 | pino | Node.js | 424k | 2.36 µs | 2.36 µs | 1.02× | ±4% | 177 MB | 167 |
| 8 | plip-3.0.0 | Node.js | 423k | 2.36 µs | 2.47 µs | 1.02× | ±2% | 69 MB | 180 |
| 9 | **plip** | Node.js | 415k | 2.41 µs | 2.47 µs | 1.00× | ±6% | 70 MB | 180 |
| 10 | log4j2 | Java | 411k | 2.43 µs | 3.05 µs | 0.99× | ±2% | 304 MB | 192 |
| 11 | pino-buffered | Node.js | 373k | 2.68 µs | 2.65 µs | 0.90× | ±2% | 176 MB | 167 |
| 12 | structlog | Python | 167k | 5.97 µs | 5.96 µs | 0.40× | ±5% | 22 MB | 198 |
| 13 | winston | Node.js | 140k | 7.16 µs | 9.08 µs | 0.34× | ±3% | 513 MB | 180 |
| 14 | logging | Python | 111k | 9.00 µs | 8.97 µs | 0.27× | ±2% | 15 MB | 209 |
| 15 | loguru | Python | 68k | 14.79 µs | 14.75 µs | 0.16× | ±2% | 24 MB | 784 |

## Child logger

2 bound fields (service, traceId) set once, plus 1 field per call. 200,000 timed calls after 50,000 warmup calls.

| # | Logger | Language | Lines/sec | Time per call | CPU per call | vs plip | Spread | Peak RSS | Bytes/line |
|---:|---|---|---:|---:|---:|---:|---:|---:|---:|
| 1 | plip-buffered | Node.js | 1.47M | 682 ns | 704 ns | 3.17× | ±2% | 71 MB | 135 |
| 2 | zerolog | Go | 783k | 1.28 µs | 1.29 µs | 1.69× | ±3% | 7 MB | 141 |
| 3 | slog | Go | 625k | 1.60 µs | 1.61 µs | 1.35× | ±7% | 7 MB | 137 |
| 4 | zap | Go | 599k | 1.67 µs | 1.68 µs | 1.29× | ±6% | 12 MB | 130 |
| 5 | tracing | Rust | 495k | 2.02 µs | 2.00 µs | 1.07× | ±2% | 2 MB | 175 |
| 6 | logback | Java | 491k | 2.04 µs | 2.30 µs | 1.06× | ±2% | 236 MB | 225 |
| 7 | pino | Node.js | 485k | 2.06 µs | 2.11 µs | 1.05× | ±2% | 159 MB | 122 |
| 8 | **plip** | Node.js | 463k | 2.16 µs | 2.26 µs | 1.00× | ±1% | 69 MB | 135 |
| 9 | plip-3.0.0 | Node.js | 459k | 2.18 µs | 2.26 µs | 0.99× | ±7% | 69 MB | 135 |
| 10 | log4j2 | Java | 451k | 2.22 µs | 4.35 µs | 0.97× | ±2% | 308 MB | 141 |
| 11 | pino-buffered | Node.js | 432k | 2.31 µs | 2.32 µs | 0.93× | ±2% | 144 MB | 122 |
| 12 | structlog | Python | 196k | 5.10 µs | 5.09 µs | 0.42× | ±6% | 22 MB | 147 |
| 13 | winston | Node.js | 156k | 6.41 µs | 7.58 µs | 0.34× | ±4% | 389 MB | 135 |
| 14 | logging | Python | 108k | 9.26 µs | 9.24 µs | 0.23× | ±2% | 15 MB | 158 |
| 15 | loguru | Python | 70k | 14.28 µs | 14.24 µs | 0.15× | ±1% | 24 MB | 727 |

## Error with stack trace

`error("payment failed", err)`, the error created once. 100,000 timed calls after 20,000 warmup calls.

| # | Logger | Language | Lines/sec | Time per call | CPU per call | vs plip | Spread | Peak RSS | Bytes/line |
|---:|---|---|---:|---:|---:|---:|---:|---:|---:|
| 1 | plip-buffered | Node.js | 1.08M | 930 ns | 989 ns | 2.58× | ±14% | 71 MB | 236 |
| 2 | zerolog | Go | 776k | 1.29 µs | 1.30 µs | 1.86× | ±7% | 7 MB | 114 |
| 3 | tracing | Rust | 652k | 1.53 µs | 1.50 µs | 1.56× | ±5% | 2 MB | 122 |
| 4 | slog | Go | 620k | 1.61 µs | 1.62 µs | 1.49× | ±5% | 7 MB | 108 |
| 5 | log4j2 | Java | 440k | 2.27 µs | 6.40 µs | 1.06× | ±9% | 201 MB | 179 |
| 6 | **plip** | Node.js | 417k | 2.40 µs | 2.50 µs | 1.00× | ±5% | 69 MB | 236 |
| 7 | plip-3.0.0 | Node.js | 406k | 2.46 µs | 2.56 µs | 0.98× | ±5% | 69 MB | 236 |
| 8 | pino | Node.js | 339k | 2.95 µs | 3.03 µs | 0.81× | ±3% | 152 MB | 222 |
| 9 | logback | Java | 330k | 3.03 µs | 18.00 µs | 0.79× | ±9% | 290 MB | 271 |
| 10 | pino-buffered | Node.js | 290k | 3.45 µs | 3.47 µs | 0.70× | ±2% | 146 MB | 222 |
| 11 | zap | Go | 250k | 4.00 µs | 4.11 µs | 0.60× | ±14% | 12 MB | 313 |
| 12 | winston | Node.js | 149k | 6.72 µs | 8.12 µs | 0.36× | ±4% | 271 MB | 236 |
| 13 | structlog | Python | 23k | 42.93 µs | 42.80 µs | 0.06× | ±2% | 23 MB | 295 |
| 14 | loguru | Python | 22k | 44.73 µs | 44.60 µs | 0.05× | ±2% | 25 MB | 930 |
| 15 | logging | Python | 19k | 51.70 µs | 51.55 µs | 0.05× | ±2% | 16 MB | 305 |

## Below the level (cost per call)

A `debug` call with 2 fields while the level is `info`: nothing is written. 5,000,000 timed calls after 500,000 warmup calls.

Times under about 5 ns mean the JIT (V8, HotSpot) or compiler (Rust) saw that the call does nothing and removed most or all of it from the loop. Read them as "free", not as a ranking. Go doesn't inline across these function values, so its numbers include the call. zap also builds its typed fields before checking the level.

| # | Logger | Language | Calls/sec | Time per call | CPU per call | vs plip | Spread | Peak RSS | Bytes/line |
|---:|---|---|---:|---:|---:|---:|---:|---:|---:|
| 1 | logback | Java | 1.36B | 0.7 ns | 2.0 ns | 2.28× | ±2% | 85 MB | – |
| 2 | pino | Node.js | 1.01B | 1.0 ns | 1.6 ns | 1.70× | ±37% | 70 MB | – |
| 3 | log4j2 | Java | 987.51M | 1.0 ns | 2.0 ns | 1.66× | ±13% | 87 MB | – |
| 4 | pino-buffered | Node.js | 918.17M | 1.1 ns | 1.7 ns | 1.54× | ±14% | 70 MB | – |
| 5 | plip-3.0.0 | Node.js | 672.69M | 1.5 ns | 2.0 ns | 1.13× | ±16% | 65 MB | – |
| 6 | **plip** | Node.js | 596.40M | 1.7 ns | 2.2 ns | 1.00× | ±20% | 66 MB | – |
| 7 | plip-buffered | Node.js | 594.15M | 1.7 ns | 2.3 ns | 1.00× | ±21% | 66 MB | – |
| 8 | tracing | Rust | 415.72M | 2.4 ns | 2.0 ns | 0.70× | ±66% | 2 MB | – |
| 9 | zerolog | Go | 225.74M | 4.4 ns | 4.4 ns | 0.38× | ±6% | 6 MB | – |
| 10 | slog | Go | 160.62M | 6.2 ns | 6.2 ns | 0.27× | ±27% | 7 MB | – |
| 11 | zap | Go | 24.71M | 40 ns | 60 ns | 0.04× | ±19% | 13 MB | – |
| 12 | logging | Python | 7.84M | 128 ns | 127 ns | 0.01× | ±1% | 15 MB | – |
| 13 | loguru | Python | 6.74M | 148 ns | 148 ns | 0.01× | ±1% | 24 MB | – |
| 14 | structlog | Python | 5.74M | 174 ns | 174 ns | 0.01× | ±1% | 22 MB | – |
| 15 | winston | Node.js | 849k | 1.18 µs | 1.18 µs | 0.00× | ±1% | 73 MB | – |

## Versions

| Logger | Version |
|---|---|
| plip | 3.0.0 |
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
