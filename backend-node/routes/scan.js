const express = require('express');
const router = express.Router();
const {
  scanUrlWithDB,
  scanEmailWithDB,
  scanPhoneWithDB,
  getAvailableDataStats,
  formatScanResponse
} = require('../services/scanService');
const { sendToGemini } = require('../services/aiService');
const { optionalAuth } = require('../middleware/auth');
const { checkScanLimit } = require('../middleware/subscription');
const { recordUsage, resolveTextRequestType } = require('../services/usageService');

/**
 * @route   GET /api/scan/stats
 * @desc    Trình bày phạm vi dữ liệu có sẵn đang dùng để đối chiếu
 * @access  Public
 */
router.get('/stats', async (req, res) => {
  try {
    const stats = await getAvailableDataStats();
    res.json({
      success: true,
      data: {
        ...stats,
        limitations: [
          'Chỉ đọc cấu trúc tên miền/chuỗi URL, chưa truy cập nội dung HTML trang web đích.',
          'Chưa kiểm tra trực tiếp tuổi đời tên miền (WHOIS) hoặc chứng chỉ SSL theo thời gian thực.',
          'Kết quả dựa trên kho dữ liệu nội bộ AICEE và mang tính hỗ trợ xác minh.'
        ]
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Không thể tải thông tin kho dữ liệu' });
  }
});

/**
 * @route   POST /api/scan/url
 * @desc    Kiểm tra tên miền/URL (đối chiếu Resource DB + quy tắc kỹ thuật)
 * @access  Public
 */
router.post('/url', optionalAuth, checkScanLimit, async (req, res) => {
  try {
    const { url } = req.body;

    if (!url) {
      return res.status(400).json({
        success: false,
        message: 'Vui lòng cung cấp URL cần kiểm tra'
      });
    }

    // Phân tích heuristic + đối chiếu Resource MongoDB
    const scanResult = await scanUrlWithDB(url);
    const formatted = formatScanResponse('url', scanResult);
    await recordUsage({ userId: req.user?.id || null, requestType: 'scan_rule', source: 'scan_url' });

    // Tạo text phản hồi chi tiết
    let responseText = `**Kiểm tra URL: ${url}**\n\n`;
    responseText += `${formatted.text}`;

    if (scanResult.details.hostname) {
      responseText += `\n\n**Thông tin kỹ thuật đọc được từ chuỗi URL:**\n`;
      responseText += `• Tên miền: ${scanResult.details.hostname}\n`;
      responseText += `• Giao thức: ${scanResult.details.isHttps ? 'HTTPS (Có mã hóa truyền tải)' : 'HTTP (Không mã hóa)'}\n`;
      responseText += `• Điểm tham khảo: ${scanResult.score}/100`;
    }

    res.json({
      success: true,
      data: {
        url,
        status: scanResult.status,
        score: scanResult.score,
        message: responseText,
        issues: scanResult.issues,
        details: scanResult.details,
        recommendations: formatted.recommendations,
        timestamp: new Date().toISOString()
      }
    });
  } catch (error) {
    console.error('URL scan error:', error);
    res.status(500).json({
      success: false,
      message: 'Lỗi khi kiểm tra URL'
    });
  }
});

/**
 * @route   POST /api/scan/email
 * @desc    Phân tích email lừa đảo
 * @access  Public
 */
router.post('/email', optionalAuth, checkScanLimit, async (req, res) => {
  try {
    const { email, subject, body } = req.body;

    if (!email) {
      return res.status(400).json({
        success: false,
        message: 'Vui lòng cung cấp địa chỉ email cần kiểm tra'
      });
    }

    const scanResult = await scanEmailWithDB(email, subject || '', body || '');
    const formatted = formatScanResponse('email', scanResult);
    await recordUsage({ userId: req.user?.id || null, requestType: 'scan_rule', source: 'scan_email' });

    let responseText = `**Phân tích Email: ${email}**\n\n`;
    responseText += formatted.text;

    res.json({
      success: true,
      data: {
        email,
        status: scanResult.status,
        score: scanResult.score,
        message: responseText,
        issues: scanResult.issues,
        details: scanResult.details,
        recommendations: formatted.recommendations,
        timestamp: new Date().toISOString()
      }
    });
  } catch (error) {
    console.error('Email scan error:', error);
    res.status(500).json({
      success: false,
      message: 'Lỗi khi phân tích email'
    });
  }
});

/**
 * @route   POST /api/scan/phone
 * @desc    Xác minh số điện thoại
 * @access  Public
 */
router.post('/phone', optionalAuth, checkScanLimit, async (req, res) => {
  try {
    const { phone } = req.body;

    if (!phone) {
      return res.status(400).json({
        success: false,
        message: 'Vui lòng cung cấp số điện thoại cần kiểm tra'
      });
    }

    const scanResult = await scanPhoneWithDB(phone);
    const formatted = formatScanResponse('phone', scanResult);
    await recordUsage({ userId: req.user?.id || null, requestType: 'scan_rule', source: 'scan_phone' });

    let responseText = `**Xác minh Số Điện Thoại: ${phone}**\n\n`;
    responseText += formatted.text;

    res.json({
      success: true,
      data: {
        phone,
        status: scanResult.status,
        score: scanResult.score,
        message: responseText,
        issues: scanResult.issues,
        details: scanResult.details,
        recommendations: formatted.recommendations,
        timestamp: new Date().toISOString()
      }
    });
  } catch (error) {
    console.error('Phone scan error:', error);
    res.status(500).json({
      success: false,
      message: 'Lỗi khi xác minh số điện thoại'
    });
  }
});

/**
 * @route   POST /api/scan/quick
 * @desc    Quét nhanh - tự động nhận diện loại input (URL/email/phone)
 * @access  Public
 */
router.post('/quick', optionalAuth, checkScanLimit, async (req, res) => {
  try {
    const { input } = req.body;

    if (!input) {
      return res.status(400).json({
        success: false,
        message: 'Vui lòng cung cấp nội dung cần kiểm tra'
      });
    }

    const trimmed = input.trim();

    // Tự động nhận diện loại
    const urlRegex = /(https?:\/\/[^\s]+|www\.[^\s]+)/i;
    const emailRegex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
    const phoneRegex = /^(\+84|0)[0-9]{8,10}$/;

    let scanResult, type;

    if (urlRegex.test(trimmed)) {
      type = 'url';
      scanResult = await scanUrlWithDB(trimmed);
    } else if (emailRegex.test(trimmed)) {
      type = 'email';
      scanResult = await scanEmailWithDB(trimmed);
    } else if (phoneRegex.test(trimmed.replace(/[\s\-]/g, ''))) {
      type = 'phone';
      scanResult = await scanPhoneWithDB(trimmed);
    } else {
      // Dùng AI để phân tích text chung
      const aiResponse = await sendToGemini(trimmed);
      await recordUsage({
        userId: req.user?.id || null,
        requestType: resolveTextRequestType(aiResponse.source),
        model: aiResponse.modelUsed || null,
        source: aiResponse.source || null,
        usage: aiResponse.usage || null
      });
      return res.json({
        success: true,
        data: {
          input: trimmed,
          type: 'general',
          status: aiResponse.status || 'info',
          message: aiResponse.text,
          recommendations: aiResponse.recommendations || [],
          timestamp: new Date().toISOString()
        }
      });
    }

    const formatted = formatScanResponse(type, scanResult);
    await recordUsage({ userId: req.user?.id || null, requestType: 'scan_rule', source: `scan_${type}` });

    res.json({
      success: true,
      data: {
        input: trimmed,
        type,
        status: scanResult.status,
        score: scanResult.score,
        message: formatted.text,
        issues: scanResult.issues,
        recommendations: formatted.recommendations,
        timestamp: new Date().toISOString()
      }
    });
  } catch (error) {
    console.error('Quick scan error:', error);
    res.status(500).json({
      success: false,
      message: 'Lỗi khi quét nhanh'
    });
  }
});

module.exports = router;
