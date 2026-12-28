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

    const isSafeAudioSrc = (src) => {
        if (typeof src !== 'string' || !src.trim()) return false;
        const trimmed = src.trim();
        if (trimmed.startsWith('blob:')) return true;
        try {
            const parsed = new URL(trimmed, window.location.href);
            return parsed.protocol === 'http:' || parsed.protocol === 'https:' || parsed.protocol === 'file:';
        } catch {
            return false;
        }
    };

    const rawPlaylist = Array.isArray(window.AUDIO_PLAYLIST) ? window.AUDIO_PLAYLIST : [];
    const tracks = rawPlaylist
        .filter((t) => t && typeof t.title === 'string' && isSafeAudioSrc(t.src))
        .map((t) => ({ title: t.title.slice(0, 140), src: t.src.trim() }));

    const MAX_AUDIO_TRACKS = 100;
    const MAX_AUDIO_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB (streamed locally via Object URL)
    const ALLOWED_AUDIO_EXT_RE = /\.(mp3|m4a|ogg|oga|opus|wav|flac|webm|aac)$/i;
    const BLOCKED_AUDIO_EXT_RE = /\.(svg|svgz|html?|xhtml|xml|js|mjs|cjs|css|exe|sh)$/i;
    const createdBlobUrls = new Set();

    let currentIndex = tracks.length > 0 ? 0 : -1;
    let isSeeking = false;
    let hasTrackError = false;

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
        iconPlay.classList.toggle('hidden', playing);
        iconPause.classList.toggle('hidden', !playing);
    };

    const renderPlaylist = () => {
        playlistEl.textContent = '';
        if (tracks.length === 0) {
            const empty = document.createElement('div');
            empty.className = 'playlist-empty';
            empty.textContent = t('playlistEmpty');
            playlistEl.appendChild(empty);
            return;
        }

        tracks.forEach((track, idx) => {
            const item = document.createElement('button');
            item.type = 'button';
            item.className = `playlist-item${idx === currentIndex ? ' active' : ''}`;

            const label = document.createElement('span');
            label.className = 'truncate';
            label.textContent = `${idx + 1}. ${track.title}`;

            item.appendChild(label);
            item.addEventListener('click', () => loadTrack(idx, true));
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
        currentEl.textContent = '0:00';
        durationEl.textContent = '0:00';
        renderPlaylist();

        if (autoplay) {
            audio.play().then(() => syncPlayIcon(true)).catch(() => syncPlayIcon(false));
        } else {
            syncPlayIcon(false);
        }
    };

    const addAudioFiles = (fileList) => {
        const incoming = Array.from(fileList || []);
        if (incoming.length === 0) return;

        let rejectedType = false;
        let rejectedSize = false;
        const files = incoming.filter((file) => {
            if (!file) return false;
            const lower = String(file.name || '').toLowerCase();
            if (BLOCKED_AUDIO_EXT_RE.test(lower)) {
                rejectedType = true;
                return false;
            }
            const mime = String(file.type || '').toLowerCase();
            if (mime === 'image/svg+xml' || mime === 'text/html' || mime === 'application/xhtml+xml' || mime === 'text/javascript') {
                rejectedType = true;
                return false;
            }
            if (!(mime.startsWith('audio/') || ALLOWED_AUDIO_EXT_RE.test(lower))) {
                rejectedType = true;
                return false;
            }
            if (file.size > MAX_AUDIO_BYTES) {
                rejectedSize = true;
                return false;
            }
            return true;
        });

        const remainingSlots = Math.max(0, MAX_AUDIO_TRACKS - tracks.length);
        const rejectedLimit = files.length > remainingSlots;
        const accepted = remainingSlots > 0 ? files.slice(0, remainingSlots) : [];

        if (accepted.length > 0) {
            const firstNewIndex = tracks.length;

            accepted.forEach((file) => {
                const lower = String(file.name || '').toLowerCase();
                let blob = file;
                if (!file.type) {
                    if (lower.endsWith('.webm')) {
                        blob = new Blob([file], { type: 'audio/webm' });
                    } else if (lower.endsWith('.m4a')) {
                        blob = new Blob([file], { type: 'audio/mp4' });
                    }
                }

                const url = URL.createObjectURL(blob);
                createdBlobUrls.add(url);
                tracks.push({
                    title: String(file.name || 'Track').replace(/\.[^/.]+$/, '').slice(0, 140),
                    src: url
                });
            });

            renderPlaylist();
            if (currentIndex === -1) {
                loadTrack(firstNewIndex, true);
            }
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
    volumeSlider.addEventListener('input', () => {
        audio.volume = Number(volumeSlider.value);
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
    });

    seekSlider.addEventListener('input', () => {
        isSeeking = true;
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
        }
    };

    if (tracks.length > 0) {
        loadTrack(0, false);
    } else {
        trackTitleEl.textContent = t('noTrack');
        renderPlaylist();
    }
})();
