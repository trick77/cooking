// Command cooking is the server: the JSON API and the embedded UI.
package main

import (
	"context"
	"fmt"
	"log/slog"
	"net"
	"os"
	"path/filepath"
	"time"

	"github.com/trick77/ship/kit/env"
	"github.com/trick77/ship/kit/httpx"
	"github.com/trick77/ship/kit/logging"
	"github.com/trick77/ship/kit/run"
	"github.com/trick77/ship/kit/version"
	"github.com/trick77/toolkit/llmwire"

	"github.com/trick77/cooking/internal/auth"
	"github.com/trick77/cooking/internal/config"
	"github.com/trick77/cooking/internal/httpapi"
	"github.com/trick77/cooking/internal/importer"
	"github.com/trick77/cooking/internal/llm"
	"github.com/trick77/cooking/internal/photos"
	"github.com/trick77/cooking/internal/recipes"
	"github.com/trick77/cooking/internal/shopping"
	"github.com/trick77/cooking/internal/store"
	"github.com/trick77/cooking/web"
)

// shutdownTimeout lets in-flight requests finish on SIGTERM.
const shutdownTimeout = 5 * time.Second

// modelTimeout bounds one model call.
const modelTimeout = 2 * time.Minute

func main() {
	if len(os.Args) > 1 && os.Args[1] == "healthcheck" {
		// Only the listen address matters here: a container's HEALTHCHECK works with the auth env unset.
		addr := env.New(os.Getenv).String("BACKEND_ADDR", ":8080")
		os.Exit(httpx.Healthcheck(httpx.LocalURL(addr, "/healthz")))
	}
	opts := logging.Options{LevelVar: "BACKEND_LOG_LEVEL", Format: logging.ECS, Service: "cooking"}
	// First at the default level: a bad BACKEND_LOG_LEVEL fails boot, and that line is ECS too.
	_, _ = logging.Setup(opts)
	opts.Level = os.Getenv("BACKEND_LOG_LEVEL")
	log, err := logging.Setup(opts)
	if err != nil {
		slog.Error("fatal", logging.Err(err))
		os.Exit(1)
	}
	if err := serve(log); err != nil {
		log.Error("fatal", logging.Err(err))
		os.Exit(1)
	}
	log.Info("stopped")
}

// serve is the whole app: config, database, services, sign-in, photos and the HTTP server.
func serve(log *slog.Logger) error {
	log.Info("starting", "version", version.String())
	cfg, err := config.Load(os.Getenv)
	if err != nil {
		return err
	}
	ctx, stop := run.Context(context.Background())
	defer stop()
	db, err := store.Open(ctx, cfg.DBPath)
	if err != nil {
		return err
	}
	defer func() { _ = db.Close() }()
	signIn, err := auth.New(ctx, log, cfg)
	if err != nil {
		return err
	}
	photoStore, err := photos.New(filepath.Join(cfg.DataDir, "photos"))
	if err != nil {
		return err
	}
	recipeSvc := recipes.New(db)
	photoFetcher := photos.NewFetcher(nil)
	// The URL import needs a chat model; without one it is off.
	var importerSvc *importer.Service
	if cfg.ChatModel != "" {
		client, err := llm.New(cfg.ChatModel, llmwire.Config{
			Logger: log, CallTimeout: modelTimeout,
			// The answer is streamed for its progress only: an endpoint that sends nothing before it is complete may
			// take the whole call for its headers.
			HeaderTimeout: modelTimeout,
		})
		if err != nil {
			return fmt.Errorf("BACKEND_CHAT_MODEL: %w", err)
		}
		importerSvc = importer.New(recipeSvc, client, nil, photoFetcher.Size, log)
		log.Info("url import on", "model", cfg.ChatModel)
	}
	handler := httpapi.New(httpapi.Deps{
		Log:      log,
		Dist:     web.Dist(),
		Recipes:  recipeSvc,
		Shopping: shopping.New(db),
		Auth:     signIn,
		Photos:   photoStore,
		Fetch:    photoFetcher,
		Importer: importerSvc,
		Now:      time.Now,
	})
	srv := httpx.NewServer(cfg.Addr, handler)
	// Called once the port is bound: a failed bind never logs "started".
	srv.BaseContext = func(net.Listener) context.Context {
		log.Info("started", "addr", cfg.Addr)
		return context.Background()
	}
	return httpx.Serve(ctx, srv, shutdownTimeout)
}
