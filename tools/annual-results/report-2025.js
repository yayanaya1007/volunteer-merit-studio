// 2025년 결과보고서와 같은 모양으로 한글 파일을 채운다. 파일은 브라우저 안에서만 다룬다.
window.AnnualReport2025 = (() => {
  'use strict';
  const all = (root, name) => [...root.getElementsByTagName('*')].filter((e) => e.localName === name);
  const kids = (root, name) => [...root.children].filter((e) => e.localName === name);
  const text = (root) => all(root, 't').map((e) => e.textContent).join('');
  const fmt = (n) => Math.round(n || 0).toLocaleString('ko-KR');
  const squash = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

  // ── 이름과 활동 묶기 ──────────────────────────────
  const FAMILY_ORDER = ['논사니', '월드프랜드', '달보드레', '뚜기'];
  const PRO_ORDER = ['귀건강', '손길나눔', '날세움'];
  const rank = (order, name) => { const at = order.findIndex((key) => String(name).includes(key)); return at < 0 ? order.length : at; };
  const familyShort = (name) => FAMILY_ORDER.find((key) => String(name).includes(key)) || squash(name).replace(/\s*가족봉사단$/, '') || name;
  // 2025년 보고서에서 두 줄로 적은 단체만 두 줄로 적는다.
  const familyLines = (name) => /논사니|뚜기/.test(name) ? [familyShort(name), '가족봉사단'] : [familyShort(name)];
  function proLines(name) {
    const core = squash(name).replace(/\s*(전문)?봉사단$/, '');
    if (/귀건강/.test(core)) return ['귀건강', '전문봉사단'];
    if (/날세움/.test(core)) return ['날세움', core.replace(/\s|날세움/g, '') || '봉사단'];
    const [first, ...rest] = core.split(' ');
    return [first, rest.join(' ') || '전문봉사단'];
  }
  const isCamp = (program) => /거점캠프|통합\s*활동|거점.*통합/.test(program);

  function familyCategories(rows) {
    const base = (row) => {
      const s = squash(row.program).replace(/방향제/, ' 방향제').replace(/\s+/g, ' ').trim();
      if (/^환경\s*정화(\s*활동)?$/.test(s)) return '환경정화 활동';
      if (/^환경\s*보호\s*캠페인$/.test(s)) return '환경보호 캠페인';
      if (/묘석/.test(s) && /현충원/.test(`${row.place}${s}`)) return '현충원 묘석 가꾸기';
      return s || '활동';
    };
    const result = new Map(rows.map((row) => [row, base(row)]));
    // 딸기 찹쌀떡·과일 찹쌀떡처럼 만든 것이 같으면 한 활동으로 묶는다.
    const byGroup = new Map();
    for (const [row, name] of result) {
      const made = name.match(/^(.+?)\s*만들어 나눔$/); if (!made) continue;
      const key = `${row.group}|${made[1].split(' ').at(-1)}`;
      if (!byGroup.has(key)) byGroup.set(key, { names: new Set(), rows: [], word: made[1].split(' ').at(-1) });
      const found = byGroup.get(key); found.names.add(name); found.rows.push(row);
    }
    for (const { names, rows: same, word } of byGroup.values()) if (names.size > 1) same.forEach((row) => result.set(row, `${word} 만들어 나눔`));
    return result;
  }
  // 활동을 보고서의 한 칸이 되는 묶음으로 모은다.
  function sections(rows, family) {
    const names = family ? familyCategories(rows) : new Map(rows.map((row) => [row, isCamp(row.program) ? '거점캠프 통합 활동' : '봉사단 정기 활동']));
    const map = new Map();
    for (const row of rows) {
      const program = names.get(row), key = `2025|${row.group}|${program}`.replace(/\s/g, '');
      if (!map.has(key)) map.set(key, { key, group: row.group, program, camp: !family && isCamp(row.program), rows: [], activities: 0, volunteer: 0, target: 0, targetKnown: false, spent: 0, hasAmount: false });
      const s = map.get(key);
      s.rows.push(row); s.activities += row.count ?? 1; s.volunteer += row.volunteer; s.target += row.target; s.targetKnown ||= row.targetKnown; s.spent += row.amount; s.hasAmount ||= row.amount > 0;
    }
    const list = [...map.values()], order = family ? FAMILY_ORDER : PRO_ORDER, first = new Map();
    list.forEach((s, i) => { if (!first.has(s.group)) first.set(s.group, i); });
    return list.sort((a, b) => rank(order, a.group) - rank(order, b.group) || first.get(a.group) - first.get(b.group) || Number(a.camp) - Number(b.camp) || (family ? b.activities - a.activities : 0));
  }
  const campName = (rows) => rows.map((row) => row.program.match(/['‘"“]\s*(.+?)\s*['’"”]/)?.[1]).find(Boolean) || '';
  const shortPlace = (place) => squash(place).replace(/\(.*?\)/g, '').split(',')[0].replace(/\s*일대$/, '').trim();
  const places = (rows) => [...new Set(rows.map((row) => shortPlace(row.place)).filter(Boolean))];

  // ── 고칠 수 있는 초안 ──────────────────────────────
  function sectionNote(s) {
    const camp = campName(s.rows), service = /귀건강/.test(s.group) ? '이침 서비스' : /칼갈이/.test(s.group) ? '칼갈이 서비스' : '';
    if (s.camp) return squash(`${camp || '통합 활동'} ${service}`);
    if (service) return /귀건강/.test(s.group) ? '마을로 찾아가는 이침 서비스' : '찾아가는 칼갈이 서비스';
    if (/뜨개/.test(s.group)) {
      const items = [...new Set(s.rows.map((row) => row.program.match(/(\S+)\s*뜨기/)?.[1]).filter(Boolean))];
      return `${items.join(', ') || '손뜨개'} 뜨기${s.target ? ' 및 나눔' : ''}`;
    }
    const tally = new Map(); s.rows.forEach((row) => tally.set(row.program, (tally.get(row.program) || 0) + 1));
    return squash([...tally].sort((a, b) => b[1] - a[1])[0]?.[0]);
  }
  function photoNote(s) {
    if (!s.camp) return /귀건강/.test(s.group) ? '건강체조, 이침 서비스' : sectionNote(s);
    const at = places(s.rows), camp = campName(s.rows);
    return `거점캠프 통합${camp ? ` ‘${camp}’` : ' 활동'}${at.length ? ` (${at[0]}${at.length > 1 ? ` 등 ${at.length}곳` : ''})` : ''}`;
  }
  const familyPrograms = (list) => list.map((s) => `${s.program}: ${s.activities}회`).join('\n');
  function familyActivity(list) {
    const lines = list.map((s) => {
      const at = places(s.rows);
      if (s.program === '환경정화 활동' && at.length) return at.length > 1 ? `${at.slice(0, 3).join(', ')} 등 환경정화` : `${at[0]} 일대 환경정화`;
      if (s.program === '환경보호 캠페인' && at.length) return `${at[0]} ${s.program}`;
      return s.program;
    });
    return [`주요활동: ${list.slice(0, 2).map((s) => s.program.replace(/ 활동$/, '')).join(', ')}${list.length > 2 ? ' 등' : ''}`, ...lines.map((line) => `- ${line}`)].join('\n');
  }
  function familyEvaluation(group, list, households) {
    const sum = (key) => list.reduce((n, s) => n + s[key], 0);
    return `연간 ${sum('activities')}회 활동(${list.map((s) => `${s.program.replace(/ 만들어 나눔$/, ' 나눔')} ${s.activities}회`).join(', ')})을 추진함. 봉사자 ${fmt(sum('volunteer'))}명${households ? `(${fmt(households)}가정)` : ''}이 참여하였${sum('target') ? `으며, 대상자 ${fmt(sum('target'))}명에게 나눔을 실천함` : '음'}(${familyLines(group).join('')})`;
  }
  // 총괄표 칸은 좁아서 짧은 이름끼리 한 줄에 모은다.
  function familySummary(list) {
    const names = new Set(list.map((s) => s.program)), made = [], other = [];
    for (const name of names) {
      const m = name.match(/^(.+?)\s*만들어 나눔$/);
      if (m) { const item = m[1].replace(/^.*\s(방향제)$/, '$1'); if (!made.includes(item)) made.push(item); }
      else if (name === '환경정화 활동') other.push(names.has('환경보호 캠페인') ? '환경정화, 캠페인' : '환경정화');
      else if (name !== '환경보호 캠페인' || !names.has('환경정화 활동')) other.push(name);
    }
    const lines = [];
    for (const item of made) { const at = lines.findIndex((line) => width(`${line}, ${item} 나눔`) <= 22); if (at < 0) lines.push(item); else lines[at] += `, ${item}`; }
    return [...other, ...lines.map((line) => `${line} 나눔`)].join('\n');
  }
  const topic = (word) => word + ((word.charCodeAt(word.length - 1) - 0xac00) % 28 ? '은' : '는');
  function overall(totals, year, program, spent, prior, budget) {
    const unit = /가족/.test(program) ? '단체' : '봉사단';
    const lines = [`${year}년 ${program} 운영 사업은 ${totals.groups}개 ${unit}가 참여하여 연간 ${totals.activities}회 추진하였으며, 봉사자 ${fmt(totals.volunteer)}명이 대상자 ${fmt(totals.target)}명에게 봉사 서비스를 제공함${spent ? `. 사업비 ${fmt(spent / 1000)}천원을 ${budget && budget === spent ? '전액 ' : ''}집행함` : ''}`.replace('봉사단가', '봉사단이')];
    if (prior) {
      const up = [], down = [], same = [];
      for (const [label, now, before] of [['참여 단체 수', totals.groups, prior.groups], ['활동 횟수', totals.activities, prior.activities], ['봉사자 참여', totals.volunteer, prior.volunteer], ['대상자 수', totals.target, prior.target], ['예산집행', spent, prior.spent]]) (now > before ? up : now < before ? down : same).push(label);
      const parts = [[up, '증가'], [same, '유지'], [down, '감소']].filter(([names]) => names.length).map(([names, verb]) => `${topic(names.join(', '))} ${verb}`);
      lines.push(`${year - 1}년 대비 ${parts.join('하고, ')}함`);
    }
    return lines.join('\n');
  }

  // ── 줄 나누기 ──────────────────────────────
  const width = (s) => [...s].reduce((n, c) => n + (c.codePointAt(0) < 0x2000 ? 1 : 2), 0);
  function wrap(value, limit, first, rest) {
    const lines = []; let line = first, empty = true;
    for (let word of squash(value).split(' ')) {
      if (!empty && width(`${line} ${word}`) > limit) { lines.push(line); line = rest; empty = true; }
      while (width(line + word) > limit && [...word].length > 1) {
        let part = ''; for (const c of word) { if (width(line + part + c) > limit) break; part += c; }
        if (!part) break;
        lines.push(line + part); word = word.slice(part.length); line = rest; empty = true;
      }
      if (word) { line += (empty ? '' : ' ') + word; empty = false; }
    }
    return [...lines, line];
  }
  const items = (value) => String(value ?? '').split(/\r?\n/).map((s) => squash(s).replace(/^[○◯•·-]\s*/, '')).filter(Boolean);

  // ── 한글 문서 채우기 ──────────────────────────────
  function setParagraph(p, value) {
    kids(p, 'linesegarray').forEach((e) => e.remove());
    const nodes = kids(p, 'run').flatMap((run) => kids(run, 't'));
    const target = nodes.at(-1); nodes.forEach((node) => { node.textContent = node === target ? value : ''; });
  }
  const cellAt = (row, col) => kids(row, 'tc').find((c) => kids(c, 'cellAddr')[0].getAttribute('colAddr') === String(col));
  function fillCell(cell, lines) {
    const box = kids(cell, 'subList')[0], samples = kids(box, 'p');
    const next = (lines.length ? lines : ['']).map((line, i) => { const p = samples[Math.min(i, samples.length - 1)].cloneNode(true); setParagraph(p, line); return p; });
    samples.forEach((p) => p.remove()); next.forEach((p) => box.appendChild(p));
  }
  const rowHeight = (row, height) => kids(row, 'tc').forEach((c) => kids(c, 'cellSz')[0].setAttribute('height', String(height)));
  const span = (cell, count, height) => { kids(cell, 'cellSpan')[0].setAttribute('rowSpan', String(count)); kids(cell, 'cellSz')[0].setAttribute('height', String(height)); };
  function settle(table) {
    const rows = kids(table, 'tr'); let height = 0;
    rows.forEach((row, i) => {
      kids(row, 'tc').forEach((c) => kids(c, 'cellAddr')[0].setAttribute('rowAddr', String(i)));
      const single = kids(row, 'tc').filter((c) => kids(c, 'cellSpan')[0].getAttribute('rowSpan') === '1').map((c) => Number(kids(c, 'cellSz')[0].getAttribute('height')));
      if (single.length) height += Math.min(...single);
    });
    table.setAttribute('rowCnt', String(rows.length)); kids(table, 'sz')[0].setAttribute('height', String(height));
    return height;
  }

  async function build(model, tools) {
    const { zip, xml, header, manifest } = tools, root = xml.documentElement;
    const block = (marker) => { const p = [...root.children].find((e) => text(e).includes(`{{${marker}}}`)); if (!p) throw new Error(`한글 서식에서 ${marker} 자리를 찾지 못했습니다.`); return p; };
    const replace = (node, values) => { for (const t of all(node, 't')) for (const [k, v] of Object.entries(values)) if (t.textContent.includes(`{{${k}}}`)) t.textContent = t.textContent.replaceAll(`{{${k}}}`, String(v ?? '')); };
    let tableId = 1990000000, photoCount = 0;
    const freshTable = (p) => { all(p, 'tbl').forEach((t) => t.setAttribute('id', String(++tableId))); return p; };
    // gap: 항목 사이에 서식의 빈 줄을 넣을지
    function bullets(marker, value, limit, first, rest, gap) {
      const sample = block(marker), blank = gap === null ? null : sample.nextElementSibling;
      const list = items(value); if (!list.length) list.push('');
      const put = (line) => { const p = sample.cloneNode(true); setParagraph(p, line); root.insertBefore(p, sample); };
      list.forEach((item, i) => { wrap(item, limit, first, rest).forEach(put); if (blank && gap && i < list.length - 1) root.insertBefore(blank.cloneNode(true), sample); });
      sample.remove();
    }

    // 사진은 2025년 파일처럼 칸 배경으로 넣는다.
    const fills = all(header, 'borderFills')[0];
    const sampleFill = kids(fills, 'borderFill').find((f) => all(f, 'img').some((e) => e.getAttribute('binaryItemIDRef') === 'placeholder'));
    let fillId = Math.max(...kids(fills, 'borderFill').map((f) => Number(f.getAttribute('id'))));
    async function photo(cell, file, emptyFill) {
      if (!file) { cell.setAttribute('borderFillIDRef', emptyFill); return; }
      const size = kids(cell, 'cellSz')[0], ratio = Number(size.getAttribute('width')) / Number(size.getAttribute('height'));
      const blob = await coverJpeg(file, ratio); if (!blob) throw new Error('사진을 읽지 못했습니다.');
      const id = `photo${++photoCount}`; zip.file(`BinData/${id}.jpg`, blob);
      const item = manifest.createElementNS('http://www.idpf.org/2007/opf/', 'opf:item');
      for (const [k, v] of Object.entries({ id, href: `BinData/${id}.jpg`, 'media-type': 'image/jpg', isEmbeded: '1' })) item.setAttribute(k, v);
      all(manifest, 'manifest')[0].appendChild(item);
      const fill = sampleFill.cloneNode(true); fill.setAttribute('id', String(++fillId)); all(fill, 'img')[0].setAttribute('binaryItemIDRef', id); fills.appendChild(fill);
      cell.setAttribute('borderFillIDRef', String(fillId));
    }
    function finishFills() {
      kids(sampleFill, 'fillBrush').forEach((e) => e.remove());
      fills.setAttribute('itemCnt', String(kids(fills, 'borderFill').length));
    }

    const { totals, spent, prior, year } = model;
    const percent = (now, before) => before ? `(${((now - before) / before * 100).toFixed(1).replace(/\.0$/, '')}%)` : '';
    const rate = model.budget ? spent / model.budget * 100 : 0;
    const won = model.family ? '원' : '';
    const rateText = rate ? `(${rate.toFixed(1).replace(/\.0$/, '')}%)` : '';
    const dropRate = (cell) => { if (!rate) fillCell(cell, ['']); };
    if (!prior) { const start = block('PRIOR_YEAR'), table = start.nextElementSibling; table.nextElementSibling.remove(); table.remove(); start.remove(); }

    bullets('GOAL', model.goal, 72, '    - ', '      ', null);
    if (model.family) await family(); else await professional();
    replace(root, {
      YEAR: year, PROGRAM: model.program, PERIOD: `${year}. 1. ~ 12.`, GROUPS: model.groupsText, BUDGET: model.budget ? `${fmt(model.budget / 1000)}천원` : '', RATE: rateText,
      ...(prior ? { PRIOR_YEAR: year - 1, PRIOR_GROUPS: `${prior.groups}단체`, PRIOR_COUNT: `${prior.activities}회`, PRIOR_VOL: `${fmt(prior.volunteer)}명`, PRIOR_TARGET: `${fmt(prior.target)}명`, PRIOR_SPENT: `${fmt(prior.spent)}원`,
        CURRENT_GROUPS: `${totals.groups}단체`, CURRENT_COUNT: `${totals.activities}회${percent(totals.activities, prior.activities)}`, CURRENT_VOL: `${fmt(totals.volunteer)}명${percent(totals.volunteer, prior.volunteer)}`, CURRENT_TARGET: `${fmt(totals.target)}명${percent(totals.target, prior.target)}`, CURRENT_SPENT: `${fmt(spent)}${won}${percent(spent, prior.spent)}` } : {})
    });
    finishFills();
    const left = text(root).match(/\{\{\w+\}\}/); if (left) throw new Error(`한글 서식의 ${left[0]} 자리를 채우지 못했습니다.`);

    async function professional() {
      const table = all(block('ROW_NO'), 'tbl')[0], rows = kids(table, 'tr'), [first, middle, last] = rows.slice(3);
      const budgetFills = [6, 7].map((col) => cellAt(first, col)), count = model.sections.length, HEIGHT = 2700;
      const groupFill = { mid: cellAt(first, 1).getAttribute('borderFillIDRef'), end: cellAt(last, 1).getAttribute('borderFillIDRef') };
      dropRate(budgetFills[1]);
      model.sections.forEach((s, i) => {
        const row = (i === 0 ? first : i === count - 1 ? last : middle).cloneNode(true), start = i === 0 || model.sections[i - 1].group !== s.group;
        const values = { 0: [String(i + 1)], 1: proLines(s.group), 2: [s.program, `(${s.note})`], 3: [`${s.activities}회`], 4: [`${fmt(s.volunteer)}명`], 5: [s.targetKnown ? `${fmt(s.target)}명` : '-'] };
        for (const [col, value] of Object.entries(values)) fillCell(cellAt(row, col), value);
        rowHeight(row, HEIGHT);
        const size = model.sections.filter((other) => other.group === s.group).length;
        if (start) { const cell = cellAt(row, 1); span(cell, size, HEIGHT * size); cell.setAttribute('borderFillIDRef', i + size === count && count > 1 ? groupFill.end : groupFill.mid); } else cellAt(row, 1).remove();
        if (i === 0) for (const col of [6, 7]) span(cellAt(row, col), count, HEIGHT * count);
        table.appendChild(row);
      });
      [first, middle, last].forEach((row) => row.remove()); settle(table);
      replace(root, { TOTAL_COUNT: `${totals.activities}회`, TOTAL_VOL: `${fmt(totals.volunteer)}명`, TOTAL_TARGET: `${fmt(totals.target)}명`, TOTAL_SPENT: fmt(spent) });
      if (prior) block('PRIOR_YEAR').setAttribute('pageBreak', '1');
      bullets('ACHIEVEMENT', model.achievement, 72, '  ○ ', '     ', true);
      bullets('CHALLENGE', model.challenge, 72, '  ○ ', '     ', false);
      bullets('FUTURE', model.future, 72, '  ○ ', '     ', null);

      const title = block('PHOTO_TITLE'), sheet = title.nextElementSibling, campTitle = block('CAMP_TITLE'), campGroup = block('CAMP_GROUP'), heading = title.previousElementSibling;
      const add = (node) => { root.insertBefore(node, title); return node; };
      const titled = (sample, value, pageBreak) => { const p = sample.cloneNode(true); setParagraph(p, value); p.setAttribute('pageBreak', pageBreak ? '1' : '0'); return add(p); };
      async function photos(s, files) {
        const p = freshTable(sheet.cloneNode(true)), t = all(p, 'tbl')[0], r = kids(t, 'tr'), pairs = Math.ceil(files.length / 2);
        const dates = [...new Set(s.rows.map((row) => row.date ? `${row.date.getMonth() + 1}.${row.date.getDate()}` : '').filter(Boolean))], lines = [];
        for (let at = 0; at < dates.length; at += 12) lines.push(`${at ? '       ' : '  ▶ 활동일: '}${dates.slice(at, at + 12).join('/ ')}${at + 12 < dates.length ? '/' : ''}`);
        fillCell(cellAt(r[0], 0), [...lines, ...wrap(s.description, 72, '  ▶ 내용: ', '       ')]);
        for (let i = 0; i < 4; i++) {
          const row = r[2 + i * 2];
          if (i >= pairs) { row.remove(); r[1 + i * 2].remove(); continue; }
          const plain = cellAt(row, 2).getAttribute('borderFillIDRef');
          await photo(cellAt(row, 1), files[i * 2], plain); await photo(cellAt(row, 3), files[i * 2 + 1], plain);
        }
        settle(t); add(p); return pairs;
      }
      const chunks = (files) => Array.from({ length: Math.ceil(files.length / 8) }, (_, i) => files.slice(i * 8, i * 8 + 8));
      let started = false, used = 0;
      for (const s of model.sections.filter((x) => !x.camp && x.files.length)) for (const files of chunks(s.files)) { titled(title, `󰏅 ${s.title}`, started); started = true; await photos(s, files); }
      const camps = model.sections.filter((x) => x.camp && x.files.length);
      camps.forEach((s, i) => { s.first = i === 0; });
      for (const s of camps) for (const files of chunks(s.files)) {
        const pairs = Math.ceil(files.length / 2), full = used + pairs > 4;
        if (s.first && !used) titled(campTitle, `󰏅 거점캠프 통합 활동${campName(s.rows) ? ` ‘${campName(s.rows)}’` : ''} 지원`, started);
        titled(campGroup, `  ○ ${s.title}`, full); used = full ? pairs : used + pairs; started = true;
        await photos(s, files);
      }
      [title, sheet, campTitle, campGroup].forEach((e) => e.remove());
      if (started) heading.setAttribute('pageBreak', '1'); else heading.remove();
    }

    async function family() {
      const programs = items(model.summary), summaryRow = kids(all(block('F_PERIOD'), 'tbl')[0], 'tr')[2];
      // 이 칸의 줄표와 들여쓰기는 서식이 넣는다. 높이만 줄 수에 맞춘다.
      const lineCount = programs.reduce((n, name) => n + Math.ceil(width(name) / 22), 0);
      fillCell(cellAt(summaryRow, 5), programs); if (prior && lineCount > 8) block('PRIOR_YEAR').setAttribute('pageBreak', '1'); dropRate(cellAt(summaryRow, 7));
      rowHeight(summaryRow, Math.max(4500, 1481 * lineCount)); settle(all(block('F_PERIOD'), 'tbl')[0]);
      const homes = model.groups.reduce((n, g) => n + g.households, 0);
      replace(root, { F_PERIOD: `${year}. 1.~12.`, F_GROUP_COUNT: totals.groups, F_VOL: fmt(totals.volunteer), F_TARGET: fmt(totals.target), F_COUNT: totals.activities, F_SPENT: fmt(spent), F_TOTAL_VOL: homes ? fmt(totals.volunteer) : `${fmt(totals.volunteer)}명`, F_TOTAL_HOUSEHOLDS: homes ? `(${fmt(homes)}가정)` : '', F_TOTAL_TARGET: `${fmt(totals.target)}명`, F_TOTAL_COUNT: `총 ${totals.activities}회 활동`, F_TOTAL_SPENT: `${fmt(spent)}원` });

      const groupBlock = block('G_NAME'), table = all(groupBlock, 'tbl')[0], samples = kids(table, 'tr').slice(3), n = model.groups.length;
      if (!homes) { const box = kids(cellAt(kids(table, 'tr')[2], 1), 'subList')[0]; kids(box, 'p')[1]?.remove(); }
      model.groups.forEach((g, i) => {
        const row = samples[i === n - 1 ? 2 : i ? 1 : 0].cloneNode(true), list = items(g.programs).flatMap((s) => wrap(s, 31, '· ', '  '));
        fillCell(cellAt(row, 0), familyLines(g.name)); fillCell(cellAt(row, 1), [`${fmt(g.volunteer)}명`, ...(g.households ? [`(${fmt(g.households)}가정)`] : [])]);
        fillCell(cellAt(row, 2), [g.target ? `${fmt(g.target)}명` : '-']); fillCell(cellAt(row, 3), list); fillCell(cellAt(row, 4), [g.spent ? `${fmt(g.spent)}원` : '-']);
        rowHeight(row, Math.max(4652, 1760 * list.length)); table.appendChild(row);
      });
      samples.forEach((row) => row.remove());
      const tableHeight = settle(table);
      const heading = groupBlock.previousElementSibling; heading.setAttribute('pageBreak', '1');

      // 주요 활동 내용 표는 쪽이 넘칠 것 같으면 다음 쪽에서 머리줄부터 다시 시작한다.
      const page = all(root, 'pagePr')[0], margin = all(page, 'margin')[0];
      const body = Number(page.getAttribute('height')) - ['top', 'bottom', 'header', 'footer'].reduce((sum, key) => sum + Number(margin.getAttribute(key) || 0), 0);
      const activityBlock = block('A_NAME'), rowSamples = kids(all(activityBlock, 'tbl')[0], 'tr').slice(1);
      const entries = model.groups.map((g) => {
        const raw = String(g.activity || '').split(/\r?\n/).map(squash).filter(Boolean), main = raw.find((s) => /^○?\s*주요\s*활동\s*:/.test(s));
        const details = raw.filter((s) => s !== main && !/^○?\s*내용\s*:?$/.test(s)).map((s) => s.replace(/^[○◯•·-]\s*/, ''));
        const list = [` ○ 주요활동: ${main ? main.replace(/^.*?:\s*/, '') : details[0] || ''}`, ' ○ 내용', ...details.flatMap((s) => wrap(s, 65, '   - ', '     '))];
        return { g, list, height: 1000 + 1850 * list.length };
      });
      const parts = []; let left = body - tableHeight - 7500 - 2514;
      if (entries[0].height > left) { heading.nextElementSibling.nextElementSibling.nextElementSibling.setAttribute('pageBreak', '1'); left = body - 4700; }
      for (const e of entries) { if (!parts.length || (e.height > left && parts.at(-1).length)) { if (parts.length) left = body - 2514; parts.push([]); } parts.at(-1).push(e); left -= e.height; }
      parts.forEach((part, k) => {
        const p = freshTable(activityBlock.cloneNode(true)), t = all(p, 'tbl')[0]; kids(t, 'tr').slice(1).forEach((row) => row.remove());
        part.forEach((e, i) => { const row = rowSamples[i === part.length - 1 ? 2 : i ? 1 : 0].cloneNode(true); fillCell(cellAt(row, 0), familyLines(e.g.name)); fillCell(cellAt(row, 1), e.list); rowHeight(row, e.height); t.appendChild(row); });
        settle(t); if (k) p.setAttribute('pageBreak', '1'); root.insertBefore(p, activityBlock);
      });
      activityBlock.remove();
      bullets('EVALUATION', model.groups.map((g) => items(g.evaluation).join(' ')).join('\n'), 74, ' ○ ', '    ', true);
      bullets('OVERALL', model.overall, 74, ' ○ ', '    ', true);

      const title = block('PHOTO_TITLE'), sheet = title.nextElementSibling, photoHeading = title.previousElementSibling; let started = false;
      for (const g of model.groups) {
        const pairs = g.sections.flatMap((s) => Array.from({ length: Math.ceil(s.files.length / 2) }, (_, i) => ({ label: s.description, files: s.files.slice(i * 2, i * 2 + 2) })));
        for (let at = 0; at < pairs.length; at += 5) {
          const part = pairs.slice(at, at + 5), name = title.cloneNode(true); setParagraph(name, `󰏅 ${familyLines(g.name).join('')}`); name.setAttribute('pageBreak', started ? '1' : '0'); root.insertBefore(name, title); started = true;
          const p = freshTable(sheet.cloneNode(true)), t = all(p, 'tbl')[0], [label, body1, label2, bodyLast] = kids(t, 'tr'); [label, body1, label2, bodyLast].forEach((row) => row.remove());
          for (const [i, pair] of part.entries()) {
            const head = (i ? label2 : label).cloneNode(true), row = (i === part.length - 1 ? bodyLast : body1).cloneNode(true);
            fillCell(cellAt(head, 0), wrap(pair.label, 74, '  ▶ 내용: ', '       ')); rowHeight(head, 3000); rowHeight(row, part.length === 5 ? 10000 : 12300);
            const plain = cellAt(row, 2).getAttribute('borderFillIDRef');
            await photo(cellAt(row, 1), pair.files[0], plain); await photo(cellAt(row, 3), pair.files[1], plain);
            t.append(head, row);
          }
          settle(t); root.insertBefore(p, title);
        }
      }
      title.remove(); sheet.remove();
      if (started) photoHeading.setAttribute('pageBreak', '1'); else photoHeading.remove();
    }
  }
  // 칸에 꽉 차게 자른다. 사람이 위쪽에 있는 사진이 많아 위쪽을 조금 더 남긴다.
  async function coverJpeg(file, ratio) {
    const image = await createImageBitmap(file), w = 960, h = Math.round(w / ratio), canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const scale = Math.max(w / image.width, h / image.height), iw = image.width * scale, ih = image.height * scale, ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); ctx.imageSmoothingQuality = 'high'; ctx.drawImage(image, (w - iw) / 2, (h - ih) * .4, iw, ih); image.close();
    return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', .88));
  }
  return { sections, familyShort, familyLines, sectionNote, photoNote, familyPrograms, familyActivity, familyEvaluation, familySummary, overall, build };
})();
