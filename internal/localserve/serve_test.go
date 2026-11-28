// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Hassan Khurram

package localserve

import (
	"io"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

func get(t *testing.T, url, host string) (int, string) {
	t.Helper()
	req, _ := http.NewRequest("GET", url, nil)
	if host != "" {
		req.Host = host
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	b, _ := io.ReadAll(res.Body)
	return res.StatusCode, string(b)
}

func TestServeFolder(t *testing.T) {
	site := t.TempDir()
	outside := t.TempDir()
	_ = os.WriteFile(filepath.Join(site, "index.html"), []byte("<h1>hello</h1>"), 0o600)
	_ = os.WriteFile(filepath.Join(outside, "secret.txt"), []byte("top secret"), 0o600)
	if runtime.GOOS != "windows" {
		_ = os.Symlink(filepath.Join(outside, "secret.txt"), filepath.Join(site, "link.txt"))
	}
	s, err := Start(site)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Stop()
	if !strings.HasPrefix(s.URL, "http://127.0.0.1:") {
		t.Fatalf("url = %s", s.URL)
	}
	if code, body := get(t, s.URL, ""); code != 200 || !strings.Contains(body, "hello") {
		t.Fatalf("index = %d %q", code, body)
	}
	if code, body := get(t, s.URL+"../"+filepath.Base(outside)+"/secret.txt", ""); code == 200 || strings.Contains(body, "top secret") {
		t.Fatalf("escaped with ..: %d %q", code, body)
	}
	if runtime.GOOS != "windows" {
		if code, body := get(t, s.URL+"link.txt", ""); code == 200 || strings.Contains(body, "top secret") {
			t.Fatalf("escaped through a symlink: %d %q", code, body)
		}
	}
	// DNS rebinding: a request for another host name is refused.
	if code, _ := get(t, s.URL, "evil.example:80"); code != http.StatusForbidden {
		t.Fatalf("foreign Host = %d", code)
	}
	host := strings.TrimSuffix(strings.TrimPrefix(s.URL, "http://127.0.0.1"), "/")
	if code, _ := get(t, s.URL, "localhost"+host); code != 200 {
		t.Fatalf("localhost Host = %d", code)
	}
	_ = s.Stop()
	if _, err := http.Get(s.URL); err == nil {
		t.Fatal("still serving after Stop")
	}
}

func TestServeFile(t *testing.T) {
	dir := t.TempDir()
	_ = os.WriteFile(filepath.Join(dir, "page.html"), []byte("<p>one page</p>"), 0o600)
	_ = os.WriteFile(filepath.Join(dir, "other.txt"), []byte("neighbour"), 0o600)
	s, err := Start(filepath.Join(dir, "page.html"))
	if err != nil {
		t.Fatal(err)
	}
	defer s.Stop()
	if code, body := get(t, s.URL, ""); code != 200 || !strings.Contains(body, "one page") {
		t.Fatalf("file at / = %d %q", code, body)
	}
	if code, _ := get(t, s.URL+"other.txt", ""); code != http.StatusNotFound {
		t.Fatalf("a neighbouring file = %d", code)
	}
}
