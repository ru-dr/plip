// Usage: bench tracing <scenario> <n> <warmup>
// Logs go to stdout; elapsed and CPU nanoseconds for the timed part go to $BENCH_RESULT.
use std::time::Instant;
use tracing::{debug, error, info, info_span, Level};

fn main() {
    let args: Vec<String> = std::env::args().collect();
    assert_eq!(args[1], "tracing", "only the tracing logger is implemented");
    let scenario = args[2].as_str();
    let n: usize = args[3].parse().unwrap();
    let warmup: usize = args[4].parse().unwrap();

    tracing_subscriber::fmt()
        .json()
        .with_max_level(Level::INFO)
        .with_target(false)
        .with_span_list(false)
        .with_writer(std::io::stdout)
        .init();

    let err = std::io::Error::other("card declined");
    // tracing's equivalent of a child logger: fields bound on a span.
    let span = info_span!("request", service = "checkout", traceId = "req-7f3a9c");

    let run: Box<dyn Fn()> = match scenario {
        "static" => Box::new(|| info!("request handled")),
        "fields" => Box::new(|| {
            info!(method = "GET", path = "/api/users/42", status = 200, durationMs = 12.5, userId = 42, cached = false, "request handled")
        }),
        "child" => Box::new(|| {
            let _g = span.enter();
            info!(items = 3, "cart updated")
        }),
        "error" => Box::new(|| error!(error = %err, "payment failed")),
        "disabled" => Box::new(|| debug!(key = "user:42", hit = true, "cache lookup")),
        other => panic!("unknown scenario {other}"),
    };

    for _ in 0..warmup {
        run();
    }
    let cpu0 = cpu_nanos();
    let t0 = Instant::now();
    for _ in 0..n {
        run();
    }
    let elapsed = t0.elapsed().as_nanos();
    let cpu = cpu_nanos() - cpu0;
    std::fs::write(std::env::var("BENCH_RESULT").unwrap(), format!("{elapsed} {cpu}")).unwrap();
}

/// User + system CPU time of the process, all threads, from /proc/self/stat (Linux).
fn cpu_nanos() -> u64 {
    let stat = std::fs::read_to_string("/proc/self/stat").unwrap();
    // Fields after the parenthesised command name; utime and stime are the 12th and 13th of them.
    let rest = &stat[stat.rfind(')').unwrap() + 2..];
    let f: Vec<&str> = rest.split_whitespace().collect();
    let ticks: u64 = f[11].parse::<u64>().unwrap() + f[12].parse::<u64>().unwrap();
    ticks * 10_000_000 // USER_HZ is 100 on Linux
}
