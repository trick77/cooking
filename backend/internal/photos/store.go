// Package photos keeps the recipe photos: an uploaded image becomes two JPEGs (a detail and a thumbnail size) under
// one directory, and Fetch downloads photo candidates from the web behind an SSRF guard.
package photos

import (
	"bytes"
	"errors"
	"fmt"
	"image"
	"image/color"
	"image/draw"
	"image/jpeg"
	_ "image/png" // registers "png" for image.Decode
	"io"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
	"time"

	xdraw "golang.org/x/image/draw"
	_ "golang.org/x/image/webp" // registers "webp" for image.Decode
)

// The two sizes the UI shows: every photo is stored in both, never upscaled.
const (
	// SizeLarge is the recipe's detail photo, the longer side at most 1600 px.
	SizeLarge = "large"
	// SizeSmall is the list card's thumbnail, the longer side at most 640 px.
	SizeSmall = "small"

	maxLarge = 1600
	maxSmall = 640

	// MaxBytes is the biggest image accepted, upload and download alike.
	MaxBytes = 10 << 20

	// maxPixels bounds an image's dimensions before it is decoded: a small file of huge size is a decompression
	// bomb, not a photo.
	maxPixels = 50_000_000

	// jpegQuality is what the two stored JPEGs are written with.
	jpegQuality = 85
)

// Errors of the photo handling. They name the fault for the log; the HTTP layer has its own user-facing texts.
var (
	// ErrTooLarge is an image over MaxBytes or over maxPixels.
	ErrTooLarge = errors.New("photo too large")
	// ErrUnsupported is a file that is no JPEG, PNG or WebP.
	ErrUnsupported = errors.New("unsupported photo format")
	// ErrNotFound is a photo that is not stored.
	ErrNotFound = errors.New("photo not found")
)

// Store keeps photo files under one directory.
type Store struct {
	dir string
}

// New returns a photo store under dir, creating the directory when needed (0o750).
func New(dir string) (*Store, error) {
	if err := os.MkdirAll(dir, 0o750); err != nil {
		return nil, err
	}
	return &Store{dir: dir}, nil
}

// Save reads r (at most MaxBytes: anything longer is ErrTooLarge), checks that it really is a JPEG, PNG or WebP and
// decodes it (a decompression bomb is ErrTooLarge), then writes it as JPEG in both sizes: scaled down so the longer
// side fits (never up), alpha flattened on white. Both files land atomically (temp file, rename).
func (s *Store) Save(id int64, r io.Reader) error {
	data, err := io.ReadAll(io.LimitReader(r, MaxBytes+1))
	if err != nil {
		return err
	}
	if len(data) > MaxBytes {
		return ErrTooLarge
	}
	img, err := decode(data)
	if err != nil {
		return err
	}
	if err := s.write(id, SizeLarge, scale(img, maxLarge)); err != nil {
		return err
	}
	return s.write(id, SizeSmall, scale(img, maxSmall))
}

// Open opens the photo id in size ("large" or "small") with the file's modification time, for http.ServeContent. A
// photo that is not stored is ErrNotFound.
func (s *Store) Open(id int64, size string) (io.ReadSeekCloser, time.Time, error) {
	if size != SizeLarge && size != SizeSmall {
		return nil, time.Time{}, ErrNotFound
	}
	//nolint:gosec // the id and size come from validated route parameters, the dir is the configured one
	f, err := os.Open(s.path(id, size))
	if errors.Is(err, fs.ErrNotExist) {
		return nil, time.Time{}, ErrNotFound
	}
	if err != nil {
		return nil, time.Time{}, err
	}
	st, err := f.Stat()
	if err != nil {
		_ = f.Close()
		return nil, time.Time{}, err
	}
	return f, st.ModTime(), nil
}

// Delete removes both files of the photo id; a photo that is not there is no error.
func (s *Store) Delete(id int64) error {
	for _, size := range []string{SizeLarge, SizeSmall} {
		if err := os.Remove(s.path(id, size)); err != nil && !errors.Is(err, fs.ErrNotExist) {
			return err
		}
	}
	return nil
}

// path is where the photo id's file in size lives.
func (s *Store) path(id int64, size string) string {
	return filepath.Join(s.dir, fmt.Sprintf("%d-%s.jpg", id, size))
}

// decodeConfig sniffs the real format (JPEG, PNG or WebP only) and reads the dimensions; it refuses a decompression
// bomb.
func decodeConfig(data []byte) (image.Config, error) {
	if ct := http.DetectContentType(data); ct != "image/jpeg" && ct != "image/png" && ct != "image/webp" {
		return image.Config{}, fmt.Errorf("%w: %s", ErrUnsupported, ct)
	}
	cfg, _, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil {
		return image.Config{}, fmt.Errorf("%w: %w", ErrUnsupported, err)
	}
	if int64(cfg.Width)*int64(cfg.Height) > maxPixels {
		return image.Config{}, fmt.Errorf("%w: %dx%d", ErrTooLarge, cfg.Width, cfg.Height)
	}
	return cfg, nil
}

// decode is the image in data, behind decodeConfig's checks.
func decode(data []byte) (image.Image, error) {
	if _, err := decodeConfig(data); err != nil {
		return nil, err
	}
	img, _, err := image.Decode(bytes.NewReader(data))
	if err != nil {
		return nil, fmt.Errorf("%w: %w", ErrUnsupported, err)
	}
	return img, nil
}

// scale is src as a white-backed RGBA whose longer side is at most maxPx px (never larger than the original).
func scale(src image.Image, maxPx int) *image.RGBA {
	b := src.Bounds()
	w, h := b.Dx(), b.Dy()
	if w > maxPx || h > maxPx {
		if w >= h {
			w, h = maxPx, h*maxPx/w
		} else {
			w, h = w*maxPx/h, maxPx
		}
	}
	if w < 1 {
		w = 1
	}
	if h < 1 {
		h = 1
	}
	dst := image.NewRGBA(image.Rect(0, 0, w, h))
	// White underneath, the scaled photo over it: JPEG has no alpha, so transparency comes out as paper white.
	draw.Draw(dst, dst.Bounds(), image.NewUniform(color.White), image.Point{}, draw.Src)
	xdraw.CatmullRom.Scale(dst, dst.Bounds(), src, b, draw.Over, nil)
	return dst
}

// write stores img as the photo id's file in size, atomically (0o640).
func (s *Store) write(id int64, size string, img image.Image) error {
	tmp, err := os.CreateTemp(s.dir, ".photo-*")
	if err != nil {
		return err
	}
	defer func() { _ = os.Remove(tmp.Name()) }()
	if err := jpeg.Encode(tmp, img, &jpeg.Options{Quality: jpegQuality}); err != nil {
		_ = tmp.Close()
		return err
	}
	if err := tmp.Chmod(0o640); err != nil {
		_ = tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	return os.Rename(tmp.Name(), s.path(id, size))
}
