(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const state = { operationFiles: [], ledgerFiles: [], priorFiles: [], rows: [], priorRows: [], priorStats: null, priorError: '', declared: null, operationBudget: 0, budget: 0, ledgerSpent: null, groups: [], photoCards: {}, familyFields: {}, workId: null };
  const DB_NAME = 'volunteer-annual-results';
  const STORE = 'projects';
  const LAST_WORK = 'volunteer-annual-results:last-work';
  let autoSaveTimer, loadingWork = false, savePending = Promise.resolve();
  function queueSave() {
    if (loadingWork || !state.rows.length) return;
    clearTimeout(autoSaveTimer);
    autoSaveTimer = setTimeout(() => { void saveWork(true); }, 700);
  }
  const money = (value) => { const n = Number(String(value ?? '').replace(/[^0-9.-]/g, '')); return Number.isFinite(n) && n > 0 ? Math.round(n) : 0; };
  const count = (value) => { const n = Number(String(value ?? '').replace(/[^0-9.-]/g, '')); return Number.isFinite(n) && n > 0 ? Math.round(n) : 0; };
  const clean = (value) => String(value ?? '').replace(/\s+/g, ' ').trim();
  const norm = (value) => clean(value).replace(/[\s()[\]·_-]/g, '').toLowerCase();
  const fmt = (n) => Math.round(n || 0).toLocaleString('ko-KR');
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const year = () => Number($('reportYear').value) || new Date().getFullYear();
  const status = (message, error = false) => { $('status').textContent = message; $('status').classList.toggle('error', error); };
  const fileInfo = (file) => `${file.name} · 수정 ${new Date(file.lastModified).toLocaleString('ko-KR')}`;
  const spreadsheetFile = (file) => /\.(xls|xlsx|xlsm)$/i.test(file.name);
  const priorFile = (file) => /\.(xls|xlsx|xlsm|hwp|hwpx)$/i.test(file.name);
  const photoFile = (file) => /\.(png|jpe?g|webp)$/i.test(file.name) || ['image/png', 'image/jpeg', 'image/webp'].includes(file.type);
  function setupDropTarget(zone, accept, receive, invalidMessage) {
    zone.addEventListener('dragenter', (event) => { if (!event.dataTransfer?.types.includes('Files')) return; event.preventDefault(); zone.classList.add('is-dragover'); });
    zone.addEventListener('dragover', (event) => { if (!event.dataTransfer?.types.includes('Files')) return; event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; zone.classList.add('is-dragover'); });
    zone.addEventListener('dragleave', (event) => { if (!zone.contains(event.relatedTarget)) zone.classList.remove('is-dragover'); });
    zone.addEventListener('drop', (event) => {
      event.preventDefault(); zone.classList.remove('is-dragover');
      const files = [...(event.dataTransfer?.files || [])];
      if (!files.length) return;
      if (!files.every(accept)) { status(invalidMessage, true); return; }
      receive(files);
    });
  }
  function renderFileLists() {
    for (const id of ['operationFiles', 'ledgerFiles', 'priorFiles']) {
      const list = document.querySelector(`[data-file-list="${id}"]`);
      if (list) list.textContent = state[id].map((file) => file.name).join(' · ');
    }
    const guide = $('priorGuide');
    if (guide) {
      const groupFiles = state.priorFiles.filter((file) => /가족봉사단\.hwp(x)?$/i.test(file.name)).length;
      guide.textContent = state.priorStats ? `${year() - 1}년 자료에서 ${fmt(state.priorStats.activities)}회 활동, 봉사자 ${fmt(state.priorStats.volunteer)}명, 대상자 ${fmt(state.priorStats.target)}명, 예산집행 ${fmt(state.priorStats.spent)}원을 읽었습니다.${groupFiles ? ` 단체별 원본 ${groupFiles}개도 선택했습니다.` : ''}` : `전년도 비교표를 만들려면 ${year() - 1}년 연간 결과보고서 한글 파일이나 운영현황 엑셀을 넣어 주세요.${groupFiles ? ` 단체별 원본 ${groupFiles}개는 선택했습니다.` : ''}`;
      guide.classList.toggle('ready', Boolean(state.priorStats));
    }
  }

  function dateOf(value, selectedYear) {
    if (value instanceof Date && !Number.isNaN(value.getTime())) return value;
    const s = String(value ?? '');
    let m = s.match(/(20\d{2}|\d{2})[.\-/년]\s*(\d{1,2})[.\-/월]\s*(\d{1,2})/);
    if (m) return validDate(Number(m[1]) < 100 ? 2000 + Number(m[1]) : Number(m[1]), Number(m[2]), Number(m[3]));
    m = s.match(/(?:^|[^\d])(\d{1,2})[.\-/월]\s*(\d{1,2})(?:[.\-/일\s(]|$)/);
    return m ? validDate(selectedYear, Number(m[1]), Number(m[2])) : null;
  }
  function validDate(y, m, d) { const date = new Date(y, m - 1, d); return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d ? date : null; }
  const dateLabel = (d) => d ? `${d.getMonth() + 1}.${d.getDate()}.` : '';
  const detailDate = (row) => row.date ? `${dateLabel(row.date)}(${['일', '월', '화', '수', '목', '금', '토'][row.date.getDay()]})${row.time ? ` ${row.time}` : ''}` : '';
  const thousandWon = (amount) => amount ? Number((amount / 1000).toFixed(3)).toLocaleString('ko-KR', { maximumFractionDigits: 3 }) : '';
  const dateKey = (d) => d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : '';
  function column(headers, patterns) { return headers.findIndex((h) => patterns.some((p) => p.test(norm(h)))); }
  async function bookRows(file) {
    const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true, raw: false });
    return workbook.SheetNames.map((name) => ({ name, rows: XLSX.utils.sheet_to_json(workbook.Sheets[name], { header: 1, defval: '', raw: false }) }));
  }
  function sheetCandidate(sheets, filename, selectedYear) {
    const choices = [];
    for (const [sheetIndex, sheet] of sheets.entries()) {
      const sample = `${sheet.name} ${(sheet.rows[0] || []).join(' ')} ${filename}`;
      const sheetYear = Number((sample.match(/20\d{2}/) || [selectedYear])[0]);
      for (let i = 0; i < Math.min(20, sheet.rows.length); i++) {
        const h = sheet.rows[i] || [];
        const date = h.findIndex((value) => !/일수|횟수/.test(norm(value)) && /활동일시|활동일자|활동일|일시|일자|날짜/.test(norm(value)));
        const program = column(h, [/프로그램명/, /프로그램/, /행사명/, /활동내용/]);
        const group = column(h, [/참여단체/, /봉사단명/, /단체명/, /봉사단체/]);
        const volunteer = column(h, [/봉사자/, /참석인원/, /참여인원/]);
        const target = column(h, [/수혜자/, /대상자/, /도움수요/]);
        if (date < 0 || program < 0 || group < 0 || volunteer < 0) continue;
        const place = column(h, [/장소/, /활동장소/]);
        const amount = column(h, [/운영비/, /사용액/, /예산집행/]);
        const remarks = column(h, [/비고/, /활동재료/, /재료/]);
        const materialNotes = column(h, [/잔액/, /구매내역/, /구입내역/]);
        const households = column(h, [/참여가정수/, /가정수/]);
        const revision = Number(sheet.name.match(/\((\d+)\)/)?.[1]) || 1;
        const score = (sheetYear === selectedYear ? 100 : -100) + (target >= 0 ? 10 : 0) + (amount >= 0 ? 10 : 0) + (place >= 0 ? 5 : 0) + sheet.rows.length / 10 + revision / 100 + sheetIndex / 10000;
        choices.push({ sheet, header: i, cols: { date, program, group, volunteer, target, place, amount, remarks, materialNotes, households }, sheetYear, score });
        break;
      }
    }
    return choices.sort((a, b) => b.score - a.score)[0] || null;
  }
  function materials(text) {
    const known = /재료|배너|현수막|숫돌|뽁뽁이|에어캡|사포|수세미실|코바늘|기통석|핀셋|물티슈|간식|숫돌받침대/;
    return String(text ?? '').split(/[\n\r]+/).map((s) => {
      const m = s.match(/^\s*(?:\d{1,2}[./]\d{1,2}\s*)?([^:：]+)\s*[:：]\s*[\d,]+\s*(?:원)?\s*$/);
      return m && known.test(m[1]) ? clean(m[1]) : '';
    }).filter(Boolean).join(', ');
  }
  async function parseOperations(files, selectedYear) {
    const result = [];
    const declared = { volunteer: 0, target: 0, amount: 0, found: false };
    let operationBudget = 0;
    const sourceSheets = [];
    for (const file of files) {
      const candidate = sheetCandidate(await bookRows(file), file.name, selectedYear);
      if (!candidate) continue;
      const { sheet, header, cols, sheetYear } = candidate;
      sourceSheets.push(`${file.name} · ${sheet.name}`);
      const budgetText = sheet.rows.slice(0, header + 3).flat().map((v) => String(v ?? '')).find((v) => /(?:배정액|예산액)\s*[:：]?\s*[\d,]+/.test(v));
      if (budgetText) operationBudget += money(budgetText.match(/(?:배정액|예산액)\s*[:：]?\s*([\d,]+)/)?.[1]);
      const title = clean((sheet.rows[0] || []).join(' '));
      const fallbackGroup = clean(title.match(/(귀건강|날세움|손길나눔|월드프랜드|논사니|달보드레|뚜기).*?봉사단/)?.[0] || (file.name.includes('가족봉사단') ? '가족봉사단' : file.name.includes('전문봉사단') ? '전문봉사단' : ''));
      const summary = sheet.rows.slice(header + 1, header + 5).find((r) =>
        !dateOf(r?.[cols.date], sheetYear) &&
        /^[\d,]+$/.test(clean(r?.[cols.volunteer])) &&
        (cols.amount < 0 || /^[\d,]+$/.test(clean(r?.[cols.amount])))
      ) || [];
      if (summary.length) {
        declared.volunteer += count(summary[cols.volunteer]);
        declared.target += cols.target >= 0 ? count(summary[cols.target]) : 0;
        declared.amount += cols.amount >= 0 ? money(summary[cols.amount]) : 0;
        declared.found = true;
        if (!budgetText && cols.amount >= 0) {
          const balanceCol = column(sheet.rows[header] || [], [/잔액/, /남은금액/]);
          const balance = balanceCol >= 0 ? money(summary[balanceCol]) : 0;
          if (balanceCol >= 0 && money(summary[cols.amount])) operationBudget += money(summary[cols.amount]) + balance;
        }
      }
      for (let i = header + 1; i < sheet.rows.length; i++) {
        const raw = sheet.rows[i] || [];
        const date = dateOf(raw[cols.date], sheetYear);
        if (!date || date.getFullYear() !== selectedYear) continue;
        const group = clean(raw[cols.group]) || fallbackGroup;
        const program = clean(raw[cols.program]);
        if (!group || !program || /^(계|합계|총계)$/.test(group)) continue;
        const material = [cols.materialNotes, cols.remarks].filter((c) => c >= 0).map((c) => materials(raw[c])).filter(Boolean).join(', ');
        const timeText = String(raw[cols.date] ?? '');
        result.push({ id: `${file.name}|${sheet.name}|${i + 1}`, date, time: timeText.match(/\b\d{1,2}:\d{2}\s*[~～-]\s*\d{1,2}:\d{2}\b/)?.[0] || timeText.match(/\b\d{1,2}:\d{2}\s*~/)?.[0] || '', group, program, place: cols.place >= 0 ? clean(raw[cols.place]) : '', volunteer: count(raw[cols.volunteer]), target: cols.target >= 0 ? count(raw[cols.target]) : 0, targetKnown: cols.target >= 0 && clean(raw[cols.target]) !== '', households: cols.households >= 0 ? count(raw[cols.households]) : 0, amount: cols.amount >= 0 ? money(raw[cols.amount]) : 0, material, source: `${file.name} · ${sheet.name} · ${i + 1}행` });
      }
    }
    result.declared = declared.found ? declared : null;
    result.operationBudget = operationBudget;
    result.sourceSheets = sourceSheets;
    return result.sort((a, b) => a.date - b.date || a.group.localeCompare(b.group, 'ko'));
  }
  async function parseLedger(files, selectedYear) {
    let spent = 0, budget = 0, found = false;
    for (const file of files) {
      for (const sheet of await bookRows(file)) {
        for (let i = 0; i < Math.min(sheet.rows.length, 25); i++) {
          const h = sheet.rows[i] || [];
          const d = column(h, [/거래일/, /지출일/, /날짜/, /일자/]);
          const a = column(h, [/집행액/, /지출액/, /사용액/]);
          if (d < 0 || a < 0) continue;
          const memo = column(h, [/적요/, /지출내용/, /내용/]);
          const b = column(h, [/예산액/, /예산/]);
          let sheetSpent = 0, sheetBudget = 0;
          for (const raw of sheet.rows.slice(i + 1)) {
            const date = dateOf(raw[d], selectedYear);
            const description = memo >= 0 ? clean(raw[memo]) : '';
            if (b >= 0 && /배정|교부|예산/.test(description)) sheetBudget += money(raw[b]);
            if (date?.getFullYear() === selectedYear && !/월\s*계|누\s*계|배정예산/.test(description)) sheetSpent += money(raw[a]);
          }
          if (sheetSpent || sheetBudget) { spent += sheetSpent; budget += sheetBudget; found = true; }
          break;
        }
      }
    }
    return { spent: found ? spent : null, budget };
  }
  function groupRows(rows) {
    const map = new Map();
    for (const row of rows) {
      const key = `${norm(row.group)}|${norm(row.program)}`;
      if (!map.has(key)) map.set(key, { key, group: row.group, program: row.program, rows: [], volunteer: 0, target: 0, targetKnown: false, spent: 0, hasAmount: false });
      const g = map.get(key); g.rows.push(row); g.volunteer += row.volunteer; g.target += row.target; g.targetKnown ||= row.targetKnown; g.spent += row.amount; g.hasAmount ||= row.amount > 0;
    }
    return [...map.values()];
  }
  function totals(rows) { return { groups: new Set(rows.map((r) => r.group)).size, activities: rows.length, volunteer: rows.reduce((n, r) => n + r.volunteer, 0), target: rows.reduce((n, r) => n + r.target, 0), operationSpent: rows.reduce((n, r) => n + r.amount, 0) }; }
  const firstNumber = (value) => Number(String(value ?? '').match(/[\d,]+/)?.[0].replaceAll(',', '')) || 0;
  function priorStatsFromCells(cells, expectedYear) {
    if (norm(cells[0]) !== `${expectedYear}년` || cells.length < 6) return null;
    const [groups, activities, volunteer, target, spent] = cells.slice(1, 6).map(firstNumber);
    return groups && activities && volunteer && spent ? { groups, activities, volunteer, target, spent } : null;
  }
  function priorGoals(lines) {
    const start = lines.findIndex((line) => /사업의 목표/.test(line));
    if (start < 0) return [];
    const goals = [];
    for (const line of lines.slice(start + 1, start + 12)) {
      const value = clean(line);
      if (/^(Ⅱ|II|추진실적|□)/.test(value)) break;
      if (/^[-–]/.test(value)) goals.push(value.replace(/^[-–]\s*/, ''));
      else if (goals.length && /[가-힣]/.test(value) && !/^○/.test(value)) goals[goals.length - 1] += ` ${value}`;
    }
    return goals.slice(0, 4);
  }
  async function priorFromHwpx(file, expectedYear) {
    const zip = await JSZip.loadAsync(file);
    const sections = Object.keys(zip.files).filter((name) => /^Contents\/section\d+\.xml$/.test(name)).sort();
    for (const section of sections) {
      const xml = new DOMParser().parseFromString(await zip.file(section).async('string'), 'application/xml');
      if (xml.getElementsByTagName('parsererror').length) continue;
      const goals = priorGoals([...xml.documentElement.children].filter((node) => node.localName === 'p').map((node) => [...node.getElementsByTagName('*')].filter((part) => part.localName === 't').map((part) => part.textContent).join(' ')));
      for (const table of [...xml.getElementsByTagName('*')].filter((node) => node.localName === 'tbl')) {
        for (const row of [...table.children].filter((node) => node.localName === 'tr')) {
          const cells = [...row.children].filter((node) => node.localName === 'tc').map((cell) => [...cell.getElementsByTagName('*')].filter((node) => node.localName === 't').map((node) => node.textContent).join(' '));
          const stats = priorStatsFromCells(cells, expectedYear);
          if (stats) return { ...stats, goals };
        }
      }
    }
    throw new Error(`${expectedYear}년 실적 행을 한글 파일에서 찾지 못했습니다. 전년도 결과보고서인지 확인해 주세요.`);
  }
  async function priorFromHwp(file, expectedYear) {
    const cfb = XLSX.CFB.read(new Uint8Array(await file.arrayBuffer()), { type: 'array' });
    const paths = cfb.FullPaths.filter((path) => /\/BodyText\/Section\d+$/.test(path));
    if (!paths.length) throw new Error('전년도 한글 파일의 본문을 읽지 못했습니다.');
    const lines = [];
    const decoder = new TextDecoder('utf-16le');
    for (const path of paths) {
      const bytes = new Uint8Array(cfb.FileIndex[cfb.FullPaths.indexOf(path)].content);
      let body;
      try { bytes.l = 0; body = Uint8Array.from(XLSX.CFB.utils._inflateRaw(bytes)); }
      catch { body = bytes; }
      const view = new DataView(body.buffer, body.byteOffset, body.byteLength);
      for (let at = 0; at + 4 <= body.length;) {
        const header = view.getUint32(at, true); at += 4;
        const tag = header & 1023;
        let length = header >>> 20;
        if (length === 4095) { if (at + 4 > body.length) break; length = view.getUint32(at, true); at += 4; }
        if (at + length > body.length) break;
        if (tag === 67) {
          const line = decoder.decode(body.subarray(at, at + length)).replace(/[\u0000-\u001f]/g, ' ').trim();
          if (line) lines.push(line);
        }
        at += length;
      }
    }
    for (let i = 0; i + 5 < lines.length; i++) {
      const stats = priorStatsFromCells(lines.slice(i, i + 6), expectedYear);
      if (stats) return { ...stats, goals: priorGoals(lines) };
    }
    throw new Error(`${expectedYear}년 실적 행을 한글 파일에서 찾지 못했습니다. 전년도 결과보고서인지 확인해 주세요.`);
  }
  async function readPriorStats(file, expectedYear) {
    if (/\.hwpx$/i.test(file.name)) return priorFromHwpx(file, expectedYear);
    if (/\.hwp$/i.test(file.name)) return priorFromHwp(file, expectedYear);
    const rows = await parseOperations([file], expectedYear);
    if (!rows.length) throw new Error(`${expectedYear}년 활동을 엑셀에서 찾지 못했습니다.`);
    state.priorRows = rows;
    const summary = totals(rows);
    return { groups: summary.groups, activities: summary.activities, volunteer: summary.volunteer, target: summary.target, spent: rows.declared?.amount || summary.operationSpent };
  }
  const changePercent = (current, prior) => prior ? `${((current - prior) / prior * 100).toFixed(1).replace(/\.0$/, '')}%` : '-';
  const reportedSpent = () => state.ledgerSpent ?? (state.declared?.amount || totals(state.rows).operationSpent);
  function defaultAchievement() {
    const t = totals(state.rows);
    return `${t.groups}개 봉사단이 ${t.activities}회 활동했으며, 봉사자 ${fmt(t.volunteer)}명이 참여하고 대상자 ${fmt(t.target)}명에게 서비스를 제공했음.`;
  }
  async function analyze({ retainText = false, retainPhotos = false } = {}) {
    if (!state.operationFiles.length) { $('results').hidden = true; status('운영현황 엑셀을 선택해 주세요.'); return; }
    try {
      status('엑셀의 활동 내역을 읽고 있습니다.');
      const y = year();
      state.rows = await parseOperations(state.operationFiles, y);
      state.declared = state.rows.declared;
      state.operationBudget = state.rows.operationBudget;
      state.sourceSheets = state.rows.sourceSheets;
      state.priorRows = [];
      const priorAggregate = state.priorFiles.find((file) => /연간.*(결과|추진)|운영\s*현황/.test(file.name))
        || state.priorFiles.find((file) => !/가족봉사단\.hwp(x)?$/i.test(file.name) && (file.size > 1000000 || /\.xlsx?$/i.test(file.name)));
      state.priorStats = null; state.priorError = '';
      if (priorAggregate) {
        try { state.priorStats = await readPriorStats(priorAggregate, y - 1); }
        catch (error) { state.priorError = error.message; }
      }
      renderFileLists();
      const ledger = state.ledgerFiles.length ? await parseLedger(state.ledgerFiles, y) : { spent: null, budget: 0 };
      state.ledgerSpent = ledger.spent; state.budget = ledger.budget || state.operationBudget;
      if (!state.rows.length) throw new Error('선택한 연도의 활동 행을 찾지 못했습니다. 엑셀의 연도와 표 머리글을 확인해 주세요.');
      state.groups = groupRows(state.rows);
      if ($('programName').value === '봉사단') {
        const names = state.rows.map((r) => r.group).join(' ');
        if (/가족봉사단/.test(names) && !/전문봉사단/.test(names)) $('programName').value = '가족봉사단';
        else if (/전문봉사단/.test(names)) $('programName').value = '전문봉사단';
      }
      if (!retainPhotos) state.photoCards = {};
      if (!retainText) { $('achievement').value = defaultAchievement(); $('goal').value = state.priorStats?.goals?.join('\n') || ''; $('challenge').value = ''; $('future').value = ''; $('overallEvaluation').value = defaultAchievement(); state.familyFields = {}; }
      else if (!$('goal').value && state.priorStats?.goals?.length) $('goal').value = state.priorStats.goals.join('\n');
      $('results').hidden = false;
      render();
      status(`${state.rows.length}개 활동을 읽었습니다. 사진과 문장을 확인한 뒤 한글 파일을 내려받으세요.`);
      queueSave();
    } catch (error) { $('results').hidden = true; status(error.message || '엑셀을 읽지 못했습니다.', true); }
  }
  function render() {
    const t = totals(state.rows);
    $('metrics').innerHTML = [['참여 봉사단', `${t.groups}개`], ['활동 횟수', `${t.activities}회`], ['봉사자 참여', `${fmt(t.volunteer)}명`], ['대상자', `${fmt(t.target)}명`], ['예산액', state.budget ? `${fmt(state.budget)}원` : '확인 필요'], ['총 집행액', `${fmt(reportedSpent())}원`]].map(([k, v]) => `<div class="metric"><small>${k}</small><strong>${v}</strong></div>`).join('');
    const notices = [];
    if (state.ledgerSpent === null) notices.push('집행장부를 올리지 않아 예산과 집행액은 운영현황 금액만 확인했습니다.');
    else if (state.ledgerSpent !== t.operationSpent) notices.push(`운영현황 운영비 ${fmt(t.operationSpent)}원과 집행장부 집행액 ${fmt(state.ledgerSpent)}원이 다릅니다. 금액을 확인해 주세요.`);
    if (state.operationBudget && state.budget && state.operationBudget !== state.budget) notices.push(`운영현황 예산 ${fmt(state.operationBudget)}원과 집행장부 예산 ${fmt(state.budget)}원이 다릅니다.`);
    if (state.declared?.volunteer && state.declared.volunteer !== t.volunteer) notices.push(`운영현황 맨 위 봉사자 합계 ${fmt(state.declared.volunteer)}명과 활동 행 합계 ${fmt(t.volunteer)}명이 다릅니다. 원본을 확인해 주세요.`);
    if (state.declared?.target && state.declared.target !== t.target) notices.push(`운영현황 맨 위 대상자 합계 ${fmt(state.declared.target)}명과 활동 행 합계 ${fmt(t.target)}명이 다릅니다. 원본을 확인해 주세요.`);
    if (state.declared?.amount && state.declared.amount !== t.operationSpent) notices.push(`운영현황 맨 위 운영비 합계 ${fmt(state.declared.amount)}원과 활동 행 합계 ${fmt(t.operationSpent)}원이 다릅니다. 원본을 확인해 주세요.`);
    if (/가족봉사단/.test($('programName').value)) {
      const missingMaterials = state.rows.filter((row) => row.amount > 0 && !row.material).length;
      if (missingMaterials) notices.push(`지출이 있지만 활동재료가 명확히 적혀 있지 않은 활동 ${missingMaterials}건이 있습니다. 단체별 추진내역을 받기 전에 위 표의 활동재료 칸을 확인해 주세요.`);
    }
    if (!state.priorStats) notices.push(`${year() - 1}년 결과보고서 한글 파일이나 운영현황 엑셀을 넣어 주세요. 전년도 비교표는 전년도 자료가 있어야 만들어집니다.`);
    if (state.priorError) notices.push(`전년도 자료 확인: ${state.priorError}`);
    if (state.sourceSheets?.length) notices.push(`읽은 엑셀 시트: ${state.sourceSheets.join(' · ')}`);
    $('warnings').innerHTML = notices.map((n) => `<div class="notice">${esc(n)}</div>`).join('');
    $('activityTable').innerHTML = `<table><thead><tr><th>활동일</th><th>봉사단</th><th>프로그램명</th><th>장소</th><th>봉사자</th><th>대상자</th><th>운영비</th><th>활동재료</th></tr></thead><tbody>${state.rows.map((r, i) => `<tr><td>${dateLabel(r.date)}</td><td><input data-row="${i}" data-field="group" value="${esc(r.group)}" aria-label="${i + 1}행 봉사단"></td><td><input data-row="${i}" data-field="program" value="${esc(r.program)}" aria-label="${i + 1}행 프로그램명"></td><td><input data-row="${i}" data-field="place" value="${esc(r.place)}" aria-label="${i + 1}행 장소"></td><td><input type="number" min="0" data-row="${i}" data-field="volunteer" value="${r.volunteer}" aria-label="${i + 1}행 봉사자"></td><td><input type="number" min="0" data-row="${i}" data-field="target" value="${r.target}" aria-label="${i + 1}행 대상자"></td><td>${fmt(r.amount)}</td><td><input data-row="${i}" data-field="material" value="${esc(r.material)}" aria-label="${i + 1}행 활동재료"></td></tr>`).join('')}</tbody></table>`;
    $('activityTable').querySelectorAll('[data-row]').forEach((input) => input.addEventListener('change', () => {
      const row = state.rows[Number(input.dataset.row)];
      row[input.dataset.field] = ['volunteer', 'target'].includes(input.dataset.field) ? count(input.value) : clean(input.value);
      if (input.dataset.field === 'target') row.targetKnown = input.value.trim() !== '';
      state.groups = groupRows(state.rows);
      render();
      status('표에서 고친 내용을 반영했습니다. 작성 내용은 자동 저장됩니다.');
      queueSave();
    }));
    renderPhotos();
    renderFamilyFields();
    renderFamilyDownloads();
  }
  function familyGroups() {
    const groups = new Map();
    for (const row of state.rows) {
      if (!groups.has(row.group)) groups.set(row.group, { name: row.group, rows: [], volunteer: 0, target: 0, spent: 0 });
      const group = groups.get(row.group); group.rows.push(row); group.volunteer += row.volunteer; group.target += row.target; group.spent += row.amount;
    }
    return [...groups.values()];
  }
  function familyLabel(name) {
    const short = String(name).match(/월드프랜드|논사니|달보드레|뚜기/);
    return short ? short[0] : name;
  }
  const familyTemplate = (name) => ({ 월드프랜드: 'world', 달보드레: 'dalbodre', 논사니: 'nonsani', 뚜기: 'ttugi' })[familyLabel(name)] || 'world';
  function renderFamilyDownloads() {
    const family = /가족봉사단/.test($('programName').value) && state.rows.length > 0;
    $('familyDownloads').hidden = !family;
    if (!family) return;
    $('familyDownloadButtons').innerHTML = familyGroups().map((group) => `<button type="button" data-family-preview="${esc(group.name)}">${esc(familyLabel(group.name))} 미리보기</button><button type="button" data-family-download="${esc(group.name)}">${esc(familyLabel(group.name))} 추진내역 HWPX 다운로드</button>`).join('');
    $('familyDownloadButtons').querySelectorAll('[data-family-preview]').forEach((button) => button.addEventListener('click', () => downloadFamilyDetail(button.dataset.familyPreview, button, true)));
    $('familyDownloadButtons').querySelectorAll('[data-family-download]').forEach((button) => button.addEventListener('click', () => downloadFamilyDetail(button.dataset.familyDownload, button)));
  }
  function renderFamilyFields() {
    const family = /가족봉사단/.test($('programName').value);
    $('familyFields').hidden = !family;
    $('standardFields').hidden = family;
    if (!family) return;
    $('familyEvalRows').innerHTML = familyGroups().map((group) => {
      const programs = groupRows(group.rows).map((item) => `${item.program}: ${item.rows.length}회`);
      const fields = state.familyFields[group.name] ||= { activityText: programs.map((item) => `- ${item}`).join('\n'), evaluation: `${group.name}은 ${group.rows.length}회 활동했으며, 봉사자 연인원 ${fmt(group.volunteer)}명이 참여했음.${group.target ? ` 대상자 ${fmt(group.target)}명에게 서비스를 제공했음.` : ''}`, households: String(group.rows.reduce((sum, row) => sum + (row.households || 0), 0) || '') };
      return `<div class="family-eval-card" data-family-name="${esc(group.name)}"><h4>${esc(group.name)}</h4><label>가정 수 (자료에 있을 때만)<input type="number" min="0" data-family-field="households" value="${esc(fields.households)}"></label><label>주요 활동 내용<textarea rows="3" data-family-field="activityText">${esc(fields.activityText)}</textarea></label><label>단체별 평가<textarea rows="3" data-family-field="evaluation">${esc(fields.evaluation)}</textarea></label></div>`;
    }).join('');
    $('familyEvalRows').querySelectorAll('[data-family-name]').forEach((card) => card.querySelectorAll('[data-family-field]').forEach((input) => input.addEventListener('input', () => { state.familyFields[card.dataset.familyName][input.dataset.familyField] = input.value; queueSave(); })));
  }
  function renderPhotos() {
    $('photoGroups').innerHTML = state.groups.map((g, i) => {
      const p = state.photoCards[g.key] || { files: [], title: `${g.group} · ${g.program}`, dates: [...new Set(g.rows.map((r) => dateLabel(r.date)))].join(' / '), description: g.program };
      state.photoCards[g.key] = p;
      return `<article class="photo-card" data-photo-key="${esc(g.key)}"><h3>${esc(g.group)} · ${esc(g.program)}</h3><p class="subline">${g.rows.length}회 · ${esc(p.dates)}</p><label>사진 제목<input type="text" data-photo-field="title" value="${esc(p.title)}"></label><label>사진 설명<input type="text" data-photo-field="description" value="${esc(p.description)}"></label><label class="photo-dropzone">활동 사진<span class="drop-hint">사진을 여기에 끌어다 놓거나 클릭해서 선택</span><input type="file" accept="image/png,image/jpeg,image/webp" multiple data-photo-file="${i}"></label><div class="thumbs">${p.files.map((file, j) => `<div class="thumb"><img src="${URL.createObjectURL(file)}" alt="선택한 활동 사진 ${j + 1}"><button type="button" data-remove-photo="${j}" aria-label="사진 ${j + 1} 제거">×</button></div>`).join('')}</div></article>`;
    }).join('');
    $('photoGroups').querySelectorAll('.photo-card').forEach((card) => {
      const key = card.dataset.photoKey; const p = state.photoCards[key];
      card.querySelectorAll('[data-photo-field]').forEach((input) => input.addEventListener('input', () => { p[input.dataset.photoField] = input.value; queueSave(); }));
      const addPhotos = (files) => { if (!files.every(photoFile)) { status('사진은 JPG, PNG, WEBP 파일만 넣어 주세요.', true); return; } p.files.push(...files); renderPhotos(); queueSave(); };
      card.querySelector('[data-photo-file]').addEventListener('change', (event) => addPhotos([...event.target.files]));
      setupDropTarget(card.querySelector('.photo-dropzone'), photoFile, addPhotos, '사진은 JPG, PNG, WEBP 파일만 넣어 주세요.');
      card.querySelectorAll('[data-remove-photo]').forEach((button) => button.addEventListener('click', () => { p.files.splice(Number(button.dataset.removePhoto), 1); renderPhotos(); queueSave(); }));
    });
  }

  function db() { return new Promise((resolve, reject) => { const req = indexedDB.open(DB_NAME, 1); req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: 'id' }); }; req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); }); }
  async function stored(mode, action) { const database = await db(); return new Promise((resolve, reject) => { const tx = database.transaction(STORE, mode); const req = action(tx.objectStore(STORE)); req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); tx.oncomplete = () => database.close(); tx.onerror = () => { database.close(); reject(tx.error); }; }); }
  const packed = (files) => files.map((f) => ({ name: f.name, type: f.type, lastModified: f.lastModified, blob: f.slice(0, f.size, f.type) }));
  const unpack = (files) => (files || []).map((f) => new File([f.blob], f.name, { type: f.type, lastModified: f.lastModified }));
  async function saveWork(quiet = false) {
    if (!state.rows.length) return;
    clearTimeout(autoSaveTimer);
    try {
      const id = state.workId || `annual-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      state.workId = id;
      const photos = Object.fromEntries(Object.entries(state.photoCards).map(([k, v]) => [k, { title: v.title, dates: v.dates, description: v.description, files: packed(v.files) }]));
      const record = { id, name: clean($('workName').value) || `${year()} ${$('programName').value} 추진결과`, savedAt: new Date().toISOString(), year: year(), program: $('programName').value, operationFiles: packed(state.operationFiles), ledgerFiles: packed(state.ledgerFiles), priorFiles: packed(state.priorFiles), edits: state.rows.map(({ id: rowId, group, program, place, volunteer, target, targetKnown, households, material }) => ({ id: rowId, group, program, place, volunteer, target, targetKnown, households, material })), photos, familyFields: state.familyFields, texts: { goal: $('goal').value, achievement: $('achievement').value, challenge: $('challenge').value, future: $('future').value, overallEvaluation: $('overallEvaluation').value } };
      savePending = savePending.catch(() => {}).then(() => stored('readwrite', (s) => s.put(record)));
      await savePending;
      localStorage.setItem(LAST_WORK, id);
      if (!quiet) status('현재 작업과 엑셀·사진을 이 기기에 저장했습니다.');
      renderSaved();
    } catch (error) { status(`저장하지 못했습니다: ${error.message}`, true); }
  }
  async function renderSaved() {
    try {
      const works = (await stored('readonly', (s) => s.getAll())).sort((a, b) => b.savedAt.localeCompare(a.savedAt));
      $('savedList').innerHTML = works.length ? works.map((w) => `<div class="saved-item"><div><b>${esc(w.name)}</b><small>${new Date(w.savedAt).toLocaleString('ko-KR')} · ${w.year}년</small></div><div><button data-load="${esc(w.id)}">불러오기</button><button data-delete="${esc(w.id)}">삭제</button></div></div>`).join('') : '저장한 작업이 없습니다.';
      $('savedList').querySelectorAll('[data-load]').forEach((b) => b.addEventListener('click', () => loadWork(b.dataset.load)));
      $('savedList').querySelectorAll('[data-delete]').forEach((b) => b.addEventListener('click', async () => { if (!confirm('이 작업을 이 기기에서 삭제할까요?')) return; await stored('readwrite', (s) => s.delete(b.dataset.delete)); if (localStorage.getItem(LAST_WORK) === b.dataset.delete) localStorage.removeItem(LAST_WORK); renderSaved(); }));
    } catch (error) { $('savedList').textContent = `저장한 작업을 읽지 못했습니다: ${error.message}`; }
  }
  async function loadWork(id, quiet = false) {
    loadingWork = true;
    try {
      const w = await stored('readonly', (s) => s.get(id)); if (!w) throw new Error('저장한 작업을 찾지 못했습니다.');
      state.workId = w.id; state.operationFiles = unpack(w.operationFiles); state.ledgerFiles = unpack(w.ledgerFiles); state.priorFiles = unpack(w.priorFiles);
      renderFileLists();
      $('reportYear').value = w.year; $('programName').value = w.program; $('workName').value = w.name;
      await analyze();
      const edits = new Map((w.edits || []).map((e) => [e.id, e]));
      state.rows.forEach((row) => Object.assign(row, edits.get(row.id) || {}));
      state.groups = groupRows(state.rows);
      state.photoCards = Object.fromEntries(Object.entries(w.photos || {}).map(([k, v]) => [k, { ...v, files: unpack(v.files) }]));
      state.familyFields = w.familyFields || {};
      for (const [k, v] of Object.entries(w.texts || {})) if ($(k) && !(k === 'goal' && !v && state.priorStats?.goals?.length)) $(k).value = v;
      render(); localStorage.setItem(LAST_WORK, id);
      if (!quiet) status(`‘${w.name}’ 작업을 다시 열었습니다.`);
    } catch (error) { status(`작업을 열지 못했습니다: ${error.message}`, true); }
    finally { loadingWork = false; }
  }
  async function restoreLastWork() {
    const id = localStorage.getItem(LAST_WORK);
    if (id) await loadWork(id, true);
  }
  const blobData = (blob) => new Promise((resolve, reject) => {
    const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
  const fileData = async (files) => Promise.all((files || []).map(async (file) => ({ name: file.name, type: file.type, lastModified: file.lastModified, data: await blobData(file.blob) })));
  function dataFiles(files) {
    return (files || []).map((file) => {
      if (!/^data:[^,]*;base64,/.test(file.data || '')) throw new Error('작업 파일 속 사진이나 엑셀을 읽지 못했습니다.');
      const binary = atob(file.data.split(',')[1]); const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      return { name: file.name, type: file.type, lastModified: file.lastModified, blob: new Blob([bytes], { type: file.type }) };
    });
  }
  async function exportWork() {
    if (!state.rows.length) { status('먼저 운영현황 엑셀을 올려 주세요.', true); return; }
    await saveWork(true);
    const record = await stored('readonly', (store) => store.get(state.workId));
    if (!record) { status('작업 파일을 만들지 못했습니다. 저장 상태를 확인해 주세요.', true); return; }
    const project = { ...record, format: 'volunteer-annual-results-v1', operationFiles: await fileData(record.operationFiles), ledgerFiles: await fileData(record.ledgerFiles), priorFiles: await fileData(record.priorFiles), photos: {} };
    for (const [key, photo] of Object.entries(record.photos || {})) project.photos[key] = { ...photo, files: await fileData(photo.files) };
    offerDownload(new Blob([JSON.stringify(project)], { type: 'application/json' }), `${year()}_${$('programName').value}_작업파일.json`);
    status('작업 파일을 내려받았습니다. 다른 컴퓨터에서 다시 불러올 수 있습니다.');
  }
  async function importWork(file) {
    try {
      const project = JSON.parse(await file.text());
      if (project.format !== 'volunteer-annual-results-v1' || !Array.isArray(project.operationFiles)) throw new Error('이 웹앱의 작업 파일이 아닙니다.');
      const id = `annual-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const record = { ...project, id, operationFiles: dataFiles(project.operationFiles), ledgerFiles: dataFiles(project.ledgerFiles), priorFiles: dataFiles(project.priorFiles), photos: {} };
      for (const [key, photo] of Object.entries(project.photos || {})) record.photos[key] = { ...photo, files: dataFiles(photo.files) };
      delete record.format;
      await stored('readwrite', (store) => store.put(record));
      await loadWork(id);
      renderSaved();
    } catch (error) { status(`작업 파일을 열지 못했습니다: ${error.message}`, true); }
  }
  $('workExport').addEventListener('click', () => { void exportWork().catch((error) => status(`작업 파일을 만들지 못했습니다: ${error.message}`, true)); });
  $('workImport').addEventListener('change', (event) => { const file = event.target.files[0]; if (file) void importWork(file); event.target.value = ''; });
  async function renderInspectionWorks() {
    try {
      if (!indexedDB.databases) return;
      const databases = await indexedDB.databases();
      if (!databases.some((entry) => entry.name === 'volunteer-budget-supervision')) return;
      const req = indexedDB.open('volunteer-budget-supervision', 1);
      const database = await new Promise((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });
      if (!database.objectStoreNames.contains('saved-works')) { database.close(); return; }
      const works = await new Promise((resolve, reject) => { const tx = database.transaction('saved-works', 'readonly'); const get = tx.objectStore('saved-works').getAll(); get.onsuccess = () => resolve(get.result); get.onerror = () => reject(get.error); }); database.close();
      if (!works.length) return;
      $('inspectionWorks').innerHTML = `<div class="notice">지도점검표에 저장한 엑셀을 가져올 수 있습니다.</div>${works.sort((a, b) => b.savedAt.localeCompare(a.savedAt)).map((w) => `<div class="saved-item"><b>${esc(w.name)}</b><button data-import="${esc(w.id)}">지도점검 엑셀 가져오기</button></div>`).join('')}`;
      $('inspectionWorks').querySelectorAll('[data-import]').forEach((button) => button.addEventListener('click', () => {
        const w = works.find((x) => x.id === button.dataset.import); if (!w) return;
        state.operationFiles = unpack(w.operationFiles); state.ledgerFiles = unpack(w.ledgerFiles); state.priorFiles = []; state.workId = null;
        renderFileLists();
        $('reportYear').value = Number(String(w.cutoffMonth || w.cutoff || '').match(/20\d{2}/)?.[0]) || 2026;
        $('workName').value = `${$('reportYear').value} ${$('programName').value} 추진결과`;
        analyze();
      }));
    } catch { /* The inspection app may have no saved projects on this browser. */ }
  }
  function applySpreadsheetFiles(id, files) {
    if (!files.length) return;
    if (!files.every(id === 'priorFiles' ? priorFile : spreadsheetFile)) { status(id === 'priorFiles' ? '전년도 자료는 한글 또는 엑셀 파일을 넣어 주세요.' : '엑셀 파일은 XLS, XLSX, XLSM 형식만 넣어 주세요.', true); return; }
    const hadRows = state.rows.length > 0;
    state[id] = files;
    if (id === 'operationFiles') state.workId = null;
    if (id === 'operationFiles') {
      const names = files.map((f) => f.name).join(' ');
      $('programName').value = /가족봉사단/.test(names) && !/전문봉사단/.test(names) ? '가족봉사단' : /전문봉사단/.test(names) && !/가족봉사단/.test(names) ? '전문봉사단' : '봉사단';
    }
    renderFileLists();
    status(`${files.map(fileInfo).join(' · ')} 선택됨`);
    analyze({ retainText: hadRows && id !== 'operationFiles', retainPhotos: hadRows && id !== 'operationFiles' });
  }
  for (const id of ['operationFiles', 'ledgerFiles', 'priorFiles']) {
    $(id).addEventListener('change', (event) => { applySpreadsheetFiles(id, [...event.target.files]); event.target.value = ''; });
    setupDropTarget(document.querySelector(`[data-dropzone="${id}"]`), id === 'priorFiles' ? priorFile : spreadsheetFile, (files) => applySpreadsheetFiles(id, files), id === 'priorFiles' ? '전년도 자료는 한글 또는 엑셀 파일을 넣어 주세요.' : '엑셀 파일은 XLS, XLSX, XLSM 형식만 넣어 주세요.');
  }
  $('reportYear').addEventListener('change', () => analyze({ retainText: true, retainPhotos: true }));
  $('programName').addEventListener('change', renderFamilyFields);
  $('saveButton').addEventListener('click', () => saveWork(false));
  $('reportDownload').addEventListener('click', () => downloadHwpx('report'));
  $('detailDownload').addEventListener('click', () => downloadHwpx('detail'));
  $('reportPreview').addEventListener('click', () => downloadHwpx('report', true));
  $('detailPreview').addEventListener('click', () => downloadHwpx('detail', true));
  for (const id of ['goal', 'achievement', 'challenge', 'future', 'overallEvaluation', 'workName']) $(id).addEventListener('input', queueSave);
  $('programName').addEventListener('change', queueSave);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && state.rows.length) void saveWork(true); });
  renderSaved(); renderInspectionWorks(); restoreLastWork();

  // HWPX output is built in the browser so uploaded spreadsheets and photos stay on this device.
  const elements = (root, local) => [...root.getElementsByTagName('*')].filter((e) => e.localName === local);
  const allText = (root) => elements(root, 't').map((e) => e.textContent).join(' ');
  const replaceTokens = (root, values) => { for (const t of elements(root, 't')) for (const [key, value] of Object.entries(values)) t.textContent = t.textContent.replaceAll(`{{${key}}}`, String(value ?? '')); };
  const removeParagraph = (node) => { let p = node; while (p && p.localName !== 'p') p = p.parentNode; if (p?.parentNode) p.parentNode.removeChild(p); };
  const clearPicture = (picture) => {
    const blank = picture.ownerDocument.createElementNS(picture.namespaceURI, `${picture.prefix || 'hp'}:t`);
    blank.textContent = ' ';
    picture.parentNode.replaceChild(blank, picture);
  };
  const tables = (root) => elements(root, 'tbl');
  function cellInRow(row, column) {
    return elements(row, 'tc').find((cell) => elements(cell, 'cellAddr')[0]?.getAttribute('colAddr') === String(column));
  }
  function writeCellLines(cell, content, maxChars) {
    if (!cell) return;
    const chars = Array.from(String(content ?? ''));
    const lines = Array.isArray(content) ? content.filter(Boolean) : [];
    if (!Array.isArray(content)) for (let at = 0; at < chars.length; at += maxChars) lines.push(chars.slice(at, at + maxChars).join(''));
    if (!lines.length) lines.push('');
    const paragraph = elements(cell, 'p')[0], parent = paragraph?.parentNode;
    if (!paragraph || !parent) return;
    const old = elements(cell, 'p').filter((p) => p.parentNode === parent);
    for (const p of old) p.remove();
    for (const line of lines) {
      const clone = paragraph.cloneNode(true);
      for (const cache of elements(clone, 'linesegarray')) cache.remove();
      const texts = elements(clone, 't');
      for (const textNode of texts) textNode.textContent = '';
      if (texts.length) texts[0].textContent = line;
      parent.appendChild(clone);
    }
  }
  function writeStyledLines(cell, lines) {
    if (!cell) return;
    const first = elements(cell, 'p')[0], parent = first?.parentNode;
    if (!parent) return;
    const originals = elements(cell, 'p').filter((p) => p.parentNode === parent);
    for (const paragraph of originals) paragraph.remove();
    for (const [index, line] of lines.entries()) {
      const clone = originals[Math.min(index, 2)]?.cloneNode(true);
      if (!clone) continue;
      for (const cache of elements(clone, 'linesegarray')) cache.remove();
      const texts = elements(clone, 't');
      for (const node of texts) node.textContent = '';
      if (texts.length) texts[0].textContent = line;
      parent.appendChild(clone);
    }
  }
  function repeatTableRows(xml, marker, data, options = {}) {
    const table = tables(xml).find((t) => allText(t).includes(`{{${marker}}}`)); if (!table) throw new Error(`한글 서식에서 ${marker} 행을 찾지 못했습니다.`);
    const master = elements(table, 'tr').find((tr) => allText(tr).includes(`{{${marker}}}`));
    const parent = master.parentNode; const rowIndex = [...parent.children].filter((x) => x.localName === 'tr').indexOf(master);
    let insertedHeight = 0;
    for (let i = 0; i < data.length; i++) {
      const clone = master.cloneNode(true); replaceTokens(clone, data[i]);
      if (data[i].__group !== undefined) writeCellLines(cellInRow(clone, 1), data[i].__group, 4);
      if (data[i].__program !== undefined) writeCellLines(cellInRow(clone, 2), data[i].__program, 11);
      if (data[i].__detail) {
        writeCellLines(cellInRow(clone, 1), data[i].__dateParts, 99);
        writeCellLines(cellInRow(clone, 2), data[i].DETAIL_PLACE, 4);
        writeCellLines(cellInRow(clone, 4), data[i].DETAIL_PROGRAM, 11);
        writeCellLines(cellInRow(clone, 7), data[i].DETAIL_MATERIAL, 5);
      }
      if (data[i].__familyGroup) {
        writeCellLines(cellInRow(clone, 0), data[i].F_GROUP_NAME, 7);
        writeCellLines(cellInRow(clone, 1), data[i].__familyParticipants, 99);
        writeCellLines(cellInRow(clone, 3), data[i].__familyPrograms, 99);
      }
      if (data[i].__familyActivity) {
        writeCellLines(cellInRow(clone, 0), data[i].F_ACTIVITY_GROUP, 8);
        writeStyledLines(cellInRow(clone, 1), data[i].__activityLines);
      }
      elements(clone, 'cellAddr').forEach((addr) => addr.setAttribute('rowAddr', String(rowIndex + i)));
      const height = data[i].__height || options.rowHeight || Number(elements(master, 'cellSz')[0]?.getAttribute('height')) || 3000;
      insertedHeight += height;
      elements(clone, 'cellSz').forEach((cell) => cell.setAttribute('height', String(height)));
      parent.insertBefore(clone, master);
    }
    parent.removeChild(master);
    table.setAttribute('rowCnt', String(rowIndex + data.length));
    const masterHeight = Number(elements(master, 'cellSz')[0]?.getAttribute('height')) || 3000;
    const size = elements(table, 'sz')[0]; if (size) size.setAttribute('height', String(Math.max(4000, Number(size.getAttribute('height')) - masterHeight + insertedHeight)));
    if (options.widths) for (const cell of elements(table, 'tc')) {
      const addr = elements(cell, 'cellAddr')[0]; const col = Number(addr?.getAttribute('colAddr'));
      if (options.widths[col]) elements(cell, 'cellSz')[0]?.setAttribute('width', String(options.widths[col]));
    }
    if (options.widths && size) size.setAttribute('width', String(options.widths.reduce((n, width) => n + width, 0)));
  }
  function removePreviousYear(xml) {
    const heading = [...xml.documentElement.children].find((p) => allText(p).includes('전년대비 실적'));
    const table = tables(xml).find((t) => allText(t).includes('{{PRIOR_YEAR}}'));
    const footnote = [...xml.documentElement.children].find((p) => allText(p).includes('전년대비 증가율 계산'));
    if (heading) heading.remove(); if (table) removeParagraph(table); if (footnote) footnote.remove();
  }
  async function photoJpeg(file, ratio) {
    const image = await createImageBitmap(file); const width = 1200, height = Math.round(width / ratio);
    const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
    const ctx = canvas.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, width, height);
    const scale = Math.min(width / image.width, height / image.height); const w = Math.round(image.width * scale), h = Math.round(image.height * scale);
    ctx.drawImage(image, Math.round((width - w) / 2), Math.round((height - h) / 2), w, h); image.close();
    return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', .86));
  }
  async function addPhotos(xml, zip, manifest) {
    const title = [...xml.documentElement.children].find((p) => allText(p).includes('{{PHOTO_TITLE}}'));
    if (!title) return;
    const tableP = title.nextElementSibling;
    if (!tableP || !allText(tableP).includes('{{PHOTO_DATES}}') || !elements(tableP, 'tbl').length) throw new Error('활동사진 서식을 찾지 못했습니다.');
    const parent = title.parentNode; let photoIndex = 0, tableId = 2000;
    for (const group of state.groups) {
      const card = state.photoCards[group.key]; if (!card?.files.length) continue;
      for (let k = 0; k < card.files.length; k += 2) {
        const blocks = [title, tableP].map((node) => node.cloneNode(true));
        replaceTokens(blocks[0], { PHOTO_TITLE: card.title || `${group.group} · ${group.program}` });
        replaceTokens(blocks[1], { PHOTO_DATES: card.dates || [...new Set(group.rows.map((r) => dateLabel(r.date)))].join(' / '), PHOTO_DESC: card.description || group.program });
        const table = elements(blocks[1], 'tbl')[0]; table.setAttribute('id', String(++tableId));
        const pics = elements(blocks[1], 'pic');
        for (let j = 0; j < pics.length; j++) {
          const file = card.files[k + j];
          if (!file) { clearPicture(pics[j]); continue; }
          const size = elements(pics[j], 'curSz')[0];
          const ratio = Number(size?.getAttribute('width')) / Number(size?.getAttribute('height')) || 2;
          const blob = await photoJpeg(file, ratio); if (!blob) throw new Error('사진을 읽지 못했습니다.');
          const id = `annualphoto${++photoIndex}`;
          zip.file(`BinData/${id}.jpg`, blob);
          elements(pics[j], 'img')[0].setAttribute('binaryItemIDRef', id);
          pics[j].setAttribute('id', String(9400001 + photoIndex));
          pics[j].setAttribute('instid', String(9400001 + photoIndex));
          const item = manifest.createElementNS('http://www.idpf.org/2007/opf/', 'opf:item');
          item.setAttribute('id', id); item.setAttribute('href', `BinData/${id}.jpg`); item.setAttribute('media-type', 'image/jpeg'); item.setAttribute('isEmbeded', '1');
          elements(manifest, 'manifest')[0].appendChild(item);
        }
        blocks.forEach((node) => parent.insertBefore(node, title));
      }
    }
    [title, tableP].forEach((node) => node.remove());
    if (!photoIndex) { const heading = [...xml.documentElement.children].find((p) => allText(p).includes('주요 활동사진')); if (heading) heading.remove(); }
  }
  function fillPreviousYear(xml, current, spent) {
    if (!state.priorStats) { removePreviousYear(xml); return; }
    const p = state.priorStats;
    replaceTokens(xml, { PRIOR_YEAR: year() - 1, PRIOR_GROUPS: `${p.groups}단체`, PRIOR_COUNT: `${p.activities}회`, PRIOR_VOL: `${fmt(p.volunteer)}명`, PRIOR_TARGET: `${fmt(p.target)}명`, PRIOR_SPENT: `${fmt(p.spent)}원`, CURRENT_GROUPS: `${current.groups}단체`, CURRENT_COUNT: `${current.activities}회(${changePercent(current.activities, p.activities)})`, CURRENT_VOL: `${fmt(current.volunteer)}명(${changePercent(current.volunteer, p.volunteer)})`, CURRENT_TARGET: `${fmt(current.target)}명(${changePercent(current.target, p.target)})`, CURRENT_SPENT: `${fmt(spent)}원(${changePercent(spent, p.spent)})` });
  }
  function fillGoalParagraphs(xml) {
    const templates = [...xml.documentElement.children].filter((p) => /\{\{GOAL_[123]\}\}/.test(allText(p)));
    if (!templates.length) return;
    const parent = templates[0].parentNode;
    const lines = $('goal').value.split(/\r?\n/).map(clean).filter(Boolean);
    for (const [index, line] of lines.entries()) {
      const block = templates[Math.min(index, templates.length - 1)].cloneNode(true);
      replaceTokens(block, { GOAL_1: line, GOAL_2: line, GOAL_3: line });
      parent.insertBefore(block, templates[0]);
    }
    templates.forEach((block) => block.remove());
  }
  function repeatParagraph(xml, marker, values) {
    const master = [...xml.documentElement.children].find((p) => allText(p).includes(`{{${marker}}}`));
    if (!master) throw new Error(`원본의 ${marker} 항목을 찾지 못했습니다.`);
    for (const value of values) {
      const clone = master.cloneNode(true);
      replaceTokens(clone, { [marker]: value });
      master.parentNode.insertBefore(clone, master);
    }
    master.remove();
  }
  async function addFamilyPhotos(xml, zip, manifest) {
    const title = [...xml.documentElement.children].find((p) => allText(p).includes('{{PHOTO_GROUP}}'));
    const tableP = title?.nextElementSibling;
    if (!title || !tableP || !allText(tableP).includes('{{F_PHOTO_DESC_1}}')) throw new Error('가족봉사단 사진 틀을 찾지 못했습니다.');
    let photoIndex = 0, tableIndex = 0;
    for (const group of familyGroups()) {
      const activities = state.groups.filter((item) => item.group === group.name).flatMap((item) => {
        const card = state.photoCards[item.key];
        if (!card?.files.length) return [];
        const result = [];
        for (let at = 0; at < card.files.length; at += 4) result.push({ description: card.description || item.program, files: card.files.slice(at, at + 4) });
        return result;
      });
      for (let at = 0; at < activities.length; at += 2) {
        const blocks = [title, tableP].map((node) => node.cloneNode(true));
        replaceTokens(blocks[0], { PHOTO_GROUP: familyLabel(group.name) });
        replaceTokens(blocks[1], { F_PHOTO_DESC_1: activities[at].description, F_PHOTO_DESC_2: activities[at + 1]?.description || '' });
        const table = elements(blocks[1], 'tbl')[0]; table.setAttribute('id', String(8300000 + ++tableIndex));
        const pics = elements(blocks[1], 'pic');
        for (let i = 0; i < pics.length; i++) {
          const file = activities[at + Math.floor(i / 4)]?.files[i % 4];
          if (!file) { clearPicture(pics[i]); continue; }
          const size = elements(pics[i], 'curSz')[0];
          const ratio = Number(size?.getAttribute('width')) / Number(size?.getAttribute('height')) || 2;
          const blob = await photoJpeg(file, ratio); if (!blob) throw new Error('사진을 읽지 못했습니다.');
          const id = `annualfamilyphoto${++photoIndex}`;
          zip.file(`BinData/${id}.jpg`, blob);
          elements(pics[i], 'img')[0].setAttribute('binaryItemIDRef', id);
          pics[i].setAttribute('id', String(9500000 + photoIndex)); pics[i].setAttribute('instid', String(9500000 + photoIndex));
          const item = manifest.createElementNS('http://www.idpf.org/2007/opf/', 'opf:item');
          item.setAttribute('id', id); item.setAttribute('href', `BinData/${id}.jpg`); item.setAttribute('media-type', 'image/jpeg'); item.setAttribute('isEmbeded', '1');
          elements(manifest, 'manifest')[0].appendChild(item);
        }
        blocks.forEach((node) => title.parentNode.insertBefore(node, title));
      }
    }
    title.remove(); tableP.remove();
    if (!photoIndex) { const heading = [...xml.documentElement.children].find((p) => allText(p).includes('주요 활동사진')); if (heading) heading.remove(); }
  }
  async function generateFamilyReport(xml, zip, manifest, total, spent) {
    fillGoalParagraphs(xml);
    const programCounts = new Map();
    for (const row of state.rows) programCounts.set(row.program, (programCounts.get(row.program) || 0) + 1);
    const programs = [...programCounts].sort((a, b) => b[1] - a[1]);
    const summary = programs.slice(0, 6).map(([name]) => name);
    if (programs.length > 6) summary.push(`그 밖의 활동 ${programs.length - 6}종`);
    const summaryTable = tables(xml).find((table) => allText(table).includes('{{F_SUMMARY_PROGRAMS}}'));
    const summaryRow = elements(summaryTable, 'tr')[2];
    writeCellLines(cellInRow(summaryRow, 5), summary, 99);
    replaceTokens(xml, { F_PERIOD: `${year()}. 1.~12.`, F_GROUP_COUNT: total.groups, F_VOL: fmt(total.volunteer), F_TARGET: fmt(total.target), F_COUNT: total.activities, F_SPENT: fmt(spent), F_RATE: state.budget ? `집행 (${(spent / state.budget * 100).toFixed(1).replace(/\.0$/, '')}%)` : '' });
    const groups = familyGroups();
    const allHouseholds = groups.reduce((sum, group) => sum + firstNumber(state.familyFields[group.name]?.households), 0);
    replaceTokens(xml, { F_TOTAL_VOL: `${fmt(total.volunteer)}명${allHouseholds ? ` (${fmt(allHouseholds)}가정)` : ''}`, F_TOTAL_TARGET: `${fmt(total.target)}명`, F_TOTAL_COUNT: `총 ${total.activities}회 활동`, F_TOTAL_SPENT: `${fmt(spent)}원` });
    const groupRowsData = groups.map((group) => {
      const fields = state.familyFields[group.name] || {};
      const lines = groupRows(group.rows).map((item) => `· ${item.program}: ${item.rows.length}회`);
      return { F_GROUP_NAME: familyLabel(group.name), F_GROUP_VOL: '', F_GROUP_TARGET: group.target ? `${fmt(group.target)}명` : '-', F_GROUP_PROGRAMS: '', F_GROUP_SPENT: group.spent ? `${fmt(group.spent)}원` : '-', F_GROUP_NOTE: '', __familyGroup: true, __familyParticipants: [`${fmt(group.volunteer)}명`, fields.households ? `(${fmt(firstNumber(fields.households))}가정)` : ''].filter(Boolean), __familyPrograms: lines, __height: Math.max(6500, 1400 * (lines.length + 2)) };
    });
    repeatTableRows(xml, 'F_GROUP_NAME', groupRowsData);
    const activityData = groups.map((group) => {
      const fields = state.familyFields[group.name] || {};
      const lines = (fields.activityText || groupRows(group.rows).map((item) => `- ${item.program}`).join('\n')).split(/\r?\n/).map(clean).filter(Boolean);
      return { F_ACTIVITY_GROUP: familyLabel(group.name), F_ACTIVITY_TEXT: '', __familyActivity: true, __activityLines: ['○ 주요활동: ' + (groupRows(group.rows)[0]?.program || ''), '○ 내용', ...lines], __height: Math.max(6000, 1300 * (lines.length + 3)) };
    });
    repeatTableRows(xml, 'F_ACTIVITY_GROUP', activityData);
    repeatParagraph(xml, 'F_EVAL', groups.map((group) => state.familyFields[group.name]?.evaluation || `${group.name}은 ${group.rows.length}회 활동했음.`));
    repeatParagraph(xml, 'F_OVERALL', [$('overallEvaluation').value || defaultAchievement()]);
    fillPreviousYear(xml, total, spent);
    await addFamilyPhotos(xml, zip, manifest);
  }
  async function buildFamilyDetail(group) {
    const key = familyTemplate(group.name);
    const response = await fetch(`templates/family-detail-${key}.hwpx`, { cache: 'no-store' });
    if (!response.ok) throw new Error(`${familyLabel(group.name)} 원본 표를 가져오지 못했습니다.`);
    const zip = await JSZip.loadAsync(await response.arrayBuffer());
    const xml = await xmlFile(zip, 'Contents/section0.xml');
    const table = tables(xml).find((item) => allText(item).includes('{{D_MONTH}}'));
    if (!table) throw new Error('단체별 추진내역 표를 찾지 못했습니다.');
    const master = elements(table, 'tr').find((row) => allText(row).includes('{{D_MONTH}}'));
    const emptyMaster = elements(table, 'tr').find((row) => allText(row).includes('{{D_EMPTY_MONTH}}'));
    if (!emptyMaster) throw new Error('빈 달의 원본 표를 찾지 못했습니다.');
    const total = elements(table, 'tr').at(-1);
    const parent = master.parentNode;
    const narrow = key === 'nonsani';
    const cols = { place: 2, program: narrow ? 3 : 4, material: narrow ? 6 : 7 };
    const rows = [];
    for (let month = 1; month <= 12; month++) {
      const matches = group.rows.filter((row) => row.date.getMonth() + 1 === month);
      rows.push(...(matches.length ? matches.map((row) => ({ month, row })) : [{ month, row: null }]));
    }
    let heightTotal = 0;
    for (const [index, { month, row }] of rows.entries()) {
      const clone = (row ? master : emptyMaster).cloneNode(true);
      if (!row) replaceTokens(clone, { D_EMPTY_MONTH: month });
      const date = row ? `${dateLabel(row.date)}(${['일', '월', '화', '수', '목', '금', '토'][row.date.getDay()]})` : '';
      const time = row?.time ? `${row.time.match(/\d{1,2}:\d{2}/)?.[0] || ''}~` : '';
      if (row) {
        replaceTokens(clone, { D_MONTH: month, D_DATE: '', D_PLACE: '', D_PROGRAM: '', D_VOL: row.volunteer || '', D_TARGET: row.targetKnown ? row.target : '-', D_MATERIAL: '', D_AMOUNT: row.amount ? thousandWon(row.amount) : '-' });
        writeCellLines(cellInRow(clone, 1), [date, time].filter(Boolean), 99);
        writeCellLines(cellInRow(clone, cols.place), row.place || '', narrow ? 7 : 8);
        writeCellLines(cellInRow(clone, cols.program), row.program || '', narrow ? 13 : 14);
        writeCellLines(cellInRow(clone, cols.material), row.material || '', 10);
      }
      elements(clone, 'cellAddr').forEach((addr) => addr.setAttribute('rowAddr', String(index + 2)));
      const height = row ? Math.max(3300, 950 * Math.max(2, Math.ceil(row.place.length / (narrow ? 7 : 8)), Math.ceil(row.program.length / (narrow ? 13 : 14)), Math.ceil((row.material || '').length / 10))) : Number(elements(emptyMaster, 'cellSz')[0]?.getAttribute('height') || 2400);
      elements(clone, 'cellSz').forEach((size) => size.setAttribute('height', String(height)));
      heightTotal += height;
      parent.insertBefore(clone, master);
    }
    master.remove(); emptyMaster.remove();
    elements(total, 'cellAddr').forEach((addr) => addr.setAttribute('rowAddr', String(rows.length + 2)));
    table.setAttribute('rowCnt', String(rows.length + 3));
    const headerHeights = elements(table, 'tr').slice(0, 2).map((row) => Number(elements(row, 'cellSz')[0]?.getAttribute('height') || 0));
    const totalHeight = Number(elements(total, 'cellSz')[0]?.getAttribute('height') || 0);
    elements(table, 'sz')[0].setAttribute('height', String(headerHeights.reduce((a, b) => a + b, 0) + heightTotal + totalHeight));
    replaceTokens(xml, { YEAR: year(), GROUP: group.name, D_TOTAL: fmt(group.spent) });
    zip.file('Contents/section0.xml', new XMLSerializer().serializeToString(xml));
    zip.file('Contents/content.hpf', (await zip.file('Contents/content.hpf').async('string')).replaceAll('{{YEAR}}', String(year())).replaceAll('{{GROUP}}', group.name));
    zip.file('Preview/PrvText.txt', `${year()}년 ${group.name} 운영 추진 결과`);
    return generateHwpx(zip);
  }
  function generateHwpx(zip) {
    zip.file('mimetype', 'application/hwp+zip', { compression: 'STORE' });
    zip.forEach((name, file) => { if (!file.dir) file.unixPermissions = 0o100600; });
    return zip.generateAsync({ type: 'blob', compression: 'DEFLATE', platform: 'UNIX' });
  }
  function offerDownload(blob, name) {
    const url = URL.createObjectURL(blob); const link = document.createElement('a');
    link.href = url; link.download = name; document.body.appendChild(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  async function downloadFamilyDetail(name, button, preview = false) {
    const group = familyGroups().find((item) => item.name === name);
    if (!group) return;
    button.disabled = true;
    try {
      const blob = await buildFamilyDetail(group);
      if (preview) { await showHwpxPreview(blob, `${year()} ${group.name} 추진내역`); status(`${familyLabel(group.name)} 추진내역 미리보기를 열었습니다.`); }
      else { offerDownload(blob, `${year()}_${group.name}_운영추진내역.hwpx`); status(`${familyLabel(group.name)} 추진내역을 내려받았습니다.`); }
    }
    catch (error) { status(`추진내역을 만들지 못했습니다: ${error.message}`, true); }
    finally { button.disabled = false; }
  }
  $('familyAllDownload').addEventListener('click', async () => {
    const button = $('familyAllDownload'); button.disabled = true;
    try {
      const zip = new JSZip();
      for (const group of familyGroups()) zip.file(`${year()}_${group.name}_운영추진내역.hwpx`, await buildFamilyDetail(group));
      offerDownload(await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' }), `${year()}_가족봉사단별_운영추진내역.zip`);
      status(`${familyGroups().length}개 가족봉사단 추진내역을 한 번에 내려받았습니다.`);
    } catch (error) { status(`단체별 파일을 만들지 못했습니다: ${error.message}`, true); }
    finally { button.disabled = false; }
  });
  function xmlFile(zip, path) { return zip.file(path).async('string').then((s) => { const doc = new DOMParser().parseFromString(s, 'application/xml'); if (doc.getElementsByTagName('parsererror').length) throw new Error('한글 서식 XML을 읽지 못했습니다.'); return doc; }); }
  let previewUrls = [];
  function clearPreviewUrls() { previewUrls.forEach((url) => URL.revokeObjectURL(url)); previewUrls = []; }
  $('previewClose').addEventListener('click', () => $('hwpxPreview').close());
  $('hwpxPreview').addEventListener('close', clearPreviewUrls);
  async function showHwpxPreview(blob, title) {
    clearPreviewUrls();
    const zip = await JSZip.loadAsync(blob);
    const section = await xmlFile(zip, 'Contents/section0.xml');
    const manifest = await xmlFile(zip, 'Contents/content.hpf');
    const imageItems = new Map(elements(manifest, 'item').map((item) => [item.getAttribute('id'), item]));
    const imageCache = new Map();
    async function pictures(node) {
      const html = [];
      for (const pic of elements(node, 'pic')) {
        const id = elements(pic, 'img')[0]?.getAttribute('binaryItemIDRef');
        const item = imageItems.get(id), href = item?.getAttribute('href');
        if (!href || !/^BinData\/[\w.-]+$/.test(href) || !zip.file(href)) continue;
        if (!imageCache.has(id)) {
          const file = new Blob([await zip.file(href).async('uint8array')], { type: item.getAttribute('media-type') || 'image/jpeg' });
          const url = URL.createObjectURL(file); previewUrls.push(url); imageCache.set(id, url);
        }
        html.push(`<img src="${imageCache.get(id)}" alt="활동 사진">`);
      }
      return html.join('');
    }
    async function cellHtml(cell) {
      const paragraphs = elements(cell, 'p');
      const lines = await Promise.all(paragraphs.map(async (p) => `${esc(elements(p, 't').map((t) => t.textContent).join(''))}${await pictures(p)}`));
      return lines.filter(Boolean).join('<br>');
    }
    const blocks = [];
    for (const paragraph of section.documentElement.children) {
      if (paragraph.localName !== 'p') continue;
      const tablesHere = elements(paragraph, 'tbl');
      if (tablesHere.length) {
        for (const table of tablesHere) {
          const rows = [];
          for (const row of elements(table, 'tr')) {
            const cells = [];
            for (const cell of elements(row, 'tc')) {
              const span = elements(cell, 'cellSpan')[0];
              const col = Math.max(1, Number(span?.getAttribute('colSpan')) || 1);
              const rowspan = Math.max(1, Number(span?.getAttribute('rowSpan')) || 1);
              cells.push(`<td colspan="${col}" rowspan="${rowspan}">${await cellHtml(cell)}</td>`);
            }
            rows.push(`<tr>${cells.join('')}</tr>`);
          }
          blocks.push(`<table><tbody>${rows.join('')}</tbody></table>`);
        }
      } else {
        const content = esc(elements(paragraph, 't').map((t) => t.textContent).join(''));
        const imgs = await pictures(paragraph);
        if (content || imgs) blocks.push(blocks.length ? `<p>${content}${imgs}</p>` : `<h3>${content}</h3>${imgs}`);
      }
    }
    $('previewTitle').textContent = title;
    $('previewContent').innerHTML = `<div class="preview-paper">${blocks.join('')}</div>`;
    $('hwpxPreview').showModal();
  }
  async function downloadHwpx(kind, preview = false) {
    if (!state.rows.length) return;
    const button = $(kind === 'report' ? (preview ? 'reportPreview' : 'reportDownload') : (preview ? 'detailPreview' : 'detailDownload')); button.disabled = true;
    try {
      const isFamily = kind === 'report' && /가족봉사단/.test($('programName').value);
      const file = isFamily ? 'family-report-base.hwpx' : kind === 'report' ? 'report-base.hwpx' : 'detail-base.hwpx';
      const response = await fetch(`templates/${file}`, { cache: 'no-store' }); if (!response.ok) throw new Error('한글 서식을 가져오지 못했습니다.');
      const zip = await JSZip.loadAsync(await response.arrayBuffer()); const xml = await xmlFile(zip, 'Contents/section0.xml');
      const t = totals(state.rows), spent = reportedSpent();
      if (isFamily) zip.file('Contents/content.hpf', (await zip.file('Contents/content.hpf').async('string')).replaceAll('{{YEAR}}', String(year())));
      const summaryParts = [];
      if (state.ledgerSpent !== null) summaryParts.push(`집행장부 합계: ${fmt(state.ledgerSpent)}원`);
      if (state.declared?.amount && state.declared.amount !== state.ledgerSpent) summaryParts.push(`운영현황 상단 합계: ${fmt(state.declared.amount)}원`);
      if (t.operationSpent !== (state.declared?.amount || state.ledgerSpent || t.operationSpent)) summaryParts.push(`활동별 기재액 합계: ${fmt(t.operationSpent)}원`);
      const values = { YEAR: year(), PROGRAM: clean($('programName').value) || '봉사단', PERIOD: `${year()}. 1. ~ 12.`, GROUPS: `${t.groups}개 단체`, BUDGET: state.budget ? `${fmt(state.budget)}원` : '', GOAL: $('goal').value, ACHIEVEMENT: $('achievement').value, CHALLENGE: $('challenge').value, FUTURE: $('future').value, TOTAL_SUMMARY: summaryParts.length ? summaryParts.join(' / ') : `계: ${fmt(spent)}원` };
      if (kind === 'report') {
        const manifest = await xmlFile(zip, 'Contents/content.hpf');
        if (isFamily) {
          values.GROUPS = `${familyGroups()[0]?.name || '가족봉사단'} 등 ${t.groups}개 가족봉사단`;
          values.BUDGET = state.budget ? `${fmt(state.budget / 1000)}천원` : '';
          await generateFamilyReport(xml, zip, manifest, t, spent);
        } else {
        replaceTokens(xml, { TOTAL_COUNT: `${t.activities}회`, TOTAL_VOL: `${fmt(t.volunteer)}명`, TOTAL_TARGET: `${fmt(t.target)}명`, TOTAL_SPENT: fmt(spent) });
        const tablePara = [...xml.documentElement.children].find((p) => allText(p).includes('{{ROW_NO}}'));
        if (!tablePara) throw new Error('추진실적 원본 표를 찾지 못했습니다.');
        const tableParent = tablePara.parentNode;
        const records = state.groups.map((g, i) => ({ ROW_NO: i + 1, ROW_GROUP: g.group, ROW_NAME: g.program, ROW_COUNT: `${g.rows.length}회`, ROW_VOL: `${fmt(g.volunteer)}명`, ROW_TARGET: g.targetKnown ? `${fmt(g.target)}명` : '-', ROW_SPENT: g.hasAmount ? fmt(g.spent) : '-', ROW_NOTE: '', __group: g.group, __program: g.program }));
        const byGroup = new Map();
        for (const record of records) { if (!byGroup.has(record.__group)) byGroup.set(record.__group, []); byGroup.get(record.__group).push(record); }
        const chunks = [];
        for (const groupRecords of byGroup.values()) for (let at = 0; at < groupRecords.length;) {
          const take = chunks.length ? 6 : 4;
          const chunk = groupRecords.slice(at, at + take);
          const groupHeight = 1000 + 1600 * Math.ceil(chunk[0].__group.length / 4);
          for (const record of chunk) record.__height = Math.max(3551, 1000 + 1400 * Math.ceil(record.__program.length / 11), Math.ceil(groupHeight / chunk.length));
          chunks.push(chunk);
          at += take;
        }
        for (const [index, chunk] of chunks.entries()) {
          const block = tablePara.cloneNode(true);
          const table = elements(block, 'tbl')[0]; table.setAttribute('id', String(8100000 + index));
          if (index) {
            const totalRow = elements(table, 'tr')[2];
            const totalHeight = Number(elements(totalRow, 'cellSz')[0]?.getAttribute('height')) || 2423;
            totalRow.remove();
            table.setAttribute('rowCnt', '3');
            const size = elements(table, 'sz')[0]; size.setAttribute('height', String(Number(size.getAttribute('height')) - totalHeight));
          }
          repeatTableRows(block, 'ROW_NO', chunk);
          const dataRows = elements(table, 'tr').slice(index ? 2 : 3);
          const groupCell = cellInRow(dataRows[0], 1);
          elements(groupCell, 'cellSpan')[0].setAttribute('rowSpan', String(dataRows.length));
          elements(groupCell, 'cellSz')[0].setAttribute('height', String(chunk.reduce((sum, row) => sum + row.__height, 0)));
          for (const row of dataRows.slice(1)) cellInRow(row, 1)?.remove();
          tableParent.insertBefore(block, tablePara);
        }
        tablePara.remove();
        fillPreviousYear(xml, t, spent);
        await addPhotos(xml, zip, manifest);
        }
        for (const item of elements(manifest, 'item')) if (item.getAttribute('id') === 'placeholder') item.remove();
        zip.remove('BinData/placeholder.png');
        zip.file('Contents/content.hpf', new XMLSerializer().serializeToString(manifest));
      } else {
        const original = [...xml.documentElement.children].slice(0, 3);
        if (original.length !== 3 || !allText(original[2]).includes('{{DETAIL_MONTH}}')) throw new Error('추진내역 원본 서식을 찾지 못했습니다.');
        const parent = original[0].parentNode;
        const grouped = [...new Map(state.rows.map((r) => [r.group, null])).keys()];
        for (const [index, name] of grouped.entries()) {
          const blocks = original.map((p) => p.cloneNode(true));
          if (index) {
            blocks[0].setAttribute('pageBreak', '1');
            for (const sec of elements(blocks[0], 'secPr')) sec.parentNode.remove();
          }
          replaceTokens(blocks[1], { GROUP_NAME: name });
          const rows = state.rows.filter((r) => r.group === name);
          repeatTableRows(blocks[2], 'DETAIL_MONTH', rows.map((r) => ({ DETAIL_MONTH: r.date.getMonth() + 1, DETAIL_DATE: detailDate(r), DETAIL_PLACE: r.place, DETAIL_PROGRAM: r.program, DETAIL_VOL: r.volunteer || '', DETAIL_TARGET: r.target || '', DETAIL_MATERIAL: r.material, DETAIL_AMOUNT: thousandWon(r.amount), __detail: true, __dateParts: [`${dateLabel(r.date)}(${['일', '월', '화', '수', '목', '금', '토'][r.date.getDay()]})`, r.time ? `${r.time.match(/^\d{1,2}:\d{2}/)?.[0] || ''}~` : ''], __height: Math.max(2842, 650 + 1400 * Math.max(r.time ? 2 : 1, Math.ceil(r.place.length / 4), Math.ceil(r.program.length / 11), Math.ceil(r.material.length / 5))) })));
          blocks.forEach((p) => parent.insertBefore(p, original[0]));
        }
        original.forEach((p) => p.remove());
      }
      replaceTokens(xml, values);
      zip.file('Contents/section0.xml', new XMLSerializer().serializeToString(xml));
      zip.file('Preview/PrvText.txt', `${year()} ${values.PROGRAM} 운영 ${kind === 'report' ? '사업 추진 결과' : '추진 내역'}`);
      const blob = await generateHwpx(zip);
      if (preview) { await showHwpxPreview(blob, `${year()} ${values.PROGRAM} ${kind === 'report' ? '추진결과보고서' : '운영추진내역'}`); status(`${kind === 'report' ? '결과보고서' : '추진내역'} 미리보기를 열었습니다.`); }
      else { offerDownload(blob, `${year()}_${values.PROGRAM}_${kind === 'report' ? '추진결과보고서' : '운영추진내역'}.hwpx`); status(`${kind === 'report' ? '결과보고서' : '추진내역'} 한글 파일을 내려받았습니다.`); }
    } catch (error) { status(`한글 파일을 만들지 못했습니다: ${error.message}`, true); }
    finally { button.disabled = false; }
  }
})();
