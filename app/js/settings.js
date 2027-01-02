(() => {
    const { store, i18n } = WorkApp;
    const { state, getTodayKey } = store;
    const t = (key, vars) => (i18n ? i18n.t(key, vars) : key);

    const modal = document.getElementById('settings-modal');
    const btnOpen = document.getElementById('btn-open-settings');
    const btnClose = document.getElementById('btn-close-settings');
    const btnSoundToggle = document.getElementById('btn-sound-toggle');
    const goalInput = document.getElementById('setting-daily-goal');
    const audioOutputSelect = document.getElementById('setting-audio-output');
    const audioOutputSub = document.getElementById('setting-audio-output-sub');
    const btnPickSpeaker = document.getElementById('btn-setting-pick-speaker');
    const btnTestSpeaker = document.getElementById('btn-setting-test-speaker');
    const btnExport = document.getElementById('btn-export-data');
    const importInput = document.getElementById('import-data-input');
    const feedbackEl = document.getElementById('settings-feedback');

    let lastFeedback = null; // { key, vars, kind }

    const showFeedback = (key, kind = 'error', vars = null) => {
        lastFeedback = { key, vars, kind };
        if (!feedbackEl) return;
        feedbackEl.textContent = t(key, vars);
        feedbackEl.classList.remove('hidden', 'is-error', 'is-success');
        feedbackEl.classList.add(kind === 'success' ? 'is-success' : 'is-error');
    };

    const clearFeedback = () => {
        lastFeedback = null;
        if (!feedbackEl) return;
        feedbackEl.textContent = '';
        feedbackEl.classList.add('hidden');
        feedbackEl.classList.remove('is-error', 'is-success');
    };

    const refreshAudioOutput = async () => {
        if (!audioOutputSelect) return;
        const fg = WorkApp.focusGuard;
        const fgState = fg?.getState?.() || {};
        const currentSinkId = fgState.sinkId || '';
        const currentSinkLabel = fgState.sinkLabel || '';
        const canRoute = Boolean(fg?.canRouteSpeaker?.());

        if (btnPickSpeaker) {
            btnPickSpeaker.classList.toggle('hidden', !canRoute);
        }
        if (audioOutputSub) {
            audioOutputSub.textContent = canRoute ? t('settingAudioOutputSub') : t('focusSpeakerUnsupported');
        }

        // Rebuild <select> safely with DOM nodes (zero innerHTML)
        while (audioOutputSelect.firstChild) audioOutputSelect.removeChild(audioOutputSelect.firstChild);
        const defOpt = document.createElement('option');
        defOpt.value = '';
        defOpt.textContent = t('focusSpeakerDefault');
        audioOutputSelect.appendChild(defOpt);

        const seen = new Set(['']);
        if (canRoute && navigator.mediaDevices && typeof navigator.mediaDevices.enumerateDevices === 'function') {
            try {
                const devices = await navigator.mediaDevices.enumerateDevices();
                devices
                    .filter(d => d.kind === 'audiooutput' && d.deviceId && d.deviceId !== 'default')
                    .forEach((d) => {
                        if (seen.has(d.deviceId)) return;
                        seen.add(d.deviceId);
                        const opt = document.createElement('option');
                        opt.value = d.deviceId;
                        opt.textContent = (d.label || '').trim() || d.deviceId;
                        audioOutputSelect.appendChild(opt);
                    });
            } catch {
                // Ignore enumeration errors
            }
        }
        if (currentSinkId && !seen.has(currentSinkId)) {
            const opt = document.createElement('option');
            opt.value = currentSinkId;
            opt.textContent = currentSinkLabel || t('focusSpeakerDefault');
            audioOutputSelect.appendChild(opt);
        }
        audioOutputSelect.value = currentSinkId;
        audioOutputSelect.disabled = !canRoute && audioOutputSelect.options.length <= 1;
    };

    const syncControls = () => {
        store.syncSoundToggleUI?.();
        document.querySelectorAll('[data-lang-choice]').forEach((btn) => {
            const active = btn.dataset.langChoice === state.lang;
            btn.classList.toggle('active', active);
            btn.setAttribute('aria-pressed', String(active));
        });
        if (goalInput && goalInput !== document.activeElement) {
            goalInput.value = String(state.dailyGoalHours || 4);
        }
        refreshAudioOutput();
        if (lastFeedback && feedbackEl && !feedbackEl.classList.contains('hidden')) {
            feedbackEl.textContent = t(lastFeedback.key, lastFeedback.vars);
        }
    };

    btnSoundToggle?.addEventListener('click', () => {
        const next = !store.isUiSoundEnabled?.();
        store.setUiSoundEnabled?.(next);
        if (next) {
            try {
                const Ctx = window.AudioContext || window.webkitAudioContext;
                if (Ctx) {
                    const ctx = new Ctx();
                    const osc = ctx.createOscillator();
                    const g = ctx.createGain();
                    osc.type = 'triangle';
                    osc.frequency.setValueAtTime(540, ctx.currentTime);
                    osc.frequency.exponentialRampToValueAtTime(220, ctx.currentTime + 0.045);
                    g.gain.setValueAtTime(0.08, ctx.currentTime);
                    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.055);
                    osc.connect(g).connect(ctx.destination);
                    osc.start();
                    osc.stop(ctx.currentTime + 0.06);
                    setTimeout(() => ctx.close?.().catch(() => {}), 140);
                }
            } catch { /* facultatif */ }
        }
    });

    btnOpen?.addEventListener('click', () => {
        clearFeedback();
        syncControls();
        WorkApp.cloudSync?.prewarm?.();
        WorkApp.cloudSync?.refreshUI?.();
        if (typeof modal.showModal === 'function') {
            modal.showModal();
            modal.querySelector('.modal-card')?.focus({ preventScroll: true });
        } else {
            modal.setAttribute('open', '');
        }
    });

    btnClose?.addEventListener('click', () => {
        if (typeof modal.close === 'function') {
            modal.close();
        } else {
            modal.removeAttribute('open');
            WorkApp.cloudSync?.clearRecoveryKeyDisplay?.();
        }
    });

    modal?.addEventListener('close', () => {
        WorkApp.cloudSync?.clearRecoveryKeyDisplay?.();
    });

    // Fallback Safari pour closedby="any"
    if (modal && !('closedBy' in HTMLDialogElement.prototype)) {
        const outside = (e) => {
            const r = modal.getBoundingClientRect();
            return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
        };
        let pressedOutside = false;
        modal.addEventListener('pointerdown', (e) => {
            pressedOutside = outside(e);
        });
        modal.addEventListener('pointerup', (e) => {
            if (pressedOutside && outside(e)) modal.close();
        });
    }

    document.querySelectorAll('[data-lang-choice]').forEach((btn) => {
        btn.addEventListener('click', () => {
            store.setLanguage(btn.dataset.langChoice);
            syncControls();
        });
    });

    goalInput?.addEventListener('change', () => {
        const ok = store.setDailyGoalHours(goalInput.value);
        if (ok) {
            goalInput.value = String(state.dailyGoalHours);
        } else {
            goalInput.value = String(state.dailyGoalHours || 4);
        }
    });

    audioOutputSelect?.addEventListener('change', () => {
        const val = audioOutputSelect.value || '';
        const selectedOpt = audioOutputSelect.options[audioOutputSelect.selectedIndex];
        const label = val ? (selectedOpt?.textContent || '') : '';
        WorkApp.focusGuard?.setSpeakerSink?.(val, label);
    });

    btnPickSpeaker?.addEventListener('click', () => {
        WorkApp.focusGuard?.pickSpeaker?.();
    });

    btnTestSpeaker?.addEventListener('click', () => {
        WorkApp.focusGuard?.testAlarm?.();
    });

    btnExport?.addEventListener('click', async () => {
        const payload = await store.buildFullBackupAsync();
        const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `focusboard-backup-${getTodayKey()}.json`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    });

    const MAX_JSON_BYTES = 200 * 1024 * 1024; // 200 MB import guard

    importInput?.addEventListener('change', (e) => {
        const file = e.target.files?.[0];
        importInput.value = '';
        if (!file) return;

        if (file.size > MAX_JSON_BYTES) {
            showFeedback('importErrTooLarge', 'error');
            return;
        }

        const reader = new FileReader();
        reader.onload = async (ev) => {
            try {
                const parsed = JSON.parse(String(ev.target.result || ''));
                const res = await store.restoreFullBackupAsync(parsed);
                if (!res.ok) {
                    showFeedback(res.errorKey, 'error');
                    return;
                }
                syncControls();
                showFeedback('importSuccess', 'success', {
                    notes: res.notesCount,
                    media: res.mediaCount,
                    days: res.daysCount
                });
            } catch {
                showFeedback('importErrParse', 'error');
            }
        };
        reader.onerror = () => {
            showFeedback('importErrRead', 'error');
        };
        reader.readAsText(file);
    });

    WorkApp.settings = {
        refreshLanguage() {
            syncControls();
        },
        refreshAudioOutput() {
            refreshAudioOutput();
        }
    };

    // Applique la langue sauvegardée sur toute l'interface une fois tous les modules chargés
    i18n?.applyAll();
    syncControls();
})();
