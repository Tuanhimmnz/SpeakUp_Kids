# ADR 0017: Tái Cấu Trúc V30 — Tháp Ngữ Âm Khoa Học 5 Bậc, Engine 3 Game Giọng Nói 4D Thời Gian Thực & Master Admin CMS Tổng 3 Vai Trò

- **Ngày ban hành**: `27/11/2026`
- **Trạng thái**: `Accepted` (Cập nhật kiến trúc sản phẩm thực tế cho phiên bản V30)

## 1. Bối cảnh

Sau giai đoạn hoàn thiện lõi nhận dạng `PhoWhisper` tinh chỉnh GPU (V27–V29), đánh giá trải nghiệm thực tế cho thấy 4 điểm nghẽn lớn ngăn hệ thống vận hành như một sản phẩm hoàn chỉnh:
1. Hai trò chơi luyện nói mặc định chạy ở chế độ `ADULT_CONFIRM` tắt hoàn toàn microphone hoặc chỉ đo ngưỡng âm lượng dB thô mà không sử dụng mô hình nhận dạng tiếng nói `PhoWhisper`.
2. Bài học được duyệt mới tập trung ở từ đơn 1 âm tiết, thiếu cấu trúc bậc thang khoa học của Âm ngữ trị liệu từ khẩu hình đến câu giao tiếp và hội thoại.
3. Mô hình 7 vai trò cũ (`SPECIALIST`, `SUPERVISOR`, `AUDITOR`...) gây phân mảnh giao diện trong khi quản trị viên tổng (`ADMIN`) lại bị chặn không quản lý được hồ sơ chi tiết, lịch sử bản thu và lộ trình học của các bé.
4. Giao diện người dùng còn chứa nhiều nhãn thuật ngữ kỹ thuật nội bộ và thiếu hệ thống đồ họa 4D đồng nhất.

## 2. Quyết định Kiến trúc

1. **Tháp Ngữ âm Tiếng Việt Khoa học 5 Bậc (`CurriculumStage`)**:
   - Tổ chức toàn bộ học liệu theo 5 bậc liên thông: `STAGE_1_ARTICULATION` (Khẩu hình & Âm vị gốc) → `STAGE_2_SYLLABLE_TONE` (Đánh vần & Cặp tối thiểu 6 Thanh điệu) → `STAGE_3_WORD_POSITION` (Từ đơn, từ ghép, từ láy đa vị trí) → `STAGE_4_PHRASE_CARRIER` (Cụm từ & Câu khung giao tiếp 4–8 âm tiết) → `STAGE_5_DIALOGUE_STORY` (Hội thoại tình huống & Kể chuyện tương tác).
   - Bổ sung thuật toán đối sánh từng âm tiết trong câu (`analyzeVietnameseUtteranceAlignment`) phân tách `Âm đầu + Vần + Thanh điệu` kèm hệ số khoan dung theo nhóm tuổi (`4-6` so với `7-8`).
2. **Engine 3 Game Giọng nói 4D Thời gian thực (`VOICE_AI_LIVE` Mặc định)**:
   - Bổ sung chế độ mặc định `VOICE_AI_LIVE` cho 3 trò chơi (`G1` Phi Đội Nón Lá 4D, `G2` Khu Vườn Pha Lê 6 Thanh Điệu `F0`, `G3` Hành Trình Kể Chuyện Giọng Nói 4D) nối trực tiếp WebAudio (`RMS` + tần số cơ bản `F0` + tự động ngắt câu) tới `POST /v1/children/:id/game-voice-turn` và dịch vụ `phowhisper-base-vi-short-v2` nội bộ.
3. **Tinh gọn 3 Vai trò Thực tế & Master Admin CMS Tổng (`PARENT`, `CONTENT_EDITOR`, `ADMIN`)**:
   - Đưa giao diện sản phẩm về đúng 3 vai trò: **Gia đình & Bé (`PARENT`)**, **Biên tập Học liệu (`CONTENT_EDITOR`)** và **Quản trị viên Tổng (`ADMIN`)**.
   - Cấp quyền quản trị toàn cục có ghi nhật ký kiểm toán (`CHILD_ADMIN_ALL` + `SystemAuditEvent` / `AuditEvent`) cho `ADMIN` thông qua cụm API `/v1/admin/children*` để quản lý trọn vẹn mọi tài khoản người dùng, hồ sơ chi tiết 360° của tất cả các bé, nghe lại bản thu âm kiểm tra chất lượng, gán lộ trình bài học riêng và phê duyệt kho học liệu 5 Bậc.
4. **Ngôn ngữ Thiết kế 4D Tactile Diorama & Gỡ bỏ Nhãn Kỹ thuật trên Bề mặt Người dùng**:
   - Tách toàn bộ thông số kỹ thuật nội bộ về trang Vận hành Admin và Phụ lục Bảo vệ `/defense-demo`; đồng bộ hóa giao diện Gia đình & Bé bằng bộ thiết kế 4D lưu tại `apps/web/public/assets/4d/`.

## 3. Hệ quả & Bảo toàn Tuân thủ Pháp lý

- Mọi dữ liệu giọng nói trẻ em tiếp tục xử lý 100% nội bộ tại `127.0.0.1:8001` (`zeroThirdPartyCloudTransfer = true`), giữ nguyên hàng rào `SELECT ... FOR UPDATE` + `dataEpoch`, đồng thuận 2 tầng trẻ `7–8` tuổi và thời hạn lưu trữ âm thanh thô 30 ngày theo Luật BVDLCN `91/2025/QH15` và Nghị định `356/2025/NĐ-CP`.
- Mọi thao tác xem chi tiết hồ sơ hoặc phát lại bản thu âm trẻ từ Master Admin CMS đều bắt buộc kiểm tra trạng thái `consentActive` và ghi vết kiểm toán bất biến.
