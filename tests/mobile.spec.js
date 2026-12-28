const { test, expect } = require('@playwright/test');
const { createTestPng, createTestGif, attachStrictMonitors } = require('./helpers');

test.describe('Mobile Workspace Usability', () => {
    test('zero overflow, single-row topbar, and bottom nav across 390x844 and 320x568 in all 4 themes', async ({ page }) => {
        const mon = attachStrictMonitors(page);
        await page.goto('/');

        const states = [
            { theme: 'cork', mode: 'light' },
            { theme: 'cork', mode: 'dark' },
            { theme: 'architect', mode: 'dark' },
            { theme: 'architect', mode: 'light' }
        ];

        for (const vp of [
            { width: 390, height: 844 },
            { width: 320, height: 568 }
        ]) {
            await page.setViewportSize(vp);

            for (const s of states) {
                await page.evaluate(({ theme, mode }) => {
                    window.WorkApp.store.setVisualTheme(theme);
                    if (window.WorkApp.store.state.mode !== mode) {
                        window.WorkApp.store.toggleTheme();
                    }
                }, s);

                await expect(page.locator('html')).toHaveAttribute('data-theme', s.theme);
                await expect(page.locator('html')).toHaveAttribute('data-mode', s.mode);

                const metrics = await page.evaluate(() => {
                    const topbar = document.querySelector('.topbar').getBoundingClientRect();
                    const nav = document.getElementById('mobile-nav-bar').getBoundingClientRect();
                    return {
                        scrollW: document.documentElement.scrollWidth,
                        innerW: window.innerWidth,
                        topbarH: topbar.height,
                        navBottom: nav.bottom,
                        innerH: window.innerHeight
                    };
                });

                expect(metrics.scrollW, `overflow at ${vp.width}x${vp.height} ${s.theme}/${s.mode}`).toBeLessThanOrEqual(metrics.innerW + 1);
                expect(metrics.topbarH, `topbar height at ${vp.width}x${vp.height} ${s.theme}/${s.mode}`).toBeLessThanOrEqual(64);
                expect(metrics.navBottom, `nav bar fits viewport at ${vp.width}x${vp.height}`).toBeLessThanOrEqual(metrics.innerH + 1);
                await expect(page.locator('#mobile-nav-bar')).toBeVisible();
                await expect(page.locator('#btn-mobile-tab-timer')).toBeVisible();
                await expect(page.locator('#btn-mobile-tab-board')).toBeVisible();
            }
        }

        const health = await mon.assertClean();
        expect(health.consoleErrors).toEqual([]);
        expect(health.pageErrors).toEqual([]);
        expect(health.cspViolations).toEqual([]);
        expect(health.failedRequests).toEqual([]);
    });

    test('mobile tab switching, live timer badge, non-destructive pinboard stack, media & undo toast', async ({ page }) => {
        const mon = attachStrictMonitors(page);
        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto('/');

        // Default tab is timer
        await expect(page.locator('body')).toHaveAttribute('data-mobile-tab', 'timer');
        await expect(page.locator('.sidebar')).toBeVisible();
        await expect(page.locator('.board-section')).toBeHidden();
        await expect(page.locator('#mobile-timer-badge')).toBeHidden();

        // Start timer and verify live badge persists while on Board tab
        await page.locator('#btn-timer-start').click();
        await expect(page.locator('#mobile-timer-badge')).toBeVisible();

        // Seed a desktop-positioned note at (950, 420)
        await page.evaluate(() => {
            const note = {
                id: 'desktop-far-note',
                text: 'Desktop far note',
                done: false,
                color: 'rose',
                priority: 3,
                x: 950,
                y: 420,
                zIndex: 20,
                tilt: 1.1,
                createdAt: 1000,
                updatedAt: 1000
            };
            window.WorkApp.store.state.notes.push(note);
            window.WorkApp.store.saveNotes({ sync: false });
            window.WorkApp.whiteboard.syncFromStore();
        });

        // Switch to Board tab
        await page.locator('#btn-mobile-tab-board').click();
        await expect(page.locator('body')).toHaveAttribute('data-mobile-tab', 'board');
        await expect(page.locator('.board-section')).toBeVisible();
        await expect(page.locator('.sidebar')).toBeHidden();
        await expect(page.locator('#mobile-timer-badge')).toBeVisible();
        await expect(page.locator('#mobile-board-badge')).toHaveText('3');

        // All notes fit inside 390px without mutating stored desktop (x, y)
        const noteBoxes = await page.locator('.post-it').evaluateAll((els) =>
            els.map((el) => {
                const r = el.getBoundingClientRect();
                return { id: el.dataset.id, left: r.left, right: r.right, width: r.width };
            })
        );
        expect(noteBoxes.length).toBe(3);
        for (const box of noteBoxes) {
            expect(box.left, `${box.id} left`).toBeGreaterThanOrEqual(0);
            expect(box.right, `${box.id} right`).toBeLessThanOrEqual(390);
        }

        const storedCoordsBefore = await page.evaluate(() => {
            const parsed = JSON.parse(localStorage.getItem('focusboard_notes_v1') || '[]');
            const far = parsed.find((n) => n.id === 'desktop-far-note');
            return far ? { x: far.x, y: far.y } : null;
        });
        expect(storedCoordsBefore).toEqual({ x: 950, y: 420 });

        // Add new note, fill text, cycle priority, align by priority
        await page.locator('#btn-add-note').click();
        const addedNote = page.locator('.post-it').last();
        const addedId = await addedNote.getAttribute('data-id');
        await addedNote.locator('textarea').fill('Mobile priority test');
        // Cycle Moyenne (2) -> Basse (3) -> Haute (1)
        await addedNote.locator('.prio-badge').click();
        await addedNote.locator('.prio-badge').click();
        await expect(addedNote.locator('.prio-badge')).toHaveText('Haute');

        await page.locator('#btn-sort-board').click();
        // Haute notes must precede Basse (desktop-far-note)
        const orderedIds = await page.locator('.post-it').evaluateAll((els) => els.map((el) => el.dataset.id));
        expect(orderedIds.indexOf(addedId)).toBeLessThan(orderedIds.indexOf('desktop-far-note'));

        // Desktop coordinates of far note remain intact after mobile align
        const storedCoordsAfter = await page.evaluate(() => {
            const parsed = JSON.parse(localStorage.getItem('focusboard_notes_v1') || '[]');
            const far = parsed.find((n) => n.id === 'desktop-far-note');
            return far ? { x: far.x, y: far.y } : null;
        });
        expect(storedCoordsAfter).toEqual({ x: 950, y: 420 });

        // Delete note and confirm undo toast sits cleanly above bottom nav bar
        await addedNote.locator('.note-del-btn').click();
        await expect(page.locator('#undo-toast')).toBeVisible();
        const toastBox = await page.locator('#undo-toast').boundingBox();
        const navBox = await page.locator('#mobile-nav-bar').boundingBox();
        expect(toastBox.y + toastBox.height).toBeLessThanOrEqual(navBox.y + 1);

        // Undo restores note
        await page.locator('#undo-toast .undo-toast-btn').click();
        await expect(page.locator(`.post-it[data-id="${addedId}"]`)).toBeVisible();

        // Upload PNG photo and animated GIF on mobile
        await page.locator('#photo-file-input').setInputFiles([
            { name: 'mobile-photo.png', mimeType: 'image/png', buffer: createTestPng(160, 110) },
            { name: 'mobile-anim.gif', mimeType: 'image/gif', buffer: createTestGif(80, 56) }
        ]);
        const photo = page.locator('.media-note.is-photo');
        const gif = page.locator('.media-note.is-gif');
        await expect(photo).toHaveCount(1);
        await expect(gif).toHaveCount(1);
        await expect(photo.locator('.media-resize-handle')).toBeHidden();
        await expect(gif.locator('.media-resize-handle')).toBeHidden();

        const mediaBoxes = await page.locator('.media-note').evaluateAll((els) =>
            els.map((el) => {
                const r = el.getBoundingClientRect();
                return { left: r.left, right: r.right };
            })
        );
        for (const mb of mediaBoxes) {
            expect(mb.left).toBeGreaterThanOrEqual(0);
            expect(mb.right).toBeLessThanOrEqual(390);
        }

        // Pause GIF toggles .is-paused
        await expect.poll(() => gif.locator('.media-img').evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
        await gif.locator('.gif-toggle-btn').click();
        await expect(gif).toHaveClass(/is-paused/);

        const health = await mon.assertClean();
        expect(health.consoleErrors).toEqual([]);
        expect(health.pageErrors).toEqual([]);
        expect(health.cspViolations).toEqual([]);
        expect(health.failedRequests).toEqual([]);
    });

    test('mobile Settings style switch, History bar tap inspection, manual adjust & 16px input guard', async ({ page }) => {
        const mon = attachStrictMonitors(page);
        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto('/');

        // Verify key inputs have >= 16px font-size on Timer & Board
        const timerInputSize = await page.locator('#custom-minutes').evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
        expect(timerInputSize).toBeGreaterThanOrEqual(16);

        await page.locator('#btn-mobile-tab-board').click();
        const noteInputSize = await page.locator('.post-it-body').first().evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
        expect(noteInputSize).toBeGreaterThanOrEqual(16);

        // Open Settings and switch Cork <-> Architect via Settings control
        await page.locator('#btn-open-settings').click();
        await expect(page.locator('#settings-modal')).toHaveAttribute('open', '');
        const goalInputSize = await page.locator('#setting-daily-goal').evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
        expect(goalInputSize).toBeGreaterThanOrEqual(16);

        await page.locator('[data-settings-theme-choice="architect"]').click();
        await expect(page.locator('html')).toHaveAttribute('data-theme', 'architect');
        await page.locator('[data-settings-theme-choice="cork"]').click();
        await expect(page.locator('html')).toHaveAttribute('data-theme', 'cork');
        await page.locator('#btn-close-settings').click();

        // Open History, tap a bar, expand manual adjust, log 30m
        await page.locator('#btn-open-history').click();
        await expect(page.locator('#history-modal')).toHaveAttribute('open', '');

        const lastBar = page.locator('#history-chart .bar-col').last();
        await lastBar.click();
        await expect(lastBar).toHaveClass(/is-selected/);
        await expect(page.locator('#chart-hover-info')).not.toContainText('Touche ou survole');

        await page.locator('#btn-toggle-manual').click();
        const manualMinsSize = await page.locator('#manual-mins').evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
        expect(manualMinsSize).toBeGreaterThanOrEqual(16);

        const histOverflow = await page.evaluate(() => {
            const card = document.querySelector('#history-modal .modal-card');
            return card.scrollWidth > card.clientWidth + 1;
        });
        expect(histOverflow).toBe(false);

        await page.locator('#manual-mins').fill('30');
        await page.locator('#manual-log-form button[type="submit"]').click();
        await expect(page.locator('#stat-today')).toHaveText('0h 30m');

        const health = await mon.assertClean();
        expect(health.consoleErrors).toEqual([]);
        expect(health.pageErrors).toEqual([]);
        expect(health.cspViolations).toEqual([]);
        expect(health.failedRequests).toEqual([]);
    });
});
