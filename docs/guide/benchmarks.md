---
aside: false
pageClass: bench-page
---

# Benchmarks

plip is measured against pino and winston, the two most used Node.js loggers, and against the usual structured loggers in Go, Rust, Java and Python. There are two suites:

- **Microbenchmark.** One logger, one loop, as many lines as it can write to a file on disk.
- **Checkout service.** The same small HTTP service written in each language, load-tested with logging off and then with every request logged.

Every logger writes JSON lines to a file, the way a container runtime or systemd collects a service's logs. The code, the setup script and the raw `results.json` files are in [`benchmarks/`](https://github.com/ru-dr/plip/tree/main/benchmarks) on GitHub, along with the full methodology.

"plip, buffered" is plip with [`bufferOutput: true`](/api/configuration#bufferoutput-boolean-number). Lines are collected and written once per event-loop turn. "pino, buffered" is pino with `pino.destination({ minLength: 8192 })`.

## What the numbers say

- **Unbuffered, plip and pino run at about the same speed.** With six fields plip writes 415k lines a second and pino 424k. plip is ahead when logging an error with its stack trace (417k vs 339k). pino is slightly ahead on a message alone and on child loggers. Apart from errors, the gaps are within run-to-run noise.
- **Buffered plip is 2.5 to 5.5 times faster than unbuffered plip.** It writes 1.17M lines a second with six fields and 2.88M with a message alone. One write system call per line is most of what a log line costs, and buffering removes it. pino's buffered destination did not get faster in these runs.
- **In the checkout service, buffered plip keeps 83% of the no-logging throughput.** That is the highest share of any logger measured, ahead of zerolog (81%) and zap (76%). Unbuffered plip keeps 70% and pino 73%. Buffered plip also adds the least p99 latency, 0.23 ms.
- **plip uses about half the memory of pino in the microbenchmark.** Its peak RSS stays at 69–71 MB, against 136–177 MB for pino and 271–513 MB for winston. Inside a real service the difference mostly disappears, because Node.js itself is most of the memory.
- **A call below the level costs plip about 1.7 ns.** pino costs 1.0 ns and winston 1.18 µs.
- **winston and the Python loggers are the slowest group.** winston keeps 58% of the service's throughput. loguru keeps 32%.

## Features

<img class="bench-img light" src="/bench/features-light.png" alt="Feature comparison of plip, pino and winston">
<img class="bench-img dark" src="/bench/features-dark.png" alt="Feature comparison of plip, pino and winston">

## Microbenchmark

<img class="bench-img light" src="/bench/node-micro-light.png" alt="Log lines per second in Node.js, for plip, buffered plip, pino, buffered pino and winston in four scenarios">
<img class="bench-img dark" src="/bench/node-micro-dark.png" alt="Log lines per second in Node.js, for plip, buffered plip, pino, buffered pino and winston in four scenarios">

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

- Buffered output trades durability for speed. Lines still in the buffer are lost if the process is killed by a signal without exiting through `process.exit`. A normal exit and an uncaught exception still write them.
- Each runtime keeps its default output buffering otherwise. Node.js writes each line synchronously, Go and Rust make one system call per line, and Python buffers in blocks.
- Go and Rust errors carry no stack trace, so their error scenario does less work.
- Async modes such as pino transports and Log4j2 async loggers are not measured.
- Logback's peak memory in the service (3.9 GB) comes from requests queuing on virtual threads under load, not from the logger's own buffers.
- All results come from one machine. Comparisons within a language transfer better than comparisons across languages.

## Full results: microbenchmark

<!--@include: ../../benchmarks/RESULTS.md-->

## Full results: checkout service

<!--@include: ../../benchmarks/app/RESULTS.md-->
