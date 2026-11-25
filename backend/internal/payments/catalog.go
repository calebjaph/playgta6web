package payments

import (
	"context"
	"encoding/json"
	"errors"
	"math"
	"slices"
	"time"

	"github.com/calebjaph/playgta6web/backend/internal/turnengine"
	"github.com/jackc/pgx/v5"
)

type Plan struct {
	Minutes int     `json:"minutes"`
	Dollars float64 `json:"dollars"`
}

// Catalog is nil until an administrator saves the room's packages.
type Catalog []Plan

var defaultPlans = Catalog{
	{Minutes: 15, Dollars: 5},
	{Minutes: 25, Dollars: 8},
	{Minutes: 35, Dollars: 10},
}

type queryRower interface {
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

func LoadCatalog(ctx context.Context, q queryRower) (Catalog, error) {
	var raw []byte
	err := q.QueryRow(ctx, `SELECT value FROM settings WHERE key = 'payment_plans'`).Scan(&raw)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var plans Catalog
	err = json.Unmarshal(raw, &plans)
	return plans, err
}

func (c Catalog) Plans() []Plan {
	if c == nil {
		return defaultPlans
	}
	return c
}

func (c Catalog) ExtensionPlans() []Plan {
	plans := slices.Clone(c.Plans())
	for i := range plans {
		cents := int64(math.Round(plans[i].Dollars * 100))
		plans[i].Dollars = float64((cents*110+50)/100) / 100
	}
	return plans
}

func (c Catalog) Durations(fallback []int) []int {
	if c == nil {
		return fallback
	}
	durations := make([]int, len(c))
	for i, plan := range c {
		durations[i] = plan.Minutes
	}
	return durations
}

func (s *Service) SaveCatalog(ctx context.Context, plans Catalog) error {
	if len(plans) == 0 {
		return turnengine.NewError("PLANS_INVALID")
	}
	seen := make(map[int]bool, len(plans))
	for _, plan := range plans {
		if plan.Minutes <= 0 || plan.Minutes > int(math.MaxInt64/int64(time.Minute)) ||
			plan.Dollars <= 0 || plan.Dollars > math.MaxInt32 ||
			math.Round(plan.Dollars*100)/100 != plan.Dollars || seen[plan.Minutes] {
			return turnengine.NewError("PLANS_INVALID")
		}
		seen[plan.Minutes] = true
	}
	slices.SortFunc(plans, func(a, b Plan) int { return a.Minutes - b.Minutes })
	raw, err := json.Marshal(plans)
	if err != nil {
		return err
	}
	_, err = s.pool.Exec(ctx, `
		INSERT INTO settings (key, value) VALUES ('payment_plans', $1)
		ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`, raw)
	return err
}
