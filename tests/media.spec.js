const { test, expect } = require('@playwright/test');
const { createTestPng, createTestGif, createTestWav, attachStrictMonitors } = require('./helpers');

test.describe('Photos, GIFs & IndexedDB Persistence', () => {
    test('upload photo & GIF, theme framing, resize, caption, pause/play, reload & delete cleanup', async ({ page }) => {
        const mon = attachStrictMonitors(page);
        await page.goto('/');

        // Upload PNG photo and animated GIF
        await page.locator('#photo-file-input').setInputFiles([
            { name: 'study-desk.png', mimeType: 'image/png', buffer: createTestPng(160, 110) },
            { name: 'ambient.gif', mimeType: 'image/gif', buffer: createTestGif(80, 56) }
        ]);

        const photo = page.locator('.media-note.is-photo');
        const gif = page.locator('.media-note.is-gif');
        await expect(photo).toHaveCount(1);
        await expect(gif).toHaveCount(1);

        // Wait for IndexedDB blob URLs to load
        await expect(photo.locator('.media-img')).toHaveJSProperty('complete', true);
        await expect.poll(() => photo.locator('.media-img').evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
        await expect.poll(() => gif.locator('.media-img').evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);

        // Move the GIF to open board space so photo resizing/focus never overlaps it
        const gifStart = await gif.boundingBox();
        await page.mouse.move(gifStart.x + gifStart.width / 2, gifStart.y + 12);
        await page.mouse.down();
        await page.mouse.move(gifStart.x + 430, gifStart.y + 40, { steps: 6 });
        await page.mouse.up();

        // Verify Architect mode framing & sprocket holes
        await page.locator('[data-theme-choice="architect"]').click();
        await expect(gif.locator('.film-sprockets')).toHaveCount(2);

        // Caption & resize photo while keeping aspect ratio
        await photo.locator('.media-caption').fill('Desk reference');
        const beforeImg = await photo.locator('.media-img').boundingBox();
        const beforeRatio = beforeImg.width / beforeImg.height;

        await photo.hover();
        const handleBox = await photo.locator('.media-resize-handle').boundingBox();
        await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2);
        await page.mouse.down();
        await page.mouse.move(handleBox.x + 80, handleBox.y + 40, { steps: 5 });
        await page.mouse.up();

        const afterImg = await photo.locator('.media-img').boundingBox();
        const afterRatio = afterImg.width / afterImg.height;
        expect(afterImg.width).toBeGreaterThan(beforeImg.width + 40);
        expect(Math.abs(afterRatio - beforeRatio)).toBeLessThan(0.06);

        // Pause GIF onto canvas freeze frame
        await gif.hover();
        await gif.locator('.gif-toggle-btn').click();
        await expect(gif).toHaveClass(/is-paused/);
        await expect(gif.locator('.gif-freeze-canvas')).toBeVisible();

        // Reload and verify IndexedDB persistence + paused state + caption
        await page.reload();
        const photoAfter = page.locator('.media-note.is-photo');
        const gifAfter = page.locator('.media-note.is-gif');
        await expect(photoAfter).toHaveCount(1);
        await expect(gifAfter).toHaveCount(1);
        await expect(photoAfter.locator('.media-caption')).toHaveValue('Desk reference');
        await expect(gifAfter).toHaveClass(/is-paused/);
        await expect.poll(() => photoAfter.locator('.media-img').evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);

        // Delete both items -> moved to trashbin with previews intact until emptied
        await photoAfter.hover();
        await photoAfter.locator('.media-del-btn').click();
        await expect(photoAfter).toHaveCount(0);

        await gifAfter.hover();
        await gifAfter.locator('.media-del-btn').click();
        await expect(gifAfter).toHaveCount(0);

        await expect(page.locator('#trash-bin-count')).toHaveText('2');
        await page.locator('#board-trash-bin').click();
        const trashModal = page.locator('#trash-modal');
        await expect(trashModal).toBeVisible();
        await expect(trashModal.locator('.trash-card.is-photo')).toHaveCount(1);
        await expect(trashModal.locator('.trash-card.is-gif')).toHaveCount(1);
        await expect.poll(() => trashModal.locator('.trash-card.is-photo .trash-media-img').evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
        await expect.poll(() => trashModal.locator('.trash-card.is-gif .trash-media-img').evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);

        // Empty trashbin -> deletes IndexedDB blobs cleanly
        await page.locator('#btn-trash-empty').click();
        await expect(page.locator('#trash-bin-count')).toBeHidden();
        await page.reload();
        await page.waitForTimeout(250);
        const keysAfterReload = await page.evaluate(async () => {
            return await window.WorkApp.mediaStore.getAllKeys();
        });
        expect(keysAfterReload).toEqual([]);

        const health = await mon.assertClean();
        expect(health.consoleErrors).toEqual([]);
        expect(health.pageErrors).toEqual([]);
        expect(health.cspViolations).toEqual([]);
        expect(health.failedRequests).toEqual([]);
    });

    test('enforces 30 MB per photo/GIF limit and 12 total media items cap', async ({ page }) => {
        const mon = attachStrictMonitors(page);
        await page.goto('/');

        // Verify configured constants and >10 MB GIF acceptance + >30 MB rejection
        const limits = await page.evaluate(async () => {
            const gifHeader = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 1, 0, 1, 0, 0, 0, 0]);
            const gif15mb = new File([gifHeader], 'big.gif', { type: 'image/gif' });
            Object.defineProperty(gif15mb, 'size', { value: 15 * 1024 * 1024 });
            const res15 = await window.WorkApp.mediaStore.processImageFile(gif15mb);

            const gif35mb = new File([gifHeader], 'too-big.gif', { type: 'image/gif' });
            Object.defineProperty(gif35mb, 'size', { value: 35 * 1024 * 1024 });
            const res35 = await window.WorkApp.mediaStore.processImageFile(gif35mb);

            return {
                maxBytes: window.WorkApp.mediaStore.MAX_BLOB_BYTES,
                maxItems: window.WorkApp.store.MAX_MEDIA_ITEMS,
                res15Ok: res15.ok,
                res15Kind: res15.kind,
                res35Ok: res35.ok,
                res35Reason: res35.reason
            };
        });
        expect(limits.maxBytes).toBe(30 * 1024 * 1024);
        expect(limits.maxItems).toBe(12);
        expect(limits.res15Ok).toBe(true);
        expect(limits.res15Kind).toBe('gif');
        expect(limits.res35Ok).toBe(false);
        expect(limits.res35Reason).toBe('tooLarge');

        // Upload 13 items at once -> only 12 are accepted and toast notifies the 12-item limit
        const gifBuf = createTestGif(40, 30);
        const files = Array.from({ length: 13 }, (_, i) => ({
            name: `clip-${i + 1}.gif`,
            mimeType: 'image/gif',
            buffer: gifBuf
        }));
        await page.locator('#photo-file-input').setInputFiles(files);
        await expect(page.locator('.media-note')).toHaveCount(12);
        await expect(page.locator('#undo-toast')).toBeVisible();
        await expect(page.locator('#undo-toast')).toContainText('12 photos/GIFs max');

        const health = await mon.assertClean();
        expect(health.consoleErrors).toEqual([]);
        expect(health.pageErrors).toEqual([]);
        expect(health.cspViolations).toEqual([]);
        expect(health.failedRequests).toEqual([]);
    });
});

test.describe('Audio Playlist Persistence, Reordering & Deletion', () => {
    test('persists local tracks across reload, supports pointer & keyboard reorder, and cleans IndexedDB on delete', async ({ page }) => {
        const mon = attachStrictMonitors(page);
        await page.goto('/');

        const wav = createTestWav(0.2);
        await page.locator('#audio-file-input').setInputFiles([
            { name: 'Alpha.wav', mimeType: 'audio/wav', buffer: wav },
            { name: 'Beta.wav', mimeType: 'audio/wav', buffer: wav },
            { name: 'Gamma.wav', mimeType: 'audio/wav', buffer: wav }
        ]);

        const items = page.locator('.playlist-item');
        await expect(items).toHaveCount(3);
        await expect(items.nth(0)).toContainText('1. Alpha');
        await expect(items.nth(1)).toContainText('2. Beta');
        await expect(items.nth(2)).toContainText('3. Gamma');

        // Wait for IndexedDB writes to settle
        await expect.poll(async () => {
            return await page.evaluate(() => window.WorkApp.player.getStoredAudioKeys());
        }).toHaveLength(3);

        // Pointer drag: drag Gamma (index 2) to top (before Alpha)
        const gammaHandle = items.nth(2).locator('.playlist-drag-handle');
        const alphaBox = await items.nth(0).boundingBox();
        const gammaBox = await gammaHandle.boundingBox();
        await page.mouse.move(gammaBox.x + gammaBox.width / 2, gammaBox.y + gammaBox.height / 2);
        await page.mouse.down();
        await page.mouse.move(alphaBox.x + alphaBox.width / 2, alphaBox.y + 4, { steps: 6 });
        await expect(page.locator('#playlist-container')).toHaveAttribute('data-drop', 'true');
        await page.mouse.up();

        await expect(items.nth(0)).toContainText('1. Gamma');
        await expect(items.nth(1)).toContainText('2. Alpha');
        await expect(items.nth(2)).toContainText('3. Beta');

        // Keyboard reorder: grab Gamma (index 0) with Space, move down with ArrowDown, drop with Space
        const firstHandle = items.nth(0).locator('.playlist-drag-handle');
        await firstHandle.focus();
        await page.keyboard.press('Space');
        await expect(firstHandle).toHaveAttribute('aria-pressed', 'true');
        await page.keyboard.press('ArrowDown');
        await page.keyboard.press('Space');
        await expect(firstHandle).toHaveAttribute('aria-pressed', 'false');

        await expect(items.nth(0)).toContainText('1. Alpha');
        await expect(items.nth(1)).toContainText('2. Gamma');
        await expect(items.nth(2)).toContainText('3. Beta');

        // Select Beta so we verify active track restoration across reload
        await items.nth(2).locator('.playlist-track-btn').click();
        await expect(page.locator('#track-title')).toHaveText('Beta');

        // Reload and verify order, active track, and audio blob hydration
        await page.reload();
        await expect(items).toHaveCount(3);
        await expect(items.nth(0)).toContainText('1. Alpha');
        await expect(items.nth(1)).toContainText('2. Gamma');
        await expect(items.nth(2)).toContainText('3. Beta');
        await expect(items.nth(2)).toHaveClass(/active/);
        await expect(page.locator('#track-title')).toHaveText('Beta');

        // Delete middle track (Gamma) and verify active track (Beta) stays active
        await items.nth(1).locator('.playlist-delete-btn').click();
        await expect(items).toHaveCount(2);
        await expect(items.nth(0)).toContainText('1. Alpha');
        await expect(items.nth(1)).toContainText('2. Beta');
        await expect(items.nth(1)).toHaveClass(/active/);
        await expect(page.locator('#track-title')).toHaveText('Beta');

        // Verify IndexedDB cleaned up Gamma
        await expect.poll(async () => {
            return await page.evaluate(() => window.WorkApp.player.getStoredAudioKeys());
        }).toHaveLength(2);

        // Reload and confirm deletion persisted
        await page.reload();
        await expect(items).toHaveCount(2);
        await expect(items.nth(0)).toContainText('1. Alpha');
        await expect(items.nth(1)).toContainText('2. Beta');

        // Delete remaining tracks and verify empty state + empty IndexedDB
        await items.nth(0).locator('.playlist-delete-btn').click();
        await items.nth(0).locator('.playlist-delete-btn').click();
        await expect(items).toHaveCount(0);
        await expect(page.locator('.playlist-empty')).toBeVisible();
        await expect.poll(async () => {
            return await page.evaluate(() => window.WorkApp.player.getStoredAudioKeys());
        }).toEqual([]);

        const health = await mon.assertClean();
        expect(health.consoleErrors).toEqual([]);
        expect(health.pageErrors).toEqual([]);
        expect(health.cspViolations).toEqual([]);
        expect(health.failedRequests).toEqual([]);
    });
});
