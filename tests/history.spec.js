const fs = require('fs');
const { test, expect } = require('@playwright/test');
const { attachStrictMonitors } = require('./helpers');

const isoOffset = (daysAgo) => {
    const d = new Date();
    d.setDate(d.getDate() - daysAgo);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
};

const readStoreZip = (buf) => {
    const entries = new Map();
    let offset = 0;
    while (offset + 30 <= buf.length) {
        const sig = buf.readUInt32LE(offset);
        if (sig !== 0x04034B50) break;
        const method = buf.readUInt16LE(offset + 8);
        const compSize = buf.readUInt32LE(offset + 18);
        const nameLen = buf.readUInt16LE(offset + 26);
        const extraLen = buf.readUInt16LE(offset + 28);
        const nameStart = offset + 30;
        const name = buf.subarray(nameStart, nameStart + nameLen).toString('utf-8');
        const dataStart = nameStart + nameLen + extraLen;
        expect(method).toBe(0);
        entries.set(name, buf.subarray(dataStart, dataStart + compSize).toString('utf-8'));
        offset = dataStart + compSize;
    }
    return entries;
};

test.describe('History Timeline, Interval Selector & Styled XLSX Export', () => {
    test('switches intervals, steps periods, scrolls timeline cleanly, and exports styled multi-sheet XLSX', async ({ page }) => {
        const mon = attachStrictMonitors(page);
        await page.goto('/');

        const d0 = isoOffset(0);
        const d5 = isoOffset(5);
        const d20 = isoOffset(20);
        const d45 = isoOffset(45);

        // Seed multi-month history + 2 subjects (including formula-like name)
        await page.evaluate(({ d0, d5, d20, d45 }) => {
            const subjects = [
                { id: 'subj-math', name: 'Maths', color: '#3E6B52', updatedAt: 1000 },
                { id: 'subj-evil', name: '=SUM(A1)', color: '#C46A3B', updatedAt: 1000 }
            ];
            const history = {
                [d0]: 5400,  // 90m
                [d5]: 3600,  // 60m
                [d20]: 7200, // 120m
                [d45]: 1800  // 30m
            };
            const historyBySubject = {
                [d0]: { 'subj-math': 3600, 'subj-evil': 1800 },
                [d5]: { 'subj-math': 3600 },
                [d20]: { 'subj-evil': 7200 },
                [d45]: { 'subj-math': 1800 }
            };
            localStorage.setItem('focusboard_subjects_v1', JSON.stringify(subjects));
            localStorage.setItem('focusboard_history_v1', JSON.stringify(history));
            localStorage.setItem('focusboard_history_subjects_v1', JSON.stringify(historyBySubject));
        }, { d0, d5, d20, d45 });

        await page.reload();
        await page.locator('#btn-open-history').click();
        await expect(page.locator('#history-modal')).toHaveAttribute('open', '');

        // Default 30j: 30 bars, scrollable, auto-scrolled toward latest day, no modal overflow
        await expect(page.locator('#history-chart .bar-col')).toHaveCount(30);
        await expect(page.locator('#btn-history-next')).toBeDisabled();
        await expect(page.locator('#stat-week')).toHaveText('4h 30m'); // d0 + d5 + d20
        await expect(page.locator('#stat-total')).toHaveText('5h 00m'); // all 4 entries

        await page.waitForTimeout(150);
        const scrollInfo30 = await page.evaluate(() => {
            const scroller = document.getElementById('history-chart-scroller');
            const card = document.querySelector('#history-modal .modal-card');
            return {
                scrollW: scroller.scrollWidth,
                clientW: scroller.clientWidth,
                scrollLeft: scroller.scrollLeft,
                cardOverflow: card.scrollWidth > card.clientWidth + 1
            };
        });
        expect(scrollInfo30.scrollW).toBeGreaterThan(scrollInfo30.clientW);
        expect(scrollInfo30.scrollLeft).toBeGreaterThan(0);
        expect(scrollInfo30.cardOverflow).toBe(false);

        // Scroll left toward earlier days
        await page.evaluate(() => {
            const scroller = document.getElementById('history-chart-scroller');
            scroller.scrollLeft = 0;
        });
        expect(await page.locator('#history-chart-scroller').evaluate((el) => el.scrollLeft)).toBe(0);

        // Switch to 7j: 7 bars, only d0 + d5
        await page.locator('#history-range-tabs [data-range="7"]').click();
        await expect(page.locator('#history-chart .bar-col')).toHaveCount(7);
        await expect(page.locator('#stat-week')).toHaveText('2h 30m');
        await expect(page.locator('#history-tbody tr')).toHaveCount(2);

        // Switch to 14j and step back/forward
        await page.locator('#history-range-tabs [data-range="14"]').click();
        await expect(page.locator('#history-chart .bar-col')).toHaveCount(14);
        await page.locator('#btn-history-prev').click();
        await expect(page.locator('#btn-history-next')).toBeEnabled();
        await expect(page.locator('#stat-week')).toHaveText('2h 00m'); // d20 only
        await page.locator('#btn-history-next').click();
        await expect(page.locator('#btn-history-next')).toBeDisabled();

        // Switch to Perso targeting d20 only
        await page.locator('#history-range-tabs [data-range="custom"]').click();
        await expect(page.locator('#history-custom-range')).toBeVisible();
        await page.locator('#history-custom-start').fill(isoOffset(22));
        await page.locator('#history-custom-start').dispatchEvent('change');
        await page.locator('#history-custom-end').fill(isoOffset(18));
        await page.locator('#history-custom-end').dispatchEvent('change');
        await expect(page.locator('#history-chart .bar-col')).toHaveCount(5);
        await expect(page.locator('#stat-week')).toHaveText('2h 00m');
        await expect(page.locator('#history-tbody tr')).toHaveCount(1);

        // Switch to 90j: 90 bars, includes all 4 entries (d45 included)
        await page.locator('#history-range-tabs [data-range="90"]').click();
        await expect(page.locator('#history-chart .bar-col')).toHaveCount(90);
        await expect(page.locator('#stat-week')).toHaveText('5h 00m');
        await expect(page.locator('#history-tbody tr')).toHaveCount(4);

        // Export styled XLSX for 90j
        const [download] = await Promise.all([
            page.waitForEvent('download'),
            page.locator('#btn-export-history-xlsx').click()
        ]);
        const suggested = download.suggestedFilename();
        expect(suggested).toMatch(/^focusboard-history-\d{4}-\d{2}-\d{2}_\d{4}-\d{2}-\d{2}\.xlsx$/);
        const xlsxPath = await download.path();
        const rawBuf = fs.readFileSync(xlsxPath);
        const zip = readStoreZip(rawBuf);

        for (const entryName of [
            '[Content_Types].xml',
            '_rels/.rels',
            'xl/workbook.xml',
            'xl/_rels/workbook.xml.rels',
            'xl/styles.xml',
            'xl/worksheets/sheet1.xml',
            'xl/worksheets/sheet2.xml'
        ]) {
            expect(zip.has(entryName), `missing ${entryName}`).toBe(true);
        }

        const stylesXml = zip.get('xl/styles.xml');
        expect(stylesXml).toContain('FF3E6B52');
        expect(stylesXml).toContain('FFC46A3B');

        const sheet1 = zip.get('xl/worksheets/sheet1.xml');
        expect(sheet1).toContain('Objectif 4h (%)');
        expect(sheet1).toContain('&apos;=SUM(A1) (min)');
        expect(sheet1.indexOf(d45)).toBeGreaterThan(-1);
        expect(sheet1.indexOf(d0)).toBeGreaterThan(sheet1.indexOf(d45));
        expect(sheet1).toContain('<f>SUM(');
        expect(sheet1).toContain('<f>AVERAGE(');

        const sheet2 = zip.get('xl/worksheets/sheet2.xml');
        expect(sheet2).toContain('Vue d&apos;ensemble');
        expect(sheet2).toContain('Répartition par matière');
        expect(sheet2).toContain('Moyenne par jour de la semaine');
        for (const dayName of ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche']) {
            expect(sheet2).toContain(dayName);
        }
        expect(sheet2).toContain('Par semaine (ISO)');
        expect(sheet2).toContain('-W');
        expect(sheet2).toContain('Par mois');
        expect(sheet2).toContain('Par an');

        // Switch to Tout: includes all entries
        await page.locator('#history-range-tabs [data-range="all"]').click();
        await expect(page.locator('#stat-week')).toHaveText('5h 00m');
        await expect(page.locator('#history-tbody tr')).toHaveCount(4);

        const health = await mon.assertClean();
        expect(health.consoleErrors).toEqual([]);
        expect(health.pageErrors).toEqual([]);
        expect(health.cspViolations).toEqual([]);
        expect(health.failedRequests).toEqual([]);
    });

    test('mobile (390x844): timeline scrolls horizontally without overflowing history modal card', async ({ page }) => {
        const mon = attachStrictMonitors(page);
        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto('/');

        await page.locator('#btn-open-history').click();
        await expect(page.locator('#history-modal')).toHaveAttribute('open', '');
        await expect(page.locator('#history-chart .bar-col')).toHaveCount(30);
        await expect(page.locator('#btn-export-history-xlsx')).toBeVisible();

        const mobileMetrics = await page.evaluate(() => {
            const scroller = document.getElementById('history-chart-scroller');
            const card = document.querySelector('#history-modal .modal-card');
            return {
                scrollerScrollW: scroller.scrollWidth,
                scrollerClientW: scroller.clientWidth,
                cardOverflow: card.scrollWidth > card.clientWidth + 1
            };
        });
        expect(mobileMetrics.scrollerScrollW).toBeGreaterThan(mobileMetrics.scrollerClientW);
        expect(mobileMetrics.cardOverflow).toBe(false);

        const health = await mon.assertClean();
        expect(health.consoleErrors).toEqual([]);
        expect(health.pageErrors).toEqual([]);
        expect(health.cspViolations).toEqual([]);
        expect(health.failedRequests).toEqual([]);
    });

    test('edits logged day hours/minutes inline and deletes an erroneous day', async ({ page }) => {
        const mon = attachStrictMonitors(page);
        await page.goto('/');

        const d0 = isoOffset(0);
        const d1 = isoOffset(1);

        await page.evaluate(({ d0, d1 }) => {
            const subjects = [
                { id: 'subj-phys', name: 'Physique', color: '#3E6B52', updatedAt: 1000 }
            ];
            const history = {
                [d0]: 20 * 3600 + 35 * 60, // 20h 35m
                [d1]: 23 * 3600 + 50 * 60  // 23h 50m
            };
            const historyBySubject = {
                [d0]: { 'subj-phys': 20 * 3600 + 35 * 60 },
                [d1]: { 'subj-phys': 23 * 3600 + 50 * 60 }
            };
            localStorage.setItem('focusboard_subjects_v1', JSON.stringify(subjects));
            localStorage.setItem('focusboard_history_v1', JSON.stringify(history));
            localStorage.setItem('focusboard_history_subjects_v1', JSON.stringify(historyBySubject));
        }, { d0, d1 });

        await page.reload();
        await page.locator('#btn-open-history').click();
        await expect(page.locator('#history-modal')).toHaveAttribute('open', '');
        await expect(page.locator('#stat-today')).toHaveText('20h 35m');
        await expect(page.locator('#history-tbody tr')).toHaveCount(2);

        // Edit today: 20h 35m -> 2h 15m
        const todayRow = page.locator(`#history-tbody tr[data-date-key="${d0}"]`);
        await todayRow.locator('.history-edit-btn').click();
        await expect(page.locator('.history-edit-row')).toBeVisible();
        await page.locator('.history-edit-hrs').fill('2');
        await page.locator('.history-edit-mins').fill('15');
        await page.locator('.history-edit-save').click();

        await expect(page.locator('.history-edit-row')).toHaveCount(0);
        await expect(page.locator('#stat-today')).toHaveText('2h 15m');
        await expect(page.locator('#header-today-total')).toHaveText('2h 15m');
        await expect(todayRow.locator('.mono-cell')).toHaveText('2h 15m');

        // Delete yesterday: 23h 50m -> removed
        const yestRow = page.locator(`#history-tbody tr[data-date-key="${d1}"]`);
        await yestRow.locator('.history-edit-btn').click();
        await page.locator('.history-edit-delete-btn').click();
        await expect(page.locator('.history-edit-delete-confirm')).toBeVisible();
        await page.locator('.history-edit-delete-yes').click();

        await expect(page.locator('#history-tbody tr')).toHaveCount(1);
        await expect(page.locator('#stat-total')).toHaveText('2h 15m');

        // Persist across reload
        await page.reload();
        await expect(page.locator('#header-today-total')).toHaveText('2h 15m');
        await page.locator('#btn-open-history').click();
        await expect(page.locator('#history-tbody tr')).toHaveCount(1);
        await expect(page.locator('#stat-total')).toHaveText('2h 15m');

        const health = await mon.assertClean();
        expect(health.consoleErrors).toEqual([]);
        expect(health.pageErrors).toEqual([]);
        expect(health.cspViolations).toEqual([]);
        expect(health.failedRequests).toEqual([]);
    });
});
