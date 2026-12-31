(() => {
    const { store, i18n } = WorkApp;
    const t = (key, vars) => (i18n ? i18n.t(key, vars) : key);

    const cardEl = document.getElementById('focus-guard-card');
    if (!cardEl) return;

    const modeButtons = cardEl.querySelectorAll('[data-focus-choice]');
    const panelEl = document.getElementById('focus-guard-panel');
    const sliderEl = document.getElementById('focus-interval-slider');
    const intervalValueEl = document.getElementById('focus-interval-value');
    const nextCheckinEl = document.getElementById('focus-next-checkin');
    const leavesBadgeEl = document.getElementById('focus-leaves-badge');
    const notifRowEl = document.getElementById('focus-notif-row');
    const btnNotifPerm = document.getElementById('btn-focus-notif-perm');
    const notifNoticeEl = document.getElementById('focus-notif-notice');
    const hardPanelEl = document.getElementById('focus-hard-panel');
    const warningBoxEl = document.getElementById('focus-warning-box');
    const chkDualScreen = document.getElementById('chk-focus-dual-screen');
    const screenModeNoteEl = document.getElementById('focus-screen-mode-note');
    const superPanelEl = document.getElementById('focus-super-panel');
    const superOptionsEl = document.getElementById('focus-super-options');
    const cctvSidebarSlot = document.getElementById('cctv-sidebar-slot');
    const cctvShellEl = document.getElementById('cctv-shell');
    const cctvScreenEl = document.getElementById('cctv-screen');
    const cctvTimestampEl = document.getElementById('cctv-timestamp');
    const cctvCountdownEl = document.getElementById('cctv-countdown-chip');
    const cctvExpandModal = document.getElementById('cctv-expand-modal');
    const cctvModalSlot = document.getElementById('cctv-modal-slot');
    const btnCloseCctv = document.getElementById('btn-close-cctv');
    const btnCctvCompact = document.getElementById('btn-cctv-compact');
    const superCanvasEl = document.getElementById('focus-super-canvas');
    const superVideoEl = document.getElementById('focus-super-video');
    const superStatusEl = document.getElementById('focus-super-status');
    const btnSuperCam = document.getElementById('btn-focus-super-cam');
    const cctvCalcBarEl = document.getElementById('cctv-calc-bar');
    const btnCalcQuick = document.getElementById('btn-focus-calc-quick');
    const cctvCalcConfirmEl = document.getElementById('cctv-calc-confirm');
    const btnCalcConfirmYes = document.getElementById('btn-focus-calc-confirm-yes');
    const btnCalcConfirmNo = document.getElementById('btn-focus-calc-confirm-no');
    const btnCalcCalib = document.getElementById('btn-focus-calc-calib');
    const btnCalcClear = document.getElementById('btn-focus-calc-clear');
    const calcNoteEl = document.getElementById('focus-calc-note');
    const chkAllowPaper = document.getElementById('chk-focus-allow-paper');
    const speakerNameEl = document.getElementById('focus-speaker-name');
    const btnPickSpeaker = document.getElementById('btn-focus-pick-speaker');
    const btnTestAlarm = document.getElementById('btn-focus-test-alarm');
    const speakerNoteEl = document.getElementById('focus-speaker-note');
    const checkinBannerEl = document.getElementById('focus-checkin-banner');
    const btnCheckinAck = document.getElementById('btn-focus-checkin-ack');
    const hardAlertEl = document.getElementById('focus-hard-alert');
    const hardAlertTextEl = document.getElementById('focus-hard-alert-text');
    const btnHardAction = document.getElementById('btn-focus-hard-action');

    const unlockModal = document.getElementById('focus-unlock-modal');
    const unlockTitleEl = document.getElementById('focus-unlock-title');
    const unlockSubEl = document.getElementById('focus-unlock-sub');
    const unlockExprEl = document.getElementById('focus-unlock-expr');
    const unlockInputEl = document.getElementById('focus-unlock-input');
    const unlockErrorEl = document.getElementById('focus-unlock-error');
    const unlockStep2El = document.getElementById('focus-unlock-step2-label');
    const btnUnlockHold = document.getElementById('btn-focus-unlock-hold');
    const unlockHoldFillEl = document.getElementById('focus-unlock-hold-fill');
    const unlockHoldTextEl = document.getElementById('focus-unlock-hold-text');
    const btnUnlockCancel = document.getElementById('btn-focus-unlock-cancel');

    const exitOverlayEl = document.getElementById('focus-exit-overlay');
    const exitFlipMmEl = document.getElementById('exit-flip-mm');
    const exitFlipSsEl = document.getElementById('exit-flip-ss');
    const exitClockEl = document.getElementById('focus-exit-clock');
    const exitDescEl = document.getElementById('focus-exit-desc');
    const btnExitStay = document.getElementById('btn-focus-exit-stay');
    const btnExitGiveUp = document.getElementById('btn-focus-exit-giveup');

    const prefs = store.state.focusGuard || {
        mode: 'off',
        intervalMinutes: 5,
        sinkId: '',
        sinkLabel: '',
        dualScreen: false,
        allowPaper: true,
        camCompact: true,
        calcSignature: null
    };
    let mode = prefs.mode || 'off';
    let intervalMinutes = prefs.intervalMinutes || 5;
    let sinkId = prefs.sinkId || '';
    let sinkLabel = prefs.sinkLabel || '';
    let dualScreen = Boolean(prefs.dualScreen);
    let allowPaper = prefs.allowPaper !== false;
    // Always start CCTV as its compact strip on load; expands on click.
    let camCompact = true;
    let calcSignature = prefs.calcSignature || null;

    if (chkDualScreen) chkDualScreen.checked = dualScreen;
    if (chkAllowPaper) chkAllowPaper.checked = allowPaper;

    const isHardLike = (m = mode) => m === 'hard' || m === 'superhard';
    let timerWorking = Boolean(WorkApp.timer?.isWorkRunning?.());
    const isArmed = () => mode !== 'off' && timerWorking;

    // Unlock friction gate state
    let pendingUnlockAction = null;
    let unlockKind = 'pause';
    let unlockAnswer = 0;
    let unlockHoldMs = 5000;
    let unlockHoldStart = 0;
    let unlockHoldIntervalId = null;

    let nextCheckinAt = 0;
    let checkinTickId = null;

    // Window blur / Mission Control focus-loss grace state (Safari & single-screen)
    const BLUR_GRACE_MS = 3000;
    let blurLostSince = 0;
    let focusPollIntervalId = null;

    let isHardAlarming = false;
    let hardReturnedNotice = false;
    let leaveCount = 0;
    let barrageIntervalId = null;
    let barrageBurstTimeoutId = null;
    let titleFlashIntervalId = null;
    let titleFlashOn = false;
    let notifSeq = 0;
    let activeNotifs = [];
    let speakerFeedbackKey = '';
    let speakerFeedbackVars = null;
    let calcFeedbackKey = '';

    // Web Audio + local Web Speech TTS state for Hard/Super Hard continuous siren & voice cycle
    let alarmCtx = null;
    let keepAliveOsc = null;
    let keepAliveGain = null;
    let sirenNodes = null;
    let testTimeoutId = null;
    let sinkAudioEl = null;
    let sinkDestNode = null;
    let alertCycleActive = false;
    let alertCycleToken = 0;
    let alertCycleTimerId = null;
    let alertTtsFallbackId = null;
    let alertCycleReason = 'leave';
    let lastTtsPhraseIdx = -1;
    let cachedTtsVoices = [];
    let ttsPrimed = false;

    const TTS_PHRASES = [
        { lang: 'fr-FR', phoneOnly: true, text: 'Pose ce téléphone tout de suite et retourne travailler !' },
        { lang: 'fr-FR', phoneOnly: true, text: 'Hé ! Lâche ton téléphone, ton cours ne va pas s’apprendre tout seul !' },
        { lang: 'fr-FR', phoneOnly: false, text: 'Allez, on se remet au travail immédiatement !' },
        { lang: 'fr-FR', phoneOnly: false, text: 'Qu’est-ce que tu fais ? Retourne bosser maintenant !' },
        { lang: 'fr-FR', phoneOnly: false, text: 'Concentre-toi ! Fin de la récréation, remets-toi au boulot !' },
        { lang: 'fr-FR', phoneOnly: false, text: 'Reviens sur ton travail tout de suite, tu perds ton temps !' },
        { lang: 'en-US', phoneOnly: true, text: 'Put that phone down right now and get back to work!' },
        { lang: 'en-US', phoneOnly: true, text: 'Hey! Drop the phone and get back to studying!' },
        { lang: 'en-US', phoneOnly: false, text: 'Focus up! Stop slacking and get back to work immediately!' },
        { lang: 'en-US', phoneOnly: false, text: 'What are you doing? Get back to your desk and work!' },
        { lang: 'en-US', phoneOnly: false, text: 'Break is over. Get back to work right now!' },
        { lang: 'en-US', phoneOnly: false, text: 'No distractions. Get back to studying right now!' }
    ];

    // Super Hard 100% client-side AI analyzer state (RF-DETR Nano DINOv2 ONNX + MediaPipe FaceLandmarker)
    const ORT_WEB_URL = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.21.0/dist/ort.min.mjs';
    const ORT_WASM_DIR = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.21.0/dist/';
    const RFDETR_ONNX_URL = 'https://huggingface.co/onnx-community/rfdetr_nano-ONNX/resolve/main/onnx/model_q4f16.onnx';
    const RFDETR_INPUT_SIZE = 384;
    const IMAGENET_MEAN = [0.485, 0.456, 0.406];
    const IMAGENET_STD = [0.229, 0.224, 0.225];
    const YOLO26N_ONNX_URL = 'https://huggingface.co/onnx-community/yolo26n-ONNX/resolve/main/onnx/model.onnx';
    const YOLO_INPUT_SIZE = 640;

    const MEDIAPIPE_BUNDLE_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/vision_bundle.mjs';
    const MEDIAPIPE_WASM_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/wasm';
    const MODEL_OBJECT_URL = 'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite2/float16/1/efficientdet_lite2.tflite';
    const MODEL_OBJECT_FALLBACK_URL = 'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite';
    const MODEL_FACE_URL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

    let aiLoadPromise = null;
    let ortModule = null;
    let onnxSession = null;
    let onnxModelKind = null; // 'rfdetr' | 'yolo26n'
    let onnxCanvas = null;
    let onnxBuffer = null;
    let onnxInFlight = false;
    let lastOnnxRes = null; // { phoneDet, personPresent, at }
    let aiObjectDetector = null;
    let aiFaceLandmarker = null;
    let aiReady = false;
    let aiFailed = false;
    let lastVideoTs = -1;

    // Offscreen canvas for local bounding-box color/luminance signature (calculator calibration)
    let sampleCanvas = null;
    let lastDetectedPhoneBox = null;
    let lastDetectedPhoneAt = 0;
    let phoneHitHistory = []; // rolling window of last 4 frames

    let camStream = null;
    let camActive = false;
    let autoResumeCamOnReturn = false;
    let crtAnimTimeoutId = null;
    let calcConfirmTimerId = null;
    let lastExitVariantIdx = -1;
    let superLoopId = null;
    let cctvClockIntervalId = null;
    let superStatusKey = 'focusSuperStatusIdle';
    let superStatusVars = null;
    let superStatusLevel = 'idle'; // 'idle' | 'working' | 'warn' | 'away'
    let superCountdownSec = null; // null | 0..10
    let superIsAwayAlerting = false;
    let superAlertReason = 'absent'; // 'phone' | 'gaze' | 'drowsy' | 'absent'
    let superBarrageIntervalId = null;
    let superLastInputAt = Date.now();

    // Calibration & distraction timers
    let poseCalibSamples = [];
    let basePose = null; // { yaw, pitch }
    let lastPhoneSeenAt = 0;
    let phoneSince = 0;
    let gazeAwaySince = 0;
    let drowsySince = 0;
    let absentSince = 0;

    const SUPER_PHONE_LIMIT_MS = 10000;     // >10s on phone -> alert
    const SUPER_PHONE_HOLD_MS = 2500;       // brief flicker smoothing while holding phone
    const SUPER_GAZE_LIMIT_MS = 10000;      // >10s looking away -> alert
    const SUPER_DROWSY_LIMIT_MS = 6000;     // >6s eyes closed -> alert
    const SUPER_ABSENT_LIMIT_MS = 10000;    // >10s no face -> alert
    const SUPER_NO_CAM_INACTIVE_MS = 60000; // 60s zero input when no camera -> alert

    const savePrefs = () => {
        store.setFocusGuardPrefs({
            mode,
            intervalMinutes,
            sinkId,
            sinkLabel,
            dualScreen,
            allowPaper,
            camCompact,
            calcSignature
        });
    };

    const supportsAudioCtxSinkId = () => Boolean(
        (window.AudioContext && 'setSinkId' in AudioContext.prototype) ||
        (window.webkitAudioContext && 'setSinkId' in window.webkitAudioContext.prototype)
    );

    const supportsMediaSinkId = () => Boolean(
        window.HTMLMediaElement && 'setSinkId' in HTMLMediaElement.prototype
    );

    const supportsSelectAudioOutput = () => Boolean(
        navigator.mediaDevices && typeof navigator.mediaDevices.selectAudioOutput === 'function'
    );

    const canRouteSpeaker = () => supportsSelectAudioOutput() && (supportsAudioCtxSinkId() || supportsMediaSinkId());

    const getNotifPermission = () => {
        if (typeof window.Notification !== 'function') return 'unsupported';
        try {
            return Notification.permission || 'default';
        } catch {
            return 'unsupported';
        }
    };

    const formatCountdown = (ms) => {
        const totalSec = Math.max(0, Math.ceil(ms / 1000));
        const mins = Math.floor(totalSec / 60);
        const secs = totalSec % 60;
        return `${mins}:${String(secs).padStart(2, '0')}`;
    };

    const updateCctvTimestamp = () => {
        if (!cctvTimestampEl) return;
        const d = new Date();
        const hh = String(d.getHours()).padStart(2, '0');
        const mm = String(d.getMinutes()).padStart(2, '0');
        const ss = String(d.getSeconds()).padStart(2, '0');
        cctvTimestampEl.textContent = `${hh}:${mm}:${ss}`;
    };

    const syncSliderVisual = () => {
        if (!sliderEl) return;
        sliderEl.value = String(intervalMinutes);
        sliderEl.style.setProperty('--attr-min', sliderEl.min || '5');
        sliderEl.style.setProperty('--attr-max', sliderEl.max || '10');
        sliderEl.style.setProperty('--control-value', String(intervalMinutes));
        const labelText = t('focusIntervalValue', { mins: intervalMinutes });
        sliderEl.setAttribute('aria-valuetext', labelText);
        if (intervalValueEl) intervalValueEl.textContent = labelText;
    };

    let notifSilentBlocked = false;

    const renderNotificationStatus = () => {
        if (!notifRowEl) return;
        if (mode === 'off') {
            notifRowEl.classList.add('hidden');
            return;
        }
        const perm = getNotifPermission();
        if (perm === 'granted') {
            notifSilentBlocked = false;
            notifRowEl.classList.add('hidden');
            return;
        }
        notifRowEl.classList.remove('hidden');
        if (perm === 'default') {
            btnNotifPerm?.classList.remove('hidden');
            notifNoticeEl?.classList.add('hidden');
        } else {
            btnNotifPerm?.classList.add('hidden');
            if (notifNoticeEl) {
                const isLocalNonHttps = window.location.protocol === 'http:' && window.location.hostname !== 'localhost';
                if (perm === 'denied') {
                    notifNoticeEl.textContent = (notifSilentBlocked || isLocalNonHttps)
                        ? t('focusNotifBlockedHttp')
                        : t('focusNotifBlocked');
                } else {
                    notifNoticeEl.textContent = t('focusNotifUnavailable');
                }
                notifNoticeEl.classList.remove('hidden');
            }
        }
    };

    const renderSpeakerUI = () => {
        if (speakerNameEl) {
            speakerNameEl.textContent = sinkLabel || t('focusSpeakerDefault');
        }
        const supported = canRouteSpeaker();
        if (btnPickSpeaker) {
            btnPickSpeaker.disabled = !supported;
            btnPickSpeaker.classList.toggle('hidden', !supported);
        }
        if (speakerNoteEl) {
            if (!supported) {
                speakerNoteEl.textContent = t('focusSpeakerUnsupported');
                speakerNoteEl.classList.remove('hidden');
            } else if (speakerFeedbackKey) {
                speakerNoteEl.textContent = t(speakerFeedbackKey, speakerFeedbackVars);
                speakerNoteEl.classList.remove('hidden');
            } else {
                speakerNoteEl.textContent = '';
                speakerNoteEl.classList.add('hidden');
            }
        }
    };

    const renderCalcUI = () => {
        if (btnCalcClear) {
            btnCalcClear.classList.toggle('hidden', !calcSignature);
        }
        if (calcNoteEl) {
            if (calcFeedbackKey) {
                calcNoteEl.textContent = t(calcFeedbackKey);
                calcNoteEl.classList.remove('hidden');
            } else if (calcSignature) {
                calcNoteEl.textContent = t('focusSuperCalcSaved');
                calcNoteEl.classList.remove('hidden');
            } else {
                calcNoteEl.textContent = '';
                calcNoteEl.classList.add('hidden');
            }
        }
        if (cctvCalcBarEl) {
            const showQuick = camActive && Boolean(phoneSince || (lastDetectedPhoneBox && (Date.now() - lastDetectedPhoneAt) < 5000));
            cctvCalcBarEl.classList.toggle('hidden', !showQuick);
            if (!showQuick) {
                clearTimeout(calcConfirmTimerId);
                cctvCalcConfirmEl?.classList.add('hidden');
                btnCalcQuick?.classList.remove('hidden');
            }
        }
    };

    const syncCassetteSlimMode = () => {
        const sidebar = document.querySelector('.sidebar');
        const playerCard = document.getElementById('player-card');
        if (!sidebar || !playerCard) return;

        const isSuper = mode === 'superhard';
        const isExpandedInSidebar = isSuper && !camCompact && !Boolean(cctvExpandModal?.open);

        sidebar.classList.toggle('is-cctv-expanded', isExpandedInSidebar);
        sidebar.classList.remove('is-cctv-tight');
        playerCard.classList.remove('is-slim');

        if (!isExpandedInSidebar) return;

        // Only shrink the cassette to its slim bottom bar if the sidebar
        // would otherwise overflow vertically with both big cam and big cassette.
        if (sidebar.scrollHeight > sidebar.clientHeight + 4) {
            sidebar.classList.add('is-cctv-tight');
            playerCard.classList.add('is-slim');
        }
    };

    const renderSuperUI = () => {
        if (!superPanelEl) return;
        const isSuper = mode === 'superhard';
        superPanelEl.classList.toggle('hidden', !isSuper);
        superOptionsEl?.classList.toggle('hidden', !isSuper);

        if (cctvShellEl) {
            const isExpanded = Boolean(cctvExpandModal?.open);
            cctvShellEl.classList.toggle('is-compact', camCompact && !isExpanded);
            cctvShellEl.classList.toggle('is-cam-live', camActive);
            let shellState = 'idle';
            if (superStatusLevel === 'away' || superIsAwayAlerting) shellState = 'alert';
            else if (superStatusLevel === 'warn') shellState = 'warn';
            else if (superStatusLevel === 'working') shellState = 'working';
            cctvShellEl.dataset.cctvState = shellState;
        }
        syncCassetteSlimMode();
        if (btnCctvCompact) {
            btnCctvCompact.setAttribute('aria-pressed', String(camCompact));
            const label = t(camCompact ? 'focusSuperExpandCompactBtn' : 'focusSuperCompactBtn');
            btnCctvCompact.title = label;
            btnCctvCompact.setAttribute('aria-label', label);
            btnCctvCompact.querySelector('.icon-cctv-min')?.classList.toggle('hidden', camCompact);
            btnCctvCompact.querySelector('.icon-cctv-max')?.classList.toggle('hidden', !camCompact);
        }

        if (superStatusEl) {
            const key = (!timerWorking && camActive && superStatusKey === 'focusSuperStatusWorking')
                ? 'focusSuperStatusPaused'
                : superStatusKey;
            superStatusEl.textContent = t(key, superStatusVars);
            superStatusEl.classList.toggle('is-working', superStatusLevel === 'working' && timerWorking);
            superStatusEl.classList.toggle('is-warn', superStatusLevel === 'warn');
            superStatusEl.classList.toggle('is-away', superStatusLevel === 'away');
        }
        if (cctvCountdownEl) {
            if (superCountdownSec !== null && timerWorking) {
                cctvCountdownEl.textContent = String(Math.max(0, superCountdownSec)).padStart(2, '0');
                cctvCountdownEl.classList.remove('hidden');
            } else {
                cctvCountdownEl.classList.add('hidden');
            }
        }
        if (btnSuperCam) {
            btnSuperCam.setAttribute('aria-checked', String(camActive));
            const label = t(camActive ? 'focusSuperCamStop' : 'focusSuperCamStart');
            btnSuperCam.setAttribute('aria-label', label);
            btnSuperCam.title = label;
        }
        renderCalcUI();
    };

    const setSuperStatus = (key, level = 'idle', vars = null, countdownSec = null) => {
        superStatusKey = key;
        superStatusLevel = level;
        superStatusVars = vars;
        superCountdownSec = countdownSec;
        renderSuperUI();
    };

    const renderHardAlertUI = () => {
        if (!hardAlertEl || !hardAlertTextEl || !btnHardAction) return;
        if (isHardAlarming) {
            hardAlertTextEl.textContent = t('focusHardAlarmActive');
            btnHardAction.textContent = t('focusHardStopBtn');
            hardAlertEl.classList.remove('hidden');
        } else if (superIsAwayAlerting && mode === 'superhard') {
            hardAlertTextEl.textContent = t('focusSuperAlertActive');
            btnHardAction.textContent = t('focusHardDismissBtn');
            hardAlertEl.classList.remove('hidden');
        } else if (hardReturnedNotice && isHardLike()) {
            hardAlertTextEl.textContent = t('focusHardReturned', { count: leaveCount });
            btnHardAction.textContent = t('focusHardDismissBtn');
            hardAlertEl.classList.remove('hidden');
        } else {
            hardAlertEl.classList.add('hidden');
        }
    };

    const renderLeavesBadge = () => {
        if (!leavesBadgeEl) return;
        if (isHardLike() && leaveCount > 0) {
            leavesBadgeEl.textContent = t('focusHardLeavesCount', { count: leaveCount });
            leavesBadgeEl.classList.remove('hidden');
        } else {
            leavesBadgeEl.classList.add('hidden');
        }
    };

    const renderCountdown = () => {
        if (!nextCheckinEl) return;
        if (mode === 'off') {
            nextCheckinEl.textContent = '';
            return;
        }
        if (!timerWorking) {
            nextCheckinEl.textContent = t('focusPausedStatus');
            return;
        }
        if (blurLostSince && !dualScreen && isHardLike() && !isHardAlarming) {
            const rem = Math.max(1, Math.ceil((BLUR_GRACE_MS - (Date.now() - blurLostSince)) / 1000));
            nextCheckinEl.textContent = t('focusBlurGraceStatus', { sec: rem });
            return;
        }
        if (!nextCheckinAt) {
            nextCheckinEl.textContent = '';
            return;
        }
        const remaining = Math.max(0, nextCheckinAt - Date.now());
        nextCheckinEl.textContent = t('focusNextCheckin', { time: formatCountdown(remaining) });
    };

    const renderUI = () => {
        cardEl.dataset.focusMode = mode;
        cardEl.classList.toggle('is-alarming', isHardAlarming || superIsAwayAlerting);
        modeButtons.forEach((btn) => {
            const active = btn.dataset.focusChoice === mode;
            btn.classList.toggle('active', active);
            btn.setAttribute('aria-pressed', String(active));
        });
        panelEl?.classList.toggle('hidden', mode === 'off');
        hardPanelEl?.classList.toggle('hidden', !isHardLike());
        cardEl.classList.toggle('is-details-open', Boolean(hardPanelEl?.open));
        if (warningBoxEl) {
            warningBoxEl.textContent = mode === 'superhard'
                ? t('focusWarningSuperHard')
                : t('focusWarningHard');
        }
        if (screenModeNoteEl) {
            screenModeNoteEl.textContent = dualScreen
                ? t('focusDualScreenNote')
                : t('focusSingleScreenNote');
        }
        if (chkDualScreen) chkDualScreen.checked = dualScreen;
        if (chkAllowPaper) chkAllowPaper.checked = allowPaper;
        syncSliderVisual();
        renderNotificationStatus();
        renderSuperUI();
        renderSpeakerUI();
        renderLeavesBadge();
        renderHardAlertUI();
        renderCountdown();
    };

    // --- Lightbox expand/collapse for CAM 01 (reparents live DOM node without restarting camera) ---
    const openCctvExpanded = () => {
        if (!cctvExpandModal || !cctvModalSlot || !cctvShellEl) return;
        if (!camActive) {
            startSuperCamera();
            return;
        }
        if (cctvExpandModal.open) return;
        cctvShellEl.classList.remove('is-compact');
        cctvModalSlot.appendChild(cctvShellEl);
        if (typeof cctvExpandModal.showModal === 'function') {
            cctvExpandModal.showModal();
        } else {
            cctvExpandModal.setAttribute('open', '');
        }
    };

    const restoreCctvToSidebar = () => {
        if (cctvSidebarSlot && cctvShellEl && cctvShellEl.parentElement !== cctvSidebarSlot) {
            cctvSidebarSlot.appendChild(cctvShellEl);
        }
        renderSuperUI();
    };

    const closeCctvExpanded = () => {
        restoreCctvToSidebar();
        if (cctvExpandModal?.open && typeof cctvExpandModal.close === 'function') {
            cctvExpandModal.close();
        } else {
            cctvExpandModal?.removeAttribute('open');
        }
    };

    cctvShellEl?.addEventListener('click', (e) => {
        if (!camCompact || cctvExpandModal?.open) return;
        if (e.target.closest('#btn-focus-super-cam, #btn-cctv-compact')) return;
        e.stopPropagation();
        camCompact = false;
        savePrefs();
        renderSuperUI();
    });
    cctvScreenEl?.addEventListener('click', (e) => {
        if (e.target.closest('button')) return;
        if (cctvExpandModal?.open) return;
        if (camCompact) {
            camCompact = false;
            savePrefs();
            renderSuperUI();
            return;
        }
        openCctvExpanded();
    });
    cctvScreenEl?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.code === 'Space') {
            e.preventDefault();
            if (camCompact) {
                camCompact = false;
                savePrefs();
                renderSuperUI();
            } else if (!cctvExpandModal?.open) {
                openCctvExpanded();
            }
        }
    });
    btnCloseCctv?.addEventListener('click', closeCctvExpanded);
    btnCctvCompact?.addEventListener('click', (e) => {
        e.stopPropagation();
        camCompact = !camCompact;
        savePrefs();
        renderSuperUI();
    });
    cctvExpandModal?.addEventListener('close', restoreCctvToSidebar);

    hardPanelEl?.addEventListener('toggle', () => {
        cardEl.classList.toggle('is-details-open', Boolean(hardPanelEl.open));
        syncCassetteSlimMode();
    });

    const sidebarElForResize = document.querySelector('.sidebar');
    if (sidebarElForResize && typeof ResizeObserver === 'function') {
        const ro = new ResizeObserver(() => syncCassetteSlimMode());
        ro.observe(sidebarElForResize);
    }
    const playlistElForResize = document.getElementById('playlist-container');
    if (playlistElForResize && typeof MutationObserver === 'function') {
        const mo = new MutationObserver(() => requestAnimationFrame(syncCassetteSlimMode));
        mo.observe(playlistElForResize, { childList: true });
    }

    // Safari fallback for closedby="any" on cctvExpandModal
    if (cctvExpandModal && !('closedBy' in HTMLDialogElement.prototype)) {
        const outside = (e) => {
            const r = cctvExpandModal.getBoundingClientRect();
            return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
        };
        let pressedOutside = false;
        cctvExpandModal.addEventListener('pointerdown', (e) => {
            pressedOutside = outside(e);
        });
        cctvExpandModal.addEventListener('pointerup', (e) => {
            if (pressedOutside && outside(e)) closeCctvExpanded();
        });
    }

    const closeTrackedNotifs = () => {
        activeNotifs.forEach((n) => {
            try {
                n.close?.();
            } catch {
                // Ignore
            }
        });
        activeNotifs = [];
    };

    const sendNotification = (title, body, opts = {}) => {
        if (getNotifPermission() !== 'granted') return null;
        const notifOpts = {
            body,
            icon: 'apple-touch-icon.png',
            silent: false
        };
        if (opts.tag) notifOpts.tag = opts.tag;
        if (opts.requireInteraction) notifOpts.requireInteraction = true;

        let notif = null;
        try {
            notif = new Notification(title, notifOpts);
        } catch {
            try {
                notif = new Notification(title, { body });
            } catch {
                return null;
            }
        }
        if (notif) {
            notif.onclick = () => {
                try {
                    window.focus();
                    notif.close();
                } catch {
                    // Ignore focus errors
                }
            };
            if (opts.track) {
                activeNotifs.push(notif);
                if (activeNotifs.length > 20) {
                    const oldest = activeNotifs.shift();
                    try {
                        oldest?.close?.();
                    } catch {
                        // Ignore
                    }
                }
            }
        }
        return notif;
    };

    const requestNotifPermission = async () => {
        if (getNotifPermission() !== 'default') {
            renderNotificationStatus();
            return getNotifPermission();
        }
        const t0 = performance.now();
        try {
            const result = await new Promise((resolve, reject) => {
                let settled = false;
                const finish = (val) => {
                    if (settled) return;
                    settled = true;
                    resolve(val);
                };
                try {
                    const maybePromise = Notification.requestPermission(finish);
                    if (maybePromise && typeof maybePromise.then === 'function') {
                        maybePromise.then(finish, reject);
                    }
                } catch (err) {
                    reject(err);
                }
            });
            notifSilentBlocked = result === 'denied' && (performance.now() - t0) < 180;
            renderNotificationStatus();
            return result;
        } catch {
            notifSilentBlocked = (performance.now() - t0) < 180;
            renderNotificationStatus();
            return getNotifPermission();
        }
    };

    // --- Audio Engine (Soft chime + Hard klaxon/siren with sinkId routing) ---
    const applySinkToContext = async (ctx, targetSinkId) => {
        if (!ctx || !targetSinkId) return true;
        if (typeof ctx.setSinkId === 'function') {
            try {
                await ctx.setSinkId(targetSinkId);
                return true;
            } catch {
                return false;
            }
        }
        if (supportsMediaSinkId() && sinkAudioEl && typeof sinkAudioEl.setSinkId === 'function') {
            try {
                await sinkAudioEl.setSinkId(targetSinkId);
                return true;
            } catch {
                return false;
            }
        }
        return false;
    };

    const ensureAlarmContext = () => {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return null;
        if (!alarmCtx || alarmCtx.state === 'closed') {
            alarmCtx = new AudioCtx();
            sinkDestNode = null;
            if (!supportsAudioCtxSinkId() && supportsMediaSinkId() && typeof alarmCtx.createMediaStreamDestination === 'function') {
                sinkDestNode = alarmCtx.createMediaStreamDestination();
                if (!sinkAudioEl) {
                    sinkAudioEl = document.createElement('audio');
                    sinkAudioEl.autoplay = true;
                }
                sinkAudioEl.srcObject = sinkDestNode.stream;
            }
        }
        if (alarmCtx.state === 'suspended') {
            alarmCtx.resume().catch(() => {});
        }
        if (sinkId) {
            applySinkToContext(alarmCtx, sinkId);
        }
        return alarmCtx;
    };

    const getAlarmOutputNode = (ctx) => {
        if (sinkId && !supportsAudioCtxSinkId() && sinkDestNode) {
            sinkAudioEl?.play?.().catch(() => {});
            return sinkDestNode;
        }
        return ctx.destination;
    };

    const startKeepAlive = () => {
        try {
            const ctx = ensureAlarmContext();
            if (!ctx || keepAliveOsc) return;
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.frequency.setValueAtTime(1, ctx.currentTime);
            gain.gain.setValueAtTime(0, ctx.currentTime);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start();
            keepAliveOsc = osc;
            keepAliveGain = gain;
        } catch {
            // Audio unavailable
        }
    };

    const stopKeepAlive = () => {
        try {
            keepAliveOsc?.stop();
            keepAliveOsc?.disconnect();
            keepAliveGain?.disconnect();
        } catch {
            // Already stopped
        }
        keepAliveOsc = null;
        keepAliveGain = null;
    };

    const playSoftCheckinChime = () => {
        if (isHardAlarming) return;
        try {
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (!AudioCtx) return;
            const ctx = new AudioCtx();
            const now = ctx.currentTime;
            [523.25, 659.25].forEach((freq, idx) => {
                const osc = ctx.createOscillator();
                const gain = ctx.createGain();
                osc.type = 'sine';
                const t0 = now + idx * 0.16;
                osc.frequency.setValueAtTime(freq, t0);
                gain.gain.setValueAtTime(0.0001, t0);
                gain.gain.exponentialRampToValueAtTime(0.05, t0 + 0.05);
                gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.55);
                osc.connect(gain);
                gain.connect(ctx.destination);
                osc.start(t0);
                osc.stop(t0 + 0.6);
            });
            setTimeout(() => {
                ctx.close?.().catch(() => {});
            }, 1200);
        } catch {
            // Audio blocked
        }
    };

    const stopSiren = () => {
        clearTimeout(testTimeoutId);
        testTimeoutId = null;
        if (!sirenNodes) return;
        const nodes = sirenNodes;
        sirenNodes = null;
        try {
            const now = alarmCtx ? alarmCtx.currentTime : 0;
            if (nodes.masterGain && alarmCtx) {
                nodes.masterGain.gain.cancelScheduledValues(now);
                nodes.masterGain.gain.setTargetAtTime(0.0001, now, 0.02);
            }
            setTimeout(() => {
                nodes.oscillators.forEach((o) => {
                    try {
                        o.stop();
                        o.disconnect();
                    } catch {
                        // Ignore
                    }
                });
                nodes.extras.forEach((n) => {
                    try {
                        n.disconnect();
                    } catch {
                        // Ignore
                    }
                });
            }, 80);
        } catch {
            // Ignore cleanup errors
        }
    };

    const startSiren = (testDurationMs = 0) => {
        stopSiren();
        try {
            const ctx = ensureAlarmContext();
            if (!ctx) return;
            if (ctx.state === 'suspended') {
                ctx.resume().catch(() => {});
            }
            const now = ctx.currentTime;
            const output = getAlarmOutputNode(ctx);

            const compressor = ctx.createDynamicsCompressor();
            compressor.threshold.setValueAtTime(-12, now);
            compressor.knee.setValueAtTime(6, now);
            compressor.ratio.setValueAtTime(12, now);
            compressor.attack.setValueAtTime(0.003, now);
            compressor.release.setValueAtTime(0.08, now);

            // Smooth continuous volume (no choppy square-wave pulsing)
            const masterGain = ctx.createGain();
            masterGain.gain.setValueAtTime(0.001, now);
            masterGain.gain.linearRampToValueAtTime(0.88, now + 0.045);

            // Continuous smooth pitch sweep LFO (wailing siren, never stuttering)
            const pitchLfo = ctx.createOscillator();
            pitchLfo.type = 'sine';
            pitchLfo.frequency.setValueAtTime(1.35, now);
            const pitchDepth1 = ctx.createGain();
            pitchDepth1.gain.setValueAtTime(280, now);
            const pitchDepth2 = ctx.createGain();
            pitchDepth2.gain.setValueAtTime(340, now);

            const osc1 = ctx.createOscillator();
            osc1.type = 'sawtooth';
            osc1.frequency.setValueAtTime(880, now);

            const osc2 = ctx.createOscillator();
            osc2.type = 'triangle';
            osc2.frequency.setValueAtTime(1120, now);
            const osc2Gain = ctx.createGain();
            osc2Gain.gain.setValueAtTime(0.75, now);

            const osc3 = ctx.createOscillator();
            osc3.type = 'sine';
            osc3.frequency.setValueAtTime(1760, now);
            const osc3Gain = ctx.createGain();
            osc3Gain.gain.setValueAtTime(0.28, now);

            pitchLfo.connect(pitchDepth1);
            pitchDepth1.connect(osc1.frequency);
            pitchLfo.connect(pitchDepth2);
            pitchDepth2.connect(osc2.frequency);

            osc1.connect(compressor);
            osc2.connect(osc2Gain);
            osc2Gain.connect(compressor);
            osc3.connect(osc3Gain);
            osc3Gain.connect(compressor);

            compressor.connect(masterGain);
            masterGain.connect(output);

            osc1.start(now);
            osc2.start(now);
            osc3.start(now);
            pitchLfo.start(now);

            sirenNodes = {
                masterGain,
                oscillators: [osc1, osc2, osc3, pitchLfo],
                extras: [pitchDepth1, pitchDepth2, osc2Gain, osc3Gain, compressor, masterGain]
            };

            if (testDurationMs > 0) {
                testTimeoutId = setTimeout(() => {
                    stopSiren();
                }, testDurationMs);
            }
        } catch {
            // Audio unavailable
        }
    };

    // --- 100% Local Web Speech TTS + Alternating Continuous Siren Cycle ---
    const refreshTtsVoices = () => {
        if (!('speechSynthesis' in window) || typeof window.speechSynthesis.getVoices !== 'function') return [];
        try {
            const list = window.speechSynthesis.getVoices();
            if (Array.isArray(list) && list.length > 0) {
                cachedTtsVoices = list;
            }
        } catch {
            // Ignore
        }
        return cachedTtsVoices;
    };

    if ('speechSynthesis' in window) {
        refreshTtsVoices();
        try {
            window.speechSynthesis.addEventListener?.('voiceschanged', refreshTtsVoices);
        } catch {
            // Ignore
        }
    }

    const pickTtsVoice = (langCode) => {
        const voices = refreshTtsVoices();
        if (!voices.length) return null;
        const prefix = String(langCode || 'fr').slice(0, 2).toLowerCase();
        const matching = voices.filter(v => String(v.lang || '').toLowerCase().startsWith(prefix));
        if (!matching.length) return null;
        const preferredNames = prefix === 'fr'
            ? ['thomas', 'nicolas', 'daniel', 'eddy', 'reed', 'google français', 'aurelie', 'amélie', 'amelie']
            : ['daniel', 'alex', 'aaron', 'arthur', 'oliver', 'fred', 'google uk english male', 'google us english', 'samantha'];
        for (const pref of preferredNames) {
            const hit = matching.find(v => String(v.name || '').toLowerCase().includes(pref));
            if (hit) return hit;
        }
        const localHit = matching.find(v => v.localService);
        return localHit || matching[0];
    };

    const pickRandomTtsPhrase = (reason) => {
        const siteLang = i18n?.getLang?.() === 'en' ? 'en' : 'fr';
        const pool = TTS_PHRASES.map((p, idx) => ({ ...p, idx }))
            .filter(p => p.lang.startsWith(siteLang) && (reason === 'phone' || !p.phoneOnly));
        if (!pool.length) {
            return siteLang === 'en'
                ? { lang: 'en-US', text: 'Get back to work right now!' }
                : { lang: 'fr-FR', text: 'Retourne travailler maintenant !' };
        }
        let choice = pool[Math.floor(Math.random() * pool.length)];
        if (pool.length > 1 && choice.idx === lastTtsPhraseIdx) {
            const pos = pool.findIndex(p => p.idx === choice.idx);
            choice = pool[(pos + 1) % pool.length];
        }
        lastTtsPhraseIdx = choice.idx;
        return choice;
    };

    const canSpeakTts = () => Boolean(
        typeof window.speechSynthesis === 'object' &&
        window.speechSynthesis &&
        typeof window.speechSynthesis.speak === 'function' &&
        typeof window.SpeechSynthesisUtterance === 'function'
    );

    const stopAlertCycle = () => {
        alertCycleActive = false;
        alertCycleToken += 1;
        clearTimeout(alertCycleTimerId);
        alertCycleTimerId = null;
        clearTimeout(alertTtsFallbackId);
        alertTtsFallbackId = null;
        stopSiren();
        if (canSpeakTts()) {
            try {
                window.speechSynthesis.cancel();
            } catch {
                // Ignore
            }
        }
    };

    const speakAlertPhrase = (reason, onDone, token) => {
        if (!canSpeakTts()) {
            onDone();
            return;
        }
        try {
            window.speechSynthesis.cancel();
            const phrase = pickRandomTtsPhrase(reason);
            const utter = new window.SpeechSynthesisUtterance(phrase.text);
            utter.lang = phrase.lang;
            utter.rate = 1.05;
            utter.pitch = 0.95;
            utter.volume = 1.0;
            const voice = pickTtsVoice(phrase.lang);
            if (voice) utter.voice = voice;

            let finished = false;
            const finish = () => {
                if (finished) return;
                finished = true;
                clearTimeout(alertTtsFallbackId);
                alertTtsFallbackId = null;
                if (token === alertCycleToken) {
                    onDone();
                }
            };
            utter.onend = finish;
            utter.onerror = finish;
            // Safety fallback if Safari/WebKit drops onend while in background
            alertTtsFallbackId = setTimeout(finish, 5200);
            window.speechSynthesis.speak(utter);
        } catch {
            onDone();
        }
    };

    const runAlertCycleStep = (token) => {
        if (!alertCycleActive || token !== alertCycleToken) return;
        // Phase 1: Continuous unbroken siren (~3.8s)
        startSiren(0);
        if (!canSpeakTts()) return;

        clearTimeout(alertCycleTimerId);
        alertCycleTimerId = setTimeout(() => {
            if (!alertCycleActive || token !== alertCycleToken) return;
            // Phase 2: Pause siren cleanly so TTS voice is crystal clear, then loop back to siren
            stopSiren();
            speakAlertPhrase(alertCycleReason, () => {
                if (!alertCycleActive || token !== alertCycleToken) return;
                alertCycleTimerId = setTimeout(() => {
                    runAlertCycleStep(token);
                }, 250);
            }, token);
        }, 3800);
    };

    const startAlertCycle = (reason = 'leave') => {
        alertCycleReason = reason;
        if (alertCycleActive) return;
        alertCycleActive = true;
        alertCycleToken += 1;
        runAlertCycleStep(alertCycleToken);
    };

    // --- Periodic Check-in Loop (Soft, Hard, Super Hard) ---
    const triggerCheckin = () => {
        sendNotification(
            t('focusCheckinNotifTitle'),
            t('focusCheckinNotifBody', { mins: intervalMinutes })
        );
        playSoftCheckinChime();
        checkinBannerEl?.classList.remove('hidden');
        nextCheckinAt = Date.now() + intervalMinutes * 60 * 1000;
        renderCountdown();
    };

    const startCheckinLoop = () => {
        clearInterval(checkinTickId);
        if (!isArmed()) {
            nextCheckinAt = 0;
            renderCountdown();
            return;
        }
        nextCheckinAt = Date.now() + intervalMinutes * 60 * 1000;
        renderCountdown();
        checkinTickId = setInterval(() => {
            if (!isArmed()) return;
            const now = Date.now();
            if (now >= nextCheckinAt) {
                triggerCheckin();
            } else {
                renderCountdown();
            }
        }, 1000);
    };

    const stopCheckinLoop = () => {
        clearInterval(checkinTickId);
        checkinTickId = null;
        nextCheckinAt = 0;
        checkinBannerEl?.classList.add('hidden');
        renderCountdown();
    };

    // --- Hard / Super Hard Page-Leave Alarm & Notification Barrage ---
    const restoreDocumentTitle = () => {
        if (WorkApp.timer?.refreshLanguage) {
            WorkApp.timer.refreshLanguage();
        } else {
            document.title = t('pageTitle');
        }
    };

    const fireBarrageNotification = (titlesKey, bodyKey) => {
        const rawTitles = t(titlesKey);
        const titles = rawTitles.split('|').map(s => s.trim()).filter(Boolean);
        const baseTitle = titles[notifSeq % Math.max(1, titles.length)] || '[ALERTE] FocusBoard';
        notifSeq += 1;
        sendNotification(`${baseTitle} (#${notifSeq})`, t(bodyKey), {
            requireInteraction: true,
            track: true
        });
    };

    const startHardAlarm = () => {
        if (isHardAlarming || !isHardLike() || !timerWorking) return;
        isHardAlarming = true;
        hardReturnedNotice = false;
        leaveCount += 1;
        renderUI();

        // Ensure the red exit poster is waiting on screen when the user returns
        showExitOverlay({ playSound: false });

        startAlertCycle('leave');

        fireBarrageNotification('focusHardNotifTitles', 'focusHardNotifBody');
        clearTimeout(barrageBurstTimeoutId);
        barrageBurstTimeoutId = setTimeout(() => {
            if (isHardAlarming) {
                fireBarrageNotification('focusHardNotifTitles', 'focusHardNotifBody');
            }
        }, 750);

        clearInterval(barrageIntervalId);
        barrageIntervalId = setInterval(() => {
            if (!isHardAlarming) return;
            fireBarrageNotification('focusHardNotifTitles', 'focusHardNotifBody');
        }, 1500);

        clearInterval(titleFlashIntervalId);
        titleFlashOn = true;
        document.title = t('focusHardTitleAlert');
        titleFlashIntervalId = setInterval(() => {
            if (!isHardAlarming) return;
            titleFlashOn = !titleFlashOn;
            if (titleFlashOn) {
                document.title = t('focusHardTitleAlert');
            } else {
                restoreDocumentTitle();
            }
        }, 900);
    };

    const stopHardAlarm = ({ returned = false } = {}) => {
        const wasAlarming = isHardAlarming;
        isHardAlarming = false;
        blurLostSince = 0;
        clearTimeout(barrageBurstTimeoutId);
        barrageBurstTimeoutId = null;
        clearInterval(barrageIntervalId);
        barrageIntervalId = null;
        clearInterval(titleFlashIntervalId);
        titleFlashIntervalId = null;
        if (!superIsAwayAlerting) {
            stopAlertCycle();
        }
        closeTrackedNotifs();
        if (wasAlarming) {
            restoreDocumentTitle();
        }
        if (returned && isHardLike()) {
            hardReturnedNotice = true;
        }
        renderUI();
    };

    // --- Window Focus Polling (Safari App-Switch & 3-Finger Mission Control) ---
    const evaluateWindowFocus = () => {
        if (!isHardLike() || !timerWorking) {
            blurLostSince = 0;
            return;
        }
        if (document.hidden) {
            blurLostSince = 0;
            if (!isHardAlarming) startHardAlarm();
            return;
        }
        if (dualScreen) {
            blurLostSince = 0;
            if (isHardAlarming) stopHardAlarm({ returned: true });
            return;
        }

        const hasFocus = typeof document.hasFocus === 'function' ? document.hasFocus() : true;
        if (!hasFocus) {
            if (!blurLostSince) {
                blurLostSince = Date.now();
                renderCountdown();
            } else if (!isHardAlarming && (Date.now() - blurLostSince) >= BLUR_GRACE_MS) {
                startHardAlarm();
            } else {
                renderCountdown();
            }
        } else {
            if (blurLostSince) {
                blurLostSince = 0;
                renderCountdown();
            }
            if (isHardAlarming) {
                stopHardAlarm({ returned: true });
            }
        }
    };

    const startFocusPolling = () => {
        clearInterval(focusPollIntervalId);
        focusPollIntervalId = setInterval(evaluateWindowFocus, 500);
    };

    const stopFocusPolling = () => {
        clearInterval(focusPollIntervalId);
        focusPollIntervalId = null;
        blurLostSince = 0;
    };

    const playSwitchClick = () => {
        try {
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (!AudioCtx) return;
            const ctx = new AudioCtx();
            const now = ctx.currentTime;
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = 'triangle';
            osc.frequency.setValueAtTime(1400, now);
            osc.frequency.exponentialRampToValueAtTime(220, now + 0.025);
            gain.gain.setValueAtTime(0.14, now);
            gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.032);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(now);
            osc.stop(now + 0.035);
            setTimeout(() => ctx.close?.().catch(() => {}), 200);
        } catch {
            // Audio unavailable
        }
    };

    const playStampThud = () => {
        try {
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (!AudioCtx) return;
            const ctx = new AudioCtx();
            const now = ctx.currentTime;
            // Low resonant paper/wood stamp thud
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(145, now);
            osc.frequency.exponentialRampToValueAtTime(42, now + 0.14);
            gain.gain.setValueAtTime(0.28, now);
            gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(now);
            osc.stop(now + 0.19);
            setTimeout(() => ctx.close?.().catch(() => {}), 350);
        } catch {
            // Audio unavailable
        }
    };

    const triggerCrtPowerAnim = (turningOn) => {
        if (!cctvShellEl) return;
        clearTimeout(crtAnimTimeoutId);
        cctvShellEl.classList.remove('is-powering-on', 'is-powering-off', 'is-snowing');
        void cctvShellEl.offsetWidth;
        if (turningOn) {
            cctvShellEl.classList.add('is-powering-on', 'is-snowing');
            crtAnimTimeoutId = setTimeout(() => {
                cctvShellEl.classList.remove('is-powering-on', 'is-snowing');
            }, 640);
        } else {
            cctvShellEl.classList.add('is-powering-off');
            crtAnimTimeoutId = setTimeout(() => {
                cctvShellEl.classList.remove('is-powering-off');
            }, 380);
        }
    };

    // --- Calculator Visual Signature (spatial 4x4 grid + keypad edge texture, 100% local, no images saved) ---
    const extractBoxSignature = (videoEl, bb) => {
        if (!videoEl || !bb || videoEl.videoWidth <= 0 || videoEl.videoHeight <= 0) return null;
        if (!sampleCanvas) {
            sampleCanvas = document.createElement('canvas');
            sampleCanvas.width = 48;
            sampleCanvas.height = 48;
        }
        const ctx = sampleCanvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) return null;
        const sx = Math.max(0, Math.floor(bb.originX));
        const sy = Math.max(0, Math.floor(bb.originY));
        const sw = Math.max(4, Math.min(videoEl.videoWidth - sx, Math.floor(bb.width)));
        const sh = Math.max(4, Math.min(videoEl.videoHeight - sy, Math.floor(bb.height)));
        ctx.drawImage(videoEl, sx, sy, sw, sh, 0, 0, 48, 48);
        const data = ctx.getImageData(0, 0, 48, 48).data;

        const gray = new Uint8Array(48 * 48);
        const cellSums = new Float64Array(16);
        const cellCounts = new Uint16Array(16);
        let rSum = 0;
        let gSum = 0;
        let bSum = 0;
        let lumaSum = 0;
        let brightCount = 0;
        const total = 48 * 48;

        for (let y = 0; y < 48; y++) {
            const cy = Math.min(3, y >> 2 === 0 ? 0 : Math.floor(y / 12));
            for (let x = 0; x < 48; x++) {
                const idx = (y * 48 + x) * 4;
                const r = data[idx];
                const g = data[idx + 1];
                const b = data[idx + 2];
                const lum = (r * 77 + g * 150 + b * 29) >> 8;
                gray[y * 48 + x] = lum;
                rSum += r;
                gSum += g;
                bSum += b;
                lumaSum += lum;
                if (lum >= 155) brightCount += 1;
                const cx = Math.min(3, Math.floor(x / 12));
                const cellIdx = cy * 4 + cx;
                cellSums[cellIdx] += lum;
                cellCounts[cellIdx] += 1;
            }
        }

        // Compute spatial edge energy in top 45% (screen/camera area) vs bottom 55% (keypad vs smooth phone glass)
        let topEdgeSum = 0;
        let topEdgeCount = 0;
        let bottomEdgeSum = 0;
        let bottomEdgeCount = 0;
        for (let y = 1; y < 47; y++) {
            for (let x = 1; x < 47; x++) {
                const g0 = gray[y * 48 + x];
                const grad = Math.abs(g0 - gray[y * 48 + (x - 1)]) + Math.abs(g0 - gray[(y - 1) * 48 + x]);
                if (y < 22) {
                    topEdgeSum += grad;
                    topEdgeCount += 1;
                } else {
                    bottomEdgeSum += grad;
                    bottomEdgeCount += 1;
                }
            }
        }

        const grid16 = Array.from(cellSums, (sum, i) => Math.round(sum / Math.max(1, cellCounts[i])));
        return {
            r: Math.round(rSum / total),
            g: Math.round(gSum / total),
            b: Math.round(bSum / total),
            luma: Math.round(lumaSum / total),
            brightRatio: Number((brightCount / total).toFixed(3)),
            aspect: Number((sw / Math.max(1, sh)).toFixed(3)),
            topEdge: Number((topEdgeSum / Math.max(1, topEdgeCount)).toFixed(2)),
            bottomEdge: Number((bottomEdgeSum / Math.max(1, bottomEdgeCount)).toFixed(2)),
            grid16
        };
    };

    const matchesCalculatorSignature = (sig, score) => {
        if (!calcSignature || !sig || !Array.isArray(calcSignature.grid16) || !Array.isArray(sig.grid16)) return false;
        const dr = sig.r - calcSignature.r;
        const dg = sig.g - calcSignature.g;
        const db = sig.b - calcSignature.b;
        const rgbDist = Math.sqrt((dr * dr + dg * dg + db * db) / 3);
        const brightDiff = Math.abs(sig.brightRatio - calcSignature.brightRatio);
        const aspectRatioDiff = Math.abs(sig.aspect - calcSignature.aspect);
        const bottomEdgeDiff = Math.abs(sig.bottomEdge - calcSignature.bottomEdge);

        // Normalize spatial 4x4 grid by mean brightness so minor lighting shifts don't break structure match
        const meanA = calcSignature.grid16.reduce((a, v) => a + v, 0) / 16;
        const meanB = sig.grid16.reduce((a, v) => a + v, 0) / 16;
        let gridDiffSum = 0;
        for (let i = 0; i < 16; i++) {
            gridDiffSum += Math.abs((sig.grid16[i] - meanB) - (calcSignature.grid16[i] - meanA));
        }
        const gridDist = gridDiffSum / 16;

        // Require spatial structure + keypad bottom-edge texture + color + aspect match
        // (Smooth silver iPhone back fails bottomEdgeDiff and gridDist even if overall color is similar)
        if (score >= 0.85 && gridDist > 16) return false;
        return rgbDist <= 28 && brightDiff <= 0.20 && aspectRatioDiff <= 0.30 && bottomEdgeDiff <= 6.5 && gridDist <= 24;
    };

    const calibrateCalculatorNow = () => {
        if (!camActive || !superVideoEl || !lastDetectedPhoneBox || (Date.now() - lastDetectedPhoneAt) > 6000) {
            calcFeedbackKey = 'focusSuperCalcMissing';
            renderCalcUI();
            return;
        }
        const sig = extractBoxSignature(superVideoEl, lastDetectedPhoneBox);
        if (!sig) {
            calcFeedbackKey = 'focusSuperCalcMissing';
            renderCalcUI();
            return;
        }
        calcSignature = sig;
        calcFeedbackKey = 'focusSuperCalcSaved';
        phoneSince = 0;
        lastPhoneSeenAt = 0;
        phoneHitHistory = [];
        if (superIsAwayAlerting && superAlertReason === 'phone') {
            stopSuperAwayAlert();
        }
        savePrefs();
        renderSuperUI();
    };

    // --- Super Hard 100% Client-Side AI Focus Analyzer (MediaPipe Vision) ---
    const getSuperReasonKeys = (reason) => {
        if (reason === 'phone') {
            return {
                titles: 'focusSuperNotifPhoneTitles',
                body: 'focusSuperNotifPhoneBody',
                status: 'focusSuperStatusPhoneAlert'
            };
        }
        if (reason === 'gaze') {
            return {
                titles: 'focusSuperNotifGazeTitles',
                body: 'focusSuperNotifGazeBody',
                status: 'focusSuperStatusGazeAlert'
            };
        }
        if (reason === 'drowsy') {
            return {
                titles: 'focusSuperNotifDrowsyTitles',
                body: 'focusSuperNotifDrowsyBody',
                status: 'focusSuperStatusDrowsyAlert'
            };
        }
        return {
            titles: 'focusSuperNotifTitles',
            body: 'focusSuperNotifBody',
            status: 'focusSuperStatusAway'
        };
    };

    const stopSuperAwayAlert = () => {
        if (!superIsAwayAlerting) return;
        superIsAwayAlerting = false;
        superCountdownSec = null;
        clearInterval(superBarrageIntervalId);
        superBarrageIntervalId = null;
        if (!isHardAlarming) {
            stopAlertCycle();
            closeTrackedNotifs();
            restoreDocumentTitle();
        }
        renderUI();
    };

    const startSuperAwayAlert = (reason = 'absent') => {
        if (mode !== 'superhard' || !timerWorking) return;
        const keys = getSuperReasonKeys(reason);
        if (superIsAwayAlerting && superAlertReason === reason) return;
        superAlertReason = reason;
        superIsAwayAlerting = true;
        setSuperStatus(keys.status, 'away', null, 0);
        renderUI();

        fireBarrageNotification(keys.titles, keys.body);
        startAlertCycle(reason);

        clearInterval(superBarrageIntervalId);
        superBarrageIntervalId = setInterval(() => {
            if (!superIsAwayAlerting || mode !== 'superhard') return;
            const currentKeys = getSuperReasonKeys(superAlertReason);
            fireBarrageNotification(currentKeys.titles, currentKeys.body);
        }, 2000);
    };

    const loadOnnxDetector = async () => {
        try {
            const ort = await import(ORT_WEB_URL);
            ort.env.wasm.wasmPaths = ORT_WASM_DIR;
            ort.env.wasm.numThreads = 1;
            const createSession = async (buf) => {
                try {
                    return await ort.InferenceSession.create(buf, { executionProviders: ['webgpu', 'wasm'] });
                } catch {
                    return await ort.InferenceSession.create(buf, { executionProviders: ['wasm'] });
                }
            };

            const candidates = [
                { kind: 'rfdetr', url: RFDETR_ONNX_URL },
                { kind: 'yolo26n', url: YOLO26N_ONNX_URL }
            ];
            for (const cand of candidates) {
                try {
                    const resp = await fetch(cand.url);
                    if (!resp.ok) continue;
                    const buf = new Uint8Array(await resp.arrayBuffer());
                    const sess = await createSession(buf);
                    ortModule = ort;
                    onnxSession = sess;
                    onnxModelKind = cand.kind;
                    return true;
                } catch {
                    // Try next candidate
                }
            }
            onnxSession = null;
            onnxModelKind = null;
            return false;
        } catch {
            onnxSession = null;
            onnxModelKind = null;
            return false;
        }
    };

    const runOnnxDetectorFrame = (videoEl) => {
        if (!onnxSession || !ortModule || onnxInFlight || !videoEl || videoEl.videoWidth <= 0) return;
        onnxInFlight = true;
        try {
            const isRfdetr = onnxModelKind === 'rfdetr';
            const inputSize = isRfdetr ? RFDETR_INPUT_SIZE : YOLO_INPUT_SIZE;
            if (!onnxCanvas || onnxCanvas.width !== inputSize) {
                onnxCanvas = document.createElement('canvas');
                onnxCanvas.width = inputSize;
                onnxCanvas.height = inputSize;
                onnxBuffer = new Float32Array(3 * inputSize * inputSize);
            }
            const ctx = onnxCanvas.getContext('2d', { willReadFrequently: true });
            if (!ctx) {
                onnxInFlight = false;
                return;
            }
            const vw = videoEl.videoWidth;
            const vh = videoEl.videoHeight;
            const area = inputSize * inputSize;
            let scale = 1;
            let dx = 0;
            let dy = 0;

            if (isRfdetr) {
                // RF-DETR uses direct resize to 384x384 + ImageNet mean/std normalization
                ctx.drawImage(videoEl, 0, 0, vw, vh, 0, 0, inputSize, inputSize);
                const data = ctx.getImageData(0, 0, inputSize, inputSize).data;
                const m0 = IMAGENET_MEAN[0], m1 = IMAGENET_MEAN[1], m2 = IMAGENET_MEAN[2];
                const s0 = IMAGENET_STD[0], s1 = IMAGENET_STD[1], s2 = IMAGENET_STD[2];
                for (let i = 0; i < area; i++) {
                    const p = i * 4;
                    onnxBuffer[i] = (data[p] / 255 - m0) / s0;
                    onnxBuffer[area + i] = (data[p + 1] / 255 - m1) / s1;
                    onnxBuffer[2 * area + i] = (data[p + 2] / 255 - m2) / s2;
                }
            } else {
                // YOLO26n fallback: letterbox to 640x640 preserving aspect ratio
                scale = Math.min(inputSize / vw, inputSize / vh);
                const dw = Math.round(vw * scale);
                const dh = Math.round(vh * scale);
                dx = Math.floor((inputSize - dw) / 2);
                dy = Math.floor((inputSize - dh) / 2);
                ctx.fillStyle = '#727272';
                ctx.fillRect(0, 0, inputSize, inputSize);
                ctx.drawImage(videoEl, 0, 0, vw, vh, dx, dy, dw, dh);
                const data = ctx.getImageData(0, 0, inputSize, inputSize).data;
                for (let i = 0; i < area; i++) {
                    const p = i * 4;
                    onnxBuffer[i] = data[p] / 255;
                    onnxBuffer[area + i] = data[p + 1] / 255;
                    onnxBuffer[2 * area + i] = data[p + 2] / 255;
                }
            }

            const inputName = onnxSession.inputNames[0] || 'pixel_values';
            const tensor = new ortModule.Tensor('float32', onnxBuffer, [1, 3, inputSize, inputSize]);
            onnxSession.run({ [inputName]: tensor })
                .then((out) => {
                    const logits = out.logits?.data;
                    const boxes = out.pred_boxes?.data;
                    if (!logits || !boxes) return;
                    const numClasses = out.logits?.dims?.[2] || (isRfdetr ? 91 : 80);
                    const personIdx = isRfdetr ? 1 : 0;
                    const phoneIdx = isRfdetr ? 77 : 67;
                    const remoteIdx = isRfdetr ? 75 : 65;

                    let bestPhone = null;
                    let bestRank = 0;
                    let personPresent = false;
                    const numQueries = Math.floor(boxes.length / 4);
                    for (let q = 0; q < numQueries; q++) {
                        const base = q * numClasses;
                        const pScore = 1 / (1 + Math.exp(-logits[base + personIdx]));
                        if (pScore >= 0.35) personPresent = true;

                        // Check both 'cell phone' and 'remote' (modern smartphones held from behind often split probability across both)
                        const phScore = 1 / (1 + Math.exp(-logits[base + phoneIdx]));
                        const rmScore = 1 / (1 + Math.exp(-logits[base + remoteIdx]));
                        const passes = phScore >= 0.18 ||
                            rmScore >= 0.20 ||
                            (phScore >= 0.10 && rmScore >= 0.10 && (phScore + rmScore) >= 0.26);
                        if (!passes) continue;

                        const ncx = boxes[q * 4];
                        const ncy = boxes[q * 4 + 1];
                        const nbw = boxes[q * 4 + 2];
                        const nbh = boxes[q * 4 + 3];
                        // Sanity filter: ignore tiny 1px noise or giant desk/background boxes
                        if (nbw < 0.025 || nbh < 0.025 || (nbw * nbh) > 0.38) continue;

                        const rank = Math.max(phScore, rmScore, (phScore >= 0.10 && rmScore >= 0.10) ? Math.min(0.95, phScore + rmScore * 0.5) : 0);
                        if (rank > bestRank) {
                            bestRank = rank;
                            let ox, oy, ow, oh;
                            if (isRfdetr) {
                                ox = Math.max(0, (ncx - nbw / 2) * vw);
                                oy = Math.max(0, (ncy - nbh / 2) * vh);
                                ow = Math.max(4, Math.min(vw - ox, nbw * vw));
                                oh = Math.max(4, Math.min(vh - oy, nbh * vh));
                            } else {
                                const cx = ncx * inputSize;
                                const cy = ncy * inputSize;
                                const bw = nbw * inputSize;
                                const bh = nbh * inputSize;
                                ox = Math.max(0, (cx - bw / 2 - dx) / scale);
                                oy = Math.max(0, (cy - bh / 2 - dy) / scale);
                                ow = Math.max(4, Math.min(vw - ox, bw / scale));
                                oh = Math.max(4, Math.min(vh - oy, bh / scale));
                            }
                            bestPhone = {
                                categories: [{ categoryName: phScore >= rmScore ? 'cell phone' : 'remote', score: Math.max(phScore, rmScore) }],
                                boundingBox: { originX: ox, originY: oy, width: ow, height: oh }
                            };
                        }
                    }
                    lastOnnxRes = { phoneDet: bestPhone, personPresent, at: Date.now() };
                })
                .catch(() => {})
                .finally(() => {
                    onnxInFlight = false;
                });
        } catch {
            onnxInFlight = false;
        }
    };

    const loadMediaPipeAI = async () => {
        if (aiReady) return true;
        if (aiFailed) return false;
        if (location.protocol === 'file:') {
            aiFailed = true;
            return false;
        }
        if (aiLoadPromise) return aiLoadPromise;

        aiLoadPromise = (async () => {
            try {
                const [vision, onnxOk] = await Promise.all([
                    import(MEDIAPIPE_BUNDLE_URL),
                    loadOnnxDetector()
                ]);
                const fileset = await vision.FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_URL);

                const createWithFallback = async (creator, baseOpts) => {
                    try {
                        return await creator(fileset, {
                            ...baseOpts,
                            baseOptions: { ...baseOpts.baseOptions, delegate: 'GPU' }
                        });
                    } catch {
                        return await creator(fileset, {
                            ...baseOpts,
                            baseOptions: { ...baseOpts.baseOptions, delegate: 'CPU' }
                        });
                    }
                };

                const createObjectDetector = async () => {
                    if (onnxOk) return null; // RF-DETR / YOLO26n active — skip EfficientDet download
                    try {
                        return await createWithFallback(vision.ObjectDetector.createFromOptions, {
                            baseOptions: { modelAssetPath: MODEL_OBJECT_URL },
                            runningMode: 'VIDEO',
                            scoreThreshold: 0.20,
                            maxResults: 6,
                            categoryAllowlist: ['cell phone', 'remote', 'person']
                        });
                    } catch {
                        return await createWithFallback(vision.ObjectDetector.createFromOptions, {
                            baseOptions: { modelAssetPath: MODEL_OBJECT_FALLBACK_URL },
                            runningMode: 'VIDEO',
                            scoreThreshold: 0.20,
                            maxResults: 6,
                            categoryAllowlist: ['cell phone', 'remote', 'person']
                        });
                    }
                };

                const [objDet, faceLm] = await Promise.all([
                    createObjectDetector(),
                    createWithFallback(vision.FaceLandmarker.createFromOptions, {
                        baseOptions: { modelAssetPath: MODEL_FACE_URL },
                        runningMode: 'VIDEO',
                        numFaces: 1,
                        outputFaceBlendshapes: true,
                        outputFacialTransformationMatrixes: true
                    })
                ]);

                aiObjectDetector = objDet;
                aiFaceLandmarker = faceLm;
                aiReady = true;
                return true;
            } catch {
                aiFailed = true;
                return false;
            } finally {
                aiLoadPromise = null;
            }
        })();

        return aiLoadPromise;
    };

    const resetDistractionTimers = () => {
        poseCalibSamples = [];
        basePose = null;
        lastPhoneSeenAt = 0;
        phoneSince = 0;
        gazeAwaySince = 0;
        drowsySince = 0;
        absentSince = 0;
        phoneHitHistory = [];
        lastDetectedPhoneBox = null;
        lastOnnxRes = null;
        superCountdownSec = null;
    };

    const clearSuperCanvas = () => {
        if (!superCanvasEl) return;
        const ctx2d = superCanvasEl.getContext('2d');
        if (ctx2d) {
            ctx2d.clearRect(0, 0, superCanvasEl.width, superCanvasEl.height);
        }
    };

    const stopSuperCamera = ({ animate = false } = {}) => {
        const wasActive = camActive;
        closeCctvExpanded();
        camActive = false;
        if (camStream) {
            camStream.getTracks().forEach((tr) => {
                try {
                    tr.stop();
                } catch {
                    // Ignore
                }
            });
            camStream = null;
        }
        if (superVideoEl) {
            superVideoEl.srcObject = null;
        }
        resetDistractionTimers();
        clearSuperCanvas();
        if (animate && wasActive) {
            triggerCrtPowerAnim(false);
        }
        if (superStatusKey !== 'focusSuperStatusCamError') {
            setSuperStatus('focusSuperStatusIdle', 'idle');
        } else {
            renderSuperUI();
        }
    };

    const stopSuperAnalyzer = () => {
        clearInterval(superLoopId);
        superLoopId = null;
        clearInterval(cctvClockIntervalId);
        cctvClockIntervalId = null;
        resetDistractionTimers();
        stopSuperAwayAlert();
        stopSuperCamera();
    };

    const extractHeadPoseDeg = (matrixData) => {
        if (!matrixData || matrixData.length < 16) return null;
        const r02 = matrixData[2];
        const r12 = matrixData[6];
        const r22 = matrixData[10];
        const yaw = Math.atan2(r02, r22) * (180 / Math.PI);
        const pitch = Math.asin(Math.max(-1, Math.min(1, -r12))) * (180 / Math.PI);
        return { yaw, pitch };
    };

    const getBlendshapeScore = (categories, name) => {
        if (!Array.isArray(categories)) return 0;
        const item = categories.find(c => c.categoryName === name);
        return item ? item.score : 0;
    };

    const analyzeCameraFrame = () => {
        if (!camActive || !superCanvasEl || !superVideoEl || superVideoEl.readyState < 2) return;
        const w = superCanvasEl.width;
        const h = superCanvasEl.height;
        const ctx2d = superCanvasEl.getContext('2d');
        if (!ctx2d) return;

        ctx2d.clearRect(0, 0, w, h);

        if (!aiReady || (!onnxSession && !aiObjectDetector) || !aiFaceLandmarker || !timerWorking) return;

        const now = Date.now();
        const ts = Math.max(performance.now(), lastVideoTs + 1);
        lastVideoTs = ts;

        let faceRes = null;
        let phoneDet = null;
        let personPresent = false;
        try {
            faceRes = aiFaceLandmarker.detectForVideo(superVideoEl, ts);
            if (onnxSession) {
                runOnnxDetectorFrame(superVideoEl);
                const fresh = lastOnnxRes && (now - lastOnnxRes.at) < 3500;
                phoneDet = fresh ? (lastOnnxRes.phoneDet || null) : null;
                personPresent = fresh ? Boolean(lastOnnxRes.personPresent) : false;
            } else if (aiObjectDetector) {
                const objRes = aiObjectDetector.detectForVideo(superVideoEl, ts);
                const detections = objRes?.detections || [];
                phoneDet = detections.find((d) =>
                    d.categories?.some(c => (c.categoryName === 'cell phone' || c.categoryName === 'remote') && c.score >= 0.20)
                ) || null;
                personPresent = detections.some((d) =>
                    d.categories?.some(c => c.categoryName === 'person' && c.score >= 0.35)
                );
            }
        } catch {
            return;
        }

        // 1. Phone & Person detection (RF-DETR Nano DINOv2 ONNX primary / YOLO26n & EfficientDet-Lite2 fallback)

        let frameHasRealPhone = false;

        if (phoneDet && phoneDet.boundingBox && superVideoEl.videoWidth > 0) {
            const bb = phoneDet.boundingBox;
            const topCat = phoneDet.categories.find(c => c.categoryName === 'cell phone' || c.categoryName === 'remote');
            const score = topCat ? topCat.score : 0.35;
            const sig = extractBoxSignature(superVideoEl, bb);

            const sx = w / superVideoEl.videoWidth;
            const sy = h / superVideoEl.videoHeight;
            const mx = w - (bb.originX + bb.width) * sx;
            const my = bb.originY * sy;

            if (matchesCalculatorSignature(sig, score)) {
                // Recognized calibrated calculator -> draw subtle green dashed box labeled CALC
                ctx2d.save();
                ctx2d.strokeStyle = '#9de0a8';
                ctx2d.lineWidth = 2;
                ctx2d.setLineDash([4, 3]);
                ctx2d.strokeRect(mx, my, bb.width * sx, bb.height * sy);
                ctx2d.font = '600 11px "IBM Plex Mono", monospace';
                ctx2d.fillStyle = '#9de0a8';
                ctx2d.fillText('CALC', mx + 3, Math.max(12, my - 3));
                ctx2d.restore();
            } else {
                frameHasRealPhone = true;
                lastDetectedPhoneBox = bb;
                lastDetectedPhoneAt = now;
                ctx2d.save();
                ctx2d.strokeStyle = '#ff5252';
                ctx2d.lineWidth = 2.5;
                ctx2d.strokeRect(mx, my, bb.width * sx, bb.height * sy);
                ctx2d.restore();
            }
        }

        // Responsive confirmation: start immediately on detection with 1.8s hold smoothing
        if (frameHasRealPhone) {
            lastPhoneSeenAt = now;
        }

        const phoneActive = lastPhoneSeenAt > 0 && (now - lastPhoneSeenAt) < SUPER_PHONE_HOLD_MS;
        if (phoneActive) {
            if (!phoneSince) phoneSince = now;
        } else {
            phoneSince = 0;
        }

        // 2. Face presence, 3D head pose, gaze & drowsiness (FaceLandmarker)
        const hasFace = Boolean(faceRes?.faceLandmarks && faceRes.faceLandmarks.length > 0);
        let isDrowsy = false;
        let isGazeAway = false;

        if (hasFace) {
            absentSince = 0;
            const mat = faceRes.facialTransformationMatrixes?.[0]?.data;
            const pose = extractHeadPoseDeg(mat);
            const shapes = faceRes.faceBlendshapes?.[0]?.categories || [];

            if (pose) {
                if (!basePose) {
                    poseCalibSamples.push(pose);
                    setSuperStatus('focusSuperStatusCalibrating', 'idle');
                    if (poseCalibSamples.length >= 6) {
                        const avgYaw = poseCalibSamples.reduce((a, p) => a + p.yaw, 0) / poseCalibSamples.length;
                        const avgPitch = poseCalibSamples.reduce((a, p) => a + p.pitch, 0) / poseCalibSamples.length;
                        basePose = { yaw: avgYaw, pitch: avgPitch };
                    }
                    return;
                }

                // In MediaPipe OpenGL coords, nodding DOWN toward desk gives negative pitchDiff,
                // while tilting head UP / leaning back gives positive pitchDiff.
                const yawDiff = Math.abs(pose.yaw - basePose.yaw);
                const pitchDiff = pose.pitch - basePose.pitch;
                const lookingDownAtDesk = pitchDiff < -12;

                const blinkL = getBlendshapeScore(shapes, 'eyeBlinkLeft');
                const blinkR = getBlendshapeScore(shapes, 'eyeBlinkRight');
                const lookOutL = getBlendshapeScore(shapes, 'eyeLookOutLeft');
                const lookInR = getBlendshapeScore(shapes, 'eyeLookInRight');
                const lookOutR = getBlendshapeScore(shapes, 'eyeLookOutRight');
                const lookInL = getBlendshapeScore(shapes, 'eyeLookInLeft');

                isDrowsy = !(allowPaper && lookingDownAtDesk) && blinkL > 0.62 && blinkR > 0.62;
                const eyesSideways = !(allowPaper && lookingDownAtDesk) &&
                    ((lookOutL > 0.62 && lookInR > 0.62) || (lookOutR > 0.62 && lookInL > 0.62));
                const lookingSideways = yawDiff > (allowPaper ? 36 : 26);
                const lookingWayUp = pitchDiff > 22;
                const lookingWayDown = !allowPaper && pitchDiff < -22;

                isGazeAway = lookingSideways || lookingWayUp || lookingWayDown || eyesSideways;
            }
        } else if (allowPaper && personPresent) {
            // Head bent deeply over a notebook: person still clearly at desk & no phone
            absentSince = 0;
        } else {
            if (!absentSince) absentSince = now;
        }

        if (isDrowsy) {
            if (!drowsySince) drowsySince = now;
        } else {
            drowsySince = 0;
        }

        if (isGazeAway) {
            if (!gazeAwaySince) gazeAwaySince = now;
        } else {
            gazeAwaySince = 0;
        }

        // 3. Priority decision: Phone > Absent > Drowsy > Gaze Away > Focused
        if (phoneSince) {
            const elapsed = now - phoneSince;
            if (elapsed >= SUPER_PHONE_LIMIT_MS) {
                startSuperAwayAlert('phone');
            } else {
                const rem = Math.max(1, Math.ceil((SUPER_PHONE_LIMIT_MS - elapsed) / 1000));
                setSuperStatus('focusSuperStatusPhoneWarn', 'warn', null, rem);
            }
            return;
        }

        if (absentSince) {
            const elapsed = now - absentSince;
            if (elapsed >= SUPER_ABSENT_LIMIT_MS) {
                startSuperAwayAlert('absent');
            } else {
                const rem = Math.max(1, Math.ceil((SUPER_ABSENT_LIMIT_MS - elapsed) / 1000));
                setSuperStatus('focusSuperStatusAbsentWarn', 'warn', null, rem);
            }
            return;
        }

        if (drowsySince) {
            const elapsed = now - drowsySince;
            if (elapsed >= SUPER_DROWSY_LIMIT_MS) {
                startSuperAwayAlert('drowsy');
            } else {
                const rem = Math.max(1, Math.ceil((SUPER_DROWSY_LIMIT_MS - elapsed) / 1000));
                setSuperStatus('focusSuperStatusDrowsyWarn', 'warn', null, rem);
            }
            return;
        }

        if (gazeAwaySince) {
            const elapsed = now - gazeAwaySince;
            if (elapsed >= SUPER_GAZE_LIMIT_MS) {
                startSuperAwayAlert('gaze');
            } else {
                const rem = Math.max(1, Math.ceil((SUPER_GAZE_LIMIT_MS - elapsed) / 1000));
                setSuperStatus('focusSuperStatusGazeWarn', 'warn', null, rem);
            }
            return;
        }

        // Focused!
        if (superIsAwayAlerting) {
            stopSuperAwayAlert();
        }
        setSuperStatus('focusSuperStatusWorking', 'working', null, null);
    };

    const startSuperLoop = () => {
        clearInterval(superLoopId);
        clearInterval(cctvClockIntervalId);
        updateCctvTimestamp();
        cctvClockIntervalId = setInterval(updateCctvTimestamp, 1000);
        superLastInputAt = Date.now();

        superLoopId = setInterval(() => {
            if (mode !== 'superhard') return;
            if (!timerWorking) {
                clearSuperCanvas();
                if (superIsAwayAlerting) stopSuperAwayAlert();
                return;
            }
            if (camActive && aiReady) {
                analyzeCameraFrame();
            } else if (!camActive || aiFailed) {
                const now = Date.now();
                if (now - superLastInputAt >= SUPER_NO_CAM_INACTIVE_MS) {
                    startSuperAwayAlert('absent');
                } else if (superIsAwayAlerting) {
                    stopSuperAwayAlert();
                    setSuperStatus(aiFailed ? 'focusSuperStatusAiFallback' : 'focusSuperStatusIdle', 'idle');
                }
            }
        }, 350);
    };

    const startSuperCamera = async () => {
        if (camActive) return true;
        if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
            setSuperStatus('focusSuperStatusCamError', 'idle');
            return false;
        }
        try {
            const stream = await navigator.mediaDevices.getUserMedia({
                video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
                audio: false
            });
            if (mode !== 'superhard') {
                stream.getTracks().forEach(tr => tr.stop());
                return false;
            }
            camStream = stream;
            camActive = true;
            resetDistractionTimers();
            triggerCrtPowerAnim(true);
            setSuperStatus('focusSuperStatusLoadingAi', 'idle');
            if (superVideoEl) {
                superVideoEl.srcObject = stream;
                superVideoEl.play().catch(() => {});
            }

            const loaded = await loadMediaPipeAI();
            if (!camActive || mode !== 'superhard') return false;

            if (loaded) {
                setSuperStatus(timerWorking ? 'focusSuperStatusCalibrating' : 'focusSuperStatusPaused', 'idle');
            } else {
                setSuperStatus('focusSuperStatusAiFallback', 'idle');
            }
            return true;
        } catch {
            camActive = false;
            setSuperStatus('focusSuperStatusCamError', 'idle');
            return false;
        }
    };

    // --- Anti-Impulsive Unlock Challenge Modal (Hard / Super Hard) ---
    const cancelHold = () => {
        clearInterval(unlockHoldIntervalId);
        unlockHoldIntervalId = null;
        unlockHoldStart = 0;
        btnUnlockHold?.classList.remove('is-holding');
        if (unlockHoldFillEl) unlockHoldFillEl.style.transform = 'scaleX(0)';
        if (unlockHoldTextEl) {
            unlockHoldTextEl.textContent = t('focusUnlockHoldIdle', { sec: Math.round(unlockHoldMs / 1000) });
        }
    };

    const closeUnlockModal = () => {
        cancelHold();
        pendingUnlockAction = null;
        if (unlockModal?.open && typeof unlockModal.close === 'function') {
            unlockModal.close();
        } else {
            unlockModal?.removeAttribute('open');
        }
    };

    const generateMathChallenge = (harder = false) => {
        const randInt = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;
        if (harder) {
            const a = randInt(13, 29);
            const b = randInt(4, 9);
            const c = randInt(12, 39);
            const add = Math.random() >= 0.5;
            return {
                expr: `${a} × ${b} ${add ? '+' : '−'} ${c} =`,
                answer: add ? a * b + c : a * b - c
            };
        }
        const a = randInt(11, 24);
        const b = randInt(3, 8);
        const c = randInt(6, 25);
        const add = Math.random() >= 0.5;
        return {
            expr: `${a} × ${b} ${add ? '+' : '−'} ${c} =`,
            answer: add ? a * b + c : a * b - c
        };
    };

    const checkUnlockMath = () => {
        if (!unlockInputEl || !btnUnlockHold) return false;
        const raw = unlockInputEl.value.trim();
        const ok = raw !== '' && Number(raw) === unlockAnswer;
        btnUnlockHold.disabled = !ok;
        if (ok) {
            unlockErrorEl?.classList.add('hidden');
        } else {
            cancelHold();
        }
        return ok;
    };

    const startHold = () => {
        if (!btnUnlockHold || btnUnlockHold.disabled || unlockHoldIntervalId) return;
        unlockHoldStart = Date.now();
        btnUnlockHold.classList.add('is-holding');
        unlockHoldIntervalId = setInterval(() => {
            const elapsed = Date.now() - unlockHoldStart;
            const ratio = Math.min(1, elapsed / unlockHoldMs);
            if (unlockHoldFillEl) {
                unlockHoldFillEl.style.transform = `scaleX(${ratio.toFixed(4)})`;
            }
            const remSec = Math.max(0, Math.ceil((unlockHoldMs - elapsed) / 1000));
            if (unlockHoldTextEl) {
                unlockHoldTextEl.textContent = t('focusUnlockHoldProgress', { sec: remSec });
            }
            if (elapsed >= unlockHoldMs) {
                const action = pendingUnlockAction;
                closeUnlockModal();
                if (typeof action === 'function') action();
            }
        }, 50);
    };

    const openUnlockChallenge = (kind, onUnlocked) => {
        if (!unlockModal) {
            if (typeof onUnlocked === 'function') onUnlocked();
            return;
        }
        cancelHold();
        unlockKind = kind || 'pause';
        pendingUnlockAction = onUnlocked;
        const isSuper = mode === 'superhard';
        unlockHoldMs = isSuper ? 8000 : 5000;
        const holdSec = Math.round(unlockHoldMs / 1000);
        const challenge = generateMathChallenge(isSuper);
        unlockAnswer = challenge.answer;

        if (unlockTitleEl) {
            unlockTitleEl.textContent = t(unlockKind === 'mode' ? 'focusUnlockTitleMode' : 'focusUnlockTitle');
        }
        if (unlockSubEl) {
            const modeLabel = isSuper ? 'Super Hard' : 'Hard';
            unlockSubEl.textContent = t('focusUnlockSub', { mode: modeLabel });
        }
        if (unlockExprEl) unlockExprEl.textContent = challenge.expr;
        if (unlockInputEl) {
            unlockInputEl.value = '';
            unlockInputEl.dataset.expected = String(challenge.answer);
        }
        unlockErrorEl?.classList.add('hidden');
        if (unlockStep2El) unlockStep2El.textContent = t('focusUnlockStep2', { sec: holdSec });
        if (unlockHoldTextEl) unlockHoldTextEl.textContent = t('focusUnlockHoldIdle', { sec: holdSec });
        if (btnUnlockHold) btnUnlockHold.disabled = true;

        if (typeof unlockModal.showModal === 'function') {
            if (!unlockModal.open) unlockModal.showModal();
        } else {
            unlockModal.setAttribute('open', '');
        }
        unlockInputEl?.focus();
    };

    unlockInputEl?.addEventListener('input', checkUnlockMath);
    unlockInputEl?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            if (!checkUnlockMath() && unlockErrorEl) {
                unlockErrorEl.textContent = t('focusUnlockWrongMath');
                unlockErrorEl.classList.remove('hidden');
            }
        }
    });

    btnUnlockHold?.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        startHold();
    });
    btnUnlockHold?.addEventListener('pointerup', cancelHold);
    btnUnlockHold?.addEventListener('pointerleave', cancelHold);
    btnUnlockHold?.addEventListener('pointercancel', cancelHold);
    btnUnlockHold?.addEventListener('blur', cancelHold);
    btnUnlockHold?.addEventListener('keydown', (e) => {
        if ((e.code === 'Space' || e.key === 'Enter') && !e.repeat) {
            e.preventDefault();
            startHold();
        }
    });
    btnUnlockHold?.addEventListener('keyup', (e) => {
        if (e.code === 'Space' || e.key === 'Enter') {
            cancelHold();
        }
    });
    btnUnlockCancel?.addEventListener('click', closeUnlockModal);
    unlockModal?.addEventListener('cancel', () => {
        cancelHold();
        pendingUnlockAction = null;
    });

    const MODE_RANK = { off: 0, soft: 1, hard: 2, superhard: 3 };

    // --- Mode Switching ---
    const setMode = (nextMode, { fromUser = false, persist = true } = {}) => {
        const clean = ['off', 'soft', 'hard', 'superhard'].includes(nextMode) ? nextMode : 'off';
        const prev = mode;
        mode = clean;

        if (!isHardLike(clean)) {
            stopHardAlarm({ returned: false });
            stopFocusPolling();
            hardReturnedNotice = false;
            stopKeepAlive();
        }

        if (clean !== 'superhard') {
            stopSuperAnalyzer();
        }

        if (clean === 'off') {
            stopCheckinLoop();
        } else {
            if (isArmed() && (prev === 'off' || !checkinTickId)) {
                startCheckinLoop();
            } else if (!isArmed()) {
                stopCheckinLoop();
            }
            if (fromUser && clean !== 'superhard') {
                requestNotifPermission();
            }
            if (isHardLike(clean)) {
                if (fromUser) startKeepAlive();
                if (timerWorking) startFocusPolling();
            }
            if (clean === 'superhard') {
                if (prev !== 'superhard') {
                    camCompact = true;
                }
                if (!camActive) {
                    setSuperStatus('focusSuperStatusIdle', 'idle');
                }
                startSuperLoop();
                if (fromUser && !camActive) {
                    startSuperCamera();
                }
            }
        }

        if (persist) {
            savePrefs();
        }
        renderUI();
    };

    const hideExitOverlay = () => {
        exitOverlayEl?.classList.add('hidden');
        exitOverlayEl?.classList.remove('is-dropping');
    };

    const pickNextExitVariant = (durationText) => {
        const keys = ['focusExitVariant0', 'focusExitVariant1', 'focusExitVariant2', 'focusExitVariant3'];
        let idx = Math.floor(Math.random() * keys.length);
        if (idx === lastExitVariantIdx) {
            idx = (idx + 1) % keys.length;
        }
        lastExitVariantIdx = idx;
        return t(keys[idx], { 'durée': durationText, time: durationText });
    };

    const showExitOverlay = ({ playSound = true } = {}) => {
        if (!exitOverlayEl || !isHardLike() || !timerWorking) return;
        const alreadyVisible = !exitOverlayEl.classList.contains('hidden');
        const secs = WorkApp.timer?.getSessionLoggedSeconds?.() || 0;
        const totalMins = Math.floor(secs / 60);
        const remSec = secs % 60;
        const mmStr = String(totalMins).padStart(2, '0');
        const ssStr = String(remSec).padStart(2, '0');
        if (exitFlipMmEl) exitFlipMmEl.textContent = mmStr;
        if (exitFlipSsEl) exitFlipSsEl.textContent = ssStr;
        if (exitClockEl) exitClockEl.setAttribute('aria-label', `${mmStr}:${ssStr}`);

        if (!alreadyVisible) {
            const durationText = totalMins > 0 ? `${totalMins} min ${ssStr} s` : `${secs} s`;
            if (exitDescEl) {
                exitDescEl.textContent = pickNextExitVariant(durationText);
            }
            exitOverlayEl.classList.remove('hidden', 'is-dropping');
            void exitOverlayEl.offsetWidth;
            exitOverlayEl.classList.add('is-dropping');
            if (playSound) playStampThud();
        }
    };

    btnExitStay?.addEventListener('click', () => {
        hideExitOverlay();
        hardReturnedNotice = false;
        renderHardAlertUI();
    });

    btnExitGiveUp?.addEventListener('click', () => {
        hideExitOverlay();
        openUnlockChallenge('pause', () => {
            WorkApp.timer?.forfeitCurrentSession?.();
            WorkApp.timer?.forcePause?.();
        });
    });

    // Show red exit poster when mouse leaves the page in Hard or Super Hard
    document.documentElement.addEventListener('mouseleave', (e) => {
        if (!isHardLike() || !timerWorking) return;
        if (dualScreen && e.clientY > 18) return;
        showExitOverlay({ playSound: true });
    });

    const sleepCameraAwayIfIdle = () => {
        if (mode === 'superhard' && !timerWorking && camActive) {
            autoResumeCamOnReturn = true;
            stopSuperCamera({ animate: false });
        }
    };

    const resumeCameraOnReturnIfIdle = () => {
        if (mode === 'superhard' && !timerWorking && autoResumeCamOnReturn && !camActive && !document.hidden) {
            autoResumeCamOnReturn = false;
            startSuperCamera();
        }
    };

    const handleTimerStateChange = (working) => {
        timerWorking = Boolean(working);
        if (!timerWorking) {
            hideExitOverlay();
            stopHardAlarm({ returned: false });
            stopFocusPolling();
            stopSuperAwayAlert();
            stopCheckinLoop();
            hardReturnedNotice = false;
            phoneSince = 0;
            gazeAwaySince = 0;
            drowsySince = 0;
            absentSince = 0;
            superCountdownSec = null;
            if (camActive) {
                setSuperStatus('focusSuperStatusPaused', 'idle');
            }
            renderUI();
            return;
        }
        superLastInputAt = Date.now();
        if (mode !== 'off') {
            startCheckinLoop();
        }
        if (isHardLike()) {
            startKeepAlive();
            startFocusPolling();
        }
        if (mode === 'superhard' && camActive && aiReady) {
            setSuperStatus(basePose ? 'focusSuperStatusWorking' : 'focusSuperStatusCalibrating', basePose ? 'working' : 'idle');
        }
        renderUI();
    };

    // --- Event Listeners ---
    modeButtons.forEach((btn) => {
        btn.addEventListener('click', () => {
            const targetMode = btn.dataset.focusChoice;
            if (targetMode === mode) return;
            if (timerWorking && isHardLike(mode) && (MODE_RANK[targetMode] || 0) < (MODE_RANK[mode] || 0)) {
                openUnlockChallenge('mode', () => {
                    setMode(targetMode, { fromUser: true, persist: true });
                });
                return;
            }
            setMode(targetMode, { fromUser: true, persist: true });
        });
    });

    sliderEl?.addEventListener('input', () => {
        const val = Math.max(5, Math.min(10, Math.round(Number(sliderEl.value) || 5)));
        intervalMinutes = val;
        syncSliderVisual();
    });

    sliderEl?.addEventListener('change', () => {
        const val = Math.max(5, Math.min(10, Math.round(Number(sliderEl.value) || 5)));
        intervalMinutes = val;
        savePrefs();
        if (mode !== 'off') {
            startCheckinLoop();
        }
        syncSliderVisual();
    });

    chkDualScreen?.addEventListener('change', () => {
        dualScreen = Boolean(chkDualScreen.checked);
        blurLostSince = 0;
        savePrefs();
        renderUI();
    });

    chkAllowPaper?.addEventListener('change', () => {
        allowPaper = Boolean(chkAllowPaper.checked);
        savePrefs();
    });

    const hideCalcConfirm = () => {
        clearTimeout(calcConfirmTimerId);
        calcConfirmTimerId = null;
        cctvCalcConfirmEl?.classList.add('hidden');
        btnCalcQuick?.classList.remove('hidden');
    };

    btnCalcQuick?.addEventListener('click', (e) => {
        e.stopPropagation();
        clearTimeout(calcConfirmTimerId);
        btnCalcQuick.classList.add('hidden');
        cctvCalcConfirmEl?.classList.remove('hidden');
        calcConfirmTimerId = setTimeout(hideCalcConfirm, 6000);
    });

    btnCalcConfirmYes?.addEventListener('click', (e) => {
        e.stopPropagation();
        hideCalcConfirm();
        calibrateCalculatorNow();
    });

    btnCalcConfirmNo?.addEventListener('click', (e) => {
        e.stopPropagation();
        hideCalcConfirm();
    });

    btnCalcCalib?.addEventListener('click', calibrateCalculatorNow);

    btnCalcClear?.addEventListener('click', () => {
        calcSignature = null;
        calcFeedbackKey = '';
        savePrefs();
        renderCalcUI();
    });

    btnNotifPerm?.addEventListener('click', () => {
        requestNotifPermission();
    });

    // Camera rocker switch with 2.5s hold-to-cut friction during an active session (instant when paused or turning ON)
    const CAM_HOLD_MS = 2500;
    let camHoldStart = 0;
    let camHoldIntervalId = null;
    let camHoldCompleted = false;
    let camHoldHintTimeoutId = null;
    const camHoldFillEl = btnSuperCam?.querySelector('.cctv-rocker-hold-fill');

    const cancelCamHold = () => {
        clearInterval(camHoldIntervalId);
        camHoldIntervalId = null;
        camHoldStart = 0;
        btnSuperCam?.classList.remove('is-holding');
        if (camHoldFillEl) camHoldFillEl.style.transform = 'scaleY(0)';
    };

    const flashCamHoldHint = (sec = 2.5) => {
        clearTimeout(camHoldHintTimeoutId);
        const prevKey = superStatusKey;
        const prevLevel = superStatusLevel;
        const prevVars = superStatusVars;
        const prevCd = superCountdownSec;
        setSuperStatus('focusSuperCamHoldHint', 'warn', { sec: Math.ceil(sec) }, prevCd);
        camHoldHintTimeoutId = setTimeout(() => {
            if (camActive && !camHoldStart) {
                setSuperStatus(prevKey, prevLevel, prevVars, prevCd);
            }
        }, 1600);
    };

    const beginCamHold = () => {
        if (!camActive || !timerWorking) return;
        cancelCamHold();
        camHoldCompleted = false;
        camHoldStart = Date.now();
        btnSuperCam?.classList.add('is-holding');
        camHoldIntervalId = setInterval(() => {
            const elapsed = Date.now() - camHoldStart;
            const ratio = Math.min(1, elapsed / CAM_HOLD_MS);
            if (camHoldFillEl) camHoldFillEl.style.transform = `scaleY(${ratio})`;
            const remSec = Math.max(1, Math.ceil((CAM_HOLD_MS - elapsed) / 1000));
            setSuperStatus('focusSuperCamHoldHint', 'warn', { sec: remSec }, superCountdownSec);
            if (elapsed >= CAM_HOLD_MS) {
                camHoldCompleted = true;
                cancelCamHold();
                playSwitchClick();
                autoResumeCamOnReturn = false;
                stopSuperCamera({ animate: true });
            }
        }, 50);
    };

    btnSuperCam?.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        e.stopPropagation();
        if (camActive && timerWorking) {
            beginCamHold();
        }
    });
    btnSuperCam?.addEventListener('pointerup', (e) => {
        e.stopPropagation();
        if (camHoldStart && !camHoldCompleted) {
            cancelCamHold();
            flashCamHoldHint(2.5);
        }
    });
    btnSuperCam?.addEventListener('pointerleave', () => {
        if (camHoldStart) cancelCamHold();
    });
    btnSuperCam?.addEventListener('pointercancel', () => {
        if (camHoldStart) cancelCamHold();
    });
    btnSuperCam?.addEventListener('click', (e) => {
        e.stopPropagation();
        if (camHoldCompleted) {
            camHoldCompleted = false;
            return;
        }
        if (camActive && timerWorking) {
            // Brief click/tap during active session -> refuse and show hold hint
            flashCamHoldHint(2.5);
            return;
        }
        playSwitchClick();
        autoResumeCamOnReturn = false;
        if (camActive) {
            stopSuperCamera({ animate: true });
        } else {
            startSuperCamera();
        }
    });

    const pickSpeakerInteractive = async () => {
        if (!canRouteSpeaker()) {
            renderSpeakerUI();
            return { ok: false, unsupported: true };
        }
        try {
            const device = await navigator.mediaDevices.selectAudioOutput();
            if (device && device.deviceId) {
                sinkId = device.deviceId;
                sinkLabel = (device.label || '').trim() || t('focusSpeakerDefault');
                savePrefs();
                const ctx = ensureAlarmContext();
                await applySinkToContext(ctx, sinkId);
                speakerFeedbackKey = 'focusSpeakerSelected';
                speakerFeedbackVars = { label: sinkLabel };
                renderSpeakerUI();
                WorkApp.settings?.refreshAudioOutput?.();
                return { ok: true, sinkId, sinkLabel };
            }
            return { ok: false, canceled: true };
        } catch (err) {
            if (err && err.name === 'NotAllowedError') return { ok: false, canceled: true };
            speakerFeedbackKey = 'focusSpeakerError';
            speakerFeedbackVars = null;
            renderSpeakerUI();
            return { ok: false, error: true };
        }
    };

    const setSpeakerSink = async (nextSinkId, nextLabel = '') => {
        sinkId = String(nextSinkId || '');
        sinkLabel = sinkId ? (String(nextLabel || '').trim() || t('focusSpeakerDefault')) : '';
        savePrefs();
        if (sinkId) {
            const ctx = ensureAlarmContext();
            await applySinkToContext(ctx, sinkId);
            speakerFeedbackKey = 'focusSpeakerSelected';
            speakerFeedbackVars = { label: sinkLabel };
        } else {
            speakerFeedbackKey = '';
            speakerFeedbackVars = null;
            if (alarmCtx && typeof alarmCtx.setSinkId === 'function') {
                alarmCtx.setSinkId('').catch(() => {});
            }
        }
        renderSpeakerUI();
        WorkApp.settings?.refreshAudioOutput?.();
    };

    const runTestAlarm = async () => {
        startKeepAlive();
        stopAlertCycle();
        const testToken = alertCycleToken;
        startSiren(1500);
        if (canSpeakTts()) {
            alertCycleTimerId = setTimeout(() => {
                if (testToken !== alertCycleToken) return;
                speakAlertPhrase('phone', () => {}, testToken);
            }, 1550);
        }
        const perm = await requestNotifPermission();
        if (perm === 'granted') {
            sendNotification(t('focusNotifTestTitle'), t('focusNotifTestBody'));
        }
    };

    btnPickSpeaker?.addEventListener('click', pickSpeakerInteractive);
    btnTestAlarm?.addEventListener('click', runTestAlarm);

    btnCheckinAck?.addEventListener('click', () => {
        checkinBannerEl?.classList.add('hidden');
        if (mode !== 'off') {
            startCheckinLoop();
        }
    });

    btnHardAction?.addEventListener('click', () => {
        if (isHardAlarming) {
            stopHardAlarm({ returned: false });
        } else if (superIsAwayAlerting) {
            superLastInputAt = Date.now();
            phoneSince = 0;
            gazeAwaySince = 0;
            drowsySince = 0;
            absentSince = 0;
            stopSuperAwayAlert();
            setSuperStatus(camActive ? 'focusSuperStatusWorking' : 'focusSuperStatusIdle', camActive ? 'working' : 'idle');
        } else {
            hardReturnedNotice = false;
            renderHardAlertUI();
        }
    });

    const markUserActivity = () => {
        superLastInputAt = Date.now();
        if (superIsAwayAlerting && (!camActive || aiFailed)) {
            stopSuperAwayAlert();
            setSuperStatus(aiFailed ? 'focusSuperStatusAiFallback' : 'focusSuperStatusIdle', 'idle');
        }
    };
    const unlockAudioForSafari = () => {
        if (isHardLike()) {
            if (!keepAliveOsc) {
                startKeepAlive();
            } else if (alarmCtx && alarmCtx.state === 'suspended') {
                alarmCtx.resume().catch(() => {});
            }
            refreshTtsVoices();
            if (!ttsPrimed && canSpeakTts()) {
                ttsPrimed = true;
                try {
                    const prime = new window.SpeechSynthesisUtterance('');
                    prime.volume = 0;
                    window.speechSynthesis.speak(prime);
                } catch {
                    // Ignore
                }
            }
        }
    };
    document.addEventListener('keydown', () => {
        markUserActivity();
        unlockAudioForSafari();
    }, { passive: true });
    document.addEventListener('pointerdown', () => {
        markUserActivity();
        unlockAudioForSafari();
    }, { passive: true });

    // Page-leave detection & off-session camera sleep:
    // 1. When paused/idle: leaving tab/window stops camera tracks (green Mac LED turns off) and resumes on return
    // 2. When working in Hard/Super Hard: visibilitychange (immediate) + blur/hasFocus (3s grace, unless dual-screen)
    document.addEventListener('visibilitychange', () => {
        if (!timerWorking) {
            if (document.hidden) sleepCameraAwayIfIdle();
            else resumeCameraOnReturnIfIdle();
            return;
        }
        if (!isHardLike()) return;
        if (document.hidden) {
            blurLostSince = 0;
            startHardAlarm();
        } else if (isHardAlarming) {
            stopHardAlarm({ returned: true });
        }
    });

    window.addEventListener('blur', () => {
        if (!timerWorking) {
            sleepCameraAwayIfIdle();
            return;
        }
        if (!isHardLike() || dualScreen) return;
        if (!blurLostSince) {
            blurLostSince = Date.now();
            renderCountdown();
        }
    });

    window.addEventListener('focus', () => {
        if (!timerWorking) {
            resumeCameraOnReturnIfIdle();
            return;
        }
        blurLostSince = 0;
        if (isHardAlarming && !document.hidden) {
            stopHardAlarm({ returned: true });
        } else {
            renderCountdown();
        }
    });

    window.addEventListener('beforeunload', (e) => {
        if (isHardLike() && timerWorking) {
            showExitOverlay({ playSound: false });
            e.preventDefault();
            e.returnValue = '';
        }
    });

    WorkApp.focusGuard = {
        getState() {
            return {
                mode,
                intervalMinutes,
                sinkId,
                sinkLabel,
                dualScreen,
                allowPaper,
                hasCalcSignature: Boolean(calcSignature),
                timerWorking,
                armed: isArmed(),
                isHardAlarming,
                superIsAwayAlerting,
                camActive,
                leaveCount
            };
        },
        shouldForfeitOnUnload() {
            return timerWorking && isHardLike();
        },
        requiresPauseGate() {
            return timerWorking && isHardLike();
        },
        requestUnlock(kind, onUnlocked) {
            openUnlockChallenge(kind, onUnlocked);
        },
        onTimerStateChange(working) {
            handleTimerStateChange(working);
        },
        stopAlarm() {
            stopHardAlarm({ returned: false });
            stopSuperAwayAlert();
        },
        canRouteSpeaker() {
            return canRouteSpeaker();
        },
        pickSpeaker() {
            return pickSpeakerInteractive();
        },
        setSpeakerSink(nextId, nextLabel) {
            return setSpeakerSink(nextId, nextLabel);
        },
        testAlarm() {
            return runTestAlarm();
        },
        applyPrefs(nextPrefs) {
            if (!nextPrefs || typeof nextPrefs !== 'object') return;
            const clean = store.sanitizeFocusGuardPrefs ? store.sanitizeFocusGuardPrefs(nextPrefs) : nextPrefs;
            intervalMinutes = clean.intervalMinutes;
            sinkId = clean.sinkId || '';
            sinkLabel = clean.sinkLabel || '';
            dualScreen = Boolean(clean.dualScreen);
            allowPaper = clean.allowPaper !== false;
            calcSignature = clean.calcSignature || null;
            setMode(clean.mode, { fromUser: false, persist: false });
        },
        refreshLanguage() {
            renderUI();
        }
    };

    // Initialize from stored preferences
    setMode(mode, { fromUser: false, persist: false });
})();
