# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [3.1.0] - 2027-01-01

### Added
- `redact` hides sensitive fields by path (`user.token`, `items[*].card`, `*.secret`)
  in JSON, text output, and what custom transports receive, including `entry.args`.
  It takes a list of paths, or `{ paths, censor, remove }`. Paths into `Error`
  arguments start with `err`. An invalid path throws when the logger is created.
- `serializers` converts top-level fields by name before they are logged.
- `customLevels` adds levels as typed methods, for example `{ fatal: 70 }`. They work
  with `minLevel` and `enabledLevels`, and go to stderr from severity 50 up.
- `logger.setMinLevel(level)` changes the threshold of a logger in use, together with
  its parent and child loggers.
- Loggers that use none of these are as fast as before. See `benchmarks/run_features.py`.
- Buffered output is written when the process gets SIGTERM or SIGINT. Before, lines
  logged in the same event-loop turn as the signal were lost unless the app exited
  through `process.exit`. If the app has its own handler for the signal, plip writes
  its lines and leaves the shutdown to that handler. If it has none, the signal ends
  the process as before, with the same exit status. SIGKILL still loses lines that
  are in the buffer.

## [3.0.1] - 2026-12-23

### Added
- `bufferOutput` option for the default console output, and `buffer` on
  `ConsoleTransport`. Lines are collected and written once per event-loop turn,
  or sooner when the buffer reaches its size (`true` means 16 KiB, a number sets
  the size in characters). Buffered output writes 2.5 to 5.5 times as many lines
  a second. Lines still buffered are written on a normal exit, on `process.exit`
  and after an uncaught exception, and `ConsoleTransport.flush()` writes them on
  demand. A process killed by a signal loses them, so exit through
  `process.exit` in signal handlers.
- Benchmarks against pino, winston and loggers in Go, Rust, Java and Python, in
  `benchmarks/` and on the docs site.

### Fixed
- A circular reference or a BigInt in a logged object or field no longer
  throws. Circular references are written as `"[Circular]"` and BigInts as
  strings. A value that still cannot be serialized is written as
  `"[Unserializable: <reason>]"`. The fast path for ordinary values is
  unchanged.
- Errors keep their own enumerable properties (such as `code` or `statusCode`)
  in `err`, and their `cause`, serialized recursively up to 8 levels deep.

### Changed
- Child loggers share their parent's level cache instead of resolving levels
  again for every child.

## [3.0.0] - 2026-12-18

Structured output becomes a flat, searchable JSON record, and the console sends
errors to stderr. The human console output looks exactly as in 2.x. See
`docs/guide/migration-v3.md` for upgrade steps.

### Changed
- **BREAKING**: JSON output is one flat record, the same in structured console
  output, `JsonFormatter`, `FileTransport` (json), the `RemoteTransport` payload and
  `BrowserTransport` storage. Keys come in this order:
  `timestamp`, `level`, `message`, `requestId`, then fields, then `err`.
  Objects passed to a log call and the logger's context become top-level fields
  instead of being pretty-printed into `message`, and the `context` key is gone.
  Errors go to `err` as `{ name, message, stack }` (an array when several).
  ```json
  {"timestamp":"2026-12-18T05:48:31.665Z","level":"info","message":"request handled","reqId":"abc","userId":42}
  {"timestamp":"2026-12-18T05:48:31.666Z","level":"error","message":"failed","userId":42,"err":{"name":"Error","message":"boom","stack":"Error: boom\n    at …"}}
  ```
  A field named like a core key is written with a `_` prefix (`_level`), so core
  keys are never overridden. A context `requestId` that is also the entry's
  request id is written once, as `requestId`. An error logged on its own uses its
  message as `message`.
- **BREAKING**: `LogEntry` and `FormattedLogEntry` carry `message` (the text
  arguments only), `fields` and `err` instead of `context`. `args` still holds the
  raw arguments. Custom transports that read `entry.context` or expect objects in
  `entry.message` need updating.
- **BREAKING**: `error` and `warn` are written to stderr (`console.error` /
  `console.warn` on the console fallback); other levels stay on stdout.
- **BREAKING**: text log files (`TextFormatter`) write one line per entry: fields
  as compact JSON after the message, errors as `err=Name: message` with the stack,
  and line breaks escaped as `\n`.
- **BREAKING**: the Next.js and React adapters log failures as `Error` objects, so
  they appear in `err` instead of `error` and `stack` fields.
- The `Logger` interface types the level methods as returning `Promise<void>`,
  matching what `PlipLogger` returns.
- Structured JSON lines are about 4–11% faster to build, mostly for child loggers.
  Plain console text is about 4% slower, because every call now builds the shared
  entry model.

### Added
- `toJsonRecord()` and `formatJsonLine()` build the JSON record or line for any
  entry; types `SerializedLogEntry`, `JsonRecordOptions` and `SerializedError`.
- `FileTransportConfig.maxQueueSize` (default 10000, minimum 1): when the write
  queue is full, new entries are dropped and one error per burst is reported
  through `onError`.

### Removed
- **BREAKING**: `FileTransportConfig.datePattern`. It was never used.

### Fixed
- Structured output includes `timestamp` only when `enableTimestamp` is on. It used
  to be written regardless of the option.
- Text log files no longer split one entry over several lines.
- `FileTransport` memory no longer grows without bound when the disk is slower than
  the log rate.

## [2.1.0] - 2026-12-18

A performance release: logging is 3–4× faster with byte-identical output. See
**Behavior changes** below before upgrading.

### Changed
- Faster logging: a call now runs synchronously from start to finish. Before, each
  call went through two nested `async` functions, which cost two promises plus await
  continuations, even for a call below the level threshold that printed nothing. A
  promise is now created only when a transport returns one. A filtered-out call
  returns a shared, already-resolved promise and builds nothing. Measured on Node 22
  (stdout to `/dev/null`, median of 5 runs) with every change in this release:
  plain text 322k → 1.18M calls/s, JSON 222k → 923k, child logger 196k → 831k,
  colored 175k → 659k, filtered-out 18M → 47M.
- Less work per call: structured-output mode no longer builds the text line it then
  discards, whether a logger has context is decided once per instance, and argument
  joining no longer creates temporary arrays.
- Colored output (the default) is about 1.9× faster. Composed colors are applied in
  one pass, logged objects are highlighted with a single-pass tokenizer, and each
  object is serialized once instead of twice. `highlightCode` and `highlightJson`
  behave as before.
- On Node and Bun the console transport writes straight to `process.stdout`
  (11–23% faster). If `console.log` has been replaced, for example by a test spy,
  output goes through it as before. Browsers, Deno, worker threads and `process`
  shims keep using `console.log`.
- Timestamps are formatted from a per-second cached prefix (`toISOString` cost
  about 400 ns per call), and structured JSON lines are built directly with the
  child context serialized once per logger.
- The level check is resolved once per logger instead of reading `NODE_ENV` and
  scanning the level list on every call. Changing `NODE_ENV` after a logger has
  logged is no longer picked up by `devOnly`.
- `FileTransport` batches all entries logged in the same tick into one write.
  200k lines: 267k → 607k calls/s, peak heap 332 MB → 58 MB.
- `BrowserTransport` keeps stored entries in memory instead of parsing and
  re-serializing the whole array on every call. Storage is no longer re-read
  between calls, so a second tab writing the same key overwrites it.
- Internal cleanup across the package: duplicated logic removed, presets and the
  theme derived from the defaults, and transports share one entry serializer. No
  public API change.

### Added
- `ConsoleTransportConfig.useStdout` (default `true`): set `false` to always log
  through `console.log`, for setups that patch the console before plip loads.
- `BaseTransport` takes its config type as a generic parameter
  (`BaseTransport<C extends TransportConfig = TransportConfig>`), so custom
  transports get a typed `this.config`. Existing subclasses compile unchanged.

### Fixed
- `RemoteTransport` keeps one request in flight, with at most 1000 entries each.
  A burst of 200k entries used to start 20,000 concurrent requests.

### Behavior changes
Output is byte-identical to 2.0.1, level methods still return a promise that
resolves once asynchronous transports finish, and transport errors still reach
`onError`. These details did change:
- Console output on Node and Bun is written to `process.stdout`. A spy or mock on
  `console.log` installed *before* plip is imported (for example in a Jest setup
  file) no longer sees it; pass `useStdout: false` to a `ConsoleTransport` to keep
  the old routing. Spies installed after import still work.
- `devOnly` reads `NODE_ENV` once per logger, on its first log call.
- `RemoteTransport` sends one request at a time.
- `BrowserTransport` does not re-read storage between calls.
- Objects' `toJSON` methods and getters run once per log call instead of twice
  when syntax highlighting is on.
- `csrConfig.enabledLevels` lists the same levels in the standard order, and
  `createPlip()` no longer sets `minLevel` and `onError` keys to `undefined`.

## [2.0.1] - 2026-08-18

No runtime changes; the published `dist/` output is identical to 2.0.0.

### Changed
- Test files are now type-checked. `tsconfig.json` excludes `tests/**` because it is
  the emit config, so `bun run typecheck` never saw them; a new `tsconfig.test.json`
  (`noEmit`, `src` + `tests`) is checked alongside it in the same script and in CI.
- Removed `await` from calls to `logger.info()` / `logger.error()` in tests. Those
  methods return `void`, so the `await` was a no-op (ts(80007)).
- Fixed a type error in `tests/adapters.test.ts` surfaced by the new check:
  `withAPIRoute` infers its signature from the handler, so the zero-argument test
  handlers could not be called with a request.

### Added
- `packages/npm/DEVELOPMENT.md`, a contributor guide for the package: source layout,
  build pipeline, and a note that `README.md`, `LICENSE` and `CHANGELOG.md` inside the
  package are generated copies of the repo-root files.

## [2.0.0] - 2026-08-10

### Removed
- **BREAKING**: Emoji support removed entirely. `enableEmojis`, `logger.withEmojis()`,
  `supportsEmoji()`, `PlipTheme.emojis` and `ConsoleTransportConfig.useEmojis` no longer
  exist. Log output is now `[LEVEL] message`.
- **BREAKING**: `ConsoleTransportConfig.useSyntaxHighlighting` removed. The logger owns
  formatting; the console transport only decides whether to keep ANSI colors (`useColors`).
- Duplicate `src/lib/` directory deleted. Import from the package root or `src/core/`.

### Added
- `minLevel` config key and chainable `logger.minLevel(level)`: a severity
  threshold, so "warn and above" no longer requires listing levels by hand.
  Exported alongside `LOG_LEVEL_SEVERITY`, `levelsAtOrAbove()` and
  `meetsMinLevel()`.
- `logger.flush(): Promise<void>`, plus an optional `Transport.flush()` hook.
  File and remote transports implement it, so buffered logs can be drained
  before a process exits.
- `onError` on both `PlipConfig` and `TransportConfig`. Transport failures used
  to be swallowed by `Promise.allSettled`; they now reach the handler, or
  `console.error` when none is set.
- CommonJS build. `require('@ru-dr/plip')` works: ESM at `dist/esm`, CJS at
  `dist/cjs`, resolved through the `exports` map.
- ESLint 9 flat config with `lint`/`lint:fix` scripts, a `typecheck` script, and
  a CI workflow running typecheck, lint, tests with coverage, build and an
  entrypoint smoke test.
- Test suite grown from 78 to 147 tests. RemoteTransport went from 6% to 93%
  line coverage, BrowserTransport 32% to 100%, FileTransport 73% to 100%, and
  the React/Next.js adapters from ~50% to ~99%.
- `enableTimestamp` and `enableStructuredOutput` are now implemented. They were
  accepted as config but ignored: timestamps prefix console output with an ISO
  string, and structured output emits one JSON object per line.

### Fixed
- `withColors()`, `withSyntaxHighlighting()` and `levels()` had no effect on
  console output, because the default console transport re-formatted entries from its own
  construction-time config. The transport now honours the logger's formatting.
- Derived loggers (`configure()`, `withContext()`, `child()`) no longer end up with
  half-closed copies of shared transports; a logger family shares one transport manager.
- `isDevelopment()`/`isProduction()` no longer throw in browser bundles that lack a
  `process` shim.
- `FileTransport` no longer drops entries queued during an in-flight write, and writes are
  serialized and awaited instead of using blocking `appendFileSync`.
- `TextFormatter` writes the raw message, so ANSI color codes no longer leak into log
  files. `LogEntry.message` is now always uncolored; only `formattedMessage` carries color.
- `Error` arguments now log their message and stack instead of serializing to `{}`.
- `getRuntimeEnvironment()` reports `"deno"` on Deno instead of `"node"`.
- `RemoteTransport` no longer keeps a Node process alive via its flush timer,
  and no longer round-trips every entry through `JSON.parse`.
- `BrowserTransport` localStorage trimming no longer re-serializes the whole log
  array once per dropped entry.
- JSON syntax highlighting no longer corrupts values that contain quotes or
  colons (for example URLs); it now matches whole JSON tokens.

### Changed
- **Zero runtime dependencies**: `cli-color` was replaced with inlined ANSI
  escape codes, so nothing extra ships to browser bundles. `"sideEffects": false`
  marks the package tree-shakeable.
- `requestId` now prefers a `requestId` found in the logger context, so
  `child({ requestId })` correlates a real request. The generated fallback uses
  `crypto.randomUUID()` instead of `Math.random()`.
- `README.md`, `LICENSE` and `CHANGELOG.md` are copied into the package at build
  time, so they actually reach the published tarball.
- Added an `exports` map to `package.json`. The `files` field no longer lists
  paths outside the package directory, which npm ignored.
- `PlipTheme` colors are typed as `ColorFn` instead of `any`, and `ColorFn` is
  exported.
- Removed `colors.strikethrough`, which returned its input unchanged, and
  `colors.reset`, which was a screen-clearing string rather than a color
  function.
- Documentation no longer advertises ports to other languages. Plip is a
  JavaScript/TypeScript library.
- Documentation corrected throughout: removed references to APIs that never
  existed (`time()`/`timeEnd()`, `new Logger()`, `createLogger()`, `fatal()`,
  `withPrefix()`, `logger.config`, `.pliprc.json` config files, `PLIP_*`
  environment variables, the `PLIP_E*` error-code system) and fixed example
  output to match real formatting.

## [1.2.0] - 2025-09-29

### Added
- RemoteTransport for logging to remote servers with batching and error handling
- Transport system with Console, File, Browser, and Remote transports
- Enhanced logging configuration types and logger factory

### Tests
- Comprehensive tests for formatters, transports, and performance utilities

### Changed
- Organized code structure and improved documentation

## [1.1.0] - 2025-06-02

### Added
- Enterprise logger patterns for high-volume production environments
- Docker integration examples and containerization support
- CI/CD pipeline integration templates and configurations
- Enhanced customization options for themes and output formats
- Framework-specific bindings for popular libraries (React, Vue, Angular)

### Improved
- Significant performance optimizations for high-volume logging scenarios
- Reduced memory footprint and faster log processing
- Better handling of concurrent logging operations

### Documentation
- Added enterprise deployment guides
- Docker setup and best practices documentation
- CI/CD integration examples for GitHub Actions, Jenkins, and GitLab
- Framework integration guides and examples

## [1.1.1] - 2025-06-03

### Added
- **Monorepo Support**: Plip Logger now works seamlessly in monorepo setups.
- **Multi-Language Folder Structure Support**: Added support for structured logging setups in languages beyond JavaScript (early-stage support).

## [1.0.0] - 2025-06-01

### Added
- Beautiful colorful logger
- Seven distinct log levels (info, success, warn, error, debug, trace, verbose)
- Smart color detection for terminals
- JSON syntax highlighting for objects
- Fluent API with method chaining
- Full TypeScript support with type definitions
- Environment-aware logging (development/production modes)
- Customizable themes (colors)
- Zero-configuration setup with sensible defaults
- Comprehensive documentation and examples

### Features
- Multiple package manager support (npm, yarn, pnpm, bun)
- Terminal capability auto-detection
- Configurable log level filtering
- Silent mode support
- Development-only logging mode
- Custom color schemes
- Framework integration examples (Express.js)
- Error handling patterns

[Unreleased]: https://github.com/ru-dr/plip/compare/v2.0.0...HEAD
[2.0.0]: https://github.com/ru-dr/plip/compare/v1.2.0...v2.0.0
[1.2.0]: https://github.com/ru-dr/plip/compare/v1.1.1...v1.2.0
[1.1.1]: https://github.com/ru-dr/plip/compare/v1.1.0...v1.1.1
[1.1.0]: https://github.com/ru-dr/plip/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/ru-dr/plip/releases/tag/v1.0.0
