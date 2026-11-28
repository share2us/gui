// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Hassan Khurram

package shell

// Verb is one entry of the "s2u" right-click submenu (§ZX). One table drives every
// platform's integration, so the menus can't drift apart.
type Verb struct {
	Key   string // stable id: registry key / desktop action / file name
	Label string // what the user sees
	Args  string // subcommand and flags, placed before the selected paths
}

// Verbs, in menu order.
var Verbs = []Verb{
	{Key: "QuickPublic", Label: "Quick share (public link)", Args: "quickshare --public"},
	{Key: "QuickOnlyMe", Label: "Quick share (only me)", Args: "quickshare --only-me"},
	{Key: "ShareEmail", Label: "Share by email…", Args: "email"},
	{Key: "Scan", Label: "Scan for secrets", Args: "scan"},
	{Key: "Serve", Label: "Serve on localhost", Args: "serve"},
	{Key: "Share", Label: "Open in Share2Us", Args: "share"},
}
