package photos

import (
	"bytes"
	"encoding/binary"
	"errors"
	"hash/crc32"
	"image"
	"image/color"
	"image/gif"
	"image/jpeg"
	"image/png"
	"os"
	"path/filepath"
	"testing"
)

func newStore(t *testing.T) *Store {
	t.Helper()
	s, err := New(filepath.Join(t.TempDir(), "photos"))
	if err != nil {
		t.Fatalf("New: %v", err)
	}
	return s
}

// jpegBytes is a w x h test photo (a diagonal gradient, so scaling has something to work with).
func jpegBytes(t *testing.T, w, h int) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y += 4 {
		for x := 0; x < w; x += 4 {
			img.SetRGBA(x, y, color.RGBA{R: uint8(x % 256), G: uint8(y % 256), B: 128, A: 255})
		}
	}
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, img, nil); err != nil {
		t.Fatalf("encode jpeg: %v", err)
	}
	return buf.Bytes()
}

// storedSize is the decoded width and height of a stored photo.
func storedSize(t *testing.T, s *Store, id int64, size string) (int, int) {
	t.Helper()
	f, _, err := s.Open(id, size)
	if err != nil {
		t.Fatalf("Open(%d, %s): %v", id, size, err)
	}
	defer func() { _ = f.Close() }()
	cfg, err := jpeg.DecodeConfig(f)
	if err != nil {
		t.Fatalf("decode stored %s: %v", size, err)
	}
	return cfg.Width, cfg.Height
}

func TestSave_sizes(t *testing.T) {
	s := newStore(t)
	if err := s.Save(1, bytes.NewReader(jpegBytes(t, 4000, 3000))); err != nil {
		t.Fatalf("Save: %v", err)
	}
	if w, h := storedSize(t, s, 1, SizeLarge); w != 1600 || h != 1200 {
		t.Errorf("large = %dx%d, want 1600x1200", w, h)
	}
	if w, h := storedSize(t, s, 1, SizeSmall); w != 640 || h != 480 {
		t.Errorf("small = %dx%d, want 640x480", w, h)
	}
}

func TestSave_noUpscale(t *testing.T) {
	s := newStore(t)
	if err := s.Save(1, bytes.NewReader(jpegBytes(t, 300, 200))); err != nil {
		t.Fatalf("Save: %v", err)
	}
	for _, size := range []string{SizeLarge, SizeSmall} {
		if w, h := storedSize(t, s, 1, size); w != 300 || h != 200 {
			t.Errorf("%s = %dx%d, want the original 300x200", size, w, h)
		}
	}
}

func TestSave_formats(t *testing.T) {
	s := newStore(t)
	var (
		pngBuf, gifBuf bytes.Buffer
	)
	src := image.NewRGBA(image.Rect(0, 0, 40, 20))
	if err := png.Encode(&pngBuf, src); err != nil {
		t.Fatalf("encode png: %v", err)
	}
	if err := gif.Encode(&gifBuf, src, nil); err != nil {
		t.Fatalf("encode gif: %v", err)
	}
	webp, err := os.ReadFile(filepath.Join("testdata", "tiny.webp"))
	if err != nil {
		t.Fatalf("read webp fixture: %v", err)
	}

	for _, tc := range []struct {
		name string
		data []byte
		want error
	}{
		{"png", pngBuf.Bytes(), nil},
		{"webp", webp, nil},
		{"truncated png", pngWithSize(10, 10), ErrUnsupported}, // a header and nothing more
		{"gif", gifBuf.Bytes(), ErrUnsupported},                // decodable, but not one of the three formats
		{"text", []byte("<!doctype html><p>hi"), ErrUnsupported},
		{"empty", nil, ErrUnsupported},
	} {
		t.Run(tc.name, func(t *testing.T) {
			err := s.Save(42, bytes.NewReader(tc.data))
			if tc.want == nil {
				if err != nil {
					t.Fatalf("Save: %v", err)
				}
				return
			}
			if !errors.Is(err, tc.want) {
				t.Fatalf("Save = %v, want %v", err, tc.want)
			}
		})
	}
}

func TestSave_tooLarge(t *testing.T) {
	s := newStore(t)
	if err := s.Save(1, bytes.NewReader(make([]byte, MaxBytes+1))); !errors.Is(err, ErrTooLarge) {
		t.Errorf("Save(%d bytes) = %v, want ErrTooLarge", MaxBytes+1, err)
	}
}

func TestSave_bomb(t *testing.T) {
	s := newStore(t)
	// A PNG whose header alone claims 20000x20000: refused before anything is decoded.
	if err := s.Save(1, bytes.NewReader(pngWithSize(20000, 20000))); !errors.Is(err, ErrTooLarge) {
		t.Errorf("Save(bomb) = %v, want ErrTooLarge", err)
	}
}

func TestNew_unwritable(t *testing.T) {
	// A file where the directory must go: New reports the OS error.
	base := t.TempDir()
	file := filepath.Join(base, "afile")
	if err := os.WriteFile(file, []byte("x"), 0o600); err != nil {
		t.Fatalf("write: %v", err)
	}
	if _, err := New(filepath.Join(file, "photos")); err == nil {
		t.Error("New(under a file) = nil, want an error")
	}
}

func TestSave_readError(t *testing.T) {
	s := newStore(t)
	if err := s.Save(1, failingReader{}); err == nil {
		t.Error("Save(failing reader) = nil, want an error")
	}
}

// failingReader fails every read.
type failingReader struct{}

func (failingReader) Read([]byte) (int, error) { return 0, errors.New("kaputt") }

func TestOpenAndDelete(t *testing.T) {
	s := newStore(t)
	if err := s.Save(7, bytes.NewReader(jpegBytes(t, 60, 60))); err != nil {
		t.Fatalf("Save: %v", err)
	}
	if _, _, err := s.Open(7, "huge"); !errors.Is(err, ErrNotFound) {
		t.Errorf("Open(bad size) = %v, want ErrNotFound", err)
	}
	if _, _, err := s.Open(8, SizeLarge); !errors.Is(err, ErrNotFound) {
		t.Errorf("Open(missing) = %v, want ErrNotFound", err)
	}
	f, mod, err := s.Open(7, SizeLarge)
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	_ = f.Close()
	if mod.IsZero() {
		t.Error("modtime is zero, want the file's")
	}
	if err := s.Delete(7); err != nil {
		t.Fatalf("Delete: %v", err)
	}
	if _, _, err := s.Open(7, SizeLarge); !errors.Is(err, ErrNotFound) {
		t.Errorf("Open(after Delete) = %v, want ErrNotFound", err)
	}
	if err := s.Delete(7); err != nil {
		t.Errorf("Delete again = %v, want no error", err)
	}
}

func TestDelete_unremovable(t *testing.T) {
	s := newStore(t)
	// A directory with contents where the photo file belongs: os.Remove fails and Delete reports it.
	dir := s.path(9, SizeLarge)
	if err := os.MkdirAll(filepath.Join(dir, "nested"), 0o750); err != nil {
		t.Fatalf("mkdir: %v", err)
	}
	if err := os.WriteFile(filepath.Join(dir, "nested", "x"), []byte("x"), 0o600); err != nil {
		t.Fatalf("write: %v", err)
	}
	if err := s.Delete(9); err == nil {
		t.Error("Delete(unremovable) = nil, want an error")
	}
}

// pngWithSize is a PNG signature and an IHDR chunk naming w x h (correct CRC), nothing more: enough for
// image.DecodeConfig, which is all the bomb check reads.
func pngWithSize(w, h uint32) []byte {
	out := []byte{0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A}
	data := make([]byte, 0, 13)
	data = binary.BigEndian.AppendUint32(data, w)
	data = binary.BigEndian.AppendUint32(data, h)
	data = append(data, 8, 2, 0, 0, 0) // bit depth, colour type, compression, filter, interlace
	chunk := []byte("IHDR")
	chunk = append(chunk, data...)
	out = binary.BigEndian.AppendUint32(out, uint32(len(data)))
	out = append(out, chunk...)
	return binary.BigEndian.AppendUint32(out, crc32.ChecksumIEEE(chunk))
}
