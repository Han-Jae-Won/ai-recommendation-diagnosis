'use strict';

// 예시 데이터. 실제 측정값이 아니며, 화면에도 목업임을 표시한다.
// API 키가 없을 때 전체 흐름을 확인할 수 있도록 진단서와 같은 모양으로 만든다.

const { buildPrescriptions, gradeOf } = require('./genrank');

const WEEK = '2026-12-14';

function makeDiagnosis(fields) {
  const diagnosis = {
    found: true,
    demo: true,
    weekStart: WEEK,
    regions: [],
    topQuestions: [],
    ...fields,
  };
  diagnosis.grade = gradeOf(diagnosis.inclusionRate);
  diagnosis.prescriptions = buildPrescriptions(diagnosis);
  return diagnosis;
}

const DEMO_BRANDS = {
  올리브영: makeDiagnosis({
    query: '올리브영',
    brand: '올리브영',
    inclusionRate: 0.72,
    mentions4w: 86,
    trials4w: 120,
    categories: [{ name: '뷰티·헬스 스토어', rank: 1, total: 24, mentions4w: 86 }],
    trendCategory: '뷰티·헬스 스토어',
    trend: [
      { weekStart: '2026-11-23', rank: 2, total: 24 },
      { weekStart: '2026-11-30', rank: 1, total: 24 },
      { weekStart: '2026-12-07', rank: 1, total: 24 },
      { weekStart: WEEK, rank: 1, total: 24 },
    ],
    aiMentions: [
      { modelId: 'naver-ai', label: '네이버 AI', trials: 20, mentions: 17, rate: 0.85 },
      { modelId: 'chatgpt', label: 'ChatGPT', trials: 20, mentions: 15, rate: 0.75 },
      { modelId: 'gemini', label: 'Gemini', trials: 20, mentions: 14, rate: 0.7 },
      { modelId: 'claude', label: 'Claude', trials: 20, mentions: 13, rate: 0.65 },
      { modelId: 'google-ai', label: 'Google AI', trials: 20, mentions: 14, rate: 0.7 },
      { modelId: 'perplexity', label: 'Perplexity', trials: 20, mentions: 13, rate: 0.65 },
    ],
    coMentions: [
      { name: '다이소', answers: 21 },
      { name: '시코르', answers: 14 },
      { name: '롭스', answers: 9 },
    ],
    sources: [
      { domain: 'blog.naver.com', type: '포털', answers: 18 },
      { domain: 'oliveyoung.co.kr', type: '공식', answers: 12 },
      { domain: 'youtube.com', type: '영상', answers: 8 },
    ],
    topQuestions: [
      { text: '화장품 사기 좋은 오프라인 매장 추천해줘', inclusionRate: 0.9, meanRank: 1.2 },
      { text: '선물용 뷰티 제품 어디서 사면 좋을까', inclusionRate: 0.65, meanRank: 1.8 },
    ],
  }),
  '무신사 스탠다드': makeDiagnosis({
    query: '무신사 스탠다드',
    brand: '무신사 스탠다드',
    inclusionRate: 0.38,
    mentions4w: 38,
    trials4w: 100,
    categories: [{ name: '패션 브랜드', rank: 4, total: 31, mentions4w: 38 }],
    trendCategory: '패션 브랜드',
    trend: [
      { weekStart: '2026-11-23', rank: 6, total: 31 },
      { weekStart: '2026-11-30', rank: 5, total: 31 },
      { weekStart: '2026-12-07', rank: 6, total: 31 },
      { weekStart: WEEK, rank: 4, total: 31 },
    ],
    aiMentions: [
      { modelId: 'naver-ai', label: '네이버 AI', trials: 20, mentions: 11, rate: 0.55 },
      { modelId: 'chatgpt', label: 'ChatGPT', trials: 20, mentions: 8, rate: 0.4 },
      { modelId: 'gemini', label: 'Gemini', trials: 20, mentions: 7, rate: 0.35 },
      { modelId: 'google-ai', label: 'Google AI', trials: 20, mentions: 6, rate: 0.3 },
      { modelId: 'claude', label: 'Claude', trials: 20, mentions: 4, rate: 0.2 },
      { modelId: 'perplexity', label: 'Perplexity', trials: 20, mentions: 2, rate: 0.1 },
    ],
    coMentions: [
      { name: '유니클로', answers: 16 },
      { name: 'SPAO', answers: 11 },
      { name: '탑텐', answers: 8 },
    ],
    sources: [
      { domain: 'blog.naver.com', type: '포털', answers: 13 },
      { domain: 'musinsa.com', type: '공식', answers: 9 },
      { domain: 'youtube.com', type: '영상', answers: 5 },
    ],
    topQuestions: [
      { text: '가성비 좋은 기본 티셔츠 브랜드 추천해줘', inclusionRate: 0.55, meanRank: 2.4 },
      { text: '20대 남성 옷 사기 좋은 브랜드 알려줘', inclusionRate: 0.4, meanRank: 3.1 },
    ],
  }),
  '밀리의 서재': makeDiagnosis({
    query: '밀리의 서재',
    brand: '밀리의 서재',
    inclusionRate: 0.14,
    mentions4w: 11,
    trials4w: 80,
    categories: [{ name: '콘텐츠 플랫폼', rank: 7, total: 19, mentions4w: 11 }],
    trendCategory: '콘텐츠 플랫폼',
    trend: [
      { weekStart: '2026-11-23', rank: 5, total: 19 },
      { weekStart: '2026-11-30', rank: 6, total: 19 },
      { weekStart: '2026-12-07', rank: 6, total: 19 },
      { weekStart: WEEK, rank: 7, total: 19 },
    ],
    aiMentions: [
      { modelId: 'naver-ai', label: '네이버 AI', trials: 16, mentions: 5, rate: 0.31 },
      { modelId: 'chatgpt', label: 'ChatGPT', trials: 16, mentions: 3, rate: 0.19 },
      { modelId: 'gemini', label: 'Gemini', trials: 16, mentions: 2, rate: 0.13 },
      { modelId: 'google-ai', label: 'Google AI', trials: 16, mentions: 1, rate: 0.06 },
      { modelId: 'claude', label: 'Claude', trials: 16, mentions: 0, rate: 0 },
      { modelId: 'perplexity', label: 'Perplexity', trials: 16, mentions: 0, rate: 0 },
    ],
    coMentions: [
      { name: '리디셀렉트', answers: 7 },
      { name: '윌라', answers: 5 },
      { name: '크레마 클럽', answers: 3 },
    ],
    sources: [
      { domain: 'blog.naver.com', type: '포털', answers: 6 },
      { domain: 'millie.co.kr', type: '공식', answers: 3 },
    ],
    topQuestions: [
      { text: '전자책 구독 서비스 추천해줘', inclusionRate: 0.25, meanRank: 3.6 },
    ],
  }),
};

function demoDiagnosis(query) {
  const found = DEMO_BRANDS[query.trim()];
  if (found) return found;
  return { found: false, demo: true, query, weekStart: WEEK };
}

module.exports = { demoDiagnosis };
