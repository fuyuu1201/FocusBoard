const fs = require('fs');
const { test, expect } = require('@playwright/test');
const { createTestPng, createMaliciousSvg, attachStrictMonitors } = require('./helpers');

test.describe('Backup Round-Trip & Security Regressions', () => {
    test('JSON export/import round-trip restores notes, media, history, and preferences', async ({ page }) => {
        const mon = attachStrictMonitors(page);
        await page.goto('/');

        // Seed distinct state: custom note, photo with caption, manual history, EN lang, goal 3, architect theme
        await page.locator('#btn-add-note').click();
        await page.locator('.post-it').last().locator('textarea').fill('Backup check note');

        await page.locator('#photo-file-input').setInputFiles({
            name: 'roundtrip.png',
            mimeType: 'image/png',
            buffer: createTestPng(120, 80)
        });
        await expect(page.locator('.media-note.is-photo')).toHaveCount(1);
        await page.locator('.media-note.is-photo .media-caption').fill('Saved photo');

        await page.locator('#btn-open-history').click();
        await page.locator('#btn-toggle-manual').click();
        await page.locator('#manual-mins').fill('45');
        await page.locator('#manual-log-form button[type="submit"]').click();
        await page.keyboard.press('Escape');

        await page.locator('[data-theme-choice="architect"]').click();
        await page.locator('#btn-open-settings').click();
        await page.locator('#setting-daily-goal').fill('3');
        await page.locator('#setting-daily-goal').dispatchEvent('change');
        await page.locator('[data-lang-choice="en"]').click();

        // Export JSON backup
        const [download] = await Promise.all([
            page.waitForEvent('download'),
            page.locator('#btn-export-data').click()
        ]);
        const downloadPath = await download.path();
        const backupContent = fs.readFileSync(downloadPath);
        const parsed = JSON.parse(backupContent.toString('utf-8'));
        expect(parsed.notes.length).toBe(3);
        expect(parsed.media.length).toBe(1);
        expect(Object.keys(parsed.mediaBlobs).length).toBe(1);

        // Clear all browser storage + IndexedDB and reload fresh
        await page.evaluate(async () => {
            localStorage.clear();
            await new Promise((resolve) => {
                const req = indexedDB.deleteDatabase('focusboard_media_v1');
                req.onsuccess = req.onerror = req.onblocked = () => resolve();
            });
        });
        await page.reload();
        await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
        await expect(page.locator('#header-today-total')).toHaveText('0h 00m');
        await expect(page.locator('.media-note')).toHaveCount(0);

        // Re-import backup
        await page.locator('#btn-open-settings').click();
        await page.locator('#import-data-input').setInputFiles({
            name: 'restore.json',
            mimeType: 'application/json',
            buffer: backupContent
        });

        await expect(page.locator('#settings-feedback')).toHaveClass(/is-success/);
        await page.keyboard.press('Escape');

        await expect(page.locator('html')).toHaveAttribute('lang', 'en');
        await expect(page.locator('html')).toHaveAttribute('data-theme', 'architect');
        await expect(page.locator('#header-today-total')).toHaveText('0h 45m');
        await expect(page.locator('.post-it')).toHaveCount(3);
        await expect(page.locator('.media-note.is-photo')).toHaveCount(1);
        await expect(page.locator('.media-note.is-photo .media-caption')).toHaveValue('Saved photo');
        await expect.poll(() => page.locator('.media-note.is-photo .media-img').evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);

        const health = await mon.assertClean();
        expect(health.dialogs).toEqual([]);
        expect(health.pageErrors).toEqual([]);
        expect(health.cspViolations).toEqual([]);
    });

    test('blocks XSS payloads across post-its, captions, audio filenames, and imported JSON', async ({ page }) => {
        const mon = attachStrictMonitors(page);
        await page.goto('/');

        const xssImg = `<img src=x onerror="window.__xss=true;alert(1)">`;
        const xssSvg = `"><svg/onload="window.__xss=true;alert(1)">`;

        // 1. Post-it text
        await page.locator('#btn-add-note').click();
        await page.locator('.post-it').last().locator('textarea').fill(`${xssImg} ${xssSvg} javascript:alert(1)`);

        // 2. Malicious audio filename
        await page.locator('#audio-file-input').setInputFiles({
            name: `${xssImg}.wav`,
            mimeType: 'audio/wav',
            buffer: Buffer.from('RIFF\x24\x00\x00\x00WAVEfmt ')
        });
        await expect(page.locator('.playlist-item').first()).toContainText('<img src=x');

        // 3. Imported JSON containing XSS + prototype pollution + invalid values
        const hostileJson = JSON.stringify({
            notes: [
                {
                    id: '__proto__',
                    text: xssImg,
                    priority: 99,
                    color: 'neon',
                    x: -5000,
                    y: 999999,
                    tilt: 90
                },
                {
                    id: 'safe-1',
                    text: xssSvg,
                    priority: 1,
                    color: 'yellow',
                    x: 40,
                    y: 40,
                    tilt: 0.5
                }
            ],
            history: {
                '__proto__': 9999,
                'constructor': 9999,
                '2026-12-27': 1200,
                'bad-date': 9999,
                '2026-12-26': -500
            },
            media: [
                { id: 'evil-svg', kind: 'photo', x: 50, y: 50, width: 200, caption: xssImg }
            ],
            mediaBlobs: {
                'evil-svg': `data:image/svg+xml;base64,${createMaliciousSvg().toString('base64')}`
            },
            settings: {
                dailyGoalHours: 999,
                theme: 'hacked',
                mode: 'hacked',
                lang: 'xx'
            }
        });

        await page.locator('#btn-open-settings').click();
        await page.locator('#import-data-input').setInputFiles({
            name: 'hostile.json',
            mimeType: 'application/json',
            buffer: Buffer.from(hostileJson, 'utf-8')
        });
        await expect(page.locator('#settings-feedback')).toHaveClass(/is-success/);
        await page.keyboard.press('Escape');

        // Verify XSS did not run, __proto__ note was skipped, evil SVG media was rejected, and pollution failed
        const securityCheck = await page.evaluate(() => ({
            xss: Boolean(window.__xss),
            polluted: ({}).polluted,
            injectedImgs: document.querySelectorAll('img[src="x"]').length,
            mediaCount: document.querySelectorAll('.media-note').length,
            noteCount: document.querySelectorAll('.post-it').length
        }));
        expect(securityCheck.xss).toBe(false);
        expect(securityCheck.polluted).toBeUndefined();
        expect(securityCheck.injectedImgs).toBe(0);
        expect(securityCheck.mediaCount).toBe(0);
        expect(securityCheck.noteCount).toBe(1);

        // Malformed JSON shows clean inline error
        await page.locator('#btn-open-settings').click();
        await page.locator('#import-data-input').setInputFiles({
            name: 'broken.json',
            mimeType: 'application/json',
            buffer: Buffer.from('{ not valid json !!!')
        });
        await expect(page.locator('#settings-feedback')).toHaveClass(/is-error/);

        const health = await mon.assertClean();
        expect(health.dialogs).toEqual([]);
        expect(health.pageErrors).toEqual([]);
        expect(health.cspViolations).toEqual([]);
    });

    test('rejects .svg and spoofed fake.gif uploads cleanly', async ({ page }) => {
        const mon = attachStrictMonitors(page);
        await page.goto('/');

        // 1. Direct .svg upload
        await page.locator('#photo-file-input').setInputFiles({
            name: 'payload.svg',
            mimeType: 'image/svg+xml',
            buffer: createMaliciousSvg()
        });
        await expect(page.locator('.media-note')).toHaveCount(0);
        await expect(page.locator('#undo-toast')).toBeVisible();

        // 2. SVG disguised as fake.gif with spoofed image/gif MIME type
        await page.locator('#photo-file-input').setInputFiles({
            name: 'fake.gif',
            mimeType: 'image/gif',
            buffer: createMaliciousSvg()
        });
        await expect(page.locator('.media-note')).toHaveCount(0);
        await expect(page.locator('#undo-toast')).toBeVisible();

        const xssTriggered = await page.evaluate(() => Boolean(window.__xss));
        expect(xssTriggered).toBe(false);

        const health = await mon.assertClean();
        expect(health.dialogs).toEqual([]);
        expect(health.pageErrors).toEqual([]);
        expect(health.cspViolations).toEqual([]);
    });

    test('Pass 2 security: XLSX control-char formula guard, audio magic-byte sniffing, i18n.t() safety, store caps & putBlob MIME guard', async ({ page }) => {
        const mon = attachStrictMonitors(page);
        await page.goto('/');

        // 1. F-06: Spoofed fake.mp3 containing HTML/XML bytes MUST be rejected by magic-byte check
        await page.locator('#audio-file-input').setInputFiles({
            name: 'spoofed.mp3',
            mimeType: 'audio/mpeg',
            buffer: Buffer.from('<html><script>alert(1)</script></html>', 'utf-8')
        });
        await expect(page.locator('.playlist-item')).toHaveCount(0);

        // 2. F-05, F-07: Unit assertions for XLSX control-char formula neutralization, i18n.t() $-pattern safety, store caps & putBlob MIME guard
        const res = await page.evaluate(async () => {
            // F-05: Control-char prefixed formula in XLSX inlineStr
            const xlsxBytes = window.WorkApp.xlsxExport.buildWorkbookBytes([{
                name: 'Audit',
                rows: [[{ value: '\u0001=CMD|\' /C calc\'!A0' }]]
            }]);
            const xlsxAscii = new TextDecoder('latin1').decode(xlsxBytes);
            const hasRawFormula = xlsxAscii.includes('>=CMD|') && !xlsxAscii.includes('>\'=CMD|');

            // F-05: sanitizeSubject strips C0 control characters
            const subj = window.WorkApp.store.sanitizeSubjects([{ id: 's1', name: '\u0001=SUM(A1)', color: '#3E6B52' }]);

            // F-07: i18n.t() does not expand $& / $$ or prototype keys
            const protoKey = window.WorkApp.i18n.t('constructor');
            const dollarSafe = window.WorkApp.i18n.t('trackMovedAnnouncement', { title: 'Song_$$_$&_{total}', pos: 1, total: 3 });

            // F-07: sanitizeHistoryBySubject caps per-day subject keys at 32
            const hugeDay = {};
            for (let i = 0; i < 80; i++) hugeDay[`subj-${i}`] = 60 + i;
            const cleanBySubj = window.WorkApp.store.sanitizeHistoryBySubject({ '2026-12-30': hugeDay });
            const perDayCount = Object.keys(cleanBySubj['2026-12-30'] || {}).length;

            // F-07: setWorkMinutes rejects invalid date keys and clamps daily total at 86400s
            window.WorkApp.store.setWorkMinutes(60, '__proto__');
            window.WorkApp.store.setWorkMinutes(60, 'not-a-date');
            window.WorkApp.store.setWorkMinutes(50000, '2026-12-30');
            const clampedDay = window.WorkApp.store.state.history['2026-12-30'];
            const badDatePresent = Object.prototype.hasOwnProperty.call(window.WorkApp.store.state.history, 'not-a-date');

            // F-07: mediaStore.putBlob rejects non-allowlisted MIME
            await window.WorkApp.mediaStore.putBlob('bad-svg', new Blob(['<svg/>'], { type: 'image/svg+xml' }));
            const badSvgStored = await window.WorkApp.mediaStore.getBlob('bad-svg');

            return {
                hasRawFormula,
                subjName: subj?.[0]?.name,
                protoKey,
                dollarSafe,
                perDayCount,
                clampedDay,
                badDatePresent,
                badSvgStored: Boolean(badSvgStored)
            };
        });

        expect(res.hasRawFormula).toBe(false);
        expect(res.subjName).toBe('=SUM(A1)');
        expect(res.protoKey).toBe('constructor');
        expect(res.dollarSafe).toContain('Song_$$_$&_{total}');
        expect(res.perDayCount).toBe(32);
        expect(res.clampedDay).toBe(86400);
        expect(res.badDatePresent).toBe(false);
        expect(res.badSvgStored).toBe(false);

        const health = await mon.assertClean();
        expect(health.dialogs).toEqual([]);
        expect(health.pageErrors).toEqual([]);
        expect(health.cspViolations).toEqual([]);
    });
});
