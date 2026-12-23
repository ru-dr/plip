// Dummy checkout service. Usage: PORT=8080 app <none|zap|zerolog|slog>
// Every request gets a child logger bound to its trace id and logs one line with
// six fields; every 50th request also logs an error.
package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"math"
	"net/http"
	"os"
	"strconv"
	"sync/atomic"
	"time"

	"github.com/rs/zerolog"
	"go.uber.org/zap"
	"go.uber.org/zap/zapcore"
)

type item struct {
	Sku   string  `json:"sku"`
	Qty   int     `json:"qty"`
	Price float64 `json:"price"`
}

type order struct {
	OrderID  string  `json:"orderId"`
	UserID   int     `json:"userId"`
	Items    []item  `json:"items"`
	Total    float64 `json:"total"`
	Currency string  `json:"currency"`
}

// reqLog is what a handler needs from a per-request child logger.
type reqLog interface {
	info(durationMs float64, method, path string, userID int)
	fail(err error)
}

type zapReq struct{ l *zap.Logger }

func (z zapReq) info(d float64, m, p string, u int) {
	z.l.Info("request handled", zap.String("method", m), zap.String("path", p), zap.Int("status", 200),
		zap.Float64("durationMs", d), zap.Int("userId", u), zap.Int("items", 5))
}
func (z zapReq) fail(err error) { z.l.Error("payment retry", zap.Error(err)) }

type zeroReq struct{ l zerolog.Logger }

func (z zeroReq) info(d float64, m, p string, u int) {
	z.l.Info().Str("method", m).Str("path", p).Int("status", 200).Float64("durationMs", d).
		Int("userId", u).Int("items", 5).Msg("request handled")
}
func (z zeroReq) fail(err error) { z.l.Error().Err(err).Msg("payment retry") }

type slogReq struct{ l *slog.Logger }

func (s slogReq) info(d float64, m, p string, u int) {
	s.l.Info("request handled", "method", m, "path", p, "status", 200, "durationMs", d, "userId", u, "items", 5)
}
func (s slogReq) fail(err error) { s.l.Error("payment retry", "err", err) }

func makeChild(name string) func(trace string) reqLog {
	switch name {
	case "none":
		return nil
	case "zap":
		cfg := zap.NewProductionConfig()
		cfg.EncoderConfig.EncodeTime = zapcore.ISO8601TimeEncoder
		cfg.EncoderConfig.TimeKey = "time"
		cfg.DisableCaller = true
		cfg.Sampling = nil
		l, _ := cfg.Build()
		return func(t string) reqLog { return zapReq{l.With(zap.String("service", "checkout"), zap.String("traceId", t))} }
	case "zerolog":
		zerolog.TimeFieldFormat = time.RFC3339Nano
		l := zerolog.New(os.Stdout).Level(zerolog.InfoLevel).With().Timestamp().Logger()
		return func(t string) reqLog {
			return zeroReq{l.With().Str("service", "checkout").Str("traceId", t).Logger()}
		}
	case "slog":
		l := slog.New(slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelInfo}))
		return func(t string) reqLog { return slogReq{l.With("service", "checkout", "traceId", t)} }
	}
	panic("unknown logger " + name)
}

func main() {
	childFor := makeChild(os.Args[1])
	var count atomic.Int64

	http.HandleFunc("/checkout", func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		n := count.Add(1)
		userID, _ := strconv.Atoi(r.URL.Query().Get("user"))
		items := make([]item, 0, 5)
		total := 0.0
		for i := 0; i < 5; i++ {
			price := 9.99 + float64(i)
			items = append(items, item{Sku: fmt.Sprintf("sku-%d", (userID*7+i)%1000), Qty: i + 1, Price: price})
			total += price * float64(i+1)
		}
		body, _ := json.Marshal(order{OrderID: fmt.Sprintf("ord-%d", n), UserID: userID, Items: items,
			Total: math.Round(total*100) / 100, Currency: "USD"})
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write(body)

		if childFor != nil {
			log := childFor(fmt.Sprintf("tr-%d", n))
			if n%50 == 0 {
				log.fail(errors.New("card declined"))
			}
			log.info(float64(time.Since(start).Nanoseconds())/1e6, r.Method, r.URL.Path, userID)
		}
	})
	_ = http.ListenAndServe("127.0.0.1:"+os.Getenv("PORT"), nil)
}
