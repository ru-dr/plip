// Usage: java -cp <logback|log4j2 jars>:. Bench <logger> <scenario> <n> <warmup>
// Both backends are driven through the SLF4J 2 API, the usual way Java code logs.
// Logs go to stdout; elapsed and CPU nanoseconds for the timed part go to $BENCH_RESULT.
import java.nio.file.Files;
import java.nio.file.Path;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;

public class Bench {
  public static void main(String[] args) throws Exception {
    String scenario = args[1];
    int n = Integer.parseInt(args[2]);
    int warmup = Integer.parseInt(args[3]);
    Logger log = LoggerFactory.getLogger("bench");
    Exception err = new IllegalStateException("card declined");

    Runnable run = switch (scenario) {
      case "static" -> () -> log.info("request handled");
      case "fields" -> () -> log.atInfo()
          .addKeyValue("method", "GET").addKeyValue("path", "/api/users/42").addKeyValue("status", 200)
          .addKeyValue("durationMs", 12.5).addKeyValue("userId", 42).addKeyValue("cached", false)
          .log("request handled");
      case "child" -> {
        // SLF4J's bound context: MDC values set once, carried by every call on the thread.
        MDC.put("service", "checkout");
        MDC.put("traceId", "req-7f3a9c");
        yield () -> log.atInfo().addKeyValue("items", 3).log("cart updated");
      }
      case "error" -> () -> log.error("payment failed", err);
      case "disabled" -> () -> log.atDebug().addKeyValue("key", "user:42").addKeyValue("hit", true).log("cache lookup");
      default -> throw new IllegalArgumentException("unknown scenario " + scenario);
    };

    for (int i = 0; i < warmup; i++) run.run();
    System.out.flush();
    var os = (com.sun.management.OperatingSystemMXBean) java.lang.management.ManagementFactory.getOperatingSystemMXBean();
    long cpu0 = os.getProcessCpuTime();
    long t0 = System.nanoTime();
    for (int i = 0; i < n; i++) run.run();
    System.out.flush();
    long elapsed = System.nanoTime() - t0;
    long cpu = os.getProcessCpuTime() - cpu0;
    Files.writeString(Path.of(System.getenv("BENCH_RESULT")), elapsed + " " + cpu);
  }
}
