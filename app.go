// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Hassan Khurram

package main

import (
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	neturl "net/url"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/gen2brain/beeep"
	"github.com/share2us/cli-core/lanid"
	"github.com/share2us/cli-core/lanshare"
	"github.com/share2us/gui/internal/alias"
	"github.com/share2us/gui/internal/autostart"
	"github.com/share2us/gui/internal/clip"
	"github.com/share2us/gui/internal/core"
	"github.com/share2us/gui/internal/incoming"
	"github.com/share2us/gui/internal/knownpeers"
	"github.com/share2us/gui/internal/lan"
	"github.com/share2us/gui/internal/localserve"
	"github.com/share2us/gui/internal/netprofile"
	"github.com/share2us/gui/internal/prefs"
	"github.com/share2us/gui/internal/receiver"
	"github.com/share2us/gui/internal/secrets"
	"github.com/share2us/gui/internal/shell"
	"github.com/share2us/gui/internal/update"

	clicore "github.com/share2us/cli-core"
	wailsRuntime "github.com/wailsapp/wails/v2/pkg/runtime"
)

// App is the Wails-bound backend. Every exported method is callable from the
// frontend modal; the heavy lifting lives in internal/core so it stays testable
// off Windows.
type App struct {
	ctx context.Context

	// pending holds the file/folder paths passed on the command line by the
	// Explorer "Share" verb (share2us-windows.exe share "<path>" ...).
	pending []string
	intent  string // startIntent: "email", "scan", "serve" or ""
	serveMu sync.Mutex
	served  *localserve.Server // "Serve on localhost" (§ZX), while running

	// chosen records the paths the user actually picked, so a binding cannot be
	// asked to act on an arbitrary file (§AJ #26).
	chosen pathVault

	mu     sync.Mutex
	client *core.Client // lazily loaded from the saved credential

	loginMu sync.Mutex
	login   *core.LoginSession // an in-progress device-code login

	lanMu   sync.Mutex
	lanRecv *lan.Receiver // an active one-shot local-network receiver, if any

	discMu       sync.Mutex
	knownHosts   map[string]bool      // addresses seen as devices, for the cheap re-probe
	lastDeepScan time.Time            // when the subnet was last swept
	discRecv     *lan.Receiver        // persistent discoverable serve loop, if on
	discoverable bool                 // whether we are advertising + serving
	reqs         map[string]chan bool // pending approval prompts, by id
	reqSeq       uint64
	pendingByIP  map[string]int       // in-flight approval prompts per source IP
	pendingTotal int                  // in-flight approval prompts overall
	cooldown     map[string]time.Time // per-IP auto-reject-until after a decline

	bcMu        sync.Mutex
	broadcaster *lan.Broadcaster      // active broadcast, if any
	bcName      string                // broadcast file name
	bcSize      int64                 // broadcast file size
	bcAccess    string                // all | trusted | approve
	bcActive    map[string]lan.BcConn // downloads in progress, keyed by peer IP
	bcDone      []lan.BcConn          // completed downloads

	xferMu    sync.Mutex
	xferSeq   uint64
	sendXfers map[string]*sendXfer  // active/paused outgoing sends, by transfer id
	recvXfers map[string]func(bool) // per-incoming-transfer cancel(keepPartial), by id

	// emit, when set (tests), replaces wailsRuntime.EventsEmit so the transfer
	// state machine can be exercised without a live Wails frontend.
	emit func(event string, data map[string]any)
}

// sendXfer tracks a controllable outgoing send so the UI can pause, resume, or
// cancel it. paths holds what is left to send (shrinks as files complete), so a
// resume continues the batch rather than restarting it. state distinguishes a
// deliberate pause/cancel from a real failure when the send loop unwinds.
type sendXfer struct {
	cancel   context.CancelFunc
	paths    []string
	dest     string
	password string
	state    string // "" active, "paused", "cancelled"
}

// Approval anti-spam limits (a peer must not be able to flood the receiver).
const (
	maxPendingPerIP   = 1
	maxPendingTotal   = 3
	declineCooldown   = 30 * time.Second
	approvalWaitLimit = 60 * time.Second
)

// NewApp constructs the app with the paths selected in Explorer (may be empty).
// startIntent is what the window opens on when started from a right-click verb other
// than Open (§ZX): "email" (the Share dialog, email field focused) or "scan".
var startIntent string

func NewApp(pending []string) *App {
	a := &App{pending: pending, intent: startIntent}
	// The Explorer "Share" verb hands these to us from the OS: the user chose
	// them in the shell (§AJ #26).
	a.chosen.allow(pending...)
	return a
}

func (a *App) startup(ctx context.Context) {
	a.ctx = ctx
	// Announce this build's version on every LAN advert, so a peer can see which
	// version is on the other end before sending.
	lan.SetAppVersion(buildVersion)
	// Native file drop: forward dropped file paths to the modal.
	wailsRuntime.OnFileDrop(ctx, func(_, _ int, paths []string) {
		if len(paths) > 0 {
			a.chosen.allow(paths...) // a native drop is the user choosing (§AJ #26)
			wailsRuntime.EventsEmit(ctx, "files-dropped", paths)
		}
	})
	go cleanupOldTemps() // remove staged paste/update temp dirs left by prior runs
	a.refreshWindowTitle()
	// Honour what the user last chose. Without this the app came up invisible
	// every time, which is indistinguishable from the feature being broken — and
	// is what the installer's "Receive files sent to this device" promised.
	if prefs.Load().Discoverable {
		go func() {
			if err := a.SetDiscoverable(true); err != nil {
				wailsRuntime.EventsEmit(a.ctx, "lan-discoverable", map[string]any{"error": err.Error()})
			}
		}()
	}
	go func() {
		// Arrivals nobody filed do not live forever. The count is announced
		// rather than the files vanishing quietly, because a file someone sent
		// you disappearing without a word is worse than the clutter it saves.
		if n := incoming.Sweep(7 * 24 * time.Hour); n > 0 {
			a.notifyArrival(
				fmt.Sprintf("%d unsaved file%s removed", n, map[bool]string{true: "", false: "s"}[n == 1]),
				"They had been waiting over a week. Save them sooner to keep them.",
			)
			wailsRuntime.EventsEmit(a.ctx, "incoming-changed", nil)
		}
	}()
}

// cleanupOldTemps best-effort removes leftover Share2Us temp dirs (staged pastes
// and downloaded updates) from previous runs. It only ever touches our own
// prefixed dirs, and the current run's files are created after startup, so they
// are never affected.
func cleanupOldTemps() {
	entries, err := os.ReadDir(os.TempDir())
	if err != nil {
		return
	}
	for _, e := range entries {
		if e.IsDir() && (strings.HasPrefix(e.Name(), "share2us-paste-") || strings.HasPrefix(e.Name(), "share2us-update-")) {
			_ = os.RemoveAll(filepath.Join(os.TempDir(), e.Name()))
		}
	}
}

// maxPasteBytes caps clipboard content written to a temp file.
const maxPasteBytes = 64 << 20 // 64 MiB

// AddPasted writes base64-encoded clipboard content (an image or text pasted into
// the window) to a uniquely-named temp file and returns its path, so it can be
// shared like any other file. ext is the extension without the dot (png/txt/md).
func (a *App) AddPasted(ext, dataB64 string) (string, error) {
	raw, err := base64.StdEncoding.DecodeString(dataB64)
	if err != nil {
		return "", errors.New("could not read clipboard content")
	}
	if len(raw) == 0 {
		return "", errors.New("clipboard is empty")
	}
	if len(raw) > maxPasteBytes {
		return "", errors.New("clipboard content is too large")
	}
	return a.writeTempShare(raw, ext)
}

// ClipboardSuggestion reports shareable content currently on the OS clipboard so
// the UI can offer a one-click chip. Kind is "none" when there is nothing
// shareable (or on platforms without a backend clipboard read).
func (a *App) ClipboardSuggestion() clip.Suggestion {
	s, err := clip.Peek()
	if err != nil {
		return clip.Suggestion{Kind: "none"}
	}
	return s
}

// AddClipboard stages the current clipboard content of kind ("image"|"text") to
// a temp file and returns its path, so a copied screenshot or snippet can be
// shared with one click.
func (a *App) AddClipboard(kind string) (string, error) {
	raw, ext, err := clip.Read(kind)
	if err != nil {
		return "", err
	}
	if len(raw) == 0 {
		return "", errors.New("clipboard is empty")
	}
	if len(raw) > maxPasteBytes {
		return "", errors.New("clipboard content is too large")
	}
	return a.writeTempShare(raw, ext)
}

// writeTempShare writes raw to a uniquely-named temp file (ext without the dot),
// permits it, and returns its path. Shared by the browser paste path and the
// clipboard read.
//
// It is a METHOD, and the reason is the bug it fixes. Clipboard
// content arrives by two doors -- AddPasted (Ctrl+V) and AddClipboard (the
// "Share copied text" chip) -- and both wrote a temp file and handed back its
// path without telling the path vault. Share then refused that path as one the
// user never picked (§AJ #26), so pasting looked like nothing happened: the file
// existed, the UI listed it, and the share silently would not go.
//
// Vouching HERE rather than at each caller is deliberate. Every other path
// source does it at the call site and two of them were simply missed; a third
// door would have been missed the same way. Writing the file and permitting it
// are now one operation, because for clipboard content they are the same event:
// we created this file from what the user themselves put on the clipboard, which
// is as much "the user chose it" as a drop or a file picker.
func (a *App) writeTempShare(raw []byte, ext string) (string, error) {
	path, err := writeTempShareFile(raw, ext)
	if err != nil {
		return "", err
	}
	a.chosen.allow(path)
	return path, nil
}

func writeTempShareFile(raw []byte, ext string) (string, error) {
	dir, err := os.MkdirTemp("", "share2us-paste-")
	if err != nil {
		return "", err
	}
	name := "pasted-" + time.Now().Format("20060102-150405") + sanitizeExt(ext)
	path := filepath.Join(dir, name)
	if err := os.WriteFile(path, raw, 0o600); err != nil {
		return "", err
	}
	return path, nil
}

// sanitizeExt returns a safe ".ext" (default .bin) from a caller-supplied hint.
func sanitizeExt(ext string) string {
	switch ext {
	case "png", "jpg", "jpeg", "gif", "webp", "bmp", "txt", "md", "csv", "json", "log":
		return "." + ext
	default:
		return ".bin"
	}
}

// clientOrErr lazily loads the authenticated client from the saved login.
func (a *App) clientOrErr() (*core.Client, error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.client != nil {
		return a.client, nil
	}
	c, err := core.Load()
	if err != nil {
		return nil, err
	}
	// The desktop app is the one caller that CAN ask, so it is the one that does.
	// Anything without a window leaves this nil and uploads without a prompt,
	// because a question nobody can answer must never block a transfer.
	c.ConfirmCloud = a.promptCloudFallback
	a.client = c
	return c, nil
}

// Status is what the modal asks for first: what can this session do right now?
type Status struct {
	LoggedIn         bool   `json:"loggedIn"`
	HasCredential    bool   `json:"hasCredential"`
	Email            string `json:"email"`
	IsAPIToken       bool   `json:"isApiToken"`
	CanReceive       bool   `json:"canReceive"`
	ShellInstalled   bool   `json:"shellInstalled"`
	AutostartEnabled bool   `json:"autostartEnabled"`
	Discoverable     bool   `json:"discoverable"`
	Alerts           bool   `json:"alerts"`
}

// Status reports login and capability state for the UI.
func (a *App) Status() Status {
	s := Status{
		ShellInstalled:   shell.Installed(),
		AutostartEnabled: autostart.Enabled(),
		Alerts:           !prefs.Load().AlertsMuted,
	}
	a.discMu.Lock()
	s.Discoverable = a.discoverable
	a.discMu.Unlock()
	// Independent of LoggedIn: a credential may exist on disk yet be unusable or
	// server-revoked. The UI keeps "Log out" available whenever one is present so
	// a broken login can always be cleared (see core.CredentialPresent).
	s.HasCredential = core.CredentialPresent()
	c, err := a.clientOrErr()
	if err != nil {
		return s
	}
	s.LoggedIn = true
	s.Email = c.Email()
	s.IsAPIToken = c.IsAPIToken()
	s.CanReceive = c.HasDeviceKey()
	return s
}

// SetAutostart enables/disables launching the background receiver at login.
func (a *App) SetAutostart(on bool) error {
	if on {
		return autostart.Enable("")
	}
	return autostart.Disable()
}

// SetShellIntegration adds/removes the file-manager right-click entry.
func (a *App) SetShellIntegration(on bool) error {
	if on {
		return shell.Install("")
	}
	return shell.Uninstall()
}

// PendingPaths returns the paths Explorer passed to the Share verb.
func (a *App) PendingPaths() []string { return a.pending }

// StartIntent says which right-click task opened the window: "email", "scan" or "".
func (a *App) StartIntent() string { return a.intent }

// ServeInfo describes the running local server.
type ServeInfo struct {
	URL  string `json:"url"`
	Path string `json:"path"`
}

// StartServe serves a chosen path on 127.0.0.1 and opens it in the browser (§ZX "Serve
// on localhost"). One server at a time; it stops with StopServe or when the app quits.
func (a *App) StartServe(path string) (ServeInfo, error) {
	if err := a.chosen.check([]string{path}); err != nil {
		return ServeInfo{}, err
	}
	a.serveMu.Lock()
	defer a.serveMu.Unlock()
	if a.served != nil {
		_ = a.served.Stop()
		a.served = nil
	}
	s, err := localserve.Start(path)
	if err != nil {
		return ServeInfo{}, err
	}
	a.served = s
	if a.ctx != nil {
		wailsRuntime.BrowserOpenURL(a.ctx, s.URL)
	}
	return ServeInfo{URL: s.URL, Path: s.Path}, nil
}

// StopServe stops the local server, if one is running.
func (a *App) StopServe() error {
	a.serveMu.Lock()
	defer a.serveMu.Unlock()
	err := a.served.Stop()
	a.served = nil
	return err
}

// OpenServed opens the running local server in the browser again.
func (a *App) OpenServed() {
	a.serveMu.Lock()
	defer a.serveMu.Unlock()
	if a.served != nil && a.ctx != nil {
		wailsRuntime.BrowserOpenURL(a.ctx, a.served.URL)
	}
}

// ScanSecrets scans the chosen paths for credentials, with no upload (§ZX "Scan for
// secrets"). Findings are redacted; only paths the user picked can be scanned.
func (a *App) ScanSecrets(paths []string) (secrets.Result, error) {
	if err := a.chosen.check(paths); err != nil {
		return secrets.Result{}, err
	}
	return secrets.Scan(paths, false)
}

// PickFiles opens the native file picker and returns the selected paths (empty if
// the user cancels). Backs the "Choose files" button so sharing works without
// drag-and-drop.
func (a *App) PickFiles() ([]string, error) {
	paths, err := wailsRuntime.OpenMultipleFilesDialog(a.ctx, wailsRuntime.OpenDialogOptions{
		Title: "Choose files to share",
	})
	if err != nil {
		return nil, err
	}
	a.chosen.allow(paths...)
	return paths, nil
}

// ListDevices returns the account's own devices for the "send to device" picker.
func (a *App) ListDevices() ([]core.Device, error) {
	c, err := a.clientOrErr()
	if err != nil {
		return nil, err
	}
	return c.Devices(a.ctx)
}

// ShareRequest is the modal's submit payload. Target selects the destination:
// "public" | "private" | "only-me" | "device" | "contact".
type ShareRequest struct {
	Paths      []string `json:"paths"`
	Target     string   `json:"target"`
	Recipients []string `json:"recipients"`
	Email      string   `json:"email"`
	DeviceID   string   `json:"deviceId"`
	DevicePub  string   `json:"devicePub"`
	// Devices carries a multi-device send. DeviceID/DevicePub stay for the single
	// case so nothing that speaks the old shape breaks.
	Devices      []core.DeviceTarget `json:"devices"`
	Password     string              `json:"password"`
	OneTime      bool                `json:"oneTime"`
	Expires      string              `json:"expires"`
	Keep         bool                `json:"keep"`
	AllowReshare bool                `json:"allowReshare"`
	Note         string              `json:"note"`
}

// ShareOutcome is one path's result (the modal renders a row per path).
type ShareOutcome struct {
	Path     string `json:"path"`
	OK       bool   `json:"ok"`
	Link     string `json:"link,omitempty"`
	PublicID string `json:"publicId,omitempty"`
	Error    string `json:"error,omitempty"`
}

// Share dispatches each path to the chosen destination and returns per-path
// outcomes. Errors are captured per row so one failure does not abort the rest.
func (a *App) Share(req ShareRequest) []ShareOutcome {
	if err := a.chosen.check(req.Paths); err != nil {
		return failAll(req.Paths, err)
	}
	c, err := a.clientOrErr()
	if err != nil {
		return failAll(req.Paths, err)
	}
	outcomes := make([]ShareOutcome, 0, len(req.Paths))
	for _, p := range req.Paths {
		outcomes = append(outcomes, a.shareOne(c, req, p))
	}
	return outcomes
}

func (a *App) shareOne(c *core.Client, req ShareRequest, path string) ShareOutcome {
	var (
		res core.Result
		err error
	)
	switch req.Target {
	case "public", "private", "only-me":
		vis := core.Public
		switch req.Target {
		case "private":
			vis = core.Private
		case "only-me":
			vis = core.OnlyMe
		}
		var allow *bool
		if vis == core.Private && req.AllowReshare {
			allow = &req.AllowReshare
		}
		// "Only me" has no recipients by definition; never forward any the modal
		// may still be holding from a switch between destinations.
		recipients := req.Recipients
		if vis == core.OnlyMe {
			recipients = nil
		}
		res, err = c.ShareLink(a.ctx, core.LinkRequest{
			Path:         path,
			Visibility:   vis,
			Recipients:   recipients,
			Password:     req.Password,
			OneTime:      req.OneTime,
			Expires:      req.Expires,
			Keep:         req.Keep,
			AllowReshare: allow,
			Note:         req.Note,
		})
	case "device":
		targets := req.Devices
		if len(targets) == 0 && req.DeviceID != "" {
			targets = []core.DeviceTarget{{SessionID: req.DeviceID, PublicKey: req.DevicePub}}
		}
		res, err = c.SendToDevices(a.ctx, path, targets)
	case "contact":
		res, err = c.SendToContact(a.ctx, path, req.Email)
	default:
		return ShareOutcome{Path: path, Error: "unknown target: " + req.Target}
	}
	if err != nil {
		return ShareOutcome{Path: path, Error: err.Error()}
	}
	// Record the share in the activity log (metadata only). Cloud link shares
	// keep the URL so the home feed can re-copy it.
	var sz int64
	if fi, serr := os.Stat(path); serr == nil {
		sz = fi.Size()
	}
	switch req.Target {
	case "public":
		lanid.ActivityAppend(lanid.ActivityEntry{Kind: "link", Name: filepath.Base(path), Size: sz, Peer: "public link", Link: res.Link})
	case "private":
		lanid.ActivityAppend(lanid.ActivityEntry{Kind: "link", Name: filepath.Base(path), Size: sz, Peer: "private link", Link: res.Link})
	case "only-me":
		lanid.ActivityAppend(lanid.ActivityEntry{Kind: "link", Name: filepath.Base(path), Size: sz, Peer: "only me", Link: res.Link})
	case "device", "contact":
		lanid.ActivityAppend(lanid.ActivityEntry{Kind: "sent", Name: filepath.Base(path), Size: sz, Peer: firstNonEmptyStr(req.Email, "a device")})
	}
	return ShareOutcome{Path: path, OK: true, Link: res.Link, PublicID: res.PublicID}
}

// ---- Local network (LAN, account-free / guest) ------------------------------

// LanSend streams each path directly to a nearby receiver over the local network
// (no account, end-to-end encrypted). dest is the receiver's code (an s2u://
// pairing string) or a plain host / host:port; password is used only when the
// sendOneFn is the LAN send, indirected so tests can drive the pause/resume/cancel
// state machine without a real transfer.
var sendOneFn = lan.SendOne

// emitEvent posts a Wails event, or routes through a.emit when a test installed one.
func (a *App) emitEvent(event string, data map[string]any) {
	if a.emit != nil {
		a.emit(event, data)
		return
	}
	wailsRuntime.EventsEmit(a.ctx, event, data)
}

// progressThrottle limits how often a transfer's progress reaches the UI.
// lanshare calls OnProgress on every read (thousands of times for a large file),
// which would flood the Wails event bridge; this caps emits to ~12/sec per
// transfer while always letting the final (done==total) frame through so the bar
// still reaches 100%. A drop in `done` means a new transfer began (Serve reuses
// one callback across transfers), which forces the next frame out immediately.
type progressThrottle struct {
	last     time.Time
	lastDone int64
}

func (p *progressThrottle) ok(done, total int64) bool {
	now := time.Now()
	if done < p.lastDone {
		p.last = time.Time{} // new transfer: do not throttle its first frame
	}
	p.lastDone = done
	if total > 0 && done >= total {
		p.last = now
		return true
	}
	if now.Sub(p.last) < 80*time.Millisecond {
		return false
	}
	p.last = now
	return true
}

// code does not already carry one. Progress is emitted as "lan-send-progress",
// each carrying the transfer "id" so the UI can pause/resume/cancel it, and a
// "lan-send-ended" event per file reports how it finished (done / paused /
// cancelled / interrupted / failed).
func (a *App) LanSend(paths []string, dest, password string) []ShareOutcome {
	if err := a.chosen.check(paths); err != nil {
		return failAll(paths, err)
	}
	dest = strings.TrimSpace(dest)
	if dest == "" {
		return failAll(paths, errors.New("enter the receiver's address"))
	}
	a.xferMu.Lock()
	a.xferSeq++
	id := fmt.Sprintf("send-%d", a.xferSeq)
	tctx, cancel := context.WithCancel(a.ctx)
	if a.sendXfers == nil {
		a.sendXfers = map[string]*sendXfer{}
	}
	a.sendXfers[id] = &sendXfer{cancel: cancel, paths: append([]string{}, paths...), dest: dest, password: password}
	a.xferMu.Unlock()
	return a.runSend(tctx, id, paths, dest, password)
}

// runSend sends each path under the transfer's cancellable context, emitting
// progress and a terminal "lan-send-ended" per file. It is shared by LanSend and
// ResumeSend. It stops the batch on a pause/cancel (leaving the rest to a resume)
// and records the still-unsent paths on the registry entry so a resume continues
// where it stopped.
func (a *App) runSend(tctx context.Context, id string, paths []string, dest, password string) []ShareOutcome {
	out := make([]ShareOutcome, 0, len(paths))
	for i, p := range paths {
		path := p
		// Record what is left (this file included) so a resume continues the batch.
		a.xferMu.Lock()
		if x := a.sendXfers[id]; x != nil {
			x.paths = append([]string{}, paths[i:]...)
		}
		a.xferMu.Unlock()

		var sent int64
		pt := &progressThrottle{}
		err := sendOneFn(tctx, path, dest, password, func(s, total int64) {
			sent = s
			if !pt.ok(s, total) {
				return
			}
			a.emitEvent("lan-send-progress", map[string]any{
				"id": id, "path": path, "name": filepath.Base(path), "sent": s, "total": total,
			})
		})
		status := a.classifySend(id, err, sent)
		a.emitEvent("lan-send-ended", map[string]any{
			"id": id, "path": path, "name": filepath.Base(path), "status": status,
			"error": errText(err),
		})
		if err == nil {
			out = append(out, ShareOutcome{Path: path, OK: true})
			var sz int64
			if fi, serr := os.Stat(path); serr == nil {
				sz = fi.Size()
			}
			lanid.ActivityAppend(lanid.ActivityEntry{Kind: "sent", Name: filepath.Base(path), Size: sz})
		} else {
			out = append(out, ShareOutcome{Path: path, Error: err.Error()})
		}
		// A cancel ends the transfer: drop it so a late control is a no-op and the
		// registry does not leak. A pause keeps the entry so a resume can find it.
		if status == "cancelled" {
			a.xferMu.Lock()
			delete(a.sendXfers, id)
			a.xferMu.Unlock()
			return out
		}
		if status == "paused" {
			return out
		}
	}
	// Batch finished (or failed outright): drop it from the registry.
	a.xferMu.Lock()
	delete(a.sendXfers, id)
	a.xferMu.Unlock()
	return out
}

// classifySend turns a SendOne result into a terminal status, distinguishing a
// user pause/cancel (registry state) from a genuine failure, and a resumable
// interruption (bytes moved) from a dead-on-arrival one.
func (a *App) classifySend(id string, err error, sent int64) string {
	if err == nil {
		return "done"
	}
	a.xferMu.Lock()
	state := ""
	if x := a.sendXfers[id]; x != nil {
		state = x.state
	}
	a.xferMu.Unlock()
	switch {
	case state == "paused":
		return "paused"
	case state == "cancelled":
		return "cancelled"
	case sent > 0:
		return "interrupted" // link dropped or receiver paused: resumable
	default:
		return "failed"
	}
}

// PauseSend stops an outgoing transfer but keeps its place: the receiver keeps the
// partial and ResumeSend continues from there.
func (a *App) PauseSend(id string) {
	a.xferMu.Lock()
	x := a.sendXfers[id]
	if x != nil {
		x.state = "paused"
		x.cancel()
	}
	a.xferMu.Unlock()
}

// CancelSend aborts an outgoing transfer and forgets it.
func (a *App) CancelSend(id string) {
	a.xferMu.Lock()
	x := a.sendXfers[id]
	if x != nil {
		x.state = "cancelled"
		x.cancel()
	}
	a.xferMu.Unlock()
}

// ResumeSend continues a paused outgoing transfer from where it stopped.
func (a *App) ResumeSend(id string) {
	a.xferMu.Lock()
	x := a.sendXfers[id]
	if x == nil {
		a.xferMu.Unlock()
		return
	}
	paths, dest, password := append([]string{}, x.paths...), x.dest, x.password
	tctx, cancel := context.WithCancel(a.ctx)
	x.cancel = cancel
	x.state = ""
	a.xferMu.Unlock()
	go a.runSend(tctx, id, paths, dest, password)
}

// PauseIncoming stops an incoming transfer but keeps its partial, so the sender
// can resume it. CancelIncoming stops it and discards the partial.
func (a *App) PauseIncoming(id string)  { a.cancelIncoming(id, true) }
func (a *App) CancelIncoming(id string) { a.cancelIncoming(id, false) }

func (a *App) cancelIncoming(id string, keepPartial bool) {
	a.xferMu.Lock()
	cancel := a.recvXfers[id]
	delete(a.recvXfers, id)
	a.xferMu.Unlock()
	if cancel != nil {
		cancel(keepPartial)
	}
}

// errText is the error string, or "" for nil, for event payloads.
func errText(err error) string {
	if err == nil {
		return ""
	}
	return err.Error()
}

// LanStartReceive opens a background receiver and returns the details a sender
// needs (address, passphrase, one-paste code). It emits "lan-recv-progress" as
// bytes arrive and "lan-recv-done" ({name,path,bytes,from} or {error}) when a
// file lands or the receiver stops. Receiving lands files in Downloads.
func (a *App) LanStartReceive() (lan.Listen, error) {
	a.lanMu.Lock()
	if a.lanRecv != nil {
		a.lanRecv.Stop()
	}
	a.lanMu.Unlock()

	ready := make(chan lan.Listen, 1)
	errc := make(chan error, 1)
	rpt := &progressThrottle{}
	r := lan.StartReceive(a.ctx, stageDir(),
		func(l lan.Listen) {
			select {
			case ready <- l:
			default:
			}
		},
		func(rec, total int64) {
			if !rpt.ok(rec, total) {
				return
			}
			wailsRuntime.EventsEmit(a.ctx, "lan-recv-progress", map[string]any{"received": rec, "total": total})
		},
		func(res *lan.Result, err error) {
			if err != nil {
				select {
				case errc <- err: // surfaces a pre-listen failure to the caller
				default:
				}
				wailsRuntime.EventsEmit(a.ctx, "lan-recv-done", map[string]any{"error": err.Error()})
				return
			}
			wailsRuntime.EventsEmit(a.ctx, "lan-recv-done", map[string]any{
				"name": res.Name, "path": res.Path, "bytes": res.Bytes, "from": res.From,
			})
			a.alert("Received", res.Name+" from "+res.From)
		})
	a.lanMu.Lock()
	a.lanRecv = r
	a.lanMu.Unlock()

	select {
	case l := <-ready:
		return l, nil
	case e := <-errc:
		return lan.Listen{}, e
	case <-time.After(8 * time.Second):
		r.Stop()
		return lan.Listen{}, errors.New("could not start the local receiver (is the port free?)")
	}
}

// LanStopReceive cancels an active local-network receiver.
func (a *App) LanStopReceive() {
	a.lanMu.Lock()
	r := a.lanRecv
	a.lanRecv = nil
	a.lanMu.Unlock()
	r.Stop()
}

// LanBrowse lists nearby Share2Us devices that are currently discoverable, for
// the "nearby devices" picker in the Send flow.
//
// deep asks for a full sweep of the local subnet. That is a person pressing
// refresh; the timer that runs in the background passes false and re-probes only
// devices already seen, so the app never behaves like a port scanner on a loop.
// A sweep still happens unattended, but rarely enough to be unremarkable.
func (a *App) LanBrowse(deep bool) ([]lan.Peer, error) {
	a.discMu.Lock()
	if !deep && time.Since(a.lastDeepScan) > deepScanEvery {
		deep = true // a new device would otherwise never appear on its own
	}
	known := make([]string, 0, len(a.knownHosts))
	for h := range a.knownHosts {
		known = append(known, h)
	}
	if deep {
		a.lastDeepScan = time.Now()
	}
	a.discMu.Unlock()

	ctx, cancel := context.WithTimeout(a.ctx, 8*time.Second)
	defer cancel()
	peers, err := lan.Browse(ctx, lan.BrowseOptions{Timeout: 1500 * time.Millisecond, Deep: deep, Known: known})
	if err != nil {
		return peers, err
	}
	// Remember where devices were found so the cheap pass can keep them listed.
	a.discMu.Lock()
	if a.knownHosts == nil {
		a.knownHosts = map[string]bool{}
	}
	for _, p := range peers {
		if h, _, e := net.SplitHostPort(p.Addr); e == nil && h != "" {
			a.knownHosts[h] = true
		}
	}
	a.discMu.Unlock()
	return peers, nil
}

// deepScanEvery bounds how long the app can go without a full sweep. Short
// enough that a device switched on is found without anyone pressing anything;
// long enough that it is not a recurring pattern on the network.
const deepScanEvery = 10 * time.Minute

// NetworkProfile reports how the operating system classifies this network, so
// the UI can explain the one failure that looks exactly like the app being
// broken: on a network Windows calls Public, firewall rules scoped to Private do
// not apply, and inbound discovery and transfers are dropped silently.
//
// The installer now allows the app on every profile, so this is a diagnosis for
// installs that predate that or had the rule removed — not the fix.
func (a *App) NetworkProfile() netprofile.Status { return netprofile.Current() }

// OpenNetworkSettings opens the operating system's own network settings, which
// is where the classification is changed. Deliberately not changed for the user:
// it needs administrator rights, and reclassifying a network as trusted is the
// user's decision about their surroundings, not something a file-sharing app
// should do on one click.
func (a *App) OpenNetworkSettings() error {
	return netprofile.OpenSettings()
}

// PeerCheck reports whether a nearby device is presenting the certificate it
// presented last time (W-M4).
//
// The fingerprint a device advertises over mDNS is attacker-choosable, and the
// sender pins exactly that, so "verified" can mean "verified as the impostor".
// The verify code is the defence, but only if somebody compares it, and asking on
// every send teaches people to click through. So the app asks once per device and
// then only when something changes.
//
// It records nothing — PeerRemember is called after the user accepts, never on
// sight, or an impostor seen once would be silently familiar the second time.
func (a *App) PeerCheck(name, fingerprint string) PeerCheckResult {
	status, previous := knownpeers.Check(name, fingerprint)
	return PeerCheckResult{
		Status:       string(status),
		Code:         lanshare.VerifyCode(fingerprint),
		PreviousCode: lanshare.VerifyCode(previous),
	}
}

// PeerCheckResult is what the UI needs to decide whether to ask.
type PeerCheckResult struct {
	// Status is new | same | changed | unknown.
	Status string `json:"status"`
	// Code is the 6-digit verify code for what the device is presenting NOW,
	// which is what the user compares against the device's own screen.
	Code string `json:"code"`
	// PreviousCode is what it presented last time, set only when Status is
	// "changed" — showing both is what makes the change legible.
	PreviousCode string `json:"previousCode"`
}

// PeerRemember records that the user accepted this device presenting this
// certificate. It grants no trust: ADR-034 keeps that server-signed and
// MFA-gated, and this only decides whether to ask again.
func (a *App) PeerRemember(name, fingerprint string) error {
	return knownpeers.Remember(name, fingerprint)
}

// PeerForget drops a device, so the next send is treated as first sight. The
// honest case behind a changed certificate is a reinstalled machine.
func (a *App) PeerForget(name string) error { return knownpeers.Forget(name) }

// LocalAddresses lists this machine's own IPv4 addresses, most LAN-reachable
// first. The status strip shows one; this is for the case a machine has several
// (Ethernet and Wi-Fi, or a VPN), where the person reading a device list needs to
// know which of them is theirs without going to look it up in the OS.
//
// It delegates to the receiver's own ranking rather than sorting again here.
// This used to sort private-before-public with no interface context, so on a
// machine with WSL or Hyper-V the strip showed 172.21.208.1 (private, and first
// in enumeration order) while the other laptop saw 192.168.10.218.
func (a *App) LocalAddresses() []string {
	return lan.RankedIPv4s()
}

// SetDiscoverable turns this device's discoverable receiver on or off. While on,
// the device advertises on the local network and every incoming transfer raises
// a "lan-request" approval prompt (answered by RespondLanRequest); accepted files
// land in Downloads with a toast. Being discoverable is opt-in — off by default.
func (a *App) SetDiscoverable(on bool) error {
	a.discMu.Lock()
	defer a.discMu.Unlock()
	if !on {
		if a.discRecv != nil {
			a.discRecv.Stop()
			a.discRecv = nil
		}
		a.discoverable = false
		// Remember it. This used to live only in memory, so every launch started
		// invisible however the user had left it.
		_ = prefs.SetDiscoverable(false)
		return nil
	}
	if a.discRecv != nil {
		return nil // already discoverable
	}
	if a.reqs == nil {
		a.reqs = make(map[string]chan bool)
	}
	name, _ := os.Hostname()
	if name == "" {
		name = "Share2Us"
	}
	a.discRecv = lan.Serve(a.ctx, name, stageDir(),
		func(l lan.Listen) {
			wailsRuntime.EventsEmit(a.ctx, "lan-discoverable", map[string]any{"address": l.Address, "name": name, "code": l.Code, "safety": lanid.SafetyNumber()})
		},
		a.approveRequest,
		func() func(string, int64, int64) {
			spt := &progressThrottle{}
			return func(fname string, rec, total int64) {
				if !spt.ok(rec, total) {
					return
				}
				wailsRuntime.EventsEmit(a.ctx, "lan-recv-progress", map[string]any{"id": "recv:" + fname, "name": fname, "received": rec, "total": total})
			}
		}(),
		func(fname string, cancel func(keepPartial bool)) {
			// Register this incoming transfer so the UI can pause (keep the partial)
			// or cancel (discard) it. Keyed to match the progress event's id.
			id := "recv:" + fname
			a.xferMu.Lock()
			if a.recvXfers == nil {
				a.recvXfers = map[string]func(bool){}
			}
			a.recvXfers[id] = cancel
			a.xferMu.Unlock()
			wailsRuntime.EventsEmit(a.ctx, "lan-recv-start", map[string]any{"id": id, "name": fname})
		},
		func(res lan.Result) {
			a.xferMu.Lock()
			delete(a.recvXfers, "recv:"+res.Name) // completed: no longer cancellable
			a.xferMu.Unlock()
			lanid.ActivityAppend(lanid.ActivityEntry{Kind: "received", Peer: res.From, Name: res.Name, Size: res.Bytes})
			a.fileArrival(res)
		},
		func(err error) {
			wailsRuntime.EventsEmit(a.ctx, "lan-discoverable", map[string]any{"error": err.Error()})
		})
	a.discoverable = true
	_ = prefs.SetDiscoverable(true)
	return nil
}

// stageDir is where an arrival lands before the user has said what to do with
// it. Falling back to Downloads keeps a transfer working even if the staging
// directory cannot be created, because losing someone's file is worse than
// filing it somewhere they did not pick.
func stageDir() string {
	if d, err := incoming.StagePath(); err == nil {
		return d
	}
	return receiver.DownloadsDir()
}

// fileArrival decides what happens the moment a file lands.
//
// With a remembered folder it goes straight there and the notification says
// where, so the user can find it. Without one it waits in staging and the
// notification asks for a decision instead of announcing a location the user
// never chose. Both paths notify through here, so swapping the native
// notification for Firebase later is one substitution rather than a hunt
// through the receive paths.
func (a *App) fileArrival(res lan.Result) {
	a.arrival(res.Name, res.From, res.Path, res.Bytes)
}

// arrival is the one place an incoming file is disposed of, whatever brought it
// in. LAN transfers went through here already; cloud device-sends did NOT — the
// tray receiver wrote them straight into the Downloads folder and toasted,
// which is exactly the behaviour the 2026-09-07 staging decision replaced for
// LAN ("the user never chose, and afterwards had to go looking for it"). One
// arrival path, one rule (§AG D1).
func (a *App) arrival(name, from, path string, size int64) {
	// incoming.Deliver owns the rule (remembered folder, else staging) so the
	// window and the headless tray cannot drift apart. This function owns only
	// what is specific to a running window: notifications and frontend events.
	got, err := incoming.Deliver(name, from, path, size)
	if err != nil && got.Item.ID == "" {
		a.notifyArrival("Received "+name, "From "+from)
		wailsRuntime.EventsEmit(a.ctx, "incoming-changed", nil)
		return
	}
	if got.Filed {
		a.notifyArrival(name+" saved", "From "+from+" · "+got.Item.SavedTo)
		wailsRuntime.EventsEmit(a.ctx, "lan-recv-done", map[string]any{
			"name": name, "path": got.Path, "bytes": size, "from": from,
		})
		wailsRuntime.EventsEmit(a.ctx, "incoming-changed", nil)
		return
	}
	a.notifyArrival("Received "+name, "From "+from+" · choose where to save it")
	// Ask for the location NOW, rather than leaving a ⤓ button to be found.
	// Approving a transfer and then seeing no file is the confusing half of this
	// flow: the user had already said yes, so the app went quiet and the file
	// appeared to have gone nowhere until they noticed it still had to be saved
	// by hand. The dialog is the frontend's to open, so this only names the
	// arrival; cancelling it leaves the file waiting exactly as before.
	wailsRuntime.EventsEmit(a.ctx, "incoming-arrived", map[string]any{
		"id": got.Item.ID, "name": got.Item.Name, "from": got.Item.From,
	})
	wailsRuntime.EventsEmit(a.ctx, "incoming-changed", nil)
}

// alert fires the user-facing alert for an event worth surfacing: a desktop
// popup, plus a "play-chime" event the frontend turns into the bundled sound
// (falling back to Beep() if the webview cannot play it). Silenced by the
// AlertsMuted preference, so one gate covers sound + popup everywhere.
func (a *App) alert(title, body string) {
	if prefs.Load().AlertsMuted {
		return
	}
	_ = beeep.Notify("Share2Us: "+title, body, "")
	if a.ctx != nil {
		wailsRuntime.EventsEmit(a.ctx, "play-chime", nil)
	}
}

// Alert is the bound entry point for events the frontend detects itself (a new
// agent request, an agent reply finishing): same popup + chime as a native one.
func (a *App) Alert(title, body string) { a.alert(title, body) }

// Beep is the audible fallback the frontend calls when it cannot play the bundled
// chime (audio blocked in the webview). Honors the same mute preference.
func (a *App) Beep() {
	if prefs.Load().AlertsMuted {
		return
	}
	_ = beeep.Beep(beeep.DefaultFreq, beeep.DefaultDuration)
}

// SetAlerts turns the sound + popup alerts on or off, remembered across restarts.
func (a *App) SetAlerts(on bool) error { return prefs.SetAlerts(on) }

// notifyArrival surfaces a received/downloaded file; routes through alert so the
// sound and the mute toggle apply uniformly.
func (a *App) notifyArrival(title, body string) { a.alert(title, body) }

// IncomingList returns what has arrived and is still waiting to be filed.
func (a *App) IncomingList() []incoming.Item { return incoming.List() }

// IncomingFolder is the remembered save location, "" when the app should ask.
func (a *App) IncomingFolder() string { return incoming.Folder() }

// SetIncomingFolder picks the folder arrivals go to from now on. An empty string
// restores asking each time, so the choice is reversible.
func (a *App) SetIncomingFolder(dir string) error {
	// "" restores asking each time, which is always allowed. Any other folder
	// must be one the user picked (§AJ #26).
	if strings.TrimSpace(dir) != "" {
		if err := a.chosen.check([]string{dir}); err != nil {
			return err
		}
	}
	return incoming.SetFolder(dir)
}

// ChooseIncomingFolder opens the native folder picker and remembers the result.
func (a *App) ChooseIncomingFolder() (string, error) {
	dir, err := wailsRuntime.OpenDirectoryDialog(a.ctx, wailsRuntime.OpenDialogOptions{
		Title: "Where should received files be saved?",
	})
	if err != nil || dir == "" {
		return "", err
	}
	a.chosen.allow(dir)
	return dir, incoming.SetFolder(dir)
}

// SaveIncoming asks where a waiting file should go and puts it there. Returns
// the folder it was saved into so the caller can offer to remember it.
func (a *App) SaveIncoming(id string) (string, error) {
	it, ok := incoming.Get(id)
	if !ok {
		return "", fmt.Errorf("that file is no longer waiting")
	}
	dest, err := wailsRuntime.SaveFileDialog(a.ctx, wailsRuntime.SaveDialogOptions{
		Title:           "Save received file",
		DefaultFilename: it.Name,
	})
	if err != nil {
		return "", err
	}
	if dest == "" {
		return "", nil // cancelled: the file stays put
	}
	if err := incoming.Claim(id, dest); err != nil {
		return "", err
	}
	wailsRuntime.EventsEmit(a.ctx, "incoming-changed", nil)
	return filepath.Dir(dest), nil
}

// DiscardIncoming deletes a waiting file the user does not want.
func (a *App) DiscardIncoming(id string) error {
	if err := incoming.Discard(id); err != nil {
		return err
	}
	wailsRuntime.EventsEmit(a.ctx, "incoming-changed", nil)
	return nil
}

// SweepIncoming deletes arrivals nobody filed in a week and reports the count,
// so they are never removed silently.
func (a *App) SweepIncoming() int { return incoming.Sweep(7 * 24 * time.Hour) }

// approveRequest decides an inbound transfer. A device the receiver has trusted
// (by its verified key fingerprint) bypasses the verify code and the anti-spam
// caps: "auto" trust lands silently, "ask" trust still prompts (labelled
// trusted). An untrusted / anonymous sender is subject to the anti-spam limits
// (per-IP cap, global cap, post-decline cooldown) and then the normal prompt,
// which also offers "Accept & trust". Runs concurrently (one goroutine per
// inbound connection).
func (a *App) approveRequest(r lan.Request) bool { return a.gate(r, "send") }

// approveDownload gates an inbound broadcast download (approve access mode).
func (a *App) approveDownload(r lan.Request) bool { return a.gate(r, "download") }

// gate decides an inbound transfer (send) or broadcast download. A trusted device
// (by verified key fingerprint) auto-accepts; otherwise the anti-spam limits apply
// and the user is prompted. action ("send"|"download") only affects prompt wording.
func (a *App) gate(r lan.Request, action string) bool {
	if r.Fingerprint != "" {
		if d, ok := lanid.Lookup(r.Fingerprint); ok {
			if d.AutoAccept() {
				return true // trusted + auto: lands silently (toast on arrival)
			}
			// trusted + ask: no verify code, no anti-spam caps, one tap to accept.
			r.Trusted = true
			return a.promptApproval(r, action)
		}
	}

	// Untrusted / anonymous: enforce anti-spam limits before prompting.
	a.discMu.Lock()
	if a.pendingByIP == nil {
		a.pendingByIP = make(map[string]int)
		a.cooldown = make(map[string]time.Time)
	}
	if until, ok := a.cooldown[r.From]; ok {
		if time.Now().Before(until) {
			a.discMu.Unlock()
			return false
		}
		delete(a.cooldown, r.From)
	}
	if a.pendingByIP[r.From] >= maxPendingPerIP || a.pendingTotal >= maxPendingTotal {
		a.discMu.Unlock()
		return false
	}
	a.pendingByIP[r.From]++
	a.pendingTotal++
	a.discMu.Unlock()

	ok := a.promptApproval(r, action)

	a.discMu.Lock()
	if a.pendingByIP[r.From] > 0 {
		a.pendingByIP[r.From]--
		if a.pendingByIP[r.From] == 0 {
			delete(a.pendingByIP, r.From)
		}
	}
	if a.pendingTotal > 0 {
		a.pendingTotal--
	}
	if !ok {
		a.cooldown[r.From] = time.Now().Add(declineCooldown) // back off a declining/ignored peer
	}
	a.discMu.Unlock()
	return ok
}

// promptApproval raises a "lan-request" prompt and blocks until RespondLanRequest
// (or a timeout / shutdown). action ("send"|"download") lets the UI word it.
func (a *App) promptApproval(r lan.Request, action string) bool {
	a.discMu.Lock()
	if a.reqs == nil {
		a.reqs = make(map[string]chan bool)
	}
	a.reqSeq++
	id := "req" + strconv.FormatUint(a.reqSeq, 10)
	ch := make(chan bool, 1)
	a.reqs[id] = ch
	a.discMu.Unlock()

	wailsRuntime.EventsEmit(a.ctx, "lan-request", map[string]any{
		"id": id, "from": r.From, "name": r.Name, "size": r.Size,
		"fingerprint": r.Fingerprint, "senderName": r.SenderName, "code": r.Code, "action": action,
		"trusted": r.Trusted, "safetyNumber": r.SafetyNumber,
	})

	ok := false
	select {
	case ok = <-ch:
	case <-time.After(approvalWaitLimit):
	case <-a.ctx.Done():
	}

	a.discMu.Lock()
	delete(a.reqs, id)
	a.discMu.Unlock()
	return ok
}

// TrustChallengeInfo is what the UI needs to collect the second factor.
type TrustChallengeInfo struct {
	ChallengeID  string `json:"challengeId"`
	Factor       string `json:"factor"` // "email" | "totp"
	SentTo       string `json:"sentTo"`
	VerifyCode   string `json:"verifyCode"`
	SafetyNumber string `json:"safetyNumber"` // compare with the other device before trusting
	ExpiresIn    int    `json:"expiresIn"`
}

// TrustDevice opens a trust challenge for a device (ADR-034). Nothing is trusted
// until VerifyTrust succeeds with the code the server delivered (email, or the
// user's authenticator once enrolled). Needs a signed-in interactive login;
// personal API tokens are refused, so an agent holding one cannot trust.
func (a *App) TrustDevice(fingerprint, name, mode string) (TrustChallengeInfo, error) {
	c, err := a.clientOrErr()
	if err != nil {
		return TrustChallengeInfo{}, errors.New("sign in to trust a device")
	}
	if c.IsAPIToken() {
		return TrustChallengeInfo{}, errors.New("trusting a device needs an interactive login, not an API token")
	}
	ch, err := c.TrustOpen(a.ctx, fingerprint, name, mode)
	if err != nil {
		return TrustChallengeInfo{}, err
	}
	return TrustChallengeInfo{ChallengeID: ch.ChallengeID, Factor: ch.Factor, SentTo: ch.SentTo, VerifyCode: ch.VerifyCode, SafetyNumber: lanshare.SafetyNumber(fingerprint), ExpiresIn: ch.ExpiresIn}, nil
}

// VerifyTrust submits the code for a challenge; on success the device is
// trusted on the account and the signed list is cached. A wrong code returns
// the server's message (the user may retry while attempts remain).
func (a *App) VerifyTrust(challengeID, code string) error {
	c, err := a.clientOrErr()
	if err != nil {
		return errors.New("sign in to trust a device")
	}
	if err := c.TrustVerify(a.ctx, challengeID, code); err != nil {
		var apiErr *clicore.APIError
		if errors.As(err, &apiErr) && apiErr.Message != "" {
			return errors.New(apiErr.Message)
		}
		return err
	}
	return nil
}

// SetTrustMode downgrades a device to "ask" through the account. "auto" widens
// trust and must go through TrustDevice/VerifyTrust; the UI routes it there.
func (a *App) SetTrustMode(fingerprint, mode string) error {
	if lanidNormalize(mode) == lanid.ModeAuto {
		return errors.New("switching to auto needs verification")
	}
	c, err := a.clientOrErr()
	if err != nil {
		return errors.New("sign in to change trusted devices")
	}
	return c.TrustSetMode(a.ctx, fingerprint, lanid.ModeAsk)
}

// UntrustDevice revokes trust for a device on the account.
func (a *App) UntrustDevice(fingerprint string) error {
	c, err := a.clientOrErr()
	if err != nil {
		return errors.New("sign in to change trusted devices")
	}
	return c.TrustRevoke(a.ctx, fingerprint)
}

func lanidNormalize(mode string) string {
	m, err := lanid.NormalizeMode(mode)
	if err != nil {
		return lanid.ModeAsk
	}
	return m
}

// TrustedDeviceView is a trusted device with its effective mode resolved
// (legacy records without a mode read as "ask").
type TrustedDeviceView struct {
	Fingerprint string `json:"fingerprint"`
	Name        string `json:"name"`
	Mode        string `json:"mode"`
}

// ListTrusted syncs the account's trusted devices (best-effort; offline keeps the
// verified cache) and returns them for the Settings list.
func (a *App) ListTrusted() []TrustedDeviceView {
	if c, err := a.clientOrErr(); err == nil && !c.IsAPIToken() {
		_ = c.TrustSync(a.ctx)
	}
	list := lanid.List()
	out := make([]TrustedDeviceView, 0, len(list))
	for _, d := range list {
		out = append(out, TrustedDeviceView{Fingerprint: d.Fingerprint, Name: d.Name, Mode: d.EffectiveMode()})
	}
	return out
}

// ---- broadcast (pull) ----

// BroadcastState is the live view of the current broadcast for the detail screen.
type BroadcastState struct {
	Active      bool         `json:"active"`
	Name        string       `json:"name"`
	Size        int64        `json:"size"`
	Access      string       `json:"access"`
	Downloading []lan.BcConn `json:"downloading"`
	Completed   []lan.BcConn `json:"completed"`
}

// StartBroadcast offers path to nearby devices (pull) with the given access mode
// ("all" | "trusted" | "approve", default approve). Replaces any current broadcast.
func (a *App) StartBroadcast(path, access string) (BroadcastState, error) {
	if err := a.chosen.check([]string{path}); err != nil {
		return BroadcastState{}, err
	}
	info, err := os.Stat(path)
	if err != nil {
		return BroadcastState{}, err
	}
	if access != "all" && access != "trusted" && access != "approve" {
		access = "approve"
	}
	a.bcMu.Lock()
	if a.broadcaster != nil {
		a.broadcaster.Stop()
	}
	a.bcActive = make(map[string]lan.BcConn)
	a.bcDone = nil
	a.bcName = filepath.Base(path)
	a.bcSize = info.Size()
	a.bcAccess = access
	a.bcMu.Unlock()

	b, err := lan.StartBroadcast(a.ctx, path, access, a.approveDownload, a.onBcConn, func(e error) {
		wailsRuntime.EventsEmit(a.ctx, "lan-bc-error", map[string]any{"error": e.Error()})
	})
	if err != nil {
		return BroadcastState{}, err
	}
	a.bcMu.Lock()
	a.broadcaster = b
	a.bcMu.Unlock()
	return a.broadcastState(), nil
}

// onBcConn tracks a broadcast connection (progress / completion) and forwards it.
func (a *App) onBcConn(c lan.BcConn) {
	a.bcMu.Lock()
	name, size := a.bcName, a.bcSize
	switch {
	case c.Done:
		delete(a.bcActive, c.Peer)
		a.bcDone = append(a.bcDone, c)
	case c.Err != "":
		delete(a.bcActive, c.Peer)
	default:
		if a.bcActive == nil {
			a.bcActive = make(map[string]lan.BcConn)
		}
		a.bcActive[c.Peer] = c
	}
	a.bcMu.Unlock()
	if c.Done {
		lanid.ActivityAppend(lanid.ActivityEntry{Kind: "broadcast", Peer: firstNonEmptyStr(c.Name, c.Peer), Name: name, Size: size})
	}
	wailsRuntime.EventsEmit(a.ctx, "lan-bc-conn", c)
}

// StopBroadcast ends the current broadcast.
func (a *App) StopBroadcast() {
	a.bcMu.Lock()
	b := a.broadcaster
	a.broadcaster = nil
	a.bcName, a.bcActive, a.bcDone = "", nil, nil
	a.bcMu.Unlock()
	b.Stop()
}

// BroadcastStats returns the current broadcast + its live connections.
func (a *App) BroadcastStats() BroadcastState { return a.broadcastState() }

func (a *App) broadcastState() BroadcastState {
	a.bcMu.Lock()
	defer a.bcMu.Unlock()
	// Non-nil slices so they marshal as [] not null (the frontend calls .reduce/
	// .map on them the moment a broadcast starts, before any connection exists).
	st := BroadcastState{
		Active:      a.broadcaster != nil,
		Name:        a.bcName,
		Size:        a.bcSize,
		Access:      a.bcAccess,
		Downloading: []lan.BcConn{},
		Completed:   []lan.BcConn{},
	}
	for _, c := range a.bcActive {
		st.Downloading = append(st.Downloading, c)
	}
	st.Completed = append(st.Completed, a.bcDone...)
	return st
}

// DownloadResult reports a completed broadcast download + the source identity so
// the UI can offer to trust it.
type DownloadResult struct {
	Name        string `json:"name"`
	Fingerprint string `json:"fingerprint"`
	From        string `json:"from"`
	Trusted     bool   `json:"trusted"`
}

// LanDownload pulls a broadcast file (addr + cert fingerprint from the nearby
// list) into Downloads, resuming if it was interrupted before.
func (a *App) LanDownload(addr, fingerprint, name string, size int64) (DownloadResult, error) {
	dpt := &progressThrottle{}
	res, fp, err := lan.Download(a.ctx, addr, fingerprint, name, size, receiver.DownloadsDir(),
		func(recv, total int64) {
			if !dpt.ok(recv, total) {
				return
			}
			wailsRuntime.EventsEmit(a.ctx, "lan-dl-progress", map[string]any{"name": name, "received": recv, "total": total})
		})
	if err != nil {
		return DownloadResult{}, err
	}
	lanid.ActivityAppend(lanid.ActivityEntry{Kind: "downloaded", Peer: res.From, Name: res.Name, Size: size})
	a.alert("Downloaded", res.Name)
	_, trusted := lanid.Lookup(fp)
	return DownloadResult{Name: res.Name, Fingerprint: fp, From: res.From, Trusted: trusted}, nil
}

// ---- activity log + scan interval ----

// ActivityLog returns the recent transfer/broadcast log (newest first).
func (a *App) ActivityLog() []lanid.ActivityEntry { return lanid.ActivityList() }

// ClearActivity empties the activity log.
func (a *App) ClearActivity() { lanid.ActivityClear() }

// GetScanInterval / SetScanInterval control the broadcast-discovery scan cadence.
func (a *App) GetScanInterval() int        { return lanid.GetScanInterval() }
func (a *App) SetScanInterval(s int) error { return lanid.SetScanInterval(s) }

// firstNonEmptyStr returns a if non-empty, else b.
func firstNonEmptyStr(a, b string) string {
	if a != "" {
		return a
	}
	return b
}

// RespondLanRequest answers a pending "lan-request" prompt (accept or reject).
// promptCloudFallback puts the cost of an upload in front of the user before it
// happens, and blocks until they answer.
//
// Same shape as promptApproval: an id, a channel, an event to the UI, a wait.
// Deliberately NOT a second mechanism — one way of asking the user something is
// one way to get it wrong.
//
// It differs in the timeout. An incoming transfer gives up after
// approvalWaitLimit because the sender is sitting there holding a connection
// open. Here nothing is waiting on a socket: the user pressed send and walked
// away, and the safe answer on a timeout is to NOT spend their quota. So this
// waits on the user or the app closing, and a closed app cancels the send.
func (a *App) promptCloudFallback(f core.CloudFallback) bool {
	a.discMu.Lock()
	if a.reqs == nil {
		a.reqs = make(map[string]chan bool)
	}
	a.reqSeq++
	id := "cloud" + strconv.FormatUint(a.reqSeq, 10)
	ch := make(chan bool, 1)
	a.reqs[id] = ch
	a.discMu.Unlock()

	wailsRuntime.EventsEmit(a.ctx, "cloud-fallback", map[string]any{
		"id":                id,
		"deviceNames":       f.DeviceNames,
		"sizeBytes":         f.SizeBytes,
		"directWasPossible": f.DirectWasPossible,
	})

	ok := false
	select {
	case ok = <-ch:
	case <-a.ctx.Done():
	}

	a.discMu.Lock()
	delete(a.reqs, id)
	a.discMu.Unlock()
	return ok
}

// RespondCloudFallback carries the user's answer back from the dialog. It shares
// the request map with RespondLanRequest, so an id is answered once and only the
// call that is waiting on it is unblocked.
func (a *App) RespondCloudFallback(id string, proceed bool) { a.RespondLanRequest(id, proceed) }

func (a *App) RespondLanRequest(id string, accept bool) {
	a.discMu.Lock()
	ch := a.reqs[id]
	delete(a.reqs, id)
	a.discMu.Unlock()
	if ch != nil {
		ch <- accept
	}
}

// LoginInfo is returned to the modal so it can show the code / verification page.
type LoginInfo struct {
	UserCode        string `json:"userCode"`
	VerificationURL string `json:"verificationUrl"`
	VerificationURI string `json:"verificationUri"`
}

// BeginLogin starts the device-code flow and opens the verification page in the
// user's browser. The modal then calls CompleteLogin to wait for approval.
func (a *App) BeginLogin() (LoginInfo, error) {
	sess, err := core.StartLogin(a.ctx, "")
	if err != nil {
		return LoginInfo{}, err
	}
	a.loginMu.Lock()
	a.login = sess
	a.loginMu.Unlock()
	if sess.VerificationURL != "" {
		wailsRuntime.BrowserOpenURL(a.ctx, sess.VerificationURL)
	}
	return LoginInfo{
		UserCode:        sess.UserCode,
		VerificationURL: sess.VerificationURL,
		VerificationURI: sess.VerificationURI,
	}, nil
}

// CompleteLogin blocks until the pending login is approved (or times out), saves
// the credential, and returns the refreshed Status.
func (a *App) CompleteLogin() (Status, error) {
	a.loginMu.Lock()
	sess := a.login
	a.loginMu.Unlock()
	if sess == nil {
		return Status{}, errors.New("no login in progress")
	}
	ctx, cancel := context.WithTimeout(a.ctx, 10*time.Minute)
	defer cancel()
	c, err := sess.Wait(ctx)
	if err != nil {
		return Status{}, err
	}
	a.mu.Lock()
	a.client = c
	a.mu.Unlock()
	a.loginMu.Lock()
	a.login = nil
	a.loginMu.Unlock()
	return a.Status(), nil
}

// DeviceAccess is one of the caller's devices annotated with whether a given
// contact may target it (approvals-mode exposure).
type DeviceAccess struct {
	SessionID string `json:"sessionId"`
	Label     string `json:"label"`
	Current   bool   `json:"current"`
	HasKey    bool   `json:"hasKey"`
	Exposed   bool   `json:"exposed"`
}

// DeviceAccessForContact returns the caller's own devices with each device's
// exposure state for the given contact email (for the trust screen).
func (a *App) DeviceAccessForContact(email string) ([]DeviceAccess, error) {
	c, err := a.clientOrErr()
	if err != nil {
		return nil, err
	}
	devices, err := c.Devices(a.ctx)
	if err != nil {
		return nil, err
	}
	exposed, err := c.ExposedDevices(a.ctx, email)
	if err != nil {
		return nil, err
	}
	set := make(map[string]bool, len(exposed))
	for _, id := range exposed {
		set[id] = true
	}
	out := make([]DeviceAccess, 0, len(devices))
	for _, d := range devices {
		out = append(out, DeviceAccess{
			SessionID: d.SessionID,
			Label:     d.Label,
			Current:   d.Current,
			HasKey:    d.HasKey,
			Exposed:   set[d.SessionID],
		})
	}
	return out, nil
}

// SetDeviceAccess exposes (on) or revokes (off) one of the caller's devices for a
// contact.
func (a *App) SetDeviceAccess(email, sessionID string, exposed bool) error {
	c, err := a.clientOrErr()
	if err != nil {
		return err
	}
	if exposed {
		return c.ExposeDevice(a.ctx, email, sessionID)
	}
	return c.UnexposeDevice(a.ctx, email, sessionID)
}

// IsStoreManaged reports whether this copy is distributed via the Microsoft Store
// (built with -tags store, or running as an MSIX package). The frontend uses it to
// hide the update controls; when true the app never self-updates (Store policy
// 10.2.5 — the Store owns updates).
func (a *App) IsStoreManaged() bool {
	return update.IsStoreManaged()
}

// CheckUpdate reports whether a newer Share2Us release is available for this OS.
// Store-managed copies never self-update, so it always reports none available.
func (a *App) CheckUpdate() update.Info {
	channel := a.UpdateChannel()
	if update.IsStoreManaged() {
		return update.Info{Current: buildVersion, Channel: channel}
	}
	info, err := update.Check(a.ctx, buildVersion, channel)
	if err != nil {
		return update.Info{Current: buildVersion, Channel: channel}
	}
	return info
}

// UpdateChannel is the release channel this machine follows ("stable" or
// "beta"). It is the CLI's setting too: both read update_channel from the shared
// cli-core config.json, so `s2u update --channel beta` and this toggle are one
// machine-wide choice. Store-managed installs always report stable.
// BuildVersion is the release stamp this binary was built with, shown in the
// window footer so a user can report exactly what they are running. "dev" for a
// local build that CI never stamped.
func (a *App) BuildVersion() string { return buildVersion }

func (a *App) UpdateChannel() string {
	if update.IsStoreManaged() {
		return update.ChannelStable
	}
	cfg, err := clicore.LoadConfig()
	if err != nil {
		return update.ChannelStable
	}
	return update.NormalizeChannel(clicore.ResolveUpdateChannel(cfg))
}

// SetUpdateChannel saves the channel ("stable" or "beta") to the shared config.
// Stable is stored as the empty default so config.json stays minimal.
func (a *App) SetUpdateChannel(channel string) error {
	if update.IsStoreManaged() {
		return nil
	}
	cfg, err := clicore.LoadConfig()
	if err != nil {
		cfg = clicore.Config{}
	}
	switch update.NormalizeChannel(channel) {
	case update.ChannelBeta:
		cfg.UpdateChannel = clicore.UpdateChannelBeta
	default:
		cfg.UpdateChannel = ""
	}
	return clicore.SaveConfig(cfg)
}

// ApplyUpdate downloads and launches the update. On Windows it runs the installer
// and quits so it can replace the running app; elsewhere it opens the release page
// (self-replacing a running GUI is unreliable cross-platform).
func (a *App) ApplyUpdate() error {
	if update.IsStoreManaged() {
		return nil // the Microsoft Store applies updates; never self-update
	}
	info, err := update.Check(a.ctx, buildVersion, a.UpdateChannel())
	if err != nil {
		return err
	}
	if !info.Available {
		return nil
	}
	if runtime.GOOS == "windows" && info.AssetURL != "" {
		path, err := downloadTemp(a.ctx, info.AssetURL, info.AssetName)
		if err != nil {
			return err
		}
		// Integrity gate. The checksum is the one that actually proves something
		// here: the Authenticode signature is made with a per-run self-signed cert
		// (see update.VerifySignature), so it can confirm the file is still signed
		// by us but never that the signer is the same publisher as last release.
		// Both are fail-closed; the download is discarded unless both pass.
		if err := update.VerifyChecksum(a.ctx, &http.Client{Timeout: 30 * time.Second}, path, info.SHA256URL); err != nil {
			_ = os.Remove(path)
			return err
		}
		if err := update.VerifySignature(path); err != nil {
			_ = os.Remove(path)
			return err
		}
		// ShellExecute (not os/exec) so the installer's requireAdministrator
		// manifest elevates via UAC; CreateProcess would fail with
		// ERROR_ELEVATION_REQUIRED and the installer would never appear.
		if err := update.LaunchInstaller(path); err != nil {
			return err
		}
		wailsRuntime.Quit(a.ctx) // let the installer replace the running app
		return nil
	}
	if info.Page != "" {
		wailsRuntime.BrowserOpenURL(a.ctx, info.Page)
	}
	return nil
}

// allowedUpdateHost restricts update downloads (and every redirect hop) to
// GitHub hosts, so a tampered release URL or a redirect can never point the
// auto-updater at an arbitrary server.
func allowedUpdateHost(h string) bool {
	h = strings.ToLower(h)
	return h == "github.com" || h == "api.github.com" || h == "githubusercontent.com" ||
		strings.HasSuffix(h, ".githubusercontent.com") || strings.HasSuffix(h, ".github.com")
}

// downloadTemp fetches rawURL into a uniquely-named temp file and returns its
// path. It requires HTTPS + a GitHub host for the URL and for every redirect hop
// (no scheme downgrade, no off-host redirect).
func downloadTemp(ctx context.Context, rawURL, name string) (string, error) {
	if u, perr := neturl.Parse(rawURL); perr != nil || u.Scheme != "https" || !allowedUpdateHost(u.Hostname()) {
		return "", errors.New("refusing to download the update from an unexpected URL")
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, rawURL, nil)
	if err != nil {
		return "", err
	}
	client := &http.Client{
		Timeout: 5 * time.Minute,
		CheckRedirect: func(r *http.Request, via []*http.Request) error {
			if len(via) >= 10 {
				return errors.New("too many redirects")
			}
			if r.URL.Scheme != "https" {
				return errors.New("refusing an insecure (non-HTTPS) update redirect")
			}
			if !allowedUpdateHost(r.URL.Hostname()) {
				return errors.New("refusing an update redirect to an unexpected host")
			}
			return nil
		},
	}
	resp, err := client.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return "", errors.New("download failed")
	}
	dir, err := os.MkdirTemp("", "share2us-update-")
	if err != nil {
		return "", err
	}
	if name == "" {
		name = "Share2Us-update"
	}
	path := filepath.Join(dir, filepath.Base(name))
	f, err := os.Create(path)
	if err != nil {
		return "", err
	}
	defer f.Close()
	if _, err := io.Copy(f, resp.Body); err != nil {
		return "", err
	}
	return path, nil
}

// Logout deletes the saved login (shared with the CLI) and clears the cached
// client so the modal drops back to the signed-out state.
func (a *App) Logout() error {
	err := core.Logout()
	a.mu.Lock()
	a.client = nil
	a.mu.Unlock()
	return err
}

// InstallShell registers the Explorer right-click integration (Windows only).
func (a *App) InstallShell() error { return shell.Install("") }

// UninstallShell removes it.
func (a *App) UninstallShell() error { return shell.Uninstall() }

func failAll(paths []string, err error) []ShareOutcome {
	out := make([]ShareOutcome, 0, len(paths))
	for _, p := range paths {
		out = append(out, ShareOutcome{Path: p, Error: err.Error()})
	}
	return out
}

// refreshWindowTitle puts this machine's LAN address in the window title.
//
// It answers a question the app could not: standing at a second laptop, which of
// these two machines is 192.168.15.114? The address was inside the app, in the
// status strip, and only while discoverable — so the one moment you needed it
// (matching a device list against the machine in front of you) was the moment it
// might not be shown. The title bar and the taskbar entry carry it now, readable
// without the window even being focused.
//
// A machine with no LAN address keeps the plain name rather than showing an
// empty separator.
func (a *App) refreshWindowTitle() {
	if a.ctx == nil {
		return
	}
	wailsRuntime.WindowSetTitle(a.ctx, windowTitle(a.LocalAddresses()))
}

// windowTitle names the window after this machine's LAN address.
//
// LocalAddresses ranks the real LAN interface above host-only ones, so the first
// entry is the address the other laptop will actually see. A machine with no LAN
// address keeps the plain name rather than showing an empty separator.
func windowTitle(addrs []string) string {
	if len(addrs) == 0 || addrs[0] == "" {
		return "Share2Us"
	}
	return "Share2Us — " + addrs[0]
}

// PeerAlias names a nearby device, in this copy of the app only.
//
// A device publishes a name it signed, so nobody can take it — but it is still
// whatever its owner typed, and three laptops called "DESKTOP-4F2K9A" are not a
// security problem and are still an unusable list. Passing an empty name clears
// the alias and lets the device's own name show again.
//
// Keyed on the device's stable identity, so the name survives the things that
// actually change: a new DHCP lease, a different subnet, a VPN, a randomised MAC,
// or the peer simply restarting (which regenerates its session certificate).
func (a *App) PeerAlias(identity, name string) error { return alias.Set(identity, name) }

// ListAgents lists the account's reachable coding-agent sessions, so the user can
// send a file to one of their own agents from the desktop app.
func (a *App) ListAgents() ([]core.AgentSession, error) {
	c, err := a.clientOrErr()
	if err != nil {
		return nil, err
	}
	sessions, err := c.AgentSessions(a.ctx)
	if err != nil {
		// On a plan without the agent bridge (the free tier), don't surface a scary
		// "not available" error — return a quiet, informational note instead, which the
		// UI shows as a plain muted hint rather than an error.
		var apiErr *clicore.APIError
		if errors.As(err, &apiErr) && apiErr.Code == "agent_bridge_not_allowed" {
			return nil, errors.New("Sending files to your coding agents is available on Pro and Max.")
		}
		return nil, err
	}
	return sessions, nil
}

// PinAgent pins or unpins an agent so it sorts to the top of the agent list. A
// local preference shared with the CLI; it never leaves this machine.
func (a *App) PinAgent(agentID string, pinned bool) error {
	c, err := a.clientOrErr()
	if err != nil {
		return err
	}
	return c.PinAgent(agentID, pinned)
}

// HideAgent hides or unhides an agent from the default list. It stays reachable
// and still receives sends.
func (a *App) HideAgent(agentID string, hidden bool) error {
	c, err := a.clientOrErr()
	if err != nil {
		return err
	}
	return c.HideAgent(agentID, hidden)
}

// RenameAgent sets (or clears, with an empty name) a local display name for an
// agent. Your label only; nobody else sees it.
func (a *App) RenameAgent(agentID string, name string) error {
	c, err := a.clientOrErr()
	if err != nil {
		return err
	}
	return c.RenameAgent(agentID, name)
}

// SendToAgentRequest is the send-to-agent modal's submit payload.
type SendToAgentRequest struct {
	AgentID   string `json:"agentId"`
	SessionID string `json:"sessionId"`
	FilePath  string `json:"filePath"`
	Prompt    string `json:"prompt"`
	Inbox     bool   `json:"inbox"`
}

// SendToAgent sends a file (and/or prompt) to one of the account's agents. The
// file goes directly over LAN/Tailscale when the agent's device is reachable on
// the network, else over the relay; the result reports which path it took.
func (a *App) SendToAgent(req SendToAgentRequest) (core.SendToAgentResult, error) {
	c, err := a.clientOrErr()
	if err != nil {
		return core.SendToAgentResult{}, err
	}
	return c.SendToAgent(a.ctx, req.AgentID, req.SessionID, req.FilePath, req.Prompt, req.Inbox)
}

// AgentStatus polls a sent hop's state so the UI can show pending -> running ->
// done/failed and the agent's reply.
func (a *App) AgentStatus(requestID string) (core.AgentStatus, error) {
	c, err := a.clientOrErr()
	if err != nil {
		return core.AgentStatus{}, err
	}
	return c.AgentStatus(a.ctx, requestID)
}

// ListPendingRequests lists incoming agent requests awaiting approval, so the
// app can surface them (the receive side of agent sending).
func (a *App) ListPendingRequests() ([]core.PendingAgentRequest, error) {
	c, err := a.clientOrErr()
	if err != nil {
		return nil, err
	}
	return c.PendingAgentRequests(a.ctx)
}

// ApproveAgentRequest approves one incoming request (no standing access).
func (a *App) ApproveAgentRequest(id string) error {
	c, err := a.clientOrErr()
	if err != nil {
		return err
	}
	return c.ApproveAgentRequest(a.ctx, id)
}

// AllowAgentSender grants a sender device standing access for future hops.
func (a *App) AllowAgentSender(senderDeviceID string) error {
	c, err := a.clientOrErr()
	if err != nil {
		return err
	}
	return c.AllowAgentSender(a.ctx, senderDeviceID)
}
