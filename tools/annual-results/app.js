(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const state = { operationFiles: [], ledgerFiles: [], priorFiles: [], rows: [], priorRows: [], declared: null, operationBudget: 0, budget: 0, ledgerSpent: null, groups: [], photoCards: {}, workId: null };
  const DB_NAME = 'volunteer-annual-results';
  const STORE = 'projects';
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
        const revision = Number(sheet.name.match(/\((\d+)\)/)?.[1]) || 1;
        const score = (sheetYear === selectedYear ? 100 : -100) + (target >= 0 ? 10 : 0) + (amount >= 0 ? 10 : 0) + (place >= 0 ? 5 : 0) + sheet.rows.length / 10 + revision / 100 + sheetIndex / 10000;
        choices.push({ sheet, header: i, cols: { date, program, group, volunteer, target, place, amount, remarks }, sheetYear, score });
        break;
      }
    }
    return choices.sort((a, b) => b.score - a.score)[0] || null;
  }
  function materials(text) {
    const known = /배너|현수막|숫돌|뽁뽁이|에어캡|사포|수세미실|코바늘|기통석|핀셋|물티슈|간식|숫돌받침대/;
    return String(text ?? '').split(/[\n\r]+/).map((s) => { const m = s.match(/^\s*([^:：]+)\s*[:：]\s*[\d,]+\s*(?:원)?\s*$/); return m && known.test(m[1]) ? clean(m[1]) : ''; }).filter(Boolean).join(', ');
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
          if (balance && money(summary[cols.amount])) operationBudget += money(summary[cols.amount]) + balance;
        }
      }
      for (let i = header + 1; i < sheet.rows.length; i++) {
        const raw = sheet.rows[i] || [];
        const date = dateOf(raw[cols.date], sheetYear);
        if (!date || date.getFullYear() !== selectedYear) continue;
        const group = clean(raw[cols.group]) || fallbackGroup;
        const program = clean(raw[cols.program]);
        if (!group || !program || /^(계|합계|총계)$/.test(group)) continue;
        result.push({ id: `${file.name}|${sheet.name}|${i + 1}`, date, time: String(raw[cols.date] ?? '').match(/\b\d{1,2}:\d{2}\s*[~～-]\s*\d{1,2}:\d{2}\b/)?.[0] || '', group, program, place: cols.place >= 0 ? clean(raw[cols.place]) : '', volunteer: count(raw[cols.volunteer]), target: cols.target >= 0 ? count(raw[cols.target]) : 0, targetKnown: cols.target >= 0 && clean(raw[cols.target]) !== '', amount: cols.amount >= 0 ? money(raw[cols.amount]) : 0, material: cols.remarks >= 0 ? materials(raw[cols.remarks]) : '', source: `${file.name} · ${sheet.name} · ${i + 1}행` });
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
      state.priorRows = state.priorFiles.length ? await parseOperations(state.priorFiles, y - 1) : [];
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
      if (!retainText) { $('achievement').value = defaultAchievement(); $('goal').value = ''; $('challenge').value = ''; $('future').value = ''; }
      $('results').hidden = false;
      render();
      status(`${state.rows.length}개 활동을 읽었습니다. 사진과 문장을 확인한 뒤 한글 파일을 내려받으세요.`);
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
    if (!state.priorFiles.length) notices.push('지난해 운영현황을 올리지 않아 전년 비교표는 한글 파일에 넣지 않습니다.');
    if (state.sourceSheets?.length) notices.push(`읽은 엑셀 시트: ${state.sourceSheets.join(' · ')}`);
    $('warnings').innerHTML = notices.map((n) => `<div class="notice">${esc(n)}</div>`).join('');
    $('activityTable').innerHTML = `<table><thead><tr><th>활동일</th><th>봉사단</th><th>프로그램명</th><th>장소</th><th>봉사자</th><th>대상자</th><th>운영비</th><th>활동재료</th></tr></thead><tbody>${state.rows.map((r, i) => `<tr><td>${dateLabel(r.date)}</td><td><input data-row="${i}" data-field="group" value="${esc(r.group)}" aria-label="${i + 1}행 봉사단"></td><td><input data-row="${i}" data-field="program" value="${esc(r.program)}" aria-label="${i + 1}행 프로그램명"></td><td><input data-row="${i}" data-field="place" value="${esc(r.place)}" aria-label="${i + 1}행 장소"></td><td><input type="number" min="0" data-row="${i}" data-field="volunteer" value="${r.volunteer}" aria-label="${i + 1}행 봉사자"></td><td><input type="number" min="0" data-row="${i}" data-field="target" value="${r.target}" aria-label="${i + 1}행 대상자"></td><td>${fmt(r.amount)}</td><td><input data-row="${i}" data-field="material" value="${esc(r.material)}" aria-label="${i + 1}행 활동재료"></td></tr>`).join('')}</tbody></table>`;
    $('activityTable').querySelectorAll('[data-row]').forEach((input) => input.addEventListener('change', () => {
      const row = state.rows[Number(input.dataset.row)];
      row[input.dataset.field] = ['volunteer', 'target'].includes(input.dataset.field) ? count(input.value) : clean(input.value);
      if (input.dataset.field === 'target') row.targetKnown = input.value.trim() !== '';
      state.groups = groupRows(state.rows);
      render();
      status('표에서 고친 내용을 반영했습니다. 현재 작업 저장을 누르면 다시 열 수 있습니다.');
    }));
    renderPhotos();
  }
  function renderPhotos() {
    $('photoGroups').innerHTML = state.groups.map((g, i) => {
      const p = state.photoCards[g.key] || { files: [], title: `${g.group} · ${g.program}`, dates: [...new Set(g.rows.map((r) => dateLabel(r.date)))].join(' / '), description: g.program };
      state.photoCards[g.key] = p;
      return `<article class="photo-card" data-photo-key="${esc(g.key)}"><h3>${esc(g.group)} · ${esc(g.program)}</h3><p class="subline">${g.rows.length}회 · ${esc(p.dates)}</p><label>사진 제목<input type="text" data-photo-field="title" value="${esc(p.title)}"></label><label>사진 설명<input type="text" data-photo-field="description" value="${esc(p.description)}"></label><label class="photo-dropzone">활동 사진<span class="drop-hint">사진을 여기에 끌어다 놓거나 클릭해서 선택</span><input type="file" accept="image/png,image/jpeg,image/webp" multiple data-photo-file="${i}"></label><div class="thumbs">${p.files.map((file, j) => `<div class="thumb"><img src="${URL.createObjectURL(file)}" alt="선택한 활동 사진 ${j + 1}"><button type="button" data-remove-photo="${j}" aria-label="사진 ${j + 1} 제거">×</button></div>`).join('')}</div></article>`;
    }).join('');
    $('photoGroups').querySelectorAll('.photo-card').forEach((card) => {
      const key = card.dataset.photoKey; const p = state.photoCards[key];
      card.querySelectorAll('[data-photo-field]').forEach((input) => input.addEventListener('input', () => { p[input.dataset.photoField] = input.value; }));
      const addPhotos = (files) => { if (!files.every(photoFile)) { status('사진은 JPG, PNG, WEBP 파일만 넣어 주세요.', true); return; } p.files.push(...files); renderPhotos(); };
      card.querySelector('[data-photo-file]').addEventListener('change', (event) => addPhotos([...event.target.files]));
      setupDropTarget(card.querySelector('.photo-dropzone'), photoFile, addPhotos, '사진은 JPG, PNG, WEBP 파일만 넣어 주세요.');
      card.querySelectorAll('[data-remove-photo]').forEach((button) => button.addEventListener('click', () => { p.files.splice(Number(button.dataset.removePhoto), 1); renderPhotos(); }));
    });
  }

  function db() { return new Promise((resolve, reject) => { const req = indexedDB.open(DB_NAME, 1); req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: 'id' }); }; req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); }); }
  async function stored(mode, action) { const database = await db(); return new Promise((resolve, reject) => { const tx = database.transaction(STORE, mode); const req = action(tx.objectStore(STORE)); req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); tx.oncomplete = () => database.close(); tx.onerror = () => { database.close(); reject(tx.error); }; }); }
  const packed = (files) => files.map((f) => ({ name: f.name, type: f.type, lastModified: f.lastModified, blob: f.slice(0, f.size, f.type) }));
  const unpack = (files) => (files || []).map((f) => new File([f.blob], f.name, { type: f.type, lastModified: f.lastModified }));
  async function saveWork() {
    if (!state.rows.length) return;
    try {
      const id = state.workId || `annual-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const photos = Object.fromEntries(Object.entries(state.photoCards).map(([k, v]) => [k, { title: v.title, dates: v.dates, description: v.description, files: packed(v.files) }]));
      await stored('readwrite', (s) => s.put({ id, name: clean($('workName').value) || `${year()} ${$('programName').value} 추진결과`, savedAt: new Date().toISOString(), year: year(), program: $('programName').value, operationFiles: packed(state.operationFiles), ledgerFiles: packed(state.ledgerFiles), priorFiles: packed(state.priorFiles), edits: state.rows.map(({ id: rowId, group, program, place, volunteer, target, targetKnown, material }) => ({ id: rowId, group, program, place, volunteer, target, targetKnown, material })), photos, texts: { goal: $('goal').value, achievement: $('achievement').value, challenge: $('challenge').value, future: $('future').value } }));
      state.workId = id; status('현재 작업과 엑셀·사진을 이 기기에 저장했습니다.'); renderSaved();
    } catch (error) { status(`저장하지 못했습니다: ${error.message}`, true); }
  }
  async function renderSaved() {
    try {
      const works = (await stored('readonly', (s) => s.getAll())).sort((a, b) => b.savedAt.localeCompare(a.savedAt));
      $('savedList').innerHTML = works.length ? works.map((w) => `<div class="saved-item"><div><b>${esc(w.name)}</b><small>${new Date(w.savedAt).toLocaleString('ko-KR')} · ${w.year}년</small></div><div><button data-load="${esc(w.id)}">불러오기</button><button data-delete="${esc(w.id)}">삭제</button></div></div>`).join('') : '저장한 작업이 없습니다.';
      $('savedList').querySelectorAll('[data-load]').forEach((b) => b.addEventListener('click', () => loadWork(b.dataset.load)));
      $('savedList').querySelectorAll('[data-delete]').forEach((b) => b.addEventListener('click', async () => { if (!confirm('이 작업을 이 기기에서 삭제할까요?')) return; await stored('readwrite', (s) => s.delete(b.dataset.delete)); renderSaved(); }));
    } catch (error) { $('savedList').textContent = `저장한 작업을 읽지 못했습니다: ${error.message}`; }
  }
  async function loadWork(id) {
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
      for (const [k, v] of Object.entries(w.texts || {})) if ($(k)) $(k).value = v;
      render(); status(`‘${w.name}’ 작업을 다시 열었습니다.`);
    } catch (error) { status(`작업을 열지 못했습니다: ${error.message}`, true); }
  }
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
    if (!files.every(spreadsheetFile)) { status('엑셀 파일은 XLS, XLSX, XLSM 형식만 넣어 주세요.', true); return; }
    const hadRows = state.rows.length > 0;
    state[id] = files; state.workId = null;
    if (id === 'operationFiles') {
      const names = files.map((f) => f.name).join(' ');
      $('programName').value = /가족봉사단/.test(names) && !/전문봉사단/.test(names) ? '가족봉사단' : /전문봉사단/.test(names) && !/가족봉사단/.test(names) ? '전문봉사단' : '봉사단';
    }
    renderFileLists();
    status(`${files.map(fileInfo).join(' · ')} 선택됨`);
    analyze({ retainText: hadRows, retainPhotos: hadRows });
  }
  for (const id of ['operationFiles', 'ledgerFiles', 'priorFiles']) {
    $(id).addEventListener('change', (event) => { applySpreadsheetFiles(id, [...event.target.files]); event.target.value = ''; });
    setupDropTarget(document.querySelector(`[data-dropzone="${id}"]`), spreadsheetFile, (files) => applySpreadsheetFiles(id, files), '엑셀 파일은 XLS, XLSX, XLSM 형식만 넣어 주세요.');
  }
  $('reportYear').addEventListener('change', () => analyze({ retainText: true, retainPhotos: true }));
  $('saveButton').addEventListener('click', saveWork);
  $('reportDownload').addEventListener('click', () => downloadHwpx('report'));
  $('detailDownload').addEventListener('click', () => downloadHwpx('detail'));
  renderSaved(); renderInspectionWorks();

  // HWPX output is built in the browser so uploaded spreadsheets and photos stay on this device.
  const elements = (root, local) => [...root.getElementsByTagName('*')].filter((e) => e.localName === local);
  const allText = (root) => elements(root, 't').map((e) => e.textContent).join(' ');
  const replaceTokens = (root, values) => { for (const t of elements(root, 't')) for (const [key, value] of Object.entries(values)) t.textContent = t.textContent.replaceAll(`{{${key}}}`, String(value ?? '')); };
  const removeParagraph = (node) => { let p = node; while (p && p.localName !== 'p') p = p.parentNode; if (p?.parentNode) p.parentNode.removeChild(p); };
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
          if (!file) { removeParagraph(pics[j]); continue; }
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
  function xmlFile(zip, path) { return zip.file(path).async('string').then((s) => { const doc = new DOMParser().parseFromString(s, 'application/xml'); if (doc.getElementsByTagName('parsererror').length) throw new Error('한글 서식 XML을 읽지 못했습니다.'); return doc; }); }
  async function downloadHwpx(kind) {
    if (!state.rows.length) return;
    const button = kind === 'report' ? $('reportDownload') : $('detailDownload'); button.disabled = true;
    try {
      const file = kind === 'report' ? 'report-base.hwpx' : 'detail-base.hwpx';
      const response = await fetch(`templates/${file}`, { cache: 'no-store' }); if (!response.ok) throw new Error('한글 서식을 가져오지 못했습니다.');
      const zip = await JSZip.loadAsync(await response.arrayBuffer()); const xml = await xmlFile(zip, 'Contents/section0.xml');
      const t = totals(state.rows), spent = reportedSpent();
      const summaryParts = [];
      if (state.ledgerSpent !== null) summaryParts.push(`집행장부 합계: ${fmt(state.ledgerSpent)}원`);
      if (state.declared?.amount && state.declared.amount !== state.ledgerSpent) summaryParts.push(`운영현황 상단 합계: ${fmt(state.declared.amount)}원`);
      if (t.operationSpent !== (state.declared?.amount || state.ledgerSpent || t.operationSpent)) summaryParts.push(`활동별 기재액 합계: ${fmt(t.operationSpent)}원`);
      const values = { YEAR: year(), PROGRAM: clean($('programName').value) || '봉사단', PERIOD: `${year()}. 1. ~ 12.`, GROUPS: `${t.groups}개 단체`, BUDGET: state.budget ? `${fmt(state.budget)}원` : '', GOAL: $('goal').value, ACHIEVEMENT: $('achievement').value, CHALLENGE: $('challenge').value, FUTURE: $('future').value, TOTAL_SUMMARY: summaryParts.length ? summaryParts.join(' / ') : `계: ${fmt(spent)}원` };
      if (kind === 'report') {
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
        if (state.priorRows.length) {
          const p = totals(state.priorRows);
          replaceTokens(xml, { PRIOR_YEAR: year() - 1, PRIOR_GROUPS: `${p.groups}단체`, PRIOR_COUNT: `${p.activities}회`, PRIOR_VOL: `${fmt(p.volunteer)}명`, PRIOR_TARGET: `${fmt(p.target)}명`, PRIOR_SPENT: `${fmt(state.priorRows.declared?.amount || p.operationSpent)}원`, CURRENT_GROUPS: `${t.groups}단체`, CURRENT_COUNT: `${t.activities}회`, CURRENT_VOL: `${fmt(t.volunteer)}명`, CURRENT_TARGET: `${fmt(t.target)}명`, CURRENT_SPENT: `${fmt(spent)}원` });
        } else removePreviousYear(xml);
        const manifest = await xmlFile(zip, 'Contents/content.hpf');
        await addPhotos(xml, zip, manifest);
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
      const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
      const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = `${year()}_${values.PROGRAM}_${kind === 'report' ? '추진결과보고서' : '운영추진내역'}.hwpx`; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000);
      status(`${kind === 'report' ? '결과보고서' : '추진내역'} 한글 파일을 내려받았습니다.`);
    } catch (error) { status(`한글 파일을 만들지 못했습니다: ${error.message}`, true); }
    finally { button.disabled = false; }
  }
})();
