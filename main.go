// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Hassan Khurram

package main

import (
	"context"
	"embed"
	"fmt"
	"os"
	"os/exec"
	"os/signal"
	"runtime"

	"github.com/gen2brain/beeep"
	"github.com/share2us/gui/internal/autostart"
	"github.com/share2us/gui/internal/core"
	"github.com/share2us/gui/internal/incoming"
	"github.com/share2us/gui/internal/prefs"
	"github.com/share2us/gui/internal/receiver"
	"github.com/share2us/gui/internal/sharetarget"
	"github.com/share2us/gui/internal/shell"
	"github.com/share2us/gui/internal/singleton"
	"github.com/share2us/gui/internal/tray"
	"github.com/share2us/gui/internal/update"

	clicore "github.com/share2us/cli-core"
	"github.com/share2us/cli-core/daemonctl"
	"github.com/share2us/cli-core/lanid"
	"github.com/wailsapp/wails/v2"
	"github.com/wailsapp/wails/v2/pkg/options"
	"github.com/wailsapp/wails/v2/pkg/options/assetserver"
	"github.com/wailsapp/wails/v2/pkg/options/windows"
)

//go:embed all:frontend/dist
var assets embed.FS

// Tray icons (S2u brand): .ico for the Windows tray, PNG elsewhere.
//
//go:embed build/windows/icon.ico
var trayIconICO []byte

//go:embed build/appicon.png
var trayIconPNG []byte

// buildVersion is stamped at release time by CI with a UTC timestamp, mirroring
// the CLI's version model:
//
//	go build -ldflags "-X main.buildVersion=$(date -u +%Y%m%d%H%M%S)"
var buildVersion = "dev"

// expectedSignerThumbprint is the SHA-1 thumbprint of the code-signing
// certificate this build was signed with, stamped by CI via -ldflags.
//
// The Windows updater refuses an update signed by any other certificate, which
// is what gives the direct-download channel a verifiable publisher across
// releases. Empty when the release ran without a stable signing certificate
// configured, and the updater then falls back to checksum verification alone.
//
// Store builds never set it: their updater is compiled out entirely.
var expectedSignerThumbprint = ""

// main handles the CLI verbs before opening the window:
//
//	share2us-gui.exe share "<path>" ["<path>" ...]   (from the file-manager verb)
//	share2us-gui.exe --install-shell | --uninstall-shell
//	share2us-gui.exe --receive [dir]                 (background receiver, autostarted)
//	share2us-gui.exe --enable-autostart | --disable-autostart
//
// With no verb it opens the share window.
func main() {
	update.SetPinnedThumbprint(expectedSignerThumbprint)
	pending, quit := parseArgs(os.Args[1:])
	if quit {
		return
	}
	// Windows Share sheet (MSIX share target): use the shared items as the files.
	if paths, ok := sharetarget.Activation(); ok && len(paths) > 0 {
		pending = paths
	}
	// Keep a background tray alive so closing the share window doesn't quit the
	// app (and it keeps receiving). No-ops if a tray is already running.
	ensureTray()
	runWindow(NewApp(pending))
}

// trayInstancePort is the loopback port the background tray binds to enforce a
// single running instance (see internal/singleton). Arbitrary high port.
const trayInstancePort = "47829"

// ensureTray launches the background tray process detached from this one, unless
// a tray is already running. The spawned process self-terminates immediately if
// it can't take the single-instance lock, so launching the app repeatedly never
// stacks up duplicate tray icons.
func ensureTray() {
	exe, err := os.Executable()
	if err != nil {
		return
	}
	_ = exec.Command(exe, "--tray").Start()
}

// parseArgs handles the immediate-exit verbs and returns the selected paths for
// the window otherwise.
func parseArgs(args []string) (pending []string, quit bool) {
	if len(args) == 0 {
		return nil, false
	}
	switch args[0] {
	case "--version", "version":
		fmt.Println(buildVersion)
		return nil, true
	case "--install-shell":
		exitOn("install shell", shell.Install(""))
		return nil, true
	case "--uninstall-shell":
		exitOn("uninstall shell", shell.Uninstall())
		return nil, true
	case "--enable-autostart":
		// The installer task that runs this reads "Receive files sent to this
		// device (start at login)". Starting at login is only half of that: a
		// device that is not discoverable receives nothing, so the box promised
		// something the flag did not deliver. Ticking it now enables both.
		exitOn("enable autostart", autostart.Enable(""))
		exitOn("enable receiving", prefs.SetDiscoverable(true))
		return nil, true
	case "--disable-autostart":
		exitOn("disable autostart", autostart.Disable())
		return nil, true
	case "--receive":
		// A folder named here is an explicit choice, so it is honoured directly.
		// Without one, arrivals go through staging rather than into a location
		// nobody picked (§AG D1).
		dir := ""
		if len(args) > 1 && args[1] != "" {
			dir = args[1]
		}
		runReceive(dir)
		return nil, true
	case "--tray":
		runTray()
		return nil, true
	case "share":
		return args[1:], false
	case "email", "scan", "serve":
		// Right-click "Share by email…" / "Scan for secrets" / "Serve on localhost" (§ZX):
		// the window opens on that task with the paths.
		startIntent = args[0]
		return args[1:], false
	case "quickshare":
		// Right-click quick share (§ZX): no window, link to the clipboard.
		runQuickShare(args[1:])
		return nil, true
	default:
		// Treat bare path arguments as a share too (drag-onto-exe, etc.).
		return args, false
	}
}

func exitOn(what string, err error) {
	if err != nil {
		fmt.Fprintln(os.Stderr, what+":", err)
		os.Exit(1)
	}
}

// runReceive polls the inbox until interrupted, popping a native toast for each
// batch. This is the headless background receiver launched at login by autostart.
//
// An explicit dir is written to directly: naming a folder on the command line IS
// the user choosing one, which is the whole thing staging exists to obtain. With
// no dir, arrivals go through staging and wait for that choice.
func runReceive(dir string) {
	c, err := core.Load()
	if err != nil {
		fmt.Fprintln(os.Stderr, "receive:", err)
		os.Exit(1)
	}
	if !c.HasDeviceKey() {
		fmt.Fprintln(os.Stderr, "receive: this login has no device key; sign in with the app first")
		os.Exit(1)
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt)
	defer stop()
	onEvent := func(e receiver.Event) {
		if e.Err != nil {
			fmt.Fprintln(os.Stderr, "receive:", e.Err)
			return
		}
		for _, r := range e.Received {
			fmt.Printf("saved %s%s -> %s\n", r.FileName, fromSuffix(r.From), r.SavedTo)
		}
		notifyReceived(e.Received)
	}
	if dir != "" {
		fmt.Printf("Share2Us: receiving to %s (Ctrl-C to stop)\n", dir)
		receiver.Loop(ctx, c, dir, receiver.DefaultInterval, onEvent)
		return
	}
	fmt.Println("Share2Us: receiving (Ctrl-C to stop)")
	receiver.StagingLoop(ctx, c, receiver.DefaultInterval, onEvent)
}

func notifyReceived(rs []core.Received) {
	if len(rs) == 0 {
		return
	}
	msg := fmt.Sprintf("Received %s%s", rs[0].FileName, fromSuffix(rs[0].From))
	if len(rs) > 1 {
		msg = fmt.Sprintf("Received %d files", len(rs))
	}
	_ = beeep.Notify("Share2Us", msg, "")
}

func fromSuffix(from string) string {
	if from == "" {
		return ""
	}
	return " from " + from
}

// runTray shows the system-tray icon and runs the background receiver behind it
// until the user quits. Launched at login by autostart.
func runTray() {
	// Single-instance: if a tray already holds the lock, exit quietly. This lets
	// ensureTray() fire on every launch without stacking duplicate tray icons.
	lock, ok := singleton.Acquire(trayInstancePort)
	if !ok {
		return
	}
	defer lock.Release()

	ctx, cancel := context.WithCancel(context.Background())
	// Receive in the background when signed in with a device key; toast on arrival.
	// If the s2u daemon (ADR-035) is already running and owns the receiver, defer
	// to it: the tray still shows its icon and menu, but starting a second inbox
	// poll here would double-download. daemonctl.OwnsReceiver returns false fast
	// when no daemon is installed, so this is a no-op for most users.
	c, err := core.Load()
	if err == nil && c.HasDeviceKey() && !daemonctl.OwnsReceiver() {
		go receiver.StagingLoop(ctx, c, receiver.DefaultInterval, func(e receiver.Event) {
			if e.Err == nil {
				notifyReceived(e.Received)
			}
		})
	}
	// ADR-034: the pre-MFA local trust file is not migrated (never factor-verified).
	lanid.RemoveLegacyTrustFile()
	// One-shot update check: toast + reveal the tray "Update available" item.
	updateReady := make(chan string, 1)
	go func() {
		if info, err := update.Check(ctx, buildVersion, startupUpdateChannel()); err == nil && info.Available {
			_ = beeep.Notify("Share2Us update", "Version "+info.Latest+" is available — open Share2Us to install.", "")
			select {
			case updateReady <- info.Latest:
			case <-ctx.Done():
			}
		}
	}()
	icon := trayIconPNG
	if runtime.GOOS == "windows" {
		icon = trayIconICO
	}
	tray.Run(tray.Options{
		Icon:    icon,
		Tooltip: "Share2Us",
		OnOpen:  launchSelf,
		// Opens where files actually go: the folder the user chose, or the
		// Downloads default when they have not chosen one yet. Reading it per
		// click rather than once at startup means changing the setting takes
		// effect without restarting the tray.
		OnOpenDownloads: func() {
			if folder := incoming.Folder(); folder != "" {
				openPath(folder)
				return
			}
			openPath(receiver.DownloadsDir())
		},
		OnUpdate:    launchSelf, // open the window; the banner has the Install button
		OnQuit:      cancel,
		UpdateReady: updateReady,
	})
}

// launchSelf opens a fresh Share2Us window in a new process (the tray owns this
// process's main thread, so it can't open the Wails window itself).
func launchSelf() {
	exe, err := os.Executable()
	if err != nil {
		return
	}
	_ = exec.Command(exe).Start()
}

// openPath opens a folder in the OS file manager.
func openPath(p string) {
	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "windows":
		cmd = exec.Command("explorer", p)
	case "darwin":
		cmd = exec.Command("open", p)
	default:
		cmd = exec.Command("xdg-open", p)
	}
	_ = cmd.Start()
}

func runWindow(app *App) {
	err := wails.Run(&options.App{
		Title:  "Share2Us",
		Width:  520,
		Height: 640,
		AssetServer: &assetserver.Options{
			Assets: assets,
		},
		BackgroundColour: &options.RGBA{R: 15, G: 17, B: 21, A: 1},
		OnStartup:        app.startup,
		// The title is set again once the frontend is up. OnStartup runs before
		// the window has finished being created on Windows, where the title from
		// the options above can land last and overwrite it — and the address in
		// the title is only useful if it is actually there.
		OnDomReady: func(context.Context) { app.refreshWindowTitle() },
		// Native file drop: dropped file paths are forwarded to the modal.
		DragAndDrop: &options.DragAndDrop{EnableFileDrop: true},
		Windows: &windows.Options{
			WebviewIsTransparent: false,
			WindowIsTranslucent:  false,
		},
		Bind: []interface{}{
			app,
		},
	})
	if err != nil {
		fmt.Fprintln(os.Stderr, "Error:", err.Error())
	}
}

// startupUpdateChannel mirrors App.UpdateChannel for the tray's one-shot check:
// the shared cli-core config.json decides, stable when unset or unreadable.
func startupUpdateChannel() string {
	cfg, err := clicore.LoadConfig()
	if err != nil {
		return update.ChannelStable
	}
	return update.NormalizeChannel(clicore.ResolveUpdateChannel(cfg))
}
