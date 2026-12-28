<p align="center">
  <img src="assets/logo.svg" alt="FocusBoard logo" width="84" height="84">
</p>

<h1 align="center">FocusBoard</h1>

<p align="center">
  <strong>A tactile, offline-first study workspace built in pure HTML, CSS, and JavaScript.</strong><br>
  Analog split-flap clock, cork &amp; architect pinboards, sticky notes, Polaroid photos, 35mm GIF frames, ambient audio, and session history.
</p>

<p align="center">
  <a href="https://github.com/fuyuu1201/FocusBoard/actions/workflows/test.yml">
    <img src="https://github.com/fuyuu1201/FocusBoard/actions/workflows/test.yml/badge.svg" alt="FocusBoard Tests">
  </a>
  <img src="https://img.shields.io/badge/dependencies-zero-3d6b4f?style=flat" alt="Zero Dependencies">
  <img src="https://img.shields.io/badge/offline--first-100%25%20local-c46a3b?style=flat" alt="100% Local">
  <img src="https://img.shields.io/badge/i18n-FR%20%7C%20EN-4f6d8a?style=flat" alt="FR / EN">
  <a href="LICENSE">
    <img src="https://img.shields.io/badge/license-AGPL--3.0-555555?style=flat" alt="AGPL-3.0 License">
  </a>
</p>

<p align="center">
  <a href="#themes--gallery">Gallery</a> &middot;
  <a href="#features">Features</a> &middot;
  <a href="#quick-start">Quick Start</a> &middot;
  <a href="#ambient-audio-playlist">Audio Playlist</a> &middot;
  <a href="#tests">Tests</a> &middot;
  <a href="ARCHITECTURE.md">Architecture</a>
</p>

<p align="center">
  <img src="assets/screenshots/hero-cork-dark.png" alt="FocusBoard in Cork Dark mode showing the backlit analog split-flap clock, ambient audio deck, dark corkboard with overlapping sticky notes, Polaroid photos, and a 35mm GIF frame" width="100%">
</p>

<p align="center">
  <em>Cork · Dark — Warm Copal 225–inspired backlit split-flap clock, oak-framed cork pinboard, 3D pushpins, Polaroid prints, and 35mm GIF frames.</em>
</p>

---

## Why FocusBoard?

Most study timers feel like sterile SaaS dashboards. **FocusBoard** is designed like a physical desk you open in a browser tab — warm materials, calm typography, zero tracking, and zero build tooling. Everything lives locally in `localStorage` and `IndexedDB`, with one-click `.json` export and restore — plus **optional, privacy-first Cloud Sync** if you want to share your board across devices.

---

## Themes & Gallery

Switch seamlessly between **two physical surfaces** (`Cork` / `Architect`) and **Light / Dark modes** — four distinct desk atmospheres out of the box.

<table>
  <tr>
    <td width="50%" align="center">
      <img src="assets/screenshots/cork-light.png" alt="FocusBoard in Cork Light mode with sunlit linen sidebar, oak-framed corkboard, overlapping sticky notes, Polaroids, and 35mm GIF film strips" width="100%">
      <br>
      <strong>Cork · Light</strong><br>
      <sub>Sunlit linen desk margin, procedural cork grain, 3D pushpins, Polaroids, and 35mm film-strip GIFs.</sub>
    </td>
    <td width="50%" align="center">
      <img src="assets/screenshots/architect-light.png" alt="FocusBoard in Architect Light mode with matte drafting grid and printed millimeter ruler ticks" width="100%">
      <br>
      <strong>Architect · Light</strong><br>
      <sub>Matte birch &amp; aluminum lip, technical drafting grid, angled drafting tape, and printed millimeter ruler ticks.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="assets/screenshots/architect-dark.png" alt="FocusBoard in Architect Dark mode with cutting-mat grid, drafting tape, and warm Copal-style backlit flip clock" width="100%">
      <br>
      <strong>Architect · Dark</strong><br>
      <sub>Dark cutting-mat grid, drafting tape, and warm amber backlit split-flap clock.</sub>
    </td>
    <td width="50%" align="center">
      <img src="assets/screenshots/history-modal.png" alt="FocusBoard Work Time History modal showing a color-coded stacked 14-day bar chart by subject, summary metrics, and daily goal progress table" width="100%">
      <br>
      <strong>Session History &amp; Subjects</strong><br>
      <sub>Color-coded stacked 14-day bar chart by subject, unboxed summary strip, and daily goal progress bars.</sub>
    </td>
  </tr>
</table>

---

## Features

| Area | Highlights |
|---|---|
| **Split-Flap Flip Clock** | 3D mechanical tile flips (`MM:SS` & `HH:MM:SS`), **Timer** & **Stopwatch** modes, presets (`25m`, `45m`, `1h`, `10m break`, custom), soft Web Audio chime, inline reset confirmation, and warm amber backlight in Dark Mode. |
| **Color-Coded Subjects** | Tag any work session with a custom subject (*Matière*) right from a lightweight timer pill, pick from a muted tactile palette or any custom hex color, and see per-subject totals & stacked bars automatically in History. |
| **Dual Physical Themes** | **Cork (`Liège`)** with oak bezel, procedural cork grain, and 3D pushpins; **Architect (`Architecte`)** with matte birch/aluminum trim, millimeter ruler ticks, drafting tape, and cutting-mat dark mode. |
| **Sticky Notes** | Free-form drag-and-drop with lift physics, 5 paper colors, priority levels (`High` / `Medium` / `Low`) with filtering & one-click auto-alignment, completion toggles, and undo toast on delete. |
| **Photos & 35mm GIFs** | Drop, pick, or paste images straight onto the board. Static photos frame as **Polaroids** (with handwritten captions & proportional resize); animated GIFs frame as **35mm film strips** with `<canvas>` Pause/Play freezing. |
| **Ambient Audio Deck** | Local file picker & drag-and-drop audio (`MP3`, `WAV`, `M4A`, `OGG`, `WebM`), seek/loop/volume controls, plus optional static playlist support via `audio/playlist.js`. |
| **History, i18n & Backup** | Scrollable organic timeline with selectable intervals (`7d` / `14d` / `30d` / `90d` / `All` / custom + period stepping), color-coded subject bars, zero-dependency styled **`.xlsx` export** (subject colors, live `SUM`/`AVERAGE` formulas, weekday & weekly/monthly/yearly stats), customizable daily goal (`0.5h–24h`), instant `FR` / `EN` switching, and full `.json` backup/restore (including subjects & `IndexedDB` blobs). |
| **Mobile-Friendly Workspace** | Responsive bottom tab bar (**Timer** / **Board**) with live countdown & note-count badges, safe-area insets, 16px touch-safe inputs, tap-to-inspect history bars, and a non-destructive pinboard grid that preserves desktop `(x, y)` coordinates. |
| **Optional Cloud Sync** | Zero-knowledge E2EE (`PBKDF2-SHA256` 600k + `AES-256-GCM` + `gzip`) via **Google** or **GitHub**, separate passphrase with password manager auto-save, one-time Recovery Key, GDPR cloud/account delete, and zero analytics. |
| **Local-First & Hardened** | Self-hosted local fonts (zero external requests when offline), zero telemetry, strict Content Security Policy, zero `innerHTML` sinks, 12-byte magic-header upload verification, and prototype-pollution-safe JSON imports. |

---

## Quick Start

No build step or bundler required — serve the directory with any static HTTP server:

```sh
git clone https://github.com/fuyuu1201/FocusBoard.git
cd FocusBoard
python3 -m http.server 8000
```

Then open **[http://127.0.0.1:8000/](http://127.0.0.1:8000/)**.

> **Tip:** You can also deploy the repository directly to GitHub Pages, Netlify, or any static host — `.nojekyll` is already included.

---

## Cloud Sync (Optional)

Cloud Sync is **100% opt-in** and disabled by default — anonymous/offline users make **zero** requests to Firebase or Google servers. When enabled from **Settings**:

- **Zero-knowledge client-side E2EE:** Every synced document is encrypted on your device before upload using a separate FocusBoard passphrase (`PBKDF2-SHA256`, 600,000 iterations) wrapping a random 256-bit DEK (`AES-256-GCM` + `gzip` compression, `schemaVersion: 2`). Only opaque ciphertext is stored in EU Firestore — nobody, not even the project admin, can read your notes, subjects, or history.
- **Honest privacy:** Google or GitHub login is stored in Firebase Auth solely to identify your sync slot (`fuyuu-study-sync`, Spark plan, zero analytics/tracking). All synced app data in Firestore is unreadable ciphertext.
- **Password manager auto-save & zero daily friction:** Uses a dedicated app-scoped username (`FocusBoard — <email>`) and standard autofill semantics so **Chrome, Safari, and Apple Passwords** can suggest, save, and auto-fill your FocusBoard passphrase separately from AnkiCreator. Once unlocked on a device, the key stays cached in `IndexedDB` as a non-extractable `CryptoKey` (wiped on sign-out). A one-time printable/downloadable **Recovery Key** lets you recover your encrypted vault if you forget your passphrase.
- **What syncs:** sticky notes (with 30-day deletion tombstones), daily study history & daily goal, custom subjects & per-subject history, theme/mode/language, and timer preferences.
- **What stays local:** heavy binary media stored in `IndexedDB` — Polaroid photos, 35mm GIFs, and local audio files — never leave your device.
- **GDPR deletion:** Expand **Delete my cloud data (GDPR)** inside Settings to permanently erase either FocusBoard's cloud document or your entire cloud account (both FocusBoard and AnkiCreator cloud documents + your Firebase Auth account) with two-step confirmation. Local browser data is **never** deleted.
- **Offline, sign-out & `file://` safe:** FocusBoard works offline or behind school/ad-blocker filters and silently falls back to local storage. All 7 fonts are self-hosted locally in `fonts/`. Opening `index.html` directly over `file://` cleanly disables Cloud Sync.

---

## Ambient Audio Playlist

You can drop audio files directly onto the **Audio ambience** deck at any time, or pre-register local tracks in [`audio/playlist.js`](audio/playlist.js):

```js
window.AUDIO_PLAYLIST = [
  { title: 'Rain on Library Glass', src: 'audio/rain.mp3' },
  { title: 'Warm Tape Lo-Fi', src: 'audio/lofi.ogg' }
];
```

---

## Tests

FocusBoard ships with a Playwright end-to-end, visual-state, backup round-trip, and security regression suite:

```sh
npm install
npx playwright install chromium
npm test
```

---

## Architecture & Security

See **[ARCHITECTURE.md](ARCHITECTURE.md)** for the complete module layout, `localStorage` + `IndexedDB` storage schema, and Content Security Policy / upload hardening details.

## License

Licensed under the [GNU Affero General Public License v3.0](LICENSE).
