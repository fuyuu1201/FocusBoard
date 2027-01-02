(() => {
    const t = (key, vars) => (WorkApp.i18n ? WorkApp.i18n.t(key, vars) : key);
    const playerCard = document.getElementById('player-card');
    const audio = document.getElementById('audio-element');
    const trackTitleEl = document.getElementById('track-title');
    const currentEl = document.getElementById('audio-current');
    const durationEl = document.getElementById('audio-duration');
    const seekSlider = document.getElementById('audio-seek');
    const volumeSlider = document.getElementById('audio-volume');
    const btnPlay = document.getElementById('btn-play');
    const iconPlay = document.getElementById('icon-play');
    const iconPause = document.getElementById('icon-pause');
    const btnPrev = document.getElementById('btn-prev');
    const btnNext = document.getElementById('btn-next');
    const btnLoop = document.getElementById('btn-loop');
    const fileInput = document.getElementById('audio-file-input');
    const playlistEl = document.getElementById('playlist-container');
    const liveRegionEl = document.getElementById('playlist-live-region');

    const PLAYLIST_STORAGE_KEY = 'focusboard_playlist_v1';
    const AUDIO_DB_NAME = 'focusboard_audio_v1';
    const AUDIO_STORE_NAME = 'tracks';
    const AUDIO_DB_VERSION = 1;
    const MAX_AUDIO_TRACKS = 100;
    const MAX_AUDIO_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB (streamed locally via Object URL)
    const ALLOWED_AUDIO_EXT_RE = /\.(mp3|m4a|ogg|oga|opus|wav|flac|webm|aac)$/i;
    const BLOCKED_AUDIO_EXT_RE = /\.(svg|svgz|html?|xhtml|xml|js|mjs|cjs|css|exe|sh|pdf)$/i;
    const ALLOWED_AUDIO_MIME = new Set([
        'audio/mpeg', 'audio/mp3', 'audio/mp4', 'audio/x-m4a', 'audio/m4a',
        'audio/ogg', 'audio/opus', 'audio/wav', 'audio/x-wav', 'audio/wave',
        'audio/flac', 'audio/x-flac', 'audio/webm', 'video/webm', 'audio/aac', 'audio/x-aac'
    ]);
    const EXT_TO_AUDIO_MIME = {
        mp3: 'audio/mpeg',
        m4a: 'audio/mp4',
        ogg: 'audio/ogg',
        oga: 'audio/ogg',
        opus: 'audio/opus',
        wav: 'audio/wav',
        flac: 'audio/flac',
        webm: 'audio/webm',
        aac: 'audio/aac'
    };

    const sniffAudioMagic = async (file) => {
        try {
            const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
            if (head.length < 4) return null;
            // WAV: RIFF....WAVE
            if (head.length >= 12 && head[0] === 0x52 && head[1] === 0x49 && head[2] === 0x46 && head[3] === 0x46 &&
                head[8] === 0x57 && head[9] === 0x41 && head[10] === 0x56 && head[11] === 0x45) return 'audio/wav';
            // Ogg / Opus: OggS
            if (head[0] === 0x4F && head[1] === 0x67 && head[2] === 0x67 && head[3] === 0x53) return 'audio/ogg';
            // FLAC: fLaC
            if (head[0] === 0x66 && head[1] === 0x4C && head[2] === 0x61 && head[3] === 0x43) return 'audio/flac';
            // MP3 ID3 tag
            if (head[0] === 0x49 && head[1] === 0x44 && head[2] === 0x33) return 'audio/mpeg';
            // MP4 / M4A: ....ftyp
            if (head.length >= 8 && head[4] === 0x66 && head[5] === 0x74 && head[6] === 0x79 && head[7] === 0x70) return 'audio/mp4';
            // WebM / Matroska: 1A 45 DF A3
            if (head[0] === 0x1A && head[1] === 0x45 && head[2] === 0xDF && head[3] === 0xA3) return 'audio/webm';
            // AAC ADIF
            if (head[0] === 0x41 && head[1] === 0x44 && head[2] === 0x49 && head[3] === 0x46) return 'audio/aac';
            // Raw MPEG Audio / ADTS frame sync (0xFF 0xE0..0xFF)
            if (head[0] === 0xFF && (head[1] & 0xE0) === 0xE0) {
                return (head[1] & 0xF6) === 0xF0 ? 'audio/aac' : 'audio/mpeg';
            }
            return null;
        } catch {
            return null;
        }
    };
    const SUPPORTS_MOVE_BEFORE = typeof Element !== 'undefined' && 'moveBefore' in Element.prototype;
    const SVG_NS = 'http://www.w3.org/2000/svg';

    const createdBlobUrls = new Set();
    let tracks = [];
    let removedStaticSrcs = new Set();
    let currentIndex = -1;
    let isSeeking = false;
    let hasTrackError = false;
    let announceTimerId = null;

    // ---- IndexedDB persistence for local audio blobs ----
    const audioDB = (() => {
        let dbPromise = null;

        const open = () => {
            if (dbPromise) return dbPromise;
            dbPromise = new Promise((resolve, reject) => {
                if (!window.indexedDB) {
                    reject(new Error('IndexedDB unavailable'));
                    return;
                }
                const req = indexedDB.open(AUDIO_DB_NAME, AUDIO_DB_VERSION);
                req.onupgradeneeded = () => {
                    const db = req.result;
                    if (!db.objectStoreNames.contains(AUDIO_STORE_NAME)) {
                        db.createObjectStore(AUDIO_STORE_NAME, { keyPath: 'id' });
                    }
                };
                req.onsuccess = () => resolve(req.result);
                req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
            });
            return dbPromise;
        };

        const runTx = async (mode, fn) => {
            const db = await open();
            return new Promise((resolve, reject) => {
                const tx = db.transaction(AUDIO_STORE_NAME, mode);
                const store = tx.objectStore(AUDIO_STORE_NAME);
                const req = fn(store);
                tx.oncomplete = () => resolve(req?.result);
                tx.onerror = () => reject(tx.error || new Error('IndexedDB tx failed'));
                tx.onabort = () => reject(tx.error || new Error('IndexedDB tx aborted'));
            });
        };

        const putTrack = async (id, blob) => {
            if (!id || !(blob instanceof Blob)) return;
            await runTx('readwrite', (store) =>
                store.put({
                    id,
                    blob,
                    mime: blob.type || '',
                    updatedAt: Date.now()
                })
            );
        };

        const getTrack = async (id) => {
            if (!id) return null;
            try {
                const record = await runTx('readonly', (store) => store.get(id));
                if (!record) return null;
                if (record.blob instanceof Blob) return record.blob;
                if (record.data instanceof Uint8Array || record.data instanceof ArrayBuffer) {
                    return new Blob([record.data], { type: record.mime || 'audio/mpeg' });
                }
                return null;
            } catch {
                return null;
            }
        };

        const deleteTrack = async (id) => {
            if (!id) return;
            try {
                await runTx('readwrite', (store) => store.delete(id));
            } catch {
                // ignore cleanup errors
            }
        };

        const getAllKeys = async () => {
            try {
                const db = await open();
                return new Promise((resolve) => {
                    const tx = db.transaction(AUDIO_STORE_NAME, 'readonly');
                    const req = tx.objectStore(AUDIO_STORE_NAME).getAllKeys();
                    req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
                    req.onerror = () => resolve([]);
                });
            } catch {
                return [];
            }
        };

        const pruneOrphans = async (validIdsSet) => {
            try {
                const keys = await getAllKeys();
                await Promise.all(
                    keys.filter((k) => !validIdsSet.has(k)).map((k) => deleteTrack(k))
                );
            } catch {
                // ignore cleanup errors
            }
        };

        return { putTrack, getTrack, deleteTrack, getAllKeys, pruneOrphans };
    })();

    const isSafeAudioSrc = (src) => {
        if (typeof src !== 'string' || !src.trim()) return false;
        const trimmed = src.trim();
        if (/^(?:blob|data|javascript|vbscript):/i.test(trimmed)) return false;
        try {
            const parsed = new URL(trimmed, window.location.href);
            if (window.location.protocol === 'file:') {
                return parsed.protocol === 'file:';
            }
            return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && parsed.origin === window.location.origin;
        } catch {
            return false;
        }
    };

    const generateTrackId = () =>
        `aud_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

    const makeStaticId = (src) => `static:${src}`;

    const prefersReducedMotion = () =>
        window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const announce = (message, delayMs = 0) => {
        if (!liveRegionEl || !message) return;
        clearTimeout(announceTimerId);
        liveRegionEl.textContent = '';
        announceTimerId = setTimeout(() => {
            liveRegionEl.textContent = message;
        }, Math.max(20, delayMs));
    };

    const savePlaylist = () => {
        try {
            const payload = {
                tracks: tracks.map((tr) => ({
                    id: tr.id,
                    title: tr.title,
                    source: tr.source,
                    ...(tr.source === 'static' ? { src: tr.src } : { mime: tr.mime || '' })
                })),
                removedStaticSrcs: Array.from(removedStaticSrcs),
                currentId: currentIndex >= 0 && tracks[currentIndex] ? tracks[currentIndex].id : null
            };
            localStorage.setItem(PLAYLIST_STORAGE_KEY, JSON.stringify(payload));
        } catch {
            // Storage unavailable or quota exceeded
        }
    };

    const readSavedPlaylist = () => {
        try {
            const raw = localStorage.getItem(PLAYLIST_STORAGE_KEY);
            if (!raw) return null;
            const parsed = JSON.parse(raw);
            if (!parsed || typeof parsed !== 'object') return null;
            return parsed;
        } catch {
            return null;
        }
    };

    const formatTime = (sec) => {
        if (!Number.isFinite(sec) || sec < 0) return '0:00';
        const total = Math.floor(sec);
        const h = Math.floor(total / 3600);
        const m = Math.floor((total % 3600) / 60);
        const s = total % 60;
        if (h > 0) {
            return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
        }
        return `${m}:${String(s).padStart(2, '0')}`;
    };

    const syncPlayIcon = (playing) => {
        document.getElementById('player-card')?.classList.toggle('is-playing', playing);
        iconPlay.classList.toggle('hidden', playing);
        iconPause.classList.toggle('hidden', !playing);
    };

    const createGripIcon = () => {
        const svg = document.createElementNS(SVG_NS, 'svg');
        svg.setAttribute('width', '12');
        svg.setAttribute('height', '12');
        svg.setAttribute('viewBox', '0 0 12 12');
        svg.setAttribute('fill', 'currentColor');
        svg.setAttribute('aria-hidden', 'true');
        const coords = [
            [4, 2.5], [8, 2.5],
            [4, 6], [8, 6],
            [4, 9.5], [8, 9.5]
        ];
        for (const [cx, cy] of coords) {
            const c = document.createElementNS(SVG_NS, 'circle');
            c.setAttribute('cx', String(cx));
            c.setAttribute('cy', String(cy));
            c.setAttribute('r', '1.05');
            svg.appendChild(c);
        }
        return svg;
    };

    const createDeleteIcon = () => {
        const svg = document.createElementNS(SVG_NS, 'svg');
        svg.setAttribute('width', '12');
        svg.setAttribute('height', '12');
        svg.setAttribute('viewBox', '0 0 24 24');
        svg.setAttribute('fill', 'none');
        svg.setAttribute('stroke', 'currentColor');
        svg.setAttribute('stroke-width', '2.2');
        svg.setAttribute('stroke-linecap', 'round');
        svg.setAttribute('aria-hidden', 'true');
        const l1 = document.createElementNS(SVG_NS, 'line');
        l1.setAttribute('x1', '18');
        l1.setAttribute('y1', '6');
        l1.setAttribute('x2', '6');
        l1.setAttribute('y2', '18');
        const l2 = document.createElementNS(SVG_NS, 'line');
        l2.setAttribute('x1', '6');
        l2.setAttribute('y1', '6');
        l2.setAttribute('x2', '18');
        l2.setAttribute('y2', '18');
        svg.append(l1, l2);
        return svg;
    };

    const moveNodeBefore = (container, item, referenceNode) => {
        if (SUPPORTS_MOVE_BEFORE) {
            container.moveBefore(item, referenceNode || null);
        } else if (referenceNode) {
            referenceNode.before(item);
        } else {
            container.append(item);
        }
    };

    const getPlaylistItems = () => Array.from(playlistEl.querySelectorAll('.playlist-item'));

    const syncDomIndicesAndActive = () => {
        const items = getPlaylistItems();
        items.forEach((item, idx) => {
            const tr = tracks[idx];
            if (!tr) return;
            item.classList.toggle('active', idx === currentIndex);
            const label = item.querySelector('.playlist-track-label');
            if (label) label.textContent = `${idx + 1}. ${tr.title}`;
        });
    };

    const animateFlip = (items, prevRects, opts = {}) => {
        if (prefersReducedMotion()) {
            opts.onSettled?.();
            return;
        }
        let settled = false;
        const finishAll = () => {
            if (settled) return;
            settled = true;
            opts.onSettled?.();
        };

        const animations = [];
        items.forEach((el) => {
            const prev = el === opts.releasedItem && opts.releasedRect ? opts.releasedRect : prevRects.get(el);
            if (!prev) return;
            if (el === opts.releasedItem) {
                el.getAnimations().forEach((anim) => anim.finish());
            }
            const next = el.getBoundingClientRect();
            const dx = prev.left - next.left;
            const dy = prev.top - next.top;
            if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return;
            const anim = el.animate(
                [{ translate: `${dx}px ${dy}px` }, { translate: '0px 0px' }],
                { duration: 180, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' }
            );
            animations.push(anim.finished.catch(() => {}));
        });

        if (animations.length === 0) {
            finishAll();
        } else {
            Promise.all(animations).then(finishAll);
        }
    };

    // ---- Drag-and-drop & keyboard reorder state ----
    let pointerDrag = null;
    let kbGrab = null;
    let isInternalMove = false;
    let dragGeneration = 0;

    const clearDropMarker = () => {
        delete playlistEl.dataset.drop;
        playlistEl.style.removeProperty('--drop-x');
        playlistEl.style.removeProperty('--drop-y');
        playlistEl.style.removeProperty('--drop-w');
        playlistEl.style.removeProperty('--drop-h');
    };

    const updateDropMarker = (dropIndex, draggedIndex, items) => {
        if (dropIndex === draggedIndex || dropIndex === draggedIndex + 1 || items.length === 0) {
            clearDropMarker();
            return;
        }
        const listRect = playlistEl.getBoundingClientRect();
        let y;
        if (dropIndex <= 0) {
            y = items[0].getBoundingClientRect().top;
        } else if (dropIndex >= items.length) {
            y = items[items.length - 1].getBoundingClientRect().bottom;
        } else {
            const prevRect = items[dropIndex - 1].getBoundingClientRect();
            const nextRect = items[dropIndex].getBoundingClientRect();
            y = (prevRect.bottom + nextRect.top) / 2;
        }
        y = Math.max(listRect.top, Math.min(listRect.bottom, y));
        playlistEl.dataset.drop = 'true';
        playlistEl.style.setProperty('--drop-x', `${listRect.left + 8}px`);
        playlistEl.style.setProperty('--drop-y', `${y}px`);
        playlistEl.style.setProperty('--drop-w', `${Math.max(0, listRect.width - 16)}px`);
        playlistEl.style.setProperty('--drop-h', '2px');
    };

    const computeDropIndex = (clientY, items) => {
        const listRect = playlistEl.getBoundingClientRect();
        const clampedClientY = Math.max(listRect.top, Math.min(listRect.bottom, clientY));
        const pointerContentY =
            clampedClientY - listRect.top - playlistEl.clientTop + playlistEl.scrollTop;
        for (let i = 0; i < items.length; i++) {
            const mid = items[i].offsetTop + items[i].offsetHeight / 2;
            if (pointerContentY < mid) return i;
        }
        return items.length;
    };

    const commitReorder = (fromIndex, targetIndex, itemEl, opts = {}) => {
        if (fromIndex === targetIndex || fromIndex < 0 || targetIndex < 0) return false;
        const itemsBefore = getPlaylistItems();
        const prevRects = new Map(itemsBefore.map((el) => [el, el.getBoundingClientRect()]));
        const activeId = currentIndex >= 0 && tracks[currentIndex] ? tracks[currentIndex].id : null;

        // Reorder data array
        const [movedTrack] = tracks.splice(fromIndex, 1);
        tracks.splice(targetIndex, 0, movedTrack);
        if (activeId) {
            currentIndex = tracks.findIndex((tr) => tr.id === activeId);
        }

        // Move real DOM node atomically
        const refNode = targetIndex >= itemsBefore.length - 1
            ? null
            : itemsBefore[targetIndex > fromIndex ? targetIndex + 1 : targetIndex];

        isInternalMove = true;
        moveNodeBefore(playlistEl, itemEl, refNode);
        isInternalMove = false;

        syncDomIndicesAndActive();
        savePlaylist();

        itemEl.scrollIntoView({ block: 'nearest', inline: 'nearest' });

        if (opts.restoreFocusEl) {
            opts.restoreFocusEl.focus({ preventScroll: true });
        }

        animateFlip(getPlaylistItems(), prevRects, {
            releasedItem: opts.releasedItem || null,
            releasedRect: opts.releasedRect || null,
            onSettled: opts.onSettled
        });

        return true;
    };

    const stopAutoScroll = () => {
        if (pointerDrag && pointerDrag.rafId) {
            cancelAnimationFrame(pointerDrag.rafId);
            pointerDrag.rafId = 0;
        }
    };

    const endPointerDrag = (commit) => {
        if (!pointerDrag) return;
        const drag = pointerDrag;
        pointerDrag = null;
        stopAutoScroll();
        clearDropMarker();
        document.documentElement.classList.remove('is-playlist-dragging');

        const { item, handle, pointerId, fromIndex, dropIndex, gen } = drag;
        if (handle.hasPointerCapture && handle.hasPointerCapture(pointerId)) {
            try {
                handle.releasePointerCapture(pointerId);
            } catch {
                // ignore
            }
        }

        const releasedRect = item.getBoundingClientRect();
        item.style.translate = '';

        const finalIndex = dropIndex > fromIndex ? dropIndex - 1 : dropIndex;
        if (commit && finalIndex !== fromIndex) {
            const movedTrack = tracks[fromIndex];
            commitReorder(fromIndex, finalIndex, item, {
                releasedItem: item,
                releasedRect,
                onSettled: () => {
                    if (dragGeneration === gen) {
                        item.classList.remove('is-dragging');
                    }
                }
            });
            if (movedTrack) {
                announce(
                    t('trackDroppedAnnouncement', {
                        title: movedTrack.title,
                        pos: finalIndex + 1,
                        total: tracks.length
                    })
                );
            }
        } else {
            item.scrollIntoView({ block: 'nearest', inline: 'nearest' });
            const items = getPlaylistItems();
            const prevRects = new Map();
            animateFlip(items, prevRects, {
                releasedItem: item,
                releasedRect,
                onSettled: () => {
                    if (dragGeneration === gen) {
                        item.classList.remove('is-dragging');
                    }
                }
            });
            if (!commit && tracks[fromIndex]) {
                announce(t('trackReorderCancelled', { title: tracks[fromIndex].title }));
            }
        }
    };

    const startAutoScrollLoop = () => {
        if (!pointerDrag) return;
        let lastTs = performance.now();
        const step = (now) => {
            if (!pointerDrag) return;
            const dt = Math.min(64, now - lastTs) / 1000;
            lastTs = now;

            const listRect = playlistEl.getBoundingClientRect();
            const edgeZone = Math.min(pointerDrag.itemHeight, listRect.height / 3);
            let velocity = 0;
            const topDist = pointerDrag.lastClientY - listRect.top;
            const bottomDist = listRect.bottom - pointerDrag.lastClientY;

            if (topDist < edgeZone) {
                const factor = Math.min(2.5, (edgeZone - topDist) / Math.max(1, edgeZone));
                velocity = -260 * factor;
            } else if (bottomDist < edgeZone) {
                const factor = Math.min(2.5, (edgeZone - bottomDist) / Math.max(1, edgeZone));
                velocity = 260 * factor;
            }

            if (velocity !== 0) {
                const prevScroll = playlistEl.scrollTop;
                playlistEl.scrollTop = prevScroll + velocity * dt;
                if (playlistEl.scrollTop !== prevScroll) {
                    const dy =
                        (pointerDrag.lastClientY - pointerDrag.startY) +
                        (playlistEl.scrollTop - pointerDrag.startScrollTop);
                    pointerDrag.item.style.translate = `0px ${dy}px`;
                    const items = getPlaylistItems();
                    pointerDrag.dropIndex = computeDropIndex(pointerDrag.lastClientY, items);
                    updateDropMarker(pointerDrag.dropIndex, pointerDrag.fromIndex, items);
                }
            }

            pointerDrag.rafId = requestAnimationFrame(step);
        };
        pointerDrag.rafId = requestAnimationFrame(step);
    };

    const exitKeyboardGrab = (opts = {}) => {
        if (!kbGrab) return;
        const { item, handle, startIndex } = kbGrab;
        kbGrab = null;

        const currentIdx = getPlaylistItems().indexOf(item);
        if (opts.cancel && currentIdx !== -1 && currentIdx !== startIndex) {
            commitReorder(currentIdx, startIndex, item, { restoreFocusEl: handle });
        }

        item.classList.remove('is-grabbed');
        handle.setAttribute('aria-pressed', 'false');

        const finalIdx = getPlaylistItems().indexOf(item);
        const tr = tracks[finalIdx];
        if (opts.cancel && tr) {
            announce(t('trackReorderCancelled', { title: tr.title }), SUPPORTS_MOVE_BEFORE ? 20 : 500);
        } else if (!opts.silent && tr && finalIdx !== startIndex) {
            announce(
                t('trackDroppedAnnouncement', {
                    title: tr.title,
                    pos: finalIdx + 1,
                    total: tracks.length
                }),
                SUPPORTS_MOVE_BEFORE ? 20 : 500
            );
        }
    };

    // Document-level pointer listeners for captured drags (works with moveBefore & before() fallback)
    document.addEventListener('pointermove', (e) => {
        if (!pointerDrag || e.pointerId !== pointerDrag.pointerId) return;
        pointerDrag.lastClientY = e.clientY;
        const dy =
            (e.clientY - pointerDrag.startY) +
            (playlistEl.scrollTop - pointerDrag.startScrollTop);
        pointerDrag.item.style.translate = `0px ${dy}px`;
        const items = getPlaylistItems();
        pointerDrag.dropIndex = computeDropIndex(e.clientY, items);
        updateDropMarker(pointerDrag.dropIndex, pointerDrag.fromIndex, items);
    });

    document.addEventListener('pointerup', (e) => {
        if (!pointerDrag || e.pointerId !== pointerDrag.pointerId) return;
        endPointerDrag(true);
    });

    document.addEventListener('pointercancel', (e) => {
        if (!pointerDrag || e.pointerId !== pointerDrag.pointerId) return;
        endPointerDrag(false);
    });

    document.addEventListener('keydown', (e) => {
        if (pointerDrag && e.key === 'Escape') {
            e.preventDefault();
            endPointerDrag(false);
        }
    });

    // Reveal full item when keyboard focus enters it
    playlistEl.addEventListener('focusin', (e) => {
        const target = e.target;
        if (!(target instanceof Element)) return;
        if (!target.matches(':focus-visible')) return;
        const item = target.closest('.playlist-item');
        if (!item || item.getAnimations().length > 0) return;
        item.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });

    const removeTrack = (trackId) => {
        const idx = tracks.findIndex((tr) => tr.id === trackId);
        if (idx === -1) return;

        if (pointerDrag) endPointerDrag(false);
        if (kbGrab) exitKeyboardGrab({ silent: true });

        const activeEl = document.activeElement;
        const wasFocusInsideItem =
            activeEl instanceof Element &&
            activeEl.closest('.playlist-item')?.dataset.trackId === trackId;

        const [removed] = tracks.splice(idx, 1);

        if (removed.source === 'local') {
            if (createdBlobUrls.has(removed.src)) {
                URL.revokeObjectURL(removed.src);
                createdBlobUrls.delete(removed.src);
            }
            audioDB.deleteTrack(removed.id);
        } else if (removed.source === 'static') {
            removedStaticSrcs.add(removed.src);
        }

        if (idx < currentIndex) {
            currentIndex -= 1;
            savePlaylist();
            renderPlaylist();
        } else if (idx === currentIndex) {
            const wasPlaying = !audio.paused;
            if (tracks.length === 0) {
                audio.pause();
                audio.removeAttribute('src');
                audio.load();
                currentIndex = -1;
                hasTrackError = false;
                trackTitleEl.textContent = t('noTrack');
                seekSlider.value = '0';
                syncSliderVars(seekSlider);
                currentEl.textContent = '0:00';
                durationEl.textContent = '0:00';
                syncPlayIcon(false);
                savePlaylist();
                renderPlaylist();
            } else {
                const nextIdx = Math.min(idx, tracks.length - 1);
                loadTrack(nextIdx, wasPlaying);
            }
        } else {
            savePlaylist();
            renderPlaylist();
        }

        if (wasFocusInsideItem) {
            const remaining = getPlaylistItems();
            if (remaining.length > 0) {
                const focusIdx = Math.min(idx, remaining.length - 1);
                remaining[focusIdx].querySelector('.playlist-delete-btn')?.focus();
            } else {
                btnPlay.focus();
            }
        }

        announce(t('trackDeletedAnnouncement', { title: removed.title }));
    };

    const syncSliderVars = (slider) => {
        if (!slider) return;
        const min = Number(slider.min || 0);
        const max = Number(slider.max || 100);
        const val = Number(slider.value || 0);
        const pct = max > min ? Math.max(0, Math.min(100, ((val - min) / (max - min)) * 100)) : 0;
        slider.style.setProperty('--attr-min', String(min));
        slider.style.setProperty('--attr-max', String(max));
        slider.style.setProperty('--control-value', String(val));
        slider.style.setProperty('--slider-progress', `${pct.toFixed(2)}%`);
    };

    const syncDeckEmptyState = () => {
        const isEmpty = tracks.length === 0;
        playerCard?.classList.toggle('is-playlist-empty', isEmpty);
        playerCard?.classList.toggle('has-tracks', !isEmpty);
        playerCard?.classList.toggle('is-empty-deck', isEmpty);
    };

    const renderPlaylist = () => {
        if (pointerDrag) endPointerDrag(false);
        if (kbGrab) exitKeyboardGrab({ silent: true });

        syncDeckEmptyState();
        playlistEl.textContent = '';
        if (tracks.length === 0) {
            const empty = document.createElement('div');
            empty.className = 'playlist-empty';
            empty.textContent = t('playlistEmpty');
            playlistEl.appendChild(empty);
            return;
        }

        tracks.forEach((track, idx) => {
            const item = document.createElement('div');
            item.className = `playlist-item${idx === currentIndex ? ' active' : ''}`;
            item.setAttribute('role', 'listitem');
            item.dataset.trackId = track.id;

            // Drag handle (pointer + keyboard grab-move-drop)
            const handle = document.createElement('button');
            handle.type = 'button';
            handle.className = 'playlist-drag-handle';
            handle.setAttribute('aria-label', t('trackReorderAria', { title: track.title }));
            handle.setAttribute('title', t('trackReorderTitle'));
            handle.setAttribute('aria-pressed', 'false');
            handle.appendChild(createGripIcon());

            handle.addEventListener('pointerdown', (e) => {
                if (e.button !== 0 || pointerDrag || tracks.length < 2) return;
                if (kbGrab) exitKeyboardGrab({ silent: true });
                e.preventDefault();
                const items = getPlaylistItems();
                const fromIndex = items.indexOf(item);
                if (fromIndex === -1) return;

                dragGeneration += 1;
                const gen = dragGeneration;
                item.getAnimations().forEach((anim) => anim.finish());
                item.classList.add('is-dragging');
                document.documentElement.classList.add('is-playlist-dragging');

                try {
                    handle.setPointerCapture(e.pointerId);
                } catch {
                    // ignore synthetic events without active pointer
                }

                pointerDrag = {
                    pointerId: e.pointerId,
                    item,
                    handle,
                    fromIndex,
                    dropIndex: fromIndex,
                    startY: e.clientY,
                    lastClientY: e.clientY,
                    startScrollTop: playlistEl.scrollTop,
                    itemHeight: item.getBoundingClientRect().height || 32,
                    rafId: 0,
                    gen
                };
                startAutoScrollLoop();
            });

            handle.addEventListener('lostpointercapture', (e) => {
                if (!pointerDrag || e.pointerId !== pointerDrag.pointerId) return;
                endPointerDrag(false);
            });

            handle.addEventListener('keydown', (e) => {
                if (tracks.length < 2) return;
                if (e.key === ' ' || e.key === 'Enter') {
                    e.preventDefault();
                    if (kbGrab && kbGrab.item === item) {
                        exitKeyboardGrab();
                    } else {
                        if (kbGrab) exitKeyboardGrab({ silent: true });
                        const startIndex = getPlaylistItems().indexOf(item);
                        if (startIndex === -1) return;
                        kbGrab = { item, handle, startIndex };
                        item.classList.add('is-grabbed');
                        handle.setAttribute('aria-pressed', 'true');
                        announce(
                            t('trackGrabbedAnnouncement', {
                                title: tracks[startIndex].title,
                                pos: startIndex + 1,
                                total: tracks.length
                            })
                        );
                    }
                    return;
                }

                if (!kbGrab || kbGrab.item !== item) return;

                if (e.key === 'Escape') {
                    e.preventDefault();
                    exitKeyboardGrab({ cancel: true });
                } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                    e.preventDefault();
                    const curIdx = getPlaylistItems().indexOf(item);
                    const delta = e.key === 'ArrowUp' ? -1 : 1;
                    const nextIdx = curIdx + delta;
                    if (nextIdx < 0 || nextIdx >= tracks.length) return;
                    const moved = commitReorder(curIdx, nextIdx, item, { restoreFocusEl: handle });
                    if (moved) {
                        announce(
                            t('trackMovedAnnouncement', {
                                title: tracks[nextIdx].title,
                                pos: nextIdx + 1,
                                total: tracks.length
                            }),
                            SUPPORTS_MOVE_BEFORE ? 20 : 500
                        );
                    }
                }
            });

            handle.addEventListener('blur', () => {
                if (isInternalMove) return;
                if (kbGrab && kbGrab.handle === handle) {
                    exitKeyboardGrab();
                }
            });

            // Track select button
            const trackBtn = document.createElement('button');
            trackBtn.type = 'button';
            trackBtn.className = 'playlist-track-btn';

            const label = document.createElement('span');
            label.className = 'truncate playlist-track-label';
            label.textContent = `${idx + 1}. ${track.title}`;

            trackBtn.appendChild(label);
            trackBtn.addEventListener('click', () => {
                const liveIdx = tracks.findIndex((tr) => tr.id === track.id);
                if (liveIdx !== -1) loadTrack(liveIdx, true);
            });

            // Delete button
            const delBtn = document.createElement('button');
            delBtn.type = 'button';
            delBtn.className = 'playlist-delete-btn';
            delBtn.setAttribute('aria-label', t('trackDeleteAria', { title: track.title }));
            delBtn.setAttribute('title', t('trackDeleteAria', { title: track.title }));
            delBtn.appendChild(createDeleteIcon());
            delBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                removeTrack(track.id);
            });

            item.append(handle, trackBtn, delBtn);
            playlistEl.appendChild(item);
        });
    };

    const loadTrack = (index, autoplay = false) => {
        if (index < 0 || index >= tracks.length) return;
        currentIndex = index;
        hasTrackError = false;
        const track = tracks[currentIndex];
        audio.src = track.src;
        trackTitleEl.textContent = track.title;
        seekSlider.value = '0';
        syncSliderVars(seekSlider);
        currentEl.textContent = '0:00';
        durationEl.textContent = '0:00';
        savePlaylist();
        renderPlaylist();

        if (autoplay) {
            audio.play().then(() => syncPlayIcon(true)).catch(() => syncPlayIcon(false));
        } else {
            syncPlayIcon(false);
        }
    };

    // Hydrate saved playlist (local IndexedDB tracks + static playlist.js tracks)
    let hydratePromise = Promise.resolve();

    const initPlaylist = () => {
        const rawStatic = Array.isArray(window.AUDIO_PLAYLIST) ? window.AUDIO_PLAYLIST : [];
        const staticTracks = rawStatic
            .filter((tr) => tr && typeof tr.title === 'string' && isSafeAudioSrc(tr.src))
            .map((tr) => ({
                id: makeStaticId(tr.src.trim()),
                title: tr.title.slice(0, 140),
                src: tr.src.trim(),
                source: 'static'
            }));
        const staticBySrc = new Map(staticTracks.map((tr) => [tr.src, tr]));

        const saved = readSavedPlaylist();
        const savedTracks = Array.isArray(saved?.tracks) ? saved.tracks : [];
        removedStaticSrcs = new Set(
            Array.isArray(saved?.removedStaticSrcs)
                ? saved.removedStaticSrcs.filter((s) => typeof s === 'string')
                : []
        );

        const hasSavedLocal = savedTracks.some((tr) => tr && tr.source === 'local' && typeof tr.id === 'string');

        const finalizeBoot = (hydratedList, savedCurrentId) => {
            const seenStaticSrcs = new Set(
                hydratedList.filter((tr) => tr.source === 'static').map((tr) => tr.src)
            );
            for (const st of staticTracks) {
                if (hydratedList.length >= MAX_AUDIO_TRACKS) break;
                if (!seenStaticSrcs.has(st.src) && !removedStaticSrcs.has(st.src)) {
                    hydratedList.push(st);
                    seenStaticSrcs.add(st.src);
                }
            }

            tracks = hydratedList;

            if (tracks.length > 0) {
                const restoredIdx = savedCurrentId
                    ? tracks.findIndex((tr) => tr.id === savedCurrentId)
                    : -1;
                loadTrack(restoredIdx >= 0 ? restoredIdx : 0, false);
            } else {
                currentIndex = -1;
                trackTitleEl.textContent = t('noTrack');
                renderPlaylist();
            }

            const validLocalIds = new Set(
                tracks.filter((tr) => tr.source === 'local').map((tr) => tr.id)
            );
            audioDB.pruneOrphans(validLocalIds);
        };

        if (!hasSavedLocal) {
            const list = [];
            for (const item of savedTracks) {
                if (list.length >= MAX_AUDIO_TRACKS) break;
                if (item && item.source === 'static' && isSafeAudioSrc(item.src)) {
                    const src = item.src.trim();
                    const match = staticBySrc.get(src);
                    list.push(
                        match || {
                            id: makeStaticId(src),
                            title: String(item.title || 'Track').slice(0, 140),
                            src,
                            source: 'static'
                        }
                    );
                }
            }
            finalizeBoot(list, typeof saved?.currentId === 'string' ? saved.currentId : null);
            return;
        }

        // Async hydration for persisted local IndexedDB audio tracks
        trackTitleEl.textContent = t('noTrack');
        renderPlaylist();

        hydratePromise = (async () => {
            const hydrated = [];
            for (const item of savedTracks) {
                if (hydrated.length >= MAX_AUDIO_TRACKS) break;
                if (!item || typeof item !== 'object') continue;
                if (item.source === 'static' && isSafeAudioSrc(item.src)) {
                    const src = item.src.trim();
                    const match = staticBySrc.get(src);
                    hydrated.push(
                        match || {
                            id: makeStaticId(src),
                            title: String(item.title || 'Track').slice(0, 140),
                            src,
                            source: 'static'
                        }
                    );
                } else if (item.source === 'local' && typeof item.id === 'string') {
                    const blob = await audioDB.getTrack(item.id);
                    if (!blob) continue;
                    const url = URL.createObjectURL(blob);
                    createdBlobUrls.add(url);
                    hydrated.push({
                        id: item.id,
                        title: String(item.title || 'Track').slice(0, 140),
                        src: url,
                        source: 'local',
                        mime: blob.type || item.mime || ''
                    });
                }
            }
            finalizeBoot(hydrated, typeof saved?.currentId === 'string' ? saved.currentId : null);
        })();
    };

    const addAudioFiles = async (fileList) => {
        const incoming = Array.from(fileList || []);
        if (incoming.length === 0) return;

        await hydratePromise;

        let rejectedType = false;
        let rejectedSize = false;
        const verifiedPairs = [];
        for (const file of incoming) {
            if (!file) continue;
            const lower = String(file.name || '').toLowerCase();
            if (BLOCKED_AUDIO_EXT_RE.test(lower)) {
                rejectedType = true;
                continue;
            }
            const mime = String(file.type || '').toLowerCase();
            const hasAllowedMime = !mime || ALLOWED_AUDIO_MIME.has(mime);
            if (!hasAllowedMime || (!mime && !ALLOWED_AUDIO_EXT_RE.test(lower))) {
                rejectedType = true;
                continue;
            }
            if (file.size > MAX_AUDIO_BYTES) {
                rejectedSize = true;
                continue;
            }
            const sniffedMime = await sniffAudioMagic(file);
            if (!sniffedMime) {
                rejectedType = true;
                continue;
            }
            const extMatch = lower.match(/\.([a-z0-9]+)$/);
            const normalizedMime = (extMatch && EXT_TO_AUDIO_MIME[extMatch[1]]) || sniffedMime;
            verifiedPairs.push({ file, normalizedMime });
        }

        const remainingSlots = Math.max(0, MAX_AUDIO_TRACKS - tracks.length);
        const rejectedLimit = verifiedPairs.length > remainingSlots;
        const accepted = remainingSlots > 0 ? verifiedPairs.slice(0, remainingSlots) : [];

        if (accepted.length > 0) {
            const firstNewIndex = tracks.length;
            const pendingSaves = [];

            accepted.forEach(({ file, normalizedMime }) => {
                const blob = file.type === normalizedMime
                    ? file
                    : new Blob([file], { type: normalizedMime });

                const id = generateTrackId();
                const url = URL.createObjectURL(blob);
                createdBlobUrls.add(url);
                tracks.push({
                    id,
                    title: String(file.name || 'Track').replace(/\.[^/.]+$/, '').slice(0, 140),
                    src: url,
                    source: 'local',
                    mime: normalizedMime
                });

                pendingSaves.push(
                    audioDB.putTrack(id, blob).catch(() => {
                        WorkApp.whiteboard?.showNotice?.('audioErrStorage');
                    })
                );
            });

            savePlaylist();
            renderPlaylist();
            if (currentIndex === -1) {
                loadTrack(firstNewIndex, true);
            }

            await Promise.all(pendingSaves);
        }

        if (rejectedLimit) WorkApp.whiteboard?.showNotice?.('audioErrLimit');
        else if (rejectedSize) WorkApp.whiteboard?.showNotice?.('audioErrSize');
        else if (rejectedType) WorkApp.whiteboard?.showNotice?.('audioErrType');
    };

    window.addEventListener('beforeunload', () => {
        for (const url of createdBlobUrls) {
            URL.revokeObjectURL(url);
        }
        createdBlobUrls.clear();
    });

    btnPlay.addEventListener('click', () => {
        if (tracks.length === 0) return;
        if (currentIndex === -1) {
            loadTrack(0, true);
            return;
        }
        if (audio.paused) {
            audio.play().then(() => syncPlayIcon(true)).catch(() => syncPlayIcon(false));
        } else {
            audio.pause();
            syncPlayIcon(false);
        }
    });

    btnPrev.addEventListener('click', () => {
        if (tracks.length === 0) return;
        const prev = (currentIndex - 1 + tracks.length) % tracks.length;
        loadTrack(prev, !audio.paused);
    });

    btnNext.addEventListener('click', () => {
        if (tracks.length === 0) return;
        const next = (currentIndex + 1) % tracks.length;
        loadTrack(next, !audio.paused);
    });

    btnLoop.addEventListener('click', () => {
        audio.loop = !audio.loop;
        btnLoop.classList.toggle('active', audio.loop);
        btnLoop.setAttribute('aria-pressed', String(audio.loop));
    });

    audio.volume = Number(volumeSlider.value);
    syncSliderVars(volumeSlider);
    syncSliderVars(seekSlider);
    volumeSlider.addEventListener('input', () => {
        audio.volume = Number(volumeSlider.value);
        syncSliderVars(volumeSlider);
    });

    const syncDuration = () => {
        if (Number.isFinite(audio.duration) && audio.duration >= 0) {
            durationEl.textContent = formatTime(audio.duration);
        }
    };

    audio.addEventListener('loadedmetadata', syncDuration);
    audio.addEventListener('durationchange', syncDuration);
    audio.addEventListener('play', () => syncPlayIcon(true));
    audio.addEventListener('pause', () => syncPlayIcon(false));

    audio.addEventListener('error', () => {
        syncPlayIcon(false);
        hasTrackError = true;
        if (currentIndex >= 0 && tracks[currentIndex]) {
            trackTitleEl.textContent = t('unsupportedFormat', { title: tracks[currentIndex].title });
        }
    });

    audio.addEventListener('timeupdate', () => {
        if (isSeeking || !audio.duration) return;
        currentEl.textContent = formatTime(audio.currentTime);
        seekSlider.value = String((audio.currentTime / audio.duration) * 100);
        syncSliderVars(seekSlider);
    });

    seekSlider.addEventListener('input', () => {
        isSeeking = true;
        syncSliderVars(seekSlider);
        if (audio.duration) {
            currentEl.textContent = formatTime((Number(seekSlider.value) / 100) * audio.duration);
        }
    });

    seekSlider.addEventListener('change', () => {
        if (audio.duration) {
            audio.currentTime = (Number(seekSlider.value) / 100) * audio.duration;
        }
        isSeeking = false;
    });

    audio.addEventListener('ended', () => {
        if (!audio.loop && tracks.length > 0) {
            const next = (currentIndex + 1) % tracks.length;
            loadTrack(next, true);
        }
    });

    fileInput.addEventListener('change', (e) => {
        addAudioFiles(e.target.files);
        fileInput.value = '';
    });

    // Glisser-déposer de fichiers audio directement sur le lecteur
    if (playerCard) {
        playerCard.addEventListener('dragover', (e) => {
            if (!e.dataTransfer?.types?.includes('Files')) return;
            e.preventDefault();
            playerCard.classList.add('is-dragover');
        });
        playerCard.addEventListener('dragleave', (e) => {
            if (!playerCard.contains(e.relatedTarget)) {
                playerCard.classList.remove('is-dragover');
            }
        });
        playerCard.addEventListener('drop', (e) => {
            e.preventDefault();
            playerCard.classList.remove('is-dragover');
            addAudioFiles(e.dataTransfer?.files);
        });
    }

    WorkApp.player = {
        refreshLanguage() {
            if (currentIndex === -1 || tracks.length === 0) {
                trackTitleEl.textContent = t('noTrack');
            } else if (hasTrackError && tracks[currentIndex]) {
                trackTitleEl.textContent = t('unsupportedFormat', { title: tracks[currentIndex].title });
            }
            renderPlaylist();
        },
        getStoredAudioKeys: audioDB.getAllKeys
    };

    initPlaylist();
})();
