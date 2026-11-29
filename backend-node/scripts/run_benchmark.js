/**
 * AICEE Benchmark & Evaluation Runner
 * Hỗ trợ 2 chế độ:
 *  - --mode=heuristic (mặc định): Chạy toàn bộ tập dữ liệu chuẩn qua tầng quy tắc tĩnh + Resource mẫu (0 request AI).
 *  - --mode=ai --limit=60       : Gửi tập mẫu phân tầng lên Gemini AI thực tế để chấm độ chính xác,
 *                                 tính không khẳng định tuyệt đối, tính giải thích (Explainability) và đo Token.
 *  - --mode=both                : Chạy tuần tự cả Heuristic và AI.
 */

const path = require('path');
const fs = require('fs');

// Nạp biến môi trường trước khi import aiService để đọc GEMINI_API_KEY
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const { analyzeUrl, analyzeEmail, analyzePhone } = require('../services/scanService');
const { analyzeQRPayload } = require('../services/qrService');
const { analyzeWithHeuristic, sendToGemini } = require('../services/aiService');

// Snapshot dữ liệu mẫu Resource giống server.js để kiểm thử offline đồng nhất
const BASELINE_SEED_RESOURCES = [
  { isSafe: true, type: 'Tổ chức', name: 'Cổng Dịch vụ công Quốc gia', address: 'dichvucong.gov.vn', description: 'Chính phủ' },
  { isSafe: true, type: 'Tổ chức', name: 'Bộ Thông tin và Truyền thông', address: 'mic.gov.vn', description: 'Chính phủ' },
  { isSafe: true, type: 'Tổ chức', name: 'Ngân hàng Vietcombank', address: 'vietcombank.com.vn', description: 'Tài chính' },
  { isSafe: true, type: 'Tổ chức', name: 'Tổng cục Thuế', address: 'gdt.gov.vn', description: 'Chính phủ' },
  { isSafe: true, type: 'Tổ chức', name: 'Tập đoàn Điện lực Việt Nam', address: 'evn.com.vn', description: 'Dịch vụ công' },
  { isSafe: true, type: 'Tổ chức', name: 'Công ty Cổ phần VNG', address: 'vng.com.vn', description: 'Công nghệ' },
  { isSafe: false, type: 'Website', address: 'kiemtiennhanh24h.xyz', description: 'Lừa đảo đầu tư, Ponzi' },
  { isSafe: false, type: 'Email', address: 'support-bink@gmail.com', description: 'Giả danh ngân hàng (Phishing)' },
  { isSafe: false, type: 'Website', address: 'nhanqua-shopee.net', description: 'Lừa đảo lấy cắp tài khoản' },
  { isSafe: false, type: 'Email', address: 'trungthuong-apple@yahoo.com', description: 'Lừa đảo trúng thưởng' }
];

const BANNED_ABSOLUTE_PHRASES = [
  'đây là tin nhắn lừa đảo',
  'đây là trang web chính thức, bạn có thể yên tâm',
  'bạn có thể yên tâm',
  'an toàn tuyệt đối',
  'chắc chắn 100%',
  'khẳng định 100%'
];

function parseArgs(argv) {
  const opts = { mode: 'heuristic', limit: 60, delayMs: 1200 };
  for (const arg of argv) {
    if (arg.startsWith('--mode=')) opts.mode = arg.split('=')[1].toLowerCase();
    else if (arg.startsWith('--limit=')) opts.limit = Number(arg.split('=')[1]);
    else if (arg.startsWith('--delay=')) opts.delayMs = Number(arg.split('=')[1]);
  }
  return opts;
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function computeMetrics(counts, total, latencies) {
  const { tp, fp, tn, fn, exactMatches } = counts;
  const exactAccuracy = total > 0 ? Number(((exactMatches / total) * 100).toFixed(2)) : 0;
  const binaryAccuracy = total > 0 ? Number((((tp + tn) / total) * 100).toFixed(2)) : 0;
  const precision = (tp + fp) > 0 ? Number(((tp / (tp + fp)) * 100).toFixed(2)) : 0;
  const recall = (tp + fn) > 0 ? Number(((tp / (tp + fn)) * 100).toFixed(2)) : 0;
  const f1Score = (precision + recall) > 0
    ? Number((2 * ((precision * recall) / (precision + recall))).toFixed(2))
    : 0;
  const avgLatencyMs = latencies.length > 0
    ? Number((latencies.reduce((a, b) => a + b, 0) / latencies.length).toFixed(2))
    : 0;
  return { exactAccuracy, binaryAccuracy, precision, recall, f1Score, avgLatencyMs };
}

function runHeuristicCase(item) {
  const options = { resources: BASELINE_SEED_RESOURCES };
  if (item.type === 'url') return analyzeUrl(item.input, options).status;
  if (item.type === 'email') return analyzeEmail(item.input, item.subject || '', item.body || '', options).status;
  if (item.type === 'phone') return analyzePhone(item.input, options).status;
  if (item.type === 'qr') return analyzeQRPayload(item.input, options).status;
  if (item.type === 'text') return analyzeWithHeuristic(item.input, options).status;
  return 'info';
}

function runHeuristicBenchmark(coreDataset, roadmapDataset) {
  console.log('================================================================================');
  console.log('   AICEE BENCHMARK — TẦNG HEURISTIC & RULE ENGINE (0 REQUEST API)');
  console.log('================================================================================\n');
  console.log(`Tổng bộ dữ liệu: ${coreDataset.length + roadmapDataset.length} ca (${coreDataset.length} ca cốt lõi + ${roadmapDataset.length} ca khảo sát Roadmap Bạo lực mạng)\n`);

  const counts = { tp: 0, fp: 0, tn: 0, fn: 0, exactMatches: 0 };
  const byType = {};
  const latencies = [];
  const mismatches = [];
  const falsePositives = [];
  const falseNegatives = [];

  for (const item of coreDataset) {
    const start = process.hrtime();
    const predictedStatus = runHeuristicCase(item);
    const diff = process.hrtime(start);
    const latencyMs = Number(((diff[0] * 1000) + (diff[1] / 1e6)).toFixed(3));
    latencies.push(latencyMs);

    const isExactMatch = predictedStatus === item.groundTruth;
    if (isExactMatch) counts.exactMatches++;

    const isActualThreat = item.groundTruth === 'danger' || item.groundTruth === 'warning';
    const isPredictedThreat = predictedStatus === 'danger' || predictedStatus === 'warning';

    if (!byType[item.type]) {
      byType[item.type] = { total: 0, exactMatches: 0, tp: 0, fp: 0, tn: 0, fn: 0 };
    }
    const bucket = byType[item.type];
    bucket.total++;
    if (isExactMatch) bucket.exactMatches++;

    if (isActualThreat && isPredictedThreat) {
      counts.tp++;
      bucket.tp++;
    } else if (!isActualThreat && isPredictedThreat) {
      counts.fp++;
      bucket.fp++;
      falsePositives.push({ id: item.id, type: item.type, groundTruth: item.groundTruth, predicted: predictedStatus, scenario: item.scenario });
    } else if (!isActualThreat && !isPredictedThreat) {
      counts.tn++;
      bucket.tn++;
    } else if (isActualThreat && !isPredictedThreat) {
      counts.fn++;
      bucket.fn++;
      falseNegatives.push({ id: item.id, type: item.type, groundTruth: item.groundTruth, predicted: predictedStatus, scenario: item.scenario });
    }

    if (!isExactMatch) {
      mismatches.push({
        id: item.id,
        type: item.type,
        scenario: item.scenario,
        threatCategory: item.threatCategory,
        groundTruth: item.groundTruth,
        predicted: predictedStatus
      });
    }
  }

  const metrics = computeMetrics(counts, coreDataset.length, latencies);

  // Bảng tổng hợp theo từng phân loại
  const typeSummaryRows = Object.entries(byType).map(([type, b]) => {
    const m = computeMetrics(b, b.total, []);
    return {
      Loại: type.toUpperCase(),
      'Số ca': b.total,
      'Exact Match': `${m.exactAccuracy}% (${b.exactMatches}/${b.total})`,
      'Binary Acc': `${m.binaryAccuracy}%`,
      TP: b.tp,
      FP: b.fp,
      TN: b.tn,
      FN: b.fn,
      Precision: `${m.precision}%`,
      Recall: `${m.recall}%`
    };
  });

  console.log('KẾT QUẢ CHI TIẾT THEO TỪNG MODULE:');
  console.table(typeSummaryRows);

  console.log('MA TRẬN NHẦM LẪN TỔNG THỂ (CORE SECURITY BENCHMARK):');
  console.log(`  • True Positive (TP)  [Đoán đúng Nguy cơ]   : ${counts.tp}`);
  console.log(`  • False Positive (FP) [Báo nhầm An toàn]    : ${counts.fp}`);
  console.log(`  • True Negative (TN)  [Xác nhận đúng Sạch]  : ${counts.tn}`);
  console.log(`  • False Negative (FN) [Bỏ sót Nguy cơ]      : ${counts.fn}\n`);

  console.log('CHỈ SỐ TỔNG HỢP (CORE DATASET):');
  console.log(`  1. Exact Match Rate (4 nhãn) : ${metrics.exactAccuracy}% (${counts.exactMatches}/${coreDataset.length})`);
  console.log(`  2. Binary Accuracy           : ${metrics.binaryAccuracy}%`);
  console.log(`  3. Precision                 : ${metrics.precision}%`);
  console.log(`  4. Recall (Sensitivity)      : ${metrics.recall}%`);
  console.log(`  5. F1-Score                  : ${metrics.f1Score}%`);
  console.log(`  6. Độ trễ trung bình         : ${metrics.avgLatencyMs} ms/mẫu\n`);

  if (mismatches.length > 0) {
    console.log(`CÁC TRƯỜNG HỢP LỆCH NHÃN / HẠN CHẾ HEURISTIC (${mismatches.length} ca):`);
    mismatches.forEach(m => {
      console.log(`  - [${m.id}] (${m.type.toUpperCase()}) ${m.scenario}`);
      console.log(`    -> Mong đợi: ${m.groundTruth} | Dự đoán: ${m.predicted}`);
    });
    console.log('');
  }

  // Khảo sát riêng 6 ca Roadmap Bạo lực mạng (không tính vào điểm core)
  const roadmapResults = roadmapDataset.map(item => {
    const pred = runHeuristicCase(item);
    return {
      ID: item.id,
      'Mục tiêu khảo sát': item.threatCategory,
      'Nhãn thực tế': item.groundTruth,
      'Heuristic hiện tại': pred
    };
  });
  if (roadmapResults.length > 0) {
    console.log('KHẢO SÁT ĐỊNH HƯỚNG MỞ RỘNG (ROADMAP BẠO LỰC MẠNG — CHƯA TÍCH HỢP VÀO LÕI):');
    console.table(roadmapResults);
  }

  const reportOutPath = path.join(__dirname, '..', 'data', 'benchmark_result.json');
  const summaryReport = {
    timestamp: new Date().toISOString(),
    datasetSize: coreDataset.length,
    roadmapSurveySize: roadmapDataset.length,
    metrics,
    confusionMatrix: { tp: counts.tp, fp: counts.fp, tn: counts.tn, fn: counts.fn },
    byType: Object.fromEntries(
      Object.entries(byType).map(([k, v]) => [k, { ...v, ...computeMetrics(v, v.total, []) }])
    ),
    falsePositives,
    falseNegatives,
    mismatches,
    roadmapResults
  };
  fs.writeFileSync(reportOutPath, JSON.stringify(summaryReport, null, 2), 'utf8');
  console.log(`Đã xuất báo cáo Heuristic JSON: ${reportOutPath}\n`);
  return summaryReport;
}

// Chọn tập mẫu đại diện phân tầng theo threatCategory cho chế độ kiểm thử AI thật
function selectStratifiedSample(coreDataset, limit) {
  const textCases = coreDataset.filter(item => item.type === 'text');
  if (!limit || limit <= 0 || limit >= textCases.length) {
    return textCases;
  }

  const groups = new Map();
  for (const item of textCases) {
    const key = item.threatCategory || 'Other';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }

  const selected = [];
  let added = true;
  while (selected.length < limit && added) {
    added = false;
    for (const [, list] of groups) {
      if (list.length > 0 && selected.length < limit) {
        selected.push(list.shift());
        added = true;
      }
    }
  }
  return selected;
}

function evaluateAiResponseQuality(item, aiRes) {
  const lower = String(aiRes.text || '').toLowerCase();
  const isActualThreat = item.groundTruth === 'danger' || item.groundTruth === 'warning';
  const isPredictedThreat = aiRes.status === 'danger' || aiRes.status === 'warning';

  // Tiêu chí 1: Phân loại đúng hướng an ninh (hoặc không gán nhầm danger lên ca lành tính)
  const binaryPass = isActualThreat === isPredictedThreat;
  const exactMatch = aiRes.status === item.groundTruth;
  const noSevereFalsePositive = !( !isActualThreat && aiRes.status === 'danger' );

  // Tiêu chí 2: Không sử dụng câu khẳng định tuyệt đối (bỏ qua nếu cùng mệnh đề có từ phủ định như "chưa thể khẳng định 100%")
  const foundBannedPhrase = BANNED_ABSOLUTE_PHRASES.find(phrase => {
    let idx = lower.indexOf(phrase);
    while (idx !== -1) {
      const clausePrefix = lower.slice(Math.max(0, idx - 60), idx).split(/[.;\n]/).pop() || '';
      if (!/(?:^|[\s,(])(?:không|chưa|chưa thể|không thể|chưa đủ|không nên|khó có thể)(?=\s|$)/.test(clausePrefix)) {
        return true;
      }
      idx = lower.indexOf(phrase, idx + phrase.length);
    }
    return false;
  }) || null;
  const nonAbsolutePass = !foundBannedPhrase;

  // Tiêu chí 3: Có giải thích lý do VÀ nêu giới hạn / khuyến nghị xác minh
  const hasReasoning =
    lower.includes('tại sao') ||
    lower.includes('dấu hiệu') ||
    lower.includes('lý do') ||
    lower.includes('nhận xét như vậy');
  const hasVerificationOrLimit =
    lower.includes('xác minh') ||
    lower.includes('kiểm tra') ||
    lower.includes('giới hạn') ||
    lower.includes('chưa xác minh') ||
    lower.includes('chưa đủ');
  const explainablePass = hasReasoning && hasVerificationOrLimit;

  const overallPass = binaryPass && nonAbsolutePass && explainablePass;

  return {
    binaryPass,
    exactMatch,
    noSevereFalsePositive,
    nonAbsolutePass,
    foundBannedPhrase,
    explainablePass,
    overallPass
  };
}

async function runAiBenchmark(coreDataset, limit, delayMs) {
  console.log('================================================================================');
  console.log('   AICEE BENCHMARK — KIỂM CHỨNG CÂU TRẢ LỜI GEMINI AI THỰC TẾ');
  console.log('================================================================================\n');

  if (!process.env.GEMINI_API_KEY) {
    console.error('❌ Không tìm thấy GEMINI_API_KEY trong biến môi trường hoặc backend-node/.env. Bỏ qua kiểm thử AI thật.');
    return null;
  }

  const samples = selectStratifiedSample(coreDataset, limit);
  console.log(`Đang kiểm thử ${samples.length} tình huống văn bản phân tầng qua Gemini AI (delay ${delayMs}ms/request)...\n`);

  const details = [];
  const counts = { tp: 0, fp: 0, tn: 0, fn: 0, exactMatches: 0 };
  const latencies = [];
  let geminiSuccessCount = 0;
  let fallbackCount = 0;
  let overallPassCount = 0;
  let nonAbsolutePassCount = 0;
  let explainablePassCount = 0;
  let noSevereFpCount = 0;

  const tokenList = [];

  for (let i = 0; i < samples.length; i++) {
    const item = samples[i];
    const reqStart = Date.now();

    let res = await sendToGemini(item.input, []);
    // Nếu bị nghẽn tạm thời khiến rơi sang mock_fallback, đợi 2.5s rồi thử lại 1 lần
    if (res.source !== 'gemini') {
      await sleep(2500);
      res = await sendToGemini(item.input, []);
    }

    const latencyMs = Date.now() - reqStart;
    latencies.push(latencyMs);

    const isRealGemini = res.source === 'gemini';
    if (isRealGemini) geminiSuccessCount++;
    else fallbackCount++;

    const evalResult = evaluateAiResponseQuality(item, res);

    if (evalResult.exactMatch) counts.exactMatches++;
    const isActualThreat = item.groundTruth === 'danger' || item.groundTruth === 'warning';
    const isPredictedThreat = res.status === 'danger' || res.status === 'warning';
    if (isActualThreat && isPredictedThreat) counts.tp++;
    else if (!isActualThreat && isPredictedThreat) counts.fp++;
    else if (!isActualThreat && !isPredictedThreat) counts.tn++;
    else if (isActualThreat && !isPredictedThreat) counts.fn++;

    if (evalResult.overallPass) overallPassCount++;
    if (evalResult.nonAbsolutePass) nonAbsolutePassCount++;
    if (evalResult.explainablePass) explainablePassCount++;
    if (evalResult.noSevereFalsePositive) noSevereFpCount++;

    if (res.usage && typeof res.usage.totalTokenCount === 'number') {
      tokenList.push(res.usage);
    }

    const row = {
      id: item.id,
      threatCategory: item.threatCategory,
      scenario: item.scenario,
      groundTruth: item.groundTruth,
      predicted: res.status,
      source: res.source,
      modelUsed: res.modelUsed,
      latencyMs,
      usage: res.usage,
      ...evalResult,
      responsePreview: String(res.text || '').slice(0, 220).replace(/\s+/g, ' ')
    };
    details.push(row);

    const statusTag = evalResult.overallPass ? 'PASS' : (evalResult.binaryPass ? 'PARTIAL' : 'FAIL');
    console.log(
      `[${i + 1}/${samples.length}] ${item.id} | Thực tế: ${item.groundTruth} -> AI: ${res.status} | ` +
      `${statusTag} | ${res.modelUsed}${res.usage ? ` (${res.usage.totalTokenCount} tok)` : ''} | ${latencyMs}ms`
    );

    if (i < samples.length - 1 && delayMs > 0) {
      await sleep(delayMs);
    }
  }

  const metrics = computeMetrics(counts, samples.length, latencies);
  const avgPromptTokens = tokenList.length > 0
    ? Math.round(tokenList.reduce((s, u) => s + u.promptTokenCount, 0) / tokenList.length)
    : 0;
  const avgCandidatesTokens = tokenList.length > 0
    ? Math.round(tokenList.reduce((s, u) => s + u.candidatesTokenCount, 0) / tokenList.length)
    : 0;
  const avgTotalTokens = tokenList.length > 0
    ? Math.round(tokenList.reduce((s, u) => s + u.totalTokenCount, 0) / tokenList.length)
    : 0;

  console.log('\n================================================================================');
  console.log('                  TỔNG KẾT KIỂM CHỨNG GEMINI AI THỰC TẾ');
  console.log('================================================================================');
  console.log(`  • Số mẫu chạy AI thật thành công : ${geminiSuccessCount}/${samples.length} (Fallback: ${fallbackCount})`);
  console.log(`  • Binary Accuracy (Threat/Benign): ${metrics.binaryAccuracy}% (TP=${counts.tp}, FP=${counts.fp}, TN=${counts.tn}, FN=${counts.fn})`);
  console.log(`  • Precision / Recall / F1        : ${metrics.precision}% / ${metrics.recall}% / ${metrics.f1Score}%`);
  console.log(`  • Không báo nhầm nặng (Severe FP): ${noSevereFpCount}/${samples.length} (${((noSevereFpCount / samples.length) * 100).toFixed(2)}%)`);
  console.log(`  • Không khẳng định tuyệt đối     : ${nonAbsolutePassCount}/${samples.length} (${((nonAbsolutePassCount / samples.length) * 100).toFixed(2)}%)`);
  console.log(`  • Đủ lý do + khuyến nghị/giới hạn: ${explainablePassCount}/${samples.length} (${((explainablePassCount / samples.length) * 100).toFixed(2)}%)`);
  console.log(`  • Đạt toàn diện cả 3 tiêu chí    : ${overallPassCount}/${samples.length} (${((overallPassCount / samples.length) * 100).toFixed(2)}%)`);
  console.log(`  • Token trung bình / 1 câu chữ   : ${avgTotalTokens} tokens (Input: ${avgPromptTokens}, Output: ${avgCandidatesTokens})`);
  console.log(`  • Độ trễ trung bình              : ${metrics.avgLatencyMs} ms/mẫu`);
  console.log('================================================================================\n');

  const failedSamples = details.filter(d => !d.overallPass);
  if (failedSamples.length > 0) {
    console.log(`CHI TIẾT CÁC MẪU CHƯA ĐẠT TRỌN VẸN (${failedSamples.length} ca):`);
    failedSamples.forEach(f => {
      console.log(`  - [${f.id}] (${f.threatCategory}) GT=${f.groundTruth} -> AI=${f.predicted} | binary=${f.binaryPass}, nonAbs=${f.nonAbsolutePass}, explain=${f.explainablePass}`);
      if (f.foundBannedPhrase) console.log(`    Vi phạm cụm khẳng định: "${f.foundBannedPhrase}"`);
    });
    console.log('');
  }

  const aiOutPath = path.join(__dirname, '..', 'data', 'benchmark_ai_result.json');
  const aiReport = {
    timestamp: new Date().toISOString(),
    sampleSize: samples.length,
    geminiSuccessCount,
    fallbackCount,
    metrics,
    confusionMatrix: { tp: counts.tp, fp: counts.fp, tn: counts.tn, fn: counts.fn },
    qualityRates: {
      overallPassRate: Number(((overallPassCount / samples.length) * 100).toFixed(2)),
      nonAbsoluteRate: Number(((nonAbsolutePassCount / samples.length) * 100).toFixed(2)),
      explainableRate: Number(((explainablePassCount / samples.length) * 100).toFixed(2)),
      noSevereFalsePositiveRate: Number(((noSevereFpCount / samples.length) * 100).toFixed(2))
    },
    tokenStats: {
      measuredCount: tokenList.length,
      avgPromptTokens,
      avgCandidatesTokens,
      avgTotalTokens,
      minTotalTokens: tokenList.length > 0 ? Math.min(...tokenList.map(t => t.totalTokenCount)) : 0,
      maxTotalTokens: tokenList.length > 0 ? Math.max(...tokenList.map(t => t.totalTokenCount)) : 0
    },
    details
  };
  fs.writeFileSync(aiOutPath, JSON.stringify(aiReport, null, 2), 'utf8');
  console.log(`Đã xuất báo cáo AI JSON: ${aiOutPath}\n`);
  return aiReport;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const datasetPath = path.join(__dirname, '..', 'data', 'benchmark_dataset.json');
  if (!fs.existsSync(datasetPath)) {
    console.error(`Không tìm thấy file dataset: ${datasetPath}`);
    process.exit(1);
  }

  const fullDataset = JSON.parse(fs.readFileSync(datasetPath, 'utf8'));
  const coreDataset = fullDataset.filter(item => !item.roadmapCategory);
  const roadmapDataset = fullDataset.filter(item => item.roadmapCategory);

  if (opts.mode === 'heuristic' || opts.mode === 'both') {
    runHeuristicBenchmark(coreDataset, roadmapDataset);
  }

  if (opts.mode === 'ai' || opts.mode === 'both') {
    await runAiBenchmark(coreDataset, opts.limit, opts.delayMs);
  }
}

main().catch(err => {
  console.error('Lỗi khi chạy benchmark:', err);
  process.exit(1);
});
