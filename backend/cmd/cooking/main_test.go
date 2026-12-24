package main

import (
	"bytes"
	"errors"
	"log/slog"
	"net"
	"path/filepath"
	"strings"
	"syscall"
	"testing"
)

func TestServe_takenPortLogsNoStarted(t *testing.T) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = ln.Close() }()
	dir := t.TempDir()
	t.Setenv("BACKEND_ADDR", ln.Addr().String())
	t.Setenv("BACKEND_DATA_DIR", dir)
	t.Setenv("BACKEND_DB_PATH", filepath.Join(dir, "cooking.db"))
	t.Setenv("BACKEND_AUTH_MODE", "dev")
	t.Setenv("BACKEND_CHAT_MODEL", "")
	var buf bytes.Buffer
	if err := serve(slog.New(slog.NewTextHandler(&buf, nil))); !errors.Is(err, syscall.EADDRINUSE) {
		t.Fatalf("serve = %v, want address already in use", err)
	}
	if strings.Contains(buf.String(), "msg=started") {
		t.Errorf("a taken port logged started:\n%s", buf.String())
	}
}
