// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Hassan Khurram

package core

import (
	"context"
	"errors"
	"fmt"
	"os"

	clicore "github.com/share2us/cli-core"
)

// Visibility selects a public or recipient-restricted link share.
type Visibility string

const (
	// Public is anyone-with-the-link.
	Public Visibility = "public"
	// Private restricts the share to the listed recipient emails.
	Private Visibility = "private"
	// OnlyMe uploads without sharing: the share is recipient-restricted with NO
	// recipients, which the gateway resolves to "only an active user of the
	// owning account" (ADR-022). The link is real and works on the owner's other
	// signed-in devices; it opens for nobody else.
	OnlyMe Visibility = "only-me"
)

// LinkRequest describes a public/private LINK share of a single file.
type LinkRequest struct {
	Path         string
	Visibility   Visibility
	Recipients   []string // Private only: emails allowed to open the share
	Password     string
	OneTime      bool
	Expires      string // "" = server default, e.g. "7d"; ignored when Keep
	Keep         bool   // keep indefinitely (no expiry)
	MaxViews     uint64
	AllowReshare *bool  // Private only: opt into reshare (ADR-024)
	Note         string // short message shown to viewers on the share page
	// ZipFolder shares a folder as its .zip, a normal file (quick share, §ZX). Without
	// it a folder is refused: the server only takes folder shares for device/contact sends.
	ZipFolder bool
}

// Result is the outcome of a share.
type Result struct {
	PublicID  string
	Link      string
	ExpiresAt string
}

// ShareLink creates a public or private link share. Folders are rejected here
// (the server only accepts folders for device/contact sends) — matching the CLI.
func (c *Client) ShareLink(ctx context.Context, req LinkRequest) (Result, error) {
	p, err := prepareContent(req.Path)
	if err != nil {
		return Result{}, err
	}
	defer p.cleanup()
	if p.isFolder {
		if !req.ZipFolder {
			return Result{}, errors.New("folders can only be shared to a device or contact, not as a link")
		}
		p.contentClass = clicore.ContentClassForNameAndType(p.name, p.contentType) // "zip"
	}
	apiExpiry, noExpiry, err := resolveExpiry(req.Expires, req.Keep)
	if err != nil {
		return Result{}, err
	}
	sum, err := fileSHA256(p.path)
	if err != nil {
		return Result{}, err
	}
	recipients := req.Recipients
	allowReshare := req.AllowReshare
	if req.Visibility == Public {
		recipients = nil
		allowReshare = nil
	}
	// "Only me" is a private share with nobody on the list. Resharing is
	// meaningless with no recipients, so it is never sent.
	if req.Visibility == OnlyMe {
		recipients = nil
		allowReshare = nil
	}
	return c.runUpload(ctx, p.path, p.size, clicore.UploadCreateRequest{
		FileName:     p.name,
		SizeBytes:    uint64(p.size),
		ContentType:  p.contentType,
		ContentClass: p.contentClass,
		ExpiresIn:    apiExpiry,
		NoExpiry:     noExpiry,
		SHA256:       sum,
		New:          true,
		Visibility:   apiVisibility(req.Visibility),
		Password:     req.Password,
		OneTime:      req.OneTime,
		Recipients:   recipients,
		MaxViews:     req.MaxViews,
		AllowReshare: allowReshare,
		Note:         req.Note,
	})
}

// apiVisibility maps the UI's choice to the API's visibility field. Both Private
// and OnlyMe are recipient-restricted server-side; they differ only in whether
// any recipients are sent. Public leaves the field empty (the server default).
func apiVisibility(v Visibility) string {
	if v == Private || v == OnlyMe {
		return "private"
	}
	return ""
}

// SendToDevice sends path to one of the account's OWN devices, sealed to that
// device's public key (no trust step: same account). devicePublicKey must be
// non-empty (the device has completed key registration).
func (c *Client) SendToDevice(ctx context.Context, path, deviceSessionID, devicePublicKey string) (Result, error) {
	return c.SendToDevices(ctx, path, []DeviceTarget{{SessionID: deviceSessionID, PublicKey: devicePublicKey}})
}

// SendToDevices sends path to SEVERAL of the account's own devices at once.
//
// The bytes are uploaded ONCE and the content key is sealed separately for each
// device, which is what the upload API has always accepted (Targets) and what the
// contact path already did. Sending to three machines therefore costs one
// upload, not three -- the sealed keys are a few hundred bytes each.
func (c *Client) SendToDevices(ctx context.Context, path string, targets []DeviceTarget) (Result, error) {
	if c.IsAPIToken() {
		return Result{}, errors.New("device sends need an interactive login, not a personal API token")
	}
	if len(targets) == 0 {
		return Result{}, errors.New("no device selected")
	}
	for _, t := range targets {
		if t.PublicKey == "" {
			return Result{}, errors.New("that device has no encryption key yet; sign in with the app on it first")
		}
	}

	// LOCAL-FIRST (ADR-040). Anything answering on this network gets the file
	// handed straight across: no upload session, no stored object, no quota. Only
	// what is left goes to the cloud, and it goes as ONE upload with a sealed key
	// per device exactly as before.
	local, cloud := routeLocally(ctx, targets)
	for _, lt := range local {
		if err := sendDirect(ctx, path, lt, nil); err != nil {
			// It answered a probe and then would not take the file — it stopped
			// listening, or is waiting on an approval nobody is there to give. Put
			// it back in the cloud list rather than losing the send.
			cloud = append(cloud, lt.Target)
		}
	}
	if len(cloud) == 0 {
		// Everything went directly. There is no share to report because none was
		// created, which is the point: nothing was uploaded and nothing is stored.
		// Nothing to confirm either — asking about a cost nobody is about to incur
		// would be the nag that teaches users to dismiss the dialog unread.
		return Result{}, nil
	}
	if c.ConfirmCloud != nil && !c.ConfirmCloud(cloudFallbackFor(path, cloud, targets)) {
		return Result{}, ErrCancelled
	}
	return c.sealedSend(ctx, path, sealedSendOpts{ownDevices: cloud})
}

// ErrCancelled reports a send the user declined at the cloud-cost prompt. It is
// a decision, not a failure, and callers should not render it as an error.
var ErrCancelled = errors.New("cancelled: nothing was uploaded and no quota was used")

// cloudFallbackFor describes what is about to be uploaded and for whom.
func cloudFallbackFor(path string, cloud, all []DeviceTarget) CloudFallback {
	out := CloudFallback{}
	for _, t := range cloud {
		name := t.Name
		if name == "" {
			name = t.SessionID
		}
		out.DeviceNames = append(out.DeviceNames, name)
		// "Direct was possible" is about the devices actually being uploaded for:
		// one of THEM could have taken the file and did not. Whether some other
		// device in the selection went directly is a different fact and would make
		// the advice misleading.
		if t.LanFingerprint != "" {
			out.DirectWasPossible = true
		}
	}
	if fi, err := os.Stat(path); err == nil {
		// ONE upload covers every device in the list, so this is the file's size
		// and not the size times the number of recipients.
		out.SizeBytes = fi.Size()
	}
	return out
}

// SendToContact sends path to another account addressed by email. It only
// succeeds if the recipient has trusted the sender AND exposed a device to them
// (the server returns just the exposed, key-bearing devices).
func (c *Client) SendToContact(ctx context.Context, path, email string) (Result, error) {
	if c.IsAPIToken() {
		return Result{}, errors.New("contact sends need an interactive login, not a personal API token")
	}
	list, err := c.api.TeammateDevices(ctx, email)
	if err != nil {
		return Result{}, err
	}
	switch list.Code {
	case "recipient_not_registered":
		return Result{}, fmt.Errorf("%s isn't on Share2Us yet", email)
	case "recipient_not_accepting":
		return Result{}, fmt.Errorf("%s isn't accepting files from you", email)
	}
	if len(list.Devices) == 0 {
		return Result{}, fmt.Errorf("%s hasn't shared a device with you yet; ask them to trust you and allow a device", email)
	}
	return c.sealedSend(ctx, path, sealedSendOpts{
		recipientEmail: email,
		contactDevices: list.Devices,
	})
}

// sealedSendOpts selects the sealed-box target: either a single own-device, or a
// contact's fanned-out device list.
// DeviceTarget is one of the account's own devices to seal a send to.
type DeviceTarget struct {
	SessionID string `json:"sessionId"`
	PublicKey string `json:"publicKey"`
	// LanFingerprint lets the send try the local network first (ADR-040). Empty
	// simply means this target cannot be matched locally.
	LanFingerprint string `json:"lanFingerprint"`
	// Name is what the user picked this device by, carried so the cloud-cost
	// prompt can name the machines it is about to upload for. A dialog listing
	// session ids would be unreadable.
	Name string `json:"name"`
}

type sealedSendOpts struct {
	ownDevices     []DeviceTarget
	recipientEmail string
	contactDevices []clicore.TeammateDevice
}

// sealedSend performs the shared encrypt-then-seal upload for device/contact
// sends: fresh data key, stream-encrypt, seal the key per target, upload, and
// retain the key for in-flight re-seal (best effort). Mirrors the CLI's upload().
func (c *Client) sealedSend(ctx context.Context, path string, opts sealedSendOpts) (Result, error) {
	p, err := prepareContent(path)
	if err != nil {
		return Result{}, err
	}
	defer p.cleanup()

	dataKey, err := clicore.NewDataKey()
	if err != nil {
		return Result{}, err
	}
	encPath, encSize, err := encryptToTemp(p.path, dataKey)
	if err != nil {
		return Result{}, err
	}
	defer os.Remove(encPath)

	sum, err := fileSHA256(encPath)
	if err != nil {
		return Result{}, err
	}

	// A sealed non-folder becomes opaque bytes; a folder keeps application/zip so
	// the recipient's client unzips it (matches the CLI).
	contentType := "application/octet-stream"
	if p.isFolder {
		contentType = p.contentType
	}

	req := clicore.UploadCreateRequest{
		FileName:       p.name,
		SizeBytes:      uint64(encSize),
		ContentType:    contentType,
		ContentClass:   p.contentClass,
		SHA256:         sum,
		New:            true,
		Encrypted:      true,
		EncryptionAlgo: clicore.EncryptionAlgoAES256GCM + "+sealedbox",
	}
	switch {
	case len(opts.ownDevices) == 1:
		// One target keeps the singular fields, which is the shape every server
		// and client on the current release already speaks.
		sealed, err := clicore.SealContentKeyForDevice(dataKey, opts.ownDevices[0].PublicKey)
		if err != nil {
			return Result{}, err
		}
		req.TargetDevice = opts.ownDevices[0].SessionID
		req.SealedKey = sealed
	case len(opts.ownDevices) > 1:
		// Several: one upload, one sealed key each. Identical in shape to the
		// contact fan-out below, and the server already waits for EVERY target to
		// acknowledge before it deletes the object (delete-once-received).
		for _, t := range opts.ownDevices {
			sealed, err := clicore.SealContentKeyForDevice(dataKey, t.PublicKey)
			if err != nil {
				return Result{}, err
			}
			req.Targets = append(req.Targets, clicore.UploadTarget{
				TargetDeviceSessionID: t.SessionID,
				SealedKey:             sealed,
			})
		}
	default:
		req.RecipientEmail = opts.recipientEmail
		for _, d := range opts.contactDevices {
			sealed, err := clicore.SealContentKeyForDevice(dataKey, d.PublicKey)
			if err != nil {
				return Result{}, err
			}
			req.Targets = append(req.Targets, clicore.UploadTarget{
				TargetDeviceSessionID: d.DeviceID,
				SealedKey:             sealed,
			})
		}
	}

	res, err := c.runUpload(ctx, encPath, encSize, req)
	if err != nil {
		return res, err
	}
	// Best-effort re-seal retention (Option B): keep the content key so we can
	// re-seal it if the recipient re-keys before receiving. Never fatal.
	if len(dataKey) == 32 && res.PublicID != "" {
		_ = clicore.RetainContentKey(res.PublicID, clicore.EncodeKey(dataKey), opts.recipientEmail)
	}
	return res, nil
}

// runUpload is the create -> PUT -> complete pipeline shared by every send.
func (c *Client) runUpload(ctx context.Context, uploadPath string, size int64, req clicore.UploadCreateRequest) (Result, error) {
	created, err := c.api.CreateUpload(ctx, req)
	if err != nil {
		return Result{}, err
	}
	res := Result{
		PublicID:  created.Share.PublicID,
		Link:      firstNonEmpty(created.Link, created.Share.Link),
		ExpiresAt: created.ExpiresAt,
	}
	// STOP BEFORE UPLOADING BYTES if a private share did not come back private.
	// An older server ignores the visibility field and returns a PUBLIC link with
	// a 201, and we would then upload the file and show the user a link anyone
	// could open. Failing here leaves a share row with no content, so nothing is
	// reachable. `known` is the distinction that matters: silence is not a "no".
	if req.Visibility == "private" {
		private, known := created.Share.IsPrivate()
		if !known {
			return Result{}, errors.New("this server can't create private shares yet (it would have made a public link). Nothing was uploaded.")
		}
		if !private {
			return Result{}, errors.New("the server did not make this share private. Nothing was uploaded.")
		}
	}
	if !created.SkippedUpload && created.Upload.URL != "" && created.UploadSessionID != "" {
		f, err := os.Open(uploadPath)
		if err != nil {
			return res, err
		}
		defer f.Close()
		if err := c.api.PutUpload(ctx, created.Upload, f, size); err != nil {
			return res, err
		}
		done, err := c.api.CompleteUpload(ctx, created.UploadSessionID)
		if err != nil {
			return res, err
		}
		if done.PublicID != "" {
			res.PublicID = done.PublicID
		}
		if done.ExpiresAt != "" {
			res.ExpiresAt = done.ExpiresAt
		}
	}
	return res, nil
}

// resolveExpiry maps the UI's expiry choice to the API fields. Keep wins and
// sets no-expiry; an empty string leaves the server default.
func resolveExpiry(input string, keep bool) (string, bool, error) {
	if keep {
		return clicore.ExpiryForAPI("none")
	}
	if input == "" {
		return "", false, nil
	}
	return clicore.ExpiryForAPI(input)
}

func firstNonEmpty(vals ...string) string {
	for _, v := range vals {
		if v != "" {
			return v
		}
	}
	return ""
}
