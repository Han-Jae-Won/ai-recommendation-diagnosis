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

test('대표 카테고리 질문 중 등장 기록 없는 질문을 미등장으로 찾는다', () => {
  const { selectQuestionCategories, buildMissingQuestions } = require('../lib/genrank');
  const categories = selectQuestionCategories([
    { key: 'software-ecommerce-shopping', name: '쇼핑 앱 및 오픈마켓', mentions4w: 61 },
    { key: 'services-home-locksmith', name: '열쇠 및 도어락', mentions4w: 8 },
    { key: 'software-ecommerce', name: '이커머스 및 쇼핑', mentions4w: 130 },
    { key: 'orgs-brands', name: '브랜드', mentions4w: 100 },
  ]);
  assert.deepEqual(categories.map((c) => c.key), [
    'software-ecommerce-shopping',
    'software-ecommerce',
  ]);

  const result = buildMissingQuestions([
    {
      categoryName: '쇼핑 앱 및 오픈마켓',
      questions: [
        { slug: 'appears', text: '쇼핑 앱 추천해줘', status: 'active', weeks_measured: 4, rank: { score: 10 } },
        { slug: 'missing-popular', text: '새벽배송 장보기 어디가 좋아?', status: 'active', weeks_measured: 4, rank: { score: 9 } },
        { slug: 'missing', text: '해외직구 쇼핑몰 추천해줘', status: 'active', weeks_measured: 4, rank: { score: 3 } },
        { slug: 'retired', text: '옛 질문', status: 'retired', weeks_measured: 4, rank: { score: 99 } },
      ],
    },
    {
      categoryName: '이커머스 및 쇼핑',
      questions: [
        { slug: 'missing-popular', text: '새벽배송 장보기 어디가 좋아?', status: 'active', weeks_measured: 4, rank: { score: 9 } },
      ],
    },
  ], new Set(['appears']));

  assert.equal(result.totalQuestions, 3);
  assert.equal(result.missingTotal, 2);
  assert.deepEqual(result.missing.map((q) => q.slug), ['missing-popular', 'missing']);
});
