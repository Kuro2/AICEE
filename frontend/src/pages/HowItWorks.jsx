import React, { useEffect, useState } from 'react';
import Header from '../components/Header';
import Footer from '../components/Footer';
import { ArrowLeft, Settings, Cpu, ShieldCheck, Database, Search, AlertTriangle } from 'lucide-react';
import { Link } from 'react-router-dom';
import { scanAPI } from '@/services/api';

const HowItWorks = () => {
  const [dataStats, setDataStats] = useState(null);

  useEffect(() => {
    scanAPI.getStats()
      .then((res) => {
        if (res?.success) setDataStats(res.data);
      })
      .catch(() => {});
  }, []);

  const steps = [
    {
      num: '01',
      title: 'Thu thập & Chuẩn hóa Dữ liệu Đầu vào (Input Parsing)',
      desc: 'Hệ thống tiếp nhận chuỗi tên miền/URL, email, số điện thoại, nội dung tin nhắn hoặc hình ảnh chụp màn hình. Với ảnh chứa mã QR, bộ giải mã cục bộ sẽ trích xuất chuỗi payload trước khi phân tích.',
      icon: <Database className="w-6 h-6 text-cyan-400" />,
      badges: ['Multi-modal Input', 'URL & Phone Parsing', 'Local QR Decoding'],
    },
    {
      num: '02',
      title: 'Đối chiếu Kho Dữ liệu & Quy tắc Nội bộ AICEE',
      desc: 'Hệ thống đối chiếu chuỗi nhập với danh sách tổ chức chính thống (Whitelist) và các địa chỉ cảnh báo (Blacklist) trong cơ sở dữ liệu AICEE, kết hợp bộ quy tắc phát hiện dấu hiệu lừa đảo đặc thù tại Việt Nam.',
      icon: <Search className="w-6 h-6 text-blue-400" />,
      badges: ['Whitelist / Blacklist DB', 'VN Scam Heuristics', 'Brand Impersonation Check'],
    },
    {
      num: '03',
      title: 'Phân tích Ngữ cảnh bằng AI Đa phương thức (Gemini)',
      desc: 'Mô hình AI đọc hiểu ngữ nghĩa văn bản và ảnh chụp màn hình (OCR/Vision), phát hiện mẫu thao túng tâm lý (FOMO, đe dọa, giả mạo cấp cứu/công an) đồng thời phân biệt với giao tiếp đời thường như tin nhắn chuyển tiền giữa người quen.',
      icon: <Cpu className="w-6 h-6 text-purple-400" />,
      badges: ['Gemini Flash-Lite', 'Context NLP', 'Image OCR & Vision'],
    },
    {
      num: '04',
      title: 'Đánh giá Rủi ro Kèm Giải thích & Khuyến nghị Xác minh',
      desc: 'Thay vì khẳng định tuyệt đối 100%, AICEE trả về mức độ tham khảo (Ít rủi ro, Chưa đủ dữ liệu, Cảnh giác, Rủi ro cao), giải thích rõ vì sao đưa ra nhận xét đó, chỉ ra giới hạn chưa kiểm chứng được và gợi ý bước tự xác minh.',
      icon: <ShieldCheck className="w-6 h-6 text-emerald-400" />,
      badges: ['Explainable Output', 'No Absolute Claims', 'Verification Steps'],
    },
  ];

  return (
    <div className="min-h-screen bg-[#050505] text-white flex flex-col font-sans selection:bg-purple-500/30 relative overflow-hidden">
      {/* Background ambient lighting */}
      <div className="absolute top-10 left-1/4 w-[500px] h-[500px] bg-purple-500/10 rounded-full blur-[140px] pointer-events-none" />
      <div className="absolute top-1/2 right-10 w-[450px] h-[450px] bg-cyan-500/10 rounded-full blur-[140px] pointer-events-none" />

      <Header />

      <main className="flex-grow pt-32 pb-24 px-4 sm:px-6 lg:px-8 relative z-10">
        <div className="container mx-auto max-w-5xl">
          {/* Back button */}
          <Link 
            to="/resources" 
            className="inline-flex items-center text-sm font-semibold text-gray-400 hover:text-cyan-400 mb-8 transition-colors group"
          >
            <ArrowLeft className="w-4 h-4 mr-2 group-hover:-translate-x-1 transition-transform" />
            Quay lại Trung tâm Tài nguyên
          </Link>

          {/* Hero Banner */}
          <div className="p-8 sm:p-10 rounded-3xl bg-gradient-to-b from-purple-950/40 via-slate-900/40 to-slate-950/60 border border-purple-500/30 backdrop-blur-2xl shadow-2xl mb-12">
            <div className="flex items-center space-x-4 mb-4">
              <div className="p-3.5 rounded-2xl bg-purple-500/20 border border-purple-500/40 text-purple-400">
                <Settings className="w-8 h-8" />
              </div>
              <div>
                <span className="text-xs uppercase tracking-wider font-semibold text-purple-400 bg-purple-500/10 px-3 py-1 rounded-full border border-purple-500/20">
                  Kiến Trúc Công Nghệ
                </span>
                <h1 className="text-3xl sm:text-4xl font-extrabold text-white mt-2">
                  Cơ Chế Hoạt Động & Giới Hạn Của AICEE
                </h1>
              </div>
            </div>
            <p className="text-gray-300 text-base leading-relaxed max-w-3xl mt-4">
              Tìm hiểu cách AICEE kết hợp bộ quy tắc kỹ thuật, dữ liệu nội bộ sẵn có và mô hình AI để đưa ra đánh giá tham khảo minh bạch thay vì khẳng định tuyệt đối.
            </p>
          </div>

          {/* Timeline Process */}
          <div className="space-y-6 relative mb-12">
            {steps.map((step, idx) => (
              <div
                key={idx}
                className="group relative p-8 rounded-3xl bg-white/[0.02] hover:bg-white/[0.04] border border-white/10 hover:border-purple-500/40 backdrop-blur-xl transition-all duration-300"
              >
                <div className="flex flex-col md:flex-row md:items-start justify-between gap-6">
                  <div className="flex items-start space-x-4">
                    <div className="w-14 h-14 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                      {step.icon}
                    </div>
                    <div>
                      <div className="flex items-center space-x-3 mb-2">
                        <span className="text-xs font-mono font-bold text-purple-400 px-2 py-0.5 rounded bg-purple-500/10 border border-purple-500/20">
                          BƯỚC {step.num}
                        </span>
                        <h3 className="text-xl font-bold text-white group-hover:text-purple-300 transition-colors">
                          {step.title}
                        </h3>
                      </div>
                      <p className="text-gray-400 text-sm leading-relaxed max-w-3xl">
                        {step.desc}
                      </p>

                      <div className="flex flex-wrap gap-2 mt-4">
                        {step.badges.map((b, bIdx) => (
                          <span
                            key={bIdx}
                            className="text-xs font-medium px-3 py-1 rounded-lg bg-white/5 border border-white/10 text-gray-300"
                          >
                            {b}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Phạm vi Dữ liệu sẵn có & Hạn chế thực tế */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-12">
            <div className="p-7 rounded-3xl bg-amber-950/20 border border-amber-500/30 space-y-3">
              <div className="flex items-center gap-2.5 text-amber-400 font-bold text-base">
                <AlertTriangle className="w-5 h-5 shrink-0" />
                <h3>Giới hạn kỹ thuật hiện tại (Cần lưu ý)</h3>
              </div>
              <ul className="space-y-2 text-xs sm:text-sm text-gray-300 leading-relaxed list-disc pl-5">
                <li><strong>Chỉ đọc được tên miền/chuỗi URL:</strong> Hệ thống chưa truy cập thu thập nội dung HTML trang web đích, chưa kiểm tra WHOIS tuổi đời tên miền hay chứng chỉ SSL theo thời gian thực.</li>
                <li><strong>Link rút gọn &amp; ảnh thiếu ngữ cảnh:</strong> Chưa tự động bung đích cuối của link rút gọn (như bit.ly) và không thể xác minh thông tin bị cắt khỏi ảnh chụp màn hình.</li>
                <li><strong>Định danh ngoài đời &amp; cuộc gọi:</strong> Chưa kiểm chứng được chủ sở hữu thật của SĐT, số tài khoản ngân hàng hoặc phân tích âm thanh cuộc gọi giả giọng (Deepfake).</li>
                <li><strong>Tài liệu đính kèm (.pdf/.docx):</strong> Hiện chỉ kiểm tra phần mở rộng tệp, chưa phân tích nội dung chữ hoặc macro ẩn bên trong tài liệu.</li>
              </ul>
            </div>

            <div className="p-7 rounded-3xl bg-cyan-950/20 border border-cyan-500/30 space-y-3">
              <div className="flex items-center gap-2.5 text-cyan-400 font-bold text-base">
                <Database className="w-5 h-5 shrink-0" />
                <h3>Dữ liệu sẵn có đang sử dụng</h3>
              </div>
              <ul className="space-y-2 text-xs sm:text-sm text-gray-300 leading-relaxed list-disc pl-5">
                <li>
                  <strong>Kho Resource Whitelist/Blacklist nội bộ:</strong>{' '}
                  {dataStats
                    ? `${dataStats.safeCount} địa chỉ an toàn & ${dataStats.unsafeCount} địa chỉ cảnh báo trong MongoDB (kèm ${dataStats.baselineWhitelistCount} tên miền tham chiếu chuẩn VN).`
                    : 'Gồm danh sách tổ chức chính thống (.gov.vn, .edu.vn, ngân hàng VN) và các địa chỉ lừa đảo do Admin/cộng đồng báo cáo duyệt.'}
                </li>
                <li><strong>Bộ quy tắc Heuristic VN:</strong> Phát hiện từ khóa mạo danh thương hiệu, TLD giá rẻ, địa chỉ IP trực tiếp, đầu số 1900/1800 và kịch bản lừa đảo phổ biến tại Việt Nam.</li>
                <li><strong>Bộ giải mã VietQR &amp; URL cục bộ:</strong> Nhận diện chuẩn EMVCo (000201) và tách URL bên trong ảnh QR trước khi gửi ngữ cảnh cho AI.</li>
              </ul>
            </div>
          </div>

          {/* Core Highlights */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-12">
            <div className="p-6 rounded-2xl bg-white/[0.02] border border-white/10 text-center">
              <div className="text-3xl font-extrabold text-cyan-400 mb-2">&lt; 3 Giây</div>
              <h4 className="font-semibold text-white mb-1">Tốc độ Phân tích</h4>
              <p className="text-xs text-gray-400">Phản hồi nhanh qua tầng Heuristic và Gemini Flash-Lite</p>
            </div>
            <div className="p-6 rounded-2xl bg-white/[0.02] border border-white/10 text-center">
              <div className="text-3xl font-extrabold text-purple-400 mb-2">Minh Bạch</div>
              <h4 className="font-semibold text-white mb-1">Không Khẳng Định Tuyệt Đối</h4>
              <p className="text-xs text-gray-400">Luôn giải thích lý do, nêu giới hạn và khuyến nghị tự xác minh</p>
            </div>
            <div className="p-6 rounded-2xl bg-white/[0.02] border border-white/10 text-center">
              <div className="text-3xl font-extrabold text-emerald-400 mb-2">4 Mức Độ</div>
              <h4 className="font-semibold text-white mb-1">Phân Loại Thực Tế</h4>
              <p className="text-xs text-gray-400">Ít rủi ro, Chưa đủ dữ liệu, Cảnh giác, và Rủi ro cao</p>
            </div>
          </div>

          {/* CTA Box */}
          <div className="p-8 rounded-3xl bg-gradient-to-r from-purple-950/60 to-cyan-950/60 border border-purple-500/30 backdrop-blur-xl flex flex-col sm:flex-row items-center justify-between gap-6">
            <div>
              <h3 className="text-xl font-bold text-white mb-1">Trải nghiệm kiểm tra thử với AI</h3>
              <p className="text-gray-300 text-sm">Gửi thử một đường link, tin nhắn chuyển tiền hoặc ảnh chụp màn hình để xem cách AICEE giải thích.</p>
            </div>
            <Link
              to="/chatbox"
              className="px-6 py-3 rounded-xl bg-gradient-to-r from-purple-500 to-cyan-500 hover:from-purple-400 hover:to-cyan-400 text-white font-semibold text-sm transition-all shadow-[0_0_20px_rgba(168,85,247,0.4)] shrink-0"
            >
              Thử nghiệm Chatbox
            </Link>
          </div>
        </div>
      </main>

      <Footer />
    </div>
  );
};

export default HowItWorks;
