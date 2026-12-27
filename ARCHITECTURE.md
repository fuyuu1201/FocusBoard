# FocusBoard Architecture

FocusBoard is a zero-dependency static web app organized as small IIFE modules attached to a single `window.WorkApp` namespace.

## File Layout

| Path | Responsibility |
|---|---|
| `index.html` | Document shell, strict CSP `<meta>`, Google Fonts, native `<dialog>` modals |
| `css/style.css` | Dual-theme (`cork` / `architect`) × dual-mode (`light` / `dark`) tokens, flip-clock 3D animations, Polaroid & 35mm film styling |
| `assets/logo.svg` | Vector app icon & favicon |
| `audio/playlist.js` | Optional static audio track manifest (`window.AUDIO_PLAYLIST`) |
| `js/theme-init.js` | Pre-paint `data-theme`, `data-mode`, and `lang` bootstrap (prevents FOUC with `script-src 'self'`) |
| `js/i18n.js` | `FR` / `EN` dictionary (`t()`) and live DOM translation hook (`applyAll()`) |
| `js/media-store.js` | IndexedDB (`focusboard_media_v1`) blob storage, 12-byte magic-header verification, static photo downscaling (max 1200px), raw GIF preservation |
| `js/store.js` | `localStorage` persistence (`focusboard_*_v1`), input sanitization, theme/mode/language/goal state, full async JSON backup/restore |
| `js/timer.js` | Drift-resistant countdown & stopwatch, 3D split-flap controller, Web Audio chime, inline reset confirmation |
| `js/whiteboard.js` | Incremental DOM reconciliation (`Map`), Pointer Events drag/resize, clipboard paste & file drop, GIF `<canvas>` freeze, undo toast |
| `js/player.js` | Local audio deck, drag-and-drop, safe URL validation, `beforeunload` Object URL revocation |
| `js/history.js` | Native `<dialog>` study log, unboxed summary strip, 14-day chart, collapsible manual adjustment |
| `js/settings.js` | Native `<dialog>` settings panel (`FR`/`EN`, daily goal, full `.json` export/import) |
| `tests/*.spec.js` | Playwright E2E, visual-state, backup round-trip, and security regression suite |

## Storage

- **`localStorage` (`focusboard_*_v1`):** Notes metadata, media metadata, daily work history (`YYYY-MM-DD -> seconds`), custom subjects (`focusboard_subjects_v1`), per-subject daily breakdown (`focusboard_history_subjects_v1`), active subject, visual theme, light/dark mode override, language, and daily goal hours.
- **`IndexedDB` (`focusboard_media_v1` / `blobs`):** Binary image/GIF blobs keyed by `mediaId`, automatically pruned of orphans on startup and after delete undo windows expire.

## Security Model

- **Strict CSP:** `default-src 'none'; script-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'none'; object-src 'none'; base-uri 'self'; form-action 'none';`
- **No unsafe DOM sinks:** Zero `innerHTML` / `eval` / inline event handlers; all dynamic strings write via `textContent` / `.value`.
- **Upload & import hardening:** Magic-byte validation blocks `.svg` / `.html` / spoofed `fake.gif` uploads; JSON imports enforce a 30 MB cap, strip `__proto__`/`constructor`/`prototype`, and clamp all numeric/enum fields.
