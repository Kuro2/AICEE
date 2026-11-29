const UsageLog = require('../models/UsageLog');
const { UserModel } = require('../models/User');

// Ty gia quy doi & don gia tham chieu Gemini API (USD / 1M tokens)
const USD_TO_VND = Number(process.env.USD_TO_VND_RATE) || 25400;

const MODEL_PRICING_USD_PER_1M = {
  'flash-lite': { input: 0.10, output: 0.40 },
  'flash': { input: 0.15, output: 0.60 }
};

/**
 * Cau hinh han muc goi dich vu AICEE (Giai doan 3):
 * - Free: 3 luot tron doi (khong reset hang ngay)
 * - Premium: 10 luot/ngay
 * - Business: 50 tai khoan thanh vien, 1.000 luot/ngay toan goi => 20 luot/nguoi/ngay
 * - Platform API (api / platform-api): khong gioi han tren giao dien nguoi dung
 */
const PLAN_CONFIG = {
  free: {
    id: 'free',
    name: 'Free',
    priceVnd: 0,
    quotaPeriod: 'lifetime',
    limit: 3,
    isPaid: false,
    description: '3 lượt quét AI miễn phí trọn đời'
  },
  premium: {
    id: 'premium',
    name: 'Premium',
    priceVnd: 49000,
    quotaPeriod: 'daily',
    limit: 10,
    isPaid: true,
    description: '10 lượt quét AI mỗi ngày'
  },
  business: {
    id: 'business',
    name: 'Business',
    priceVnd: 625000,
    quotaPeriod: 'daily',
    limit: 20,
    maxAccounts: 50,
    totalPoolDailyLimit: 1000,
    isPaid: true,
    description: '50 tài khoản · 1.000 lượt/ngày (20 lượt/người/ngày)'
  },
  'platform-api': {
    id: 'platform-api',
    name: 'Platform API',
    priceVnd: 2000000,
    quotaPeriod: 'unlimited',
    limit: null,
    isPaid: true,
    description: 'Không giới hạn lượt quét & tích hợp API'
  }
};

/**
 * Chuan hoa ten goi dich vu ('api' -> 'platform-api').
 */
function normalizePlanId(plan) {
  const normalized = String(plan || 'free').trim().toLowerCase();
  if (normalized === 'api' || normalized === 'platform-api') {
    return 'platform-api';
  }
  if (PLAN_CONFIG[normalized]) {
    return normalized;
  }
  return 'free';
}

function getPlanConfig(plan) {
  return PLAN_CONFIG[normalizePlanId(plan)];
}

/**
 * Tinh moc 00:00:00 ngay hien tai theo gio local server.
 */
function getStartOfToday(now = new Date()) {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

/**
 * Tinh trang thai goi dich vu & han muc hien tai cua user (khong ghi DB).
 */
function getEffectivePlanStatus(user, now = new Date()) {
  const rawPlan = normalizePlanId(user?.plan);
  const config = getPlanConfig(rawPlan);
  const today = getStartOfToday(now);
  const subscriptionExpires = user?.subscriptionExpires ? new Date(user.subscriptionExpires) : null;
  const isPaidPlan = config.isPaid;
  const isExpired = Boolean(
    isPaidPlan &&
    subscriptionExpires &&
    !Number.isNaN(subscriptionExpires.getTime()) &&
    subscriptionExpires.getTime() <= now.getTime()
  );

  if (rawPlan === 'free') {
    const usedCount = Math.max(0, Number(user?.freeLifetimeUsed ?? 0));
    const remaining = Math.max(0, config.limit - usedCount);
    return {
      rawPlan,
      effectivePlan: 'free',
      planConfig: config,
      isPaidPlan: false,
      isExpired: false,
      subscriptionExpires: null,
      quotaPeriod: config.quotaPeriod,
      limit: config.limit,
      usedCount,
      remaining,
      needsDailyReset: false,
      today
    };
  }

  const lastReset = user?.lastScanReset ? new Date(user.lastScanReset) : null;
  const needsDailyReset = !lastReset || Number.isNaN(lastReset.getTime()) || lastReset < today;
  const usedCount = needsDailyReset ? 0 : Math.max(0, Number(user?.scanCount ?? 0));
  const remaining = config.limit === null ? null : Math.max(0, config.limit - usedCount);

  return {
    rawPlan,
    effectivePlan: isExpired ? 'free' : rawPlan,
    planConfig: config,
    isPaidPlan,
    isExpired,
    subscriptionExpires,
    quotaPeriod: config.quotaPeriod,
    limit: config.limit,
    usedCount,
    remaining,
    needsDailyReset,
    today
  };
}

/**
 * Lay don gia input/output USD tren 1M token theo ten model Gemini.
 */
function getModelPricing(modelName) {
  const lower = String(modelName || '').toLowerCase();
  if (lower.includes('lite')) {
    return MODEL_PRICING_USD_PER_1M['flash-lite'];
  }
  return MODEL_PRICING_USD_PER_1M['flash'];
}

/**
 * Tinh chi phi uoc tinh (VND) tu usageMetadata cua Gemini.
 */
function calculateTokenCostVnd(usage, modelName) {
  if (!usage) return 0;
  const promptTokens = Math.max(0, Number(usage.promptTokenCount ?? usage.promptTokens ?? 0));
  const candidatesTokens = Math.max(0, Number(usage.candidatesTokenCount ?? usage.candidatesTokens ?? 0));
  if (promptTokens === 0 && candidatesTokens === 0) return 0;

  const pricing = getModelPricing(modelName);
  const usdCost =
    (promptTokens / 1_000_000) * pricing.input +
    (candidatesTokens / 1_000_000) * pricing.output;

  return Number((usdCost * USD_TO_VND).toFixed(4));
}

/**
 * Luu nhat ky token AI va cong don vao UserModel (khong lam gian doan request neu loi telemetry).
 */
async function recordUsage({ userId = null, sessionId = null, requestType, model = null, source = null, usage = null }) {
  try {
    const promptTokens = Math.max(0, Number(usage?.promptTokenCount ?? usage?.promptTokens ?? 0));
    const candidatesTokens = Math.max(0, Number(usage?.candidatesTokenCount ?? usage?.candidatesTokens ?? 0));
    const totalTokens = Math.max(
      promptTokens + candidatesTokens,
      Number(usage?.totalTokenCount ?? usage?.totalTokens ?? 0)
    );
    const estimatedCostVnd = calculateTokenCostVnd(
      { promptTokenCount: promptTokens, candidatesTokenCount: candidatesTokens },
      model
    );

    const logEntry = await UsageLog.create({
      userId: userId || null,
      sessionId: sessionId || null,
      requestType,
      model: model || null,
      source: source || null,
      promptTokens,
      candidatesTokens,
      totalTokens,
      estimatedCostVnd
    });

    if (userId && (totalTokens > 0 || estimatedCostVnd > 0)) {
      await UserModel.findByIdAndUpdate(userId, {
        $inc: {
          totalTokensUsed: totalTokens,
          totalEstimatedCostVnd: estimatedCostVnd
        }
      });
    }

    return logEntry;
  } catch (err) {
    console.warn('[UsageService] Loi ghi log token:', err.message);
    return null;
  }
}

/**
 * Anh xa source tra ve tu sendToGemini sang requestType cua UsageLog.
 */
function resolveTextRequestType(source) {
  if (source === 'gemini' || source === 'gemini-api') return 'text';
  return 'scan_rule';
}

/**
 * Anh xa source tra ve tu analyzeFile sang requestType cua UsageLog.
 */
function resolveFileRequestType(source) {
  if (source === 'gemini_vision' || source === 'gemini-vision') return 'image';
  if (source === 'qr_local' || source === 'qr_local_fallback') return 'qr_local';
  if (source === 'non_image_stub') return 'document_stub';
  return 'scan_rule';
}

/**
 * Luu nhat ky su dung cho ket qua analyzeFile (chat co file hoac /api/upload).
 */
async function recordAnalysisUsage({ userId = null, sessionId = null, analysis = {} }) {
  return recordUsage({
    userId,
    sessionId,
    requestType: resolveFileRequestType(analysis.source),
    model: analysis.modelUsed || null,
    source: analysis.source || null,
    usage: analysis.usage || null
  });
}

/**
 * Thoat ky tu dac biet truoc khi dua chuoi tim kiem vao MongoDB RegExp.
 */
function escapeRegex(value) {
  return String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Tao dieu kien loc MongoDB theo nhom goi cước (all / paid / free / premium / business / api).
 */
function buildPlanMatch(plan, { includeFreeFallback = false } = {}) {
  const key = String(plan || 'all').trim().toLowerCase();
  if (!key || key === 'all') return null;
  if (key === 'paid') {
    return { $in: ['premium', 'premium_monthly', 'business', 'business_yearly', 'api', 'platform-api'] };
  }
  if (key === 'free') {
    return includeFreeFallback ? { $in: ['free', null, ''] } : 'free';
  }
  if (key === 'api' || key === 'platform-api') {
    return { $in: ['api', 'platform-api'] };
  }
  if (key === 'premium') {
    return { $in: ['premium', 'premium_monthly'] };
  }
  if (key === 'business') {
    return { $in: ['business', 'business_yearly'] };
  }
  return key;
}

/**
 * Tong hop ket qua aggregate tu UsageLog thanh bao cao token & chi phi cho Admin.
 */
function summarizeTokenAgg(rows = []) {
  const aiTypes = new Set(['text', 'image', 'quiz']);
  const byType = {};
  let totalAiCalls = 0;
  let totalRequestsAllTypes = 0;
  let totalPromptTokens = 0;
  let totalCandidatesTokens = 0;
  let totalTokens = 0;
  let totalEstimatedCostVnd = 0;

  for (const row of rows) {
    const key = row._id || 'unknown';
    const calls = Number(row.calls || 0);
    const pTokens = Number(row.totalPromptTokens || 0);
    const cTokens = Number(row.totalCandidatesTokens || 0);
    const tTokens = Number(row.totalTokens || 0);
    const tCost = Number((row.totalCostVnd || 0).toFixed(2));

    byType[key] = {
      calls,
      totalPromptTokens: pTokens,
      totalCandidatesTokens: cTokens,
      totalTokens: tTokens,
      totalCostVnd: tCost,
      avgPromptTokens: calls > 0 ? Math.round(pTokens / calls) : 0,
      avgCandidatesTokens: calls > 0 ? Math.round(cTokens / calls) : 0,
      avgTotalTokens: calls > 0 ? Math.round(tTokens / calls) : 0,
      avgCostVnd: calls > 0 ? Number((tCost / calls).toFixed(2)) : 0
    };

    totalRequestsAllTypes += calls;
    if (aiTypes.has(key)) {
      totalAiCalls += calls;
    }
    totalPromptTokens += pTokens;
    totalCandidatesTokens += cTokens;
    totalTokens += tTokens;
    totalEstimatedCostVnd += Number(row.totalCostVnd || 0);
  }

  return {
    totalAiCalls,
    totalRequestsAllTypes,
    totalPromptTokens,
    totalCandidatesTokens,
    totalTokens,
    totalEstimatedCostVnd: Number(totalEstimatedCostVnd.toFixed(2)),
    byType,
    pricingAssumption: {
      usdToVnd: USD_TO_VND,
      ratesPer1M: MODEL_PRICING_USD_PER_1M
    }
  };
}

module.exports = {
  USD_TO_VND,
  MODEL_PRICING_USD_PER_1M,
  PLAN_CONFIG,
  normalizePlanId,
  getPlanConfig,
  getStartOfToday,
  getEffectivePlanStatus,
  calculateTokenCostVnd,
  recordUsage,
  resolveTextRequestType,
  resolveFileRequestType,
  recordAnalysisUsage,
  escapeRegex,
  buildPlanMatch,
  summarizeTokenAgg
};
