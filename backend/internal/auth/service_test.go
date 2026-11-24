package auth

import (
	"context"
	"errors"
	"os"
	"testing"
	"time"

	"github.com/calebjaph/playgta6web/backend/internal/db"
	"github.com/calebjaph/playgta6web/backend/internal/testutil"
	"github.com/jackc/pgx/v5/pgxpool"
)

var pool *pgxpool.Pool

func TestMain(m *testing.M) {
	ctx := context.Background()
	dsn, stop, err := testutil.Start(ctx)
	if err != nil {
		panic(err)
	}
	if err := db.Migrate(dsn); err != nil {
		panic(err)
	}
	pool, err = pgxpool.New(ctx, dsn)
	if err != nil {
		panic(err)
	}
	code := m.Run()
	pool.Close()
	_ = stop()
	os.Exit(code)
}

func newSvc(t *testing.T) *Service {
	t.Helper()
	testutil.Truncate(t, pool)
	svc, err := New(pool, []byte("test-signing-key-must-be-32b-long"), time.Minute, time.Hour, Params{Time: 1, Memory: 8 * 1024, Threads: 1, KeyLen: 32})
	if err != nil {
		t.Fatal(err)
	}
	return svc
}

func TestFirstUserIsAdminAndLastAdminStays(t *testing.T) {
	svc := newSvc(t)
	ctx := context.Background()
	now := time.Now().UTC()
	first, err := svc.CreateUser(ctx, nil, "ada", "password-ok-1", RolePlayer, now)
	if err != nil {
		t.Fatal(err)
	}
	if first.Role != RoleAdmin {
		t.Fatalf("role %s", first.Role)
	}
	if _, err := svc.UpdateUser(ctx, first.ID, first.ID, nil, boolPtr(false), nil, now); !errors.Is(err, ErrLastAdmin) {
		t.Fatalf("got %v", err)
	}
	viewerRole := RoleViewer
	if _, err := svc.UpdateUser(ctx, first.ID, first.ID, &viewerRole, nil, nil, now); !errors.Is(err, ErrLastAdmin) {
		t.Fatalf("demote got %v", err)
	}
	second, err := svc.CreateUser(ctx, &first.ID, "bea", "password-ok-2", RoleAdmin, now)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.UpdateUser(ctx, second.ID, first.ID, nil, boolPtr(false), nil, now); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.UpdateUser(ctx, second.ID, second.ID, nil, boolPtr(false), nil, now); !errors.Is(err, ErrLastAdmin) {
		t.Fatalf("got %v", err)
	}
}

func TestLoginUnknownUserMatchesWrongPassword(t *testing.T) {
	svc := newSvc(t)
	ctx := context.Background()
	now := time.Now().UTC()
	if _, err := svc.CreateUser(ctx, nil, "ada", "password-ok-1", RoleAdmin, now); err != nil {
		t.Fatal(err)
	}
	_, missing := svc.Login(ctx, "nobody", "password-ok-1", now)
	_, wrong := svc.Login(ctx, "ada", "not-the-password", now)
	if !errors.Is(missing, ErrInvalidCredentials) || !errors.Is(wrong, ErrInvalidCredentials) {
		t.Fatalf("missing %v wrong %v", missing, wrong)
	}
}

func TestRefreshRotationAndReuse(t *testing.T) {
	svc := newSvc(t)
	ctx := context.Background()
	now := time.Now().UTC()
	if _, err := svc.CreateUser(ctx, nil, "ada", "password-ok-1", RoleAdmin, now); err != nil {
		t.Fatal(err)
	}
	sess, err := svc.Login(ctx, "ada", "password-ok-1", now)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.ParseAccess(sess.AccessToken, now); err != nil {
		t.Fatal(err)
	}
	next, err := svc.Rotate(ctx, sess.Refresh, now)
	if err != nil {
		t.Fatal(err)
	}
	if next.Refresh == sess.Refresh {
		t.Fatal("refresh token was not rotated")
	}
	if _, err := svc.Rotate(ctx, next.Refresh, now.Add(time.Second)); err != nil {
		t.Fatal(err)
	}
	// The first rotated token is presented again: the whole family dies.
	if _, err := svc.Rotate(ctx, sess.Refresh, now.Add(2*time.Second)); !errors.Is(err, ErrInvalidCredentials) {
		t.Fatalf("reuse got %v", err)
	}
	if _, err := svc.Rotate(ctx, next.Refresh, now.Add(3*time.Second)); !errors.Is(err, ErrInvalidCredentials) {
		t.Fatal("family was not revoked")
	}
}

func TestLogoutDoesNotLookLikeReuseOfAnotherLogin(t *testing.T) {
	svc := newSvc(t)
	ctx := context.Background()
	now := time.Now().UTC()
	if _, err := svc.CreateUser(ctx, nil, "ada", "password-ok-1", RoleAdmin, now); err != nil {
		t.Fatal(err)
	}
	a, err := svc.Login(ctx, "ada", "password-ok-1", now)
	if err != nil {
		t.Fatal(err)
	}
	b, err := svc.Login(ctx, "ada", "password-ok-1", now)
	if err != nil {
		t.Fatal(err)
	}
	if err := svc.Logout(ctx, a.Refresh, now); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.Rotate(ctx, a.Refresh, now); !errors.Is(err, ErrInvalidCredentials) {
		t.Fatalf("logged out token: %v", err)
	}
	if _, err := svc.Rotate(ctx, b.Refresh, now); err != nil {
		t.Fatal("second family should survive logout of the first")
	}
}

func TestInvitationSingleUse(t *testing.T) {
	svc := newSvc(t)
	ctx := context.Background()
	now := time.Now().UTC()
	admin, err := svc.CreateUser(ctx, nil, "ada", "password-ok-1", RoleAdmin, now)
	if err != nil {
		t.Fatal(err)
	}
	code, err := svc.CreateInvitation(ctx, admin.ID, RolePlayer, now.Add(time.Hour))
	if err != nil {
		t.Fatal(err)
	}
	u, err := svc.RedeemInvitation(ctx, code, "bea", "password-ok-2", now)
	if err != nil {
		t.Fatal(err)
	}
	if u.Role != RolePlayer {
		t.Fatalf("role %s", u.Role)
	}
	if _, err := svc.RedeemInvitation(ctx, code, "cy", "password-ok-3", now); !errors.Is(err, ErrInvitation) {
		t.Fatalf("reuse got %v", err)
	}
}

func TestTicketSingleUse(t *testing.T) {
	svc := newSvc(t)
	ctx := context.Background()
	now := time.Now().UTC()
	u, err := svc.CreateUser(ctx, nil, "ada", "password-ok-1", RoleAdmin, now)
	if err != nil {
		t.Fatal(err)
	}
	raw, err := svc.IssueTicket(ctx, u.ID, "events", nil, now, 30*time.Second)
	if err != nil {
		t.Fatal(err)
	}
	id, _, err := svc.ConsumeTicket(ctx, raw, "events", now)
	if err != nil || id != u.ID {
		t.Fatal(err)
	}
	if _, _, err := svc.ConsumeTicket(ctx, raw, "events", now); !errors.Is(err, ErrInvalidCredentials) {
		t.Fatalf("reuse got %v", err)
	}
}

func boolPtr(v bool) *bool { return &v }
