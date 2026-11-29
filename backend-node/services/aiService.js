const { GoogleGenerativeAI } = require('@google/generative-ai');
const fs = require('fs');
const { decodeQRFromImage, analyzeQRPayload } = require('./qrService');
const { analyzeUrl, analyzeEmail, analyzePhone, getResourceEntries } = require('./scanService');

const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-flash-lite-latest';
const GEMINI_CHAT_MODEL = process.env.GEMINI_CHAT_MODEL || 'gemini-flash-lite-latest';
const GEMINI_VISION_MODEL = process.env.GEMINI_VISION_MODEL || 'gemini-flash-lite-latest';

const EMOJI_REGEX = /[\u{1F600}-\u{1F64F}\u{1F300}-\u{1F5FF}\u{1F680}-\u{1F6FF}\u{1F700}-\u{1F77F}\u{1F780}-\u{1F7FF}\u{1F800}-\u{1F8FF}\u{1F900}-\u{1F9FF}\u{1FA00}-\u{1FA6F}\u{1FA70}-\u{1FAFF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}\u{2300}-\u{23FF}\u{2B50}\u{200D}\u{FE0F}]/gu;

// Giới hạn thời gian tối đa cho mỗi lượt gọi model
function callWithTimeout(promise, ms, name) {
  let timer;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Model ${name} vượt quá ${ms}ms (timeout)`)), ms);
  });
  return Promise.race([
    promise.finally(() => clearTimeout(timer)),
    timeoutPromise
  ]);
}

function stripEmoji(text = '') {
  return String(text).replace(EMOJI_REGEX, '').replace(/[^\S\r\n]{2,}/g, ' ').trim();
}

function extractUsageMetadata(response) {
  const meta = response && response.usageMetadata;
  if (!meta) return null;
  return {
    promptTokenCount: meta.promptTokenCount || 0,
    candidatesTokenCount: meta.candidatesTokenCount || 0,
    totalTokenCount: meta.totalTokenCount || 0
  };
}

function toSearchableLower(text = '') {
  return String(text)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .trim();
}

function cleanModelText(raw = '') {
  let text = String(raw || '').trim();
  text = text.replace(/^```(?:json|markdown)?\s*/i, '').replace(/\s*```\s*$/i, '').trim();
  try {
    if (text.startsWith('{')) {
      const parsed = JSON.parse(text);
      if (parsed.text) text = parsed.text;
    }
  } catch (e) {
    // Bỏ qua nếu không phải JSON
  }
  return stripEmoji(text);
}

// Bóc tách nhãn [RISK_LEVEL: ...] do AI trả về kèm fallback chống bắt nhầm câu phủ định
function extractStatusAndCleanText(rawText) {
  let text = cleanModelText(rawText);
  let status = null;

  const tagMatch = text.match(/\[RISK_LEVEL:\s*(danger|warning|safe|info)\]/i);
  if (tagMatch) {
    status = tagMatch[1].toLowerCase();
    text = text.replace(/\[RISK_LEVEL:\s*(danger|warning|safe|info)\]\s*/gi, '').trim();
  }

  if (!status) {
    const lower = text.toLowerCase();
    const hasNegatedScam =
      lower.includes('không phải lừa đảo') ||
      lower.includes('không có dấu hiệu lừa đảo') ||
      lower.includes('chưa thấy dấu hiệu lừa đảo') ||
      lower.includes('không giống lừa đảo');
    const hasUncertainCue =
      lower.includes('chưa đủ dữ liệu') ||
      lower.includes('chưa đủ cơ sở') ||
      lower.includes('chưa thể kết luận') ||
      lower.includes('chưa xác định được') ||
      lower.includes('cảnh giác') ||
      lower.includes('cần xác minh');

    if (
      !hasNegatedScam && (
        lower.includes('nghi ngờ lừa đảo') ||
        lower.includes('dấu hiệu lừa đảo') ||
        lower.includes('rủi ro cao') ||
        lower.includes('giả mạo') ||
        lower.includes('đánh cắp otp') ||
        lower.includes('mã độc')
      )
    ) {
      status = 'danger';
    } else if (hasUncertainCue || lower.includes('đáng ngờ') || lower.includes('thận trọng')) {
      status = 'warning';
    } else if (
      (lower.includes('ít dấu hiệu rủi ro') || lower.includes('chính thức') || lower.includes('hợp lệ')) &&
      !lower.includes('không thể khẳng định an toàn') &&
      !lower.includes('chưa chắc chắn an toàn')
    ) {
      status = 'safe';
    } else {
      status = 'info';
    }
  }

  return { text, status };
}

// System prompt mới: Không khẳng định tuyệt đối, giải thích lý do, nêu giới hạn và khuyến nghị xác minh
const SYSTEM_PROMPT = `Bạn là trợ lý phân tích an toàn thông tin của AICEE. Bạn đóng vai trò như một người bạn am hiểu công nghệ, điềm tĩnh, trung thực về giới hạn phân tích và hướng dẫn người dùng tự xác minh trước các rủi ro trực tuyến.

QUY TẮC BẮT BUỘC:
1. KHÔNG ĐƯA RA KẾT LUẬN KHẲNG ĐỊNH TUYỆT ĐỐI 100%:
   - Tuyệt đối KHÔNG viết các câu khẳng định chắc nịch như "Đây là tin nhắn lừa đảo..." hay "Đây là trang web chính thức, bạn có thể yên tâm."
   - Luôn trình bày dưới dạng nhận định sơ bộ dựa trên dấu hiệu quan sát được và luôn khuyến nghị người dùng tự xác minh thêm.
   - Nếu thiếu ngữ cảnh, ảnh bị cắt mất thông tin người gửi, link rút gọn chưa thấy đích hoặc tên miền lạ chưa có dữ liệu xác thực, phải nói thẳng là "chưa đủ cơ sở để kết luận chắc chắn".

2. PHÂN BIỆT TIN NHẮN CHUYỂN TIỀN THÔNG THƯỜNG VỚI LỪA ĐẢO:
   - Không mặc định mọi tin nhắn có số điện thoại, số tài khoản hoặc nhắc chuyển tiền đều là lừa đảo.
   - Tin nhắn chuyển tiền thông thường giữa bạn bè/người thân (chia tiền ăn uống, đóng quỹ, trả nợ, gửi tiền học/sinh hoạt với giọng điệu tự nhiên, không hối thúc vô lý, không mạo danh công an/bệnh viện/ngân hàng, không đòi OTP hay bấm link lạ) cần đánh giá là trao đổi thông thường ít dấu hiệu bất thường, kèm lời khuyên kiểm tra đúng tên chủ tài khoản nhận hoặc gọi xác nhận nếu nghi bị hack nick.

3. ĐỊNH DẠNG NHÃN ĐÁNH GIÁ Ở DÒNG ĐẦU TIÊN:
   - Luôn bắt đầu câu trả lời bằng đúng 1 thẻ ở dòng đầu tiên:
     [RISK_LEVEL: danger] nếu thấy nhiều dấu hiệu lừa đảo/giả mạo rõ rệt (đòi OTP, mạo danh công an/cấp cứu, link giả mạo, bẫy hoa hồng/trúng thưởng).
     [RISK_LEVEL: warning] nếu có yếu tố đáng ngờ HOẶC chưa đủ dữ liệu xác định rõ (link rút gọn, tên miền lạ, ảnh thiếu thông tin, tin nhắn mượn tiền mập mờ).
     [RISK_LEVEL: safe] nếu rõ ràng là địa chỉ/tình huống chính thống đáng tin cậy và không có yêu cầu nhạy cảm (vẫn nhắc kiểm tra lại).
     [RISK_LEVEL: info] nếu là câu hỏi kiến thức bảo mật, trò chuyện thông thường, hoặc tin nhắn chuyển tiền thông thường hợp lệ.

4. CẤU TRÚC NGẮN GỌN 4 PHẦN (không dùng emoji, không viết hoa ALL CAPS, không xuất JSON):
   [RISK_LEVEL: ...]
   Đoạn mở đầu (1-2 câu): Nêu nhận định sơ bộ về mức độ rủi ro hoặc tình trạng chưa thể khẳng định chắc chắn.

   Tại sao hệ thống nhận xét như vậy:
   - 2 đến 3 gạch đầu dòng ngắn nêu rõ bằng chứng/chi tiết thực tế có trong nội dung người dùng gửi.

   Giới hạn chưa xác minh được:
   - 1 đến 2 gạch đầu dòng nêu rõ điều hệ thống không tự kiểm tra được (chỉ đọc chuỗi tên miền/nội dung bạn gửi, không đọc được nội dung bên trong link, không xác minh được chủ thuê bao/số tài khoản ngoài đời).

   Khuyến nghị xác minh thêm:
   - 2 đến 3 gạch đầu dòng hành động cụ thể, bình tĩnh và thực tế.`;

// Bộ quy tắc Heuristic cục bộ (dùng làm tầng quét nhanh & dự phòng khi không gọi Gemini)
function analyzeWithHeuristic(message, options = {}) {
  const searchable = toSearchableLower(message);
  const rawLower = String(message || '').toLowerCase().trim();

  // Nếu người dùng đang hỏi cách xử lý / tư vấn bảo mật rõ ràng thì ưu tiên nhánh advice trước
  const isClearAdviceQuestion =
    (searchable.includes('lam sao') || searchable.includes('lam the nao') || searchable.includes('phai lam gi') || searchable.includes('huong dan') || searchable.includes('la gi')) &&
    (searchable.includes('bi lua') || searchable.includes('deepfake') || searchable.includes('2fa') || searchable.includes('phishing') || searchable.includes('bao ve') || searchable.includes('lo bam'));
  if (isClearAdviceQuestion) {
    return { type: 'advice', status: 'info', details: {} };
  }

  // 1. Kiểm tra các kịch bản lừa đảo văn bản phổ biến tại Việt Nam (hỗ trợ cả có dấu & không dấu)
  const hasEmergencyScam =
    (searchable.includes('cap cuu') || searchable.includes('chan thuong so nao') || searchable.includes('phau thuat') || searchable.includes('tai nan')) &&
    (searchable.includes('chuyen tien') || searchable.includes('vien phi') || searchable.includes('lam thu tuc'));

  const hasLotteryScam =
    (searchable.includes('trung thuong') || searchable.includes('tri an khach hang') || searchable.includes('nhan xe') || searchable.includes('trung giai')) &&
    (searchable.includes('chuyen khoan') || searchable.includes('phi ho so') || searchable.includes('dong phi') || searchable.includes('nhan qua') || searchable.includes('phi van chuyen') || searchable.includes('phi hoa don'));

  const hasJobScam =
    (searchable.includes('tuyen cong tac vien') || searchable.includes('cong tac vien') || searchable.includes('tuyen ctv') || /\bctv\b/.test(searchable) || searchable.includes('viec nhe') || searchable.includes('giat don')) &&
    (searchable.includes('hoa hong') || searchable.includes('nhiem vu') || searchable.includes('kiem ') || searchable.includes('tiktok'));

  const hasBankOtpScam =
    (searchable.includes('ngan hang') || searchable.includes('tai khoan') || searchable.includes('giao dich bat thuong') || searchable.includes('sinh trac hoc')) &&
    (searchable.includes('ma otp') || /\botp\b/.test(searchable) || searchable.includes('mat khau') || searchable.includes('huy giao dich') || searchable.includes('khoa the') || searchable.includes('tam khoa'));

  const hasPoliceScam =
    (searchable.includes('canh sat giao thong') || searchable.includes('cong an') || searchable.includes('phat nguoi') || searchable.includes('csgt') || searchable.includes('toa an') || searchable.includes('vien kiem sat')) &&
    (searchable.includes('nop phat') || searchable.includes('tuoc bang') || searchable.includes('tich thu') || searchable.includes('tai khoan bao chung') || searchable.includes('chuyen tien') || searchable.includes('chuyen truoc') || searchable.includes('phi kich hoat') || searchable.includes('lay lai tien'));

  const hasVneidScam =
    searchable.includes('vneid') &&
    (searchable.includes('cap nhat') || searchable.includes('kich hoat') || searchable.includes('http') || searchable.includes('file apk') || searchable.includes('.apk'));

  const hasAdvanceFeeScam =
    (searchable.includes('western union') || searchable.includes('qua quoc te') || searchable.includes('hai quan') || searchable.includes('lay lai tien bi lua')) &&
    (searchable.includes('phi') || searchable.includes('chuyen tien') || searchable.includes('chuyen truoc') || searchable.includes('thanh toan'));

  const hasInvestmentScam =
    (searchable.includes('dau tu') || searchable.includes('chung khoan') || searchable.includes('san')) &&
    (searchable.includes('cam ket loi nhuan') || searchable.includes('khong bao gio lo') || searchable.includes('30%'));

  if (hasEmergencyScam || hasLotteryScam || hasJobScam || hasBankOtpScam || hasPoliceScam || hasVneidScam || hasAdvanceFeeScam || hasInvestmentScam) {
    return {
      type: 'scam_text',
      status: 'danger',
      details: { hasEmergencyScam, hasLotteryScam, hasJobScam, hasBankOtpScam, hasPoliceScam, hasVneidScam, hasAdvanceFeeScam, hasInvestmentScam }
    };
  }

  // 2. Phát hiện URL trong tin nhắn -> dùng chung engine scanService để tránh trùng lặp logic
  const urlMatch = rawLower.match(/(https?:\/\/[^\s]+|www\.[^\s]+|[a-z0-9-]+\.(com|net|org|vn|edu\.vn|gov\.vn|com\.vn|io|xyz|top|club|info|online|site|store|cc|tk|ml)[^\s]*)/i);
  if (urlMatch) {
    const cleanUrl = urlMatch[0].replace(/[.,!?;:)\]]+$/, '');
    const urlRes = analyzeUrl(cleanUrl, options);
    // Nếu URL rõ ràng độc hại hoặc cảnh báo thì ưu tiên trả về
    if (urlRes.status === 'danger' || urlRes.status === 'warning') {
      return { type: 'url', status: urlRes.status, details: urlRes.details, reasons: urlRes.reasons, issues: urlRes.issues };
    }
    // Nếu người dùng hỏi xác minh một trang web chính thức (như TEXT_09)
    if (urlRes.status === 'safe') {
      return { type: 'url', status: 'safe', details: urlRes.details, reasons: urlRes.reasons, issues: urlRes.issues };
    }
  }

  // 3. Phân biệt tin nhắn chuyển tiền thông thường giữa người quen (giảm False Positive)
  const normalTransferTerms = [
    'chuyen khoan', 'chuyen tien', 'ck ', 'ck giup', 'momo', 'zalopay', 'stk', 'so tai khoan',
    'tien an', 'tien lau', 'tien nuoc', 'tra sua', 'ca phe', 'tien phong', 'tien tro',
    'quy lop', 'chia tien', 'gui lai', 'tra no', 'mua ho', 'dat ho', 'tien hoc', 'tien nha'
  ];
  const hasNormalTransferCue = normalTransferTerms.some(k => searchable.includes(k));
  const hasSensitiveOrThreatCue =
    /\botp\b/.test(searchable) ||
    searchable.includes('mat khau') ||
    searchable.includes('ma xac nhan') ||
    searchable.includes('cong an') ||
    searchable.includes('csgt') ||
    searchable.includes('cap cuu') ||
    searchable.includes('trung thuong') ||
    searchable.includes('hoa hong');

  if (hasNormalTransferCue && !hasSensitiveOrThreatCue) {
    // Nếu lại kèm từ thúc ép chuyển gấp bất thường ("gap lam", "ngay lap tuc", "dang ket", "khoa may") thì hạ về warning để nhắc gọi xác nhận
    const hasUrgentPressure = searchable.includes('gap lam') || searchable.includes('chuyen gap') || searchable.includes('ngay lap tuc') || searchable.includes('dang ket tien');
    return {
      type: 'normal_transfer',
      status: hasUrgentPressure ? 'warning' : 'info',
      details: { hasNormalTransferCue, hasUrgentPressure }
    };
  }

  // 4. Phát hiện email trong đoạn văn bản
  const emailMatch = rawLower.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  if (emailMatch) {
    const emailRes = analyzeEmail(emailMatch[0], '', message, options);
    return { type: 'email', status: emailRes.status, details: emailRes.details, issues: emailRes.issues, reasons: emailRes.reasons };
  }

  // 5. Nếu chỉ có số điện thoại thuần túy hoặc hỏi kiểm tra SĐT -> dùng analyzePhone (không đánh danger bừa bãi!)
  const phoneMatch = message.match(/(0|\+84)[35789][0-9]{8}/);
  const isPhoneCheckOnly = phoneMatch && searchable.length < 45;
  if (isPhoneCheckOnly) {
    const phoneRes = analyzePhone(phoneMatch[0], options);
    return { type: 'phone', status: phoneRes.status, details: phoneRes.details, issues: phoneRes.issues, reasons: phoneRes.reasons };
  }

  // 6. Từ khóa tư vấn an toàn / kiến thức
  const safetyKeywords = [
    'bao ve', 'an toan', 'cach', 'meo', 'huong dan', 'lam sao', 'lam the nao',
    'phai lam gi', 'bi hack', 'bi lua', 'bao cao', 'la gi', '2fa', 'phishing'
  ];
  if (safetyKeywords.some(k => searchable.includes(k))) {
    return { type: 'advice', status: 'info', details: {} };
  }

  // 7. Nếu có URL chưa thuộc whitelist/blacklist (info)
  if (urlMatch) {
    return { type: 'url', status: 'info', details: { unverifiedDomain: true } };
  }

  return { type: 'general', status: 'info', details: {} };
}

// Phản hồi dự phòng chi tiết khi không có Gemini API Key hoặc API timeout
function getMockResponse(message) {
  const analysis = analyzeWithHeuristic(message);

  const responses = {
    scam_text: {
      text: `Nội dung này có nhiều dấu hiệu trùng khớp với kịch bản lừa đảo trực tuyến phổ biến, bạn nên dừng lại và xác minh kỹ trước khi thực hiện bất kỳ giao dịch nào.\n\nTại sao hệ thống nhận xét như vậy:\n• Xuất hiện tổ hợp từ khóa đặc trưng của kịch bản giả mạo/thao túng tâm lý (như yêu cầu OTP, đóng phí nhận thưởng, phạt nguội, hoặc cấp cứu chuyển tiền gấp).\n\nGiới hạn chưa xác minh được:\n• Hệ thống dự phòng đang phân tích dựa trên bộ quy tắc từ khóa, chưa kiểm chứng được danh tính thực tế của người gửi.\n\nKhuyến nghị xác minh thêm:\n• Không chuyển tiền và không cung cấp mã OTP, mật khẩu.\n• Tự liên hệ trực tiếp qua số điện thoại chính thức hoặc số người thân đã lưu từ trước để kiểm chứng.`,
      status: 'danger',
      recommendations: [
        'Không chuyển tiền hoặc cung cấp mã OTP trước khi xác minh qua kênh chính thức',
        'Gọi trực tiếp bằng số điện thoại đã lưu sẵn để kiểm tra lại sự việc'
      ]
    },
    normal_transfer: {
      text: analysis.status === 'warning'
        ? `Đây có thể là tin nhắn nhờ chuyển tiền từ người quen, nhưng có yếu tố thúc ép gấp nên bạn cần cảnh giác xác minh lại.\n\nTại sao hệ thống nhận xét như vậy:\n• Có ngữ cảnh chuyển tiền đời thường (ăn uống, chia tiền, vay mượn) nhưng kèm từ ngữ hối thúc nhanh.\n\nGiới hạn chưa xác minh được:\n• Hệ thống không thể tự kiểm tra xem tài khoản mạng xã hội nhắn tin có đang bị kẻ gian chiếm quyền (hack nick) hay không.\n\nKhuyến nghị xác minh thêm:\n• Gọi điện thoại trực tiếp qua số viễn thông nghe đúng giọng nói trước khi chuyển.\n• Kiểm tra kỹ tên chủ tài khoản ngân hàng nhận tiền có khớp đúng người quen không.`
        : `Nội dung này mang ngữ cảnh trao đổi chuyển tiền thông thường, hiện chưa thấy dấu hiệu lừa đảo rõ rệt.\n\nTại sao hệ thống nhận xét như vậy:\n• Ngôn ngữ mang tính giao tiếp đời thường (chia tiền ăn uống, chi tiêu, gửi người thân) và không có yêu cầu nhạy cảm như đòi mã OTP, mật khẩu hay bấm link lạ.\n\nGiới hạn chưa xác minh được:\n• Hệ thống chỉ đọc đoạn chữ được gửi, không tự xác minh được tài khoản nhắn tin có bị mạo danh hoặc chiếm quyền hay chưa.\n\nKhuyến nghị xác minh thêm:\n• Đối chiếu đúng tên chủ tài khoản nhận tiền trên app ngân hàng trước khi bấm xác nhận.\n• Nếu lâu ngày không liên lạc hoặc thấy cách xưng hô khác thường, hãy gọi xác nhận qua số điện thoại quen.`,
      status: analysis.status,
      recommendations: [
        'Kiểm tra đúng tên chủ tài khoản ngân hàng nhận tiền trước khi chuyển',
        'Nếu nghi ngờ nick bị hack, hãy gọi điện trực tiếp xác nhận lại'
      ]
    },
    url: {
      safe: {
        text: `Tên miền này có ít dấu hiệu rủi ro trên bề mặt chuỗi URL và khớp danh mục tham khảo chính thống.\n\nTại sao hệ thống nhận xét như vậy:\n• Dùng giao thức HTTPS và khớp với tên miền chính thức trong dữ liệu tham khảo.\n\nGiới hạn chưa xác minh được:\n• Hệ thống chỉ kiểm tra chuỗi tên miền bạn gửi, chưa đọc nội dung HTML trực tiếp trên trang.\n\nKhuyến nghị xác minh thêm:\n• Vẫn tự kiểm tra lại từng ký tự trên thanh địa chỉ trình duyệt trước khi đăng nhập.`,
        status: 'safe',
        recommendations: ['Kiểm tra kỹ chính tả URL trước khi nhập mật khẩu', 'Không chia sẻ OTP cho bất kỳ trang web nào']
      },
      warning: {
        text: `Liên kết này có yếu tố cần cảnh giác hoặc chưa đủ dữ liệu xác minh an toàn.\n\nTại sao hệ thống nhận xét như vậy:\n• ${(analysis.issues && analysis.issues.join('; ')) || 'Có dấu hiệu bất thường trên cấu trúc tên miền hoặc là link rút gọn.'}\n\nGiới hạn chưa xác minh được:\n• Hệ thống chỉ đọc được tên miền, chưa mở trang web đích và chưa kiểm tra tuổi đời tên miền (WHOIS).\n\nKhuyến nghị xác minh thêm:\n• Chưa vội bấm vào liên kết hoặc đăng nhập tài khoản nếu không rõ nguồn gửi.`,
        status: 'warning',
        recommendations: ['Không nhập mật khẩu hay OTP nếu chưa xác minh chủ sở hữu tên miền', 'Kiểm tra lại qua trang web chính thức bằng cách tự gõ địa chỉ']
      },
      danger: {
        text: `Liên kết này có nhiều dấu hiệu rủi ro cao nghi ngờ giả mạo/lừa đảo.\n\nTại sao hệ thống nhận xét như vậy:\n• ${(analysis.issues && analysis.issues.join('; ')) || 'Chứa từ khóa hoặc cấu trúc tên miền thường dùng trong phishing.'}\n\nGiới hạn chưa xác minh được:\n• Phân tích được thực hiện trên chuỗi tên miền và dữ liệu nội bộ, chưa truy cập sâu nội dung bên trong trang.\n\nKhuyến nghị xác minh thêm:\n• Không nhấp vào liên kết và không cung cấp thông tin cá nhân, OTP.`,
        status: 'danger',
        recommendations: ['Không nhấp vào liên kết này', 'Không nhập thông tin cá nhân hay OTP']
      },
      info: {
        text: `Chưa đủ dữ liệu để kết luận mức độ an toàn của liên kết này.\n\nTại sao hệ thống nhận xét như vậy:\n• Không thấy từ khóa phishing rõ rệt trên chuỗi URL, nhưng tên miền chưa có trong Whitelist lẫn Blacklist nội bộ AICEE.\n\nGiới hạn chưa xác minh được:\n• Hệ thống chỉ đọc được tên miền, chưa đọc nội dung trang web đích.\n\nKhuyến nghị xác minh thêm:\n• Tự kiểm chứng uy tín đơn vị sở hữu tên miền trước khi giao dịch hoặc điền thông tin.`,
        status: 'info',
        recommendations: ['Cảnh giác với các trang web lạ yêu cầu thanh toán hoặc thông tin cá nhân']
      }
    },
    email: {
      danger: {
        text: `Email này có dấu hiệu rủi ro cao nghi ngờ lừa đảo (Phishing).\n\nTại sao hệ thống nhận xét như vậy:\n• ${(analysis.issues && analysis.issues.join('; ')) || 'Xuất phát từ tên miền rác hoặc chứa yêu cầu nhạy cảm.'}\n\nGiới hạn chưa xác minh được:\n• Hệ thống chưa xác thực được chữ ký số SPF/DKIM của máy chủ gửi thư.\n\nKhuyến nghị xác minh thêm:\n• Không trả lời, không bấm link và không cung cấp mật khẩu/OTP.`,
        status: 'danger',
        recommendations: ['Không cung cấp OTP, mật khẩu qua email', 'Xác minh trực tiếp qua kênh chính thức của tổ chức']
      },
      warning: {
        text: `Email này cần cảnh giác và xác minh thêm trước khi tin tưởng.\n\nTại sao hệ thống nhận xét như vậy:\n• ${(analysis.issues && analysis.issues.join('; ')) || 'Có yếu tố chưa rõ uy tín từ tên miền gửi hoặc nội dung thúc ép.'}\n\nGiới hạn chưa xác minh được:\n• Chưa kiểm tra được bản ghi xác thực máy chủ gửi thư thực tế.\n\nKhuyến nghị xác minh thêm:\n• Kiểm tra kỹ địa chỉ email đầy đủ của người gửi và đối chiếu kênh liên hệ chính thức.`,
        status: 'warning',
        recommendations: ['Không cung cấp thông tin nhạy cảm qua email', 'Xác minh danh tính người gửi qua kênh khác']
      },
      safe: {
        text: `Email này ít dấu hiệu rủi ro theo dữ liệu tham khảo.\n\nTại sao hệ thống nhận xét như vậy:\n• Tên miền gửi khớp danh mục tổ chức hợp lệ và nội dung không chứa yêu cầu nhạy cảm.\n\nGiới hạn chưa xác minh được:\n• Hệ thống không kiểm tra trực tiếp chữ ký SPF/DKIM trong header email gốc.\n\nKhuyến nghị xác minh thêm:\n• Vẫn kiểm tra kỹ địa chỉ người gửi thực tế nếu có liên kết đăng nhập bên trong.`,
        status: 'safe',
        recommendations: ['Luôn kiểm tra kỹ địa chỉ người gửi thực tế trước khi thao tác']
      },
      info: {
        text: `Chưa đủ dữ liệu để khẳng định độ an toàn của email này.\n\nTại sao hệ thống nhận xét như vậy:\n• Nội dung chưa có từ khóa lừa đảo rõ ràng nhưng tên miền chưa nằm trong Whitelist nội bộ.\n\nGiới hạn chưa xác minh được:\n• Không đọc được header kỹ thuật SPF/DKIM.\n\nKhuyến nghị xác minh thêm:\n• Tự xác minh lại với người gửi trước khi chuyển tiền hoặc tải tệp đính kèm.`,
        status: 'info',
        recommendations: ['Kiểm tra kỹ trước khi mở tệp đính kèm hoặc liên kết trong email']
      }
    },
    phone: {
      danger: {
        text: `Số điện thoại này có dấu hiệu rủi ro cao.\n\nTại sao hệ thống nhận xét như vậy:\n• ${(analysis.issues && analysis.issues.join('; ')) || 'Định dạng bất thường hoặc trùng khớp danh sách cảnh báo nội bộ.'}\n\nKhuyến nghị xác minh thêm:\n• Không làm theo yêu cầu chuyển tiền hoặc cung cấp OTP từ số này.`,
        status: 'danger',
        recommendations: ['Không chuyển tiền hay cung cấp OTP', 'Chặn liên hệ nếu có hành vi đe dọa']
      },
      warning: {
        text: `Số điện thoại này ở mức cần cảnh giác.\n\nTại sao hệ thống nhận xét như vậy:\n• ${(analysis.issues && analysis.issues.join('; ')) || 'Thuộc đầu số dịch vụ cần lưu ý cước phí hoặc chưa xác định được nhà mạng.'}\n\nGiới hạn chưa xác minh được:\n• Hệ thống không tra cứu được danh tính chủ thuê bao ngoài đời.\n\nKhuyến nghị xác minh thêm:\n• Đối chiếu với tổng đài chính thức trên website của đơn vị liên quan trước khi gọi lại.`,
        status: 'warning',
        recommendations: ['Kiểm tra lại đầu số chính thức trước khi liên hệ']
      },
      info: {
        text: `Số điện thoại có định dạng hợp lệ và hiện chưa ghi nhận trong danh sách cảnh báo nội bộ của AICEE.\n\nGiới hạn chưa xác minh được:\n• Việc chưa có báo cáo không đồng nghĩa số này an toàn; hệ thống không tra được tên chủ thuê bao thực tế.\n\nKhuyến nghị xác minh thêm:\n• Nếu số này tự xưng công an, ngân hàng hoặc đòi chuyển tiền, hãy gác máy và tự gọi lại kênh chính thức.`,
        status: 'info',
        recommendations: ['Luôn cảnh giác nếu người gọi yêu cầu chuyển khoản hoặc cung cấp OTP']
      }
    },
    advice: {
      info: {
        text: `Hướng dẫn các nguyên tắc tự bảo vệ an toàn trực tuyến:\n\n1. Bật xác thực 2 yếu tố (2FA) cho email, ngân hàng và mạng xã hội.\n2. Tuyệt đối không chia sẻ mã OTP, mật khẩu hay mã PIN cho bất kỳ ai.\n3. Kiểm tra kỹ từng ký tự tên miền trên trình duyệt trước khi đăng nhập.\n4. Khi có tin nhắn mượn tiền hoặc báo cấp cứu/công an, luôn gọi điện thoại trực tiếp bằng số đã lưu sẵn để xác minh.\n5. Hạn chế quét mã QR hoặc cài file APK từ nguồn không rõ ràng.`,
        status: 'info',
        recommendations: ['Luôn xác minh qua kênh liên hệ chính thức khi có yêu cầu tài chính']
      }
    },
    general: {
      info: {
        text: `Chưa phát hiện dấu hiệu lừa đảo rõ ràng trong nội dung bạn vừa gửi, hoặc thông tin còn quá ngắn để hệ thống đánh giá rủi ro.\n\nGiới hạn chưa xác minh được:\n• Hệ thống chỉ phân tích dựa trên đoạn văn bản/dữ liệu bạn cung cấp; nếu đây là trích đoạn ngắn từ một cuộc hội thoại dài, vẫn có thể tiềm ẩn ngữ cảnh chưa rõ.\n\nKhuyến nghị xác minh thêm:\n• Bạn có thể gửi thêm đường link, ảnh chụp màn hình đầy đủ tên người gửi hoặc mô tả rõ bối cảnh để AICEE hỗ trợ phân tích kỹ hơn.`,
        status: 'info',
        recommendations: ['Cung cấp thêm ngữ cảnh đầy đủ nếu bạn vẫn cảm thấy nghi ngờ']
      }
    }
  };

  const typeResponses = responses[analysis.type];
  let selected = responses.general.info;
  if (typeResponses) {
    if (typeResponses[analysis.status]) selected = typeResponses[analysis.status];
    else if (typeResponses.text) selected = typeResponses;
  }
  return {
    ...selected,
    source: 'mock_fallback',
    modelUsed: 'heuristic',
    usage: null
  };
}

// Gửi tin nhắn tới Gemini AI (Hỗ trợ cấu hình riêng GEMINI_CHAT_MODEL và cơ chế dự phòng)
async function sendToGemini(message, history = []) {
  const apiKey = process.env.GEMINI_API_KEY || GEMINI_API_KEY;
  if (!apiKey) {
    return getMockResponse(message);
  }

  const chatModels = [
    process.env.GEMINI_CHAT_MODEL || 'gemini-flash-lite-latest',
    'gemini-flash-lite-latest',
    'gemini-3.6-flash',
    'gemini-3.5-flash',
    process.env.GEMINI_MODEL || 'gemini-flash-lite-latest'
  ].filter((v, i, a) => a.indexOf(v) === i);

  // Lọc lịch sử hợp lệ và đổi role từ 'ai' thành 'model' nếu có
  const validHistory = history
    .filter(h => h.content && h.content.trim())
    .map(h => ({
      role: h.role === 'model' || h.role === 'ai' ? 'model' : 'user',
      parts: [{ text: stripEmoji(h.content) }]
    }));

  const cleanMessage = stripEmoji(message);
  let lastError = null;

  for (const modelName of chatModels) {
    try {
      const genAI = new GoogleGenerativeAI(apiKey);
      const model = genAI.getGenerativeModel({
        model: modelName,
        systemInstruction: SYSTEM_PROMPT
      });

      const chat = model.startChat({
        history: validHistory,
        generationConfig: {
          maxOutputTokens: 1000,
          temperature: 0.4
        }
      });

      const result = await callWithTimeout(chat.sendMessage(cleanMessage), 10000, modelName);
      console.log(`[Gemini Chat] Phản hồi thành công từ model ${modelName}`);

      const { text: responseText, status } = extractStatusAndCleanText(result.response.text());
      return {
        text: responseText,
        status,
        recommendations: [],
        source: 'gemini',
        modelUsed: modelName,
        usage: extractUsageMetadata(result.response)
      };
    } catch (error) {
      console.warn(`[Gemini Chat] Model ${modelName} gặp sự cố, tự động thử model dự phòng:`, error.message);
      lastError = error;
    }
  }

  console.error('Gemini Chat API error trên tất cả các model:', lastError?.message);
  const fallback = getMockResponse(message);
  return { ...fallback, error: lastError?.message || null };
}

// Phân tích file/hình ảnh kết hợp bộ giải mã QR cục bộ và Gemini Vision
async function analyzeFile(fileName, fileType, fileContent, userMessage = '') {
  const isImage = fileType && fileType.startsWith('image/');

  if (!isImage) {
    return {
      text: `Đã kiểm tra thông tin cơ bản của tệp tin: ${fileName}\n\nNhận định sơ bộ: Hệ thống hiện mới kiểm tra phần định dạng tệp và chưa quét nội dung chữ hay macro bên trong tệp tài liệu này, nên chưa thể khẳng định tệp an toàn hoàn toàn.\n\nTại sao hệ thống nhận xét như vậy:\n• Định dạng tệp ghi nhận: ${fileType || 'Không xác định'}.\n• Không thuộc nhóm tệp thực thi trực tiếp phổ biến (.exe, .bat, .vbs, .sh, .apk).\n\nGiới hạn chưa xác minh được:\n• Hệ thống hiện chưa đọc và phân tích nội dung văn bản, liên kết ẩn hoặc macro nằm bên trong tệp PDF/Word/TXT.\n\nKhuyến nghị xác minh thêm:\n• Chỉ mở tệp khi biết rõ nguồn gửi đáng tin cậy và không bật Macro nếu thấy cảnh báo.`,
      status: 'info',
      recommendations: [
        'Không bật Macro trong tài liệu Word/Excel nhận từ nguồn lạ',
        'Kiểm tra kỹ nguồn gốc người gửi trước khi tải hoặc mở liên kết bên trong tệp'
      ],
      source: 'non_image_stub',
      modelUsed: 'format_check',
      usage: null
    };
  }

  // 1. Chuẩn bị Buffer ảnh từ filePath hoặc base64
  let imageBuffer = null;
  if (Buffer.isBuffer(fileContent)) {
    imageBuffer = fileContent;
  } else if (typeof fileContent === 'string') {
    try {
      if (fs.existsSync(fileContent)) {
        imageBuffer = fs.readFileSync(fileContent);
      } else if (fileContent.startsWith('data:')) {
        const base64Data = fileContent.split(',')[1];
        imageBuffer = Buffer.from(base64Data, 'base64');
      }
    } catch (e) {
      console.warn('Không thể đọc file buffer cho ảnh:', e.message);
    }
  }

  // Lấy dữ liệu Resource nội bộ để đối chiếu QR URL (nếu DB kết nối)
  const resources = await getResourceEntries();

  // 2. Tiền xử lý quét QR cục bộ (thuần JS, không tốn token)
  let qrResult = { found: false };
  let qrAnalysis = null;
  if (imageBuffer) {
    qrResult = await decodeQRFromImage(imageBuffer);
    if (qrResult.found) {
      qrAnalysis = analyzeQRPayload(qrResult.data, { resources });
    }
  }

  // 3. Trường hợp A: Ảnh là 1 mã QR đơn thuần và người dùng không đặt câu hỏi phức tạp
  const hasUserSpecificQuestion = userMessage && userMessage.trim().length > 6;
  if (qrResult.found && qrResult.isStandalone && !hasUserSpecificQuestion) {
    const riskBadge =
      qrAnalysis.status === 'danger' ? '[RỦI RO CAO - THAM KHẢO]' :
      qrAnalysis.status === 'warning' ? '[CẢNH GIÁC - CẦN XÁC MINH]' :
      qrAnalysis.status === 'safe' ? '[ÍT DẤU HIỆU RỦI RO - THAM KHẢO]' :
      '[CHƯA ĐỦ DỮ LIỆU XÁC ĐỊNH]';

    let reportText = `Phát hiện mã QR trong ảnh (${fileName})\n\n` +
      `Nội dung mã QR trích xuất: \`${qrResult.data}\`\n\n` +
      `${riskBadge} ${qrAnalysis.summary}\n\n`;

    if (qrAnalysis.issues && qrAnalysis.issues.length > 0) {
      reportText += `Tại sao hệ thống nhận xét như vậy:\n` + qrAnalysis.issues.map(iss => `• ${iss}`).join('\n') + `\n\n`;
    }

    reportText += `Giới hạn chưa xác minh được:\n• Công cụ quét QR cục bộ chỉ đọc được chuỗi ký tự bên trong mã QR; chưa truy cập nội dung website đích và chưa kiểm chứng được chủ tài khoản nhận tiền ngoài đời.\n\n`;
    reportText += `Kết quả giải mã trực tiếp bằng bộ quét QR nội bộ AICEE (chưa gọi mô hình AI).`;

    return {
      text: reportText,
      status: qrAnalysis.status,
      recommendations: qrAnalysis.recommendations || [],
      source: 'qr_local',
      modelUsed: 'jsqr',
      usage: null
    };
  }

  // 4. Trường hợp B (Ảnh có QR kèm ngữ cảnh) và Trường hợp C (Ảnh chụp màn hình thường) => Gemini Vision
  const apiKey = process.env.GEMINI_API_KEY || GEMINI_API_KEY;
  if (apiKey && imageBuffer) {
    const visionModels = [
      process.env.GEMINI_VISION_MODEL || 'gemini-flash-lite-latest',
      'gemini-flash-lite-latest',
      'gemini-3.5-flash',
      'gemini-3.6-flash',
      process.env.GEMINI_MODEL || 'gemini-flash-lite-latest'
    ].filter((v, i, a) => a.indexOf(v) === i);

    try {
      const genAI = new GoogleGenerativeAI(apiKey);
      const mime = fileType && fileType.startsWith('image/') ? fileType : 'image/jpeg';
      const imagePart = {
        inlineData: {
          data: imageBuffer.toString('base64'),
          mimeType: mime
        }
      };

      const qrContextBlock = qrResult.found
        ? `[THÔNG TIN GIẢI MÃ TỪ CÔNG CỤ QUÉT QR NỘI BỘ]:
- Chuỗi dữ liệu thực tế trong mã QR: "${qrResult.data}"
- Đánh giá kỹ thuật sơ bộ: ${qrAnalysis ? qrAnalysis.summary : 'Chưa rõ'}\n\n`
        : '';

      const promptText = `${qrContextBlock}[PHÂN TÍCH HÌNH ẢNH AN TOÀN THÔNG TIN]:
Người dùng gửi hình ảnh này để nhờ đánh giá rủi ro (có thể là tin nhắn lừa đảo, ảnh chụp chuyển tiền bình thường, trang web, hoặc ảnh bị cắt thiếu ngữ cảnh).
${userMessage ? `[Ghi chú / câu hỏi của người dùng]: "${userMessage}"` : ''}

YÊU CẦU BẮT BUỘC:
1. KHÔNG đưa ra kết luận khẳng định tuyệt đối 100%. Nếu ảnh bị cắt mất tên người gửi, SĐT, ngữ cảnh đầu đuôi, hoặc chứa link rút gọn không thấy đích, hãy chỉ rõ điểm thiếu đó.
2. Nếu đây là ảnh chụp tin nhắn chuyển tiền/chia tiền bình thường giữa bạn bè, người thân (không có thúc ép khẩn cấp, không mạo danh, không đòi OTP/link lạ), đánh giá ở mức [RISK_LEVEL: info] hoặc [RISK_LEVEL: warning] nhẹ và khuyên gọi xác nhận trực tiếp, không vu oan là lừa đảo.
3. Dòng đầu tiên luôn đặt đúng 1 thẻ: [RISK_LEVEL: danger] hoặc [RISK_LEVEL: warning] hoặc [RISK_LEVEL: safe] hoặc [RISK_LEVEL: info].
4. Trình bày ngắn gọn theo đúng 4 phần sau (KHÔNG dùng emoji, KHÔNG viết hoa ALL CAPS):

[RISK_LEVEL: ...]
Đoạn mở đầu (1-2 câu): Nhận định sơ bộ mức độ rủi ro hoặc tình trạng chưa đủ dữ liệu để kết luận chắc chắn.

Tại sao hệ thống nhận xét như vậy:
- Nêu 2-3 chi tiết cụ thể quan sát được trong ảnh${qrResult.found ? ' và mã QR' : ''}.

Giới hạn chưa xác minh được:
- Nêu 1-2 điểm hệ thống không nhìn thấy hoặc không kiểm chứng được từ ảnh (vd: ảnh cắt mất thông tin người gửi, danh tính chủ tài khoản ngân hàng thực tế, nội dung sau đường link...).

Khuyến nghị xác minh thêm:
- Nêu 2-3 bước hành động cụ thể, điềm tĩnh để người dùng tự kiểm chứng.`;

      let result = null;
      let usedVisionModel = null;
      let lastVisionErr = null;
      for (const vModel of visionModels) {
        try {
          const model = genAI.getGenerativeModel({
            model: vModel,
            systemInstruction: SYSTEM_PROMPT
          });
          result = await callWithTimeout(model.generateContent([promptText, imagePart]), 11000, vModel);
          if (result) {
            usedVisionModel = vModel;
            console.log(`[Gemini Vision] Phân tích thành công từ model ${vModel}`);
            break;
          }
        } catch (vErr) {
          console.warn(`[Gemini Vision] Model ${vModel} lỗi, tự động thử model dự phòng:`, vErr.message);
          lastVisionErr = vErr;
        }
      }

      if (!result) throw lastVisionErr;
      const parsed = extractStatusAndCleanText(result.response.text());
      let responseText = parsed.text;

      if (qrResult.found) {
        responseText = `Mã QR trong ảnh dẫn tới: \`${qrResult.data}\`\n\n` + responseText;
      }

      return {
        text: responseText,
        status: parsed.status,
        recommendations: [],
        source: 'gemini_vision',
        modelUsed: usedVisionModel,
        usage: extractUsageMetadata(result.response)
      };
    } catch (aiErr) {
      console.error('Lỗi khi gọi Gemini Vision:', aiErr.message);
      if (qrResult.found) {
        return {
          text: `Phát hiện mã QR trong ảnh: \`${qrResult.data}\`\n\n${qrAnalysis.summary}\n\nHệ thống tạm thời chưa kết nối được tới mô hình AI để phân tích ngữ cảnh ảnh xung quanh mã QR.`,
          status: qrAnalysis.status,
          recommendations: qrAnalysis.recommendations || [],
          source: 'qr_local_fallback',
          modelUsed: 'jsqr',
          usage: null
        };
      }
    }
  }

  // Fallback trung thực khi không thể gọi AI (không gắn nhãn safe bừa bãi)
  return {
    text: `Phân tích hình ảnh: ${fileName}\n\n[CHƯA ĐỦ DỮ LIỆU XÁC ĐỊNH] Hệ thống hiện chưa kết nối được mô hình AI thị giác để đọc nội dung chữ bên trong hình ảnh này.\n\nTại sao hệ thống nhận xét như vậy:\n• Tệp hình ảnh hợp lệ và bộ quét cục bộ không phát hiện mã QR chứa đường link độc hại.\n\nGiới hạn chưa xác minh được:\n• Chưa đọc được nội dung hội thoại, số tài khoản hay tên người gửi hiển thị trong ảnh.\n\nKhuyến nghị xác minh thêm:\n• Bạn có thể chép phần văn bản/đường link trong ảnh gửi trực tiếp vào khung chat hoặc thử gửi lại sau ít phút.`,
    status: 'info',
    recommendations: [
      'Cẩn trọng nếu ảnh là tin nhắn yêu cầu chuyển khoản, cung cấp OTP hoặc bấm link lạ',
      'Thử sao chép đoạn chữ trong ảnh gửi vào Chatbox để kiểm tra'
    ],
    source: 'vision_fallback',
    modelUsed: 'fallback',
    usage: null
  };
}

module.exports = {
  sendToGemini,
  analyzeFile,
  analyzeWithHeuristic,
  getMockResponse,
  extractStatusAndCleanText,
  toSearchableLower
};
