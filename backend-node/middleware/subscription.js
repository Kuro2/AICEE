const { UserModel } = require('../models/User');
const { getEffectivePlanStatus } = require('../services/usageService');

/**
 * Kiem tra & tieu thu 1 luot su dung tren object user (pure decision + mutation tren user instance).
 * Tra ve { allowed, statusCode, payload, quotaInfo }.
 */
function applyQuotaCheck(user, now = new Date()) {
  const status = getEffectivePlanStatus(user, now);

  if (status.isExpired) {
    return {
      allowed: false,
      statusCode: 403,
      payload: {
        success: false,
        isLimitReached: true,
        isPlanExpired: true,
        plan: status.rawPlan,
        subscriptionExpires: status.subscriptionExpires,
        message: `Gói ${status.planConfig.name} của bạn đã hết hạn. Vui lòng gia hạn để tiếp tục sử dụng.`
      }
    };
  }

  if (status.rawPlan === 'free') {
    if (status.usedCount >= status.limit) {
      return {
        allowed: false,
        statusCode: 403,
        payload: {
          success: false,
          isLimitReached: true,
          plan: 'free',
          quotaPeriod: 'lifetime',
          limit: status.limit,
          usedCount: status.usedCount,
          message: `Bạn đã sử dụng hết ${status.limit} lượt quét miễn phí trọn đời của gói Free. Vui lòng nâng cấp lên gói Premium (10 lượt/ngày) hoặc Business (20 lượt/người/ngày) để tiếp tục.`
        }
      };
    }

    const nextUsed = status.usedCount + 1;
    user.freeLifetimeUsed = nextUsed;
    user.scanCount = nextUsed;
    return {
      allowed: true,
      quotaInfo: {
        plan: 'free',
        quotaPeriod: 'lifetime',
        limit: status.limit,
        usedCount: nextUsed,
        remaining: Math.max(0, status.limit - nextUsed)
      }
    };
  }

  // Cac goi tra phi dang hoat dong: ap dung reset theo ngay
  if (status.needsDailyReset) {
    user.scanCount = 0;
    user.lastScanReset = status.today;
  }

  if (status.limit !== null && status.usedCount >= status.limit) {
    return {
      allowed: false,
      statusCode: 403,
      payload: {
        success: false,
        isLimitReached: true,
        plan: status.rawPlan,
        quotaPeriod: 'daily',
        limit: status.limit,
        usedCount: status.usedCount,
        message: `Bạn đã đạt giới hạn ${status.limit} lượt quét hôm nay của gói ${status.planConfig.name}. Hạn mức sẽ làm mới vào ngày mai.`
      }
    };
  }

  const nextUsed = status.usedCount + 1;
  user.scanCount = nextUsed;
  if (!user.lastScanReset || status.needsDailyReset) {
    user.lastScanReset = status.today;
  }

  return {
    allowed: true,
    quotaInfo: {
      plan: status.rawPlan,
      quotaPeriod: status.quotaPeriod,
      limit: status.limit,
      usedCount: nextUsed,
      remaining: status.limit === null ? null : Math.max(0, status.limit - nextUsed)
    }
  };
}

/**
 * Middleware kiem tra han muc goi dich vu truoc khi thuc hien AI chat / scan / upload.
 */
async function checkScanLimit(req, res, next) {
  if (!req.user) {
    return res.status(401).json({
      success: false,
      message: 'Vui lòng đăng nhập để sử dụng tính năng Quét.'
    });
  }

  try {
    const user = await UserModel.findById(req.user.id);
    if (!user) return res.status(401).json({ success: false, message: 'User not found' });

    const decision = applyQuotaCheck(user, new Date());
    if (!decision.allowed) {
      return res.status(decision.statusCode).json(decision.payload);
    }

    await user.save();
    req.quotaInfo = decision.quotaInfo;
    next();
  } catch (error) {
    console.error('checkScanLimit error:', error);
    res.status(500).json({ success: false, message: 'Lỗi kiểm tra giới hạn gói cước' });
  }
}

module.exports = { checkScanLimit, applyQuotaCheck };
