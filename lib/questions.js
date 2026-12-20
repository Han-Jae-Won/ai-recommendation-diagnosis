'use strict';

// 안 나오는 질문을 찾는 순수 계산. API 호출은 genrank.js가 맡는다.

const GENERIC_CATEGORY_KEYS = new Set([
  'products', 'services', 'software', 'content', 'organizations',
  'orgs-brands', 'orgs-companies',
]);

// 안 나오는 질문을 찾을 가장 많이 나오는 종류를 고른다.
// 우연히 한두 번 언급된 같은 종류까지 넣으면 엉뚱한 질문이 섞이므로,
// 언급이 가장 많은 같은 종류의 20% 이상인 곳만 구체적인 같은 종류만 쓴다.
function selectQuestionCategories(categories) {
  const candidates = (categories || []).filter((c) =>
    c && c.key && !GENERIC_CATEGORY_KEYS.has(c.key) && (c.mentions4w || 0) > 0);
  if (!candidates.length) return [];
  const topMentions = Math.max(...candidates.map((c) => c.mentions4w || 0));
  const strong = candidates.filter((c) =>
    (c.mentions4w || 0) >= Math.max(5, topMentions * 0.2));
  // 상위 같은 종류는 하위 질문까지 끌고 와 POS·웹사이트 빌더처럼
  // 가게와 먼 질문이 섞인다. 구체적인 하위 같은 종류가 있으면 그쪽만 쓴다.
  const specific = strong.filter((c) => c.key.split('-').length >= 3);
  if (specific.length) return specific.slice(0, 2);
  return strong
    .slice()
    .sort((a, b) => (b.mentions4w || 0) - (a.mentions4w || 0))
    .slice(0, 1);
}

// 가장 많이 나오는 종류의 활성 질문 중, 브랜드 나온 기록이 없는 질문을 찾는다.
// 질문 인기도(rank.score)가 높은 순서로 보여 줘 사장님이 먼저 채울 주제를 고르게 한다.
function buildMissingQuestions(categoryQuestionSets, appearedSlugs) {
  const bySlug = new Map();
  const seenSlugs = new Set();
  for (const set of categoryQuestionSets || []) {
    for (const q of set.questions || []) {
      if (!q || !q.slug || !q.text) continue;
      if (q.status && q.status !== 'active') continue;
      if ((q.weeks_measured || 0) <= 0) continue;
      if (q.gate && q.gate.published === false) continue;
      seenSlugs.add(q.slug);
      if (appearedSlugs.has(q.slug)) continue;
      const candidate = {
        slug: q.slug,
        text: q.text,
        topic: q.topic || '',
        intent: q.intent || '',
        categoryName: set.categoryName || '',
        popularity: q.rank && typeof q.rank.score === 'number' ? q.rank.score : 0,
      };
      const existing = bySlug.get(q.slug);
      if (!existing || candidate.popularity > existing.popularity) bySlug.set(q.slug, candidate);
    }
  }
  const sortedMissing = [...bySlug.values()]
    .sort((a, b) => b.popularity - a.popularity || a.text.localeCompare(b.text, 'ko'));
  const missing = sortedMissing
    .slice(0, 6)
    .map(({ popularity, ...question }) => question);
  return { missing, missingTotal: sortedMissing.length, totalQuestions: seenSlugs.size };
}

module.exports = { selectQuestionCategories, buildMissingQuestions };
