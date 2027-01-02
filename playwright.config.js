const { defineConfig, devices } = require('@playwright/test');

module.exports = defineConfig({
    testDir: './tests',
    fullyParallel: false,
    forbidOnly: !!process.env.CI,
    retries: process.env.CI ? 1 : 0,
    workers: 1,
    reporter: [['list']],
    use: {
        baseURL: 'http://127.0.0.1:4189',
        trace: 'on-first-retry',
        viewport: { width: 1280, height: 800 }
    },
    projects: [
        {
            name: 'chromium',
            use: { ...devices['Desktop Chrome'] }
        }
    ],
    webServer: {
        command: 'python3 -m http.server 4189 --bind 127.0.0.1 --directory app',
        url: 'http://127.0.0.1:4189',
        reuseExistingServer: false,
        timeout: 15000
    }
});
