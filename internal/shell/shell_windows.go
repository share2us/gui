// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Hassan Khurram

//go:build windows

// Package shell registers (and removes) the Explorer right-click integration.
//
// It uses a per-user registry "cascading verb" — no COM DLL, no admin. The
// result is: right-click a file or folder -> "s2u" -> one of Verbs (verbs.go), e.g.
//
//	share2us-windows.exe quickshare --public "<selected path>"
//
// This works on Windows 10 (shown inline in the context menu) and Windows 11
// (shown under "Show more options" / the legacy menu). A modern top-level Win11
// entry would need an IExplorerCommand COM extension — deferred by design.
package shell

import (
	"fmt"
	"os"

	"golang.org/x/sys/windows/registry"
)

const (
	// menuKeyName is our stable registry key name under each shell root.
	menuKeyName = "Share2Us"
	// menuLabel is the parent cascading entry the user sees.
	menuLabel = "s2u"
)

// shellRoots are the two shell parents we hook: any file (*) and any directory.
var shellRoots = []string{
	`Software\Classes\*\shell\` + menuKeyName,
	`Software\Classes\Directory\shell\` + menuKeyName,
}

// verbKey orders the sub-verbs: Explorer sorts a static cascading menu by key name.
func verbKey(i int, v Verb) string { return fmt.Sprintf("%02d%s", (i+1)*10, v.Key) }

// Install registers the context-menu entries for the current user, pointing at
// exePath (defaults to the running executable). Idempotent; replaces older menus.
func Install(exePath string) error {
	if exePath == "" {
		var err error
		exePath, err = os.Executable()
		if err != nil {
			return fmt.Errorf("resolve executable: %w", err)
		}
	}
	_ = Uninstall() // drop the pre-§ZX single verb and any stale ones
	icon := fmt.Sprintf(`"%s",0`, exePath)
	for _, root := range shellRoots {
		if err := writeParent(root, icon); err != nil {
			return fmt.Errorf("register %s: %w", root, err)
		}
		for i, v := range Verbs {
			command := fmt.Sprintf(`"%s" %s "%%1"`, exePath, v.Args)
			if err := writeVerb(root+`\shell\`+verbKey(i, v), v.Label, icon, command); err != nil {
				return fmt.Errorf("register %s %s: %w", root, v.Key, err)
			}
		}
	}
	return nil
}

const keyAccess = uint32(registry.CREATE_SUB_KEY | registry.SET_VALUE)

// writeParent builds root ("s2u", with an empty SubCommands to mark it a static
// cascading menu built from the child \shell verbs).
func writeParent(root, icon string) error {
	parent, _, err := registry.CreateKey(registry.CURRENT_USER, root, keyAccess)
	if err != nil {
		return err
	}
	defer parent.Close()
	if err := parent.SetStringValue("MUIVerb", menuLabel); err != nil {
		return err
	}
	if err := parent.SetStringValue("Icon", icon); err != nil {
		return err
	}
	return parent.SetStringValue("SubCommands", "")
}

// writeVerb builds one sub-verb and its \command launch line.
func writeVerb(verbPath, label, icon, command string) error {
	verb, _, err := registry.CreateKey(registry.CURRENT_USER, verbPath, keyAccess)
	if err != nil {
		return err
	}
	defer verb.Close()
	if err := verb.SetStringValue("MUIVerb", label); err != nil {
		return err
	}
	if err := verb.SetStringValue("Icon", icon); err != nil {
		return err
	}
	cmd, _, err := registry.CreateKey(registry.CURRENT_USER, verbPath+`\command`, keyAccess)
	if err != nil {
		return err
	}
	defer cmd.Close()
	return cmd.SetStringValue("", command)
}

// Uninstall removes the context-menu entries for the current user, whatever verbs an
// older or newer version wrote. Missing keys are ignored.
func Uninstall() error {
	for _, root := range shellRoots {
		deleteTree(root)
	}
	return nil
}

// deleteTree removes path and everything under it (DeleteKey refuses a key that
// still has subkeys, so children go first).
func deleteTree(path string) {
	if k, err := registry.OpenKey(registry.CURRENT_USER, path, registry.ENUMERATE_SUB_KEYS); err == nil {
		names, _ := k.ReadSubKeyNames(-1)
		_ = k.Close()
		for _, n := range names {
			deleteTree(path + `\` + n)
		}
	}
	_ = registry.DeleteKey(registry.CURRENT_USER, path)
}

// Installed reports whether the file-context entry is currently registered.
func Installed() bool {
	k, err := registry.OpenKey(registry.CURRENT_USER, shellRoots[0]+`\shell\`+verbKey(0, Verbs[0])+`\command`, registry.QUERY_VALUE)
	if err != nil {
		return false
	}
	_ = k.Close()
	return true
}
