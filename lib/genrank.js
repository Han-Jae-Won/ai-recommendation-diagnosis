'use strict';

// GenRank.com API 클라이언트와 진단 계산.
// API 키는 환경변수 GENRANK_API_KEY 로만 읽으며, 브라우저에는 절대 내려가지 않는다.

const API_BASE = 'https://www.genrank.com/api/v2';
const CACHE_TTL_MS = 12 * 60 * 60 * 1000; // 확인한 주기가 주 단위라 12시간 캐시로 호출 한도를 지킨다.
const UNKNOWN_CACHE_TTL_MS = 60 * 60 * 1000;

// 서버 메모리 캐시. 같은 브랜드를 다시 조회하면 API를 다시 부르지 않는다.
const cache = new Map();

function cacheGet(key) {
  const hit = cache.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    cache.delete(key);
    return null;
  }
  return hit.value;
}

function cacheSet(key, value, ttlMs) {
  cache.set(key, { value, expiresAt: Date.now() + ttlMs });
}

async function genrankGet(path, params) {
  const apiKey = process.env.GENRANK_API_KEY;
  if (!apiKey) {
    const error = new Error('API 키가 설정되지 않았습니다.');
    error.code = 'NO_KEY';
    throw error;
  }
  const url = new URL(API_BASE + path);
  url.searchParams.set('language', 'ko');
  for (const [name, value] of Object.entries(params || {})) {
    if (value !== undefined && value !== null && value !== '') {
      url.searchParams.set(name, String(value));
    }
  }
  let response;
  try {
    response = await fetch(url, {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(15000),
    });
  } catch (cause) {
    const error = new Error('GenRank API 연결 오류');
    error.code =
      cause && (cause.name === 'TimeoutError' || cause.name === 'AbortError')
        ? 'TIMEOUT'
        : 'API_ERROR';
    throw error;
  }
  if (!response.ok) {
    const error = new Error(`GenRank API 응답 오류 (${response.status})`);
    error.code = response.status === 429 ? 'RATE_LIMIT' : 'API_ERROR';
    error.status = response.status;
    throw error;
  }
  return response.json();
}

// 검색 결과 중 입력과 가장 잘 맞는 브랜드를 고른다. 이름이 정확히 같으면 그걸 우선한다.
function pickEntity(entities, query) {
  if (!Array.isArray(entities) || entities.length === 0) return null;
  const normalized = query.trim().toLowerCase();
  const exact = entities.find((e) => (e.name || '').trim().toLowerCase() === normalized);
  return exact || entities[0];
}

// questions[].models 를 AI 서비스 단위로 합산한다.
// 같은 서비스라도 측정 경로가 여럿일 수 있다(예: Google AI 개요/모드, 네이버 AI 개요/모드).
// model_id 단위로 세면 같은 서비스가 두 줄로 나오므로, 서비스 이름으로 묶어
// trials와 mentions를 합친 뒤 나온 비율을 다시 계산한다.
function aggregateAiMentions(questions) {
  const byService = new Map();
  for (const question of questions || []) {
    for (const model of question.models || []) {
      const label = serviceLabel(model.model_id);
      const row = byService.get(label) || { label, trials: 0, mentions: 0 };
      row.trials += model.trials || 0;
      row.mentions += model.mentions || 0;
      byService.set(label, row);
    }
  }
  return [...byService.values()]
    .map((row) => ({
      ...row,
      rate: row.trials > 0 ? row.mentions / row.trials : 0,
    }))
    .sort((a, b) => b.rate - a.rate || b.mentions - a.mentions);
}

// model_id를 사용자가 아는 AI 서비스 이름으로 바꾼다.
function serviceLabel(modelId) {
  const id = String(modelId || '').toLowerCase();
  if (id.includes('copilot') || id.includes('bing')) return 'Copilot';
  if (id.includes('naver')) return '네이버 AI';
  // google/gemini-... 처럼 제공자가 google이어도 서비스는 Gemini다.
  if (id.includes('gemini')) return 'Gemini';
  if (id.includes('claude') || id.includes('anthropic')) return 'Claude';
  if (id.includes('chatgpt') || id.includes('gpt') || id.includes('openai')) return 'ChatGPT';
  if (id.includes('google')) return 'Google AI';
  if (id.includes('perplexity')) return 'Perplexity';
  if (id.includes('grok')) return 'Grok';
  if (id.includes('deepseek')) return 'DeepSeek';
  if (id.includes('qwen')) return 'Qwen';
  return readableName(modelId);
}

// 모르는 model_id는 내부 경로를 그대로 보여 주지 않고 읽기 좋은 이름으로 정리한다.
// 예: serpapi/some-new-ai -> Some New AI, acme/model-x1 -> Model X1
function readableName(modelId) {
  const id = String(modelId || '')
    .trim()
    .toLowerCase()
    .replace(/^serpapi\//, '');
  const last = id.split('/').filter(Boolean).pop() || '';
  const words = last
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((word) => (word === 'ai' ? 'AI' : word.charAt(0).toUpperCase() + word.slice(1)));
  return words.join(' ') || '기타 AI';
}

const REGION_KO = { seoul:'서울', busan:'부산', daegu:'대구', incheon:'인천', gwangju:'광주', daejeon:'대전', ulsan:'울산', sejong:'세종', gyeonggi:'경기', gangwon:'강원', chungbuk:'충북', chungnam:'충남', jeonbuk:'전북', jeonnam:'전남', gyeongbuk:'경북', gyeongnam:'경남', jeju:'제주' };
function regionName(r) {
  const raw = r.name_ko || r.name || r.region || r.region_slug || r.region_id || '';
  const slug = String(raw).trim().toLowerCase();
  if (REGION_KO[slug]) return REGION_KO[slug];
  // 지역 슬러그가 seoul-gangnam처럼 오면 앞부분만이라도 한국어로 바꿔 보여 준다.
  const [first, ...rest] = slug.split('-').filter(Boolean);
  if (first && REGION_KO[first]) {
    return rest.length ? `${REGION_KO[first]} ${rest.join(' ')}` : REGION_KO[first];
  }
  return raw;
}

// YYYY-MM-DD 형식의 확인한 주만 골라 가장 최근 값을 찾는다.
function latestWeek(values) {
  return (values || [])
    .map((value) => String(value || '').match(/^\d{4}-\d{2}-\d{2}/)?.[0])
    .filter(Boolean)
    .sort()
    .at(-1) || null;
}
function addWeeks(weekStart, weeks) {
  if (!weekStart) return null;
  const date = new Date(`${weekStart}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + weeks * 7);
  return date.toISOString().slice(0, 10);
}
function gradeOf(inclusionRate, bestRank) {
  if (inclusionRate >= 0.1 || (bestRank && bestRank <= 3))
    return { level: 'green', label: '추천되고 있어요' };
  if (inclusionRate >= 0.02 || (bestRank && bestRank <= 20))
    return { level: 'yellow', label: '가끔 나와요' };
  return { level: 'red', label: '거의 안 나와요' };
}

// 할 일 1번에서 먼저 다룰 AI를 고른다.
// 나온 비율만 보면 답변 수가 몇 개뿐인 AI가 0%라는 이유만으로 1순위가 된다.
// 그래서 표본이 충분한 주요 AI를 우선하고, 한국 손님이 실제로 만나는
// 네이버 AI·Google AI 같은 접점에 가중치를 둔다.
const AI_PRIORITY_WEIGHT = {
  '네이버 AI': 1.5,
  'Google AI': 1.3,
  ChatGPT: 1.2,
  Gemini: 1.1,
  Claude: 1.0,
  Perplexity: 0.9,
  Copilot: 0.6,
};
function selectAiFocus(aiMentions) {
  const aiAll = (aiMentions || []).filter((a) => a && a.trials > 0);
  if (aiAll.length < 2) return { strongest: aiAll[0] || null, weakest: null, pool: aiAll };

  // 답변 10개 이상인 AI가 둘 이상이면 그 안에서만 비교한다.
  // 표본이 적은 AI는 화면에는 그대로 보여 주되 할 일 순위를 흔들지 않는다.
  const sufficient = aiAll.filter((a) => a.trials >= 10);
  const pool = sufficient.length >= 2 ? sufficient : aiAll.filter((a) => a.trials >= 3);
  const comparePool = pool.length >= 2 ? pool : aiAll;
  const strongest = comparePool.reduce(
    (best, a) => (!best || a.rate > best.rate || (a.rate === best.rate && a.trials > best.trials) ? a : best),
    null,
  );
  const priorityScore = (a) => {
    const gap = Math.max((strongest ? strongest.rate : 0) - a.rate, 0);
    const weight = AI_PRIORITY_WEIGHT[a.label] || 0.8;
    // sqrt(trials)로 표본이 많은 AI의 격차를 더 무겁게 본다.
    return gap * Math.sqrt(a.trials) * weight;
  };
  const weakest = comparePool
    .filter((a) => a !== strongest)
    .reduce((best, a) => (!best || priorityScore(a) > priorityScore(best) ? a : best), null);
  return { strongest, weakest, pool: comparePool };
}

// 데이터에서 할 일 3가지를 만든다. 잘 안 나오는 AI, 참고한 곳, 경쟁·추이 순서로 한 가지씩.
function buildPrescriptions(diagnosis) {
  const prescriptions = [];
  const { strongest, weakest } = selectAiFocus(diagnosis.aiMentions);

  if (weakest && strongest && weakest.mentions === 0 && strongest.mentions > 0) {
    prescriptions.push({
      title: `${weakest.label}에는 아직 안 나와요`,
      body: `${strongest.label} 답변 ${strongest.trials}개 중 ${strongest.mentions}개에 나왔는데, ${weakest.label} 답변 ${weakest.trials}개에는 한 번도 안 나왔어요. ${weakest.label}가 인용하는 출처에 우리 가게 정보가 있는지 먼저 확인하세요.`,
    });
  } else if (weakest && strongest && weakest.rate < strongest.rate / 2) {
    prescriptions.push({
      title: `${weakest.label}에서 유독 약해요`,
      body: `${strongest.label} 나온 비율 ${Math.round(strongest.rate * 100)}%(${strongest.mentions}/${strongest.trials}개)에 비해 ${weakest.label}는 ${Math.round(weakest.rate * 100)}%(${weakest.mentions}/${weakest.trials}개)예요. 한국 손님이 많이 만나는 AI부터 채우는 게 순서예요.`,
    });
  } else {
    prescriptions.push({
      title: 'AI마다 고르게 나오는 편이에요',
      body: '특정 AI에만 쏠리지 않았어요. 지금 인용되는 출처의 정보를 최신으로 유지하면 순위를 지키기 쉬워요.',
    });
  }

  const missingQuestion = (diagnosis.missingQuestions || [])[0];
  if (missingQuestion) {
    prescriptions.push({
      title: '이 질문부터 채우세요',
      body: `“${missingQuestion.text}” 질문에는 최근 측정에서 아직 안 나왔어요. 이 주제로 우리 가게 소개·후기·자주 묻는 질문을 채우면 다음 확인에서 등장 여부를 바로 확인할 수 있어요.`,
    });
  }

  const topSource = diagnosis.sources[0];
  if (topSource) {
    prescriptions.push({
      title: `AI는 ${topSource.domain}을(를) 보고 답해요`,
      body: `최근 4주 답변에서 ${topSource.domain}이(가) ${topSource.answers}회 인용됐어요. 그곳에 우리 가게 소개·후기가 정확히 올라가 있는지 점검하세요.`,
    });
  } else {
    prescriptions.push({
      title: '인용되는 출처가 아직 없어요',
      body: 'AI가 참고할 만한 우리 가게 정보가 웹에 부족하다는 뜻이에요. 가게 소개 페이지와 후기부터 쌓는 게 1순위예요.',
    });
  }

  const topRival = diagnosis.coMentions[0];
  const trend = diagnosis.trend;
  const rankDelta =
    trend.length >= 2 ? trend[trend.length - 2].rank - trend[trend.length - 1].rank : 0;
  if (rankDelta < 0) {
    prescriptions.push({
      title: '순위가 내려가는 중이에요',
      body: `지난 측정보다 ${Math.abs(rankDelta)}계단 내려갔어요${topRival ? `. 함께 언급되는 ${topRival.name}와(과) 비교해 무엇이 달라졌는지 보세요` : ''}.`,
    });
  } else if (topRival) {
    prescriptions.push({
      title: `${topRival.name}와(과) 나란히 언급돼요`,
      body: `최근 4주 답변 ${topRival.answers}회에서 함께 나왔어요. 손님이 둘 중 하나를 고르는 상황이라, 우리만의 강점을 소개 문구에 분명히 적어 두세요.`,
    });
  } else {
    prescriptions.push({
      title: '다음 주 측정에서 변화를 확인하세요',
      body: '순위는 매주 다시 측정돼요. 소개 정보를 고친 뒤 다음 주 진단과 비교하면 변화가 보입니다.',
    });
  }

  return prescriptions.slice(0, 3);
}

// overview 응답을 화면용 진단서로 바꾼다.
function toDiagnosis(query, entity, overview) {
  const questions = overview.questions || [];
  const totalTrials = questions.reduce(
    (sum, q) => sum + (q.models || []).reduce((s, m) => s + (m.trials || 0), 0),
    0,
  );
  const totalMentions = questions.reduce(
    (sum, q) => sum + (q.models || []).reduce((s, m) => s + (m.mentions || 0), 0),
    0,
  );
  const summary = entity.score_summary || {};
  const inclusionRate =
    typeof summary.inclusion_rate_4w === 'number'
      ? summary.inclusion_rate_4w
      : totalTrials > 0
        ? totalMentions / totalTrials
        : 0;

  const categories = (overview.categories || []).map((c) => ({
    key: c.key || '',
    name: c.name_ko || c.name || c.category || c.key || '',
    rank: c.rank ?? null,
    total: c.total ?? null,
    mentions4w: c.mentions_4w ?? null,
    questionsCount: c.questions ?? null,
    level: c.level ?? null,
  }));
  const categoryNameByKey = new Map(categories.filter((c) => c.key).map((c) => [c.key, c.name]));

  // 추이는 대표 같은 종류(첫 번째)의 points를 쓴다.
  // 응답 순서에 기대지 않고 확인한 주 오름차순으로 정렬한다.
  const trendEntry = (overview.trend || [])[0];
  const trendByWeek = new Map();
  for (const p of (trendEntry && trendEntry.points) || []) {
    if (!p || !p.week_start || !p.rank) continue;
    trendByWeek.set(p.week_start, {
      weekStart: p.week_start,
      rank: p.rank,
      total: p.total ?? null,
    });
  }
  const trend = [...trendByWeek.values()].sort((a, b) => a.weekStart.localeCompare(b.weekStart));

  // 확인한 주는 배열의 마지막 원소가 아니라 실제로 가장 최근인 값을 쓴다.
  // runs는 최신순으로 올 수 있고, 추이 그래프에는 이미 새 주가 들어 있을 수 있다.
  // 전국 측정 완료분, 추이의 마지막 주, 질문 측정 구간 끝 중 가장 최근 값을
  // 화면 전체(상단 안내·하단 출처·그래프)의 기준 주로 통일한다.
  const runs = overview.runs || [];
  const completedNationalWeek = latestWeek(
    runs
      .filter((run) => run && run.status === 'completed' && (!run.scope || run.scope === 'national'))
      .map((run) => run.week_start),
  );
  const runningNationalWeek = latestWeek(
    runs
      .filter((run) => run && run.status === 'running' && (!run.scope || run.scope === 'national'))
      .map((run) => run.week_start),
  );
  const weekStart = latestWeek([
    completedNationalWeek,
    trend.length ? trend[trend.length - 1].weekStart : null,
    ...questions.map((q) => q.to_week),
  ]);
  const measuringWeekStart =
    runningNationalWeek && (!weekStart || runningNationalWeek > weekStart)
      ? runningNationalWeek
      : null;

  const diagnosis = {
    found: true,
    query,
    brand: (overview.entity && overview.entity.name) || entity.name,
    grade: gradeOf(
      inclusionRate,
      categories.reduce((best, c) => (c.rank && (!best || c.rank < best) ? c.rank : best), null),
    ),
    inclusionRate,
    mentions4w: summary.mentions_4w ?? totalMentions,
    trials4w: summary.trials_4w ?? totalTrials,
    categories,
    trend,
    trendCategory: trendEntry
      ? (trendEntry.category && (trendEntry.category.name_ko || trendEntry.category.key)) || ''
      : '',
    aiMentions: aggregateAiMentions(questions),
    coMentions: (overview.co_mentions || []).slice(0, 6).map((c) => ({
      name: c.name,
      answers: c.answers,
    })),
    sources: (overview.sources || []).slice(0, 6).map((s) => ({
      domain: s.domain,
      type: s.type || '',
      answers: s.answers,
    })),
    regions: (overview.regions || [])
      .map((r) => ({
        name: regionName(r),
        category: r.category_key || '',
        categoryName: categoryNameByKey.get(r.category_key) || '',
        rank: r.rank ?? null,
        total: r.total ?? null,
        weekStart: r.week_start || null,
      }))
      .filter((r) => r.name)
      .sort((a, b) =>
        String(b.weekStart || '').localeCompare(String(a.weekStart || '')) ||
        (a.rank ?? Number.MAX_SAFE_INTEGER) - (b.rank ?? Number.MAX_SAFE_INTEGER),
      )
      .slice(0, 8),
    topQuestions: questions.slice(0, 6).map((q) => ({
      slug: q.slug || '',
      text: q.text,
      inclusionRate: q.inclusion_rate_4w ?? null,
      meanRank: q.mean_rank ?? null,
      appears: (q.inclusion_rate_4w ?? 0) > 0,
    })),
    missingQuestions: [],
    questionInsight: null,
    weekStart,
    measuringWeekStart,
    nextWeekStart: measuringWeekStart || addWeeks(weekStart, 1),
  };
  const { strongest, weakest } = selectAiFocus(diagnosis.aiMentions);
  diagnosis.aiContrast =
    strongest && weakest && strongest.label !== weakest.label && strongest.rate - weakest.rate >= 0.1
      ? `주요 AI 중에서는 ${strongest.label} ${Math.round(strongest.rate * 100)}%(${strongest.mentions}/${strongest.trials}개)와 ${weakest.label} ${Math.round(weakest.rate * 100)}%(${weakest.mentions}/${weakest.trials}개)의 차이가 커요.`
      : '';
  const best = categories.filter((c) => c.rank).sort((a, b) => a.rank - b.rank)[0];
  diagnosis.headline =
    diagnosis.grade.level === 'green'
      ? `AI가 이미 추천하고 있어요${best ? ` — ${best.name} ${best.rank}위` : ''}. 지금 자리를 지키는 게 과제예요.`
      : diagnosis.grade.level === 'yellow'
        ? `가끔은 나오지만 아직 불안정해요${best ? ` — ${best.name} ${best.rank}위` : ''}. ${weakest ? `${weakest.label}부터 채우면 올라가요.` : '잘 안 나오는 AI부터 채우면 올라가요.'}`
        : `AI 답변에 거의 안 나와요. 손님이 AI에게 물으면 함께 나오는 가게가 먼저 나와요.`;
  const t = diagnosis.trend;
  diagnosis.rankDelta = t.length >= 2 ? t[t.length - 2].rank - t[t.length - 1].rank : null;
  diagnosis.prescriptions = buildPrescriptions(diagnosis);
  return diagnosis;
}

const GENERIC_CATEGORY_KEYS = new Set([
  'products', 'services', 'software', 'content', 'organizations',
  'orgs-brands', 'orgs-companies',
]);

// 안 나오는 질문을 찾을 대표 같은 종류를 고른다.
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

// 대표 같은 종류의 활성 질문 중, 브랜드 등장 기록이 없는 질문을 찾는다.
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

async function enrichMissingQuestions(entity, diagnosis) {
  const categories = selectQuestionCategories(diagnosis.categories);
  if (!categories.length) return diagnosis;

  // overview의 questions는 나온 비율 상위 10개뿐이라, 그것만으로 안 나옴을 단정하면 틀린다.
  // 브랜드 상세의 질문별 기록 전체를 받아 등장한 질문 집합을 만든다.
  const detail = await genrankGet(`/entities/${encodeURIComponent(entity.id)}`);
  const appearedSlugs = new Set(
    (detail.questions || [])
      .filter((q) => q && q.slug && ((q.inclusion_rate_4w || 0) > 0 ||
        (q.models || []).some((m) => (m.mentions || 0) > 0)))
      .map((q) => q.slug),
  );
  for (const q of diagnosis.topQuestions || []) if (q.slug) appearedSlugs.add(q.slug);

  const sets = await Promise.all(categories.map(async (category) => {
    const data = await genrankGet(
      `/categories/${encodeURIComponent(category.key)}/questions`,
      { limit: 200 },
    );
    return { categoryName: category.name, questions: data.questions || [] };
  }));
  const { missing, missingTotal, totalQuestions } = buildMissingQuestions(sets, appearedSlugs);
  diagnosis.missingQuestions = missing;
  diagnosis.questionInsight = {
    categoryNames: categories.map((c) => c.name),
    totalQuestions,
    appearingCount: Math.max(totalQuestions - missingTotal, 0),
    missingCount: missingTotal,
  };
  diagnosis.prescriptions = buildPrescriptions(diagnosis);
  return diagnosis;
}

async function diagnose(query) {
  const cacheKey = `diagnose:${query.trim().toLowerCase()}`;
  const cached = cacheGet(cacheKey);
  if (cached) return { ...cached, cached: true };

  const search = await genrankGet('/entities/search', { q: query });
  const entity = pickEntity(search.entities, query);
  if (!entity) {
    const unknown = { found: false, query, weekStart: null };
    cacheSet(cacheKey, unknown, UNKNOWN_CACHE_TTL_MS);
    return unknown;
  }
  const overview = await genrankGet(`/entities/${encodeURIComponent(entity.id)}/overview`);
  const diagnosis = toDiagnosis(query, entity, overview);
  try {
    await enrichMissingQuestions(entity, diagnosis);
  } catch {
    // 안 나오는 질문 조회가 실패해도 기본 진단서는 그대로 보여 준다.
    diagnosis.missingQuestions = [];
    diagnosis.questionInsight = null;
  }
  cacheSet(cacheKey, diagnosis, CACHE_TTL_MS);
  return diagnosis;
}

module.exports = {
  diagnose,
  toDiagnosis,
  aggregateAiMentions,
  buildPrescriptions,
  selectAiFocus,
  selectQuestionCategories,
  buildMissingQuestions,
  latestWeek,
  gradeOf,
  serviceLabel,
};
