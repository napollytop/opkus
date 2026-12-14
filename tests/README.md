# `tests/` — Pengujian Integrasi & End-to-End (E2E)

## 1. Tujuan (Purpose)

Direktori `tests/` disediakan khusus untuk pengujian tingkat tinggi (**integration test** dan **end-to-end test**) yang menguji kolaborasi beberapa layer sekaligus—misalnya mengirim HTTP request sungguhan ke router Gin yang terhubung ke instance MongoDB khusus testing.

## 2. Tanggung Jawab (Responsibilities)

- Menampung skenario uji lintas-layer (Router → Middleware → Handler → Service → Repository → MongoDB).
- Menyediakan helper setup/teardown database uji (mis. membersihkan collection test setelah test selesai) agar tidak mencemari database pengembangan atau produksi.

## 3. Apa yang Termasuk di Sini

- File test integrasi/E2E dengan suffix `_test.go`, seperti `health_integration_test.go` (dapat memakai build tag `//go:build integration` agar tidak gagal ketika `go test ./...` dijalankan tanpa server MongoDB aktif).

## 4. Apa yang Tidak Boleh Ada di Sini

- **Unit test per package**: di Go, unit test sebaiknya selalu diletakkan **bersebelahan langsung dengan file yang diuji** memakai konvensi `*_test.go` (contoh: `internal/config/config_test.go`, `internal/handler/health_handler_test.go`).
- Menyimpan password atau URI database produksi di dalam file test.

## 5. Hubungan dengan Layer Lain

- Mengimpor `internal/config`, `internal/database`, `internal/router`, dan `internal/handler` sebagai pengguna eksternal (*black-box test*, mis. `package tests`) untuk memverifikasi perilaku API secara utuh.

## 6. Contoh Praktis (Unit Test vs Integration Test di Go)

1. **Unit Test** (berada di samping kode sumber, mis. `internal/handler/health_handler_test.go`):
   Menggunakan `httptest.NewRecorder()` dan mock interface `DatabasePinger` sehingga berjalan sangat cepat dalam hitungan milidetik tanpa MongoDB.
2. **Integration Test** (berada di `tests/`):
   Menggunakan build tag agar hanya berjalan saat MongoDB tersedia:

```go
//go:build integration

package tests

import (
	"context"
	"net/http"
	"net/http/httptest"
	"os"
	"testing"
	"time"

	"github.com/napollytop/internal/config"
	"github.com/napollytop/internal/database"
	"github.com/napollytop/internal/handler"
	"github.com/napollytop/internal/router"
)

func TestHealthEndpoint_Integration(t *testing.T) {
	uri := os.Getenv("TEST_MONGODB_URI")
	if uri == "" {
		t.Skip("TEST_MONGODB_URI not set; skipping MongoDB integration test")
	}

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	cfg := &config.Config{
		App:   config.AppConfig{Port: "8080", Env: "test"},
		Mongo: config.MongoConfig{URI: uri, Database: "opkus_test", Timeout: 5 * time.Second},
	}

	db, err := database.NewMongoDB(ctx, cfg.Mongo)
	if err != nil {
		t.Fatalf("connect test mongodb: %v", err)
	}
	defer db.Disconnect(context.Background())

	engine := router.NewRouter(cfg, handler.NewHealthHandler(db, cfg.App.Env))
	req := httptest.NewRequest(http.MethodGet, "/health", nil)
	rec := httptest.NewRecorder()
	engine.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 OK, got %d", rec.Code)
	}
}
```
