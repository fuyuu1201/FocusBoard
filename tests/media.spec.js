const { test, expect } = require('@playwright/test');
const { createTestPng, createTestGif, attachStrictMonitors } = require('./helpers');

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

        // Delete both items and verify IndexedDB blob cleanup
        await photoAfter.hover();
        await photoAfter.locator('.media-del-btn').click();
        await expect(photoAfter).toHaveCount(0);

        // Deleting a second item commits the first item's IndexedDB deletion immediately
        await gifAfter.hover();
        await gifAfter.locator('.media-del-btn').click();
        await expect(gifAfter).toHaveCount(0);

        await page.waitForTimeout(200);
        const remainingKeys = await page.evaluate(async () => {
            return await window.WorkApp.mediaStore.getAllKeys();
        });
        // Second deleted item stays briefly for Undo window; force commit by checking reload prune
        await page.reload();
        await page.waitForTimeout(250);
        const keysAfterReload = await page.evaluate(async () => {
            return await window.WorkApp.mediaStore.getAllKeys();
        });
        expect(remainingKeys.length).toBeLessThanOrEqual(1);
        expect(keysAfterReload).toEqual([]);

        const health = await mon.assertClean();
        expect(health.consoleErrors).toEqual([]);
        expect(health.pageErrors).toEqual([]);
        expect(health.cspViolations).toEqual([]);
        expect(health.failedRequests).toEqual([]);
    });
});
