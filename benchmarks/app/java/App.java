// Dummy checkout service. Usage: PORT=8080 java -cp ... App <none|logback|log4j2>
// Every request binds its trace id in the MDC (SLF4J's per-request context) and
// logs one line with six fields; every 50th request also logs an error with a
// fresh stack trace. Requests run on virtual threads.
import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicLong;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;

public class App {
  public static void main(String[] args) throws Exception {
    boolean logging = !args[0].equals("none");
    Logger log = logging ? LoggerFactory.getLogger("checkout") : null;
    ObjectMapper json = new ObjectMapper();
    AtomicLong count = new AtomicLong();

    HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", Integer.parseInt(System.getenv("PORT"))), 1024);
    server.setExecutor(Executors.newVirtualThreadPerTaskExecutor());
    server.createContext("/checkout", ex -> {
      long start = System.nanoTime();
      long n = count.incrementAndGet();
      String q = ex.getRequestURI().getQuery();
      int userId = q != null && q.startsWith("user=") ? Integer.parseInt(q.substring(5)) : 0;
      List<Map<String, Object>> items = new ArrayList<>(5);
      double total = 0;
      for (int i = 0; i < 5; i++) {
        double price = 9.99 + i;
        Map<String, Object> it = new LinkedHashMap<>();
        it.put("sku", "sku-" + ((userId * 7 + i) % 1000));
        it.put("qty", i + 1);
        it.put("price", price);
        items.add(it);
        total += price * (i + 1);
      }
      Map<String, Object> order = new LinkedHashMap<>();
      order.put("orderId", "ord-" + n);
      order.put("userId", userId);
      order.put("items", items);
      order.put("total", Math.round(total * 100) / 100.0);
      order.put("currency", "USD");
      byte[] body = json.writeValueAsBytes(order);
      ex.getResponseHeaders().set("Content-Type", "application/json");
      ex.sendResponseHeaders(200, body.length);
      try (var os = ex.getResponseBody()) { os.write(body); }

      if (logging) {
        MDC.put("service", "checkout");
        MDC.put("traceId", "tr-" + n);
        try {
          if (n % 50 == 0) log.error("payment retry", new IllegalStateException("card declined"));
          log.atInfo().addKeyValue("method", ex.getRequestMethod()).addKeyValue("path", "/checkout")
              .addKeyValue("status", 200).addKeyValue("durationMs", (System.nanoTime() - start) / 1e6)
              .addKeyValue("userId", userId).addKeyValue("items", 5).log("request handled");
        } finally {
          MDC.clear();
        }
      }
    });
    server.start();
  }
}
