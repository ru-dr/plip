# Transports API

Complete API reference for Plip transport classes and configurations.

## Overview

Transports control where and how log messages are delivered. Plip includes several built-in transports:

- **ConsoleTransport**: Logs to the console (default)
- **FileTransport**: Logs to files with optional rotation
- **RemoteTransport**: Sends logs to remote servers with batching
- **BrowserTransport**: Browser-specific logging with localStorage support

## BaseTransport

All transports extend from `BaseTransport` and implement the `Transport` interface.

```typescript
interface Transport {
  name: string;
  log(entry: FormattedLogEntry): void | Promise<void>;
  shouldLog?(level: LogLevel): boolean;
  configure?(config: Partial<TransportConfig>): void;
  flush?(): void | Promise<void>;
  close?(): void | Promise<void>;
}
```

`flush()` is optional. When present it is called by `Logger.flush()` and should drain whatever the transport has buffered. Transports that write synchronously do not need it.

`BaseTransport` takes its config type as a generic parameter, `BaseTransport<C extends TransportConfig = TransportConfig>`, so a subclass gets a typed `this.config`. It implements `shouldLog` (from `level` and `silent`), `configure` and an empty `close`, and gives subclasses `reportError(error)`, which routes a failure to `onError`.

## TransportConfig

Base configuration interface for all transports.

```typescript
interface TransportConfig {
  name: string;           // Unique transport identifier
  level?: LogLevel[];     // Log levels to handle (default: all)
  silent?: boolean;       // Disable this transport (default: false)
  onError?: LogErrorHandler; // Receives delivery failures (default: console.error)
}
```

### Error Reporting

Transport failures are not swallowed. When a transport throws or rejects, the error is passed to `onError` as `(error, transportName)`; with no handler set it is reported with `console.error`. One failing transport never stops the others.

```typescript
const fileTransport = new FileTransport({
  name: 'file',
  filename: '/var/log/app.log',
  onError: (error, transportName) => {
    metrics.increment('log_transport_failure', { transport: transportName });
  }
});
```

A logger-level `onError` (see [Configuration API](/api/configuration)) covers transports that do not define one of their own.

## ConsoleTransport

Prints each entry's `formattedMessage`. `error` and `warn` go to stderr; every other level goes to stdout.

Formatting is owned by the logger: the level prefix (for example `[INFO]`), colors, and object highlighting are all applied before the entry reaches the transport. The console transport only decides whether to keep the ANSI codes the logger produced and which stream to write to.

On Node and Bun it writes to `process.stdout` and `process.stderr` directly. Browsers, Deno, worker threads and `process` shims use the console methods instead: `console.error` for `error`, `console.warn` for `warn` and `console.log` for the rest. If a console method has been replaced after Plip was imported (a test spy, for example), that level goes through the replacement so it still sees the line.

```typescript
import { ConsoleTransport } from '@ru-dr/plip';

const consoleTransport = new ConsoleTransport({
  name: 'console',
  level: ['info', 'warn', 'error'],
  useColors: true
});
```

The constructor does not take a theme:

```typescript
const consoleTransport = new ConsoleTransport({ name: 'console' });
```

### ConsoleTransportConfig

```typescript
interface ConsoleTransportConfig extends TransportConfig {
  useColors?: boolean;           // Keep ANSI codes (default: true); set false to strip them before printing
  useStdout?: boolean;           // Write to process.stdout/stderr on Node and Bun (default: true); false always uses the console methods
  buffer?: boolean | number;     // Write once per event-loop turn instead of once per line (default: off); true = 16 KiB
}
```

Set `useStdout: false` when something patches the console before Plip loads and must see every line.

`buffer` collects lines and writes them together, once per event-loop turn or when the buffer reaches the given size in characters. It is much faster under load. Pending lines are written on a normal exit, after an uncaught exception and by `flush()`. They are lost if the process is killed outright. See [`bufferOutput`](/api/configuration#bufferoutput-boolean-number) for the details and the SIGTERM pattern.

## FileTransport

Writes log entries to files with optional rotation. Node and Bun only.

Each entry is one line. `format: 'json'` uses `JsonFormatter` and writes the JSON record; the default `format: 'text'` uses `TextFormatter`. Neither uses `formattedMessage`, so files never contain ANSI color codes. For `logger.withContext({ service: 'checkout' }).error('payment failed', { orderId: 1234 }, new Error('card declined'))`:

```
json: {"timestamp":"2026-12-18T05:50:35.631Z","level":"error","message":"payment failed","service":"checkout","orderId":1234,"err":{"name":"Error","message":"card declined","stack":"Error: card declined\n    at …"}}
text: 2026-12-18T05:50:35.631Z [ERROR  ] payment failed {"service":"checkout","orderId":1234} err=Error: card declined\n    at …
```

```typescript
import { FileTransport } from '@ru-dr/plip';

const fileTransport = new FileTransport({
  name: 'file',
  filename: '/var/log/app.log',
  level: ['warn', 'error'],
  format: 'json',
  maxSize: 10485760, // 10MB
  maxFiles: 5
});
```

### FileTransportConfig

```typescript
interface FileTransportConfig extends TransportConfig {
  filename: string;              // Path to log file
  maxSize?: number;              // Max file size in bytes; rotation is disabled when unset
  maxFiles?: number;              // Max number of rotated files (default: 5)
  format?: 'json' | 'text';      // Output format (default: 'text')
  maxQueueSize?: number;         // Entries waiting for a write before new ones are dropped (default: 10000, minimum 1)
}
```

`log()` returns a promise that resolves once the entry has been appended, so writes can be awaited. Entries logged in the same tick are written together. If more than `maxQueueSize` entries are waiting, new ones are dropped; after the next successful write the transport reports one error for the burst through `onError`, for example `FileTransport dropped 3 entries: write queue full`.

Rotation is size-based: when `maxSize` is set and the file exceeds it, the file is renamed to `app.1.log`, `app.2.log`, … up to `maxFiles`, and the oldest is deleted.

**Methods**:
- `flush(): Promise<void>` — drains the write queue, repeating until nothing is left pending
- `close(): Promise<void>` — calls `flush()`

Because `flush()` is part of the `Transport` interface, `logger.flush()` drains a file transport for you — useful before `process.exit`.

## RemoteTransport

Sends log messages to remote servers with batching and error handling.

```typescript
import { RemoteTransport } from '@ru-dr/plip';

const remoteTransport = new RemoteTransport({
  name: 'remote',
  url: 'https://logs.example.com/api/logs',
  level: ['error'],
  batchSize: 10,
  flushInterval: 5000,
  headers: {
    'Authorization': 'Bearer token',
    'Content-Type': 'application/json'
  },
  timeout: 10000
});
```

### RemoteTransportConfig

```typescript
interface RemoteTransportConfig extends TransportConfig {
  url: string;                   // Remote endpoint URL
  apiKey?: string;               // Optional API key for authentication
  batchSize?: number;            // Logs per batch (default: 10)
  flushInterval?: number;        // Flush interval in ms (default: 5000)
  headers?: Record<string, string>; // Custom headers
  timeout?: number;              // Request timeout in ms; no timeout is applied when unset
}
```

When `apiKey` is set it is sent as an `Authorization: Bearer <apiKey>` header. Batches are POSTed as `{ logs, timestamp }`, where `logs` is an array of JSON records (`SerializedLogEntry`) and `timestamp` is the send time in milliseconds:

```json
{"logs":[{"timestamp":"2026-12-18T05:52:02.368Z","level":"info","message":"order created","service":"checkout","orderId":1234}],"timestamp":1797573122369}
```

At most one request is in flight, with up to 1000 entries; entries logged meanwhile go out together once it settles. A failed request re-queues the batch (capped at 1000 buffered entries).

**Methods**:
- `flush(): Promise<void>` — sends any buffered logs immediately; also called by `Logger.flush()`
- `forceFlush(): Promise<void>` — **deprecated**, sends one batch. Still works; prefer `flush()`
- `getBatchSize(): number` — number of logs currently buffered
- `close(): Promise<void>` — stops the flush timer and flushes remaining logs

```typescript
logger.addTransport(remoteTransport);
logger.error("Fatal failure");

await logger.flush(); // Delivers the batch before the process ends
```

## BrowserTransport

Browser-specific transport with localStorage support and console grouping.

```typescript
import { BrowserTransport } from '@ru-dr/plip';

const browserTransport = new BrowserTransport({
  name: 'browser',
  level: ['debug', 'info', 'warn', 'error'],
  useLocalStorage: true,
  storageKey: 'app-logs',
  maxStorageSize: 5242880, // 5MB
  enableConsoleGroup: true
});
```

### BrowserTransportConfig

```typescript
interface BrowserTransportConfig extends TransportConfig {
  useLocalStorage?: boolean;     // Store logs in localStorage (default: false)
  storageKey?: string;           // localStorage key (default: 'plip-logs')
  maxStorageSize?: number;       // Max stored size in characters of JSON (default: 1048576)
  enableConsoleGroup?: boolean;  // Group logs in console (default: false)
}
```

Console grouping is only used when the entry has `fields` (context or plain-object arguments). The group is titled `LEVEL: message` and logs the fields and the request id; otherwise the formatted message is printed with `console.log`. Stored entries are JSON records, the same shape `RemoteTransport` sends. Oldest entries are dropped once stored logs exceed `maxStorageSize`.

**Methods**:
- `getLogs(): SerializedLogEntry[]` — returns the entries persisted in localStorage
- `clearLogs(): void` — removes the stored entries

## Usage Examples

### Multiple Transports

```typescript
import { createPlip } from '@ru-dr/plip';
import { ConsoleTransport, FileTransport, RemoteTransport } from '@ru-dr/plip';

const logger = createPlip();

// Add console transport (default behavior)
logger.addTransport(new ConsoleTransport({ name: 'console' }));

// Add file transport for persistence
logger.addTransport(new FileTransport({
  name: 'file',
  filename: './logs/app.log',
  level: ['warn', 'error']
}));

// Add remote transport for error tracking
logger.addTransport(new RemoteTransport({
  name: 'remote',
  url: 'https://api.logservice.com/v1/logs',
  level: ['error'],
  headers: { 'X-API-Key': 'your-key' }
}));
```

### Transport Management

```typescript
// Drain every transport (before process exit, for example)
await logger.flush();

// Remove a transport
logger.removeTransport('file');

// Clear all transports
logger.clearTransports();

// Add transport conditionally
if (process.env.NODE_ENV === 'production') {
  logger.addTransport(new RemoteTransport({
    name: 'prod-remote',
    url: process.env.LOG_URL!,
    level: ['error']
  }));
}
```

## Custom Transports

Create custom transports by extending `BaseTransport`:

```typescript
import { BaseTransport, formatJsonLine } from '@ru-dr/plip';
import type { TransportConfig, FormattedLogEntry } from '@ru-dr/plip';

class CustomTransport extends BaseTransport {
  private buffer: string[] = [];

  constructor(config: TransportConfig) {
    super(config);
  }

  log(entry: FormattedLogEntry): void {
    // The same JSON record Plip's own sinks write, as one line
    this.buffer.push(formatJsonLine(entry));
  }

  // Optional: called by logger.flush()
  async flush(): Promise<void> {
    const pending = this.buffer.splice(0, this.buffer.length);

    try {
      await deliver(pending);
    } catch (error) {
      // Routes to TransportConfig.onError, or console.error
      this.reportError(error);
    }
  }
}

const customTransport = new CustomTransport({
  name: 'custom',
  level: ['info', 'error']
});

logger.addTransport(customTransport);
```

Read the parts of an entry directly when you need a different shape: `entry.message` is the text, `entry.fields` the context and object arguments, `entry.err` the serialized errors. See [`LogEntry`](/api/types#logentry-formattedlogentry).

For a typed config, pass it to `BaseTransport`:

```typescript
interface QueueTransportConfig extends TransportConfig {
  queueName: string;
}

class QueueTransport extends BaseTransport<QueueTransportConfig> {
  log(entry: FormattedLogEntry): void {
    publish(this.config.queueName, entry.message, entry.fields);
  }
}
```

## Formatters

`FileTransport` formats entries with `JsonFormatter` or `TextFormatter`. Both are exported for use in your own transports, along with the helpers that build the JSON record.

### `toJsonRecord` and `formatJsonLine`

```typescript
function toJsonRecord(entry: LogEntry, options?: JsonRecordOptions): SerializedLogEntry;
function formatJsonLine(entry: LogEntry, options?: JsonRecordOptions): string;
```

`toJsonRecord` returns the JSON record as an object; `formatJsonLine` returns it as one compact line with no trailing newline. Keys are written in this order:

```
timestamp?  level  message  requestId?  <fields...>  err?
```

Every key is included by default; pass `JsonRecordOptions` to leave some out. A field named like a core key gets a `_` prefix, and a `requestId` field equal to the entry's request id is written once, as the core key.

```typescript
import { formatJsonLine } from '@ru-dr/plip';

formatJsonLine(entry, { timestamp: false });
// {"level":"info","message":"order created","service":"checkout","orderId":1234}
```

### `JsonFormatter`

```typescript
interface JsonFormatterOptions {
  includeTimestamp?: boolean;  // default: true
  includeLevel?: boolean;      // default: true
  includeMessage?: boolean;    // default: true
  includeContext?: boolean;    // writes fields (context and object arguments); default: true
  includeRequestId?: boolean;  // default: true
  pretty?: boolean;            // indent with two spaces; default: false
}
```

`new JsonFormatter().format(entry)` returns the same line as `formatJsonLine(entry)`.

### `TextFormatter`

```typescript
interface TextFormatterOptions {
  includeTimestamp?: boolean;                 // default: true
  includeLevel?: boolean;                     // default: true
  includeRequestId?: boolean;                 // default: true
  timestampFormat?: 'iso' | 'local' | 'time'; // default: 'iso'
  levelPadding?: number;                      // default: 7
}
```

Writes one uncolored line per entry: `<timestamp> [LEVEL  ] [requestId] message {fields} err=<name>: <message>`. Fields are compact JSON. The error's stack follows its message, and line breaks in the stack and the message are escaped as `\n` and `\r`, so an entry never spans lines.

```
2026-12-18T05:50:35.630Z [INFO   ] order created {"service":"checkout","orderId":1234}
```