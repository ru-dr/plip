// Usage: bench <logger> <scenario> <n> <warmup>
// Logs go to stdout; elapsed and CPU nanoseconds for the timed part go to $BENCH_RESULT.
package main

import (
	"errors"
	"fmt"
	"log/slog"
	"os"
	"strconv"
	"syscall"
	"time"

	"github.com/rs/zerolog"
	"go.uber.org/zap"
	"go.uber.org/zap/zapcore"
)

type fn func()

func scenarios(name string) map[string]fn {
	err := errors.New("card declined")
	switch name {
	case "zap":
		cfg := zap.NewProductionConfig()
		cfg.EncoderConfig.EncodeTime = zapcore.ISO8601TimeEncoder
		cfg.EncoderConfig.TimeKey = "time"
		cfg.DisableCaller = true
		cfg.Sampling = nil // sampling would drop most of a hot loop's lines
		l, _ := cfg.Build()
		child := l.With(zap.String("service", "checkout"), zap.String("traceId", "req-7f3a9c"))
		return map[string]fn{
			"static": func() { l.Info("request handled") },
			"fields": func() {
				l.Info("request handled", zap.String("method", "GET"), zap.String("path", "/api/users/42"),
					zap.Int("status", 200), zap.Float64("durationMs", 12.5), zap.Int("userId", 42), zap.Bool("cached", false))
			},
			"child":    func() { child.Info("cart updated", zap.Int("items", 3)) },
			"error":    func() { l.Error("payment failed", zap.Error(err)) },
			"disabled": func() { l.Debug("cache lookup", zap.String("key", "user:42"), zap.Bool("hit", true)) },
			"_sync":    func() { _ = l.Sync() },
		}
	case "zerolog":
		zerolog.TimeFieldFormat = time.RFC3339Nano
		l := zerolog.New(os.Stdout).Level(zerolog.InfoLevel).With().Timestamp().Logger()
		child := l.With().Str("service", "checkout").Str("traceId", "req-7f3a9c").Logger()
		return map[string]fn{
			"static": func() { l.Info().Msg("request handled") },
			"fields": func() {
				l.Info().Str("method", "GET").Str("path", "/api/users/42").Int("status", 200).
					Float64("durationMs", 12.5).Int("userId", 42).Bool("cached", false).Msg("request handled")
			},
			"child":    func() { child.Info().Int("items", 3).Msg("cart updated") },
			"error":    func() { l.Error().Err(err).Msg("payment failed") },
			"disabled": func() { l.Debug().Str("key", "user:42").Bool("hit", true).Msg("cache lookup") },
			"_sync":    func() {},
		}
	case "slog":
		l := slog.New(slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelInfo}))
		child := l.With("service", "checkout", "traceId", "req-7f3a9c")
		return map[string]fn{
			"static": func() { l.Info("request handled") },
			"fields": func() {
				l.Info("request handled", "method", "GET", "path", "/api/users/42", "status", 200,
					"durationMs", 12.5, "userId", 42, "cached", false)
			},
			"child":    func() { child.Info("cart updated", "items", 3) },
			"error":    func() { l.Error("payment failed", "err", err) },
			"disabled": func() { l.Debug("cache lookup", "key", "user:42", "hit", true) },
			"_sync":    func() {},
		}
	}
	panic("unknown logger " + name)
}

func main() {
	s := scenarios(os.Args[1])
	run, ok := s[os.Args[2]]
	if !ok {
		panic("unknown scenario " + os.Args[2])
	}
	n, _ := strconv.Atoi(os.Args[3])
	warmup, _ := strconv.Atoi(os.Args[4])

	for i := 0; i < warmup; i++ {
		run()
	}
	s["_sync"]()

	cpu0 := cpuNanos()
	t0 := time.Now()
	for i := 0; i < n; i++ {
		run()
	}
	s["_sync"]()
	elapsed := time.Since(t0).Nanoseconds()
	cpu := cpuNanos() - cpu0

	_ = os.WriteFile(os.Getenv("BENCH_RESULT"), []byte(fmt.Sprint(elapsed, " ", cpu)), 0o644)
}

// cpuNanos is the process's user + system CPU time, all threads.
func cpuNanos() int64 {
	var ru syscall.Rusage
	_ = syscall.Getrusage(syscall.RUSAGE_SELF, &ru)
	return ru.Utime.Nano() + ru.Stime.Nano()
}
