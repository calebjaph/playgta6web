package turns

import (
	"context"
	"os"
	"sync"
	"testing"
	"time"

	"github.com/calebjaph/playgta6web/backend/internal/clock"
	"github.com/calebjaph/playgta6web/backend/internal/db"
	"github.com/calebjaph/playgta6web/backend/internal/events"
	"github.com/calebjaph/playgta6web/backend/internal/testutil"
	"github.com/calebjaph/playgta6web/backend/internal/turnengine"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestMain(m *testing.M) {
	dsn, stop, err := testutil.Start(context.Background())
	if err != nil {
		panic(err)
	}
	if err := db.Migrate(dsn); err != nil {
		panic(err)
	}
	pool, err = pgxpool.New(context.Background(), dsn)
	if err != nil {
		panic(err)
	}
	code := m.Run()
	pool.Close()
	_ = stop()
	os.Exit(code)
}

var pool *pgxpool.Pool

func TestUniqueIndexAllowsOneOccupant(t *testing.T) {
	testutil.Truncate(t, pool)
	ctx := context.Background()
	dev := uuid.New()
	a, b := uuid.New(), uuid.New()
	if _, err := pool.Exec(ctx, `INSERT INTO users (id, username, password_hash, role) VALUES ($1,'a','x','player'),($2,'b','x','player')`, a, b); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `INSERT INTO devices (id, name, host, status) VALUES ($1,'ps5','10.0.0.2','on')`, dev); err != nil {
		t.Fatal(err)
	}
	t1, t2 := uuid.New(), uuid.New()
	now := time.Now().UTC()
	for _, row := range []struct {
		id, user uuid.UUID
	}{{t1, a}, {t2, b}} {
		if _, err := pool.Exec(ctx, `
			INSERT INTO turns (id, user_id, device_id, duration_min, status, queued_at)
			VALUES ($1,$2,$3,10,'queued',$4)`, row.id, row.user, dev, now); err != nil {
			t.Fatal(err)
		}
	}
	var wg sync.WaitGroup
	errs := make(chan error, 2)
	start := make(chan struct{})
	for _, id := range []uuid.UUID{t1, t2} {
		wg.Add(1)
		go func(id uuid.UUID) {
			defer wg.Done()
			<-start
			_, err := pool.Exec(ctx, `UPDATE turns SET status = 'ready', ready_at = now(), claim_deadline = now() + interval '60 seconds' WHERE id = $1`, id)
			errs <- err
		}(id)
	}
	close(start)
	wg.Wait()
	close(errs)
	ok := 0
	for err := range errs {
		if err == nil {
			ok++
		}
	}
	if ok != 1 {
		t.Fatalf("successes %d, want 1", ok)
	}
	var n int
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM turns WHERE status = 'ready'`).Scan(&n); err != nil {
		t.Fatal(err)
	}
	if n != 1 {
		t.Fatalf("occupants %d", n)
	}
}

func TestParallelEnqueueOneLiveTurnEach(t *testing.T) {
	testutil.Truncate(t, pool)
	ctx := context.Background()
	dev := uuid.New()
	a, b := uuid.New(), uuid.New()
	if _, err := pool.Exec(ctx, `INSERT INTO users (id, username, password_hash, role) VALUES ($1,'a','x','player'),($2,'b','x','player')`, a, b); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `INSERT INTO payments (id, user_id, minutes, dollars, recipient, status, proof, mime, proof_hash, created_at)
		VALUES (gen_random_uuid(), $1, 10, 5, 'sala', 'approved', '\x89504e47'::bytea, 'image/png', '\x01'::bytea, now()),
		       (gen_random_uuid(), $2, 10, 5, 'sala', 'approved', '\x89504e47'::bytea, 'image/png', '\x02'::bytea, now())`, a, b); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `INSERT INTO devices (id, name, host, status) VALUES ($1,'ps5','10.0.0.2','on')`, dev); err != nil {
		t.Fatal(err)
	}
	clk := clock.NewManual(time.Date(2026, 11, 24, 15, 0, 0, 0, time.UTC))
	svc := New(pool, clk, time.UTC, events.New(), nil, nil, turnengine.Params{
		Durations: []int{10, 30, 45}, ClaimTimeout: time.Minute, ConnectTimeout: 45 * time.Second,
		ReconnectGrace: 30 * time.Second, MaxExtensions: 1,
		MaxDurationByRole: map[string]int{"player": 45},
	})
	var wg sync.WaitGroup
	start := make(chan struct{})
	errs := make(chan error, 2)
	for _, u := range []struct {
		id   uuid.UUID
		name string
	}{{a, "a"}, {b, "b"}} {
		wg.Add(1)
		go func(id uuid.UUID, name string) {
			defer wg.Done()
			<-start
			_, err := svc.Enqueue(ctx, id, name, "player", dev, 10, "")
			errs <- err
		}(u.id, u.name)
	}
	close(start)
	wg.Wait()
	close(errs)
	for err := range errs {
		if err != nil {
			t.Fatal(err)
		}
	}
	var occupants int
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM turns WHERE status IN ('ready','connecting','active')`).Scan(&occupants); err != nil {
		t.Fatal(err)
	}
	if occupants != 1 {
		t.Fatalf("occupants %d", occupants)
	}
}

func TestDayWindowUsesTimezone(t *testing.T) {
	loc, err := time.LoadLocation("America/New_York")
	if err != nil {
		t.Fatal(err)
	}
	now := time.Date(2026, 11, 24, 4, 30, 0, 0, time.UTC) // 23:30 the previous evening in New York
	start, end := DayWindow(now, loc)
	if start.In(loc).Day() != 23 || !end.Equal(start.Add(24*time.Hour)) {
		t.Fatalf("window %s %s", start, end)
	}
}
