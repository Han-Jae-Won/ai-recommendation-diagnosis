'use strict';

const form = document.getElementById('search-form');
const input = document.getElementById('query');
const submitButton = document.getElementById('submit-button');
const statusBox = document.getElementById('status');
const resultBox = document.getElementById('result');
const demoBanner = document.getElementById('demo-banner');
const sourceLine = document.getElementById('source-line');

const pageParams = new URLSearchParams(location.search);
const forceDemo = pageParams.get('demo') === '1';

function escapeHtml(text) {
  return String(text ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function showStatus(html) {
  statusBox.innerHTML = html;
  statusBox.hidden = false;
  resultBox.hidden = true;
}

function showLoading(brand) {
  showStatus(
    `<div class="spinner" role="status" aria-label="불러오는 중"></div>` +
      `<p>AI들이 “${escapeHtml(brand)}”을(를) 얼마나 추천하는지 확인하고 있어요…</p>`,
  );
}

function showError(message, brand) {
  showStatus(
    `<p>${escapeHtml(message)}</p>` +
      `<button type="button" class="retry" id="retry-button">다시 시도</button> ` +
      `<button type="button" class="retry" id="demo-button">예시 데이터로 보기</button>`,
  );
  document.getElementById('retry-button').addEventListener('click', () => diagnose(brand, false));
  document.getElementById('demo-button').addEventListener('click', () => diagnose(brand, true));
}

async function diagnose(brand, demo) {
  const query = brand.trim();
  if (!query) return;
  input.value = query;
  submitButton.disabled = true;
  showLoading(query);

  const params = new URLSearchParams({ q: query });
  if (demo || forceDemo) params.set('demo', '1');

  try {
    const response = await fetch(`/api/diagnose?${params}`);
    const data = await response.json().catch(() => null);
    if (!response.ok || !data) {
      // 실제 측정을 아직 못 불러오는 상태면 예시 데이터로 흐름을 이어 보여준다.
      if (data && data.code === 'NO_KEY' && !demo && !forceDemo) {
        await diagnose(query, true);
        return;
      }
      showError((data && data.error) || '진단을 불러오지 못했어요.', query);
      return;
    }
    render(data);
    const shareParams = new URLSearchParams({ q: query });
    if (data.demo) shareParams.set('demo', '1');
    history.replaceState(null, '', `?${shareParams}`);
  } catch (error) {
    showError('연결이 원활하지 않아요. 잠시 뒤 다시 시도해 주세요.', query);
  } finally {
    submitButton.disabled = false;
  }
}

function trafficLight(level) {
  const on = (name) => (level === name ? ` class="on-${name}"` : '');
  return `<div class="traffic" aria-hidden="true"><span${on('red')}></span><span${on('yellow')}></span><span${on('green')}></span></div>`;
}

function rankDeltaText(trend) {
  if (!trend || trend.length < 2) return '';
  const delta = trend[trend.length - 2].rank - trend[trend.length - 1].rank;
  if (delta > 0) return `<span class="delta-up">▲ ${delta}계단 상승</span>`;
  if (delta < 0) return `<span class="delta-down">▼ ${Math.abs(delta)}계단 하락</span>`;
  return '<span class="delta-flat">지난 측정과 같음</span>';
}

function trendChart(trend) {
  if (!trend || trend.length < 2) return '';
  const width = 640;
  const height = 120;
  const pad = 26;
  const ranks = trend.map((p) => p.rank);
  const min = Math.min(...ranks);
  const max = Math.max(...ranks);
  const span = Math.max(max - min, 1);
  const x = (i) => pad + (i * (width - pad * 2)) / (trend.length - 1);
  const y = (rank) => pad + ((rank - min) / span) * (height - pad * 2);
  const points = trend.map((p, i) => `${x(i)},${y(p.rank)}`).join(' ');
  const dots = trend
    .map(
      (p, i) =>
        `<circle cx="${x(i)}" cy="${y(p.rank)}" r="5" fill="#0f6b4f"></circle>` +
        `<text x="${x(i)}" y="${y(p.rank) - 11}" text-anchor="middle" font-size="13" font-weight="700" fill="#17202b">${p.rank}위</text>` +
        `<text x="${x(i)}" y="${height - 4}" text-anchor="middle" font-size="11" fill="#5b6a7a">${escapeHtml(String(p.weekStart).slice(5))}</text>`,
    )
    .join('');
  return `<div class="trend"><svg viewBox="0 0 ${width} ${height}" role="img" aria-label="순위 추이 그래프"><polyline points="${points}" fill="none" stroke="#0f6b4f" stroke-width="3" stroke-linejoin="round"></polyline>${dots}</svg></div>`;
}

function renderUnknown(data) {
  demoBanner.hidden = !data.demo;
  sourceLine.textContent = data.weekStart
    ? `${data.weekStart} 주 측정 · 출처: GenRank.com`
    : '출처: GenRank.com';
  resultBox.innerHTML = `
    <article class="card unknown">
      <p class="big" aria-hidden="true">🔍</p>
      <h2>아직 AI가 모르는 브랜드예요</h2>
      <p>“${escapeHtml(data.query)}”은(는) 최근 측정에서 AI 답변에 등장하지 않았어요.
      AI가 참고할 가게 소개와 후기가 웹에 쌓이면 다음 측정부터 잡힐 수 있어요.</p>
    </article>
    <article class="card">
      <h2>처방전</h2>
      <div class="prescription"><span class="prescription-number">1</span><div>
        <h3>가게 소개 페이지를 만드세요</h3>
        <p>이름, 위치, 대표 상품을 한 페이지에 정확히 적어 두면 AI가 인용할 재료가 생겨요.</p></div></div>
      <div class="prescription"><span class="prescription-number">2</span><div>
        <h3>후기를 쌓으세요</h3>
        <p>AI는 후기와 블로그 글을 보고 추천해요. 손님 후기가 모이는 곳부터 챙기세요.</p></div></div>
      <div class="prescription"><span class="prescription-number">3</span><div>
        <h3>다음 주에 다시 진단하세요</h3>
        <p>순위는 매주 다시 측정돼요. 소개를 고친 뒤 변화를 확인하세요.</p></div></div>
    </article>`;
  statusBox.hidden = true;
  resultBox.hidden = false;
}

function render(data) {
  if (!data.found) {
    renderUnknown(data);
    return;
  }
  demoBanner.hidden = !data.demo;
  sourceLine.textContent = data.weekStart
    ? `${data.weekStart} 주 측정 · 출처: GenRank.com`
    : '출처: GenRank.com';

  const inclusionPercent = Math.round((data.inclusionRate || 0) * 100);
  const categories = (data.categories || [])
    .map(
      (c, index) => `
      <div class="rank-row">
        <span>${escapeHtml(c.name || '카테고리')}</span>
        <span class="rank-value">${c.rank ?? '-'}위${c.total ? ` / ${c.total}개 중` : ''}${
          index === 0 ? ` · ${rankDeltaText(data.trend)}` : ''
        }</span>
      </div>`,
    )
    .join('');

  const maxMentions = Math.max(...(data.aiMentions || []).map((a) => a.mentions), 1);
  const aiBars = (data.aiMentions || [])
    .map(
      (a) => `
      <div class="bar-row">
        <span>${escapeHtml(a.label)}</span>
        <span class="bar-track"><span class="bar-fill${a.mentions === 0 ? ' zero' : ''}" style="display:block;width:${Math.max((a.mentions / maxMentions) * 100, a.mentions === 0 ? 1 : 4)}%"></span></span>
        <span class="bar-value">${a.mentions}회 / ${a.trials}회</span>
      </div>`,
    )
    .join('');

  const rivals = (data.coMentions || [])
    .map((c) => `<span class="tag"><strong>${escapeHtml(c.name)}</strong> · ${c.answers}회 함께 언급</span>`)
    .join('');
  const sources = (data.sources || [])
    .map(
      (s) =>
        `<span class="tag"><strong>${escapeHtml(s.domain)}</strong>${s.type ? ` (${escapeHtml(s.type)})` : ''} · ${s.answers}회 인용</span>`,
    )
    .join('');
  const regions = (data.regions || [])
    .filter((r) => r.name)
    .map(
      (r) =>
        `<span class="tag"><strong>${escapeHtml(r.name)}</strong>${r.rank ? ` · ${r.rank}위${r.total ? ` / ${r.total}개 중` : ''}` : ''}</span>`,
    )
    .join('');
  const questions = (data.topQuestions || [])
    .map(
      (q) => `
      <div class="rank-row">
        <span>“${escapeHtml(q.text)}”</span>
        <span class="rank-value">${q.inclusionRate != null ? `${Math.round(q.inclusionRate * 100)}% 등장` : ''}</span>
      </div>`,
    )
    .join('');
  const prescriptions = (data.prescriptions || [])
    .map(
      (p, i) => `
      <div class="prescription"><span class="prescription-number">${i + 1}</span><div>
        <h3>${escapeHtml(p.title)}</h3><p>${escapeHtml(p.body)}</p></div></div>`,
    )
    .join('');

  resultBox.innerHTML = `
    <article class="card">
      <div class="diagnosis-head">
        ${trafficLight(data.grade.level)}
        <div>
          <h2 class="brand-name">${escapeHtml(data.brand)} 진단서</h2>
          <p class="grade-label grade-${data.grade.level}">${escapeHtml(data.grade.label)}</p>
          <p class="head-note">최근 4주 AI 답변 ${data.trials4w}개 중 ${data.mentions4w}개에 등장했어요 (${inclusionPercent}%).</p>
        </div>
      </div>
    </article>

    <article class="card">
      <h2>카테고리 순위와 변화</h2>
      ${categories || '<p class="empty-note">순위 정보가 아직 없어요.</p>'}
      ${trendChart(data.trend)}
      ${data.trend && data.trend.length >= 2 ? `<p class="trend-caption">${escapeHtml(data.trendCategory || '')} 순위 추이예요. 위로 갈수록 순위가 높아요.</p>` : ''}
      ${regions ? `<h3 style="margin-top:16px">지역 순위</h3><div class="tag-list">${regions}</div>` : ''}
    </article>

    <article class="card">
      <h2>AI 서비스별 언급</h2>
      ${aiBars || '<p class="empty-note">AI별 언급 정보가 아직 없어요.</p>'}
    </article>

    ${questions ? `<article class="card"><h2>어떤 질문에서 나오나요?</h2>${questions}</article>` : ''}

    <article class="card">
      <h2>함께 언급되는 경쟁 브랜드</h2>
      ${rivals ? `<div class="tag-list">${rivals}</div>` : '<p class="empty-note">함께 언급된 브랜드가 아직 없어요.</p>'}
    </article>

    <article class="card">
      <h2>AI가 인용한 출처</h2>
      ${sources ? `<div class="tag-list">${sources}</div>` : '<p class="empty-note">인용된 출처가 아직 없어요.</p>'}
    </article>

    <article class="card">
      <h2>처방전</h2>
      ${prescriptions}
    </article>

    <div class="share-row">
      <button type="button" id="copy-link">진단 링크 복사</button>
    </div>`;

  statusBox.hidden = true;
  resultBox.hidden = false;
  resultBox.scrollIntoView({ behavior: 'smooth', block: 'start' });

  document.getElementById('copy-link').addEventListener('click', async (event) => {
    try {
      await navigator.clipboard.writeText(location.href);
      event.target.textContent = '복사됐어요';
    } catch (error) {
      event.target.textContent = '주소창 링크를 복사해 주세요';
    }
  });
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  diagnose(input.value, false);
});

document.querySelectorAll('[data-example]').forEach((button) => {
  button.addEventListener('click', () => diagnose(button.dataset.example, false));
});

const initialQuery = pageParams.get('q');
if (initialQuery) {
  diagnose(initialQuery, forceDemo);
}
