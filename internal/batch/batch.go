// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Hassan Khurram

// Package batch gathers the files of one right-click into one quick share (§ZX).
// Explorer starts one process per selected file; the first to start becomes the
// leader and, for a moment, collects the paths the others hand over, so the user gets
// one upload batch, one clipboard and one notification instead of one per file.
//
// Only processes of the same user can join: the leader writes a random token to a
// 0600 file in the user's config folder and a follower must present it.
package batch

import (
	"bufio"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"net"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// Port is the leader's loopback port (the tray's singleton lock is 47829).
const Port = 47831

const (
	quiet   = 800 * time.Millisecond // wait this long after the last arrival
	maxWait = 3 * time.Second        // and never longer than this in total
)

// Gather returns the paths this process must handle: its own plus any handed over
// (leader), or nil when another process took them (follower). mode keeps different
// actions apart: a follower with another mode handles its own paths.
func Gather(mode string, paths []string) []string {
	return gather(mode, paths, Port, tokenPath())
}

func gather(mode string, paths []string, port int, tokFile string) []string {
	addr := net.JoinHostPort("127.0.0.1", itoa(port))
	ln, err := net.Listen("tcp", addr)
	if err != nil {
		if handOver(addr, tokFile, mode, paths) {
			return nil
		}
		return paths // no leader to join: do it alone
	}
	defer ln.Close()
	token, err := writeToken(tokFile)
	if err != nil {
		return paths
	}
	defer os.Remove(tokFile)
	all := append([]string(nil), paths...)
	start := time.Now()
	deadline := start.Add(quiet)
	tcp := ln.(*net.TCPListener)
	for {
		if time.Now().After(deadline) {
			return all
		}
		_ = tcp.SetDeadline(deadline)
		conn, err := tcp.Accept()
		if err != nil {
			return all // the quiet window ended
		}
		if got, ok := receive(conn, token, mode); ok {
			all = append(all, got...)
			deadline = time.Now().Add(quiet)
			if max := start.Add(maxWait); deadline.After(max) {
				deadline = max
			}
		}
	}
}

// receive reads "token\nmode\npath\n...\n\n" and answers "ok" or "no".
func receive(conn net.Conn, token, mode string) ([]string, bool) {
	defer conn.Close()
	_ = conn.SetDeadline(time.Now().Add(time.Second))
	r := bufio.NewReader(conn)
	var lines []string
	for len(lines) < 1002 {
		line, err := r.ReadString('\n')
		line = strings.TrimRight(line, "\r\n")
		if err != nil || line == "" {
			break
		}
		lines = append(lines, line)
	}
	if len(lines) < 3 || lines[0] != token || lines[1] != mode {
		_, _ = conn.Write([]byte("no\n"))
		return nil, false
	}
	_, _ = conn.Write([]byte("ok\n"))
	return lines[2:], true
}

func handOver(addr, tokFile, mode string, paths []string) bool {
	token, err := os.ReadFile(tokFile)
	if err != nil {
		// The leader may not have written it yet: give it a moment.
		time.Sleep(150 * time.Millisecond)
		if token, err = os.ReadFile(tokFile); err != nil {
			return false
		}
	}
	conn, err := net.DialTimeout("tcp", addr, 300*time.Millisecond)
	if err != nil {
		return false
	}
	defer conn.Close()
	_ = conn.SetDeadline(time.Now().Add(time.Second))
	msg := strings.TrimSpace(string(token)) + "\n" + mode + "\n" + strings.Join(paths, "\n") + "\n\n"
	if _, err := conn.Write([]byte(msg)); err != nil {
		return false
	}
	reply, err := bufio.NewReader(conn).ReadString('\n')
	return err == nil && strings.TrimSpace(reply) == "ok"
}

func writeToken(path string) (string, error) {
	b := make([]byte, 24)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	tok := hex.EncodeToString(b)
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return "", err
	}
	_ = os.Remove(path)
	f, err := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
	if err != nil {
		return "", err
	}
	defer f.Close()
	if _, err := f.WriteString(tok); err != nil {
		return "", errors.Join(err, os.Remove(path))
	}
	return tok, nil
}

func tokenPath() string {
	dir, err := os.UserConfigDir()
	if err != nil {
		dir = os.TempDir()
	}
	return filepath.Join(dir, "share2us", "quickshare.token")
}

func itoa(n int) string {
	const digits = "0123456789"
	if n == 0 {
		return "0"
	}
	var b []byte
	for n > 0 {
		b = append([]byte{digits[n%10]}, b...)
		n /= 10
	}
	return string(b)
}
