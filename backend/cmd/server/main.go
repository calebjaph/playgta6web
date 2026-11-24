package main

import (
	"context"
	"errors"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/calebjaph/playgta6web/backend/internal/config"
	"github.com/calebjaph/playgta6web/backend/internal/db"
	"github.com/calebjaph/playgta6web/backend/internal/httpapi"
	"github.com/jackc/pgx/v5/pgxpool"
)

func main() {
	log := slog.New(slog.NewJSONHandler(os.Stdout, nil))
	cfg, err := config.Load()
	if err != nil {
		log.Error("config", "err", err.Error())
		os.Exit(1)
	}
	if err := db.Migrate(cfg.DatabaseURL); err != nil {
		log.Error("migrate", "err", err.Error())
		os.Exit(1)
	}
	pool, err := pgxpool.New(context.Background(), cfg.DatabaseURL)
	if err != nil {
		log.Error("db", "err", err.Error())
		os.Exit(1)
	}
	defer pool.Close()
	drv := newDriver()
	app, err := httpapi.New(cfg, log, pool, nil, drv)
	if err != nil {
		log.Error("app", "err", err.Error())
		os.Exit(1)
	}
	log.Info("listening", "api", cfg.APIAddr, "metrics", cfg.MetricsAddr, "driver", driverName())
	api := &http.Server{Addr: cfg.APIAddr, Handler: app.Handler(), ReadHeaderTimeout: 5 * time.Second}
	metrics := &http.Server{Handler: app.MetricsHandler(), ReadHeaderTimeout: 5 * time.Second}
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()
	go app.Turns.Run(ctx)
	go func() {
		if err := api.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Error("api", "err", err.Error())
			os.Exit(1)
		}
	}()
	go func() {
		ln, err := net.Listen("tcp", cfg.MetricsAddr)
		if err != nil {
			log.Error("metrics", "err", err.Error())
			return
		}
		if err := metrics.Serve(ln); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Error("metrics", "err", err.Error())
		}
	}()
	<-ctx.Done()
	shut, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	_ = api.Shutdown(shut)
	_ = metrics.Shutdown(shut)
}
