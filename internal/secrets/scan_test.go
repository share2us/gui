// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Hassan Khurram

package secrets

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

const testKey = "-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEAu1SU1LfVLPHCozMxH2Mo4lgOEePzNm0tRgeLezV6ffAt0gun\nVTLw7onLRnrq0/IzW7yWR7QkrmBL7jTKEn5u+qKhbwKfBstIs+bMY2Zkp18gnTxK\n-----END RSA PRIVATE KEY-----\n"

func TestScan(t *testing.T) {
	dir := t.TempDir()
	_ = os.WriteFile(filepath.Join(dir, "notes.txt"), []byte("nothing here\n"), 0o600)
	_ = os.MkdirAll(filepath.Join(dir, ".git"), 0o700)
	_ = os.WriteFile(filepath.Join(dir, ".git", "id_rsa"), []byte(testKey), 0o600)
	if hit, err := HasHighConfidence(dir); err != nil || hit {
		t.Fatalf("clean folder (key only in .git) = %v %v", hit, err)
	}
	_ = os.MkdirAll(filepath.Join(dir, "deploy"), 0o700)
	key := filepath.Join(dir, "deploy", "id_rsa")
	_ = os.WriteFile(key, []byte(testKey), 0o600)
	res, err := Scan([]string{dir}, false)
	if err != nil || res.Files != 2 || len(res.Findings) == 0 {
		t.Fatalf("scan = %+v %v", res, err)
	}
	f := res.Findings[0]
	if f.Path != key || !f.High || strings.Contains(f.Redacted, "MIIEowIBAAKCAQEAu1SU1LfVLPHCozMxH2Mo4lgOEePzNm0tRgeLezV6ffAt0gun") {
		t.Fatalf("finding = %+v", f)
	}
	if hit, _ := HasHighConfidence(key); !hit {
		t.Fatal("the key file itself isn't flagged")
	}
}
