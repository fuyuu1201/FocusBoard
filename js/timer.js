(() => {
    const { store, i18n } = WorkApp;
    const t = (key, vars) => (i18n ? i18n.t(key, vars) : key);

    const displayEl = document.getElementById('timer-display');
    const mobileTimerBadge = document.getElementById('mobile-timer-badge');
    const groupHH = document.getElementById('flip-group-hh');
    const nameplateEl = displayEl?.parentElement?.querySelector('.flip-nameplate');
    const statusEl = document.getElementById('timer-status');
    const timerCardEl = displayEl?.closest('.timer-card');
    const progressFillEl = document.getElementById('timer-progress-fill');
    const breakOfferEl = document.getElementById('break-offer');
    const btnStartBreak = document.getElementById('btn-start-break');
    const btnDismissBreak = document.getElementById('btn-dismiss-break');
    const btnStart = document.getElementById('btn-timer-start');
    const btnFinish = document.getElementById('btn-timer-finish');
    const btnReset = document.getElementById('btn-timer-reset');
    const resetConfirmEl = document.getElementById('reset-confirm');
    const btnResetYes = document.getElementById('btn-reset-yes');
    const btnResetNo = document.getElementById('btn-reset-no');
    const btnModeTimer = document.getElementById('mode-timer');
    const btnModeStopwatch = document.getElementById('mode-stopwatch');
    const presetsRow = document.getElementById('timer-presets');
    const customInput = document.getElementById('custom-minutes');
    const chkCountWork = document.getElementById('chk-count-work');

    const btnSubjectPicker = document.getElementById('btn-subject-picker');
    const subjectActiveDot = document.getElementById('subject-active-dot');
    const subjectActiveName = document.getElementById('subject-active-name');
    const subjectPopover = document.getElementById('subject-popover');
    const subjectListEl = document.getElementById('subject-list');
    const subjectAddForm = document.getElementById('subject-add-form');
    const subjectNameInput = document.getElementById('subject-name-input');
    const subjectColorRow = document.getElementById('subject-color-row');

    let isSubjectOpen = false;
    let draftSubjectColor = (store.SUBJECT_PALETTE && store.SUBJECT_PALETTE[0]) || '#3E6B52';

    const reducedMotionQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)');

    const flipCards = {
        hh: createFlipController('hh'),
        mm: createFlipController('mm'),
        ss: createFlipController('ss')
    };

    function createFlipController(unit) {
        const card = displayEl?.querySelector(`.flip-card[data-unit="${unit}"]`);
        if (!card) return null;
        return {
            card,
            topSpan: card.querySelector('.flip-top span'),
            bottomSpan: card.querySelector('.flip-bottom span'),
            flapTopSpan: card.querySelector('.flip-flap-top span'),
            flapBottomSpan: card.querySelector('.flip-flap-bottom span'),
            value: null,
            timerId: null
        };
    }

    // Petit « clac » de palette mécanique (minutes/heures uniquement, discret).
    // Contrôlé par le bouton son de la barre supérieure.
    let flipAudioCtx = null;
    const unlockFlipAudio = () => {
        try {
            if (store.isUiSoundEnabled && !store.isUiSoundEnabled()) return;
            const Ctx = window.AudioContext || window.webkitAudioContext;
            if (!Ctx) return;
            flipAudioCtx = flipAudioCtx || new Ctx();
            if (flipAudioCtx.state === 'suspended') {
                flipAudioCtx.resume().catch(() => {});
            }
        } catch (_) { /* son facultatif */ }
    };

    const playFlipClick = () => {
        try {
            if (store.isUiSoundEnabled && !store.isUiSoundEnabled()) return;
            const Ctx = window.AudioContext || window.webkitAudioContext;
            if (!Ctx) return;
            flipAudioCtx = flipAudioCtx || new Ctx();
            if (flipAudioCtx.state === 'suspended') {
                flipAudioCtx.resume().catch(() => {});
                return;
            }
            const now = flipAudioCtx.currentTime;
            const len = Math.floor(flipAudioCtx.sampleRate * 0.04);
            const buf = flipAudioCtx.createBuffer(1, len, flipAudioCtx.sampleRate);
            const data = buf.getChannelData(0);
            for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
            const src = flipAudioCtx.createBufferSource();
            src.buffer = buf;
            const filter = flipAudioCtx.createBiquadFilter();
            filter.type = 'bandpass';
            filter.frequency.value = 1800;
            const gain = flipAudioCtx.createGain();
            gain.gain.value = 0.12;
            src.connect(filter).connect(gain).connect(flipAudioCtx.destination);
            src.start(now);
        } catch (_) { /* son facultatif */ }
    };

    const setCardValue = (unit, nextVal, animate = true) => {
        const ctrl = flipCards[unit];
        if (!ctrl) return;

        const prevVal = ctrl.value;
        if (prevVal === nextVal) return;
        ctrl.value = nextVal;

        if (ctrl.timerId) {
            clearTimeout(ctrl.timerId);
            ctrl.timerId = null;
        }
        ctrl.card.classList.remove('is-flipping');

        const shouldAnimate = animate && prevVal !== null && !reducedMotionQuery?.matches;

        if (!shouldAnimate) {
            ctrl.topSpan.textContent = nextVal;
            ctrl.bottomSpan.textContent = nextVal;
            ctrl.flapTopSpan.textContent = nextVal;
            ctrl.flapBottomSpan.textContent = nextVal;
            return;
        }

        // Prépare la face avant sortante (prevVal) et la face basse entrante (nextVal)
        ctrl.topSpan.textContent = nextVal;
        ctrl.flapBottomSpan.textContent = nextVal;
        ctrl.bottomSpan.textContent = prevVal;
        ctrl.flapTopSpan.textContent = prevVal;

        // Déclenche le basculement mécanique 3D
        void ctrl.card.offsetWidth;
        ctrl.card.classList.add('is-flipping');
        if (unit !== 'ss' && unit !== 'seconds') playFlipClick();

        ctrl.timerId = setTimeout(() => {
            ctrl.bottomSpan.textContent = nextVal;
            ctrl.flapTopSpan.textContent = nextVal;
            ctrl.card.classList.remove('is-flipping');
            ctrl.timerId = null;
        }, 270);
    };

    const initialPrefs = store.state.timerPrefs || { mode: 'timer', presetMinutes: 25, countWork: true };
    let mode = initialPrefs.mode === 'stopwatch' ? 'stopwatch' : 'timer'; // 'timer' | 'stopwatch'
    let isRunning = false;
    let isBreakSession = false;
    let intervalId = null;
    let statusKey = ''; // '' | 'statusPaused' | 'statusDone'
    let btnStartKey = 'start'; // 'start' | 'pause' | 'resume'

    let presetMinutes = Number.isFinite(initialPrefs.presetMinutes) ? initialPrefs.presetMinutes : 25;
    let initialSeconds = presetMinutes * 60;
    let remainingSeconds = initialSeconds;
    let elapsedSeconds = 0;

    if (chkCountWork) {
        chkCountWork.checked = typeof initialPrefs.countWork === 'boolean' ? initialPrefs.countWork : true;
    }

    let lastTickTimestamp = null;
    let unrecordedWorkBuffer = 0;
    let sessionLoggedSeconds = 0;
    const sessionLoggedByKey = new Map(); // "YYYY-MM-DD|subjectId" -> seconds
    let resetConfirmTimerId = null;

    const resetSessionTracking = () => {
        sessionLoggedSeconds = 0;
        sessionLoggedByKey.clear();
    };

    const formatClock = (totalSec) => {
        const s = Math.max(0, Math.floor(totalSec));
        const hrs = Math.floor(s / 3600);
        const mins = Math.floor((s % 3600) / 60);
        const secs = s % 60;
        if (hrs > 0) {
            return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
        }
        return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    };

    const setStatusKey = (key = '') => {
        statusKey = key;
        const text = key ? t(key) : '';
        if (statusEl) statusEl.textContent = text;
        nameplateEl?.classList.toggle('hidden', !text);
    };

    const setStartButtonKey = (key) => {
        btnStartKey = key;
        if (btnStart) btnStart.textContent = t(key);
    };

    const hasActiveProgress = () => {
        if (isRunning) return true;
        if (mode === 'timer') return remainingSeconds < initialSeconds - 0.5;
        return elapsedSeconds > 0.5;
    };

    const updateFinishButton = () => {
        if (!btnFinish) return;
        const confirmOpen = Boolean(resetConfirmEl && !resetConfirmEl.classList.contains('hidden'));
        btnFinish.classList.toggle('hidden', confirmOpen || !hasActiveProgress());
    };

    const hideResetConfirm = () => {
        clearTimeout(resetConfirmTimerId);
        resetConfirmTimerId = null;
        if (!resetConfirmEl) return;
        resetConfirmEl.classList.add('hidden');
        btnReset?.classList.remove('hidden');
        btnStart?.classList.remove('hidden');
        updateFinishButton();
    };

    const showResetConfirm = () => {
        if (!resetConfirmEl) return;
        clearTimeout(resetConfirmTimerId);
        btnStart?.classList.add('hidden');
        btnFinish?.classList.add('hidden');
        btnReset?.classList.add('hidden');
        resetConfirmEl.classList.remove('hidden');
        btnResetNo?.focus();
        resetConfirmTimerId = setTimeout(hideResetConfirm, 4000);
    };

    const updateProgress = () => {
        if (!progressFillEl) return;
        let ratio = 0;
        if (mode === 'timer' && initialSeconds > 0) {
            ratio = Math.max(0, Math.min(1, (initialSeconds - remainingSeconds) / initialSeconds));
        } else if (mode === 'stopwatch' && elapsedSeconds > 0) {
            ratio = (elapsedSeconds % 3600) / 3600;
        }
        progressFillEl.style.transform = `scaleX(${ratio.toFixed(4)})`;
        timerCardEl?.classList.toggle('has-progress', isRunning || ratio > 0);
    };

    const updateDisplay = (animate = true) => {
        const val = Math.max(0, Math.floor(mode === 'timer' ? remainingSeconds : elapsedSeconds));
        const hrs = Math.floor(val / 3600);
        const mins = Math.floor((val % 3600) / 60);
        const secs = val % 60;

        const showHours = hrs > 0;
        groupHH?.classList.toggle('hidden', !showHours);
        displayEl?.classList.toggle('has-hours', showHours);

        setCardValue('hh', String(hrs).padStart(2, '0'), animate && showHours);
        setCardValue('mm', String(mins).padStart(2, '0'), animate);
        setCardValue('ss', String(secs).padStart(2, '0'), animate);

        const formatted = formatClock(val);
        displayEl?.setAttribute('aria-label', formatted);
        if (mobileTimerBadge) {
            mobileTimerBadge.textContent = formatted;
            mobileTimerBadge.classList.toggle('hidden', !isRunning);
        }
        document.title = isRunning ? `${formatted} · FocusBoard` : t('pageTitle');
        updateProgress();
        updateFinishButton();
    };

    const setRunningState = (running) => {
        isRunning = running;
        document.body.classList.toggle('timer-running', running);
        WorkApp.focusGuard?.onTimerStateChange?.(running && !isBreakSession);
    };

    const guardInterrupt = (action) => {
        if (isRunning && !isBreakSession && WorkApp.focusGuard?.requiresPauseGate?.()) {
            WorkApp.focusGuard.requestUnlock('pause', action);
            return;
        }
        action();
    };

    const hideBreakOffer = () => {
        breakOfferEl?.classList.add('hidden');
    };

    const flushWorkBuffer = (opts = {}) => {
        if (unrecordedWorkBuffer >= 1) {
            const wholeSeconds = Math.floor(unrecordedWorkBuffer);
            unrecordedWorkBuffer -= wholeSeconds;
            const dateKey = store.getTodayKey();
            const subjectId = store.state.activeSubjectId || '';
            const mapKey = `${dateKey}|${subjectId}`;
            sessionLoggedSeconds += wholeSeconds;
            sessionLoggedByKey.set(mapKey, (sessionLoggedByKey.get(mapKey) || 0) + wholeSeconds);
            store.addWorkSeconds(wholeSeconds, dateKey, subjectId, opts);
        }
    };

    const forfeitCurrentSession = () => {
        unrecordedWorkBuffer = 0;
        for (const [mapKey, secs] of sessionLoggedByKey.entries()) {
            if (secs <= 0) continue;
            const sepIdx = mapKey.indexOf('|');
            const dateKey = sepIdx >= 0 ? mapKey.slice(0, sepIdx) : mapKey;
            const subjectId = sepIdx >= 0 ? mapKey.slice(sepIdx + 1) : '';
            store.setWorkMinutes(-secs / 60, dateKey, subjectId);
        }
        resetSessionTracking();
    };

    const playSoftChime = () => {
        try {
            if (store.isUiSoundEnabled && !store.isUiSoundEnabled()) return;
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            const ctx = new AudioCtx();
            const now = ctx.currentTime;
            const freqs = [392.0, 493.88, 587.33];
            freqs.forEach((freq, idx) => {
                const osc = ctx.createOscillator();
                const gain = ctx.createGain();
                osc.type = 'sine';
                const t0 = now + idx * 0.22;
                osc.frequency.setValueAtTime(freq, t0);
                gain.gain.setValueAtTime(0.0001, t0);
                gain.gain.exponentialRampToValueAtTime(0.045, t0 + 0.14);
                gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.45);
                osc.connect(gain);
                gain.connect(ctx.destination);
                osc.start(t0);
                osc.stop(t0 + 1.55);
            });
            setTimeout(() => {
                ctx.close?.().catch(() => {});
            }, 2400);
        } catch {
            // Audio blocked if no prior user gesture
        }
    };

    const stopTimer = (nextStatusKey = 'statusPaused') => {
        setRunningState(false);
        clearInterval(intervalId);
        intervalId = null;
        lastTickTimestamp = null;
        flushWorkBuffer({ cloudThrottleMs: 0 });
        setStartButtonKey('resume');
        setStatusKey(nextStatusKey);
        updateDisplay(false);
    };

    const tick = () => {
        const now = Date.now();
        const deltaSec = (now - lastTickTimestamp) / 1000;
        lastTickTimestamp = now;

        if (mode === 'timer') {
            const actualStep = Math.min(deltaSec, remainingSeconds);
            remainingSeconds = Math.max(0, remainingSeconds - deltaSec);
            if (chkCountWork.checked) {
                unrecordedWorkBuffer += actualStep;
                if (unrecordedWorkBuffer >= 10) flushWorkBuffer({ cloudThrottleMs: 120000 });
            }
            updateDisplay(true);

            if (remainingSeconds <= 0.05) {
                const finishedBreak = isBreakSession;
                remainingSeconds = 0;
                hideResetConfirm();
                stopTimer('statusDone');
                resetSessionTracking();
                setStartButtonKey('start');
                remainingSeconds = initialSeconds;
                updateDisplay(true);
                playSoftChime();
                if (!finishedBreak) {
                    breakOfferEl?.classList.remove('hidden');
                }
            }
        } else {
            elapsedSeconds += deltaSec;
            if (chkCountWork.checked) {
                unrecordedWorkBuffer += deltaSec;
                if (unrecordedWorkBuffer >= 10) flushWorkBuffer({ cloudThrottleMs: 120000 });
            }
            updateDisplay(true);
        }
    };

    const startTimer = () => {
        if (isRunning) return;
        hideResetConfirm();
        hideBreakOffer();
        setRunningState(true);
        lastTickTimestamp = Date.now();
        setStartButtonKey('pause');
        setStatusKey('');
        intervalId = setInterval(tick, 250);
        updateDisplay(true);
    };

    const performReset = () => {
        hideResetConfirm();
        hideBreakOffer();
        stopTimer('');
        resetSessionTracking();
        setStartButtonKey('start');
        if (mode === 'timer') {
            remainingSeconds = initialSeconds;
        } else {
            elapsedSeconds = 0;
        }
        updateDisplay(true);
    };

    const finishSession = () => {
        hideResetConfirm();
        hideBreakOffer();
        stopTimer('statusDone');
        resetSessionTracking();
        setStartButtonKey('start');
        if (mode === 'timer') {
            remainingSeconds = initialSeconds;
        } else {
            elapsedSeconds = 0;
        }
        updateDisplay(true);
    };

    const requestReset = () => {
        if (!hasActiveProgress()) return;
        showResetConfirm();
    };

    const setPresetMinutes = (mins, isBreak = false) => {
        hideResetConfirm();
        hideBreakOffer();
        const clamped = Math.max(1, Math.min(300, Math.round(mins)));
        isBreakSession = isBreak;
        stopTimer('');
        setStartButtonKey('start');
        initialSeconds = clamped * 60;
        remainingSeconds = initialSeconds;
        chkCountWork.checked = !isBreak;
        updateDisplay(true);
    };

    const selectPresetButton = (mins, isBreak) => {
        presetsRow.querySelectorAll('.preset-btn').forEach((b) => {
            const matches = Number(b.dataset.mins) === mins && (b.dataset.break === 'true') === isBreak;
            b.classList.toggle('active', matches);
        });
    };

    btnStart.addEventListener('click', () => {
        unlockFlipAudio();
        if (isRunning) guardInterrupt(() => stopTimer('statusPaused'));
        else startTimer();
    });

    btnFinish?.addEventListener('click', () => {
        if (!hasActiveProgress()) return;
        guardInterrupt(finishSession);
    });

    btnReset.addEventListener('click', requestReset);
    btnResetYes?.addEventListener('click', () => guardInterrupt(performReset));
    btnResetNo?.addEventListener('click', hideResetConfirm);

    btnStartBreak?.addEventListener('click', () => {
        customInput.value = '';
        selectPresetButton(10, true);
        setPresetMinutes(10, true);
        startTimer();
    });

    btnDismissBreak?.addEventListener('click', hideBreakOffer);

    const applyModeUI = (nextMode) => {
        mode = nextMode === 'stopwatch' ? 'stopwatch' : 'timer';
        const isTimer = mode === 'timer';
        btnModeTimer.classList.toggle('active', isTimer);
        btnModeTimer.setAttribute('aria-selected', String(isTimer));
        btnModeStopwatch.classList.toggle('active', !isTimer);
        btnModeStopwatch.setAttribute('aria-selected', String(!isTimer));
        presetsRow.classList.toggle('hidden', !isTimer);
    };

    const syncPresetUI = (mins) => {
        const standard = [25, 45, 60];
        if (standard.includes(mins)) {
            customInput.value = '';
            selectPresetButton(mins, false);
        } else {
            presetsRow.querySelectorAll('.preset-btn').forEach(b => b.classList.remove('active'));
            customInput.value = String(mins);
        }
    };

    btnModeTimer.addEventListener('click', () => {
        if (mode === 'timer') return;
        guardInterrupt(() => {
            hideResetConfirm();
            hideBreakOffer();
            stopTimer('');
            applyModeUI('timer');
            setStartButtonKey('start');
            remainingSeconds = initialSeconds;
            updateDisplay(true);
            store.setTimerPrefs?.({ mode: 'timer', presetMinutes, countWork: Boolean(chkCountWork?.checked) });
        });
    });

    btnModeStopwatch.addEventListener('click', () => {
        if (mode === 'stopwatch') return;
        guardInterrupt(() => {
            hideResetConfirm();
            hideBreakOffer();
            isBreakSession = false;
            stopTimer('');
            applyModeUI('stopwatch');
            chkCountWork.checked = true;
            setStartButtonKey('start');
            elapsedSeconds = 0;
            updateDisplay(true);
            store.setTimerPrefs?.({ mode: 'stopwatch', presetMinutes, countWork: true });
        });
    });

    chkCountWork?.addEventListener('change', () => {
        if (!isBreakSession) {
            store.setTimerPrefs?.({ mode, presetMinutes, countWork: Boolean(chkCountWork.checked) });
        }
    });

    presetsRow.querySelectorAll('.preset-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
            unlockFlipAudio();
            guardInterrupt(() => {
                presetsRow.querySelectorAll('.preset-btn').forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                customInput.value = '';
                const mins = Number(btn.dataset.mins);
                const isBreak = btn.dataset.break === 'true';
                setPresetMinutes(mins, isBreak);
                if (!isBreak) {
                    presetMinutes = Math.max(1, Math.min(300, Math.round(mins)));
                    store.setTimerPrefs?.({ mode, presetMinutes, countWork: Boolean(chkCountWork?.checked) });
                }
            });
        });
    });

    customInput.addEventListener('change', () => {
        const raw = parseInt(customInput.value, 10);
        if (!Number.isNaN(raw) && raw > 0) {
            guardInterrupt(() => {
                const clamped = Math.max(1, Math.min(300, raw));
                customInput.value = String(clamped);
                presetsRow.querySelectorAll('.preset-btn').forEach(b => b.classList.remove('active'));
                setPresetMinutes(clamped, false);
                presetMinutes = clamped;
                store.setTimerPrefs?.({ mode, presetMinutes, countWork: Boolean(chkCountWork?.checked) });
            });
        }
    });

    // Raccourci Espace pour démarrer / mettre en pause hors champ de saisie
    document.addEventListener('keydown', (e) => {
        if (e.code !== 'Space' || e.ctrlKey || e.metaKey || e.altKey) return;
        const target = e.target;
        if (target && target.closest('input, textarea, select, button, [contenteditable="true"], dialog[open]')) return;
        e.preventDefault();
        if (isRunning) guardInterrupt(() => stopTimer('statusPaused'));
        else startTimer();
    });

    // --- Sélecteur de matière (léger, inline) ---
    const closeSubjectPopover = () => {
        if (!isSubjectOpen) return;
        isSubjectOpen = false;
        subjectPopover?.classList.add('hidden');
        btnSubjectPicker?.setAttribute('aria-expanded', 'false');
    };

    const renderSubjectColorSwatches = () => {
        if (!subjectColorRow) return;
        subjectColorRow.textContent = '';
        const palette = store.SUBJECT_PALETTE || ['#3E6B52', '#C46A3B', '#4F6D8A', '#C89B3C', '#8B5E83', '#B85D6E', '#3B7A7A', '#6B655E'];

        palette.forEach((hex) => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'subject-swatch';
            if (draftSubjectColor.toUpperCase() === hex.toUpperCase()) {
                btn.classList.add('active');
            }
            btn.style.backgroundColor = hex;
            btn.setAttribute('aria-label', hex);
            btn.setAttribute('aria-pressed', String(draftSubjectColor.toUpperCase() === hex.toUpperCase()));
            btn.addEventListener('click', () => {
                draftSubjectColor = hex;
                renderSubjectColorSwatches();
            });
            subjectColorRow.appendChild(btn);
        });

        const customWrap = document.createElement('label');
        customWrap.className = 'subject-custom-color';
        customWrap.title = t('subjectColorAria');
        const input = document.createElement('input');
        input.type = 'color';
        input.value = draftSubjectColor;
        input.setAttribute('aria-label', t('subjectColorAria'));
        input.addEventListener('input', () => {
            draftSubjectColor = input.value.toUpperCase();
            subjectColorRow.querySelectorAll('.subject-swatch').forEach((s) => {
                s.classList.remove('active');
                s.setAttribute('aria-pressed', 'false');
            });
            customWrap.style.borderColor = draftSubjectColor;
        });
        const icon = document.createElement('span');
        icon.className = 'subject-custom-dot';
        icon.style.background = `conic-gradient(#C46A3B, #C89B3C, #3E6B52, #4F6D8A, #8B5E83, #B85D6E, #C46A3B)`;
        customWrap.append(input, icon);
        subjectColorRow.appendChild(customWrap);
    };

    const renderSubjectList = () => {
        if (!subjectListEl) return;
        subjectListEl.textContent = '';
        const activeId = store.state.activeSubjectId || '';

        // Option "Sans matière"
        const noneRow = document.createElement('div');
        noneRow.className = 'subject-item' + (activeId === '' ? ' active' : '');
        const noneBtn = document.createElement('button');
        noneBtn.type = 'button';
        noneBtn.className = 'subject-item-btn';
        const noneDot = document.createElement('span');
        noneDot.className = 'subject-dot is-none';
        const noneLbl = document.createElement('span');
        noneLbl.className = 'subject-item-label';
        noneLbl.textContent = t('subjectNone');
        noneBtn.append(noneDot, noneLbl);
        noneBtn.addEventListener('click', () => {
            flushWorkBuffer();
            store.setActiveSubject('');
            closeSubjectPopover();
        });
        noneRow.appendChild(noneBtn);
        subjectListEl.appendChild(noneRow);

        // Matières personnalisées
        store.state.subjects.forEach((subj) => {
            const row = document.createElement('div');
            row.className = 'subject-item' + (activeId === subj.id ? ' active' : '');

            const colorLabel = document.createElement('label');
            colorLabel.className = 'subject-dot-edit';
            colorLabel.title = t('subjectChangeColorAria', { name: subj.name });
            const colorInput = document.createElement('input');
            colorInput.type = 'color';
            colorInput.value = subj.color;
            colorInput.setAttribute('aria-label', t('subjectChangeColorAria', { name: subj.name }));
            colorInput.addEventListener('input', () => {
                store.updateSubjectColor(subj.id, colorInput.value);
            });
            const dot = document.createElement('span');
            dot.className = 'subject-dot';
            dot.style.backgroundColor = subj.color;
            colorLabel.append(colorInput, dot);

            const pickBtn = document.createElement('button');
            pickBtn.type = 'button';
            pickBtn.className = 'subject-item-btn';
            const lbl = document.createElement('span');
            lbl.className = 'subject-item-label';
            lbl.textContent = subj.name;
            pickBtn.appendChild(lbl);
            pickBtn.addEventListener('click', () => {
                flushWorkBuffer();
                store.setActiveSubject(subj.id);
                closeSubjectPopover();
            });

            const delBtn = document.createElement('button');
            delBtn.type = 'button';
            delBtn.className = 'subject-del-btn';
            delBtn.textContent = '×';
            delBtn.title = t('subjectDeleteAria', { name: subj.name });
            delBtn.setAttribute('aria-label', t('subjectDeleteAria', { name: subj.name }));
            delBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                flushWorkBuffer();
                store.deleteSubject(subj.id);
            });

            row.append(colorLabel, pickBtn, delBtn);
            subjectListEl.appendChild(row);
        });
    };

    const refreshSubjectUI = () => {
        const active = store.getActiveSubject();
        if (subjectActiveDot) {
            if (active) {
                subjectActiveDot.classList.remove('is-none');
                subjectActiveDot.style.backgroundColor = active.color;
            } else {
                subjectActiveDot.classList.add('is-none');
                subjectActiveDot.style.backgroundColor = '';
            }
        }
        if (subjectActiveName) {
            subjectActiveName.textContent = active ? active.name : t('subjectNone');
        }
        if (progressFillEl) {
            progressFillEl.style.backgroundColor = active ? active.color : '';
        }
        renderSubjectList();
        renderSubjectColorSwatches();
    };

    btnSubjectPicker?.addEventListener('click', () => {
        isSubjectOpen = !isSubjectOpen;
        subjectPopover?.classList.toggle('hidden', !isSubjectOpen);
        btnSubjectPicker.setAttribute('aria-expanded', String(isSubjectOpen));
        if (isSubjectOpen) {
            const palette = store.SUBJECT_PALETTE || [];
            if (palette.length > 0) {
                draftSubjectColor = palette[store.state.subjects.length % palette.length];
            }
            refreshSubjectUI();
            subjectNameInput?.focus();
        }
    });

    subjectAddForm?.addEventListener('submit', (e) => {
        e.preventDefault();
        const name = subjectNameInput?.value.trim() || '';
        if (!name) return;
        flushWorkBuffer();
        const created = store.addSubject(name, draftSubjectColor);
        if (created) {
            subjectNameInput.value = '';
            closeSubjectPopover();
        }
    });

    document.addEventListener('pointerdown', (e) => {
        if (!isSubjectOpen) return;
        if (!e.target.closest('.subject-bar')) {
            closeSubjectPopover();
        }
    });

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && isSubjectOpen) {
            closeSubjectPopover();
            btnSubjectPicker?.focus();
        }
    });

    WorkApp.timer = {
        refreshSubjectUI,
        flushWorkBuffer,
        forfeitCurrentSession,
        forcePause() {
            if (isRunning) stopTimer('statusPaused');
        },
        getSessionLoggedSeconds() {
            return sessionLoggedSeconds + Math.floor(unrecordedWorkBuffer);
        },
        isWorkRunning() {
            return isRunning && !isBreakSession;
        },
        applyPrefs(prefs) {
            if (isRunning || hasActiveProgress() || !prefs || typeof prefs !== 'object') return;
            const clean = store.sanitizeTimerPrefs ? store.sanitizeTimerPrefs(prefs) : prefs;
            applyModeUI(clean.mode);
            presetMinutes = clean.presetMinutes;
            initialSeconds = presetMinutes * 60;
            remainingSeconds = initialSeconds;
            elapsedSeconds = 0;
            isBreakSession = false;
            if (chkCountWork) chkCountWork.checked = Boolean(clean.countWork);
            syncPresetUI(presetMinutes);
            updateDisplay(false);
        },
        refreshLanguage() {
            setStartButtonKey(btnStartKey);
            setStatusKey(statusKey);
            refreshSubjectUI();
            const val = Math.max(0, Math.floor(mode === 'timer' ? remainingSeconds : elapsedSeconds));
            document.title = isRunning ? `${formatClock(val)} · FocusBoard` : t('pageTitle');
        }
    };

    window.addEventListener('beforeunload', () => {
        if (WorkApp.focusGuard?.shouldForfeitOnUnload?.()) return;
        flushWorkBuffer({ cloudThrottleMs: 0 });
    });
    window.addEventListener('pagehide', () => {
        if (WorkApp.focusGuard?.shouldForfeitOnUnload?.()) {
            forfeitCurrentSession();
            return;
        }
        flushWorkBuffer({ cloudThrottleMs: 0 });
    });
    applyModeUI(mode);
    syncPresetUI(presetMinutes);
    refreshSubjectUI();
    updateDisplay(false);
})();
