# FocusBoard Architecture

FocusBoard is a zero-dependency static web app organized as small IIFE modules attached to a single `window.WorkApp` namespace.

## File Layout

| Path | Responsibility |
|---|---|
| `index.html` | Document shell, strict CSP `<meta>`, self-hosted font stylesheet, native `<dialog>` modals |
| `css/fonts.css` | Self-hosted `@font-face` declarations for all 7 SIL OFL 1.1 families (`fonts/*.woff2`) |
| `fonts/` | Vendored `latin` + `latin-ext` `.woff2` subsets (512.9 KB) + `THIRD_PARTY_LICENSES.txt` |
| `css/style.css` | Dual-theme (`cork` / `architect`) × dual-mode (`light` / `dark`) tokens, flip-clock 3D animations, Polaroid & 35mm film styling, responsive mobile shell (`≤ 820px`) |
| `assets/logo.svg` | Vector app icon & favicon |
| `audio/playlist.js` | Optional static audio track manifest (`window.AUDIO_PLAYLIST`) |
| `js/theme-init.js` | Pre-paint `data-theme`, `data-mode`, and `lang` bootstrap (prevents FOUC with `script-src 'self'`) |
| `js/i18n.js` | `FR` / `EN` dictionary (`t()`) and live DOM translation hook (`applyAll()`) |
| `js/media-store.js` | IndexedDB (`focusboard_media_v1`) blob storage, 12-byte magic-header verification, static photo downscaling (max 1200px), raw GIF preservation |
| `js/store.js` | `localStorage` persistence (`focusboard_*_v1`), input sanitization, theme/mode/language/goal state, full async JSON backup/restore |
| `js/timer.js` | Drift-resistant countdown & stopwatch, 3D split-flap controller, Web Audio chime, inline reset confirmation |
| `js/focus-guard.js` | Anti-distraction focus modes (`Off` / `Soft` / `Hard` / `Super Hard`): 5–10 min check-in slider & notifications, dual-screen safe `visibilitychange` alarm & notification barrage, `selectAudioOutput`/`setSinkId` speaker routing, and lazy-loaded 100% on-device MediaPipe Vision AI (`EfficientDet-Lite0` phone detection + `FaceLandmarker` 3D head pose/gaze/drowsiness) |
| `js/whiteboard.js` | Incremental DOM reconciliation (`Map`), Pointer Events drag/resize, clipboard paste & file drop, GIF `<canvas>` freeze, undo toast |
| `js/player.js` | Local audio deck, drag-and-drop, safe URL validation, `beforeunload` Object URL revocation |
| `js/xlsx-export.js` | Zero-dependency pure-JS OOXML `.xlsx` builder (STORE ZIP + CRC-32, subject color styles, live formulas, formula-injection guard) |
| `js/history.js` | Native `<dialog>` study log, unboxed summary strip, scrollable timeline with interval selector (`7d`/`14d`/`30d`/`90d`/`All`/custom), styled `.xlsx` export, collapsible manual adjustment |
| `js/cloud-crypto.js` | Zero-knowledge client-side E2EE (`PBKDF2-SHA256`, `AES-256-GCM`, gzip, non-extractable `CryptoKey` in IndexedDB, Recovery Key) |
| `js/cloud-sync.js` | Optional lazy-loaded Firebase Cloud Sync (Google/GitHub popup auth, always-on E2EE `schemaVersion: 2`, safe merge, GDPR delete) |
| `js/settings.js` | Native `<dialog>` settings panel (`FR`/`EN`, daily goal, full `.json` export/import, Cloud Sync pre-warm trigger) |
| `tests/*.spec.js` | Playwright E2E, mobile responsive, visual-state, backup round-trip, and security regression suite |

## Mobile Layout (`≤ 820px`)

- **Bottom Tab Navigation:** `#mobile-nav-bar` switches between **Timer** (flip clock, subjects, ambient audio) and **Board** (toolbar, notes, Polaroids, 35mm GIFs) via `body[data-mobile-tab]` with safe-area insets and live countdown / open-note badges.
- **Non-Destructive Responsive Pinboard:** On mobile, `.whiteboard-canvas` switches to a scrollable CSS grid (`touch-action: pan-y`), pointer drag/resize handlers are disabled, and priority sorting reorders DOM elements without overwriting desktop `(x, y)` coordinates.
- **Touch Ergonomics & Modals:** Narrow topbar hides the style switch (moved to Settings via `[data-settings-theme-choice]`) and date/greeting copy; key inputs enforce `16px` font-size to prevent iOS Safari auto-zoom; History chart bars support tap, hover, and keyboard inspection.

## Storage

- **`localStorage` (`focusboard_*_v1`):** Notes metadata (with `createdAt`/`updatedAt`), deletion tombstones (`focusboard_note_tombstones_v1`), media metadata, daily work history (`YYYY-MM-DD -> seconds`), custom subjects (`focusboard_subjects_v1`), per-subject daily breakdown (`focusboard_history_subjects_v1`), active subject, visual theme, light/dark mode override, language, daily goal hours, timer preferences (`focusboard_timer_prefs_v1`), preferences timestamp (`focusboard_prefs_updated_v1`), and the optional sync flag (`focusboard_cloud_sync_enabled_v1`).
- **`IndexedDB` (`focusboard_media_v1` / `blobs`):** Binary image/GIF records stored as raw `Uint8Array` bytes + `mime` (Safari/WebKit-safe, backward-compatible with legacy `Blob` records) keyed by `mediaId`, automatically pruned of orphans on startup and after delete undo windows expire (always local-only).

## Cloud Sync

FocusBoard remains a zero-build static site using classic `<script defer>` tags (preserving `file://` compatibility). Optional Cloud Sync in `js/cloud-sync.js` integrates with the shared `fuyuu-study-sync` Firebase project (Spark free plan, Analytics disabled, Europe Firestore).

- **Lazy-loaded ES SDK (pinned `13.5.1`):** `firebase-app.js`, `firebase-auth.js`, and `firebase-firestore.js` are dynamically `import()`ed only from `https://www.gstatic.com/firebasejs/13.5.1/` when `focusboard_cloud_sync_enabled_v1 === '1'` or when the Settings modal opens. Anonymous/offline boots incur zero Firebase/Google network requests.
- **`file://` guard:** When `location.protocol === 'file:'`, dynamic imports are skipped and the Settings UI displays a localized "Web version only / Version web uniquement" notice.
- **Safari gesture safety & Auth:** Pre-warming on Settings open disables the sign-in buttons while loading so clicking **Google** or **GitHub** invokes `signInWithPopup` (never `signInWithRedirect`) synchronously within Safari's user gesture. Uses `getApps().length ? getApp() : initializeApp(...)` to avoid duplicate-app errors on retry. `auth/account-exists-with-different-credential` infers the alternate provider directly without calling `fetchSignInMethodsForEmail()` (empty under Email Enumeration Protection).
- **Same-origin per-app opt-in & cross-app sign-out:** Because FocusBoard shares `fuyuu1201.github.io` and `firebaseLocalStorageDb` with sibling app AnkiCreator, `onAuthStateChanged(user)` never silently auto-enables sync or reads/writes Firestore when `focusboard_cloud_sync_enabled_v1` is unset. Only an explicit click on **Google** / **GitHub** sets `hasOptedIn` + `focusboard_cloud_sync_enabled_v1 = '1'` and runs the initial pull/merge (even when the shared Auth UID didn't change). Cross-app or local `onAuthStateChanged(null)` cancels pending pushes, resets `lastPullAt`, clears `focusboard_cloud_sync_enabled_v1` (unless inside an active `signIn()` popup flow), sets status to `idle`, and never deletes local data.
- **Zero-Knowledge E2EE (`schemaVersion: 2`, `js/cloud-crypto.js`):** Every uploaded Firestore document is encrypted client-side before `setDoc` using a random 256-bit DEK wrapped separately by a FocusBoard-specific passphrase (`PBKDF2-SHA256`, 600k iterations, `FocusBoard — <email>` autofill username for Chrome/Safari/Apple Passwords) and a one-time Recovery Key (`200k` iterations). Payloads are gzip-compressed (`CompressionStream`), AES-256-GCM encrypted with AAD bound to `${uid}:focusboard:payload:${keyId}:v2`, and decrypted with a 4 MB decompression cap. The unlocked DEK is cached locally in `IndexedDB` (`focusboard_e2ee_v1`) as a non-extractable `CryptoKey` and wiped on sign-out. Legacy plaintext `schemaVersion: 1` documents auto-migrate to encrypted `schemaVersion: 2` on passphrase setup.
- **GDPR Delete Data & Account:** Settings provides two-step inline confirmation for **Delete FocusBoard cloud data** (`deleteDoc` on `focusboard`, clearing local IDB key) and **Delete entire cloud account** (deleting both `focusboard` and `ankicreator` docs, then `deleteUser` with Safari-safe `reauthenticateWithPopup` retry on `auth/requires-recent-login`). Local user data is never deleted.
- **Firestore document (`users/{uid}/apps/focusboard`):** Single encrypted envelope containing `schemaVersion: 2`, `encrypted: true`, `app`, `keyId`, `kdf`, `recoveryKdf`, `wrappedDekPass`, `wrappedDekRecovery`, and AES-256-GCM `payload` (`{ alg, encoding, iv, ct }`). Decrypted JSON holds `notes`, `tombstones` (30-day TTL, max 1,000), `subjectTombstones`, `history` (max 1,500 days), `subjects`, `historyBySubject`, and `preferences`. Binary Polaroid/GIF/audio blobs stay local in `IndexedDB`.
- **Sync cadence & payload guard:** Pulls use `getDoc` (deduplicated via `pullInFlightPromise`) on sign-in, authenticated boot, throttled `visibilitychange` (visible, 30s), and manual "Sync now" — no persistent `onSnapshot` listener is opened. Writes are debounced 2.5s after edits (active timer ticks are throttled to 2 min in the cloud while updating `localStorage` every 10s, and pausing/stopping flushes in 2.5s), flush the timer work buffer and dirty writes on `visibilitychange` (`hidden`), `pagehide`, and `beforeunload`, ignore focus-only `zIndex` clicks, sync across same-browser tabs via `storage` events, use key-sorted canonical serialization (`canonicalizeForDiff`) to prevent order-only extra writes, and are guarded under 800 KB UTF-8 (`MAX_CLOUD_PAYLOAD_BYTES`, below Firestore's 1 MiB cap) with a visible toast notice when hit outside Settings.
- **Safe conflict merge & in-place DOM reconciliation:** Pure helpers `sanitizeCloudPayload()` and `mergeCloudState()` clamp future clock-skew timestamps to `nowMs + 5 min`, union daily history taking `Math.max` per date, merge notes and subjects by `id` + `updatedAt` with tombstone precedence (`deletedAt >= updatedAt` wins, while newer recreations clear stale tombstones), ignore unedited default welcome notes on fresh devices, and adopt newer preferences (`updatedAt`). `whiteboard.syncFromStore()` reconciles notes in place via live `state.notes` lookups so background pulls preserve focused `<textarea>` caret/typing and leave mounted Polaroid/GIF Blob URLs untouched. In-flight pulls/pushes verify `uid`, `hasOptedIn`, and monotonic `dirtyVersion` counters so sign-out or mid-flight edits are never overwritten.

## Security Model

- **Strict CSP:** `default-src 'none'; script-src 'self' 'wasm-unsafe-eval' blob: https://www.gstatic.com https://apis.google.com https://cdn.jsdelivr.net; style-src 'self'; font-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; frame-src https://fuyuu-study-sync.firebaseapp.com https://apis.google.com; connect-src https://firestore.googleapis.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://www.googleapis.com https://cdn.jsdelivr.net https://storage.googleapis.com https://huggingface.co https://*.hf.co; object-src 'none'; base-uri 'self'; form-action 'none';`
- **Firestore security rules (`fuyuu-study-sync`):** Locked down so authenticated users can only `get`, `create`, `update`, and `delete` their own document at `users/{uid}/apps/focusboard` (and `ankicreator` for the sibling app); `list` and all other paths are denied. Writes can optionally be hardened in Firebase Console to enforce strict `schemaVersion == 2` encrypted envelopes only (exact keys, types, `app == appId`, `keyId` regex, KDF iteration bounds, and string size caps) so stale/tampered clients cannot write plaintext back to Firestore.
- **No unsafe DOM sinks:** Zero `innerHTML` / `eval` / inline event handlers; all dynamic strings write via `textContent` / `.value`.
- **Upload & import hardening:** Magic-byte validation blocks `.svg` / `.html` / spoofed `fake.gif` uploads (30 MB max per photo/GIF, 12 items max on the board); JSON imports enforce a 200 MB cap, strip `__proto__`/`constructor`/`prototype`, and clamp all numeric/enum fields. Cloud payloads undergo the same strict sanitization (`sanitizeCloudPayload`).
