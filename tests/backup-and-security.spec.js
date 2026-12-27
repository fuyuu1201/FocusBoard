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
});
