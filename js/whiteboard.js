(() => {
    const { store, i18n, mediaStore } = WorkApp;
    const { state } = store;
    const t = (key, vars) => (i18n ? i18n.t(key, vars) : key);

    const boardFrame = document.querySelector('.board-frame');
    const viewport = document.getElementById('whiteboard-viewport');
    const canvas = document.getElementById('whiteboard-canvas');
    const emptyStateEl = document.getElementById('board-empty-state');
    const undoToastEl = document.getElementById('undo-toast');
    const btnAddNote = document.getElementById('btn-add-note');
    const photoFileInput = document.getElementById('photo-file-input');
    const btnSortBoard = document.getElementById('btn-sort-board');
    const chkHideDone = document.getElementById('chk-hide-done');
    const mobileLayoutQuery = window.matchMedia?.('(max-width: 820px)');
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
    let defaultColor = 'yellow';
    let activePriorityFilter = 'all';
    let lastDeleted = null; // { type: 'note' | 'media', item, index }
    let undoTimerId = null;
    let alignTimerId = null;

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

    const commitPendingBlobDeletion = () => {
        if (lastDeleted?.type === 'media' && lastDeleted.item?.id) {
            mediaStore?.deleteBlob(lastDeleted.item.id);
        }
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

        if (payload.type === 'media') {
            const insertAt = Math.max(0, Math.min(state.media.length, payload.index));
            state.media.splice(insertAt, 0, payload.item);
            store.saveMedia();
            syncMediaBoard({ enteringId: payload.item.id });
        } else {
            const insertAt = Math.max(0, Math.min(state.notes.length, payload.index));
            payload.item.updatedAt = Date.now();
            store.clearNoteDeletion?.(payload.item.id);
            state.notes.splice(insertAt, 0, payload.item);
            store.saveNotes();
            syncBoard({ enteringId: payload.item.id });
        }
    };

    const showUndoToast = (item, index, type = 'note') => {
        if (!undoToastEl) return;
        if (lastDeleted) commitPendingBlobDeletion();
        clearTimeout(undoTimerId);
        lastDeleted = { type, item, index };

        undoToastEl.textContent = '';
        const msg = document.createElement('span');
        msg.textContent = type === 'media'
            ? t(item.kind === 'gif' ? 'gifDeleted' : 'photoDeleted')
            : t('noteDeleted');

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

    const deleteNote = (note, el) => {
        const idx = state.notes.findIndex(n => n.id === note.id);
        if (idx === -1) return;
        const removed = { ...state.notes[idx] };
        state.notes.splice(idx, 1);
        store.recordNoteDeletion?.(note.id, Date.now(), { sync: false });
        store.saveNotes();
        showUndoToast(removed, idx);

        noteElements.delete(note.id);
        el.classList.add('is-leaving');

        const finalize = () => {
            el.remove();
            updateEmptyState(noteElements.size);
        };

        const anims = typeof el.getAnimations === 'function' ? el.getAnimations() : [];
        if (anims.length === 0) {
            finalize();
        } else {
            let done = false;
            const cleanup = () => {
                if (done) return;
                done = true;
                finalize();
            };
            el.addEventListener('transitionend', cleanup, { once: true });
            setTimeout(cleanup, 320);
        }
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
            if (chkHideDone.checked && note.done) {
                setTimeout(() => syncBoard(), 260);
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

        footer.appendChild(colorsGroup);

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

        el.addEventListener('pointerdown', (e) => {
            if (isMobileLayout()) return;
            if (e.button !== 0 && e.pointerType === 'mouse') return;
            if (e.target.closest('textarea, button, input, label')) return;
            const note = getNote();
            if (!note) return;
            e.preventDefault();
            bringToFront(note, el);
            el.classList.add('dragging');
            document.body.classList.add('is-dragging-note');
            el.setPointerCapture?.(e.pointerId);

            dragState = {
                pointerId: e.pointerId,
                startX: e.clientX,
                startY: e.clientY,
                origX: note.x,
                origY: note.y
            };
        });

        el.addEventListener('pointermove', (e) => {
            if (!dragState || e.pointerId !== dragState.pointerId) return;
            const note = getNote();
            if (!note) return;
            const maxX = canvas.offsetWidth - el.offsetWidth - 14;
            const maxY = canvas.offsetHeight - el.offsetHeight - 14;
            note.x = Math.max(22, Math.min(maxX, Math.round(dragState.origX + (e.clientX - dragState.startX))));
            note.y = Math.max(22, Math.min(maxY, Math.round(dragState.origY + (e.clientY - dragState.startY))));
            el.style.left = `${note.x}px`;
            el.style.top = `${note.y}px`;
        });

        const endDrag = (e) => {
            if (!dragState || e.pointerId !== dragState.pointerId) return;
            const note = getNote();
            const moved = note ? (note.x !== dragState.origX || note.y !== dragState.origY) : false;
            el.releasePointerCapture?.(e.pointerId);
            dragState = null;
            el.classList.remove('dragging');
            document.body.classList.remove('is-dragging-note');
            if (note) {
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

    const deleteMediaItem = (item, el) => {
        const idx = state.media.findIndex(m => m.id === item.id);
        if (idx === -1) return;
        const removed = { ...state.media[idx] };
        state.media.splice(idx, 1);
        store.saveMedia();
        showUndoToast(removed, idx, 'media');

        mediaElements.delete(item.id);
        el.classList.add('is-leaving');

        const finalize = () => {
            el.remove();
            revokeMediaUrl(item.id);
            updateEmptyState(noteElements.size);
        };

        const anims = typeof el.getAnimations === 'function' ? el.getAnimations() : [];
        if (anims.length === 0) {
            finalize();
        } else {
            let done = false;
            const cleanup = () => {
                if (done) return;
                done = true;
                finalize();
            };
            el.addEventListener('transitionend', cleanup, { once: true });
            setTimeout(cleanup, 320);
        }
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

        el.addEventListener('pointerdown', (e) => {
            if (isMobileLayout()) return;
            if (e.button !== 0 && e.pointerType === 'mouse') return;
            if (e.target.closest('button, input, .media-resize-handle')) return;
            const item = getItem();
            if (!item) return;
            e.preventDefault();
            bringToFront(item, el);
            el.classList.add('dragging');
            document.body.classList.add('is-dragging-note');
            el.setPointerCapture?.(e.pointerId);

            dragState = {
                pointerId: e.pointerId,
                startX: e.clientX,
                startY: e.clientY,
                origX: item.x,
                origY: item.y
            };
        });

        el.addEventListener('pointermove', (e) => {
            if (!dragState || e.pointerId !== dragState.pointerId) return;
            const item = getItem();
            if (!item) return;
            const maxX = canvas.offsetWidth - el.offsetWidth - 14;
            const maxY = canvas.offsetHeight - el.offsetHeight - 14;
            item.x = Math.max(22, Math.min(maxX, Math.round(dragState.origX + (e.clientX - dragState.startX))));
            item.y = Math.max(22, Math.min(maxY, Math.round(dragState.origY + (e.clientY - dragState.startY))));
            el.style.left = `${item.x}px`;
            el.style.top = `${item.y}px`;
        });

        const endDrag = (e) => {
            if (!dragState || e.pointerId !== dragState.pointerId) return;
            el.releasePointerCapture?.(e.pointerId);
            dragState = null;
            el.classList.remove('dragging');
            document.body.classList.remove('is-dragging-note');
            if (getItem()) store.saveMedia();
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
    };

    const addNewNote = () => {
        state.topZIndex += 1;
        const offset = (state.notes.length % 6) * 24;
        const id = `note-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        // Si un filtre de priorité est actif, le nouveau post-it reprend cette priorité pour rester visible
        const priority = activePriorityFilter === 'all' ? 2 : Number(activePriorityFilter);
        const now = Date.now();
        const mobile = isMobileLayout();
        const newNote = {
            id,
            text: '',
            done: false,
            color: defaultColor,
            priority,
            x: Math.round((mobile ? 0 : viewport.scrollLeft) + 40 + offset),
            y: Math.round((mobile ? 0 : viewport.scrollTop) + 40 + offset),
            zIndex: state.topZIndex,
            tilt: store.computeStableTilt(id),
            createdAt: now,
            updatedAt: now
        };
        state.notes.push(newNote);
        store.saveNotes();
        syncBoard({ enteringId: id });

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

    btnAddNote.addEventListener('click', addNewNote);
    btnSortBoard.addEventListener('click', alignByPriority);
    chkHideDone.addEventListener('change', () => syncBoard());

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
            if (lastDeleted && undoToastEl && !undoToastEl.classList.contains('hidden')) {
                const msg = undoToastEl.querySelector('span');
                const btn = undoToastEl.querySelector('button');
                if (msg) {
                    msg.textContent = lastDeleted.type === 'media'
                        ? t(lastDeleted.item.kind === 'gif' ? 'gifDeleted' : 'photoDeleted')
                        : t('noteDeleted');
                }
                if (btn) btn.textContent = t('undo');
            }
        }
    };

    syncBoard();

    // Nettoie les blobs orphelins éventuels au démarrage
    if (mediaStore) {
        const activeIds = new Set(state.media.map(m => m.id));
        mediaStore.pruneOrphans(activeIds);
    }

    // Recalcule la hauteur une fois la police manuscrite chargée
    document.fonts?.ready?.then(() => {
        for (const el of noteElements.values()) {
            resizeTextarea(el.querySelector('.post-it-body'));
        }
    });
})();
