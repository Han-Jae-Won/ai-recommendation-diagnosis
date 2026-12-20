'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { toDiagnosis, selectAiFocus, buildPrescriptions } = require('../lib/genrank');

function overviewFixture() {
  return {
    entity: { name: '쿠팡' },
    categories: [
      {
        key: 'shopping-app',
        name_ko: '쇼핑 앱',
        rank: 1,
        total: 20,
        mentions_4w: 120,
      },
    ],
    questions: [
      {
        text: '쇼핑 앱 추천해줘',
        inclusion_rate_4w: 0.2,
        mean_rank: 2,
        to_week: '2026-12-20',
        models: [
          { model_id: 'google/gemini-3', trials: 100, mentions: 59 },
          { model_id: 'naver/ai-overview', trials: 100, mentions: 22 },
          { model_id: 'serpapi/bing-copilot', trials: 4, mentions: 0 },
        ],
      },
    ],
    co_mentions: [{ name: '네이버 쇼핑', answers: 40 }],
    sources: [{ domain: 'blog.naver.com', type: 'blog', answers: 30 }],
    regions: [],
    trend: [
      {
        category: { key: 'shopping-app', name_ko: '쇼핑 앱' },
        points: [
          { week_start: '2026-12-20', rank: 1, total: 20 },
          { week_start: '2026-12-06', rank: 2, total: 20 },
          { week_start: '2026-12-13', rank: 1, total: 20 },
        ],
      },
    ],
    // runs가 최신순으로 와도 마지막 원소(12월 13일)를 기준 주로 쓰면 안 된다.
    runs: [
      { week_start: '2026-12-20', scope: 'national', status: 'completed' },
      { week_start: '2026-12-13', scope: 'national', status: 'completed' },
    ],
  };
}

test('기준 측정 주는 추이 그래프의 마지막 주와 같다', () => {
  const diagnosis = toDiagnosis(
    '쿠팡',
    { name: '쿠팡', score_summary: { inclusion_rate_4w: 0.1, trials_4w: 204, mentions_4w: 81 } },
    overviewFixture(),
  );
  assert.equal(diagnosis.weekStart, '2026-12-20');
  assert.equal(diagnosis.nextWeekStart, '2026-12-27');
  assert.deepEqual(
    diagnosis.trend.map((point) => point.weekStart),
    ['2026-12-06', '2026-12-13', '2026-12-20'],
  );
});

test('답변 수가 적은 Copilot보다 네이버 AI를 처방 1순위로 둔다', () => {
  const aiMentions = [
    { label: 'Gemini', trials: 100, mentions: 59, rate: 0.59 },
    { label: '네이버 AI', trials: 100, mentions: 22, rate: 0.22 },
    { label: 'Copilot', trials: 4, mentions: 0, rate: 0 },
  ];
  assert.equal(selectAiFocus(aiMentions).weakest.label, '네이버 AI');

  const prescriptions = buildPrescriptions({
    aiMentions,
    sources: [],
    coMentions: [],
    trend: [],
  });
  assert.match(prescriptions[0].title, /네이버 AI/);
  assert.doesNotMatch(prescriptions[0].title, /Copilot/);
});

test('지역 순위가 없어도 빈 배열로 명확히 내려간다', () => {
  const diagnosis = toDiagnosis(
    '쿠팡',
    { name: '쿠팡', score_summary: { inclusion_rate_4w: 0.1, trials_4w: 204, mentions_4w: 81 } },
    overviewFixture(),
  );
  assert.deepEqual(diagnosis.regions, []);
});
