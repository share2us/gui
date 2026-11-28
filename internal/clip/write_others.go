// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Hassan Khurram

//go:build !windows

package clip

import (
	"errors"
	"os/exec"
	"strings"
)

// writers are the clipboard tools tried in order: Wayland, then X11, then macOS. Using
// the tools keeps CGO (X11/Cocoa) out of these builds, as for reading.
var writers = [][]string{
	{"wl-copy"},
	{"xclip", "-selection", "clipboard"},
	{"xsel", "--clipboard", "--input"},
	{"pbcopy"},
}

// ErrNoClipboardTool: none of the clipboard tools is installed.
var ErrNoClipboardTool = errors.New("no clipboard tool found (install wl-clipboard or xclip)")

// WriteText puts text on the clipboard (quick share's links, §ZX).
func WriteText(text string) error {
	for _, w := range writers {
		path, err := exec.LookPath(w[0])
		if err != nil {
			continue
		}
		cmd := exec.Command(path, w[1:]...)
		cmd.Stdin = strings.NewReader(text)
		if err := cmd.Run(); err == nil {
			return nil
		}
	}
	return ErrNoClipboardTool
}
