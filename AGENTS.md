# FocusBoard Agent Rules

## Releases & Minimal Offline Zip

Whenever creating a new GitHub release (`vX.Y.Z`) for FocusBoard:
1. Bump the `?v=X.Y.Z` cache-busting query string on all local `<link rel="stylesheet">` and `<script>` tags in `index.html` (and `version` in `package.json`) so returning browsers never mix a fresh `index.html` with stale cached CSS/JS.
2. ALWAYS build and attach a minimal offline archive named `FocusBoard-vX.Y.Z-offline.zip` containing a single top-level folder `FocusBoard-vX.Y.Z-offline/` with **only the files required to run offline via `index.html`**:

### Included files (whitelist)
- `index.html`
- `apple-touch-icon.png`
- `LICENSE`
- `assets/logo.svg`
- `assets/cctv-metal-light.jpg`, `assets/cctv-metal-dark.jpg`
- `audio/playlist.js`
- `css/fonts.css`, `css/style.css`, `css/polish.css` (all runtime CSS files referenced by `index.html`)
- `fonts/*.woff2` and `fonts/THIRD_PARTY_LICENSES.txt`
- `js/*.js` (all runtime JS files referenced by `index.html`)

### Excluded (keep archive as small as possible)
- Documentation (`README.md`, `ARCHITECTURE.md`, `AGENTS.md`)
- Screenshots (`assets/screenshots/`)
- Playwright & Node tooling (`tests/`, `playwright.config.js`, `package.json`, `package-lock.json`, `node_modules/`, `test-results/`, `playwright-report/`)
- Git / GitHub / OS metadata (`.git/`, `.github/`, `.gitignore`, `.nojekyll`, `.DS_Store`)
- Scratch / temporary folders (`temporary/`)

### Packaging steps
1. Stage only the whitelisted files into `<tmp>/FocusBoard-vX.Y.Z-offline/`.
2. Compress with maximum compression and no macOS extra attributes: `zip -9 -r -X FocusBoard-vX.Y.Z-offline.zip FocusBoard-vX.Y.Z-offline`.
3. Smoke-test opening `file://.../FocusBoard-vX.Y.Z-offline/index.html` (zero console/page/request errors).
4. Upload to the GitHub release: `gh release upload vX.Y.Z FocusBoard-vX.Y.Z-offline.zip --clobber`.
