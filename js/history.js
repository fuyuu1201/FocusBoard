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
    const hoverInfoEl = document.getElementById('chart-hover-info');
    const progressThEl = document.getElementById('history-progress-th');
    const tbodyEl = document.getElementById('history-tbody');

    const btnToggleManual = document.getElementById('btn-toggle-manual');
    const manualForm = document.getElementById('manual-log-form');
    const manualDateInput = document.getElementById('manual-date');
    const manualMinsInput = document.getElementById('manual-mins');

    let isManualOpen = false;
    let hoveredDayKey = null;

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

        // Graphique 14 jours (posé directement sur la surface)
        const maxSecs = Math.max(...last14Days.map(d => d.secs), 3600);
        chartEl.textContent = '';
        if (!hoveredDayKey) {
            hoverInfoEl.textContent = t('chartHoverHint');
        }

        last14Days.forEach((day) => {
            const col = document.createElement('div');
            col.className = 'bar-col';

            const fill = document.createElement('div');
            fill.className = 'bar-fill';
            const px = day.secs > 0 ? Math.max(6, Math.round((day.secs / maxSecs) * 82)) : 2;
            fill.style.height = `${px}px`;
            if (day.secs === 0) fill.classList.add('is-empty');

            const lbl = document.createElement('span');
            lbl.className = 'bar-day';
            lbl.textContent = day.dayNum;

            col.addEventListener('mouseenter', () => {
                hoveredDayKey = day.key;
                hoverInfoEl.textContent = `${formatReadableDate(day.key)} — ${formatDuration(day.secs)}`;
            });
            col.addEventListener('mouseleave', () => {
                hoveredDayKey = null;
                hoverInfoEl.textContent = t('chartHoverHint');
            });

            col.append(fill, lbl);
            chartEl.appendChild(col);
        });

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
            track.appendChild(fill);
            tdProg.appendChild(track);

            tr.append(tdDate, tdDuration, tdProg);
            tbodyEl.appendChild(tr);
        });
    };

    btnOpen?.addEventListener('click', () => {
        isManualOpen = false;
        hoveredDayKey = null;
        syncManualToggleLabel();
        if (manualDateInput) manualDateInput.value = getTodayKey();
        renderHistoryModal();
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
        if (!dateVal || Number.isNaN(minsVal) || minsVal === 0) return;

        store.setWorkMinutes(minsVal, dateVal);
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
