(() => {
    const { store, i18n } = WorkApp;
    const { state, getTodayKey, formatDuration, formatGoalLabel } = store;
    const t = (key, vars) => (i18n ? i18n.t(key, vars) : key);
    const locale = () => (i18n ? i18n.getLocale() : 'fr-FR');

    const modal = document.getElementById('history-modal');
    const btnOpen = document.getElementById('btn-open-history');
    const btnClose = document.getElementById('btn-close-history');
    const headerTodayEl = document.getElementById('header-today-total');

    const statToday = document.getElementById('stat-today');
    const statWeek = document.getElementById('stat-week');
    const statAvg = document.getElementById('stat-avg');
    const statTotal = document.getElementById('stat-total');

    const chartEl = document.getElementById('history-chart');
    const legendEl = document.getElementById('history-subject-legend');
    const hoverInfoEl = document.getElementById('chart-hover-info');
    const progressThEl = document.getElementById('history-progress-th');
    const tbodyEl = document.getElementById('history-tbody');

    const btnToggleManual = document.getElementById('btn-toggle-manual');
    const manualForm = document.getElementById('manual-log-form');
    const manualDateInput = document.getElementById('manual-date');
    const manualSubjectSelect = document.getElementById('manual-subject');
    const manualMinsInput = document.getElementById('manual-mins');

    let isManualOpen = false;
    let hoveredDayKey = null;
    let selectedDayKey = null;

    const getDaySegments = (dateKey) => {
        const total = state.history[dateKey] || 0;
        if (total <= 0) return [];
        const dayMap = state.historyBySubject?.[dateKey] || {};
        const segments = [];
        let attributed = 0;

        (state.subjects || []).forEach((subj) => {
            const secs = dayMap[subj.id] || 0;
            if (secs > 0) {
                segments.push({ id: subj.id, name: subj.name, color: subj.color, secs });
                attributed += secs;
            }
        });

        const remainder = Math.max(0, total - attributed);
        if (remainder > 0) {
            segments.push({ id: '', name: t('subjectGeneral'), color: null, secs: remainder });
        }
        return segments;
    };

    const syncManualSubjects = (preferActive = false) => {
        if (!manualSubjectSelect) return;
        const prev = preferActive ? '' : manualSubjectSelect.value;
        manualSubjectSelect.textContent = '';

        const optNone = document.createElement('option');
        optNone.value = '';
        optNone.textContent = t('subjectNone');
        manualSubjectSelect.appendChild(optNone);

        (state.subjects || []).forEach((subj) => {
            const opt = document.createElement('option');
            opt.value = subj.id;
            opt.textContent = subj.name;
            manualSubjectSelect.appendChild(opt);
        });

        if (prev && (state.subjects || []).some(s => s.id === prev)) {
            manualSubjectSelect.value = prev;
        } else if (state.activeSubjectId) {
            manualSubjectSelect.value = state.activeSubjectId;
        } else {
            manualSubjectSelect.value = '';
        }
    };

    const formatReadableDate = (isoKey) => {
        const [y, m, d] = isoKey.split('-').map(Number);
        const dt = new Date(y, m - 1, d);
        return dt.toLocaleDateString(locale(), { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
    };

    const syncManualToggleLabel = () => {
        if (!btnToggleManual) return;
        btnToggleManual.textContent = t(isManualOpen ? 'toggleManualHide' : 'toggleManualShow');
        btnToggleManual.setAttribute('aria-expanded', String(isManualOpen));
        manualForm?.classList.toggle('hidden', !isManualOpen);
    };

    const refreshHeaderTotal = () => {
        const todaySecs = state.history[getTodayKey()] || 0;
        if (headerTodayEl) headerTodayEl.textContent = formatDuration(todaySecs);
    };

    const renderHistoryModal = () => {
        const todayKey = getTodayKey();
        const dailyGoalSeconds = Math.max(1800, (state.dailyGoalHours || 4) * 3600);
        const goalLabel = formatGoalLabel(state.dailyGoalHours || 4);
        const entries = Object.entries(state.history).sort((a, b) => b[0].localeCompare(a[0]));

        if (progressThEl) {
            progressThEl.textContent = t('colProgress', { goal: goalLabel });
        }

        // Statistiques globales (bandeau typographique unique)
        const todaySecs = state.history[todayKey] || 0;
        const totalSecs = entries.reduce((acc, [, s]) => acc + s, 0);
        const activeDays = entries.filter(([, s]) => s > 0).length;
        const avgSecs = activeDays > 0 ? totalSecs / activeDays : 0;

        let weekSecs = 0;
        const last14Days = [];
        for (let i = 13; i >= 0; i--) {
            const d = new Date();
            d.setDate(d.getDate() - i);
            const key = getTodayKey(d);
            const secs = state.history[key] || 0;
            if (i < 7) weekSecs += secs;
            last14Days.push({
                key,
                dayNum: String(d.getDate()).padStart(2, '0'),
                secs
            });
        }

        if (statToday) statToday.textContent = formatDuration(todaySecs);
        if (statWeek) statWeek.textContent = formatDuration(weekSecs);
        if (statAvg) statAvg.textContent = formatDuration(avgSecs);
        if (statTotal) statTotal.textContent = formatDuration(totalSecs);

        // Graphique 14 jours (barres empilées par matière, posées directement sur la surface)
        const maxSecs = Math.max(...last14Days.map(d => d.secs), 3600);
        const dayInfoMap = new Map();
        const formatBarInfo = (day, segments) => {
            const namedSegs = segments.filter(s => s.id);
            if (namedSegs.length > 0) {
                const detail = segments.map(s => `${s.name} ${formatDuration(s.secs)}`).join(' · ');
                return `${formatReadableDate(day.key)} — ${formatDuration(day.secs)} (${detail})`;
            }
            return `${formatReadableDate(day.key)} — ${formatDuration(day.secs)}`;
        };

        chartEl.textContent = '';

        last14Days.forEach((day) => {
            const col = document.createElement('div');
            col.className = 'bar-col' + (selectedDayKey === day.key ? ' is-selected' : '');
            col.tabIndex = 0;
            col.setAttribute('role', 'button');

            const fill = document.createElement('div');
            fill.className = 'bar-fill';
            const totalPx = day.secs > 0 ? Math.max(6, Math.round((day.secs / maxSecs) * 82)) : 2;
            fill.style.height = `${totalPx}px`;

            const segments = getDaySegments(day.key);
            const infoText = formatBarInfo(day, segments);
            dayInfoMap.set(day.key, infoText);
            col.setAttribute('aria-label', infoText);
            col.setAttribute('aria-pressed', String(selectedDayKey === day.key));

            if (day.secs === 0 || segments.length === 0) {
                fill.classList.add('is-empty');
            } else {
                fill.classList.add('is-stacked');
                segments.forEach((seg) => {
                    const segEl = document.createElement('div');
                    segEl.className = 'bar-seg';
                    segEl.style.flexGrow = String(seg.secs);
                    if (seg.color) {
                        segEl.style.backgroundColor = seg.color;
                    }
                    segEl.dataset.subjectId = seg.id;
                    fill.appendChild(segEl);
                });
            }

            const lbl = document.createElement('span');
            lbl.className = 'bar-day';
            lbl.textContent = day.dayNum;

            const toggleSelectDay = () => {
                selectedDayKey = selectedDayKey === day.key ? null : day.key;
                chartEl.querySelectorAll('.bar-col').forEach((other) => {
                    const active = other === col && selectedDayKey === day.key;
                    other.classList.toggle('is-selected', active);
                    other.setAttribute('aria-pressed', String(active));
                });
                hoverInfoEl.textContent = selectedDayKey ? (dayInfoMap.get(selectedDayKey) || t('chartHoverHint')) : t('chartHoverHint');
            };

            col.addEventListener('click', toggleSelectDay);
            col.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    toggleSelectDay();
                }
            });
            col.addEventListener('mouseenter', () => {
                hoveredDayKey = day.key;
                hoverInfoEl.textContent = infoText;
            });
            col.addEventListener('mouseleave', () => {
                hoveredDayKey = null;
                hoverInfoEl.textContent = selectedDayKey ? (dayInfoMap.get(selectedDayKey) || t('chartHoverHint')) : t('chartHoverHint');
            });

            col.append(fill, lbl);
            chartEl.appendChild(col);
        });

        if (hoveredDayKey && dayInfoMap.has(hoveredDayKey)) {
            hoverInfoEl.textContent = dayInfoMap.get(hoveredDayKey);
        } else if (selectedDayKey && dayInfoMap.has(selectedDayKey)) {
            hoverInfoEl.textContent = dayInfoMap.get(selectedDayKey);
        } else {
            hoverInfoEl.textContent = t('chartHoverHint');
        }

        // Légende compacte des matières (affichée uniquement si au moins une matière a du temps enregistré)
        if (legendEl) {
            legendEl.textContent = '';
            const totalsBySubj = new Map();
            let generalTotal = 0;
            let hasTagged = false;

            entries.forEach(([dateKey]) => {
                getDaySegments(dateKey).forEach((seg) => {
                    if (seg.id) {
                        hasTagged = true;
                        totalsBySubj.set(seg.id, (totalsBySubj.get(seg.id) || 0) + seg.secs);
                    } else {
                        generalTotal += seg.secs;
                    }
                });
            });

            if (hasTagged) {
                legendEl.classList.remove('hidden');
                const items = (state.subjects || [])
                    .filter(s => (totalsBySubj.get(s.id) || 0) > 0)
                    .map(s => ({ name: s.name, color: s.color, secs: totalsBySubj.get(s.id) || 0 }))
                    .sort((a, b) => b.secs - a.secs);
                if (generalTotal > 0) {
                    items.push({ name: t('subjectGeneral'), color: null, secs: generalTotal });
                }

                items.forEach((item) => {
                    const chip = document.createElement('span');
                    chip.className = 'subject-legend-item';
                    const dot = document.createElement('span');
                    dot.className = 'subject-dot';
                    if (item.color) dot.style.backgroundColor = item.color;
                    const nameSpan = document.createElement('span');
                    nameSpan.textContent = item.name;
                    const durSpan = document.createElement('span');
                    durSpan.className = 'subject-legend-dur';
                    durSpan.textContent = formatDuration(item.secs);
                    chip.append(dot, nameSpan, durSpan);
                    legendEl.appendChild(chip);
                });
            } else {
                legendEl.classList.add('hidden');
            }
        }

        syncManualSubjects();

        // Tableau détaillé (DOM sécurisé, sans innerHTML)
        tbodyEl.textContent = '';
        if (entries.length === 0) {
            const tr = document.createElement('tr');
            const td = document.createElement('td');
            td.colSpan = 3;
            td.className = 'history-empty-cell';
            td.textContent = t('historyEmpty');
            tr.appendChild(td);
            tbodyEl.appendChild(tr);
            return;
        }

        entries.forEach(([dateKey, secs]) => {
            const tr = document.createElement('tr');

            const tdDate = document.createElement('td');
            if (dateKey === todayKey) {
                const strong = document.createElement('strong');
                strong.textContent = t('todayLabel');
                tdDate.appendChild(strong);
            } else {
                tdDate.textContent = formatReadableDate(dateKey);
            }

            const tdDuration = document.createElement('td');
            tdDuration.className = 'mono-cell';
            tdDuration.textContent = formatDuration(secs);

            const tdProg = document.createElement('td');
            const track = document.createElement('div');
            track.className = 'prog-track';
            const fill = document.createElement('div');
            fill.className = 'prog-fill';
            const ratio = Math.min(100, Math.round((secs / dailyGoalSeconds) * 100));
            fill.style.width = `${ratio}%`;

            const daySegs = getDaySegments(dateKey);
            if (daySegs.length > 0 && daySegs.some(s => s.id)) {
                fill.classList.add('is-stacked');
                daySegs.forEach((seg) => {
                    const segEl = document.createElement('span');
                    segEl.className = 'prog-seg';
                    segEl.style.flexGrow = String(seg.secs);
                    if (seg.color) segEl.style.backgroundColor = seg.color;
                    segEl.title = `${seg.name} — ${formatDuration(seg.secs)}`;
                    fill.appendChild(segEl);
                });
            }
            track.appendChild(fill);
            tdProg.appendChild(track);

            tr.append(tdDate, tdDuration, tdProg);
            tbodyEl.appendChild(tr);
        });
    };

    btnOpen?.addEventListener('click', () => {
        isManualOpen = false;
        hoveredDayKey = null;
        selectedDayKey = null;
        syncManualToggleLabel();
        if (manualDateInput) manualDateInput.value = getTodayKey();
        renderHistoryModal();
        syncManualSubjects(true);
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
        }
    });

    btnToggleManual?.addEventListener('click', () => {
        isManualOpen = !isManualOpen;
        syncManualToggleLabel();
        if (isManualOpen && manualMinsInput) {
            manualMinsInput.focus();
        }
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

    manualForm?.addEventListener('submit', (e) => {
        e.preventDefault();
        const dateVal = manualDateInput.value;
        const minsVal = parseInt(manualMinsInput.value, 10);
        const subjVal = manualSubjectSelect?.value || '';
        if (!dateVal || Number.isNaN(minsVal) || minsVal === 0) return;

        store.setWorkMinutes(minsVal, dateVal, subjVal);
        manualMinsInput.value = '';
        renderHistoryModal();
    });

    WorkApp.history = {
        refreshHeaderTotal,
        renderHistoryModal,
        refreshLanguage() {
            syncManualToggleLabel();
            refreshHeaderTotal();
            renderHistoryModal();
        }
    };

    syncManualToggleLabel();
    refreshHeaderTotal();
})();
