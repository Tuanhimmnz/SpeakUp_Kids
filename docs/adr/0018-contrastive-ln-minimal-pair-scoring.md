# ADR 0018: Chấm Cặp Tối Thiểu L/N Bằng Căn Chỉnh Cưỡng Bức Xáo Trộn Mù Kèm Vùng Từ Chối Chấm (`UNSURE`)

- **Trạng thái**: Đã chấp nhận (`Accepted` — 2026-12-05)
- **Liên kết**: [0002-transcript-evaluation-and-privacy-fence.md](0002-transcript-evaluation-and-privacy-fence.md), [0015-speech-games-reward-layer.md](0015-speech-games-reward-layer.md), [ba-interviews-20261205.md](../research/ba-interviews-20261205.md)

## 1. Bối cảnh và vấn đề cốt lõi

Qua phân tích nghiệp vụ âm ngữ học ([ba-interviews-20261205.md](../research/ba-interviews-20261205.md)) và kiểm tra mã nguồn, hai hạn chế nghiêm trọng (P0) đã xuất hiện khi áp dụng giải mã giọng nói tự do (*free-decode ASR*) cho bài tập sửa ngọng phụ âm đầu `L / N` ở trẻ 4–8 tuổi:

1. **Củng cố ngược lỗi phát âm ở tầng căn chỉnh văn bản:** Quy tắc căn chỉnh âm tiết cũ xếp `INITIAL_SHIFT` (`"lón"` thay cho `"nón"`) vào nhóm "gần khớp" (`CLOSE_HIT`, tặng 1 sao và pháo hoa), thậm chí ở câu `>= 3` âm tiết cho trẻ 4–6 tuổi (`"bé đội lón lá"` khớp `3/4 = 0.75`) vẫn trao `BULLSEYE` (3 sao).
2. **Thiên lệch tự sửa hộ (*LM Autocorrect Bias*) của bộ giải mã tự do:** Các mô hình Whisper / PhoWhisper huấn luyện trên lời nói người lớn kết hợp mô hình ngôn ngữ nội tại, nên khi người nói phát âm từ vô nghĩa hoặc ít gặp do ngọng (`"lón lá"`), giải mã beam search tự do có xu hướng kéo văn bản đầu ra về cụm từ có nghĩa phổ biến (`"nón lá"`). Ngược lại, nếu truyền thẳng `targetText` vào `initial_prompt` hay `hotwords` của dịch vụ Python sẽ vi phạm bất biến kiến trúc tại ADR 0002 ("Python không biết đáp án mục tiêu", `promptUsed = false`).

## 2. Quyết định kiến trúc

### 2.1 Khái niệm Tiếng trọng tâm (`focusSyllableIndices`) và Không thưởng lỗi (`Zero Error Reinforcement`)
- Trong `packages/contracts/src/vietnamese.ts`, hàm `findLnFocusSyllableIndices` xác định mọi vị trí âm tiết có phụ âm đầu `l-` hoặc `n-` (tách biệt hoàn toàn với các âm ghép `nh-`, `ng-`, `ngh-`).
- Mọi sự hoán đổi `l <-> n` trên tiếng trọng tâm được phân loại tường minh `focusVerdict = 'FOIL_HEARD'`, gắn hướng lỗi `errorDirection ∈ {'L_TO_N', 'N_TO_L'}`, đặt `overallOutcome = 'EFFORT_RETRY'`, **`starsDelta = 0`**, không kích hoạt tia sáng hay pháo hoa ăn mừng, đồng thời trả mẹo đặt lưỡi/cánh mũi đúng theo hướng lỗi và hình khẩu hình tương ứng (`mouth-n-nasal-4d.png` cho âm mũi `N`, `mouth-l-alveolar-4d.png` cho âm bên `L`).
- Một câu nhiều âm tiết chỉ được phép đạt `BULLSEYE` khi **100% tiếng trọng tâm** khớp `EXACT`. Lượt không có tiếng nói (`NO_SPEECH`) trả `pointsOutOf10 = 0` thay vì `5/10`.

### 2.2 Endpoint Chấm Đối Chiếu Mù `POST /v1/contrast-scores` trên `services/speech`
- Dịch vụ Python bổ sung `POST /v1/contrast-scores` nhận âm thanh trong RAM (`spool_max_size` khóa cứng không ghi đĩa) và danh sách `2..4` chuỗi ứng viên **đã được tầng NestJS xáo trộn ngẫu nhiên mật mã (`randomInt`) trước khi gửi**.
- Dịch vụ Python **hoàn toàn không biết ứng viên nào là đáp án mục tiêu hay vế đối dễ nhầm (`foil`)**, bảo toàn tuyệt đối ranh giới tại ADR 0002:
  - `provenance.promptUsed = false`
  - `recognitionConfidence = null`
  - `calibrated = false`
- Sau khi qua cổng chất lượng thô và `Silero VAD`, `SpeechEngine` trích xuất đặc trưng âm học và chạy `WhisperModel.model.align(encoder_output, sot_sequence, [tokens], num_frames)` của CTranslate2 để tính trung bình log-xác suất token (`meanLogProb`) cho từng ứng viên độc lập với ưu tiên từ vựng của beam search.

### 2.3 Hợp nhất Lai (`Hybrid Contrastive Fusion`) và Vùng Từ Chối Chấm (`UNSURE`) tại NestJS
Tại `apps/api/src/ln-contrast-fusion.ts`, tầng NestJS khôi phục thứ tự ứng viên và tính độ chênh log-xác suất $\Delta = \text{meanLogProb}(\text{target}) - \text{meanLogProb}(\text{foil})$:
- Nếu giải mã tự do nghe ra vế đối (`FOIL_HEARD`) $\rightarrow$ giữ `FOIL_HEARD` (trừ khi $\Delta > +0.85$ nghiêng hẳn về mục tiêu thì hoãn sang `UNSURE`).
- Nếu giải mã tự do trả về mục tiêu (`TARGET_MATCHED`), kiểm tra $\Delta$ để chống tự sửa hộ:
  - $\Delta \le -0.22$: bộ mã hóa âm học nghiêng rõ về vế đối $\rightarrow$ bắt được ca tự sửa hộ, chuyển thành **`FOIL_HEARD`**.
  - $-0.22 < \Delta < +0.28$: chênh lệch nằm trong vùng biên chưa chắc chắn $\rightarrow$ từ chối chấm tự động, trả **`UNSURE`** (`requiresAdultConfirm = true`) để mở khay `AdultConfirmDock` mời bố mẹ xác nhận 1 chạm.
  - $\Delta \ge +0.28$: cả giải mã và căn chỉnh âm học thống nhất $\rightarrow$ **`TARGET_HEARD`**.
- Cờ bằng chứng `evidence` tách bạch trung thực:
  - `ASR_CONTRAST`: cả hai vế đều là từ tiếng Việt có nghĩa (`na/la`, `no/lo`, `nửa/lửa`...) và $|\Delta| \ge 0.28$.
  - `ASR_WEAK`: vế đối là âm tiết vô nghĩa (`"lón"`, `"nợn"`) hoặc không có điểm đối chiếu.
  - `PARENT`: bố mẹ xác nhận trực tiếp.

## 3. Hệ quả và Giới hạn Trung thực

- **Ưu điểm:** Ngăn chặn triệt để lỗi thưởng sao khi trẻ nói ngọng L/N; giảm đáng kể hiện tượng giải mã tự do che lấp lỗi âm đầu; giữ nguyên bất biến quyền riêng tư không lưu âm thanh và không mớm đáp án cho Python; giữ nguyên tương thích ngược cho ứng dụng di động.
- **Giới hạn bắt buộc công bố (`calibrated = false`):** Ngưỡng biên $\Delta \in [-0.22, +0.28]$ mới được kiểm định trên giọng người lớn mở (`CC0`) và giọng tổng hợp có kiểm soát (`HoaiMyNeural` / `NamMinhNeural`), **chưa được hiệu chuẩn lâm sàng trên tập dữ liệu giọng trẻ em nói ngọng thực tế (`childDataUsed = false`)**. Do đó, các lượt `UNSURE` hoặc `ASR_WEAK` không tự động tính vào chỉ số thành thạo nếu chưa có xác nhận của phụ huynh, và sản phẩm chỉ đóng vai trò công cụ luyện tập tại nhà, không thay thế chuyên viên âm ngữ trị liệu.
