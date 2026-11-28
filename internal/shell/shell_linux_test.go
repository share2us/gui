// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Hassan Khurram

//go:build linux

package shell

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestLinuxInstallUninstall(t *testing.T) {
	data := t.TempDir()
	t.Setenv("XDG_DATA_HOME", data)
	// A pre-§ZX install: its Nemo file is reused by "Open in Share2Us", the rest replaced.
	legacy := filepath.Join(data, "nemo", "actions", "share2us-gui.nemo_action")
	_ = os.MkdirAll(filepath.Dir(legacy), 0o755)
	_ = os.WriteFile(legacy, []byte("[Nemo Action]\nName=Share with s2u\n"), 0o644)

	if Installed() {
		t.Fatal("should not be installed in a fresh XDG_DATA_HOME")
	}
	const exe = "/opt/share2us/share2us-gui"
	if err := Install(exe); err != nil {
		t.Fatalf("Install: %v", err)
	}
	if !Installed() {
		t.Fatal("Installed() should be true after Install")
	}

	kde, err := os.ReadFile(filepath.Join(data, "kio", "servicemenus", "share2us-gui.desktop"))
	if err != nil {
		t.Fatal(err)
	}
	for _, v := range Verbs {
		if !strings.Contains(string(kde), "Name="+v.Label) || !strings.Contains(string(kde), `"`+exe+`" `+v.Args+" %F") {
			t.Errorf("KDE menu lacks %s:\n%s", v.Key, kde)
		}
		nemo, err := os.ReadFile(nemoActionPath(data, v))
		if err != nil || !strings.Contains(string(nemo), v.Args+" %F") {
			t.Errorf("nemo action %s: %v %s", v.Key, err, nemo)
		}
		script := filepath.Join(data, "nautilus", "scripts", "s2u", v.Label)
		st, err := os.Stat(script)
		if err != nil || st.Mode().Perm()&0o100 == 0 {
			t.Errorf("nautilus script %s: %v mode %v", v.Label, err, st)
		}
		b, _ := os.ReadFile(script)
		if !strings.Contains(string(b), v.Args+` "$@"`) {
			t.Errorf("nautilus script %s = %s", v.Label, b)
		}
	}
	if b, _ := os.ReadFile(legacy); !strings.Contains(string(b), "Open in Share2Us") {
		t.Errorf("legacy nemo file not replaced: %s", b)
	}
	openWith, _ := os.ReadFile(filepath.Join(data, "applications", "share2us-gui.desktop"))
	if !strings.Contains(string(openWith), "share %F") {
		t.Errorf("Open With entry = %s", openWith)
	}

	if err := Uninstall(); err != nil {
		t.Fatalf("Uninstall: %v", err)
	}
	if Installed() {
		t.Fatal("Installed() should be false after Uninstall")
	}
	for path := range integrationFiles(exe) {
		if _, err := os.Stat(path); !os.IsNotExist(err) {
			t.Errorf("%s should be removed", path)
		}
	}
	if _, err := os.Stat(filepath.Join(data, "nautilus", "scripts", "s2u")); !os.IsNotExist(err) {
		t.Error("the empty nautilus scripts folder should be removed")
	}
}
