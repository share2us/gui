// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Hassan Khurram

// Package secrets scans files and folders for credentials before they leave the
// machine (§ZX): quick share refuses a high-confidence hit, and "Scan for secrets"
// lists every finding, redacted. Values are never returned, only where and what kind.
package secrets

import (
	"io/fs"
	"os"
	"path/filepath"

	clicore "github.com/share2us/cli-core"
)

// MaxFiles bounds a folder walk; a bigger folder is reported as truncated.
const MaxFiles = 5000

// Finding is one redacted hit.
type Finding struct {
	Path        string `json:"path"`
	Line        int    `json:"line"`
	Rule        string `json:"rule"`
	Description string `json:"description"`
	Redacted    string `json:"redacted"`
	High        bool   `json:"high"` // high-confidence: quick share refuses it
}

// Result is what a scan found.
type Result struct {
	Files     int       `json:"files"`     // files scanned
	Skipped   int       `json:"skipped"`   // binary, unreadable or too big to scan fully
	Truncated bool      `json:"truncated"` // stopped at MaxFiles
	Findings  []Finding `json:"findings"`
}

// Scan scans each path (folders recursively, skipping .git and node_modules). With
// stopAtHigh it returns at the first high-confidence finding.
func Scan(paths []string, stopAtHigh bool) (Result, error) {
	res := Result{Findings: []Finding{}}
	for _, root := range paths {
		info, err := os.Stat(root)
		if err != nil {
			return res, err
		}
		if !info.IsDir() {
			if scanFile(root, &res) && stopAtHigh {
				return res, nil
			}
			continue
		}
		stop := false
		err = filepath.WalkDir(root, func(p string, d fs.DirEntry, err error) error {
			if err != nil {
				res.Skipped++
				return nil
			}
			if d.IsDir() {
				if name := d.Name(); p != root && (name == ".git" || name == "node_modules") {
					return filepath.SkipDir
				}
				return nil
			}
			if !d.Type().IsRegular() {
				return nil
			}
			if res.Files >= MaxFiles {
				res.Truncated = true
				return filepath.SkipAll
			}
			if scanFile(p, &res) && stopAtHigh {
				stop = true
				return filepath.SkipAll
			}
			return nil
		})
		if err != nil {
			return res, err
		}
		if stop {
			return res, nil
		}
	}
	return res, nil
}

// HasHighConfidence reports whether path (a file or folder) holds a high-confidence secret.
func HasHighConfidence(path string) (bool, error) {
	res, err := Scan([]string{path}, true)
	if err != nil {
		return false, err
	}
	for _, f := range res.Findings {
		if f.High {
			return true, nil
		}
	}
	return false, nil
}

// scanFile adds path's findings and reports whether one was high-confidence.
func scanFile(path string, res *Result) bool {
	res.Files++
	r, err := clicore.ScanFileForSecrets(path, clicore.SecretScanOptions{})
	if err != nil || r.Skipped {
		res.Skipped++
		return false
	}
	if r.Truncated {
		res.Skipped++ // partly scanned
	}
	high := false
	for _, f := range r.Findings {
		res.Findings = append(res.Findings, Finding{Path: path, Line: f.Line, Rule: f.RuleID,
			Description: f.Description, Redacted: f.Redacted, High: f.HighConfidence})
		high = high || f.HighConfidence
	}
	return high
}
