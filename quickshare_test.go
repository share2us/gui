// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Hassan Khurram

package main

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/share2us/gui/internal/core"
)

func TestSummarize(t *testing.T) {
	var copied string
	ok := func(s string) error { copied = s; return nil }
	title, body := summarize(core.Public, []shareOutcome{{name: "a.txt", link: "https://s.share2.us/a"}}, ok)
	if title != "Share2Us: Public link copied" || body != "https://s.share2.us/a" || copied != "https://s.share2.us/a" {
		t.Fatalf("one = %q %q %q", title, body, copied)
	}
	title, body = summarize(core.OnlyMe, []shareOutcome{{name: "a", link: "L1"}, {name: "b", link: "L2"}, {name: "c", err: errors.New("too big")}}, ok)
	if title != "Share2Us: 2 links copied" || copied != "L1\nL2" || !strings.Contains(body, "c: too big") {
		t.Fatalf("many = %q %q %q", title, body, copied)
	}
	title, _ = summarize(core.Public, []shareOutcome{{name: "a", link: "L"}}, func(string) error { return errors.New("no tool") })
	if !strings.Contains(title, "couldn't copy") {
		t.Fatalf("no clipboard = %q", title)
	}
	title, body = summarize(core.Public, []shareOutcome{{name: "a", err: errors.New("x")}}, ok)
	if title != "Share2Us: not shared" || body != "a: x" {
		t.Fatalf("failed = %q %q", title, body)
	}
}

func TestHoldsSecret(t *testing.T) {
	dir := t.TempDir()
	clean := filepath.Join(dir, "notes.txt")
	_ = os.WriteFile(clean, []byte("just notes\n"), 0o600)
	if hit, err := holdsSecret(clean); err != nil || hit {
		t.Fatalf("clean file = %v %v", hit, err)
	}
	// A private key in a sub-folder makes the whole folder a secret; inside .git it doesn't.
	key := "-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEAu1SU1LfVLPHCozMxH2Mo4lgOEePzNm0tRgeLezV6ffAt0gun\nVTLw7onLRnrq0/IzW7yWR7QkrmBL7jTKEn5u+qKhbwKfBstIs+bMY2Zkp18gnTxK\n-----END RSA PRIVATE KEY-----\n"
	_ = os.MkdirAll(filepath.Join(dir, ".git"), 0o700)
	_ = os.WriteFile(filepath.Join(dir, ".git", "id_rsa"), []byte(key), 0o600)
	if hit, _ := holdsSecret(dir); hit {
		t.Fatal(".git was scanned")
	}
	_ = os.MkdirAll(filepath.Join(dir, "deploy"), 0o700)
	_ = os.WriteFile(filepath.Join(dir, "deploy", "id_rsa"), []byte(key), 0o600)
	if hit, err := holdsSecret(dir); err != nil || !hit {
		t.Fatalf("folder with a key = %v %v", hit, err)
	}
}
