window.WorkApp = window.WorkApp || {};

(() => {
    const STORAGE_KEYS = {
        notes: 'focusboard_notes_v1',
        media: 'focusboard_media_v1',
        history: 'focusboard_history_v1',
        subjects: 'focusboard_subjects_v1',
        historyBySubject: 'focusboard_history_subjects_v1',
        activeSubject: 'focusboard_active_subject_v1',
        theme: 'focusboard_theme_v1',
        style: 'focusboard_style_v1',
        lang: 'focusboard_lang_v1',
        goal: 'focusboard_goal_hours_v1',
        tombstones: 'focusboard_note_tombstones_v1',
        subjectTombstones: 'focusboard_subject_tombstones_v1',
        historyOverrides: 'focusboard_history_overrides_v1',
        prefsUpdatedAt: 'focusboard_prefs_updated_v1',
        timerPrefs: 'focusboard_timer_prefs_v1',
        focusGuard: 'focusboard_focus_guard_v1',
        trash: 'focusboard_trash_v1',
        mediaTrash: 'focusboard_media_trash_v1',
        uiSounds: 'focusboard_ui_sounds_v1'
    };

    const TOMBSTONE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
    const MAX_FUTURE_SKEW_MS = 5 * 60 * 1000;
    const MAX_TOMBSTONES = 1000;
    const MAX_HISTORY_DAYS = 1500;
    const VALID_TIMER_MODES = new Set(['timer', 'stopwatch']);
    const VALID_FOCUS_MODES = new Set(['off', 'soft', 'hard', 'superhard']);

    const VALID_COLORS = new Set(['yellow', 'blue', 'green', 'rose', 'violet']);
    const VALID_FASTENERS = new Set(['pin', 'clip', 'washi-pink', 'washi-dots', 'washi-stripe', 'tape', 'corners']);
    const VALID_STICKERS = new Set(['', 'star', 'sparkle', 'heart', 'bolt', 'arrow', 'flower', 'check']);
    const MAX_TRASH_ITEMS = 120;
    const SUBJECT_PALETTE = [
        '#3E6B52', // Forest
        '#C46A3B', // Terracotta
        '#4F6D8A', // Slate Blue
        '#C89B3C', // Ochre
        '#8B5E83', // Plum
        '#B85D6E', // Rose
        '#3B7A7A', // Teal
        '#6B655E'  // Warm Charcoal
    ];
    const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
    const VALID_MEDIA_KINDS = new Set(['photo', 'gif']);
    const VALID_STYLES = new Set(['cork', 'architect']);
    const VALID_MODES = new Set(['light', 'dark']);
    const VALID_LANGS = new Set(['fr', 'en']);
    const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
    const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

    const safeGetItem = (key) => {
        try {
            return localStorage.getItem(key);
        } catch {
            return null;
        }
    };

    const safeSetItem = (key, value) => {
        try {
            localStorage.setItem(key, value);
        } catch {
            // Storage blocked or quota exceeded
        }
    };

    const safeRemoveItem = (key) => {
        try {
            localStorage.removeItem(key);
        } catch {
            // Storage blocked
        }
    };

    const loadJSON = (key, fallback) => {
        try {
            const raw = safeGetItem(key);
            return raw ? JSON.parse(raw) : fallback;
        } catch {
            return fallback;
        }
    };

    const saveJSON = (key, value) => {
        safeSetItem(key, JSON.stringify(value));
    };

    const getTodayKey = (dateObj = new Date()) => {
        const y = dateObj.getFullYear();
        const m = String(dateObj.getMonth() + 1).padStart(2, '0');
        const d = String(dateObj.getDate()).padStart(2, '0');
        return `${y}-${m}-${d}`;
    };

    const formatDuration = (totalSeconds) => {
        const safe = Math.max(0, Math.floor(totalSeconds));
        const hours = Math.floor(safe / 3600);
        const mins = Math.floor((safe % 3600) / 60);
        return `${hours}h ${String(mins).padStart(2, '0')}m`;
    };

    const formatGoalLabel = (hours) => {
        const val = Number(hours);
        if (!Number.isFinite(val)) return '4h';
        return Number.isInteger(val) ? `${val}h` : `${String(val).replace(/\.0$/, '')}h`;
    };

    const getGreetingKey = (hour = new Date().getHours()) => {
        if (hour >= 5 && hour < 12) return 'greetingMorning';
        if (hour >= 12 && hour < 18) return 'greetingAfternoon';
        if (hour >= 18 && hour < 23) return 'greetingEvening';
        return 'greetingNight';
    };

    const computeStableTilt = (id) => {
        const str = String(id || 'note');
        let hash = 0;
        for (let i = 0; i < str.length; i++) {
            hash = ((hash << 5) - hash) + str.charCodeAt(i);
            hash |= 0;
        }
        const normalized = ((Math.abs(hash) % 360) - 180) / 100; // -1.8deg .. +1.8deg
        return Math.abs(normalized) < 0.35 ? (normalized < 0 ? -0.55 : 0.55) : normalized;
    };

    const sanitizeGoalHours = (raw) => {
        if (raw === null || raw === undefined || raw === '') return null;
        const num = Number(raw);
        if (!Number.isFinite(num) || num <= 0) return null;
        const clamped = Math.max(0.5, Math.min(24, Math.round(num * 2) / 2));
        return clamped;
    };

    const sanitizeHistory = (raw) => {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
        const entries = [];
        for (const [k, v] of Object.entries(raw)) {
            if (FORBIDDEN_KEYS.has(k) || !ISO_DATE_RE.test(k)) continue;
            const secs = Number(v);
            if (!Number.isFinite(secs) || secs <= 0 || secs > 86400 * 7) continue;
            entries.push([k, Math.round(secs)]);
        }
        entries.sort((a, b) => b[0].localeCompare(a[0]));
        const clean = Object.create(null);
        for (let i = 0; i < Math.min(entries.length, MAX_HISTORY_DAYS); i++) {
            clean[entries[i][0]] = entries[i][1];
        }
        return Object.assign({}, clean);
    };

    const sanitizeSubjectColor = (raw, fallbackIdx = 0) => {
        if (typeof raw === 'string' && HEX_COLOR_RE.test(raw.trim())) {
            return raw.trim().toUpperCase();
        }
        return SUBJECT_PALETTE[fallbackIdx % SUBJECT_PALETTE.length];
    };

    const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F\uFFFE\uFFFF]/g;

    const sanitizeSubject = (raw, fallbackIdx = 0, nowMs = Date.now()) => {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
        const name = typeof raw.name === 'string'
            ? raw.name.replace(CONTROL_CHARS_RE, '').trim().slice(0, 40)
            : '';
        if (!name) return null;
        const id = typeof raw.id === 'string' && raw.id.trim()
            ? raw.id.trim().slice(0, 60)
            : `subj-${Date.now()}-${fallbackIdx}-${Math.random().toString(36).slice(2, 6)}`;
        if (FORBIDDEN_KEYS.has(id)) return null;
        return {
            id,
            name,
            color: sanitizeSubjectColor(raw.color, fallbackIdx),
            updatedAt: sanitizeTimestamp(raw.updatedAt, nowMs)
        };
    };

    const MAX_SUBJECTS = 24;
    const sanitizeSubjects = (raw, nowMs = Date.now()) => {
        if (!Array.isArray(raw)) return null;
        const seen = new Set();
        const result = [];
        raw.slice(0, MAX_SUBJECTS).forEach((item, idx) => {
            const clean = sanitizeSubject(item, idx, nowMs);
            if (!clean || seen.has(clean.id)) return;
            seen.add(clean.id);
            result.push(clean);
        });
        return result;
    };

    const MAX_SUBJECTS_PER_DAY = 32;

    const sanitizeHistoryBySubject = (raw) => {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
        const entries = [];
        for (const [dateKey, perSubj] of Object.entries(raw)) {
            if (FORBIDDEN_KEYS.has(dateKey) || !ISO_DATE_RE.test(dateKey)) continue;
            if (!perSubj || typeof perSubj !== 'object' || Array.isArray(perSubj)) continue;
            const subjPairs = [];
            for (const [subjId, v] of Object.entries(perSubj)) {
                if (FORBIDDEN_KEYS.has(subjId) || !subjId || subjId.length > 60) continue;
                const secs = Number(v);
                if (!Number.isFinite(secs) || secs <= 0 || secs > 86400 * 7) continue;
                subjPairs.push([subjId, Math.round(secs)]);
            }
            if (subjPairs.length > 0) {
                subjPairs.sort((a, b) => b[1] - a[1]);
                const dayMap = Object.create(null);
                for (let j = 0; j < Math.min(subjPairs.length, MAX_SUBJECTS_PER_DAY); j++) {
                    dayMap[subjPairs[j][0]] = subjPairs[j][1];
                }
                entries.push([dateKey, Object.assign({}, dayMap)]);
            }
        }
        entries.sort((a, b) => b[0].localeCompare(a[0]));
        const clean = Object.create(null);
        for (let i = 0; i < Math.min(entries.length, MAX_HISTORY_DAYS); i++) {
            clean[entries[i][0]] = entries[i][1];
        }
        return Object.assign({}, clean);
    };

    const sanitizeTimestamp = (raw, nowMs = Date.now()) => {
        if (raw === null || raw === undefined || raw === '') return 0;
        const num = Number(raw);
        if (!Number.isFinite(num) || num <= 0) return 0;
        const maxTs = Math.floor(nowMs + MAX_FUTURE_SKEW_MS);
        return Math.min(Math.round(num), maxTs);
    };

    const sanitizeTombstones = (raw, nowMs = Date.now()) => {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
        const entries = [];
        for (const [id, val] of Object.entries(raw)) {
            if (FORBIDDEN_KEYS.has(id) || !id || id.length > 80) continue;
            const ts = sanitizeTimestamp(val, nowMs);
            if (!ts) continue;
            if (nowMs - ts > TOMBSTONE_TTL_MS) continue;
            entries.push([id, ts]);
        }
        entries.sort((a, b) => b[1] - a[1]);
        const clean = Object.create(null);
        for (let i = 0; i < Math.min(entries.length, MAX_TOMBSTONES); i++) {
            clean[entries[i][0]] = entries[i][1];
        }
        return Object.assign({}, clean);
    };

    const sanitizeHistoryOverrides = (raw, nowMs = Date.now()) => {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
        const dateRe = /^\d{4}-\d{2}-\d{2}$/;
        const entries = [];
        for (const [dateKey, val] of Object.entries(raw)) {
            if (FORBIDDEN_KEYS.has(dateKey) || !dateRe.test(dateKey)) continue;
            const ts = sanitizeTimestamp(val, nowMs);
            if (!ts) continue;
            if (nowMs - ts > TOMBSTONE_TTL_MS) continue;
            entries.push([dateKey, ts]);
        }
        entries.sort((a, b) => b[1] - a[1]);
        const clean = Object.create(null);
        for (let i = 0; i < Math.min(entries.length, MAX_HISTORY_DAYS); i++) {
            clean[entries[i][0]] = entries[i][1];
        }
        return Object.assign({}, clean);
    };

    const sanitizeTimerPrefs = (raw) => {
        const defaults = { mode: 'timer', presetMinutes: 25, countWork: true };
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return defaults;
        const mode = VALID_TIMER_MODES.has(raw.mode) ? raw.mode : 'timer';
        const mins = Number(raw.presetMinutes);
        const presetMinutes = Number.isFinite(mins) && mins >= 1 && mins <= 300
            ? Math.round(mins)
            : 25;
        const countWork = typeof raw.countWork === 'boolean' ? raw.countWork : true;
        return { mode, presetMinutes, countWork };
    };

    const sanitizeCalcSignature = (raw) => {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
        const r = Number(raw.r);
        const g = Number(raw.g);
        const b = Number(raw.b);
        const luma = Number(raw.luma);
        const brightRatio = Number(raw.brightRatio);
        const aspect = Number(raw.aspect);
        const bottomEdge = Number(raw.bottomEdge);
        const topEdge = Number(raw.topEdge);
        const grid16 = Array.isArray(raw.grid16) && raw.grid16.length === 16
            ? raw.grid16.map(v => Math.max(0, Math.min(255, Math.round(Number(v) || 0))))
            : null;
        if (![r, g, b, luma, brightRatio, aspect, bottomEdge, topEdge].every(Number.isFinite) || !grid16) {
            return null;
        }
        return {
            r: Math.max(0, Math.min(255, Math.round(r))),
            g: Math.max(0, Math.min(255, Math.round(g))),
            b: Math.max(0, Math.min(255, Math.round(b))),
            luma: Math.max(0, Math.min(255, Math.round(luma))),
            brightRatio: Math.max(0, Math.min(1, Number(brightRatio.toFixed(3)))),
            aspect: Math.max(0.2, Math.min(5, Number(aspect.toFixed(3)))),
            bottomEdge: Math.max(0, Math.min(255, Number(bottomEdge.toFixed(2)))),
            topEdge: Math.max(0, Math.min(255, Number(topEdge.toFixed(2)))),
            grid16
        };
    };

    const sanitizeFocusGuardPrefs = (raw) => {
        const defaults = {
            mode: 'off',
            intervalMinutes: 5,
            sinkId: '',
            sinkLabel: '',
            dualScreen: false,
            allowPaper: true,
            camCompact: true,
            calcSignature: null
        };
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return defaults;
        const mode = VALID_FOCUS_MODES.has(raw.mode) ? raw.mode : 'off';
        const mins = Number(raw.intervalMinutes);
        const intervalMinutes = Number.isFinite(mins)
            ? Math.max(5, Math.min(10, Math.round(mins)))
            : 5;
        const sinkId = typeof raw.sinkId === 'string' ? raw.sinkId.trim().slice(0, 200) : '';
        const sinkLabel = typeof raw.sinkLabel === 'string' ? raw.sinkLabel.trim().slice(0, 120) : '';
        const dualScreen = typeof raw.dualScreen === 'boolean' ? raw.dualScreen : false;
        const allowPaper = typeof raw.allowPaper === 'boolean' ? raw.allowPaper : true;
        const camCompact = typeof raw.camCompact === 'boolean' ? raw.camCompact : true;
        const calcSignature = sanitizeCalcSignature(raw.calcSignature);
        return { mode, intervalMinutes, sinkId, sinkLabel, dualScreen, allowPaper, camCompact, calcSignature };
    };

    const sanitizeNote = (raw, fallbackIndex = 0, nowMs = Date.now()) => {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
        const id = typeof raw.id === 'string' && raw.id.trim()
            ? raw.id.trim().slice(0, 80)
            : `note-${Date.now()}-${fallbackIndex}-${Math.random().toString(36).slice(2, 6)}`;
        const priority = [1, 2, 3].includes(Number(raw.priority)) ? Number(raw.priority) : 2;
        const color = VALID_COLORS.has(raw.color) ? raw.color : 'yellow';
        const x = Number.isFinite(Number(raw.x)) ? Math.max(10, Math.min(2000, Math.round(Number(raw.x)))) : 40;
        const y = Number.isFinite(Number(raw.y)) ? Math.max(10, Math.min(1250, Math.round(Number(raw.y)))) : 36;
        const zIndex = Number.isFinite(Number(raw.zIndex)) ? Math.max(1, Math.min(100000, Math.round(Number(raw.zIndex)))) : 10;
        const tilt = Number.isFinite(Number(raw.tilt))
            ? Math.max(-2.5, Math.min(2.5, Number(raw.tilt)))
            : computeStableTilt(id);
        const createdAt = sanitizeTimestamp(raw.createdAt, nowMs);
        const updatedAt = sanitizeTimestamp(raw.updatedAt, nowMs);
        const fastener = typeof raw.fastener === 'string' && VALID_FASTENERS.has(raw.fastener)
            ? raw.fastener
            : undefined;
        const sticker = typeof raw.sticker === 'string' && VALID_STICKERS.has(raw.sticker)
            ? raw.sticker
            : '';

        const out = {
            id,
            text: typeof raw.text === 'string' ? raw.text.slice(0, 4000) : '',
            done: Boolean(raw.done),
            color,
            priority,
            x,
            y,
            zIndex,
            tilt,
            sticker,
            createdAt,
            updatedAt
        };
        if (fastener) out.fastener = fastener;
        return out;
    };

    const sanitizeTrash = (raw, nowMs = Date.now()) => {
        if (!Array.isArray(raw)) return [];
        const seen = new Set();
        const result = [];
        raw.slice(0, MAX_TRASH_ITEMS).forEach((item, idx) => {
            const clean = sanitizeNote(item, idx, nowMs);
            if (!clean || FORBIDDEN_KEYS.has(clean.id) || seen.has(clean.id)) return;
            seen.add(clean.id);
            clean.deletedAt = sanitizeTimestamp(item.deletedAt, nowMs) || nowMs;
            result.push(clean);
        });
        return result;
    };

    const sanitizeNotes = (raw, nowMs = Date.now()) => {
        if (!Array.isArray(raw)) return null;
        const seen = new Set();
        const result = [];
        raw.slice(0, 500).forEach((item, idx) => {
            const clean = sanitizeNote(item, idx, nowMs);
            if (!clean || FORBIDDEN_KEYS.has(clean.id) || seen.has(clean.id)) return;
            seen.add(clean.id);
            result.push(clean);
        });
        return result;
    };

    const sanitizeMediaItem = (raw, fallbackIndex = 0) => {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
        const id = typeof raw.id === 'string' && raw.id.trim()
            ? raw.id.slice(0, 80)
            : `media-${Date.now()}-${fallbackIndex}-${Math.random().toString(36).slice(2, 6)}`;
        const kind = VALID_MEDIA_KINDS.has(raw.kind) ? raw.kind : 'photo';
        const x = Number.isFinite(Number(raw.x)) ? Math.max(16, Math.min(2000, Math.round(Number(raw.x)))) : 80;
        const y = Number.isFinite(Number(raw.y)) ? Math.max(16, Math.min(1250, Math.round(Number(raw.y)))) : 80;
        const width = Number.isFinite(Number(raw.width)) ? Math.max(140, Math.min(520, Math.round(Number(raw.width)))) : (kind === 'gif' ? 240 : 220);
        const zIndex = Number.isFinite(Number(raw.zIndex)) ? Math.max(1, Math.min(100000, Math.round(Number(raw.zIndex)))) : 10;
        const tilt = Number.isFinite(Number(raw.tilt))
            ? Math.max(-2.5, Math.min(2.5, Number(raw.tilt)))
            : computeStableTilt(id);

        const fastener = typeof raw.fastener === 'string' && VALID_FASTENERS.has(raw.fastener)
            ? raw.fastener
            : undefined;
        const sticker = typeof raw.sticker === 'string' && VALID_STICKERS.has(raw.sticker)
            ? raw.sticker
            : '';

        const out = {
            id,
            kind,
            x,
            y,
            width,
            zIndex,
            tilt,
            sticker,
            caption: typeof raw.caption === 'string' ? raw.caption.slice(0, 140) : '',
            paused: kind === 'gif' ? Boolean(raw.paused) : false
        };
        if (fastener) out.fastener = fastener;
        return out;
    };

    const sanitizeMediaTrash = (raw, nowMs = Date.now()) => {
        if (!Array.isArray(raw)) return [];
        const seen = new Set();
        const result = [];
        raw.slice(0, MAX_TRASH_ITEMS).forEach((item, idx) => {
            const clean = sanitizeMediaItem(item, idx);
            if (!clean || FORBIDDEN_KEYS.has(clean.id) || seen.has(clean.id)) return;
            seen.add(clean.id);
            clean.deletedAt = sanitizeTimestamp(item.deletedAt, nowMs) || nowMs;
            result.push(clean);
        });
        return result;
    };

    const MAX_MEDIA_ITEMS = 12;
    const sanitizeMedia = (raw) => {
        if (!Array.isArray(raw)) return null;
        const seen = new Set();
        const result = [];
        raw.slice(0, MAX_MEDIA_ITEMS).forEach((item, idx) => {
            const clean = sanitizeMediaItem(item, idx);
            if (!clean || FORBIDDEN_KEYS.has(clean.id) || seen.has(clean.id)) return;
            seen.add(clean.id);
            result.push(clean);
        });
        return result;
    };

    const colorSchemeMeta = document.querySelector('meta[name="color-scheme"]');
    const osDarkQuery = window.matchMedia('(prefers-color-scheme: dark)');

    const getStoredMode = () => {
        const val = safeGetItem(STORAGE_KEYS.theme);
        return VALID_MODES.has(val) ? val : null;
    };

    const getStoredStyle = () => {
        const val = safeGetItem(STORAGE_KEYS.style);
        return VALID_STYLES.has(val) ? val : 'cork';
    };

    const getStoredLang = () => {
        const val = safeGetItem(STORAGE_KEYS.lang);
        return VALID_LANGS.has(val) ? val : 'fr';
    };

    const getStoredUiSounds = () => {
        const raw = safeGetItem(STORAGE_KEYS.uiSounds);
        if (raw === 'off') return false;
        if (raw === 'on') return true;
        return safeGetItem('focusboard.flipSound') !== 'off';
    };

    const getStoredGoalHours = () => {
        const parsed = sanitizeGoalHours(safeGetItem(STORAGE_KEYS.goal));
        return parsed !== null ? parsed : 4;
    };

    const getSystemMode = () => (osDarkQuery.matches ? 'dark' : 'light');
    const getEffectiveMode = () => getStoredMode() || getSystemMode();

    const loadedNotes = loadJSON(STORAGE_KEYS.notes, null);
    const loadedTrash = loadJSON(STORAGE_KEYS.trash, []);
    const loadedMediaTrash = loadJSON(STORAGE_KEYS.mediaTrash, []);
    const loadedMedia = loadJSON(STORAGE_KEYS.media, []);
    const loadedHistory = loadJSON(STORAGE_KEYS.history, {});
    const loadedSubjects = loadJSON(STORAGE_KEYS.subjects, []);
    const loadedHistoryBySubject = loadJSON(STORAGE_KEYS.historyBySubject, {});
    const cleanLoadedSubjects = Array.isArray(loadedSubjects) ? (sanitizeSubjects(loadedSubjects) || []) : [];
    const rawActiveSubject = safeGetItem(STORAGE_KEYS.activeSubject) || '';
    const validActiveSubject = cleanLoadedSubjects.some(s => s.id === rawActiveSubject) ? rawActiveSubject : '';
    const rawTombstones = loadJSON(STORAGE_KEYS.tombstones, null);
    const cleanTombstones = sanitizeTombstones(rawTombstones || {});
    if (rawTombstones && Object.keys(rawTombstones).length !== Object.keys(cleanTombstones).length) {
        saveJSON(STORAGE_KEYS.tombstones, cleanTombstones);
    }
    const rawSubjectTombstones = loadJSON(STORAGE_KEYS.subjectTombstones, null);
    const cleanSubjectTombstones = sanitizeTombstones(rawSubjectTombstones || {});
    if (rawSubjectTombstones && Object.keys(rawSubjectTombstones).length !== Object.keys(cleanSubjectTombstones).length) {
        saveJSON(STORAGE_KEYS.subjectTombstones, cleanSubjectTombstones);
    }
    const rawHistoryOverrides = loadJSON(STORAGE_KEYS.historyOverrides, null);
    const cleanHistoryOverrides = sanitizeHistoryOverrides(rawHistoryOverrides || {});
    if (rawHistoryOverrides && Object.keys(rawHistoryOverrides).length !== Object.keys(cleanHistoryOverrides).length) {
        saveJSON(STORAGE_KEYS.historyOverrides, cleanHistoryOverrides);
    }
    const loadedPrefsUpdatedAt = sanitizeTimestamp(safeGetItem(STORAGE_KEYS.prefsUpdatedAt));
    const loadedTimerPrefs = sanitizeTimerPrefs(loadJSON(STORAGE_KEYS.timerPrefs, null));
    const loadedFocusGuard = sanitizeFocusGuardPrefs(loadJSON(STORAGE_KEYS.focusGuard, null));

    const state = {
        notes: Array.isArray(loadedNotes) ? (sanitizeNotes(loadedNotes) || []) : [],
        trash: sanitizeTrash(loadedTrash),
        mediaTrash: sanitizeMediaTrash(loadedMediaTrash),
        noteTombstones: cleanTombstones,
        media: Array.isArray(loadedMedia) ? (sanitizeMedia(loadedMedia) || []) : [],
        hasStoredNotes: Array.isArray(loadedNotes),
        history: sanitizeHistory(loadedHistory) || {},
        subjects: cleanLoadedSubjects,
        subjectTombstones: cleanSubjectTombstones,
        historyOverrides: cleanHistoryOverrides,
        historyBySubject: sanitizeHistoryBySubject(loadedHistoryBySubject) || {},
        activeSubjectId: validActiveSubject,
        mode: getEffectiveMode(),
        visualTheme: getStoredStyle(),
        theme: getEffectiveMode(),
        lang: getStoredLang(),
        uiSoundsEnabled: getStoredUiSounds(),
        dailyGoalHours: getStoredGoalHours(),
        timerPrefs: loadedTimerPrefs,
        focusGuard: loadedFocusGuard,
        prefsUpdatedAt: loadedPrefsUpdatedAt,
        topZIndex: 10
    };

    const allZ = [
        ...state.notes.map(n => n.zIndex || 1),
        ...state.media.map(m => m.zIndex || 1)
    ];
    if (allZ.length > 0) {
        state.topZIndex = Math.max(...allZ, 10);
    }

    const syncThemeUI = () => {
        const storedMode = getStoredMode();
        const effectiveMode = storedMode || getSystemMode();
        const visualTheme = getStoredStyle();

        state.mode = effectiveMode;
        state.theme = effectiveMode;
        state.visualTheme = visualTheme;

        document.documentElement.dataset.theme = visualTheme;
        document.documentElement.dataset.mode = effectiveMode;

        if (colorSchemeMeta) {
            colorSchemeMeta.content = storedMode || 'light dark';
        }

        document.getElementById('icon-moon')?.classList.toggle('hidden', effectiveMode === 'dark');
        document.getElementById('icon-sun')?.classList.toggle('hidden', effectiveMode !== 'dark');

        document.querySelectorAll('[data-theme-choice], [data-settings-theme-choice]').forEach((btn) => {
            const choice = btn.dataset.themeChoice || btn.dataset.settingsThemeChoice;
            const active = choice === visualTheme;
            btn.classList.toggle('active', active);
            btn.setAttribute('aria-pressed', String(active));
        });
    };

    const refreshHeaderMeta = () => {
        const greetingLabel = document.getElementById('greeting-label');
        if (greetingLabel) {
            const key = getGreetingKey();
            greetingLabel.textContent = WorkApp.i18n ? WorkApp.i18n.t(key) : 'Bonjour';
        }

        const dateLabel = document.getElementById('current-date-label');
        if (dateLabel) {
            const locale = WorkApp.i18n ? WorkApp.i18n.getLocale() : 'fr-FR';
            dateLabel.textContent = new Date().toLocaleDateString(locale, {
                weekday: 'long',
                day: 'numeric',
                month: 'long'
            });
        }
    };

    const notifyCloudChange = (opts) => {
        WorkApp.cloudSync?.schedulePush?.(opts);
    };

    const touchPrefs = () => {
        state.prefsUpdatedAt = Date.now();
        safeSetItem(STORAGE_KEYS.prefsUpdatedAt, String(state.prefsUpdatedAt));
    };

    const setMobileTab = (tab) => {
        const next = tab === 'board' ? 'board' : 'timer';
        document.body.dataset.mobileTab = next;
        document.querySelectorAll('[data-mobile-tab-target]').forEach((btn) => {
            const active = btn.dataset.mobileTabTarget === next;
            btn.classList.toggle('active', active);
            btn.setAttribute('aria-pressed', String(active));
        });
    };

    const store = {
        state,
        STORAGE_KEYS,
        setMobileTab,
        VALID_COLORS,
        VALID_FASTENERS,
        VALID_STICKERS,
        MAX_TRASH_ITEMS,
        VALID_STYLES,
        VALID_MODES,
        VALID_LANGS,
        SUBJECT_PALETTE,
        MAX_SUBJECTS,
        MAX_MEDIA_ITEMS,
        TOMBSTONE_TTL_MS,
        MAX_FUTURE_SKEW_MS,
        MAX_TOMBSTONES,
        MAX_HISTORY_DAYS,
        FORBIDDEN_KEYS,
        safeGetItem,
        safeSetItem,
        safeRemoveItem,
        syncThemeUI,
        getTodayKey,
        formatDuration,
        formatGoalLabel,
        computeStableTilt,
        sanitizeTimestamp,
        sanitizeGoalHours,
        sanitizeHistory,
        sanitizeSubjects,
        sanitizeHistoryBySubject,
        sanitizeNote,
        sanitizeNotes,
        sanitizeTrash,
        sanitizeMediaTrash,
        sanitizeTombstones,
        sanitizeHistoryOverrides,
        sanitizeTimerPrefs,
        sanitizeFocusGuardPrefs,
        sanitizeMedia,
        refreshHeaderMeta,

        saveNotes(opts = {}) {
            state.hasStoredNotes = true;
            saveJSON(STORAGE_KEYS.notes, state.notes);
            if (opts.sync !== false) notifyCloudChange(opts);
        },

        saveTrash() {
            state.trash = sanitizeTrash(state.trash);
            saveJSON(STORAGE_KEYS.trash, state.trash);
        },

        saveMediaTrash() {
            state.mediaTrash = sanitizeMediaTrash(state.mediaTrash);
            saveJSON(STORAGE_KEYS.mediaTrash, state.mediaTrash);
        },

        isUiSoundEnabled() {
            return state.uiSoundsEnabled !== false;
        },

        syncSoundToggleUI() {
            const enabled = this.isUiSoundEnabled();
            const btn = document.getElementById('btn-sound-toggle');
            const iconOn = document.getElementById('icon-sound-on');
            const iconOff = document.getElementById('icon-sound-off');
            iconOn?.classList.toggle('hidden', !enabled);
            iconOff?.classList.toggle('hidden', enabled);
            if (btn) {
                btn.classList.toggle('is-muted', !enabled);
                btn.setAttribute('aria-pressed', String(enabled));
                const key = enabled ? 'soundToggleOnTitle' : 'soundToggleOffTitle';
                const label = WorkApp.i18n ? WorkApp.i18n.t(key) : key;
                btn.title = label;
                btn.setAttribute('aria-label', label);
            }
        },

        setUiSoundEnabled(enabled) {
            const next = Boolean(enabled);
            state.uiSoundsEnabled = next;
            safeSetItem(STORAGE_KEYS.uiSounds, next ? 'on' : 'off');
            safeSetItem('focusboard.flipSound', next ? 'on' : 'off');
            this.syncSoundToggleUI();
        },

        saveTombstones() {
            state.noteTombstones = sanitizeTombstones(state.noteTombstones);
            saveJSON(STORAGE_KEYS.tombstones, state.noteTombstones);
        },

        recordNoteDeletion(noteId, deletedAt = Date.now(), opts = {}) {
            if (typeof noteId !== 'string' || !noteId || noteId.length > 80 || FORBIDDEN_KEYS.has(noteId)) return;
            state.noteTombstones[noteId] = sanitizeTimestamp(deletedAt) || Date.now();
            this.saveTombstones();
            if (opts.sync !== false) notifyCloudChange(opts);
        },

        clearNoteDeletion(noteId) {
            if (typeof noteId !== 'string' || !noteId) return;
            if (Object.prototype.hasOwnProperty.call(state.noteTombstones, noteId)) {
                delete state.noteTombstones[noteId];
                this.saveTombstones();
            }
        },

        saveSubjectTombstones() {
            state.subjectTombstones = sanitizeTombstones(state.subjectTombstones);
            saveJSON(STORAGE_KEYS.subjectTombstones, state.subjectTombstones);
        },

        recordSubjectDeletion(subjectId, deletedAt = Date.now(), opts = {}) {
            if (typeof subjectId !== 'string' || !subjectId || subjectId.length > 60 || FORBIDDEN_KEYS.has(subjectId)) return;
            state.subjectTombstones[subjectId] = sanitizeTimestamp(deletedAt) || Date.now();
            this.saveSubjectTombstones();
            if (opts.sync !== false) notifyCloudChange(opts);
        },

        clearSubjectDeletion(subjectId) {
            if (typeof subjectId !== 'string' || !subjectId) return;
            if (Object.prototype.hasOwnProperty.call(state.subjectTombstones, subjectId)) {
                delete state.subjectTombstones[subjectId];
                this.saveSubjectTombstones();
            }
        },

        saveMedia() {
            saveJSON(STORAGE_KEYS.media, state.media);
        },

        saveSubjects(opts = {}) {
            saveJSON(STORAGE_KEYS.subjects, state.subjects);
            if (opts.sync !== false) notifyCloudChange(opts);
        },

        saveHistoryOverrides() {
            state.historyOverrides = sanitizeHistoryOverrides(state.historyOverrides);
            saveJSON(STORAGE_KEYS.historyOverrides, state.historyOverrides);
        },

        markHistoryOverride(dateKey, ts = Date.now()) {
            if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateKey || '')) || FORBIDDEN_KEYS.has(dateKey)) return;
            state.historyOverrides[dateKey] = sanitizeTimestamp(ts) || Date.now();
            this.saveHistoryOverrides();
        },

        saveHistory(opts = {}) {
            saveJSON(STORAGE_KEYS.history, state.history);
            saveJSON(STORAGE_KEYS.historyBySubject, state.historyBySubject);
            WorkApp.history?.refreshHeaderTotal();
            if (opts.sync !== false) notifyCloudChange(opts);
        },

        getSubjectById(id) {
            if (!id) return null;
            return state.subjects.find(s => s.id === id) || null;
        },

        getActiveSubject() {
            return this.getSubjectById(state.activeSubjectId);
        },

        setActiveSubject(id) {
            const next = (id && state.subjects.some(s => s.id === id)) ? id : '';
            state.activeSubjectId = next;
            if (next) {
                safeSetItem(STORAGE_KEYS.activeSubject, next);
            } else {
                safeRemoveItem(STORAGE_KEYS.activeSubject);
            }
            touchPrefs();
            notifyCloudChange();
            WorkApp.timer?.refreshSubjectUI?.();
        },

        addSubject(name, color) {
            if (state.subjects.length >= MAX_SUBJECTS) return null;
            const trimmed = typeof name === 'string' ? name.trim().slice(0, 40) : '';
            if (!trimmed) return null;
            const now = Date.now();
            const subject = {
                id: `subj-${now}-${Math.random().toString(36).slice(2, 6)}`,
                name: trimmed,
                color: sanitizeSubjectColor(color, state.subjects.length),
                updatedAt: now
            };
            state.subjects.push(subject);
            this.clearSubjectDeletion(subject.id);
            this.saveSubjects({ sync: false });
            this.setActiveSubject(subject.id);
            WorkApp.history?.renderHistoryModal();
            return subject;
        },

        updateSubjectColor(id, color) {
            const subj = this.getSubjectById(id);
            if (!subj) return false;
            subj.color = sanitizeSubjectColor(color, 0);
            subj.updatedAt = Date.now();
            this.saveSubjects();
            WorkApp.timer?.refreshSubjectUI?.();
            WorkApp.history?.renderHistoryModal();
            return true;
        },

        deleteSubject(id) {
            const idx = state.subjects.findIndex(s => s.id === id);
            if (idx === -1) return false;
            state.subjects.splice(idx, 1);
            this.recordSubjectDeletion(id, Date.now(), { sync: false });
            this.saveSubjects();
            if (state.activeSubjectId === id) {
                this.setActiveSubject('');
            } else {
                WorkApp.timer?.refreshSubjectUI?.();
            }
            WorkApp.history?.renderHistoryModal();
            return true;
        },

        addWorkSeconds(seconds, dateKey = getTodayKey(), subjectId = state.activeSubjectId, opts = {}) {
            if (!seconds || !Number.isFinite(seconds) || seconds <= 0) return;
            if (typeof dateKey !== 'string' || !ISO_DATE_RE.test(dateKey) || FORBIDDEN_KEYS.has(dateKey)) return;
            const nextTotal = Math.min(86400 * 7, (state.history[dateKey] || 0) + seconds);
            state.history[dateKey] = nextTotal;
            if (subjectId && state.subjects.some(s => s.id === subjectId)) {
                if (!state.historyBySubject[dateKey]) {
                    state.historyBySubject[dateKey] = {};
                }
                state.historyBySubject[dateKey][subjectId] = Math.min(nextTotal, (state.historyBySubject[dateKey][subjectId] || 0) + seconds);
            }
            if (state.historyOverrides && Object.prototype.hasOwnProperty.call(state.historyOverrides, dateKey)) {
                this.markHistoryOverride(dateKey);
            }
            const throttleMs = Number.isFinite(opts.cloudThrottleMs) ? opts.cloudThrottleMs : 120000;
            this.saveHistory(throttleMs > 0 ? { throttleMs } : {});
        },

        setWorkMinutes(minutesDelta, dateKey = getTodayKey(), subjectId = '') {
            if (!Number.isFinite(minutesDelta)) return;
            if (typeof dateKey !== 'string' || !ISO_DATE_RE.test(dateKey) || FORBIDDEN_KEYS.has(dateKey)) return;
            const deltaSec = Math.round(minutesDelta * 60);
            const current = state.history[dateKey] || 0;
            const next = Math.min(86400, Math.max(0, current + deltaSec));
            if (next === 0) {
                delete state.history[dateKey];
                delete state.historyBySubject[dateKey];
            } else {
                state.history[dateKey] = next;
                if (subjectId && state.subjects.some(s => s.id === subjectId)) {
                    const dayMap = state.historyBySubject[dateKey] || {};
                    const nextSubj = Math.max(0, (dayMap[subjectId] || 0) + deltaSec);
                    if (nextSubj === 0) {
                        delete dayMap[subjectId];
                    } else {
                        dayMap[subjectId] = Math.min(next, nextSubj);
                    }
                    if (Object.keys(dayMap).length === 0) {
                        delete state.historyBySubject[dateKey];
                    } else {
                        state.historyBySubject[dateKey] = dayMap;
                    }
                } else if (deltaSec < 0 && state.historyBySubject[dateKey]) {
                    // Ensure per-subject sum never exceeds total after negative untagged adjustment
                    const dayMap = state.historyBySubject[dateKey];
                    const sum = Object.values(dayMap).reduce((a, b) => a + b, 0);
                    if (sum > next && sum > 0) {
                        const scale = next / sum;
                        for (const [k, v] of Object.entries(dayMap)) {
                            const scaled = Math.round(v * scale);
                            if (scaled <= 0) delete dayMap[k];
                            else dayMap[k] = scaled;
                        }
                        if (Object.keys(dayMap).length === 0) delete state.historyBySubject[dateKey];
                    }
                }
            }
            if (deltaSec < 0 || (state.historyOverrides && Object.prototype.hasOwnProperty.call(state.historyOverrides, dateKey))) {
                this.markHistoryOverride(dateKey);
            }
            this.saveHistory();
        },

        setDayBreakdown(dateKey, { bySubject = {}, generalSeconds = 0 } = {}) {
            if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateKey || ''))) return;
            const MAX_DAY_SECONDS = 86400;
            const validIds = new Set((state.subjects || []).map(s => s.id));
            const cleanBySubject = {};
            let subjSum = 0;

            if (bySubject && typeof bySubject === 'object') {
                for (const [subjId, rawSecs] of Object.entries(bySubject)) {
                    if (!validIds.has(subjId)) continue;
                    const secs = Math.max(0, Math.min(MAX_DAY_SECONDS, Math.round(Number(rawSecs) || 0)));
                    if (secs <= 0) continue;
                    cleanBySubject[subjId] = secs;
                    subjSum += secs;
                }
            }

            const cleanGeneral = Math.max(0, Math.min(MAX_DAY_SECONDS, Math.round(Number(generalSeconds) || 0)));
            const total = Math.min(MAX_DAY_SECONDS, subjSum + cleanGeneral);

            if (total <= 0) {
                delete state.history[dateKey];
                delete state.historyBySubject[dateKey];
            } else {
                if (subjSum > total && subjSum > 0) {
                    const scale = total / subjSum;
                    let scaledSum = 0;
                    const entries = Object.entries(cleanBySubject);
                    entries.forEach(([k, v], idx) => {
                        const scaled = idx === entries.length - 1
                            ? Math.max(0, total - scaledSum)
                            : Math.round(v * scale);
                        if (scaled <= 0) delete cleanBySubject[k];
                        else {
                            cleanBySubject[k] = scaled;
                            scaledSum += scaled;
                        }
                    });
                }
                state.history[dateKey] = total;
                if (Object.keys(cleanBySubject).length === 0) {
                    delete state.historyBySubject[dateKey];
                } else {
                    state.historyBySubject[dateKey] = cleanBySubject;
                }
            }
            this.markHistoryOverride(dateKey);
            this.saveHistory({ throttleMs: 0 });
        },

        deleteHistoryDay(dateKey) {
            this.setDayBreakdown(dateKey, { bySubject: {}, generalSeconds: 0 });
        },

        setVisualTheme(theme) {
            const next = VALID_STYLES.has(theme) ? theme : 'cork';
            safeSetItem(STORAGE_KEYS.style, next);
            syncThemeUI();
            touchPrefs();
            notifyCloudChange();
        },

        setMode(mode) {
            if (!VALID_MODES.has(mode)) return;
            safeSetItem(STORAGE_KEYS.theme, mode);
            syncThemeUI();
            touchPrefs();
            notifyCloudChange();
        },

        toggleTheme() {
            const current = getEffectiveMode();
            const target = current === 'dark' ? 'light' : 'dark';
            if (target === getSystemMode()) {
                safeRemoveItem(STORAGE_KEYS.theme);
            } else {
                safeSetItem(STORAGE_KEYS.theme, target);
            }
            syncThemeUI();
            touchPrefs();
            notifyCloudChange();
        },

        setLanguage(lang) {
            const next = VALID_LANGS.has(lang) ? lang : 'fr';
            state.lang = next;
            safeSetItem(STORAGE_KEYS.lang, next);
            touchPrefs();
            notifyCloudChange();
            WorkApp.i18n?.applyAll();
        },

        setDailyGoalHours(hours) {
            const clean = sanitizeGoalHours(hours);
            if (clean === null) return false;
            state.dailyGoalHours = clean;
            safeSetItem(STORAGE_KEYS.goal, String(clean));
            touchPrefs();
            notifyCloudChange();
            WorkApp.history?.renderHistoryModal();
            return true;
        },

        setTimerPrefs(partial) {
            if (!partial || typeof partial !== 'object') return;
            state.timerPrefs = sanitizeTimerPrefs({
                ...state.timerPrefs,
                ...partial
            });
            saveJSON(STORAGE_KEYS.timerPrefs, state.timerPrefs);
            touchPrefs();
            notifyCloudChange();
        },

        setFocusGuardPrefs(partial) {
            if (!partial || typeof partial !== 'object') return;
            state.focusGuard = sanitizeFocusGuardPrefs({
                ...state.focusGuard,
                ...partial
            });
            saveJSON(STORAGE_KEYS.focusGuard, state.focusGuard);
        },

        buildFullBackup() {
            return {
                app: 'FocusBoard',
                version: 4,
                exportedAt: new Date().toISOString(),
                history: state.history,
                subjects: state.subjects,
                historyBySubject: state.historyBySubject,
                notes: state.notes,
                media: state.media,
                settings: {
                    dailyGoalHours: state.dailyGoalHours,
                    theme: state.visualTheme,
                    mode: state.mode,
                    lang: state.lang,
                    activeSubjectId: state.activeSubjectId,
                    focusGuard: {
                        mode: state.focusGuard.mode,
                        intervalMinutes: state.focusGuard.intervalMinutes
                    }
                }
            };
        },

        async buildFullBackupAsync() {
            const payload = this.buildFullBackup();
            const mediaBlobs = {};
            const ms = WorkApp.mediaStore;
            if (ms && state.media.length > 0) {
                for (const item of state.media) {
                    const blob = await ms.getBlob(item.id);
                    if (blob) {
                        const dataUrl = await ms.blobToDataUrl(blob);
                        if (dataUrl) mediaBlobs[item.id] = dataUrl;
                    }
                }
            }
            payload.mediaBlobs = mediaBlobs;
            return payload;
        },

        async restoreFullBackupAsync(parsed) {
            if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
                return { ok: false, errorKey: 'importErrInvalid' };
            }

            const hasHistory = parsed.history !== undefined;
            const hasNotes = parsed.notes !== undefined;
            const hasMedia = parsed.media !== undefined;
            const hasSubjects = parsed.subjects !== undefined;
            const hasHistoryBySubject = parsed.historyBySubject !== undefined;
            const hasSettings = parsed.settings && typeof parsed.settings === 'object' && !Array.isArray(parsed.settings);

            const cleanHistory = hasHistory ? sanitizeHistory(parsed.history) : null;
            const cleanNotes = hasNotes ? sanitizeNotes(parsed.notes) : null;
            const cleanMedia = hasMedia ? sanitizeMedia(parsed.media) : null;
            const cleanSubjects = hasSubjects ? sanitizeSubjects(parsed.subjects) : null;
            const cleanHistoryBySubject = hasHistoryBySubject ? sanitizeHistoryBySubject(parsed.historyBySubject) : null;

            if (hasHistory && cleanHistory === null) {
                return { ok: false, errorKey: 'importErrHistory' };
            }
            if (hasNotes && cleanNotes === null) {
                return { ok: false, errorKey: 'importErrNotes' };
            }
            if (cleanHistory === null && cleanNotes === null && cleanMedia === null && cleanSubjects === null && !hasSettings) {
                return { ok: false, errorKey: 'importErrEmpty' };
            }

            if (cleanSubjects !== null) {
                state.subjects = cleanSubjects;
                this.saveSubjects();
            }

            if (cleanHistoryBySubject !== null) {
                state.historyBySubject = cleanHistoryBySubject;
            } else if (cleanHistory !== null && !hasHistoryBySubject) {
                state.historyBySubject = {};
            }

            if (cleanHistory !== null) {
                state.history = cleanHistory;
                this.saveHistory();
            } else if (cleanHistoryBySubject !== null) {
                this.saveHistory();
            }

            if (cleanNotes !== null) {
                state.notes = cleanNotes;
                this.saveNotes();
            }

            if (cleanMedia !== null) {
                const ms = WorkApp.mediaStore;
                const rawBlobs = (parsed.mediaBlobs && typeof parsed.mediaBlobs === 'object' && !Array.isArray(parsed.mediaBlobs))
                    ? parsed.mediaBlobs
                    : {};
                const restoredMedia = [];
                const validIds = new Set();

                for (const item of cleanMedia) {
                    if (FORBIDDEN_KEYS.has(item.id)) continue;
                    const dataUrl = Object.prototype.hasOwnProperty.call(rawBlobs, item.id) ? rawBlobs[item.id] : null;
                    if (ms && dataUrl) {
                        const blob = ms.dataUrlToBlob(dataUrl);
                        if (blob) {
                            const processed = typeof ms.processImageFile === 'function'
                                ? await ms.processImageFile(blob)
                                : { ok: true, blob };
                            if (processed?.ok && processed.blob) {
                                await ms.putBlob(item.id, processed.blob);
                                restoredMedia.push(item);
                                validIds.add(item.id);
                            }
                        }
                    } else if (ms && (await ms.getBlob(item.id))) {
                        restoredMedia.push(item);
                        validIds.add(item.id);
                    }
                }

                state.media = restoredMedia;
                this.saveMedia();
                if (ms) await ms.pruneOrphans(validIds);
            }

            const allZ = [
                ...state.notes.map(n => n.zIndex || 1),
                ...state.media.map(m => m.zIndex || 1)
            ];
            state.topZIndex = allZ.length > 0 ? Math.max(...allZ, 10) : 10;

            if (hasSettings) {
                const s = parsed.settings;
                if (s.dailyGoalHours !== undefined) {
                    const cleanGoal = sanitizeGoalHours(s.dailyGoalHours);
                    if (cleanGoal !== null) {
                        state.dailyGoalHours = cleanGoal;
                        safeSetItem(STORAGE_KEYS.goal, String(cleanGoal));
                    }
                }
                if (VALID_STYLES.has(s.theme)) {
                    safeSetItem(STORAGE_KEYS.style, s.theme);
                }
                if (VALID_MODES.has(s.mode)) {
                    safeSetItem(STORAGE_KEYS.theme, s.mode);
                }
                syncThemeUI();
                if (VALID_LANGS.has(s.lang)) {
                    state.lang = s.lang;
                    safeSetItem(STORAGE_KEYS.lang, s.lang);
                }
                if (typeof s.activeSubjectId === 'string') {
                    this.setActiveSubject(s.activeSubjectId);
                }
                if (s.focusGuard && typeof s.focusGuard === 'object') {
                    this.setFocusGuardPrefs({
                        mode: s.focusGuard.mode,
                        intervalMinutes: s.focusGuard.intervalMinutes
                    });
                    WorkApp.focusGuard?.applyPrefs?.(state.focusGuard);
                }
                touchPrefs();
            }

            if (!state.subjects.some(s => s.id === state.activeSubjectId)) {
                this.setActiveSubject('');
            }

            WorkApp.whiteboard?.syncFromStore({ forceReloadMedia: true });
            WorkApp.timer?.refreshSubjectUI?.();
            WorkApp.i18n?.applyAll();
            WorkApp.history?.renderHistoryModal();

            return {
                ok: true,
                notesCount: state.notes.length,
                mediaCount: state.media.length,
                daysCount: Object.keys(state.history).length
            };
        }
    };

    syncThemeUI();
    document.documentElement.lang = state.lang;
    refreshHeaderMeta();

    document.getElementById('btn-theme-toggle')?.addEventListener('click', () => {
        store.toggleTheme();
    });

    document.querySelectorAll('[data-theme-choice]').forEach((btn) => {
        btn.addEventListener('click', () => {
            store.setVisualTheme(btn.dataset.themeChoice);
        });
    });

    document.querySelectorAll('[data-settings-theme-choice]').forEach((btn) => {
        btn.addEventListener('click', () => {
            store.setVisualTheme(btn.dataset.settingsThemeChoice);
        });
    });

    document.querySelectorAll('[data-mobile-tab-target]').forEach((btn) => {
        btn.addEventListener('click', () => {
            setMobileTab(btn.dataset.mobileTabTarget);
        });
    });
    setMobileTab(document.body.dataset.mobileTab || 'timer');

    osDarkQuery.addEventListener?.('change', () => {
        if (!getStoredMode()) syncThemeUI();
    });

    window.addEventListener('storage', (e) => {
        if (e.key === STORAGE_KEYS.theme || e.key === STORAGE_KEYS.style) {
            syncThemeUI();
        }
        if (e.key === STORAGE_KEYS.lang) {
            state.lang = getStoredLang();
            WorkApp.i18n?.applyAll();
        }
        if (e.key === STORAGE_KEYS.goal) {
            state.dailyGoalHours = getStoredGoalHours();
            WorkApp.history?.renderHistoryModal();
            WorkApp.settings?.refreshLanguage();
        }
        if (e.key === STORAGE_KEYS.notes) {
            const nextNotes = loadJSON(STORAGE_KEYS.notes, null);
            if (Array.isArray(nextNotes)) {
                state.notes = sanitizeNotes(nextNotes) || [];
                state.hasStoredNotes = true;
                const allZ = [
                    ...state.notes.map(n => n.zIndex || 1),
                    ...state.media.map(m => m.zIndex || 1)
                ];
                state.topZIndex = allZ.length > 0 ? Math.max(...allZ, 10) : 10;
                WorkApp.whiteboard?.syncFromStore?.();
            }
        }
        if (e.key === STORAGE_KEYS.tombstones) {
            state.noteTombstones = sanitizeTombstones(loadJSON(STORAGE_KEYS.tombstones, {}) || {});
        }
        if (e.key === STORAGE_KEYS.subjectTombstones) {
            state.subjectTombstones = sanitizeTombstones(loadJSON(STORAGE_KEYS.subjectTombstones, {}) || {});
        }
        if (e.key === STORAGE_KEYS.subjects) {
            const nextSubjects = loadJSON(STORAGE_KEYS.subjects, []);
            state.subjects = Array.isArray(nextSubjects) ? (sanitizeSubjects(nextSubjects) || []) : [];
            if (!state.subjects.some(s => s.id === state.activeSubjectId)) {
                state.activeSubjectId = '';
            }
            WorkApp.timer?.refreshSubjectUI?.();
            WorkApp.history?.renderHistoryModal();
        }
        if (e.key === STORAGE_KEYS.activeSubject) {
            const rawActive = safeGetItem(STORAGE_KEYS.activeSubject) || '';
            state.activeSubjectId = state.subjects.some(s => s.id === rawActive) ? rawActive : '';
            WorkApp.timer?.refreshSubjectUI?.();
        }
        if (e.key === STORAGE_KEYS.history || e.key === STORAGE_KEYS.historyBySubject) {
            state.history = sanitizeHistory(loadJSON(STORAGE_KEYS.history, {})) || {};
            state.historyBySubject = sanitizeHistoryBySubject(loadJSON(STORAGE_KEYS.historyBySubject, {})) || {};
            WorkApp.history?.refreshHeaderTotal();
            WorkApp.history?.renderHistoryModal();
        }
        if (e.key === STORAGE_KEYS.timerPrefs) {
            state.timerPrefs = sanitizeTimerPrefs(loadJSON(STORAGE_KEYS.timerPrefs, null));
            WorkApp.timer?.applyPrefs?.(state.timerPrefs);
        }
        if (e.key === STORAGE_KEYS.focusGuard) {
            state.focusGuard = sanitizeFocusGuardPrefs(loadJSON(STORAGE_KEYS.focusGuard, null));
            WorkApp.focusGuard?.applyPrefs?.(state.focusGuard);
        }
        if (e.key === STORAGE_KEYS.prefsUpdatedAt) {
            state.prefsUpdatedAt = sanitizeTimestamp(safeGetItem(STORAGE_KEYS.prefsUpdatedAt));
        }
        if (e.key === 'focusboard_cloud_sync_enabled_v1') {
            WorkApp.cloudSync?.handleStorageSyncFlag?.(e.newValue);
        }
    });

    WorkApp.store = store;
})();
