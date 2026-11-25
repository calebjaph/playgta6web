package httpapi

import (
	"encoding/base64"
	"net/http"
	"testing"
	"time"

	"github.com/calebjaph/playgta6web/backend/internal/clock"
)

func TestOpeningCountdown(t *testing.T) {
	app, srv := testApp(t)
	app.Cfg.RegistrationEnabled = true
	const settingsPath = "/api/v1/admin/settings/opening"
	const queuePath = "/api/v1/queue"
	lobby := func() map[string]any {
		return requestJSON(t, srv, "", http.MethodGet, "/api/v1/lobby", nil, http.StatusOK)
	}
	assertHidden := func() {
		t.Helper()
		if data := lobby(); data["openingCountdown"] != nil {
			t.Fatalf("opening countdown should be hidden: %v", data["openingCountdown"])
		}
	}
	postJSON(t, srv, "", "/api/v1/admin/users", map[string]any{
		"username": "ada", "password": "password-ok-1", "role": "admin",
	}, http.StatusCreated)
	admin := login(t, srv, "ada", "password-ok-1")
	requestJSON(t, srv, "", http.MethodGet, settingsPath, nil, http.StatusUnauthorized)
	settings := requestJSON(t, srv, admin, http.MethodGet, settingsPath, nil, http.StatusOK)
	if settings["enabled"] != false || settings["opensAt"] != nil || settings["videoUrl"] != nil {
		t.Fatalf("default settings: %v", settings)
	}
	assertHidden()

	save := func(token string, enabled bool, opensAt time.Time, status int) map[string]any {
		t.Helper()
		return requestJSON(t, srv, token, http.MethodPut, settingsPath, map[string]any{
			"enabled": enabled, "opensAt": opensAt,
		}, status)
	}
	if invalid := save(admin, true, app.Clock.Now(), http.StatusBadRequest); invalid["code"] != "OPENING_TIME_INVALID" {
		t.Fatalf("invalid opening time: %v", invalid)
	}
	opensAt := app.Clock.Now().Add(2 * time.Minute).In(time.FixedZone("Panama", -5*60*60))
	wantTime := opensAt.UTC().Format(time.RFC3339)
	saveVideo := func(videoURL string, status int) map[string]any {
		t.Helper()
		return requestJSON(t, srv, admin, http.MethodPut, settingsPath, map[string]any{
			"enabled": true, "opensAt": opensAt, "videoUrl": videoURL,
		}, status)
	}
	const embed = "https://www.youtube-nocookie.com/embed/aBc0dEf9G-h"
	saveVideo("https://youtu.be/aBc0dEf9G-h?si=sharing", http.StatusOK)
	if invalid := saveVideo("javascript:alert(1)", http.StatusBadRequest); invalid["code"] != "OPENING_VIDEO_INVALID" {
		t.Fatalf("invalid opening video: %v", invalid)
	}
	public := lobby()
	publicOpening, ok := public["openingCountdown"].(map[string]any)
	if !ok || publicOpening["opensAt"] != wantTime || publicOpening["videoUrl"] != embed || public["registrationEnabled"] != true {
		t.Fatalf("public countdown while registration is open: %v", public)
	}

	postJSON(t, srv, "", "/api/v1/auth/register", map[string]any{
		"username": "bea", "password": "password-ok-2",
	}, http.StatusCreated)
	player := login(t, srv, "bea", "password-ok-2")
	save(player, false, opensAt, http.StatusForbidden)
	postJSON(t, srv, admin, "/api/v1/admin/payments/yappy", map[string]any{"recipient": "sala"}, http.StatusNoContent)
	device := postJSON(t, srv, admin, "/api/v1/devices/register", map[string]any{
		"host": "10.0.0.8", "pin": "12345678", "psnAccountId": "AQIDBAUGBwg=",
	}, http.StatusCreated)
	payment := postJSON(t, srv, player, "/api/v1/payments", map[string]any{
		"minutes": 15, "dollars": 5, "method": "yappy",
		"proof": base64.StdEncoding.EncodeToString([]byte("\x89PNG\r\n\x1a\n")),
	}, http.StatusOK)["payment"].(map[string]any)
	postJSON(t, srv, admin, "/api/v1/admin/payments/"+payment["id"].(string)+"/review", map[string]any{
		"approve": true,
	}, http.StatusNoContent)
	turn := postJSON(t, srv, player, queuePath, map[string]any{
		"deviceId": device["id"], "durationMin": 15,
	}, http.StatusCreated)
	queue := requestJSON(t, srv, player, http.MethodGet, queuePath, nil, http.StatusOK)
	if mine, ok := queue["mine"].(map[string]any); !ok || mine["id"] != turn["id"] {
		t.Fatalf("player cannot see their turn: %v", queue)
	}

	save(admin, false, opensAt, http.StatusOK)
	settings = requestJSON(t, srv, admin, http.MethodGet, settingsPath, nil, http.StatusOK)
	if settings["enabled"] != false || settings["opensAt"] != wantTime || settings["videoUrl"] != embed {
		t.Fatalf("disabling should retain the date and video: %v", settings)
	}
	assertHidden()

	save(admin, true, opensAt, http.StatusOK)
	if lobby()["openingCountdown"] == nil {
		t.Fatal("re-enabled countdown is missing")
	}
	if cleared := saveVideo("", http.StatusOK); cleared["videoUrl"] != "" {
		t.Fatalf("clearing the video failed: %v", cleared)
	}
	const mp4 = "https://media.example.test/avance.mp4?v=2"
	if saved := saveVideo(mp4, http.StatusOK); saved["videoUrl"] != mp4 {
		t.Fatalf("direct MP4 was not saved: %v", saved)
	}
	app.Clock.(*clock.Manual).Advance(2 * time.Minute)
	assertHidden()
}
