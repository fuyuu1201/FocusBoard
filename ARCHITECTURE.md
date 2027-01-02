# FocusBoard Architecture

FocusBoard is a zero-build static web app organized as small IIFE modules attached to a single `window.WorkApp` namespace. All web runtime files live inside `app/` (published directly to GitHub Pages via `.github/workflows/deploy-pages.yml` and served locally over HTTP by the cross-platform root launchers).

## File Layout

| Path | Responsibility |
|---|---|
| `WINDOWS_Start_FocusBoard.bat` | Windows launcher (port `8080+` on `127.0.0.1`; Python 3 or zero-dependency PowerShell `HttpListener` fallback) |
| `MAC_Start_FocusBoard.command` | macOS launcher (port `8080+` on `127.0.0.1`; Python 3 with explicit MIME types) |
| `LINUX_Start_FocusBoard.sh` | Linux launcher (port `8080+` on `127.0.0.1`; Python 3 + `xdg-open`) |
| `.github/workflows/deploy-pages.yml` | Least-privilege GitHub Pages deployment publishing `./app` |
| `.github/workflows/test.yml` | CI Playwright suite with explicit `permissions: { contents: read }` |
| `app/index.html` | Document shell, strict CSP `<meta>`, self-hosted font stylesheet, native `<dialog>` modals |
| `app/css/fonts.css` | Self-hosted `@font-face` declarations for all 7 SIL OFL 1.1 families (`app/fonts/*.woff2`) |
| `app/fonts/` | Vendored `latin` + `latin-ext` `.woff2` subsets (512.9 KB) + `THIRD_PARTY_LICENSES.txt` |
| `app/css/style.css`, `app/css/polish.css` | Dual-theme (`cork` / `architect`) × dual-mode (`light` / `dark`) tokens, flip-clock 3D animations, Polaroid & 35mm film styling, `CAM 01` CRT monitor, `WM-04` cassette deck, responsive mobile shell (`≤ 820px`) |
| `app/assets/` | Runtime vector icon (`logo.svg`) and `CAM 01` chassis textures (`cctv-metal-light.jpg`, `cctv-metal-dark.jpg`) |
| `app/audio/playlist.js` | Optional static audio track manifest (`window.AUDIO_PLAYLIST`) |
| `app/lib/firebase/` | Self-hosted pinned Firebase JS SDK `13.5.1` (`firebase-app.js`, `firebase-auth.js`, `firebase-firestore.js`) |
| `app/js/theme-init.js` | Pre-paint `data-theme`, `data-mode`, and `lang` bootstrap (prevents FOUC with `script-src 'self'`) |
| `app/js/i18n.js` | `FR` / `EN` dictionary (`t()` with `Object.hasOwn` + single-pass function-replacer regex) and live DOM translation hook (`applyAll()`) |
| `app/js/media-store.js` | IndexedDB (`focusboard_media_v1`) blob storage with `ALLOWED_MIME` guard, 12-byte magic-header verification, static photo downscaling (max 1200px), raw GIF preservation |
| `app/js/store.js` | `localStorage` persistence (`focusboard_*_v1`), input sanitization, subject/history caps & clamping, theme/mode/language/goal state, full async JSON backup/restore (re-validating restored images through `processImageFile`) |
| `app/js/timer.js` | Drift-resistant countdown & stopwatch, 3D split-flap controller, Web Audio chime, inline reset confirmation |
| `app/js/focus-guard.js` | Anti-distraction focus modes (`Off` / `Soft` / `Hard` / `Super Hard`): 5–10 min check-in slider & notifications, dual-screen safe `visibilitychange` alarm & local-voice-prioritized TTS, `selectAudioOutput`/`setSinkId` speaker routing, anti-impulsive unlock gate (no `data-expected` leak), and webcam lifecycle management (`camStartPromise`, `camGen`, track `ended` listeners, `pagehide`/`beforeunload` cleanup) |
| `app/js/focus-guard-worker.js` | Dedicated Web Worker isolating ONNX Runtime Web + MediaPipe Vision inference off the main window; pins Hugging Face models (`rfdetr_nano-ONNX`, `yolo26n-ONNX`) to immutable 40-char commit SHAs and verifies SHA-256 digests (`crypto.subtle.digest`) on all 13 remote JS/WASM/model binaries before loading |
| `app/js/whiteboard.js` | Incremental DOM reconciliation (`Map`), Pointer Events drag/resize, clipboard paste & file drop, GIF `<canvas>` freeze, trash & restore, undo toast |
| `app/js/player.js` | Local audio deck (`WM-04`), magic-byte audio sniffing + `ALLOWED_AUDIO_MIME` re-wrapping, same-origin `isSafeAudioSrc()`, `beforeunload` Object URL revocation |
| `app/js/xlsx-export.js` | Zero-dependency pure-JS OOXML `.xlsx` builder (STORE ZIP + CRC-32, subject color styles, `Object.hasOwn` style lookup, live formulas, strips `ILLEGAL_XML_RE` before formula-prefix sanitization) |
| `app/js/history.js` | Native `<dialog>` study log, unboxed summary strip, scrollable timeline with interval selector (`7d`/`14d`/`30d`/`90d`/`All`/custom), styled `.xlsx` export, collapsible manual adjustment |
| `app/js/cloud-crypto.js` | Zero-knowledge client-side E2EE `v3` (`PBKDF2-SHA256`, `AES-256-GCM`, metadata-bound payload AAD, purpose/KDF-separated DEK AAD, gzip, non-extractable `CryptoKey` in IndexedDB, Recovery Key rotation) |
| `app/js/cloud-sync.js` | Optional lazy-loaded self-hosted Firebase Cloud Sync (Google/GitHub popup auth, E2EE `schemaVersion: 3` with `v2 -> v3` auto-upgrade, external sign-out vault purge, safe merge, re-auth GDPR delete) |
| `app/js/settings.js` | Native `<dialog>` settings panel (`FR`/`EN`, daily goal, full `.json` export/import, Cloud Sync pre-warm trigger, clears recovery key display on close) |
| `tests/*.spec.js` | Playwright E2E, Focus Guard worker/webcam, mobile responsive, backup round-trip, and security regression suite (serves `./app` on `127.0.0.1:4189`) |

## Mobile Layout (`≤ 820px`)

- **Bottom Tab Navigation:** `#mobile-nav-bar` switches between **Timer** (flip clock, subjects, ambient audio) and **Board** (toolbar, notes, Polaroids, 35mm GIFs) via `body[data-mobile-tab]` with safe-area insets and live countdown / open-note badges.
- **Non-Destructive Responsive Pinboard:** On mobile, `.whiteboard-canvas` switches to a scrollable CSS grid (`touch-action: pan-y`), pointer drag/resize handlers are disabled, and priority sorting reorders DOM elements without overwriting desktop `(x, y)` coordinates.
- **Touch Ergonomics & Modals:** Narrow topbar hides the style switch (moved to Settings via `[data-settings-theme-choice]`) and date/greeting copy; key inputs enforce `16px` font-size to prevent iOS Safari auto-zoom; History chart bars support tap, hover, and keyboard inspection.

## Storage

- **`localStorage` (`focusboard_*_v1`):** Notes metadata (with `createdAt`/`updatedAt`), deletion tombstones (`focusboard_note_tombstones_v1`), media metadata, daily work history (`YYYY-MM-DD -> seconds`), custom subjects (`focusboard_subjects_v1`, control-char stripped, capped at 32 subjects/day), per-subject daily breakdown (`focusboard_history_subjects_v1`), active subject, visual theme, light/dark mode override, language, daily goal hours, timer preferences (`focusboard_timer_prefs_v1`), preferences timestamp (`focusboard_prefs_updated_v1`), and the optional sync flag (`focusboard_cloud_sync_enabled_v1`).
- **`IndexedDB` (`focusboard_media_v1` / `blobs`):** Binary image/GIF records stored as raw `Uint8Array` bytes + validated `mime` (Safari/WebKit-safe, backward-compatible with legacy `Blob` records) keyed by `mediaId`, automatically pruned of orphans on startup and after delete undo windows expire (always local-only).

## Cloud Sync

FocusBoard is a zero-build static web app served over HTTP(S) (`file://` is no longer supported due to modern ES modules, Web Workers, and WASM). Optional Cloud Sync in `app/js/cloud-sync.js` integrates with the shared `fuyuu-study-sync` Firebase project (Spark free plan, Analytics disabled, Europe Firestore).

- **Self-hosted ES SDK (`13.5.1`) & lazy loading:** `app/lib/firebase/firebase-{app,auth,firestore}.js` are dynamically `import()`ed locally only when `focusboard_cloud_sync_enabled_v1 === '1'` or when the Settings modal opens — zero `gstatic.com` dependency and zero Firebase/Google requests on anonymous or offline boots.
- **Safari gesture safety, Auth & frame guards:** Pre-warming on Settings open disables sign-in buttons while loading so clicking **Google** or **GitHub** invokes `signInWithPopup` synchronously within Safari's user gesture. Sensitive actions (auth, vault operations, account deletion, webcam activation) enforce `window.self === window.top`. `auth/account-exists-with-different-credential` infers the alternate provider directly without calling `fetchSignInMethodsForEmail()`.
- **Same-origin per-app opt-in & external sign-out purge:** Because FocusBoard shares `fuyuu1201.github.io` and `firebaseLocalStorageDb` with AnkiCreator, `onAuthStateChanged(user)` never silently auto-enables sync when `focusboard_cloud_sync_enabled_v1` is unset. Cross-app or local `onAuthStateChanged(null)` (and cross-tab opt-out) cancels pending pushes, calls `clearAllLocalVaults()` to wipe cached E2EE keys from IndexedDB, clears `focusboard_cloud_sync_enabled_v1`, and never deletes local user notes or history.
- **Zero-Knowledge E2EE (`schemaVersion: 3`, `app/js/cloud-crypto.js`):** Every uploaded Firestore document is encrypted client-side before `setDoc` using a random 256-bit DEK wrapped separately by a FocusBoard-specific passphrase (`PBKDF2-SHA256`, 600k iterations, `FocusBoard — <email>` autofill username) and a one-time Recovery Key (`200k` iterations). `buildDekAadV3` separates wrapping purpose (`pass` vs `recovery`) and binds KDF parameters; `buildPayloadAadV3` binds all critical envelope metadata (`kdf`, `recoveryKdf`, `wrappedDekPass`, `wrappedDekRecovery`, `alg`, `encoding`, `keyId`, `app`, `uid`, `v`) into the AES-256-GCM payload AAD while preserving the exact 10 top-level Firestore keys. Envelope parameters are validated fail-closed (12-byte IV, 16-byte salt, 48-byte wrapped DEK, integer iterations in `[100k, 2M]`, non-blank passphrase), decrypted payloads enforce a 4 MB decompression cap, and only validated metadata is projected into `IndexedDB` (`focusboard_e2ee_v1`, non-extractable `CryptoKey`). Existing `v2` docs auto-upgrade to `v3` on next sync; legacy `v1` plaintext migration is removed and malformed/unencrypted docs are hard-blocked. Vault recovery rotates DEK, `keyId`, and Recovery Key, and PBKDF2 flows guard against async sign-out races.
- **GDPR Delete Data & Account:** Settings provides two-step inline confirmation for **Delete FocusBoard cloud data** (`deleteDoc` on `focusboard`, clearing local IDB vault) and **Delete entire cloud account** (requiring `reauthenticateWithPopup` *before* deleting both `focusboard` and `ankicreator` docs, then `deleteUser`). Local browser data is never deleted.
- **Firestore document (`users/{uid}/apps/focusboard`):** Single encrypted envelope (`schemaVersion: 3`, `encrypted: true`, `app`, `keyId`, `updatedAt`, `kdf`, `recoveryKdf`, `wrappedDekPass`, `wrappedDekRecovery`, `payload`). Decrypted JSON holds `notes`, `tombstones` (30-day TTL, max 1,000), `subjectTombstones`, `history` (max 1,500 days), `subjects`, `historyBySubject`, and `preferences`. Binary Polaroid/GIF/audio blobs stay local in `IndexedDB`.
- **Sync cadence, payload guard & safe conflict merge:** Pulls use `getDoc` (deduplicated via `pullInFlightPromise`) on sign-in, authenticated boot, throttled `visibilitychange` (30s), and manual "Sync now" — no persistent `onSnapshot` listener. Writes debounce 2.5s (timer ticks throttle to 2 min in the cloud), flush on `visibilitychange` (`hidden`), `pagehide`, and `beforeunload`, use key-sorted canonical serialization (`canonicalizeForDiff`), and stay under 800 KB UTF-8 (`MAX_CLOUD_PAYLOAD_BYTES`). `sanitizeCloudPayload()` and `mergeCloudState()` clamp future timestamps (`nowMs + 5 min`), cap post-merge maps, and reconcile notes in place without disrupting active typing or mounted media Blob URLs.

## Security Model

- **Strict CSP (`app/index.html`):** `default-src 'none'; script-src 'self' 'wasm-unsafe-eval' blob: https://apis.google.com; worker-src 'self' blob:; style-src 'self'; font-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; frame-src https://fuyuu-study-sync.firebaseapp.com https://apis.google.com; connect-src 'self' blob: https://firestore.googleapis.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://www.googleapis.com https://cdn.jsdelivr.net https://storage.googleapis.com https://huggingface.co https://*.hf.co; object-src 'none'; base-uri 'self'; form-action 'none';` (`gstatic.com` and `cdn.jsdelivr.net` removed from `script-src`).
- **Firestore security rules (`fuyuu-study-sync`):** Locked down so authenticated users can only `get`, `create`, `update`, and `delete` their own document at `users/{uid}/apps/focusboard` (and `ankicreator`), enforcing strict encrypted envelopes (`schemaVersion in [2, 3]` during transition, then `schemaVersion == 3`).
- **No unsafe DOM sinks:** Zero `innerHTML` / `eval` / inline event handlers; all dynamic strings write via `textContent` / `.value`.
- **Upload, audio & import hardening:** Magic-byte validation blocks spoofed images (`.svg` / `.html` / `fake.gif`, 30 MB max, 12 items max) and validates audio container headers with `ALLOWED_AUDIO_MIME` re-wrapping; JSON backups enforce a 200 MB cap, strip `__proto__`/`constructor`/`prototype`, re-validate restored images, and clamp all numeric/enum fields.
