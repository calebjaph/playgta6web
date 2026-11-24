// Package config loads process configuration from the environment.
// Secrets that are missing or low-entropy abort startup.
package config

import (
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"strconv"
	"strings"
	"time"
	_ "time/tzdata"

	"github.com/pion/webrtc/v4"
)

const (
	AccessTTL   = 15 * time.Minute
	RefreshTTL  = 7 * 24 * time.Hour
	WSTicketTTL = 30 * time.Second

	// Argon2id parameters. OWASP recommendation as of 2024 (t=3, m=64 MiB, p=4).
	ArgonTime    uint32 = 3
	ArgonMemory  uint32 = 64 * 1024
	ArgonThreads uint8  = 4
)

// Config is the process configuration. Secret byte slices are not printed.
type Config struct {
	DatabaseURL         string
	JWTSecret           []byte
	DeviceKey           []byte
	Origin              string
	RegistrationEnabled bool
	CookieSecure        bool
	TrustProxy          bool
	WebRTCPublicIP      string
	WebRTCUDPMin        uint16
	WebRTCUDPMax        uint16
	ICEServers          []webrtc.ICEServer
	TurnDurationsMin    []int
	ClaimTimeout        time.Duration
	ConnectTimeout      time.Duration
	ReconnectGrace      time.Duration
	MaxExtensions       int
	MaxTurnsPerDay      int
	Cooldown            time.Duration
	IdleSleep           time.Duration
	Location            string
	APIAddr             string
	MetricsAddr         string
}

func (c Config) Loc() (*time.Location, error) {
	if c.Location == "" {
		return time.UTC, nil
	}
	return time.LoadLocation(c.Location)
}

// Load reads the environment. JWT_SECRET and DEVICE_KEY are required.
func Load() (Config, error) {
	var c Config
	c.DatabaseURL = os.Getenv("DATABASE_URL")
	if c.DatabaseURL == "" {
		return Config{}, errors.New("DATABASE_URL is required")
	}
	secret, err := secretValue("JWT_SECRET")
	if err != nil {
		return Config{}, err
	}
	if err := checkSecret("JWT_SECRET", secret); err != nil {
		return Config{}, err
	}
	c.JWTSecret = []byte(secret)
	deviceKey, err := secretValue("DEVICE_KEY")
	if err != nil {
		return Config{}, err
	}
	key, err := decodeDeviceKey(deviceKey)
	if err != nil {
		return Config{}, err
	}
	c.DeviceKey = key
	c.Origin = strings.TrimRight(os.Getenv("ORIGIN"), "/")
	if c.Origin == "" {
		return Config{}, errors.New("ORIGIN is required")
	}
	c.RegistrationEnabled = envBool("REGISTRATION_ENABLED", true)
	c.CookieSecure = envBool("COOKIE_SECURE", false)
	c.TrustProxy = envBool("TRUST_PROXY", false)
	c.WebRTCPublicIP = os.Getenv("WEBRTC_PUBLIC_IP")
	c.WebRTCUDPMin = uint16(envInt("WEBRTC_UDP_MIN", 40200))
	c.WebRTCUDPMax = uint16(envInt("WEBRTC_UDP_MAX", 40400))
	if c.WebRTCUDPMin == 0 || c.WebRTCUDPMax < c.WebRTCUDPMin {
		return Config{}, errors.New("WEBRTC_UDP_MIN/MAX invalid")
	}
	if raw := os.Getenv("ICE_SERVERS_JSON"); raw != "" {
		if err := json.Unmarshal([]byte(raw), &c.ICEServers); err != nil {
			return Config{}, fmt.Errorf("ICE_SERVERS_JSON: %w", err)
		}
	}
	durs, err := parseDurations(envStr("TURN_DURATIONS_MIN", "10,30,45"))
	if err != nil {
		return Config{}, err
	}
	c.TurnDurationsMin = durs
	c.ClaimTimeout = time.Duration(envInt("CLAIM_TIMEOUT_SEC", 60)) * time.Second
	c.ConnectTimeout = time.Duration(envInt("CONNECT_TIMEOUT_SEC", 45)) * time.Second
	c.ReconnectGrace = time.Duration(envInt("RECONNECT_GRACE_SEC", 30)) * time.Second
	c.MaxExtensions = envInt("MAX_EXTENSIONS", 1)
	c.MaxTurnsPerDay = envInt("MAX_TURNS_PER_DAY", 0)
	c.Cooldown = time.Duration(envInt("COOLDOWN_MIN", 0)) * time.Minute
	c.IdleSleep = time.Duration(envInt("IDLE_SLEEP_MIN", 0)) * time.Minute
	c.Location = envStr("TZ", "UTC")
	if _, err := c.Loc(); err != nil {
		return Config{}, fmt.Errorf("TZ: %w", err)
	}
	c.APIAddr = envStr("API_ADDR", ":8080")
	c.MetricsAddr = envStr("METRICS_ADDR", ":9090")
	return c, nil
}

func parseDurations(s string) ([]int, error) {
	parts := strings.Split(s, ",")
	out := make([]int, 0, len(parts))
	for _, p := range parts {
		p = strings.TrimSpace(p)
		if p == "" {
			continue
		}
		n, err := strconv.Atoi(p)
		if err != nil || n <= 0 {
			return nil, fmt.Errorf("TURN_DURATIONS_MIN: %q", p)
		}
		out = append(out, n)
	}
	if len(out) == 0 {
		return nil, errors.New("TURN_DURATIONS_MIN is empty")
	}
	return out, nil
}

func secretValue(name string) (string, error) {
	if v := os.Getenv(name); v != "" {
		return v, nil
	}
	path := os.Getenv(name + "_FILE")
	if path == "" {
		return "", nil
	}
	b, err := os.ReadFile(path)
	if err != nil {
		return "", fmt.Errorf("%s_FILE: %w", name, err)
	}
	return strings.TrimSpace(string(b)), nil
}

func decodeDeviceKey(s string) ([]byte, error) {
	if err := checkSecret("DEVICE_KEY", s); err != nil {
		return nil, err
	}
	if decoded, err := base64.StdEncoding.DecodeString(s); err == nil && len(decoded) == 32 {
		if weakBytes(decoded) {
			return nil, errors.New("DEVICE_KEY is weak")
		}
		return decoded, nil
	}
	if decoded, err := base64.RawStdEncoding.DecodeString(s); err == nil && len(decoded) == 32 {
		if weakBytes(decoded) {
			return nil, errors.New("DEVICE_KEY is weak")
		}
		return decoded, nil
	}
	if len(s) == 32 {
		b := []byte(s)
		if weakBytes(b) {
			return nil, errors.New("DEVICE_KEY is weak")
		}
		return b, nil
	}
	return nil, errors.New("DEVICE_KEY must be 32 bytes, base64-encoded or raw")
}

func checkSecret(name, s string) error {
	if len(s) < 32 {
		return fmt.Errorf("%s must be at least 32 characters", name)
	}
	low := strings.ToLower(s)
	for _, bad := range []string{"change-me", "changeme", "password", "secret", "jwt_secret", "device_key"} {
		if strings.Contains(low, bad) {
			return fmt.Errorf("%s is weak", name)
		}
	}
	return nil
}

func weakBytes(b []byte) bool {
	if len(b) == 0 {
		return true
	}
	allSame := true
	for i := 1; i < len(b); i++ {
		if b[i] != b[0] {
			allSame = false
			break
		}
	}
	return allSame
}

func envStr(k, def string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return def
}

func envInt(k string, def int) int {
	v := os.Getenv(k)
	if v == "" {
		return def
	}
	n, err := strconv.Atoi(v)
	if err != nil {
		return def
	}
	return n
}

func envBool(k string, def bool) bool {
	v := strings.ToLower(strings.TrimSpace(os.Getenv(k)))
	switch v {
	case "1", "true", "yes", "on":
		return true
	case "0", "false", "no", "off":
		return false
	default:
		return def
	}
}
