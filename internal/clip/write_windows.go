// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Hassan Khurram

//go:build windows

package clip

import "golang.design/x/clipboard"

// WriteText puts text on the clipboard (quick share's links, §ZX).
func WriteText(text string) error {
	if err := ensure(); err != nil {
		return err
	}
	clipboard.Write(clipboard.FmtText, []byte(text))
	return nil
}
