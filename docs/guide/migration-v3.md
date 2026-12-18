# Migrating from 2.x to 3.0

Plip 3.0 changes the shape of machine-readable output and a few types. The human console output (text mode) looks exactly as it did in 2.x, so if you only read logs in a terminal, most of this page does not affect you.

Check each section that applies to your setup:

| You use | Read |
|---|---|
| `enableStructuredOutput`, `JsonFormatter`, `FileTransport` with `format: 'json'`, `RemoteTransport` or `BrowserTransport` storage | [JSON output is one flat record](#json-output-is-one-flat-record) |
| A custom transport or formatter | [`LogEntry` has `fields` and `err` instead of `context`](#logentry-has-fields-and-err-instead-of-context) |
| `FileTransport` with the default text format | [Text log files use one line per entry](#text-log-files-use-one-line-per-entry) |
| Tests or tooling that capture console output | [`error` and `warn` go to stderr](#error-and-warn-go-to-stderr) |
| Your own `Logger` implementation or mock | [Level methods are typed `Promise<void>`](#level-methods-are-typed-promise-void) |
| `FileTransportConfig.datePattern` | [`datePattern` is removed, `maxQueueSize` is added](#datepattern-is-removed-maxqueuesize-is-added) |
| `NextJSAdapter` or `ReactAdapter` | [Adapters log errors in `err`](#adapters-log-errors-in-err) |

The examples on this page use the same call:

```typescript
const logger = createPlip({ enableStructuredOutput: true }).withContext({ service: 'checkout' });

logger.info('order created', { orderId: 1234 });
logger.error('payment failed', { orderId: 1234 }, new Error('card declined'));
```

## JSON output is one flat record

**What changed.** Every JSON sink now writes the same record:

```
timestamp?  level  message  requestId?  <fields...>  err?
```

- `message` holds only the text arguments. Objects are no longer pretty-printed into it.
- Plain objects passed to a log call become top-level **fields**, merged left to right. The logger's context is merged in first, so call fields override context. The `context` key is gone.
- `Error` arguments go to `err` as `{ name, message, stack }`. Several errors become an array. An error logged with no text uses its own message as `message`.
- A field whose name is a core key (`timestamp`, `level`, `message`, `requestId`, `err`) is written with a leading underscore, for example `_level`. A `requestId` field equal to the entry's request id is written once, as the core key; with `includeRequestId` off, a `requestId` in the context is a field like any other and is written as `_requestId`.
- Structured console output (`enableStructuredOutput`) has a `timestamp` only when `enableTimestamp` is on. The SSR preset turns it on. `JsonFormatter` keeps its own `includeTimestamp` option (default `true`), so JSON files still have timestamps.

This applies to structured console output, `JsonFormatter`, `FileTransport` with `format: 'json'`, the entries `RemoteTransport` posts and the entries `BrowserTransport` stores.

**Before (2.x), structured console output:**

```
{"timestamp":"2026-12-18T05:50:41.022Z","level":"info","message":"order created {\n  \"service\": \"checkout\",\n  \"orderId\": 1234\n}","context":{"service":"checkout"}}
{"timestamp":"2026-12-18T05:50:41.023Z","level":"error","message":"payment failed {\n  \"orderId\": 1234\n} Error: card declined\n    at … {\n  \"service\": \"checkout\"\n}","context":{"service":"checkout"}}
```

**After (3.0):**

```
{"level":"info","message":"order created","service":"checkout","orderId":1234}
{"level":"error","message":"payment failed","service":"checkout","orderId":1234,"err":{"name":"Error","message":"card declined","stack":"Error: card declined\n    at …"}}
```

`RemoteTransport` posts the same records as `{ logs, timestamp }`, and `BrowserTransport.getLogs()` returns them as objects:

```
Before: {"logs":[{"timestamp":"…","level":"info","message":"order created {\n  \"service\": \"checkout\",\n  \"orderId\": 1234\n}","context":{"service":"checkout"}}],"timestamp":1797573122443}
After:  {"logs":[{"timestamp":"…","level":"info","message":"order created","service":"checkout","orderId":1234}],"timestamp":1797573122369}
```

**What to do.**

- Update log queries, dashboards and parsers: `context.service` becomes `service`, values that used to be inside `message` are now fields, and stack traces are in `err.stack`.
- If you relied on a timestamp in structured console output, set `enableTimestamp: true` (or use `createSSRLogger()`, which does).
- Rename fields called `timestamp`, `level`, `message`, `requestId` or `err` if you don't want the `_` prefix.
- Pass errors as `Error` objects (`logger.error('payment failed', error)`) instead of copying `error.message` into an object, so they land in `err`.

## `LogEntry` has `fields` and `err` instead of `context`

**What changed.** Transports and formatters receive a `FormattedLogEntry` with this shape:

```typescript
interface LogEntry {
  level: LogLevel;
  message: string;                          // text arguments only
  timestamp: Date;
  fields?: Record<string, unknown>;         // context + plain-object arguments
  err?: SerializedError | SerializedError[];
  requestId?: string;
  args: unknown[];                          // the call's arguments, unchanged
}
```

`context` is removed. In 2.x, `message` was the full joined text including pretty-printed objects; it is now only the text part. `formattedMessage` is unchanged: it is still the line the console prints.

**Before (2.x):**

```typescript
log(entry: FormattedLogEntry): void {
  send({ level: entry.level, msg: entry.message, ...entry.context });
}
```

**After (3.0):**

```typescript
log(entry: FormattedLogEntry): void {
  send({ level: entry.level, msg: entry.message, ...entry.fields, err: entry.err });
}
```

**What to do.** Replace `entry.context` with `entry.fields`. If you need the same JSON that Plip's own sinks write, use the exported helpers instead of building it yourself:

```typescript
import { toJsonRecord, formatJsonLine } from '@ru-dr/plip';

toJsonRecord(entry);   // { timestamp, level, message, requestId?, ...fields, err? }
formatJsonLine(entry); // the same record as one compact JSON line
```

See [Formatters](/api/transports#formatters) for the options.

## Text log files use one line per entry

**What changed.** `TextFormatter`, which `FileTransport` uses by default, writes one line per entry. Fields follow the message as compact JSON, and errors are written as `err=<name>: <message>` with the stack's line breaks escaped as `\n`. Line breaks inside the message are escaped the same way.

**Before (2.x):**

```
2026-12-18T05:50:41.025Z [ERROR  ] payment failed {
  "orderId": 1234
} Error: card declined
    at … {
  "service": "checkout"
}
```

**After (3.0):**

```
2026-12-18T05:50:35.631Z [ERROR  ] payment failed {"service":"checkout","orderId":1234} err=Error: card declined\n    at …
```

**What to do.** Tools that read the file line by line now see whole entries. Update any parser that expected multi-line objects or stacks.

## `error` and `warn` go to stderr

**What changed.** `ConsoleTransport` writes `error` and `warn` entries to stderr and every other level to stdout. On Node and Bun that is `process.stderr.write`; where Plip uses the console (browsers, Deno, `useStdout: false`, or a replaced console method), it calls `console.error` for `error` and `console.warn` for `warn`.

**What to do.**

- Test spies on `console.log` no longer see `error` and `warn` entries. Spy on `console.error` or `console.warn` instead.
- Shell pipelines that read only stdout (`node app.js | tee app.log`) no longer capture warnings and errors. Redirect both streams with `2>&1` if you need them together.
- Most container and serverless log collectors capture both streams, so no change is needed there.

## Level methods are typed `Promise<void>`

**What changed.** The `Logger` interface now declares the seven level methods as `(...args: any[]) => Promise<void>`, matching what `PlipLogger` has always returned. Runtime behaviour is unchanged.

**What to do.**

- Classes or mocks that implement `Logger` must return a promise from `info`, `warn`, `error`, `success`, `debug`, `trace` and `verbose`.
- With lint rules such as `@typescript-eslint/no-floating-promises`, calls that are not awaited may now be reported. You don't need to await log calls; mark them with `void` or relax the rule for logging.

## `datePattern` is removed, `maxQueueSize` is added

**What changed.** `FileTransportConfig.datePattern` was never used and is removed from the type. `FileTransportConfig.maxQueueSize` limits how many entries can wait for a write (default `10000`, values below 1 count as 1). When the queue is full, new entries are dropped, and after the next successful write the transport reports one error per burst through `onError`:

```
FileTransport dropped 3 entries: write queue full
```

**What to do.** Remove `datePattern` from your config. If you log in large bursts to a slow disk and cannot lose entries, raise `maxQueueSize`.

## Adapters log errors in `err`

**What changed.** `NextJSAdapter` and `ReactAdapter` pass the `Error` object to the logger. In 2.x they logged `error` and `stack` fields. The error now appears in `err`, and the other fields (`componentStack`, `component`, request context) are unchanged.

**What to do.** Update queries that read `error` or `stack` from adapter logs to read `err.message` and `err.stack`.

## Upgrading from 2.0.x

2.1.0 kept output byte-identical but changed some runtime details. If you are coming from 2.0.x, these also apply:

- On Node and Bun the console transport writes to `process.stdout` (and in 3.0, `process.stderr`). A spy on a console method installed *before* Plip is imported does not see the output; install it after import or pass `useStdout: false` to a `ConsoleTransport`.
- `devOnly` reads `NODE_ENV` once per logger, on its first log call.
- `RemoteTransport` keeps one request in flight, with at most 1000 entries per request.
- `BrowserTransport` does not re-read storage between calls, so a second tab writing the same key overwrites it.

See the [changelog](https://github.com/ru-dr/plip/blob/main/CHANGELOG.md) for the full list.
