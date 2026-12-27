<p align="center">
  <img src="assets/logo.svg" alt="FocusBoard logo" width="84" height="84">
</p>

<h1 align="center">FocusBoard</h1>

<p align="center">
  Tactile, offline-first study workspace in vanilla HTML, CSS, and JavaScript.<br>
  Analog split-flap clock, cork &amp; architect pinboards, sticky notes, Polaroid photos, 35mm GIF frames, ambient audio, and session history.
</p>

---

## Features

- **Analog Split-Flap Flip Clock:** 3D mechanical tile flips (`MM:SS` and `HH:MM:SS`), `Timer` & `Stopwatch` modes, presets (`25m`, `45m`, `1h`, `10m break`, custom), soft Web Audio chime, inline reset confirmation, and a Copal 225–style warm backlight in Dark Mode.
- **Dual Physical Themes × Light/Dark Modes:**
  - **Cork (`Liège`):** Oak bezel, procedural cork grain, 3D pushpins, warm linen desk margin.
  - **Architect (`Architecte`):** Matte birch / aluminum lip, technical grid with printed millimeter ruler ticks, angled drafting tape, cutting-mat dark mode.
- **Sticky Notes, Photos & GIFs:** Free-form drag-and-drop with lift physics, priority filtering & auto-alignment, undo on delete, Polaroid / studio reference prints, and 35mm film frames for animated GIFs with canvas Pause/Play freezing.
- **Ambient Audio Deck:** Local file picker, drag-and-drop audio, loop/seek/volume controls, and optional static playlist in `audio/playlist.js`.
- **History & Settings:** Unboxed 14-day bar chart, customizable daily goal, `FR` / `EN` interface, and full `.json` backup/restore (including IndexedDB photos & GIFs).
- **100% Local & Hardened:** Zero backend, zero tracking, strict Content Security Policy, magic-byte upload verification, and prototype-pollution-safe imports.

## Run Locally

No build step required — serve the folder with any static server:

```sh
python3 -m http.server 8000
```

Then open `http://127.0.0.1:8000/`.

## Tests

```sh
npm install
npx playwright install chromium
npm test
```

## Documentation

See [ARCHITECTURE.md](ARCHITECTURE.md) for module layout, storage schema, and security model.
