# FocusBoard Agent Rules

## Releases & Minimal Offline Zip

Whenever creating a new GitHub release (`vX.Y.Z`) for FocusBoard:
1. Bump the `?v=X.Y.Z` cache-busting query string on all local `<link rel="stylesheet">` and `<script>` tags in `app/index.html`, `AI_WORKER_URL` in `app/js/focus-guard.js`, and `version` in `package.json` so returning browsers never mix a fresh `index.html` with stale cached CSS/JS.
2. ALWAYS build and attach a minimal offline archive named `FocusBoard-vX.Y.Z-offline.zip` containing a single top-level folder `FocusBoard-vX.Y.Z-offline/` with **only the files required to run offline via the local HTTP launchers**:

### Included files (whitelist)
- `WINDOWS_Start_FocusBoard.bat`, `MAC_Start_FocusBoard.command`, `LINUX_Start_FocusBoard.sh`
- `LICENSE`
- `app/index.html`
- `app/apple-touch-icon.png`
- `app/assets/logo.svg`
- `app/assets/cctv-metal-light.jpg`, `app/assets/cctv-metal-dark.jpg`
- `app/audio/playlist.js`
- `app/css/fonts.css`, `app/css/style.css`, `app/css/polish.css` (all runtime CSS files referenced by `app/index.html`)
- `app/fonts/*.woff2` and `app/fonts/THIRD_PARTY_LICENSES.txt`
- `app/js/*.js` (all runtime JS files referenced by `app/index.html`, including `focus-guard-worker.js`)
- `app/lib/firebase/*.js` (self-hosted Firebase SDK modules)

### Excluded (keep archive as small as possible)
- Documentation (`README.md`, `ARCHITECTURE.md`, `AGENTS.md`)
- Screenshots (`assets/screenshots/`)
- Playwright & Node tooling (`tests/`, `playwright.config.js`, `package.json`, `package-lock.json`, `node_modules/`, `test-results/`, `playwright-report/`)
- Git / GitHub / OS metadata (`.git/`, `.github/`, `.gitignore`, `.nojekyll`, `.DS_Store`)
- Scratch / temporary folders (`temporary/`)

### Packaging steps
1. Stage only the whitelisted files into `<tmp>/FocusBoard-vX.Y.Z-offline/` (preserving `+x` on `.command` and `.sh`).
2. Compress with maximum compression and no macOS extra attributes: `zip -9 -r -X FocusBoard-vX.Y.Z-offline.zip FocusBoard-vX.Y.Z-offline`.
3. Smoke-test serving the extracted archive via `MAC_Start_FocusBoard.command` (zero console/page/request errors).
4. Upload to the GitHub release: `gh release upload vX.Y.Z FocusBoard-vX.Y.Z-offline.zip --clobber`.
