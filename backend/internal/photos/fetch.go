package photos

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/trick77/toolkit/webfetch"
)

// fetchTimeout bounds one photo download, redirects included.
const fetchTimeout = 15 * time.Second

// fetchRedirects is how many redirects a fetch follows before giving up.
const fetchRedirects = 3

// browserUA and acceptImages are the request headers a photo fetch carries: an ordinary desktop browser's, because
// several image hosts hand a bot something that is not their picture.
const (
	browserUA    = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
	acceptImages = "image/jpeg,image/png,image/webp,image/*;q=0.5"
)

// Fetcher downloads photo candidates from the web.
type Fetcher struct {
	client *http.Client
}

// NewFetcher returns a fetcher over client. A nil client is the guarded default: no proxy, a dialer that refuses
// every non-public address (webfetch.GuardedControl, after DNS resolution, so rebinding is no way in), at most
// fetchRedirects redirects and a fetchTimeout timeout.
func NewFetcher(client *http.Client) *Fetcher {
	if client == nil {
		client = defaultClient()
	}
	return &Fetcher{client: client}
}

// Fetch downloads url and returns its bytes: an http(s) URL answering 200 with an image content type that is not
// SVG, at most MaxBytes (longer is ErrTooLarge). ErrUnsupported for another scheme or content type.
func (f *Fetcher) Fetch(ctx context.Context, rawURL string) ([]byte, error) {
	u, err := url.Parse(rawURL)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
		return nil, fmt.Errorf("%w: %q is no http(s) url", ErrUnsupported, rawURL)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, rawURL, nil)
	if err != nil {
		return nil, err
	}
	// Look like the browser the photo is for: several image hosts answer a bot's fetch with a placeholder or a 403.
	req.Header.Set("User-Agent", browserUA)
	req.Header.Set("Accept", acceptImages)
	resp, err := f.client.Do(req) //nolint:gosec // the client dials through webfetch.GuardedControl and refuses non-public addresses
	if err != nil {
		return nil, err
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("fetch %s: status %d", rawURL, resp.StatusCode)
	}
	ct := strings.ToLower(strings.TrimSpace(strings.SplitN(resp.Header.Get("Content-Type"), ";", 2)[0]))
	if !strings.HasPrefix(ct, "image/") || ct == "image/svg+xml" {
		return nil, fmt.Errorf("%w: content type %q", ErrUnsupported, ct)
	}
	data, err := io.ReadAll(io.LimitReader(resp.Body, MaxBytes+1))
	if err != nil {
		return nil, err
	}
	if len(data) > MaxBytes {
		return nil, ErrTooLarge
	}
	return data, nil
}

// Size downloads url like Fetch and returns the image's width and height in pixels; ErrUnsupported for what Save
// would refuse.
func (f *Fetcher) Size(ctx context.Context, rawURL string) (width, height int, err error) {
	data, err := f.Fetch(ctx, rawURL)
	if err != nil {
		return 0, 0, err
	}
	cfg, err := decodeConfig(data)
	return cfg.Width, cfg.Height, err
}

// defaultClient is the guarded client NewFetcher(nil) uses.
func defaultClient() *http.Client {
	return &http.Client{
		Timeout: fetchTimeout,
		Transport: &http.Transport{
			// No proxy on purpose: a proxy dials the proxy's address and walks around the guard below.
			Proxy:       nil,
			DialContext: (&net.Dialer{Timeout: fetchTimeout, Control: webfetch.GuardedControl}).DialContext,
		},
		CheckRedirect: func(_ *http.Request, via []*http.Request) error {
			if len(via) >= fetchRedirects {
				return errors.New("too many redirects")
			}
			return nil
		},
	}
}
