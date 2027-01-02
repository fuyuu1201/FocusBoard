const { test, expect } = require('@playwright/test');
const { attachStrictMonitors } = require('./helpers');

test.describe('Focus Guard Modes (Off / Soft / Hard / Super Hard)', () => {
    test('defaults to Off, supports Soft mode 5-10 min slider, persistence, and check-in notifications when timer runs', async ({ page }) => {
        const mon = attachStrictMonitors(page);
        await page.clock.install();

        await page.addInitScript(() => {
            window.__sentNotifs = [];
            class FakeNotification {
                constructor(title, opts) {
                    window.__sentNotifs.push({ title, ...(opts || {}) });
                }
                close() {}
            }
            FakeNotification.permission = 'granted';
            FakeNotification.requestPermission = async () => 'granted';
            window.Notification = FakeNotification;
        });

        await page.goto('/');

        const card = page.locator('#focus-guard-card');
        const panel = page.locator('#focus-guard-panel');
        await expect(card).toHaveAttribute('data-focus-mode', 'off');
        await expect(panel).toHaveClass(/hidden/);

        // Switch to Soft mode while timer is idle -> shows paused status
        await page.locator('[data-focus-choice="soft"]').click();
        await expect(card).toHaveAttribute('data-focus-mode', 'soft');
        await expect(panel).toBeVisible();
        await expect(page.locator('#focus-hard-panel')).toHaveClass(/hidden/);
        await expect(page.locator('#focus-next-checkin')).toContainText('En pause');

        // Adjust slider to 8 min
        const slider = page.locator('#focus-interval-slider');
        await expect(slider).toHaveAttribute('min', '5');
        await expect(slider).toHaveAttribute('max', '10');
        await slider.fill('8');
        await slider.dispatchEvent('input');
        await slider.dispatchEvent('change');

        await expect(page.locator('#focus-interval-value')).toHaveText('Toutes les 8 min');
        await expect(slider).toHaveAttribute('aria-valuetext', 'Toutes les 8 min');

        // Start timer -> arms check-in loop
        await page.locator('#btn-timer-start').click();
        await expect(page.locator('#focus-next-checkin')).toContainText('Prochain rappel');

        // Advance clock by 8 minutes -> check-in notification + in-app banner
        await page.clock.fastForward(8 * 60 * 1000 + 1500);
        const notifs = await page.evaluate(() => window.__sentNotifs);
        expect(notifs.length).toBeGreaterThanOrEqual(1);
        expect(notifs[0].title).toContain('FocusBoard');
        await expect(page.locator('#focus-checkin-banner')).toBeVisible();

        // Acknowledge banner
        await page.locator('#btn-focus-checkin-ack').click();
        await expect(page.locator('#focus-checkin-banner')).toHaveClass(/hidden/);

        // Pause in Soft mode (no friction gate)
        await page.locator('#btn-timer-start').click();
        await expect(page.locator('#focus-next-checkin')).toContainText('En pause');

        // Reload and verify persistence
        await page.reload();
        await expect(card).toHaveAttribute('data-focus-mode', 'soft');
        await expect(page.locator('#focus-interval-value')).toHaveText('Toutes les 8 min');

        const health = await mon.assertClean();
        expect(health.consoleErrors).toEqual([]);
        expect(health.pageErrors).toEqual([]);
        expect(health.cspViolations).toEqual([]);
        expect(health.failedRequests).toEqual([]);
    });

    test('Hard mode suspends alarms when paused, enforces anti-impulsive unlock gate to pause, and bombards notifications on leave when running', async ({ page }) => {
        const mon = attachStrictMonitors(page);
        await page.clock.install();

        await page.addInitScript(() => {
            window.__sentNotifs = [];
            class FakeNotification {
                constructor(title, opts) {
                    window.__sentNotifs.push({ title, ...(opts || {}) });
                }
                close() {}
            }
            FakeNotification.permission = 'granted';
            FakeNotification.requestPermission = async () => 'granted';
            window.Notification = FakeNotification;
        });

        await page.goto('/');

        // Switch to Hard mode while timer is idle
        await page.locator('[data-focus-choice="hard"]').click();
        const card = page.locator('#focus-guard-card');
        await expect(card).toHaveAttribute('data-focus-mode', 'hard');
        await expect(page.locator('#focus-hard-panel')).toBeVisible();

        // Warning & settings live inside collapsible <details>
        await page.locator('#focus-hard-panel summary').click();
        await expect(page.locator('#focus-warning-box')).toBeVisible();

        // 0. While timer is NOT running, leaving page MUST NOT trigger alarm
        await page.evaluate(() => {
            Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
            document.dispatchEvent(new Event('visibilitychange'));
        });
        await expect(card).not.toHaveClass(/is-alarming/);
        await page.evaluate(() => {
            Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
            document.dispatchEvent(new Event('visibilitychange'));
        });

        // Start timer -> arms Hard mode
        await page.locator('#btn-timer-start').click();

        // 1a. Single-screen default (dualScreen = false): blur + !document.hasFocus() triggers alarm after 3s grace
        await page.evaluate(() => {
            document.hasFocus = () => false;
            window.dispatchEvent(new Event('blur'));
        });
        await page.clock.runFor(3600);
        await expect(card).toHaveClass(/is-alarming/);

        // Return focus -> stops alarm; red exit poster is waiting on screen, dismiss via "Non, je reste"
        await page.evaluate(() => {
            document.hasFocus = () => true;
            window.dispatchEvent(new Event('focus'));
        });
        await expect(card).not.toHaveClass(/is-alarming/);
        await expect(page.locator('#focus-exit-overlay')).toBeVisible();
        await expect(page.locator('#focus-exit-title')).toHaveText('TU PARS DÉJÀ ?');
        await page.locator('#btn-focus-exit-stay').click();
        await expect(page.locator('#focus-exit-overlay')).toHaveClass(/hidden/);

        // 1b. Dual-screen checked: blur + !document.hasFocus() MUST NOT trigger alarm
        await page.locator('#chk-focus-dual-screen').check();
        const countBeforeDualBlur = await page.evaluate(() => window.__sentNotifs.length);
        await page.evaluate(() => {
            document.hasFocus = () => false;
            window.dispatchEvent(new Event('blur'));
        });
        await page.clock.runFor(4500);
        await expect(card).not.toHaveClass(/is-alarming/);
        expect(await page.evaluate(() => window.__sentNotifs.length)).toBe(countBeforeDualBlur);
        await page.evaluate(() => {
            document.hasFocus = () => true;
            window.dispatchEvent(new Event('focus'));
        });

        // 2. Leave page test while running: visibilitychange triggers alarm + rapid notification barrage
        await page.evaluate(() => {
            window.__sentNotifs = [];
            Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
            document.dispatchEvent(new Event('visibilitychange'));
        });
        await expect(card).toHaveClass(/is-alarming/);

        await page.clock.runFor(4000);
        const barrage = await page.evaluate(() => window.__sentNotifs);
        expect(barrage.length).toBeGreaterThanOrEqual(4);
        expect(barrage[0].silent).toBe(false);
        expect(barrage[0].tag).toBeUndefined();
        expect(barrage[0].icon).toBe('apple-touch-icon.png');

        // 3. Return to page stops alarm & shows red exit poster + returned alert
        await page.evaluate(() => {
            Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
            document.dispatchEvent(new Event('visibilitychange'));
        });
        await expect(card).not.toHaveClass(/is-alarming/);
        await expect(page.locator('#focus-leaves-badge')).toContainText('2');
        await expect(page.locator('#focus-exit-overlay')).toBeVisible();
        await page.locator('#btn-focus-exit-stay').click();

        // 4. Attempting to downgrade mode to Off mid-session opens unlock modal
        await page.locator('[data-focus-choice="off"]').click();
        const unlockModal = page.locator('#focus-unlock-modal');
        await expect(unlockModal).toBeVisible();
        await page.locator('#btn-focus-unlock-cancel').click();
        await expect(unlockModal).not.toBeVisible();
        await expect(card).toHaveAttribute('data-focus-mode', 'hard');

        // 5. Attempting to pause timer opens unlock modal (math + 5s hold)
        await page.locator('#btn-timer-start').click();
        await expect(unlockModal).toBeVisible();
        const holdBtn = page.locator('#btn-focus-unlock-hold');
        await expect(holdBtn).toBeDisabled();

        // Solve math challenge (no data-expected leak in DOM; parse expression text directly)
        expect(await page.locator('#focus-unlock-input').getAttribute('data-expected')).toBeNull();
        const exprText = (await page.locator('#focus-unlock-expr').textContent()) || '';
        const m = exprText.match(/(\d+)\s*[×*]\s*(\d+)\s*([+\-−])\s*(\d+)/);
        expect(m).not.toBeNull();
        const a = Number(m[1]), b = Number(m[2]), op = m[3], c = Number(m[4]);
        const expected = op === '+' ? a * b + c : a * b - c;
        await page.locator('#focus-unlock-input').fill(String(expected));
        await expect(holdBtn).toBeEnabled();

        // Hold for 5.2 seconds -> unlocks and pauses timer
        await holdBtn.dispatchEvent('pointerdown', { button: 0 });
        await page.clock.runFor(5200);
        await expect(unlockModal).not.toBeVisible();
        await expect(page.locator('#timer-status')).toHaveText('En pause');

        // 6. Now paused: leaving page MUST NOT trigger alarm!
        const notifsBeforeLeave = await page.evaluate(() => window.__sentNotifs.length);
        await page.evaluate(() => {
            Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
            document.dispatchEvent(new Event('visibilitychange'));
        });
        await expect(card).not.toHaveClass(/is-alarming/);
        expect(await page.evaluate(() => window.__sentNotifs.length)).toBe(notifsBeforeLeave);

        // Turn back Off freely now that timer is paused
        await page.locator('[data-focus-choice="off"]').click();
        await expect(card).toHaveAttribute('data-focus-mode', 'off');

        const health = await mon.assertClean();
        expect(health.consoleErrors).toEqual([]);
        expect(health.pageErrors).toEqual([]);
        expect(health.cspViolations).toEqual([]);
        expect(health.failedRequests).toEqual([]);
    });

    test('Super Hard mode shows local privacy warning and triggers notification barrage on inactivity when running', async ({ page }) => {
        const mon = attachStrictMonitors(page);
        await page.clock.install();

        await page.addInitScript(() => {
            window.__sentNotifs = [];
            class FakeNotification {
                constructor(title, opts) {
                    window.__sentNotifs.push({ title, ...(opts || {}) });
                }
                close() {}
            }
            FakeNotification.permission = 'granted';
            FakeNotification.requestPermission = async () => 'granted';
            window.Notification = FakeNotification;
            if (navigator.mediaDevices) {
                navigator.mediaDevices.getUserMedia = async () => {
                    throw new DOMException('Permission denied', 'NotAllowedError');
                };
            }
        });

        await page.goto('/');

        await page.locator('[data-focus-choice="superhard"]').click();
        const card = page.locator('#focus-guard-card');
        await expect(card).toHaveAttribute('data-focus-mode', 'superhard');
        await expect(page.locator('#focus-super-panel')).toBeVisible();
        await expect(page.locator('#cctv-shell')).toBeVisible();
        await expect(page.locator('.cctv-tape-label')).toHaveText('CAM 01');
        await page.locator('#focus-hard-panel summary').click();
        await expect(page.locator('#focus-warning-box')).toContainText('100 % locale');

        // Start timer to arm Super Hard
        await page.locator('#btn-timer-start').click();

        // Advance 65s with zero user activity -> triggers Super Hard notification barrage
        await page.clock.runFor(65000);
        await expect(card).toHaveClass(/is-alarming/);
        const notifs = await page.evaluate(() => window.__sentNotifs);
        expect(notifs.length).toBeGreaterThanOrEqual(2);
        await expect(page.locator('#focus-hard-alert')).toBeVisible();

        // Resume activity (keydown) -> stops Super Hard alert
        await page.keyboard.press('Shift');
        await expect(card).not.toHaveClass(/is-alarming/);

        // Attempting to pause in Super Hard requires 8s hold
        await page.locator('#btn-timer-start').click();
        await expect(page.locator('#focus-unlock-modal')).toBeVisible();
        await expect(page.locator('#focus-unlock-step2-label')).toContainText('8');
        await page.locator('#btn-focus-unlock-cancel').click();

        const health = await mon.assertClean();
        expect(health.consoleErrors).toEqual([]);
        expect(health.pageErrors).toEqual([]);
        expect(health.cspViolations).toEqual([]);
        expect(health.failedRequests).toEqual([]);
    });

    test('Hard mode shows full-screen exit warning on mouseleave and forfeits session history on pagehide', async ({ page }) => {
        const mon = attachStrictMonitors(page);
        await page.clock.install();
        await page.goto('/');

        // Pre-seed 600s (10 min) of earlier completed work today so we verify ONLY the current session is forfeited
        const todayKey = await page.evaluate(() => {
            const k = window.WorkApp.store.getTodayKey();
            window.WorkApp.store.addWorkSeconds(600, k);
            return k;
        });

        await page.locator('[data-focus-choice="hard"]').click();
        await page.locator('#btn-timer-start').click();

        // Work 25 seconds so timer flushes into history (600 + 20 = 620s flushed)
        await page.clock.runFor(25000);
        const beforeClose = await page.evaluate((k) => window.WorkApp.store.state.history[k] || 0, todayKey);
        expect(beforeClose).toBeGreaterThan(600);

        // Mouse leaves the page -> red exit poster drops with non-repeating variants
        await page.evaluate(() => {
            document.documentElement.dispatchEvent(new MouseEvent('mouseleave', { clientY: 0, bubbles: false }));
        });
        await expect(page.locator('#focus-exit-overlay')).toBeVisible();
        await expect(page.locator('#focus-exit-title')).toHaveText('TU PARS DÉJÀ ?');
        const firstVariant = await page.locator('#focus-exit-desc').textContent();

        // Click "Non, je reste" -> hides poster
        await page.locator('#btn-focus-exit-stay').click();
        await expect(page.locator('#focus-exit-overlay')).toHaveClass(/hidden/);

        // Second mouseleave -> never repeats the exact same variant immediately
        await page.evaluate(() => {
            document.documentElement.dispatchEvent(new MouseEvent('mouseleave', { clientY: 0, bubbles: false }));
        });
        const secondVariant = await page.locator('#focus-exit-desc').textContent();
        expect(secondVariant).not.toBe(firstVariant);
        await page.locator('#btn-focus-exit-stay').click();

        // Trigger pagehide (actual page close) -> forfeits entire current session, leaving only the prior 600s
        await page.evaluate(() => {
            window.dispatchEvent(new Event('pagehide'));
        });
        const afterClose = await page.evaluate((k) => window.WorkApp.store.state.history[k] || 0, todayKey);
        expect(afterClose).toBe(600);

        const health = await mon.assertClean();
        expect(health.consoleErrors).toEqual([]);
        expect(health.pageErrors).toEqual([]);
        expect(health.cspViolations).toEqual([]);
        expect(health.failedRequests).toEqual([]);
    });

    test('Super Hard stops camera tracks when paused & leaving page, auto-resumes on return, and keeps camera on during active session', async ({ page }) => {
        const mon = attachStrictMonitors(page);
        await page.addInitScript(() => {
            window.__camStarts = 0;
            window.__camStops = 0;
            if (navigator.mediaDevices) {
                navigator.mediaDevices.getUserMedia = async () => {
                    window.__camStarts += 1;
                    const fakeStream = new MediaStream();
                    fakeStream.getTracks = () => [{
                        stop: () => { window.__camStops += 1; }
                    }];
                    return fakeStream;
                };
            }
        });

        await page.goto('/');
        await page.locator('[data-focus-choice="superhard"]').click();
        await expect.poll(() => page.evaluate(() => window.__camStarts)).toBe(1);
        await expect(page.locator('#btn-focus-super-cam')).toHaveAttribute('aria-checked', 'true');

        // 1. Timer paused/idle: blur stops camera tracks (green Mac LED off) & flips switch to O
        await page.evaluate(() => window.dispatchEvent(new Event('blur')));
        await expect.poll(() => page.evaluate(() => window.__camStops)).toBe(1);
        await expect(page.locator('#btn-focus-super-cam')).toHaveAttribute('aria-checked', 'false');

        // 2. Return focus: automatically restarts camera & flips switch back to I
        await page.evaluate(() => window.dispatchEvent(new Event('focus')));
        await expect.poll(() => page.evaluate(() => window.__camStarts)).toBe(2);
        await expect(page.locator('#btn-focus-super-cam')).toHaveAttribute('aria-checked', 'true');

        // 3. Start active session: blur MUST NOT stop camera
        await page.locator('#btn-timer-start').click();
        await page.evaluate(() => window.dispatchEvent(new Event('blur')));
        await page.waitForTimeout(200);
        expect(await page.evaluate(() => window.__camStops)).toBe(1);
        await expect(page.locator('#btn-focus-super-cam')).toHaveAttribute('aria-checked', 'true');

        const health = await mon.assertClean();
        expect(health.consoleErrors).toEqual([]);
        expect(health.pageErrors).toEqual([]);
        expect(health.cspViolations).toEqual([]);
        expect(health.failedRequests).toEqual([]);
    });

    test('Hard/Super Hard alternates continuous siren with random non-repeating FR/EN local TTS phrases and cancels cleanly on return', async ({ page }) => {
        const mon = attachStrictMonitors(page);
        await page.clock.install();

        await page.addInitScript(() => {
            window.__ttsSpoken = [];
            window.__ttsCanceled = 0;
            class FakeUtterance {
                constructor(text) {
                    this.text = text;
                    this.lang = '';
                    this.rate = 1;
                    this.pitch = 1;
                    this.volume = 1;
                    this.voice = null;
                    this.onend = null;
                    this.onerror = null;
                }
            }
            window.SpeechSynthesisUtterance = FakeUtterance;
            Object.defineProperty(window, 'speechSynthesis', {
                configurable: true,
                value: {
                    getVoices: () => [
                        { name: 'Thomas', lang: 'fr-FR', localService: true },
                        { name: 'Daniel', lang: 'en-GB', localService: true }
                    ],
                    speak: (u) => {
                        if (u.text) {
                            window.__ttsSpoken.push({ text: u.text, lang: u.lang });
                            setTimeout(() => u.onend && u.onend(), 800);
                        }
                    },
                    cancel: () => {
                        window.__ttsCanceled += 1;
                    }
                }
            });
        });

        await page.goto('/');
        await page.locator('[data-focus-choice="hard"]').click();
        await page.locator('#btn-timer-start').click();

        // Trigger leave alarm -> continuous siren (3.8s) -> TTS #1 (0.8s) -> siren (3.8s) -> TTS #2
        await page.evaluate(() => {
            Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
            document.dispatchEvent(new Event('visibilitychange'));
        });

        // During first 3.5s: continuous siren only, no TTS yet
        await page.clock.runFor(3500);
        expect(await page.evaluate(() => window.__ttsSpoken.length)).toBe(0);

        // Advance past 3.8s -> TTS #1 speaks (FR because site is FR), then siren #2 (3.8s), then TTS #2 speaks
        await page.clock.runFor(5800);
        const spoken = await page.evaluate(() => window.__ttsSpoken);
        expect(spoken.length).toBeGreaterThanOrEqual(2);
        expect(spoken[0].text).not.toBe(spoken[1].text);
        expect(spoken[0].lang).toBe('fr-FR');
        expect(spoken[1].lang).toBe('fr-FR');

        // Verify red exit poster clearly indicates lost session time
        await expect(page.locator('#focus-exit-lost-label')).toHaveText('TEMPS DE SESSION QUI SERA PERDU');

        // Return to page -> immediately cancels TTS & stops alarm
        const cancelsBefore = await page.evaluate(() => window.__ttsCanceled);
        await page.evaluate(() => {
            Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
            document.dispatchEvent(new Event('visibilitychange'));
        });
        expect(await page.evaluate(() => window.__ttsCanceled)).toBeGreaterThan(cancelsBefore);
        await page.locator('#btn-focus-exit-stay').click();

        // Switch site language to English -> verify TTS switches to en-US and settings audio output selector exists
        await page.locator('#btn-open-settings').click();
        await expect(page.locator('#setting-audio-output')).toBeVisible();
        await page.locator('[data-lang-choice="en"]').click();
        await page.locator('#btn-close-settings').click();

        await page.evaluate(() => {
            window.__ttsSpoken = [];
            Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
            document.dispatchEvent(new Event('visibilitychange'));
        });
        await page.clock.runFor(4500);
        const spokenEn = await page.evaluate(() => window.__ttsSpoken);
        expect(spokenEn.length).toBeGreaterThanOrEqual(1);
        expect(spokenEn[0].lang).toBe('en-US');
        await expect(page.locator('#focus-exit-lost-label')).toHaveText('SESSION TIME THAT WILL BE LOST');

        const health = await mon.assertClean();
        expect(health.consoleErrors).toEqual([]);
        expect(health.pageErrors).toEqual([]);
        expect(health.cspViolations).toEqual([]);
        expect(health.failedRequests).toEqual([]);
    });

    test('Pass 1 security: tight CSP (no jsdelivr/gstatic in script-src), concurrent getUserMedia dedupe, track ended & pagehide cleanup', async ({ page }) => {
        const mon = attachStrictMonitors(page);
        await page.addInitScript(() => {
            window.__camCalls = 0;
            window.__camStops = 0;
            window.__camTrackListeners = [];
            window.__resolveCam = null;
            if (navigator.mediaDevices) {
                navigator.mediaDevices.getUserMedia = () => {
                    window.__camCalls += 1;
                    return new Promise((resolve) => {
                        window.__resolveCam = () => {
                            const fakeStream = new MediaStream();
                            const track = {
                                stop: () => { window.__camStops += 1; },
                                addEventListener: (ev, fn) => {
                                    if (ev === 'ended') window.__camTrackListeners.push(fn);
                                }
                            };
                            fakeStream.getTracks = () => [track];
                            resolve(fakeStream);
                        };
                    });
                };
            }
        });

        await page.goto('/');

        // F-01 / S-06 / S-08: CSP script-src excludes cdn.jsdelivr.net and gstatic.com; worker-src restricts to 'self' blob:
        const csp = await page.evaluate(() => document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute('content') || '');
        const scriptSrc = csp.match(/script-src[^;]+/)?.[0] || '';
        expect(scriptSrc).not.toContain('cdn.jsdelivr.net');
        expect(scriptSrc).not.toContain('gstatic.com');
        expect(csp).toContain("worker-src 'self' blob:");

        // F-03: Trigger Super Hard + rapid extra click on camera switch while getUserMedia is pending -> only 1 getUserMedia call!
        await page.locator('[data-focus-choice="superhard"]').click();
        await expect.poll(() => page.evaluate(() => window.__camCalls)).toBe(1);
        await page.locator('#btn-focus-super-cam').click();
        await page.waitForTimeout(100);
        expect(await page.evaluate(() => window.__camCalls)).toBe(1);

        // Resolve getUserMedia -> camera becomes active, then simulate hardware track 'ended' event -> camera flips off
        await page.evaluate(() => window.__resolveCam?.());
        await expect(page.locator('#btn-focus-super-cam')).toHaveAttribute('aria-checked', 'true');

        await page.evaluate(() => {
            window.__camTrackListeners.forEach((fn) => fn());
        });
        await expect(page.locator('#btn-focus-super-cam')).toHaveAttribute('aria-checked', 'false');
        expect(await page.evaluate(() => window.__camStops)).toBe(1);

        // Restart camera, then fire pagehide -> tracks stopped cleanly
        await page.locator('#btn-focus-super-cam').click();
        await expect.poll(() => page.evaluate(() => window.__camCalls)).toBe(2);
        await page.evaluate(() => window.__resolveCam?.());
        await expect(page.locator('#btn-focus-super-cam')).toHaveAttribute('aria-checked', 'true');
        await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
        await expect(page.locator('#btn-focus-super-cam')).toHaveAttribute('aria-checked', 'false');
        expect(await page.evaluate(() => window.__camStops)).toBe(2);

        const health = await mon.assertClean();
        expect(health.consoleErrors).toEqual([]);
        expect(health.pageErrors).toEqual([]);
        expect(health.cspViolations).toEqual([]);
        expect(health.failedRequests).toEqual([]);
    });
});
