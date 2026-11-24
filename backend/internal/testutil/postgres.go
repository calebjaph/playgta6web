// Package testutil starts a throwaway Postgres 16 for integration tests.
package testutil

import (
	"context"
	"fmt"
	"io"
	"net"
	"os"
	"path/filepath"
	"testing"
	"time"

	embeddedpostgres "github.com/fergusstrange/embedded-postgres"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Start launches Postgres 16 and returns a DSN plus a stop function.
// The binary cache lives under the module so later tests reuse the download.
func Start(ctx context.Context) (dsn string, stop func() error, err error) {
	port, err := freePort()
	if err != nil {
		return "", nil, err
	}
	dir, err := os.MkdirTemp("", "ps5-pg-")
	if err != nil {
		return "", nil, err
	}
	cache := filepath.Join(moduleRoot(), ".cache", "postgres")
	if err := os.MkdirAll(cache, 0o755); err != nil {
		return "", nil, err
	}
	cfg := embeddedpostgres.DefaultConfig().
		Version(embeddedpostgres.V16).
		Port(port).
		Database("ps5").
		Username("postgres").
		Password("postgres").
		Locale("C").
		Encoding("UTF8").
		RuntimePath(dir).
		CachePath(cache).
		StartTimeout(2 * time.Minute).
		Logger(io.Discard)
	pg := embeddedpostgres.NewDatabase(cfg)
	if err := pg.Start(); err != nil {
		return "", nil, fmt.Errorf("postgres: %w", err)
	}
	dsn = fmt.Sprintf("postgres://postgres:postgres@127.0.0.1:%d/ps5?sslmode=disable", port)
	return dsn, func() error {
		err := pg.Stop()
		os.RemoveAll(dir)
		return err
	}, nil
}

func freePort() (uint32, error) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return 0, err
	}
	defer ln.Close()
	return uint32(ln.Addr().(*net.TCPAddr).Port), nil
}

func moduleRoot() string {
	dir, err := os.Getwd()
	if err != nil {
		return "."
	}
	for {
		if _, err := os.Stat(filepath.Join(dir, "go.mod")); err == nil {
			return dir
		}
		parent := filepath.Dir(dir)
		if parent == dir {
			return "."
		}
		dir = parent
	}
}

// Truncate removes rows so tests share one database.
func Truncate(t *testing.T, pool *pgxpool.Pool) {
	t.Helper()
	ctx := context.Background()
	_, err := pool.Exec(ctx, `
		TRUNCATE turn_events, sessions, turns, payments, ws_tickets, invitations,
		         refresh_tokens, devices, users, settings CASCADE`)
	if err != nil {
		t.Fatal(err)
	}
}
