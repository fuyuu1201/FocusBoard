const path = require('path');
const { pathToFileURL } = require('url');
const { test, expect } = require('@playwright/test');
const { attachStrictMonitors } = require('./helpers');

const FIREBASE_ORIGIN_RE = /gstatic\.com\/firebasejs|apis\.google\.com|firestore\.googleapis\.com|identitytoolkit\.googleapis\.com|securetoken\.googleapis\.com|firebaseapp\.com/i;

function buildFirebaseMockRoutes(options = {}) {
    const initialRemoteDoc = options.initialRemoteDoc ?? null;
    const stateRef = {
        authListeners: [],
        writes: [],
        reads: 0,
        signInCalls: [],
        signOutCalls: 0,
        fetchSignInMethodsCalls: 0,
        nextSignInError: null
    };

    const appStub = `
        const apps = [];
        export function getApps() { return apps; }
        export function getApp() { return apps[0]; }
        export function initializeApp(config) {
            window.__fbMock.config = config;
            const app = { name: '[DEFAULT]', options: config };
            apps.length = 0;
            apps.push(app);
            return app;
        }
    `;

    const authStub = `
        export class GoogleAuthProvider {
            constructor() { this.providerId = 'google.com'; }
        }
        export class GithubAuthProvider {
            constructor() { this.providerId = 'github.com'; }
        }
        export function getAuth(app) {
            return { app, currentUser: window.__fbMock.currentUser || null };
        }
        export function onAuthStateChanged(auth, cb) {
            window.__fbMock.authListeners.push(cb);
            Promise.resolve().then(() => cb(window.__fbMock.currentUser || null));
            return () => {
                const idx = window.__fbMock.authListeners.indexOf(cb);
                if (idx !== -1) window.__fbMock.authListeners.splice(idx, 1);
            };
        }
        export function fetchSignInMethodsForEmail() {
            window.__fbMock.fetchSignInMethodsCalls += 1;
            return Promise.resolve([]);
        }
        export function signInWithPopup(auth, provider) {
            window.__fbMock.signInCalls.push(provider.providerId);
            if (window.__fbMock.nextSignInError) {
                const err = new Error('Auth error');
                err.code = window.__fbMock.nextSignInError;
                window.__fbMock.nextSignInError = null;
                return Promise.reject(err);
            }
            const user = {
                uid: 'uid-test-123',
                email: 'student@example.com',
                displayName: 'Test Student',
                providerData: [{ providerId: provider.providerId }]
            };
            const isSameUid = window.__fbMock.currentUser?.uid === user.uid;
            window.__fbMock.currentUser = user;
            auth.currentUser = user;
            if (!isSameUid || !window.__fbMock.skipAuthRefireOnSameUid) {
                window.__fbMock.authListeners.forEach((cb) => cb(user));
            }
            return Promise.resolve({ user });
        }
        export function signOut(auth) {
            window.__fbMock.signOutCalls += 1;
            window.__fbMock.currentUser = null;
            auth.currentUser = null;
            window.__fbMock.authListeners.forEach((cb) => cb(null));
            return Promise.resolve();
        }
        export function reauthenticateWithPopup(user, provider) {
            window.__fbMock.reauthCalls += 1;
            window.__fbMock.reauthProviders.push(provider?.providerId || '');
            return Promise.resolve({ user });
        }
        export function deleteUser(user) {
            if (window.__fbMock.nextDeleteUserError) {
                const err = new Error('Delete user error');
                err.code = window.__fbMock.nextDeleteUserError;
                window.__fbMock.nextDeleteUserError = null;
                return Promise.reject(err);
            }
            window.__fbMock.deletedUsers += 1;
            window.__fbMock.currentUser = null;
            return Promise.resolve();
        }
    `;

    const firestoreStub = `
        export function getFirestore(app) {
            return { app };
        }
        export function doc(db, ...segments) {
            return { path: segments.join('/') };
        }
        export function getDoc(ref) {
            window.__fbMock.reads += 1;
            window.__fbMock.lastReadPath = ref.path;
            if (window.__fbMock.nextGetDocError) {
                const err = new Error('Firestore read error');
                err.code = window.__fbMock.nextGetDocError;
                window.__fbMock.nextGetDocError = null;
                return Promise.reject(err);
            }
            if (window.__fbMock.holdGetDoc) {
                return new Promise((resolve) => {
                    window.__fbMock.releaseGetDoc = () => {
                        const data = window.__fbMock.remoteDoc;
                        resolve({
                            exists: () => Boolean(data),
                            data: () => data
                        });
                    };
                });
            }
            const data = window.__fbMock.remoteDoc;
            return Promise.resolve({
                exists: () => Boolean(data),
                data: () => data
            });
        }
        export function setDoc(ref, data) {
            if (window.__fbMock.nextSetDocError) {
                const err = new Error('Firestore write error');
                err.code = window.__fbMock.nextSetDocError;
                window.__fbMock.nextSetDocError = null;
                return Promise.reject(err);
            }
            window.__fbMock.writes.push({ path: ref.path, data: JSON.parse(JSON.stringify(data)) });
            window.__fbMock.remoteDoc = JSON.parse(JSON.stringify(data));
            return Promise.resolve();
        }
        export function deleteDoc(ref) {
            window.__fbMock.deletedPaths.push(ref.path);
            if (ref.path.endsWith('/focusboard')) {
                window.__fbMock.remoteDoc = null;
            }
            return Promise.resolve();
        }
    `;

    async function install(page) {
        await page.addInitScript((doc) => {
            window.__fbMock = {
                config: null,
                currentUser: null,
                authListeners: [],
                remoteDoc: doc,
                reads: 0,
                lastReadPath: null,
                writes: [],
                deletedPaths: [],
                deletedUsers: 0,
                reauthCalls: 0,
                reauthProviders: [],
                signInCalls: [],
                signOutCalls: 0,
                fetchSignInMethodsCalls: 0,
                nextSignInError: null,
                nextGetDocError: null,
                nextSetDocError: null,
                nextDeleteUserError: null,
                holdGetDoc: false,
                releaseGetDoc: null,
                skipAuthRefireOnSameUid: false
            };
        }, initialRemoteDoc);

        await page.route('**/lib/firebase/firebase-*.js', async (route) => {
            const url = route.request().url();
            let body = '';
            if (url.endsWith('/firebase-app.js')) body = appStub;
            else if (url.endsWith('/firebase-auth.js')) body = authStub;
            else if (url.endsWith('/firebase-firestore.js')) body = firestoreStub;
            else {
                await route.abort();
                return;
            }
            await route.fulfill({
                status: 200,
                contentType: 'application/javascript; charset=utf-8',
                headers: { 'access-control-allow-origin': '*' },
                body
            });
        });
    }

    return { install, stateRef };
}

async function setupVaultIfNeeded(page, passphrase = 'FocusBoard-Vault-2026!') {
    const setupForm = page.locator('#cloud-e2ee-setup-form');
    await expect(setupForm).toBeVisible();
    await page.locator('#cloud-e2ee-setup-pass').fill(passphrase);
    await page.locator('#btn-cloud-e2ee-setup-submit').click();
    await expect(page.locator('#cloud-status-text')).toHaveText(/Synced|Synchronisé/);
}

test.describe('Cloud Sync', () => {
    test('makes ZERO Firebase/gstatic/apis.google requests on anonymous boot', async ({ page }) => {
        const mon = attachStrictMonitors(page);
        const cloudRequests = [];
        page.on('request', (req) => {
            if (FIREBASE_ORIGIN_RE.test(req.url())) {
                cloudRequests.push(req.url());
            }
        });

        await page.goto('/');
        await page.locator('#btn-add-note').click();
        await page.locator('.post-it').last().locator('textarea').fill('Offline anonymous note');
        await page.waitForTimeout(300);

        expect(cloudRequests).toEqual([]);

        const health = await mon.assertClean();
        expect(health.pageErrors).toEqual([]);
        expect(health.cspViolations).toEqual([]);
    });

    test('file:// protocol disables Cloud Sync with localized FR/EN notice and boots cleanly', async ({ page }) => {
        const pageErrors = [];
        const cloudRequests = [];
        page.on('pageerror', (err) => pageErrors.push(err.message));
        page.on('request', (req) => {
            if (FIREBASE_ORIGIN_RE.test(req.url())) {
                cloudRequests.push(req.url());
            }
        });

        const fileUrl = pathToFileURL(path.resolve(__dirname, '..', 'app', 'index.html')).href;
        await page.goto(fileUrl);

        // Classic scripts still boot cleanly over file://
        await expect(page.locator('.post-it')).toHaveCount(2);
        await expect(page.locator('#btn-open-settings')).toBeVisible();

        await page.locator('#btn-open-settings').click();
        await expect(page.locator('#cloud-file-notice')).toBeVisible();
        await expect(page.locator('#cloud-file-notice')).toContainText('Version web uniquement');
        await expect(page.locator('#cloud-signed-out')).toBeHidden();
        await expect(page.locator('#cloud-signed-in')).toBeHidden();

        // Switch to EN
        await page.locator('[data-lang-choice="en"]').click();
        await expect(page.locator('#cloud-file-notice')).toContainText('Web version only');

        expect(cloudRequests).toEqual([]);
        expect(pageErrors).toEqual([]);
    });

    test('renders Cloud Sync Settings UI in FR & EN across all 4 theme/mode states', async ({ page }) => {
        const mon = attachStrictMonitors(page);
        const mock = buildFirebaseMockRoutes();
        await mock.install(page);

        await page.goto('/');
        await page.locator('#btn-open-settings').click();

        const section = page.locator('#cloud-sync-section');
        await expect(section).toBeVisible();
        await expect(page.locator('#btn-cloud-google')).toContainText('Continuer avec Google');
        await expect(page.locator('#btn-cloud-github')).toContainText('Continuer avec GitHub');
        await expect(page.locator('#cloud-local-note')).toContainText('Polaroid');

        // Cycle FR -> EN
        await page.locator('[data-lang-choice="en"]').click();
        await expect(page.locator('#btn-cloud-google')).toContainText('Continue with Google');
        await expect(page.locator('#btn-cloud-github')).toContainText('Continue with GitHub');
        await expect(page.locator('#cloud-local-note')).toContainText('stay local');

        // Close & cycle all 4 theme/mode combos, re-checking visibility & no errors
        await page.keyboard.press('Escape');
        for (const theme of ['cork', 'architect']) {
            await page.locator(`[data-theme-choice="${theme}"]`).click();
            for (let i = 0; i < 2; i++) {
                await page.locator('#btn-open-settings').click();
                await expect(section).toBeVisible();
                await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
                await page.keyboard.press('Escape');
                await page.locator('#btn-theme-toggle').click();
            }
        }

        const health = await mon.assertClean();
        expect(health.pageErrors).toEqual([]);
        expect(health.cspViolations).toEqual([]);
    });

    test('sanitizes prototype pollution, merges history/notes/prefs, enforces tombstones & 800 KB guard', async ({ page }) => {
        const mon = attachStrictMonitors(page);
        await page.goto('/');

        const results = await page.evaluate(() => {
            const cs = window.WorkApp.cloudSync;
            const now = 1_800_000_000_000;
            const dayMs = 24 * 60 * 60 * 1000;

            // 1. Prototype pollution & XSS sanitization
            const hostileRaw = JSON.parse(`{
                "__proto__": { "polluted": true },
                "notes": [
                    { "id": "__proto__", "text": "bad", "updatedAt": 100 },
                    { "id": "n1", "text": "<img src=x onerror=alert(1)>", "priority": 99, "color": "laser", "updatedAt": ${now - 1000} }
                ],
                "tombstones": {
                    "__proto__": ${now},
                    "constructor": ${now},
                    "deleted-recent": ${now - 5000},
                    "deleted-old": ${now - 31 * dayMs}
                },
                "history": {
                    "__proto__": 999,
                    "2026-12-20": 1800,
                    "bad-date": 500
                },
                "preferences": {
                    "__proto__": { "evil": true },
                    "updatedAt": ${now},
                    "theme": "invalid",
                    "mode": "dark",
                    "lang": "en",
                    "dailyGoalHours": 999
                }
            }`);

            const sanitized = cs.sanitizeCloudPayload(hostileRaw, now);

            // 2. Merge: history max, notes by updatedAt, tombstones, 30-day pruning, welcome-note drop, prefs winner
            const localState = {
                notes: [
                    { id: 'welcome-1', text: 'Welcome', updatedAt: 0 },
                    { id: 'keep-local', text: 'Local newer', updatedAt: now - 100 },
                    { id: 'resurrect-me', text: 'Recreated after delete', updatedAt: now - 200 },
                    { id: 'should-die', text: 'Stale note', updatedAt: now - 5000 }
                ],
                tombstones: {
                    'resurrect-me': now - 4000
                },
                history: {
                    '2026-12-20': 1200,
                    '2026-12-21': 900
                },
                subjects: [{ id: 's-math', name: 'Math', color: '#3E6B52' }],
                historyBySubject: { '2026-12-20': { 's-math': 1200 } },
                preferences: {
                    updatedAt: 0,
                    dailyGoalHours: 4,
                    theme: 'cork',
                    mode: 'light',
                    lang: 'fr',
                    activeSubjectId: '',
                    timer: { mode: 'timer', presetMinutes: 25, countWork: true }
                }
            };

            const remoteState = {
                notes: [
                    { id: 'keep-local', text: 'Remote older', updatedAt: now - 1000 },
                    { id: 'from-mac', text: 'Mac note', updatedAt: now - 500 },
                    { id: 'should-die', text: 'Also stale', updatedAt: now - 6000 }
                ],
                tombstones: {
                    'should-die': now - 1000,
                    'expired-tombstone': now - 35 * dayMs
                },
                history: {
                    '2026-12-20': 3600,
                    '2026-12-22': 1500
                },
                subjects: [{ id: 's-phys', name: 'Physics', color: '#4F6D8A' }],
                historyBySubject: { '2026-12-20': { 's-phys': 1800 } },
                preferences: {
                    updatedAt: now - 100,
                    dailyGoalHours: 6,
                    theme: 'architect',
                    mode: 'dark',
                    lang: 'en',
                    activeSubjectId: 's-phys',
                    timer: { mode: 'stopwatch', presetMinutes: 45, countWork: true }
                }
            };

            const merged = cs.mergeCloudState(localState, remoteState, now);

            // Fresh-device welcome note drop
            const freshDevice = {
                notes: [{ id: 'welcome-1', text: 'Default', updatedAt: 0 }, { id: 'welcome-2', text: 'Default 2', updatedAt: 0 }],
                tombstones: {},
                history: {},
                preferences: { updatedAt: 0 }
            };
            const mergedFresh = cs.mergeCloudState(freshDevice, remoteState, now);

            // 3. 800 KB payload guard check
            const hugeText = 'x'.repeat(2000);
            const oversizedNotes = Array.from({ length: 450 }, (_, i) => ({
                id: `big-${i}`,
                text: hugeText,
                updatedAt: now
            }));
            const oversizedBytes = cs.estimatePayloadBytes({ notes: oversizedNotes });

            // 4. Provider inference & error formatting
            const errGoogleFromGithub = cs.formatAuthError('auth/account-exists-with-different-credential', 'github');
            const errGithubFromGoogle = cs.formatAuthError('auth/account-exists-with-different-credential', 'google');
            const errClosed = cs.formatAuthError('auth/popup-closed-by-user', 'google');
            const errBlocked = cs.formatAuthError('auth/popup-blocked', 'google');

            return {
                polluted: ({}).polluted,
                sanitized,
                merged,
                mergedFreshNoteIds: mergedFresh.notes.map((n) => n.id),
                oversizedBytes,
                maxBytes: cs.MAX_CLOUD_PAYLOAD_BYTES,
                altFromGithub: cs.inferAlternateProvider('github'),
                altFromGoogle: cs.inferAlternateProvider('google'),
                errGoogleFromGithub,
                errGithubFromGoogle,
                errClosed,
                errBlocked
            };
        });

        expect(results.polluted).toBeUndefined();
        expect(results.sanitized.notes.map((n) => n.id)).toEqual(['n1']);
        expect(results.sanitized.notes[0].priority).toBe(2);
        expect(results.sanitized.notes[0].color).toBe('yellow');
        expect(results.sanitized.tombstones).toHaveProperty('deleted-recent');
        expect(results.sanitized.tombstones).not.toHaveProperty('deleted-old');
        expect(Object.keys(results.sanitized.history)).toEqual(['2026-12-20']);
        expect(results.sanitized.preferences.theme).toBe('cork');
        expect(results.sanitized.preferences.dailyGoalHours).toBe(24);

        const mergedIds = results.merged.notes.map((n) => n.id);
        expect(mergedIds).toContain('keep-local');
        expect(mergedIds).toContain('from-mac');
        expect(mergedIds).toContain('resurrect-me');
        expect(mergedIds).not.toContain('should-die');
        expect(results.merged.notes.find((n) => n.id === 'keep-local').text).toBe('Local newer');
        expect(results.merged.tombstones).toHaveProperty('should-die');
        expect(results.merged.tombstones).not.toHaveProperty('resurrect-me');
        expect(results.merged.tombstones).not.toHaveProperty('expired-tombstone');

        expect(results.merged.history['2026-12-20']).toBe(3600);
        expect(results.merged.history['2026-12-21']).toBe(900);
        expect(results.merged.history['2026-12-22']).toBe(1500);
        expect(results.merged.subjects.map((s) => s.id)).toEqual(['s-math', 's-phys']);
        expect(results.merged.preferences.theme).toBe('architect');
        expect(results.merged.preferences.mode).toBe('dark');
        expect(results.merged.preferences.lang).toBe('en');
        expect(results.merged.preferences.timer.mode).toBe('stopwatch');
        expect(results.merged.preferences.activeSubjectId).toBe('s-phys');

        // Fresh device drops unedited welcome notes when pulling real remote notes
        expect(results.mergedFreshNoteIds).not.toContain('welcome-1');
        expect(results.mergedFreshNoteIds).not.toContain('welcome-2');
        expect(results.mergedFreshNoteIds).toContain('from-mac');

        expect(results.oversizedBytes).toBeGreaterThan(results.maxBytes);

        expect(results.altFromGithub).toBe('google');
        expect(results.altFromGoogle).toBe('github');
        expect(results.errGoogleFromGithub).toEqual({
            key: 'cloudErrAccountExists',
            vars: { provider: 'Google' },
            kind: 'error'
        });
        expect(results.errGithubFromGoogle).toEqual({
            key: 'cloudErrAccountExists',
            vars: { provider: 'GitHub' },
            kind: 'error'
        });
        expect(results.errClosed.key).toBe('cloudErrPopupClosed');
        expect(results.errBlocked.key).toBe('cloudErrPopupBlocked');

        const health = await mon.assertClean();
        expect(health.pageErrors).toEqual([]);
        expect(health.cspViolations).toEqual([]);
    });

    test('mocked Firebase sign-in merges remote data, debounces writes, guards >800 KB, handles provider mismatch, and preserves local data on sign-out', async ({ page }) => {
        const mon = attachStrictMonitors(page);
        const now = Date.now();
        const today = new Date();
        const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

        const mock = buildFirebaseMockRoutes();
        await mock.install(page);

        await page.goto('/');

        // Opening Settings pre-warms Firebase SDK
        await page.locator('#btn-open-settings').click();
        await expect.poll(() => page.evaluate(() => window.__fbMock.config?.projectId)).toBe('fuyuu-study-sync');

        // Trigger account-exists-with-different-credential on GitHub -> must infer Google without fetchSignInMethodsForEmail
        await page.evaluate(() => {
            window.__fbMock.nextSignInError = 'auth/account-exists-with-different-credential';
        });
        await page.locator('#btn-cloud-github').click();
        await expect(page.locator('#cloud-feedback')).toBeVisible();
        await expect(page.locator('#cloud-feedback')).toContainText('Google');
        const methodsCalls = await page.evaluate(() => window.__fbMock.fetchSignInMethodsCalls);
        expect(methodsCalls).toBe(0);

        // Sign in with Google -> fresh account triggers E2EE passphrase setup, then pull encrypted v3 doc from Mac
        await page.locator('#btn-cloud-google').click();
        await expect(page.locator('#cloud-signed-in')).toBeVisible();
        await expect(page.locator('#cloud-user-email')).toHaveText('student@example.com');
        await expect(page.locator('#cloud-provider-badge')).toHaveText('Google');
        await setupVaultIfNeeded(page);

        await page.evaluate(async ({ todayKeyVal, nowVal }) => {
            const vault = await window.WorkApp.cloudCrypto.loadLocalVault('uid-test-123');
            const remotePlain = {
                schemaVersion: 1,
                updatedAt: nowVal,
                notes: [
                    {
                        id: 'mac-note-1',
                        text: 'Synced from Mac',
                        done: false,
                        color: 'green',
                        priority: 1,
                        x: 60,
                        y: 60,
                        zIndex: 20,
                        tilt: -0.5,
                        createdAt: nowVal - 5000,
                        updatedAt: nowVal
                    }
                ],
                tombstones: {},
                history: { [todayKeyVal]: 5400 },
                subjects: [],
                historyBySubject: {},
                preferences: {
                    updatedAt: nowVal + 1000,
                    dailyGoalHours: 5,
                    theme: 'architect',
                    mode: 'dark',
                    lang: 'en',
                    activeSubjectId: '',
                    timer: { mode: 'timer', presetMinutes: 45, countWork: true }
                }
            };
            window.__fbMock.remoteDoc = await window.WorkApp.cloudCrypto.encryptPayload('uid-test-123', vault, remotePlain);
            await window.WorkApp.cloudSync.syncNow('focus');
        }, { todayKeyVal: todayKey, nowVal: now });

        await expect(page.locator('html')).toHaveAttribute('lang', 'en');
        await expect(page.locator('html')).toHaveAttribute('data-theme', 'architect');
        await expect(page.locator('html')).toHaveAttribute('data-mode', 'dark');
        await expect(page.locator('#header-today-total')).toHaveText('1h 30m');

        const readPath = await page.evaluate(() => window.__fbMock.lastReadPath);
        expect(readPath).toBe('users/uid-test-123/apps/focusboard');

        await page.keyboard.press('Escape');
        await expect(page.locator('.post-it')).toHaveCount(1);
        await expect(page.locator('.post-it textarea').first()).toHaveValue('Synced from Mac');

        // Edit note -> triggers debounced encrypted setDoc (2.5s); zero plaintext in Firestore!
        const writesBefore = await page.evaluate(() => window.__fbMock.writes.length);
        await page.locator('.post-it textarea').first().fill('Edited on iPad');
        await expect.poll(() => page.evaluate(() => window.__fbMock.writes.length), { timeout: 6000 }).toBeGreaterThan(writesBefore);
        const lastWriteCheck = await page.evaluate(async () => {
            const w = window.__fbMock.writes.at(-1);
            const rawJson = JSON.stringify(w.data);
            const vault = await window.WorkApp.cloudCrypto.loadLocalVault('uid-test-123');
            const dec = await window.WorkApp.cloudCrypto.decryptEnvelope('uid-test-123', vault, w.data);
            return {
                path: w.path,
                encrypted: w.data.encrypted,
                schemaVersion: w.data.schemaVersion,
                leaksPlaintext: rawJson.includes('Edited on iPad') || rawJson.includes('Synced from Mac'),
                decryptedNoteText: dec.notes[0]?.text
            };
        });
        expect(lastWriteCheck.path).toBe('users/uid-test-123/apps/focusboard');
        expect(lastWriteCheck.encrypted).toBe(true);
        expect(lastWriteCheck.schemaVersion).toBe(3);
        expect(lastWriteCheck.leaksPlaintext).toBe(false);
        expect(lastWriteCheck.decryptedNoteText).toBe('Edited on iPad');

        // Oversized (> 800 KB encrypted envelope) payload guard blocks write without crashing
        await page.evaluate(async () => {
            // Incompressible pseudo-random ASCII bytes so gzip cannot shrink under 800 KB
            const makeNoise = (seed, len) => {
                let s = seed >>> 0;
                let out = '';
                for (let i = 0; i < len; i++) {
                    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
                    out += String.fromCharCode(33 + (s % 90));
                }
                return out;
            };
            window.WorkApp.store.state.notes = Array.from({ length: 260 }, (_, i) => ({
                id: `huge-${i}`,
                text: makeNoise(i + 1, 3800),
                done: false,
                color: 'yellow',
                priority: 2,
                x: 40,
                y: 40,
                zIndex: 10,
                tilt: 0,
                createdAt: Date.now(),
                updatedAt: Date.now()
            }));
            await window.WorkApp.cloudSync.pushNow();
        });
        await page.locator('#btn-open-settings').click();
        await expect(page.locator('#cloud-status-badge')).toHaveClass(/is-error/);
        await expect(page.locator('#cloud-feedback')).toContainText('800 KB');

        // Sign out clears sync flag and IDB key, and NEVER deletes local data
        await page.locator('#btn-cloud-signout').click();
        await expect(page.locator('#cloud-signed-out')).toBeVisible();
        const postSignOut = await page.evaluate(async () => ({
            syncFlag: localStorage.getItem('focusboard_cloud_sync_enabled_v1'),
            noteCount: window.WorkApp.store.state.notes.length,
            todaySeconds: window.WorkApp.store.state.history[Object.keys(window.WorkApp.store.state.history)[0]],
            localVaultCleared: (await window.WorkApp.cloudCrypto.loadLocalVault('uid-test-123')) === null
        }));
        expect(postSignOut.syncFlag).toBeNull();
        expect(postSignOut.noteCount).toBe(260);
        expect(postSignOut.todaySeconds).toBe(5400);
        expect(postSignOut.localVaultCleared).toBe(true);

        const health = await mon.assertClean();
        expect(health.pageErrors).toEqual([]);
        expect(health.cspViolations).toEqual([]);
    });

    test('UTF-8 byte sizing and subject tombstone deletion propagation', async ({ page }) => {
        const mon = attachStrictMonitors(page);
        await page.goto('/');

        const res = await page.evaluate(() => {
            const cs = window.WorkApp.cloudSync;
            const now = 1_800_000_000_000;
            const utf8Sample = { notes: [{ text: 'Révision prépa PCSI — 🎯📚🔥 éàêçù' }] };
            const utf8Bytes = cs.estimatePayloadBytes(utf8Sample);
            const jsLen = JSON.stringify(utf8Sample).length;

            const merged = cs.mergeCloudState(
                {
                    subjects: [{ id: 'keep-s', name: 'Math', color: '#3E6B52' }],
                    subjectTombstones: { 'del-s': now - 1000 }
                },
                {
                    subjects: [
                        { id: 'keep-s', name: 'Math', color: '#3E6B52' },
                        { id: 'del-s', name: 'Old Physics', color: '#4F6D8A' }
                    ],
                    subjectTombstones: {}
                },
                now
            );

            return {
                utf8Bytes,
                jsLen,
                subjectIds: merged.subjects.map((s) => s.id),
                subjectTombstones: merged.subjectTombstones
            };
        });

        expect(res.utf8Bytes).toBeGreaterThan(res.jsLen);
        expect(res.subjectIds).toEqual(['keep-s']);
        expect(res.subjectTombstones).toHaveProperty('del-s');

        const health = await mon.assertClean();
        expect(health.pageErrors).toEqual([]);
        expect(health.cspViolations).toEqual([]);
    });

    test('throttles timer ticks, handles Firestore quota/permission errors, offline SDK abort, and sign-out race', async ({ page }) => {
        const mon = attachStrictMonitors(page);
        const mock = buildFirebaseMockRoutes();
        await mock.install(page);

        await page.goto('/');
        await page.locator('#btn-open-settings').click();
        await expect.poll(() => page.evaluate(() => window.__fbMock.config?.projectId)).toBe('fuyuu-study-sync');
        await page.locator('#btn-cloud-google').click();
        await setupVaultIfNeeded(page);

        // 1. Timer ticks (default 2-min throttle) must NOT fire a setDoc after 3s
        const writesAfterSignIn = await page.evaluate(() => window.__fbMock.writes.length);
        await page.evaluate(() => {
            window.WorkApp.store.addWorkSeconds(10);
            window.WorkApp.store.addWorkSeconds(10);
        });
        await page.waitForTimeout(3000);
        const writesAfterTick = await page.evaluate(() => window.__fbMock.writes.length);
        expect(writesAfterTick).toBe(writesAfterSignIn);

        // 2. visibilitychange (hidden) flushes pending dirty timer write immediately
        await page.evaluate(() => {
            Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
            document.dispatchEvent(new Event('visibilitychange'));
        });
        await expect.poll(() => page.evaluate(() => window.__fbMock.writes.length), { timeout: 3000 }).toBe(writesAfterSignIn + 1);
        await page.evaluate(() => {
            Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
        });

        // 3. Firestore resource-exhausted error shows inline feedback without getting stuck
        await page.evaluate(() => {
            window.__fbMock.nextGetDocError = 'resource-exhausted';
        });
        await page.locator('#btn-cloud-sync-now').click();
        await expect(page.locator('#cloud-status-badge')).toHaveClass(/is-error/);
        await expect(page.locator('#cloud-feedback')).toContainText(/quota/i);

        // 4. Firestore permission-denied error shows inline feedback
        await page.evaluate(() => {
            window.WorkApp.cloudSync._resetManualSyncLimiterForTest();
            window.__fbMock.nextGetDocError = 'permission-denied';
        });
        await page.locator('#btn-cloud-sync-now').click();
        await expect(page.locator('#cloud-status-badge')).toHaveClass(/is-error/);
        await expect(page.locator('#cloud-feedback')).toContainText('Firestore');

        // 5. In-flight getDoc + sign-out race: signing out mid-pull must NOT apply stale remote data
        await page.evaluate(() => {
            window.WorkApp.cloudSync._resetManualSyncLimiterForTest();
            window.__fbMock.remoteDoc = {
                ...window.__fbMock.remoteDoc,
                notes: [
                    {
                        id: 'stale-ghost',
                        text: 'Should never appear after sign-out',
                        done: false,
                        color: 'rose',
                        priority: 1,
                        x: 50,
                        y: 50,
                        zIndex: 10,
                        tilt: 0,
                        createdAt: Date.now(),
                        updatedAt: Date.now()
                    }
                ]
            };
            window.__fbMock.holdGetDoc = true;
            window.WorkApp.cloudSync.syncNow('manual');
        });
        await page.waitForTimeout(100);
        await page.locator('#btn-cloud-signout').click();
        await expect(page.locator('#cloud-signed-out')).toBeVisible();
        await page.evaluate(() => {
            window.__fbMock.holdGetDoc = false;
            window.__fbMock.releaseGetDoc?.();
        });
        await page.waitForTimeout(200);
        const noteIdsAfterRace = await page.evaluate(() => window.WorkApp.store.state.notes.map((n) => n.id));
        expect(noteIdsAfterRace).not.toContain('stale-ghost');

        // 6. Ad-blocker/offline SDK abort degrades cleanly without crashing
        await page.route('**/lib/firebase/firebase-*.js', (route) => route.abort());
        const freshPage = await page.context().newPage();
        await freshPage.route('**/lib/firebase/firebase-*.js', (route) => route.abort());
        await freshPage.goto('/');
        await freshPage.locator('#btn-open-settings').click();
        await expect.poll(() => freshPage.evaluate(() => window.WorkApp.cloudSync.loadSdk())).toBeNull();
        await freshPage.close();

        const health = await mon.assertClean();
        expect(health.pageErrors).toEqual([]);
        expect(health.cspViolations).toEqual([]);
    });

    test('C1: shared-origin Auth session does NOT auto-sync before explicit opt-in; explicit sign-in syncs even when UID is unchanged', async ({ page }) => {
        const mon = attachStrictMonitors(page);
        const mock = buildFirebaseMockRoutes();
        await mock.install(page);

        // Pre-seed shared-origin Auth session (as if user signed into AnkiCreator first)
        await page.addInitScript(() => {
            window.__fbMock.currentUser = {
                uid: 'uid-test-123',
                email: 'student@example.com',
                providerData: [{ providerId: 'google.com' }]
            };
            window.__fbMock.skipAuthRefireOnSameUid = true;
        });

        await page.goto('/');
        await page.locator('#btn-open-settings').click();
        await expect.poll(() => page.evaluate(() => window.__fbMock.authListeners.length)).toBe(1);
        await page.waitForTimeout(300);

        // MUST NOT silently auto-enable or read/write Firestore
        const beforeOptIn = await page.evaluate(() => ({
            reads: window.__fbMock.reads,
            writes: window.__fbMock.writes.length,
            flag: localStorage.getItem('focusboard_cloud_sync_enabled_v1')
        }));
        expect(beforeOptIn.reads).toBe(0);
        expect(beforeOptIn.writes).toBe(0);
        expect(beforeOptIn.flag).toBeNull();
        await expect(page.locator('#cloud-signed-out')).toBeVisible();
        await expect(page.locator('#cloud-signed-in')).toBeHidden();

        // Explicit click on Google Sign-In opts in & syncs even though onAuthStateChanged does NOT re-fire for same UID
        await page.locator('#btn-cloud-google').click();
        await expect(page.locator('#cloud-signed-in')).toBeVisible();
        await setupVaultIfNeeded(page);
        const afterOptIn = await page.evaluate(() => ({
            reads: window.__fbMock.reads,
            writes: window.__fbMock.writes.length,
            flag: localStorage.getItem('focusboard_cloud_sync_enabled_v1')
        }));
        expect(afterOptIn.reads).toBe(1);
        expect(afterOptIn.writes).toBe(1);
        expect(afterOptIn.flag).toBe('1');

        const health = await mon.assertClean();
        expect(health.pageErrors).toEqual([]);
        expect(health.cspViolations).toEqual([]);
    });

    test('H4: cross-app sign-out (onAuthStateChanged(null)) clears flag, purges IDB vault, cancels pending push, resets lastPullAt, and keeps local data', async ({ page }) => {
        const mon = attachStrictMonitors(page);
        const mock = buildFirebaseMockRoutes();
        await mock.install(page);

        await page.goto('/');
        await page.locator('#btn-add-note').click();
        await page.locator('.post-it').last().locator('textarea').fill('Keep me safe');
        await page.locator('#btn-open-settings').click();
        await expect.poll(() => page.evaluate(() => window.__fbMock.config?.projectId)).toBe('fuyuu-study-sync');
        await page.locator('#btn-cloud-google').click();
        await expect(page.locator('#cloud-signed-in')).toBeVisible();
        await setupVaultIfNeeded(page);

        const writesBefore = await page.evaluate(() => window.__fbMock.writes.length);
        // Schedule a pending write, then simulate sibling app calling signOut()
        await page.evaluate(() => {
            window.WorkApp.cloudSync.schedulePush();
            window.__fbMock.currentUser = null;
            window.__fbMock.authListeners.forEach((cb) => cb(null));
        });
        await expect(page.locator('#cloud-signed-out')).toBeVisible();
        await page.waitForTimeout(2800);

        const afterCrossSignOut = await page.evaluate(async () => ({
            flag: localStorage.getItem('focusboard_cloud_sync_enabled_v1'),
            writes: window.__fbMock.writes.length,
            noteTexts: window.WorkApp.store.state.notes.map((n) => n.text),
            idbVaultCleared: (await window.WorkApp.cloudCrypto.loadLocalVault('uid-test-123')) === null
        }));
        expect(afterCrossSignOut.flag).toBeNull();
        expect(afterCrossSignOut.writes).toBe(writesBefore);
        expect(afterCrossSignOut.noteTexts).toContain('Keep me safe');
        expect(afterCrossSignOut.idbVaultCleared).toBe(true);

        // Re-auth later in the same session still triggers initial pull (lastPullAt was reset)
        const readsBefore = await page.evaluate(() => window.__fbMock.reads);
        await page.locator('#btn-cloud-google').click();
        await expect.poll(() => page.evaluate(() => window.__fbMock.reads)).toBeGreaterThan(readsBefore);

        const health = await mon.assertClean();
        expect(health.pageErrors).toEqual([]);
        expect(health.cspViolations).toEqual([]);
    });

    test('H1: background pull reconciles in-place without losing focused note caret, handlers, or Polaroid blob URL', async ({ page }) => {
        const mon = attachStrictMonitors(page);
        const now = Date.now();
        const { createTestPng } = require('./helpers');
        const mock = buildFirebaseMockRoutes();
        await mock.install(page);

        await page.goto('/');
        await page.evaluate((nowVal) => {
            window.WorkApp.store.state.notes = [
                { id: 'focus-note', text: 'Hello world', done: false, color: 'yellow', priority: 2, x: 40, y: 40, zIndex: 10, tilt: 0, createdAt: nowVal - 5000, updatedAt: nowVal - 1000 }
            ];
            window.WorkApp.whiteboard.syncFromStore();
        }, now);
        await page.locator('#photo-file-input').setInputFiles({
            name: 'stay-mounted.png',
            mimeType: 'image/png',
            buffer: createTestPng(80, 60)
        });
        await expect(page.locator('.media-note.is-photo .media-img')).toHaveCount(1);
        await expect.poll(() => page.locator('.media-note.is-photo .media-img').getAttribute('src')).toMatch(/^blob:/);
        const originalBlobSrc = await page.locator('.media-note.is-photo .media-img').getAttribute('src');

        await page.locator('#btn-open-settings').click();
        await expect.poll(() => page.evaluate(() => window.__fbMock.config?.projectId)).toBe('fuyuu-study-sync');
        await page.locator('#btn-cloud-google').click();
        await setupVaultIfNeeded(page);
        await page.keyboard.press('Escape');

        // Focus note textarea with caret at index 5 and prepare an encrypted remote doc with a new note + updated remote text for focus-note
        const textarea = page.locator('.post-it[data-id="focus-note"] textarea');
        await textarea.focus();
        await textarea.evaluate((el) => el.setSelectionRange(5, 5));

        await page.evaluate(async () => {
            const vault = await window.WorkApp.cloudCrypto.loadLocalVault('uid-test-123');
            const plain = {
                ...window.WorkApp.cloudSync.buildLocalPayload(),
                notes: [
                    { id: 'focus-note', text: 'REMOTE OVERWRITE ATTEMPT', done: false, color: 'yellow', priority: 2, x: 40, y: 40, zIndex: 10, tilt: 0, createdAt: Date.now() - 5000, updatedAt: Date.now() + 1000 },
                    { id: 'second-remote', text: 'Arrived in background', done: false, color: 'green', priority: 1, x: 300, y: 60, zIndex: 12, tilt: 0, createdAt: Date.now() - 1000, updatedAt: Date.now() }
                ]
            };
            window.__fbMock.remoteDoc = await window.WorkApp.cloudCrypto.encryptPayload('uid-test-123', vault, plain);
        });

        await page.evaluate(() => window.WorkApp.cloudSync.syncNow('focus'));
        await expect(page.locator('.post-it[data-id="second-remote"]')).toBeVisible();

        const check = await page.evaluate(() => {
            const ta = document.querySelector('.post-it[data-id="focus-note"] textarea');
            const img = document.querySelector('.media-note.is-photo .media-img');
            return {
                isFocused: document.activeElement === ta,
                value: ta?.value,
                caret: ta?.selectionStart,
                blobSrc: img?.getAttribute('src')
            };
        });
        expect(check.isFocused).toBe(true);
        expect(check.value).toBe('Hello world');
        expect(check.caret).toBe(5);
        expect(check.blobSrc).toBe(originalBlobSrc);

        // Ensure event handler still mutates the live state.notes entry after merge (no stale closure)
        await page.locator('.post-it[data-id="focus-note"] .prio-badge').click();
        const updatedPrio = await page.evaluate(() => window.WorkApp.store.state.notes.find((n) => n.id === 'focus-note')?.priority);
        expect(updatedPrio).toBe(3);

        const health = await mon.assertClean();
        expect(health.pageErrors).toEqual([]);
        expect(health.cspViolations).toEqual([]);
    });

    test('H5, M7, M6, L4, M3, M8: clock-skew clamp, caps, subject color/recreate, pull dedupe, key-order diff, pagehide flush, visible 800 KB notice', async ({ page }) => {
        const mon = attachStrictMonitors(page);
        const mock = buildFirebaseMockRoutes();
        await mock.install(page);
        await page.goto('/');

        // H5 & M7 unit checks
        const unit = await page.evaluate(() => {
            const cs = window.WorkApp.cloudSync;
            const tNow = 1_800_000_000_000;
            const dayMs = 24 * 60 * 60 * 1000;

            const hugeTombstones = {};
            for (let i = 0; i < 1200; i++) hugeTombstones[`t-${i}`] = tNow - i;
            hugeTombstones['future-t'] = tNow + 99 * dayMs;

            const hugeHistory = {};
            for (let i = 0; i < 1700; i++) {
                const d = new Date(tNow - i * dayMs);
                const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
                hugeHistory[key] = 600;
            }

            const sanitized = cs.sanitizeCloudPayload({
                tombstones: hugeTombstones,
                history: hugeHistory,
                subjectTombstones: { 'future-s': tNow + 99 * dayMs }
            }, tNow);

            const mergedSubj = cs.mergeCloudState(
                {
                    subjects: [
                        { id: 's-color', name: 'Math', color: '#3E6B52', updatedAt: tNow - 5000 },
                        { id: 's-recreate', name: 'Chem', color: '#8B5E83', updatedAt: tNow - 500 }
                    ],
                    subjectTombstones: {}
                },
                {
                    subjects: [
                        { id: 's-color', name: 'Math', color: '#C46A3B', updatedAt: tNow - 1000 }
                    ],
                    subjectTombstones: {
                        's-recreate': tNow - 3000
                    }
                },
                tNow
            );

            // L4 key-order-independent canonical diff
            const diffSame = cs.canonicalizeForDiff({
                notes: [{ id: 'a', text: '1' }, { id: 'b', text: '2' }],
                tombstones: { x: 1, y: 2 },
                history: { '2026-12-01': 10, '2026-12-02': 20 },
                subjects: [],
                subjectTombstones: {},
                historyBySubject: {},
                preferences: { lang: 'en', theme: 'cork' }
            }) === cs.canonicalizeForDiff({
                notes: [{ text: '2', id: 'b' }, { text: '1', id: 'a' }],
                tombstones: { y: 2, x: 1 },
                history: { '2026-12-02': 20, '2026-12-01': 10 },
                subjects: [],
                subjectTombstones: {},
                historyBySubject: {},
                preferences: { theme: 'cork', lang: 'en' }
            });

            return {
                futureNoteTs: sanitized.tombstones['future-t'],
                futureSubjTs: sanitized.subjectTombstones['future-s'],
                maxAllowedFuture: tNow + 5 * 60 * 1000,
                tombstoneCount: Object.keys(sanitized.tombstones).length,
                historyCount: Object.keys(sanitized.history).length,
                updatedColor: mergedSubj.subjects.find((s) => s.id === 's-color')?.color,
                recreatedPresent: mergedSubj.subjects.some((s) => s.id === 's-recreate'),
                recreateTombstone: mergedSubj.subjectTombstones['s-recreate'],
                diffSame
            };
        });

        expect(unit.futureNoteTs).toBeLessThanOrEqual(unit.maxAllowedFuture);
        expect(unit.futureSubjTs).toBeLessThanOrEqual(unit.maxAllowedFuture);
        expect(unit.tombstoneCount).toBe(1000);
        expect(unit.historyCount).toBe(1500);
        expect(unit.updatedColor).toBe('#C46A3B');
        expect(unit.recreatedPresent).toBe(true);
        expect(unit.recreateTombstone).toBeUndefined();
        expect(unit.diffSame).toBe(true);

        // Sign in, verify L4 (0 extra write for reordered remote doc) and M6 (concurrent syncNow deduped to 1 read)
        await page.locator('#btn-open-settings').click();
        await expect.poll(() => page.evaluate(() => window.__fbMock.config?.projectId)).toBe('fuyuu-study-sync');
        await page.locator('#btn-cloud-google').click();
        await setupVaultIfNeeded(page);

        const countsBefore = await page.evaluate(() => ({
            reads: window.__fbMock.reads,
            writes: window.__fbMock.writes.length
        }));
        await page.evaluate(async () => {
            await Promise.all([
                window.WorkApp.cloudSync.syncNow('manual'),
                window.WorkApp.cloudSync.syncNow('focus')
            ]);
        });
        const countsAfter = await page.evaluate(() => ({
            reads: window.__fbMock.reads,
            writes: window.__fbMock.writes.length
        }));
        expect(countsAfter.reads - countsBefore.reads).toBe(1);
        expect(countsAfter.writes).toBe(countsBefore.writes);

        // M3: pagehide flushes pending dirty state immediately
        await page.keyboard.press('Escape');
        await page.evaluate(() => {
            window.WorkApp.store.addWorkSeconds(10);
            window.dispatchEvent(new Event('pagehide'));
        });
        await expect.poll(() => page.evaluate(() => window.__fbMock.writes.length)).toBe(countsAfter.writes + 1);

        // M8: background >800 KB encrypted envelope failure surfaces visible toast outside Settings
        await page.evaluate(async () => {
            const makeNoise = (seed, len) => {
                let s = seed >>> 0;
                let out = '';
                for (let i = 0; i < len; i++) {
                    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
                    out += String.fromCharCode(33 + (s % 90));
                }
                return out;
            };
            window.WorkApp.store.state.notes = Array.from({ length: 260 }, (_, i) => ({
                id: `bg-huge-${i}`,
                text: makeNoise(i + 101, 3800),
                done: false,
                color: 'yellow',
                priority: 2,
                x: 40,
                y: 40,
                zIndex: 10,
                tilt: 0,
                createdAt: Date.now(),
                updatedAt: Date.now()
            }));
            await window.WorkApp.cloudSync.pushNow();
        });
        await expect(page.locator('#undo-toast')).toBeVisible();
        await expect(page.locator('#undo-toast')).toContainText('800');

        const health = await mon.assertClean();
        expect(health.pageErrors).toEqual([]);
        expect(health.cspViolations).toEqual([]);
    });

    test('S2 & S3: cancels armed debounce timer after syncNow and stores media as Uint8Array with legacy Blob fallback', async ({ page }) => {
        const mon = attachStrictMonitors(page);
        const mock = buildFirebaseMockRoutes();
        await mock.install(page);

        await page.goto('/');
        await page.locator('#btn-open-settings').click();
        await expect.poll(() => page.evaluate(() => window.__fbMock.config?.projectId)).toBe('fuyuu-study-sync');
        await page.locator('#btn-cloud-google').click();
        await setupVaultIfNeeded(page);

        // S2: schedule a 2.5s push, then immediately syncNow(), then wait past debounce
        const writesAfterSync = await page.evaluate(async () => {
            window.WorkApp.cloudSync.schedulePush();
            await window.WorkApp.cloudSync.syncNow('manual');
            return window.__fbMock.writes.length;
        });
        await page.waitForTimeout(3200);
        const writesAfterWait = await page.evaluate(() => window.__fbMock.writes.length);
        expect(writesAfterWait).toBe(writesAfterSync);

        // S3: media-store stores Uint8Array + mime and reads both new & legacy Blob records
        const mediaCheck = await page.evaluate(async () => {
            const bytes = new Uint8Array([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 1, 2, 3, 4]);
            const inputBlob = new Blob([bytes], { type: 'image/png' });
            await window.WorkApp.mediaStore.putBlob('s3-new', inputBlob);

            // Inspect raw IndexedDB record directly
            const rawRecord = await new Promise((resolve, reject) => {
                const req = indexedDB.open('focusboard_media_v1', 1);
                req.onsuccess = () => {
                    const db = req.result;
                    const tx = db.transaction('blobs', 'readonly');
                    const getReq = tx.objectStore('blobs').get('s3-new');
                    getReq.onsuccess = () => resolve(getReq.result);
                    getReq.onerror = () => reject(getReq.error);
                };
                req.onerror = () => reject(req.error);
            });

            const readBack = await window.WorkApp.mediaStore.getBlob('s3-new');
            const readBackBytes = readBack ? Array.from(new Uint8Array(await readBack.arrayBuffer())) : [];

            // Insert legacy Blob record directly (if browser supports it) and confirm backward-compat read
            let legacyReadOk = true;
            try {
                await new Promise((resolve, reject) => {
                    const req = indexedDB.open('focusboard_media_v1', 1);
                    req.onsuccess = () => {
                        const db = req.result;
                        const tx = db.transaction('blobs', 'readwrite');
                        tx.objectStore('blobs').put({ id: 's3-legacy', blob: inputBlob, updatedAt: Date.now() });
                        tx.oncomplete = () => resolve();
                        tx.onerror = () => reject(tx.error);
                    };
                    req.onerror = () => reject(req.error);
                });
                const legacyBlob = await window.WorkApp.mediaStore.getBlob('s3-legacy');
                const legacyBytes = legacyBlob ? Array.from(new Uint8Array(await legacyBlob.arrayBuffer())) : [];
                legacyReadOk = legacyBlob?.type === 'image/png' && legacyBytes.length === bytes.length;
            } catch {
                // WebKit may reject raw Blob put directly — that's the exact bug S3 fixed
                legacyReadOk = true;
            }

            await window.WorkApp.mediaStore.deleteBlob('s3-new');
            await window.WorkApp.mediaStore.deleteBlob('s3-legacy');

            return {
                isUint8: rawRecord?.data instanceof Uint8Array,
                mime: rawRecord?.mime,
                hasLegacyBlobField: Boolean(rawRecord && 'blob' in rawRecord),
                readBackType: readBack?.type,
                bytesMatch: readBackBytes.length === bytes.length && readBackBytes.every((v, i) => v === bytes[i]),
                legacyReadOk
            };
        });

        expect(mediaCheck.isUint8).toBe(true);
        expect(mediaCheck.mime).toBe('image/png');
        expect(mediaCheck.hasLegacyBlobField).toBe(false);
        expect(mediaCheck.readBackType).toBe('image/png');
        expect(mediaCheck.bytesMatch).toBe(true);
        expect(mediaCheck.legacyReadOk).toBe(true);

        const health = await mon.assertClean();
        expect(health.pageErrors).toEqual([]);
        expect(health.cspViolations).toEqual([]);
    });

    test('E2EE full lifecycle: autofill semantics, recovery key, reset, and GDPR delete (per-app + account with re-auth)', async ({ page }) => {
        test.setTimeout(60000);
        const mon = attachStrictMonitors(page);
        const mock = buildFirebaseMockRoutes();
        await mock.install(page);

        await page.goto('/');
        await page.locator('#btn-add-note').click();
        await page.locator('.post-it').last().locator('textarea').fill('Top secret study note');

        await page.locator('#btn-open-settings').click();
        await expect.poll(() => page.evaluate(() => window.__fbMock.config?.projectId)).toBe('fuyuu-study-sync');
        await page.locator('#btn-cloud-google').click();
        await expect(page.locator('#cloud-e2ee-setup-form')).toBeVisible();
        // Only setup panel visible; status says Setup required; Sync now hidden
        await expect(page.locator('#cloud-status-text')).toHaveText(/Setup required|Configuration requise/i);
        await expect(page.locator('#btn-cloud-sync-now')).toBeHidden();
        await expect(page.locator('#cloud-e2ee-unlock-form')).toBeHidden();
        await expect(page.locator('#cloud-e2ee-recovery-form')).toBeHidden();
        await expect(page.locator('#cloud-e2ee-reset-form')).toBeHidden();
        await expect(page.locator('#cloud-e2ee-recovery-card')).toBeHidden();
        await expect(page.locator('#cloud-delete-data-confirm')).toBeHidden();
        await expect(page.locator('#cloud-delete-account-confirm')).toBeHidden();

        // 1. Verify password-manager autofill attributes & Show/Hide toggle
        const autofillMeta = await page.evaluate(() => {
            const form = document.getElementById('cloud-e2ee-setup-form');
            const user = document.getElementById('cloud-e2ee-setup-username');
            const pass = document.getElementById('cloud-e2ee-setup-pass');
            const unlockUser = document.getElementById('cloud-e2ee-unlock-username');
            const unlockPass = document.getElementById('cloud-e2ee-unlock-pass');
            return {
                method: form?.getAttribute('method'),
                userAuto: user?.getAttribute('autocomplete'),
                userVal: user?.value,
                passAuto: pass?.getAttribute('autocomplete'),
                unlockUserAuto: unlockUser?.getAttribute('autocomplete'),
                unlockPassAuto: unlockPass?.getAttribute('autocomplete')
            };
        });
        expect(autofillMeta.method).toBe('post');
        expect(autofillMeta.userAuto).toBe('username');
        expect(autofillMeta.userVal).toBe('FocusBoard — student@example.com');
        expect(autofillMeta.passAuto).toBe('new-password');
        expect(autofillMeta.unlockUserAuto).toBe('username');
        expect(autofillMeta.unlockPassAuto).toBe('current-password');

        const toggleBtn = page.locator('#cloud-e2ee-setup-form .cloud-e2ee-toggle-pass');
        await toggleBtn.click();
        await expect(page.locator('#cloud-e2ee-setup-pass')).toHaveAttribute('type', 'text');
        await expect(toggleBtn).toHaveAttribute('aria-pressed', 'true');
        await toggleBtn.click();
        await expect(page.locator('#cloud-e2ee-setup-pass')).toHaveAttribute('type', 'password');

        // 2. Setup vault & capture one-time Recovery Key
        await page.locator('#cloud-e2ee-setup-pass').fill('MyFirstPass!2026');
        await page.locator('#btn-cloud-e2ee-setup-submit').click();
        await expect(page.locator('#cloud-e2ee-recovery-card')).toBeVisible();
        await expect(page.locator('#cloud-e2ee-setup-form')).toBeHidden();
        await expect(page.locator('#cloud-e2ee-unlock-form')).toBeHidden();
        await expect(page.locator('#cloud-e2ee-recovery-form')).toBeHidden();
        await expect(page.locator('#cloud-e2ee-reset-form')).toBeHidden();
        await expect(page.locator('#btn-cloud-sync-now')).toBeVisible();
        await expect(page.locator('#cloud-status-text')).toHaveText(/Synced|Synchronisé/);
        await expect(page.locator('#cloud-feedback')).toBeHidden();
        const recoveryKey = (await page.locator('#cloud-e2ee-rk-value').textContent()).trim();
        expect(recoveryKey).toMatch(/^[A-Z0-9]{4}(-[A-Z0-9]{4}){5}$/);
        await page.locator('#btn-cloud-e2ee-rk-done').click();
        await expect(page.locator('#cloud-e2ee-recovery-card')).toBeHidden();

        // Verify Firestore doc is ciphertext only
        const remoteCipher = await page.evaluate(() => JSON.stringify(window.__fbMock.remoteDoc));
        expect(remoteCipher).not.toContain('Top secret study note');
        expect(remoteCipher).toContain('"encrypted":true');

        // 3. Sign out (clears IDB key), sign in again -> requires passphrase unlock
        await page.locator('#btn-cloud-signout').click();
        await expect(page.locator('#cloud-signed-out')).toBeVisible();
        await page.locator('#btn-cloud-google').click();
        await expect(page.locator('#cloud-e2ee-unlock-form')).toBeVisible();
        await expect(page.locator('#cloud-status-text')).toHaveText(/Vault locked|Coffre verrouillé/i);
        await expect(page.locator('#btn-cloud-sync-now')).toBeHidden();
        await expect(page.locator('#cloud-e2ee-setup-form')).toBeHidden();
        await expect(page.locator('#cloud-e2ee-recovery-form')).toBeHidden();
        await expect(page.locator('#cloud-e2ee-reset-form')).toBeHidden();
        await expect(page.locator('#cloud-e2ee-recovery-card')).toBeHidden();
        const writesBeforeBad = await page.evaluate(() => window.__fbMock.writes.length);
        await page.locator('#cloud-e2ee-unlock-pass').fill('WrongPass-1234');
        await page.locator('#btn-cloud-e2ee-unlock-submit').click();
        await expect(page.locator('#cloud-e2ee-unlock-pass')).toHaveAttribute('aria-invalid', 'true');
        await expect(page.locator('#cloud-feedback')).toBeVisible();
        const fbBox = await page.locator('#cloud-feedback').boundingBox();
        const unlockBox = await page.locator('#cloud-e2ee-unlock-form').boundingBox();
        const gdprBox = await page.locator('#cloud-danger-zone').boundingBox();
        expect(fbBox.y).toBeLessThan(unlockBox.y);
        expect(fbBox.y).toBeLessThan(gdprBox.y);
        expect(await page.evaluate(() => window.__fbMock.writes.length)).toBe(writesBeforeBad);

        // 4. Recover with Recovery Key & set new passphrase
        await page.locator('#btn-cloud-e2ee-use-recovery').click();
        await expect(page.locator('#cloud-e2ee-recovery-form')).toBeVisible();
        await expect(page.locator('#cloud-e2ee-setup-form')).toBeHidden();
        await expect(page.locator('#cloud-e2ee-unlock-form')).toBeHidden();
        await expect(page.locator('#cloud-e2ee-reset-form')).toBeHidden();
        await expect(page.locator('#cloud-e2ee-recovery-card')).toBeHidden();
        await page.locator('#cloud-e2ee-recovery-key-input').fill(recoveryKey);
        await page.locator('#cloud-e2ee-recovery-new-pass').fill('NewRecovered!2026');
        const keyIdBeforeRecover = await page.evaluate(() => window.__fbMock.remoteDoc?.keyId);
        await page.locator('#btn-cloud-e2ee-recovery-submit').click();
        await expect(page.locator('#cloud-status-text')).toHaveText(/Synced|Synchronisé/);
        // S-04: Recovery rotates DEK, keyId, and recovery key
        await expect(page.locator('#cloud-e2ee-recovery-card')).toBeVisible();
        const rotatedRecoveryKey = (await page.locator('#cloud-e2ee-rk-value').textContent()).trim();
        expect(rotatedRecoveryKey).toMatch(/^[A-Z0-9]{4}(-[A-Z0-9]{4}){5}$/);
        expect(rotatedRecoveryKey).not.toBe(recoveryKey);
        const keyIdAfterRecover = await page.evaluate(() => window.__fbMock.remoteDoc?.keyId);
        expect(keyIdAfterRecover).not.toBe(keyIdBeforeRecover);
        await page.locator('#btn-cloud-e2ee-rk-done').click();

        // Sign out & verify old passphrase fails while new passphrase unlocks
        await page.locator('#btn-cloud-signout').click();
        await page.locator('#btn-cloud-google').click();
        await expect(page.locator('#cloud-e2ee-unlock-form')).toBeVisible();
        await page.locator('#cloud-e2ee-unlock-pass').fill('MyFirstPass!2026');
        await page.locator('#btn-cloud-e2ee-unlock-submit').click();
        await expect(page.locator('#cloud-e2ee-unlock-pass')).toHaveAttribute('aria-invalid', 'true');
        await page.locator('#cloud-e2ee-unlock-pass').fill('NewRecovered!2026');
        await page.locator('#btn-cloud-e2ee-unlock-submit').click();
        await expect(page.locator('#cloud-status-text')).toHaveText(/Synced|Synchronisé/);

        // 5. GDPR Delete this app's cloud data
        await page.locator('#cloud-danger-zone summary').click();
        await page.locator('#btn-cloud-delete-data').click();
        await page.locator('#btn-cloud-delete-data-yes').click();
        await expect(page.locator('#cloud-signed-out')).toBeVisible();
        const afterDataDel = await page.evaluate(() => ({
            deletedPaths: window.__fbMock.deletedPaths,
            noteCount: window.WorkApp.store.state.notes.length
        }));
        expect(afterDataDel.deletedPaths).toContain('users/uid-test-123/apps/focusboard');
        expect(afterDataDel.noteCount).toBeGreaterThanOrEqual(1);

        // 6. GDPR Delete entire account MUST require re-auth BEFORE deleting any Firestore doc (S-05)
        await page.locator('#btn-cloud-google').click();
        await setupVaultIfNeeded(page, 'FinalPass!2026');
        await page.locator('#btn-cloud-e2ee-rk-done').click();
        await page.evaluate(() => {
            window.__fbMock.deletedPaths = [];
            window.__fbMock.nextDeleteUserError = null;
        });
        await page.locator('#cloud-danger-zone summary').click();
        await page.locator('#btn-cloud-delete-account').click();
        await page.locator('#btn-cloud-delete-account-yes').click();
        await expect(page.locator('#btn-cloud-delete-reauth')).toBeVisible();
        const beforeReauthDel = await page.evaluate(() => ({
            deletedPaths: window.__fbMock.deletedPaths,
            deletedUsers: window.__fbMock.deletedUsers,
            reauthCalls: window.__fbMock.reauthCalls
        }));
        expect(beforeReauthDel.deletedPaths).toEqual([]);
        expect(beforeReauthDel.deletedUsers).toBe(0);
        expect(beforeReauthDel.reauthCalls).toBe(0);

        await page.locator('#btn-cloud-delete-reauth').click();
        await expect(page.locator('#cloud-signed-out')).toBeVisible();

        const afterAcctDel = await page.evaluate(() => ({
            deletedPaths: window.__fbMock.deletedPaths,
            deletedUsers: window.__fbMock.deletedUsers,
            reauthCalls: window.__fbMock.reauthCalls,
            noteCount: window.WorkApp.store.state.notes.length
        }));
        expect(afterAcctDel.deletedPaths).toContain('users/uid-test-123/apps/focusboard');
        expect(afterAcctDel.deletedPaths).toContain('users/uid-test-123/apps/ankicreator');
        expect(afterAcctDel.deletedUsers).toBe(1);
        expect(afterAcctDel.reauthCalls).toBe(1);
        expect(afterAcctDel.noteCount).toBeGreaterThanOrEqual(1);

        const health = await mon.assertClean();
        expect(health.pageErrors).toEqual([]);
        expect(health.cspViolations).toEqual([]);
    });

    test('manual Sync now enforces 5s cooldown and cached lockout after >5 syncs', async ({ page }) => {
        const mon = attachStrictMonitors(page);
        const mock = buildFirebaseMockRoutes();
        await mock.install(page);

        await page.goto('/');
        await page.locator('#btn-open-settings').click();
        await expect.poll(() => page.evaluate(() => window.__fbMock.config?.projectId)).toBe('fuyuu-study-sync');
        await page.locator('#btn-cloud-google').click();
        await expect(page.locator('#cloud-signed-in')).toBeVisible();
        await setupVaultIfNeeded(page, 'LimitPass!2026');

        const readsBefore = await page.evaluate(() => window.__fbMock.reads);
        await page.locator('#btn-cloud-sync-now').click();
        await expect.poll(() => page.evaluate(() => window.__fbMock.reads)).toBe(readsBefore + 1);
        await expect(page.locator('#btn-cloud-sync-now')).toBeDisabled();
        await expect(page.locator('#btn-cloud-sync-now')).toContainText(/\(\d+s\)/);

        // Immediate programmatic call during 5s cooldown must NOT touch Firestore
        await page.evaluate(() => window.WorkApp.cloudSync.syncNow('manual'));
        expect(await page.evaluate(() => window.__fbMock.reads)).toBe(readsBefore + 1);

        // Simulate 5 recent manual syncs in localStorage (cooldown expired) -> 6th attempt triggers cached lockout
        await page.evaluate(() => {
            const now = Date.now();
            localStorage.setItem('focusboard_cloud_manual_sync_limit_v1', JSON.stringify({
                timestamps: [now - 25000, now - 20000, now - 15000, now - 10000, now - 6000],
                cooldownUntil: 0,
                lockoutUntil: 0
            }));
            return window.WorkApp.cloudSync.syncNow('manual');
        });
        expect(await page.evaluate(() => window.__fbMock.reads)).toBe(readsBefore + 1);
        await expect(page.locator('#btn-cloud-sync-now')).toBeDisabled();
        await expect(page.locator('#cloud-feedback')).toContainText(/Trop de synchronisations manuelles|Too many manual syncs/i);

        const persisted = await page.evaluate(() => JSON.parse(localStorage.getItem('focusboard_cloud_manual_sync_limit_v1') || '{}'));
        expect(persisted.lockoutUntil).toBeGreaterThan(Date.now() + 30000);

        const health = await mon.assertClean();
        expect(health.pageErrors).toEqual([]);
        expect(health.cspViolations).toEqual([]);
    });

    test('propagates manual history edits and deletions via historyOverrides during merge', async ({ page }) => {
        const mon = attachStrictMonitors(page);
        await page.goto('/');

        const merged = await page.evaluate(() => {
            const now = Date.now();
            const cs = window.WorkApp.cloudSync;
            const local = {
                schemaVersion: 1,
                updatedAt: now,
                notes: [],
                tombstones: {},
                subjects: [{ id: 's-phys', name: 'Physique', color: '#3E6B52', updatedAt: now }],
                subjectTombstones: {},
                history: {
                    '2026-12-30': 8100, // edited down from 74100
                    '2026-12-28': 1800  // unoverridden -> Math.max with remote (3600)
                },
                historyBySubject: {
                    '2026-12-30': { 's-phys': 8100 },
                    '2026-12-28': { 's-phys': 1800 }
                },
                historyOverrides: {
                    '2026-12-30': now,
                    '2026-12-29': now // deleted locally
                },
                preferences: { updatedAt: now }
            };
            const remote = {
                schemaVersion: 1,
                updatedAt: now - 5000,
                notes: [],
                tombstones: {},
                subjects: [{ id: 's-phys', name: 'Physique', color: '#3E6B52', updatedAt: now - 5000 }],
                subjectTombstones: {},
                history: {
                    '2026-12-30': 74100,
                    '2026-12-29': 85800,
                    '2026-12-28': 3600
                },
                historyBySubject: {
                    '2026-12-30': { 's-phys': 74100 },
                    '2026-12-29': { 's-phys': 85800 },
                    '2026-12-28': { 's-phys': 3600 }
                },
                historyOverrides: {},
                preferences: { updatedAt: now - 5000 }
            };
            return cs.mergeCloudState(local, remote, now);
        });

        expect(merged.history['2026-12-30']).toBe(8100);
        expect(merged.historyBySubject['2026-12-30']).toEqual({ 's-phys': 8100 });
        expect(merged.history).not.toHaveProperty('2026-12-29');
        expect(merged.historyBySubject).not.toHaveProperty('2026-12-29');
        expect(merged.history['2026-12-28']).toBe(3600);
        expect(merged.historyBySubject['2026-12-28']).toEqual({ 's-phys': 3600 });
        expect(merged.historyOverrides).toHaveProperty('2026-12-30');
        expect(merged.historyOverrides).toHaveProperty('2026-12-29');

        const health = await mon.assertClean();
        expect(health.pageErrors).toEqual([]);
        expect(health.cspViolations).toEqual([]);
    });

    test('Pass 1 security: hard-blocks v1 downgrade, auto-upgrades v2->v3, authenticates v3 metadata AAD, preserves vault on tamper, enforces strict validation & purges IDB on storage disable', async ({ page }) => {
        const mon = attachStrictMonitors(page);
        const mock = buildFirebaseMockRoutes();
        await mock.install(page);

        await page.goto('/');
        await page.locator('#btn-open-settings').click();
        await expect.poll(() => page.evaluate(() => window.__fbMock.config?.projectId)).toBe('fuyuu-study-sync');
        await page.locator('#btn-cloud-google').click();
        await setupVaultIfNeeded(page, 'FbSecPass!2026');
        await page.locator('#btn-cloud-e2ee-rk-done').click();

        // 1. S-01: Legacy v1 plaintext downgrade is hard-blocked
        const v1Check = await page.evaluate(async () => {
            const writesBefore = window.__fbMock.writes.length;
            window.__fbMock.remoteDoc = {
                schemaVersion: 1,
                updatedAt: Date.now(),
                notes: [{ id: 'evil-v1', text: 'Injected', updatedAt: Date.now() }],
                historyOverrides: { '2026-12-30': Date.now() }
            };
            const ok = await window.WorkApp.cloudSync.syncNow('focus');
            const vaultIntact = Boolean(await window.WorkApp.cloudCrypto.loadLocalVault('uid-test-123'));
            return {
                ok,
                writesDelta: window.__fbMock.writes.length - writesBefore,
                noteIds: window.WorkApp.store.state.notes.map((n) => n.id),
                vaultIntact
            };
        });
        expect(v1Check.ok).toBe(false);
        expect(v1Check.writesDelta).toBe(0);
        expect(v1Check.noteIds).not.toContain('evil-v1');
        expect(v1Check.vaultIntact).toBe(true);

        // 2. S-02: Tampered v3 envelope metadata fails AAD & preserves local vault + meta
        const tamperCheck = await page.evaluate(async () => {
            const vault = await window.WorkApp.cloudCrypto.loadLocalVault('uid-test-123');
            const cleanEnv = await window.WorkApp.cloudCrypto.encryptPayload('uid-test-123', vault, window.WorkApp.cloudSync.buildLocalPayload());
            const tampered = JSON.parse(JSON.stringify(cleanEnv));
            tampered.kdf.iterations = 600001;
            tampered.kdf.extraProp = 'bloat';
            window.__fbMock.remoteDoc = tampered;
            const ok = await window.WorkApp.cloudSync.syncNow('focus');
            const localAfter = await window.WorkApp.cloudCrypto.loadLocalVault('uid-test-123');
            return {
                ok,
                schemaVersion: cleanEnv.schemaVersion,
                topKeys: Object.keys(cleanEnv).sort(),
                vaultIntact: Boolean(localAfter),
                metaUnchanged: localAfter?.meta?.kdf?.iterations === 600000 && !('extraProp' in (localAfter?.meta?.kdf || {}))
            };
        });
        expect(tamperCheck.ok).toBe(false);
        expect(tamperCheck.schemaVersion).toBe(3);
        expect(tamperCheck.topKeys).toEqual(['app', 'encrypted', 'kdf', 'keyId', 'payload', 'recoveryKdf', 'schemaVersion', 'updatedAt', 'wrappedDekPass', 'wrappedDekRecovery']);
        expect(tamperCheck.vaultIntact).toBe(true);
        expect(tamperCheck.metaUnchanged).toBe(true);

        // 3. S-01/S-02: Seamless one-time auto-upgrade from genuine legacy v2 doc -> v3
        const v2Check = await page.evaluate(async () => {
            const uid = 'uid-test-123';
            const enc = new TextEncoder();
            const toB64 = (u8) => btoa(String.fromCharCode(...u8));
            const rand = (n) => crypto.getRandomValues(new Uint8Array(n));
            const rawDek = rand(32);
            const keyId = Array.from(rand(16), (b) => b.toString(16).padStart(2, '0')).join('');
            const passSalt = rand(16);
            const recSalt = rand(16);
            const derive = async (s, salt, it) => {
                const bk = await crypto.subtle.importKey('raw', enc.encode(s), 'PBKDF2', false, ['deriveKey']);
                return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: it, hash: 'SHA-256' }, bk, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
            };
            const v2DekAad = enc.encode(`${uid}:focusboard:dek:${keyId}`);
            const passKek = await derive('FbLegacyV2!2026', passSalt, 100000);
            const recKek = await derive('ABCD1234EFGH5678JKMN9012', recSalt, 100000);
            const wrap = async (kek) => {
                const iv = rand(12);
                const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: v2DekAad }, kek, rawDek));
                return { iv: toB64(iv), ct: toB64(ct) };
            };
            const dekKey = await crypto.subtle.importKey('raw', rawDek, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
            const pIv = rand(12);
            const plain = {
                schemaVersion: 1,
                updatedAt: Date.now() - 1000,
                notes: [{ id: 'from-v2-note', text: 'Migrated v2 note', done: false, color: 'yellow', priority: 2, x: 40, y: 40, zIndex: 10, tilt: 0, createdAt: Date.now() - 2000, updatedAt: Date.now() - 1000 }],
                tombstones: {},
                history: {},
                subjects: [],
                subjectTombstones: {},
                historyBySubject: {},
                preferences: { updatedAt: 1, dailyGoalHours: 4, theme: 'cork', mode: 'light', lang: 'en', activeSubjectId: '', timer: { mode: 'timer', presetMinutes: 25, countWork: true } }
            };
            const pCt = new Uint8Array(await crypto.subtle.encrypt(
                { name: 'AES-GCM', iv: pIv, additionalData: enc.encode(`${uid}:focusboard:payload:${keyId}:v2`) },
                dekKey,
                enc.encode(JSON.stringify(plain))
            ));
            window.__fbMock.remoteDoc = {
                schemaVersion: 2,
                encrypted: true,
                app: 'focusboard',
                keyId,
                updatedAt: Date.now(),
                kdf: { alg: 'PBKDF2-SHA256', iterations: 100000, salt: toB64(passSalt) },
                recoveryKdf: { alg: 'PBKDF2-SHA256', iterations: 100000, salt: toB64(recSalt) },
                wrappedDekPass: await wrap(passKek),
                wrappedDekRecovery: await wrap(recKek),
                payload: { alg: 'AES-256-GCM', encoding: 'json', iv: toB64(pIv), ct: toB64(pCt) }
            };
            await window.WorkApp.cloudSync.syncNow('focus');
            const unlocked = await window.WorkApp.cloudSync.unlockVault('FbLegacyV2!2026');
            return {
                unlocked,
                upgradedSchema: window.__fbMock.remoteDoc?.schemaVersion,
                noteIds: window.WorkApp.store.state.notes.map((n) => n.id)
            };
        });
        expect(v2Check.unlocked).toBe(true);
        expect(v2Check.upgradedSchema).toBe(3);
        expect(v2Check.noteIds).toContain('from-v2-note');

        // 4. F-04: Cross-tab storage disable purges IndexedDB vault
        await page.evaluate(() => window.WorkApp.cloudSync.handleStorageSyncFlag(null));
        await expect.poll(() => page.evaluate(async () => (await window.WorkApp.cloudCrypto.loadLocalVault('uid-test-123')) === null)).toBe(true);

        const health = await mon.assertClean();
        expect(health.pageErrors).toEqual([]);
        expect(health.cspViolations).toEqual([]);
    });
});
