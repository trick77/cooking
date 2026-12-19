package config

import "testing"

func TestLoad_addr(t *testing.T) {
	for _, tc := range []struct{ name, value, want string }{
		{"unset", "", ":8080"},
		// A blank value counts as unset: an unfilled .env line falls back to the default.
		{"blank", "  ", ":8080"},
		{"set", "127.0.0.1:9000", "127.0.0.1:9000"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			env := map[string]string{"BACKEND_ADDR": tc.value}
			cfg, err := Load(func(k string) string { return env[k] })
			if err != nil {
				t.Fatalf("Load: %v", err)
			}
			if cfg.Addr != tc.want {
				t.Errorf("Addr = %q, want %q", cfg.Addr, tc.want)
			}
		})
	}
}
