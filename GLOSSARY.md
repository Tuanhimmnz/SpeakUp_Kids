# Thuật ngữ chuẩn SpeakUp Kids (GLOSSARY)

Tài liệu này định nghĩa các thuật ngữ miền nghiệp vụ và kỹ thuật dùng thống nhất trong [Đề cương v2](docs/proposal/SpeakUp_Kids_Proposal_v2.md), [Hợp đồng tích hợp](docs/contracts/integration.md) và [Thiết kế hệ thống](docs/architecture/system-design.md).

| Thuật ngữ | Định nghĩa | Giới hạn và lưu ý |
|---|---|---|
| **ChildProfile** | Hồ sơ luyện tập của trẻ do người giám hộ (`PARENT`) tạo và sở hữu. | Trẻ không tự tạo tài khoản và không tự cấp consent. |
| **Guardian / Parent** | Người lớn sở hữu hồ sơ trẻ, có quyền cấp/thu hồi consent, quản lý assignment và xóa hồ sơ. | Không xem được hồ sơ của guardian khác. |
| **Specialist** | Giáo viên hoặc chuyên viên được guardian cấp quyền `ACTIVE` trên từng hồ sơ trẻ. | Mất quyền ngay khi guardian gỡ assignment hoặc thu hồi consent. |
| **Admin** | Vai trò quản trị danh mục bài luyện (`Exercise`) và vận hành kỹ thuật. | Không mặc nhiên có quyền đọc audio hoặc transcript của trẻ chỉ vì role `ADMIN`. |
| **Consent Epoch (`dataEpoch`)** | Số nguyên tăng đơn điệu mỗi khi trạng thái đồng ý (`AUDIO_PRACTICE`) thay đổi hoặc hồ sơ bị xóa. | Dùng làm hàng rào (`fence`) chặn upload muộn, job xử lý muộn và request kế hoạch/review cũ. |
| **Exercise** | Bài luyện tập gồm `targetText`, `acceptedAnswers`, `contentUnit`, `interactionMode`, `ageBands`, `media` và `version`. | Chỉ bài `approved = true` và `enabled = true` mới được dùng tạo phiên luyện. |
| **PracticeSession** | Phiên luyện tập gắn với một hồ sơ trẻ và bản chụp bất biến (`snapshot`) của bài luyện tại thời điểm bắt đầu. | Trạng thái: `ACTIVE`, `COMPLETED`, `CANCELLED`, `EXPIRED`. `COMPLETED` chỉ nghĩa là kết thúc phiên, không phải trẻ đã thành thạo. |
| **PracticeAttempt** | Một lượt ghi âm và đánh giá trong phiên luyện, định danh bởi `idempotencyKey` duy nhất theo hồ sơ trẻ. | Lỗi kỹ thuật (`FAILED`, `TIMED_OUT`, `UPLOAD_FAILED`, `REJECTED`) không tính vào giới hạn lượt đánh giá hợp lệ của trẻ. |
| **Automatic Evaluation** | Kết quả so khớp transcript bảo thủ (`transcript-exact-v1`) do backend tạo sau khi nhận đầu ra từ dịch vụ ASR. | Giữ nguyên dấu tiếng Việt (Unicode NFC). Không dùng `recognitionConfidence` làm điểm phát âm. |
| **Effective Observation** | Kết quả có hiệu lực hiện tại của một lượt luyện: lấy `ReviewRevision` mới nhất nếu có, ngược lại lấy `Automatic Evaluation`. | Dùng thống nhất cho báo cáo `/report` và gợi ý `/recommendations` để tránh cộng trùng. |
| **ReviewRevision** | Bản ghi nhận xét bất biến theo số thứ tự nối tiếp do chuyên viên có assignment `ACTIVE` tạo trên một lượt luyện hợp lệ. | Không ghi đè kết quả tự động ban đầu; lý do review bị xóa khi thu hồi consent. |
| **PracticePlanRevision** | Bản ghi kế hoạch luyện tập và bài ghim (`pinnedExerciseId`) theo số thứ tự nối tiếp trong `dataEpoch` hiện hành. | Bị xóa khi thu hồi consent hoặc xóa hồ sơ. |
| **Tombstone / CleanupTask** | Dấu vết xóa logic và tác vụ dọn object trên kho lưu trữ riêng tư có `generation` tăng dần và kiểm tra lại `HEAD 404`. | Chứng minh vắng mặt qua API lưu trữ, không tự động tương đương xóa vật lý trên mọi bản sao đĩa. |
| **Góc trò chơi luyện nói (`GameSession`)** | Lớp trò chơi thưởng nỗ lực luyện nói từ đơn và cụm từ ngắn (`G1 — Bắn Sao Băng`, `G2 — Mưa Chữ`) gắn với hồ sơ trẻ trong `dataEpoch` hiện hành (ADR [0015](docs/adr/0015-speech-games-reward-layer.md)). | Không ghi âm ra file, không tải audio lên server, không gọi dịch vụ ASR trong game, không hiển thị phần trăm (`%`) và không có trạng thái thua (`Game Over`). |
| **Chơi cùng bé (`ADULT_CONFIRM`)** | Chế độ chơi mặc định trong đó người lớn ngồi cạnh trẻ (sau `ParentGate`), nghe trực tiếp và giữ nút `0.6s` chọn `"Đạt"`, `"Gần đạt"` hoặc `"Nói lại nhé"` (có hoàn tác `3s`). | Hoạt động hoàn toàn không cần quyền microphone; máy không tự chấm phát âm của trẻ. |
| **Bé tự chơi (`SOLO_EFFORT`)** | Chế độ chơi tùy chọn sử dụng bộ phát hiện hoạt động giọng nói theo ngưỡng âm lượng (`dBFS`) sau khi phát giọng mẫu để kích hoạt hiệu ứng thưởng nỗ lực. | Chỉ phát hiện có hoạt động giọng nói đủ thời lượng hợp lệ, không chấm độ chính xác phát âm và không lưu bản ghi âm. |
