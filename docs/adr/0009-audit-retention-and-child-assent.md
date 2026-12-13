# 0009. Lưu giữ nhật ký kiểm toán bằng ID kỹ thuật sau khi xóa hồ sơ và hỏi ý kiến trẻ (Assent) nhóm 7–8 tuổi

- **Trạng thái**: Đã chấp nhận (Accepted — theo quyết định D-09 và D-20 ngày 23/10/2026)
- **Ngày**: `2026-10-23`
- **Liên kết**: [0002-transcript-evaluation-and-privacy-fence.md](0002-transcript-evaluation-and-privacy-fence.md), [backup-retention.md](../architecture/backup-retention.md), [ui-spec.md](../design/ui-spec.md)

---

## 1. Bối cảnh

1. **Nhật ký kiểm toán (Audit Log) sau khi xóa hồ sơ trẻ (`D-09`)**:
   - Đề cương §3 và các yêu cầu `R-01`, `R-02`, `R-09`, `R-12` đòi hỏi hệ thống chứng minh được ai đã cấp/thu hồi consent, xóa hồ sơ, duyệt nội dung, nghe audio bảo vệ hoặc ghi đè kế hoạch luyện tập.
   - Tuy nhiên, khi phụ huynh thu hồi consent hoặc xóa hồ sơ trẻ, hệ thống bắt buộc xóa dữ liệu cá nhân của trẻ (biệt danh, audio, transcript, kết quả đánh giá).
2. **Hỏi ý kiến trẻ (Child Assent) đối với nhóm 7–8 tuổi (`D-20`)**:
   - Theo định hướng thiết kế lấy trẻ em làm trung tâm (UNICEF, UK ICO Age Appropriate Design Code) và tham khảo Luật Bảo vệ dữ liệu cá nhân 2025 (Luật `91/2025/QH15`, Điều 24; Nghị định `356/2025/NĐ-CP` thay thế Nghị định `13/2023/NĐ-CP` từ `01/01/2026`; Luật Trẻ em `102/2016/QH13` Điều 21, 54; Luật An ninh mạng `24/2018/QH14` & `116/2025/QH15`; Luật Công nghiệp công nghệ số / Trí tuệ nhân tạo `134/2025/QH15` — kiểm tra tự động qua `npm run check:vnlaw`), với trẻ từ đủ 7 tuổi trở lên, bên cạnh sự đồng ý (consent) bắt buộc của người giám hộ, ứng dụng cần có bước hỏi ý kiến trẻ bằng ngôn ngữ đơn giản trước khi bắt đầu luyện nói.

---

## 2. Quyết định

1. **Bảng `AuditEvent` và `ConsentDeletionLog` chỉ lưu ID kỹ thuật (`D-09`)**:
   - Mọi bản ghi kiểm toán (`AuditEvent`, `AudioAccessAudit`, `ConsentDeletionLog`) chỉ lưu khóa kỹ thuật ẩn danh (`actorId`, `action`, `targetType`, `targetId` dạng UUID, `dataEpoch`, `createdAt`, `reason` kỹ thuật).
   - **Tuyệt đối không** lưu biệt danh (`nickname`), transcript, đường dẫn file âm thanh chứa thông tin định danh, hay nội dung giọng nói trong bảng kiểm toán.
   - Khi hồ sơ trẻ bị xóa, các bản ghi kiểm toán kỹ thuật được giữ lại để phục vụ đối soát bảo mật và chống hồi sinh dữ liệu khi khôi phục bản sao lưu (`ConsentDeletionLog`), nhưng không thể dùng để tái nhận dạng trẻ.
2. **Màn hình hỏi ý kiến trẻ (Assent) cho nhóm tuổi `7-8` (`D-20`)**:
   - Sau khi người giám hộ đã cấp `Consent` hợp lệ, đối với hồ sơ có `ageBand = '7-8'` (hoặc `age >= 7`), ứng dụng hiển thị màn hỏi ý kiến trẻ một lần bằng câu chữ đơn giản: *"Con có muốn luyện nói cùng Chích không?"* với hai nút *"Có"* và *"Để sau"*.
   - Nếu trẻ chọn *"Để sau"*, ứng dụng quay về màn hình người lớn và không mở micro ghi âm. Khi trẻ chọn *"Có"*, hệ thống ghi nhận mốc `assentGrantedAt` dưới sự kiểm soát của người giám hộ.
