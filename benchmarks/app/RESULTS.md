Measured 2026-12-23. Each server pinned to one CPU core, 64 keep-alive connections from bombardier on other cores, 10 s warmup then 15 s measured. Median of 3 runs, each in a fresh server process.

## Cost of logging

Throughput with each logger as a share of the same app with logging off. Higher is better. This is the number that compares across languages.

| Logger | Language | Throughput kept | Requests/sec | Without logging | p50 added | p99 added |
|---|---|---:|---:|---:|---:|---:|
| plip-buffered | Node.js | 83% | 68.5k | 82.5k | +0.16 ms | +0.23 ms |
| zerolog | Go | 81% | 87.9k | 108.8k | +0.15 ms | +0.31 ms |
| zap | Go | 76% | 82.8k | 108.8k | +0.19 ms | +0.41 ms |
| pino | Node.js | 73% | 60.4k | 82.5k | +0.17 ms | +0.36 ms |
| pino-buffered | Node.js | 72% | 59.7k | 82.5k | +0.19 ms | +0.36 ms |
| slog | Go | 71% | 76.7k | 108.8k | +0.24 ms | +0.63 ms |
| **plip** | Node.js | 70% | 57.8k | 82.5k | +0.22 ms | +0.42 ms |
| tracing | Rust | 59% | 114.5k | 193.7k | +0.20 ms | +0.35 ms |
| log4j2 | Java | 58% | 44.0k | 75.6k | +0.59 ms | +2.06 ms |
| winston | Node.js | 58% | 47.6k | 82.5k | +0.44 ms | +0.86 ms |
| structlog | Python | 57% | 22.0k | 38.6k | +1.29 ms | +1.59 ms |
| logback | Java | 55% | 41.2k | 75.6k | +0.27 ms | +3.32 ms |
| logging | Python | 43% | 16.8k | 38.6k | +2.26 ms | +2.46 ms |
| loguru | Python | 32% | 12.5k | 38.6k | +3.49 ms | +4.28 ms |

## Node.js

| Logger | Requests/sec | vs no logging | p50 | p99 | Spread | Peak RSS | Log written |
|---|---:|---:|---:|---:|---:|---:|---:|
| no logging | 82.5k | – | 0.84 ms | 1.21 ms | ±1% | 124 MB | – |
| plip-buffered | 68.5k | -17% | 1.01 ms | 1.44 ms | ±1% | 122 MB | 387 MB |
| pino | 60.4k | -27% | 1.02 ms | 1.57 ms | ±5% | 128 MB | 319 MB |
| pino-buffered | 59.7k | -28% | 1.03 ms | 1.57 ms | ±1% | 123 MB | 317 MB |
| **plip** | 57.8k | -30% | 1.06 ms | 1.64 ms | ±5% | 120 MB | 321 MB |
| winston | 47.6k | -42% | 1.29 ms | 2.08 ms | ±3% | 120 MB | 267 MB |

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
