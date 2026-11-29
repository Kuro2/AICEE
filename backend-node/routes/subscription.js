const express = require('express');
const router = express.Router();
const { authenticate } = require('../middleware/auth');
const { UserModel } = require('../models/User');
const { getEffectivePlanStatus, normalizePlanId } = require('../services/usageService');

/**
 * @route   GET /api/subscription
 * @desc    Lấy thông tin gói cước và hạn mức hiện tại của người dùng
 * @access  Private
 */
router.get('/', authenticate, async (req, res) => {
  try {
    const user = await UserModel.findById(req.user.id);
    if (!user) return res.status(404).json({ success: false, message: 'User not found' });

    const status = getEffectivePlanStatus(user);

    res.json({
      success: true,
      data: {
        plan: status.rawPlan,
        effectivePlan: status.effectivePlan,
        scanCount: status.usedCount,
        usedCount: status.usedCount,
        limit: status.limit,
        remaining: status.remaining,
        quotaPeriod: status.quotaPeriod,
        isPaidPlan: status.isPaidPlan,
        isExpired: status.isExpired,
        subscriptionExpires: status.subscriptionExpires,
        freeLifetimeUsed: user.freeLifetimeUsed || 0,
        totalTokensUsed: user.totalTokensUsed || 0,
        totalEstimatedCostVnd: user.totalEstimatedCostVnd || 0,
        planConfig: status.planConfig
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
});

/**
 * @route   POST /api/subscription/upgrade
 * @desc    Nâng cấp gói cước
 * @access  Private
 */
router.post('/upgrade', authenticate, async (req, res) => {
  try {
    const { plan } = req.body;
    const validPlans = ['free', 'premium', 'business', 'api', 'platform-api'];

    if (!validPlans.includes(plan)) {
      return res.status(400).json({ success: false, message: 'Gói cước không hợp lệ: ' + plan });
    }

    const user = await UserModel.findById(req.user.id);
    if (!user) return res.status(404).json({ success: false, message: 'Không tìm thấy tài khoản người dùng' });

    // Cập nhật gói cước (chuan hoa 'api' -> 'platform-api')
    const normalizedPlan = normalizePlanId(plan);
    user.plan = normalizedPlan;

    // Nếu nâng cấp lên premium/business/platform-api, reset luot ngay va set han dung
    if (normalizedPlan !== 'free') {
      const expires = new Date();
      if (normalizedPlan === 'business') {
        expires.setFullYear(expires.getFullYear() + 1); // 1 năm
      } else {
        expires.setMonth(expires.getMonth() + 1); // 1 tháng
      }
      user.subscriptionExpires = expires;
      user.scanCount = 0;
      user.lastScanReset = new Date();
    } else {
      user.subscriptionExpires = null;
    }

    await user.save();

    res.json({
      success: true,
      message: `Đã nâng cấp lên gói ${plan.toUpperCase()} thành công!`,
      data: {
        plan: user.plan,
        subscriptionExpires: user.subscriptionExpires
      }
    });
  } catch (error) {
    console.error('Upgrade plan error:', error);
    res.status(500).json({ success: false, message: error.message || 'Lỗi khi nâng cấp gói cước' });
  }
});

module.exports = router;
