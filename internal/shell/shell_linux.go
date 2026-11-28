// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Hassan Khurram

//go:build linux

// Package shell's Linux integration. There is no single "right-click Share" API
// on Linux — each file manager differs — so we write dep-free, file-based
// integrations that cover the common desktops, plus a universal "Open With"
// entry as a fallback:
//
//   - KDE / Dolphin : a ServiceMenu .desktop  -> "s2u ▸ <verb>" on files & folders
//   - Nemo (Cinnamon): a .nemo_action per verb -> "s2u: <verb>"
//   - Nautilus (GNOME): a script per verb      -> "Scripts ▸ s2u ▸ <verb>"
//   - Any file manager: an applications/*.desktop -> "Open With → Share2Us"
//
// The verbs come from Verbs (verbs.go). All files live under XDG_DATA_HOME, so
// nothing needs admin.
package shell

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

const linuxAppID = "share2us-gui"

// dataHome resolves $XDG_DATA_HOME (default ~/.local/share).
func dataHome() string {
	if d := os.Getenv("XDG_DATA_HOME"); d != "" {
		return d
	}
	home, _ := os.UserHomeDir()
	return filepath.Join(home, ".local", "share")
}

// integrationFiles maps each file's path to its contents (and mode) for the given exe.
// One table (Verbs) drives the KDE submenu, a Nemo action per verb and a Nautilus
// script per verb; "Open With" keeps opening the app.
func integrationFiles(exePath string) map[string]integrationFile {
	dh := dataHome()
	files := map[string]integrationFile{}
	exec := func(v Verb) string { return fmt.Sprintf("Exec=%q %s %%F\n", exePath, v.Args) }

	files[filepath.Join(dh, "applications", linuxAppID+".desktop")] = integrationFile{content: "" +
		"[Desktop Entry]\n" +
		"Type=Application\n" +
		"Name=Share2Us\n" +
		"Comment=Share files with Share2Us\n" +
		fmt.Sprintf("Exec=%q share %%F\n", exePath) +
		"Icon=" + linuxAppID + "\n" +
		"Terminal=false\n" +
		"NoDisplay=true\n" +
		"MimeType=application/octet-stream;inode/directory;\n" +
		"Categories=Utility;Network;\n"}

	// KDE / Dolphin: one ServiceMenu, a submenu "s2u" with every verb.
	var actions, sections strings.Builder
	for _, v := range Verbs {
		actions.WriteString("share2us" + v.Key + ";")
		sections.WriteString("\n[Desktop Action share2us" + v.Key + "]\n" +
			"Name=" + v.Label + "\n" +
			"Icon=" + linuxAppID + "\n" + exec(v))
	}
	files[filepath.Join(dh, "kio", "servicemenus", linuxAppID+".desktop")] = integrationFile{content: "" +
		"[Desktop Entry]\n" +
		"Type=Service\n" +
		"MimeType=all/all;\n" +
		"Actions=" + actions.String() + "\n" +
		"X-KDE-Submenu=s2u\n" +
		"X-KDE-Priority=TopLevel\n" + sections.String()}

	// Nemo (Cinnamon) and Nautilus (GNOME) have no submenu file format: one entry per verb.
	for _, v := range Verbs {
		files[nemoActionPath(dh, v)] = integrationFile{content: "" +
			"[Nemo Action]\n" +
			"Name=s2u: " + v.Label + "\n" +
			"Comment=Share2Us\n" + exec(v) +
			"Icon-Name=" + linuxAppID + "\n" +
			"Selection=any\n" +
			"Extensions=any;\n" +
			"Quote=double\n"}
		// Nautilus runs ~/.local/share/nautilus/scripts/<dir>/<name> with the selection as
		// arguments: a dependency-free right-click "Scripts ▸ s2u ▸ ..." menu.
		files[filepath.Join(dh, "nautilus", "scripts", "s2u", v.Label)] = integrationFile{
			content: fmt.Sprintf("#!/bin/sh\nexec %q %s \"$@\"\n", exePath, v.Args), mode: 0o755}
	}
	return files
}

type integrationFile struct {
	content string
	mode    os.FileMode // 0 = 0644
}

// nemoActionPath: "Open in Share2Us" keeps the pre-§ZX file name, the others get their own.
func nemoActionPath(dataHome string, v Verb) string {
	name := linuxAppID + ".nemo_action"
	if v.Key != "Share" {
		name = linuxAppID + "-" + strings.ToLower(v.Key) + ".nemo_action"
	}
	return filepath.Join(dataHome, "nemo", "actions", name)
}

// Install writes the Linux file-manager integration files for exePath (defaults
// to the running executable). Idempotent.
func Install(exePath string) error {
	if exePath == "" {
		var err error
		exePath, err = os.Executable()
		if err != nil {
			return fmt.Errorf("resolve executable: %w", err)
		}
	}
	for path, f := range integrationFiles(exePath) {
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			return err
		}
		mode := f.mode
		if mode == 0 {
			mode = 0o644
		}
		if err := os.WriteFile(path, []byte(f.content), mode); err != nil {
			return err
		}
		if err := os.Chmod(path, mode); err != nil { // WriteFile keeps an existing file's mode
			return err
		}
	}
	return nil
}

// Uninstall removes the integration files. Missing files are ignored.
func Uninstall() error {
	for path := range integrationFiles("x") {
		if err := os.Remove(path); err != nil && !os.IsNotExist(err) {
			return err
		}
	}
	_ = os.Remove(filepath.Join(dataHome(), "nautilus", "scripts", "s2u")) // only if now empty
	return nil
}

// Installed reports whether the KDE ServiceMenu (our primary right-click entry)
// is present.
func Installed() bool {
	kdeMenu := filepath.Join(dataHome(), "kio", "servicemenus", linuxAppID+".desktop")
	_, err := os.Stat(kdeMenu)
	return err == nil
}
