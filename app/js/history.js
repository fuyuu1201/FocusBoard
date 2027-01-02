(() => {
    const { store, i18n } = WorkApp;
    const { state, getTodayKey, formatDuration, formatGoalLabel } = store;
    const t = (key, vars) => (i18n ? i18n.t(key, vars) : key);
    const locale = () => (i18n ? i18n.getLocale() : 'fr-FR');

    const MAX_SPAN_DAYS = 1500;
    const NUMERIC_RANGES = new Set(['7', '14', '30', '90']);
    const GENERAL_EXPORT_HEX = '#857D74';

    const modal = document.getElementById('history-modal');
    const btnOpen = document.getElementById('btn-open-history');
    const btnClose = document.getElementById('btn-close-history');
    const btnExportXlsx = document.getElementById('btn-export-history-xlsx');
    const headerTodayEl = document.getElementById('header-today-total');

    const statToday = document.getElementById('stat-today');
    const statWeek = document.getElementById('stat-week');
    const statPeriodLabel = document.getElementById('stat-period-label');
    const statAvg = document.getElementById('stat-avg');
    const statTotal = document.getElementById('stat-total');

    const rangeTabsEl = document.getElementById('history-range-tabs');
    const windowNavEl = document.querySelector('.history-window-nav');
    const btnPrev = document.getElementById('btn-history-prev');
    const btnNext = document.getElementById('btn-history-next');
    const rangeLabelEl = document.getElementById('history-range-label');
    const customRangeEl = document.getElementById('history-custom-range');
    const customStartInput = document.getElementById('history-custom-start');
    const customEndInput = document.getElementById('history-custom-end');

    const chartScrollerEl = document.getElementById('history-chart-scroller');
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
    let editingDayKey = null;
    let activeRange = '30';
    let windowOffset = 0;
    let customStartKey = '';
    let customEndKey = '';

    const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

    const parseIsoKey = (isoKey) => {
        if (!ISO_DATE_RE.test(String(isoKey || ''))) return null;
        const [y, m, d] = isoKey.split('-').map(Number);
        const dt = new Date(y, m - 1, d);
        return Number.isNaN(dt.getTime()) ? null : dt;
    };

    const addDays = (dateObj, delta) => {
        const dt = new Date(dateObj.getFullYear(), dateObj.getMonth(), dateObj.getDate());
        dt.setDate(dt.getDate() + delta);
        return dt;
    };

    const diffDaysInclusive = (startDate, endDate) => {
        const a = Date.UTC(startDate.getFullYear(), startDate.getMonth(), startDate.getDate());
        const b = Date.UTC(endDate.getFullYear(), endDate.getMonth(), endDate.getDate());
        return Math.round((b - a) / 86400000) + 1;
    };

    const getIsoWeekKey = (dateObj) => {
        const dt = new Date(Date.UTC(dateObj.getFullYear(), dateObj.getMonth(), dateObj.getDate()));
        const dayNum = dt.getUTCDay() || 7;
        dt.setUTCDate(dt.getUTCDate() + 4 - dayNum);
        const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
        const weekNo = Math.ceil((((dt - yearStart) / 86400000) + 1) / 7);
        return `${dt.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
    };

    const round2 = (n) => Math.round(n * 100) / 100;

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
        const dt = parseIsoKey(isoKey);
        if (!dt) return isoKey;
        return dt.toLocaleDateString(locale(), { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
    };

    const formatShortDate = (isoKey) => {
        const dt = parseIsoKey(isoKey);
        if (!dt) return isoKey;
        return dt.toLocaleDateString(locale(), { day: 'numeric', month: 'short' });
    };

    const computeDateSpan = (todayKey) => {
        const todayDate = parseIsoKey(todayKey) || new Date();
        let startDate;
        let endDate;

        if (NUMERIC_RANGES.has(activeRange)) {
            const days = Number(activeRange);
            endDate = addDays(todayDate, -windowOffset * days);
            startDate = addDays(endDate, -(days - 1));
        } else if (activeRange === 'all') {
            const loggedKeys = Object.keys(state.history).filter((k) => ISO_DATE_RE.test(k)).sort();
            endDate = todayDate;
            if (loggedKeys.length > 0) {
                const earliest = parseIsoKey(loggedKeys[0]) || todayDate;
                const minStart = addDays(todayDate, -29);
                startDate = earliest < minStart ? earliest : minStart;
            } else {
                startDate = addDays(todayDate, -29);
            }
            if (diffDaysInclusive(startDate, endDate) > MAX_SPAN_DAYS) {
                startDate = addDays(endDate, -(MAX_SPAN_DAYS - 1));
            }
        } else {
            const defaultStart = addDays(todayDate, -29);
            startDate = parseIsoKey(customStartKey) || defaultStart;
            endDate = parseIsoKey(customEndKey) || todayDate;
            if (startDate > endDate) {
                const tmp = startDate;
                startDate = endDate;
                endDate = tmp;
            }
            if (diffDaysInclusive(startDate, endDate) > MAX_SPAN_DAYS) {
                startDate = addDays(endDate, -(MAX_SPAN_DAYS - 1));
            }
            customStartKey = getTodayKey(startDate);
            customEndKey = getTodayKey(endDate);
        }

        const startKey = getTodayKey(startDate);
        const endKey = getTodayKey(endDate);
        const totalDays = diffDaysInclusive(startDate, endDate);
        return { startDate, endDate, startKey, endKey, totalDays };
    };

    const syncRangeControls = (span) => {
        rangeTabsEl?.querySelectorAll('.range-btn').forEach((btn) => {
            const active = btn.dataset.range === activeRange;
            btn.classList.toggle('active', active);
            btn.setAttribute('aria-pressed', String(active));
        });

        const isNumeric = NUMERIC_RANGES.has(activeRange);
        windowNavEl?.classList.toggle('is-static', !isNumeric);
        if (btnPrev) btnPrev.classList.toggle('hidden', !isNumeric);
        if (btnNext) {
            btnNext.classList.toggle('hidden', !isNumeric);
            btnNext.disabled = windowOffset === 0;
        }
        if (rangeLabelEl) {
            rangeLabelEl.textContent = `${formatShortDate(span.startKey)} – ${formatShortDate(span.endKey)}`;
        }

        const isCustom = activeRange === 'custom';
        customRangeEl?.classList.toggle('hidden', !isCustom);
        if (isCustom) {
            if (customStartInput && customStartInput !== document.activeElement) {
                customStartInput.value = span.startKey;
            }
            if (customEndInput && customEndInput !== document.activeElement) {
                customEndInput.value = span.endKey;
            }
        }
    };

    const updateScrollEdgeClasses = () => {
        if (!chartScrollerEl) return;
        const maxScroll = Math.max(0, chartScrollerEl.scrollWidth - chartScrollerEl.clientWidth);
        chartScrollerEl.classList.toggle('more-start', chartScrollerEl.scrollLeft > 2);
        chartScrollerEl.classList.toggle('more-end', chartScrollerEl.scrollLeft < maxScroll - 2);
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

    const minutesNum = (secs) => (secs <= 0 ? 0 : secs < 60 ? round2(secs / 60) : Math.round(secs / 60));

    const computeLongestStreak = (activeKeySet) => {
        const sorted = Array.from(activeKeySet).sort();
        if (sorted.length === 0) return 0;
        let best = 1;
        let current = 1;
        for (let i = 1; i < sorted.length; i++) {
            const prev = parseIsoKey(sorted[i - 1]);
            const cur = parseIsoKey(sorted[i]);
            if (prev && cur && diffDaysInclusive(prev, cur) === 2) {
                current += 1;
                if (current > best) best = current;
            } else {
                current = 1;
            }
        }
        return best;
    };

    const buildXlsxForRange = () => {
        const xlsx = WorkApp.xlsxExport;
        if (!xlsx) return null;
        const { colLetter } = xlsx;

        const todayKey = getTodayKey();
        const span = computeDateSpan(todayKey);
        const dailyGoalSeconds = Math.max(1800, (state.dailyGoalHours || 4) * 3600);
        const goalLabel = formatGoalLabel(state.dailyGoalHours || 4);

        const rangeEntries = Object.entries(state.history)
            .filter(([k]) => k >= span.startKey && k <= span.endKey)
            .sort((a, b) => a[0].localeCompare(b[0]));

        const usedSubjectIds = new Set();
        let hasGeneralWithTagged = false;

        rangeEntries.forEach(([dateKey]) => {
            const segs = getDaySegments(dateKey);
            const hasTaggedInDay = segs.some((s) => s.id);
            segs.forEach((s) => {
                if (s.id) usedSubjectIds.add(s.id);
                else if (hasTaggedInDay && s.secs > 0) hasGeneralWithTagged = true;
            });
        });

        const subjectCols = (state.subjects || []).filter((s) => usedSubjectIds.has(s.id));
        const includeGeneralCol = subjectCols.length > 0 && (
            hasGeneralWithTagged || rangeEntries.some(([k]) => getDaySegments(k).some((s) => !s.id && s.secs > 0))
        );

        // --- Sheet 1: Journal (Daily Log) ---
        const logHeader = [
            { value: t('csvColDate'), style: 'header' },
            { value: t('xlsxColDay'), style: 'header' },
            { value: t('csvColTotalMin'), style: 'header' },
            { value: t('csvColTotalHours'), style: 'header' },
            { value: t('csvColFormatted'), style: 'header' },
            { value: t('csvColGoalPct', { goal: goalLabel }), style: 'header' },
            ...subjectCols.map((s) => ({
                value: t('csvSubjectUnit', { name: s.name }),
                style: 'header',
                colorHex: s.color
            })),
            ...(includeGeneralCol ? [{
                value: t('csvSubjectUnit', { name: t('subjectGeneral') }),
                style: 'header',
                colorHex: GENERAL_EXPORT_HEX
            }] : [])
        ];

        const logRows = [logHeader];
        let sumTotalSecs = 0;
        let sumTotalMin = 0;
        let sumGoalPct = 0;
        const subjectTotals = new Map();
        const activeKeySet = new Set();
        let bestDay = null;

        rangeEntries.forEach(([dateKey, secs]) => {
            const dt = parseIsoKey(dateKey);
            const dayShort = dt ? dt.toLocaleDateString(locale(), { weekday: 'short' }) : '';
            const segMap = new Map();
            getDaySegments(dateKey).forEach((s) => segMap.set(s.id, s.secs));

            const minVal = minutesNum(secs);
            const hrVal = round2(secs / 3600);
            const goalPct = Math.round((secs / dailyGoalSeconds) * 100);

            if (secs > 0) {
                activeKeySet.add(dateKey);
                if (!bestDay || secs > bestDay.secs) bestDay = { dateKey, secs };
            }
            sumTotalSecs += secs;
            sumTotalMin += minVal;
            sumGoalPct += goalPct;

            subjectCols.forEach((s) => {
                subjectTotals.set(s.id, (subjectTotals.get(s.id) || 0) + (segMap.get(s.id) || 0));
            });
            if (includeGeneralCol) {
                subjectTotals.set('', (subjectTotals.get('') || 0) + (segMap.get('') || 0));
            }

            logRows.push([
                { value: dateKey, style: 'textCenter', raw: true },
                { value: dayShort, style: 'text' },
                { type: 'number', value: minVal, style: 'int' },
                { type: 'number', value: hrVal, style: 'dec' },
                { value: formatDuration(secs), style: 'textCenter', raw: true },
                { type: 'number', value: goalPct, style: 'pct' },
                ...subjectCols.map((s) => ({ type: 'number', value: minutesNum(segMap.get(s.id) || 0), style: 'int' })),
                ...(includeGeneralCol ? [{ type: 'number', value: minutesNum(segMap.get('') || 0), style: 'int' }] : [])
            ]);
        });

        const nRows = rangeEntries.length;
        if (nRows > 0) {
            const firstR = 2;
            const lastR = nRows + 1;
            const sumHoursCached = round2(sumTotalSecs / 3600);
            const avgSecs = activeKeySet.size > 0 ? sumTotalSecs / activeKeySet.size : sumTotalSecs / nRows;

            const totalRow = [
                { value: t('xlsxRowTotal'), style: 'totalLabel', raw: true },
                { value: '', style: 'totalLabel', raw: true },
                { formula: `SUM(C${firstR}:C${lastR})`, cached: round2(sumTotalMin), style: 'totalInt' },
                { formula: `SUM(D${firstR}:D${lastR})`, cached: sumHoursCached, style: 'totalDec' },
                { value: formatDuration(sumTotalSecs), style: 'totalLabel', raw: true },
                { value: '—', style: 'totalLabel', raw: true }
            ];

            const avgRow = [
                { value: t('xlsxRowAvg'), style: 'avgLabel', raw: true },
                { value: '', style: 'avgLabel', raw: true },
                { formula: `AVERAGE(C${firstR}:C${lastR})`, cached: round2(sumTotalMin / nRows), style: 'avgInt' },
                { formula: `AVERAGE(D${firstR}:D${lastR})`, cached: round2(sumHoursCached / nRows), style: 'avgDec' },
                { value: formatDuration(avgSecs), style: 'avgLabel', raw: true },
                { formula: `AVERAGE(F${firstR}:F${lastR})`, cached: Math.round(sumGoalPct / nRows), style: 'avgPct' }
            ];

            let colIdx = 6;
            subjectCols.forEach((s) => {
                const letter = colLetter(colIdx++);
                const sMin = minutesNum(subjectTotals.get(s.id) || 0);
                totalRow.push({ formula: `SUM(${letter}${firstR}:${letter}${lastR})`, cached: sMin, style: 'totalInt' });
                avgRow.push({ formula: `AVERAGE(${letter}${firstR}:${letter}${lastR})`, cached: round2(sMin / nRows), style: 'avgInt' });
            });
            if (includeGeneralCol) {
                const letter = colLetter(colIdx++);
                const gMin = minutesNum(subjectTotals.get('') || 0);
                totalRow.push({ formula: `SUM(${letter}${firstR}:${letter}${lastR})`, cached: gMin, style: 'totalInt' });
                avgRow.push({ formula: `AVERAGE(${letter}${firstR}:${letter}${lastR})`, cached: round2(gMin / nRows), style: 'avgInt' });
            }

            logRows.push(totalRow, avgRow);
        }

        // --- Sheet 2: Statistiques (Analytics) ---
        const statsRows = [];
        const addBanner = (title) => {
            statsRows.push([
                { value: title, style: 'section', raw: true },
                { value: '', style: 'section', raw: true },
                { value: '', style: 'section', raw: true },
                { value: '', style: 'section', raw: true },
                { value: '', style: 'section', raw: true },
                { value: '', style: 'section', raw: true }
            ]);
        };

        // Calendar buckets across the selected interval
        const weekdayOcc = [0, 0, 0, 0, 0, 0, 0]; // Mon=0 .. Sun=6
        const weekdayActive = [0, 0, 0, 0, 0, 0, 0];
        const weekdaySecs = [0, 0, 0, 0, 0, 0, 0];

        const weeksMap = new Map();
        const monthsMap = new Map();
        const yearsMap = new Map();

        for (let i = 0; i < span.totalDays; i++) {
            const d = addDays(span.startDate, i);
            const k = getTodayKey(d);
            const secs = state.history[k] || 0;
            const wdIdx = (d.getDay() + 6) % 7; // Mon=0 .. Sun=6

            weekdayOcc[wdIdx] += 1;
            weekdaySecs[wdIdx] += secs;
            if (secs > 0) weekdayActive[wdIdx] += 1;

            const wkKey = getIsoWeekKey(d);
            if (!weeksMap.has(wkKey)) weeksMap.set(wkKey, { secs: 0, activeDays: 0 });
            const wk = weeksMap.get(wkKey);
            wk.secs += secs;
            if (secs > 0) wk.activeDays += 1;

            const moKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
            if (!monthsMap.has(moKey)) monthsMap.set(moKey, { secs: 0, activeDays: 0 });
            const mo = monthsMap.get(moKey);
            mo.secs += secs;
            if (secs > 0) mo.activeDays += 1;

            const yrKey = String(d.getFullYear());
            if (!yearsMap.has(yrKey)) yearsMap.set(yrKey, { secs: 0, activeDays: 0, activeMonths: new Set() });
            const yr = yearsMap.get(yrKey);
            yr.secs += secs;
            if (secs > 0) {
                yr.activeDays += 1;
                yr.activeMonths.add(moKey);
            }
        }

        const totalHours = round2(sumTotalSecs / 3600);
        const activeDayCount = activeKeySet.size;
        const avgActiveDaySecs = activeDayCount > 0 ? sumTotalSecs / activeDayCount : 0;
        const weekCount = Math.max(1, weeksMap.size);
        const monthCount = Math.max(1, monthsMap.size);
        const yearCount = Math.max(1, yearsMap.size);
        const longestStreak = computeLongestStreak(activeKeySet);

        // 1. Overview
        addBanner(t('xlsxSecOverview'));
        statsRows.push([
            { value: t('xlsxMetric'), style: 'header', raw: true },
            { value: t('xlsxValue'), style: 'header', raw: true },
            { value: t('xlsxHours'), style: 'header', raw: true }
        ]);
        statsRows.push([
            { value: t('xlsxMetricPeriod'), style: 'keyLabel', raw: true },
            { value: `${span.startKey} → ${span.endKey}`, style: 'text', raw: true },
            { type: 'number', value: span.totalDays, style: 'int' }
        ]);
        statsRows.push([
            { value: t('xlsxMetricGoal'), style: 'keyLabel', raw: true },
            { value: goalLabel, style: 'text', raw: true },
            { type: 'number', value: round2(dailyGoalSeconds / 3600), style: 'dec' }
        ]);
        statsRows.push([
            { value: t('xlsxMetricActiveDays'), style: 'keyLabel', raw: true },
            { value: `${activeDayCount} / ${span.totalDays}`, style: 'text', raw: true },
            { type: 'number', value: Math.round((activeDayCount / Math.max(1, span.totalDays)) * 100), style: 'pct' }
        ]);
        statsRows.push([
            { value: t('xlsxMetricTotal'), style: 'keyLabel', raw: true },
            { value: formatDuration(sumTotalSecs), style: 'text', raw: true },
            { type: 'number', value: totalHours, style: 'dec' }
        ]);
        statsRows.push([
            { value: t('xlsxMetricAvgActiveDay'), style: 'keyLabel', raw: true },
            { value: formatDuration(avgActiveDaySecs), style: 'text', raw: true },
            { type: 'number', value: round2(avgActiveDaySecs / 3600), style: 'dec' }
        ]);
        statsRows.push([
            { value: t('xlsxMetricAvgWeek'), style: 'keyLabel', raw: true },
            { value: formatDuration(sumTotalSecs / weekCount), style: 'text', raw: true },
            { type: 'number', value: round2(sumTotalSecs / 3600 / weekCount), style: 'dec' }
        ]);
        statsRows.push([
            { value: t('xlsxMetricAvgMonth'), style: 'keyLabel', raw: true },
            { value: formatDuration(sumTotalSecs / monthCount), style: 'text', raw: true },
            { type: 'number', value: round2(sumTotalSecs / 3600 / monthCount), style: 'dec' }
        ]);
        statsRows.push([
            { value: t('xlsxMetricAvgYear'), style: 'keyLabel', raw: true },
            { value: formatDuration(sumTotalSecs / yearCount), style: 'text', raw: true },
            { type: 'number', value: round2(sumTotalSecs / 3600 / yearCount), style: 'dec' }
        ]);
        statsRows.push([
            { value: t('xlsxMetricBestDay'), style: 'keyLabel', raw: true },
            { value: bestDay ? `${bestDay.dateKey} (${formatDuration(bestDay.secs)})` : '—', style: 'text', raw: true },
            bestDay ? { type: 'number', value: round2(bestDay.secs / 3600), style: 'dec' } : { value: '—', style: 'textCenter', raw: true }
        ]);
        statsRows.push([
            { value: t('xlsxMetricStreak'), style: 'keyLabel', raw: true },
            { value: t('xlsxStreakDays', { count: longestStreak }), style: 'text', raw: true },
            { type: 'number', value: longestStreak, style: 'int' }
        ]);

        // 2. By Subject
        const subjectList = [
            ...subjectCols.map((s) => ({ id: s.id, name: s.name, color: s.color, secs: subjectTotals.get(s.id) || 0 })),
            ...(includeGeneralCol ? [{ id: '', name: t('subjectGeneral'), color: GENERAL_EXPORT_HEX, secs: subjectTotals.get('') || 0 }] : [])
        ].sort((a, b) => b.secs - a.secs);

        if (subjectList.length > 0) {
            statsRows.push([]);
            addBanner(t('xlsxSecSubjects'));
            statsRows.push([
                { value: t('xlsxColSubject'), style: 'header', raw: true },
                { value: t('csvColTotalMin'), style: 'header', raw: true },
                { value: t('csvColTotalHours'), style: 'header', raw: true },
                { value: t('csvColFormatted'), style: 'header', raw: true },
                { value: t('xlsxColSharePct'), style: 'header', raw: true },
                { value: t('xlsxColAvgActiveMin'), style: 'header', raw: true }
            ]);
            const subFirstR = statsRows.length + 1;
            subjectList.forEach((s) => {
                const share = sumTotalSecs > 0 ? Math.round((s.secs / sumTotalSecs) * 100) : 0;
                const sMin = minutesNum(s.secs);
                statsRows.push([
                    { value: s.name, colorHex: s.color, style: 'label' },
                    { type: 'number', value: sMin, style: 'int' },
                    { type: 'number', value: round2(s.secs / 3600), style: 'dec' },
                    { value: formatDuration(s.secs), style: 'textCenter', raw: true },
                    { type: 'number', value: share, style: 'pct' },
                    { type: 'number', value: activeDayCount > 0 ? Math.round(sMin / activeDayCount) : 0, style: 'int' }
                ]);
            });
            const subLastR = statsRows.length;
            statsRows.push([
                { value: t('xlsxRowTotal'), style: 'totalLabel', raw: true },
                { formula: `SUM(B${subFirstR}:B${subLastR})`, cached: round2(sumTotalMin), style: 'totalInt' },
                { formula: `SUM(C${subFirstR}:C${subLastR})`, cached: totalHours, style: 'totalDec' },
                { value: formatDuration(sumTotalSecs), style: 'totalLabel', raw: true },
                { formula: `SUM(E${subFirstR}:E${subLastR})`, cached: 100, style: 'totalPct' },
                { value: '—', style: 'totalLabel', raw: true }
            ]);
        }

        // 3. Average by Weekday (Monday -> Sunday)
        statsRows.push([]);
        addBanner(t('xlsxSecWeekdays'));
        statsRows.push([
            { value: t('xlsxColDay'), style: 'header', raw: true },
            { value: t('xlsxColActiveDays'), style: 'header', raw: true },
            { value: t('csvColTotalHours'), style: 'header', raw: true },
            { value: t('xlsxColAvgActiveH'), style: 'header', raw: true },
            { value: t('xlsxMetricAvgActiveDay'), style: 'header', raw: true },
            { value: t('xlsxColAvgCalH'), style: 'header', raw: true }
        ]);
        const wdFirstR = statsRows.length + 1;
        let wdSumAvgActiveH = 0;
        let wdSumAvgCalH = 0;
        for (let i = 0; i < 7; i++) {
            const act = weekdayActive[i];
            const occ = Math.max(1, weekdayOcc[i]);
            const secs = weekdaySecs[i];
            const avgActSecs = act > 0 ? secs / act : 0;
            const avgActH = round2(avgActSecs / 3600);
            const avgCalH = round2(secs / 3600 / occ);
            wdSumAvgActiveH += avgActH;
            wdSumAvgCalH += avgCalH;
            statsRows.push([
                { value: t(`xlsxWeekday${i + 1}`), style: 'text', raw: true },
                { type: 'number', value: act, style: 'int' },
                { type: 'number', value: round2(secs / 3600), style: 'dec' },
                { type: 'number', value: avgActH, style: 'dec' },
                { value: formatDuration(avgActSecs), style: 'textCenter', raw: true },
                { type: 'number', value: avgCalH, style: 'dec' }
            ]);
        }
        const wdLastR = statsRows.length;
        statsRows.push([
            { value: t('xlsxRowAvgGeneral'), style: 'avgLabel', raw: true },
            { formula: `AVERAGE(B${wdFirstR}:B${wdLastR})`, cached: round2(activeDayCount / 7), style: 'avgDec' },
            { formula: `AVERAGE(C${wdFirstR}:C${wdLastR})`, cached: round2(totalHours / 7), style: 'avgDec' },
            { formula: `AVERAGE(D${wdFirstR}:D${wdLastR})`, cached: round2(wdSumAvgActiveH / 7), style: 'avgDec' },
            { value: '—', style: 'avgLabel', raw: true },
            { formula: `AVERAGE(F${wdFirstR}:F${wdLastR})`, cached: round2(wdSumAvgCalH / 7), style: 'avgDec' }
        ]);

        // Helper for Weekly / Monthly / Yearly breakdown sections
        const appendPeriodSection = (bannerKey, colKey, avgLabelKey, mapObj, isYearly = false) => {
            const keys = Array.from(mapObj.keys()).sort();
            if (keys.length === 0) return;
            statsRows.push([]);
            addBanner(t(bannerKey));
            statsRows.push([
                { value: t(colKey), style: 'header', raw: true },
                { value: t('xlsxColActiveDays'), style: 'header', raw: true },
                { value: t('csvColTotalHours'), style: 'header', raw: true },
                { value: t('csvColFormatted'), style: 'header', raw: true },
                { value: t(isYearly ? 'xlsxColAvgActiveMonthH' : 'xlsxColAvgActiveH'), style: 'header', raw: true }
            ]);
            const firstR = statsRows.length + 1;
            let totalH = 0;
            let totalAct = 0;
            keys.forEach((k) => {
                const entry = mapObj.get(k);
                const h = round2(entry.secs / 3600);
                const denom = isYearly ? Math.max(1, entry.activeMonths.size) : Math.max(1, entry.activeDays);
                const avgH = entry.secs > 0 ? round2(entry.secs / 3600 / denom) : 0;
                totalH += h;
                totalAct += entry.activeDays;
                statsRows.push([
                    { value: k, style: 'textCenter', raw: true },
                    { type: 'number', value: entry.activeDays, style: 'int' },
                    { type: 'number', value: h, style: 'dec' },
                    { value: formatDuration(entry.secs), style: 'textCenter', raw: true },
                    { type: 'number', value: avgH, style: 'dec' }
                ]);
            });
            const lastR = statsRows.length;
            statsRows.push([
                { value: t('xlsxRowTotal'), style: 'totalLabel', raw: true },
                { formula: `SUM(B${firstR}:B${lastR})`, cached: totalAct, style: 'totalInt' },
                { formula: `SUM(C${firstR}:C${lastR})`, cached: round2(totalH), style: 'totalDec' },
                { value: formatDuration(sumTotalSecs), style: 'totalLabel', raw: true },
                { value: '—', style: 'totalLabel', raw: true }
            ]);
            statsRows.push([
                { value: t(avgLabelKey), style: 'avgLabel', raw: true },
                { formula: `AVERAGE(B${firstR}:B${lastR})`, cached: round2(totalAct / keys.length), style: 'avgDec' },
                { formula: `AVERAGE(C${firstR}:C${lastR})`, cached: round2(totalH / keys.length), style: 'avgDec' },
                { value: formatDuration(sumTotalSecs / keys.length), style: 'avgLabel', raw: true },
                { value: '—', style: 'avgLabel', raw: true }
            ]);
        };

        appendPeriodSection('xlsxSecWeeks', 'xlsxColWeek', 'xlsxRowAvgWeek', weeksMap);
        appendPeriodSection('xlsxSecMonths', 'xlsxColMonth', 'xlsxRowAvgMonth', monthsMap);
        appendPeriodSection('xlsxSecYears', 'xlsxColYear', 'xlsxRowAvgYear', yearsMap, true);

        const sheets = [
            { name: t('xlsxSheetLog'), rows: logRows, freezeHeader: true },
            { name: t('xlsxSheetStats'), rows: statsRows, freezeHeader: false }
        ];

        const filename = activeRange === 'all'
            ? `focusboard-history-all-${todayKey}.xlsx`
            : `focusboard-history-${span.startKey}_${span.endKey}.xlsx`;

        return {
            filename,
            blob: xlsx.buildWorkbookBlob(sheets),
            span,
            rowCount: rangeEntries.length
        };
    };

    const exportHistoryXlsx = () => {
        const result = buildXlsxForRange();
        if (!result) return;
        const url = URL.createObjectURL(result.blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = result.filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    };

    const renderHistoryModal = ({ scrollToLatest = false } = {}) => {
        const todayKey = getTodayKey();
        const dailyGoalSeconds = Math.max(1800, (state.dailyGoalHours || 4) * 3600);
        const goalLabel = formatGoalLabel(state.dailyGoalHours || 4);
        const allEntries = Object.entries(state.history).sort((a, b) => b[0].localeCompare(a[0]));
        const span = computeDateSpan(todayKey);
        const rangeEntries = allEntries.filter(([k]) => k >= span.startKey && k <= span.endKey);

        const hasAnyTaggedInRange = rangeEntries.some(([dateKey]) =>
            getDaySegments(dateKey).some((seg) => Boolean(seg.id))
        );

        syncRangeControls(span);

        if (progressThEl) {
            progressThEl.textContent = t('colProgress', { goal: goalLabel });
        }

        // Statistiques globales & sur la période sélectionnée
        const todaySecs = state.history[todayKey] || 0;
        const totalSecs = allEntries.reduce((acc, [, s]) => acc + s, 0);
        const rangeTotalSecs = rangeEntries.reduce((acc, [, s]) => acc + s, 0);
        const rangeActiveDays = rangeEntries.filter(([, s]) => s > 0).length;
        const avgSecs = rangeActiveDays > 0 ? rangeTotalSecs / rangeActiveDays : 0;

        if (statPeriodLabel) {
            statPeriodLabel.textContent = NUMERIC_RANGES.has(activeRange)
                ? t('statPeriodDays', { days: activeRange })
                : t('statPeriodRange');
        }
        if (statToday) statToday.textContent = formatDuration(todaySecs);
        if (statWeek) statWeek.textContent = formatDuration(rangeTotalSecs);
        if (statAvg) statAvg.textContent = formatDuration(avgSecs);
        if (statTotal) statTotal.textContent = formatDuration(totalSecs);

        // Construction des jours de l'intervalle pour le graphique scrollable
        const daysList = [];
        for (let i = 0; i < span.totalDays; i++) {
            const d = addDays(span.startDate, i);
            const key = getTodayKey(d);
            const secs = state.history[key] || 0;
            const isFirstOfMonth = d.getDate() === 1;
            const showMonth = i === 0 || isFirstOfMonth;
            const monthLabel = showMonth
                ? d.toLocaleDateString(locale(), { month: 'short' }).replace(/\.$/, '')
                : '';
            daysList.push({
                key,
                dayNum: String(d.getDate()).padStart(2, '0'),
                monthLabel,
                isMonthStart: isFirstOfMonth && i > 0,
                isToday: key === todayKey,
                secs
            });
        }

        const maxSecs = Math.max(...daysList.map(d => d.secs), 3600);
        const dayInfoMap = new Map();
        const formatBarInfo = (day, segments) => {
            const namedSegs = segments.filter(s => s.id);
            if (namedSegs.length > 0) {
                const detail = segments.map(s => `${s.name} ${formatDuration(s.secs)}`).join(' · ');
                return `${formatReadableDate(day.key)} — ${formatDuration(day.secs)} (${detail})`;
            }
            return `${formatReadableDate(day.key)} — ${formatDuration(day.secs)}`;
        };

        chartEl.classList.toggle('is-fit', daysList.length <= 7);
        chartEl.textContent = '';

        daysList.forEach((day) => {
            const col = document.createElement('div');
            let cls = 'bar-col';
            if (selectedDayKey === day.key) cls += ' is-selected';
            if (day.isMonthStart) cls += ' is-month-start';
            if (day.isToday) cls += ' is-today';
            col.className = cls;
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
                    segEl.className = 'bar-seg' + (!seg.id && hasAnyTaggedInRange ? ' is-general' : '');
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

            const monthEl = document.createElement('span');
            monthEl.className = 'bar-month';
            monthEl.textContent = day.monthLabel;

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

            col.append(fill, lbl, monthEl);
            chartEl.appendChild(col);
        });

        if (hoveredDayKey && dayInfoMap.has(hoveredDayKey)) {
            hoverInfoEl.textContent = dayInfoMap.get(hoveredDayKey);
        } else if (selectedDayKey && dayInfoMap.has(selectedDayKey)) {
            hoverInfoEl.textContent = dayInfoMap.get(selectedDayKey);
        } else {
            hoverInfoEl.textContent = t('chartHoverHint');
        }

        if (chartScrollerEl) {
            if (scrollToLatest) {
                requestAnimationFrame(() => {
                    chartScrollerEl.scrollLeft = chartScrollerEl.scrollWidth;
                    updateScrollEdgeClasses();
                });
            } else {
                requestAnimationFrame(updateScrollEdgeClasses);
            }
        }

        // Légende compacte des matières sur la période affichée
        if (legendEl) {
            legendEl.textContent = '';
            const totalsBySubj = new Map();
            let generalTotal = 0;

            rangeEntries.forEach(([dateKey]) => {
                getDaySegments(dateKey).forEach((seg) => {
                    if (seg.id) {
                        totalsBySubj.set(seg.id, (totalsBySubj.get(seg.id) || 0) + seg.secs);
                    } else {
                        generalTotal += seg.secs;
                    }
                });
            });

            if (hasAnyTaggedInRange) {
                legendEl.classList.remove('hidden');
                const items = (state.subjects || [])
                    .filter(s => (totalsBySubj.get(s.id) || 0) > 0)
                    .map(s => ({ id: s.id, name: s.name, color: s.color, secs: totalsBySubj.get(s.id) || 0 }))
                    .sort((a, b) => b.secs - a.secs);
                if (generalTotal > 0) {
                    items.push({ id: '', name: t('subjectGeneral'), color: null, secs: generalTotal });
                }

                items.forEach((item) => {
                    const chip = document.createElement('span');
                    chip.className = 'subject-legend-item';
                    const dot = document.createElement('span');
                    dot.className = 'subject-dot' + (!item.id ? ' is-general' : '');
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
        if (allEntries.length === 0 || rangeEntries.length === 0) {
            const tr = document.createElement('tr');
            const td = document.createElement('td');
            td.colSpan = 4;
            td.className = 'history-empty-cell';
            td.textContent = allEntries.length === 0 ? t('historyEmpty') : t('historyEmptyRange');
            tr.appendChild(td);
            tbodyEl.appendChild(tr);
            return;
        }

        const createPencilIcon = () => {
            const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
            svg.setAttribute('width', '13');
            svg.setAttribute('height', '13');
            svg.setAttribute('viewBox', '0 0 24 24');
            svg.setAttribute('fill', 'none');
            svg.setAttribute('stroke', 'currentColor');
            svg.setAttribute('stroke-width', '2');
            svg.setAttribute('stroke-linecap', 'round');
            svg.setAttribute('stroke-linejoin', 'round');
            svg.setAttribute('aria-hidden', 'true');
            const p1 = document.createElementNS('http://www.w3.org/2000/svg', 'path');
            p1.setAttribute('d', 'M12 20h9');
            const p2 = document.createElementNS('http://www.w3.org/2000/svg', 'path');
            p2.setAttribute('d', 'M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5z');
            svg.append(p1, p2);
            return svg;
        };

        rangeEntries.forEach(([dateKey, secs]) => {
            const tr = document.createElement('tr');
            tr.dataset.dateKey = dateKey;
            const isEditing = editingDayKey === dateKey;
            if (isEditing) tr.classList.add('is-editing');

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
                    segEl.className = 'prog-seg' + (!seg.id ? ' is-general' : '');
                    segEl.style.flexGrow = String(seg.secs);
                    if (seg.color) segEl.style.backgroundColor = seg.color;
                    segEl.title = `${seg.name} — ${formatDuration(seg.secs)}`;
                    fill.appendChild(segEl);
                });
            }
            track.appendChild(fill);
            tdProg.appendChild(track);

            const tdActions = document.createElement('td');
            tdActions.className = 'history-actions-cell';
            const editBtn = document.createElement('button');
            editBtn.type = 'button';
            editBtn.className = 'history-edit-btn';
            editBtn.title = t('historyEditAria');
            editBtn.setAttribute('aria-label', t('historyEditAria'));
            editBtn.setAttribute('aria-expanded', String(isEditing));
            editBtn.appendChild(createPencilIcon());
            editBtn.addEventListener('click', () => {
                editingDayKey = editingDayKey === dateKey ? null : dateKey;
                renderHistoryModal();
                if (editingDayKey === dateKey) {
                    tbodyEl.querySelector('.history-edit-row .history-edit-hrs')?.focus();
                }
            });
            tdActions.appendChild(editBtn);

            tr.append(tdDate, tdDuration, tdProg, tdActions);
            tbodyEl.appendChild(tr);

            if (isEditing) {
                const editTr = document.createElement('tr');
                editTr.className = 'history-edit-row';
                const editTd = document.createElement('td');
                editTd.colSpan = 4;

                const form = document.createElement('form');
                form.className = 'history-edit-form';

                const editSegs = daySegs.length > 0
                    ? daySegs
                    : [{ id: '', name: t('colDuration'), color: null, secs }];

                editSegs.forEach((seg) => {
                    const segRow = document.createElement('div');
                    segRow.className = 'history-edit-seg-row';
                    segRow.dataset.subjectId = seg.id;

                    const segLabel = document.createElement('span');
                    segLabel.className = 'history-edit-seg-label';
                    const dot = document.createElement('span');
                    dot.className = 'subject-dot' + (!seg.id ? ' is-general' : '');
                    if (seg.color) dot.style.backgroundColor = seg.color;
                    const labelText = document.createElement('span');
                    const displaySegName = seg.id
                        ? seg.name
                        : (editSegs.length === 1 ? t('colDuration') : t('subjectGeneral'));
                    labelText.textContent = displaySegName;
                    segLabel.append(dot, labelText);

                    const inputsWrap = document.createElement('div');
                    inputsWrap.className = 'history-edit-time-inputs';

                    const hrs = Math.floor(seg.secs / 3600);
                    const mins = Math.floor((seg.secs % 3600) / 60);

                    const hrsInput = document.createElement('input');
                    hrsInput.type = 'number';
                    hrsInput.className = 'history-edit-hrs';
                    hrsInput.min = '0';
                    hrsInput.max = '24';
                    hrsInput.step = '1';
                    hrsInput.value = String(hrs);
                    hrsInput.setAttribute('aria-label', t('historyEditHoursAria', { name: displaySegName }));

                    const hrsUnit = document.createElement('span');
                    hrsUnit.className = 'history-edit-unit';
                    hrsUnit.textContent = 'h';

                    const minsInput = document.createElement('input');
                    minsInput.type = 'number';
                    minsInput.className = 'history-edit-mins';
                    minsInput.min = '0';
                    minsInput.max = '59';
                    minsInput.step = '1';
                    minsInput.value = String(mins);
                    minsInput.setAttribute('aria-label', t('historyEditMinsAria', { name: displaySegName }));

                    const minsUnit = document.createElement('span');
                    minsUnit.className = 'history-edit-unit';
                    minsUnit.textContent = 'm';

                    inputsWrap.append(hrsInput, hrsUnit, minsInput, minsUnit);
                    segRow.append(segLabel, inputsWrap);
                    form.appendChild(segRow);
                });

                const actionsRow = document.createElement('div');
                actionsRow.className = 'history-edit-actions';

                const delWrap = document.createElement('div');
                delWrap.className = 'history-edit-delete-wrap';

                const delBtn = document.createElement('button');
                delBtn.type = 'button';
                delBtn.className = 'small-btn is-danger history-edit-delete-btn';
                delBtn.textContent = t('historyEditDelete');

                const delConfirm = document.createElement('div');
                delConfirm.className = 'history-edit-delete-confirm hidden';

                const delQ = document.createElement('span');
                delQ.className = 'reset-confirm-label';
                delQ.textContent = t('historyEditDeleteConfirm');

                const delYes = document.createElement('button');
                delYes.type = 'button';
                delYes.className = 'small-btn is-danger history-edit-delete-yes';
                delYes.textContent = t('yes');

                const delNo = document.createElement('button');
                delNo.type = 'button';
                delNo.className = 'small-btn history-edit-delete-no';
                delNo.textContent = t('no');

                delConfirm.append(delQ, delYes, delNo);
                delWrap.append(delBtn, delConfirm);

                delBtn.addEventListener('click', () => {
                    delBtn.classList.add('hidden');
                    delConfirm.classList.remove('hidden');
                    delNo.focus();
                });

                delNo.addEventListener('click', () => {
                    delConfirm.classList.add('hidden');
                    delBtn.classList.remove('hidden');
                });

                delYes.addEventListener('click', () => {
                    store.deleteHistoryDay(dateKey);
                    editingDayKey = null;
                    renderHistoryModal();
                });

                const saveWrap = document.createElement('div');
                saveWrap.className = 'history-edit-save-wrap';

                const cancelBtn = document.createElement('button');
                cancelBtn.type = 'button';
                cancelBtn.className = 'small-btn history-edit-cancel';
                cancelBtn.textContent = t('cancel');
                cancelBtn.addEventListener('click', () => {
                    editingDayKey = null;
                    renderHistoryModal();
                });

                const saveBtn = document.createElement('button');
                saveBtn.type = 'submit';
                saveBtn.className = 'btn-primary small history-edit-save';
                saveBtn.textContent = t('historyEditSave');

                saveWrap.append(cancelBtn, saveBtn);
                actionsRow.append(delWrap, saveWrap);
                form.appendChild(actionsRow);

                form.addEventListener('keydown', (e) => {
                    if (e.key === 'Escape') {
                        e.stopPropagation();
                        e.preventDefault();
                        editingDayKey = null;
                        renderHistoryModal();
                    }
                });

                form.addEventListener('submit', (e) => {
                    e.preventDefault();
                    const bySubject = {};
                    let generalSeconds = 0;
                    form.querySelectorAll('.history-edit-seg-row').forEach((segRow) => {
                        const subjId = segRow.dataset.subjectId || '';
                        const hVal = Math.max(0, Math.min(24, parseInt(segRow.querySelector('.history-edit-hrs')?.value, 10) || 0));
                        const mVal = Math.max(0, Math.min(59, parseInt(segRow.querySelector('.history-edit-mins')?.value, 10) || 0));
                        const totalSec = Math.min(86400, hVal * 3600 + mVal * 60);
                        if (subjId) bySubject[subjId] = (bySubject[subjId] || 0) + totalSec;
                        else generalSeconds += totalSec;
                    });
                    store.setDayBreakdown(dateKey, { bySubject, generalSeconds });
                    editingDayKey = null;
                    renderHistoryModal();
                });

                editTd.appendChild(form);
                editTr.appendChild(editTd);
                tbodyEl.appendChild(editTr);
            }
        });
    };

    rangeTabsEl?.addEventListener('click', (e) => {
        const btn = e.target.closest('.range-btn');
        if (!btn) return;
        const nextRange = btn.dataset.range;
        if (!nextRange || nextRange === activeRange) return;
        activeRange = nextRange;
        windowOffset = 0;
        if (activeRange === 'custom' && (!customStartKey || !customEndKey)) {
            const today = new Date();
            customEndKey = getTodayKey(today);
            customStartKey = getTodayKey(addDays(today, -29));
        }
        selectedDayKey = null;
        hoveredDayKey = null;
        editingDayKey = null;
        renderHistoryModal({ scrollToLatest: true });
    });

    btnPrev?.addEventListener('click', () => {
        if (!NUMERIC_RANGES.has(activeRange)) return;
        windowOffset += 1;
        selectedDayKey = null;
        hoveredDayKey = null;
        editingDayKey = null;
        renderHistoryModal({ scrollToLatest: true });
    });

    btnNext?.addEventListener('click', () => {
        if (!NUMERIC_RANGES.has(activeRange) || windowOffset === 0) return;
        windowOffset = Math.max(0, windowOffset - 1);
        selectedDayKey = null;
        hoveredDayKey = null;
        editingDayKey = null;
        renderHistoryModal({ scrollToLatest: true });
    });

    customStartInput?.addEventListener('change', () => {
        if (!ISO_DATE_RE.test(customStartInput.value)) return;
        customStartKey = customStartInput.value;
        activeRange = 'custom';
        selectedDayKey = null;
        hoveredDayKey = null;
        editingDayKey = null;
        renderHistoryModal({ scrollToLatest: true });
    });

    customEndInput?.addEventListener('change', () => {
        if (!ISO_DATE_RE.test(customEndInput.value)) return;
        customEndKey = customEndInput.value;
        activeRange = 'custom';
        selectedDayKey = null;
        hoveredDayKey = null;
        editingDayKey = null;
        renderHistoryModal({ scrollToLatest: true });
    });

    chartScrollerEl?.addEventListener('scroll', updateScrollEdgeClasses, { passive: true });
    chartScrollerEl?.addEventListener('wheel', (e) => {
        const maxScroll = chartScrollerEl.scrollWidth - chartScrollerEl.clientWidth;
        if (maxScroll <= 0) return;
        if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
        const atStart = chartScrollerEl.scrollLeft <= 0 && e.deltaY < 0;
        const atEnd = chartScrollerEl.scrollLeft >= maxScroll - 1 && e.deltaY > 0;
        if (atStart || atEnd) return;
        e.preventDefault();
        chartScrollerEl.scrollLeft += e.deltaY;
    }, { passive: false });

    btnExportXlsx?.addEventListener('click', exportHistoryXlsx);

    btnOpen?.addEventListener('click', () => {
        isManualOpen = false;
        hoveredDayKey = null;
        selectedDayKey = null;
        editingDayKey = null;
        activeRange = '30';
        windowOffset = 0;
        syncManualToggleLabel();
        if (manualDateInput) manualDateInput.value = getTodayKey();
        if (typeof modal.showModal === 'function') {
            modal.showModal();
            modal.querySelector('.modal-card')?.focus({ preventScroll: true });
        } else {
            modal.setAttribute('open', '');
        }
        renderHistoryModal({ scrollToLatest: true });
        syncManualSubjects(true);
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
        buildXlsxForRange,
        refreshLanguage() {
            syncManualToggleLabel();
            refreshHeaderTotal();
            renderHistoryModal();
        }
    };

    syncManualToggleLabel();
    refreshHeaderTotal();
})();
