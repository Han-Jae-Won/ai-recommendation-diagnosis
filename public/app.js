'use strict';

const form = document.getElementById('search-form');
const input = document.getElementById('query');
const vsInput = document.getElementById('query-vs');
const compareToggle = document.getElementById('compare-toggle');
const vsWrap = document.getElementById('vs-wrap');
const submitButton = document.getElementById('submit-button');
const statusBox = document.getElementById('status');
const resultBox = document.getElementById('result');
const sourceLine = document.getElementById('source-line');
const recentBox = document.getElementById('recent');
const pageParams = new URLSearchParams(location.search);
let lastData = null;

function escapeHtml(text) {
  return String(text ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}
function showStatus(html) { statusBox.innerHTML = html; statusBox.hidden = false; resultBox.hidden = true; }
function skeleton(brand) {
  showStatus(`<p class="loading-note" role="status">AI들이 “${escapeHtml(brand)}”을(를) 얼마나 추천하는지 확인하고 있어요…</p>
    <div class="skeleton" aria-hidden="true"><span></span><span></span><span></span><span></span></div>`);
}
function showError(message, retry) {
  showStatus(`<p>${escapeHtml(message)}</p><button type="button" class="retry" id="retry-button">다시 시도</button>`);
  document.getElementById('retry-button').addEventListener('click', retry);
}
async function fetchDiagnosis(query) {
  let response;
  try {
    response = await fetch(`/api/diagnose?q=${encodeURIComponent(query)}`, {
      signal: AbortSignal.timeout(40000),
    });
  } catch (e) {
    throw new Error(
      e && (e.name === 'TimeoutError' || e.name === 'AbortError')
        ? '응답이 오래 걸려요. 연결을 확인하고 다시 시도해 주세요.'
        : '연결이 원활하지 않아요. 잠시 뒤 다시 시도해 주세요.',
    );
  }
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new Error((data && data.error) || '진단을 불러오지 못했어요.');
  return data;
}
async function diagnose(brand, vs) {
  const query = brand.trim(); if (!query) return;
  const rival = (vs || '').trim();
  if (query.length < 2 || (rival && rival.length < 2)) {
    showError('브랜드명을 두 글자 이상 넣어 주세요.', () => input.focus());
    return;
  }
  input.value = query; if (rival) { vsInput.value = rival; vsWrap.hidden = false; compareToggle.checked = true; }
  submitButton.disabled = true; skeleton(rival ? `${query} vs ${rival}` : query);
  const loadingMessages = [
    [2500, 'AI마다 답이 어떻게 다른지 모으고 있어요…'],
    [5000, '빠진 질문과 함께 나오는 가게까지 확인하고 있어요…'],
    [8000, '확인한 자료를 모으는 중이에요. 조금만 기다려 주세요…'],
  ];
  const slowTimers = loadingMessages.map(([delay, message]) => setTimeout(() => {
    const note = statusBox.querySelector('.loading-note');
    if (note) note.textContent = message;
  }, delay));
  try {
    const [data, rivalData] = await Promise.all([
      fetchDiagnosis(query),
      rival ? fetchDiagnosis(rival).catch((e) => ({ found: false, query: rival, error: e.message })) : Promise.resolve(null)]);
    lastData = { data, rivalData };
    if (data.found) rememberRecent(data.brand);
    if (rivalData && rivalData.found) rememberRecent(rivalData.brand);
    render(data, rivalData);
    const p = new URLSearchParams({ q: query }); if (rival) p.set('vs', rival);
    history.replaceState(null, '', `?${p}`);
  } catch (e) {
    showError(e.message || '연결이 원활하지 않아요. 잠시 뒤 다시 시도해 주세요.', () => diagnose(query, rival));
  } finally { slowTimers.forEach(clearTimeout); submitButton.disabled = false; }
}

function loadRecent() {
  try {
    const items = JSON.parse(localStorage.getItem('recent-diagnoses') || '[]');
    return Array.isArray(items) ? items.filter((x) => typeof x === 'string').slice(0, 5) : [];
  } catch { return []; }
}
function renderRecent() {
  const items = loadRecent();
  if (!recentBox || !items.length) { if (recentBox) recentBox.hidden = true; return; }
  recentBox.hidden = false;
  recentBox.innerHTML = `<span>최근 진단</span>${items.map((name) =>
    `<button type="button" class="chip recent-chip" data-recent="${escapeHtml(name)}">${escapeHtml(name)}</button>`).join('')}`;
  recentBox.querySelectorAll('[data-recent]').forEach((button) => {
    button.addEventListener('click', () => diagnose(button.dataset.recent, ''));
  });
}
function rememberRecent(name) {
  if (!name) return;
  try {
    const items = [name, ...loadRecent().filter((x) => x !== name)].slice(0, 5);
    localStorage.setItem('recent-diagnoses', JSON.stringify(items));
  } catch { /* 저장 실패 시 무시 */ }
  renderRecent();
}
function personaOf(data) {
  const missing = data.questionInsight ? data.questionInsight.missingCount : null;
  if (data.grade.level === 'green' && missing === 0) return 'AI 단골 추천';
  if (data.grade.level === 'green') return '강하지만 빈틈 있는 추천';
  if (data.grade.level === 'yellow') return '숨은 강자 후보';
  return '아직 그림자 속 가게';
}

function trafficLight(level) {
  const on = (n) => (level === n ? ` class="on-${n}"` : '');
  return `<div class="traffic" aria-hidden="true"><span${on('red')}></span><span${on('yellow')}></span><span${on('green')}></span></div>`;
}
function deltaHtml(delta) {
  if (delta == null) return '';
  if (delta > 0) return `<span class="delta-up">▲ 전주보다 ${delta}계단 상승</span>`;
  if (delta < 0) return `<span class="delta-down">▼ 전주보다 ${Math.abs(delta)}계단 하락</span>`;
  return '<span class="delta-flat">— 전주와 같음</span>';
}
function weekLabel(weekStart) {
  const m = String(weekStart || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${Number(m[2])}월 ${Number(m[3])}일` : String(weekStart || '');
}
function trendSection(data) {
  const trend = (data.trend || []).filter((p) => p && p.rank);
  if (trend.length < 2) return '';
  const category = data.trendCategory || '대표 같은 종류';
  const firstWeek = weekLabel(trend[0].weekStart);
  const lastWeek = weekLabel(trend[trend.length - 1].weekStart);
  const period = firstWeek && lastWeek ? `${firstWeek} 주부터 ${lastWeek} 주까지` : `최근 ${trend.length}주`;
  // 순위가 계속 같으면 점과 라벨만 반복되는 그래프 대신 한 줄 문장으로 알려 준다.
  if (trend.every((p) => p.rank === trend[0].rank)) {
    const rank = trend[0].rank;
    const verb = rank === 1 ? '지키고 있어요' : '머물러 있어요';
    return `<div class="trend-flat"><strong>${escapeHtml(category)}에서 최근 ${trend.length}주 내내 ${rank}위를 ${verb}.</strong>
      <span>${escapeHtml(period)} 매주 측정했는데 순위가 변하지 않았어요.</span></div>`;
  }
  const w = 640, h = 140, padX = 40, top = 32, bottom = 36;
  const ranks = trend.map((p) => p.rank);
  const min = Math.min(...ranks), span = Math.max(Math.max(...ranks) - min, 1);
  const x = (i) => padX + (i * (w - padX * 2)) / (trend.length - 1);
  const y = (r) => top + ((r - min) / span) * (h - top - bottom);
  let prevLabel = null;
  const dots = trend.map((p, i) => {
    const px = x(i), py = y(p.rank);
    // 기본은 점 위, 위쪽에 붙으면 점 아래. 앞 라벨과 가까우면 반대쪽으로 비켜 겹침을 피한다.
    let labelY = py < top + 14 ? py + 24 : py - 12;
    if (prevLabel && px - prevLabel.x < 72 && Math.abs(labelY - prevLabel.y) < 20) {
      labelY = labelY < py ? py + 24 : py - 12;
    }
    prevLabel = { x: px, y: labelY };
    const anchor = i === 0 ? 'start' : i === trend.length - 1 ? 'end' : 'middle';
    const labelX = i === 0 ? px - 6 : i === trend.length - 1 ? px + 6 : px;
    return `<circle cx="${px}" cy="${py}" r="5" fill="#0f6b4f"></circle>
     <text x="${labelX}" y="${labelY}" text-anchor="${anchor}" font-size="13" font-weight="700" fill="#17202b">${p.rank}위</text>
     <text x="${labelX}" y="${h - 8}" text-anchor="${anchor}" font-size="12" fill="#5b6a7a">${escapeHtml(weekLabel(p.weekStart))} 주</text>`;
  }).join('');
  const summary = trend.map((p) => `${weekLabel(p.weekStart)} 주 ${p.rank}위`).join(', ');
  return `<div class="trend"><svg viewBox="0 0 ${w} ${h}" role="img" aria-label="${escapeHtml(category)} 순위 추이: ${escapeHtml(summary)}"><polyline points="${trend.map((p, i) => `${x(i)},${y(p.rank)}`).join(' ')}" fill="none" stroke="#0f6b4f" stroke-width="3" stroke-linejoin="round"></polyline>${dots}</svg></div>
    <p class="trend-caption">${escapeHtml(category)} 순위 추이예요 (${escapeHtml(period)}). 위로 갈수록 순위가 높아요.</p>`;
}
function lastVisitNote(data) {
  try {
    const key = `diag:${data.brand}`;
    const prev = JSON.parse(localStorage.getItem(key) || 'null');
    const best = (data.categories || []).filter((c) => c.rank).sort((a, b) => a.rank - b.rank)[0];
    const now = { weekStart: data.weekStart, inclusionRate: data.inclusionRate, bestRank: best ? best.rank : null, at: Date.now() };
    localStorage.setItem(key, JSON.stringify(now));
    if (!prev || prev.weekStart === data.weekStart) return '';
    const parts = [];
    if (prev.bestRank && now.bestRank && prev.bestRank !== now.bestRank)
      parts.push(`가장 좋은 순위가 ${prev.bestRank}위에서 ${now.bestRank}위로 ${now.bestRank < prev.bestRank ? '올랐어요' : '내려갔어요'}`);
    const diff = Math.round((now.inclusionRate - prev.inclusionRate) * 100);
    if (diff !== 0) parts.push(`나온 비율이 ${diff > 0 ? '+' : ''}${diff}%p 변했어요`);
    return parts.length ? `<p class="visit-note">지난 진단(${escapeHtml(weekLabel(prev.weekStart))} 주)과 비교하면 ${parts.join(', ')}.</p>` : '';
  } catch { return ''; }
}
function headCard(data) {
  const pct = Math.round((data.inclusionRate || 0) * 100);
  const snap = snapshotOf(data);
  const ringPct = Math.max(0, Math.min(pct, 100));
  const kpis = [
    ['나온 비율', `${pct}%`, `답변 ${data.mentions4w}/${data.trials4w}개`],
    ['가장 좋은 순위', snap.bestRank ? `${snap.bestRank}위` : '없음', snap.bestCategory || '순위 정보 없음'],
    ['안 나오는 질문', snap.missingCount == null ? '확인 중' : `${snap.missingCount}개`, snap.missingCount ? '먼저 채울 주제' : '빠진 질문 없음'],
    ['잘 안 나오는 AI', snap.weakestAi ? snap.weakestAi.label : '없음', snap.weakestAi ? `${Math.round(snap.weakestAi.rate * 100)}% 등장` : '비교 정보 없음'],
  ].map(([label, value, note]) => `<div class="kpi"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong><small>${escapeHtml(note)}</small></div>`).join('');
  return `<article class="card head-card grade-card-${data.grade.level}"><div class="diagnosis-head">
    <div class="score-ring" style="--score:${ringPct}" role="img" aria-label="나온 비율 ${pct}%"><strong>${pct}%</strong><span>나온 비율</span></div>
    <div class="head-main">
    <p class="persona-badge">${escapeHtml(personaOf(data))}</p>
    <h2 class="brand-name">${escapeHtml(data.brand)} 진단서</h2>
    <p class="grade-label grade-${data.grade.level}"><span class="grade-dot" aria-hidden="true"></span>${escapeHtml(data.grade.label)}</p>
    <p class="headline">${escapeHtml(data.headline || '')}</p>
    <p class="head-note">최근 4주 AI 답변 ${data.trials4w}개 중 ${data.mentions4w}개에 등장했어요 · ${deltaHtml(data.rankDelta)}</p>
    ${data.weekStart ? `<p class="head-note">확인한 주: ${escapeHtml(weekLabel(data.weekStart))} 주</p>` : ''}
    ${lastVisitNote(data)}
    ${data.measuringWeekStart ? `<p class="head-note">${escapeHtml(weekLabel(data.measuringWeekStart))} 주는 지금 측정 중이에요. 끝나면 다시 진단해 변화를 볼 수 있어요.</p>` : data.nextWeekStart ? `<p class="head-note">다음 확인은 ${escapeHtml(weekLabel(data.nextWeekStart))} 주예요. 그때 다시 진단하면 변화를 볼 수 있어요.</p>` : ''}
  </div></div><div class="kpi-grid">${kpis}</div></article>`;
}

// 할 일을 고친 뒤 다음 주에 변화를 재는 기록.
// 기준 진단과 했는지 체크를 이 브라우저에 저장해, 새 확인한 주가 오면 같은 숫자로 비교한다.
function snapshotOf(data) {
  const best = (data.categories || []).filter((c) => c.rank).sort((a, b) => a.rank - b.rank)[0];
  const sufficient = (data.aiMentions || []).filter((a) => a.trials >= 10);
  const weakPool = sufficient.length ? sufficient : (data.aiMentions || []);
  const weakest = weakPool.slice().sort((a, b) => a.rate - b.rate || b.trials - a.trials)[0];
  return {
    weekStart: data.weekStart || '',
    inclusionRate: data.inclusionRate || 0,
    bestRank: best ? best.rank : null,
    bestCategory: best ? best.name : '',
    missingCount: data.questionInsight ? data.questionInsight.missingCount : null,
    weakestAi: weakest ? { label: weakest.label, rate: weakest.rate } : null,
  };
}
function planKey(brand) { return `action-plan:${brand}`; }
function loadPlan(brand) {
  try { return JSON.parse(localStorage.getItem(planKey(brand)) || 'null'); } catch { return null; }
}
function savePlan(plan) {
  try { localStorage.setItem(planKey(plan.brand), JSON.stringify(plan)); } catch { /* 저장 실패 시 화면만 유지 */ }
}
function metricLine(label, value) {
  return `<div class="effect-metric"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`;
}
function effectCard(data, prefix, anchorId = '') {
  const title = `${escapeHtml(prefix)}바꾼 뒤 변화`;
  const plan = loadPlan(data.brand);
  const now = snapshotOf(data);
  if (!plan || !plan.baseline) {
    return `<article class="card effect-card" ${anchorId ? `id="${anchorId}"` : ''}><h2>${title}</h2>
      <p class="card-help">먼저 할 일대로 고친 뒤 다음 주에 다시 진단하면, 나온 비율·순위·안 나오는 질문이 얼마나 달라졌는지 여기서 보여 줍니다.</p>
      <div class="effect-metrics">
        ${metricLine('지금 나온 비율', `${Math.round(now.inclusionRate * 100)}%`)}
        ${metricLine('가장 좋은 순위', now.bestRank ? `${now.bestCategory} ${now.bestRank}위` : '순위 없음')}
        ${metricLine('안 나오는 질문', now.missingCount == null ? '확인 중' : `${now.missingCount}개`)}
      </div>
      <button type="button" class="effect-button" data-plan-start="${escapeHtml(data.brand)}">이번 진단으로 변화 확인 시작하기</button>
      <p class="trend-caption">기준 숫자와 할 일 했는지 체크는 이 브라우저에만 저장돼요.</p></article>`;
  }

  const done = Array.isArray(plan.done) ? plan.done : [];
  const doneCount = done.filter(Boolean).length;
  const checklist = (plan.prescriptions || []).map((text, i) =>
    `<label class="plan-check"><input type="checkbox" data-plan-check="${escapeHtml(data.brand)}" data-plan-index="${i}" ${done[i] ? 'checked' : ''}><span>${escapeHtml(text)}</span></label>`).join('');
  const sameWeek = plan.baseline.weekStart && plan.baseline.weekStart === data.weekStart;
  let comparison = '';
  if (sameWeek) {
    comparison = `<p class="question-summary">기준은 ${escapeHtml(weekLabel(plan.baseline.weekStart))} 주 진단이에요. 할 일 ${doneCount}/${(plan.prescriptions || []).length}개를 실행했어요.${data.nextWeekStart ? ` ${escapeHtml(weekLabel(data.nextWeekStart))} 주 측정이 끝나면 변화가 여기 나타나요.` : ''}</p>`;
  } else {
    const base = plan.baseline;
    const inclusionDiff = Math.round((now.inclusionRate - base.inclusionRate) * 100);
    const missingDiff = now.missingCount != null && base.missingCount != null
      ? base.missingCount - now.missingCount : null;
    const rankText = base.bestRank && now.bestRank
      ? `${base.bestRank}위 → ${now.bestRank}위` : '비교할 순위 없음';
    const weakNow = base.weakestAi
      ? (data.aiMentions || []).find((a) => a.label === base.weakestAi.label) : null;
    const weakText = base.weakestAi && weakNow
      ? `${base.weakestAi.label} ${Math.round(base.weakestAi.rate * 100)}% → ${Math.round(weakNow.rate * 100)}%`
      : '비교할 AI 없음';
    const verdict = inclusionDiff > 0 || (missingDiff || 0) > 0
      ? '바꾼 뒤 변화가 숫자로 보이기 시작했어요.'
      : inclusionDiff < 0 || (missingDiff || 0) < 0
        ? '아직 효과보다 하락이 커요. 안 나오는 질문부터 다시 채워 보세요.'
        : '아직 숫자는 그대로예요. 할 일 실행을 마치고 다음 확인을 기다려 보세요.';
    comparison = `<p class="question-summary">${escapeHtml(weekLabel(base.weekStart))} 주 기준과 비교했어요. ${verdict}</p>
      <div class="effect-metrics">
        ${metricLine('나온 비율 변화', `${inclusionDiff > 0 ? '+' : ''}${inclusionDiff}%p`)}
        ${metricLine('가장 좋은 순위', rankText)}
        ${metricLine('안 나오는 질문', missingDiff == null ? '비교 불가' : missingDiff > 0 ? `${missingDiff}개 줄었어요` : missingDiff < 0 ? `${Math.abs(missingDiff)}개 늘었어요` : '그대로예요')}
        ${metricLine('잘 안 나왔던 AI', weakText)}
      </div>`;
  }
  return `<article class="card effect-card" ${anchorId ? `id="${anchorId}"` : ''}><h2>${title}</h2>
    <p class="card-help">할 일을 실행할 때마다 체크하세요. 다음 확인 주에 같은 브랜드를 다시 진단하면 기준 진단과 비교합니다.</p>
    ${comparison}
    <div class="plan-list">${checklist}</div>
    <button type="button" class="effect-button secondary" data-plan-reset="${escapeHtml(data.brand)}">새 기준으로 다시 시작하기</button></article>`;
}
function bindActionPlans(data, rivalData) {
  const all = [data, rivalData].filter((d) => d && d.found);
  const rerender = () => render(data, rivalData, { preserveScroll: true });
  document.querySelectorAll('[data-plan-start]').forEach((button) => {
    button.addEventListener('click', () => {
      const target = all.find((d) => d.brand === button.dataset.planStart);
      if (!target) return;
      savePlan({
        brand: target.brand,
        startedAt: new Date().toISOString(),
        baseline: snapshotOf(target),
        prescriptions: (target.prescriptions || []).map((p) => p.title),
        done: (target.prescriptions || []).map(() => false),
      });
      rerender();
    });
  });
  document.querySelectorAll('[data-plan-reset]').forEach((button) => {
    button.addEventListener('click', () => {
      try { localStorage.removeItem(planKey(button.dataset.planReset)); } catch { /* 무시 */ }
      rerender();
    });
  });
  document.querySelectorAll('[data-plan-check]').forEach((checkbox) => {
    checkbox.addEventListener('change', () => {
      const plan = loadPlan(checkbox.dataset.planCheck);
      if (!plan) return;
      plan.done = Array.isArray(plan.done) ? plan.done : [];
      plan.done[Number(checkbox.dataset.planIndex)] = checkbox.checked;
      savePlan(plan);
      rerender();
    });
  });
}

function detailCards(data, options = {}) {
  const prefix = options.brandPrefix ? `${data.brand} · ` : '';
  const anchor = options.anchorPrefix || 'main';
  const title = (text) => `${escapeHtml(prefix)}${text}`;
  const categories = (data.categories || []).slice(0, 8).map((c, i) =>
    `<div class="rank-row"><span>${escapeHtml(c.name || '같은 종류')}</span><span class="rank-value">${c.rank ?? '-'}위${c.total ? ` / ${c.total}개 중` : ''}${i === 0 ? ` · ${deltaHtml(data.rankDelta)}` : ''}</span></div>`).join('');
  const maxRate = Math.max(...(data.aiMentions || []).map((a) => a.rate || 0), 0.01);
  const aiBars = (data.aiMentions || []).slice(0, 8).map((a) =>
    `<div class="bar-row"><span class="bar-label">${escapeHtml(a.label)}${a.trials < 10 ? '<small>답이 적음</small>' : ''}</span><span class="bar-track"><span class="bar-fill${a.mentions === 0 ? ' zero' : ''}" style="display:block;width:${Math.max(((a.rate || 0) / maxRate) * 100, 2)}%"></span></span><span class="bar-value">${Math.round(a.rate * 100)}% · ${a.mentions}/${a.trials}개</span></div>`).join('');
  const missingQuestions = (data.missingQuestions || []).map((q) =>
    `<div class="question-row missing-question"><span class="badge badge-off">안 나옴</span><span>“${escapeHtml(q.text)}”${q.categoryName ? `<small>${escapeHtml(q.categoryName)} 질문</small>` : ''}</span></div>`).join('');
  const appearingQuestions = (data.topQuestions || []).slice(0, 3).map((q) =>
    `<div class="question-row"><span class="badge badge-on">등장</span><span>“${escapeHtml(q.text)}”</span><span class="rank-value">${q.inclusionRate != null ? `${Math.round(q.inclusionRate * 100)}%` : ''}${q.meanRank ? ` · 평균 ${Math.round(q.meanRank)}번째` : ''}</span></div>`).join('');
  const questionInsight = data.questionInsight;
  const questionSummary = questionInsight
    ? `<p class="question-summary">대표 같은 종류(${escapeHtml((questionInsight.categoryNames || []).join(' · '))}) 질문 ${questionInsight.totalQuestions}개 중 ${questionInsight.appearingCount}개에는 나왔고, ${questionInsight.missingCount}개에는 아직 안 나왔어요.</p>`
    : '';
  const questionCard = `<article class="card question-card" id="${anchor}-questions"><h2>${title('어떤 질문에서 빠지나요?')}</h2>
    <p class="card-help">사장님이 가장 먼저 채워야 할 주제예요. 대표 같은 종류의 실제 질문 중 최근 측정에서 ${escapeHtml(data.brand)} 등장 기록이 없는 질문을 먼저 보여 줍니다.</p>
    ${questionSummary}
    ${missingQuestions ? `<h3 class="question-subtitle">아직 안 나오는 질문</h3>${missingQuestions}` : questionInsight ? '<p class="empty-note">대표 같은 종류 질문에서는 빠진 질문이 없어요.</p>' : '<p class="empty-note">이번에는 안 나오는 질문을 따로 확인하지 못했어요.</p>'}
    ${appearingQuestions ? `<h3 class="question-subtitle">잘 나오는 질문</h3>${appearingQuestions}` : ''}
  </article>`;
  const regions = (data.regions || []).filter((r) => r.name).map((r) =>
    `<span class="tag"><strong>${escapeHtml(r.name)}</strong>${r.categoryName ? ` · ${escapeHtml(r.categoryName)}` : ''}${r.rank ? ` · ${r.rank}위` : ''}${r.weekStart ? ` <small>(${escapeHtml(weekLabel(r.weekStart))} 주)</small>` : ''}</span>`).join('');
  const rivals = (data.coMentions || []).map((c) => `<button type="button" class="tag rival-button" data-compare-base="${escapeHtml(data.brand)}" data-compare-rival="${escapeHtml(c.name)}" title="${escapeHtml(c.name)}와 나란히 비교하기"><strong>${escapeHtml(c.name)}</strong> · ${c.answers}회 함께 언급 <span>비교 ›</span></button>`).join('');
  const sources = (data.sources || []).map((s) => `<span class="tag"><strong>${escapeHtml(s.domain)}</strong> · ${s.answers}회 인용</span>`).join('');
  const mission = (data.prescriptions || [])[0]
    ? `<div class="mission"><span>이번 주 미션</span><strong>${escapeHtml(data.prescriptions[0].title)}</strong><small>하나만 먼저 끝내고 아래 바꾼 뒤 변화에서 체크해 보세요.</small></div>` : '';
  const rx = (data.prescriptions || []).map((p, i) =>
    `<div class="prescription"><span class="prescription-number">${i + 1}</span><div><h3>${escapeHtml(p.title)}</h3><p>${escapeHtml(p.body)}</p></div></div>`).join('');
  return `
    <article class="card" id="${anchor}-rank"><h2>${title('같은 종류 순위와 변화')}</h2><p class="card-help">같은 종류의 가게들 중에서 AI가 ${escapeHtml(data.brand)}을(를) 몇 번째로 꼽는지예요. 숫자가 작을수록 앞에 나와요.</p>${categories || '<p class="empty-note">순위 정보가 아직 없어요.</p>'}
      ${trendSection(data)}</article>
    ${questionCard}
    <article class="card"><h2>${title('지역 순위')}</h2><p class="card-help">지역 안에서만 따로 잰 순위예요. 전국 브랜드는 지역 순위가 따로 잡히지 않을 수 있어요.</p>${regions ? `<div class="tag-list">${regions}</div><p class="trend-caption">지역 단위 측정에서 잡힌 순위예요.</p>` : `<p class="empty-note">이번 측정에서는 ${escapeHtml(data.brand)}의 지역별 순위가 따로 잡히지 않았어요. 위의 전국 같은 종류 순위를 기준으로 보세요.</p>`}</article>
    <article class="card" id="${anchor}-ai"><h2>${title('AI마다 나온 횟수')}</h2><p class="card-help">AI마다 답이 달라요. 숫자는 나온 비율 · 언급된 답변/전체 답변 수예요. 답변 수가 적은 AI는 할 일 순위에서 뒤로 둬요.</p>
      ${data.aiContrast ? `<p class="contrast">${escapeHtml(data.aiContrast)}</p>` : ''}
      ${aiBars || '<p class="empty-note">AI별 언급 정보가 아직 없어요.</p>'}</article>
    <article class="card"><h2>${title('함께 언급되는 함께 나오는 가게')}</h2><p class="card-help">손님이 ${escapeHtml(data.brand)}와(과) 함께 저울질하는 가게들이에요. 이 가게들과 나란히 비교해 보세요.</p>${rivals ? `<div class="tag-list">${rivals}</div>` : '<p class="empty-note">함께 언급된 브랜드가 아직 없어요.</p>'}</article>
    <article class="card"><h2>${title('AI가 참고한 곳')}</h2><p class="card-help">AI는 이 사이트들을 보고 답해요. 여기에 ${escapeHtml(data.brand)} 정보가 정확한지 확인하세요.</p>${sources ? `<div class="tag-list">${sources}</div>` : '<p class="empty-note">인용된 출처가 아직 없어요.</p>'}</article>
    <article class="card prescription-card" id="${anchor}-prescription"><h2>${title('먼저 할 일')}</h2><p class="card-help">위 숫자들을 보고, 먼저 고칠 것 세 가지를 골랐어요. 1번부터 해 보세요.</p>${mission}${rx}</article>
    ${effectCard(data, prefix, `${anchor}-effect`)}`;
}
function detailSection(data, brandPrefix, anchorPrefix = 'main') {
  return `<section class="brand-details" aria-label="${escapeHtml(data.brand)} 자세히 보기">
    <h2 class="section-title">${escapeHtml(data.brand)} 자세히 보기</h2>
    ${detailCards(data, { brandPrefix, anchorPrefix })}
  </section>`;
}
function compareCard(a, b) {
  const row = (label, va, vb) => `<div class="vs-row"><span>${escapeHtml(va)}</span><span class="vs-label">${label}</span><span>${escapeHtml(vb)}</span></div>`;
  const best = (d) => { const c = (d.categories || []).filter((x) => x.rank).sort((x, y) => x.rank - y.rank)[0]; return c ? `${c.name} ${c.rank}위` : '순위 없음'; };
  const strongAi = (d) => {
    const all = d.aiMentions || [];
    const sufficient = all.filter((x) => x.trials >= 10);
    const pool = sufficient.length ? sufficient : all;
    const x = [...pool].sort((p, q) => q.rate - p.rate || q.trials - p.trials)[0];
    return x ? `${x.label} ${Math.round(x.rate * 100)}%` : '-';
  };
  const winner = a.inclusionRate === b.inclusionRate ? '나온 비율이 같아요.'
    : `${a.inclusionRate > b.inclusionRate ? a.brand : b.brand}이(가) AI 답변에 더 자주 나와요.`;
  return `<article class="card vs"><h2>나란히 비교</h2><p class="card-help">두 가게를 같은 기준으로 놓고 본 표예요. 나온 비율이 높을수록 AI 답에 자주 나와요.</p>
    <div class="vs-row vs-head"><span>${escapeHtml(a.brand)}</span><span class="vs-label">vs</span><span>${escapeHtml(b.brand)}</span></div>
    ${row('등급', a.grade.label, b.grade.label)}
    ${row('나온 비율', `${Math.round(a.inclusionRate * 100)}%`, `${Math.round(b.inclusionRate * 100)}%`)}
    ${row('가장 좋은 순위', best(a), best(b))}
    ${row('가장 강한 AI', strongAi(a), strongAi(b))}
    ${row('전주 대비', a.rankDelta > 0 ? `▲${a.rankDelta}` : a.rankDelta < 0 ? `▼${-a.rankDelta}` : '—', b.rankDelta > 0 ? `▲${b.rankDelta}` : b.rankDelta < 0 ? `▼${-b.rankDelta}` : '—')}
    <p class="contrast">${escapeHtml(winner)}</p></article>`;
}

function jumpNav(data, rivalData) {
  const row = (brand, anchor) => `<div class="jump-row"><strong>${escapeHtml(brand)}</strong>
    <button type="button" data-jump="one-page-report">한 장 리포트</button>
    <button type="button" data-jump="${anchor}-questions">안 나오는 질문</button>
    <button type="button" data-jump="${anchor}-ai">AI별</button>
    <button type="button" data-jump="${anchor}-prescription">먼저 할 일</button>
    <button type="button" data-jump="${anchor}-effect">바꾼 뒤 변화</button></div>`;
  return `<nav class="jump-nav" aria-label="진단 결과 바로가기">${row(data.brand, 'main')}${rivalData && rivalData.found ? row(rivalData.brand, 'rival') : ''}</nav>`;
}
function summaryText(data, rivalData) {
  const snap = snapshotOf(data);
  const lines = [
    `${data.brand} AI 추천 진단서`,
    `${personaOf(data)} · ${data.grade.label}`,
    `나온 비율 ${Math.round(data.inclusionRate * 100)}% · 가장 좋은 순위 ${snap.bestRank ? `${snap.bestCategory} ${snap.bestRank}위` : '없음'} · 안 나오는 질문 ${snap.missingCount == null ? '확인 중' : `${snap.missingCount}개`}`,
  ];
  if ((data.missingQuestions || [])[0]) lines.push(`먼저 채울 질문: “${data.missingQuestions[0].text}”`);
  if ((data.prescriptions || [])[0]) lines.push(`이번 주 미션: ${data.prescriptions[0].title}`);
  if (rivalData && rivalData.found) lines.push(`vs ${rivalData.brand}: 나온 비율 ${Math.round(rivalData.inclusionRate * 100)}%`);
  lines.push(`${data.weekStart ? `${weekLabel(data.weekStart)} 주 측정 · ` : ''}출처: GenRank.com`);
  lines.push(location.href);
  return lines.join('\n');
}


function onePageReport(data, rivalData) {
  const snap = snapshotOf(data);
  const missing = (data.missingQuestions || []).slice(0, 2);
  const actions = (data.prescriptions || []).slice(0, 3);
  return `<article class="card one-page-report" id="one-page-report">
    <div class="report-head"><div><p class="report-kicker">한 장 리포트</p>
      <h2>${escapeHtml(data.brand)} 결과 한눈에 보기</h2></div>
      <button type="button" class="report-print" id="print-report">인쇄·PDF 저장</button></div>
    <p class="report-conclusion"><strong>${escapeHtml(personaOf(data))}</strong> · ${escapeHtml(data.headline || data.grade.label)}</p>
    <div class="report-numbers">
      <div><span>AI 답에 나온 비율</span><strong>${Math.round(data.inclusionRate * 100)}%</strong></div>
      <div><span>가장 좋은 순위</span><strong>${snap.bestRank ? `${snap.bestRank}위` : '없음'}</strong></div>
      <div><span>안 나오는 질문</span><strong>${snap.missingCount == null ? '확인 중' : `${snap.missingCount}개`}</strong></div>
      <div><span>잘 안 나오는 AI</span><strong>${snap.weakestAi ? escapeHtml(snap.weakestAi.label) : '없음'}</strong></div>
    </div>
    <div class="report-columns">
      <section><h3>아직 안 나오는 질문</h3>${missing.length ? `<ul>${missing.map((q) => `<li>“${escapeHtml(q.text)}”</li>`).join('')}</ul>` : '<p>빠진 질문이 없어요.</p>'}</section>
      <section><h3>먼저 할 일 3가지</h3><ol>${actions.map((a) => `<li>${escapeHtml(a.title)}</li>`).join('')}</ol></section>
    </div>
    ${rivalData && rivalData.found ? `<p class="report-rival">${escapeHtml(rivalData.brand)}와 비교하면 나온 비율은 ${Math.round(data.inclusionRate * 100)}% 대 ${Math.round(rivalData.inclusionRate * 100)}%예요.</p>` : ''}
    <p class="report-foot">${data.weekStart ? `${escapeHtml(weekLabel(data.weekStart))} 주 확인 · ` : ''}${data.nextWeekStart ? `다음 확인은 ${escapeHtml(weekLabel(data.nextWeekStart))} 주 · ` : ''}출처: GenRank.com</p>
  </article>`;
}

function renderUnknown(data) {
  sourceLine.textContent = '출처: GenRank.com';
  resultBox.innerHTML = `<article class="card unknown"><p class="big" aria-hidden="true">🔍</p>
    <h2>아직 AI가 모르는 브랜드예요</h2>
    <p>“${escapeHtml(data.query)}”은(는) 최근 측정에서 AI 답변에 등장하지 않았어요. AI가 참고할 가게 소개와 후기가 웹에 쌓이면 다음 확인부터 잡힐 수 있어요.</p></article>
    <article class="card"><h2>먼저 할 일</h2><p class="card-help">위 숫자들을 보고, 먼저 고칠 것 세 가지를 골랐어요. 1번부터 해 보세요.</p>
    ${[['가게 소개 페이지를 만드세요', '이름, 위치, 대표 상품을 한 페이지에 정확히 적어 두면 AI가 인용할 재료가 생겨요.'],
       ['후기를 쌓으세요', 'AI는 후기와 블로그 글을 보고 추천해요. 손님 후기가 모이는 곳부터 챙기세요.'],
       ['다음 주에 다시 진단하세요', '순위는 매주 다시 측정돼요. 소개를 고친 뒤 변화를 확인하세요.']]
      .map(([t, b], i) => `<div class="prescription"><span class="prescription-number">${i + 1}</span><div><h3>${t}</h3><p>${b}</p></div></div>`).join('')}
    </article>
    <div class="share-row">
      <button type="button" id="again-unknown">다른 이름으로 다시 진단하기</button>
      <button type="button" id="example-unknown">잘 나오는 가게는 어떻게 보이는지 보기</button>
    </div>`;
  statusBox.hidden = true; resultBox.hidden = false;
  resultBox.scrollIntoView({ behavior: 'smooth', block: 'start' });
  document.getElementById('again-unknown').addEventListener('click', () => {
    input.value = ''; input.focus(); window.scrollTo({ top: 0, behavior: 'smooth' });
  });
  document.getElementById('example-unknown').addEventListener('click', () => diagnose('쿠팡', ''));
}
function render(data, rivalData, options = {}) {
  if (!data.found) { renderUnknown(data); return; }
  sourceLine.textContent = data.weekStart ? `${weekLabel(data.weekStart)} 주 측정 · 출처: GenRank.com` : '출처: GenRank.com';
  let html = headCard(data) + onePageReport(data, rivalData) + jumpNav(data, rivalData);
  if (rivalData && rivalData.found) {
    html += compareCard(data, rivalData) + headCard(rivalData);
    html += detailSection(data, true, 'main') + detailSection(rivalData, true, 'rival');
  } else {
    if (rivalData) html += `<article class="card"><h2>${escapeHtml(rivalData.query)}</h2><p class="empty-note">${rivalData.error ? escapeHtml(rivalData.error) : '아직 AI가 모르는 브랜드라 비교할 측정값이 없어요. 그 자체가 격차예요.'}</p></article>`;
    html += detailSection(data, false, 'main');
  }
  html += `<div class="share-row">
    <button type="button" id="share-image">진단서 이미지로 저장·공유</button>
    <button type="button" id="copy-summary">요약 복사</button>
    <button type="button" id="copy-link">진단 링크 복사</button>
    <button type="button" id="again">다른 가게 진단하기</button></div>
    <p class="trend-caption" style="text-align:center">함께 나오는 가게와 비교하려면 맨 위에서 “함께 나오는 가게와 나란히 비교하기”를 체크하세요.</p>`;
  resultBox.innerHTML = html;
  statusBox.hidden = true; resultBox.hidden = false;
  if (!options.preserveScroll) resultBox.scrollIntoView({ behavior: 'smooth', block: 'start' });
  bindActionPlans(data, rivalData);
  document.getElementById('print-report').addEventListener('click', () => window.print());
  document.querySelectorAll('[data-jump]').forEach((button) => {
    button.addEventListener('click', () => {
      const target = document.getElementById(button.dataset.jump);
      if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });
  document.querySelectorAll('[data-compare-rival]').forEach((button) => {
    button.addEventListener('click', () => diagnose(button.dataset.compareBase, button.dataset.compareRival));
  });
  document.getElementById('copy-summary').addEventListener('click', async (e) => {
    try { await navigator.clipboard.writeText(summaryText(data, rivalData)); e.target.textContent = '요약 복사됐어요'; }
    catch { e.target.textContent = '복사에 실패했어요'; }
  });
  document.getElementById('copy-link').addEventListener('click', async (e) => {
    try { await navigator.clipboard.writeText(location.href); e.target.textContent = '복사됐어요'; }
    catch { e.target.textContent = '주소창 링크를 복사해 주세요'; }
  });
  document.getElementById('share-image').addEventListener('click', () => downloadCard(data, rivalData));
  document.getElementById('again').addEventListener('click', () => {
    input.value = ''; input.focus(); window.scrollTo({ top: 0, behavior: 'smooth' });
  });
}
function downloadCard(data, rivalData) {
  const c = document.createElement('canvas'); c.width = 1080; c.height = 1350;
  const x = c.getContext('2d');
  x.fillStyle = '#f7f5f0'; x.fillRect(0, 0, 1080, 1350);
  x.fillStyle = '#17202b'; x.font = '700 44px sans-serif'; x.fillText('AI 추천 진단서', 72, 110);
  x.font = '800 76px sans-serif'; x.fillText(data.brand, 72, 215);
  const color = { green: '#1d9e6b', yellow: '#b57f00', red: '#d84a3a' }[data.grade.level];
  x.fillStyle = color; x.beginPath(); x.arc(110, 300, 34, 0, 7); x.fill();
  x.font = '800 58px sans-serif'; x.fillText(data.grade.label, 170, 320);
  x.fillStyle = '#17202b'; x.font = '400 40px sans-serif';
  const lines = [data.headline || '', `나온 비율 ${Math.round(data.inclusionRate * 100)}% · 최근 4주 ${data.mentions4w}회 언급`,
    data.aiContrast || '',
    rivalData && rivalData.found ? `vs ${rivalData.brand}: 나온 비율 ${Math.round(rivalData.inclusionRate * 100)}%` : ''];
  let yy = 440;
  for (const line of lines.filter(Boolean)) {
    let cur = '';
    for (const word of line.split(' ')) {
      if (x.measureText(cur + word).width > 900) { x.fillText(cur, 72, yy); yy += 58; cur = ''; }
      cur += word + ' ';
    }
    x.fillText(cur, 72, yy); yy += 84;
  }
  x.fillStyle = '#5b6a7a'; x.font = '400 34px sans-serif';
  x.fillText(`${data.weekStart ? `${weekLabel(data.weekStart)} 주 측정 · ` : ''}출처: GenRank.com`, 72, 1240);
  x.fillText(location.host, 72, 1295);
  c.toBlob(async (blob) => {
    const file = new File([blob], `${data.brand}-AI진단서.png`, { type: 'image/png' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: `${data.brand} AI 추천 진단서` }); return; } catch { /* 저장으로 전환 */ }
    }
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = file.name; a.click();
    URL.revokeObjectURL(a.href);
  }, 'image/png');
}
form.addEventListener('submit', (e) => { e.preventDefault(); diagnose(input.value, compareToggle.checked ? vsInput.value : ''); });
compareToggle.addEventListener('change', () => { vsWrap.hidden = !compareToggle.checked; if (compareToggle.checked) vsInput.focus(); });
document.querySelectorAll('[data-example]').forEach((b) => b.addEventListener('click', () => diagnose(b.dataset.example, '')));
document.querySelectorAll('[data-vs-example]').forEach((b) => b.addEventListener('click', () => {
  const [a, v] = b.dataset.vsExample.split('|'); diagnose(a, v);
}));
renderRecent();
if (pageParams.get('q')) diagnose(pageParams.get('q'), pageParams.get('vs') || '');
