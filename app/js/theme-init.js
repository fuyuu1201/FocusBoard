(() => {
    const MODE_KEY = 'focusboard_theme_v1';
    const STYLE_KEY = 'focusboard_style_v1';
    const LANG_KEY = 'focusboard_lang_v1';
    const root = document.documentElement;
    const meta = document.querySelector('meta[name="color-scheme"]');

    let savedStyle = null;
    let savedMode = null;
    let savedLang = null;
    try {
        savedStyle = localStorage.getItem(STYLE_KEY);
        savedMode = localStorage.getItem(MODE_KEY);
        savedLang = localStorage.getItem(LANG_KEY);
    } catch {
        // localStorage unavailable: fall back to defaults
    }

    root.dataset.theme = savedStyle === 'architect' ? 'architect' : 'cork';
    root.lang = savedLang === 'en' ? 'en' : 'fr';

    if (savedMode === 'light' || savedMode === 'dark') {
        root.dataset.mode = savedMode;
        if (meta) meta.content = savedMode;
    } else {
        const prefersDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches;
        root.dataset.mode = prefersDark ? 'dark' : 'light';
    }
})();
