'use strict';

// GET /api/diagnose?q=브랜드명        실제 GenRank API로 진단
// GET /api/diagnose?q=브랜드명&demo=1 예시 데이터로 진단 (목업 표시 포함)

const { diagnose } = require('../lib/genrank');
const { demoDiagnosis } = require('../lib/demo');

module.exports = async function handler(req, res) {
  const query = String((req.query && req.query.q) || '').trim();
  const demo = req.query && (req.query.demo === '1' || req.query.demo === 'true');

  if (!query) {
    res.status(400).json({ error: '브랜드명을 넣어 주세요.', code: 'EMPTY_QUERY' });
    return;
  }
  if (query.length > 100) {
    res.status(400).json({ error: '브랜드명이 너무 길어요.', code: 'QUERY_TOO_LONG' });
    return;
  }

  if (demo) {
    res.status(200).json(demoDiagnosis(query));
    return;
  }

  try {
    const diagnosis = await diagnose(query);
    res.status(200).json(diagnosis);
  } catch (error) {
    if (error.code === 'NO_KEY') {
      res.status(503).json({
        error: '아직 실제 측정을 불러올 수 없어요. 예시 데이터로 먼저 둘러보세요.',
        code: 'NO_KEY',
      });
    } else if (error.code === 'RATE_LIMIT') {
      res.status(429).json({
        error: '조회가 잠시 몰렸어요. 조금 뒤에 다시 눌러 주세요.',
        code: 'RATE_LIMIT',
      });
    } else {
      res.status(502).json({
        error: '측정 데이터를 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요.',
        code: 'API_ERROR',
      });
    }
  }
};
