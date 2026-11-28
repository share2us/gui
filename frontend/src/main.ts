import './style.css';

// Backend is window.go.main.App (Wails). Types mirror app.go.
type Status = {
  loggedIn: boolean;
  hasCredential: boolean;
  email: string;
  isApiToken: boolean;
  canReceive: boolean;
  shellInstalled: boolean;
  autostartEnabled: boolean;
  discoverable: boolean;
  alerts: boolean;
};
type ShareRequest = {
  paths: string[];
  target: string;
  recipients?: string[];
  deviceId?: string;
  devicePub?: string;
  devices?: { sessionId: string; publicKey: string; lanFingerprint: string; name: string }[];
  password?: string;
  oneTime?: boolean;
  expires?: string;
  keep?: boolean;
  allowReshare?: boolean;
  note?: string;
};
type ShareOutcome = { path: string; ok: boolean; link?: string; error?: string };
type LoginInfo = { userCode: string; verificationUrl: string; verificationUri: string };
// A file that has arrived and is waiting in staging until the user says where it
// goes. Deliberately not written to a default folder behind their back.
type Incoming = { id: string; name: string; size: number; from: string; at: string; file: string; filed?: boolean; savedTo?: string };

type UpdateInfo = { available: boolean; current: string; latest: string; assetUrl: string; assetName: string; page: string; channel: string; prerelease: boolean };
type PeerCheck = { status: 'new' | 'same' | 'changed' | 'unknown'; code: string; previousCode: string };

// What a device is REMEMBERED by. The per-session certificate is regenerated
// every time a device restarts, so remembering that value made an honest reboot
// look like an impostor — the exact prompt W-M4 exists to keep meaningful,
// firing on the one case it should never fire on. The identity from a verified
// device card is stable and cannot be worn by anyone else, so it is the key;
// the certificate remains the fallback for a peer that publishes no card.
function peerKey(p: { identity?: string; fingerprint: string }): string {
  return p.identity || p.fingerprint;
}
// What the send is waiting on while the user answers.
type PeerPrompt = { name: string; fingerprint: string; dest: string; check: PeerCheck };

type NetProfile = { category: number; name: string; supported: boolean };
// Mirrors internal/netprofile.Category. 0 is "could not tell": the UI stays
// silent on it rather than guessing at the user's network.
const NET_PUBLIC = 1;

type LanPeer = {
  name: string; addr: string; dest: string; code: string; mode: string;
  fingerprint: string; isBroadcast: boolean; fileName: string; fileSize: number;
  // identity is the device's stable fingerprint from its verified device card;
  // address is the bare host, so a named device can show both. aliased marks a
  // name THIS user gave the device rather than one the device gave itself.
  identity?: string; address?: string; aliased?: boolean;
  // Found by probing the subnet rather than by mDNS, so "nearby" may mean "over
  // the tailnet".
  viaScan?: boolean; viaTailscale?: boolean;
  // appVersion is the Share2Us build stamp the device advertised over mDNS
  // (cli-core v0.60.0+); empty when it announced none.
  appVersion?: string;
  // compat is how our version relates to this peer's: 'ok', 'older' (compatible
  // but the peer is behind us), 'incompatible' (too far apart to transfer), or
  // 'unknown'. We warn on 'older' and block sending on 'incompatible'.
  compat?: string;
};
type LanRequest = { id: string; from: string; name: string; size: number; fingerprint: string; senderName: string; code: string; action: string; trusted?: boolean };
// An in-flight (or just-finished) LAN transfer, shown in the Transfers section
// with a live bar, speed, and ETA. speed is a smoothed bytes/sec; endedAt is set
// once done reaches total (the row lingers briefly, then clears).
type Transfer = {
  id: string;
  dir: 'send' | 'recv' | 'download';
  name: string;
  done: number;
  total: number;
  startedAt: number; // ms
  lastAt: number; // ms of the last update
  lastDone: number; // bytes at the last update
  speed: number; // smoothed bytes/sec
  endedAt?: number; // ms when done reached total
  // state drives the controls: 'active' (pause/cancel), 'paused' (resume/cancel,
  // bar frozen), 'interrupted' (link dropped or the other side paused; resume/
  // cancel). A send and a receive can both be controlled; a download cannot.
  state?: 'active' | 'paused' | 'interrupted';
  // controllable is which binding set drives this transfer ('send' or 'recv'); ''
  // for a download, which has no cancel yet. id doubles as the backend control id.
  controllable?: 'send' | 'recv' | '';
};
type TrustedDevice = { fingerprint: string; name: string; mode: 'ask' | 'auto' };
type TrustChallenge = { challengeId: string; factor: string; sentTo: string; verifyCode: string; safetyNumber: string; expiresIn: number };
type TrustPrompt = TrustChallenge & { fingerprint: string; name: string; mode: string; error: string; busy: boolean };
type ClipSuggestion = { kind: 'image' | 'text' | 'none'; preview: string; ext: string };
type Activity = { kind: string; peer: string; name: string; size: number; ts: number; link?: string };
type BcConn = { fingerprint: string; name: string; peer: string; sent: number; total: number; done: boolean; err: string };
type BroadcastState = { active: boolean; name: string; size: number; access: string; downloading: BcConn[]; completed: BcConn[] };
type DownloadResult = { name: string; fingerprint: string; from: string; trusted: boolean };
// One of the account's own signed-in devices, reachable over the internet rather
// than the local network. hasKey is false until that device has signed in and
// registered an encryption key, and a device without one cannot be sent to.
type CloudDevice = { sessionId: string; name: string; label: string; publicKey: string; hasKey: boolean; current: boolean; lanFingerprint: string };
// One of the account's own coding-agent sessions, reachable to send a file to.
type AgentSession = { agentId: string; sessionId: string; deviceId: string; deviceName: string; tool: string; name: string; status: string; lastSeen: string; alias: string; pinned: boolean; hidden: boolean };
type SendToAgentResult = { requestId: string; status: string; transport: string; busy: boolean };
type SendToAgentRequest = { agentId: string; sessionId: string; filePath: string; prompt: string; inbox: boolean };
type AgentStatus = { requestId: string; status: string; result: string; needsRebind: boolean };
// An incoming agent hop awaiting this account's approval. createdAt is an ISO
// string from the API; the prompt stays sealed until it is delivered.
type PendingAgentRequest = { id: string; senderDeviceId: string; senderName: string; tool: string; hasFile: boolean; createdAt: string };
// Per-agent send controls, held in state so a re-render never loses a typed
// prompt or a picked file. requestId tracks the last send so its status can be polled.
type AgentSendUI = { filePath: string; fileName: string; prompt: string; busy: boolean; result: string; error: string; requestId?: string };

type ScanFinding = { path: string; line: number; rule: string; description: string; redacted: string; high: boolean };
type ScanResult = { files: number; skipped: number; truncated: boolean; findings: ScanFinding[] };

interface AppBackend {
  Status(): Promise<Status>;
  PendingPaths(): Promise<string[]>;
  StartIntent(): Promise<string>;
  ScanSecrets(paths: string[]): Promise<ScanResult>;
  StartServe(path: string): Promise<{ url: string; path: string }>;
  StopServe(): Promise<void>;
  OpenServed(): Promise<void>;
  PickFiles(): Promise<string[]>;
  Share(req: ShareRequest): Promise<ShareOutcome[]>;
  ListDevices(): Promise<CloudDevice[]>;
  ListAgents(): Promise<AgentSession[]>;
  SendToAgent(req: SendToAgentRequest): Promise<SendToAgentResult>;
  AgentStatus(requestId: string): Promise<AgentStatus>;
  ListPendingRequests(): Promise<PendingAgentRequest[]>;
  ApproveAgentRequest(id: string): Promise<void>;
  AllowAgentSender(senderDeviceId: string): Promise<void>;
  PinAgent(agentId: string, pinned: boolean): Promise<void>;
  HideAgent(agentId: string, hidden: boolean): Promise<void>;
  RenameAgent(agentId: string, name: string): Promise<void>;
  BeginLogin(): Promise<LoginInfo>;
  CompleteLogin(): Promise<Status>;
  SetAutostart(on: boolean): Promise<void>;
  SetShellIntegration(on: boolean): Promise<void>;
  Logout(): Promise<void>;
  AddPasted(ext: string, dataB64: string): Promise<string>;
  ClipboardSuggestion(): Promise<ClipSuggestion>;
  AddClipboard(kind: string): Promise<string>;
  CheckUpdate(): Promise<UpdateInfo>;
  ApplyUpdate(): Promise<void>;
  IsStoreManaged(): Promise<boolean>;
  UpdateChannel(): Promise<string>;
  BuildVersion(): Promise<string>;
  IncomingList(): Promise<Incoming[]>;
  IncomingFolder(): Promise<string>;
  SetIncomingFolder(dir: string): Promise<void>;
  ChooseIncomingFolder(): Promise<string>;
  SaveIncoming(id: string): Promise<string>;
  DiscardIncoming(id: string): Promise<void>;
  SetUpdateChannel(channel: string): Promise<void>;
  LanSend(paths: string[], dest: string, password: string): Promise<ShareOutcome[]>;
  PauseSend(id: string): Promise<void>;
  ResumeSend(id: string): Promise<void>;
  CancelSend(id: string): Promise<void>;
  PauseIncoming(id: string): Promise<void>;
  CancelIncoming(id: string): Promise<void>;
  LanBrowse(deep: boolean): Promise<LanPeer[]>;
  LocalAddresses(): Promise<string[]>;
  PeerCheck(name: string, fingerprint: string): Promise<PeerCheck>;
  PeerRemember(name: string, fingerprint: string): Promise<void>;
  PeerAlias(identity: string, name: string): Promise<void>;
  PeerForget(name: string): Promise<void>;
  NetworkProfile(): Promise<NetProfile>;
  OpenNetworkSettings(): Promise<void>;
  SetDiscoverable(on: boolean): Promise<void>;
  SetAlerts(on: boolean): Promise<void>;
  Alert(title: string, body: string): Promise<void>;
  Beep(): Promise<void>;
  RespondLanRequest(id: string, accept: boolean): Promise<void>;
  RespondCloudFallback(id: string, proceed: boolean): Promise<void>;
  TrustDevice(fingerprint: string, name: string, mode: string): Promise<TrustChallenge>;
  VerifyTrust(challengeId: string, code: string): Promise<void>;
  SetTrustMode(fingerprint: string, mode: string): Promise<void>;
  UntrustDevice(fingerprint: string): Promise<void>;
  ListTrusted(): Promise<TrustedDevice[]>;
  StartBroadcast(path: string, access: string): Promise<BroadcastState>;
  StopBroadcast(): Promise<void>;
  BroadcastStats(): Promise<BroadcastState>;
  LanDownload(addr: string, fingerprint: string, name: string, size: number): Promise<DownloadResult>;
  ActivityLog(): Promise<Activity[]>;
  ClearActivity(): Promise<void>;
  GetScanInterval(): Promise<number>;
  SetScanInterval(sec: number): Promise<void>;
}
const backend = (): AppBackend => (window as any).go.main.App;

type View = 'home' | 'share' | 'broadcast' | 'scan' | 'serve';
type Dest = 'nearby' | 'broadcast' | 'mydevice' | 'agent' | 'public' | 'private' | 'only-me';

const state = {
  view: 'home' as View,
  scan: null as { busy: boolean; result: ScanResult | null; error: string } | null, // "Scan for secrets" (§ZX)
  serve: null as { busy: boolean; url: string; error: string; copied: boolean } | null, // "Serve on localhost" (§ZX)
  focusRecipients: false as boolean, // "Share by email…": keep the email field focused across repaints until typed in
  paths: [] as string[],
  status: null as Status | null,
  peers: [] as LanPeer[],
  browsing: false as boolean,
  requests: [] as LanRequest[],
  trustPrompt: null as TrustPrompt | null, // ADR-034 code entry after 'Trust this device'
  activity: [] as Activity[],
  trusted: [] as TrustedDevice[],
  bc: null as BroadcastState | null, // live broadcast
  discCode: '' as string,
  discAddr: '' as string, // this device's own ip:port, so the user can match it against a device list without hunting for it
  localAddrs: [] as string[],
  confirmDrop: null as { id: string; name: string } | null, // deleting an unsaved arrival is not undoable, so it is confirmed
  renamePeer: null as { identity: string; name: string; addr: string } | null,
  netProfile: null as NetProfile | null, // every IPv4 this machine has, for the strip's tooltip
  discSafety: '' as string, // this device's safety number (compare before trusting it from elsewhere)
  clip: null as ClipSuggestion | null,
  theme: 'dark' as 'dark' | 'light',
  update: null as UpdateInfo | null,
  storeManaged: false as boolean, // Microsoft Store build/install -> updater hidden
  updateChannel: 'stable' as string, // 'stable' | 'beta'; shared with the CLI via config.json

  incoming: [] as Incoming[], // staged arrivals awaiting a save location
  incomingFolder: '' as string, // remembered destination; '' means ask each time
  pendingRemember: '' as string, // folder just used, offered as the default once
  peerPrompt: null as PeerPrompt | null, // W-M4: asked on first sight, and when a known device changes identity
  settingsOpen: false as boolean, // survives re-renders; see settingsBlock()
  shaiOpen: false as boolean,
  updateOpen: false as boolean,
  updateChecking: false as boolean,
  feedLoading: true as boolean, // first paint only: hold the feed's size until its data lands // the update panel; the dot is the notification // the coming-soon panel behind the header launcher
  // The device chosen to send to. Picking one SELECTS it rather than sending
  // immediately, so the button can name it truthfully and there is a moment to
  // notice you picked the wrong machine before the file leaves.
  picked: null as { dest: string; name: string } | null,
  scanInterval: 60 as number,
  buildVersion: '' as string,
  // Active LAN transfers (both directions), keyed by a stable id. Shown in the
  // Transfers section with a bar, speed, and ETA while they run; a finished one
  // lingers a moment, then clears (the Recent section keeps the lasting record).
  transfers: {} as Record<string, Transfer>,
  // share modal
  dest: 'nearby' as Dest,
  // Which half of the send flow is showing. Derived from dest so the two can
  // never disagree; switching modes picks that half's default destination.
  sendMode: 'device' as 'device' | 'link',
  bcAccess: 'approve' as 'all' | 'trusted' | 'approve',
  optionsOpen: false as boolean,
  netDest: '' as string,
  recipients: '' as string, // typed into the private-link path; survives a repaint
  cloudDevices: [] as CloudDevice[], // the account's own devices, for an over-the-internet send
  cloudDevicesLoading: false as boolean,
  cloudDevicesError: '' as string,
  agents: [] as AgentSession[], // the account's own coding-agent sessions
  agentsLoading: false as boolean,
  agentsError: '' as string,
  agentsLoaded: false as boolean, // loaded once; an empty list is a valid answer, so do not refetch on every render
  pendingRequests: [] as PendingAgentRequest[], // incoming agent hops awaiting this account's approval
  pendingLoading: false as boolean,
  pendingError: '' as string, // inline, under the section, so an approve failure does not vanish as a toast
  agentSend: {} as Record<string, AgentSendUI>, // per-agent picked file + prompt + result, keyed by agent id (or session id)
  pickedAgent: '' as string, // which agent is selected in the Share flow's agent destination
  renameAgent: null as { agentId: string; name: string; serverName: string } | null, // agent rename overlay
  hiddenAgentsOpen: false as boolean, // the "Hidden agents" dropdown in the agent picker
  recentOpen: (localStorage.getItem('s2u-recent-open') === '1') as boolean, // Recent dropdown; default collapsed
  pickedCloud: [] as { sessionId: string; publicKey: string; name: string; lanFingerprint: string }[],
  // A device send that is about to be uploaded, waiting on the user to accept the
  // cost. Null when there is nothing to ask.
  cloudAsk: null as { id: string; deviceNames: string[]; sizeBytes: number; directWasPossible: boolean } | null,
  // login
  loginPhase: 'idle' as 'idle' | 'waiting' | 'error',
  loginInfo: null as LoginInfo | null,
  loginError: '' as string,
  // Set when an API call comes back unauthorized: the saved credential was
  // rejected or the session was revoked server-side. The app still "looks"
  // signed in (loggedIn reads the local file, not the server), so this drives a
  // persistent "session expired, sign in again" banner — the actionable recovery
  // the raw "unauthorized" error never offered.
  sessionExpired: false as boolean,
  // download confirm overlay
  dl: null as (LanPeer & { trust?: boolean; check?: PeerCheck }) | null,
  // cloud share result (persistent copyable link)
  shareResult: null as { name: string; link: string; kind: string } | null,
};

const root = document.querySelector<HTMLDivElement>('#app')!;

function applyTheme() { document.documentElement.setAttribute('data-theme', state.theme); }
function initTheme() { state.theme = localStorage.getItem('s2u-theme') === 'light' ? 'light' : 'dark'; applyTheme(); }
function toggleTheme() { state.theme = state.theme === 'dark' ? 'light' : 'dark'; localStorage.setItem('s2u-theme', state.theme); applyTheme(); render(); }

async function boot() {
  initTheme();
  root.innerHTML = `<div class="loading">Loading…</div>`;
  try {
    const [status, paths] = await Promise.all([backend().Status(), backend().PendingPaths()]);
    state.status = status;
    state.paths = paths || [];
    state.scanInterval = await backend().GetScanInterval().catch(() => 60);
    state.localAddrs = await backend().LocalAddresses().catch(() => []) || [];
    state.netProfile = await backend().NetworkProfile().catch(() => null);
    state.storeManaged = await backend().IsStoreManaged().catch(() => false);
    state.updateChannel = await backend().UpdateChannel().catch(() => 'stable');
    state.buildVersion = await backend().BuildVersion().catch(() => '');
    state.incomingFolder = await backend().IncomingFolder().catch(() => '');
    await refreshIncoming();
    state.bc = await backend().BroadcastStats().catch(() => null);
    if (state.bc && !state.bc.active) state.bc = null;
    // Opened via a right-click verb with files: Open -> the Share modal; "Share by
    // email…" -> the same with "Only these people" picked and the email field focused;
    // "Scan for secrets" -> the scan view (§ZX).
    const intent = state.paths.length ? await backend().StartIntent().catch(() => '') : '';
    if (state.paths.length) state.view = intent === 'scan' ? 'scan' : intent === 'serve' ? 'serve' : 'share';
    if (intent === 'email') { state.sendMode = 'link'; state.dest = 'private'; state.focusRecipients = true; }
    render();
    if (intent === 'scan') void runScan();
    if (intent === 'serve') void startServe();
    setupListeners();
    refreshActivity();
    loadTrusted();
    if (!state.storeManaged) checkForUpdate();
    checkClipboard();
    findNearby(); // populate nearby devices/broadcasts on open
    // The feed's three sections all arrive asynchronously; release the reserved
    // space once the first round has landed, whether or not it found anything.
    void Promise.allSettled([refreshActivity(), refreshIncoming()]).then(() => {
      state.feedLoading = false;
      if (state.view === 'home') render();
    });
    startScanTimer();
    void refreshPending();
    startPendingTimer();
  } catch (e) {
    root.innerHTML = `<div class="error-box">Could not start: ${escapeHtml(String(e))}</div>`;
  }
}

function render(): void {
  renderSessionBanner();
  if (state.view === 'share') return renderShare();
  if (state.view === 'broadcast') return renderBroadcast();
  if (state.view === 'scan') return renderScan();
  if (state.view === 'serve') return renderServe();
  return renderHome();
}

// The cloud-cost prompt has to be reachable from EVERY view, not just home.
//
// It first lived only in renderHome's overlay stack, alongside the
// incoming-request dialog — and would never have appeared, because a device send
// is started from the SHARE view and that is where the user is standing when the
// answer is needed. An overlay asking permission to spend money must render
// wherever the question can arise, so each view includes this slot.
function cloudAskSlot(): string {
  return state.cloudAsk ? cloudAskOverlay(state.cloudAsk) : '';
}

// ---- Header ----------------------------------------------------------------

function header(): string {
  const s = state.status!;
  // Update sits beside the account because both answer the same question: is this
  // app of mine in good order? The dot IS the notification, so nothing appears or
  // disappears and the row never reflows (design rule: no layout shift).
  const upd = state.storeManaged
    ? ''
    : `<button class="icon-btn upd-btn${state.update?.available ? ' has-dot' : ''}" id="check-update" aria-label="${state.update?.available ? 'Install the new version of Share2Us' : 'Check for a new version of Share2Us'}" title="${state.update?.available ? 'A new version of Share2Us is ready to install' : 'Check for a new version of Share2Us'}"><svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2v7"/><path d="M5 6.5 8 9.5l3-3"/><path d="M2.5 11.5v1a1.5 1.5 0 0 0 1.5 1.5h8a1.5 1.5 0 0 0 1.5-1.5v-1"/></svg></button>`;
  return `<header class="modal-head">
    ${
      s.loggedIn
        ? `<span class="who" title="${escapeHtml(s.email)}">${escapeHtml(s.email)}</span>`
        : `<button class="btn-hdr" id="login-btn">Login</button>`
    }
    <div class="head-actions">
      <button class="icon-btn shai-btn" id="shai-open" title="Shai — coming soon">✦</button>
      ${upd}
    </div>
  </header>`;
}



// Persistent status strip along the bottom. Discoverability lives here rather
// than inside a collapsed Settings block, because it decides whether anyone can
// find this machine and hiding it produced a "nearby share is not working"
// report that was nothing of the kind. The theme toggle sits at the far left:
// it is set once and then never touched, so it does not deserve header space.
function statusStrip(): string {
  const on = !!state.status?.discoverable;
  const code = on && state.discCode ? ` · code ${escapeHtml(state.discCode)}` : '';
  const near = state.peers.filter((p) => !p.isBroadcast).length;
  // This device's own address, in a slot of its own and shown WHATEVER the state.
  //
  // It used to live inside the sentence beside "Discoverable", which meant the
  // one question it answers — standing at a second laptop, which of these two
  // machines is 192.168.15.114? — could only be answered while discoverable was
  // already on. Turning it off, the moment you might be checking why the other
  // laptop cannot see you, took the address away with it. It falls back to the
  // interface address when there is no listener to report a port.
  const self = state.discAddr || state.localAddrs[0] || '';
  const alsoOn = state.localAddrs.length > 1 ? ` This machine also answers on ${escapeHtml(state.localAddrs.slice(1).join(', '))}.` : '';
  const selfTitle = self
    ? `This device is ${escapeHtml(self)}${on && state.discCode ? `, verify code ${escapeHtml(state.discCode)}` : ''}. Give it to the person sending to you.${alsoOn}`
    : 'This device has no network address right now.';
  return `<div class="status-strip">
    <button class="strip-theme" id="theme-toggle" title="Toggle light/dark">${state.theme === 'dark' ? '☀' : '☾'}</button>
    <span class="strip-dot${on ? '' : ' off'}"></span>
    <span class="strip-txt">${on ? `Discoverable${near ? ` · ${near} nearby` : ''}${code}` : 'Not discoverable'}</span>
    <span class="strip-sp"></span>
    <span class="strip-self" title="${selfTitle}">${self ? `This device ${escapeHtml(self)}` : 'No address'}</span>
    <button class="strip-link" id="open-settings">Settings</button>
  </div>`;
}

// Shai's shell. The agent, chat and voice are not built (todo I); this says so
// plainly and describes what it will do, including the part people are right to
// ask about first: what it will never do without permission.
//
// Drawn as unmistakably unavailable rather than dressed up as live, because a
// control that looks working and does nothing gets reported as a bug.
function shaiPanel(): string {
  if (!state.shaiOpen) return '';
  return `<div class="shai-panel" id="shai-panel">
    <div class="shai-head">
      <span class="shai-av">✦</span>
      <b>Shai</b>
      <span class="shai-soon">Coming soon</span>
      <button class="ib" id="shai-close" title="Close" style="margin-left:auto">✕</button>
    </div>
    <div class="shai-body">
      Ask for the outcome and Shai does the steps, instead of you finding the screen:
      <ul>
        <li><b>“Send this folder to my laptop”</b></li>
        <li><b>“Make a link that expires tomorrow”</b></li>
        <li><b>“Who downloaded the report?”</b></li>
      </ul>
      Anything that cannot be undone, such as revoking a link, deleting a share or
      trusting a device, it asks you to confirm first. It can never do more than
      you can.
    </div>
    <div class="shai-ask">Ask Shai…<span class="shai-mic">🎙</span></div>
  </div>`;
}

// ---- Home ------------------------------------------------------------------


// Build stamp in the window footer. Always rendered, even before the value
// arrives, so it can never appear late and reflow the frame (design rule: no
// layout shift). Click copies it, because the point of showing it is to be able
// to quote it in a bug report.
// The version line is always rendered, so hanging the project links off it costs
// no layout shift — unlike giving them a block of their own. Share2Us is
// GPL-3.0-only; a copyleft binary should say where its source lives.
function buildStrip(): string {
  const v = state.buildVersion;
  return `<div class="build-strip">
    <span id="build-strip" class="build-ver-wrap" title="${v ? 'Click to copy' : ''}">${
      v ? `version <span class="build-ver">${escapeHtml(v)}</span>` : '&nbsp;'
    }</span>
    <span class="build-links">
      <button class="strip-link ext-link" data-href="https://share2.us" title="share2.us">share2.us</button>
      <button class="strip-link ext-link" data-href="https://github.com/share2us" title="Source code on GitHub (GPL-3.0-only)">source</button>
    </span>
  </div>`;
}

function renderHome(): void {
  // Preserve the feed's scroll position across the full innerHTML replacement.
  // Progress events repaint the home view several times a second, and without
  // this each repaint reset the feed to the top, so during a transfer the user
  // could not scroll down to Recent: it snapped back up repeatedly.
  const prevScroll = root.querySelector('.feed-scroll')?.scrollTop ?? 0;
  root.innerHTML = `<div class="modal">
    ${header()}
    ${updatePanel()}
    ${loginProgress()}
    <div class="home">
      <button class="share-cta" id="open-share"><span class="plus">+</span> Share a file</button>
      <div class="feed-scroll">${state.feedLoading ? feedSkeleton() : `${sectionAgentRequests()}${sectionTransfers()}${sectionNearby()}${sectionIncoming()}${sectionRecent()}`}</div>
      ${settingsBlock()}
    </div>
    ${cloudAskSlot()}
    ${state.requests.length ? requestOverlay(state.requests[0]) : ''}
    ${state.trustPrompt && !state.requests.length ? trustCodeOverlay(state.trustPrompt) : ''}
    ${state.peerPrompt ? peerConfirmOverlay(state.peerPrompt) : ''}
    ${state.dl ? downloadOverlay(state.dl) : ''}
    ${state.confirmDrop ? dropConfirmOverlay(state.confirmDrop) : ''}
    ${state.renamePeer ? renamePeerOverlay(state.renamePeer) : ''}
    ${state.renameAgent ? renameAgentOverlay(state.renameAgent) : ''}
    ${state.shareResult ? shareResultOverlay(state.shareResult) : ''}
    ${shaiPanel()}
    ${statusStrip()}
    ${buildStrip()}
  </div>`;
  if (prevScroll > 0) {
    const fs = root.querySelector('.feed-scroll');
    if (fs) fs.scrollTop = prevScroll;
  }
  wire();
}

// Home is three separate questions, not one list: who can I reach, what has
// arrived that I have not filed, and what happened lately. They used to share a
// single "Activity & nearby" feed, which answered none of them well.
// Windows filters by network classification, so a rule scoped to Private does
// nothing on a network it calls Public — discovery and inbound transfers are
// dropped with nothing on screen to say why. Shown only when the OS actually
// reported Public: an undetermined answer says nothing at all.
function publicNetworkNotice(): string {
  const p = state.netProfile;
  if (!p || !p.supported || p.category !== NET_PUBLIC) return '';
  const where = p.name ? ` (${escapeHtml(p.name)})` : '';
  return `<div class="warn-line" id="net-public-note">
    Windows has this network${where} set to <b>Public</b>, which blocks other devices from reaching this one. Sharing still works if you set it to Private, and that is only safe on a network you trust, like your own home or office.
    <button class="btn-mini" id="open-net-settings">Open network settings</button>
  </div>`;
}

function sectionNearby(): string {
  const rows: string[] = [];
  for (const p of state.peers.filter((x) => x.isBroadcast)) rows.push(bcastRow(p));
  if (state.bc && state.bc.active) rows.push(liveRow(state.bc));
  for (const p of state.peers.filter((x) => !x.isBroadcast)) rows.push(nearbyRow(p));
  const body = rows.length
    ? rows.join('')
    : `<div class="empty">No devices found. A device appears here only while Share2Us is open on it <b>and</b> its “Discoverable on local network” setting is on — check that over there first, then press ↻. Devices are looked for by name and by probing this network directly, so a device on the same network should appear even if its name does not.</div>`;
  return `${publicNetworkNotice()}<div class="sec-head"><b>Nearby</b><button class="refresh" id="nearby-find" aria-label="Scan for nearby devices again" title="Look for nearby devices now, checking every address on this network. The automatic check every ${state.scanInterval || 60}s is a lighter one. This does not update the app.">↻</button></div>${body}`;
}

// Only rendered when something is waiting: an empty section would be a permanent
// reminder of nothing.
// Incoming agent hops waiting on this account's say-so. Approval is account-wide,
// not tied to the target device, so this list lets the user clear a request aimed
// at any of their machines (including a headless one) from here. Renders nothing
// until there is something to approve, so it never reserves empty space.
function agentRequestRow(r: PendingAgentRequest): string {
  const who = r.senderName?.trim() || (r.senderDeviceId ? r.senderDeviceId.slice(0, 10) : 'an unknown device');
  const tool = r.tool?.trim() ? escapeHtml(r.tool) : 'agent';
  const when = ago(Math.floor(Date.parse(r.createdAt) / 1000));
  const meta = [tool, r.hasFile ? 'sends a file' : '', when].filter(Boolean).map(escapeHtml).join(' · ');
  return `<div class="item agent-req" data-id="${escapeHtml(r.id)}">
    <div class="ico">🤝</div>
    <div class="line"><b>${escapeHtml(who)}</b> <span class="meta">· ${meta}</span></div>
    <div class="acts">
      <button class="btn-mini approve-agent" data-id="${escapeHtml(r.id)}">Approve</button>
      <button class="btn-mini allow-agent" data-sender="${escapeHtml(r.senderDeviceId)}" style="background:transparent;color:var(--text-2)">Always allow</button>
    </div>
  </div>`;
}

function sectionAgentRequests(): string {
  const err = state.pendingError
    ? `<div class="warn-line" style="color:var(--danger)">${escapeHtml(state.pendingError)}</div>`
    : '';
  if (!state.pendingRequests.length) {
    return err ? `<div class="sec-head"><b>Agent requests</b></div>${err}` : '';
  }
  const rows = state.pendingRequests.map(agentRequestRow).join('');
  return `<div class="sec-head"><b>Agent requests</b><span class="meta">waiting for your approval</span></div>${rows}${err}`;
}

// Live transfers, both directions, newest first. Rendered only while something is
// in flight (or just finished): an always-present empty section would reserve a
// band of nothing. Each row keeps a fixed shape (bar + stat line) so it does not
// reflow as the numbers tick (design rule: no layout shift).
function sectionTransfers(): string {
  const items = Object.values(state.transfers).sort((a, b) => b.startedAt - a.startedAt);
  if (!items.length) return '';
  return `<div class="sec-head"><b>Transfers</b><span class="meta">in progress</span></div>${items.map(transferRow).join('')}`;
}

function transferRow(t: Transfer): string {
  const pct = t.total > 0 ? Math.min(100, Math.floor((t.done / t.total) * 100)) : 0;
  const paused = t.state === 'paused' || t.state === 'interrupted';
  const done = !paused && (!!t.endedAt || (t.total > 0 && t.done >= t.total));
  const elapsed = ((t.endedAt || Date.now()) - t.startedAt) / 1000;
  const remain = !done && !paused && t.speed > 0 && t.total > 0 ? (t.total - t.done) / t.speed : NaN;
  // ↑ sending (this device is the source), ↓ receiving/downloading.
  const arrow = t.dir === 'send' ? '↑' : '↓';
  const verb = t.dir === 'send' ? 'Sending' : t.dir === 'download' ? 'Downloading' : 'Receiving';
  const sizePart = t.total > 0 ? `${fmtBytes(t.done)} / ${fmtBytes(t.total)}` : fmtBytes(t.done);
  let stats: string;
  if (done) {
    stats = `done ✓ · ${fmtBytes(t.total || t.done)} in ${fmtDur(elapsed)}`;
  } else if (paused) {
    const word = t.state === 'interrupted' ? 'interrupted' : 'paused';
    const hint = t.dir === 'recv' && t.state === 'paused' ? ' · the sender can resume' : '';
    stats = `${word} · ${sizePart}${hint}`;
  } else {
    stats = [sizePart, fmtSpeed(t.speed), `ETA ${fmtDur(remain)}`, fmtDur(elapsed)].join(' · ');
  }

  // Controls carry the backend control id (t.id). A send can pause/resume/cancel;
  // a receive can pause/cancel (resume is sender-driven); a download has none.
  const id = escapeHtml(t.id);
  const pauseBtn = `<button class="ib xfer-act" data-xid="${id}" data-act="${t.controllable === 'send' ? 'pause' : 'rpause'}" title="Pause" aria-label="Pause transfer">⏸</button>`;
  const resumeBtn = `<button class="ib xfer-act" data-xid="${id}" data-act="resume" title="Resume" aria-label="Resume transfer">▶</button>`;
  const cancelBtn = `<button class="ib xfer-act" data-xid="${id}" data-act="${t.controllable === 'send' ? 'cancel' : 'rcancel'}" title="Cancel" aria-label="Cancel transfer">✕</button>`;
  let btns = '';
  if (!done && t.controllable === 'send') btns = (paused ? resumeBtn : pauseBtn) + cancelBtn;
  else if (!done && t.controllable === 'recv') btns = (paused ? '' : pauseBtn) + cancelBtn;

  return `<div class="item xfer">
    <div class="ico ${t.dir === 'send' ? 'out' : 'rx'}">${arrow}</div>
    <div class="line xfer-main">
      <div class="xfer-top"><b>${escapeHtml(t.name)}</b> <span class="meta">· ${verb}</span></div>
      <span class="bar${done ? ' done' : ''}${paused ? ' paused' : ''}"><span style="width:${pct}%"></span></span>
      <div class="xfer-stats meta">${escapeHtml(stats)}</div>
    </div>
    <div class="acts">${btns}<span class="pct">${pct}%</span></div>
  </div>`;
}

function sectionIncoming(): string {
  // The offer to remember a folder must outlive the list. Saving the LAST
  // waiting file empties it, and an early return here made the offer disappear
  // at exactly the moment it was earned.
  const remember = state.pendingRemember
    ? `<div class="warn-line">Always save received files to <b>${escapeHtml(state.pendingRemember)}</b>?
         <button class="btn-mini" id="remember-folder">Always save here</button>
         <button class="btn-mini" id="remember-dismiss" style="background:transparent;color:var(--text-2)">Not now</button></div>`
    : '';
  if (!state.incoming.length) {
    return remember ? `<div class="sec-head"><b>Incoming</b></div>${remember}` : '';
  }
  const rows = state.incoming
    .map((f) => {
      // A filed arrival is already on disk where the user asked. It is listed so a
      // one-off can still go elsewhere, so it must not claim to be waiting.
      const where = f.filed
        ? ` · saved to ${escapeHtml(f.savedTo || 'your folder')}`
        : ` · from ${escapeHtml(f.from)}`;
      const act = f.filed ? 'Save another copy somewhere else' : 'Save to this device';
      // The ✕ means two different things, so it says which. On a waiting file it
      // deletes the copy nobody has saved yet; on a filed one the file is already
      // the user's, in the folder they chose, so it only leaves this list.
      const drop = f.filed ? 'Remove from this list (your saved file is kept)' : 'Delete this file without saving it';
      return `<div class="item inc-row" data-id="${escapeHtml(f.id)}" title="${act}">
      <div class="ico">${f.filed ? '✓' : '📥'}</div>
      <div class="line"><b>${escapeHtml(f.name)}</b> <span class="meta">· ${fmtBytes(f.size)}${where}</span></div>
      <div class="acts"><button class="ib save-incoming" data-id="${escapeHtml(f.id)}" title="${act}">⤓</button><button class="ib drop-incoming" data-id="${escapeHtml(f.id)}" data-filed="${f.filed ? '1' : ''}" data-name="${escapeHtml(f.name)}" title="${drop}" aria-label="${drop}">✕</button></div>
    </div>`;
    })
    .join('');
  const anyWaiting = state.incoming.some((f) => !f.filed);
  return `<div class="sec-head"><b>Incoming</b><span class="meta">${anyWaiting ? 'waiting to be saved' : 'recently received'}</span></div>${rows}${remember}`;
}

// Placeholder rows at the height of the real ones, so the opening frame is the
// size the loaded frame will be.
function feedSkeleton(): string {
  const row = `<div class="item sk"><div class="ico sk-b"></div><div class="line"><span class="sk-b sk-line"></span></div></div>`;
  return `<div class="sec-head"><b>Nearby</b></div>${row}${row}`;
}

// Capped at five. The full history lives in the portal rather than being rebuilt
// here, so this stays a glance and not a second product.
function sectionRecent(): string {
  const all = state.activity;
  if (!all.length) return '';
  const rows = all.slice(0, 5).map(logRow).join('');
  const more = all.length > 5
    ? `<div class="item log"><div class="line"><button class="strip-link" id="open-history">Show all in the portal ↗</button></div></div>`
    : '';
  // A dropdown so a long activity list never crowds the feed below it. Collapsed
  // by default; the choice is remembered. Matches the .opt-card collapse pattern.
  return `<details class="sec-collapse" id="recent-sec"${state.recentOpen ? ' open' : ''}>
    <summary class="sec-summary"><span class="sec-caret" aria-hidden="true">▸</span><b>Recent</b><span class="sec-count">${all.length}</span></summary>
    <div class="sec-collapse-body">${rows}${more}</div>
  </details>`;
}


function bcastRow(p: LanPeer): string {
  return `<div class="item warn">
    <div class="ico bc">📡</div>
    <div class="line"><b>${escapeHtml(p.name)}</b> · ${escapeHtml(p.fileName)} <span class="meta">${fmtBytes(p.fileSize)}</span></div>
    <div class="acts">${peerVerTag(p)}<span class="warn-ic" title="Unverified until you download">⚠</span><button class="ib on dl-btn" data-fp="${escapeHtml(p.fingerprint)}" title="Download">↓</button></div>
  </div>`;
}

// A device is named when it told us its name (a verified card, or mDNS) or when
// this user named it. Otherwise the fallback IS the address, and repeating it as
// both name and detail would just look broken.
function peerNamed(p: LanPeer): boolean {
  if (!p.name) return false;
  // Derive the host from addr when the backend did not send one separately, so a
  // name that is really just the address is still recognised as no name.
  const host = p.address || p.addr.replace(/:\d+$/, '');
  return p.name !== host && p.name !== p.addr;
}

// A small version chip shown beside a peer's action buttons, so the user can see
// which Share2Us build is on the other end before sending. Rendered only when the
// device announced one: a CLI/GUI predating v0.60.0, or mDNS being blocked, means
// no version arrives, and an empty chip would just be noise.
function peerVerTag(p: LanPeer): string {
  return p.appVersion
    ? `<span class="tag ver" title="Share2Us version on this device">v${escapeHtml(p.appVersion)}</span>`
    : '';
}

function nearbyRow(p: LanPeer): string {
  const named = peerNamed(p);
  const why = p.aliased
    ? 'the name you gave it'
    : p.viaTailscale
    ? 'over Tailscale'
    : p.viaScan
    ? 'name not announced'
    : '';
  const label = named
    ? `<b>${escapeHtml(p.name)}</b> <span class="meta">${escapeHtml(p.addr)}${why && p.aliased ? ` · ${why}` : ''}</span>`
    : `<b>${escapeHtml(p.addr)}</b> <span class="meta">${escapeHtml(why || 'name not announced')}</span>`;
  // A device with no verified identity has nothing stable to hang a name on: an
  // alias keyed to its address would move to whatever holds that address next.
  // The button stays present and disabled rather than vanishing, so the row does
  // not reflow between refreshes (design rule: no layout shift).
  const canName = !!p.identity;
  const nameTitle = canName
    ? (p.aliased ? 'Change the name you gave this device' : 'Give this device a name of your own')
    : 'This device has not proved a stable identity, so a name could not stay attached to it';
  // Compatibility: block a send to a device too far apart in version to transfer
  // reliably, and flag (without blocking) one that is merely behind us.
  const incompatible = p.compat === 'incompatible';
  const older = p.compat === 'older';
  const compatBadge = incompatible
    ? `<span class="tag incompat" title="This device is on an incompatible Share2Us version. Update both devices to the same version to transfer.">update needed</span>`
    : older
    ? `<span class="tag oldver" title="This device is on an older Share2Us version than yours. Sending should still work; update it if a transfer misbehaves.">older</span>`
    : '';
  const sendTitle = incompatible
    ? 'Cannot send: this device is on an incompatible Share2Us version. Update both devices to the same version.'
    : 'Choose files to send to this device';
  return `<div class="item">
    <div class="ico rx">📡</div>
    <div class="line" ${!named && p.viaScan ? 'title="Found by probing the network directly. This device is reachable, but its name did not arrive, which usually means multicast (mDNS) is blocked between you."' : ''}>${label}${
      p.code ? ` <span class="tag code">${escapeHtml(p.code)}</span>` : ''
    }${compatBadge}</div>
    <div class="acts">${peerVerTag(p)}<button class="ib rename-peer" ${canName ? '' : 'disabled'} data-identity="${escapeHtml(p.identity || '')}" data-name="${escapeHtml(named ? p.name : '')}" data-addr="${escapeHtml(p.addr)}" title="${nameTitle}" aria-label="${nameTitle}">✎</button><button class="ib on send-to" ${incompatible ? 'disabled' : ''} data-dest="${escapeHtml(p.dest)}" data-name="${escapeHtml(named ? p.name : p.addr)}" title="${sendTitle}">→</button></div>
  </div>`;
}

function liveRow(bc: BroadcastState): string {
  const now = (bc.downloading || []).length, done = (bc.completed || []).length;
  return `<div class="item" id="live-row">
    <div class="ico out">📡</div>
    <div class="line"><b>Broadcasting</b> ${escapeHtml(bc.name)} <span class="meta">· ${now} now · ${done} done</span> <span class="tag live">live</span></div>
    <div class="acts"><button class="ib" id="bc-stop" title="Stop broadcasting">◼</button></div>
  </div>`;
}

function logRow(a: Activity): string {
  if (a.kind === 'link') {
    return `<div class="item log">
      <div class="ico done">🔗</div>
      <div class="line">Shared <b>${escapeHtml(a.name)}</b> <span class="meta">· ${escapeHtml(a.peer)} · ${ago(a.ts)}</span></div>
      ${a.link ? `<div class="acts"><button class="ib copy-link" data-link="${escapeHtml(a.link)}" title="Copy link">⧉</button></div>` : ''}
    </div>`;
  }
  const verb: Record<string, string> = { sent: 'Sent', received: 'Received', downloaded: 'Downloaded', broadcast: 'Broadcast to' };
  const who = a.peer ? ` ${a.kind === 'sent' ? 'to' : a.kind === 'broadcast' ? '' : 'from'} ${escapeHtml(a.peer)}` : '';
  return `<div class="item log">
    <div class="ico done">✓</div>
    <div class="line">${verb[a.kind] || a.kind} <b>${escapeHtml(a.name)}</b>${who} <span class="meta">· ${ago(a.ts)}</span></div>
  </div>`;
}

function shareResultOverlay(r: { name: string; link: string; kind: string }): string {
  const title =
    r.kind === 'only-me' ? 'Uploaded privately' : r.kind === 'private' ? 'Private link ready' : 'Public link ready';
  return `<div class="overlay"><div class="overlay-card">
    <div class="overlay-title">${title}</div>
    <div class="overlay-body">${
      r.kind === 'only-me'
        ? `<b>${escapeHtml(r.name)}</b> is in your account and shared with nobody. The link is on your clipboard — it only opens for you:`
        : `<b>${escapeHtml(r.name)}</b> is shared. The link is on your clipboard:`
    }</div>
    <input class="link-field" id="share-link" type="text" readonly value="${escapeHtml(r.link)}" />
    <div class="overlay-actions"><button class="btn-hdr" id="share-done">Done</button><button class="btn-accept" id="share-copy">Copy link</button></div>
  </div></div>`;
}

// ---- Share modal -----------------------------------------------------------

function renderShare(): void {
  const s = state.status!;
  root.innerHTML = `<div class="modal">
    <header class="modal-head">
      <div class="brand"><button class="btn-mini" id="share-back" aria-label="Back" title="Back">←</button> Share</div>
      <div class="head-actions"><span class="who">${state.paths.length} file${state.paths.length === 1 ? '' : 's'}</span></div>
    </header>
    ${loginProgress()}
    <div class="modal-body" style="padding:14px 18px 24px">
      ${filesBlock()}
      ${sendModeTabs()}
      <div class="dest">${destPicker(s.loggedIn)}</div>
    </div>
    <footer class="modal-foot">
      <div class="foot-reason">${escapeHtml(footerReason())}</div>
      <button class="btn-primary" id="primary-btn" ${canPrimary() ? '' : 'disabled'}>${escapeHtml(primaryLabel())}</button>
    </footer>
    ${state.peerPrompt ? peerConfirmOverlay(state.peerPrompt) : ''}
    ${state.renameAgent ? renameAgentOverlay(state.renameAgent) : ''}
    ${cloudAskSlot()}
    ${shaiPanel()}
    ${statusStrip()}
    ${buildStrip()}
  </div>`;
  wire();
}

// Two paths, because that is the question people actually ask: am I handing this
// to someone who is here, or making a URL? Four co-equal radio cards mixed direct
// transfers with hosted links and made both harder to find.
function sendModeTabs(): string {
  const tab = (m: 'device' | 'link', label: string) =>
    `<button class="seg-btn${state.sendMode === m ? ' active' : ''}" data-send-mode="${m}">${label}</button>`;
  return `<div class="seg">${tab('device', 'To a device')}${tab('link', 'Create a link')}</div>`;
}

function destPicker(loggedIn: boolean): string {
  const opt = (d: Dest, title: string, badge: string, body = '') => `
    <div class="dest-opt ${state.dest === d ? 'sel' : ''}" data-dest-opt="${d}"
         role="radio" tabindex="0" aria-checked="${state.dest === d ? 'true' : 'false'}">
      <div class="dest-top"><span class="dot"></span>${title}${badge}</div>
      ${state.dest === d && body ? `<div class="dest-body">${body}</div>` : ''}
    </div>`;
  const guest = `<span class="free">guest</span>`;
  const need = `<span class="need">login required</span>`;
  const nearbyBody = `
    <div style="font-size:12px;color:var(--text-2)">Send straight to a device on your LAN</div>
    ${
      state.status?.discoverable
        ? ''
        : `<div class="warn-line">This device is not discoverable, so other devices cannot see it or send to you.
             <button class="btn-mini" id="dest-make-disc">Make discoverable</button></div>`
    }
    ${
      state.peers.filter((p) => !p.isBroadcast).length
        ? state.peers.filter((p) => !p.isBroadcast).map((p) => `<div class="mini-dev${state.picked?.dest === p.dest ? ' picked' : ''}"><span class="n">${p.viaScan ? `<b>${escapeHtml(p.addr)}</b>` : `<b>${escapeHtml(p.name)}</b> · ${escapeHtml(p.addr)}`}</span>${p.code ? `<span class="tag code" title="Verify code. Check it matches what that device shows, so you know it is really them. It is not something you type in here.">${escapeHtml(p.code)}</span>` : ''}<button class="ib${state.picked?.dest === p.dest ? ' on' : ''} pick-dev" data-dest="${escapeHtml(p.dest)}" data-name="${escapeHtml(p.name)}" title="${state.picked?.dest === p.dest ? 'Selected' : 'Select this device'}" style="margin-left:4px">${state.picked?.dest === p.dest ? '✓' : '→'}</button></div>`).join('')
        : `<div class="hint">No devices found. A device appears here only while Share2Us is open on it <b>and</b> its “Discoverable on local network” setting is on — turn that on over there, then press ↻ on Home. Or type its address below, which also works when the two devices are on different networks and cannot see each other.</div>`
    }
    <div class="or-line"><span>or enter its address</span></div>
    <div class="addr-row">
      <input id="net-dest" type="text" spellcheck="false" autocapitalize="off"
             placeholder="192.168.1.5  or  s2u://…"
             title="The device's address, or the s2u:// link it shows. The 6-digit verify code is for checking identity, not for finding a device."
             value="${escapeHtml(state.netDest)}" />
      <button id="net-dest-use" class="btn-mini" ${state.netDest.trim() ? '' : 'disabled'}
              title="Use this address as the destination">Use</button>
    </div>`;
  const bcBody = `
    <div style="font-size:12px;color:var(--text-2)">Who can download</div>
    <div class="modes">
      ${bcMode('all', 'Allow all', 'anyone nearby')}
      ${bcMode('trusted', 'Trusted only', 'pick trusted devices')}
      ${bcMode('approve', 'Approve each', 'you allow every download')}
    </div>`;

  // Sending to your own device OVER THE INTERNET. The Go side has always been
  // able to do this (App.Share target "device", App.ListDevices); nothing in the
  // UI reached it, so the only device sends the app offered were LAN ones and
  // the feature was invisible outside the CLI (§AG Gap 1).
  //
  // Deliberately its own option rather than mixed into "A device on this
  // network": the two have different requirements (a login and a registered
  // encryption key, versus being on the same LAN) and different failure modes,
  // and merging them would make an offline-capable transfer look like it needs
  // an account.
  const myDeviceBody = `
    <div style="font-size:12px;color:var(--text-2)">Encrypted end-to-end and sent through Share2Us, so it works from anywhere — not just this network.</div>
    ${cloudDeviceList()}`;

  if (state.sendMode === 'device') {
    return (
      opt('nearby', 'A device on this network', guest, nearbyBody) +
      opt('mydevice', 'My device, anywhere', loggedIn ? '' : need, myDeviceBody) +
      opt('agent', 'An agent', loggedIn ? '' : need, agentDestBody()) +
      opt('broadcast', 'Everyone nearby', guest, bcBody)
    );
  }
  // Link options (expiry, password, one-time, note) only mean something here, so
  // they live on this path instead of sitting under every destination.
  const options = `
    <details class="opt-card"${state.optionsOpen ? ' open' : ''} style="margin-top:9px">
      <summary class="opt-summary">＋ Options<span class="opt-hint">note, expiry, password</span></summary>
      <div class="opt-body">${noteRow()}${expiryRow()}${checkRow('one-time', 'One-time (delete after first download)')}${passwordRow()}</div>
    </details>`;
  // "Only these people" had NO input behind it: the submit handler read
  // #recipients, and nothing ever rendered it, so the restricted link was always
  // created with an empty recipient list. The two options are no longer identical.
  const recipientsRow = `
    <div class="rcpt-row">
      <input id="recipients" type="text" spellcheck="false" autocapitalize="off"
             placeholder="name@example.com, someone@else.com"
             title="Email addresses, separated by commas. Only these people can open the link, and each has to sign in with that address."
             value="${escapeHtml(state.recipients)}" />
      <div class="rcpt-hint">Comma-separated. Each person signs in with that address to open it.</div>
    </div>`;
  // "Only me" is a real share with a real link — it just opens for nobody but
  // this account. It is the way to put a file in Share2Us without handing it to
  // anyone, which the two options above could not express: one shares with
  // everybody holding the link, the other demands at least one email address.
  const onlyMeBody = `
    <div style="font-size:12px;color:var(--text-2)">Stored in your account. Nobody else can open the link — not even with the URL. Sign in on another device and paste the link there to get the file.</div>
    ${options}`;
  return (
    opt('public', 'Anyone with the link', loggedIn ? '' : need, options) +
    opt('private', 'Only these people', loggedIn ? '' : need, recipientsRow + options) +
    opt('only-me', 'Only me', loggedIn ? '' : need, onlyMeBody)
  );
}


// cloudDeviceList renders the account's own devices. Space is reserved for the
// loading and empty states so the card does not reflow as the list arrives.
function cloudDeviceList(): string {
  if (!state.status?.loggedIn) return '';
  if (state.cloudDevicesLoading) {
    return `<div class="hint" style="min-height:38px">Looking for your devices…</div>`;
  }
  if (state.cloudDevicesError) {
    return `<div class="warn-line" style="min-height:38px">${escapeHtml(state.cloudDevicesError)}
      <button class="btn-mini" id="cloud-retry" title="Try again">Retry</button></div>`;
  }
  // "current" is this machine: sending a file to the device you are sitting at
  // is never what you meant, and offering it invites a confusing no-op.
  const devices = state.cloudDevices.filter((d) => !d.current);
  if (!devices.length) {
    return `<div class="hint" style="min-height:38px">No other devices are signed in to your account yet. Install Share2Us on another machine and sign in there, and it will appear here.</div>`;
  }
  return devices
    .map((d) => {
      const picked = state.pickedCloud.some((p) => p.sessionId === d.sessionId);
      // A device with no encryption key cannot be sealed to. It is shown rather
      // than hidden, because "my laptop is missing" is a worse puzzle than a
      // dimmed row that says why.
      const why = d.hasKey ? '' : ' — sign in with the app on that device first';
      // The whole row is the control. A small arrow on the far right was the only
      // way to choose a device, which is a tiny target at the end of a line whose
      // text already looks like the thing you are meant to click.
      return `<div class="mini-dev pick-cloud${picked ? ' picked' : ''}"
        ${d.hasKey ? 'role="checkbox" tabindex="0"' : 'aria-disabled="true" style="opacity:.55"'}
        aria-checked="${picked ? 'true' : 'false'}"
        data-session="${escapeHtml(d.sessionId)}"
        data-key="${escapeHtml(d.publicKey)}" data-name="${escapeHtml(d.name)}"
        data-lanfp="${escapeHtml(d.lanFingerprint)}"
        ${d.hasKey ? '' : 'data-nokey="1"'}
        title="${d.hasKey ? (picked ? 'Selected — click to unselect' : 'Click to select. Pick as many as you like.') : 'This device has no encryption key yet'}">
        <span class="n"><b>${escapeHtml(d.name)}</b>${escapeHtml(why)}</span>
        ${picked ? '<span class="ib on" aria-hidden="true" style="margin-left:4px">✓</span>' : ''}
      </div>`;
    })
    .join('');
}

async function loadCloudDevices(): Promise<void> {
  if (!state.status?.loggedIn) return;
  state.cloudDevicesLoading = true;
  state.cloudDevicesError = '';
  render();
  try {
    state.cloudDevices = (await backend().ListDevices()) || [];
    state.sessionExpired = false;
  } catch (e) {
    state.cloudDevicesError = String(e);
    noteError(e);
  } finally {
    state.cloudDevicesLoading = false;
    render();
  }
}

async function loadAgents(): Promise<void> {
  if (!state.status?.loggedIn) return;
  state.agentsLoading = true;
  state.agentsError = '';
  render();
  try {
    state.agents = (await backend().ListAgents()) || [];
    state.agentsLoaded = true;
    state.sessionExpired = false;
  } catch (e) {
    state.agentsError = String(e);
    noteError(e);
  } finally {
    state.agentsLoading = false;
    render();
  }
}

// agentSendUI returns the per-agent send controls, creating them on first use so
// a typed prompt or a picked file survives the next render.
function agentSendUI(key: string): AgentSendUI {
  return (state.agentSend[key] ||= { filePath: '', fileName: '', prompt: '', busy: false, result: '', error: '' });
}

function baseName(p: string): string { return p.split(/[\\/]/).pop() || p; }

// sendToAgent sends the picked file (and/or prompt) to one agent. inbox=true drops
// the file without running a prompt; otherwise the agent runs the prompt.
async function sendToAgent(key: string, inbox: boolean): Promise<void> {
  const a = state.agents.find((x) => (x.agentId || x.sessionId) === key);
  if (!a) return;
  const ui = agentSendUI(key);
  if (inbox && !ui.filePath) { ui.error = 'Choose a file to send to the inbox.'; ui.result = ''; render(); return; }
  if (!inbox && !ui.filePath && !ui.prompt.trim()) { ui.error = 'Choose a file or type a prompt.'; ui.result = ''; render(); return; }
  ui.busy = true; ui.result = ''; ui.error = ''; render();
  try {
    const res = await backend().SendToAgent({ agentId: a.agentId, sessionId: a.sessionId, filePath: ui.filePath, prompt: ui.prompt, inbox });
    const via = res.transport ? ` via ${res.transport}` : '';
    ui.requestId = res.requestId || undefined;
    ui.result = res.status === 'pending'
      ? `Sent${via}. Waiting for approval on the target device…`
      : `Sent${via}.`;
    if (res.busy && !inbox) ui.result += ' The session is busy, so it runs once it is idle.';
    // Clear the picked file and prompt so an accidental second click does not resend.
    ui.filePath = ''; ui.fileName = ''; ui.prompt = '';
    // Follow the hop to running -> done/failed and the agent's reply.
    if (res.requestId) void pollAgentStatus(key, res.requestId, inbox, via);
  } catch (e) {
    ui.error = String(e);
  } finally {
    ui.busy = false; render();
  }
}

// sendShareToAgent sends the Share flow's picked file to the selected agent. The
// file is state.paths[0] (one file per agent send); a typed prompt means "run it",
// no prompt means "drop it in the inbox". Reuses sendToAgent so the send + status
// polling + result line behave exactly as elsewhere.
async function sendShareToAgent(): Promise<void> {
  const key = state.pickedAgent;
  if (!key || !state.paths.length) return;
  const ui = agentSendUI(key);
  ui.filePath = state.paths[0];
  ui.fileName = baseName(state.paths[0]);
  const inbox = !ui.prompt.trim();
  await sendToAgent(key, inbox);
}

// pollAgentStatus follows a sent hop until it reaches a terminal state, updating
// the agent's result line in place (pending -> running -> done/failed + reply).
// It stops if a newer send supersedes it (requestId changed) or after 10 minutes.
async function pollAgentStatus(key: string, requestId: string, inbox: boolean, via: string): Promise<void> {
  const terminal = new Set(['done', 'failed', 'declined', 'expired', 'error', 'cancelled', 'canceled']);
  const label: Record<string, string> = {
    pending: 'Waiting for approval on the target device…',
    queued: 'Queued…',
    waiting: 'Waiting for the session to be idle…',
    running: 'Running…',
  };
  const started = Date.now();
  while (Date.now() - started < 10 * 60 * 1000) {
    await new Promise((r) => setTimeout(r, 3000));
    let ui = state.agentSend[key];
    if (!ui || ui.requestId !== requestId) return; // gone, or superseded by a newer send
    let st: AgentStatus;
    try {
      st = await backend().AgentStatus(requestId);
    } catch {
      continue; // transient; keep following
    }
    ui = state.agentSend[key];
    if (!ui || ui.requestId !== requestId) return;
    const s = (st.status || '').toLowerCase();
    if (terminal.has(s)) {
      if (s === 'done') {
        ui.result = st.result ? `Done. ${st.result}` : (inbox ? 'Delivered.' : 'Done.');
        ui.error = '';
        try { void backend().Alert('Agent finished', st.result ? st.result.slice(0, 140) : 'Your agent finished its turn.'); } catch { /* */ }
      } else {
        ui.error = st.result || `The agent did not run it (${s}).`;
        ui.result = '';
      }
      render();
      return;
    }
    if (st.needsRebind) {
      // Stuck: the target session can't be verified for live delivery. Surface
      // the daemon's re-bind instruction as an action; keep polling so it clears
      // on its own once the user re-binds (no re-send needed).
      ui.error = st.result || 'This agent is not receiving the prompt: its session needs a re-bind. Run `s2u agent bind <session>` in that session and it delivers automatically.';
      ui.result = '';
    } else {
      ui.result = `Sent${via}. ${label[s] || 'Working…'}`;
      ui.error = '';
    }
    render();
  }
}

function bcMode(m: string, label: string, sub: string): string {
  return `<div class="mode ${state.bcAccess === m ? 'on' : ''}" data-bc-mode="${m}"
    role="radio" tabindex="0" aria-checked="${state.bcAccess === m ? 'true' : 'false'}"><span class="r"></span>${label} <small>— ${sub}</small></div>`;
}

// ---- Broadcast detail ------------------------------------------------------

function renderBroadcast(): void {
  const bc = state.bc;
  if (!bc) { state.view = 'home'; return render(); }
  // Guard: a just-started broadcast has no connections yet, and Go marshals a nil
  // slice as null — so these can be undefined.
  const downloading = bc.downloading || [];
  const completed = bc.completed || [];
  const sent = completed.reduce((n, c) => n + c.total, 0) + downloading.reduce((n, c) => n + c.sent, 0);
  root.innerHTML = `<div class="modal">
    <header class="modal-head">
      <div class="brand"><button class="btn-mini" id="bc-back" aria-label="Back" title="Back">←</button> Broadcast</div>
      <div class="head-actions"><span class="tag live">live</span><button class="ib" id="bc-stop" title="Stop broadcasting" style="margin-left:8px">◼</button></div>
    </header>
    <div class="modal-body" style="padding:14px 18px 24px">
      <div class="item" style="margin-bottom:6px"><div class="ico out">📡</div><div class="line"><b>${escapeHtml(bc.name)}</b> <span class="meta">· ${fmtBytes(bc.size)} · ${escapeHtml(accessLabel(bc.access))}</span></div></div>
      <div class="stat-strip" style="margin:0 0 16px 38px"><b>${downloading.length}</b>&nbsp;downloading · <b>${completed.length}</b>&nbsp;done · <b>${fmtBytes(sent)}</b>&nbsp;sent</div>
      ${downloading.length ? `<div class="grp-label">Downloading now · <span class="n">${downloading.length}</span></div>${downloading.map(connRow).join('')}` : ''}
      ${completed.length ? `<div class="grp-label" style="margin-top:18px">Downloaded · <span class="n">${completed.length}</span></div>${completed.map(doneRow).join('')}` : ''}
      ${!downloading.length && !completed.length ? `<div class="empty">Waiting for someone to download… they'll see it when they scan nearby.</div>` : ''}
    </div>
    ${shaiPanel()}
    ${statusStrip()}
    ${buildStrip()}
  </div>`;
  wire();
}

// "Scan for secrets" (§ZX): scans the right-clicked files with no upload and lists what
// it found, redacted. The body keeps a minimum height so the result doesn't jump.
async function runScan(): Promise<void> {
  state.scan = { busy: true, result: null, error: '' };
  render();
  try {
    state.scan.result = await backend().ScanSecrets(state.paths);
  } catch (e) {
    state.scan.error = String(e);
  } finally {
    state.scan.busy = false;
    if (state.view === 'scan') render();
  }
}

function renderScan(): void {
  const sc = state.scan || { busy: true, result: null, error: '' };
  const names = state.paths.map((p) => p.split(/[\\/]/).pop() || p);
  const what = names.length === 1 ? escapeHtml(names[0]) : `${names.length} items`;
  let body: string;
  if (sc.busy) {
    body = `<div class="empty">Scanning ${what}…</div>`;
  } else if (sc.error) {
    body = `<div class="warn-line" style="color:var(--danger)">Couldn't scan: ${escapeHtml(sc.error)}</div>`;
  } else {
    const r = sc.result!;
    const findings = r.findings || [];
    const scanned = `${r.files} file${r.files === 1 ? '' : 's'} scanned${r.skipped ? `, ${r.skipped} skipped (binary or too large)` : ''}${r.truncated ? ', stopped at 5,000 files' : ''}.`;
    if (!findings.length) {
      body = `<div class="item"><div class="ico">✓</div><div class="line"><b>No secrets found</b> <span class="meta">· ${escapeHtml(scanned)}</span></div></div>`;
    } else {
      const high = findings.some((f) => f.high);
      const rows = findings.map((f) => {
        const file = f.path.split(/[\\/]/).pop() || f.path;
        return `<div class="scan-row" title="${escapeHtml(f.path)}">
          <div><b>${escapeHtml(file)}</b>${f.line ? `<span class="meta">:${f.line}</span>` : ''} · ${escapeHtml(f.description || f.rule)}${f.high ? ' <span class="tag live">blocks quick share</span>' : ''}</div>
          <div class="mono meta scan-val">${escapeHtml(f.redacted)}</div>
        </div>`;
      }).join('');
      body = `<div class="warn-line">${findings.length} possible secret${findings.length === 1 ? '' : 's'} found. ${high ? 'Quick share refuses these files until the secrets are removed.' : 'None is a known key format, so quick share still allows them; check before sharing.'} <span class="meta">${escapeHtml(scanned)}</span></div>
        <div class="grp-label" style="margin-top:12px">Findings · <span class="n">${findings.length}</span></div>${rows}`;
    }
  }
  root.innerHTML = `<div class="modal">
    <header class="modal-head">
      <div class="brand"><button class="btn-mini" id="scan-back" aria-label="Back" title="Back">←</button> Scan for secrets</div>
      <div class="head-actions"><button class="btn-mini" id="scan-again" ${sc.busy ? 'disabled' : ''}>Scan again</button></div>
    </header>
    <div class="modal-body" style="padding:14px 18px 24px;min-height:180px">
      <div class="meta" style="margin-bottom:10px">${what} · nothing is uploaded; values are never shown in full.</div>
      ${body}
    </div>
    ${statusStrip()}
  </div>`;
  root.querySelector('#scan-back')?.addEventListener('click', () => { state.view = 'home'; render(); });
  root.querySelector('#scan-again')?.addEventListener('click', () => void runScan());
}

// "Serve on localhost" (§ZX): this machine only (127.0.0.1), opened in the browser;
// stops with the Stop button or when the app closes. Fixed layout: only text changes.
async function startServe(): Promise<void> {
  state.serve = { busy: true, url: '', error: '', copied: false };
  render();
  try {
    const info = await backend().StartServe(state.paths[0]);
    state.serve.url = info.url;
  } catch (e) {
    state.serve.error = String(e);
  } finally {
    state.serve.busy = false;
    if (state.view === 'serve') render();
  }
}

function renderServe(): void {
  const sv = state.serve || { busy: true, url: '', error: '', copied: false };
  const name = (state.paths[0] || '').split(/[\\/]/).pop() || state.paths[0] || '';
  const running = !!sv.url;
  const status = sv.busy ? 'Starting…' : sv.error ? `Couldn't start: ${escapeHtml(sv.error)}` : running ? 'Serving on this computer only. Other devices can\'t reach it.' : 'Stopped.';
  root.innerHTML = `<div class="modal">
    <header class="modal-head">
      <div class="brand"><button class="btn-mini" id="serve-back" aria-label="Stop and go back" title="Stop and go back">←</button> Serve on localhost</div>
      <div class="head-actions">${running ? '<span class="tag live">live</span>' : ''}</div>
    </header>
    <div class="modal-body" style="padding:14px 18px 24px;min-height:180px">
      <div class="item"><div class="ico out">🖥</div><div class="line"><b>${escapeHtml(name)}</b></div></div>
      <div class="serve-url mono" style="margin:12px 0 6px;visibility:${running ? 'visible' : 'hidden'}">${escapeHtml(sv.url || 'http://127.0.0.1:0/')}</div>
      <div class="meta" style="min-height:2.4em;${sv.error ? 'color:var(--danger)' : ''}">${status}</div>
      <div style="display:flex;gap:8px;margin-top:12px">
        <button class="btn-mini" id="serve-open" ${running ? '' : 'disabled'}>Open in browser</button>
        <button class="btn-mini" id="serve-copy" ${running ? '' : 'disabled'} style="min-width:92px">${sv.copied ? 'Copied ✓' : 'Copy address'}</button>
        <button class="btn-mini" id="serve-toggle" style="min-width:70px">${running ? 'Stop' : 'Start'}</button>
      </div>
    </div>
    ${statusStrip()}
  </div>`;
  root.querySelector('#serve-back')?.addEventListener('click', async () => {
    if (running) await backend().StopServe().catch(() => {}); // nothing keeps serving unseen
    state.serve = null;
    state.view = 'home';
    render();
  });
  root.querySelector('#serve-open')?.addEventListener('click', () => void backend().OpenServed());
  root.querySelector('#serve-copy')?.addEventListener('click', async () => {
    try { await (window as any).runtime.ClipboardSetText(sv.url); } catch { await navigator.clipboard?.writeText(sv.url).catch(() => {}); }
    sv.copied = true; render();
    setTimeout(() => { if (state.serve) { state.serve.copied = false; if (state.view === 'serve') render(); } }, 1500);
  });
  root.querySelector('#serve-toggle')?.addEventListener('click', async () => {
    if (running) {
      await backend().StopServe().catch(() => {});
      state.serve = { busy: false, url: '', error: '', copied: false };
      render();
    } else {
      void startServe();
    }
  });
}

function connRow(c: BcConn): string {
  const pct = c.total > 0 ? Math.floor((c.sent / c.total) * 100) : 0;
  return `<div class="conn"><span class="cn"><b>${escapeHtml(c.name || 'a device')}</b>${c.peer ? ` · ${escapeHtml(c.peer)}` : ''}</span><span class="bar"><span style="width:${pct}%"></span></span><span class="pct">${pct}%</span></div>`;
}
function doneRow(c: BcConn): string {
  return `<div class="conn"><span class="cn"><b>${escapeHtml(c.name || 'a device')}</b>${c.peer ? ` · ${escapeHtml(c.peer)}` : ''}</span><span class="when">done ✓</span></div>`;
}
function accessLabel(a: string): string { return a === 'all' ? 'Allow all' : a === 'trusted' ? 'Trusted only' : 'Approve each'; }

// ---- Overlays --------------------------------------------------------------

// The cloud-cost prompt (ADR-040 / P1-5).
//
// A device send reached here because the machines below are NOT on this network,
// so the file has to be uploaded. The owner's rule is that a user must know the
// cloud is the paid part BEFORE it happens, so this asks rather than announces.
//
// Two things it is careful about:
//   - ONE upload covers every device (the key is sealed per device), so the size
//     is the file's size and never size x devices. Overstating it would push
//     people off something cheaper than they think.
//   - The "discoverable" hint appears only when one of THESE devices could
//     actually have taken the file directly. Advice nobody can act on is the same
//     fault as telling someone to install the app on their browser.
function cloudAskOverlay(a: { deviceNames: string[]; sizeBytes: number; directWasPossible: boolean }): string {
  const names = a.deviceNames.map((n) => escapeHtml(n)).join(', ');
  const many = a.deviceNames.length > 1;
  return `<div class="overlay"><div class="overlay-card">
    <div class="overlay-title">Upload to the cloud?</div>
    <div class="overlay-body">
      <div>${many ? 'These devices are' : 'That device is'} not on this network, so <b>${fmtBytes(a.sizeBytes)}</b> will be uploaded for ${names}.</div>
      <div class="hint">It counts towards your storage quota until it is collected or expires. Sending to a device on the same network costs nothing.</div>
    </div>
    ${a.directWasPossible
      ? `<div class="hint">To send directly next time, turn on <b>Discoverable on local network</b> on that machine.</div>`
      : ''}
    <div class="overlay-actions"><button class="btn-hdr" id="cloud-cancel">Cancel</button><button class="btn-accept" id="cloud-go">Upload</button></div>
  </div></div>`;
}

function requestOverlay(r: LanRequest): string {
  const who = escapeHtml(r.senderName || r.from);
  const verb = r.action === 'download' ? 'wants to download' : 'wants to send you';
  // Three shapes, same slot: trusted (ask mode), untrusted with an identity, anonymous.
  const trustBox = r.trusted
    ? `<div class="hint">Trusted device (identity verified) — no code to compare. It asks each time; change that under Settings → Trusted devices.</div>`
    : r.fingerprint
    ? `<label class="chk-trust"><input type="checkbox" id="req-trust"> Trust this device (skip the code next time)</label>
       <label class="chk-trust trust-mode"><span>Then:</span>
         <select id="req-trust-mode">
           <option value="ask" selected>Ask before each transfer (recommended)</option>
           <option value="auto">Save its files automatically</option>
         </select></label>
       <div class="hint">Ask keeps a one-tap approval per file, so nothing lands without you seeing it. Auto is for your own devices.</div>
       ${r.code ? `<div class="hint">Device code <b>${escapeHtml(r.code)}</b> — confirm it matches their screen.</div>` : ''}`
    : `<div class="hint">This device has no verified identity — it can't be trusted.</div>`;
  return `<div class="overlay"><div class="overlay-card">
    <div class="overlay-title">${r.action === 'download' ? 'Download request' : 'Incoming file'}</div>
    <div class="overlay-body"><b>${escapeHtml(r.name)}</b> <span class="hint">(${fmtBytes(r.size)})</span><div class="hint">${who} ${verb}</div></div>
    ${trustBox}
    <div class="overlay-actions"><button class="btn-hdr" id="req-reject">Decline</button><button class="btn-accept" id="req-accept">Accept</button></div>
  </div></div>`;
}

// Name a device, for this copy of the app only.
//
// The name is said plainly to be local, because the obvious wrong guess is that
// it renames the other machine — and the second wrong guess, worse, is that it
// makes the device trusted. It does neither: the verify code is still what
// decides whether this is the device you think it is.
// renameAgentOverlay names an agent with a LOCAL alias (your label only). It does
// not change the agent's name for anyone else; an empty name clears the alias and
// falls back to the name the agent reports.
function renameAgentOverlay(a: { agentId: string; name: string; serverName: string }): string {
  return `<div class="overlay"><div class="overlay-card">
    <div class="overlay-title">Rename this agent</div>
    <div class="overlay-body">
      <label class="fld">Name
        <input id="agent-rename-input" type="text" maxlength="64" value="${escapeHtml(a.name)}" placeholder="${escapeHtml(a.serverName || a.agentId)}" autocomplete="off" spellcheck="false"></label>
      <div class="hint">Only you see this, on this computer and in the CLI. It does not change the agent's name for anyone else. Leave it empty to go back to the name the agent reports.</div>
    </div>
    <div class="overlay-actions">
      <button class="btn-hdr" id="agent-rename-cancel">Cancel</button>
      <button class="btn-accept" id="agent-rename-save">Save</button>
    </div>
  </div></div>`;
}

function renamePeerOverlay(p: { identity: string; name: string; addr: string }): string {
  return `<div class="overlay"><div class="overlay-card">
    <div class="overlay-title">Name this device</div>
    <div class="overlay-body">
      <label class="fld">Name
        <input id="rename-input" type="text" maxlength="64" value="${escapeHtml(p.name)}" placeholder="${escapeHtml(p.addr)}" autocomplete="off" spellcheck="false"></label>
      <div class="hint">Only you see this. It does not rename the other device, and it does not trust it — the verify code still decides that. Leave it empty to go back to the name the device gives itself.</div>
    </div>
    <div class="overlay-actions">
      <button class="btn-hdr" id="rename-cancel">Cancel</button>
      <button class="btn-accept" id="rename-save">Save</button>
    </div>
  </div></div>`;
}

// Confirm deleting an arrival nobody has saved yet.
//
// An overlay rather than an inline warning strip: the ✕ sits beside the button
// that saves, so a misfire is likely, and growing a line inside the list would
// reflow every row under it (design rule: no layout shift). Default is the safe
// side — Keep is the primary action, and Delete is styled as the destructive one.
function dropConfirmOverlay(d: { id: string; name: string }): string {
  return `<div class="overlay"><div class="overlay-card">
    <div class="overlay-title">Delete without saving?</div>
    <div class="overlay-body"><b>${escapeHtml(d.name)}</b>
      <div class="hint">It has not been saved anywhere yet, so this deletes the only copy. There is no undo.</div></div>
    <div class="overlay-actions">
      <button class="btn-hdr" id="drop-cancel">Keep it</button>
      <button class="btn-accept danger" id="drop-confirm">Delete</button>
    </div>
  </div></div>`;
}

function downloadOverlay(p: LanPeer & { trust?: boolean; check?: PeerCheck }): string {
  // The name on a broadcast is claimable by anything on the network, and the
  // fingerprint it advertises is what gets pinned — so this prompt used to ask
  // "download from kestrel?" without any way to know it WAS kestrel. An impostor
  // here feeds you its file and learns you are listening (todo §W, pull half).
  const identity = !p.check || p.check.status === 'unknown' ? ''
    : p.check.status === 'changed'
      ? `<div class="warn-line"><b>This is not the ${escapeHtml(p.name)} you downloaded from before.</b>
           It now shows <b>${escapeHtml(p.check.code)}</b>, previously <b>${escapeHtml(p.check.previousCode)}</b>.
           That happens when a device is reinstalled, and when someone else is pretending to be it.</div>`
      : p.check.status === 'new'
        ? `<div class="hint">First time downloading from this device. Its code is <b>${escapeHtml(p.check.code)}</b> —
             check ${escapeHtml(p.name)} is showing the same one.</div>`
        : `<div class="hint">Same device you downloaded from before (code ${escapeHtml(p.check.code)}).</div>`;
  const risky = p.check?.status === 'changed';
  return `<div class="overlay"><div class="overlay-card">
    <div class="overlay-title">Download from ${escapeHtml(p.name)}?</div>
    <div class="overlay-body"><b>${escapeHtml(p.fileName)}</b> <span class="hint">(${fmtBytes(p.fileSize)})</span></div>
    ${identity}
    <div class="warn-line">⚠ You haven't trusted this device. Only download files from people you know — a downloaded file could be harmful.</div>
    <label class="chk-trust"><input type="checkbox" id="dl-trust"> Trust this device — auto-accept its files from now on</label>
    <div class="overlay-actions"><button class="${risky ? 'btn-accept' : 'btn-hdr'}" id="dl-cancel">Cancel</button><button class="${risky ? 'btn-hdr' : 'btn-accept'}" id="dl-go">${risky ? 'Download anyway' : 'Download'}</button></div>
  </div></div>`;
}

// ---- Shared bits -----------------------------------------------------------

// An update is announced by the dot on the header icon, and acted on in this
// panel. It used to be a bar inserted between the header and the body, which
// pushed the entire app down the moment the check came back — the layout shift
// the dot was introduced to avoid, left in place beside it, so the app both
// announced an update twice and moved under the reader.
//
// The panel is positioned, like Shai's, so opening it displaces nothing.
function updatePanel(): string {
  if (!state.updateOpen || state.storeManaged) return '';
  const u = state.update;
  const kind = u?.prerelease ? 'Beta update' : 'Update';
  const body = state.updateChecking
    ? `<div class="upd-body">Checking for updates…</div>
       <div class="upd-actions"><button class="btn-mini" id="upd-later">Close</button></div>`
    : u?.available
    ? `<div class="upd-body">
         <b>${escapeHtml(kind)} v${escapeHtml(u.latest)}</b> is ready to install.
         <div class="upd-cur">You have v${escapeHtml(u.current || state.buildVersion)}.</div>
       </div>
       <div class="upd-actions">
         <button class="btn-mini" id="upd-later">Later</button>
         <button class="btn-accept" id="apply-update">Install</button>
       </div>`
    : `<div class="upd-body">You are up to date.<div class="upd-cur">v${escapeHtml(state.buildVersion)}</div></div>
       <div class="upd-actions"><button class="btn-mini" id="upd-later">Close</button></div>`;
  return `<div class="shai-panel upd-panel" id="upd-panel">
    <div class="shai-head"><b>Software update</b>
      <button class="ib" id="upd-close" title="Close" style="margin-left:auto">✕</button></div>
    ${body}
  </div>`;
}
// ADR-034: the second factor. The transfer has already been answered; this only
// decides whether the device becomes trusted.
// Asked once per device, then only when the certificate changes. The mDNS name
// is attacker-choosable, so a familiar name presenting a new identity is exactly
// the impersonation this exists to catch — and it is drawn differently from the
// routine first-sight case, because the two mean very different things.
function peerConfirmOverlay(p: PeerPrompt): string {
  const changed = p.check.status === 'changed';
  const title = changed
    ? `${escapeHtml(p.name)} is not the device you sent to before`
    : `First time sending to ${escapeHtml(p.name)}`;
  const body = changed
    ? `<div class="warn-line">This name now shows a different identity. That happens when a device is
         reinstalled, and it also happens when someone else on this network is pretending to be it.</div>
       <div class="hint">Now showing <b>${escapeHtml(p.check.code)}</b>, previously <b>${escapeHtml(p.check.previousCode)}</b>.
         Check the code on ${escapeHtml(p.name)} itself. If it does not match, do not send.</div>`
    : `<div class="hint">Its code is <b>${escapeHtml(p.check.code)}</b>. Check that ${escapeHtml(p.name)} is
         showing the same one, so you know it is really that device and not something else answering to the name.</div>
       <div class="hint">You will not be asked again unless its identity changes.</div>`;
  return `<div class="overlay"><div class="overlay-card">
    <div class="overlay-title">${title}</div>
    <div class="overlay-body">${body}</div>
    <div class="overlay-actions">
      <button class="btn-hdr" id="peer-cancel">Don't send</button>
      <button class="btn-accept" id="peer-confirm">${changed ? 'Codes match, send' : 'Send'}</button>
    </div>
  </div></div>`;
}

function trustCodeOverlay(p: TrustPrompt): string {
  const how = p.factor === 'totp'
    ? 'Enter the 6-digit code from your authenticator app.'
    : `We emailed a 6-digit code to <b>${escapeHtml(p.sentTo)}</b>.`;
  const safety = p.safetyNumber
    ? `<div class="hint">Safety number of this device: <b>${escapeHtml(p.safetyNumber)}</b>. Compare it with its own screen (Settings, or <code>s2u lan id</code>). If it differs, choose Not now — someone may be impersonating it.</div>`
    : '';
  const what = p.mode === 'auto' ? 'its files will be saved automatically' : 'it will still ask before each transfer, without a code';
  return `<div class="overlay"><div class="overlay-card">
    <div class="overlay-title">Confirm trusting ${escapeHtml(p.name || p.fingerprint.slice(0, 10))}</div>
    <div class="overlay-body">${safety}<div class="hint">${how}</div><div class="hint">Once confirmed, ${what}.</div>
      <input id="trust-code" class="code-input" inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="123 456" ${p.busy ? 'disabled' : ''} />
      <div class="hint trust-error" style="min-height:1.2em">${escapeHtml(p.error)}</div>
    </div>
    <div class="overlay-actions"><button class="btn-hdr" id="trust-cancel" ${p.busy ? 'disabled' : ''}>Not now</button><button class="btn-accept" id="trust-verify" ${p.busy ? 'disabled' : ''}>${p.busy ? 'Checking…' : 'Confirm'}</button></div>
  </div></div>`;
}

// startTrust opens the challenge and shows the code prompt. Errors (not signed
// in, API token, offline) surface as a toast; nothing is trusted.
async function startTrust(fingerprint: string, name: string, mode: string) {
  try {
    const ch = await backend().TrustDevice(fingerprint, name, mode);
    state.trustPrompt = { ...ch, fingerprint, name, mode, error: '', busy: false };
    render();
    root.querySelector<HTMLInputElement>('#trust-code')?.focus();
  } catch (e) { toast('Cannot trust this device: ' + String(e)); }
}

async function submitTrustCode() {
  const p = state.trustPrompt; if (!p || p.busy) return;
  const code = (root.querySelector<HTMLInputElement>('#trust-code')?.value || '').replace(/\s+/g, '');
  if (!code) { p.error = 'Enter the code.'; render(); return; }
  p.busy = true; p.error = ''; render();
  try {
    await backend().VerifyTrust(p.challengeId, code);
    state.trustPrompt = null; render();
    toast(`Trusted ${p.name || 'device'}${p.mode === 'auto' ? ' — files save automatically' : ''}`);
    loadTrusted();
  } catch (e) {
    p.busy = false; p.error = String(e).replace(/^Error:\s*/, ''); render();
    root.querySelector<HTMLInputElement>('#trust-code')?.focus();
  }
}

// Sign-in ran through three different heights in one flow — "starting", then a
// taller "approve this device", then gone — moving the window under someone who
// is reading a code off it. The slot is now one height throughout: only its
// contents change.
function loginProgress(): string {
  const waiting = state.loginPhase === 'waiting';
  const failed = state.loginPhase === 'error' && !!state.loginError;
  if (!waiting && !failed) return '';
  const info = state.loginInfo;
  let inner: string;
  if (failed) {
    inner = escapeHtml(state.loginError!);
  } else if (!info) {
    // Feedback immediately, before BeginLogin returns, so a slow or unreachable
    // sign-in server never looks like "nothing happened".
    inner = `Starting sign-in… <span class="hint">opening your browser</span>`;
  } else {
    inner = `Approve this device in your browser${info.userCode ? ` — code <code>${escapeHtml(info.userCode)}</code>` : ''}. <span class="hint">Waiting…</span>${info.verificationUrl ? `<button class="btn-mini" id="reopen-login">Reopen page</button>` : ''}`;
  }
  return `<div class="${failed ? 'banner-err' : 'banner'} login-slot">${inner}</div>`;
}
function filesBlock(): string {
  if (!state.paths.length) {
    return `<div class="canvas" id="canvas"><div class="canvas-ico">⬍</div><div class="canvas-title">Choose files, drop them here, or paste with Ctrl+V</div><div class="canvas-sub">Screenshots, images and text work too.</div><button class="btn-choose" id="pick-files">Choose files</button>${clipChip()}</div>`;
  }
  return `<div class="files">${state.paths.map((p, i) => `<div class="file-chip" title="${escapeHtml(p)}">${escapeHtml(basename(p))}<button class="chip-x" data-i="${i}" title="Remove">×</button></div>`).join('')}<button class="files-add" id="pick-files">＋ Add files</button></div>`;
}
// The slot is always drawn, because checkClipboard() runs on every window focus:
// without it, alt-tabbing back with an image copied inserted a chip and pushed
// the canvas around under the pointer.
function clipChip(): string {
  const c = state.clip;
  const inner =
    !c || c.kind === 'none'
      ? ''
      : (() => {
          const label = c.kind === 'image' ? '🖼 Share clipboard image' : '📄 Share copied text';
          const prev = c.kind === 'text' && c.preview ? `<div class="clip-prev">${escapeHtml(c.preview)}</div>` : '';
          return `<button class="clip-chip" id="clip-add">${label}</button>${prev}`;
        })();
  return `<div class="clip-suggest">${inner}</div>`;
}
function noteRow(): string { return `<label class="fld">Note <span class="hint">shown to viewers, optional</span><input id="note" type="text" maxlength="500" placeholder="e.g. Q3 report — sign by Friday" /></label>`; }
function expiryRow(): string { return `<label class="fld">Expires<select id="expires"><option value="">Default</option><option value="1h">1 hour</option><option value="1d">1 day</option><option value="7d">7 days</option><option value="30d">30 days</option><option value="keep">Keep (no expiry)</option></select></label>`; }
function passwordRow(): string { return `<label class="fld">Password <span class="hint">optional</span><input id="password" type="password" placeholder="leave blank for none" autocomplete="off" /></label>`; }
function checkRow(id: string, label: string): string { return `<label class="setting-row"><input type="checkbox" id="${id}" /><span class="setting-label">${label}</span></label>`; }

// agentDestBody is the Share flow's "An agent" destination: the account's agents
// as a selectable list (the file to send is the one already picked in the Share
// view). Loading/empty/error states, so the card never reflows as the list lands.
function agentDestBody(): string {
  if (!state.status?.loggedIn) return '';
  let list: string;
  if (state.agentsError) {
    list = `<div class="hint">${escapeHtml(state.agentsError)}</div>`;
  } else if (!state.agentsLoaded && state.agentsLoading) {
    list = `<div class="hint" style="min-height:38px">Looking for your agents…</div>`;
  } else if (!state.agents.length) {
    list = `<div class="hint">No agents yet. Bind a Claude or Codex session with <b>s2u agent bind</b> on any of your devices.</div>`;
  } else {
    // Pinned first, then the rest; hidden agents move into a collapsible section
    // so the picker stays short without losing access to them.
    const byPinned = (xs: AgentSession[]) =>
      xs.slice().sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0));
    const visible = byPinned(state.agents.filter((a) => !a.hidden));
    const hidden = byPinned(state.agents.filter((a) => a.hidden));
    const visBody = visible.length
      ? visible.map(agentPickRow).join('')
      : `<div class="hint">All your agents are hidden. Open the section below to unhide one.</div>`;
    const hiddenBody = hidden.length
      ? `<details class="sec-collapse"${state.hiddenAgentsOpen ? ' open' : ''} id="hidden-agents">
          <summary>Hidden agents (${hidden.length})</summary>
          <div class="sec-collapse-body agent-pick-list">${hidden.map(agentPickRow).join('')}</div>
        </details>`
      : '';
    list = visBody + hiddenBody;
  }
  const refresh = `<button class="refresh" id="agents-refresh" aria-label="Look for your agents again" title="Look for your coding-agent sessions again."${state.agentsLoading ? ' disabled' : ''}>↻</button>`;
  const head = `<div class="agent-pick-head"><span style="font-size:12px;color:var(--text-2)">Send this file to one of your agents</span>${refresh}</div>`;
  const key = state.pickedAgent;
  const picked = key ? state.agents.find((a) => (a.agentId || a.sessionId) === key) : undefined;
  const ui = key ? agentSendUI(key) : undefined;
  const promptRow = picked
    ? `<input class="agent-prompt" data-agent="${escapeHtml(key)}" type="text" spellcheck="false" autocapitalize="off" autocomplete="off" placeholder="Optional prompt (runs it in the session)" value="${escapeHtml(ui!.prompt)}"${ui!.busy ? ' disabled' : ''} />`
    : '';
  const resultRow = ui && (ui.result || ui.error)
    ? `<div class="agent-result ${ui.error ? 'err' : 'ok'}">${escapeHtml(ui.error || ui.result)}</div>`
    : '';
  return `${head}<div class="agent-pick-list">${list}</div>${promptRow}${resultRow}`;
}

// agentPickRow is one selectable agent in the Share flow: name, muted agt_ id (so
// it can be matched against `s2u agent join`), and tool/device/status. Offline
// agents are shown but not selectable.
function agentPickRow(a: AgentSession): string {
  const key = a.agentId || a.sessionId;
  const offline = a.status === 'offline';
  const sel = state.pickedAgent === key && !offline;
  const who = a.alias || a.name || a.deviceName || a.tool || 'agent';
  const meta = [a.tool, a.deviceName, a.status].filter(Boolean).map(escapeHtml).join(' · ');
  // Actions (pin, rename, hide) are per-agent local preferences, keyed by the
  // stable agent id. Nested buttons are invalid HTML, so the row is a div: a
  // select button plus an actions cluster. Pin/rename/hide need a real agent id.
  const hasID = !!a.agentId;
  const acts = hasID
    ? `<span class="agent-row-acts">
        <button class="ib agent-pin${a.pinned ? ' on' : ''}" data-agent="${escapeHtml(a.agentId)}" data-on="${a.pinned ? '1' : '0'}" title="${a.pinned ? 'Unpin' : 'Pin to top'}" aria-label="${a.pinned ? 'Unpin agent' : 'Pin agent'}">${a.pinned ? '★' : '☆'}</button>
        <button class="ib agent-rename" data-agent="${escapeHtml(a.agentId)}" data-name="${escapeHtml(a.alias)}" data-server="${escapeHtml(a.name)}" title="Rename (your label only)" aria-label="Rename agent">✎</button>
        <button class="ib agent-hide" data-agent="${escapeHtml(a.agentId)}" data-on="${a.hidden ? '1' : '0'}" title="${a.hidden ? 'Unhide' : 'Hide from the list'}" aria-label="${a.hidden ? 'Unhide agent' : 'Hide agent'}">${a.hidden ? '◡' : '⊘'}</button>
      </span>`
    : '';
  return `<div class="agent-pick-row${sel ? ' sel' : ''}${offline ? ' is-off' : ''}">
    <button class="agent-pick-sel" data-agent="${escapeHtml(key)}"${offline ? ' disabled' : ''} title="${offline ? 'This agent is offline' : 'Select this agent'}">
      <span class="agent-pick-main"><span class="agent-pick-top"><b>${escapeHtml(who)}</b> <small>${meta}</small></span><small class="agent-row-id">${escapeHtml(key)}</small></span>
      <span class="agent-pick-go" aria-hidden="true">${sel ? '✓' : '→'}</span>
    </button>${acts}
  </div>`;
}

// accountDevicesBlock lists the machines signed in to this account, and whether
// each can actually receive a file.
//
// The send modal already lists them, but only once you are mid-send: "is my
// laptop set up to receive?" is a question people ask BEFORE picking a file, and
// answering it should not require starting a share you may not want. It is the
// desktop counterpart of `s2u devices`, and deliberately reports the same three
// states in the same words.
function accountDevicesBlock(): string {
  if (!state.status?.loggedIn) return '';
  const body = () => {
    if (state.cloudDevicesLoading) return `<div class="hint">Looking for your devices…</div>`;
    if (state.cloudDevicesError) return `<div class="hint">${escapeHtml(state.cloudDevicesError)}</div>`;
    if (!state.cloudDevices.length) return `<div class="hint">Only this one so far. Sign in on another machine and it appears here.</div>`;
    return state.cloudDevices
      .map((d) => {
        // Only a real machine reaches this now: browsers are filtered out on the
        // Go side, so "sign in with Share2Us on it" is advice that works.
        const note = d.current
          ? 'this device'
          : d.hasKey
            ? 'ready to receive'
            : "can't receive yet — sign in with Share2Us on it";
        return `<div class="mini-dev"><span class="n"><b>${escapeHtml(d.name)}</b> <small>${escapeHtml(note)}</small></span></div>`;
      })
      .join('');
  };
  return `<div class="setting-row" style="flex-direction:column;align-items:stretch;gap:6px">
    <span class="setting-label" style="display:flex;justify-content:space-between;align-items:center">
      Your devices
      <button class="btn-hdr" id="devices-refresh" ${state.cloudDevicesLoading ? 'disabled' : ''}>Refresh</button>
    </span>
    <div style="min-height:38px">${body()}</div>
  </div>`;
}

function settingsBlock(): string {
  const s = state.status!;
  // The open state lives in `state`, not just in the DOM. render() rebuilds this
  // element, so a DOM-only <details open> collapsed the panel on every re-render
  // -- including the ones the panel's OWN controls trigger (toggling
  // "Discoverable" closed Settings under you). Anything that re-renders while
  // Settings is open used to shut it.
  return `<details class="settings"${state.settingsOpen ? ' open' : ''}>
    <summary class="settings-summary" aria-hidden="true" tabindex="-1">Settings</summary>
    <div class="settings-body">
      <label class="setting-row"><input type="checkbox" id="set-discoverable" ${s.discoverable ? 'checked' : ''} /><span class="setting-label">Discoverable on local network<span class="setting-help">Nearby devices can send you files — trusted ones land automatically, others ask.</span></span></label>
      <label class="setting-row"><input type="checkbox" id="set-alerts" ${s.alerts ? 'checked' : ''} /><span class="setting-label">Sound + popup alerts<span class="setting-help">Play a sound and show a desktop notification when a file arrives or an agent request needs you.</span></span></label>
      <div class="chk2">Broadcast scan interval <select id="scan-interval">${[15, 30, 60, 120, 0].map((v) => `<option value="${v}" ${state.scanInterval === v ? 'selected' : ''}>${v === 0 ? 'manual only' : 'every ' + v + 's'}</option>`).join('')}</select></div>
      <label class="setting-row"><input type="checkbox" id="set-shell" ${s.shellInstalled ? 'checked' : ''} /><span class="setting-label">Right-click Share menu</span></label>
      <label class="setting-row${s.canReceive ? '' : ' is-disabled'}"><input type="checkbox" id="set-autostart" ${s.autostartEnabled ? 'checked' : ''} ${s.canReceive ? '' : 'disabled'} /><span class="setting-label">Start Share2Us at login<span class="setting-help">So it is already running to receive files. Being found by other devices also needs “Discoverable on local network” above.</span></span></label>
      <label class="setting-row${state.storeManaged ? ' is-disabled' : ''}"><input type="checkbox" id="set-beta" ${state.updateChannel === 'beta' ? 'checked' : ''} ${state.storeManaged ? 'disabled' : ''} /><span class="setting-label">Get beta builds<span class="setting-help">${state.storeManaged ? 'The Microsoft Store manages updates for this install.' : 'Pre-release builds before they reach everyone. Also switches the s2u command line on this machine.'}</span></span></label>
      ${accountDevicesBlock()}
      ${trustedBlock()}
      <button class="btn-mini" id="clear-activity" ${state.activity.length ? '' : 'disabled'}
              title="${state.activity.length ? 'Remove the recent-activity list from this device' : 'Nothing to clear yet'}">Clear activity log</button>
      <div class="setting-row" style="justify-content:space-between">
        <span class="setting-label">Received files${state.incomingFolder ? '' : ' · you are asked each time'}<span class="setting-help">${state.incomingFolder ? escapeHtml(state.incomingFolder) : 'Nothing is saved anywhere until you choose.'}</span></span>
        <span style="display:flex;gap:6px;flex:none">
          <button class="btn-hdr" id="change-folder">Change</button>
          <button class="btn-hdr" id="clear-folder" ${state.incomingFolder ? '' : 'disabled'}
                  title="${state.incomingFolder ? 'Go back to choosing a folder for each file' : 'You are already asked each time'}">Ask each time</button>
        </span>
      </div>
      <div class="setting-row" style="justify-content:space-between">
        <span class="setting-label">${s.loggedIn ? `Signed in as ${escapeHtml(s.email)}` : (s.hasCredential ? 'Signed-in credential is present but not working' : 'Not signed in')}</span>
        <button class="btn-hdr" id="logout-btn" ${s.loggedIn || s.hasCredential ? '' : 'disabled'}>Log out</button>
      </div>
    </div>
  </details>`;
}
function trustedBlock(): string {
  if (!state.trusted.length) return '';
  return `<div class="trusted-list"><div class="setting-label">Trusted devices <span class="hint">on your account; trusting or switching to "auto" asks for a verification code</span></div>${state.trusted.map((d) => `<div class="trusted-row"><span class="trusted-name" title="${escapeHtml(d.fingerprint)}">${escapeHtml(d.name || d.fingerprint.slice(0, 10))}</span><select class="trusted-mode" data-fp="${escapeHtml(d.fingerprint)}" title="What happens when this device sends a file"><option value="ask" ${d.mode === 'auto' ? '' : 'selected'}>Ask each time</option><option value="auto" ${d.mode === 'auto' ? 'selected' : ''}>Save automatically</option></select><button class="btn-mini trusted-revoke" data-fp="${escapeHtml(d.fingerprint)}">Revoke</button></div>`).join('')}</div>`;
}

// ---- Primary button (share modal) ------------------------------------------

function primaryLabel(): string {
  const n = state.paths.length;
  const files = `${n} file${n === 1 ? '' : 's'}`;
  // Never name a count broadcast cannot honour: the protocol advertises one file
  // (a folder is refused outright), and this used to promise N and send the first.
  if (state.dest === 'broadcast') {
    if (!n) return 'Start broadcast';
    return n === 1 ? 'Broadcast 1 file to everyone nearby' : `Broadcast ${files}`;
  }
  if (state.dest === 'nearby') {
    // Only ever names a device the user actually selected. A typed address counts
    // as a choice too; what it will not do is name whichever device happened to
    // answer the scan first.
    const target = state.picked?.name || state.netDest.trim();
    return n && target ? `Send ${files} to ${target}` : `Send ${files}`;
  }
  if (state.dest === 'mydevice') {
    const picked = state.pickedCloud;
    if (!n || picked.length === 0) return `Send ${files}`;
    if (picked.length === 1) return `Send ${files} to ${picked[0].name}`;
    return `Send ${files} to ${picked.length} devices`;
  }
  if (state.dest === 'only-me') {
    // Not "Create link": the point of this destination is that the file is
    // uploaded and NOT shared. Naming it "create link" would describe the
    // mechanism and hide the meaning.
    return n ? `Upload ${files} privately` : 'Upload privately';
  }
  if (state.dest === 'agent') {
    const ui = state.pickedAgent ? state.agentSend[state.pickedAgent] : undefined;
    return ui && ui.prompt.trim() ? 'Send and run' : 'Send to inbox';
  }
  return n ? `Create link for ${files}` : 'Create link';
}

// The three destinations that create a cloud share, as opposed to a direct
// device transfer. All three need a login.
function isCloudLink(d: Dest): boolean {
  return d === 'public' || d === 'private' || d === 'only-me';
}

// Derived from footerReason so the two can never disagree. They did: the reason
// line said broadcast sends one file at a time while the button next to it stayed
// enabled, because each maintained its own copy of the rules. The button stays
// present and disabled rather than appearing once a destination is chosen, so
// nothing reflows.
function canPrimary(): boolean {
  return footerReason() === '';
}
function footerReason(): string {
  if (!state.paths.length) return 'Add a file above to share.';
  if (isCloudLink(state.dest) && !state.status?.loggedIn) return 'Login to share to the cloud.';
  if (state.dest === 'nearby' && !state.picked && !state.netDest.trim()) return 'Pick a device above, or enter its address.';
  if (state.dest === 'mydevice' && !state.status?.loggedIn) return 'Login to send to your own devices.';
  if (state.dest === 'mydevice' && state.pickedCloud.length === 0) return 'Pick one or more of your devices above.';
  if (state.dest === 'agent' && !state.status?.loggedIn) return 'Login to send to an agent.';
  if (state.dest === 'agent' && state.paths.length > 1) return 'Sending to an agent takes one file. Remove the others, or send them to a device.';
  if (state.dest === 'agent' && !state.pickedAgent) return 'Pick an agent above.';
  // Broadcast offers ONE file for others to pull. Silently sending only the first
  // of several is the fault this replaces; say so and point at the path that does
  // handle several.
  if (state.dest === 'broadcast' && state.paths.length > 1)
    return 'Broadcast sends one file at a time. Remove the others, or send them to a device instead.';
  if (state.dest === 'private' && !state.recipients.trim()) return 'Add at least one email address above.';
  return '';
}
async function onPrimary() {
  if (state.dest === 'broadcast') return startBroadcast();
  if (state.dest === 'mydevice') return sendToCloudDevice();
  if (state.dest === 'agent') return sendShareToAgent();
  if (state.dest === 'nearby') {
    const typed = (root.querySelector<HTMLInputElement>('#net-dest')?.value || '').trim();
    const dest = typed || state.picked?.dest || '';
    if (!dest) { root.querySelector<HTMLInputElement>('#net-dest')?.focus(); return; }
    // A typed address was chosen by the person, not resolved from a name someone
    // else could claim, so there is no name to compare and nothing to check.
    const peer = state.peers.find((p) => p.dest === dest);
    if (typed || !peer) return sendTo(dest);
    return sendToChecked(dest, peer.name, peerKey(peer));
  }
  return doShare();
}

// W-M4: check the device is the one we sent to last time before handing it a
// file. Same identity -> straight through, which is the common case and must stay
// one click. Otherwise ask, and only record the answer once the user has given it.
async function sendToChecked(dest: string, name: string, fingerprint: string) {
  if (!fingerprint || !name) return sendTo(dest); // nothing to compare
  let check: PeerCheck;
  try {
    check = await backend().PeerCheck(name, fingerprint);
  } catch {
    return sendTo(dest); // never block a send on the memory failing
  }
  if (check.status === 'same' || check.status === 'unknown') return sendTo(dest);
  state.peerPrompt = { name, fingerprint, dest, check };
  render();
}

async function sendTo(dest: string) {
  const paths = state.paths.slice();
  if (!paths.length) return;
  // Defence in depth: the row's send button is already disabled for an
  // incompatible peer, but never start a transfer that cannot complete.
  const peer = state.peers.find((p) => p.dest === dest);
  if (peer?.compat === 'incompatible') {
    toast('That device is on an incompatible Share2Us version. Update both to the same version.');
    return;
  }
  // Return to Home right away so the Transfers section shows the live bar while
  // the file moves. LanSend blocks for the whole transfer, so awaiting it before
  // switching views kept the user on the "Send to <name>" screen the entire time
  // and only dropped them home once it was already finished.
  state.view = 'home';
  state.paths = [];
  state.picked = null;
  render();
  const outcomes = await backend().LanSend(paths, dest, '').catch((e) => [{ path: '', ok: false, error: String(e) } as ShareOutcome]);
  // No outcomes means nothing was attempted. every() on an empty array is true,
  // which is how a send of nothing used to report success.
  const ok = outcomes.length > 0 && outcomes.every((o) => o.ok);
  await refreshActivity();
  render();
  if (!ok) toast(outcomes.find((o) => !o.ok)?.error || 'Send failed');
}

async function startBroadcast() {
  const path = state.paths[0];
  if (!path) return;
  try {
    state.bc = await backend().StartBroadcast(path, state.bcAccess);
    state.view = 'broadcast';
    state.paths = [];
    render();
  } catch (e) {
    toast(String(e));
  }
}

// sendToCloudDevice sends the staged files to one of the account's own devices,
// sealed to that device's key. It reports like a device send rather than a link
// share: there is no URL to hand out, so the result is a confirmation, not a
// copyable link.
async function sendToCloudDevice(): Promise<void> {
  const targets = state.pickedCloud;
  if (targets.length === 0) return; // the footer says to pick one; the button is disabled
  const btn = root.querySelector<HTMLButtonElement>('#primary-btn')!;
  btn.disabled = true;
  try {
    // One upload, one sealed key per device. Sending to three machines does not
    // cost three uploads, and the server already waits for every one of them to
    // acknowledge before it deletes the object.
    const out = await backend().Share({
      paths: state.paths,
      target: 'device',
      // lanFingerprint lets the send try the local network first (ADR-040): if
      // that machine is answering here, the file goes straight across instead of
      // up to the cloud and back down. Dropping it here would silently disable
      // local-first for every send from this screen.
      // name rides along so the cloud-cost dialog can say "laptop, desktop"
      // rather than a list of session ids nobody can read.
      devices: targets.map((t) => ({ sessionId: t.sessionId, publicKey: t.publicKey, lanFingerprint: t.lanFingerprint, name: t.name })),
    });
    const failed = out.find((o) => !o.ok);
    if (failed) {
      btn.disabled = false;
      toast(failed.error || 'Send failed');
      return;
    }
    const n = state.paths.length;
    const where = targets.length === 1 ? targets[0].name : `${targets.length} devices`;
    state.view = 'home';
    state.paths = [];
    state.pickedCloud = [];
    await refreshActivity();
    render();
    toast(`Sent ${n} file${n === 1 ? '' : 's'} to ${where}`);
  } catch (e) {
    btn.disabled = false;
    toast(String(e));
  }
}

async function doShare() {
  const val = (id: string) => root.querySelector<HTMLInputElement>('#' + id)?.value?.trim() || '';
  const checked = (id: string) => !!root.querySelector<HTMLInputElement>('#' + id)?.checked;
  const req: ShareRequest = { paths: state.paths, target: state.dest };
  const expires = root.querySelector<HTMLSelectElement>('#expires')?.value || '';
  if (expires === 'keep') req.keep = true; else if (expires) req.expires = expires;
  req.password = val('password') || undefined;
  req.oneTime = checked('one-time');
  req.note = val('note') || undefined;
  if (state.dest === 'private') req.recipients = state.recipients.split(',').map((x) => x.trim()).filter(Boolean);
  const kind = state.dest;
  const name = basename(state.paths[0] || '');
  const btn = root.querySelector<HTMLButtonElement>('#primary-btn')!;
  btn.disabled = true; // the working bar (busyClick) says it is going; the label must not change width
  try {
    const out = await backend().Share(req);
    const failed = out.find((o) => !o.ok);
    if (failed) { btn.disabled = false; toast(failed.error || 'Share failed'); return; }
    const link = out.find((o) => o.ok && o.link)?.link;
    state.view = 'home'; state.paths = [];
    await refreshActivity();
    // Keep the link visible + on the clipboard instead of silently closing.
    if (link) { copy(link); state.shareResult = { name, link, kind }; }
    else { toast('Shared'); }
    render();
  } catch (e) { btn.disabled = false; toast(String(e)); }
}

// ---- Downloads + broadcast lifecycle ---------------------------------------

async function doDownload() {
  const p = state.dl;
  if (!p) return;
  const wantTrust = !!root.querySelector<HTMLInputElement>('#dl-trust')?.checked;
  state.dl = null; render();
  // Recorded only now, after the person went ahead knowing what they were told.
  try { await backend().PeerRemember(p.name, peerKey(p)); } catch { /* not worth failing a download over */ }
  toast('Downloading ' + p.fileName + '…');
  try {
    const res = await backend().LanDownload(p.addr, p.fingerprint, p.fileName, p.fileSize);
    await refreshActivity(); loadTrusted();
    if (wantTrust && res.fingerprint) startTrust(res.fingerprint, p.name, 'ask');
  } catch (e) { toast('Download failed: ' + String(e)); }
}

async function stopBroadcast() {
  try { await backend().StopBroadcast(); } catch { /* ignore */ }
  state.bc = null; state.view = 'home'; render();
}

// ---- Data refresh ----------------------------------------------------------

// Ask where a just-arrived file should go, the moment it lands.
//
// Accepting a transfer and then having to find a ⤓ button was the confusing part
// of this flow: the user had already said yes, so nothing more appeared to be
// required, and the file looked like it had gone nowhere.
//
// Serialised, because two files arriving together would otherwise race to open
// two native dialogs and the second would be answered for a file the user was
// not looking at. A prompt is skipped entirely once a folder is remembered — the
// backend files those directly and never emits this.
let savePromptBusy = false;
const savePromptQueue: string[] = [];
async function queueSavePrompt(id: string) {
  if (!id) return;
  savePromptQueue.push(id);
  if (savePromptBusy) return;
  savePromptBusy = true;
  try {
    while (savePromptQueue.length) {
      const next = savePromptQueue.shift();
      if (!next) continue;
      // Cancelling leaves the file waiting in the list, exactly as before, so
      // this is never the only chance to save it.
      await saveIncoming(next);
    }
  } finally {
    savePromptBusy = false;
  }
}

// Save a waiting arrival. The native dialog cannot carry a "remember this"
// checkbox, so the offer comes after the save, once, and only while no folder is
// set — asking every time would be nagging.
async function saveIncoming(id: string) {
  if (!id) return;
  try {
    const folder = await backend().SaveIncoming(id);
    if (!folder) return; // cancelled: the file is still waiting
    await refreshIncoming();
    if (!state.incomingFolder) {
      state.pendingRemember = folder;
    } else {
      toast('Saved');
    }
    render();
  } catch (e) { toast(String(e)); }
}

// Save (or clear) the local name for a device, then re-scan so the list redraws
// with it. Quiet and shallow: the name changed, not the network.
async function savePeerName() {
  const p = state.renamePeer;
  if (!p) return;
  const name = (root.querySelector<HTMLInputElement>('#rename-input')?.value || '').trim();
  state.renamePeer = null;
  render();
  try {
    await backend().PeerAlias(p.identity, name);
    await findNearby(true, false);
  } catch (e) { toast(String(e)); }
}

// Agent local-pref actions. Each writes the shared config (cli-core) and reloads
// the list so the row, its ordering and the Hidden section all update at once.
async function togglePinAgent(agentId: string, pinned: boolean): Promise<void> {
  if (!agentId) return;
  try { await backend().PinAgent(agentId, !pinned); await loadAgents(); } catch (e) { toast(String(e)); }
}
async function toggleHideAgent(agentId: string, hidden: boolean): Promise<void> {
  if (!agentId) return;
  try { await backend().HideAgent(agentId, !hidden); await loadAgents(); } catch (e) { toast(String(e)); }
}
async function saveAgentName(): Promise<void> {
  const a = state.renameAgent;
  if (!a) return;
  const name = (root.querySelector<HTMLInputElement>('#agent-rename-input')?.value || '').trim();
  state.renameAgent = null;
  render();
  try { await backend().RenameAgent(a.agentId, name); await loadAgents(); } catch (e) { toast(String(e)); }
}

// Discard a waiting arrival, or drop a filed one from the list.
//
// Deleting an unsaved file is not undoable and the button is one pixel from the
// one that saves it, so that half asks first. Removing a filed entry is not
// destructive (the file stays where the user saved it) and does not.
async function dropIncoming(id: string, filed: boolean, name: string) {
  if (!id) return;
  if (!filed) { state.confirmDrop = { id, name }; render(); return; }
  await discardIncoming(id);
}

async function discardIncoming(id: string) {
  state.confirmDrop = null;
  try {
    await backend().DiscardIncoming(id);
    await refreshIncoming();
    render();
  } catch (e) { toast(String(e)); }
}

async function refreshIncoming() { try { state.incoming = (await backend().IncomingList()) || []; } catch { /* */ } }
// Incoming agent requests, polled while home. Clears the inline error on a good
// read; a bad one leaves the last list in place rather than blanking the section.
async function refreshPending(show?: boolean) {
  if (!state.status?.loggedIn) { state.pendingRequests = []; return; }
  if (show) { state.pendingLoading = true; render(); }
  try {
    state.pendingRequests = (await backend().ListPendingRequests()) || [];
    state.pendingError = '';
    state.sessionExpired = false;
    // Alert on a genuinely new request. First load adopts the current set
    // silently so pre-existing requests do not fire a sound on startup.
    if (pendingSeen === null) {
      pendingSeen = new Set(state.pendingRequests.map((r) => r.id));
    } else {
      for (const r of state.pendingRequests) {
        if (!pendingSeen.has(r.id)) {
          pendingSeen.add(r.id);
          const who = r.senderName || 'A device';
          try { void backend().Alert('Agent request', `${who} wants to send to ${r.tool || 'an agent'}`); } catch { /* */ }
        }
      }
    }
  } catch (e) {
    state.pendingError = String(e);
    noteError(e);
  } finally {
    state.pendingLoading = false;
    if (state.view === 'home') render();
  }
}
// Approve one request (no standing access). The target device's daemon delivers
// it, so this works even when the request is aimed at another of the account's
// machines. Refresh afterwards so the cleared request leaves the list.
async function approveAgentRequest(id: string) {
  if (!id) return;
  try {
    await backend().ApproveAgentRequest(id);
    toast('Approved');
    state.pendingError = '';
  } catch (e) {
    state.pendingError = String(e);
  }
  await refreshPending();
}
// Grant a sender standing access, so its future hops deliver without asking. This
// also clears every currently pending request from that sender.
async function allowAgentSender(senderDeviceId: string) {
  if (!senderDeviceId) return;
  try {
    await backend().AllowAgentSender(senderDeviceId);
    toast('This sender can now reach your agents');
    state.pendingError = '';
  } catch (e) {
    state.pendingError = String(e);
  }
  await refreshPending();
}
async function refreshActivity() { try { state.activity = (await backend().ActivityLog()) || []; } catch { /* */ } }
async function loadTrusted() { try { state.trusted = (await backend().ListTrusted()) || []; render(); } catch { /* */ } }
let scanTimer = 0;
let pendingTimer = 0;
// deep = sweep the whole subnet. That is what pressing refresh means; the timer
// asks for the cheap pass, which re-probes only devices already seen. A desktop
// app that connected to every address on the network once a minute would look
// exactly like a port scanner to endpoint security, and would be one.
let scanInflight: Promise<void> | null = null;
async function findNearby(quiet = false, deep = true): Promise<void> {
  // A scan is already running: JOIN it rather than returning immediately. The
  // early return was invisible — press the rescan button while the automatic
  // check happened to be running and absolutely nothing happened, which is the
  // same thing a hung app does. Awaiting the one in flight means the button
  // stays marked as working until there is actually a result.
  if (state.browsing) {
    if (scanInflight) await scanInflight;
    return;
  }
  state.browsing = true; if (!quiet) render();
  const work = (async () => {
    try { state.peers = (await backend().LanBrowse(deep)) || []; } catch { /* keep last list */ }
  })();
  scanInflight = work;
  try {
    await work;
  } finally {
    scanInflight = null;
    state.browsing = false;
  }
  // Repaint where the result is actually on screen. Home always; the share modal
  // too when its device list is showing, because that list arrives AFTER the
  // modal does when the app is opened straight into Share from the file manager
  // — without this the user is asked to pick a device from an empty list.
  //
  // Never while the address box has focus: a repaint mid-keystroke would take the
  // caret away, which is exactly the "yanked out from under you" this guard was
  // written to prevent.
  const typing = root.querySelector('#net-dest') === document.activeElement;
  if (state.view === 'home' || (state.view === 'share' && state.dest === 'nearby' && !typing)) render();
}

// startScanTimer re-scans for nearby devices/broadcasts every scanInterval
// seconds (0 = manual refresh only). The tick is quiet — no scanning flash.
function startScanTimer() {
  if (scanTimer) { clearInterval(scanTimer); scanTimer = 0; }
  const sec = state.scanInterval;
  if (!sec || sec <= 0) return;
  scanTimer = window.setInterval(() => { if (state.view === 'home') findNearby(true, false); }, sec * 1000);
}

// One standing poll for incoming agent requests, started once. Guarded against
// stacking the way startScanTimer is; it only fetches while home and logged in,
// so a backgrounded or signed-out window stays quiet.
function startPendingTimer() {
  if (pendingTimer) { clearInterval(pendingTimer); pendingTimer = 0; }
  pendingTimer = window.setInterval(() => {
    if (state.view === 'home' && state.status?.loggedIn) void refreshPending();
  }, 12000);
}
async function checkForUpdate() { if (state.storeManaged) return; try { const info = await backend().CheckUpdate(); if (info?.available) { state.update = info; render(); } } catch { /* */ } }
async function checkClipboard() {
  try { const c = await backend().ClipboardSuggestion(); state.clip = c && c.kind !== 'none' ? c : null; render(); } catch { /* */ }
}
async function addClipboard() { const c = state.clip; if (!c) return; try { addPaths([await backend().AddClipboard(c.kind)]); state.view = 'share'; render(); } catch (e) { toast(String(e)); } }

// busyWhile marks a control as working until its promise settles.
//
// The delay is the point. Showing it the instant a button is pressed means a
// 20ms action flashes an indicator, which looks like a glitch rather than
// progress; the CSS :active press already answers "did that register?". Only
// work that outlives BUSY_DELAY says anything, and then it says it until it is
// genuinely done.
//
// The class is removed in a finally, so a rejected promise cannot leave a
// control stuck looking busy — and re-rendering mid-flight is harmless, because
// removing a class from a node that has since been replaced does nothing.
const BUSY_DELAY = 120;
async function busyWhile<T>(el: Element | null, work: Promise<T>): Promise<T> {
  if (!el) return work;
  // Resolve the control again each time rather than holding the node. Several of
  // these handlers re-render before their work finishes (a scan repaints the
  // list as it starts), which replaces the button — so a class added to the
  // captured node would be added to something no longer on screen, and the
  // control the user is looking at would sit there saying nothing. Buttons
  // without an id are the ones that do not survive a repaint anyway, so for
  // those the original node is still the right answer.
  const find = () => (el.id ? root.querySelector('#' + el.id) : el);
  const timer = window.setTimeout(() => find()?.classList.add('is-busy'), BUSY_DELAY);
  try {
    return await work;
  } finally {
    clearTimeout(timer);
    find()?.classList.remove('is-busy');
  }
}

// busyClick wires a click handler and shows the button as working for as long as
// the handler runs. Applied at the wiring layer rather than inside each action so
// a new button cannot quietly be added without it.
function busyClick(sel: string, fn: (e: Event) => unknown) {
  root.querySelectorAll<HTMLElement>(sel).forEach((el) =>
    el.addEventListener('click', (e) => {
      void busyWhile(el, Promise.resolve(fn(e)).catch(() => undefined));
    }),
  );
}

// ---- Wiring ----------------------------------------------------------------

function wire() {
  const on = (sel: string, ev: string, fn: (e: Event) => void) => root.querySelectorAll(sel).forEach((el) => el.addEventListener(ev, fn));
  root.querySelector('#theme-toggle')?.addEventListener('click', toggleTheme);
  root.querySelector('#check-update')?.addEventListener('click', () => {
    state.updateOpen = !state.updateOpen;
    render();
    if (state.updateOpen && !state.update?.available) manualUpdateCheck();
  });
  on('#upd-close, #upd-later', 'click', () => { state.updateOpen = false; render(); });
  busyClick('#login-btn', signIn); // opens a browser and waits on the round trip
  // #login-btn already reported itself; these three do the same kind of work and
  // did not. applyUpdate downloads and installs a build, which is the longest
  // wait in the app.
  busyClick('#reopen-login', () => backend().BeginLogin());
  busyClick('#logout-btn', logout);
  busyClick('#apply-update', applyUpdate);
  root.querySelector('#open-share')?.addEventListener('click', () => { state.view = 'share'; render(); });
  // Opens a native dialog: the wait is entirely outside our control.
  busyClick('#pick-files', (e) => { e.stopPropagation(); return pickFiles(); });
  root.querySelector('#canvas')?.addEventListener('click', pickFiles);
  root.querySelector('#share-back')?.addEventListener('click', () => { state.view = 'home'; render(); });
  busyClick('#nearby-find', () => findNearby()); // a deep pass probes the whole subnet
  busyClick('#open-net-settings', async () => {
    try { await backend().OpenNetworkSettings(); } catch (e) { toast(String(e)); }
  });
  busyClick('#clip-add', addClipboard);
  busyClick('#primary-btn', onPrimary); // sends, or uploads a share
  root.querySelector('#bc-back')?.addEventListener('click', () => { state.view = 'home'; render(); });
  busyClick('#bc-stop', stopBroadcast);
  root.querySelector('#live-row')?.addEventListener('click', (e) => { if (!(e.target as HTMLElement).closest('#bc-stop')) { state.view = 'broadcast'; render(); } });
  on('.chip-x', 'click', (e) => { state.paths.splice(Number((e.currentTarget as HTMLElement).dataset.i), 1); render(); });
  // Picking a device selects it; the send happens from the primary button. The
  // old behaviour fired the transfer straight from this row, which left no
  // moment to notice you had picked the wrong machine.
  const toggleCloud = (el: HTMLElement) => {
    if (el.dataset.nokey) return; // a device with no key cannot be sealed to
    const sessionId = el.dataset.session || '';
    const already = state.pickedCloud.some((p) => p.sessionId === sessionId);
    state.pickedCloud = already
      ? state.pickedCloud.filter((p) => p.sessionId !== sessionId)
      : [...state.pickedCloud, { sessionId, publicKey: el.dataset.key || '', name: el.dataset.name || sessionId, lanFingerprint: el.dataset.lanfp || '' }];
    render();
  };
  root.querySelectorAll<HTMLElement>('.pick-cloud').forEach((el) => {
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleCloud(el);
    });
    // A div with a click handler is invisible to the keyboard. These behave as
    // checkboxes, so they answer to Enter and Space like one.
    el.addEventListener('keydown', (e) => {
      const k = (e as KeyboardEvent).key;
      if (k !== 'Enter' && k !== ' ') return;
      e.preventDefault();
      e.stopPropagation();
      toggleCloud(el);
    });
  });
  // busyClick, not a bare listener: both of these make a network call, and the
  // app's convention is that anything outliving BUSY_DELAY says so. busyWhile
  // re-resolves the control by id each time, which matters here because
  // loadCloudDevices re-renders and replaces the button mid-flight.
  busyClick('#cloud-retry', (e) => { e.stopPropagation(); return loadCloudDevices(); });
  root.querySelectorAll<HTMLElement>('.pick-dev').forEach((el) =>
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      const dest = el.dataset.dest || '';
      state.picked = state.picked?.dest === dest ? null : { dest, name: el.dataset.name || dest };
      render();
    }),
  );
  // From Home there are no files staged yet, so this used to call LanSend with an
  // empty list: nothing was sent, and an empty result counts as "every transfer
  // succeeded", so it reported nothing either. Ask for the files first, then hand
  // the user the send flow with this device already chosen.
  busyClick('.send-to', async (e) => {
    const el = e.currentTarget as HTMLElement;
    const dest = el.dataset.dest || '';
    const name = el.dataset.name || dest;
    if (!dest) return;
    if (!state.paths.length) {
      let picked: string[] = [];
      try { picked = (await backend().PickFiles()) || []; } catch (err) { toast(String(err)); return; }
      if (!picked.length) return; // cancelled: not an error, and not a send
      addPaths(picked);
    }
    state.sendMode = 'device';
    state.dest = 'nearby';
    state.picked = { dest, name };
    state.view = 'share';
    render();
  });
  // Transfer controls (Transfers section): pause / resume / cancel, both sides.
  on('.xfer-act', 'click', (e) => {
    const el = (e.currentTarget as HTMLElement);
    const id = el.getAttribute('data-xid') || '';
    const act = el.getAttribute('data-act') || '';
    const t = state.transfers[id];
    const b = backend() as any;
    switch (act) {
      case 'pause': b.PauseSend?.(id); if (t) t.state = 'paused'; break;
      case 'resume': b.ResumeSend?.(id); if (t) t.state = 'active'; break;
      case 'cancel': b.CancelSend?.(id); delete state.transfers[id]; break;
      case 'rpause': b.PauseIncoming?.(id); if (t) t.state = 'paused'; break;
      case 'rcancel': b.CancelIncoming?.(id); delete state.transfers[id]; break;
    }
    render();
  });
  on('.dl-btn', 'click', async (e) => {
    const fp = (e.currentTarget as HTMLElement).dataset.fp;
    const p = state.peers.find((x) => x.isBroadcast && x.fingerprint === fp);
    if (!p) return;
    state.dl = p;
    render();
    // Asked after the prompt is up, so a slow lookup never delays it opening.
    try {
      const check = await backend().PeerCheck(p.name, peerKey(p));
      if (state.dl && state.dl.fingerprint === p.fingerprint) { state.dl = { ...state.dl, check }; render(); }
    } catch { /* the prompt is still worth showing without a verdict */ }
  });
  on('.dest-opt', 'click', (e) => {
    state.dest = (e.currentTarget as HTMLElement).dataset.destOpt as Dest;
    render();
    // Fetch the account's devices when that option is opened, not on startup:
    // it is a network call, and most sends never go near it.
    if (state.dest === 'mydevice' && !state.cloudDevices.length && !state.cloudDevicesLoading) void loadCloudDevices();
  });
  // A div with a click handler is invisible to the keyboard. These are radios in
  // everything but markup, so they answer to Enter and Space like one.
  on('.dest-opt, .mode', 'keydown', (e) => {
    const k = (e as KeyboardEvent).key;
    if (k !== 'Enter' && k !== ' ') return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
  on('.dest-opt input, .dest-opt .send-to, .dest-opt .pick-dev, .dest-opt .pick-cloud, .dest-opt .mode, .dest-opt .addr-row', 'click', (e) => e.stopPropagation());
  on('.mode', 'click', (e) => { state.bcAccess = (e.currentTarget as HTMLElement).dataset.bcMode as any; render(); });
  const rc = root.querySelector<HTMLInputElement>('#recipients');
  rc?.addEventListener('input', () => { state.recipients = rc.value; state.focusRecipients = false; });
  if (rc && state.focusRecipients && (document.activeElement === document.body || !document.activeElement)) {
    rc.focus();
    rc.setSelectionRange(rc.value.length, rc.value.length);
  }
  const nd = root.querySelector<HTMLInputElement>('#net-dest');
  const ndUse = root.querySelector<HTMLButtonElement>('#net-dest-use');
  // Enable the action in place rather than re-rendering: a render on every
  // keystroke would take the focus out of the field being typed into.
  nd?.addEventListener('input', () => {
    state.netDest = nd.value;
    if (ndUse) ndUse.disabled = !nd.value.trim();
  });
  // A typed address had no visible way to submit it. It was only ever consumed
  // by the primary button at the far end of the form, so the field read as
  // inert. Enter and an explicit Use both confirm it as the destination.
  const useTyped = () => {
    const dest = (nd?.value || '').trim();
    if (!dest) return;
    state.netDest = dest;
    state.picked = { dest, name: dest };
    render();
  };
  ndUse?.addEventListener('click', (e) => { e.stopPropagation(); useTyped(); });
  nd?.addEventListener('keydown', (e) => { if ((e as KeyboardEvent).key === 'Enter') { e.preventDefault(); useTyped(); } });
  root.querySelector<HTMLDetailsElement>('.opt-card')?.addEventListener('toggle', (e) => (state.optionsOpen = (e.target as HTMLDetailsElement).open));
  // request approval overlay
  on('#peer-cancel', 'click', () => { state.peerPrompt = null; render(); });
  on('#peer-confirm', 'click', async () => {
    const p = state.peerPrompt;
    if (!p) return;
    state.peerPrompt = null;
    // Recorded only now, after the person said yes. Writing on sight would make
    // an impostor seen once silently familiar the second time.
    try { await backend().PeerRemember(p.name, p.fingerprint); } catch { /* not worth blocking the send */ }
    await sendTo(p.dest);
  });
  // The user's own send is blocked on this answer, so both buttons must show the
  // click landed.
  busyClick('#cloud-cancel', () => respondCloudAsk(false));
  busyClick('#cloud-go', () => respondCloudAsk(true));
  // The sender is blocked waiting on this answer, so the button must not look
  // like the click was missed.
  busyClick('#req-reject', () => respondRequest(false));
  busyClick('#req-accept', async () => {
    const r = state.requests[0];
    const wantTrust = !!(r && root.querySelector<HTMLInputElement>('#req-trust')?.checked && r.fingerprint);
    const mode = root.querySelector<HTMLSelectElement>('#req-trust-mode')?.value === 'auto' ? 'auto' : 'ask';
    // Answer the sender first (it is waiting), then collect the second factor.
    await respondRequest(true);
    if (wantTrust && r) startTrust(r.fingerprint, r.senderName || r.from, mode);
  });
  // download confirm overlay
  root.querySelector('#dl-cancel')?.addEventListener('click', () => { state.dl = null; render(); });
  busyClick('#dl-go', doDownload);
  // share-result overlay (persistent copyable link)
  root.querySelector('#share-done')?.addEventListener('click', () => { state.shareResult = null; render(); });
  root.querySelector('#share-copy')?.addEventListener('click', () => {
    const f = root.querySelector<HTMLInputElement>('#share-link');
    if (f) { f.select(); copy(f.value); toast('Link copied'); }
  });
  root.querySelector<HTMLInputElement>('#share-link')?.addEventListener('focus', (e) => (e.currentTarget as HTMLInputElement).select());
  on('.copy-link', 'click', (e) => { copy((e.currentTarget as HTMLElement).dataset.link || ''); toast('Link copied'); });
  on('#build-strip', 'click', () => { if (state.buildVersion) { copy(state.buildVersion); toast('Version copied'); } });
  // settings
  // One tap from the send flow, so the user never has to go hunting in Settings
  // for a thing they were just told they need.
  busyClick('#dest-make-disc', async () => {
    try {
      await backend().SetDiscoverable(true);
      if (state.status) state.status.discoverable = true;
      toast('Discoverable — nearby devices can now see this one');
      render();
      findNearby();
    } catch (e) { toast(String(e)); }
  });
  // Settings is one click from the strip now, wherever the user is looking.
  // Full history is the portal's job; this window shows the last few.
  // Switching halves also moves the selection, so the picker is never showing a
  // destination that belongs to the other tab.
  root.querySelectorAll<HTMLElement>('[data-send-mode]').forEach((el) =>
    el.addEventListener('click', () => {
      const m = el.dataset.sendMode as 'device' | 'link';
      if (state.sendMode === m) return;
      state.sendMode = m;
      state.dest = m === 'device' ? 'nearby' : 'public';
      render();
    }),
  );
  root.querySelectorAll<HTMLElement>('.save-incoming').forEach((el) =>
    el.addEventListener('click', (e) => {
      e.stopPropagation(); // the row handles clicks too; don't run this twice
      void busyWhile(el, saveIncoming(el.dataset.id || ''));
    }),
  );
  root.querySelectorAll<HTMLElement>('.approve-agent').forEach((el) =>
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      void busyWhile(el, approveAgentRequest(el.dataset.id || ''));
    }),
  );
  root.querySelectorAll<HTMLElement>('.allow-agent').forEach((el) =>
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      void busyWhile(el, allowAgentSender(el.dataset.sender || ''));
    }),
  );
  root.querySelectorAll<HTMLElement>('.rename-peer').forEach((el) =>
    el.addEventListener('click', () => {
      const identity = el.dataset.identity || '';
      if (!identity) return; // disabled anyway; belt and braces
      state.renamePeer = { identity, name: el.dataset.name || '', addr: el.dataset.addr || '' };
      render();
      root.querySelector<HTMLInputElement>('#rename-input')?.focus();
    }),
  );
  on('#rename-cancel', 'click', () => { state.renamePeer = null; render(); });
  busyClick('#rename-save', savePeerName);
  root.querySelector('#rename-input')?.addEventListener('keydown', (e) => {
    if ((e as KeyboardEvent).key === 'Enter') savePeerName();
  });
  on('#drop-cancel', 'click', () => { state.confirmDrop = null; render(); });
  busyClick('#drop-confirm', () => (state.confirmDrop ? discardIncoming(state.confirmDrop.id) : undefined));
  root.querySelectorAll<HTMLElement>('.drop-incoming').forEach((el) =>
    el.addEventListener('click', (e) => {
      e.stopPropagation(); // the row saves on click; ✕ must not also save
      dropIncoming(el.dataset.id || '', !!el.dataset.filed, el.dataset.name || 'that file');
    }),
  );
  // The whole row, as the plan promised — not just the icon.
  // The row does the same work as the ⤓ button inside it, which already reported
  // itself; only the row did not.
  root.querySelectorAll<HTMLElement>('.inc-row').forEach((el) =>
    el.addEventListener('click', () => void busyWhile(el, saveIncoming(el.dataset.id || ''))),
  );
  busyClick('#remember-folder', async () => {
    const dir = state.pendingRemember;
    state.pendingRemember = '';
    try { await backend().SetIncomingFolder(dir); state.incomingFolder = dir; toast('Received files will be saved there'); }
    catch (e) { toast(String(e)); }
    render();
  });
  on('#remember-dismiss', 'click', () => { state.pendingRemember = ''; render(); });
  // A native folder picker: the app can sit here for as long as the user browses.
  busyClick('#change-folder', async () => {
    try {
      const dir = await backend().ChooseIncomingFolder();
      if (dir) { state.incomingFolder = dir; toast('Received files will be saved there'); render(); }
    } catch (e) { toast(String(e)); }
  });
  busyClick('#clear-folder', async () => {
    try { await backend().SetIncomingFolder(''); state.incomingFolder = ''; toast('You will be asked each time'); render(); }
    catch (e) { toast(String(e)); }
  });
  // Anything with data-href opens in the real browser, not in the app window.
  on('.ext-link', 'click', (e) => {
    e.stopPropagation();
    const href = (e.currentTarget as HTMLElement).dataset.href || '';
    if (href) (window as any).runtime?.BrowserOpenURL?.(href);
  });
  on('#open-history', 'click', () => {
    const rt = (window as any).runtime;
    rt?.BrowserOpenURL?.('https://portal.share2.us/activity');
  });
  // Toggle, not open. Hiding the duplicate <summary> removed the only other way
  // to collapse this, so a strip link that could only ever open it left the user
  // stuck with Settings expanded.
  on('#open-settings', 'click', () => {
    state.settingsOpen = !state.settingsOpen;
    render();
    if (!state.settingsOpen) return;
    root.querySelector<HTMLDetailsElement>('details.settings')?.scrollIntoView({ block: 'nearest' });
    // Fetch the device list the first time Settings is opened, not at startup:
    // it is a network call, and most sessions never look at it. The block
    // reserves its height, so filling it in does not move anything.
    if (state.status?.loggedIn && !state.cloudDevices.length && !state.cloudDevicesLoading) void loadCloudDevices();
  });
  // Clicking the <summary> toggles natively; mirror that into state so the next
  // render agrees with what the user sees.
  root.querySelector<HTMLDetailsElement>('details.settings')?.addEventListener('toggle', (e) => {
    state.settingsOpen = (e.currentTarget as HTMLDetailsElement).open;
  });
  busyClick('#devices-refresh', (e) => { e.stopPropagation(); return loadCloudDevices(); });
  // Agents (Share flow, "An agent" destination): load lazily when that destination
  // is open; select one; keep the typed prompt in state without re-rendering (so
  // the input never loses focus), restored from state on the next render.
  if (state.view === 'share' && state.dest === 'agent' && state.status?.loggedIn && !state.agentsLoaded && !state.agentsLoading) void loadAgents();
  busyClick('#agents-refresh', (e) => { e.stopPropagation(); return loadAgents(); });
  on('.agent-pick-sel', 'click', (e) => { const key = (e.currentTarget as HTMLElement).dataset.agent || ''; if (key) { state.pickedAgent = key; render(); } });
  on('.agent-prompt', 'input', (e) => { const el = e.currentTarget as HTMLInputElement; agentSendUI(el.dataset.agent || '').prompt = el.value; });
  // Per-agent local prefs: pin to the top, hide from the list, or rename (your
  // own label). Each change writes the shared config and reloads so the row,
  // ordering and the Hidden section all reflect it at once.
  root.querySelectorAll<HTMLElement>('.agent-pin').forEach((el) =>
    el.addEventListener('click', () => void busyWhile(el, togglePinAgent(el.dataset.agent || '', el.dataset.on === '1'))),
  );
  root.querySelectorAll<HTMLElement>('.agent-hide').forEach((el) =>
    el.addEventListener('click', () => void busyWhile(el, toggleHideAgent(el.dataset.agent || '', el.dataset.on === '1'))),
  );
  root.querySelectorAll<HTMLElement>('.agent-rename').forEach((el) =>
    el.addEventListener('click', () => {
      const agentId = el.dataset.agent || '';
      if (!agentId) return;
      state.renameAgent = { agentId, name: el.dataset.name || '', serverName: el.dataset.server || '' };
      render();
      root.querySelector<HTMLInputElement>('#agent-rename-input')?.focus();
    }),
  );
  on('#agent-rename-cancel', 'click', () => { state.renameAgent = null; render(); });
  busyClick('#agent-rename-save', saveAgentName);
  root.querySelector('#agent-rename-input')?.addEventListener('keydown', (e) => {
    if ((e as KeyboardEvent).key === 'Enter') saveAgentName();
  });
  root.querySelector<HTMLDetailsElement>('#hidden-agents')?.addEventListener('toggle', (e) => {
    state.hiddenAgentsOpen = (e.currentTarget as HTMLDetailsElement).open;
  });
  // Recent is a dropdown: mirror the native toggle into state and remember it.
  root.querySelector<HTMLDetailsElement>('#recent-sec')?.addEventListener('toggle', (e) => {
    state.recentOpen = (e.currentTarget as HTMLDetailsElement).open;
    try { localStorage.setItem('s2u-recent-open', state.recentOpen ? '1' : '0'); } catch { /* storage may be unavailable */ }
  });
  on('#shai-open', 'click', () => { state.shaiOpen = !state.shaiOpen; render(); });
  on('#shai-close', 'click', () => { state.shaiOpen = false; render(); });
  const disc = root.querySelector<HTMLInputElement>('#set-discoverable');
  disc?.addEventListener('change', async () => { try { await backend().SetDiscoverable(disc.checked); if (state.status) state.status.discoverable = disc.checked; if (!disc.checked) { state.discCode = ''; state.discAddr = ''; } render(); } catch { disc.checked = !disc.checked; } });
  const alerts = root.querySelector<HTMLInputElement>('#set-alerts');
  alerts?.addEventListener('change', async () => { primeAudio(); try { await backend().SetAlerts(alerts.checked); if (state.status) state.status.alerts = alerts.checked; render(); } catch { alerts.checked = !alerts.checked; } });
  const si = root.querySelector<HTMLSelectElement>('#scan-interval');
  si?.addEventListener('change', async () => { state.scanInterval = Number(si.value); try { await backend().SetScanInterval(state.scanInterval); } catch { /* */ } startScanTimer(); });
  wireToggle('set-shell', (o) => backend().SetShellIntegration(o));
  wireToggle('set-autostart', (o) => backend().SetAutostart(o));
  wireToggle('set-beta', async (o) => { await backend().SetUpdateChannel(o ? 'beta' : 'stable'); state.updateChannel = o ? 'beta' : 'stable'; state.update = null; render(); checkForUpdate(); });
  busyClick('.trusted-revoke', async (e) => { try { await backend().UntrustDevice((e.currentTarget as HTMLElement).dataset.fp || ''); } catch (err) { toast(String(err)); } await loadTrusted(); });
  on('.trusted-mode', 'change', async (e) => {
    const el = e.currentTarget as HTMLSelectElement; const fp = el.dataset.fp || '';
    if (el.value === 'auto') { const d = state.trusted.find((t) => t.fingerprint === fp); startTrust(fp, d?.name || '', 'auto'); loadTrusted(); return; } // widening: needs the code
    try { await backend().SetTrustMode(fp, 'ask'); } catch (err) { toast(String(err)); } loadTrusted();
  });
  root.querySelector('#trust-cancel')?.addEventListener('click', () => { state.trustPrompt = null; render(); });
  busyClick('#trust-verify', submitTrustCode);
  root.querySelector('#trust-code')?.addEventListener('keydown', (e) => { if ((e as KeyboardEvent).key === 'Enter') submitTrustCode(); });
  busyClick('#clear-activity', async () => { try { await backend().ClearActivity(); } catch { /* */ } state.activity = []; render(); });
}

function wireToggle(id: string, fn: (on: boolean) => Promise<void>) {
  const el = root.querySelector<HTMLInputElement>('#' + id);
  el?.addEventListener('change', async () => {
    try { await fn(el.checked); } catch { el.checked = !el.checked; }
    try { state.status = await backend().Status(); } catch { /* */ }
  });
}

async function respondRequest(accept: boolean) {
  const r = state.requests.shift();
  render();
  if (r) { try { await backend().RespondLanRequest(r.id, accept); } catch { /* */ } }
}

function withTimeout<T>(p: Promise<T>, ms: number, msg: string): Promise<T> {
  return Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error(msg)), ms))]);
}

// isAuthError recognizes the backend's 401 signatures: the API's
// "unauthorized: authentication is required" and core's "not logged in". The
// password-gate 401 ("download password is required") deliberately does not
// match — it is a per-download prompt, not a dead session.
function isAuthError(e: unknown): boolean {
  return /\bunauthorized\b|authentication is required|\bnot logged in\b/i.test(String(e));
}

// noteError flips the session-expired banner on when a caught error is an auth
// failure. Call it from the catch of any authenticated backend call; it is a
// no-op for every other error, so it is always safe to add.
function noteError(e: unknown): void {
  if (isAuthError(e) && !state.sessionExpired) {
    state.sessionExpired = true;
    renderSessionBanner();
  }
}

// The session-expired banner lives on document.body, not inside #app: it is
// position:fixed so it never reflows the view under it (design rule: no layout
// shift), and it survives each view's innerHTML replacement. render() calls this
// every paint so it appears/updates/clears in lockstep with state.sessionExpired.
function renderSessionBanner(): void {
  let el = document.getElementById('session-banner');
  if (!state.sessionExpired) {
    el?.remove();
    return;
  }
  if (!el) {
    el = document.createElement('div');
    el.id = 'session-banner';
    document.body.appendChild(el);
  }
  el.className = 'session-banner';
  el.innerHTML = `<span class="sb-msg">Your session has expired — please sign in again.</span>`
    + `<span class="sb-actions"><button class="btn-mini" id="sb-reauth">Sign in again</button>`
    + `<button class="sb-x" id="sb-dismiss" aria-label="Dismiss">×</button></span>`;
  el.querySelector('#sb-reauth')?.addEventListener('click', () => void reauth());
  el.querySelector('#sb-dismiss')?.addEventListener('click', () => { state.sessionExpired = false; renderSessionBanner(); });
}

// reauth clears the rejected credential, then starts a fresh sign-in. Clearing
// first means the new login replaces a known-bad credential rather than layering
// on top of it; signIn() repaints and, on success, drops the banner.
async function reauth(): Promise<void> {
  state.sessionExpired = false;
  renderSessionBanner();
  try { await backend().Logout(); } catch { /* best effort — we are about to replace it */ }
  await signIn();
}

async function signIn() {
  state.loginPhase = 'waiting'; state.loginError = ''; state.loginInfo = null; render();
  try {
    // Bound BeginLogin: if the sign-in server is unreachable this fails visibly
    // instead of hanging silently. (CompleteLogin is NOT bounded — it waits for
    // the user to approve in the browser, up to the backend's 10-minute window.)
    state.loginInfo = await withTimeout(backend().BeginLogin(), 20000, 'Could not reach the sign-in server. Check your connection and try again.');
    render();
    state.status = await backend().CompleteLogin();
    state.loginPhase = 'idle'; state.loginInfo = null; state.sessionExpired = false; render();
  } catch (e) { state.loginPhase = 'error'; state.loginError = String(e).replace(/^Error:\s*/, ''); state.loginInfo = null; render(); }
}
async function logout() {
  let err: unknown = null;
  try { await backend().Logout(); } catch (e) { err = e; }
  try { state.status = await backend().Status(); } catch { /* */ }
  state.sessionExpired = false;
  state.view = 'home'; render();
  if (err) toast('Logout failed: ' + String(err));
  else if (state.status?.loggedIn) toast('Could not clear the session — please try again');
  else toast('Signed out');
}

async function applyUpdate(e: Event) {
  const btn = e.currentTarget as HTMLButtonElement; btn.disabled = true; btn.textContent = 'Updating…';
  try { await backend().ApplyUpdate(); } catch { btn.disabled = false; btn.textContent = 'Install'; }
}
// Drives state rather than rewriting the button's own label, which fought with
// every render that came after it. The panel says what is happening.
async function manualUpdateCheck() {
  state.updateChecking = true;
  render();
  try {
    const info = await backend().CheckUpdate();
    state.update = info?.available ? info : null;
  } catch {
    /* offline is not an error worth a dialog; the panel just says up to date */
  }
  state.updateChecking = false;
  render();
}

// ---- Events + input --------------------------------------------------------

async function pickFiles() {
  try {
    const paths = await backend().PickFiles();
    if (paths && paths.length) { addPaths(paths); state.view = 'share'; render(); }
  } catch (e) { toast(String(e)); }
}

let listenersReady = false;
function setupListeners() {
  if (listenersReady) return; listenersReady = true;
  // Unlock audio on the first user gesture so the chime can play on later events.
  document.addEventListener('pointerdown', primeAudio, { once: true });
  document.addEventListener('keydown', primeAudio, { once: true });
  document.addEventListener('paste', onPaste);
  // Stop the WebView from navigating to (opening) a file dropped outside a Wails
  // drop target — that's what made drops "open like a web browser" and left the
  // app unreachable. Real file paths still arrive via 'files-dropped' below.
  ['dragenter', 'dragover', 'drop'].forEach((ev) =>
    window.addEventListener(ev, (e) => { e.preventDefault(); e.stopPropagation(); }, false));
  // Escape closes an open overlay, or backs a modal out to Home.
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (state.renamePeer) { state.renamePeer = null; render(); return; }
    if (state.renameAgent) { state.renameAgent = null; render(); return; }
    if (state.confirmDrop) { state.confirmDrop = null; render(); return; }
    if (state.shareResult) { state.shareResult = null; render(); return; }
    if (state.dl) { state.dl = null; render(); return; }
    // Escape must not be the gesture that spends quota: dismissing this is a
    // decision NOT to upload.
    if (state.cloudAsk) { respondCloudAsk(false); return; }
    if (state.requests.length) { respondRequest(false); return; }
    if (state.view !== 'home') { state.view = 'home'; render(); }
  });
  const rt = (window as any).runtime;
  // THIS CALL IS WHAT MAKES DROPPING WORK AT ALL. Wails registers its own
  // dragover/dragleave/drop listeners only inside the FRONTEND runtime's
  // OnFileDrop; the Go-side runtime.OnFileDrop (app.go) merely subscribes to the
  // "wails:file-drop" event that those listeners cause to be emitted. With no
  // frontend call, nothing was ever listening, no drop was ever resolved, and
  // the Go callback could never fire — which is exactly what "drag and drop does
  // nothing, but Choose files works" looked like.
  // Passing true keeps Wails' drop-target gating, which our CSS now satisfies
  // (see --wails-drop-target in style.css).
  rt?.OnFileDrop?.((_x: number, _y: number, paths: string[]) => {
    addPaths(paths || []); state.view = 'share'; render();
  }, true);
  // Kept: the Go side emits this for the same drop. addPaths dedupes, so the two
  // paths cannot double-add a file.
  rt?.EventsOn?.('play-chime', () => playChime());
  rt?.EventsOn?.('files-dropped', (paths: string[]) => { addPaths(paths || []); state.view = 'share'; render(); });
  rt?.EventsOn?.('lan-request', (r: any) => {
    if (!r?.id) return;
    state.requests.push({ id: String(r.id), from: String(r.from || ''), name: String(r.name || 'file'), size: Number(r.size) || 0, fingerprint: String(r.fingerprint || ''), senderName: String(r.senderName || ''), code: String(r.code || ''), action: String(r.action || 'send') });
    render();
  });
  rt?.EventsOn?.('cloud-fallback', (d: any) => {
    if (!d?.id) return;
    state.cloudAsk = {
      id: String(d.id),
      deviceNames: Array.isArray(d.deviceNames) ? d.deviceNames.map((n: any) => String(n)) : [],
      sizeBytes: Number(d.sizeBytes) || 0,
      directWasPossible: !!d.directWasPossible,
    };
    render();
  });
  // Live transfer progress, both directions. The backend throttles these to a
  // dozen a second per transfer; upsertTransfer coalesces the repaint.
  rt?.EventsOn?.('lan-send-progress', (d: any) => {
    const id = String(d?.id || 'send:' + String(d?.path ?? d?.name ?? ''));
    upsertTransfer(id, 'send', String(d?.name || basename(String(d?.path || ''))) || 'file', Number(d?.sent) || 0, Number(d?.total) || 0, 'send');
  });
  rt?.EventsOn?.('lan-send-ended', (d: any) => endTransfer(String(d?.id || ''), String(d?.status || ''), String(d?.error || '')));
  rt?.EventsOn?.('lan-recv-progress', (d: any) => {
    const id = String(d?.id || 'recv');
    upsertTransfer(id, 'recv', String(d?.name || '') || 'Incoming file', Number(d?.received) || 0, Number(d?.total) || 0, 'recv');
  });
  rt?.EventsOn?.('lan-recv-start', (d: any) => {
    const id = String(d?.id || '');
    if (id) upsertTransfer(id, 'recv', String(d?.name || 'Incoming file'), 0, 0, 'recv');
  });
  rt?.EventsOn?.('lan-dl-progress', (d: any) => {
    const name = String(d?.name || 'file');
    upsertTransfer('dl:' + name, 'download', name, Number(d?.received) || 0, Number(d?.total) || 0);
  });
  rt?.EventsOn?.('lan-recv-done', () => { finishTransfers('recv'); refreshActivity().then(render); });
  rt?.EventsOn?.('incoming-changed', () => { refreshIncoming().then(render); });
  rt?.EventsOn?.('incoming-arrived', (d: any) => { queueSavePrompt(String(d?.id || '')); });
  rt?.EventsOn?.('lan-discoverable', (d: any) => { if (!d?.error) { state.discCode = String(d?.code || ''); state.discSafety = String(d?.safety || ''); state.discAddr = String(d?.address || ''); render(); } });
  rt?.EventsOn?.('lan-bc-conn', async () => { try { state.bc = await backend().BroadcastStats(); if (state.view === 'broadcast' || (state.view === 'home')) render(); } catch { /* */ } });
  window.addEventListener('focus', () => checkClipboard());
}

// Answer the cloud-cost prompt. The send is blocked in Go until this lands, so
// the state is cleared FIRST: a failed call must not leave a dialog on screen
// that can never be answered again.
async function respondCloudAsk(proceed: boolean) {
  const ask = state.cloudAsk;
  state.cloudAsk = null;
  render();
  if (!ask) return;
  try { await backend().RespondCloudFallback(ask.id, proceed); } catch { /* the send times out with the app */ }
}

function addPaths(paths: string[]) {
  let changed = false;
  for (const p of paths) if (p && !state.paths.includes(p)) { state.paths.push(p); changed = true; }
  if (changed) render();
}

async function onPaste(e: ClipboardEvent) {
  if (state.view !== 'home' && state.view !== 'share') return;
  if ((e.target as HTMLElement)?.closest?.('input, textarea')) return;
  const cd = e.clipboardData; if (!cd) return;
  for (const item of Array.from(cd.items)) {
    if (item.kind === 'file' && item.type.startsWith('image/')) {
      const blob = item.getAsFile();
      if (blob) { e.preventDefault(); try { addPaths([await backend().AddPasted(extFromMime(item.type), await blobToBase64(blob))]); state.view = 'share'; render(); } catch (err) { pasteFailed(err); } return; }
    }
  }
  const text = cd.getData('text');
  if (text && text.trim()) { e.preventDefault(); try { addPaths([await backend().AddPasted(looksLikeMarkdown(text) ? 'md' : 'txt', utf8ToBase64(text))]); state.view = 'share'; render(); } catch (err) { pasteFailed(err); } }
}

// A paste that fails must SAY so. It used to be swallowed, and the only symptom
// was the canvas still asking for a file after you had pasted one -- which reads
// as "paste is not supported here" rather than "that went wrong". It hid a real
// bug for as long as the bug existed: the pasted file was created and then
// refused, and nothing on screen ever said either half.
function pasteFailed(err: unknown) {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  toast(msg.trim() ? `Could not paste: ${msg}` : 'Could not paste that.');
}

// ---- Tiny helpers ----------------------------------------------------------

// --- Notification sound (bundled chime) -------------------------------------
// A short chime, embedded so it needs no network and works offline. Played in
// the webview on the Go-side 'play-chime' event; if the webview blocks audio we
// ask Go to Beep() instead. Primed on the first user gesture so the browser
// autoplay policy lets it play later.
const NOTIFY_CHIME = 'data:audio/wav;base64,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';
let chimeAudio: HTMLAudioElement | null = null;
let audioPrimed = false;
function primeAudio() {
  if (audioPrimed) return;
  audioPrimed = true;
  try { chimeAudio = new Audio(NOTIFY_CHIME); } catch { /* audio unavailable */ }
}
function playChime() {
  try {
    const a = chimeAudio || (chimeAudio = new Audio(NOTIFY_CHIME));
    a.currentTime = 0;
    const p = a.play();
    if (p && typeof p.catch === 'function') p.catch(() => { try { void backend().Beep?.(); } catch { /* */ } });
  } catch { try { void backend().Beep?.(); } catch { /* */ } }
}
// Pending agent-request ids already seen, so only a NEW one alerts (and the
// first load adopts the current set silently). null until the first refresh.
let pendingSeen: Set<string> | null = null;

function toast(msg: string) {
  const t = document.createElement('div');
  t.className = 'toast'; t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.classList.add('in'));
  setTimeout(() => { t.classList.remove('in'); setTimeout(() => t.remove(), 300); }, 2600);
}
function fmtBytes(n?: number): string {
  if (!n || n <= 0) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB']; let i = 0, v = n;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  return `${v.toFixed(v < 10 && i > 0 ? 1 : 0)} ${u[i]}`;
}
function ago(ts: number): string {
  if (!ts) return '';
  const s = Math.max(0, Math.floor(Date.now() / 1000 - ts));
  if (s < 60) return 'just now';
  if (s < 3600) return Math.floor(s / 60) + 'm ago';
  if (s < 86400) return Math.floor(s / 3600) + 'h ago';
  return Math.floor(s / 86400) + 'd ago';
}
// mm:ss, or h:mm:ss past an hour. Used for both elapsed and ETA.
function fmtDur(seconds: number): string {
  if (!isFinite(seconds) || seconds < 0) return '--:--';
  const t = Math.round(seconds);
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}
function fmtSpeed(bps: number): string {
  if (!isFinite(bps) || bps <= 0) return '0 B/s';
  return `${fmtBytes(bps)}/s`;
}

// upsertTransfer folds one progress event into state.transfers, keeping a smoothed
// speed so the figure does not jump with every burst. Renders are coalesced (not
// run per event) because events outrun the eye; those frequent events also keep
// elapsed/ETA advancing, so no always-on ticker is needed. A one-shot timer per
// transfer clears a finished row (after a brief linger) or a stalled one.
function upsertTransfer(id: string, dir: Transfer['dir'], name: string, done: number, total: number, controllable: Transfer['controllable'] = ''): void {
  const now = Date.now();
  let t = state.transfers[id];
  if (!t) {
    t = { id, dir, name, done: 0, total, startedAt: now, lastAt: now, lastDone: 0, speed: 0 };
    state.transfers[id] = t;
  }
  if (name) t.name = name;
  if (total > 0) t.total = total;
  if (controllable) t.controllable = controllable;
  t.state = 'active'; // bytes are moving
  const dt = (now - t.lastAt) / 1000;
  if (dt > 0 && done > t.lastDone) {
    const inst = (done - t.lastDone) / dt;
    t.speed = t.speed > 0 ? 0.3 * inst + 0.7 * t.speed : inst;
  }
  t.lastAt = now;
  t.lastDone = done;
  t.done = done;
  if (t.total > 0 && done >= t.total && !t.endedAt) t.endedAt = now;
  armTransferCleanup(id);
  scheduleTransferRender();
}

const transferTimers: Record<string, number> = {};
let transferRenderPending = false;
// Coalesce renders: progress events outrun the display, so repaint at most ~8/sec.
function scheduleTransferRender(): void {
  if (transferRenderPending) return;
  transferRenderPending = true;
  setTimeout(() => { transferRenderPending = false; if (state.view === 'home') render(); }, 120);
}
// (Re)arm the single timer that clears this transfer: a finished row lingers ~3s
// so the done state is seen; an unfinished one that stops updating (a failed or
// abandoned transfer) clears after 30s. Re-armed on every event, so an active
// transfer never clears itself; one-shot, so nothing keeps ticking in the
// background once transfers are idle.
function armTransferCleanup(id: string): void {
  if (transferTimers[id]) clearTimeout(transferTimers[id]);
  const t = state.transfers[id];
  if (!t) return;
  // A paused/interrupted transfer is deliberately kept until the user resumes or
  // cancels it, so it gets no auto-cleanup timer.
  if (t.state === 'paused' || t.state === 'interrupted') return;
  const delay = t.endedAt ? 3000 : 30000;
  transferTimers[id] = window.setTimeout(() => {
    delete transferTimers[id];
    delete state.transfers[id];
    if (state.view === 'home') render();
  }, delay);
}
// endTransfer applies a terminal "lan-send-ended" status to a send row: done ->
// linger then clear; paused/interrupted -> keep with a resume control; cancelled
// -> remove; failed -> remove and surface the error.
function endTransfer(id: string, status: string, error: string): void {
  const t = state.transfers[id];
  if (!t) return;
  switch (status) {
    case 'done':
      t.done = t.total || t.done;
      t.endedAt = Date.now();
      t.state = 'active';
      armTransferCleanup(id);
      break;
    case 'paused':
      t.state = 'paused';
      armTransferCleanup(id);
      break;
    case 'interrupted':
      t.state = 'interrupted';
      armTransferCleanup(id);
      break;
    case 'cancelled':
      delete state.transfers[id];
      break;
    default: // 'failed' or unknown
      delete state.transfers[id];
      if (error) toast(error);
      break;
  }
  scheduleTransferRender();
}

// Mark a transfer finished immediately (e.g. on a done event), so it does not wait
// for a byte frame that never comes, then arm its short cleanup.
function finishTransfers(dir: Transfer['dir']): void {
  const now = Date.now();
  for (const id of Object.keys(state.transfers)) {
    const t = state.transfers[id];
    if (t.dir === dir && !t.endedAt) { t.done = t.total || t.done; t.endedAt = now; armTransferCleanup(id); }
  }
  scheduleTransferRender();
}
function copy(text: string) { const rt = (window as any).runtime; if (rt?.ClipboardSetText) rt.ClipboardSetText(text); else navigator.clipboard?.writeText(text).catch(() => {}); }
function basename(p: string): string { const parts = p.split(/[\\/]/); return parts[parts.length - 1] || p; }
// Coerces rather than trusting the type. Everything rendered here arrives from
// the Go side, and a field that is missing or renamed there is `undefined` at
// runtime whatever the TypeScript says. Calling .replace on it throws, the throw
// escapes render(), and because render() paints the whole view, the app freezes
// on whatever was last drawn — one wrong field name took the entire window down.
// A blank cell is a bad row; a blank cell is not a hung application.
function escapeHtml(s: string): string { return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string)); }
function blobToBase64(blob: Blob): Promise<string> { return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => { const s = String(r.result); res(s.slice(s.indexOf(',') + 1)); }; r.onerror = () => rej(new Error('read failed')); r.readAsDataURL(blob); }); }
function utf8ToBase64(s: string): string { return btoa(unescape(encodeURIComponent(s))); }
function extFromMime(mime: string): string { return ({ 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/bmp': 'bmp' } as Record<string, string>)[mime] || 'png'; }
function looksLikeMarkdown(t: string): boolean { return /(^|\n)\s{0,3}(#{1,6}\s|[-*+]\s|\d+\.\s|>\s|```)/.test(t) || /\[[^\]]+\]\([^)]+\)/.test(t); }

boot();
