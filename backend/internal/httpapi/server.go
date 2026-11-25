// Package httpapi is the public HTTP and WebSocket surface.
// Routes are checked against api/openapi.yaml by TestOpenAPIRoutes.
package httpapi

import (
	"context"
	"encoding/base64"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/calebjaph/playgta6web/backend/internal/auth"
	"github.com/calebjaph/playgta6web/backend/internal/clock"
	"github.com/calebjaph/playgta6web/backend/internal/config"
	"github.com/calebjaph/playgta6web/backend/internal/cryptobox"
	"github.com/calebjaph/playgta6web/backend/internal/devices"
	"github.com/calebjaph/playgta6web/backend/internal/events"
	"github.com/calebjaph/playgta6web/backend/internal/media"
	"github.com/calebjaph/playgta6web/backend/internal/payments"
	"github.com/calebjaph/playgta6web/backend/internal/remoteplay"
	"github.com/calebjaph/playgta6web/backend/internal/turnengine"
	"github.com/calebjaph/playgta6web/backend/internal/turns"
	"github.com/coder/websocket"
	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/go-chi/cors"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/pion/webrtc/v4"
	"github.com/prometheus/client_golang/prometheus/promhttp"
)

type ctxKey int

const userKey ctxKey = 1

// App is the wired server.
type App struct {
	Cfg        config.Config
	Log        *slog.Logger
	Pool       *pgxpool.Pool
	Clock      clock.Clock
	Auth       *auth.Service
	Devices    *devices.Service
	Turns      *turns.Service
	Payments   *payments.Service
	Media      *media.Manager
	Events     *events.Hub
	Driver     remoteplay.Driver
	settingsMu sync.RWMutex
	quality    string
	limit      *limiter
}

// New builds the object graph. The driver is mock unless the chiaki tag is linked.
func New(cfg config.Config, log *slog.Logger, pool *pgxpool.Pool, clk clock.Clock, driver remoteplay.Driver) (*App, error) {
	return NewWithArgon(cfg, log, pool, clk, driver, auth.DefaultParams())
}

// NewWithArgon is New with explicit password parameters. Tests pass FastParams.
func NewWithArgon(cfg config.Config, log *slog.Logger, pool *pgxpool.Pool, clk clock.Clock, driver remoteplay.Driver, argon auth.Params) (*App, error) {
	if log == nil {
		log = slog.Default()
	}
	if clk == nil {
		clk = clock.Real{}
	}
	box, err := cryptobox.New(cfg.DeviceKey)
	if err != nil {
		return nil, err
	}
	loc, err := cfg.Loc()
	if err != nil {
		return nil, err
	}
	authz, err := auth.New(pool, cfg.JWTSecret, config.AccessTTL, config.RefreshTTL, argon)
	if err != nil {
		return nil, err
	}
	dev := devices.New(pool, box, driver)
	hub := events.New()
	params := turnengine.Params{
		Durations: cfg.TurnDurationsMin, ClaimTimeout: cfg.ClaimTimeout, ConnectTimeout: cfg.ConnectTimeout,
		ReconnectGrace: cfg.ReconnectGrace, MaxExtensions: cfg.MaxExtensions, MaxTurnsPerDay: cfg.MaxTurnsPerDay,
		Cooldown: cfg.Cooldown, IdleSleep: cfg.IdleSleep,
		MaxDurationByRole: map[string]int{"admin": 45, "player": 45, "viewer": 0},
	}
	tr := turns.New(pool, clk, loc, hub, dev, driver, params)
	mgr, err := media.New(driver, tr, clk, cfg.ICEServers, cfg.WebRTCPublicIP, cfg.WebRTCUDPMin, cfg.WebRTCUDPMax)
	if err != nil {
		return nil, err
	}
	tr.SetCloser(func(ctx context.Context, id uuid.UUID, reason string) { mgr.End(ctx, id, reason) })
	pay := payments.New(pool)
	return &App{
		Cfg: cfg, Log: log, Pool: pool, Clock: clk, Auth: authz, Devices: dev,
		Turns: tr, Payments: pay, Media: mgr, Events: hub, Driver: driver, quality: "720p", limit: newLimiter(clk),
	}, nil
}

// Handler is the public API. Metrics are served separately so the macvlan
// address can be refused.
func (a *App) Handler() http.Handler {
	r := chi.NewRouter()
	r.Use(a.securityHeaders)
	r.Use(a.accessLog)
	r.Use(middleware.Recoverer)
	if a.Cfg.TrustProxy {
		r.Use(middleware.RealIP)
	}
	r.Use(cors.Handler(cors.Options{
		AllowedOrigins:   []string{a.Cfg.Origin},
		AllowedMethods:   []string{"GET", "POST", "PATCH", "DELETE", "OPTIONS"},
		AllowedHeaders:   []string{"Authorization", "Content-Type"},
		AllowCredentials: true,
		MaxAge:           300,
	}))
	r.Get("/healthz", a.healthz)
	r.Get("/readyz", a.readyz)
	r.Route("/api/v1", func(r chi.Router) {
		r.Post("/auth/login", a.login)
		r.Post("/auth/refresh", a.refresh)
		r.Post("/auth/logout", a.logout)
		r.Post("/auth/register", a.register)
		r.Post("/auth/invitations/redeem", a.redeem)
		r.Get("/lobby", a.lobby)
		r.Get("/payments/catalog", a.paymentCatalog)
		r.Group(func(r chi.Router) {
			r.Use(a.requireAuth)
			r.Get("/me", a.me)
			r.Post("/auth/ws-ticket", a.wsTicket)
			r.Get("/devices", a.listDevices)
			r.Post("/devices/discover", a.discover)
			r.Post("/devices/register", a.registerDevice)
			r.Post("/devices/{id}/wake", a.wakeDevice)
			r.Delete("/devices/{id}", a.deleteDevice)
			r.Get("/queue", a.queue)
			r.Post("/queue", a.enqueue)
			r.Delete("/queue/me", a.leaveQueue)
			r.Post("/turns/{id}/claim", a.claim)
			r.Get("/turns/{id}/extend", a.extensionCheckout)
			r.Post("/turns/{id}/extend", a.extend)
			r.Get("/sessions/{id}/stats", a.stats)
			r.Get("/payments", a.myPayment)
			r.Post("/payments", a.submitPayment)
			r.Route("/admin", func(r chi.Router) {
				r.Use(a.requireAdmin)
				r.Get("/users", a.listUsers)
				r.Patch("/users/{id}", a.patchUser)
				r.Post("/invitations", a.invite)
				r.Post("/turns/{id}/skip", a.skip)
				r.Post("/turns/{id}/kick", a.kick)
				r.Post("/turns/{id}/extend", a.adminExtend)
				r.Post("/queue/reorder", a.reorder)
				r.Post("/queue/lock", a.lockQueue)
				r.Delete("/queue", a.clearQueue)
				r.Get("/settings", a.getSettings)
				r.Patch("/settings", a.patchSettings)
				r.Get("/settings/opening", a.getOpeningCountdown)
				r.Put("/settings/opening", a.saveOpeningCountdown)
				r.Get("/payments", a.paymentHistory)
				r.Post("/payments/methods", a.savePaymentMethods)
				r.Post("/payments/yappy", a.saveYappy)
				r.Post("/payments/{id}/review", a.reviewPayment)
				r.Get("/payments/{id}/proof", a.paymentProof)
			})
		})
		// The first user is created before any credential exists.
		r.Post("/admin/users", a.createUser)
		r.Get("/events", a.events)
		r.Get("/sessions/{id}/signal", a.signal)
		r.Get("/turns/{id}/watch", a.watch)
	})
	return r
}

// MetricsHandler refuses connections that arrived on the LAN address
// (WEBRTC_PUBLIC_IP). Prometheus on the docker bridge uses another address.
func (a *App) MetricsHandler() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		addr, ok := r.Context().Value(http.LocalAddrContextKey).(net.Addr)
		if !ok {
			http.NotFound(w, r)
			return
		}
		host, _, err := net.SplitHostPort(addr.String())
		if err != nil {
			http.NotFound(w, r)
			return
		}
		if a.Cfg.WebRTCPublicIP != "" && host == a.Cfg.WebRTCPublicIP {
			http.NotFound(w, r)
			return
		}
		if a.Cfg.WebRTCPublicIP == "" && host != "127.0.0.1" && host != "::1" {
			http.NotFound(w, r)
			return
		}
		promhttp.Handler().ServeHTTP(w, r)
	})
}

func (a *App) lobby(w http.ResponseWriter, r *http.Request) {
	snap, err := a.Turns.Queue(r.Context(), uuid.Nil)
	if err != nil {
		writeErr(w, err)
		return
	}
	list, err := a.Devices.List(r.Context())
	if err != nil {
		writeErr(w, err)
		return
	}
	var users int
	if err := a.Pool.QueryRow(r.Context(), `SELECT count(*) FROM users`).Scan(&users); err != nil {
		writeErr(w, err)
		return
	}
	body := a.queueJSON(snap)
	body["registrationEnabled"] = a.Cfg.RegistrationEnabled
	body["publicStream"] = true
	body["bootstrap"] = users == 0
	countdown, err := a.loadOpeningCountdown(r.Context())
	if err != nil {
		writeErr(w, err)
		return
	}
	if countdown.Enabled && countdown.OpensAt != nil && countdown.OpensAt.After(snap.ServerTime) {
		body["openingCountdown"] = countdown
	}
	devs := make([]map[string]any, 0, len(list))
	for _, d := range list {
		devs = append(devs, deviceJSON(d))
	}
	body["devices"] = devs
	writeJSON(w, http.StatusOK, body)
}

func (a *App) paymentView(ctx context.Context) (map[string]any, error) {
	accounts, err := a.Payments.Load(ctx)
	if err != nil {
		return nil, err
	}
	catalog, err := payments.LoadCatalog(ctx, a.Pool)
	if err != nil {
		return nil, err
	}
	return map[string]any{
		"recipient": accounts.Yappy.Alias,
		"methods":   accounts.Public(),
		"accounts":  accounts,
		"plans":     catalog.Plans(),
	}, nil
}

func (a *App) paymentCatalog(w http.ResponseWriter, r *http.Request) {
	body, err := a.paymentView(r.Context())
	if err != nil {
		writeErr(w, err)
		return
	}
	delete(body, "accounts")
	writeJSON(w, http.StatusOK, body)
}

func (a *App) myPayment(w http.ResponseWriter, r *http.Request) {
	body, err := a.paymentView(r.Context())
	if err != nil {
		writeErr(w, err)
		return
	}
	delete(body, "accounts")
	mine, err := a.Payments.Mine(r.Context(), currentUser(r).ID)
	if err != nil {
		writeErr(w, err)
		return
	}
	body["payment"] = paymentJSON(mine)
	writeJSON(w, http.StatusOK, body)
}

func (a *App) submitPayment(w http.ResponseWriter, r *http.Request) {
	var body payments.Submission
	if err := decode(w, r, &body, 4<<20); err != nil {
		writeAPI(w, http.StatusBadRequest, "PROOF_INVALID")
		return
	}
	if err := a.Payments.Submit(r.Context(), currentUser(r).ID, body, a.Clock.Now()); err != nil {
		writeErr(w, err)
		return
	}
	a.myPayment(w, r)
}

func (a *App) paymentHistory(w http.ResponseWriter, r *http.Request) {
	page := 1
	if raw := r.URL.Query().Get("page"); raw != "" {
		if n, err := strconv.Atoi(raw); err == nil {
			page = n
		}
	}
	h, err := a.Payments.History(r.Context(), r.URL.Query().Get("status"), r.URL.Query().Get("player"), page)
	if err != nil {
		writeErr(w, err)
		return
	}
	items := make([]any, 0, len(h.Items))
	for i := range h.Items {
		items = append(items, paymentJSON(&h.Items[i]))
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"recipient": h.Recipient,
		"accounts":  h.Accounts,
		"methods":   h.Accounts.Public(),
		"counts":    h.Counts,
		"total":     h.Total,
		"page":      h.Page,
		"pages":     h.Pages,
		"history":   items,
	})
}

func (a *App) savePaymentMethods(w http.ResponseWriter, r *http.Request) {
	var body payments.Accounts
	if err := decode(w, r, &body, 1<<14); err != nil {
		writeAPI(w, http.StatusBadRequest, "INVALID")
		return
	}
	if err := a.Payments.Save(r.Context(), body); err != nil {
		writeErr(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (a *App) saveYappy(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Recipient string `json:"recipient"`
	}
	if err := decode(w, r, &body, 1<<12); err != nil {
		writeAPI(w, http.StatusBadRequest, "INVALID")
		return
	}
	if err := a.Payments.SetRecipient(r.Context(), body.Recipient); err != nil {
		writeErr(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (a *App) reviewPayment(w http.ResponseWriter, r *http.Request) {
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeAPI(w, http.StatusBadRequest, "INVALID")
		return
	}
	var body struct {
		Approve bool   `json:"approve"`
		Reason  string `json:"reason"`
	}
	if err := decode(w, r, &body, 1<<12); err != nil {
		writeAPI(w, http.StatusBadRequest, "INVALID")
		return
	}
	ctx := r.Context()
	reviewer := currentUser(r).ID
	if !body.Approve {
		err = a.Payments.Review(ctx, id, reviewer, false, body.Reason, a.Clock.Now())
	} else {
		var turn uuid.NullUUID
		turn, err = a.Payments.ReviewTurn(ctx, id)
		if err == nil {
			if turn.Valid {
				err = a.Turns.ApproveExtension(ctx, id, turn.UUID, reviewer)
			} else {
				err = a.Payments.Review(ctx, id, reviewer, true, body.Reason, a.Clock.Now())
			}
		}
	}
	if err != nil {
		writeErr(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (a *App) paymentProof(w http.ResponseWriter, r *http.Request) {
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeAPI(w, http.StatusBadRequest, "INVALID")
		return
	}
	raw, mime, err := a.Payments.Proof(r.Context(), id)
	if err != nil {
		writeErr(w, err)
		return
	}
	w.Header().Set("Content-Type", mime)
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(raw)
}

func paymentJSON(p *payments.Payment) any {
	if p == nil {
		return nil
	}
	m := map[string]any{
		"id": p.ID, "playerId": p.Username, "username": p.Username,
		"minutes": p.Minutes, "dollars": p.Dollars, "method": p.Method, "recipient": p.Recipient,
		"status": p.Status, "createdAt": p.CreatedAt.UnixMilli(), "hasProof": p.HasProof,
	}
	if p.Reason != "" {
		m["reason"] = p.Reason
	}
	if p.ExtensionTurnID.Valid {
		m["extensionTurnId"] = p.ExtensionTurnID.UUID
		m["extended"] = p.Status == "used" && !p.TurnID.Valid
	}
	if p.ReviewedBy != "" {
		m["reviewedBy"] = p.ReviewedBy
	}
	if p.ReviewedAt != nil {
		m["reviewedAt"] = p.ReviewedAt.UnixMilli()
	}
	return m
}

func (a *App) healthz(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (a *App) readyz(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
	defer cancel()
	if err := a.Pool.Ping(ctx); err != nil {
		writeJSON(w, http.StatusServiceUnavailable, errBody("NOT_READY", "database"))
		return
	}
	if err := a.Driver.Ready(ctx); err != nil {
		writeJSON(w, http.StatusServiceUnavailable, errBody("NOT_READY", "remote play"))
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ready"})
}

func (a *App) login(w http.ResponseWriter, r *http.Request) {
	if !a.limit.allow("login:"+clientIP(r), 10, time.Minute) {
		writeAPI(w, http.StatusTooManyRequests, turnengine.CodeRateLimited)
		return
	}
	var body struct {
		Username string `json:"username"`
		Password string `json:"password"`
	}
	if err := decode(w, r, &body, 1<<14); err != nil {
		writeAPI(w, http.StatusBadRequest, "INVALID")
		return
	}
	sess, err := a.Auth.Login(r.Context(), body.Username, body.Password, a.Clock.Now())
	if err != nil {
		writeAPI(w, http.StatusUnauthorized, "INVALID_CREDENTIALS")
		return
	}
	a.setRefresh(w, sess.Refresh)
	writeJSON(w, http.StatusOK, map[string]any{
		"accessToken": sess.AccessToken,
		"expiresIn":   sess.ExpiresIn,
		"user":        publicUser(sess.User),
	})
}

func (a *App) refresh(w http.ResponseWriter, r *http.Request) {
	if r.Header.Get("Origin") != a.Cfg.Origin {
		writeAPI(w, http.StatusForbidden, "ORIGIN")
		return
	}
	c, err := r.Cookie("refresh_token")
	if err != nil || c.Value == "" {
		writeAPI(w, http.StatusUnauthorized, "INVALID_CREDENTIALS")
		return
	}
	sess, err := a.Auth.Rotate(r.Context(), c.Value, a.Clock.Now())
	if err != nil {
		a.clearRefresh(w)
		writeAPI(w, http.StatusUnauthorized, "INVALID_CREDENTIALS")
		return
	}
	a.setRefresh(w, sess.Refresh)
	writeJSON(w, http.StatusOK, map[string]any{
		"accessToken": sess.AccessToken,
		"expiresIn":   sess.ExpiresIn,
		"user":        publicUser(sess.User),
	})
}

func (a *App) logout(w http.ResponseWriter, r *http.Request) {
	if r.Header.Get("Origin") != a.Cfg.Origin {
		writeAPI(w, http.StatusForbidden, "ORIGIN")
		return
	}
	if c, err := r.Cookie("refresh_token"); err == nil {
		_ = a.Auth.Logout(r.Context(), c.Value, a.Clock.Now())
	}
	a.clearRefresh(w)
	w.WriteHeader(http.StatusNoContent)
}

func (a *App) register(w http.ResponseWriter, r *http.Request) {
	if !a.Cfg.RegistrationEnabled {
		writeAPI(w, http.StatusNotFound, "REGISTRATION_DISABLED")
		return
	}
	var body struct {
		Username string `json:"username"`
		Password string `json:"password"`
	}
	if err := decode(w, r, &body, 1<<14); err != nil {
		writeAPI(w, http.StatusBadRequest, "INVALID")
		return
	}
	u, err := a.Auth.Register(r.Context(), body.Username, body.Password, a.Clock.Now())
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, publicUser(u))
}

func (a *App) redeem(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Code     string `json:"code"`
		Username string `json:"username"`
		Password string `json:"password"`
	}
	if err := decode(w, r, &body, 1<<14); err != nil {
		writeAPI(w, http.StatusBadRequest, "INVALID")
		return
	}
	u, err := a.Auth.RedeemInvitation(r.Context(), body.Code, body.Username, body.Password, a.Clock.Now())
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, publicUser(u))
}

func (a *App) me(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, publicUser(currentUser(r)))
}

func (a *App) wsTicket(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	if !a.limit.allow("ticket:"+u.ID.String(), 30, time.Minute) {
		writeAPI(w, http.StatusTooManyRequests, turnengine.CodeRateLimited)
		return
	}
	raw, err := a.Auth.IssueTicket(r.Context(), u.ID, "events", nil, a.Clock.Now(), config.WSTicketTTL)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ticket": raw, "expiresIn": int(config.WSTicketTTL.Seconds())})
}

func (a *App) listDevices(w http.ResponseWriter, r *http.Request) {
	list, err := a.Devices.List(r.Context())
	if err != nil {
		writeErr(w, err)
		return
	}
	if list == nil {
		list = []devices.Device{}
	}
	out := make([]map[string]any, 0, len(list))
	for _, d := range list {
		out = append(out, deviceJSON(d))
	}
	writeJSON(w, http.StatusOK, out)
}

func (a *App) discover(w http.ResponseWriter, r *http.Request) {
	hosts, err := a.Devices.Discover(r.Context())
	if err != nil {
		writeErr(w, err)
		return
	}
	if hosts == nil {
		hosts = []remoteplay.Host{}
	}
	writeJSON(w, http.StatusOK, hosts)
}

func (a *App) registerDevice(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	if u.Role != auth.RoleAdmin {
		writeAPI(w, http.StatusForbidden, turnengine.CodeRoleForbidden)
		return
	}
	var body struct {
		Host         string `json:"host"`
		Pin          string `json:"pin"`
		PSNAccountID string `json:"psnAccountId"`
		ConsolePin   uint32 `json:"consolePin"`
	}
	if err := decode(w, r, &body, 1<<14); err != nil {
		writeAPI(w, http.StatusBadRequest, "INVALID")
		return
	}
	account, err := normalizeAccountID(body.PSNAccountID)
	if err != nil {
		writeAPI(w, http.StatusBadRequest, "INVALID")
		return
	}
	d, err := a.Devices.Register(r.Context(), strings.TrimSpace(body.Host), strings.TrimSpace(body.Pin), account, body.ConsolePin)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, deviceJSON(d))
}

func (a *App) wakeDevice(w http.ResponseWriter, r *http.Request) {
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeAPI(w, http.StatusBadRequest, "INVALID")
		return
	}
	if err := a.Devices.Wake(r.Context(), id); err != nil {
		writeErr(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (a *App) deleteDevice(w http.ResponseWriter, r *http.Request) {
	if currentUser(r).Role != auth.RoleAdmin {
		writeAPI(w, http.StatusForbidden, turnengine.CodeRoleForbidden)
		return
	}
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeAPI(w, http.StatusBadRequest, "INVALID")
		return
	}
	if err := a.Devices.Delete(r.Context(), id); err != nil {
		writeErr(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (a *App) queue(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	snap, err := a.Turns.Queue(r.Context(), u.ID)
	if err != nil {
		writeErr(w, err)
		return
	}
	body := a.queueJSON(snap)
	if u.Role == auth.RolePlayer {
		minutes, err := payments.ApprovedMinutes(r.Context(), a.Pool, u.ID)
		if err != nil {
			writeErr(w, err)
			return
		}
		body["approvedMinutes"] = minutes
	}
	writeJSON(w, http.StatusOK, body)
}

func (a *App) enqueue(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	if !a.limit.allow("queue:"+u.ID.String(), 20, time.Minute) {
		writeAPI(w, http.StatusTooManyRequests, turnengine.CodeRateLimited)
		return
	}
	var body struct {
		DeviceID    uuid.UUID `json:"deviceId"`
		DurationMin int       `json:"durationMin"`
		Queue       string    `json:"queue"`
	}
	if err := decode(w, r, &body, 1<<12); err != nil {
		writeAPI(w, http.StatusBadRequest, "INVALID")
		return
	}
	t, err := a.Turns.Enqueue(r.Context(), u.ID, u.Username, u.Role, body.DeviceID, body.DurationMin, body.Queue)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, turnJSON(t))
}

func (a *App) leaveQueue(w http.ResponseWriter, r *http.Request) {
	snap, err := a.Turns.Queue(r.Context(), currentUser(r).ID)
	if err != nil {
		writeErr(w, err)
		return
	}
	if snap.Mine == nil {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	if err := a.Turns.CancelMine(r.Context(), currentUser(r).ID, snap.Mine.DeviceID); err != nil {
		writeErr(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (a *App) claim(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	if !a.limit.allow("claim:"+u.ID.String(), 20, time.Minute) {
		writeAPI(w, http.StatusTooManyRequests, turnengine.CodeRateLimited)
		return
	}
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeAPI(w, http.StatusBadRequest, "INVALID")
		return
	}
	sessionID, err := a.Turns.Claim(r.Context(), u.ID, id)
	if err != nil {
		writeErr(w, err)
		return
	}
	if _, ok := a.Media.Get(sessionID); !ok {
		if err := a.openSession(r.Context(), sessionID, id, u.ID); err != nil {
			_ = a.Turns.FailConnect(r.Context(), id)
			writeErr(w, err)
			return
		}
	}
	ticket, err := a.Auth.IssueTicket(r.Context(), u.ID, "signal", &sessionID, a.Clock.Now(), config.WSTicketTTL)
	if err != nil {
		writeErr(w, err)
		return
	}
	ice := a.Cfg.ICEServers
	if ice == nil {
		ice = []webrtc.ICEServer{}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"sessionId":  sessionID,
		"wsTicket":   ticket,
		"iceServers": ice,
	})
}

func (a *App) openSession(ctx context.Context, sessionID, turnID, userID uuid.UUID) error {
	var deviceID uuid.UUID
	if err := a.Pool.QueryRow(ctx, `SELECT device_id FROM turns WHERE id = $1`, turnID).Scan(&deviceID); err != nil {
		return err
	}
	host, creds, err := a.Devices.Secrets(ctx, deviceID)
	if err != nil {
		return err
	}
	defer func() {
		for i := range creds.RegistKey {
			creds.RegistKey[i] = 0
		}
	}()
	dev, err := a.Devices.Get(ctx, deviceID)
	if err != nil {
		return err
	}
	if dev.Status != "on" {
		if err := a.Devices.Wake(ctx, deviceID); err != nil {
			return err
		}
	}
	a.settingsMu.RLock()
	quality := a.quality
	a.settingsMu.RUnlock()
	// A turn can end while the device wakes. Keep its row live until Open has
	// registered the stream so a concurrent end always finds it to close.
	tx, err := a.Pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var liveID uuid.UUID
	err = tx.QueryRow(ctx, `SELECT id FROM turns WHERE id=$1 AND session_id=$2
		AND status IN ('connecting','active') FOR SHARE`, turnID, sessionID).Scan(&liveID)
	if errors.Is(err, pgx.ErrNoRows) {
		return turnengine.NewError(turnengine.CodeNotYourTurn)
	}
	if err != nil {
		return err
	}
	_, err = a.Media.Open(ctx, sessionID, turnID, userID, host, creds, media.ProfileFor(quality))
	return err
}

func (a *App) extensionCheckout(w http.ResponseWriter, r *http.Request) {
	if currentUser(r).Role != auth.RolePlayer {
		writeAPI(w, http.StatusForbidden, turnengine.CodeRoleForbidden)
		return
	}
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeAPI(w, http.StatusBadRequest, "INVALID")
		return
	}
	a.writeExtensionCheckout(w, r, id)
}

func (a *App) writeExtensionCheckout(w http.ResponseWriter, r *http.Request, turnID uuid.UUID) {
	ctx := r.Context()
	userID := currentUser(r).ID
	available, err := a.Turns.ExtensionAvailable(ctx, userID, turnID)
	if err != nil {
		writeErr(w, err)
		return
	}
	accounts, err := a.Payments.Load(ctx)
	if err != nil {
		writeErr(w, err)
		return
	}
	catalog, err := payments.LoadCatalog(ctx, a.Pool)
	if err != nil {
		writeErr(w, err)
		return
	}
	mine, err := a.Payments.MineExtension(ctx, userID, turnID)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"methods": accounts.Public(), "plans": catalog.ExtensionPlans(),
		"payment": paymentJSON(mine), "available": available,
	})
}

func (a *App) extend(w http.ResponseWriter, r *http.Request) {
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeAPI(w, http.StatusBadRequest, "INVALID")
		return
	}
	u := currentUser(r)
	if u.Role != auth.RolePlayer {
		writeAPI(w, http.StatusForbidden, turnengine.CodeRoleForbidden)
		return
	}
	var body payments.Submission
	if err := decode(w, r, &body, 4<<20); err != nil {
		writeAPI(w, http.StatusBadRequest, "PROOF_INVALID")
		return
	}
	if body.Dollars == nil {
		writeAPI(w, http.StatusConflict, "PAYMENT_PLAN_CHANGED")
		return
	}
	if err := a.Turns.BuyExtension(r.Context(), u.ID, id, body); err != nil {
		writeErr(w, err)
		return
	}
	a.writeExtensionCheckout(w, r, id)
}

func (a *App) stats(w http.ResponseWriter, r *http.Request) {
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeAPI(w, http.StatusBadRequest, "INVALID")
		return
	}
	s, ok := a.Media.Get(id)
	if !ok || s.UserID != currentUser(r).ID && currentUser(r).Role != auth.RoleAdmin {
		writeAPI(w, http.StatusNotFound, turnengine.CodeNotFound)
		return
	}
	writeJSON(w, http.StatusOK, s.Stats())
}

func (a *App) listUsers(w http.ResponseWriter, r *http.Request) {
	users, err := a.Auth.ListUsers(r.Context())
	if err != nil {
		writeErr(w, err)
		return
	}
	out := make([]map[string]any, 0, len(users))
	for _, u := range users {
		out = append(out, publicUser(u))
	}
	writeJSON(w, http.StatusOK, out)
}

func (a *App) createUser(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Username string `json:"username"`
		Password string `json:"password"`
		Role     string `json:"role"`
	}
	if err := decode(w, r, &body, 1<<14); err != nil {
		writeAPI(w, http.StatusBadRequest, "INVALID")
		return
	}
	if body.Role == "" {
		body.Role = auth.RolePlayer
	}
	var n int
	if err := a.Pool.QueryRow(r.Context(), `SELECT count(*) FROM users`).Scan(&n); err != nil {
		writeErr(w, err)
		return
	}
	var actor *uuid.UUID
	if n > 0 {
		u, err := a.userFromBearer(r)
		if err != nil || u.Role != auth.RoleAdmin || !u.Active {
			writeAPI(w, http.StatusForbidden, turnengine.CodeRoleForbidden)
			return
		}
		actor = &u.ID
	}
	u, err := a.Auth.CreateUser(r.Context(), actor, body.Username, body.Password, body.Role, a.Clock.Now())
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, publicUser(u))
}

func (a *App) patchUser(w http.ResponseWriter, r *http.Request) {
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeAPI(w, http.StatusBadRequest, "INVALID")
		return
	}
	var body struct {
		Role     *string `json:"role"`
		Active   *bool   `json:"active"`
		Password *string `json:"password"`
	}
	if err := decode(w, r, &body, 1<<14); err != nil {
		writeAPI(w, http.StatusBadRequest, "INVALID")
		return
	}
	u, err := a.Auth.UpdateUser(r.Context(), currentUser(r).ID, id, body.Role, body.Active, body.Password, a.Clock.Now())
	if err != nil {
		writeErr(w, err)
		return
	}
	if (body.Active != nil && !*body.Active) || (body.Role != nil && *body.Role == auth.RoleViewer) {
		_ = a.Turns.DeactivateUser(r.Context(), id)
	}
	writeJSON(w, http.StatusOK, publicUser(u))
}

func (a *App) invite(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Role     string `json:"role"`
		TTLHours int    `json:"ttlHours"`
	}
	if err := decode(w, r, &body, 1<<12); err != nil {
		writeAPI(w, http.StatusBadRequest, "INVALID")
		return
	}
	if body.TTLHours <= 0 {
		body.TTLHours = 24 * 7
	}
	code, err := a.Auth.CreateInvitation(r.Context(), currentUser(r).ID, body.Role, a.Clock.Now().Add(time.Duration(body.TTLHours)*time.Hour))
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"code": code, "expiresAt": events.Stamp(a.Clock.Now().Add(time.Duration(body.TTLHours) * time.Hour))})
}

func (a *App) skip(w http.ResponseWriter, r *http.Request) {
	a.turnAction(w, r, func(id uuid.UUID) error { return a.Turns.Skip(r.Context(), id) })
}

func (a *App) kick(w http.ResponseWriter, r *http.Request) {
	a.turnAction(w, r, func(id uuid.UUID) error { return a.Turns.Kick(r.Context(), id) })
}

func (a *App) adminExtend(w http.ResponseWriter, r *http.Request) {
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeAPI(w, http.StatusBadRequest, "INVALID")
		return
	}
	var body struct {
		Minutes int `json:"minutes"`
	}
	if err := decode(w, r, &body, 1<<12); err != nil {
		writeAPI(w, http.StatusBadRequest, "INVALID")
		return
	}
	if err := a.Turns.ExtendAdmin(r.Context(), id, body.Minutes); err != nil {
		writeErr(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (a *App) reorder(w http.ResponseWriter, r *http.Request) {
	var body struct {
		OrderedIDs []uuid.UUID `json:"orderedIds"`
	}
	if err := decode(w, r, &body, 1<<16); err != nil {
		writeAPI(w, http.StatusBadRequest, "INVALID")
		return
	}
	id, err := a.onlyDevice(r)
	if err != nil {
		writeErr(w, err)
		return
	}
	if err := a.Turns.Reorder(r.Context(), id, body.OrderedIDs); err != nil {
		writeErr(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (a *App) lockQueue(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Locked bool `json:"locked"`
	}
	if err := decode(w, r, &body, 1<<12); err != nil {
		writeAPI(w, http.StatusBadRequest, "INVALID")
		return
	}
	id, err := a.onlyDevice(r)
	if err != nil {
		writeErr(w, err)
		return
	}
	if err := a.Turns.SetLocked(r.Context(), id, body.Locked); err != nil {
		writeErr(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (a *App) clearQueue(w http.ResponseWriter, r *http.Request) {
	id, err := a.onlyDevice(r)
	if err != nil {
		writeErr(w, err)
		return
	}
	if err := a.Turns.Clear(r.Context(), id); err != nil {
		writeErr(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (a *App) getSettings(w http.ResponseWriter, r *http.Request) {
	a.settingsMu.RLock()
	defer a.settingsMu.RUnlock()
	catalog, err := payments.LoadCatalog(r.Context(), a.Pool)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, settingsJSON(a.Turns.Params(), a.quality, catalog))
}

func (a *App) patchSettings(w http.ResponseWriter, r *http.Request) {
	var body struct {
		MaxTurnsPerDay *int              `json:"maxTurnsPerDay"`
		CooldownMin    *int              `json:"cooldownMin"`
		MaxExtensions  *int              `json:"maxExtensions"`
		IdleSleepMin   *int              `json:"idleSleepMin"`
		MaxQuality     *string           `json:"maxQuality"`
		Plans          *payments.Catalog `json:"plans"`
	}
	if err := decode(w, r, &body, 1<<12); err != nil {
		writeAPI(w, http.StatusBadRequest, "INVALID")
		return
	}
	a.settingsMu.Lock()
	defer a.settingsMu.Unlock()
	p, quality := a.Turns.Params(), a.quality
	if body.MaxTurnsPerDay != nil {
		p.MaxTurnsPerDay = *body.MaxTurnsPerDay
	}
	if body.CooldownMin != nil {
		p.Cooldown = time.Duration(*body.CooldownMin) * time.Minute
	}
	if body.MaxExtensions != nil {
		p.MaxExtensions = *body.MaxExtensions
	}
	if body.IdleSleepMin != nil {
		p.IdleSleep = time.Duration(*body.IdleSleepMin) * time.Minute
	}
	if body.MaxQuality != nil {
		switch *body.MaxQuality {
		case "360p", "540p", "720p", "1080p":
			quality = *body.MaxQuality
		default:
			writeAPI(w, http.StatusBadRequest, "INVALID")
			return
		}
	}
	var catalog payments.Catalog
	var err error
	if body.Plans != nil {
		catalog = *body.Plans
		err = a.Payments.SaveCatalog(r.Context(), catalog)
	} else {
		catalog, err = payments.LoadCatalog(r.Context(), a.Pool)
	}
	if err != nil {
		writeErr(w, err)
		return
	}
	a.quality = quality
	a.Turns.SetParams(p)
	writeJSON(w, http.StatusOK, settingsJSON(p, quality, catalog))
}

func (a *App) events(w http.ResponseWriter, r *http.Request) {
	ticket := r.URL.Query().Get("ticket")
	userID, _, err := a.Auth.ConsumeTicket(r.Context(), ticket, "events", a.Clock.Now())
	if err != nil {
		writeAPI(w, http.StatusUnauthorized, "INVALID_CREDENTIALS")
		return
	}
	conn, err := websocket.Accept(w, r, &websocket.AcceptOptions{OriginPatterns: []string{originHost(a.Cfg.Origin)}})
	if err != nil {
		return
	}
	defer conn.Close(websocket.StatusNormalClosure, "")
	ch := make(chan []byte, 16)
	a.Events.Subscribe(userID, ch)
	defer a.Events.Unsubscribe(userID, ch)
	if snap, err := a.Turns.Queue(r.Context(), userID); err == nil {
		b, _ := json.Marshal(events.QueueUpdate{
			Type: "queue.update", Position: snap.Position, Ahead: snap.Ahead,
			EstimatedWaitSec: snap.Wait, ActiveRemainingSec: snap.Remaining,
		})
		ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
		_ = conn.Write(ctx, websocket.MessageText, b)
		cancel()
	}
	for {
		select {
		case <-r.Context().Done():
			return
		case msg := <-ch:
			ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
			err := conn.Write(ctx, websocket.MessageText, msg)
			cancel()
			if err != nil {
				return
			}
		}
	}
}

func (a *App) signal(w http.ResponseWriter, r *http.Request) {
	if !a.limit.allow("signal:"+clientIP(r), 30, time.Minute) {
		writeAPI(w, http.StatusTooManyRequests, turnengine.CodeRateLimited)
		return
	}
	sessionID, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeAPI(w, http.StatusBadRequest, "INVALID")
		return
	}
	userID, bound, err := a.Auth.ConsumeTicket(r.Context(), r.URL.Query().Get("ticket"), "signal", a.Clock.Now())
	if err != nil || bound == nil || *bound != sessionID {
		writeAPI(w, http.StatusUnauthorized, "INVALID_CREDENTIALS")
		return
	}
	sess, ok := a.Media.Get(sessionID)
	if !ok || sess.UserID != userID {
		writeAPI(w, http.StatusForbidden, turnengine.CodeNotYourTurn)
		return
	}
	conn, err := websocket.Accept(w, r, &websocket.AcceptOptions{OriginPatterns: []string{originHost(a.Cfg.Origin)}})
	if err != nil {
		return
	}
	defer conn.Close(websocket.StatusNormalClosure, "")
	_ = sess.HandleSignal(r.Context(), conn, true)
}

func (a *App) watch(w http.ResponseWriter, r *http.Request) {
	if !a.limit.allow("watch:"+clientIP(r), 60, time.Minute) {
		writeAPI(w, http.StatusTooManyRequests, turnengine.CodeRateLimited)
		return
	}
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeAPI(w, http.StatusBadRequest, "INVALID")
		return
	}
	sess, ok := a.Media.LiveTurn(id)
	if !ok {
		writeAPI(w, http.StatusNotFound, turnengine.CodeNotFound)
		return
	}
	conn, err := websocket.Accept(w, r, &websocket.AcceptOptions{OriginPatterns: []string{originHost(a.Cfg.Origin)}})
	if err != nil {
		return
	}
	defer conn.Close(websocket.StatusNormalClosure, "")
	_ = sess.HandleSignal(r.Context(), conn, false)
}

func (a *App) turnAction(w http.ResponseWriter, r *http.Request, fn func(uuid.UUID) error) {
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeAPI(w, http.StatusBadRequest, "INVALID")
		return
	}
	if err := fn(id); err != nil {
		writeErr(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (a *App) onlyDevice(r *http.Request) (uuid.UUID, error) {
	var id uuid.UUID
	err := a.Pool.QueryRow(r.Context(), `SELECT id FROM devices ORDER BY created_at LIMIT 1`).Scan(&id)
	if err != nil {
		return uuid.Nil, turnengine.NewError(turnengine.CodeNotFound)
	}
	return id, nil
}

func (a *App) requireAuth(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := r.Header.Get("Authorization")
		token := strings.TrimPrefix(h, "Bearer ")
		if token == "" || token == h {
			writeAPI(w, http.StatusUnauthorized, "INVALID_CREDENTIALS")
			return
		}
		u, err := a.userFromBearer(r)
		if err != nil || !u.Active {
			writeAPI(w, http.StatusUnauthorized, "INVALID_CREDENTIALS")
			return
		}
		next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), userKey, u)))
	})
}

func (a *App) requireAdmin(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if currentUser(r).Role != auth.RoleAdmin {
			writeAPI(w, http.StatusForbidden, turnengine.CodeRoleForbidden)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func (a *App) userFromBearer(r *http.Request) (auth.User, error) {
	h := r.Header.Get("Authorization")
	token := strings.TrimPrefix(h, "Bearer ")
	if token == "" || token == h {
		return auth.User{}, auth.ErrInvalidCredentials
	}
	id, err := a.Auth.ParseAccess(token, a.Clock.Now())
	if err != nil {
		return auth.User{}, err
	}
	return a.Auth.UserByID(r.Context(), id)
}

func currentUser(r *http.Request) auth.User {
	u, _ := r.Context().Value(userKey).(auth.User)
	return u
}

func (a *App) setRefresh(w http.ResponseWriter, raw string) {
	http.SetCookie(w, &http.Cookie{
		Name: "refresh_token", Value: raw, Path: "/api/v1/auth",
		HttpOnly: true, Secure: a.Cfg.CookieSecure, SameSite: http.SameSiteStrictMode,
		Expires: a.Clock.Now().Add(config.RefreshTTL),
	})
}

func (a *App) clearRefresh(w http.ResponseWriter) {
	http.SetCookie(w, &http.Cookie{
		Name: "refresh_token", Value: "", Path: "/api/v1/auth",
		HttpOnly: true, Secure: a.Cfg.CookieSecure, SameSite: http.SameSiteStrictMode,
		MaxAge: -1,
	})
}

func (a *App) securityHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("X-Frame-Options", "DENY")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("Content-Security-Policy", "default-src 'none'")
		w.Header().Set("Cache-Control", "no-store")
		next.ServeHTTP(w, r)
	})
}

func (a *App) accessLog(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ww := middleware.NewWrapResponseWriter(w, r.ProtoMajor)
		start := time.Now()
		next.ServeHTTP(ww, r)
		// Path only: the query string carries websocket tickets.
		a.Log.Info("http", "method", r.Method, "path", r.URL.Path, "status", ww.Status(), "ms", time.Since(start).Milliseconds())
	})
}

func publicUser(u auth.User) map[string]any {
	return map[string]any{"id": u.ID, "username": u.Username, "role": u.Role, "active": u.Active}
}

// normalizeAccountID accepts the 8-byte PSN id as standard base64, 16 hex
// characters, or the unsigned decimal Chiaki shows for that same id.
func normalizeAccountID(raw string) (string, error) {
	raw = strings.TrimSpace(raw)
	if b, err := base64.StdEncoding.DecodeString(raw); err == nil && len(b) == 8 {
		return base64.StdEncoding.EncodeToString(b), nil
	}
	if b, err := base64.RawStdEncoding.DecodeString(raw); err == nil && len(b) == 8 {
		return base64.StdEncoding.EncodeToString(b), nil
	}
	if len(raw) == 16 {
		if b, err := hex.DecodeString(raw); err == nil {
			return base64.StdEncoding.EncodeToString(b), nil
		}
	}
	if n, err := strconv.ParseUint(raw, 10, 64); err == nil && raw != "" {
		var b [8]byte
		binary.LittleEndian.PutUint64(b[:], n)
		return base64.StdEncoding.EncodeToString(b[:]), nil
	}
	return "", errors.New("account id")
}

func deviceJSON(d devices.Device) map[string]any {
	return map[string]any{"id": d.ID, "name": d.Name, "host": d.Host, "status": d.Status}
}

func turnJSON(t turnengine.Turn) map[string]any {
	m := map[string]any{
		"id": t.ID, "userId": t.UserID, "username": t.Username, "role": t.Role, "deviceId": t.DeviceID,
		"durationMin": t.DurationMin, "status": t.Status, "position": t.QueuePosition, "priority": t.Priority,
		"queuedAt": events.Stamp(t.QueuedAt), "extensions": t.Extensions,
	}
	if t.ClaimDeadline != nil {
		m["claimDeadline"] = events.Stamp(*t.ClaimDeadline)
	}
	if t.EndsAt != nil {
		m["endsAt"] = events.Stamp(*t.EndsAt)
	}
	return m
}

func (a *App) queueJSON(s turns.Snapshot) map[string]any {
	q := make([]any, 0, len(s.Queue))
	for _, t := range s.Queue {
		q = append(q, turnJSON(t))
	}
	var current any
	if s.Current != nil {
		turn := turnJSON(*s.Current)
		if session, ok := a.Media.LiveTurn(s.Current.ID); ok {
			if mode := session.InputMode(); mode != "" {
				turn["inputMode"] = mode
			}
		}
		current = turn
	}
	var mine any
	if s.Mine != nil {
		mine = turnJSON(*s.Mine)
	}
	return map[string]any{
		"serverTime": events.Stamp(s.ServerTime), "locked": s.Locked,
		"durationsMin": s.DurationsMin, "plans": s.Catalog.Plans(), "current": current, "queue": q, "mine": mine,
		"priorityEstimate": s.PriorityEstimate,
	}
}

func settingsJSON(p turnengine.Params, quality string, catalog payments.Catalog) map[string]any {
	return map[string]any{
		"maxTurnsPerDay": p.MaxTurnsPerDay,
		"cooldownMin":    int(p.Cooldown / time.Minute),
		"maxExtensions":  p.MaxExtensions,
		"idleSleepMin":   int(p.IdleSleep / time.Minute),
		"maxQuality":     quality,
		"durationsMin":   catalog.Durations(p.Durations),
		"plans":          catalog.Plans(),
	}
}

func decode(w http.ResponseWriter, r *http.Request, dst any, limit int64) error {
	r.Body = http.MaxBytesReader(w, r.Body, limit)
	dec := json.NewDecoder(r.Body)
	dec.DisallowUnknownFields()
	if err := dec.Decode(dst); err != nil {
		return err
	}
	var extra any
	if err := dec.Decode(&extra); err != io.EOF {
		return errors.New("trailing json")
	}
	return nil
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func writeAPI(w http.ResponseWriter, status int, code string) {
	writeJSON(w, status, errBody(code, code))
}

func errBody(code, message string) map[string]string {
	return map[string]string{"code": code, "message": message}
}

func writeErr(w http.ResponseWriter, err error) {
	var te *turnengine.Error
	if errors.As(err, &te) {
		writeAPI(w, statusFor(te.Code), te.Code)
		return
	}
	switch {
	case errors.Is(err, auth.ErrInvalidCredentials):
		writeAPI(w, http.StatusUnauthorized, "INVALID_CREDENTIALS")
	case errors.Is(err, auth.ErrLastAdmin):
		writeAPI(w, http.StatusConflict, "LAST_ADMIN")
	case errors.Is(err, auth.ErrForbidden):
		writeAPI(w, http.StatusForbidden, turnengine.CodeRoleForbidden)
	case errors.Is(err, auth.ErrUsernameTaken):
		writeAPI(w, http.StatusConflict, "USERNAME_TAKEN")
	case errors.Is(err, auth.ErrInvitation):
		writeAPI(w, http.StatusBadRequest, "INVITATION_INVALID")
	case errors.Is(err, auth.ErrRegistrationOff):
		writeAPI(w, http.StatusNotFound, "REGISTRATION_DISABLED")
	default:
		writeAPI(w, http.StatusBadRequest, "INVALID")
	}
}

func statusFor(code string) int {
	switch code {
	case turnengine.CodeNotFound:
		return http.StatusNotFound
	case turnengine.CodeRoleForbidden:
		return http.StatusForbidden
	case turnengine.CodeRateLimited:
		return http.StatusTooManyRequests
	case turnengine.CodeDeviceOffline:
		return http.StatusServiceUnavailable
	case turnengine.CodeQueueLocked, turnengine.CodeAlreadyQueued, turnengine.CodeDailyLimit,
		turnengine.CodeCooldown, turnengine.CodeNotYourTurn, turnengine.CodeClaimExpired,
		turnengine.CodeNoExtensionAvailable, turnengine.CodeDeviceBusy,
		"PAYMENT_REQUIRED", "PAYMENT_PENDING", "PAYMENT_OPEN", "PAYMENT_NOT_PENDING", "PROOF_REUSED", "YAPPY_CHANGED", "PAYMENT_CHANGED", "PAYMENT_PLAN_CHANGED":
		return http.StatusConflict
	default:
		return http.StatusBadRequest
	}
}

func clientIP(r *http.Request) string {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return host
}

func originHost(origin string) string {
	origin = strings.TrimPrefix(origin, "https://")
	origin = strings.TrimPrefix(origin, "http://")
	if i := strings.IndexByte(origin, '/'); i >= 0 {
		origin = origin[:i]
	}
	return origin
}

type limiter struct {
	mu    sync.Mutex
	hits  map[string][]time.Time
	clock clock.Clock
}

func newLimiter(clk clock.Clock) *limiter {
	return &limiter{hits: map[string][]time.Time{}, clock: clk}
}

func (l *limiter) allow(key string, n int, window time.Duration) bool {
	now := l.clock.Now()
	l.mu.Lock()
	defer l.mu.Unlock()
	cut := now.Add(-window)
	kept := l.hits[key][:0]
	for _, ts := range l.hits[key] {
		if ts.After(cut) {
			kept = append(kept, ts)
		}
	}
	if len(kept) >= n {
		l.hits[key] = kept
		return false
	}
	l.hits[key] = append(kept, now)
	return true
}

// Silence unused import if a build tag drops webrtc from this file.
var _ = webrtc.ICEServer{}
