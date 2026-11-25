package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5"
)

type openingCountdown struct {
	Enabled bool       `json:"enabled"`
	OpensAt *time.Time `json:"opensAt"`
}

func (a *App) loadOpeningCountdown(ctx context.Context) (openingCountdown, error) {
	var countdown openingCountdown
	var raw []byte
	err := a.Pool.QueryRow(ctx, `SELECT value FROM settings WHERE key = 'opening_countdown'`).Scan(&raw)
	if errors.Is(err, pgx.ErrNoRows) {
		return countdown, nil
	}
	if err != nil {
		return countdown, err
	}
	err = json.Unmarshal(raw, &countdown)
	return countdown, err
}

func (a *App) getOpeningCountdown(w http.ResponseWriter, r *http.Request) {
	countdown, err := a.loadOpeningCountdown(r.Context())
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, countdown)
}

func (a *App) saveOpeningCountdown(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Enabled *bool      `json:"enabled"`
		OpensAt *time.Time `json:"opensAt"`
	}
	if err := decode(w, r, &body, 1<<12); err != nil || body.Enabled == nil {
		writeAPI(w, http.StatusBadRequest, "INVALID")
		return
	}
	if *body.Enabled && (body.OpensAt == nil || !body.OpensAt.After(a.Clock.Now())) {
		writeAPI(w, http.StatusBadRequest, "OPENING_TIME_INVALID")
		return
	}

	countdown := openingCountdown{Enabled: *body.Enabled}
	if body.OpensAt != nil {
		at := body.OpensAt.UTC()
		countdown.OpensAt = &at
	}
	data, err := json.Marshal(countdown)
	if err != nil {
		writeAPI(w, http.StatusBadRequest, "INVALID")
		return
	}
	if _, err := a.Pool.Exec(r.Context(), `
		INSERT INTO settings (key, value) VALUES ('opening_countdown', $1)
		ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`, data); err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, countdown)
}
