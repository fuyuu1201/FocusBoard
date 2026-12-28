const { test, expect } = require('@playwright/test');
const { attachStrictMonitors } = require('./helpers');

test.describe('Themes, Modes & GitHub Pages Readiness', () => {
    test('cycles all 4 theme/mode states with zero errors or CSP violations', async ({ page }) => {
        const mon = attachStrictMonitors(page);
        await page.goto('/');

        // Ensure cork/light
        await page.locator('[data-theme-choice="cork"]').click();
        if ((await page.locator('html').getAttribute('data-mode')) === 'dark') {
            await page.locator('#btn-theme-toggle').click();
        }
        await expect(page.locator('html')).toHaveAttribute('data-theme', 'cork');
        await expect(page.locator('html')).toHaveAttribute('data-mode', 'light');

        // cork/dark
        await page.locator('#btn-theme-toggle').click();
        await expect(page.locator('html')).toHaveAttribute('data-mode', 'dark');

        // architect/dark
        await page.locator('[data-theme-choice="architect"]').click();
        await expect(page.locator('html')).toHaveAttribute('data-theme', 'architect');
        await expect(page.locator('html')).toHaveAttribute('data-mode', 'dark');

        // architect/light
        await page.locator('#btn-theme-toggle').click();
        await expect(page.locator('html')).toHaveAttribute('data-theme', 'architect');
        await expect(page.locator('html')).toHaveAttribute('data-mode', 'light');

        const health = await mon.assertClean();
        expect(health.consoleErrors).toEqual([]);
        expect(health.pageErrors).toEqual([]);
        expect(health.cspViolations).toEqual([]);
        expect(health.failedRequests).toEqual([]);
    });

    test('relative asset paths, meta tags, favicon, and responsive viewports without overflow', async ({ page }) => {
        await page.goto('/');

        const meta = await page.evaluate(() => {
            const scripts = Array.from(document.querySelectorAll('script[src]')).map((s) => s.getAttribute('src'));
            const styles = Array.from(document.querySelectorAll('link[rel="stylesheet"]')).map((l) => l.getAttribute('href'));
            const favicon = document.querySelector('link[rel="icon"]')?.getAttribute('href') || '';
            const description = document.querySelector('meta[name="description"]')?.getAttribute('content') || '';
            return { title: document.title, scripts, styles, favicon, description };
        });

        expect(meta.title).toContain('FocusBoard');
        expect(meta.description.length).toBeGreaterThan(20);
        expect(meta.favicon).toBe("assets/logo.svg");

        for (const src of meta.scripts) {
            expect(src.startsWith('/')).toBe(false);
            expect(src).not.toContain('127.0.0.1');
            expect(src).not.toContain('localhost');
        }
        for (const href of meta.styles) {
            expect(href.startsWith('/')).toBe(false);
            expect(href).not.toContain('127.0.0.1');
        }

        // Desktop, tablet, mobile overflow check
        for (const vp of [
            { width: 1280, height: 800 },
            { width: 820, height: 900 },
            { width: 390, height: 844 }
        ]) {
            await page.setViewportSize(vp);
            const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
            expect(overflow).toBe(false);
        }
    });

    test('self-hosted local fonts load offline with strict CSP and zero Google Fonts requests', async ({ page }) => {
        const mon = attachStrictMonitors(page);
        const externalHits = [];
        await page.route('**/*', (route) => {
            const url = route.request().url();
            if (url.startsWith('http://127.0.0.1:') || url.startsWith('http://localhost:') || url.startsWith('data:') || url.startsWith('blob:')) {
                return route.continue();
            }
            externalHits.push(url);
            return route.abort('blockedbyclient');
        });

        await page.goto('/');

        // Create one sticky note so Shantell Sans renders immediately
        await page.locator('#btn-add-note').click();
        await page.evaluate(() => document.fonts.ready);

        // Switch to Architect so Instrument Serif + Space Grotesk load too
        await page.locator('[data-theme-choice="architect"]').click();
        await page.evaluate(() => document.fonts.ready);

        const audit = await page.evaluate(() => {
            const csp = document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute('content') || '';
            const googleLinks = Array.from(document.querySelectorAll('link[href]'))
                .map((l) => l.getAttribute('href') || '')
                .filter((h) => h.includes('fonts.googleapis.com') || h.includes('fonts.gstatic.com'));
            const loadedFamilies = [...new Set(
                Array.from(document.fonts)
                    .filter((f) => f.status === 'loaded')
                    .map((f) => f.family.replace(/^["']|["']$/g, ''))
            )].sort();
            return { csp, googleLinks, loadedFamilies };
        });

        expect(audit.googleLinks).toEqual([]);
        expect(audit.csp).toContain("style-src 'self';");
        expect(audit.csp).toContain("font-src 'self';");
        expect(audit.csp).not.toContain('fonts.googleapis.com');
        expect(audit.csp).not.toContain('fonts.gstatic.com');
        expect(audit.csp).not.toContain('unsafe-inline');
        expect(externalHits).toEqual([]);

        for (const fam of [
            'Barlow Condensed',
            'DM Sans',
            'Fraunces',
            'IBM Plex Mono',
            'Instrument Serif',
            'Shantell Sans',
            'Space Grotesk'
        ]) {
            expect(audit.loadedFamilies).toContain(fam);
        }

        const health = await mon.assertClean();
        expect(health.consoleErrors).toEqual([]);
        expect(health.pageErrors).toEqual([]);
        expect(health.cspViolations).toEqual([]);
        expect(health.failedRequests).toEqual([]);
    });
});
