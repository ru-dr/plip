# Logger benchmarks

These benchmarks compare plip with two widely used Node.js loggers and with the usual structured loggers in Go, Rust, Java and Python. There are two suites:

- **Microbenchmarks** ([RESULTS.md](./RESULTS.md)): five kinds of log call in a tight loop, written as JSON lines to a file on disk. They show what a single call costs.
- **Dummy app** ([app/RESULTS.md](./app/RESULTS.md)): the same small HTTP service in each language, load-tested with and without logging. It shows what logging costs a running service.

| Language | Loggers |
|---|---|
| Node.js | plip, pino, winston |
| Go | zap, zerolog, log/slog (standard library) |
| Rust | tracing + tracing-subscriber (JSON) |
| Java | Logback + logstash-logback-encoder, Log4j2 + JsonTemplateLayout (both through SLF4J) |
| Python | logging + python-json-logger, structlog, loguru |

## Scenarios

| Scenario | Call |
|---|---|
| `static` | `info("request handled")` |
| `fields` | `info("request handled", {method, path, status, durationMs, userId, cached})` |
| `child` | a child logger with `service` and `traceId` bound once, then `info("cart updated", {items: 3})` |
| `error` | `error("payment failed", err)`, with the error created once before the loop |
| `disabled` | `debug("cache lookup", {key, hit})` while the level is `info`, so nothing is written |

Each language uses its usual form of the call: an object argument in Node.js, typed fields in zap and zerolog, key/value pairs in slog, structlog and SLF4J, macros in tracing. For the child logger, each logger uses its own mechanism: `child()` in Node.js, `With()` in Go, `bind()` in structlog and loguru, a `LoggerAdapter` in stdlib logging, a span in tracing and the MDC in Java.

## How a run works

- Each run starts a fresh process: one logger, one scenario.
- The process makes the warmup calls, then times the measured calls, including the final flush, and reports the elapsed time.
- stdout and stderr go to one file on local disk, the way Docker, Kubernetes or systemd capture a service's logs.
- The runner counts the lines in the output file. A logger that writes fewer lines than calls fails the run, so dropping lines can't look fast.
- Peak memory (RSS) comes from GNU `time`.
- Runs are round-robin: run 1 of every logger and scenario, then run 2, and so on, so drift on the machine affects every logger alike. The tables show the median of 5 runs.

| Scenario | Timed calls | Warmup calls |
|---|---:|---:|
| `static`, `fields`, `child` | 200,000 | 50,000 |
| `error` | 100,000 | 20,000 |
| `disabled` | 5,000,000 | 500,000 |

## Configuration

Every logger runs with its standard production JSON setup, writing to stdout and logging from a single thread. Each one adds an ISO-8601 timestamp, the level and the message. Changes from the defaults:

- **pino**: `base: null`, which drops the default `pid` and `hostname`, and ISO time instead of epoch milliseconds. Its default destination writes asynchronously: lines logged while a write is in flight go out together in the next one. Two more setups are measured:
  - **pino-buffered**: `pino.destination({ minLength: 8192, sync: false })`, the kind of setup pino's docs suggest for the lowest overhead.
  - **pino-sync**: `pino.destination({ minLength: 8192, sync: true })`, the fastest pino setup we found. The lines still in its buffer are lost on exit, even a normal one, unless the program calls `flushSync()`.
- **zap**: production config with ISO-8601 time and caller off. Sampling is off, because it would drop most lines of a tight loop. zap still adds a `stacktrace` at error level, as it does by default.
- **tracing**: target and span list are off. The span's fields appear under `span`.
- **Logback**: `LogstashEncoder` defaults, so `@version`, `logger_name`, `thread_name` and `level_value` are included.
- **plip**: `enableStructuredOutput`, `enableTimestamp`, colors off. **plip-buffered** adds `bufferOutput: true`.

The output files differ in size because the default records differ. The results list bytes per line for each logger. loguru's `serialize=True` writes the largest records, by far.

## What to keep in mind

- **Standard output buffering differs by runtime, and each runtime keeps its default here.**
  - In Node.js it depends on the logger. plip and winston write through `process.stdout`, which is synchronous for files, and plip makes one write per line. pino writes asynchronously and batches under load: 206 writes for 20,000 lines, against 20,000 for plip and 218 for buffered plip.
  - Go's `os.Stdout` is unbuffered, and Rust's stdout is line-buffered, so both make one system call per line.
  - Java's console appenders flush after every event.
  - Python buffers redirected stdout in blocks, which saves system calls. Python still comes out slowest.
- **Errors differ by language.**
  - JavaScript, Java and Python errors carry a stack trace, and the loggers write it out.
  - Go and Rust errors have no stack trace, so those loggers write only the message, apart from zap's caller stack.
  - The error scenario therefore does less work in Go and Rust.
- **Log4j2 through SLF4J writes key/value pairs as strings** (`"status":"200"`). Values pass through the thread context, which stores strings.
- **Asynchronous modes are not measured.** That covers pino's worker-thread transports, Log4j2 async loggers and Logback's `AsyncAppender`. They move the write off the calling thread and trade durability for latency.
- **Multi-threaded contention is not measured.** Each benchmark logs from a single thread.
- **This is one machine.** Absolute numbers will change on yours. Comparisons within a language hold up better than comparisons across languages.

## Dummy app

Each language gets the same `GET /checkout?user=42` service. It builds a five-item order and returns it as JSON (about 260 bytes). With logging on, each request:

1. creates a child logger bound to `service` and a per-request `traceId`;
2. on every 50th request, logs `payment retry` with a newly created error (and its stack trace, where the language has one);
3. logs `request handled` with six fields: `method`, `path`, `status`, `durationMs`, `userId` and `items`.

| Language | Server |
|---|---|
| Node.js | `node:http` |
| Go | `net/http` |
| Rust | axum on tokio |
| Java | the JDK's `HttpServer` on virtual threads, Jackson for the response |
| Python | Starlette on uvicorn (one worker, uvloop, httptools) |

Each language also runs once with logging off. That run is the baseline the loggers are compared against.

How a run works:

- The server is pinned to one CPU core with `taskset`. This puts the single-threaded runtimes (Node.js, Python) and the multi-threaded ones on the same footing, like a one-vCPU container.
- bombardier runs on eight other cores. It holds 64 keep-alive connections, warms the server up for 10 s, then measures for 15 s.
- The server's stdout and stderr go to a file on disk.
- After each run, the log file must hold one `request handled` line per request served, or the run fails.
- Peak RSS is the server's `VmHWM`.
- Three rounds, round-robin, median.

**What to compare.** Read "throughput kept", meaning requests per second with logging as a share of the same app without it. That is the cost of logging. Raw requests per second mostly measure the HTTP stack, so they don't compare loggers across languages.

## Running it yourself

```sh
./setup.sh                     # install loggers, build bench programs
python3 run.py                 # all loggers, 5 runs (~10 minutes)
python3 run.py --runs 3 --only plip,pino,zap --scenarios fields,child
python3 report.py              # results.json → RESULTS.md
python3 app/run_app.py         # dummy apps, 3 runs (~25 minutes)
python3 app/report_app.py      # app/results.json → app/RESULTS.md
python3 run.py --merge --only plip,pino   # rerun some loggers, keep the other rows
python3 charts/make_images.py  # results → docs/public/bench/*.png
python3 run_exit.py            # which lines survive each kind of exit (~15 seconds)
python3 run_features.py        # cost of redact, serializers and custom levels (~1 minute)
python3 charts/make_compare.py # results → plip-vs-pino.html
```

You need Node.js, Go, Rust, Java 17+ (with `javac`), Python 3.13+, Bun (to build plip) and curl.
