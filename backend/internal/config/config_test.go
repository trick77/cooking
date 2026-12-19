package config

import (
	"strings"
	"testing"
	"time"
)

// load runs Load over the given environment, extended by base when base is non-nil.
func load(t *testing.T, env map[string]string) (Config, error) {
	t.Helper()
	return Load(func(k string) string { return env[k] })
}

// oidcEnv is a complete mode-oidc environment; tests override or delete single keys from it.
func oidcEnv() map[string]string {
	return map[string]string{
		"BACKEND_AUTH_MODE":          "oidc",
		"BACKEND_SESSION_SECRET":     "s3cret",
		"BACKEND_OIDC_ISSUER":        "https://idp.example.com",
		"BACKEND_OIDC_CLIENT_ID":     "cooking",
		"BACKEND_OIDC_CLIENT_SECRET": "oidc-s3cret",
		"BACKEND_OIDC_REDIRECT_URL":  "https://cooking.example.com/api/v1/auth/callback",
	}
}

func TestLoad_addr(t *testing.T) {
	for _, tc := range []struct{ name, value, want string }{
		{"unset", "", ":8080"},
		// A blank value counts as unset: an unfilled .env line falls back to the default.
		{"blank", "  ", ":8080"},
		{"set", "127.0.0.1:9000", "127.0.0.1:9000"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			env := oidcEnv()
			env["BACKEND_ADDR"] = tc.value
			cfg, err := load(t, env)
			if err != nil {
				t.Fatalf("Load: %v", err)
			}
			if cfg.Addr != tc.want {
				t.Errorf("Addr = %q, want %q", cfg.Addr, tc.want)
			}
		})
	}
}

func TestLoad_defaults(t *testing.T) {
	env := oidcEnv()
	cfg, err := load(t, env)
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	if cfg.DBPath != "/data/cooking.db" {
		t.Errorf("DBPath = %q, want %q", cfg.DBPath, "/data/cooking.db")
	}
	if cfg.DataDir != "/data" {
		t.Errorf("DataDir = %q, want %q", cfg.DataDir, "/data")
	}
	if cfg.SessionTTL != 30*24*time.Hour {
		t.Errorf("SessionTTL = %v, want %v", cfg.SessionTTL, 30*24*time.Hour)
	}
	if cfg.OIDCGroup != "" {
		t.Errorf("OIDCGroup = %q, want empty", cfg.OIDCGroup)
	}
}

func TestLoad_set(t *testing.T) {
	env := oidcEnv()
	env["BACKEND_DB_PATH"] = "/var/lib/cooking/recipes.db"
	env["BACKEND_DATA_DIR"] = "/var/lib/cooking"
	env["BACKEND_SESSION_TTL"] = "36h"
	env["BACKEND_OIDC_GROUP"] = "kitchen"
	cfg, err := load(t, env)
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	if cfg.DBPath != "/var/lib/cooking/recipes.db" {
		t.Errorf("DBPath = %q, want %q", cfg.DBPath, "/var/lib/cooking/recipes.db")
	}
	if cfg.DataDir != "/var/lib/cooking" {
		t.Errorf("DataDir = %q, want %q", cfg.DataDir, "/var/lib/cooking")
	}
	if cfg.SessionTTL != 36*time.Hour {
		t.Errorf("SessionTTL = %v, want %v", cfg.SessionTTL, 36*time.Hour)
	}
	if cfg.OIDCGroup != "kitchen" {
		t.Errorf("OIDCGroup = %q, want %q", cfg.OIDCGroup, "kitchen")
	}
}

func TestLoad_authMode(t *testing.T) {
	for _, tc := range []struct {
		name    string
		env     map[string]string
		wantErr string // substring of the expected fault, "" for none
	}{
		{name: "oidc", env: oidcEnv()},
		{name: "dev", env: map[string]string{"BACKEND_AUTH_MODE": "dev", "BACKEND_ADDR": "127.0.0.1:8080"}},
		{name: "dev secret optional", env: map[string]string{"BACKEND_AUTH_MODE": "dev", "BACKEND_ADDR": "localhost:8080",
			"BACKEND_SESSION_SECRET": "s3cret"}},
		{name: "missing", env: map[string]string{}, wantErr: "BACKEND_AUTH_MODE is required"},
		{name: "blank", env: map[string]string{"BACKEND_AUTH_MODE": " "}, wantErr: "BACKEND_AUTH_MODE is required"},
		{name: "invalid", env: map[string]string{"BACKEND_AUTH_MODE": "ldap"}, wantErr: `"ldap"`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			cfg, err := load(t, tc.env)
			if tc.wantErr == "" {
				if err != nil {
					t.Fatalf("Load: %v", err)
				}
				if cfg.AuthMode != tc.env["BACKEND_AUTH_MODE"] {
					t.Errorf("AuthMode = %q, want %q", cfg.AuthMode, tc.env["BACKEND_AUTH_MODE"])
				}
				return
			}
			if err == nil {
				t.Fatalf("Load = %+v, want error containing %q", cfg, tc.wantErr)
			}
			if !strings.Contains(err.Error(), tc.wantErr) {
				t.Errorf("Load error = %q, want it to contain %q", err, tc.wantErr)
			}
		})
	}
}

func TestLoad_devNeedsLoopback(t *testing.T) {
	for _, tc := range []struct {
		name, addr string
		ok         bool
	}{
		{"empty host", ":8080", false},
		{"unspecified", "0.0.0.0:8080", false},
		{"public", "example.com:8080", false},
		{"empty", "", false},
		{"ipv4 loopback", "127.0.0.1:8080", true},
		{"ipv6 loopback", "[::1]:8080", true},
		{"localhost", "localhost:8080", true},
		{"localhost no port", "localhost", true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			env := map[string]string{"BACKEND_AUTH_MODE": "dev", "BACKEND_ADDR": tc.addr}
			cfg, err := load(t, env)
			if tc.ok {
				if err != nil {
					t.Fatalf("Load: %v", err)
				}
				if cfg.AuthMode != AuthDev {
					t.Errorf("AuthMode = %q, want %q", cfg.AuthMode, AuthDev)
				}
				return
			}
			if err == nil {
				t.Fatalf("Load = %+v, want loopback error", cfg)
			}
			if !strings.Contains(err.Error(), "loopback") {
				t.Errorf("Load error = %q, want it to mention loopback", err)
			}
		})
	}
}

func TestLoad_chatModel(t *testing.T) {
	env := oidcEnv()
	cfg, err := load(t, env)
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	if cfg.ChatModel != "" {
		t.Errorf("ChatModel = %q, want empty (the import is off)", cfg.ChatModel)
	}
	env["BACKEND_CHAT_MODEL"] = " x "
	cfg, err = load(t, env)
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	if cfg.ChatModel != "x" {
		t.Errorf("ChatModel = %q, want x", cfg.ChatModel)
	}
}

func TestLoad_oidcRequiresSettings(t *testing.T) {
	for _, key := range []string{
		"BACKEND_SESSION_SECRET",
		"BACKEND_OIDC_ISSUER",
		"BACKEND_OIDC_CLIENT_ID",
		"BACKEND_OIDC_CLIENT_SECRET",
		"BACKEND_OIDC_REDIRECT_URL",
	} {
		t.Run(key, func(t *testing.T) {
			env := oidcEnv()
			delete(env, key)
			cfg, err := load(t, env)
			if err == nil {
				t.Fatalf("Load = %+v, want error for missing %s", cfg, key)
			}
			if !strings.Contains(err.Error(), key+" is required") {
				t.Errorf("Load error = %q, want it to contain %q", err, key+" is required")
			}
		})
	}
}
