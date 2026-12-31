const { test, expect } = require('@playwright/test');
const { attachStrictMonitors } = require('./helpers');

test.describe('FocusBoard Calm Base: Non-Stacking Notes, Flat Controls, Trashbin, Sound, Compact CCTV & Slim Cassette', () => {
    test('15 new post-its never stack, use single theme fastener, and stamp done notes', async ({ page }) => {
        const mon = attachStrictMonitors(page);
        await page.goto('/');

        const addBtn = page.locator('#btn-add-note');
        for (let i = 0; i < 13; i++) {
            await addBtn.click();
        }

        const notes = page.locator('.post-it');
        await expect(notes).toHaveCount(15);

        // No cycling fasteners or doodle stickers
        await expect(page.locator('.note-fastener-btn')).toHaveCount(0);
        await expect(page.locator('.note-sticker-btn')).toHaveCount(0);
        await expect(page.locator('.deco-sticker')).toHaveCount(0);

        // Verify no two notes stack directly on top of each other (slight edge overlap allowed)
        const boxes = await notes.evaluateAll((els) =>
            els.map((el) => ({
                id: el.dataset.id,
                x: parseFloat(el.style.left) || 0,
                y: parseFloat(el.style.top) || 0,
                w: el.offsetWidth || 252,
                h: el.offsetHeight || 152
            }))
        );
        for (let i = 0; i < boxes.length; i++) {
            for (let j = i + 1; j < boxes.length; j++) {
                const a = boxes[i];
                const b = boxes[j];
                const acx = a.x + a.w / 2;
                const acy = a.y + a.h / 2;
                const bcx = b.x + b.w / 2;
                const bcy = b.y + b.h / 2;
                const dist = Math.hypot(acx - bcx, acy - bcy);
                expect(dist).toBeGreaterThan(80);
            }
        }

        // Checking off a note triggers .is-done & .just-stamped rubber stamp animation
        const firstNote = notes.first();
        await firstNote.locator('.note-check').check();
        await expect(firstNote).toHaveClass(/is-done/);
        await expect(firstNote).toHaveClass(/just-stamped/);

        const health = await mon.assertClean();
        expect(health.consoleErrors).toEqual([]);
        expect(health.pageErrors).toEqual([]);
        expect(health.cspViolations).toEqual([]);
        expect(health.failedRequests).toEqual([]);
    });

    test('flat trashbin supports crumple delete, drag-to-trash highlight, restore, and empty', async ({ page }) => {
        const mon = attachStrictMonitors(page);
        await page.goto('/');

        // Create a dedicated note to test drag-to-trash + restore
        await page.locator('#btn-add-note').click();
        const notes = page.locator('.post-it');
        await expect(notes).toHaveCount(3);
        const noteA = notes.nth(1);
        const noteB = notes.nth(2);
        const noteBId = await noteB.getAttribute('data-id');
        await noteB.locator('.post-it-body').fill('Note à jeter');

        // Delete welcome-2 (noteA) via × button -> trash count becomes 1
        await noteA.hover();
        await noteA.locator('.note-del-btn').click();
        await expect(page.locator('#trash-bin-count')).toHaveText('1');

        // Drag noteB over the trashbin -> confirms .is-drag-target & .is-over-trash, then drop
        const liveNoteB = page.locator(`.post-it[data-id="${noteBId}"]`);
        const bin = page.locator('#board-trash-bin');
        const binBox = await bin.boundingBox();
        const noteBBox = await liveNoteB.boundingBox();
        await page.mouse.move(noteBBox.x + 120, noteBBox.y + 18);
        await page.mouse.down();
        await page.mouse.move(binBox.x + binBox.width / 2, binBox.y + binBox.height / 2, { steps: 10 });
        await expect(bin).toHaveClass(/is-drag-target/);
        await expect(liveNoteB).toHaveClass(/is-over-trash/);
        await page.mouse.up();

        await expect(page.locator('#trash-bin-count')).toHaveText('2');
        await expect(page.locator('.post-it')).toHaveCount(1);

        // Open full creased Trash Modal & check French labels + creased note card
        await bin.click();
        const modal = page.locator('#trash-modal');
        await expect(modal).toBeVisible();
        await expect(modal).toContainText('Corbeille');
        await expect(modal.locator('.trash-card.is-note')).toHaveCount(2);
        await expect(modal).toContainText('Note à jeter');
        await expect(modal).toContainText('Vider');

        // Restore the first creased card ("Note à jeter") -> closes modal & returns note to board
        await modal.locator('.trash-restore-btn').first().click();
        await expect(modal).toBeHidden();
        await expect(page.locator('#trash-bin-count')).toHaveText('1');
        await expect(page.locator('.post-it')).toHaveCount(2);

        // Re-open Trash Modal, empty remaining trash, and verify persistence across reload
        await bin.click();
        await expect(modal).toBeVisible();
        await page.locator('#btn-trash-empty').click();
        await expect(page.locator('#trash-bin-count')).toBeHidden();
        await expect(modal).toContainText('La corbeille est vide.');
        await page.reload();
        await expect(page.locator('#trash-bin-count')).toBeHidden();

        // One-click "Tout effacer" moves all notes to trash with varied crease patterns + undo toast restores them
        for (let i = 0; i < 6; i++) {
            await page.locator('#btn-add-note').click();
        }
        await expect(page.locator('.post-it')).toHaveCount(8);
        await page.locator('#btn-clear-board').click();
        await expect(page.locator('.post-it')).toHaveCount(0);
        await expect(page.locator('#trash-bin-count')).toHaveText('8');
        await expect(page.locator('#btn-clear-board')).toBeDisabled();

        // Verify Trash Modal shows all 8 notes with varied data-crease patterns
        await bin.click();
        await expect(modal).toBeVisible();
        await expect(modal.locator('.trash-card.is-note')).toHaveCount(8);
        const creases = await modal.locator('.trash-card.is-note').evaluateAll((els) => els.map((el) => el.dataset.crease));
        expect(new Set(creases).size).toBeGreaterThanOrEqual(2);
        await page.locator('#btn-close-trash').click();

        // Undo toast restores the whole cleared board
        await page.locator('#undo-toast .undo-toast-btn').click();
        await expect(page.locator('.post-it')).toHaveCount(8);
        await expect(page.locator('#trash-bin-count')).toBeHidden();

        const health = await mon.assertClean();
        expect(health.consoleErrors).toEqual([]);
        expect(health.pageErrors).toEqual([]);
        expect(health.cspViolations).toEqual([]);
        expect(health.failedRequests).toEqual([]);
    });

    test('sound toggle, hover-only cassette dropzone, collapsible Super text, big cam+cassette on tall viewport & slim cassette on 720p', async ({ page }) => {
        const mon = attachStrictMonitors(page);
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.goto('/');

        // Sound toggle defaults on -> click off -> persists across reload
        const soundBtn = page.locator('#btn-sound-toggle');
        await expect(soundBtn).toHaveAttribute('aria-pressed', 'true');
        await soundBtn.click();
        await expect(soundBtn).toHaveAttribute('aria-pressed', 'false');
        await expect(soundBtn).toHaveClass(/is-muted/);
        await page.reload();
        await expect(page.locator('#btn-sound-toggle')).toHaveAttribute('aria-pressed', 'false');

        // Cassette empty dropzone is collapsed at rest and expands on hover
        const playlistList = page.locator('#playlist-container');
        await expect.poll(() => playlistList.evaluate((el) => getComputedStyle(el).opacity)).toBe('0');
        await page.locator('#player-card').hover();
        await expect.poll(() => playlistList.evaluate((el) => Number(getComputedStyle(el).opacity))).toBeGreaterThan(0.9);

        // Switch Concentration to Super -> CCTV starts compact AND text underneath is collapsed
        await page.locator('[data-focus-choice="superhard"]').click();
        const cctv = page.locator('#cctv-shell');
        const player = page.locator('#player-card');
        await expect(cctv).toBeVisible();
        await expect(cctv).toHaveClass(/is-compact/);
        await expect(page.locator('.focus-slider-block')).toBeHidden();
        await expect(page.locator('.focus-meta-row')).toBeHidden();
        await expect(player).not.toHaveClass(/is-slim/);

        // On tall 1440x900 viewport: clicking compact CCTV expands BOTH big cam AND big cassette
        await cctv.click();
        await expect(cctv).not.toHaveClass(/is-compact/);
        await expect(player).not.toHaveClass(/is-slim/);
        await expect(player.locator('.cassette-window')).toBeVisible();

        const tallVh = page.viewportSize().height;
        const tallCctv = await cctv.boundingBox();
        const tallPlayer = await player.boundingBox();
        expect(tallCctv.y + tallCctv.height).toBeLessThanOrEqual(tallPlayer.y + 4);
        expect(tallPlayer.y + tallPlayer.height).toBeLessThanOrEqual(tallVh + 1);

        // Opening the collapsible summary reveals the reminder slider & status text
        await page.locator('#focus-hard-panel summary').click();
        await expect(page.locator('.focus-slider-block')).toBeVisible();
        await page.locator('#focus-hard-panel summary').click();
        await expect(page.locator('.focus-slider-block')).toBeHidden();

        // On short 1280x720 viewport: auto-shrinks cassette to slim bottom-pinned bar
        await page.setViewportSize({ width: 1280, height: 720 });
        await expect(player).toHaveClass(/is-slim/);
        await expect(player.locator('#track-title')).toBeVisible();
        await expect(player.locator('#btn-play')).toBeVisible();
        await expect(player.locator('#btn-next')).toBeVisible();
        await expect(player.locator('#audio-volume')).toBeVisible();
        await expect(player.locator('#btn-prev')).toBeHidden();
        await expect(player.locator('#btn-loop')).toBeHidden();
        await expect(player.locator('.cassette-window')).toBeHidden();

        const shortVh = page.viewportSize().height;
        const shortCctv = await cctv.boundingBox();
        const shortPlayer = await player.boundingBox();
        expect(shortCctv.y + shortCctv.height).toBeLessThanOrEqual(shortPlayer.y + 4);
        expect(shortPlayer.y + shortPlayer.height).toBeLessThanOrEqual(shortVh + 1);

        // Clicking minimize button collapses CCTV back to compact strip and restores full cassette
        await page.locator('#btn-cctv-compact').click();
        await expect(cctv).toHaveClass(/is-compact/);
        await expect(player).not.toHaveClass(/is-slim/);

        const health = await mon.assertClean();
        expect(health.consoleErrors).toEqual([]);
        expect(health.pageErrors).toEqual([]);
        expect(health.cspViolations).toEqual([]);
        expect(health.failedRequests).toEqual([]);
    });
});
