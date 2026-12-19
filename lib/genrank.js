'use strict';

// GenRank.com API 클라이언트와 진단 계산.
// API 키는 환경변수 GENRANK_API_KEY 로만 읽으며, 브라우저에는 절대 내려가지 않는다.

const API_BASE = 'https://www.genrank.com/api/v2';
const CACHE_TTL_MS = 12 * 60 * 60 * 1000; // 측정 주기가 주 단위라 12시간 캐시로 호출 한도를 지킨다.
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
// trials와 mentions를 합친 뒤 등장률을 다시 계산한다.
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
  return REGION_KO[String(raw).toLowerCase()] || raw;
}
function gradeOf(inclusionRate, bestRank) {
  if (inclusionRate >= 0.1 || (bestRank && bestRank <= 3))
    return { level: 'green', label: '추천되고 있어요' };
  if (inclusionRate >= 0.02 || (bestRank && bestRank <= 20))
    return { level: 'yellow', label: '가끔 나와요' };
  return { level: 'red', label: '거의 안 나와요' };
}

// 데이터에서 처방 3가지를 만든다. 약한 AI, 인용 출처, 경쟁·추이 순서로 한 가지씩.
function buildPrescriptions(diagnosis) {
  const prescriptions = [];
  // 서비스 단위로 합산된 aiMentions에서 등장률 기준으로 가장 강한/약한 AI를 고른다.
  // 시행 횟수가 너무 적은 서비스는 우연에 흔들리므로 비교에서 뺀다.
  const aiAll = diagnosis.aiMentions || [];
  const aiPool = aiAll.filter((a) => a.trials >= 3);
  const pool = aiPool.length >= 2 ? aiPool : aiAll;
  const strongest = pool.reduce((best, a) => (!best || a.rate > best.rate ? a : best), null);
  const weakest = pool.reduce((best, a) => (!best || a.rate < best.rate ? a : best), null);

  if (weakest && strongest && weakest !== strongest && weakest.mentions === 0 && strongest.mentions > 0) {
    prescriptions.push({
      title: `${weakest.label}에는 아직 안 나와요`,
      body: `${strongest.label}는 ${strongest.mentions}회 언급했는데 ${weakest.label}는 0회예요. ${weakest.label}가 인용하는 출처에 우리 가게 정보가 있는지 먼저 확인하세요.`,
    });
  } else if (weakest && strongest && weakest !== strongest && weakest.rate < strongest.rate / 2) {
    prescriptions.push({
      title: `${weakest.label}에서 유독 약해요`,
      body: `${strongest.label} 언급률 ${Math.round(strongest.rate * 100)}%에 비해 ${weakest.label}는 ${Math.round(weakest.rate * 100)}%예요. 약한 AI가 주로 인용하는 출처부터 채우는 게 순서예요.`,
    });
  } else {
    prescriptions.push({
      title: 'AI마다 고르게 나오는 편이에요',
      body: '특정 AI에만 쏠리지 않았어요. 지금 인용되는 출처의 정보를 최신으로 유지하면 순위를 지키기 쉬워요.',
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
      body: '순위는 매주 다시 측정돼요. 소개 정보를 고친 뒤 다음 주 진단과 비교하면 효과가 보입니다.',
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
    name: c.name_ko || c.name || c.category || c.key || '',
    rank: c.rank ?? null,
    total: c.total ?? null,
    mentions4w: c.mentions_4w ?? null,
  }));

  // 추이는 대표 카테고리(첫 번째)의 points를 쓴다.
  const trendEntry = (overview.trend || [])[0];
  const trend = ((trendEntry && trendEntry.points) || []).map((p) => ({
    weekStart: p.week_start,
    rank: p.rank,
    total: p.total ?? null,
  }));

  const runs = overview.runs || [];
  const weekStart =
    (runs.length > 0 && runs[runs.length - 1].week_start) ||
    (trend.length > 0 && trend[trend.length - 1].weekStart) ||
    null;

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
    regions: (overview.regions || []).slice(0, 8).map((r) => ({
      name: regionName(r),
      category: r.category_key || '',
      rank: r.rank ?? null,
      total: r.total ?? null,
      weekStart: r.week_start || null,
    })),
    topQuestions: questions.slice(0, 6).map((q) => ({
      text: q.text,
      inclusionRate: q.inclusion_rate_4w ?? null,
      meanRank: q.mean_rank ?? null,
      appears: (q.inclusion_rate_4w ?? 0) > 0,
    })),
    weekStart,
  };
  const ai = diagnosis.aiMentions.filter((a) => a.trials >= 3);
  const strongest = ai.reduce((b, a) => (!b || a.rate > b.rate ? a : b), null);
  const weakest = ai.reduce((b, a) => (!b || a.rate < b.rate ? a : b), null);
  diagnosis.aiContrast =
    strongest && weakest && strongest.label !== weakest.label
      ? `${strongest.label}에서는 ${Math.round(strongest.rate * 100)}% 등장하는데, ${weakest.label}에서는 ${Math.round(weakest.rate * 100)}%예요.`
      : '';
  const best = categories.filter((c) => c.rank).sort((a, b) => a.rank - b.rank)[0];
  diagnosis.headline =
    diagnosis.grade.level === 'green'
      ? `AI가 이미 추천하고 있어요${best ? ` — ${best.name} ${best.rank}위` : ''}. 지금 자리를 지키는 게 과제예요.`
      : diagnosis.grade.level === 'yellow'
        ? `가끔은 나오지만 아직 불안정해요${best ? ` — ${best.name} ${best.rank}위` : ''}. 약한 AI부터 채우면 올라가요.`
        : `AI 답변에 거의 안 나와요. 손님이 AI에게 물으면 경쟁 가게가 먼저 나와요.`;
  if (weekStart) {
    const next = new Date(`${weekStart}T00:00:00Z`);
    next.setUTCDate(next.getUTCDate() + 7);
    diagnosis.nextWeekStart = next.toISOString().slice(0, 10);
  }
  const t = diagnosis.trend;
  diagnosis.rankDelta = t.length >= 2 ? t[t.length - 2].rank - t[t.length - 1].rank : null;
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
  cacheSet(cacheKey, diagnosis, CACHE_TTL_MS);
  return diagnosis;
}

module.exports = { diagnose, toDiagnosis, aggregateAiMentions, buildPrescriptions, gradeOf, serviceLabel };
