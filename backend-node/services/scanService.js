// scanService.js - Phân tích tên miền, email, SĐT kết hợp đối chiếu dữ liệu nội bộ AICEE
const mongoose = require('mongoose');
const Resource = require('../models/Resource');

// Danh sách tên miền rút gọn thường bị lợi dụng che giấu đích đến
const SHORTENER_DOMAINS = [
  'bit.ly', 'tinyurl.com', 'goo.gl', 't.co', 's.id', 'rebrand.ly', 'cutt.ly', 'rb.gy'
];

const PHISHING_KEYWORDS = [
  'verify-account', 'confirm-identity', 'suspended-account',
  'update-payment', 'update-info', 'prize-winner', 'free-gift',
  'urgent-action', 'click-here-now', 'limited-time-offer',
  'xacthuc', 'phatnguoi', 'nhan-thuong', 'nhanqua', 'trungthuong'
];

const SUSPICIOUS_TLDS = ['.xyz', '.top', '.club', '.online', '.site', '.store', '.tk', '.ml', '.ga', '.cf', '.cc'];

const SPAM_PHONE_PREFIXES = ['1900', '1800']; // Đầu số dịch vụ có thể tính cước cao

// Thương hiệu/cơ quan hay bị giả mạo kèm domain chính thức tương ứng
const PROTECTED_BRANDS = [
  { keyword: 'vietcombank', officialDomains: ['vietcombank.com.vn'] },
  { keyword: 'techcombank', officialDomains: ['techcombank.com.vn', 'techcombank.com'] },
  { keyword: 'bidv', officialDomains: ['bidv.com.vn'] },
  { keyword: 'mbbank', officialDomains: ['mbbank.com.vn'] },
  { keyword: 'agribank', officialDomains: ['agribank.com.vn'] },
  { keyword: 'vpbank', officialDomains: ['vpbank.com.vn'] },
  { keyword: 'sacombank', officialDomains: ['sacombank.com.vn'] },
  { keyword: 'vneid', officialDomains: ['vneid.gov.vn'] },
  { keyword: 'dichvucong', officialDomains: ['dichvucong.gov.vn'] },
  { keyword: 'baohiemxahoi', officialDomains: ['baohiemxahoi.gov.vn'] },
  { keyword: 'csgt', officialDomains: ['csgt.vn'] },
  { keyword: 'shopee', officialDomains: ['shopee.vn', 'shopee.com'] },
  { keyword: 'lazada', officialDomains: ['lazada.vn'] },
  { keyword: 'momo', officialDomains: ['momo.vn'] }
];

// Whitelist tham chiếu cơ bản khi chạy offline (đồng bộ với seed mẫu trong server.js)
const BASELINE_WHITELIST_DOMAINS = [
  'dichvucong.gov.vn', 'mic.gov.vn', 'gdt.gov.vn', 'chinhphu.vn', 'vneid.gov.vn',
  'vietcombank.com.vn', 'techcombank.com.vn', 'bidv.com.vn', 'mbbank.com.vn',
  'evn.com.vn', 'evnhanoi.vn', 'vng.com.vn', 'vietnamairlines.com',
  'vnexpress.net', 'dantri.com.vn', 'tuoitre.vn', 'thanhnien.vn',
  'fpt.edu.vn', 'daihoc.fpt.edu.vn', 'google.com', 'accounts.google.com', 'netflix.com'
];

// Cache ngắn hạn danh sách Resource từ MongoDB để hạn chế truy vấn lặp
let resourceCache = { data: [], loadedAt: 0 };
const RESOURCE_CACHE_TTL_MS = 15000;

function extractHostname(rawInput) {
  if (!rawInput || typeof rawInput !== 'string') return '';
  const trimmed = rawInput.trim().toLowerCase();
  try {
    const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    return new URL(withProto).hostname.replace(/^www\./, '');
  } catch (e) {
    return trimmed.replace(/^https?:\/\//i, '').replace(/^www\./, '').split(/[/?#]/)[0];
  }
}

function isDomainExactOrSubdomain(hostname, rootDomain) {
  if (!hostname || !rootDomain || !rootDomain.includes('.')) return false;
  return hostname === rootDomain || hostname.endsWith(`.${rootDomain}`);
}

function normalizePhoneDigits(phone) {
  let digits = String(phone || '').replace(/[\s\-\+\(\)\.]/g, '');
  if (digits.startsWith('84') && digits.length >= 10) {
    digits = `0${digits.slice(2)}`;
  }
  return digits;
}

async function getResourceEntries(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && resourceCache.data.length > 0 && (now - resourceCache.loadedAt) < RESOURCE_CACHE_TTL_MS) {
    return resourceCache.data;
  }

  if (mongoose.connection && mongoose.connection.readyState === 1) {
    try {
      const docs = await Resource.find({})
        .select('isSafe type name address description')
        .lean();
      resourceCache = { data: docs, loadedAt: now };
      return docs;
    } catch (err) {
      console.warn('Không thể truy vấn Resource DB, dùng dữ liệu cục bộ:', err.message);
    }
  }
  return resourceCache.data;
}

function matchResourceEntry(kind, rawValue, entries = []) {
  if (!entries || entries.length === 0) return null;
  const valLower = String(rawValue || '').trim().toLowerCase();

  if (kind === 'url') {
    const host = extractHostname(valLower);
    for (const item of entries) {
      const addrHost = extractHostname(item.address || '');
      if (addrHost && isDomainExactOrSubdomain(host, addrHost)) {
        return item;
      }
    }
    return null;
  }

  if (kind === 'email') {
    const emailDomain = valLower.includes('@') ? valLower.split('@')[1] : '';
    for (const item of entries) {
      const addr = String(item.address || '').trim().toLowerCase();
      if (!addr) continue;
      if (addr === valLower) return item;
      if (!addr.includes('@') && emailDomain && isDomainExactOrSubdomain(emailDomain, extractHostname(addr))) {
        return item;
      }
    }
    return null;
  }

  if (kind === 'phone') {
    const targetDigits = normalizePhoneDigits(valLower);
    if (!targetDigits) return null;
    for (const item of entries) {
      const rawAddr = String(item.address || '').trim().toLowerCase();
      // Bỏ qua mẫu ẩn số dạng 0987.xxx.999 khi so khớp thuê bao thật
      if (rawAddr.includes('x')) continue;
      const addrDigits = normalizePhoneDigits(rawAddr);
      if (addrDigits && addrDigits === targetDigits) {
        return item;
      }
    }
    return null;
  }

  return null;
}

// Hàm phân tích URL (chỉ đọc chuỗi URL/tên miền và đối chiếu danh sách nội bộ nếu có)
function analyzeUrl(url, options = {}) {
  const resources = options.resources || [];
  const result = {
    url,
    status: 'info',
    score: 100, // Thang điểm gốc trước khi trừ rủi ro; nếu domain lạ không thuộc whitelist sẽ hạ về 65 (info)
    issues: [],
    reasons: [],
    details: {}
  };

  try {
    const urlObj = new URL(url.startsWith('http') ? url : `https://${url}`);
    const hostname = urlObj.hostname.toLowerCase().replace(/^www\./, '');
    const protocol = urlObj.protocol;

    // 1. Đối chiếu cơ sở dữ liệu Resource (nếu có)
    const dbMatch = matchResourceEntry('url', url, resources);
    const isBaselineSafe = BASELINE_WHITELIST_DOMAINS.some(d => isDomainExactOrSubdomain(hostname, d));
    const isTrustedGovEdu = hostname.endsWith('.gov.vn') || hostname.endsWith('.edu.vn');

    if (dbMatch && dbMatch.isSafe === false) {
      result.issues.push(`Tên miền trùng khớp Danh sách Cảnh báo đen nội bộ (${dbMatch.description || 'Đã bị báo cáo rủi ro'})`);
      result.score = 10;
    }

    // 2. Kiểm tra HTTPS
    if (protocol === 'http:') {
      result.issues.push('Giao thức HTTP không mã hóa (thiếu HTTPS)');
      result.score -= 20;
    }

    // 3. Kiểm tra TLD nhạy cảm
    const hasSuspiciousTld = SUSPICIOUS_TLDS.some(tld => hostname.endsWith(tld));
    if (hasSuspiciousTld) {
      result.issues.push('Đuôi tên miền (TLD) thường gặp trong các trang giả mạo giá rẻ, cần xác minh kỹ');
      result.score -= 25;
    }

    // 4. Kiểm tra từ khóa lừa đảo trong URL
    const hasPhishingKeyword = PHISHING_KEYWORDS.some(k => url.toLowerCase().includes(k));
    if (hasPhishingKeyword) {
      result.issues.push('Chuỗi URL chứa từ khóa thường dùng trong kịch bản lừa đảo');
      result.score -= 30;
    }

    // 5. Kiểm tra mạo danh thương hiệu / cơ quan nhà nước
    const impersonatedBrand = PROTECTED_BRANDS.find(
      b => hostname.includes(b.keyword) && !b.officialDomains.some(od => isDomainExactOrSubdomain(hostname, od))
    );
    if (impersonatedBrand) {
      result.issues.push(`Tên miền chứa từ khóa "${impersonatedBrand.keyword}" nhưng không thuộc tên miền chính thức (${impersonatedBrand.officialDomains.join(', ')})`);
      result.score -= 65;
    }

    // 6. Kiểm tra IP thay vì domain
    const ipRegex = /^(\d{1,3}\.){3}\d{1,3}$/;
    const isDirectIp = ipRegex.test(hostname);
    if (isDirectIp) {
      result.issues.push('URL dùng địa chỉ IP trực tiếp thay vì tên miền định danh');
      result.score -= 35;
    }

    // 7. Kiểm tra cấu trúc domain dài / nhiều dấu gạch ngang
    if (hostname.length > 40) {
      result.issues.push('Tên miền dài bất thường');
      result.score -= 10;
    }
    if ((hostname.match(/-/g) || []).length > 3) {
      result.issues.push('Tên miền chứa nhiều dấu gạch ngang');
      result.score -= 10;
    }

    // 8. Kiểm tra link rút gọn che giấu đích đến
    const isShortener = SHORTENER_DOMAINS.includes(hostname);
    if (isShortener) {
      result.issues.push('Đây là liên kết rút gọn che giấu địa chỉ đích; hệ thống chưa tự bung link để kiểm tra trang cuối');
      result.score -= 25;
    }

    // Xác định trạng thái & Whitelist
    const isWhitelisted = (dbMatch && dbMatch.isSafe === true) || isBaselineSafe || (isTrustedGovEdu && !impersonatedBrand && protocol === 'https:');

    if (dbMatch && dbMatch.isSafe === false) {
      result.status = 'danger';
    } else if (result.score < 40) {
      result.status = 'danger';
    } else if (result.issues.length > 0 || result.score < 70) {
      result.status = 'warning';
    } else if (isWhitelisted) {
      result.score = 92;
      result.status = 'safe';
      result.reasons.push(
        dbMatch?.isSafe
          ? `Tên miền khớp với Whitelist nội bộ AICEE (${dbMatch.name || dbMatch.address})`
          : 'Tên miền khớp danh mục tổ chức/cơ quan định danh uy tín và có HTTPS'
      );
    } else {
      // Domain lạ chưa có trong Whitelist lẫn Blacklist => không khẳng định an toàn
      result.status = 'info';
      result.score = 65;
      result.reasons.push('Chưa thấy dấu hiệu xấu trên bề mặt chuỗi URL, nhưng tên miền này chưa có trong kho Whitelist/Blacklist nội bộ');
    }

    result.score = Math.max(0, Math.min(100, result.score));
    result.details = {
      hostname,
      protocol,
      hasSuspiciousTld,
      hasPhishingKeyword,
      hasImpersonation: !!impersonatedBrand,
      isDirectIp,
      isShortener,
      isHttps: protocol === 'https:',
      domainLength: hostname.length,
      dbMatched: dbMatch ? { isSafe: dbMatch.isSafe, name: dbMatch.name, address: dbMatch.address } : null,
      isWhitelisted
    };
  } catch (e) {
    result.issues.push('URL không đúng định dạng chuẩn hoặc không thể phân tích');
    result.score = 20;
    result.status = 'warning';
  }

  return result;
}

// Hàm phân tích email
function analyzeEmail(email, subject = '', body = '', options = {}) {
  const resources = options.resources || [];
  const result = {
    email,
    status: 'info',
    score: 75,
    issues: [],
    reasons: [],
    details: {}
  };

  const emailLower = String(email || '').trim().toLowerCase();
  const emailDomain = emailLower.includes('@') ? emailLower.split('@')[1] : '';
  const fullContent = `${subject} ${body}`.toLowerCase();

  // Kiểm tra format email
  const emailRegex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
  if (!emailRegex.test(emailLower)) {
    result.issues.push('Định dạng địa chỉ email không hợp lệ');
    result.score -= 45;
  }

  // Đối chiếu DB Resource
  const dbMatch = matchResourceEntry('email', emailLower, resources);
  if (dbMatch && dbMatch.isSafe === false) {
    result.issues.push(`Email trùng khớp Danh sách Cảnh báo đen nội bộ (${dbMatch.description || 'Đã bị báo cáo'})`);
    result.score = 10;
  }

  // Kiểm tra domain email tạm thời
  const tempEmailDomains = [
    'tempmail.com', 'guerrillamail.com', 'throwam.com', 'mailnull.com',
    'sharklasers.com', 'yopmail.com', 'maildrop.cc', '10minutemail.com'
  ];
  const hasTempDomain = tempEmailDomains.some(d => emailLower.includes(d));
  if (hasTempDomain) {
    result.issues.push('Email xuất phát từ dịch vụ hộp thư tạm thời (dễ bị dùng ẩn danh lừa đảo)');
    result.score -= 45;
  }

  // Kiểm tra đuôi domain mới / kém phổ biến
  const hasSuspiciousDomainTld = SUSPICIOUS_TLDS.some(tld => emailDomain.endsWith(tld));
  if (hasSuspiciousDomainTld && !hasTempDomain) {
    result.issues.push(`Tên miền người gửi (@${emailDomain}) sử dụng đuôi ít phổ biến, cần xác minh đơn vị gửi`);
    result.score -= 20;
  }

  // Kiểm tra nội dung email
  const urgencyKeywords = ['khẩn cấp', 'ngay lập tức', 'urgent', 'immediate', 'verify now', 'xác nhận ngay', 'tạm ngưng', 'trong 24h'];
  const hasUrgency = urgencyKeywords.some(k => fullContent.includes(k));
  if (hasUrgency) {
    result.issues.push('Nội dung tạo áp lực thời gian, thúc ép xử lý gấp');
    result.score -= 20;
  }

  const sensitiveRequests = ['mật khẩu', 'password', 'otp', 'mã xác nhận', 'số tài khoản', 'thẻ tín dụng', 'credit card', 'cvv'];
  const negatedSensitive =
    fullContent.includes('không yêu cầu cung cấp otp') ||
    fullContent.includes('không yêu cầu otp') ||
    fullContent.includes('không bao giờ yêu cầu') ||
    fullContent.includes('không hỏi mật khẩu');
  const hasSensitiveRequest = !negatedSensitive && sensitiveRequests.some(k => fullContent.includes(k));
  if (hasSensitiveRequest) {
    result.issues.push('Nội dung yêu cầu thông tin nhạy cảm (mật khẩu, OTP, thẻ)');
    result.score -= 35;
  }

  const moneyKeywords = ['chuyển tiền', 'phí chuyển tiền', 'transfer', 'wire', 'western union', 'bitcoin', 'gift card'];
  const hasMoney = moneyKeywords.some(k => fullContent.includes(k));
  if (hasMoney) {
    result.issues.push('Nội dung liên quan đến yêu cầu chuyển tiền hoặc đóng phí trước');
    result.score -= 30;
  }

  const isBaselineSafeDomain = BASELINE_WHITELIST_DOMAINS.some(d => isDomainExactOrSubdomain(emailDomain, d))
    || emailDomain.endsWith('.gov.vn') || emailDomain.endsWith('.edu.vn');
  const isWhitelisted = ((dbMatch && dbMatch.isSafe === true) || isBaselineSafeDomain)
    && !hasUrgency && !hasSensitiveRequest && !hasMoney && !hasTempDomain;

  result.score = Math.max(0, Math.min(100, result.score));

  if ((dbMatch && dbMatch.isSafe === false) || result.score < 40) {
    result.status = 'danger';
  } else if (result.issues.length > 0 || result.score < 70) {
    result.status = 'warning';
  } else if (isWhitelisted) {
    result.score = 90;
    result.status = 'safe';
    result.reasons.push(`Tên miền gửi (@${emailDomain}) khớp với danh mục tổ chức chính thống và nội dung không có yêu cầu nhạy cảm`);
  } else {
    result.status = 'info';
    result.score = 70;
    result.reasons.push('Chưa thấy từ khóa lừa đảo rõ ràng, nhưng hệ thống không xác thực được chữ ký SPF/DKIM thực tế của máy chủ gửi');
  }

  result.details = {
    emailDomain,
    hasTempDomain,
    hasSuspiciousDomainTld,
    hasUrgency,
    hasSensitiveRequest,
    hasMoney,
    dbMatched: dbMatch ? { isSafe: dbMatch.isSafe, name: dbMatch.name, address: dbMatch.address } : null,
    isWhitelisted
  };

  return result;
}

// Hàm phân tích số điện thoại
function analyzePhone(phone, options = {}) {
  const resources = options.resources || [];
  const result = {
    phone,
    status: 'info',
    score: 75,
    issues: [],
    reasons: [],
    details: {}
  };

  const cleanPhone = normalizePhoneDigits(phone);

  // Đối chiếu DB Resource trước
  const dbMatch = matchResourceEntry('phone', phone, resources);
  if (dbMatch && dbMatch.isSafe === false) {
    result.issues.push(`Số điện thoại trùng khớp Danh sách Cảnh báo đen nội bộ (${dbMatch.description || 'Đã bị cộng đồng báo cáo'})`);
    result.score = 10;
    result.status = 'danger';
  } else if (dbMatch && dbMatch.isSafe === true) {
    result.reasons.push(`Số điện thoại khớp danh bạ xác thực nội bộ (${dbMatch.name || dbMatch.address})`);
    result.score = 90;
    result.status = 'safe';
  }

  // Kiểm tra định dạng số VN di động
  const vnPhoneRegex = /^(0)(3[2-9]|5[25689]|7[06-9]|8[0-9]|9[0-9])[0-9]{7}$/;
  const isVnPhone = vnPhoneRegex.test(cleanPhone);

  // Kiểm tra đầu số dịch vụ 1900/1800 (thường dài 8 hoặc 10 chữ số)
  const isPremiumPrefix = SPAM_PHONE_PREFIXES.some(p => cleanPhone.startsWith(p));
  const isValidHotlineLength = cleanPhone.length === 8 || cleanPhone.length === 10;

  if (isPremiumPrefix && isValidHotlineLength) {
    result.issues.push('Đầu số tổng đài 1900/1800 (lưu ý đầu số 1900 có thể tính cước phí cao; cần đối chiếu đúng tổng đài chính thức)');
    if (result.status !== 'danger') {
      result.score = 60;
      result.status = 'warning';
    }
  } else if (cleanPhone.length < 9 || cleanPhone.length > 13) {
    result.issues.push('Độ dài số điện thoại bất thường so với chuẩn viễn thông');
    result.score = Math.min(result.score, 25);
    result.status = 'danger';
  } else if (isVnPhone && result.status === 'info') {
    result.reasons.push('Định dạng thuê bao di động Việt Nam hợp lệ và hiện chưa trùng với bản ghi nào trong Danh sách Cảnh báo đen nội bộ AICEE');
  } else if (result.status === 'info') {
    result.issues.push('Đầu số chưa nhận diện được thuộc nhà mạng VN phổ biến hoặc là số cố định/quốc tế — chưa đủ dữ liệu xác minh');
    result.score = 60;
    result.status = 'warning';
  }

  result.details = {
    cleanPhone,
    isVnPhone,
    isPremiumRate: isPremiumPrefix && isValidHotlineLength,
    length: cleanPhone.length,
    dbMatched: dbMatch ? { isSafe: dbMatch.isSafe, name: dbMatch.name, address: dbMatch.address } : null
  };

  return result;
}

// Các hàm bất đồng bộ dùng trong API routes để truy vấn trực tiếp Resource MongoDB
async function scanUrlWithDB(url) {
  const resources = await getResourceEntries();
  return analyzeUrl(url, { resources });
}

async function scanEmailWithDB(email, subject = '', body = '') {
  const resources = await getResourceEntries();
  return analyzeEmail(email, subject, body, { resources });
}

async function scanPhoneWithDB(phone) {
  const resources = await getResourceEntries();
  return analyzePhone(phone, { resources });
}

async function getAvailableDataStats() {
  const resources = await getResourceEntries();
  const safeCount = resources.filter(r => r.isSafe === true).length;
  const unsafeCount = resources.filter(r => r.isSafe === false).length;
  return {
    dbConnected: mongoose.connection?.readyState === 1,
    resourceTotal: resources.length,
    safeCount,
    unsafeCount,
    baselineWhitelistCount: BASELINE_WHITELIST_DOMAINS.length
  };
}

// Format response thống nhất (không khẳng định tuyệt đối, giải thích rõ lý do & hạn chế)
function formatScanResponse(scanType, result) {
  const statusMessages = {
    safe: { label: 'ÍT DẤU HIỆU RỦI RO (THAM KHẢO)', badge: '[THAM KHẢO - ÍT RỦI RO]' },
    warning: { label: 'CẢNH GIÁC — CẦN XÁC MINH THÊM', badge: '[CẢNH GIÁC]' },
    danger: { label: 'RỦI RO CAO — NGHI NGỜ LỪA ĐẢO', badge: '[RỦI RO CAO]' },
    info: { label: 'THÔNG TIN — CHƯA ĐỦ DỮ LIỆU XÁC ĐỊNH', badge: '[CHƯA ĐỦ DỮ LIỆU]' }
  };

  const msg = statusMessages[result.status] || statusMessages.info;

  let text = `${msg.badge} ${msg.label} — Điểm tham khảo: ${result.score}/100\n\n`;

  text += `### 1. Vì sao hệ thống đưa ra nhận xét này\n`;
  if (scanType === 'url') {
    text += `• Kiểm tra cấu trúc chuỗi URL/tên miền (giao thức HTTPS/HTTP, đuôi tên miền TLD, ký tự mạo danh thương hiệu, địa chỉ IP, link rút gọn).\n`;
    text += `• Đối chiếu với kho dữ liệu Whitelist/Blacklist nội bộ của AICEE.\n`;
  } else if (scanType === 'email') {
    text += `• Kiểm tra định dạng hòm thư, tên miền dịch vụ email tạm thời và đối chiếu kho dữ liệu nội bộ AICEE.\n`;
    text += `• Phân tích từ khóa ngữ cảnh (thúc ép khẩn cấp, yêu cầu OTP/mật khẩu, đòi phí chuyển tiền).\n`;
  } else if (scanType === 'phone') {
    text += `• Đối chiếu với danh sách số điện thoại cảnh báo trong cơ sở dữ liệu nội bộ AICEE.\n`;
    text += `• Kiểm tra độ dài và định dạng đầu số viễn thông Việt Nam (di động, đầu số 1900/1800).\n`;
  } else {
    text += `• Phân tích tự động dựa trên bộ quy tắc và kho dữ liệu sẵn có của AICEE.\n`;
  }
  if (result.reasons && result.reasons.length > 0) {
    text += result.reasons.map(r => `• ${r}`).join('\n') + `\n`;
  }
  text += `\n`;

  text += `### 2. Các dấu hiệu ghi nhận được\n`;
  if (result.issues.length > 0) {
    text += result.issues.map(i => `• ${i}`).join('\n') + `\n\n`;
  } else {
    text += `• Chưa phát hiện dấu hiệu bất thường rõ rệt trong phạm vi chuỗi dữ liệu đã nhập.\n\n`;
  }

  text += `### 3. Phạm vi và hạn chế của kết quả này\n`;
  if (scanType === 'url') {
    text += `• Hệ thống hiện chỉ đọc được bề mặt tên miền/URL và đối chiếu dữ liệu sẵn có trong AICEE; chưa truy cập đọc nội dung HTML bên trong trang, chưa kiểm tra tuổi đời tên miền (WHOIS) hay đích cuối của link rút gọn.\n\n`;
  } else if (scanType === 'email') {
    text += `• Hệ thống chỉ phân tích địa chỉ email và phần chữ bạn cung cấp; chưa kiểm tra được chữ ký xác thực máy chủ gửi (SPF/DKIM/DMARC) nên kẻ gian vẫn có thể giả mạo tên hiển thị.\n\n`;
  } else if (scanType === 'phone') {
    text += `• Việc chưa nằm trong danh sách báo cáo nội bộ không đồng nghĩa số điện thoại này an toàn; hệ thống không tra cứu được danh tính chủ thuê bao ngoài đời.\n\n`;
  } else {
    text += `• Kết quả chỉ mang tính hỗ trợ cảnh báo ban đầu dựa trên thông tin hiện có.\n\n`;
  }

  const recommendations = {
    safe: [
      'Vẫn kiểm tra kỹ từng ký tự tên miền trên thanh địa chỉ trước khi đăng nhập hoặc giao dịch',
      'Không chia sẻ mã OTP hoặc mật khẩu cho bất kỳ ai qua tin nhắn/cuộc gọi'
    ],
    warning: [
      'Cảnh giác và chưa vội chuyển tiền, đăng nhập hay bấm vào liên kết khi chưa xác minh rõ',
      'Chủ động kiểm chứng lại qua số điện thoại hoặc website chính thức của tổ chức liên quan',
      'Nếu là link rút gọn, chỉ mở khi biết chắc người gửi đáng tin cậy'
    ],
    danger: [
      'Không nhấp vào liên kết, không tải tệp đính kèm và không chuyển tiền',
      'Tuyệt đối không cung cấp mật khẩu, mã OTP hay mã PIN Smart OTP',
      'Chặn liên hệ và gửi báo cáo lên AICEE hoặc cơ quan chức năng để cảnh báo cộng đồng'
    ],
    info: [
      'Chưa đủ cơ sở để khẳng định an toàn 100%; hãy tự xác minh nguồn gửi trước khi thao tác nhạy cảm',
      'Báo cáo lại cho AICEE nếu phát hiện đối tượng này có hành vi lừa đảo'
    ]
  };

  const recList = recommendations[result.status] || recommendations.info;
  text += `### 4. Khuyến nghị xác minh thêm\n`;
  text += recList.map(r => `• ${r}`).join('\n');

  return {
    text,
    status: result.status,
    score: result.score,
    issues: result.issues,
    reasons: result.reasons || [],
    details: result.details,
    recommendations: recList
  };
}

module.exports = {
  analyzeUrl,
  analyzeEmail,
  analyzePhone,
  scanUrlWithDB,
  scanEmailWithDB,
  scanPhoneWithDB,
  getResourceEntries,
  getAvailableDataStats,
  formatScanResponse,
  extractHostname,
  BASELINE_WHITELIST_DOMAINS
};
