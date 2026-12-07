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
	var beaID uuid.UUID
	if err := pool.QueryRow(context.Background(), `SELECT id FROM users WHERE username = 'bea'`).Scan(&beaID); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(context.Background(), `INSERT INTO payments (id, user_id, minutes, dollars, recipient, status, proof, mime, proof_hash, created_at)
		VALUES (gen_random_uuid(), $1, 15, 5, 'sala', 'approved', '\x89504e47'::bytea, 'image/png', '\x03'::bytea, now())`, beaID); err != nil {
		t.Fatal(err)
	}

	account := base64.StdEncoding.EncodeToString([]byte{1, 2, 3, 4, 5, 6, 7, 8})
	dev := postJSON(t, srv, ada, "/api/v1/devices/register", map[string]any{
		"host": "10.0.0.8", "pin": "12345678", "psnAccountId": account,
	}, http.StatusCreated)
	deviceID := dev["id"].(string)

	// Unknown field is rejected.
	res := doJSON(t, srv, bea, http.MethodPost, "/api/v1/queue", map[string]any{
		"deviceId": deviceID, "durationMin": 15, "extra": true,
	})
	if res.StatusCode != http.StatusBadRequest {
		t.Fatalf("unknown field %d", res.StatusCode)
	}

	queued := postJSON(t, srv, bea, "/api/v1/queue", map[string]any{
		"deviceId": deviceID, "durationMin": 15,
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

func TestEditablePaymentCatalog(t *testing.T) {
	app, srv := testApp(t)
	const settings = "/api/v1/admin/settings"
	const paymentPath = "/api/v1/payments"
	postJSON(t, srv, "", "/api/v1/admin/users", map[string]any{
		"username": "ada", "password": "password-ok-1", "role": "admin",
	}, http.StatusCreated)
	admin := login(t, srv, "ada", "password-ok-1")
	player := func(name string) string {
		postJSON(t, srv, admin, "/api/v1/admin/users", map[string]any{
			"username": name, "password": "password-ok-2", "role": "player",
		}, http.StatusCreated)
		return login(t, srv, name, "password-ok-2")
	}
	first, second := player("bea"), player("cam")
	postJSON(t, srv, admin, "/api/v1/admin/payments/yappy", map[string]any{"recipient": "sala"}, http.StatusNoContent)

	receipt := func(minutes int, price float64, proof int) map[string]any {
		return map[string]any{
			"minutes": minutes, "dollars": price, "method": "yappy",
			"proof": base64.StdEncoding.EncodeToString(append([]byte("\x89PNG\r\n\x1a\n"), byte(proof))),
		}
	}
	old := postJSON(t, srv, first, paymentPath, receipt(15, 5, 1), http.StatusOK)["payment"].(map[string]any)

	update := map[string]any{"plans": []map[string]any{
		{"minutes": 60, "dollars": 22.95}, {"minutes": 20, "dollars": 12.50},
	}}
	requestJSON(t, srv, first, http.MethodPatch, settings, update, http.StatusForbidden)
	duplicate := map[string]any{"plans": []map[string]any{
		{"minutes": 20, "dollars": 12.50}, {"minutes": 20, "dollars": 13},
	}}
	requestJSON(t, srv, admin, http.MethodPatch, settings, duplicate, http.StatusBadRequest)
	requestJSON(t, srv, admin, http.MethodPatch, settings, update, http.StatusOK)

	restarted, err := NewWithArgon(app.Cfg, nil, pool, app.Clock, app.Driver, auth.FastParams())
	if err != nil {
		t.Fatal(err)
	}
	srv = httptest.NewServer(restarted.Handler())
	t.Cleanup(srv.Close)

	for _, path := range []string{settings, "/api/v1/lobby", "/api/v1/payments/catalog"} {
		body := requestJSON(t, srv, admin, http.MethodGet, path, nil, http.StatusOK)
		plans, _ := json.Marshal(body["plans"])
		if string(plans) != `[{"dollars":12.5,"minutes":20},{"dollars":22.95,"minutes":60}]` {
			t.Fatalf("%s plans: %s", path, plans)
		}
	}
	stale := postJSON(t, srv, second, paymentPath, receipt(60, 25, 2), http.StatusConflict)
	if stale["code"] != "PAYMENT_PLAN_CHANGED" {
		t.Fatalf("stale price %#v", stale)
	}
	fresh := postJSON(t, srv, second, paymentPath, receipt(60, 22.95, 2), http.StatusOK)["payment"].(map[string]any)
	if fresh["dollars"] != 22.95 || fresh["minutes"] != float64(60) {
		t.Fatalf("new payment %#v", fresh)
	}
	postJSON(t, srv, admin, "/api/v1/admin/payments/"+old["id"].(string)+"/review",
		map[string]any{"approve": true}, http.StatusNoContent)
	body := requestJSON(t, srv, first, http.MethodGet, "/api/v1/queue", nil, http.StatusOK)
	if body["approvedMinutes"] != float64(15) {
		t.Fatalf("old approved duration %#v", body)
	}
	dev := postJSON(t, srv, admin, "/api/v1/devices/register", map[string]any{
		"host": "10.0.0.8", "pin": "12345678", "psnAccountId": "AQIDBAUGBwg=",
	}, http.StatusCreated)
	const queue = "/api/v1/queue"
	postJSON(t, srv, second, queue, map[string]any{"deviceId": dev["id"], "durationMin": 60}, http.StatusConflict)
	turn := postJSON(t, srv, first, queue, map[string]any{"deviceId": dev["id"], "durationMin": 15}, http.StatusCreated)
	if turn["durationMin"] != float64(15) || turn["status"] != "ready" {
		t.Fatalf("old turn %#v", turn)
	}
	current := requestJSON(t, srv, first, http.MethodGet, paymentPath, nil, http.StatusOK)["payment"].(map[string]any)
	if current["dollars"] != float64(5) || current["status"] != "playing" {
		t.Fatalf("old payment %#v", current)
	}
	postJSON(t, srv, admin, queue, map[string]any{"deviceId": dev["id"], "durationMin": 60}, http.StatusCreated)
}

func TestPriorityPassQueue(t *testing.T) {
	app, srv := testApp(t)
	postJSON(t, srv, "", "/api/v1/admin/users", map[string]any{
		"username": "ada", "password": "password-ok-1", "role": "admin",
	}, http.StatusCreated)
	admin := login(t, srv, "ada", "password-ok-1")
	player := func(name string) string {
		postJSON(t, srv, admin, "/api/v1/admin/users", map[string]any{
			"username": name, "password": "password-ok-2", "role": "player",
		}, http.StatusCreated)
		return login(t, srv, name, "password-ok-2")
	}
	first, second := player("bea"), player("cam")
	postJSON(t, srv, admin, "/api/v1/admin/payments/yappy", map[string]any{"recipient": "sala"}, http.StatusNoContent)
	dev := postJSON(t, srv, admin, "/api/v1/devices/register", map[string]any{
		"host": "10.0.0.8", "pin": "12345678", "psnAccountId": "AQIDBAUGBwg=",
	}, http.StatusCreated)
	const queue = "/api/v1/queue"
	join := func(token, kind string, minutes, status int) map[string]any {
		return postJSON(t, srv, token, queue, map[string]any{
			"deviceId": dev["id"], "durationMin": minutes, "queue": kind,
		}, status)
	}
	join(first, "free", 15, http.StatusBadRequest)
	join(first, "priority", 15, http.StatusConflict)
	join(first, "", 15, http.StatusConflict)

	buyPass := func(token string, minutes, price int, proof byte) {
		result := postJSON(t, srv, token, "/api/v1/payments", map[string]any{
			"minutes": minutes, "dollars": price, "method": "yappy",
			"proof": base64.StdEncoding.EncodeToString(append([]byte("\x89PNG\r\n\x1a\n"), proof)),
		}, http.StatusOK)
		payment := result["payment"].(map[string]any)
		postJSON(t, srv, admin, "/api/v1/admin/payments/"+payment["id"].(string)+"/review",
			map[string]any{"approve": true}, http.StatusNoContent)
	}
	buyPass(first, 15, 5, 1)
	claim := join(first, "priority", 15, http.StatusCreated)
	if claim["status"] != "ready" || claim["priority"] != true {
		t.Fatalf("claim: %v", claim)
	}
	buyPass(second, 15, 5, 2)
	waiting := join(second, "priority", 15, http.StatusCreated)

	lobby := func() map[string]any {
		return requestJSON(t, srv, "", http.MethodGet, "/api/v1/lobby", nil, http.StatusOK)
	}
	public := lobby()
	order := public["queue"].([]any)
	if public["current"].(map[string]any)["id"] != claim["id"] || len(order) != 1 ||
		order[0].(map[string]any)["id"] != waiting["id"] {
		t.Fatalf("queue: %+v", public)
	}
	estimate := public["priorityEstimate"].(map[string]any)
	if estimate["position"] != float64(2) || estimate["waitSec"] != float64(1800) {
		t.Fatalf("priority estimate: %v", estimate)
	}
	deviceID := uuid.MustParse(dev["id"].(string))
	for range 2 {
		app.Clock.(*clock.Manual).Advance(61 * time.Second)
		if err := app.Turns.Tick(context.Background(), deviceID); err != nil {
			t.Fatal(err)
		}
	}
	payment := requestJSON(t, srv, second, http.MethodGet, "/api/v1/payments", nil, http.StatusOK)["payment"].(map[string]any)
	if payment["status"] != "approved" {
		t.Fatalf("expired pass: %v", payment)
	}
	reused := join(second, "priority", 15, http.StatusCreated)
	if reused["status"] != "ready" || reused["priority"] != true || reused["durationMin"] != float64(15) {
		t.Fatalf("reused pass: %v", reused)
	}
}

func TestForgetDeviceKeepsHistory(t *testing.T) {
	_, srv := testApp(t)
	postJSON(t, srv, "", "/api/v1/admin/users", map[string]any{
		"username": "ada", "password": "password-ok-1", "role": "admin",
	}, http.StatusCreated)
	admin := login(t, srv, "ada", "password-ok-1")
	dev := postJSON(t, srv, admin, "/api/v1/devices/register", map[string]any{
		"host": "10.0.0.8", "pin": "12345678", "psnAccountId": "AQIDBAUGBwg=",
	}, http.StatusCreated)
	deviceID := uuid.MustParse(dev["id"].(string))

	var userID uuid.UUID
	if err := pool.QueryRow(context.Background(), `SELECT id FROM users WHERE username = 'ada'`).Scan(&userID); err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	if _, err := pool.Exec(ctx, `
		INSERT INTO turns (user_id, device_id, duration_min, status, queued_at, started_at, ended_at)
		VALUES ($1, $2, 15, 'finished', now(), now(), now())`, userID, deviceID); err != nil {
		t.Fatal(err)
	}
	var liveID uuid.UUID
	if err := pool.QueryRow(ctx, `
		INSERT INTO turns (user_id, device_id, duration_min, status, queued_at)
		VALUES ($1, $2, 15, 'queued', now()) RETURNING id`, userID, deviceID).Scan(&liveID); err != nil {
		t.Fatal(err)
	}

	busy := requestJSON(t, srv, admin, http.MethodDelete, "/api/v1/devices/"+deviceID.String(), nil, http.StatusConflict)
	if busy["code"] != "DEVICE_BUSY" {
		t.Fatalf("live turn %#v", busy)
	}
	if _, err := pool.Exec(ctx, `UPDATE turns SET status = 'cancelled', ended_at = now() WHERE id = $1`, liveID); err != nil {
		t.Fatal(err)
	}

	requestJSON(t, srv, admin, http.MethodDelete, "/api/v1/devices/"+deviceID.String(), nil, http.StatusNoContent)

	var orphans int
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM turns WHERE device_id IS NULL`).Scan(&orphans); err != nil {
		t.Fatal(err)
	}
	if orphans != 2 {
		t.Fatalf("turn history device references: %d", orphans)
	}

	postJSON(t, srv, admin, "/api/v1/devices/register", map[string]any{
		"host": "10.0.0.9", "pin": "12345678", "psnAccountId": "AQIDBAUGBwg=",
	}, http.StatusCreated)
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
	return requestJSON(t, srv, token, http.MethodPost, path, payload, status)
}

func requestJSON(t *testing.T, srv *httptest.Server, token, method, path string, payload any, status int) map[string]any {
	t.Helper()
	res := doJSON(t, srv, token, method, path, payload)
	defer res.Body.Close()
	b, err := io.ReadAll(res.Body)
	if err != nil || res.StatusCode != status {
		t.Fatalf("%s %s: %d %s (%v)", method, path, res.StatusCode, b, err)
	}
	if len(b) == 0 {
		return nil
	}
	var out map[string]any
	if err := json.Unmarshal(b, &out); err != nil {
		t.Fatal(err)
	}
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
