package httpapi

import (
	"context"
	"encoding/base64"
	"net/http"
	"testing"
	"time"

	"github.com/calebjaph/playgta6web/backend/internal/clock"
	"github.com/google/uuid"
)

func TestPaidTurnExtension(t *testing.T) {
	for _, scenario := range []struct {
		name string
		late bool
		tick bool
	}{
		{name: "applied while the next player waits"},
		{name: "approved after expiry before the next tick", late: true},
		{name: "pending receipt remains visible after the turn ends", late: true, tick: true},
	} {
		t.Run(scenario.name, func(t *testing.T) {
			app, srv := testApp(t)
			ctx := context.Background()
			postJSON(t, srv, "", "/api/v1/admin/users", map[string]any{
				"username": "ada", "password": "password-ok-1", "role": "admin",
			}, http.StatusCreated)
			admin := login(t, srv, "ada", "password-ok-1")
			player := postJSON(t, srv, admin, "/api/v1/admin/users", map[string]any{
				"username": "bea", "password": "password-ok-2", "role": "player",
			}, http.StatusCreated)
			token := login(t, srv, "bea", "password-ok-2")
			postJSON(t, srv, admin, "/api/v1/admin/payments/yappy", map[string]any{"recipient": "sala"}, http.StatusNoContent)
			requestJSON(t, srv, admin, http.MethodPatch, "/api/v1/admin/settings", map[string]any{
				"plans": []map[string]any{{"minutes": 15, "dollars": 5}, {"minutes": 25, "dollars": 8.85}},
			}, http.StatusOK)
			dev := postJSON(t, srv, admin, "/api/v1/devices/register", map[string]any{
				"host": "10.0.0.8", "pin": "12345678", "psnAccountId": "AQIDBAUGBwg=",
			}, http.StatusCreated)

			receipt := func(minutes int, price float64, proof byte) map[string]any {
				return map[string]any{
					"minutes": minutes, "dollars": price, "method": "yappy",
					"proof": base64.StdEncoding.EncodeToString(append([]byte("\x89PNG\r\n\x1a\n"), proof)),
				}
			}
			review := func(item map[string]any, status int) map[string]any {
				return postJSON(t, srv, admin, "/api/v1/admin/payments/"+item["id"].(string)+"/review",
					map[string]any{"approve": true}, status)
			}
			const paymentsPath = "/api/v1/payments"
			const queuePath = "/api/v1/queue"
			base := postJSON(t, srv, token, paymentsPath, receipt(15, 5, 1), http.StatusOK)["payment"].(map[string]any)
			review(base, http.StatusNoContent)
			join := map[string]any{"deviceId": dev["id"], "durationMin": 15}
			turn := postJSON(t, srv, token, queuePath, join, http.StatusCreated)
			path := "/api/v1/turns/" + turn["id"].(string) + "/extend"
			quote := func() map[string]any {
				return requestJSON(t, srv, token, http.MethodGet, path, nil, http.StatusOK)
			}
			if quote()["available"] != false {
				t.Fatal("a ready turn offered an extension")
			}
			turnID := uuid.MustParse(turn["id"].(string))
			userID := uuid.MustParse(player["id"].(string))
			if _, err := app.Turns.Claim(ctx, userID, turnID); err != nil {
				t.Fatal(err)
			}
			if err := app.Turns.NoteStreaming(ctx, turnID); err != nil {
				t.Fatal(err)
			}
			waiting := postJSON(t, srv, admin, queuePath, join, http.StatusCreated)
			pricing := quote()
			if plans := pricing["plans"].([]any); pricing["available"] != true ||
				plans[0].(map[string]any)["dollars"] != 5.5 || plans[1].(map[string]any)["dollars"] != 9.74 {
				t.Fatalf("extension pricing: %v", pricing)
			}
			if bad := postJSON(t, srv, token, path, receipt(25, 8.85, 2), http.StatusConflict); bad["code"] != "PAYMENT_PLAN_CHANGED" {
				t.Fatalf("regular price accepted or wrong error: %v", bad)
			}
			extension := postJSON(t, srv, token, path, receipt(25, 9.74, 2), http.StatusOK)["payment"].(map[string]any)
			if extension["status"] != "pending" || extension["extensionTurnId"] != turn["id"] {
				t.Fatalf("extension receipt: %v", extension)
			}
			if bad := postJSON(t, srv, token, path, receipt(25, 9.74, 3), http.StatusConflict); bad["code"] != "PAYMENT_PENDING" {
				t.Fatalf("second receipt: %v", bad)
			}
			current := requestJSON(t, srv, token, http.MethodGet, paymentsPath, nil, http.StatusOK)["payment"].(map[string]any)
			if current["id"] != base["id"] || current["status"] != "playing" {
				t.Fatalf("extension should not replace the pass in use: %v", current)
			}

			if scenario.late {
				app.Clock.(*clock.Manual).Advance(16 * time.Minute)
				admin = login(t, srv, "ada", "password-ok-1")
				token = login(t, srv, "bea", "password-ok-2")
			}
			if scenario.tick {
				if err := app.Turns.Tick(ctx, uuid.MustParse(dev["id"].(string))); err != nil {
					t.Fatal(err)
				}
				unreviewed := requestJSON(t, srv, token, http.MethodGet, paymentsPath, nil, http.StatusOK)["payment"].(map[string]any)
				if unreviewed["id"] != extension["id"] || unreviewed["status"] != "pending" {
					t.Fatalf("normal checkout hid the pending extension: %v", unreviewed)
				}
			}
			review(extension, http.StatusNoContent)
			if duplicate := review(extension, http.StatusConflict); duplicate["code"] != "PAYMENT_NOT_PENDING" {
				t.Fatalf("review was repeated: %v", duplicate)
			}
			status := quote()
			payment := status["payment"].(map[string]any)
			queue := requestJSON(t, srv, token, http.MethodGet, queuePath, nil, http.StatusOK)
			if scenario.late {
				if payment["status"] != "approved" || payment["extended"] != false || queue["approvedMinutes"] != float64(25) {
					t.Fatalf("late extension did not become a pass: %v %v", payment, queue)
				}
				if queue["current"].(map[string]any)["id"] != waiting["id"] {
					t.Fatalf("late approval kept or revived an expired turn: %v", queue)
				}
				postJSON(t, srv, token, queuePath, map[string]any{
					"deviceId": dev["id"], "durationMin": 25,
				}, http.StatusCreated)
				return
			}
			mine := queue["mine"].(map[string]any)
			wantEnd := app.Clock.Now().Add(40 * time.Minute).Format(time.RFC3339)
			if payment["status"] != "used" || payment["extended"] != true || status["available"] != false ||
				mine["id"] != turn["id"] || mine["durationMin"] != float64(40) || mine["endsAt"] != wantEnd ||
				queue["queue"].([]any)[0].(map[string]any)["id"] != waiting["id"] {
				t.Fatalf("on-time approval: %v %v", status, queue)
			}
		})
	}
}
