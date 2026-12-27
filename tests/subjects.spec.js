const { test, expect } = require('@playwright/test');
const { attachStrictMonitors } = require('./helpers');

test.describe('Subjects (Matières) & Color-Coded History', () => {
    test('create subjects, choose colors, log hours per subject, render stacked bars, reload & delete safely', async ({ page }) => {
        const mon = attachStrictMonitors(page);
        await page.goto('/');

        // Open subject picker and add "Maths" with second swatch (#C46A3B)
        await page.click('#btn-subject-picker');
        await expect(page.locator('#subject-popover')).toBeVisible();
        await page.fill('#subject-name-input', 'Maths');
        await page.locator('#subject-color-row .subject-swatch').nth(1).click();
        await page.click('#subject-add-form button[type="submit"]');

        await expect(page.locator('#subject-active-name')).toHaveText('Maths');
        await expect(page.locator('#subject-popover')).toBeHidden();

        // Add "Physics" with third swatch (#4F6D8A)
        await page.click('#btn-subject-picker');
        await page.fill('#subject-name-input', 'Physics');
        await page.locator('#subject-color-row .subject-swatch').nth(2).click();
        await page.click('#subject-add-form button[type="submit"]');
        await expect(page.locator('#subject-active-name')).toHaveText('Physics');

        // Open history modal and log manual minutes for both subjects
        await page.click('#btn-open-history');
        await expect(page.locator('#history-modal')).toBeVisible();
        await page.click('#btn-toggle-manual');

        const options = await page.locator('#manual-subject option').allTextContents();
        expect(options).toContain('Maths');
        expect(options).toContain('Physics');

        // Log 60m Physics (already selected as active subject)
        await page.fill('#manual-mins', '60');
        await page.click('#manual-log-form button[type="submit"]');

        // Log 90m Maths
        const mathsVal = await page.locator('#manual-subject option', { hasText: 'Maths' }).getAttribute('value');
        await page.selectOption('#manual-subject', mathsVal);
        await page.fill('#manual-mins', '90');
        await page.click('#manual-log-form button[type="submit"]');

        // Verify total = 2h 30m, 2 stacked bar segments on today's bar, legend items, and stacked progress bar
        await expect(page.locator('#stat-today')).toHaveText('2h 30m');
        await expect(page.locator('#history-chart .bar-col').last().locator('.bar-seg')).toHaveCount(2);
        await expect(page.locator('#history-subject-legend')).toBeVisible();
        await expect(page.locator('#history-subject-legend .subject-legend-item')).toHaveCount(2);
        await expect(page.locator('#history-tbody tr').first().locator('.prog-seg')).toHaveCount(2);

        // Reload and verify subjects & stacked history persist
        await page.reload();
        await expect(page.locator('#subject-active-name')).toHaveText('Physics');
        await page.click('#btn-open-history');
        await expect(page.locator('#stat-today')).toHaveText('2h 30m');
        await expect(page.locator('#history-subject-legend .subject-legend-item')).toHaveCount(2);
        await page.click('#btn-close-history');

        // Delete "Physics" — active subject resets to None, total hours remain 2h 30m
        await page.click('#btn-subject-picker');
        await page.locator('.subject-item', { hasText: 'Physics' }).locator('.subject-del-btn').click();
        await expect(page.locator('#subject-active-name')).not.toHaveText('Physics');
        await expect(page.locator('#header-today-total')).toHaveText('2h 30m');

        const report = await mon.assertClean();
        expect(report.consoleErrors).toEqual([]);
        expect(report.pageErrors).toEqual([]);
        expect(report.cspViolations).toEqual([]);
        expect(report.dialogs).toEqual([]);
    });
});
