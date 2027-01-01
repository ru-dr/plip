# Roadmap & Features

This page outlines the current features, planned enhancements, and version history for Plip Logger.

## Current Version

**Plip v3.1.0** (Released January 2027)

## Feature Overview

### Core Features

- Colorful logger with syntax highlighting
- Seven distinct log levels (info, success, warn, error, debug, trace, verbose)
- Smart terminal color detection
- Fluent API with method chaining
- Full TypeScript support
- Environment-aware logging (Node.js, Bun, Deno, Browser; dev/prod modes)
- Customizable themes (per-level colors)
- Transport system (console, file with size-based rotation, browser, remote)
- Performance timers via `startTimer()`
- Severity threshold via `minLevel`, transport error reporting via `onError`
- Custom levels via `customLevels`, and `setMinLevel()` to change the threshold of a running logger
- Redaction of sensitive fields via `redact`, field conversion via `serializers`
- Buffered console output via `bufferOutput`
- `flush()` to drain all transports
- Structured output: one flat JSON record per entry, shared by the console, file, remote and browser sinks
- Zero-configuration setup

### Technical Capabilities

- Flexible Configuration System (programmatic, global or per-instance)
- Modular Architecture (core logger, transports, formatters, utilities)
- Extensibility (custom transports, custom themes)
- Broad compatibility (multiple package managers, SSR/CSR)
- Zero runtime dependencies, tree-shakeable (`"sideEffects": false`)
- Dual ESM + CommonJS build - both `import` and `require` are supported
- ESLint 9 flat config with `bun run lint` / `bun run lint:fix`
- Continuous integration (`.github/workflows/ci.yml`): typecheck, lint, tests with
  coverage, build, entrypoint smoke test and docs build

## Planned Features

### Next Release

- Built-in metrics collection
- React Native support

### Future Releases

- Encrypted logging
- Query language for logs
- Interactive log visualization dashboard
- Real-time log streaming
- OpenTelemetry integration
- Log grouping
- Web-based inspector

## Version History

### v3.1.0 (Current) - January 2027

- `redact`, `serializers` and `customLevels` options
- `setMinLevel()` changes the threshold of a running logger and its children
- Buffered output is written on SIGTERM and SIGINT

### v3.0.1 - December 2026

- `bufferOutput` option for batched console output
- Circular references, BigInt and error causes are logged safely

### v3.0.0 - December 2026

Breaking: JSON output is one flat record (`timestamp? level message requestId? <fields...> err?`)
with no `context` key, `LogEntry.context` replaced by `fields` and `err`, text log files
write one line per entry, `error` and `warn` go to stderr, `Logger` level methods are typed
`Promise<void>`, `FileTransportConfig.datePattern` removed. See
[Migrating from 2.x to 3.0](/guide/migration-v3).

- `toJsonRecord()` and `formatJsonLine()` exported, with the `SerializedLogEntry`,
  `JsonRecordOptions` and `SerializedError` types
- `FileTransportConfig.maxQueueSize` bounds the write queue
- Structured console output has a timestamp only with `enableTimestamp`

### v2.1.0 - December 2026

- Logging 3–4× faster with byte-identical output
- `ConsoleTransportConfig.useStdout` and a generic `BaseTransport<C>`
- `RemoteTransport` keeps one request in flight

### v2.0.0 - August 2026

Breaking: emoji support removed, `ConsoleTransportConfig.useSyntaxHighlighting`,
`colors.reset` and `colors.strikethrough` removed, duplicate `src/lib/` deleted.

- Severity threshold via `minLevel`, plus `LOG_LEVEL_SEVERITY` / `levelsAtOrAbove()`
- `flush()` on the logger and as an optional transport hook
- `onError` for transport failures, which were previously swallowed
- `enableTimestamp` and `enableStructuredOutput` implemented
- Zero runtime dependencies and a dual ESM/CommonJS build
- ESLint flat config and CI
- Correctness fixes across the console, file, remote and browser transports

### v1.2.0 - September 2025

- Transport system with Console, File, Browser, and Remote transports
- RemoteTransport with batching and error handling
- Enhanced logging configuration types and logger factory

### v1.1.0 - June 2025

- Added enterprise logger patterns
- Improved performance for high-volume environments
- Added Docker and CI/CD integration examples
- Enhanced customization options
- Framework-specific bindings for popular libraries

### v1.0.0 - June 2025

- Initial stable release with core functionality
- Seven log levels (info, success, warn, error, debug, trace, verbose)
- Terminal color support
- Comprehensive documentation

## Contribution Areas

We welcome community contributions in these areas:

- Framework integrations
- Performance improvements
- Documentation and examples
- Testing tools and methodologies

See our [Contributing Guide](../request/contributing.md) to get involved.

## Compatibility

Plip aims for broad compatibility across modern JavaScript environments.

| Platform / Technology | Version / Details                        |
|-----------------------|------------------------------------------|
| Node.js               | `engines: >=16`                          |
| TypeScript            | 5.x (peer dependency `^5`)               |
| Bun                   | Used for the test suite and build        |
| Deno, browsers        | Detected at runtime by `getRuntimeEnvironment()` |

For more detailed compatibility information, see our [Compatibility Guide](../guide/compatibility.md).
