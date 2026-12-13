# 0015. Góc trò chơi luyện nói (G9): Lớp trò chơi thưởng nỗ lực không chấm máy, không ghi âm trong game, không phần trăm

- **Trạng thái**: Đã chấp nhận (Accepted — theo đặc tả [speech-games.md](../plan/speech-games.md) bản 4)
- **Ngày**: `2026-10-23`
- **Liên kết**: `AGENTS.md`, [speech-games.md](../plan/speech-games.md), [ui-spec.md](../design/ui-spec.md), [GLOSSARY.md](../../GLOSSARY.md), [traceability.md](../quality/traceability.md)

---

## 1. Bối cảnh

Trẻ em trong độ tuổi `4–8` cần động lực tích cực và tương tác vui nhộn khi luyện nói từ đơn và cụm từ ngắn tiếng Việt cùng phụ huynh hoặc chuyên viên. Tuy nhiên, theo nguyên tắc đạo đức cốt lõi của SpeakUp Kids (`AGENTS.md` §1 và §3):

1. Hệ thống **không chẩn đoán**, **không điều trị**, **không chấm độ chuẩn phát âm** và **không hiển thị phần trăm (`%`) phát âm đúng**.
2. Mô hình ASR giọng người lớn chưa được hiệu chuẩn trên dữ liệu giọng nói trẻ em tiếng Việt (`R-14`). Nếu dùng ASR tự động làm cổng quyết định thắng/thua trong trò chơi thời gian thực, nhận dạng sai của máy sẽ phạt oan trẻ (false reject) hoặc tạo áp lực tâm lý.
3. Trong lúc chơi game tương tác nhanh, việc ghi âm và tải tệp âm thanh lên máy chủ hoặc dịch vụ speech làm tăng độ trễ và rủi ro quyền riêng tư không cần thiết.

Do đó, cần một kiến trúc **Góc trò chơi luyện nói (`G9`)** vừa đáp ứng cơ chế *"phát âm đúng/gần đúng mới bắn"* khi có người lớn đồng hành, vừa cho phép trẻ tự chơi an toàn dựa trên nỗ lực phát âm mà không vi phạm giới hạn đạo đức.

---

## 2. Quyết định

### 2.1. Hai chế độ chơi tách bạch và trung thực (`ADULT_CONFIRM` mặc định, `SOLO_EFFORT` tùy chọn)
- **Chế độ A — "Chơi cùng bé" (`ADULT_CONFIRM`, mặc định)**:
  - Người lớn ngồi cạnh trẻ (mở khóa qua `ParentGate`), nghe trực tiếp giọng trẻ và giữ nút **0.6 giây** trên một trong 3 lựa chọn ở góc màn hình:
    - **"Đạt"** (`EXACT`): kích hoạt hành động chính có thưởng lớn (ví dụ: tàu bắn tia sáng trúng sao băng, hạt mưa nở hoa vào giỏ) và cộng `starsEarned` + `targetsCompleted` + `adultExactCount`.
    - **"Gần đạt"** (`CLOSE`): kích hoạt hành động khích lệ nhẹ (tia sáng sượt qua làm sao băng lấp lánh, giọt mưa hóa cầu vồng nhỏ) kèm lời động viên *"Gần được rồi, mình thử một lần nữa nhé!"*, phát lại giọng mẫu một lần và cộng `adultCloseCount`.
    - **"Nói lại nhé"** (`RETRY`): phát lại giọng mẫu chậm rãi để trẻ thử lại (tối đa 3 lần thử cho mỗi mục tiêu; hết 3 lần vẫn thưởng sao khích lệ và chuyển sang từ tiếp theo, không bao giờ có trạng thái thua).
  - Có nút **"Hoàn tác"** trong **3 giây** nếu người lớn bấm nhầm.
  - Chế độ A **hoạt động hoàn toàn không cần quyền microphone**, đảm bảo chơi được ngay cả khi trình duyệt hoặc thiết bị chặn quyền thu âm.
- **Chế độ B — "Bé tự chơi" (`SOLO_EFFORT`)**:
  - Máy **chỉ phát hiện hoạt động giọng nói theo ngưỡng âm lượng (dBFS)** để biết trẻ đã cố gắng nói sau khi nghe mẫu, hoàn toàn **không chấm đúng/sai phát âm bằng ASR**.
  - Bộ phát hiện hoạt động giọng nói (`SpeechActivityDetector`) đo nền ồn (`noiseFloorDb`) trong 1 giây đầu, đặt ngưỡng động `thresholdDb = max(noiseFloorDb + 12 dB, -45 dBFS)`, yêu cầu âm thanh vượt ngưỡng liên tục `>= 120 ms` để tính bắt đầu nói, im lặng `>= 500 ms` (`WORD`) hoặc `>= 800 ms` (`PHRASE`) để kết thúc lượt, và tổng thời lượng tiếng nói nằm trong khoảng `[max(250 ms, 0.3 × modelAudioDuration), min(4000 ms, 3.0 × modelAudioDuration)]`.
  - Trong khi phát `modelAudio` và thêm `300 ms` sau khi phát xong, bộ thu mức âm lượng tự động tắt (`muted`) để loa máy không tự kích hoạt lượt bắn.
  - Nếu thiết bị hoặc nền tảng không hỗ trợ đọc mức âm lượng thời gian thực (`metering`), giao diện tự động ẩn Chế độ B và chỉ hiển thị Chế độ A.

### 2.2. Không ghi âm ra file, không gọi dịch vụ ASR, không thêm thư viện ngoài
- Trong suốt phiên chơi (`G1 — Bắn Sao Băng`, `G2 — Mưa Chữ`), ứng dụng web (`Web Audio API: getUserMedia + AnalyserNode`) và ứng dụng di động (`expo-audio` metering + `react-native-reanimated`) **chỉ đọc chỉ số biên độ âm thanh trong bộ nhớ**, không ghi tệp âm thanh xuống đĩa, không tạo `PracticeAttempt`, không tải dữ liệu lên S3 và không gọi dịch vụ `services/speech`.
- **Không cài thêm bất kỳ dependency nào** vào `package.json` hay `package-lock.json`.

### 2.3. Hàng rào nội dung, quyền riêng tư và báo cáo đếm số lượng
- Endpoint `GET /v1/children/:id/game-content?game=G1|G2` tái sử dụng chính xác bộ lọc bài tập đã duyệt của phiên luyện tập chính (`status = 'APPROVED'`, `approvalTier IN ('MANUAL', 'SAMPLE_PREAPPROVED')`), có tệp giọng mẫu `modelAudio` hợp lệ trên đĩa, khớp `ageBands` của trẻ, ưu tiên bài trong `PracticePlanRevision` hiện hành (`<= 60%`) và trộn bài ngẫu nhiên theo seed tất định (`>= 40%`). Đồng thời vá lỗi `V-15` bằng cách đặt mặc định `ExerciseContent.approvalTier = "DRAFT"` trong Prisma schema và migration.
- Bảng `GameSession` và các endpoint `POST /v1/children/:id/game-sessions`, `GET /v1/children/:id/game-summary` chỉ lưu và trả về **số đếm tổng hợp** (`targetsSeen`, `targetsCompleted`, `starsEarned`, `soloVoiceTriggers`, `adultExactCount`, `adultCloseCount`, `adultRetryCount`, `techIssueCount`), có khóa dòng `FOR UPDATE` trên `ChildProfile`, kiểm tra `consentActive`, `dataEpoch`, hồ sơ đã xóa và khóa chống gửi trùng `clientSessionKey`.
- Mọi màn hình trò chơi và báo cáo tóm tắt tuyệt đối **không hiển thị ký hiệu `%`**, không có thanh máu/mạng sống, không có `"Game Over"`, không bảng xếp hạng và không đếm chuỗi ngày liên tiếp (streak).

---

## 3. Hệ quả

- **Tích cực**: Trẻ có không gian chơi thưởng nỗ lực an toàn tuyệt đối về mặt sư phạm và quyền riêng tư; phụ huynh và chuyên viên có công cụ xác nhận trực tiếp (*"Chơi cùng bé"*) sát thực tế mà không bị nhiễu bởi sai số ASR trên giọng trẻ em.
- **Giới hạn**: Chế độ *"Bé tự chơi"* chỉ xác nhận có hoạt động phát âm đủ thời lượng, không thay thế đánh giá ngữ âm của chuyên viên hay luồng luyện tập có lưu mẫu âm thanh để chuyên viên review.
