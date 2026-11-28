// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Hassan Khurram

package batch

import (
	"net"
	"path/filepath"
	"sort"
	"sync"
	"testing"
	"time"
)

func freePort(t *testing.T) int {
	t.Helper()
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer l.Close()
	return l.Addr().(*net.TCPAddr).Port
}

// Three processes of one right-click: one leader collects every path; the others hand
// theirs over. A follower with another action keeps its own path.
func TestGatherOneBatch(t *testing.T) {
	port, tok := freePort(t), filepath.Join(t.TempDir(), "tok")
	var mu sync.Mutex
	var results [][]string
	var wg sync.WaitGroup
	run := func(mode, path string, delay time.Duration) {
		defer wg.Done()
		time.Sleep(delay)
		got := gather(mode, []string{path}, port, tok)
		mu.Lock()
		results = append(results, got)
		mu.Unlock()
	}
	wg.Add(4)
	go run("public", "/a", 0)
	go run("public", "/b", 200*time.Millisecond)
	go run("public", "/c", 400*time.Millisecond)
	go run("only-me", "/d", 300*time.Millisecond)
	wg.Wait()

	var leader []string
	var others int
	for _, r := range results {
		switch {
		case len(r) == 3:
			leader = r
		case len(r) == 1 && r[0] == "/d":
			others++
		case r == nil:
		default:
			t.Fatalf("unexpected result %v (all %v)", r, results)
		}
	}
	sort.Strings(leader)
	if len(leader) != 3 || leader[0] != "/a" || leader[2] != "/c" || others != 1 {
		t.Fatalf("results = %v", results)
	}
}

// Without the token file nobody can hand paths to a leader.
func TestGatherNeedsToken(t *testing.T) {
	port, tok := freePort(t), filepath.Join(t.TempDir(), "tok")
	done := make(chan []string)
	go func() { done <- gather("public", []string{"/a"}, port, tok) }()
	time.Sleep(100 * time.Millisecond)
	if handOver(net.JoinHostPort("127.0.0.1", itoa(port)), filepath.Join(t.TempDir(), "wrong"), "public", []string{"/etc/passwd"}) {
		t.Fatal("handed over without the token")
	}
	if got := <-done; len(got) != 1 || got[0] != "/a" {
		t.Fatalf("leader got %v", got)
	}
}
