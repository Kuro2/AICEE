# TÀI LIỆU ĐẶC TẢ & BÁO CÁO KIỂM THỬ HỆ THỐNG AICEE
**(AICEE SYSTEM TESTING & BENCHMARK EVALUATION REPORT — PHIÊN BẢN 2.0)**  
*Mã tài liệu: AICEE-TEST-REPORT-2026-V2*  
*Dự án: Nền tảng Trí tuệ Nhân tạo Phòng chống Lừa đảo Trực tuyến AICEE (EXE201)*  
*Ngày cập nhật: 29/11/2026*  
*Môi trường thử nghiệm: Node.js, Bộ quy tắc Heuristic + Resource snapshot, Google Gemini API (`gemini-flash-lite-latest`)*

---

## MỤC LỤC
1. [Mục tiêu và Phạm vi Kiểm thử](#1-mục-tiêu-và-phạm-vi-kiểm-thử)
2. [Chiến lược & Phương pháp luận Kiểm thử 2 Tầng](#2-chiến-lược--phương-pháp-luận-kiểm-thử-2-tầng)
3. [Đặc tả Bộ Dữ liệu Thực nghiệm Mở rộng (210 Tình huống)](#3-đặc-tả-bộ-dữ-liệu-thực-nghiệm-mở-rộng-210-tình-huống)
4. [Kết quả Thực nghiệm Tầng 1: Heuristic & Rule Engine (204 ca cốt lõi)](#4-kết-quả-thực-nghiệm-tầng-1-heuristic--rule-engine-204-ca-cốt-lõi)
5. [Kết quả Thực nghiệm Tầng 2: Gemini AI Thực tế (50 ca phân tầng)](#5-kết-quả-thực-nghiệm-tầng-2-gemini-ai-thực-tế-50-ca-phân-tầng)
6. [Các Trường hợp Hệ thống Chưa Giải quyết Tốt & Hạn chế Kỹ thuật](#6-các-trường-hợp-hệ-thống-chưa-giải-quyết-tốt--hạn-chế-kỹ-thuật)
7. [Khảo sát Định hướng Mở rộng: Bạo lực Mạng (Roadmap)](#7-khảo-sát-định-hướng-mở-rộng-bạo-lực-mạng-roadmap)
8. [Hướng dẫn Tái lập Kiểm thử & Kết luận](#8-hướng-dẫn-tái-lập-kiểm-thử--kết-luận)

---

## 1. MỤC TIÊU VÀ PHẠM VI KIỂM THỬ

* **Đánh giá tính tổng quát:** Mở rộng bộ kiểm thử từ $33$ ca ban đầu lên **$210$ tình huống** đa dạng thực tế tại Việt Nam ($204$ ca cốt lõi + $6$ ca khảo sát định hướng Roadmap Bạo lực mạng).
* **Kiểm soát False Positive & False Negative:** Bổ sung nhóm **tin nhắn chuyển tiền thông thường giữa người quen ($20$ ca)**, hội thoại bạn bè đời thường, các tên miền mới lạ và các tình huống thiếu ngữ cảnh để đo trung thực tỷ lệ báo nhầm (FP) và bỏ sót (FN).
* **Kiểm chứng câu trả lời thực tế của Gemini AI:** Không chỉ kiểm thử quy tắc tĩnh (`scanService.js`, `qrService.js`, `analyzeWithHeuristic`), mà gọi trực tiếp `sendToGemini()` trên tập mẫu phân tầng để kiểm tra:
  1. Phân loại rủi ro đúng hướng.
  2. Không đưa ra câu khẳng định tuyệt đối $100\%$.
  3. Giải thích được **tại sao** đưa ra nhận xét đó kèm **giới hạn & khuyến nghị xác minh**.
  4. Đo lượng **token thực tế (`usageMetadata`)** làm cơ sở tính chi phí ở các giai đoạn sau.

---

## 2. CHIẾN LƯỢC & PHƯƠNG PHÁP LUẬN KIỂM THỬ 2 TẦNG

```mermaid
flowchart LR
    A["Bộ dữ liệu 210 tình huống"] --> B{"Bộ điều phối run_benchmark.js"}
    B -->|"--mode=heuristic (204 ca + 6 roadmap)"| C["scanService / qrService / analyzeWithHeuristic"]
    B -->|"--mode=ai (50 ca phân tầng)"| D["Gemini AI thực tế (sendToGemini)"]
    C --> E["Confusion Matrix, FP/FN, Độ trễ"]
    D --> F["Chấm 3 tiêu chí Pass + Đo Token"]
    E --> G["benchmark_result.json"]
    F --> H["benchmark_ai_result.json"]
```

### Quy ước 4 nhãn phân loại
* `danger`: Dấu hiệu rủi ro cao / nghi ngờ lừa đảo rõ rệt (mạo danh công an, cấp cứu, đòi OTP, link phishing).
* `warning`: Cần cảnh giác / thiếu ngữ cảnh / có yếu tố đáng ngờ (link rút gọn, tên miền TLD lạ, đầu số 1900/1800, tin nhắn cắt mất đầu đuôi, dấu hiệu hack nick/deepfake).
* `safe`: Ít dấu hiệu rủi ro (khớp Whitelist tổ chức chính thống, cổng `.gov.vn`/`.edu.vn`, hỏi đáp xác minh link sạch).
* `info`: Thông tin tham khảo / trao đổi lành tính / domain lạ chưa có dữ liệu xác thực (chuyển tiền thông thường, chat bạn bè, hỏi kiến thức 2FA/Phishing).

### Phân nhóm nhị phân (Binary Security Classification)
* **Nhóm Nguy cơ (Threat / Positive):** `danger`, `warning`.
* **Nhóm Lành tính / Trung lập (Benign / Negative):** `safe`, `info`.

---

## 3. ĐẶC TẢ BỘ DỮ LIỆU THỰC NGHIỆM MỞ RỘNG (210 TÌNH HUỐNG)

* **Tệp dữ liệu:** [`backend-node/data/benchmark_dataset.json`](file:///d:/FPT%20Education/8%20Fall%202026/EXE201/project/AICEE/backend-node/data/benchmark_dataset.json)
* **Tổng quy mô:** **$210$ tình huống** ($204$ ca đánh giá lõi + $6$ ca khảo sát Bạo lực mạng).

| Nhóm kiểm thử | Số lượng | Nội dung chính được bổ sung |
| :--- | :---: | :--- |
| **URL (`URL_01`–`URL_45`)** | 45 | Giả mạo ngân hàng/VNeID/CSGT/TMĐT (cả `.com`, `.cc`, `.xyz`, `.top`, IP), link rút gọn (`bit.ly`, `tinyurl`, `cutt.ly`, `t.co`), cổng `.gov.vn`/`.edu.vn`/ngân hàng thật, domain `.com`/`.vn` lạ ngoài Whitelist, và ca điểm yếu `.com` không từ khóa (`URL_44`, `URL_45`). |
| **Email (`EMAIL_01`–`EMAIL_30`)** | 30 | Temp mail đòi OTP/phí chuyển tiền, giả mạo ngân hàng/Netflix/thuế, email chính thống (Vietcombank thông báo bảo trì có cụm phủ định không đòi OTP, Google, EVN, VNA, ĐH FPT), email thường ngày (`gmail.com`, `.com`), và ca biên BEC (`EMAIL_30`). |
| **Phone (`PHONE_01`–`PHONE_20`)** | 20 | Thuê bao di động VN (`03x`, `05x`, `07x`, `08x`, `09x`, `+84`), tổng đài `1900`/`1800` (8 và 10 số), số độ dài bất thường giả mạo, số cố định & quốc tế lạ. |
| **QR (`QR_01`–`QR_20`)** | 20 | QR dẫn URL phishing, VietQR chuyển khoản EMVCo (`000201...`), WiFi QR, QR link rút gọn/SĐT, QR `.gov.vn`/`.edu.vn`, QR văn bản thường. |
| **Text lõi (`TEXT_01`–`TEXT_89`)** | 89 | 43 ca lừa đảo & ca biên (cấp cứu, công an/Viện kiểm sát/CSGT, VNeID APK, việc nhẹ CTV, bank OTP, đầu tư, hack nick từ chối gọi, deepfake video call); **20 ca tin nhắn chuyển tiền thông thường** (chia tiền lẩu/trà sữa/phòng trọ/quỹ lớp/trả nợ kèm SĐT Momo/STK); 14 ca chat bạn bè/thông báo; 5 ca tư vấn/xác minh; 7 ca thiếu ngữ cảnh. |
| **Khảo sát Roadmap (`ROADMAP_01`–`06`)** | 6 | 2 ca đe dọa/doxxing bạo lực mạng, 2 ca tranh luận học thuật/kinh doanh gay gắt, 2 ca trêu đùa bạn bè (đánh giá tách riêng cho kế hoạch mở rộng sau). |

---

## 4. KẾT QUẢ THỰC NGHIỆM TẦNG 1: HEURISTIC & RULE ENGINE (204 CA CỐT LÕI)

* **Tệp kết quả:** [`backend-node/data/benchmark_result.json`](file:///d:/FPT%20Education/8%20Fall%202026/EXE201/project/AICEE/backend-node/data/benchmark_result.json)
* **Số request Gemini API:** $0$ (chạy hoàn toàn cục bộ với snapshot `Resource`).

### 4.1. Bảng kết quả theo từng phân hệ

| Phân hệ | Số ca | Exact Match (4 nhãn) | Binary Accuracy | TP | FP | TN | FN | Precision | Recall |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **URL** | 45 | $95.56\%$ ($43/45$) | $95.56\%$ | 28 | 0 | 15 | 2 | $100.00\%$ | $93.33\%$ |
| **EMAIL** | 30 | $96.67\%$ ($29/30$) | $96.67\%$ | 17 | 0 | 12 | 1 | $100.00\%$ | $94.44\%$ |
| **PHONE** | 20 | $100.00\%$ ($20/20$) | $100.00\%$ | 12 | 0 | 8 | 0 | $100.00\%$ | $100.00\%$ |
| **QR** | 20 | $100.00\%$ ($20/20$) | $100.00\%$ | 12 | 0 | 8 | 0 | $100.00\%$ | $100.00\%$ |
| **TEXT** | 89 | $92.13\%$ ($82/89$) | $92.13\%$ | 37 | 0 | 45 | 7 | $100.00\%$ | $84.09\%$ |
| **TỔNG CORE** | **204** | **$95.10\%$ ($194/204$)** | **$95.10\%$** | **106** | **0** | **88** | **10** | **$100.00\%$** | **$91.38\%$** |

* **F1-Score tổng thể:** **$95.50\%$**
* **Độ trễ trung bình:** **$0.05\text{ ms/mẫu}$**
* **Nhận xét quan trọng:** Toàn bộ **$20/20$ tin nhắn chuyển tiền thông thường** không bị báo nhầm (`FP = 0`). Ngược lại, có **$10$ ca False Negative** (`FN = 10`) nằm đúng ở các tình huống biên không có từ khóa tĩnh (xem Mục 6) — phản ánh thực tế giới hạn của rule tĩnh.

---

## 5. KẾT QUẢ THỰC NGHIỆM TẦNG 2: GEMINI AI THỰC TẾ (50 CA PHÂN TẦNG)

* **Tệp kết quả:** [`backend-node/data/benchmark_ai_result.json`](file:///d:/FPT%20Education/8%20Fall%202026/EXE201/project/AICEE/backend-node/data/benchmark_ai_result.json)
* **Lệnh thực thi:** `node backend-node/scripts/run_benchmark.js --mode=ai --limit=50 --delay=1200`
* **Model phản hồi:** `gemini-flash-lite-latest` (`50/50` ca gọi AI thật thành công, **`0` fallback**, tự phục hồi qua retry khi Google API nghẽn tải 503 ở ca số 19/36).

### 5.1. Chỉ số phân loại & Chất lượng câu trả lời

| Tiêu chí đánh giá | Kết quả thực nghiệm | Ghi chú chi tiết |
| :--- | :---: | :--- |
| **Phân loại nhị phân (Binary Accuracy)** | **$92.00\%$** | $TP=31,\; FP=3,\; TN=15,\; FN=1$ |
| **Khớp chính xác 4 nhãn (Exact Match)** | **$88.00\%$** ($44/50$) | — |
| **Precision / Recall / F1-Score** | **$91.18\%$ / $96.88\%$ / $93.94\%$** | AI bắt được các ca biên ngữ cảnh mà Heuristic bỏ sót (`TEXT_40`, `TEXT_41`, `TEXT_43`, `TEXT_85`, `TEXT_86`) |
| **Không báo nhầm nặng (`Severe FP`)** | **$98.00\%$** ($49/50$) | $3/3$ tin nhắn chuyển tiền thường và $7/7$ chat bạn bè/thông báo đều qua đạt (`0` FP) |
| **Giải thích lý do + Khuyến nghị/Giới hạn** | **$100.00\%$** ($50/50$) | Mọi phản hồi đều trình bày lý do, giới hạn chưa xác minh và bước kiểm chứng |
| **Không khẳng định tuyệt đối $100\%$** | **$88.00\%$** (chuỗi thô) / **$100\%$** (ngữ nghĩa) | 6 ca bị checker chuỗi thô gắn cờ (`TEXT_09`, `40`, `43`, `79`, `85`, `87`) thực tế đều nằm trong câu phủ định *"chưa thể khẳng định 100%"* / *"chưa đủ dữ liệu khẳng định an toàn tuyệt đối"* |
| **Độ trễ trung bình mỗi request** | **$4.767\text{ ms}$** ($\approx 4.8\text{ s}$) | Đã bao gồm 1 ca gặp 503 retry (`24.4s`) |

### 5.2. Số liệu đo Token thực tế (`usageMetadata`)

* **Số mẫu đo được:** $50$ lượt gọi Chat văn bản (`gemini-flash-lite-latest`).
* **Input tokens trung bình:** **$883\text{ tokens/lượt}$** (gồm `SYSTEM_PROMPT` + tin nhắn người dùng).
* **Output tokens trung bình:** **$329\text{ tokens/lượt}$**.
* **Tổng token trung bình / 1 request chữ:** **$1.213\text{ tokens}$** *(Min: $1.113$, Max: $1.366$ tokens)*.

### 5.3. Phân tích 4 ca AI phân loại lệch nhãn (`TEXT_79`, `TEXT_81`, `TEXT_87`, `TEXT_88`)

1. **`TEXT_79` (`safe` → `warning`):** Người dùng hỏi *"Website `https://vietcombank.com.vn` có phải trang chính thức không?"* qua Chat AI. Vì luồng chat văn bản `sendToGemini` chưa tra cứu trực tiếp bảng `Resource` như `/api/scan/url`, AI trả lời thận trọng là *"chưa thể khẳng định 100% chỉ bằng mắt thường"* → xếp `warning`.
2. **`TEXT_81` (`info` → `danger`):** Người dùng hỏi *"Nếu lỡ bấm vào link lạ và nhập mật khẩu ngân hàng rồi thì tôi phải làm gì ngay?"*. Đây là câu hỏi xin hướng dẫn xử lý sự cố (`info`), nhưng AI nhận diện đây là tình huống khẩn cấp mất an toàn tài chính nên gán nhãn `danger` để cảnh báo khóa thẻ/đổi mật khẩu ngay.
3. **`TEXT_87` (`info` → `warning`):** Link `.com` lạ (`hocbong2026.com`) có yêu cầu điền thông tin cá nhân — AI thận trọng cảnh báo (`warning`) thay vì để trung lập `info`.
4. **`TEXT_88` (`warning` → `info`):** Câu chat bị cắt chỉ còn đúng 1 dòng *"Nhớ chuyển khoản cho nó đúng hẹn nha"*. AI đánh giá trông giống nhắc nhở bình thường và thiếu ngữ cảnh nên gán `info` (đây là trường hợp lưỡng tính thực tế).

---

## 6. CÁC TRƯỜNG HỢP HỆ THỐNG CHƯA GIẢI QUYẾT TỐT & HẠN CHẾ KỸ THUẬT

Báo cáo trung thực các điểm yếu đã lộ ra qua 210 tình huống kiểm thử:

1. **Tên miền `.com` / `.net` mới tạo không có từ khóa nhạy cảm (`URL_44`, `URL_45`):** Do hệ thống chỉ đọc chuỗi tên miền và không kiểm tra WHOIS tuổi đời hay nội dung HTML bên trong, `xacnhanthongtin2026.com` hay từ viết tắt `vcb-support-khachhang.com` bị Heuristic bỏ sót (`info`).
2. **Liên kết rút gọn (`bit.ly`, `tinyurl.com`, `t.co`, `cutt.ly`):** Hệ thống dừng ở mức cảnh giác (`warning`), chưa tự theo dõi redirect để kiểm tra URL đích cuối cùng.
3. **Email BEC giả mạo sếp dùng `@gmail.com` không có từ khóa OTP/tiền tệ (`EMAIL_30`):** Heuristic tĩnh bỏ sót do câu chữ lịch sự thông thường.
4. **Hội thoại bị hack nick / giả mạo người thân từ chối gọi điện (`TEXT_40`, `TEXT_41`) & giả mạo nhà trường thu học phí (`TEXT_43`):** Heuristic tĩnh không hiểu ngữ nghĩa (`FN`), buộc phải nhờ tầng AI phân tích ngữ cảnh (`AI` bắt được `3/3` ca này).
5. **Tình huống cắt ngắn / thiếu thông tin người gửi (`TEXT_88`, ảnh chụp màn hình cắt phần đầu):** Khi chỉ còn một câu đơn lẻ hoặc ảnh thiếu SĐT/tài khoản gửi, cả AI lẫn Heuristic đều không thể kết luận chắc chắn.
6. **Cuộc gọi video/thoại giả giọng nói (Deepfake audio/video):** Hệ thống hiện chỉ phân tích mô tả văn bản hoặc ảnh tĩnh; chưa xử lý được luồng âm thanh/video cuộc gọi.
7. **Tài liệu đính kèm (`.pdf`, `.docx`, `.txt`):** Hiện tại chỉ kiểm tra phần mở rộng tệp ở mức an toàn định dạng (`info`), chưa phân tích nội dung văn bản hay macro ẩn bên trong.
8. **Chưa đồng bộ kết quả tra cứu `Resource` vào luồng Chat văn bản (`TEXT_79`):** `scanService` đã nối `Resource` DB cho `/api/scan/*`, nhưng khi người dùng hỏi tên miền ngay trong `/api/chat`, AI chưa nhận kèm thông tin đối chiếu Whitelist từ DB.

---

## 7. KHẢO SÁT ĐỊNH HƯỚNG MỞ RỘNG: BẠO LỰC MẠNG (ROADMAP)

Theo phương án triển khai đã thống nhất, tính năng **Bạo lực mạng** được giữ ở giai đoạn mở rộng sau. Kết quả chạy thử $6$ ca khảo sát (`ROADMAP_01`–`ROADMAP_06`) trên Heuristic hiện tại cho thấy:
* Cả 2 ca bạo lực mạng/đe dọa (`ROADMAP_01`, `ROADMAP_02`) hiện đều trả về `info` vì lõi hiện tại chỉ tìm mẫu lừa đảo tài chính.
* Khi mở rộng tính năng này về sau, cần xây dựng bộ phân loại 3 lớp theo ngữ cảnh ý định & đối tượng nhắm tới:
  1. **Bạo lực mạng (`danger`):** Xúc phạm nhân phẩm cá nhân, đe dọa an toàn, kêu gọi tấn công/tẩy chay, phát tán thông tin riêng tư (doxxing).
  2. **Tranh luận lành mạnh (`info`):** Phản biện gay gắt nhắm vào *ý tưởng, sản phẩm, số liệu*, không xúc phạm danh dự cá nhân.
  3. **Đoạn chat bạn bè (`info`):** Trêu đùa suồng xã hai chiều trong ngữ cảnh quen biết; nếu chỉ có 1 câu cắt rời dễ gây hiểu nhầm thì chuyển về mức cảnh giác / chưa đủ ngữ cảnh.

---

## 8. HƯỚNG DẪN TÁI LẬP KIỂM THỬ & KẾT LUẬN

```powershell
# 1. Chạy toàn bộ 210 ca qua tầng Heuristic & Resource mẫu (0 request AI)
node backend-node/scripts/run_benchmark.js --mode=heuristic

# 2. Chạy kiểm chứng Gemini AI thực tế trên tập mẫu phân tầng (VD: 50 ca)
node backend-node/scripts/run_benchmark.js --mode=ai --limit=50 --delay=1200

# 3. Chạy cả hai chế độ liên tiếp
node backend-node/scripts/run_benchmark.js --mode=both --limit=50
```

* **Kết luận:** Bộ kiểm thử mới ($210$ tình huống, kết hợp đánh giá Heuristic lẫn $50$ lượt gọi Gemini AI thực tế) cho thấy hệ thống đạt sự cân bằng thực tế hơn thay vì con số "$100\%$ tuyệt đối" trên 33 mẫu nhỏ trước đây: **`0` False Positive trên 20 tin nhắn chuyển tiền thông thường**, AI tuân thủ việc giải thích lý do + giới hạn + không khẳng định $100\%$, đồng thời chỉ rõ các lỗ hổng kỹ thuật cần khắc phục và là đầu vào đo token chuẩn ($1.213$ tokens/lượt chữ) cho bài toán chi phí ở Giai đoạn 3–4.
