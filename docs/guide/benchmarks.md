---
aside: false
pageClass: bench-page
---

# Benchmarks

plip is measured against pino and winston, the two most used Node.js loggers, and against the usual structured loggers in Go, Rust, Java and Python. There are two suites:

- **Microbenchmark.** One logger, one loop, as many lines as it can write to a file on disk.
- **Checkout service.** The same small HTTP service written in each language, load-tested with logging off and then with every request logged.

Every logger writes JSON lines to a file, the way a container runtime or systemd collects a service's logs. The code, the setup script and the raw `results.json` files are in [`benchmarks/`](https://github.com/ru-dr/plip/tree/main/benchmarks) on GitHub, along with the full methodology. The machine and settings are under [Test environment](#test-environment).

Some loggers appear in more than one setup:

| Name | Setup |
|---|---|
| plip | Default output: one write per line |
| plip, buffered | [`bufferOutput: true`](/api/configuration#bufferoutput-boolean-number). Lines are written once per event-loop turn, or at 16 KiB |
| pino | Default output: asynchronous writes. Lines logged while a write is in flight go out together in the next one |
| pino, async 8 KB | `pino.destination({ minLength: 8192, sync: false })` |
| pino, sync 8 KB | `pino.destination({ minLength: 8192, sync: true })`, the fastest pino setup we found |

The full result tables use the ids `plip-buffered`, `pino-buffered` (async) and `pino-sync`.

## What the numbers say

- **With default settings, plip and pino run at about the same speed.** With six fields plip writes 428k lines a second and pino 420k. plip is ahead when logging an error with its stack trace (414k vs 340k), and pino is ahead on child loggers (491k vs 461k).
- **Buffered plip writes 2.2 to 3.4 times as many lines as the fastest pino setup.** With six fields that is 1.19M lines a second against 542k. Both batch their writes, so most of the gap is the cost of building and queuing each line.
- **In the checkout service the gap is much smaller.** Buffered plip keeps 86% of the no-logging throughput, pino 79% with its sync 8 KB buffer and 67% by default. Unbuffered plip keeps 66%. In a separate test of eight back-to-back pairs, buffered plip served a median of 9% more requests than sync 8 KB pino, with a range of 5% to 27%. In an earlier session pino was about 5% ahead in two rounds, so expect the result to vary.
- **The pino 8 KB setups hold lines back.** They write nothing until 8 KB has collected, unless `periodicFlush` is set. With `sync: true`, lines still in the buffer are lost even on a normal exit unless the program calls `flushSync()`. Buffered plip writes at the end of each event-loop turn, on exit, and on SIGTERM and SIGINT.
- **plip uses less memory than default pino in the microbenchmark.** Its peak RSS stays at 69–71 MB, against 136–177 MB for default pino, whose lines queue up behind the asynchronous writes. With the sync 8 KB buffer pino uses about as little as plip. Inside a real service the difference mostly disappears, because Node.js itself is most of the memory.
- **A call below the level costs plip about 1.5 ns.** pino costs 0.9 ns and winston 1.18 µs.
- **winston and the Python loggers are the slowest group.** winston keeps 55% of the service's throughput. loguru keeps 32%.

## Test environment

The Node.js numbers were measured on 2026-12-30 and the other languages on 2026-12-23, all on one machine.

| | Details |
|---|---|
| Machine | Laptop, AMD Ryzen AI 9 HX 370 (12 cores, 24 threads, up to 5.16 GHz), 15 GB RAM |
| Storage | NVMe SSD, btrfs. Every log is written to a real file, not `/dev/null` |
| OS | Fedora 45, Linux 7.3.11 for Node.js, 7.3.8 for the other languages |
| CPU power | `amd-pstate-epp` driver, `powersave` governor, boost on, balanced platform profile. Not tuned for benchmarking, so compare loggers with each other, not with other machines |
| Runtimes | Node.js 22.23.4, Go 1.27.4, Rust 1.100.0, OpenJDK 25.0.5.1, Python 3.15.2 |
| Loggers | pino 10.4.0, winston 3.19.0, zap 1.28.0, zerolog 1.35.1, slog (stdlib), tracing 0.1.45, Logback 1.5.32, Log4j2 2.26.1, logging (stdlib) with python-json-logger 4.2.0, structlog 26.1.0, loguru 0.8.0. plip is the 3.0.1 source |

### Microbenchmark method

- Each logger runs in a fresh process, in round-robin order with the others. The result is the median of 5 runs.
- 200,000 timed calls after 50,000 warmup calls (100,000 after 20,000 for errors, 5,000,000 after 500,000 below the level).
- The timer includes the final flush. The runner counts the lines in the output file, and a run that wrote fewer lines than calls fails.
- CPU time is user + system time of the whole process over the timed loop. Peak memory is the process's maximum RSS, from GNU `time`.

### Checkout service method

- Servers: Node.js `http`, Go `net/http`, Rust axum, Java `HttpServer` on virtual threads, Python Starlette on uvicorn.
- Each server is pinned to one CPU core with `taskset`, like a one-vCPU container. bombardier runs on 8 other cores with 64 keep-alive connections.
- 10 seconds of warmup, then 15 seconds measured. The result is the median of 3 runs, each in a fresh server process. Peak memory is the server's `VmHWM`.

## Features

<img class="bench-img light" src="/bench/features-light.png" alt="Feature comparison of plip, pino and winston">
<img class="bench-img dark" src="/bench/features-dark.png" alt="Feature comparison of plip, pino and winston">

## Microbenchmark

<img class="bench-img light" src="/bench/node-micro-light.png" alt="Log lines per second in Node.js, for two plip setups, three pino setups and winston in four scenarios">
<img class="bench-img dark" src="/bench/node-micro-dark.png" alt="Log lines per second in Node.js, for two plip setups, three pino setups and winston in four scenarios">

<img class="bench-img light" src="/bench/node-table-light.png" alt="Node.js loggers with lines per second, CPU per call and peak memory">
<img class="bench-img dark" src="/bench/node-table-dark.png" alt="Node.js loggers with lines per second, CPU per call and peak memory">

<img class="bench-img light" src="/bench/languages-micro-light.png" alt="Log lines per second with six fields, across Node.js, Go, Rust, Java and Python loggers">
<img class="bench-img dark" src="/bench/languages-micro-dark.png" alt="Log lines per second with six fields, across Node.js, Go, Rust, Java and Python loggers">

<img class="bench-img light" src="/bench/cpu-micro-light.png" alt="CPU time per log line with six fields, across every logger">
<img class="bench-img dark" src="/bench/cpu-micro-dark.png" alt="CPU time per log line with six fields, across every logger">

<img class="bench-img light" src="/bench/languages-table-light.png" alt="Every logger with lines per second, CPU per call and peak memory">
<img class="bench-img dark" src="/bench/languages-table-dark.png" alt="Every logger with lines per second, CPU per call and peak memory">

## Checkout service

Each server answers `GET /checkout?user=N` by building a five-item order, computing its total and sending it back as JSON. With logging on, it creates a child logger per request bound to a trace id and writes one line with six fields. One request in 50 also logs an error with its stack trace. Each server is pinned to one CPU core. The load comes from bombardier with 64 connections on other cores.

Raw requests per second do not compare across languages, because the frameworks differ. The share of throughput a logger keeps does.

<img class="bench-img light" src="/bench/languages-app-light.png" alt="Share of no-logging throughput each logger keeps in the checkout service">
<img class="bench-img dark" src="/bench/languages-app-dark.png" alt="Share of no-logging throughput each logger keeps in the checkout service">

<img class="bench-img light" src="/bench/node-app-light.png" alt="Requests per second of the Node.js checkout service with each logger">
<img class="bench-img dark" src="/bench/node-app-dark.png" alt="Requests per second of the Node.js checkout service with each logger">

<img class="bench-img light" src="/bench/latency-app-light.png" alt="p99 latency added by each logger in the checkout service">
<img class="bench-img dark" src="/bench/latency-app-dark.png" alt="p99 latency added by each logger in the checkout service">

<img class="bench-img light" src="/bench/memory-node-app-light.png" alt="Peak memory of the Node.js checkout service with each logger">
<img class="bench-img dark" src="/bench/memory-node-app-dark.png" alt="Peak memory of the Node.js checkout service with each logger">

## Caveats

- Buffered output trades durability for speed. Lines still in the buffer are lost on SIGKILL. A normal exit, an uncaught exception, SIGTERM and SIGINT still write them.
- Each runtime keeps its default output buffering otherwise. Default plip makes one synchronous write per line. Default pino writes asynchronously and batches under load: it made 206 writes for 20,000 lines, against 20,000 for plip and 218 for buffered plip. Go and Rust make one system call per line, and Python buffers in blocks.
- Go and Rust errors carry no stack trace, so their error scenario does less work.
- Worker-thread and async modes such as pino transports and Log4j2 async loggers are not measured.
- Logback's peak memory in the service (3.9 GB) comes from requests queuing on virtual threads under load, not from the logger's own buffers.
- All results come from one machine. Comparisons within a language transfer better than comparisons across languages.

## Full results: microbenchmark

<!--@include: ../../benchmarks/RESULTS.md-->

## Full results: checkout service

<!--@include: ../../benchmarks/app/RESULTS.md-->
