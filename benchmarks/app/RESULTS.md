Measured 2026-12-23. Each server pinned to one CPU core, 64 keep-alive connections from bombardier on other cores, 10 s warmup then 15 s measured. Median of 3 runs, each in a fresh server process.

The Node.js rows were measured again on 2026-12-30, all in one session.

## Cost of logging

Throughput with each logger as a share of the same app with logging off. Higher is better. This is the number that compares across languages.

| Logger | Language | Throughput kept | Requests/sec | Without logging | p50 added | p99 added |
|---|---|---:|---:|---:|---:|---:|
| plip-buffered | Node.js | 86% | 73.8k | 85.4k | -0.07 ms | +0.22 ms |
| zerolog | Go | 81% | 87.9k | 108.8k | +0.15 ms | +0.31 ms |
| pino-sync | Node.js | 79% | 67.8k | 85.4k | +0.01 ms | +0.34 ms |
| pino-buffered | Node.js | 78% | 66.7k | 85.4k | +0.08 ms | +0.25 ms |
| zap | Go | 76% | 82.8k | 108.8k | +0.19 ms | +0.41 ms |
| slog | Go | 71% | 76.7k | 108.8k | +0.24 ms | +0.63 ms |
| pino | Node.js | 67% | 57.6k | 85.4k | +0.23 ms | +0.73 ms |
| **plip** | Node.js | 66% | 56.7k | 85.4k | +0.30 ms | +0.66 ms |
| tracing | Rust | 59% | 114.5k | 193.7k | +0.20 ms | +0.35 ms |
| log4j2 | Java | 58% | 44.0k | 75.6k | +0.59 ms | +2.06 ms |
| structlog | Python | 57% | 22.0k | 38.6k | +1.29 ms | +1.59 ms |
| winston | Node.js | 55% | 47.2k | 85.4k | +0.44 ms | +1.13 ms |
| logback | Java | 55% | 41.2k | 75.6k | +0.27 ms | +3.32 ms |
| logging | Python | 43% | 16.8k | 38.6k | +2.26 ms | +2.46 ms |
| loguru | Python | 32% | 12.5k | 38.6k | +3.49 ms | +4.28 ms |

## Node.js

| Logger | Requests/sec | vs no logging | p50 | p99 | Spread | Peak RSS | Log written |
|---|---:|---:|---:|---:|---:|---:|---:|
| no logging | 85.4k | – | 0.84 ms | 1.18 ms | ±2% | 120 MB | – |
| plip-buffered | 73.8k | -14% | 0.77 ms | 1.40 ms | ±8% | 124 MB | 403 MB |
| pino-sync | 67.8k | -21% | 0.84 ms | 1.52 ms | ±7% | 123 MB | 357 MB |
| pino-buffered | 66.7k | -22% | 0.92 ms | 1.43 ms | ±7% | 124 MB | 341 MB |
| pino | 57.6k | -33% | 1.07 ms | 1.91 ms | ±4% | 123 MB | 309 MB |
| **plip** | 56.7k | -34% | 1.14 ms | 1.84 ms | ±0% | 124 MB | 313 MB |
| winston | 47.2k | -45% | 1.28 ms | 2.31 ms | ±2% | 120 MB | 260 MB |

## Go

| Logger | Requests/sec | vs no logging | p50 | p99 | Spread | Peak RSS | Log written |
|---|---:|---:|---:|---:|---:|---:|---:|
| no logging | 108.8k | – | 0.57 ms | 1.37 ms | ±4% | 15 MB | – |
| zerolog | 87.9k | -19% | 0.72 ms | 1.68 ms | ±5% | 15 MB | 498 MB |
| zap | 82.8k | -24% | 0.76 ms | 1.78 ms | ±9% | 15 MB | 464 MB |
| slog | 76.7k | -29% | 0.81 ms | 2.00 ms | ±1% | 16 MB | 427 MB |

## Rust

| Logger | Requests/sec | vs no logging | p50 | p99 | Spread | Peak RSS | Log written |
|---|---:|---:|---:|---:|---:|---:|---:|
| no logging | 193.7k | – | 0.33 ms | 0.42 ms | ±1% | 5 MB | – |
| tracing | 114.5k | -41% | 0.53 ms | 0.77 ms | ±2% | 5 MB | 740 MB |

## Java

| Logger | Requests/sec | vs no logging | p50 | p99 | Spread | Peak RSS | Log written |
|---|---:|---:|---:|---:|---:|---:|---:|
| no logging | 75.6k | – | 0.81 ms | 1.70 ms | ±5% | 157 MB | – |
| log4j2 | 44.0k | -42% | 1.40 ms | 3.76 ms | ±5% | 184 MB | 234 MB |
| logback | 41.2k | -45% | 1.08 ms | 5.01 ms | ±4% | 3858 MB | 307 MB |

## Python

| Logger | Requests/sec | vs no logging | p50 | p99 | Spread | Peak RSS | Log written |
|---|---:|---:|---:|---:|---:|---:|---:|
| no logging | 38.6k | – | 1.56 ms | 2.11 ms | ±5% | 38 MB | – |
| structlog | 22.0k | -43% | 2.86 ms | 3.71 ms | ±5% | 40 MB | 135 MB |
| logging | 16.8k | -57% | 3.83 ms | 4.57 ms | ±6% | 39 MB | 107 MB |
| loguru | 12.5k | -68% | 5.06 ms | 6.40 ms | ±2% | 41 MB | 336 MB |
