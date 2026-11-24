package main

import (
	"context"
	"encoding/base64"
	"flag"
	"fmt"
	"os"
	"time"

	"github.com/calebjaph/playgta6web/backend/internal/auth"
	"github.com/calebjaph/playgta6web/backend/internal/config"
	"github.com/calebjaph/playgta6web/backend/internal/cryptobox"
	"github.com/calebjaph/playgta6web/backend/internal/db"
	"github.com/calebjaph/playgta6web/backend/internal/devices"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

func main() {
	if len(os.Args) < 2 {
		usage()
		os.Exit(2)
	}
	cfg, err := config.Load()
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	ctx := context.Background()
	if err := db.Migrate(cfg.DatabaseURL); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	pool, err := pgxpool.New(ctx, cfg.DatabaseURL)
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	defer pool.Close()
	box, err := cryptobox.New(cfg.DeviceKey)
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	users, err := auth.New(pool, cfg.JWTSecret, config.AccessTTL, config.RefreshTTL, auth.DefaultParams())
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	dev := devices.New(pool, box, newDriver())
	fmt.Fprintln(os.Stderr, "driver:", driverName())
	switch os.Args[1] {
	case "user-create":
		fs := flag.NewFlagSet("user-create", flag.ExitOnError)
		username := fs.String("username", "", "")
		password := fs.String("password", "", "")
		role := fs.String("role", "player", "")
		_ = fs.Parse(os.Args[2:])
		u, err := users.CreateUser(ctx, nil, *username, *password, *role, time.Now().UTC())
		if err != nil {
			fail(err)
		}
		fmt.Printf("%s %s %s\n", u.ID, u.Username, u.Role)
	case "discover":
		hosts, err := dev.Discover(ctx)
		if err != nil {
			fail(err)
		}
		for _, h := range hosts {
			fmt.Printf("%s\t%s\t%s\n", h.Addr, h.Status, h.Name)
		}
	case "register":
		fs := flag.NewFlagSet("register", flag.ExitOnError)
		host := fs.String("host", "", "")
		pin := fs.String("pin", "", "")
		account := fs.String("psn-account-id", "", "standard base64 of 8 bytes")
		console := fs.Uint("console-pin", 0, "")
		_ = fs.Parse(os.Args[2:])
		d, err := dev.Register(ctx, *host, *pin, *account, uint32(*console))
		if err != nil {
			fail(err)
		}
		fmt.Printf("%s %s %s\n", d.ID, d.Host, d.Status)
	case "wake":
		fs := flag.NewFlagSet("wake", flag.ExitOnError)
		id := fs.String("id", "", "")
		_ = fs.Parse(os.Args[2:])
		uid, err := uuid.Parse(*id)
		if err != nil {
			fail(err)
		}
		if err := dev.Wake(ctx, uid); err != nil {
			fail(err)
		}
	default:
		usage()
		os.Exit(2)
	}
}

func fail(err error) {
	fmt.Fprintln(os.Stderr, err)
	os.Exit(1)
}

func usage() {
	fmt.Fprintln(os.Stderr, "ps5ctl user-create|discover|register|wake")
	fmt.Fprintln(os.Stderr, "account ids are standard base64:", base64.StdEncoding.EncodeToString([]byte{0, 0, 0, 0, 0, 0, 0, 1}))
}
