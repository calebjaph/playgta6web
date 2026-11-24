package httpapi

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/calebjaph/playgta6web/backend/internal/auth"
	"github.com/calebjaph/playgta6web/backend/internal/clock"
	"github.com/calebjaph/playgta6web/backend/internal/config"
	"github.com/calebjaph/playgta6web/backend/internal/db"
	"github.com/calebjaph/playgta6web/backend/internal/remoteplay"
	"github.com/calebjaph/playgta6web/backend/internal/remoteplay/mock"
	"github.com/calebjaph/playgta6web/backend/internal/testutil"
	"github.com/coder/websocket"
	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
	"gopkg.in/yaml.v3"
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

func testApp(t *testing.T) (*App, *httptest.Server) {
	t.Helper()
	testutil.Truncate(t, pool)
	clk := clock.NewManual(time.Date(2026, 11, 24, 18, 0, 0, 0, time.UTC))
	cfg := config.Config{
		JWTSecret:        []byte("test-signing-key-must-be-32b-long"),
		DeviceKey:        bytes.Repeat([]byte{3, 9}, 16),
		Origin:           "http://example.test",
		TurnDurationsMin: []int{10, 30, 45},
		ClaimTimeout:     60 * time.Second,
		ConnectTimeout:   45 * time.Second,
		ReconnectGrace:   30 * time.Second,
		MaxExtensions:    1,
		WebRTCUDPMin:     40200,
		WebRTCUDPMax:     40400,
		Location:         "UTC",
	}
	drv := &mock.Driver{Hosts: []remoteplay.Host{{Name: "Living Room", Addr: "10.0.0.8", Status: "on", PS5: true}}}
	app, err := NewWithArgon(cfg, nil, pool, clk, drv, auth.FastParams())
	if err != nil {
		t.Fatal(err)
	}
	srv := httptest.NewServer(app.Handler())
	t.Cleanup(srv.Close)
	app.Cfg.Origin = srv.URL
	return app, srv
}

func TestLoginQueueClaimEventsKick(t *testing.T) {
	app, srv := testApp(t)
	admin := postJSON(t, srv, "", "/api/v1/admin/users", map[string]any{
		"username": "ada", "password": "password-ok-1", "role": "player",
	}, http.StatusCreated)
	if admin["role"] != "admin" {
		t.Fatalf("first user %#v", admin)
	}
	ada := login(t, srv, "ada", "password-ok-1")
	postJSON(t, srv, ada, "/api/v1/admin/users", map[string]any{
		"username": "bea", "password": "password-ok-2", "role": "player",
	}, http.StatusCreated)
	bea := login(t, srv, "bea", "password-ok-2")

	account := base64.StdEncoding.EncodeToString([]byte{1, 2, 3, 4, 5, 6, 7, 8})
	dev := postJSON(t, srv, ada, "/api/v1/devices/register", map[string]any{
		"host": "10.0.0.8", "pin": "12345678", "psnAccountId": account,
	}, http.StatusCreated)
	deviceID := dev["id"].(string)

	// Unknown field is rejected.
	res := doJSON(t, srv, bea, http.MethodPost, "/api/v1/queue", map[string]any{
		"deviceId": deviceID, "durationMin": 10, "extra": true,
	})
	if res.StatusCode != http.StatusBadRequest {
		t.Fatalf("unknown field %d", res.StatusCode)
	}

	queued := postJSON(t, srv, bea, "/api/v1/queue", map[string]any{
		"deviceId": deviceID, "durationMin": 10,
	}, http.StatusCreated)
	if queued["status"] != "ready" {
		t.Fatalf("status %v", queued["status"])
	}
	turnID := queued["id"].(string)

	ticket := postJSON(t, srv, bea, "/api/v1/auth/ws-ticket", map[string]any{}, http.StatusOK)["ticket"].(string)
	wsURL := "ws" + strings.TrimPrefix(srv.URL, "http") + "/api/v1/events?ticket=" + ticket
	conn, _, err := websocket.Dial(context.Background(), wsURL, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close(websocket.StatusNormalClosure, "")
	_, first, err := conn.Read(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Contains(first, []byte(`"queue.update"`)) {
		t.Fatalf("first event %s", first)
	}

	claimed := postJSON(t, srv, bea, "/api/v1/turns/"+turnID+"/claim", map[string]any{}, http.StatusOK)
	if claimed["sessionId"] == nil || claimed["wsTicket"] == nil {
		t.Fatalf("claim %#v", claimed)
	}
	// The clock starts only once the peer is streaming. Simulate that.
	turnUUID, err := uuid.Parse(turnID)
	if err != nil {
		t.Fatal(err)
	}
	if err := app.Turns.NoteStreaming(context.Background(), turnUUID); err != nil {
		t.Fatal(err)
	}

	kick := doJSON(t, srv, ada, http.MethodPost, "/api/v1/admin/turns/"+turnID+"/kick", map[string]any{})
	if kick.StatusCode != http.StatusNoContent {
		b, _ := io.ReadAll(kick.Body)
		t.Fatalf("kick %d %s", kick.StatusCode, b)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	_, msg, err := conn.Read(ctx)
	if err != nil {
		t.Fatal(err)
	}
	// queue.update may arrive before turn.ended.
	deadline := time.Now().Add(2 * time.Second)
	for !bytes.Contains(msg, []byte(`"turn.ended"`)) && time.Now().Before(deadline) {
		_, msg, err = conn.Read(ctx)
		if err != nil {
			t.Fatal(err)
		}
	}
	if !bytes.Contains(msg, []byte(`"turn.ended"`)) || !bytes.Contains(msg, []byte(`ended_by_admin`)) {
		t.Fatalf("event %s", msg)
	}
}

func TestOpenAPIRoutes(t *testing.T) {
	app, _ := testApp(t)
	spec, err := os.ReadFile("../../api/openapi.yaml")
	if err != nil {
		t.Fatal(err)
	}
	var doc struct {
		Paths map[string]map[string]any `yaml:"paths"`
	}
	if err := yaml.Unmarshal(spec, &doc); err != nil {
		t.Fatal(err)
	}
	want := map[string]bool{}
	for path, ops := range doc.Paths {
		for method := range ops {
			if method == "parameters" || method == "summary" {
				continue
			}
			want[strings.ToUpper(method)+" "+path] = true
		}
	}
	got := map[string]bool{}
	if err := walk(app.Handler(), func(method, route string) {
		got[method+" "+route] = true
	}); err != nil {
		t.Fatal(err)
	}
	for key := range want {
		if !got[key] {
			t.Errorf("openapi route missing from router: %s", key)
		}
	}
	for key := range got {
		if !want[key] {
			t.Errorf("router route missing from openapi: %s", key)
		}
	}
}

func walk(h http.Handler, fn func(method, route string)) error {
	routes, ok := h.(chi.Routes)
	if !ok {
		return errors.New("handler is not a chi router")
	}
	return chi.Walk(routes, func(method, route string, _ http.Handler, _ ...func(http.Handler) http.Handler) error {
		if strings.Contains(route, "*") {
			return nil
		}
		fn(method, route)
		return nil
	})
}

func login(t *testing.T, srv *httptest.Server, user, pass string) string {
	t.Helper()
	body := postJSON(t, srv, "", "/api/v1/auth/login", map[string]any{"username": user, "password": pass}, http.StatusOK)
	return body["accessToken"].(string)
}

func postJSON(t *testing.T, srv *httptest.Server, token, path string, payload any, status int) map[string]any {
	t.Helper()
	res := doJSON(t, srv, token, http.MethodPost, path, payload)
	defer res.Body.Close()
	b, _ := io.ReadAll(res.Body)
	if res.StatusCode != status {
		t.Fatalf("%s %s: %d %s", http.MethodPost, path, res.StatusCode, b)
	}
	if len(b) == 0 {
		return nil
	}
	var out map[string]any
	_ = json.Unmarshal(b, &out)
	return out
}

func doJSON(t *testing.T, srv *httptest.Server, token, method, path string, payload any) *http.Response {
	t.Helper()
	var buf bytes.Buffer
	if payload != nil {
		if err := json.NewEncoder(&buf).Encode(payload); err != nil {
			t.Fatal(err)
		}
	}
	req, err := http.NewRequest(method, srv.URL+path, &buf)
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Origin", srv.URL)
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	res, err := srv.Client().Do(req)
	if err != nil {
		t.Fatal(err)
	}
	return res
}
