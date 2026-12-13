# 0011. Tích hợp AI cục bộ 100% và Hàng rào an toàn dữ liệu trẻ em (`AI-01`…`AI-12`)

- **Trạng thái**: Đã chấp nhận (Accepted — theo quyết định D-17 và D-18 ngày 23/10/2026)
- **Ngày**: `2026-10-23`
- **Liên kết**: [ai-integration.md](../plan/ai-integration.md), [gap-analysis.md](../proposal/gap-analysis.md), [ui-spec.md](../design/ui-spec.md)

---

## 1. Bối cảnh

Theo quyết định **D-17** và **D-18**, đồ án mở rộng tích hợp AI vào các khu vực hỗ trợ quản trị nội dung (`AI-01`…`AI-05`), tóm tắt báo cáo tuần cho phụ huynh (`AI-06`), trợ lý hướng dẫn sử dụng ứng dụng (`AI-07`), gợi ý bộ lọc thư viện cho chuyên viên (`AI-08`), tìm kiếm thư viện (`AI-09`) và sinh câu thoại/giọng đọc hướng dẫn tĩnh đã duyệt cho chế độ trẻ (`AI-10`, `AI-11`), bên cạnh dịch vụ ASR hiện có (`AI-12`).

Việc mở rộng này phải tuân thủ tuyệt đối các giới hạn đạo đức và bảo mật trong `AGENTS.md`: không chẩn đoán, không chấm phát âm, không đưa dữ liệu trẻ vào prompt model hay dịch vụ đám mây.

---

## 2. Quyết định

1. **Chạy cục bộ 100% (`127.0.0.1`)**:
   - Mọi tác vụ AI chạy trong môi trường cục bộ (`services/ai` và gateway nội bộ của `apps/api`), chỉ lắng nghe trên `127.0.0.1`. Không gọi bất kỳ API đám mây bên ngoài nào.
2. **Hàng rào dữ liệu đầu vào (Strict Input Allowlist)**:
   - Schema đầu vào của mọi route và hàm AI chỉ nhận từ vựng thư viện, tài liệu hướng dẫn công khai của dự án, hoặc bộ số liệu đếm tổng hợp đã ẩn danh.
   - Bất kỳ payload nào chứa các trường cấm (`childId`, `nickname`, `transcript`, `audio`, `email`, `objectKey`) đều bị từ chối ngay lập tức với mã lỗi `422 AI_FORBIDDEN_INPUT_FIELD`.
3. **Hàng rào đầu ra (Output Validator & Non-Diagnostic Guard)**:
   - AI **không** tạo KPI, **không** đánh giá lượt nói của trẻ, **không** thay thế thuật toán `transcript-exact-v1` hay `recommendation-v1`, và **không** trò chuyện trực tiếp với trẻ.
   - Mọi đầu ra của AI phải đi qua bộ kiểm tra tất định: kiểm tra schema JSON, quét danh sách **từ cấm** (`ui-spec.md` §2), kiểm tra chuẩn hóa NFC/dấu tiếng Việt (với `AI-01`/`AI-02`), và đối chiếu khớp tuyệt đối mọi con số với dữ liệu đầu vào (với `AI-06`, nếu lệch tự động chuyển về bản mẫu cố định không dùng AI).
   - Với `AI-07` (Trợ lý hướng dẫn), mọi câu hỏi liên quan đến chẩn đoán y khoa/ngôn ngữ trị liệu đều trả về câu mẫu cố định khuyên tham khảo chuyên viên.
4. **Minh bạch, Provenance và Công tắc tắt (`AI_FEATURES_ENABLED`)**:
   - Mọi nội dung do AI sinh ra hiển thị kèm huy hiệu `"Do AI tạo"` (`AIBadge`) và lưu bản ghi provenance trong bảng `AiGeneration` (`kind`, `modelId`, `modelRevision`, `templateVersion`, `inputHash`, `outputHash`, `validatorResult`).
   - Khi biến môi trường hoặc công tắc quản trị `AI_FEATURES_ENABLED=false`, toàn bộ ứng dụng tự động dùng phương án dự phòng tất định (template/bộ lọc tĩnh) mà không gián đoạn bất kỳ luồng chức năng nào.
