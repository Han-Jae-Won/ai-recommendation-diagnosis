// 결과 화면에서 반복해 쓰는 작은 조각들.
import { escapeHtml, weekLabel, personaOf, snapshotOf } from './format.js';

export function trafficLight(level) {
  const on = (n) => (level === n ? ` class="on-${n}"` : '');
  return `<div class="traffic" aria-hidden="true"><span${on('red')}></span><span${on('yellow')}></span><span${on('green')}></span></div>`;
}

export function metricLine(label, value) {
  return `<div class="effect-metric"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`;
}

export function jumpNav(data, rivalData) {
  const row = (brand, anchor) => `<div class="jump-row"><strong>${escapeHtml(brand)}</strong>
    <button type="button" data-jump="one-page-report">한 장 리포트</button>
    <button type="button" data-jump="${anchor}-questions">안 나오는 질문</button>
    <button type="button" data-jump="${anchor}-ai">AI별</button>
    <button type="button" data-jump="${anchor}-prescription">먼저 할 일</button>
    <button type="button" data-jump="${anchor}-effect">바꾼 뒤 변화</button></div>`;
  return `<nav class="jump-nav" aria-label="진단 결과 바로가기">${row(data.brand, 'main')}${rivalData && rivalData.found ? row(rivalData.brand, 'rival') : ''}</nav>`;
}

export function summaryText(data, rivalData) {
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

export function onePageReport(data, rivalData) {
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
