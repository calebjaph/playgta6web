package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

type openingCountdown struct {
	Enabled  bool       `json:"enabled"`
	OpensAt  *time.Time `json:"opensAt"`
	VideoURL *string    `json:"videoUrl,omitempty"`
}

var youtubeVideoID = regexp.MustCompile("^[A-Za-z0-9_-]{11}$")

func openingVideoURL(value string) (string, bool) {
	value = strings.TrimSpace(value)
	if value == "" {
		return "", true
	}
	link, err := url.Parse(value)
	if err != nil || link.Scheme != "https" || link.Hostname() == "" || link.User != nil {
		return "", false
	}

	var id string
	path := strings.TrimSuffix(link.Path, "/")
	switch strings.ToLower(link.Hostname()) {
	case "youtu.be":
		id = strings.TrimPrefix(path, "/")
	case "youtube.com", "www.youtube.com", "m.youtube.com", "www.youtube-nocookie.com", "youtube-nocookie.com":
		section, name, _ := strings.Cut(strings.TrimPrefix(path, "/"), "/")
		switch section {
		case "watch":
			if name == "" {
				id = link.Query().Get("v")
			}
		case "embed", "shorts", "live":
			id = name
		}
	default:
		if strings.HasSuffix(strings.ToLower(link.Path), ".mp4") {
			return link.String(), true
		}
	}
	if !youtubeVideoID.MatchString(id) {
		return "", false
	}
	return "https://www.youtube-nocookie.com/embed/" + id, true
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
		Enabled  *bool      `json:"enabled"`
		OpensAt  *time.Time `json:"opensAt"`
		VideoURL *string    `json:"videoUrl"`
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
	if body.VideoURL != nil {
		video, ok := openingVideoURL(*body.VideoURL)
		if !ok {
			writeAPI(w, http.StatusBadRequest, "OPENING_VIDEO_INVALID")
			return
		}
		countdown.VideoURL = &video
	}
	data, err := json.Marshal(countdown)
	if err != nil {
		writeAPI(w, http.StatusBadRequest, "INVALID")
		return
	}
	if err := a.Pool.QueryRow(r.Context(), `
		INSERT INTO settings (key, value) VALUES ('opening_countdown', $1)
		ON CONFLICT (key) DO UPDATE SET value = settings.value || EXCLUDED.value
		RETURNING value`, data).Scan(&data); err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, json.RawMessage(data))
}
