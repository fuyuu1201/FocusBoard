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
        sanitizeHistoryOverrides,
        sanitizeTimerPrefs
    } = store;

    const FIREBASE_SDK_VERSION = '13.5.1';
    const SDK_BASE = `https://www.gstatic.com/firebasejs/${FIREBASE_SDK_VERSION}`;
    const SYNC_ENABLED_KEY = 'focusboard_cloud_sync_enabled_v1';
    const MANUAL_SYNC_LIMIT_KEY = 'focusboard_cloud_manual_sync_limit_v1';
    const SCHEMA_VERSION = 1;
    const DEBOUNCE_MS = 2500;
    const FOCUS_PULL_THROTTLE_MS = 30000;
    const MANUAL_SYNC_COOLDOWN_MS = 5 * 1000;
    const MANUAL_SYNC_BURST_MAX = 5;
    const MANUAL_SYNC_BURST_WINDOW_MS = 60 * 1000;
    const MANUAL_SYNC_LOCKOUT_MS = 60 * 1000;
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
    const getCrypto = () => WorkApp.cloudCrypto;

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
                historyOverrides: {},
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
        const historyOverrides = typeof sanitizeHistoryOverrides === 'function'
            ? sanitizeHistoryOverrides(top.historyOverrides, nowMs)
            : {};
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
            historyOverrides,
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

        // 4. Union history overrides (30-day TTL) and merge daily history
        const mergedHistoryOverrides = Object.create(null);
        for (const src of [local.historyOverrides, remote.historyOverrides]) {
            for (const [dateKey, ts] of Object.entries(src || {})) {
                if (FORBIDDEN_KEYS.has(dateKey) || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) continue;
                if (nowMs - ts > TOMBSTONE_TTL_MS) continue;
                mergedHistoryOverrides[dateKey] = Math.max(mergedHistoryOverrides[dateKey] || 0, ts);
            }
        }
        const finalHistoryOverrides = Object.assign({}, mergedHistoryOverrides);

        const allDateKeys = new Set([
            ...Object.keys(local.history),
            ...Object.keys(remote.history),
            ...Object.keys(local.historyOverrides || {}),
            ...Object.keys(remote.historyOverrides || {})
        ]);
        const mergedHistory = Object.create(null);
        for (const dateKey of allDateKeys) {
            if (FORBIDDEN_KEYS.has(dateKey)) continue;
            const localOv = (local.historyOverrides && hasOwn(local.historyOverrides, dateKey)) ? local.historyOverrides[dateKey] : 0;
            const remoteOv = (remote.historyOverrides && hasOwn(remote.historyOverrides, dateKey)) ? remote.historyOverrides[dateKey] : 0;
            if (localOv > remoteOv) {
                if (hasOwn(local.history, dateKey) && local.history[dateKey] > 0) {
                    mergedHistory[dateKey] = local.history[dateKey];
                }
            } else if (remoteOv > localOv) {
                if (hasOwn(remote.history, dateKey) && remote.history[dateKey] > 0) {
                    mergedHistory[dateKey] = remote.history[dateKey];
                }
            } else {
                const maxVal = Math.max(local.history[dateKey] || 0, remote.history[dateKey] || 0);
                if (maxVal > 0) mergedHistory[dateKey] = maxVal;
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

        // 6. Merge per-subject daily history respecting historyOverrides, clamped to day total
        const mergedBySubject = Object.create(null);
        const allSubjDateKeys = new Set([
            ...Object.keys(local.historyBySubject),
            ...Object.keys(remote.historyBySubject),
            ...Object.keys(local.historyOverrides || {}),
            ...Object.keys(remote.historyOverrides || {})
        ]);
        for (const dateKey of allSubjDateKeys) {
            if (FORBIDDEN_KEYS.has(dateKey)) continue;
            const dayCap = hasOwn(finalHistory, dateKey) ? finalHistory[dateKey] : 0;
            if (dayCap <= 0) continue;

            const localOv = (local.historyOverrides && hasOwn(local.historyOverrides, dateKey)) ? local.historyOverrides[dateKey] : 0;
            const remoteOv = (remote.historyOverrides && hasOwn(remote.historyOverrides, dateKey)) ? remote.historyOverrides[dateKey] : 0;
            let chosenSources;
            if (localOv > remoteOv) {
                chosenSources = local.historyBySubject[dateKey] ? [local.historyBySubject[dateKey]] : [];
            } else if (remoteOv > localOv) {
                chosenSources = remote.historyBySubject[dateKey] ? [remote.historyBySubject[dateKey]] : [];
            } else {
                chosenSources = [local.historyBySubject[dateKey], remote.historyBySubject[dateKey]].filter(Boolean);
            }

            if (chosenSources.length === 0) continue;
            const dayMerged = Object.create(null);
            for (const perSubj of chosenSources) {
                if (!isPlainObject(perSubj)) continue;
                for (const [subjId, secs] of Object.entries(perSubj)) {
                    if (FORBIDDEN_KEYS.has(subjId)) continue;
                    const nextVal = Math.max(dayMerged[subjId] || 0, secs);
                    if (nextVal > 0) dayMerged[subjId] = Math.min(dayCap, nextVal);
                }
            }
            if (Object.keys(dayMerged).length > 0) {
                mergedBySubject[dateKey] = dayMerged;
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
            historyOverrides: finalHistoryOverrides,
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
            historyOverrides: state.historyOverrides,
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
            historyOverrides: payload.historyOverrides,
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
    let manualSyncLimitMemory = { timestamps: [], cooldownUntil: 0, lockoutUntil: 0 };
    let manualSyncTimerId = null;
    let syncStatus = 'idle'; // 'idle' | 'synced' | 'syncing' | 'offline' | 'locked' | 'error'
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
    let vaultState = 'none'; // 'none' | 'needs-setup' | 'needs-unlock' | 'unlocked'
    let activeVault = null;
    let pendingRemoteEnvelope = null;
    let pendingLegacyPayload = null;
    let lastRecoveryKey = null;
    let showRecoveryForm = false;
    let showResetForm = false;
    let pendingDeleteReauth = false;
    let isVaultBusy = false;

    // UI elements
    const getEls = () => ({
        fileNotice: document.getElementById('cloud-file-notice'),
        signedOutBox: document.getElementById('cloud-signed-out'),
        signedInBox: document.getElementById('cloud-signed-in'),
        vaultBody: document.getElementById('cloud-vault-body'),
        btnGoogle: document.getElementById('btn-cloud-google'),
        btnGithub: document.getElementById('btn-cloud-github'),
        btnSyncNow: document.getElementById('btn-cloud-sync-now'),
        btnSignOut: document.getElementById('btn-cloud-signout'),
        userEmail: document.getElementById('cloud-user-email'),
        providerBadge: document.getElementById('cloud-provider-badge'),
        statusBadge: document.getElementById('cloud-status-badge'),
        statusText: document.getElementById('cloud-status-text'),
        feedbackEl: document.getElementById('cloud-feedback'),
        setupForm: document.getElementById('cloud-e2ee-setup-form'),
        setupDesc: document.getElementById('cloud-e2ee-setup-desc'),
        setupUsername: document.getElementById('cloud-e2ee-setup-username'),
        setupPass: document.getElementById('cloud-e2ee-setup-pass'),
        setupSubmit: document.getElementById('btn-cloud-e2ee-setup-submit'),
        unlockForm: document.getElementById('cloud-e2ee-unlock-form'),
        unlockUsername: document.getElementById('cloud-e2ee-unlock-username'),
        unlockPass: document.getElementById('cloud-e2ee-unlock-pass'),
        unlockSubmit: document.getElementById('btn-cloud-e2ee-unlock-submit'),
        btnUseRecovery: document.getElementById('btn-cloud-e2ee-use-recovery'),
        btnResetTrigger: document.getElementById('btn-cloud-e2ee-reset-trigger'),
        recoveryForm: document.getElementById('cloud-e2ee-recovery-form'),
        recoveryUsername: document.getElementById('cloud-e2ee-recovery-username'),
        recoveryKeyInput: document.getElementById('cloud-e2ee-recovery-key-input'),
        recoveryNewPass: document.getElementById('cloud-e2ee-recovery-new-pass'),
        recoverySubmit: document.getElementById('btn-cloud-e2ee-recovery-submit'),
        recoveryCancel: document.getElementById('btn-cloud-e2ee-recovery-cancel'),
        resetForm: document.getElementById('cloud-e2ee-reset-form'),
        resetUsername: document.getElementById('cloud-e2ee-reset-username'),
        resetNewPass: document.getElementById('cloud-e2ee-reset-new-pass'),
        resetSubmit: document.getElementById('btn-cloud-e2ee-reset-submit'),
        resetCancel: document.getElementById('btn-cloud-e2ee-reset-cancel'),
        recoveryCard: document.getElementById('cloud-e2ee-recovery-card'),
        recoveryCode: document.getElementById('cloud-e2ee-rk-value'),
        btnRkCopy: document.getElementById('btn-cloud-e2ee-rk-copy'),
        btnRkDownload: document.getElementById('btn-cloud-e2ee-rk-download'),
        btnRkDone: document.getElementById('btn-cloud-e2ee-rk-done'),
        btnDeleteData: document.getElementById('btn-cloud-delete-data'),
        deleteDataConfirm: document.getElementById('cloud-delete-data-confirm'),
        btnDeleteDataYes: document.getElementById('btn-cloud-delete-data-yes'),
        btnDeleteDataNo: document.getElementById('btn-cloud-delete-data-no'),
        btnDeleteAccount: document.getElementById('btn-cloud-delete-account'),
        deleteAccountConfirm: document.getElementById('cloud-delete-account-confirm'),
        btnDeleteAccountYes: document.getElementById('btn-cloud-delete-account-yes'),
        btnDeleteAccountNo: document.getElementById('btn-cloud-delete-account-no'),
        btnDeleteReauth: document.getElementById('btn-cloud-delete-reauth')
    });

    const STATUS_KEYS = {
        synced: 'cloudStatusSynced',
        syncing: 'cloudStatusSyncing',
        offline: 'cloudStatusOffline',
        setup: 'cloudStatusSetup',
        locked: 'cloudStatusLocked',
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

    const getVaultUsername = () => {
        const identity = currentUser?.email || currentUser?.displayName || currentUser?.uid || 'account';
        return getCrypto()?.formatVaultUsername?.(identity) || `FocusBoard — ${identity}`;
    };

    const setPanelVisible = (el, visible) => {
        if (!el) return;
        el.hidden = !visible;
        el.classList.toggle('hidden', !visible);
    };

    const clearVaultMemory = () => {
        vaultState = 'none';
        activeVault = null;
        pendingRemoteEnvelope = null;
        pendingLegacyPayload = null;
        lastRecoveryKey = null;
        showRecoveryForm = false;
        showResetForm = false;
        pendingDeleteReauth = false;
        const danger = document.getElementById('cloud-danger-zone');
        if (danger) danger.open = false;
        setPanelVisible(document.getElementById('cloud-delete-data-confirm'), false);
        setPanelVisible(document.getElementById('cloud-delete-account-confirm'), false);
        setPanelVisible(document.getElementById('btn-cloud-delete-reauth'), false);
    };

    const refreshUI = () => {
        const els = getEls();
        const fileMode = isFileProtocol();

        els.fileNotice?.classList.toggle('hidden', !fileMode);

        if (fileMode) {
            setPanelVisible(els.signedOutBox, false);
            setPanelVisible(els.signedInBox, false);
            setPanelVisible(els.vaultBody, false);
            return;
        }

        const signedIn = Boolean(currentUser);
        setPanelVisible(els.signedOutBox, !signedIn);
        setPanelVisible(els.signedInBox, signedIn);
        setPanelVisible(els.vaultBody, signedIn);

        if (els.btnGoogle) els.btnGoogle.disabled = isLoadingSdk;
        if (els.btnGithub) els.btnGithub.disabled = isLoadingSdk;

        if (signedIn) {
            if (els.userEmail) {
                els.userEmail.textContent = currentUser.email || currentUser.displayName || detectUserProvider(currentUser);
            }
            if (els.providerBadge) {
                els.providerBadge.textContent = detectUserProvider(currentUser);
            }
            const statusClass = syncStatus === 'idle'
                ? (vaultState === 'needs-setup' ? 'setup' : vaultState === 'needs-unlock' ? 'locked' : 'synced')
                : syncStatus;
            if (els.statusBadge) {
                els.statusBadge.classList.remove('is-synced', 'is-syncing', 'is-offline', 'is-setup', 'is-locked', 'is-error');
                els.statusBadge.classList.add(`is-${statusClass}`);
            }
            if (els.statusText) {
                els.statusText.textContent = t(STATUS_KEYS[statusClass] || 'cloudStatusSynced');
            }
            const canSync = vaultState === 'unlocked';
            const manualLimit = getManualSyncBlockInfo();
            if (els.btnSyncNow) {
                setPanelVisible(els.btnSyncNow, canSync);
                els.btnSyncNow.disabled = !canSync || isSyncing || isVaultBusy || manualLimit.blocked;
                const baseLabel = t('cloudSyncNow');
                els.btnSyncNow.textContent = manualLimit.blocked
                    ? `${baseLabel} (${Math.ceil(manualLimit.remainingMs / 1000)}s)`
                    : baseLabel;
            }
            if (canSync && manualLimit.blocked) {
                scheduleManualSyncTimer();
            } else if (manualSyncTimerId) {
                clearTimeout(manualSyncTimerId);
                manualSyncTimerId = null;
            }

            const vUser = getVaultUsername();
            for (const input of [els.setupUsername, els.unlockUsername, els.recoveryUsername, els.resetUsername]) {
                if (input) input.value = vUser;
            }

            let activePanel = 'none';
            if (lastRecoveryKey) activePanel = 'recovery-card';
            else if (vaultState === 'needs-setup') activePanel = 'setup';
            else if (vaultState === 'needs-unlock') {
                if (showRecoveryForm) activePanel = 'recovery';
                else if (showResetForm) activePanel = 'reset';
                else activePanel = 'unlock';
            }

            if (els.setupDesc && activePanel === 'setup') {
                els.setupDesc.textContent = t(pendingLegacyPayload ? 'cloudE2eeSetupLegacyDesc' : 'cloudE2eeSetupDesc');
            }
            setPanelVisible(els.setupForm, activePanel === 'setup');
            setPanelVisible(els.unlockForm, activePanel === 'unlock');
            setPanelVisible(els.recoveryForm, activePanel === 'recovery');
            setPanelVisible(els.resetForm, activePanel === 'reset');
            setPanelVisible(els.recoveryCard, activePanel === 'recovery-card');
            if (els.recoveryCode) els.recoveryCode.textContent = lastRecoveryKey || '';

            for (const btn of [els.setupSubmit, els.unlockSubmit, els.recoverySubmit, els.resetSubmit]) {
                if (btn) btn.disabled = isVaultBusy;
            }
            setPanelVisible(els.btnDeleteReauth, pendingDeleteReauth);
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
            state.historyOverrides = merged.historyOverrides || {};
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
            saveJSONLocal(STORAGE_KEYS.historyOverrides, state.historyOverrides);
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
    const getSiblingDocRef = (sdk, uid) => sdk.doc(sdk.db, 'users', uid, 'apps', 'ankicreator');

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
        const cryptoMod = getCrypto();
        if (!resolvedSdk || !currentUser || !hasOptedIn || isFileProtocol()) return false;
        if (!cryptoMod || vaultState !== 'unlocked' || !activeVault) {
            if (vaultState === 'needs-setup') setStatus('setup');
            else if (vaultState === 'needs-unlock') setStatus('locked');
            return false;
        }
        const pushUid = currentUser.uid;
        let envelope;
        try {
            envelope = await cryptoMod.encryptPayload(pushUid, activeVault, payload);
        } catch {
            setStatus('error');
            if (showUserFeedback) showFeedback('cloudErrSyncFailed', 'error');
            return false;
        }
        if (!currentUser || currentUser.uid !== pushUid || !hasOptedIn || vaultState !== 'unlocked') return false;
        const sizeBytes = estimatePayloadBytes(envelope);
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
            await resolvedSdk.setDoc(ref, envelope);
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
        if (vaultState !== 'unlocked' || !activeVault) {
            if (vaultState === 'needs-setup') setStatus('setup');
            else if (vaultState === 'needs-unlock') setStatus('locked');
            return false;
        }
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
        if (vaultState !== 'unlocked' || !activeVault) return;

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

    const readManualSyncLimit = (nowMs = Date.now()) => {
        let raw = manualSyncLimitMemory;
        const stored = safeGetItem(MANUAL_SYNC_LIMIT_KEY);
        if (stored) {
            try {
                const parsed = JSON.parse(stored);
                if (isPlainObject(parsed)) raw = parsed;
            } catch {}
        }
        const timestamps = Array.isArray(raw.timestamps)
            ? raw.timestamps
                .filter((ts) => Number.isFinite(ts) && ts <= nowMs && nowMs - ts <= MANUAL_SYNC_BURST_WINDOW_MS)
                .sort((a, b) => a - b)
                .slice(-20)
            : [];
        const rawCooldown = Number.isFinite(raw.cooldownUntil) ? Math.min(raw.cooldownUntil, nowMs + MANUAL_SYNC_COOLDOWN_MS) : 0;
        const rawLockout = Number.isFinite(raw.lockoutUntil) ? Math.min(raw.lockoutUntil, nowMs + MANUAL_SYNC_LOCKOUT_MS) : 0;
        manualSyncLimitMemory = {
            timestamps,
            cooldownUntil: rawCooldown > nowMs ? rawCooldown : 0,
            lockoutUntil: rawLockout > nowMs ? rawLockout : 0
        };
        return manualSyncLimitMemory;
    };

    const writeManualSyncLimit = (limitState) => {
        manualSyncLimitMemory = limitState;
        safeSetItem(MANUAL_SYNC_LIMIT_KEY, JSON.stringify(limitState));
    };

    const getManualSyncBlockInfo = (nowMs = Date.now()) => {
        const limitState = readManualSyncLimit(nowMs);
        if (limitState.lockoutUntil > nowMs) {
            return { blocked: true, reason: 'lockout', remainingMs: limitState.lockoutUntil - nowMs };
        }
        if (limitState.cooldownUntil > nowMs) {
            return { blocked: true, reason: 'cooldown', remainingMs: limitState.cooldownUntil - nowMs };
        }
        return { blocked: false, reason: null, remainingMs: 0 };
    };

    const scheduleManualSyncTimer = () => {
        if (manualSyncTimerId) {
            clearTimeout(manualSyncTimerId);
            manualSyncTimerId = null;
        }
        const info = getManualSyncBlockInfo();
        if (!info.blocked) return;
        const delay = Math.min(1000, Math.max(100, info.remainingMs + 25));
        manualSyncTimerId = setTimeout(() => {
            manualSyncTimerId = null;
            refreshUI();
        }, delay);
    };

    const consumeManualSyncAttempt = (nowMs = Date.now()) => {
        const limitState = readManualSyncLimit(nowMs);
        if (limitState.lockoutUntil > nowMs) {
            return { allowed: false, reason: 'lockout', remainingMs: limitState.lockoutUntil - nowMs };
        }
        if (limitState.cooldownUntil > nowMs) {
            return { allowed: false, reason: 'cooldown', remainingMs: limitState.cooldownUntil - nowMs };
        }
        if (limitState.timestamps.length >= MANUAL_SYNC_BURST_MAX) {
            const nextState = {
                timestamps: limitState.timestamps,
                cooldownUntil: 0,
                lockoutUntil: nowMs + MANUAL_SYNC_LOCKOUT_MS
            };
            writeManualSyncLimit(nextState);
            return { allowed: false, reason: 'lockout', remainingMs: MANUAL_SYNC_LOCKOUT_MS };
        }
        const nextState = {
            timestamps: [...limitState.timestamps, nowMs],
            cooldownUntil: nowMs + MANUAL_SYNC_COOLDOWN_MS,
            lockoutUntil: 0
        };
        writeManualSyncLimit(nextState);
        return { allowed: true, reason: null, remainingMs: MANUAL_SYNC_COOLDOWN_MS };
    };

    const resetManualSyncLimiter = () => {
        if (manualSyncTimerId) {
            clearTimeout(manualSyncTimerId);
            manualSyncTimerId = null;
        }
        manualSyncLimitMemory = { timestamps: [], cooldownUntil: 0, lockoutUntil: 0 };
        safeRemoveItem(MANUAL_SYNC_LIMIT_KEY);
    };

    const syncNow = async (reason = 'manual') => {
        const cryptoMod = getCrypto();
        if (isFileProtocol() || !cryptoMod) return false;
        const sdk = resolvedSdk || await loadSdk();
        if (!sdk || !currentUser || !hasOptedIn) return false;
        if (pullInFlightPromise) return pullInFlightPromise;
        if (navigator.onLine === false) {
            setStatus('offline');
            if (reason === 'manual') showFeedback('cloudErrOffline', 'error');
            return false;
        }
        if (reason === 'manual') {
            const gate = consumeManualSyncAttempt();
            if (!gate.allowed) {
                if (gate.reason === 'lockout') {
                    showFeedback('cloudErrManualSyncTimeout', 'error', { seconds: Math.ceil(gate.remainingMs / 1000) });
                }
                refreshUI();
                return false;
            }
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

                if (!activeVault) {
                    activeVault = await cryptoMod.loadLocalVault(syncUid);
                    if (!currentUser || currentUser.uid !== syncUid || !hasOptedIn) return false;
                }

                const versionAtSnapshot = dirtyVersion;
                const localPayload = buildLocalPayload();

                // Case A: Fresh account (no remote doc yet)
                if (!snap || !snap.exists()) {
                    if (activeVault) {
                        vaultState = 'unlocked';
                        pendingRemoteEnvelope = null;
                        pendingLegacyPayload = null;
                        return pushPayload(localPayload, reason === 'manual', versionAtSnapshot);
                    }
                    vaultState = 'needs-setup';
                    pendingRemoteEnvelope = null;
                    pendingLegacyPayload = null;
                    clearScheduledPush();
                    setStatus('setup');
                    return false;
                }

                const remoteData = snap.data();

                // Case B: Encrypted v2 envelope
                if (cryptoMod.isEncryptedEnvelope(remoteData)) {
                    if (activeVault && activeVault.keyId === remoteData.keyId) {
                        let plainRemote;
                        try {
                            plainRemote = await cryptoMod.decryptEnvelope(syncUid, activeVault, remoteData);
                        } catch {
                            await cryptoMod.deleteLocalVault(syncUid);
                            activeVault = null;
                            pendingRemoteEnvelope = remoteData;
                            vaultState = 'needs-unlock';
                            clearScheduledPush();
                            setStatus('locked');
                            showFeedback('cloudE2eeDecryptErr', 'error');
                            return false;
                        }
                        if (!currentUser || currentUser.uid !== syncUid || !hasOptedIn) return false;

                        // Keep local wrapped DEK metadata current if another device rotated passphrase
                        if (remoteData.wrappedDekPass && remoteData.kdf) {
                            activeVault.meta = {
                                kdf: remoteData.kdf,
                                recoveryKdf: remoteData.recoveryKdf,
                                wrappedDekPass: remoteData.wrappedDekPass,
                                wrappedDekRecovery: remoteData.wrappedDekRecovery
                            };
                            cryptoMod.saveLocalVault(activeVault).catch(() => {});
                        }

                        vaultState = 'unlocked';
                        pendingRemoteEnvelope = null;
                        pendingLegacyPayload = null;
                        const remoteSanitized = sanitizeCloudPayload(plainRemote);
                        const merged = mergeCloudState(localPayload, remoteSanitized);
                        applyMergedStateToStore(merged);

                        if (canonicalizeForDiff(merged) !== canonicalizeForDiff(remoteSanitized) || isDirty) {
                            return pushPayload(merged, reason === 'manual', versionAtSnapshot);
                        }
                        if (dirtyVersion === versionAtSnapshot) {
                            clearScheduledPush();
                            isDirty = false;
                        }
                        setStatus('synced');
                        return true;
                    }

                    // Key missing locally OR rotated on another device
                    if (activeVault && activeVault.keyId !== remoteData.keyId) {
                        await cryptoMod.deleteLocalVault(syncUid);
                        activeVault = null;
                        showFeedback('cloudE2eeKeyRotated', 'info');
                    }
                    pendingRemoteEnvelope = remoteData;
                    pendingLegacyPayload = null;
                    vaultState = 'needs-unlock';
                    clearScheduledPush();
                    setStatus('locked');
                    return false;
                }

                // Case C: Legacy plaintext v1 doc → require E2EE vault setup or encrypt immediately if unlocked
                const legacySanitized = sanitizeCloudPayload(remoteData);
                if (activeVault) {
                    vaultState = 'unlocked';
                    pendingRemoteEnvelope = null;
                    pendingLegacyPayload = null;
                    const merged = mergeCloudState(localPayload, legacySanitized);
                    applyMergedStateToStore(merged);
                    return pushPayload(merged, reason === 'manual', versionAtSnapshot);
                }
                pendingLegacyPayload = legacySanitized;
                pendingRemoteEnvelope = null;
                vaultState = 'needs-setup';
                clearScheduledPush();
                setStatus('setup');
                return false;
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

    const setupVault = async (passphrase) => {
        const cryptoMod = getCrypto();
        if (!cryptoMod || !resolvedSdk || !currentUser || !hasOptedIn) return false;
        const setupInput = getEls().setupPass;
        try {
            cryptoMod.validatePassphrase(passphrase);
        } catch {
            setupInput?.setAttribute('aria-invalid', 'true');
            setupInput?.focus();
            showFeedback('cloudE2eeInvalidPass', 'error');
            return false;
        }
        setupInput?.removeAttribute('aria-invalid');
        isVaultBusy = true;
        clearFeedback();
        refreshUI();
        try {
            const uid = currentUser.uid;
            const { vault, recoveryKey } = await cryptoMod.createVault(uid, passphrase);
            if (!currentUser || currentUser.uid !== uid || !hasOptedIn) return false;
            activeVault = vault;
            vaultState = 'unlocked';
            lastRecoveryKey = recoveryKey;
            showRecoveryForm = false;
            showResetForm = false;

            const localPayload = buildLocalPayload();
            const merged = pendingLegacyPayload ? mergeCloudState(localPayload, pendingLegacyPayload) : localPayload;
            if (pendingLegacyPayload) applyMergedStateToStore(merged);
            pendingLegacyPayload = null;
            pendingRemoteEnvelope = null;

            if (setupInput) setupInput.value = '';
            const pushed = await pushPayload(merged, true);
            if (pushed) clearFeedback();
            cryptoMod.saveToBrowserPasswordManager(getVaultUsername(), passphrase).catch(() => {});
            return pushed;
        } catch {
            showFeedback('cloudErrSyncFailed', 'error');
            return false;
        } finally {
            isVaultBusy = false;
            refreshUI();
        }
    };

    const unlockVault = async (passphrase) => {
        const cryptoMod = getCrypto();
        if (!cryptoMod || !resolvedSdk || !currentUser || !hasOptedIn) return false;
        const unlockInput = getEls().unlockPass;
        isVaultBusy = true;
        clearFeedback();
        refreshUI();
        try {
            const uid = currentUser.uid;
            let envelope = pendingRemoteEnvelope;
            if (!envelope) {
                const snap = await resolvedSdk.getDoc(getDocRef(resolvedSdk, uid));
                if (snap && snap.exists() && cryptoMod.isEncryptedEnvelope(snap.data())) {
                    envelope = snap.data();
                } else {
                    return syncNow('unlock');
                }
            }
            const vault = await cryptoMod.unlockVaultWithPassphrase(uid, envelope, passphrase);
            if (!currentUser || currentUser.uid !== uid || !hasOptedIn) return false;
            activeVault = vault;
            vaultState = 'unlocked';
            pendingRemoteEnvelope = null;
            unlockInput?.removeAttribute('aria-invalid');
            if (unlockInput) unlockInput.value = '';
            cryptoMod.saveToBrowserPasswordManager(getVaultUsername(), passphrase).catch(() => {});
            const ok = await syncNow('unlock');
            if (ok) showFeedback('cloudE2eeUnlockSuccess', 'success');
            return ok;
        } catch (err) {
            if (err?.code === 'e2ee/wrong-passphrase') {
                unlockInput?.setAttribute('aria-invalid', 'true');
                unlockInput?.focus();
                showFeedback('cloudE2eeWrongPass', 'error');
            } else {
                showFeedback('cloudE2eeDecryptErr', 'error');
            }
            setStatus('locked');
            return false;
        } finally {
            isVaultBusy = false;
            refreshUI();
        }
    };

    const recoverVault = async (recoveryKey, newPassphrase) => {
        const cryptoMod = getCrypto();
        if (!cryptoMod || !resolvedSdk || !currentUser || !hasOptedIn) return false;
        const newPassInput = getEls().recoveryNewPass;
        const rkInput = getEls().recoveryKeyInput;
        try {
            cryptoMod.validatePassphrase(newPassphrase);
        } catch {
            newPassInput?.setAttribute('aria-invalid', 'true');
            newPassInput?.focus();
            showFeedback('cloudE2eeInvalidPass', 'error');
            return false;
        }
        newPassInput?.removeAttribute('aria-invalid');
        isVaultBusy = true;
        clearFeedback();
        refreshUI();
        try {
            const uid = currentUser.uid;
            let envelope = pendingRemoteEnvelope;
            if (!envelope) {
                const snap = await resolvedSdk.getDoc(getDocRef(resolvedSdk, uid));
                if (snap && snap.exists() && cryptoMod.isEncryptedEnvelope(snap.data())) {
                    envelope = snap.data();
                } else {
                    return syncNow('recover');
                }
            }
            const vault = await cryptoMod.recoverVaultWithKey(uid, envelope, recoveryKey, newPassphrase);
            if (!currentUser || currentUser.uid !== uid || !hasOptedIn) return false;
            const plainRemote = await cryptoMod.decryptEnvelope(uid, vault, envelope);
            activeVault = vault;
            vaultState = 'unlocked';
            pendingRemoteEnvelope = null;
            showRecoveryForm = false;
            rkInput?.removeAttribute('aria-invalid');
            if (rkInput) rkInput.value = '';
            if (newPassInput) newPassInput.value = '';

            const remoteSanitized = sanitizeCloudPayload(plainRemote);
            const merged = mergeCloudState(buildLocalPayload(), remoteSanitized);
            applyMergedStateToStore(merged);
            const pushed = await pushPayload(merged, true);
            if (pushed) showFeedback('cloudE2eeRecoverSuccess', 'success');
            cryptoMod.saveToBrowserPasswordManager(getVaultUsername(), newPassphrase).catch(() => {});
            return pushed;
        } catch (err) {
            if (err?.code === 'e2ee/wrong-recovery-key') {
                rkInput?.setAttribute('aria-invalid', 'true');
                rkInput?.focus();
                showFeedback('cloudE2eeWrongRecovery', 'error');
            } else {
                showFeedback('cloudE2eeDecryptErr', 'error');
            }
            setStatus('locked');
            return false;
        } finally {
            isVaultBusy = false;
            refreshUI();
        }
    };

    const resetEncryptedCloud = async (newPassphrase) => {
        const cryptoMod = getCrypto();
        if (!cryptoMod || !resolvedSdk || !currentUser || !hasOptedIn) return false;
        const passInput = getEls().resetNewPass;
        try {
            cryptoMod.validatePassphrase(newPassphrase);
        } catch {
            passInput?.setAttribute('aria-invalid', 'true');
            passInput?.focus();
            showFeedback('cloudE2eeInvalidPass', 'error');
            return false;
        }
        passInput?.removeAttribute('aria-invalid');
        isVaultBusy = true;
        clearFeedback();
        refreshUI();
        try {
            const uid = currentUser.uid;
            await cryptoMod.deleteLocalVault(uid);
            const { vault, recoveryKey } = await cryptoMod.createVault(uid, newPassphrase);
            if (!currentUser || currentUser.uid !== uid || !hasOptedIn) return false;
            activeVault = vault;
            vaultState = 'unlocked';
            pendingRemoteEnvelope = null;
            pendingLegacyPayload = null;
            lastRecoveryKey = recoveryKey;
            showResetForm = false;
            if (passInput) passInput.value = '';
            const pushed = await pushPayload(buildLocalPayload(), true);
            if (pushed) clearFeedback();
            cryptoMod.saveToBrowserPasswordManager(getVaultUsername(), newPassphrase).catch(() => {});
            return pushed;
        } catch {
            showFeedback('cloudErrSyncFailed', 'error');
            return false;
        } finally {
            isVaultBusy = false;
            refreshUI();
        }
    };

    const deleteAppCloudData = async () => {
        const cryptoMod = getCrypto();
        if (isFileProtocol() || !resolvedSdk || !currentUser) return false;
        clearScheduledPush();
        const uid = currentUser.uid;
        try {
            await resolvedSdk.deleteDoc(getDocRef(resolvedSdk, uid));
            if (cryptoMod) await cryptoMod.deleteLocalVault(uid);
            hasOptedIn = false;
            isDirty = false;
            lastPullAt = 0;
            safeRemoveItem(SYNC_ENABLED_KEY);
            clearVaultMemory();
            currentUser = null;
            syncStatus = 'idle';
            showFeedback('cloudDeleteDataSuccess', 'success');
            refreshUI();
            return true;
        } catch (err) {
            handleFirestoreError(err, true);
            showFeedback('cloudDeleteFailed', 'error');
            return false;
        }
    };

    const deleteDocsAndAuthUser = async (sdk, uid) => {
        const deleteSafe = async (ref) => {
            try {
                await sdk.deleteDoc(ref);
            } catch (err) {
                if (err?.code === 'not-found') return;
                throw err;
            }
        };
        await deleteSafe(getDocRef(sdk, uid));
        await deleteSafe(getSiblingDocRef(sdk, uid));
        await sdk.deleteUser(sdk.auth.currentUser);
    };

    const finishAccountDeletion = () => {
        const cryptoMod = getCrypto();
        const uid = currentUser?.uid;
        if (uid && cryptoMod) cryptoMod.deleteLocalVault(uid).catch(() => {});
        hasOptedIn = false;
        isDirty = false;
        lastPullAt = 0;
        safeRemoveItem(SYNC_ENABLED_KEY);
        clearVaultMemory();
        currentUser = null;
        syncStatus = 'idle';
        showFeedback('cloudDeleteAccountSuccess', 'success');
        refreshUI();
    };

    const deleteCloudAccount = async () => {
        if (isFileProtocol() || !resolvedSdk || !currentUser || !resolvedSdk.auth?.currentUser) return false;
        clearScheduledPush();
        try {
            await deleteDocsAndAuthUser(resolvedSdk, currentUser.uid);
            finishAccountDeletion();
            return true;
        } catch (err) {
            if (err?.code === 'auth/requires-recent-login') {
                pendingDeleteReauth = true;
                showFeedback('cloudDeleteReauthNeeded', 'info');
                refreshUI();
                return false;
            }
            handleFirestoreError(err, true);
            showFeedback('cloudDeleteFailed', 'error');
            return false;
        }
    };

    const reauthAndDeleteAccount = () => {
        if (isFileProtocol() || !resolvedSdk || !resolvedSdk.auth?.currentUser) return Promise.resolve(false);
        const providerName = detectUserProvider(currentUser).toLowerCase() === 'github' ? 'github' : 'google';
        const provider = providerName === 'github'
            ? new resolvedSdk.GithubAuthProvider()
            : new resolvedSdk.GoogleAuthProvider();
        // Safari gesture safety: invoke reauthenticateWithPopup synchronously inside click handler
        return resolvedSdk.reauthenticateWithPopup(resolvedSdk.auth.currentUser, provider)
            .then(() => deleteDocsAndAuthUser(resolvedSdk, resolvedSdk.auth.currentUser.uid))
            .then(() => {
                finishAccountDeletion();
                return true;
            })
            .catch((err) => {
                const info = formatAuthError(err?.code, providerName);
                showFeedback(info.key, info.kind, info.vars);
                return false;
            });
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
            clearVaultMemory();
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
                reauthenticateWithPopup: authMod.reauthenticateWithPopup,
                deleteUser: authMod.deleteUser,
                signOut: authMod.signOut,
                onAuthStateChanged: authMod.onAuthStateChanged,
                doc: fsMod.doc,
                getDoc: fsMod.getDoc,
                setDoc: fsMod.setDoc,
                deleteDoc: fsMod.deleteDoc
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

        if (isDirty && currentUser && hasOptedIn && resolvedSdk && vaultState === 'unlocked' && activeVault && navigator.onLine !== false) {
            try {
                await pushNow();
            } catch {
                // Best-effort flush before sign-out
            }
        }

        const prevUid = currentUser?.uid;
        hasOptedIn = false;
        isDirty = false;
        lastPullAt = 0;
        clearVaultMemory();
        safeRemoveItem(SYNC_ENABLED_KEY);
        clearFeedback();

        if (prevUid && getCrypto()) {
            await getCrypto().deleteLocalVault(prevUid);
        }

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
                clearVaultMemory();
                currentUser = null;
                syncStatus = 'idle';
                refreshUI();
            }
        }
    };

    const togglePasswordVisibility = (btn) => {
        const targetId = btn?.getAttribute('data-target');
        const input = targetId ? document.getElementById(targetId) : null;
        if (!input) return;
        const showing = input.type === 'text';
        input.type = showing ? 'password' : 'text';
        btn.setAttribute('aria-pressed', showing ? 'false' : 'true');
        btn.textContent = t(showing ? 'cloudE2eeShow' : 'cloudE2eeHide');
    };

    // Wire UI buttons & forms (present in index.html)
    const bindUI = () => {
        const els = getEls();
        els.btnGoogle?.addEventListener('click', () => signIn('google'));
        els.btnGithub?.addEventListener('click', () => signIn('github'));
        els.btnSyncNow?.addEventListener('click', () => syncNow('manual'));
        els.btnSignOut?.addEventListener('click', () => signOut());

        els.setupForm?.addEventListener('submit', (e) => {
            e.preventDefault();
            setupVault(els.setupPass?.value || '');
        });
        els.unlockForm?.addEventListener('submit', (e) => {
            e.preventDefault();
            unlockVault(els.unlockPass?.value || '');
        });
        els.recoveryForm?.addEventListener('submit', (e) => {
            e.preventDefault();
            recoverVault(els.recoveryKeyInput?.value || '', els.recoveryNewPass?.value || '');
        });
        els.resetForm?.addEventListener('submit', (e) => {
            e.preventDefault();
            resetEncryptedCloud(els.resetNewPass?.value || '');
        });

        for (const input of [els.setupPass, els.unlockPass, els.recoveryKeyInput, els.recoveryNewPass, els.resetNewPass]) {
            input?.addEventListener('input', () => input.removeAttribute('aria-invalid'));
        }

        els.btnUseRecovery?.addEventListener('click', () => {
            showRecoveryForm = true;
            showResetForm = false;
            clearFeedback();
            refreshUI();
            els.recoveryKeyInput?.focus();
        });
        els.recoveryCancel?.addEventListener('click', () => {
            showRecoveryForm = false;
            clearFeedback();
            refreshUI();
        });
        els.btnResetTrigger?.addEventListener('click', () => {
            showResetForm = true;
            showRecoveryForm = false;
            clearFeedback();
            refreshUI();
            els.resetNewPass?.focus();
        });
        els.resetCancel?.addEventListener('click', () => {
            showResetForm = false;
            clearFeedback();
            refreshUI();
        });

        els.btnRkCopy?.addEventListener('click', async () => {
            if (!lastRecoveryKey) return;
            try {
                await navigator.clipboard.writeText(lastRecoveryKey);
                showFeedback('cloudE2eeRkCopied', 'success');
            } catch {
                // Fallback: user can select text directly
            }
        });
        els.btnRkDownload?.addEventListener('click', () => {
            if (!lastRecoveryKey) return;
            const text = `FocusBoard Recovery Key\nAccount: ${getVaultUsername()}\nKey: ${lastRecoveryKey}\n\nKeep this file somewhere safe (Apple Passwords, Bitwarden, or offline backup).`;
            const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = 'focusboard-recovery-key.txt';
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
        });
        els.btnRkDone?.addEventListener('click', () => {
            lastRecoveryKey = null;
            refreshUI();
        });

        els.btnDeleteData?.addEventListener('click', () => {
            setPanelVisible(els.deleteDataConfirm, true);
            setPanelVisible(els.deleteAccountConfirm, false);
        });
        els.btnDeleteDataNo?.addEventListener('click', () => {
            setPanelVisible(els.deleteDataConfirm, false);
        });
        els.btnDeleteDataYes?.addEventListener('click', async () => {
            setPanelVisible(els.deleteDataConfirm, false);
            await deleteAppCloudData();
        });
        els.btnDeleteAccount?.addEventListener('click', () => {
            setPanelVisible(els.deleteAccountConfirm, true);
            setPanelVisible(els.deleteDataConfirm, false);
        });
        els.btnDeleteAccountNo?.addEventListener('click', () => {
            setPanelVisible(els.deleteAccountConfirm, false);
        });
        els.btnDeleteAccountYes?.addEventListener('click', async () => {
            setPanelVisible(els.deleteAccountConfirm, false);
            await deleteCloudAccount();
        });
        els.btnDeleteReauth?.addEventListener('click', () => {
            reauthAndDeleteAccount();
        });

        document.querySelectorAll('#cloud-sync-section .cloud-e2ee-toggle-pass').forEach((btn) => {
            btn.addEventListener('click', () => togglePasswordVisibility(btn));
        });
    };

    const flushBeforeHide = () => {
        if (isFileProtocol() || !currentUser || !hasOptedIn || vaultState !== 'unlocked' || !activeVault) return;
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
        setupVault,
        unlockVault,
        recoverVault,
        resetEncryptedCloud,
        deleteAppCloudData,
        deleteCloudAccount,
        reauthAndDeleteAccount,
        syncNow,
        pushNow,
        schedulePush,
        handleStorageSyncFlag,
        flushBeforeHide,
        refreshUI,
        refreshLanguage: refreshUI,
        getVaultState: () => vaultState,
        _resetManualSyncLimiterForTest: () => { resetManualSyncLimiter(); refreshUI(); }
    };
})();
