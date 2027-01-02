const { test, expect } = require('@playwright/test');
const { createTestWav, attachStrictMonitors } = require('./helpers');

test.describe('Core FocusBoard Flows', () => {
    test('post-its CRUD, dragging from top & margin, priority, align, filter, hide done, undo', async ({ page }) => {
        const mon = attachStrictMonitors(page);
        await page.goto('/');

        // 2 welcome notes initially
        const notes = page.locator('.post-it');
        await expect(notes).toHaveCount(2);

        // Add new note while filtered on High (Haute) — verifies filter inheritance fix
        await page.locator('#priority-filters .filter-btn[data-prio="1"]').click();
        await page.locator('#btn-add-note').click();
        const visibleAfterAdd = page.locator('.post-it');
        await expect(visibleAfterAdd).toHaveCount(2); // welcome-1 (Haute) + newly added (Haute)
        const newNoteId = await visibleAfterAdd.last().getAttribute('data-id');
        const newNote = page.locator(`.post-it[data-id="${newNoteId}"]`);
        await expect(newNote.locator('.prio-badge')).toHaveText('Haute');
        await newNote.locator('textarea').fill('Préparer la réunion');

        // Switch back to All
        await page.locator('#priority-filters .filter-btn[data-prio="all"]').click();
        await expect(notes).toHaveCount(3);

        // Cycle priority on newNote: Haute -> Moyenne -> Basse -> Haute
        const prioBtn = newNote.locator('.prio-badge');
        await prioBtn.click();
        await expect(prioBtn).toHaveText('Moyenne');
        await prioBtn.click();
        await expect(prioBtn).toHaveText('Basse');

        // Drag from outer left padding margin
        const beforeBox = await newNote.boundingBox();
        await page.mouse.move(beforeBox.x + 6, beforeBox.y + beforeBox.height / 2);
        await page.mouse.down();
        await page.mouse.move(beforeBox.x + 86, beforeBox.y + beforeBox.height / 2 + 40, { steps: 5 });
        await page.mouse.up();
        const afterMarginDrag = await newNote.boundingBox();
        expect(afterMarginDrag.x - beforeBox.x).toBeGreaterThan(50);

        // Drag from top blank area
        await page.mouse.move(afterMarginDrag.x + 160, afterMarginDrag.y + 18);
        await page.mouse.down();
        await page.mouse.move(afterMarginDrag.x + 210, afterMarginDrag.y + 48, { steps: 5 });
        await page.mouse.up();
        const afterTopDrag = await newNote.boundingBox();
        expect(afterTopDrag.x - afterMarginDrag.x).toBeGreaterThan(30);

        // Align by priority
        await page.locator('#btn-sort-board').click();
        await page.waitForTimeout(450);

        // Check done + Masquer faits
        await newNote.locator('.note-check').check();
        await expect(newNote).toHaveClass(/is-done/);
        await page.locator('#chk-hide-done').check();
        await expect(notes).toHaveCount(2);
        await page.locator('#chk-hide-done').uncheck();
        await expect(notes).toHaveCount(3);

        // Delete + Undo
        await newNote.hover();
        await newNote.locator('.note-del-btn').click();
        await expect(page.locator('#undo-toast')).toBeVisible();
        await expect(page.locator('#undo-toast')).toContainText('Post-it supprimé');
        await expect(notes).toHaveCount(2);

        await page.locator('#undo-toast .undo-toast-btn').click();
        await expect(notes).toHaveCount(3);

        const health = await mon.assertClean();
        expect(health.consoleErrors).toEqual([]);
        expect(health.pageErrors).toEqual([]);
        expect(health.cspViolations).toEqual([]);
        expect(health.dialogs).toEqual([]);
        expect(health.failedRequests).toEqual([]);
    });

    test('flip clock timer, chrono, 1h HH:MM:SS, and inline reset confirmation guard', async ({ page }) => {
        const mon = attachStrictMonitors(page);
        await page.goto('/');

        // Nameplate hidden on idle
        await expect(page.locator('.flip-nameplate')).toHaveClass(/hidden/);
        await expect(page.locator('#timer-display')).toHaveAttribute('aria-label', '25:00');

        // Silent no-op when clicking reset on untouched timer
        await expect(page.locator('#btn-timer-finish')).toHaveClass(/hidden/);
        await page.locator('#btn-timer-reset').click();
        await expect(page.locator('#reset-confirm')).toHaveClass(/hidden/);

        // 1h preset shows HH group cleanly
        await page.locator('#timer-presets .preset-btn[data-mins="60"]').click();
        await expect(page.locator('#flip-group-hh')).not.toHaveClass(/hidden/);
        await expect(page.locator('#timer-display')).toHaveAttribute('aria-label', '1:00:00');

        // Back to 25m and start ticking
        await page.locator('#timer-presets .preset-btn[data-mins="25"]').click();
        await expect(page.locator('#flip-group-hh')).toHaveClass(/hidden/);
        await page.locator('#btn-timer-start').click();
        await expect(page.locator('.flip-nameplate')).toHaveClass(/hidden/);
        await expect(page.locator('#btn-timer-finish')).toBeVisible();
        await page.waitForTimeout(1300);
        const runningLabel = await page.locator('#timer-display').getAttribute('aria-label');
        expect(runningLabel).not.toBe('25:00');

        // Reset mid-session triggers inline confirmation (no window.confirm)
        await page.locator('#btn-timer-reset').click();
        await expect(page.locator('#reset-confirm')).toBeVisible();
        await expect(page.locator('#reset-confirm')).toContainText('Réinitialiser ?');

        // Clicking Non preserves active session
        await page.locator('#btn-reset-no').click();
        await expect(page.locator('#reset-confirm')).toHaveClass(/hidden/);
        expect(await page.locator('#timer-display').getAttribute('aria-label')).not.toBe('25:00');

        // Pause shows minimal 'En pause' label and keeps Finish visible
        await page.locator('#btn-timer-start').click();
        await expect(page.locator('.flip-nameplate')).not.toHaveClass(/hidden/);
        await expect(page.locator('#timer-status')).toHaveText('En pause');
        await expect(page.locator('#btn-timer-finish')).toBeVisible();

        // Confirm reset -> Oui
        await page.locator('#btn-timer-reset').click();
        await page.locator('#btn-reset-yes').click();
        await expect(page.locator('#timer-display')).toHaveAttribute('aria-label', '25:00');
        await expect(page.locator('.flip-nameplate')).toHaveClass(/hidden/);
        await expect(page.locator('#btn-timer-finish')).toHaveClass(/hidden/);

        // Chrono counts up and Finish ends & saves the session cleanly
        await page.locator('#mode-stopwatch').click();
        await expect(page.locator('#timer-display')).toHaveAttribute('aria-label', '00:00');
        await expect(page.locator('#btn-timer-finish')).toHaveClass(/hidden/);
        await page.locator('#btn-timer-start').click();
        await expect(page.locator('#btn-timer-finish')).toBeVisible();
        await page.waitForTimeout(1300);
        expect(await page.locator('#timer-display').getAttribute('aria-label')).not.toBe('00:00');
        await page.locator('#btn-timer-start').click();
        await expect(page.locator('#btn-timer-finish')).toBeVisible();
        await expect(page.locator('#btn-timer-finish')).toHaveText('Terminer');
        await page.locator('#btn-timer-finish').click();
        await expect(page.locator('#timer-display')).toHaveAttribute('aria-label', '00:00');
        await expect(page.locator('#timer-status')).toHaveText('Terminé');
        await expect(page.locator('#btn-timer-start')).toHaveText('Démarrer');
        await expect(page.locator('#btn-timer-finish')).toHaveClass(/hidden/);

        const health = await mon.assertClean();
        expect(health.dialogs).toEqual([]);
        expect(health.pageErrors).toEqual([]);
        expect(health.cspViolations).toEqual([]);
    });

    test('audio player upload, loop toggle, history modal, and settings FR/EN switch', async ({ page }) => {
        const mon = attachStrictMonitors(page);
        await page.goto('/');

        // Upload safe WAV audio
        await page.locator('#audio-file-input').setInputFiles({
            name: 'calm-tone.wav',
            mimeType: 'audio/wav',
            buffer: createTestWav()
        });
        await expect(page.locator('.playlist-item')).toHaveCount(1);
        await expect(page.locator('.playlist-item').first()).toContainText('calm-tone');
        await page.locator('#btn-loop').click();
        await expect(page.locator('#btn-loop')).toHaveAttribute('aria-pressed', 'true');

        // History modal: unboxed summary strip + collapsible manual adjust
        await page.locator('#btn-open-history').click();
        await expect(page.locator('#history-modal')).toHaveAttribute('open', '');
        await expect(page.locator('#manual-log-form')).toHaveClass(/hidden/);
        await page.locator('#btn-toggle-manual').click();
        await expect(page.locator('#manual-log-form')).toBeVisible();
        await page.locator('#manual-mins').fill('25');
        await page.locator('#manual-log-form button[type="submit"]').click();
        await expect(page.locator('#stat-today')).toHaveText('0h 25m');
        await page.keyboard.press('Escape');
        await expect(page.locator('#history-modal')).not.toHaveAttribute('open', '');

        // Settings modal: change daily goal + switch FR -> EN
        await page.locator('#btn-open-settings').click();
        await expect(page.locator('#settings-modal')).toHaveAttribute('open', '');
        // Close button should not hold focus on open
        const closeFocused = await page.evaluate(() => document.activeElement?.id === 'btn-close-settings');
        expect(closeFocused).toBe(false);

        await page.locator('#setting-daily-goal').fill('2');
        await page.locator('#setting-daily-goal').dispatchEvent('change');
        await page.locator('[data-lang-choice="en"]').click();
        await expect(page.locator('html')).toHaveAttribute('lang', 'en');
        await expect(page.locator('#settings-modal-title')).toHaveText('Settings');
        await expect(page.locator('#btn-add-note')).toHaveText('+ New note');
        await page.keyboard.press('Escape');

        // Check History reflects EN & 2h goal
        await page.locator('#btn-open-history').click();
        await expect(page.locator('#history-modal-title')).toHaveText('Work time history');
        await expect(page.locator('#history-progress-th')).toHaveText('Progress (goal 2h)');

        const health = await mon.assertClean();
        expect(health.consoleErrors).toEqual([]);
        expect(health.pageErrors).toEqual([]);
        expect(health.cspViolations).toEqual([]);
    });

    test('audio player accepts large local tracks (>150 MB) and notifies on invalid or >2 GB files', async ({ page }) => {
        const mon = attachStrictMonitors(page);
        await page.goto('/');

        // Drop a synthetic 450 MB .m4a file (streams locally via Object URL, no RAM copy)
        await page.evaluate(() => {
            const card = document.getElementById('player-card');
            const m4aHeader = new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x4D, 0x34, 0x41, 0x20]);
            const bigAudio = new File([m4aHeader], 'Minecraft Focus.m4a', { type: 'audio/mp4' });
            Object.defineProperty(bigAudio, 'size', { value: 450 * 1024 * 1024 });
            const evt = new Event('drop', { bubbles: true, cancelable: true });
            Object.defineProperty(evt, 'dataTransfer', { value: { files: [bigAudio] } });
            card.dispatchEvent(evt);
        });
        await expect(page.locator('.playlist-item')).toHaveCount(1);
        await expect(page.locator('.playlist-item').first()).toContainText('Minecraft Focus');

        // Dropping a >2 GB file shows a size notice toast instead of failing silently
        await page.evaluate(() => {
            const card = document.getElementById('player-card');
            const hugeAudio = new File(['stub'], 'too-huge.m4a', { type: 'audio/mp4' });
            Object.defineProperty(hugeAudio, 'size', { value: 2.5 * 1024 * 1024 * 1024 });
            const evt = new Event('drop', { bubbles: true, cancelable: true });
            Object.defineProperty(evt, 'dataTransfer', { value: { files: [hugeAudio] } });
            card.dispatchEvent(evt);
        });
        await expect(page.locator('.playlist-item')).toHaveCount(1);
        await expect(page.locator('#undo-toast')).toBeVisible();
        await expect(page.locator('#undo-toast')).toContainText('2 Go');

        // Dropping a blocked file type shows a type notice toast
        await page.evaluate(() => {
            const card = document.getElementById('player-card');
            const badFile = new File(['<svg></svg>'], 'evil.svg', { type: 'image/svg+xml' });
            const evt = new Event('drop', { bubbles: true, cancelable: true });
            Object.defineProperty(evt, 'dataTransfer', { value: { files: [badFile] } });
            card.dispatchEvent(evt);
        });
        await expect(page.locator('.playlist-item')).toHaveCount(1);
        await expect(page.locator('#undo-toast')).toContainText('MP3');

        const health = await mon.assertClean();
        expect(health.consoleErrors).toEqual([]);
        expect(health.pageErrors).toEqual([]);
        expect(health.cspViolations).toEqual([]);
    });
});
