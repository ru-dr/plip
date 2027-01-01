# I batched my log writes, then found out pino already did

I write [plip](https://github.com/ru-dr/plip), a small TypeScript logger with no dependencies. It has an option called `bufferOutput`. With it on, plip writes 1.19 million JSON lines a second on my laptop. Default pino writes 420,000.

My first explanation was batching. A log line usually costs one write system call, so if you collect lines and write them together, most of that cost goes away. I assumed pino wrote each line separately.

I was wrong about pino, and that sent me looking for where the time was really going.

## pino batches too

I ran both loggers under `strace` and counted the writes for 20,000 lines:

| Setup | Writes |
|---|---:|
| plip, default | 20,000 |
| plip, buffered | 218 |
| pino, default | 206 |
| pino, async 8 KB | 206 |
| pino, sync 8 KB | 402 |

pino's default output is asynchronous. While one write is in flight, new lines queue up and go out together in the next one. It has had buffering options for years, too.

This also meant my benchmark was unfair. I had only tried pino's 8 KB buffer in async mode. In sync mode it's faster, at 542,000 lines a second. So the honest lead is 2.2 times, where I had been saying 2.8.

## Where the time goes

If both loggers batch, the difference has to be in what happens to each line before the write.

pino's writer is a library called sonic-boom. Each time you add a line, it checks whether the pending chunk is about to get too big, and to do that it calls `Buffer.byteLength` on the whole chunk. The chunk grows, and every new line measures all of it again.

I changed a local copy to keep a running count. Time per line with a sync 8 KB buffer went from 1,966 ns to 1,468 ns. That's a small change, so a future sonic-boom could close part of this gap.

plip's version looks like this:

```ts
write(line: string): void {
  this.text += line + '\n';
  if (this.text.length >= this.maxSize) {
    this.flush();
  } else if (!this.scheduled) {
    this.scheduled = true;
    pendingBuffers.add(this);
    setImmediate(this.flushScheduled);
  }
}
```

JavaScript strings already know their length, so `text.length` costs almost nothing. It counts characters, which means the 16 KB limit is approximate, and for a flush threshold that's fine.

The rest comes from building the line. plip joins strings directly, keeps the part of the timestamp that only changes once a second, encodes a child logger's context once, and creates no promise unless a transport needs one. A whole plip call takes about 838 ns. pino takes about 1,063 ns with its output thrown away.

## In a real service the gap shrinks

A tight loop does nothing except log, and your app has other work to do. I tested a small checkout endpoint on one CPU core, logging every request:

| Setup | Throughput kept |
|---|---:|
| plip, buffered | 86% |
| pino, sync 8 KB | 79% |
| pino, async 8 KB | 78% |
| pino, default | 67% |
| plip, default | 66% |

This test is noisy. In eight extra back-to-back pairs, buffered plip beat pino's sync buffer every time, with a median of 9%. In an earlier session pino was ahead by about 5% in two rounds. I'd expect a small win over a tuned pino, and I wouldn't switch loggers for it alone.

## The catch

Buffered lines live in memory until they're written. I had each logger write 10 lines, then ended the process in the same instant, which is the worst case:

| Setup | Normal exit | Uncaught error | SIGTERM | SIGKILL |
|---|---:|---:|---:|---:|
| plip, default | 10 | 10 | 10 | 10 |
| plip, buffered | 10 | 10 | 10 | 0 |
| pino, default | 10 | 10 | 1 | 1 |
| pino, async 8 KB | 10 | 10 | 0 | 0 |
| pino, sync 8 KB | 0 | 0 | 0 | 0 |

When I first ran this, buffered plip also scored 0 on SIGTERM, which is how Docker and Kubernetes stop a container. Version 3.1 fixes that. plip listens for SIGTERM and SIGINT, writes its buffer, and steps aside. If your app has its own shutdown handler, that handler runs as usual, and if it doesn't, the process ends as it would have without plip. SIGKILL can't be caught, so those lines are gone whatever you do.

pino's 8 KB buffers have a different trade. They wait for a full 8 KB, so on a quiet server a line can sit there until more arrive, unless you set `periodicFlush`. With the sync one you also have to call `flushSync()` yourself on exit, and my test didn't. plip writes at the end of every event-loop turn, so a line never waits for the next one.

There's one more thing to know about buffered plip: a direct `console.log` can appear before plip lines that were logged earlier.

Because of all this, `bufferOutput` is off by default, and default plip is about as fast as default pino.

## Should you use it?

If you run a Node service that logs a lot, try it:

```ts
import { createPlip } from '@ru-dr/plip';

const log = createPlip({
  enableStructuredOutput: true,
  enableTimestamp: true,
  bufferOutput: true,
});
```

If you need transports on a worker thread, or hooks that change each log call, pino has both and plip doesn't. It also has many more years of production use.

I measured all of this on one laptop, and I wrote one of the two loggers. The [benchmark code and raw results](https://github.com/ru-dr/plip/tree/main/benchmarks) are in the repo, so please run them yourself and tell me if I got something wrong again.
