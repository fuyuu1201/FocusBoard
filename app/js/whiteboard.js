(() => {
    const { store, i18n, mediaStore } = WorkApp;
    const { state } = store;
    const t = (key, vars) => (i18n ? i18n.t(key, vars) : key);

    const boardFrame = document.querySelector('.board-frame');
    const viewport = document.getElementById('whiteboard-viewport');
    const canvas = document.getElementById('whiteboard-canvas');
    const emptyStateEl = document.getElementById('board-empty-state');
    const undoToastEl = document.getElementById('undo-toast');
    const trashWrapEl = document.getElementById('board-trash-wrap');
    const trashBinBtn = document.getElementById('board-trash-bin');
    const trashBallsEl = document.getElementById('trash-bin-balls');
    const trashCountEl = document.getElementById('trash-bin-count');
    const trashModalEl = document.getElementById('trash-modal');
    const trashModalCountEl = document.getElementById('trash-modal-count');
    const trashGridEl = document.getElementById('trash-modal-grid');
    const btnCloseTrash = document.getElementById('btn-close-trash');
    const btnTrashEmpty = document.getElementById('btn-trash-empty');
    const btnTrashRestoreAll = document.getElementById('btn-trash-restore-all');
    const btnAddNote = document.getElementById('btn-add-note');
    const photoFileInput = document.getElementById('photo-file-input');
    const btnSortBoard = document.getElementById('btn-sort-board');
    const btnClearBoard = document.getElementById('btn-clear-board');
    const chkHideDone = document.getElementById('chk-hide-done');
    const mobileLayoutQuery = window.matchMedia?.('(max-width: 820px)');
    const reducedMotionQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const isMobileLayout = () => Boolean(mobileLayoutQuery?.matches);
    const mobileBoardBadge = document.getElementById('mobile-board-badge');

    const COLORS = ['yellow', 'blue', 'green', 'rose', 'violet'];
    const COLOR_KEYS = {
        yellow: 'colorYellow',
        blue: 'colorBlue',
        green: 'colorGreen',
        rose: 'colorRose',
        violet: 'colorViolet'
    };
    const getPrioLabel = (p) => t(`prio${p}`);

    const hashString = (str) => {
        let h = 2166136261;
        const s = String(str || 'note');
        for (let i = 0; i < s.length; i++) {
            h ^= s.charCodeAt(i);
            h = Math.imul(h, 16777619);
        }
        return h >>> 0;
    };

    const PIN_PALETTE = ['#b14a35', '#3e6250', '#c79a49', '#5a6f82', '#9d5342'];

    // Audio tactile (désactivable via le bouton son de la barre supérieure)
    let deskAudioCtx = null;
    const ensureDeskAudio = ({ unlock = false } = {}) => {
        try {
            if (store.isUiSoundEnabled && !store.isUiSoundEnabled()) return null;
            const Ctx = window.AudioContext || window.webkitAudioContext;
            if (!Ctx) return null;
            deskAudioCtx = deskAudioCtx || new Ctx();
            if (unlock && deskAudioCtx.state === 'suspended') {
                deskAudioCtx.resume().catch(() => {});
            }
            return deskAudioCtx;
        } catch {
            return null;
        }
    };

    const playSoftClick = () => {
        const ctx = ensureDeskAudio({ unlock: true });
        if (!ctx || ctx.state !== 'running') return;
        try {
            const t0 = ctx.currentTime;
            const osc = ctx.createOscillator();
            const g = ctx.createGain();
            osc.type = 'triangle';
            osc.frequency.setValueAtTime(520, t0);
            osc.frequency.exponentialRampToValueAtTime(180, t0 + 0.045);
            g.gain.setValueAtTime(0.08, t0);
            g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.05);
            osc.connect(g).connect(ctx.destination);
            osc.start(t0);
            osc.stop(t0 + 0.06);
        } catch { /* facultatif */ }
    };

    const playStampThud = () => {
        const ctx = ensureDeskAudio({ unlock: true });
        if (!ctx || ctx.state !== 'running') return;
        try {
            const t0 = ctx.currentTime;
            const osc = ctx.createOscillator();
            const g = ctx.createGain();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(165, t0);
            osc.frequency.exponentialRampToValueAtTime(46, t0 + 0.13);
            g.gain.setValueAtTime(0.24, t0);
            g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.15);
            osc.connect(g).connect(ctx.destination);
            osc.start(t0);
            osc.stop(t0 + 0.17);
        } catch { /* facultatif */ }
    };

    const playPaperNoise = ({ duration = 0.18, freqStart = 1800, freqEnd = 900, gainPeak = 0.14, bursts = 3 } = {}) => {
        const ctx = ensureDeskAudio({ unlock: true });
        if (!ctx || ctx.state !== 'running') return;
        try {
            const t0 = ctx.currentTime;
            const len = Math.floor(ctx.sampleRate * duration);
            const buf = ctx.createBuffer(1, len, ctx.sampleRate);
            const data = buf.getChannelData(0);
            for (let i = 0; i < len; i++) {
                const p = i / len;
                const env = Math.pow(Math.sin(p * Math.PI * bursts), 2) * (1 - p * 0.55);
                data[i] = (Math.random() * 2 - 1) * env;
            }
            const src = ctx.createBufferSource();
            src.buffer = buf;
            const filter = ctx.createBiquadFilter();
            filter.type = 'bandpass';
            filter.Q.value = 1.4;
            filter.frequency.setValueAtTime(freqStart, t0);
            filter.frequency.exponentialRampToValueAtTime(freqEnd, t0 + duration);
            const g = ctx.createGain();
            g.gain.setValueAtTime(gainPeak, t0);
            g.gain.exponentialRampToValueAtTime(0.001, t0 + duration);
            src.connect(filter).connect(g).connect(ctx.destination);
            src.start(t0);
        } catch { /* facultatif */ }
    };

    const playPaperCrinkle = () => playPaperNoise({ duration: 0.24, freqStart: 2200, freqEnd: 950, gainPeak: 0.16, bursts: 4 });
    const playPaperUnfold = () => playPaperNoise({ duration: 0.22, freqStart: 900, freqEnd: 2100, gainPeak: 0.12, bursts: 3 });

    const playBinPlop = () => {
        const ctx = ensureDeskAudio({ unlock: true });
        if (!ctx || ctx.state !== 'running') return;
        try {
            const t0 = ctx.currentTime;
            const osc = ctx.createOscillator();
            const g = ctx.createGain();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(240, t0);
            osc.frequency.exponentialRampToValueAtTime(110, t0 + 0.08);
            g.gain.setValueAtTime(0.11, t0);
            g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.1);
            osc.connect(g).connect(ctx.destination);
            osc.start(t0);
            osc.stop(t0 + 0.11);
        } catch { /* facultatif */ }
    };

    const triggerStampAnimation = (el) => {
        if (!el) return;
        ensureDeskAudio({ unlock: true });
        el.classList.remove('just-stamped');
        void el.offsetWidth;
        el.classList.add('just-stamped');
        setTimeout(() => playStampThud(), 110);
        clearTimeout(el._stampTimer);
        el._stampTimer = setTimeout(() => {
            el.classList.remove('just-stamped');
            el._stampTimer = null;
        }, 780);
    };

    const getTapeStyle = (id) => {
        const h1 = hashString(`${id}:pos`);
        const h2 = hashString(`${id}:wid`);
        const h3 = hashString(`${id}:ang`);
        const h4 = hashString(`${id}:pin`);
        const h5 = hashString(`${id}:pinpos`);
        const leftPct = 36 + (h1 % 29);           // 36% .. 64%
        const widthPx = 48 + (h2 % 23);           // 48px .. 70px
        const angleDeg = ((h3 % 85) - 42) / 10;   // -4.2deg .. +4.2deg
        const pinLeftPct = 42 + (h5 % 17);        // 42% .. 58%
        const pinColor = PIN_PALETTE[h4 % PIN_PALETTE.length];
        return {
            left: `${leftPct}%`,
            width: `${widthPx}px`,
            angle: `${angleDeg}deg`,
            pinLeft: `${pinLeftPct}%`,
            pinColor
        };
    };

    const resizeTextarea = (textarea) => {
        if (!textarea) return;
        textarea.style.height = 'auto';
        textarea.style.height = `${Math.max(44, textarea.scrollHeight)}px`;
    };

    const noteElements = new Map();
    const mediaElements = new Map();
    const blobUrls = new Map();
    const trashPreviewUrls = new Set();
    let defaultColor = 'yellow';
    let activePriorityFilter = 'all';
    let lastDeleted = null; // { type: 'note' | 'media', item, index }
    let undoTimerId = null;
    let alignTimerId = null;
    let isTrashOpen = false;

    // Exemples initiaux au tout premier lancement uniquement
    if (!state.hasStoredNotes && state.notes.length === 0) {
        state.notes = [
            {
                id: 'welcome-1',
                text: 'Glisse les post-its librement sur le tableau.\nClique sur la priorité pour la changer.',
                done: false,
                color: 'yellow',
                priority: 1,
                x: 42,
                y: 40,
                zIndex: 11,
                tilt: -1.05,
                createdAt: 0,
                updatedAt: 0
            },
            {
                id: 'welcome-2',
                text: 'Dépose tes musiques dans audio/ et déclare-les dans audio/playlist.js (ou clique sur + Audio).',
                done: false,
                color: 'blue',
                priority: 2,
                x: 312,
                y: 48,
                zIndex: 12,
                tilt: 0.9,
                createdAt: 0,
                updatedAt: 0
            }
        ];
        state.topZIndex = Math.max(state.topZIndex || 10, 12);
        store.saveNotes();
    }

    const ensureTilt = (note) => {
        if (!Number.isFinite(note.tilt)) {
            note.tilt = store.computeStableTilt(note.id);
        }
        return note.tilt;
    };

    const isNoteVisible = (note) => {
        if (chkHideDone.checked && note.done) return false;
        if (activePriorityFilter !== 'all' && String(note.priority) !== activePriorityFilter) return false;
        return true;
    };

    const bringToFront = (note, el) => {
        state.topZIndex += 1;
        note.zIndex = state.topZIndex;
        if (el) el.style.zIndex = String(note.zIndex);
        store.saveNotes({ sync: false });
    };

    const revokeTrashPreviewUrls = () => {
        for (const url of trashPreviewUrls) {
            URL.revokeObjectURL(url);
        }
        trashPreviewUrls.clear();
    };

    const commitPendingBlobDeletion = () => {
        // Les médias supprimés restent dans state.mediaTrash jusqu'à suppression définitive / Vider
    };

    const hideUndoToast = (commit = true) => {
        clearTimeout(undoTimerId);
        undoTimerId = null;
        if (commit) commitPendingBlobDeletion();
        lastDeleted = null;
        if (!undoToastEl) return;
        undoToastEl.classList.add('hidden');
        undoToastEl.textContent = '';
    };

    const restoreLastDeleted = () => {
        if (!lastDeleted) return;
        const payload = lastDeleted;
        hideUndoToast(false);

        if (payload.type === 'batch') {
            (payload.notes || []).forEach((n) => {
                restoreTrashedNote(n.id, { fallbackItem: n });
            });
            (payload.media || []).forEach((m) => {
                restoreTrashedMedia(m.id, { fallbackItem: m });
            });
        } else if (payload.type === 'media') {
            restoreTrashedMedia(payload.item.id, { fallbackItem: payload.item });
        } else {
            restoreTrashedNote(payload.item.id, { fallbackItem: payload.item });
        }
    };

    const showUndoToast = (item, index, type = 'note') => {
        if (!undoToastEl) return;
        if (lastDeleted) commitPendingBlobDeletion();
        clearTimeout(undoTimerId);
        lastDeleted = type === 'batch'
            ? { type: 'batch', notes: item.notes || [], media: item.media || [] }
            : { type, item, index };

        undoToastEl.textContent = '';
        const msg = document.createElement('span');
        if (type === 'batch') {
            const total = (item.notes?.length || 0) + (item.media?.length || 0);
            msg.textContent = total === 1 ? t('boardClearedOne') : t('boardCleared', { count: total });
        } else {
            msg.textContent = type === 'media'
                ? t(item.kind === 'gif' ? 'gifDeleted' : 'photoDeleted')
                : t('noteDeleted');
        }

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'undo-toast-btn';
        btn.textContent = t('undo');
        btn.addEventListener('click', restoreLastDeleted);

        undoToastEl.append(msg, btn);
        undoToastEl.classList.remove('hidden');

        undoTimerId = setTimeout(() => hideUndoToast(true), 6000);
    };

    const setPriorityFilter = (prio) => {
        activePriorityFilter = prio;
        document.querySelectorAll('#priority-filters .filter-btn').forEach((b) => {
            const active = b.dataset.prio === prio;
            b.classList.toggle('active', active);
            b.setAttribute('aria-pressed', String(active));
        });
        syncBoard();
    };

    const updateEmptyState = (visibleNotesCount) => {
        if (btnClearBoard) {
            btnClearBoard.disabled = state.notes.length === 0 && state.media.length === 0;
        }
        if (!emptyStateEl) return;
        const hasMedia = state.media.length > 0;
        if (visibleNotesCount > 0 || (hasMedia && activePriorityFilter === 'all' && !chkHideDone.checked)) {
            emptyStateEl.classList.add('hidden');
            emptyStateEl.textContent = '';
            return;
        }

        emptyStateEl.textContent = '';
        const title = document.createElement('p');
        title.className = 'board-empty-title';
        const sub = document.createElement('p');
        sub.className = 'board-empty-sub';

        if (state.notes.length === 0 && !hasMedia) {
            title.textContent = t('boardEmptyTitle');
            sub.textContent = t('boardEmptySub');
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'btn-primary small';
            btn.textContent = t('addNote');
            btn.addEventListener('click', addNewNote);
            emptyStateEl.append(title, sub, btn);
        } else {
            title.textContent = t('boardFilteredTitle');
            sub.textContent = t('boardFilteredSub');
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'small-btn';
            btn.textContent = t('showAll');
            btn.addEventListener('click', () => {
                chkHideDone.checked = false;
                setPriorityFilter('all');
            });
            emptyStateEl.append(title, sub, btn);
        }

        emptyStateEl.classList.remove('hidden');
    };

    const updateNoteElement = (el, note) => {
        const tilt = ensureTilt(note);
        const tape = getTapeStyle(note.id);
        el.classList.toggle('is-done', Boolean(note.done));
        el.dataset.color = note.color || 'yellow';
        el.style.left = `${note.x}px`;
        el.style.top = `${note.y}px`;
        el.style.zIndex = String(note.zIndex || 10);
        el.style.setProperty('--tilt', `${tilt}deg`);
        el.style.setProperty('--tape-left', tape.left);
        el.style.setProperty('--tape-width', tape.width);
        el.style.setProperty('--tape-angle', tape.angle);
        el.style.setProperty('--pin-left', tape.pinLeft);
        el.style.setProperty('--pin-color', tape.pinColor);

        const checkbox = el.querySelector('.note-check');
        if (checkbox) {
            checkbox.checked = Boolean(note.done);
            checkbox.title = t('noteCheckTitle');
            checkbox.setAttribute('aria-label', t('noteCheckTitle'));
        }

        const prioBtn = el.querySelector('.prio-badge');
        if (prioBtn) {
            const p = [1, 2, 3].includes(Number(note.priority)) ? Number(note.priority) : 2;
            prioBtn.dataset.prio = String(p);
            prioBtn.textContent = getPrioLabel(p);
            prioBtn.title = t('notePrioTitle');
        }

        el.querySelectorAll('.mini-dot').forEach((dot) => {
            const colorName = t(COLOR_KEYS[dot.dataset.color] || 'colorYellow');
            dot.title = t('noteColorTitle', { color: colorName });
            dot.setAttribute('aria-label', t('noteColorAria', { color: colorName }));
        });

        const delBtn = el.querySelector('.note-del-btn');
        if (delBtn) {
            delBtn.title = t('noteDeleteTitle');
            delBtn.setAttribute('aria-label', t('noteDeleteTitle'));
        }

        const textarea = el.querySelector('.post-it-body');
        if (textarea) {
            textarea.placeholder = t('notePlaceholder');
            textarea.setAttribute('aria-label', t('noteBodyAria'));
            if (textarea !== document.activeElement && textarea.value !== (note.text || '')) {
                textarea.value = note.text || '';
            }
            resizeTextarea(textarea);
        }
    };

    const isOverTrash = (clientX, clientY, noteEl = null) => {
        if (!trashBinBtn) return false;
        const r = trashBinBtn.getBoundingClientRect();
        const ptrPad = 40;
        if (clientX >= r.left - ptrPad && clientX <= r.right + ptrPad && clientY >= r.top - ptrPad && clientY <= r.bottom + ptrPad) {
            return true;
        }
        if (noteEl) {
            const nr = noteEl.getBoundingClientRect();
            const nCx = nr.left + nr.width / 2;
            const nCy = nr.top + nr.height / 2;
            const notePad = 28;
            if (nCx >= r.left - notePad && nCx <= r.right + notePad && nCy >= r.top - notePad && nCy <= r.bottom + notePad) {
                return true;
            }
            const overlaps = nr.right >= r.left + 8 && nr.left <= r.right && nr.bottom >= r.top + 8 && nr.top <= r.bottom;
            if (overlaps) return true;
        }
        return false;
    };

    const pulseTrashClass = (cls, ms = 420) => {
        if (!trashBinBtn) return;
        trashBinBtn.classList.remove(cls);
        void trashBinBtn.offsetWidth;
        trashBinBtn.classList.add(cls);
        setTimeout(() => trashBinBtn.classList.remove(cls), ms);
    };

    const getTrashMouthCenter = () => {
        if (!trashBinBtn) return null;
        const r = trashBinBtn.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + Math.min(20, r.height * 0.28) };
    };

    const animateCrumpleToTrash = (startRect, color, onArrive) => {
        const dest = getTrashMouthCenter();
        if (!startRect || !dest || reducedMotionQuery?.matches || typeof document.body.animate !== 'function') {
            onArrive?.();
            return;
        }
        const fly = document.createElement('div');
        fly.className = 'paper-ball-flight';
        fly.dataset.color = color || 'yellow';
        fly.setAttribute('aria-hidden', 'true');
        fly.style.left = `${startRect.left}px`;
        fly.style.top = `${startRect.top}px`;
        fly.style.width = `${startRect.width}px`;
        fly.style.height = `${startRect.height}px`;
        document.body.appendChild(fly);

        const startCx = startRect.left + startRect.width / 2;
        const startCy = startRect.top + startRect.height / 2;
        const dx = dest.x - startCx;
        const dy = dest.y - startCy;
        const apexX = dx * 0.52;
        const apexY = Math.min(0, dy * 0.22) - 82;

        playPaperCrinkle();
        const anim = fly.animate([
            {
                transform: 'translate(0px, 0px) scale(1, 1) rotate(0deg)',
                borderRadius: '3px',
                filter: 'brightness(1) contrast(1)',
                opacity: 1,
                offset: 0
            },
            {
                transform: `translate(${Math.round(dx * 0.08)}px, ${Math.round(dy * 0.04 - 16)}px) scale(0.32, 0.36) rotate(42deg)`,
                borderRadius: '38% 62% 44% 56% / 48% 36% 64% 52%',
                filter: 'brightness(0.92) contrast(1.18)',
                opacity: 1,
                offset: 0.28
            },
            {
                transform: `translate(${Math.round(apexX)}px, ${Math.round(apexY)}px) scale(0.24, 0.26) rotate(220deg)`,
                borderRadius: '52% 48% 36% 64% / 42% 58% 42% 58%',
                filter: 'brightness(0.88) contrast(1.22)',
                opacity: 1,
                offset: 0.62
            },
            {
                transform: `translate(${Math.round(dx)}px, ${Math.round(dy)}px) scale(0.14, 0.14) rotate(420deg)`,
                borderRadius: '44% 56% 48% 52% / 56% 44% 52% 48%',
                filter: 'brightness(0.8) contrast(1.25)',
                opacity: 0.92,
                offset: 1
            }
        ], {
            duration: 620,
            easing: 'cubic-bezier(0.32, 0.06, 0.64, 0.95)',
            fill: 'forwards'
        });

        const finish = () => {
            fly.remove();
            pulseTrashClass('is-catching', 440);
            playBinPlop();
            onArrive?.();
        };
        anim.addEventListener('finish', finish, { once: true });
        setTimeout(() => {
            if (fly.isConnected) finish();
        }, 720);
    };

    const animateUncrumpleFromTrash = (targetEl, color, tiltDeg = 0) => {
        const origin = getTrashMouthCenter();
        if (!targetEl || !origin || reducedMotionQuery?.matches || typeof document.body.animate !== 'function') {
            targetEl?.classList.remove('is-restoring-hidden');
            return;
        }
        const targetRect = targetEl.getBoundingClientRect();
        if (!targetRect.width || !targetRect.height) {
            targetEl.classList.remove('is-restoring-hidden');
            return;
        }

        const fly = document.createElement('div');
        fly.className = 'paper-ball-flight';
        fly.dataset.color = color || 'yellow';
        fly.setAttribute('aria-hidden', 'true');
        fly.style.left = `${targetRect.left}px`;
        fly.style.top = `${targetRect.top}px`;
        fly.style.width = `${targetRect.width}px`;
        fly.style.height = `${targetRect.height}px`;
        document.body.appendChild(fly);

        const targetCx = targetRect.left + targetRect.width / 2;
        const targetCy = targetRect.top + targetRect.height / 2;
        const sx = origin.x - targetCx;
        const sy = origin.y - targetCy;
        const apexX = sx * 0.45;
        const apexY = Math.min(0, sy * 0.25) - 78;

        pulseTrashClass('is-ejecting', 380);
        playPaperUnfold();

        const anim = fly.animate([
            {
                transform: `translate(${Math.round(sx)}px, ${Math.round(sy)}px) scale(0.14, 0.14) rotate(-360deg)`,
                borderRadius: '44% 56% 48% 52% / 56% 44% 52% 48%',
                filter: 'brightness(0.82) contrast(1.2)',
                opacity: 0.9,
                offset: 0
            },
            {
                transform: `translate(${Math.round(apexX)}px, ${Math.round(apexY)}px) scale(0.28, 0.26) rotate(-145deg)`,
                borderRadius: '54% 46% 38% 62% / 44% 56% 42% 58%',
                filter: 'brightness(0.92) contrast(1.14)',
                opacity: 1,
                offset: 0.42
            },
            {
                transform: 'translate(0px, -6px) scale(0.55, 0.48) rotate(-14deg)',
                borderRadius: '26% 74% 34% 66% / 32% 42% 58% 68%',
                filter: 'brightness(0.96) contrast(1.06)',
                opacity: 1,
                offset: 0.72
            },
            {
                transform: `translate(0px, 0px) scale(1.04, 1.03) rotate(${tiltDeg * 0.4}deg)`,
                borderRadius: '4px',
                filter: 'brightness(1) contrast(1)',
                opacity: 1,
                offset: 0.9
            },
            {
                transform: `translate(0px, 0px) scale(1, 1) rotate(${tiltDeg}deg)`,
                borderRadius: '2px',
                filter: 'brightness(1) contrast(1)',
                opacity: 1,
                offset: 1
            }
        ], {
            duration: 640,
            easing: 'cubic-bezier(0.22, 0.85, 0.34, 1)',
            fill: 'forwards'
        });

        const finish = () => {
            fly.remove();
            targetEl.classList.remove('is-restoring-hidden');
            targetEl.classList.add('is-uncrumpling');
            setTimeout(() => targetEl.classList.remove('is-uncrumpling'), 340);
        };
        anim.addEventListener('finish', finish, { once: true });
        setTimeout(() => {
            if (fly.isConnected) finish();
        }, 760);
    };

    const openTrashModal = () => {
        if (!trashModalEl) return;
        isTrashOpen = true;
        trashBinBtn?.setAttribute('aria-expanded', 'true');
        renderTrashBin();
        if (!trashModalEl.open) {
            if (typeof trashModalEl.showModal === 'function') {
                trashModalEl.showModal();
                trashModalEl.querySelector('.modal-card')?.focus({ preventScroll: true });
            } else {
                trashModalEl.setAttribute('open', '');
            }
        }
    };

    const closeTrashModal = () => {
        isTrashOpen = false;
        trashBinBtn?.setAttribute('aria-expanded', 'false');
        if (trashModalEl?.open) {
            if (typeof trashModalEl.close === 'function') {
                trashModalEl.close();
            } else {
                trashModalEl.removeAttribute('open');
            }
        }
        revokeTrashPreviewUrls();
    };

    const getCombinedTrashEntries = () => {
        const notes = (Array.isArray(state.trash) ? state.trash : []).map((item) => ({
            entryKind: 'note',
            ballColor: item.color || 'yellow',
            deletedAt: item.deletedAt || 0,
            item
        }));
        const media = (Array.isArray(state.mediaTrash) ? state.mediaTrash : []).map((item) => ({
            entryKind: 'media',
            ballColor: item.kind === 'gif' ? 'gif' : 'photo',
            deletedAt: item.deletedAt || 0,
            item
        }));
        return [...notes, ...media].sort((a, b) => a.deletedAt - b.deletedAt);
    };

    const createTrashCardElement = (entry) => {
        const { entryKind, item } = entry;
        const card = document.createElement('article');
        const h = hashString(`${item.id}:trashcard`);
        const tilt = (((h % 48) - 24) / 10).toFixed(1); // -2.4deg .. +2.4deg
        const creaseVariant = (h >> 5) % 6;
        card.dataset.crease = String(creaseVariant);
        card.style.setProperty('--trash-tilt', `${tilt}deg`);

        const footer = document.createElement('div');
        footer.className = 'trash-card-footer';

        const restoreBtn = document.createElement('button');
        restoreBtn.type = 'button';
        restoreBtn.className = 'small-btn trash-restore-btn';
        restoreBtn.textContent = t('trashRestoreBtn');
        restoreBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            closeTrashModal();
            requestAnimationFrame(() => {
                if (entryKind === 'media') restoreTrashedMedia(item.id);
                else restoreTrashedNote(item.id);
            });
        });

        const purgeBtn = document.createElement('button');
        purgeBtn.type = 'button';
        purgeBtn.className = 'trash-purge-btn';
        purgeBtn.textContent = '×';
        purgeBtn.title = t('trashDeleteForever');
        purgeBtn.setAttribute('aria-label', t('trashDeleteForever'));
        purgeBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (entryKind === 'media') {
                state.mediaTrash = (state.mediaTrash || []).filter((m) => m.id !== item.id);
                store.saveMediaTrash?.();
                mediaStore?.deleteBlob(item.id);
            } else {
                state.trash = (state.trash || []).filter((n) => n.id !== item.id);
                store.saveTrash?.();
            }
            playSoftClick();
            renderTrashBin();
        });

        footer.append(restoreBtn, purgeBtn);

        const creases = document.createElement('span');
        creases.className = 'trash-card-creases';
        creases.setAttribute('aria-hidden', 'true');

        if (entryKind === 'media') {
            card.className = `trash-card is-media ${item.kind === 'gif' ? 'is-gif' : 'is-photo'}`;
            const frame = document.createElement('div');
            frame.className = 'trash-media-frame';

            if (item.kind === 'gif') {
                const topSp = document.createElement('div');
                topSp.className = 'film-sprockets film-sprockets-top';
                topSp.setAttribute('aria-hidden', 'true');
                frame.appendChild(topSp);
            }

            const stage = document.createElement('div');
            stage.className = 'trash-media-stage';

            const img = document.createElement('img');
            img.className = 'trash-media-img';
            img.alt = item.caption || (item.kind === 'gif' ? 'GIF' : 'Photo');
            stage.appendChild(img);

            const badge = document.createElement('span');
            badge.className = 'trash-media-badge';
            badge.textContent = t(item.kind === 'gif' ? 'trashBadgeGif' : 'trashBadgePhoto');
            stage.appendChild(badge);
            frame.appendChild(stage);

            if (item.kind === 'gif') {
                const botSp = document.createElement('div');
                botSp.className = 'film-sprockets film-sprockets-bottom';
                botSp.setAttribute('aria-hidden', 'true');
                frame.appendChild(botSp);
            }

            const cap = document.createElement('p');
            cap.className = 'trash-media-caption';
            const cleanCap = String(item.caption || '').trim();
            cap.textContent = cleanCap || t(item.kind === 'gif' ? 'trashGifNoCaption' : 'trashPhotoNoCaption');
            if (!cleanCap) cap.classList.add('is-empty');

            if (mediaStore) {
                mediaStore.getBlob(item.id).then((blob) => {
                    if (!blob || !img.isConnected) return;
                    const url = URL.createObjectURL(blob);
                    trashPreviewUrls.add(url);
                    img.src = url;
                });
            }

            card.append(frame, cap, footer, creases);
            return card;
        }

        // Creased paper sticky note
        card.className = `trash-card is-note${item.done ? ' is-done' : ''}`;
        card.dataset.color = item.color || 'yellow';

        const meta = document.createElement('div');
        meta.className = 'trash-card-meta';
        const p = [1, 2, 3].includes(Number(item.priority)) ? Number(item.priority) : 2;
        const prioBadge = document.createElement('span');
        prioBadge.className = 'trash-card-prio';
        prioBadge.dataset.prio = String(p);
        prioBadge.textContent = getPrioLabel(p);
        meta.appendChild(prioBadge);

        const body = document.createElement('div');
        body.className = 'trash-card-body';
        const rawText = String(item.text || '').trim();
        body.textContent = rawText || t('trashNoteEmpty');
        if (!rawText) body.classList.add('is-empty');

        card.append(meta, body, footer, creases);
        return card;
    };

    const renderTrashBin = () => {
        const entries = getCombinedTrashEntries();
        const count = entries.length;
        const label = count > 0
            ? t('trashBinTitleCount', { count })
            : t('trashBinTitle');

        if (trashBinBtn) {
            trashBinBtn.title = label;
            trashBinBtn.setAttribute('aria-label', label);
            trashBinBtn.classList.toggle('has-items', count > 0);
        }
        if (trashCountEl) {
            trashCountEl.textContent = String(count);
            trashCountEl.classList.toggle('hidden', count === 0);
        }
        if (trashModalCountEl) {
            trashModalCountEl.textContent = String(count);
            trashModalCountEl.classList.toggle('hidden', count === 0);
        }
        if (trashBallsEl) {
            trashBallsEl.textContent = '';
            const visible = entries.slice(-8);
            visible.forEach((entry, idx) => {
                const ball = document.createElement('span');
                ball.className = 'trash-ball';
                ball.dataset.color = entry.ballColor;
                const h = hashString(`${entry.item.id}:ball`);
                const row = Math.floor(idx / 3);
                const col = idx % 3;
                const jitterX = (h % 9) - 4;
                const jitterY = ((h >> 4) % 5) - 2;
                ball.style.left = `${12 + col * 18 + (row % 2) * 5 + jitterX}px`;
                ball.style.bottom = `${4 + row * 12 + jitterY}px`;
                ball.style.transform = `rotate(${(h % 70) - 35}deg)`;
                trashBallsEl.appendChild(ball);
            });
        }

        if (btnTrashEmpty) btnTrashEmpty.classList.toggle('hidden', count === 0);
        if (btnTrashRestoreAll) btnTrashRestoreAll.classList.toggle('hidden', count < 2);

        if (!trashGridEl || !isTrashOpen) return;
        revokeTrashPreviewUrls();
        trashGridEl.textContent = '';
        if (count === 0) {
            const empty = document.createElement('div');
            empty.className = 'trash-empty-state';
            const msg = document.createElement('p');
            msg.className = 'trash-empty-msg';
            msg.textContent = t('trashEmptyState');
            empty.appendChild(msg);
            trashGridEl.appendChild(empty);
            return;
        }

        [...entries].reverse().forEach((entry) => {
            trashGridEl.appendChild(createTrashCardElement(entry));
        });
    };

    const restoreTrashedNote = (noteId, { fallbackItem = null } = {}) => {
        if (!Array.isArray(state.trash)) state.trash = [];
        const tIdx = state.trash.findIndex((n) => n.id === noteId);
        let item = null;
        if (tIdx !== -1) {
            item = { ...state.trash[tIdx] };
            delete item.deletedAt;
            state.trash.splice(tIdx, 1);
            store.saveTrash?.();
        } else if (fallbackItem) {
            item = { ...fallbackItem };
        }
        if (!item) return;

        if (activePriorityFilter !== 'all' && String(item.priority) !== activePriorityFilter) {
            setPriorityFilter('all');
        }
        if (chkHideDone.checked && item.done) {
            chkHideDone.checked = false;
        }

        state.topZIndex += 1;
        item.zIndex = state.topZIndex;
        item.updatedAt = Date.now();
        store.clearNoteDeletion?.(item.id);
        state.notes.push(item);
        store.saveNotes();
        renderTrashBin();

        // Scroll target area softly into view if off-screen
        if (!isMobileLayout() && viewport) {
            const vLeft = viewport.scrollLeft;
            const vTop = viewport.scrollTop;
            const vRight = vLeft + viewport.clientWidth;
            const vBottom = vTop + viewport.clientHeight;
            if (item.x < vLeft || item.x + 220 > vRight || item.y < vTop || item.y + 120 > vBottom) {
                viewport.scrollTo({
                    left: Math.max(0, item.x - 60),
                    top: Math.max(0, item.y - 60),
                    behavior: 'smooth'
                });
            }
        }

        syncBoard();
        const el = noteElements.get(item.id);
        if (el) {
            el.classList.add('is-restoring-hidden');
            requestAnimationFrame(() => {
                animateUncrumpleFromTrash(el, item.color, ensureTilt(item));
            });
        }
    };

    const deleteNote = (note, el) => {
        const idx = state.notes.findIndex(n => n.id === note.id);
        if (idx === -1) return;
        const startRect = el ? el.getBoundingClientRect() : null;
        const removed = { ...state.notes[idx] };
        state.notes.splice(idx, 1);

        if (!Array.isArray(state.trash)) state.trash = [];
        state.trash = state.trash.filter((n) => n.id !== removed.id);
        state.trash.push({ ...removed, deletedAt: Date.now() });
        store.saveTrash?.();
        store.recordNoteDeletion?.(note.id, Date.now(), { sync: false });
        store.saveNotes();
        showUndoToast(removed, idx);

        noteElements.delete(note.id);
        if (el) el.remove();
        updateEmptyState(noteElements.size);
        updateMobileBoardBadge();

        animateCrumpleToTrash(startRect, removed.color, () => {
            renderTrashBin();
        });
    };

    const createNoteElement = (initialNote) => {
        const noteId = initialNote.id;
        const getNote = () => state.notes.find((n) => n.id === noteId);

        const el = document.createElement('article');
        el.className = `post-it${initialNote.done ? ' is-done' : ''}`;
        el.dataset.id = noteId;

        // En-tête déplaçable
        const header = document.createElement('div');
        header.className = 'post-it-header';

        const leftGroup = document.createElement('div');
        leftGroup.className = 'post-it-left';

        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.className = 'note-check';
        checkbox.checked = Boolean(initialNote.done);
        checkbox.title = t('noteCheckTitle');
        checkbox.setAttribute('aria-label', t('noteCheckTitle'));
        checkbox.addEventListener('change', () => {
            const note = getNote();
            if (!note) return;
            note.done = checkbox.checked;
            note.updatedAt = Date.now();
            store.saveNotes();
            el.classList.toggle('is-done', note.done);
            if (note.done) {
                triggerStampAnimation(el);
            }
            if (chkHideDone.checked && note.done) {
                setTimeout(() => syncBoard(), 620);
            }
        });

        const prioBtn = document.createElement('button');
        prioBtn.type = 'button';
        prioBtn.className = 'prio-badge';
        prioBtn.title = t('notePrioTitle');
        prioBtn.addEventListener('click', () => {
            const note = getNote();
            if (!note) return;
            note.priority = note.priority === 1 ? 2 : note.priority === 2 ? 3 : 1;
            note.updatedAt = Date.now();
            store.saveNotes();
            updateNoteElement(el, note);
            if (activePriorityFilter !== 'all' && String(note.priority) !== activePriorityFilter) {
                syncBoard();
            }
        });

        leftGroup.append(checkbox, prioBtn);

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'note-del-btn';
        delBtn.textContent = '×';
        delBtn.title = t('noteDeleteTitle');
        delBtn.setAttribute('aria-label', t('noteDeleteTitle'));
        delBtn.addEventListener('click', () => {
            const note = getNote();
            if (note) deleteNote(note, el);
        });

        header.append(leftGroup, delBtn);

        // Rangée de couleurs en bas du post-it
        const footer = document.createElement('div');
        footer.className = 'post-it-footer';

        const colorsGroup = document.createElement('div');
        colorsGroup.className = 'post-it-colors';

        COLORS.forEach((c) => {
            const dot = document.createElement('button');
            dot.type = 'button';
            dot.className = 'mini-dot';
            dot.dataset.color = c;
            const colorName = t(COLOR_KEYS[c]);
            dot.title = t('noteColorTitle', { color: colorName });
            dot.setAttribute('aria-label', t('noteColorAria', { color: colorName }));
            dot.addEventListener('click', () => {
                const note = getNote();
                if (!note) return;
                note.color = c;
                note.updatedAt = Date.now();
                el.dataset.color = c;
                store.saveNotes();
            });
            colorsGroup.appendChild(dot);
        });

        footer.append(colorsGroup);

        // Corps éditable + trait de rature animé
        const bodyWrap = document.createElement('div');
        bodyWrap.className = 'post-it-body-wrap';

        const textarea = document.createElement('textarea');
        textarea.className = 'post-it-body';
        textarea.rows = 2;
        textarea.spellcheck = false;
        textarea.setAttribute('autocorrect', 'off');
        textarea.placeholder = t('notePlaceholder');
        textarea.setAttribute('aria-label', t('noteBodyAria'));
        textarea.value = initialNote.text || '';
        textarea.addEventListener('input', () => {
            const note = getNote();
            if (!note) return;
            note.text = textarea.value;
            note.updatedAt = Date.now();
            resizeTextarea(textarea);
            store.saveNotes();
        });
        textarea.addEventListener('focus', () => {
            const note = getNote();
            if (note) bringToFront(note, el);
        });

        const strikeLine = document.createElement('span');
        strikeLine.className = 'post-it-strike';
        strikeLine.setAttribute('aria-hidden', 'true');

        bodyWrap.append(textarea, strikeLine);

        // Glisser-déposer souris & tactile depuis toute la zone de préhension (en-tête généreux + marges extérieures)
        let dragState = null;

        const activateDrag = (e, note) => {
            bringToFront(note, el);
            el.classList.add('dragging');
            trashBinBtn?.classList.add('is-dragging-any');
            document.body.classList.add('is-dragging-note');
            el.setPointerCapture?.(e.pointerId);
            dragState.active = true;
        };

        el.addEventListener('pointerdown', (e) => {
            if (isMobileLayout()) return;
            if (e.button !== 0 && e.pointerType === 'mouse') return;
            if (e.target.closest('textarea, button, input, label')) return;
            const note = getNote();
            if (!note) return;
            e.preventDefault();

            dragState = {
                pointerId: e.pointerId,
                startX: e.clientX,
                startY: e.clientY,
                origX: note.x,
                origY: note.y,
                active: false
            };
            activateDrag(e, note);
        });

        el.addEventListener('pointermove', (e) => {
            if (!dragState || e.pointerId !== dragState.pointerId) return;
            const note = getNote();
            if (!note || !dragState.active) return;
            const maxX = canvas.offsetWidth - el.offsetWidth - 14;
            const maxY = canvas.offsetHeight - el.offsetHeight - 14;
            note.x = Math.max(22, Math.min(maxX, Math.round(dragState.origX + (e.clientX - dragState.startX))));
            note.y = Math.max(22, Math.min(maxY, Math.round(dragState.origY + (e.clientY - dragState.startY))));
            el.style.left = `${note.x}px`;
            el.style.top = `${note.y}px`;
            const overTrash = isOverTrash(e.clientX, e.clientY, el);
            trashBinBtn?.classList.toggle('is-drag-target', overTrash);
            el.classList.toggle('is-over-trash', overTrash);
        });

        const endDrag = (e) => {
            if (!dragState || e.pointerId !== dragState.pointerId) return;
            const note = getNote();
            const wasActive = dragState.active;
            const overTrash = wasActive && isOverTrash(e.clientX, e.clientY, el);
            const moved = note ? (note.x !== dragState.origX || note.y !== dragState.origY) : false;
            if (wasActive) el.releasePointerCapture?.(e.pointerId);
            dragState = null;
            el.classList.remove('dragging', 'is-over-trash');
            trashBinBtn?.classList.remove('is-drag-target', 'is-dragging-any');
            document.body.classList.remove('is-dragging-note');
            if (note && overTrash) {
                deleteNote(note, el);
                return;
            }
            if (note && wasActive) {
                if (moved) note.updatedAt = Date.now();
                store.saveNotes();
            }
        };

        el.addEventListener('pointerup', endDrag);
        el.addEventListener('pointercancel', endDrag);

        el.append(header, bodyWrap, footer);
        updateNoteElement(el, initialNote);
        return el;
    };

    const syncGifToggleIcon = (btn, paused) => {
        if (!btn) return;
        const iconPause = btn.querySelector('.icon-gif-pause');
        const iconPlay = btn.querySelector('.icon-gif-play');
        iconPause?.classList.toggle('hidden', paused);
        iconPlay?.classList.toggle('hidden', !paused);
        const label = t(paused ? 'gifPlayAria' : 'gifPauseAria');
        btn.title = label;
        btn.setAttribute('aria-label', label);
        btn.setAttribute('aria-pressed', String(paused));
    };

    const drawFrozenGifFrame = (img, freezeCanvas) => {
        if (!img || !freezeCanvas || !img.complete || !img.naturalWidth) return false;
        freezeCanvas.width = img.naturalWidth;
        freezeCanvas.height = img.naturalHeight;
        const ctx = freezeCanvas.getContext('2d');
        if (!ctx) return false;
        try {
            ctx.drawImage(img, 0, 0, img.naturalWidth, img.naturalHeight);
            return true;
        } catch {
            return false;
        }
    };

    const revokeMediaUrl = (id) => {
        const url = blobUrls.get(id);
        if (url) {
            URL.revokeObjectURL(url);
            blobUrls.delete(id);
        }
    };

    const createSvgIcon = (kind) => {
        const ns = 'http://www.w3.org/2000/svg';
        const svg = document.createElementNS(ns, 'svg');
        svg.setAttribute('width', '12');
        svg.setAttribute('height', '12');
        svg.setAttribute('viewBox', '0 0 24 24');
        svg.setAttribute('fill', 'currentColor');
        svg.setAttribute('aria-hidden', 'true');
        if (kind === 'pause') {
            svg.classList.add('icon-gif-pause');
            const r1 = document.createElementNS(ns, 'rect');
            r1.setAttribute('x', '6'); r1.setAttribute('y', '4'); r1.setAttribute('width', '4'); r1.setAttribute('height', '16');
            const r2 = document.createElementNS(ns, 'rect');
            r2.setAttribute('x', '14'); r2.setAttribute('y', '4'); r2.setAttribute('width', '4'); r2.setAttribute('height', '16');
            svg.append(r1, r2);
        } else {
            svg.classList.add('icon-gif-play');
            const poly = document.createElementNS(ns, 'polygon');
            poly.setAttribute('points', '6 4 20 12 6 20 6 4');
            svg.appendChild(poly);
        }
        return svg;
    };

    const updateMediaElement = (el, item) => {
        const tilt = ensureTilt(item);
        const tape = getTapeStyle(item.id);
        el.dataset.kind = item.kind;
        el.classList.toggle('is-photo', item.kind !== 'gif');
        el.classList.toggle('is-gif', item.kind === 'gif');
        el.classList.toggle('is-paused', item.kind === 'gif' && Boolean(item.paused));
        el.style.left = `${item.x}px`;
        el.style.top = `${item.y}px`;
        el.style.width = `${item.width || 220}px`;
        el.style.zIndex = String(item.zIndex || 10);
        el.style.setProperty('--tilt', `${tilt}deg`);
        el.style.setProperty('--tape-left', tape.left);
        el.style.setProperty('--tape-width', tape.width);
        el.style.setProperty('--tape-angle', tape.angle);
        el.style.setProperty('--pin-left', tape.pinLeft);
        el.style.setProperty('--pin-color', tape.pinColor);

        const captionInput = el.querySelector('.media-caption');
        if (captionInput) {
            captionInput.placeholder = t('photoCaptionPlaceholder');
            captionInput.setAttribute('aria-label', t('photoCaptionPlaceholder'));
            if (captionInput !== document.activeElement && captionInput.value !== (item.caption || '')) {
                captionInput.value = item.caption || '';
            }
            captionInput.classList.toggle('has-text', Boolean(item.caption));
        }

        const delBtn = el.querySelector('.media-del-btn');
        if (delBtn) {
            delBtn.title = t('photoDeleteTitle');
            delBtn.setAttribute('aria-label', t('photoDeleteTitle'));
        }

        const resizeHandle = el.querySelector('.media-resize-handle');
        if (resizeHandle) {
            resizeHandle.setAttribute('aria-label', t('photoResizeAria'));
            resizeHandle.title = t('photoResizeAria');
        }

        const toggleBtn = el.querySelector('.gif-toggle-btn');
        if (toggleBtn) {
            syncGifToggleIcon(toggleBtn, Boolean(item.paused));
        }
    };

    const restoreTrashedMedia = (mediaId, { fallbackItem = null } = {}) => {
        if (!Array.isArray(state.mediaTrash)) state.mediaTrash = [];
        const tIdx = state.mediaTrash.findIndex((m) => m.id === mediaId);
        let item = null;
        if (tIdx !== -1) {
            item = { ...state.mediaTrash[tIdx] };
            delete item.deletedAt;
            state.mediaTrash.splice(tIdx, 1);
            store.saveMediaTrash?.();
        } else if (fallbackItem) {
            item = { ...fallbackItem };
        }
        if (!item) return;

        if (state.media.length >= (store.MAX_MEDIA_ITEMS || 12)) {
            showNotice('uploadErrLimit');
            return;
        }
        if (activePriorityFilter !== 'all') {
            setPriorityFilter('all');
        }
        state.topZIndex += 1;
        item.zIndex = state.topZIndex;
        state.media.push(item);
        store.saveMedia();
        renderTrashBin();
        syncMediaBoard();
        updateEmptyState(noteElements.size);

        const el = mediaElements.get(item.id);
        if (el) {
            el.classList.add('is-restoring-hidden');
            requestAnimationFrame(() => {
                animateUncrumpleFromTrash(el, item.kind === 'gif' ? 'gif' : 'photo', ensureTilt(item));
            });
        }
    };

    const deleteMediaItem = (item, el) => {
        const idx = state.media.findIndex(m => m.id === item.id);
        if (idx === -1) return;
        const startRect = el ? el.getBoundingClientRect() : null;
        const removed = { ...state.media[idx] };
        state.media.splice(idx, 1);

        if (!Array.isArray(state.mediaTrash)) state.mediaTrash = [];
        state.mediaTrash = state.mediaTrash.filter((m) => m.id !== removed.id);
        state.mediaTrash.push({ ...removed, deletedAt: Date.now() });
        store.saveMediaTrash?.();
        store.saveMedia();
        showUndoToast(removed, idx, 'media');

        mediaElements.delete(item.id);
        if (el) el.remove();
        revokeMediaUrl(item.id);
        updateEmptyState(noteElements.size);

        animateCrumpleToTrash(startRect, removed.kind === 'gif' ? 'gif' : 'photo', () => {
            renderTrashBin();
        });
    };

    const createMediaElement = (initialItem) => {
        const mediaId = initialItem.id;
        const getItem = () => state.media.find((m) => m.id === mediaId);

        const el = document.createElement('article');
        el.className = `media-note ${initialItem.kind === 'gif' ? 'is-gif' : 'is-photo'}`;
        el.dataset.id = mediaId;

        const frame = document.createElement('div');
        frame.className = 'media-frame';

        if (initialItem.kind === 'gif') {
            const topSprockets = document.createElement('div');
            topSprockets.className = 'film-sprockets film-sprockets-top';
            topSprockets.setAttribute('aria-hidden', 'true');
            frame.appendChild(topSprockets);
        }

        const stage = document.createElement('div');
        stage.className = 'media-stage';

        const img = document.createElement('img');
        img.className = 'media-img';
        img.draggable = false;
        img.alt = initialItem.caption || (initialItem.kind === 'gif' ? 'GIF' : 'Photo');

        let freezeCanvas = null;
        let toggleBtn = null;

        if (initialItem.kind === 'gif') {
            freezeCanvas = document.createElement('canvas');
            freezeCanvas.className = 'gif-freeze-canvas';
            freezeCanvas.setAttribute('aria-hidden', 'true');

            toggleBtn = document.createElement('button');
            toggleBtn.type = 'button';
            toggleBtn.className = 'gif-toggle-btn';
            toggleBtn.append(createSvgIcon('pause'), createSvgIcon('play'));
            toggleBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                const item = getItem();
                if (!item) return;
                item.paused = !item.paused;
                if (item.paused) {
                    drawFrozenGifFrame(img, freezeCanvas);
                }
                el.classList.toggle('is-paused', item.paused);
                syncGifToggleIcon(toggleBtn, item.paused);
                store.saveMedia();
            });
            stage.append(img, freezeCanvas, toggleBtn);
        } else {
            stage.appendChild(img);
        }

        const sheen = document.createElement('div');
        sheen.className = 'media-sheen';
        sheen.setAttribute('aria-hidden', 'true');
        stage.appendChild(sheen);

        frame.appendChild(stage);

        if (initialItem.kind === 'gif') {
            const bottomSprockets = document.createElement('div');
            bottomSprockets.className = 'film-sprockets film-sprockets-bottom';
            bottomSprockets.setAttribute('aria-hidden', 'true');
            frame.appendChild(bottomSprockets);
        }

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'media-del-btn';
        delBtn.textContent = '×';
        delBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            const item = getItem();
            if (item) deleteMediaItem(item, el);
        });

        const resizeHandle = document.createElement('button');
        resizeHandle.type = 'button';
        resizeHandle.className = 'media-resize-handle';

        const captionInput = document.createElement('input');
        captionInput.type = 'text';
        captionInput.className = 'media-caption';
        captionInput.maxLength = 140;
        captionInput.spellcheck = false;
        captionInput.setAttribute('autocorrect', 'off');
        captionInput.addEventListener('input', () => {
            const item = getItem();
            if (!item) return;
            item.caption = captionInput.value;
            img.alt = item.caption || (item.kind === 'gif' ? 'GIF' : 'Photo');
            captionInput.classList.toggle('has-text', Boolean(item.caption));
            store.saveMedia();
        });
        captionInput.addEventListener('focus', () => {
            const item = getItem();
            if (item) bringToFront(item, el);
        });

        // Load binary blob from IndexedDB
        if (mediaStore) {
            mediaStore.getBlob(mediaId).then((blob) => {
                if (!blob || !el.isConnected) return;
                const current = getItem();
                revokeMediaUrl(mediaId);
                const url = URL.createObjectURL(blob);
                blobUrls.set(mediaId, url);
                img.onload = () => {
                    const live = getItem();
                    if (live && live.kind === 'gif' && live.paused && freezeCanvas) {
                        drawFrozenGifFrame(img, freezeCanvas);
                    }
                };
                img.src = url;
                if (current && current.kind === 'gif' && current.paused && freezeCanvas && img.complete) {
                    drawFrozenGifFrame(img, freezeCanvas);
                }
            });
        }

        // Drag physics (identical to post-its)
        let dragState = null;

        const activateMediaDrag = (e, item) => {
            bringToFront(item, el);
            el.classList.add('dragging');
            trashBinBtn?.classList.add('is-dragging-any');
            document.body.classList.add('is-dragging-note');
            el.setPointerCapture?.(e.pointerId);
            dragState.active = true;
        };

        el.addEventListener('pointerdown', (e) => {
            if (isMobileLayout()) return;
            if (e.button !== 0 && e.pointerType === 'mouse') return;
            if (e.target.closest('button, input, .media-resize-handle')) return;
            const item = getItem();
            if (!item) return;
            e.preventDefault();

            dragState = {
                pointerId: e.pointerId,
                startX: e.clientX,
                startY: e.clientY,
                origX: item.x,
                origY: item.y,
                active: false
            };
            activateMediaDrag(e, item);
        });

        el.addEventListener('pointermove', (e) => {
            if (!dragState || e.pointerId !== dragState.pointerId) return;
            const item = getItem();
            if (!item || !dragState.active) return;
            const maxX = canvas.offsetWidth - el.offsetWidth - 14;
            const maxY = canvas.offsetHeight - el.offsetHeight - 14;
            item.x = Math.max(22, Math.min(maxX, Math.round(dragState.origX + (e.clientX - dragState.startX))));
            item.y = Math.max(22, Math.min(maxY, Math.round(dragState.origY + (e.clientY - dragState.startY))));
            el.style.left = `${item.x}px`;
            el.style.top = `${item.y}px`;
            const overTrash = isOverTrash(e.clientX, e.clientY, el);
            trashBinBtn?.classList.toggle('is-drag-target', overTrash);
            el.classList.toggle('is-over-trash', overTrash);
        });

        const endDrag = (e) => {
            if (!dragState || e.pointerId !== dragState.pointerId) return;
            const item = getItem();
            const wasActive = dragState.active;
            const overTrash = wasActive && isOverTrash(e.clientX, e.clientY, el);
            if (wasActive) el.releasePointerCapture?.(e.pointerId);
            dragState = null;
            el.classList.remove('dragging', 'is-over-trash');
            trashBinBtn?.classList.remove('is-drag-target', 'is-dragging-any');
            document.body.classList.remove('is-dragging-note');
            if (item && overTrash) {
                deleteMediaItem(item, el);
                return;
            }
            if (wasActive && item) store.saveMedia();
        };

        el.addEventListener('pointerup', endDrag);
        el.addEventListener('pointercancel', endDrag);

        // Aspect-ratio-preserving corner resize handle
        let resizeState = null;

        resizeHandle.addEventListener('pointerdown', (e) => {
            if (isMobileLayout()) return;
            if (e.button !== 0 && e.pointerType === 'mouse') return;
            const item = getItem();
            if (!item) return;
            e.preventDefault();
            e.stopPropagation();
            bringToFront(item, el);
            resizeHandle.setPointerCapture?.(e.pointerId);
            resizeState = {
                pointerId: e.pointerId,
                startX: e.clientX,
                startY: e.clientY,
                origW: item.width || el.offsetWidth || 220
            };
        });

        resizeHandle.addEventListener('pointermove', (e) => {
            if (!resizeState || e.pointerId !== resizeState.pointerId) return;
            const item = getItem();
            if (!item) return;
            const delta = (e.clientX - resizeState.startX + (e.clientY - resizeState.startY) * 0.45);
            const nextW = Math.max(140, Math.min(520, Math.round(resizeState.origW + delta)));
            item.width = nextW;
            el.style.width = `${nextW}px`;
            if (item.kind === 'gif' && item.paused && freezeCanvas) {
                drawFrozenGifFrame(img, freezeCanvas);
            }
        });

        const endResize = (e) => {
            if (!resizeState || e.pointerId !== resizeState.pointerId) return;
            resizeHandle.releasePointerCapture?.(e.pointerId);
            resizeState = null;
            if (getItem()) store.saveMedia();
        };

        resizeHandle.addEventListener('pointerup', endResize);
        resizeHandle.addEventListener('pointercancel', endResize);

        el.append(frame, captionInput, delBtn, resizeHandle);
        updateMediaElement(el, initialItem);
        return el;
    };

    const syncMediaBoard = ({ enteringId = null } = {}) => {
        const visibleIds = new Set();
        const hideForFilter = activePriorityFilter !== 'all';

        state.media.forEach((item) => {
            if (hideForFilter) return;
            visibleIds.add(item.id);
            const existing = mediaElements.get(item.id);
            if (existing) {
                updateMediaElement(existing, item);
            } else {
                const el = createMediaElement(item);
                if (item.id === enteringId) {
                    el.classList.add('is-entering');
                    canvas.appendChild(el);
                    requestAnimationFrame(() => {
                        requestAnimationFrame(() => el.classList.remove('is-entering'));
                    });
                } else {
                    canvas.appendChild(el);
                }
                mediaElements.set(item.id, el);
            }
        });

        for (const [id, el] of mediaElements.entries()) {
            if (!visibleIds.has(id)) {
                el.remove();
                revokeMediaUrl(id);
                mediaElements.delete(id);
            }
        }
    };

    const showNotice = (key, vars = null) => {
        if (!undoToastEl) return;
        if (lastDeleted) commitPendingBlobDeletion();
        clearTimeout(undoTimerId);
        lastDeleted = null;

        undoToastEl.textContent = '';
        const msg = document.createElement('span');
        msg.textContent = t(key, vars);
        undoToastEl.appendChild(msg);
        undoToastEl.classList.remove('hidden');

        undoTimerId = setTimeout(() => hideUndoToast(false), 4500);
    };

    const addImageFiles = async (files, dropCoords = null) => {
        if (!mediaStore || !files || files.length === 0) return;
        const maxItems = store.MAX_MEDIA_ITEMS || 12;
        const incoming = Array.from(files);
        let rejectedType = false;
        let rejectedSize = false;
        let rejectedLimit = false;
        let rejectedStorage = false;
        let addedAny = false;

        for (let i = 0; i < incoming.length; i++) {
            if (state.media.length >= maxItems) {
                rejectedLimit = true;
                break;
            }
            const res = await mediaStore.processImageFile(incoming[i]);
            if (!res || !res.ok) {
                if (res?.reason === 'tooLarge') rejectedSize = true;
                else rejectedType = true;
                continue;
            }

            if (!addedAny && activePriorityFilter !== 'all') {
                setPriorityFilter('all');
            }
            addedAny = true;

            state.topZIndex += 1;
            const id = `media-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`;
            const offset = ((state.media.length + i) % 6) * 24;
            const width = res.kind === 'gif' ? 248 : 228;

            let x = Math.round(viewport.scrollLeft + 76 + offset);
            let y = Math.round(viewport.scrollTop + 76 + offset);
            if (dropCoords) {
                x = Math.round(dropCoords.x - width / 2 + i * 24);
                y = Math.round(dropCoords.y - 80 + i * 24);
            }

            const maxX = Math.max(22, canvas.offsetWidth - width - 20);
            const maxY = Math.max(22, canvas.offsetHeight - 240);
            x = Math.max(22, Math.min(maxX, x));
            y = Math.max(22, Math.min(maxY, y));

            try {
                await mediaStore.putBlob(id, res.blob);
            } catch {
                rejectedStorage = true;
                continue;
            }

            const item = {
                id,
                kind: res.kind,
                x,
                y,
                width,
                zIndex: state.topZIndex,
                tilt: store.computeStableTilt(id),
                caption: '',
                paused: false
            };

            state.media.push(item);
            store.saveMedia();
            syncMediaBoard({ enteringId: id });
            updateEmptyState(noteElements.size);
        }

        if (rejectedLimit) showNotice('uploadErrLimit');
        else if (rejectedStorage) showNotice('uploadErrStorage');
        else if (rejectedSize) showNotice('uploadErrSize');
        else if (rejectedType) showNotice('uploadErrType');
    };

    window.addEventListener('beforeunload', () => {
        for (const url of blobUrls.values()) {
            URL.revokeObjectURL(url);
        }
        blobUrls.clear();
        revokeTrashPreviewUrls();
    });

    const updateMobileBoardBadge = () => {
        if (!mobileBoardBadge) return;
        const activeCount = state.notes.filter((n) => !n.done).length;
        mobileBoardBadge.textContent = String(activeCount);
        mobileBoardBadge.classList.toggle('hidden', activeCount === 0);
    };

    const syncBoard = ({ enteringId = null, reorder = false } = {}) => {
        const visibleIds = new Set();

        state.notes.forEach((note) => {
            if (!isNoteVisible(note)) return;
            visibleIds.add(note.id);

            const existing = noteElements.get(note.id);
            if (existing) {
                updateNoteElement(existing, note);
                if (reorder) {
                    canvas.appendChild(existing);
                }
            } else {
                const el = createNoteElement(note);
                if (note.id === enteringId) {
                    el.classList.add('is-entering');
                    canvas.appendChild(el);
                    resizeTextarea(el.querySelector('.post-it-body'));
                    requestAnimationFrame(() => {
                        requestAnimationFrame(() => el.classList.remove('is-entering'));
                    });
                } else {
                    canvas.appendChild(el);
                    resizeTextarea(el.querySelector('.post-it-body'));
                }
                noteElements.set(note.id, el);
            }
        });

        // Retire uniquement les notes qui ne sont plus visibles ou supprimées
        for (const [id, el] of noteElements.entries()) {
            if (!visibleIds.has(id)) {
                el.remove();
                noteElements.delete(id);
            }
        }

        updateEmptyState(visibleIds.size);
        syncMediaBoard();
        updateMobileBoardBadge();
        if (btnClearBoard) {
            btnClearBoard.disabled = state.notes.length === 0 && state.media.length === 0;
        }
    };

    const findOpenNotePosition = (noteId) => {
        const NOTE_W = 252;
        const NOTE_H = 152;
        const PAD_X = 28;
        const PAD_Y = 28;
        const COL_STEP = 224;
        const ROW_STEP = 148;
        const INSET_X = 16;
        const INSET_Y = 12;
        const MAX_Y = 1100;
        const MAX_X = 1900;

        const viewLeft = viewport ? viewport.scrollLeft : 0;
        const viewTop = viewport ? viewport.scrollTop : 0;
        const viewW = Math.max(300, (viewport && viewport.clientWidth) || 920);
        const viewH = Math.max(300, (viewport && viewport.clientHeight) || 670);
        const cols = Math.max(1, Math.floor((viewW - PAD_X * 2 - NOTE_W) / COL_STEP) + 1);

        const occupied = [];
        state.notes.forEach((n) => {
            const el = noteElements.get(n.id);
            occupied.push({
                x: n.x,
                y: n.y,
                w: (el && el.offsetWidth) || NOTE_W,
                h: (el && el.offsetHeight) || NOTE_H,
                insetX: INSET_X,
                insetY: INSET_Y
            });
        });

        state.media.forEach((m) => {
            const el = mediaElements.get(m.id);
            occupied.push({
                x: m.x,
                y: m.y,
                w: (el && el.offsetWidth) || m.width || 220,
                h: (el && el.offsetHeight) || 220,
                insetX: INSET_X,
                insetY: INSET_Y
            });
        });

        // Reserve bottom-right trash button zone in viewport coordinates (zero inset)
        const trashRect = {
            x: viewLeft + viewW - 96,
            y: viewTop + viewH - 86,
            w: 96,
            h: 86,
            insetX: 0,
            insetY: 0
        };

        const collides = (cx, cy) => {
            const al = cx + INSET_X;
            const ar = cx + NOTE_W - INSET_X;
            const at = cy + INSET_Y;
            const ab = cy + NOTE_H - INSET_Y;

            for (const o of occupied) {
                const bl = o.x + o.insetX;
                const br = o.x + o.w - o.insetX;
                const bt = o.y + o.insetY;
                const bb = o.y + o.h - o.insetY;
                if (al < br && ar > bl && at < bb && ab > bt) {
                    return true;
                }
            }

            if (cx < trashRect.x + trashRect.w && cx + NOTE_W > trashRect.x &&
                cy < trashRect.y + trashRect.h && cy + NOTE_H > trashRect.y) {
                return true;
            }
            return false;
        };

        const h = hashString(noteId);
        const jx = (h % 13) - 6;
        const jy = ((h >> 4) % 13) - 6;

        // First scan inside visible viewport width, downward until MAX_Y
        const startY = Math.max(22, Math.round(viewTop + PAD_Y));
        const startX = Math.max(22, Math.round(viewLeft + PAD_X));
        const maxRows = Math.max(1, Math.floor((MAX_Y - startY) / ROW_STEP) + 1);

        for (let r = 0; r < maxRows; r++) {
            const baseY = startY + r * ROW_STEP;
            if (baseY > MAX_Y) break;
            for (let c = 0; c < cols; c++) {
                const baseX = startX + c * COL_STEP;
                if (baseX > MAX_X) break;
                const cx = Math.max(22, Math.min(MAX_X, baseX + jx));
                const cy = Math.max(22, Math.min(MAX_Y, baseY + jy));
                if (!collides(cx, cy)) {
                    if (canvas && cy + NOTE_H + 40 > canvas.offsetHeight) {
                        canvas.style.minHeight = `${cy + NOTE_H + 120}px`;
                    }
                    return { x: cx, y: cy };
                }
            }
        }

        // If viewport columns are full down to MAX_Y, expand rightward up to MAX_X
        for (let baseX = startX + cols * COL_STEP; baseX <= MAX_X; baseX += COL_STEP) {
            for (let baseY = 28; baseY <= MAX_Y; baseY += ROW_STEP) {
                const cx = Math.max(22, Math.min(MAX_X, baseX + jx));
                const cy = Math.max(22, Math.min(MAX_Y, baseY + jy));
                if (!collides(cx, cy)) {
                    return { x: cx, y: cy };
                }
            }
        }

        // Fallback if entire board is packed
        const idx = state.notes.length;
        return {
            x: Math.max(22, Math.min(MAX_X, startX + (idx % 4) * 56)),
            y: Math.max(22, Math.min(MAX_Y, startY + ((Math.floor(idx / 4)) % 6) * 44))
        };
    };

    const addNewNote = () => {
        state.topZIndex += 1;
        const id = `note-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        // Si un filtre de priorité est actif, le nouveau post-it reprend cette priorité pour rester visible
        const priority = activePriorityFilter === 'all' ? 2 : Number(activePriorityFilter);
        const now = Date.now();
        const mobile = isMobileLayout();
        const pos = mobile ? { x: 40, y: 40 } : findOpenNotePosition(id);
        const newNote = {
            id,
            text: '',
            done: false,
            color: defaultColor,
            priority,
            x: pos.x,
            y: pos.y,
            zIndex: state.topZIndex,
            tilt: store.computeStableTilt(id),
            createdAt: now,
            updatedAt: now
        };
        state.notes.push(newNote);
        store.saveNotes();
        syncBoard({ enteringId: id });

        if (!mobile && viewport) {
            const NOTE_W = 252;
            const NOTE_H = 152;
            const outRight = newNote.x + NOTE_W > viewport.scrollLeft + viewport.clientWidth;
            const outLeft = newNote.x < viewport.scrollLeft;
            const outBottom = newNote.y + NOTE_H > viewport.scrollTop + viewport.clientHeight;
            const outTop = newNote.y < viewport.scrollTop;
            if (outRight || outLeft || outBottom || outTop) {
                viewport.scrollTo({
                    left: outRight ? Math.max(0, newNote.x + NOTE_W - viewport.clientWidth + 28) : (outLeft ? Math.max(0, newNote.x - 28) : viewport.scrollLeft),
                    top: outBottom ? Math.max(0, newNote.y + NOTE_H - viewport.clientHeight + 28) : (outTop ? Math.max(0, newNote.y - 28) : viewport.scrollTop),
                    behavior: 'smooth'
                });
            }
        }

        const noteEl = noteElements.get(id);
        if (mobile && noteEl?.scrollIntoView) {
            noteEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
        const createdEl = noteEl?.querySelector('textarea');
        if (createdEl) createdEl.focus();
    };

    // Alignement automatique par priorité avec hauteurs réelles (sans chevauchement)
    const alignByPriority = () => {
        state.notes.sort((a, b) => {
            if (a.done !== b.done) return a.done ? 1 : -1;
            return (a.priority || 2) - (b.priority || 2);
        });

        if (isMobileLayout()) {
            store.saveNotes();
            syncBoard({ reorder: true });
            return;
        }

        const colWidth = 266;
        const gapY = 26;
        const startX = 32;
        const startY = 32;
        const cols = Math.max(1, Math.floor((viewport.clientWidth - 40) / colWidth));
        const colHeights = new Array(cols).fill(startY);

        clearTimeout(alignTimerId);
        canvas.classList.add('is-aligning');

        const alignTs = Date.now();
        state.notes.forEach((note) => {
            // Choisit la colonne la plus courte pour garder le tableau équilibré
            let targetCol = 0;
            for (let c = 1; c < cols; c++) {
                if (colHeights[c] < colHeights[targetCol]) targetCol = c;
            }
            const nextX = startX + targetCol * colWidth;
            const nextY = Math.round(colHeights[targetCol]);
            if (note.x !== nextX || note.y !== nextY) {
                note.updatedAt = alignTs;
            }
            note.x = nextX;
            note.y = nextY;
            const el = noteElements.get(note.id);
            const h = el ? el.offsetHeight : 140;
            colHeights[targetCol] += h + gapY;
        });

        store.saveNotes();
        syncBoard({ reorder: true });

        alignTimerId = setTimeout(() => {
            canvas.classList.remove('is-aligning');
        }, 420);
    };

    // Sélection couleur par défaut
    document.querySelectorAll('#new-note-colors .swatch').forEach((btn) => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('#new-note-colors .swatch').forEach((b) => {
                b.classList.remove('active');
                b.setAttribute('aria-pressed', 'false');
            });
            btn.classList.add('active');
            btn.setAttribute('aria-pressed', 'true');
            defaultColor = btn.dataset.color;
        });
    });

    // Filtres par priorité
    document.querySelectorAll('#priority-filters .filter-btn').forEach((btn) => {
        btn.addEventListener('click', () => setPriorityFilter(btn.dataset.prio));
    });

    const clearAllBoard = () => {
        if (state.notes.length === 0 && state.media.length === 0) return;
        const now = Date.now();
        const snapshotNotes = state.notes.map((n) => ({ ...n }));
        const snapshotMedia = state.media.map((m) => ({ ...m }));

        // Capture up to 10 visible items for staggered crumple-to-trash flight
        const flights = [];
        for (const n of snapshotNotes) {
            if (flights.length >= 10) break;
            const el = noteElements.get(n.id);
            if (el) flights.push({ rect: el.getBoundingClientRect(), color: n.color || 'yellow' });
        }
        for (const m of snapshotMedia) {
            if (flights.length >= 10) break;
            const el = mediaElements.get(m.id);
            if (el) flights.push({ rect: el.getBoundingClientRect(), color: m.kind === 'gif' ? 'gif' : 'photo' });
        }

        if (!Array.isArray(state.trash)) state.trash = [];
        const noteIdSet = new Set(snapshotNotes.map((n) => n.id));
        state.trash = state.trash.filter((n) => !noteIdSet.has(n.id));
        snapshotNotes.forEach((n) => {
            state.trash.push({ ...n, deletedAt: now });
            store.recordNoteDeletion?.(n.id, now, { sync: false });
        });

        if (!Array.isArray(state.mediaTrash)) state.mediaTrash = [];
        const mediaIdSet = new Set(snapshotMedia.map((m) => m.id));
        state.mediaTrash = state.mediaTrash.filter((m) => !mediaIdSet.has(m.id));
        snapshotMedia.forEach((m) => {
            state.mediaTrash.push({ ...m, deletedAt: now });
        });

        state.notes = [];
        state.media = [];
        store.saveTrash?.();
        store.saveMediaTrash?.();
        store.saveNotes();
        store.saveMedia();

        for (const el of noteElements.values()) el.remove();
        noteElements.clear();
        for (const [id, el] of mediaElements.entries()) {
            el.remove();
            revokeMediaUrl(id);
        }
        mediaElements.clear();

        updateEmptyState(0);
        updateMobileBoardBadge();
        renderTrashBin();
        showUndoToast({ notes: snapshotNotes, media: snapshotMedia }, 0, 'batch');

        if (flights.length === 0 || reducedMotionQuery?.matches) {
            playPaperCrinkle();
            pulseTrashClass('is-catching', 440);
        } else {
            flights.forEach((f, idx) => {
                setTimeout(() => {
                    animateCrumpleToTrash(f.rect, f.color, idx === flights.length - 1 ? () => renderTrashBin() : null);
                }, idx * 32);
            });
        }
    };

    btnAddNote.addEventListener('click', addNewNote);
    btnSortBoard.addEventListener('click', alignByPriority);
    btnClearBoard?.addEventListener('click', clearAllBoard);
    chkHideDone.addEventListener('change', () => syncBoard());

    // Trashbin modal interactions
    trashBinBtn?.addEventListener('click', (e) => {
        e.stopPropagation();
        playSoftClick();
        if (trashModalEl?.open) closeTrashModal();
        else openTrashModal();
    });

    btnCloseTrash?.addEventListener('click', closeTrashModal);
    trashModalEl?.addEventListener('close', () => {
        isTrashOpen = false;
        trashBinBtn?.setAttribute('aria-expanded', 'false');
        revokeTrashPreviewUrls();
    });

    // Safari fallback for closedby="any" on trashModalEl
    if (trashModalEl && !('closedBy' in HTMLDialogElement.prototype)) {
        const outside = (e) => {
            const r = trashModalEl.getBoundingClientRect();
            return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
        };
        let pressedOutside = false;
        trashModalEl.addEventListener('pointerdown', (e) => {
            pressedOutside = outside(e);
        });
        trashModalEl.addEventListener('pointerup', (e) => {
            if (pressedOutside && outside(e)) closeTrashModal();
        });
    }

    btnTrashEmpty?.addEventListener('click', () => {
        const hasNotes = Array.isArray(state.trash) && state.trash.length > 0;
        const hasMedia = Array.isArray(state.mediaTrash) && state.mediaTrash.length > 0;
        if (!hasNotes && !hasMedia) return;
        const mediaToDelete = [...(state.mediaTrash || [])];
        state.trash = [];
        state.mediaTrash = [];
        store.saveTrash?.();
        store.saveMediaTrash?.();
        mediaToDelete.forEach((m) => mediaStore?.deleteBlob(m.id));
        pulseTrashClass('is-emptying', 420);
        playPaperCrinkle();
        renderTrashBin();
    });

    btnTrashRestoreAll?.addEventListener('click', () => {
        const noteIds = (state.trash || []).map((n) => n.id);
        const mediaIds = (state.mediaTrash || []).map((m) => m.id);
        closeTrashModal();
        let delay = 0;
        noteIds.forEach((id) => {
            setTimeout(() => restoreTrashedNote(id), delay);
            delay += 90;
        });
        mediaIds.forEach((id) => {
            setTimeout(() => restoreTrashedMedia(id), delay);
            delay += 90;
        });
    });

    photoFileInput?.addEventListener('change', (e) => {
        const files = e.target.files;
        if (files?.length) addImageFiles(files);
        photoFileInput.value = '';
    });

    // Glisser-déposer d'images / GIFs directement sur le tableau (sans gêner le drop audio dans la sidebar)
    if (boardFrame) {
        const hasFiles = (e) => Array.from(e.dataTransfer?.types || []).includes('Files');
        boardFrame.addEventListener('dragover', (e) => {
            if (!hasFiles(e)) return;
            e.preventDefault();
            boardFrame.classList.add('is-drop-active');
        });
        boardFrame.addEventListener('dragleave', (e) => {
            if (!boardFrame.contains(e.relatedTarget)) {
                boardFrame.classList.remove('is-drop-active');
            }
        });
        boardFrame.addEventListener('drop', (e) => {
            if (!hasFiles(e)) return;
            e.preventDefault();
            boardFrame.classList.remove('is-drop-active');
            const rect = canvas.getBoundingClientRect();
            const coords = {
                x: e.clientX - rect.left,
                y: e.clientY - rect.top
            };
            addImageFiles(e.dataTransfer?.files, coords);
        });
    }

    // Coller une image / un GIF depuis le presse-papiers (Cmd/Ctrl+V) hors champ de saisie
    document.addEventListener('paste', (e) => {
        const target = e.target;
        if (target && target.closest('input, textarea, select, [contenteditable="true"], dialog[open]')) return;
        const items = Array.from(e.clipboardData?.items || []);
        const imageFiles = [];
        for (const item of items) {
            if (item.kind === 'file' && item.type.startsWith('image/')) {
                const file = item.getAsFile();
                if (file) imageFiles.push(file);
            }
        }
        if (imageFiles.length > 0) {
            e.preventDefault();
            addImageFiles(imageFiles);
        }
    });

    WorkApp.whiteboard = {
        showNotice,
        syncFromStore({ forceReloadMedia = false } = {}) {
            if (forceReloadMedia) {
                for (const [id, el] of mediaElements.entries()) {
                    el.remove();
                    revokeMediaUrl(id);
                }
                mediaElements.clear();
            }
            syncBoard();
        },
        refreshLanguage() {
            syncBoard();
            renderTrashBin();
            if (lastDeleted && undoToastEl && !undoToastEl.classList.contains('hidden')) {
                const msg = undoToastEl.querySelector('span');
                const btn = undoToastEl.querySelector('button');
                if (msg) {
                    if (lastDeleted.type === 'batch') {
                        const total = (lastDeleted.notes?.length || 0) + (lastDeleted.media?.length || 0);
                        msg.textContent = total === 1 ? t('boardClearedOne') : t('boardCleared', { count: total });
                    } else {
                        msg.textContent = lastDeleted.type === 'media'
                            ? t(lastDeleted.item.kind === 'gif' ? 'gifDeleted' : 'photoDeleted')
                            : t('noteDeleted');
                    }
                }
                if (btn) btn.textContent = t('undo');
            }
        }
    };

    syncBoard();
    renderTrashBin();

    // Nettoie les blobs orphelins éventuels au démarrage (préserve les médias dans la corbeille)
    if (mediaStore) {
        const activeIds = new Set([
            ...state.media.map(m => m.id),
            ...(state.mediaTrash || []).map(m => m.id)
        ]);
        mediaStore.pruneOrphans(activeIds);
    }

    // Recalcule la hauteur une fois la police manuscrite chargée
    document.fonts?.ready?.then(() => {
        for (const el of noteElements.values()) {
            resizeTextarea(el.querySelector('.post-it-body'));
        }
    });
})();
