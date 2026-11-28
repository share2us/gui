// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Hassan Khurram

// Package localserve serves a folder or a file on this machine only (§ZX "Serve on
// localhost"): 127.0.0.1 on a free port, never the LAN (that stays lanshare --serve).
//
// A folder is a static site (index.html, else a file list); a file is served at "/".
// Reads are confined to the folder by os.Root, so a symlink can't reach outside it,
// and only requests addressed to this server's own loopback host are answered, so a
// web page can't read the files through DNS rebinding.
package localserve

import (
	"context"
	"errors"
	"io/fs"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

// Server is one running local server.
type Server struct {
	URL  string
	Path string // what is served
	srv  *http.Server
	root *os.Root
}

// Start serves path on 127.0.0.1 at a free port.
func Start(path string) (*Server, error) {
	path = filepath.Clean(path)
	info, err := os.Stat(path)
	if err != nil {
		return nil, err
	}
	dir, file := path, ""
	if !info.IsDir() {
		dir, file = filepath.Dir(path), filepath.Base(path)
	}
	root, err := os.OpenRoot(dir)
	if err != nil {
		return nil, err
	}
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		_ = root.Close()
		return nil, err
	}
	port := ln.Addr().(*net.TCPAddr).Port
	s := &Server{URL: "http://127.0.0.1:" + strconv.Itoa(port) + "/", Path: path, root: root}
	s.srv = &http.Server{Handler: guard(port, handler(root.FS(), file)), ReadHeaderTimeout: 10 * time.Second}
	go func() { _ = s.srv.Serve(ln) }()
	return s, nil
}

// Stop shuts the server down.
func (s *Server) Stop() error {
	if s == nil {
		return nil
	}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	err := s.srv.Shutdown(ctx)
	return errors.Join(err, s.root.Close())
}

// handler serves fsys; with file set, only that file (at "/" and "/<file>").
func handler(fsys fs.FS, file string) http.Handler {
	if file == "" {
		return http.FileServerFS(fsys)
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/" && strings.TrimPrefix(r.URL.Path, "/") != file {
			http.NotFound(w, r)
			return
		}
		http.ServeFileFS(w, r, fsys, file)
	})
}

// guard answers only GET/HEAD addressed to 127.0.0.1:port or localhost:port, and marks
// every response uncacheable and not sniffable.
func guard(port int, next http.Handler) http.Handler {
	p := strconv.Itoa(port)
	allowed := map[string]bool{"127.0.0.1:" + p: true, "localhost:" + p: true}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !allowed[strings.ToLower(r.Host)] {
			http.Error(w, "this server only answers on its own local address", http.StatusForbidden)
			return
		}
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			http.Error(w, "read only", http.StatusMethodNotAllowed)
			return
		}
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		next.ServeHTTP(w, r)
	})
}
