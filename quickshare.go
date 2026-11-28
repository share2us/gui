// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Hassan Khurram

package main

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/gen2brain/beeep"
	clicore "github.com/share2us/cli-core"

	"github.com/share2us/gui/internal/batch"
	"github.com/share2us/gui/internal/clip"
	"github.com/share2us/gui/internal/core"
)

// Quick share (§ZX): right-click → s2u → "Quick share (public link)" / "(only me)".
// No window: the files are uploaded with the plan's defaults (a folder as its .zip), the
// links go on the clipboard and one notification says what happened. A file holding a
// high-confidence secret (a private key, a cloud token) is refused, never uploaded.

const (
	quickShareTimeout = 30 * time.Minute
	scanMaxFiles      = 5000 // a folder bigger than this is not walked file by file
)

// runQuickShare is `share2us quickshare --public|--only-me <paths...>`.
func runQuickShare(args []string) {
	if len(args) < 2 {
		fmt.Fprintln(os.Stderr, "usage: quickshare --public|--only-me <paths...>")
		os.Exit(2)
	}
	var vis core.Visibility
	switch args[0] {
	case "--public":
		vis = core.Public
	case "--only-me":
		vis = core.OnlyMe
	default:
		fmt.Fprintln(os.Stderr, "usage: quickshare --public|--only-me <paths...>")
		os.Exit(2)
	}
	paths := batch.Gather(string(vis), args[1:])
	if len(paths) == 0 {
		return // another process of this right-click shares them
	}
	title, body := quickShare(vis, paths)
	_ = beeep.Notify(title, body, "")
}

type shareOutcome struct {
	name, link string
	err        error
}

// quickShare uploads paths and returns the notification to show.
func quickShare(vis core.Visibility, paths []string) (title, body string) {
	client, err := core.Load()
	if err != nil {
		return "Share2Us: not signed in", "Open Share2Us and sign in, then try again."
	}
	ctx, cancel := context.WithTimeout(context.Background(), quickShareTimeout)
	defer cancel()
	var out []shareOutcome
	for _, p := range paths {
		o := shareOutcome{name: filepath.Base(filepath.Clean(p))}
		if hit, err := holdsSecret(p); err != nil {
			o.err = err
		} else if hit {
			o.err = errors.New("it contains a secret (a key or token), so it wasn't uploaded")
		} else {
			res, err := client.ShareLink(ctx, core.LinkRequest{Path: p, Visibility: vis, ZipFolder: true})
			o.link, o.err = res.Link, err
		}
		out = append(out, o)
	}
	return summarize(vis, out, clip.WriteText)
}

// summarize copies the links and words the notification.
func summarize(vis core.Visibility, out []shareOutcome, copyText func(string) error) (title, body string) {
	var links, failed []string
	for _, o := range out {
		if o.err != nil {
			failed = append(failed, o.name+": "+errorText(o.err))
		} else if o.link != "" {
			links = append(links, o.link)
		}
	}
	kind := "Public link"
	if vis == core.OnlyMe {
		kind = "Only-me link"
	}
	var lines []string
	if len(links) > 0 {
		copied := copyText(strings.Join(links, "\n")) == nil
		switch {
		case copied && len(links) == 1:
			title = "Share2Us: " + kind + " copied"
		case copied:
			title = fmt.Sprintf("Share2Us: %d links copied", len(links))
		default:
			title = "Share2Us: shared (couldn't copy the link)"
		}
		if len(links) == 1 {
			lines = append(lines, links[0])
		} else {
			lines = append(lines, fmt.Sprintf("%d files shared.", len(links)))
		}
	} else {
		title = "Share2Us: not shared"
	}
	lines = append(lines, failed...)
	return title, strings.Join(lines, "\n")
}

// holdsSecret scans a file, or each file of a folder, for a high-confidence secret.
func holdsSecret(path string) (bool, error) {
	info, err := os.Stat(path)
	if err != nil {
		return false, err
	}
	if !info.IsDir() {
		return scanOne(path), nil
	}
	n, hit := 0, false
	err = filepath.WalkDir(path, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return nil // unreadable entries are zipped (or fail) like before
		}
		if d.IsDir() {
			if name := d.Name(); p != path && (name == ".git" || name == "node_modules") {
				return filepath.SkipDir
			}
			return nil
		}
		if !d.Type().IsRegular() {
			return nil
		}
		if n++; n > scanMaxFiles {
			return filepath.SkipAll
		}
		if scanOne(p) {
			hit = true
			return filepath.SkipAll
		}
		return nil
	})
	return hit, err
}

func scanOne(path string) bool {
	res, err := clicore.ScanFileForSecrets(path, clicore.SecretScanOptions{})
	return err == nil && res.HasHighConfidenceSecret()
}

// errorText keeps the server's own words for API errors (plan limits and the like).
func errorText(err error) string {
	var api *clicore.APIError
	if errors.As(err, &api) && api.Message != "" {
		return api.Message
	}
	return err.Error()
}
