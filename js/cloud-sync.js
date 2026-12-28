window.WorkApp = window.WorkApp || {};

(() => {
    const { store } = WorkApp;
    const {
        state,
        STORAGE_KEYS,
        VALID_STYLES,
        VALID_MODES,
        VALID_LANGS,
        MAX_SUBJECTS,
        TOMBSTONE_TTL_MS,
        FORBIDDEN_KEYS,
        safeGetItem,
        safeSetItem,
        safeRemoveItem,
        sanitizeTimestamp,
        sanitizeGoalHours,
        sanitizeHistory,
        sanitizeSubjects,
        sanitizeHistoryBySubject,
        sanitizeNotes,
        sanitizeTombstones,
        sanitizeTimerPrefs
    } = store;

    const FIREBASE_SDK_VERSION = '13.5.1';
    const SDK_BASE = `https://www.gstatic.com/firebasejs/${FIREBASE_SDK_VERSION}`;
    const SYNC_ENABLED_KEY = 'focusboard_cloud_sync_enabled_v1';
    const SCHEMA_VERSION = 1;
    const DEBOUNCE_MS = 2500;
    const FOCUS_PULL_THROTTLE_MS = 30000;
    const MAX_CLOUD_PAYLOAD_BYTES = 800 * 1024; // 800 KB guard (Firestore limit is 1 MiB)
    const MAX_NOTES = 500;
    const WELCOME_IDS = new Set(['welcome-1', 'welcome-2']);

    const FIREBASE_CONFIG = {
        apiKey: 'AIzaSyBWXsMl_A99uZbOgqNH-H-Erl_bKVu-IP8',
        authDomain: 'fuyuu-study-sync.firebaseapp.com',
        projectId: 'fuyuu-study-sync',
        storageBucket: 'fuyuu-study-sync.firebasestorage.app',
        messagingSenderId: '1021188001499',
        appId: '1:1021188001499:web:4195224c6845b4ba1486fe'
    };

    const t = (key, vars = null) => (WorkApp.i18n ? WorkApp.i18n.t(key, vars) : key);
    const isFileProtocol = () => window.location.protocol === 'file:';

    const saveJSONLocal = (key, value) => {
        safeSetItem(key, JSON.stringify(value));
    };

    const isPlainObject = (val) => Boolean(val) && typeof val === 'object' && !Array.isArray(val);

    const hasOwn = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);

    const stripForbiddenDeep = (raw) => {
        if (!isPlainObject(raw)) return {};
        const clean = Object.create(null);
        for (const [k, v] of Object.entries(raw)) {
            if (FORBIDDEN_KEYS.has(k)) continue;
            clean[k] = v;
        }
        return clean;
    };

    const sanitizePreferences = (raw, nowMs = Date.now()) => {
        const src = stripForbiddenDeep(raw);
        const timer = sanitizeTimerPrefs(src.timer);
        const dailyGoalHours = sanitizeGoalHours(src.dailyGoalHours);
        const theme = VALID_STYLES.has(src.theme) ? src.theme : 'cork';
        const mode = VALID_MODES.has(src.mode) ? src.mode : null;
        const lang = VALID_LANGS.has(src.lang) ? src.lang : 'fr';
        const rawActive = typeof src.activeSubjectId === 'string' ? src.activeSubjectId.trim().slice(0, 60) : '';
        const activeSubjectId = rawActive && !FORBIDDEN_KEYS.has(rawActive) ? rawActive : '';
        const updatedAt = sanitizeTimestamp(src.updatedAt, nowMs);

        return {
            updatedAt,
            dailyGoalHours: dailyGoalHours !== null ? dailyGoalHours : 4,
            theme,
            mode,
            lang,
            activeSubjectId,
            timer
        };
    };

    const sanitizeCloudPayload = (raw, nowMs = Date.now()) => {
        if (!isPlainObject(raw)) {
            return {
                schemaVersion: SCHEMA_VERSION,
                updatedAt: 0,
                notes: [],
                tombstones: {},
                history: {},
                subjects: [],
                subjectTombstones: {},
                historyBySubject: {},
                preferences: sanitizePreferences(null, nowMs)
            };
        }

        const top = stripForbiddenDeep(raw);
        const notes = sanitizeNotes(top.notes, nowMs) || [];
        const tombstones = sanitizeTombstones(top.tombstones, nowMs);
        const history = sanitizeHistory(top.history) || {};
        const subjects = sanitizeSubjects(top.subjects, nowMs) || [];
        const subjectTombstones = sanitizeTombstones(top.subjectTombstones, nowMs);
        const historyBySubject = sanitizeHistoryBySubject(top.historyBySubject) || {};
        const preferences = sanitizePreferences(top.preferences, nowMs);
        const validSubjectIds = new Set(subjects.map((s) => s.id));
        if (preferences.activeSubjectId && !validSubjectIds.has(preferences.activeSubjectId)) {
            preferences.activeSubjectId = '';
        }

        return {
            schemaVersion: SCHEMA_VERSION,
            updatedAt: sanitizeTimestamp(top.updatedAt, nowMs),
            notes,
            tombstones,
            history,
            subjects,
            subjectTombstones,
            historyBySubject,
            preferences
        };
    };

    const isUneditedWelcomeOnly = (payload) => {
        if (payload.notes.length === 0) return false;
        if (Object.keys(payload.tombstones).length > 0) return false;
        return payload.notes.every((n) => WELCOME_IDS.has(n.id) && !n.updatedAt);
    };

    const mergeCloudState = (localRaw, remoteRaw, nowMs = Date.now()) => {
        const local = sanitizeCloudPayload(localRaw, nowMs);
        const remote = sanitizeCloudPayload(remoteRaw, nowMs);

        // 1. Union tombstones keeping max timestamp, pruned to 30 days
        const mergedTombstones = Object.create(null);
        for (const src of [local.tombstones, remote.tombstones]) {
            for (const [id, ts] of Object.entries(src)) {
                if (FORBIDDEN_KEYS.has(id) || !id) continue;
                if (nowMs - ts > TOMBSTONE_TTL_MS) continue;
                mergedTombstones[id] = Math.max(mergedTombstones[id] || 0, ts);
            }
        }

        // 2. Avoid duplicating unedited welcome notes when a fresh device pulls real notes
        const localWelcomeOnly = isUneditedWelcomeOnly(local);
        const remoteWelcomeOnly = isUneditedWelcomeOnly(remote);
        const remoteHasContent = remote.notes.length > 0 || Object.keys(remote.tombstones).length > 0;
        const localHasContent = local.notes.length > 0 || Object.keys(local.tombstones).length > 0;

        const localNotes = (localWelcomeOnly && !remoteWelcomeOnly && remoteHasContent) ? [] : local.notes;
        const remoteNotes = (remoteWelcomeOnly && !localWelcomeOnly && localHasContent) ? [] : remote.notes;

        // 3. Merge notes by id + updatedAt, respecting tombstones
        const noteMap = new Map();
        for (const note of localNotes) {
            noteMap.set(note.id, note);
        }
        for (const note of remoteNotes) {
            const existing = noteMap.get(note.id);
            if (!existing || (note.updatedAt || 0) > (existing.updatedAt || 0)) {
                noteMap.set(note.id, note);
            }
        }

        const mergedNotes = [];
        for (const [id, note] of noteMap.entries()) {
            const deletedAt = hasOwn(mergedTombstones, id) ? mergedTombstones[id] : 0;
            const noteUpdatedAt = note.updatedAt || 0;
            if (deletedAt && deletedAt >= noteUpdatedAt) {
                // Deletion wins whenever deletedAt is newer or equal
                continue;
            }
            if (deletedAt && noteUpdatedAt > deletedAt) {
                // Note was intentionally restored/recreated after deletion
                delete mergedTombstones[id];
            }
            mergedNotes.push(note);
        }

        const finalNotes = mergedNotes.slice(0, MAX_NOTES);
        const finalTombstones = Object.assign({}, mergedTombstones);

        // 4. Union daily history taking higher duration per date
        const mergedHistory = Object.create(null);
        for (const src of [local.history, remote.history]) {
            for (const [dateKey, secs] of Object.entries(src)) {
                if (FORBIDDEN_KEYS.has(dateKey)) continue;
                mergedHistory[dateKey] = Math.max(mergedHistory[dateKey] || 0, secs);
            }
        }
        const finalHistory = Object.assign({}, mergedHistory);

        // 5. Union subject tombstones (30-day TTL) and merge subjects by id + updatedAt (capped at MAX_SUBJECTS)
        const mergedSubjectTombstones = Object.create(null);
        for (const src of [local.subjectTombstones, remote.subjectTombstones]) {
            for (const [id, ts] of Object.entries(src)) {
                if (FORBIDDEN_KEYS.has(id) || !id) continue;
                if (nowMs - ts > TOMBSTONE_TTL_MS) continue;
                mergedSubjectTombstones[id] = Math.max(mergedSubjectTombstones[id] || 0, ts);
            }
        }

        const subjectMap = new Map();
        for (const subj of local.subjects) {
            subjectMap.set(subj.id, subj);
        }
        for (const subj of remote.subjects) {
            const existing = subjectMap.get(subj.id);
            if (!existing) {
                if (subjectMap.size < MAX_SUBJECTS) {
                    subjectMap.set(subj.id, subj);
                }
            } else if ((subj.updatedAt || 0) > (existing.updatedAt || 0)) {
                subjectMap.set(subj.id, subj);
            }
        }

        const finalSubjects = [];
        for (const [id, subj] of subjectMap.entries()) {
            const deletedAt = hasOwn(mergedSubjectTombstones, id) ? mergedSubjectTombstones[id] : 0;
            const subjUpdatedAt = subj.updatedAt || 0;
            if (deletedAt && deletedAt >= subjUpdatedAt) {
                subjectMap.delete(id);
                continue;
            }
            if (deletedAt && subjUpdatedAt > deletedAt) {
                // Subject was intentionally restored/recreated after deletion
                delete mergedSubjectTombstones[id];
            }
            finalSubjects.push(subj);
        }
        const finalSubjectTombstones = Object.assign({}, mergedSubjectTombstones);

        // 6. Union per-subject daily history taking higher duration, clamped to day total
        const mergedBySubject = Object.create(null);
        for (const src of [local.historyBySubject, remote.historyBySubject]) {
            for (const [dateKey, perSubj] of Object.entries(src)) {
                if (FORBIDDEN_KEYS.has(dateKey) || !isPlainObject(perSubj)) continue;
                if (!mergedBySubject[dateKey]) mergedBySubject[dateKey] = Object.create(null);
                for (const [subjId, secs] of Object.entries(perSubj)) {
                    if (FORBIDDEN_KEYS.has(subjId)) continue;
                    const nextVal = Math.max(mergedBySubject[dateKey][subjId] || 0, secs);
                    const cap = finalHistory[dateKey] || nextVal;
                    mergedBySubject[dateKey][subjId] = Math.min(cap, nextVal);
                }
            }
        }
        const finalHistoryBySubject = Object.create(null);
        for (const [dateKey, perSubj] of Object.entries(mergedBySubject)) {
            const cleaned = Object.assign({}, perSubj);
            if (Object.keys(cleaned).length > 0) {
                finalHistoryBySubject[dateKey] = cleaned;
            }
        }

        // 7. Prefer newer preferences
        const chosenPrefs = remote.preferences.updatedAt > local.preferences.updatedAt
            ? { ...remote.preferences, timer: { ...remote.preferences.timer } }
            : { ...local.preferences, timer: { ...local.preferences.timer } };

        if (chosenPrefs.activeSubjectId && !subjectMap.has(chosenPrefs.activeSubjectId)) {
            chosenPrefs.activeSubjectId = '';
        }

        return {
            schemaVersion: SCHEMA_VERSION,
            updatedAt: Math.max(local.updatedAt, remote.updatedAt, nowMs),
            notes: finalNotes,
            tombstones: finalTombstones,
            history: finalHistory,
            subjects: finalSubjects,
            subjectTombstones: finalSubjectTombstones,
            historyBySubject: Object.assign({}, finalHistoryBySubject),
            preferences: chosenPrefs
        };
    };

    const estimatePayloadBytes = (payload) => {
        const serialized = JSON.stringify(payload);
        if (typeof TextEncoder === 'function') {
            return new TextEncoder().encode(serialized).length;
        }
        return serialized.length;
    };

    const inferAlternateProvider = (attemptedProvider) => (
        attemptedProvider === 'github' ? 'google' : 'github'
    );

    const providerLabel = (providerName) => (
        providerName === 'github' ? 'GitHub' : 'Google'
    );

    const formatAuthError = (code, attemptedProvider = 'google') => {
        switch (code) {
            case 'auth/account-exists-with-different-credential': {
                const alt = inferAlternateProvider(attemptedProvider);
                return {
                    key: 'cloudErrAccountExists',
                    vars: { provider: providerLabel(alt) },
                    kind: 'error'
                };
            }
            case 'auth/popup-closed-by-user':
            case 'auth/cancelled-popup-request':
                return { key: 'cloudErrPopupClosed', vars: null, kind: 'info' };
            case 'auth/popup-blocked':
                return { key: 'cloudErrPopupBlocked', vars: null, kind: 'error' };
            case 'auth/network-request-failed':
                return { key: 'cloudErrOffline', vars: null, kind: 'error' };
            default:
                return { key: 'cloudErrGeneric', vars: null, kind: 'error' };
        }
    };

    const detectUserProvider = (user) => {
        const providerId = user?.providerData?.[0]?.providerId || '';
        if (providerId.includes('github')) return 'GitHub';
        if (providerId.includes('google')) return 'Google';
        return 'Account';
    };

    const buildLocalPayload = () => {
        const raw = {
            schemaVersion: SCHEMA_VERSION,
            updatedAt: Date.now(),
            notes: state.notes,
            tombstones: state.noteTombstones,
            history: state.history,
            subjects: state.subjects,
            subjectTombstones: state.subjectTombstones,
            historyBySubject: state.historyBySubject,
            preferences: {
                updatedAt: state.prefsUpdatedAt || 0,
                dailyGoalHours: state.dailyGoalHours,
                theme: state.visualTheme,
                mode: state.mode,
                lang: state.lang,
                activeSubjectId: state.activeSubjectId,
                timer: state.timerPrefs
            }
        };
        return sanitizeCloudPayload(raw);
    };

    const canonicalizeValue = (val) => {
        if (Array.isArray(val)) return val.map(canonicalizeValue);
        if (isPlainObject(val)) {
            const out = {};
            for (const key of Object.keys(val).sort()) {
                out[key] = canonicalizeValue(val[key]);
            }
            return out;
        }
        return val;
    };

    const canonicalizeForDiff = (payload) => {
        const sortedNotes = [...(payload.notes || [])].sort((a, b) => String(a.id || '').localeCompare(String(b.id || '')));
        const sortedSubjects = [...(payload.subjects || [])].sort((a, b) => String(a.id || '').localeCompare(String(b.id || '')));
        return JSON.stringify(canonicalizeValue({
            notes: sortedNotes,
            tombstones: payload.tombstones,
            history: payload.history,
            subjects: sortedSubjects,
            subjectTombstones: payload.subjectTombstones,
            historyBySubject: payload.historyBySubject,
            preferences: payload.preferences
        }));
    };

    // Runtime state
    let sdkPromise = null;
    let resolvedSdk = null;
    let isLoadingSdk = false;
    let currentUser = null;
    let hasOptedIn = safeGetItem(SYNC_ENABLED_KEY) === '1';
    let isSigningIn = false;
    let pullInFlightPromise = null;
    let syncStatus = 'idle'; // 'idle' | 'synced' | 'syncing' | 'offline' | 'error'
    let lastFeedback = null; // { key, vars, kind }
    let debounceTimerId = null;
    let scheduledPushAt = 0;
    let lastPushAt = 0;
    let dirtyVersion = 0;
    let isDirty = false;
    let isSyncing = false;
    let isApplyingRemote = false;
    let lastPullAt = 0;
    let authUnsubscribe = null;

    // UI elements
    const getEls = () => ({
        fileNotice: document.getElementById('cloud-file-notice'),
        signedOutBox: document.getElementById('cloud-signed-out'),
        signedInBox: document.getElementById('cloud-signed-in'),
        btnGoogle: document.getElementById('btn-cloud-google'),
        btnGithub: document.getElementById('btn-cloud-github'),
        btnSyncNow: document.getElementById('btn-cloud-sync-now'),
        btnSignOut: document.getElementById('btn-cloud-signout'),
        userEmail: document.getElementById('cloud-user-email'),
        providerBadge: document.getElementById('cloud-provider-badge'),
        statusBadge: document.getElementById('cloud-status-badge'),
        statusText: document.getElementById('cloud-status-text'),
        feedbackEl: document.getElementById('cloud-feedback')
    });

    const STATUS_KEYS = {
        synced: 'cloudStatusSynced',
        syncing: 'cloudStatusSyncing',
        offline: 'cloudStatusOffline',
        error: 'cloudStatusError'
    };

    const showFeedback = (key, kind = 'error', vars = null) => {
        lastFeedback = { key, vars, kind };
        const { feedbackEl } = getEls();
        if (!feedbackEl) return;
        feedbackEl.textContent = t(key, vars);
        feedbackEl.classList.remove('hidden', 'is-error', 'is-success', 'is-info');
        feedbackEl.classList.add(kind === 'success' ? 'is-success' : kind === 'info' ? 'is-info' : 'is-error');
    };

    const clearFeedback = () => {
        lastFeedback = null;
        const { feedbackEl } = getEls();
        if (!feedbackEl) return;
        feedbackEl.textContent = '';
        feedbackEl.classList.add('hidden');
        feedbackEl.classList.remove('is-error', 'is-success', 'is-info');
    };

    const setStatus = (next) => {
        syncStatus = next;
        refreshUI();
    };

    const refreshUI = () => {
        const els = getEls();
        const fileMode = isFileProtocol();

        els.fileNotice?.classList.toggle('hidden', !fileMode);

        if (fileMode) {
            els.signedOutBox?.classList.add('hidden');
            els.signedInBox?.classList.add('hidden');
            return;
        }

        const signedIn = Boolean(currentUser);
        els.signedOutBox?.classList.toggle('hidden', signedIn);
        els.signedInBox?.classList.toggle('hidden', !signedIn);

        if (els.btnGoogle) els.btnGoogle.disabled = isLoadingSdk;
        if (els.btnGithub) els.btnGithub.disabled = isLoadingSdk;

        if (signedIn) {
            if (els.userEmail) {
                els.userEmail.textContent = currentUser.email || currentUser.displayName || detectUserProvider(currentUser);
            }
            if (els.providerBadge) {
                els.providerBadge.textContent = detectUserProvider(currentUser);
            }
            const statusClass = syncStatus === 'idle' ? 'synced' : syncStatus;
            if (els.statusBadge) {
                els.statusBadge.classList.remove('is-synced', 'is-syncing', 'is-offline', 'is-error');
                els.statusBadge.classList.add(`is-${statusClass}`);
            }
            if (els.statusText) {
                els.statusText.textContent = t(STATUS_KEYS[statusClass] || 'cloudStatusSynced');
            }
            if (els.btnSyncNow) {
                els.btnSyncNow.disabled = isSyncing;
            }
        }

        if (lastFeedback && els.feedbackEl && !els.feedbackEl.classList.contains('hidden')) {
            els.feedbackEl.textContent = t(lastFeedback.key, lastFeedback.vars);
        }
    };

    const applyMergedStateToStore = (merged) => {
        isApplyingRemote = true;
        try {
            state.notes = merged.notes;
            state.hasStoredNotes = true;
            state.noteTombstones = merged.tombstones;
            state.history = merged.history;
            state.subjects = merged.subjects;
            state.subjectTombstones = merged.subjectTombstones || {};
            state.historyBySubject = merged.historyBySubject;

            const allZ = [
                ...state.notes.map((n) => n.zIndex || 1),
                ...state.media.map((m) => m.zIndex || 1)
            ];
            state.topZIndex = allZ.length > 0 ? Math.max(...allZ, 10) : 10;

            saveJSONLocal(STORAGE_KEYS.notes, state.notes);
            saveJSONLocal(STORAGE_KEYS.tombstones, state.noteTombstones);
            saveJSONLocal(STORAGE_KEYS.history, state.history);
            saveJSONLocal(STORAGE_KEYS.subjects, state.subjects);
            saveJSONLocal(STORAGE_KEYS.subjectTombstones, state.subjectTombstones);
            saveJSONLocal(STORAGE_KEYS.historyBySubject, state.historyBySubject);

            const prefs = merged.preferences;
            state.prefsUpdatedAt = prefs.updatedAt || 0;
            safeSetItem(STORAGE_KEYS.prefsUpdatedAt, String(state.prefsUpdatedAt));

            const cleanGoal = sanitizeGoalHours(prefs.dailyGoalHours);
            if (cleanGoal !== null) {
                state.dailyGoalHours = cleanGoal;
                safeSetItem(STORAGE_KEYS.goal, String(cleanGoal));
            }
            if (VALID_STYLES.has(prefs.theme)) {
                safeSetItem(STORAGE_KEYS.style, prefs.theme);
            }
            if (VALID_MODES.has(prefs.mode)) {
                safeSetItem(STORAGE_KEYS.theme, prefs.mode);
            }
            if (VALID_LANGS.has(prefs.lang)) {
                state.lang = prefs.lang;
                safeSetItem(STORAGE_KEYS.lang, prefs.lang);
            }
            state.activeSubjectId = state.subjects.some((s) => s.id === prefs.activeSubjectId)
                ? prefs.activeSubjectId
                : '';
            if (state.activeSubjectId) {
                safeSetItem(STORAGE_KEYS.activeSubject, state.activeSubjectId);
            } else {
                safeRemoveItem(STORAGE_KEYS.activeSubject);
            }
            state.timerPrefs = sanitizeTimerPrefs(prefs.timer);
            saveJSONLocal(STORAGE_KEYS.timerPrefs, state.timerPrefs);

            store.syncThemeUI();
            WorkApp.whiteboard?.syncFromStore?.();
            WorkApp.timer?.refreshSubjectUI?.();
            WorkApp.timer?.applyPrefs?.(state.timerPrefs);
            WorkApp.i18n?.applyAll?.();
            WorkApp.history?.refreshHeaderTotal?.();
            WorkApp.history?.renderHistoryModal?.();
            WorkApp.settings?.refreshLanguage?.();
        } finally {
            isApplyingRemote = false;
        }
    };

    const getDocRef = (sdk, uid) => sdk.doc(sdk.db, 'users', uid, 'apps', 'focusboard');

    const handleFirestoreError = (err, showUserFeedback = false) => {
        const code = err?.code || '';
        if (code === 'permission-denied') {
            setStatus('error');
            showFeedback('cloudErrPermission', 'error');
            return;
        }
        if (code === 'resource-exhausted') {
            setStatus('error');
            showFeedback('cloudErrQuota', 'error');
            return;
        }
        if (navigator.onLine === false || code === 'unavailable') {
            setStatus('offline');
            if (showUserFeedback) showFeedback('cloudErrOffline', 'error');
            return;
        }
        setStatus('error');
        if (showUserFeedback) showFeedback('cloudErrSyncFailed', 'error');
    };

    const clearScheduledPush = () => {
        clearTimeout(debounceTimerId);
        debounceTimerId = null;
        scheduledPushAt = 0;
    };

    const pushPayload = async (payload, showUserFeedback = false, expectedVersion = dirtyVersion) => {
        if (!resolvedSdk || !currentUser || !hasOptedIn || isFileProtocol()) return false;
        const pushUid = currentUser.uid;
        const sizeBytes = estimatePayloadBytes(payload);
        if (sizeBytes > MAX_CLOUD_PAYLOAD_BYTES) {
            const sizeKb = Math.round(sizeBytes / 1024);
            const maxKb = Math.round(MAX_CLOUD_PAYLOAD_BYTES / 1024);
            setStatus('error');
            showFeedback('cloudErrPayloadTooLarge', 'error', { size: sizeKb, max: maxKb });
            if (!document.getElementById('settings-modal')?.open) {
                WorkApp.whiteboard?.showNotice?.('cloudErrPayloadTooLarge', { size: sizeKb, max: maxKb });
            }
            return false;
        }
        try {
            const ref = getDocRef(resolvedSdk, pushUid);
            await resolvedSdk.setDoc(ref, payload);
            if (!currentUser || currentUser.uid !== pushUid || !hasOptedIn) return false;
            lastPushAt = Date.now();
            if (dirtyVersion === expectedVersion) {
                clearScheduledPush();
                isDirty = false;
                setStatus('synced');
            } else {
                // Newer edit happened while setDoc was in flight
                isDirty = true;
                if (!debounceTimerId) schedulePush();
            }
            return true;
        } catch (err) {
            handleFirestoreError(err, showUserFeedback);
            return false;
        }
    };

    const pushNow = async (showUserFeedback = false) => {
        clearScheduledPush();
        if (!resolvedSdk || !currentUser || !hasOptedIn || isFileProtocol()) return false;
        if (navigator.onLine === false) {
            setStatus('offline');
            return false;
        }
        setStatus('syncing');
        const payload = buildLocalPayload();
        return pushPayload(payload, showUserFeedback);
    };

    const schedulePush = (opts = {}) => {
        if (isApplyingRemote || !currentUser || !hasOptedIn || isFileProtocol()) return;
        dirtyVersion += 1;
        isDirty = true;

        const throttleMs = Number.isFinite(opts?.throttleMs) && opts.throttleMs > 0 ? opts.throttleMs : 0;
        const delay = throttleMs > 0
            ? (lastPushAt > 0 ? Math.max(DEBOUNCE_MS, throttleMs - (Date.now() - lastPushAt)) : throttleMs)
            : DEBOUNCE_MS;
        const targetAt = Date.now() + delay;

        if (throttleMs > 0 && debounceTimerId && scheduledPushAt > 0 && scheduledPushAt <= targetAt) {
            return;
        }

        clearScheduledPush();
        scheduledPushAt = targetAt;
        debounceTimerId = setTimeout(() => {
            debounceTimerId = null;
            scheduledPushAt = 0;
            pushNow();
        }, delay);
    };

    const syncNow = async (reason = 'manual') => {
        if (isFileProtocol()) return false;
        const sdk = resolvedSdk || await loadSdk();
        if (!sdk || !currentUser || !hasOptedIn) return false;
        if (pullInFlightPromise) return pullInFlightPromise;
        if (navigator.onLine === false) {
            setStatus('offline');
            if (reason === 'manual') showFeedback('cloudErrOffline', 'error');
            return false;
        }

        const syncUid = currentUser.uid;
        isSyncing = true;
        setStatus('syncing');
        if (reason === 'manual') clearFeedback();

        pullInFlightPromise = (async () => {
            try {
                const ref = getDocRef(sdk, syncUid);
                const snap = await sdk.getDoc(ref);
                if (!currentUser || currentUser.uid !== syncUid || !hasOptedIn) return false;
                lastPullAt = Date.now();

                const versionAtSnapshot = dirtyVersion;
                const localPayload = buildLocalPayload();
                if (snap && snap.exists()) {
                    const remoteData = snap.data();
                    const remoteSanitized = sanitizeCloudPayload(remoteData);
                    const merged = mergeCloudState(localPayload, remoteSanitized);
                    applyMergedStateToStore(merged);

                    if (canonicalizeForDiff(merged) !== canonicalizeForDiff(remoteSanitized) || isDirty) {
                        const pushed = await pushPayload(merged, reason === 'manual', versionAtSnapshot);
                        return pushed;
                    }
                    if (dirtyVersion === versionAtSnapshot) {
                        clearScheduledPush();
                        isDirty = false;
                    }
                    setStatus('synced');
                    return true;
                }

                // First upload for this account
                const pushed = await pushPayload(localPayload, reason === 'manual', versionAtSnapshot);
                return pushed;
            } catch (err) {
                if (!currentUser || currentUser.uid !== syncUid || !hasOptedIn) return false;
                handleFirestoreError(err, reason === 'manual');
                return false;
            } finally {
                isSyncing = false;
                pullInFlightPromise = null;
                refreshUI();
            }
        })();

        return pullInFlightPromise;
    };

    const handleAuthChange = (user) => {
        if (user) {
            // Same-origin safety (C1): never silently opt in to FocusBoard sync just because
            // a sibling app on fuyuu1201.github.io signed into the shared Firebase Auth session.
            if (!hasOptedIn && safeGetItem(SYNC_ENABLED_KEY) !== '1') {
                currentUser = null;
                refreshUI();
                return;
            }
            hasOptedIn = true;
            currentUser = user;
            safeSetItem(SYNC_ENABLED_KEY, '1');
            refreshUI();
            if (lastPullAt === 0 && !pullInFlightPromise) {
                syncNow('auth');
            }
        } else {
            clearScheduledPush();
            isDirty = false;
            lastPullAt = 0;
            currentUser = null;
            syncStatus = 'idle';
            if (!isSigningIn) {
                hasOptedIn = false;
                safeRemoveItem(SYNC_ENABLED_KEY);
            }
            refreshUI();
        }
    };

    const loadSdk = () => {
        if (isFileProtocol()) return Promise.resolve(null);
        if (resolvedSdk) return Promise.resolve(resolvedSdk);
        if (sdkPromise) return sdkPromise;

        isLoadingSdk = true;
        refreshUI();

        sdkPromise = Promise.all([
            import(`${SDK_BASE}/firebase-app.js`),
            import(`${SDK_BASE}/firebase-auth.js`),
            import(`${SDK_BASE}/firebase-firestore.js`)
        ]).then(([appMod, authMod, fsMod]) => {
            const app = appMod.getApps?.().length ? appMod.getApp() : appMod.initializeApp(FIREBASE_CONFIG);
            const auth = authMod.getAuth(app);
            const db = fsMod.getFirestore(app);
            resolvedSdk = {
                app,
                auth,
                db,
                GoogleAuthProvider: authMod.GoogleAuthProvider,
                GithubAuthProvider: authMod.GithubAuthProvider,
                signInWithPopup: authMod.signInWithPopup,
                signOut: authMod.signOut,
                onAuthStateChanged: authMod.onAuthStateChanged,
                doc: fsMod.doc,
                getDoc: fsMod.getDoc,
                setDoc: fsMod.setDoc
            };
            if (!authUnsubscribe) {
                authUnsubscribe = resolvedSdk.onAuthStateChanged(auth, handleAuthChange);
            }
            return resolvedSdk;
        }).catch(() => {
            sdkPromise = null;
            resolvedSdk = null;
            setStatus('offline');
            return null;
        }).finally(() => {
            isLoadingSdk = false;
            refreshUI();
        });

        return sdkPromise;
    };

    const prewarm = () => {
        if (isFileProtocol() || resolvedSdk || sdkPromise) return;
        loadSdk();
    };

    const startPopupSignIn = (sdk, providerName) => {
        const provider = providerName === 'github'
            ? new sdk.GithubAuthProvider()
            : new sdk.GoogleAuthProvider();
        return sdk.signInWithPopup(sdk.auth, provider);
    };

    const signIn = (providerName = 'google') => {
        if (isFileProtocol()) {
            refreshUI();
            return Promise.resolve(false);
        }
        clearFeedback();

        const handleResult = async (popupPromise) => {
            try {
                const cred = await popupPromise;
                const signedUser = cred?.user || resolvedSdk?.auth?.currentUser || null;
                if (!signedUser) {
                    showFeedback('cloudErrGeneric', 'error');
                    return false;
                }
                // Explicit opt-in: also covers shared-session UIDs where onAuthStateChanged may not re-fire
                hasOptedIn = true;
                currentUser = signedUser;
                safeSetItem(SYNC_ENABLED_KEY, '1');
                clearFeedback();
                lastPullAt = 0;
                refreshUI();
                await syncNow('signin');
                return true;
            } catch (err) {
                const info = formatAuthError(err?.code, providerName);
                showFeedback(info.key, info.kind, info.vars);
                return false;
            } finally {
                isSigningIn = false;
            }
        };

        // Pre-warmed path: invoke signInWithPopup synchronously inside user gesture (Safari-safe)
        if (resolvedSdk) {
            isSigningIn = true;
            return handleResult(startPopupSignIn(resolvedSdk, providerName));
        }

        // Fast-click fallback: never fire async signInWithPopup after await (Safari blocks it)
        return loadSdk().then((sdk) => {
            if (!sdk) {
                showFeedback('cloudErrOffline', 'error');
                return false;
            }
            showFeedback('cloudErrSdkLoading', 'info');
            return false;
        });
    };

    const signOut = async () => {
        clearScheduledPush();

        if (isDirty && currentUser && hasOptedIn && resolvedSdk && navigator.onLine !== false) {
            try {
                await pushNow();
            } catch {
                // Best-effort flush before sign-out
            }
        }

        hasOptedIn = false;
        isDirty = false;
        lastPullAt = 0;
        safeRemoveItem(SYNC_ENABLED_KEY);
        clearFeedback();

        if (resolvedSdk) {
            try {
                await resolvedSdk.signOut(resolvedSdk.auth);
            } catch {
                // Ignore sign-out network errors; local sync flag is already cleared
            }
        }

        currentUser = null;
        syncStatus = 'idle';
        refreshUI();
    };

    const handleStorageSyncFlag = (newValue) => {
        if (newValue !== '1') {
            hasOptedIn = false;
            if (currentUser) {
                clearScheduledPush();
                isDirty = false;
                lastPullAt = 0;
                currentUser = null;
                syncStatus = 'idle';
                refreshUI();
            }
        }
    };

    // Wire UI buttons (present in index.html)
    const bindUI = () => {
        const els = getEls();
        els.btnGoogle?.addEventListener('click', () => {
            signIn('google');
        });
        els.btnGithub?.addEventListener('click', () => {
            signIn('github');
        });
        els.btnSyncNow?.addEventListener('click', () => {
            syncNow('manual');
        });
        els.btnSignOut?.addEventListener('click', () => {
            signOut();
        });
    };

    const flushBeforeHide = () => {
        if (isFileProtocol() || !currentUser || !hasOptedIn) return;
        WorkApp.timer?.flushWorkBuffer?.({ cloudThrottleMs: 0 });
        if (isDirty) {
            clearScheduledPush();
            pushNow();
        }
    };

    // Sync cadence listeners
    document.addEventListener('visibilitychange', () => {
        if (isFileProtocol() || !currentUser || !hasOptedIn) return;
        if (document.visibilityState === 'hidden') {
            flushBeforeHide();
        } else if (document.visibilityState === 'visible') {
            if (Date.now() - lastPullAt >= FOCUS_PULL_THROTTLE_MS) {
                syncNow('focus');
            }
        }
    });

    window.addEventListener('pagehide', flushBeforeHide);
    window.addEventListener('beforeunload', flushBeforeHide);

    window.addEventListener('online', () => {
        if (!currentUser || !hasOptedIn || isFileProtocol()) return;
        if (isDirty) pushNow();
        else if (syncStatus === 'offline') syncNow('online');
    });

    window.addEventListener('offline', () => {
        if (currentUser && hasOptedIn) setStatus('offline');
    });

    bindUI();
    refreshUI();

    // Lazy-load ONLY if the user previously enabled sync (zero network calls on anonymous boot)
    if (!isFileProtocol() && safeGetItem(SYNC_ENABLED_KEY) === '1') {
        loadSdk();
    }

    WorkApp.cloudSync = {
        FIREBASE_SDK_VERSION,
        SYNC_ENABLED_KEY,
        MAX_CLOUD_PAYLOAD_BYTES,
        TOMBSTONE_TTL_MS,
        isFileProtocol,
        sanitizeCloudPayload,
        mergeCloudState,
        estimatePayloadBytes,
        canonicalizeForDiff,
        inferAlternateProvider,
        formatAuthError,
        buildLocalPayload,
        prewarm,
        loadSdk,
        signIn,
        signOut,
        syncNow,
        pushNow,
        schedulePush,
        handleStorageSyncFlag,
        flushBeforeHide,
        refreshUI,
        refreshLanguage: refreshUI
    };
})();
