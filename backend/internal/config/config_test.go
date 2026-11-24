package config

import (
	"strings"
	"testing"
)

func TestLoadRejectsWeakSecrets(t *testing.T) {
	t.Setenv("DATABASE_URL", "postgres://localhost/ps5")
	t.Setenv("ORIGIN", "http://localhost:5173")
	t.Setenv("JWT_SECRET", "change-me-change-me-change-me-change")
	t.Setenv("DEVICE_KEY", strings.Repeat("a", 32))
	if _, err := Load(); err == nil {
		t.Fatal("weak JWT_SECRET accepted")
	}
	t.Setenv("JWT_SECRET", strings.Repeat("k", 40))
	t.Setenv("DEVICE_KEY", strings.Repeat("a", 32))
	if _, err := Load(); err == nil {
		t.Fatal("constant DEVICE_KEY accepted")
	}
}

func TestLoadAcceptsBase64DeviceKey(t *testing.T) {
	t.Setenv("DATABASE_URL", "postgres://localhost/ps5")
	t.Setenv("ORIGIN", "http://localhost:5173")
	t.Setenv("JWT_SECRET", "a-long-random-jwt-signing-key-value")
	// 32 bytes, not constant.
	t.Setenv("DEVICE_KEY", "MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=")
	cfg, err := Load()
	if err != nil {
		t.Fatal(err)
	}
	if len(cfg.DeviceKey) != 32 {
		t.Fatalf("key len %d", len(cfg.DeviceKey))
	}
	if cfg.ClaimTimeout.Seconds() != 60 || cfg.ConnectTimeout.Seconds() != 45 || cfg.ReconnectGrace.Seconds() != 30 {
		t.Fatalf("timeouts %+v", cfg)
	}
	if cfg.RegistrationEnabled {
		t.Fatal("registration must default off")
	}
	if len(cfg.TurnDurationsMin) != 3 || cfg.TurnDurationsMin[0] != 10 {
		t.Fatalf("durations %v", cfg.TurnDurationsMin)
	}
}
