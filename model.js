(function (root, factory) {
  const model = factory();
  if (typeof module === 'object' && module.exports) module.exports = model;
  else root.ReportModel = model;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const ENGINES = ['yandex', 'google'];
  const MONTHS = ['Январь','Февраль','Март','Апрель','Май','Июнь','Июль','Август','Сентябрь','Октябрь','Ноябрь','Декабрь'];
  const own = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
  const monthLabel = (month, year = true) => `${MONTHS[Number(month.slice(5)) - 1]}${year ? ' ' + month.slice(0,4) : ''}`;
  const months = data => data.reports.map(r => r.month).sort();
  const getReport = (data, month) => data.reports.find(r => r.month === month) || null;
  const defaultMonth = data => months(data).includes(data.project.currentMonth) ? data.project.currentMonth : months(data).at(-1);
  const normalize = value => String(value ?? '').toLocaleLowerCase('ru-RU').trim().replace(/\s+/g, ' ');
  function safeHref(value) {
    if (typeof value !== 'string') return null;
    if (/^evidence\/[a-zA-Z0-9][a-zA-Z0-9._/-]*$/.test(value) && !value.split('/').includes('..')) return value;
    try { const url = new URL(value); if (url.protocol === 'https:' && !url.username && !url.password) return url.href; } catch (_) {}
    return null;
  }
  function safeImageHref(value) {
    return typeof value === 'string' && value.startsWith('evidence/') && /\.(png|jpe?g|webp)$/.test(value) && safeHref(value) === value ? value : null;
  }
  function validDate(value) {
    return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
      !Number.isNaN(Date.parse(value)) && new Date(value + 'T12:00:00Z').toISOString().slice(0,10) === value;
  }
  function rankChange(before, after, comparable, isNew = false) {
    if (!comparable || after === undefined) return {kind:'no_data', amount:null};
    if (isNew || before === undefined) return {kind:'new', amount:null};
    if (before === null && after === null) return {kind:'same', amount:0};
    if (before === null) return {kind:'appeared', amount:null};
    if (after === null) return {kind:'lost', amount:null};
    return {kind:before > after ? 'up' : before < after ? 'down' : 'same', amount:Math.abs(before - after)};
  }
  function sameSettings(before, after, engine) {
    if (!before || !after || before.region !== after.region || before.device !== after.device || before.sourceKey !== after.sourceKey) return false;
    const previous = before.engines?.[engine], current = after.engines?.[engine];
    if (!previous || !current) return previous == null && current == null;
    return ['searcher','region','device','language'].every(key => previous[key] === current[key]);
  }
  function rankingsView(rankings) {
    if (!rankings?.after) return null;
    const {start, before, after} = rankings;
    const matches = Object.fromEntries(ENGINES.map(e => [e, sameSettings(before, after, e)]));
    const beforeMap = new Map((before?.rows || []).map(r => [r.id, r]));
    const startMap = new Map((start?.rows || []).map(r => [r.id, r]));
    const afterMap = new Map(after.rows.map(r => [r.id, r]));
    const rows = [...new Set([...afterMap.keys(), ...beforeMap.keys()])].map(id => {
      const old = beforeMap.get(id), current = afterMap.get(id), display = current || old;
      const renamed = !!(old && current && normalize(old.query) !== normalize(current.query));
      const isNew = !!before && (!old || renamed || ENGINES.every(e => !own(old, e)));
      const row = {id, query:display.query, direction:display.direction || '', isNew, removed:!current};
      if (current?.googleSource) row.googleSource = current.googleSource;
      for (const engine of ENGINES) {
        const previous = renamed ? undefined : old?.[engine];
        const initial = startMap.get(id);
        const initialMatches = initial && normalize(initial.query) === normalize(display.query) && sameSettings(start,after,engine);
        row[engine] = {start:initialMatches ? initial[engine] : undefined, before:previous, after:current?.[engine], change:rankChange(previous, current?.[engine], matches[engine], isNew)};
      }
      return row;
    });
    const stats = {};
    for (const engine of ENGINES) {
      const comparableRows = rows.filter(r => !r.isNew && r[engine].before !== undefined && r[engine].after !== undefined);
      const currentRows = rows.filter(r => r[engine].after !== undefined);
      const comparable = matches[engine] && comparableRows.length > 0;
      const population = comparable ? comparableRows : currentRows;
      const count = (side, top) => population.filter(r => typeof r[engine][side] === 'number' && r[engine][side] <= top).length;
      stats[engine] = {comparable, total:population.length, currentTotal:currentRows.length,
        newCount:rows.filter(r => r.isNew && r[engine].after !== undefined).length,
        missingCount:after.rows.length - currentRows.length,
        top3:{before:comparable ? count('before',3) : null, after:count('after',3)},
        top10:{before:comparable ? count('before',10) : null, after:count('after',10)}};
    }
    return {start, before, after, rows, stats, metaMatch:ENGINES.every(e => matches[e])};
  }
  function filterRows(rows, {search = '', direction = '', trend = 'all'} = {}) {
    const term = normalize(search).replaceAll('ё', 'е');
    return rows.filter(row => {
      if (term && !normalize(row.query).replaceAll('ё','е').includes(term)) return false;
      if (direction && row.direction !== direction) return false;
      const kinds = ENGINES.map(e => row[e]?.change?.kind || 'no_data');
      if (trend === 'up') return kinds.some(k => ['up','appeared'].includes(k));
      if (trend === 'down') return kinds.some(k => ['down','lost'].includes(k));
      if (trend === 'same') return kinds.includes('same') && kinds.every(k => ['same','no_data'].includes(k));
      if (trend === 'new') return row.isNew;
      return true;
    });
  }
  function sortRankRows(rows, engine = 'yandex') {
    const key = ENGINES.includes(engine) ? engine : 'yandex';
    const position = row => {
      const value = Array.isArray(row[key]) ? row[key].at(-1) : row[key]?.after;
      return (typeof value === 'number' || (typeof value === 'string' && /^[1-9]\d*$/.test(value))) && Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : Infinity;
    };
    return [...rows].sort((a,b) => {
      const first = position(a), second = position(b);
      return first !== second ? (first < second ? -1 : 1) : normalize(a.query).localeCompare(normalize(b.query),'ru') || String(a.id).localeCompare(String(b.id));
    });
  }
  function validateData(data) {
    const errors = [], check = (test, message) => { if (!test) errors.push(message); };
    if (!data?.project || !Array.isArray(data.reports)) return ['Нет настроек проекта или месяцев.'];
    check(data.project.id === 'agat' && data.project.website === 'https://gbi-agat.ru/', 'Неверный проект отчёта.');
    if (own(data.project,'directReportUrl')) check(!!safeHref(data.project.directReportUrl), 'Неверная ссылка на отчёт Директа.');
    check(months(data).includes(data.project.currentMonth), 'Текущий месяц отсутствует.');
    check(new Set(months(data)).size === data.reports.length, 'Повторный месяц.');
    for (const report of data.reports) {
      const label = report.month;
      check(report.projectId === data.project.id && /^\d{4}-(0[1-9]|1[0-2])$/.test(label), 'Неверный идентификатор месяца.');
      check(['in_progress','closed'].includes(report.status), `${label}: неизвестное состояние отчёта.`);
      for (const key of ['intro','conclusions']) check(Array.isArray(report[key]) && report[key].every(x => typeof x === 'string'), `${label}: неверный текст ${key}.`);
      if (own(report,'rankingHighlights')) {
        const highlights = report.rankingHighlights;
        const ids = new Set((report.rankings?.after?.rows || []).map(row => row.id));
        check(Array.isArray(highlights) && new Set(highlights).size === highlights.length && highlights.every(id => typeof id === 'string' && ids.has(id)), `${label}: неверные запросы примеров роста.`);
      }
      if (own(report,'rankingHighlightsEngine')) check(ENGINES.includes(report.rankingHighlightsEngine), `${label}: неверный поисковик примеров роста.`);
      check(!(report.archive && report.rankings), `${label}: архив смешан с API.`);
      if (report.archive) {
        const a = report.archive;
        check(a.sourceLabel === 'Google Таблица' && report.status === 'closed', `${label}: неверный источник архива.`);
        check(Array.isArray(a.rows) && a.rows.length > 0, `${label}: пустой архив позиций.`);
        check(new Set((a.rows || []).map(r => r.id)).size === a.rows?.length, `${label}: повторные запросы архива.`);
        for (const engine of ENGINES) {
          check(Array.isArray(a.dates?.[engine]) && a.dates[engine].every(d => validDate(d.date) && typeof d.label === 'string'), `${label}: неверные даты архива.`);
          for (const row of a.rows || []) {
            check(typeof row.query === 'string' && row.query.trim() && typeof row.id === 'string', `${label}: неверный запрос.`);
            check(Array.isArray(row[engine]) && row[engine].length === a.dates?.[engine]?.length && row[engine].every(v => v === null || typeof v === 'string'), `${label}: потеря столбцов архива.`);
          }
          for (const top of ['top10','top3']) check(['before','after','change'].every(k => typeof a.kpis?.[engine]?.[top]?.[k] === 'string'), `${label}: неполная сводка архива.`);
        }
      }
      if (report.rankings) {
        check(!!report.rankings.after, `${label}: нет текущего среза.`);
        check(report.rankings.after?.date?.slice(0,7) === label, `${label}: срез относится к другому месяцу.`);
        for (const snapshot of [report.rankings.start, report.rankings.before, report.rankings.after].filter(Boolean)) {
          check(validDate(snapshot.date) && snapshot.region && snapshot.device && snapshot.sourceKey, `${label}: неполные настройки замера.`);
          check(Array.isArray(snapshot.rows) && new Set(snapshot.rows.map(r => r.id)).size === snapshot.rows.length, `${label}: неполные или повторные запросы.`);
          for (const row of snapshot.rows || []) {
            check(typeof row.id === 'string' && typeof row.query === 'string' && row.query.trim(), `${label}: запрос без ID или текста.`);
            for (const engine of ENGINES) if (own(row, engine)) check(row[engine] === null || (Number.isInteger(row[engine]) && row[engine] > 0 && row[engine] <= 1000), `${label}: неверная позиция.`);
          }
        }
        if (report.rankings.before) check(report.rankings.before.date < report.rankings.after.date, `${label}: неверный порядок дат.`);
        if (report.rankings.start) check(report.rankings.start.date <= (report.rankings.before?.date || report.rankings.after.date), `${label}: первый замер позже отчётного периода.`);
      }
      if (report.rankChecks) {
        const checks = report.rankChecks, comparison = rankingsView(report.rankings);
        const validRank = (rank, depth, max = 10) => Number.isInteger(depth) && depth >= 1 && depth <= max &&
          (rank === null || (Number.isInteger(rank) && rank >= 1 && rank <= depth));
        check(validDate(checks.date) && checks.date === comparison?.after?.date, `${label}: дата XMLStock должна совпадать с датой Топвизора.`);
        const departures = new Set();
        for (const row of comparison?.rows || []) {
          for (const engine of ENGINES) {
            const {before,after} = row[engine];
            if (Number.isInteger(before) && before <= 10 && (after === null || after > 10)) departures.add(engine + ':' + row.id);
          }
        }
        check(Array.isArray(checks.rows) && checks.rows.length === departures.size, `${label}: неполная перепроверка топ-10.`);
        for (const item of checks.rows || []) {
          check(departures.delete(item.engine + ':' + item.id), `${label}: повторная или лишняя строка контроля.`);
          check(validRank(item.rank,item.depth), `${label}: неверное место в контрольном замере.`);
          if (own(item,'htmlRank') || own(item,'htmlDepth')) {
            check(validRank(item.htmlRank,item.htmlDepth), `${label}: неверная позиция на странице выдачи.`);
          }
        }
        if (checks.googleTop3) {
          // The second check starts from the previously published, already corrected top ten.
          const first = new Map((checks.rows || []).filter(r => r.engine === 'google').map(r => [r.id,r.rank]));
          const lost = new Set();
          for (const {id,google} of comparison?.rows || []) {
            const current = first.get(id) ?? google.after;
            if (Number.isInteger(google.before) && google.before <= 3 && (current === null || current > 3)) lost.add(id);
          }
          check(Array.isArray(checks.googleTop3) && checks.googleTop3.length === lost.size,
            `${label}: неполная перепроверка топ-3 Google.`);
          for (const item of checks.googleTop3) {
            check(item.engine === 'google' && lost.delete(item.id) && item.depth >= 3 && validRank(item.rank,item.depth,30),
              `${label}: неверный замер топ-3 Google.`);
          }
        }
        if (checks.googleDeclines || checks.googleLost10 || checks.googleLost3) {
          const published = new Map((comparison?.rows || []).map(({id,google}) => [id,google.after]));
          for (const row of [...checks.rows,...(checks.googleTop3 ?? [])]) {
            if (row.engine === 'google' && Number.isInteger(row.rank) && row.rank < (published.get(row.id) ?? Infinity)) {
              published.set(row.id,row.rank);
            }
          }
          for (const [key,limit] of [['googleDeclines',null],['googleLost10',10],['googleLost3',3]]) {
            const batch = checks[key];
            if (!batch) continue;
            const eligible = new Set((comparison?.rows || []).filter(({id,google}) =>
              Number.isInteger(google.before) && published.get(id) !== undefined &&
              (limit === null || google.before <= limit) && (published.get(id) ?? Infinity) > (limit ?? google.before)
            ).map(row => row.id));
            check(Array.isArray(batch) && batch.length === eligible.size,
              `${label}: неполная проверка запросов Google.`);
            for (const item of Array.isArray(batch) ? batch : []) {
              check(item.engine === 'google' && eligible.delete(item.id) &&
                validRank(item.rank,item.depth,30) && validRank(item.htmlRank,item.htmlDepth,30) &&
                (!own(item,'browserRank') || (key === 'googleLost10' && Number.isInteger(item.browserRank) && validRank(item.browserRank,10))),
                `${label}: неверный результат проверки запросов Google.`);
              const best = Math.min(published.get(item.id) ?? Infinity,item.rank ?? Infinity,item.htmlRank ?? Infinity,item.browserRank ?? Infinity);
              if (Number.isFinite(best)) published.set(item.id,best);
            }
          }
        }
      }
      if (report.traffic) {
        const traffic = report.traffic;
        const isCount = value => Number.isInteger(value) && value >= 0;
        check(isCount(traffic.visits), `${label}: неверное число визитов.`);
        if (traffic.byEngine) {
          const {previousFrom,previousTo,dateFrom,dateTo,byEngine} = traffic;
          check([previousFrom,previousTo,dateFrom,dateTo].every(validDate) && previousFrom <= previousTo &&
            previousTo < dateFrom && dateFrom <= dateTo && dateFrom.slice(0,7) === label && dateTo.slice(0,7) === label &&
            Date.parse(previousTo) - Date.parse(previousFrom) === Date.parse(dateTo) - Date.parse(dateFrom),
            `${label}: проверьте периоды сравнения трафика.`);
          check(Array.isArray(byEngine) && byEngine.length && new Set(byEngine.map(r => r.label)).size === byEngine.length &&
            byEngine.every(r => r.label && isCount(r.before) && isCount(r.after)) &&
            byEngine.reduce((sum,r) => sum + r.before,0) === traffic.previousVisits &&
            byEngine.reduce((sum,r) => sum + r.after,0) === traffic.visits, `${label}: разбивка по поисковым системам расходится с итогом.`);
        }
      }
      if (report.searchClicks) {
        const clicks = report.searchClicks;
        check(clicks.sourceLabel === 'Google Search Console' && clicks.property === data.project.website && clicks.searchType === 'web' && clicks.granularity === 'week', `${label}: неверный источник графика кликов.`);
        check(validDate(clicks.dateFrom) && validDate(clicks.dateTo) && clicks.dateFrom <= clicks.dateTo && validDate(clicks.exportedAt) && clicks.dateTo <= clicks.exportedAt, `${label}: неверный период графика кликов.`);
        const series = clicks.series;
        check(Array.isArray(series) && series.length > 0, `${label}: нет точек графика кликов.`);
        if (Array.isArray(series) && series.length) {
          for (let index = 0; index < series.length; index++) {
            const row = series[index], days = (Date.parse(row?.dateTo) - Date.parse(row?.dateFrom)) / 86400000;
            check(validDate(row?.dateFrom) && validDate(row?.dateTo) && days === 6 && Number.isInteger(row?.clicks) && row.clicks >= 0, `${label}: неверная неделя графика кликов.`);
            if (index) check(Date.parse(row?.dateFrom) - Date.parse(series[index - 1]?.dateTo) === 86400000, `${label}: пропуск или повтор недель графика кликов.`);
          }
          check(series[0]?.dateFrom === clicks.dateFrom && series.at(-1)?.dateTo === clicks.dateTo, `${label}: период графика не совпадает с точками.`);
          check(Number.isInteger(clicks.totalClicks) && clicks.totalClicks === series.reduce((total,row) => total + (row?.clicks ?? NaN),0), `${label}: неверная сумма кликов.`);
        }
      }
      check(Array.isArray(report.works), `${label}: отсутствует список работ.`);
      check(new Set((report.works || []).map(w => w.id)).size === report.works?.length, `${label}: повторные работы.`);
      for (const work of report.works || []) {
        check(['id','title','summary','result'].every(k => typeof work[k] === 'string' && work[k].trim()), `${label}: неполная работа.`);
        check(work.why === null || typeof work.why === 'string', `${label}: неверное пояснение работы.`);
        for (const section of work.sections || []) {
          const validSection = !!section && typeof section === 'object' && !Array.isArray(section);
          check(validSection, `${label}: неверный раздел работы.`);
          if (!validSection) continue;
          if (own(section,'title')) check(typeof section.title === 'string', `${label}: неверный заголовок раздела.`);
          if (own(section,'afterText')) check(typeof section.afterText === 'string', `${label}: неверный текст после таблицы.`);
          if (own(section,'table')) {
            const table = section.table;
            const validColumns = Array.isArray(table?.columns) && table.columns.length > 0 && table.columns.every(column => typeof column === 'string' && column.trim());
            const validRows = Array.isArray(table?.rows) && table.rows.every(row => Array.isArray(row) && row.length === table.columns?.length && row.every(cell => typeof cell === 'string' || (typeof cell === 'number' && Number.isFinite(cell))));
            check(!!table && typeof table === 'object' && !Array.isArray(table) && validColumns && validRows, `${label}: неверная таблица раздела.`);
            if (table && own(table,'label')) check(typeof table.label === 'string', `${label}: неверная подпись таблицы.`);
          }
          for (const link of section.links || []) check(!!safeHref(link.url), `${label}: небезопасная ссылка.`);
        }
        for (const evidence of work.evidence || []) {
          check(['link','comparison','table'].includes(evidence.type), `${label}: неизвестное подтверждение.`);
          if (evidence.type === 'link') check(!!safeHref(evidence.url), `${label}: небезопасное подтверждение.`);
          if (evidence.type === 'comparison' && (own(evidence,'beforeImage') || own(evidence,'afterImage'))) {
            check(!!safeImageHref(evidence.beforeImage) && !!safeImageHref(evidence.afterImage), `${label}: сравнение должно содержать два изображения внутри evidence.`);
            check(['beforeAlt','afterAlt'].every(key => typeof evidence[key] === 'string' && evidence[key].trim()), `${label}: у снимков отсутствует описание.`);
          }
        }
      }
    }
    return errors;
  }
  return {ENGINES, months, monthLabel, getReport, defaultMonth, safeHref, safeImageHref, validDate, normalize, rankChange, rankingsView, filterRows, sortRankRows, validateData};
});
