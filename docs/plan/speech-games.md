# Đặc tả "Góc trò chơi luyện nói" cho SpeakUp Kids (bản 4 – rút gọn, 23/10/2026 21:15)

Người viết: phiên reviewer. Đây là đặc tả, **chưa phải code**. **Prompt cho agent thực thi ở §11.**

Bản 4 thay hoàn toàn bản 1–3. Người dùng yêu cầu "đừng làm cao siêu, tránh bị hỏi vặn khi bảo vệ", nên phạm vi chỉ giữ những gì **giải thích được trong một câu** và **không thêm dependency**. Thay đổi so với bản 3 ở §13.

## 0. Một câu giải thích cho hội đồng

> Trò chơi là **lớp thưởng** đặt trên các bài luyện đã được duyệt. **Người lớn ngồi cùng nghe và bấm "Đạt / Gần đạt / Nói lại nhé"**, nên chỉ khi bé nói đúng hoặc gần đúng thì tàu mới bắn. Máy không chấm phát âm, không ghi âm, không gửi audio đi đâu.

Vì sao không để máy chấm (bằng chứng trong repo):
- `evaluateTranscript` trong `packages/contracts/src/index.ts` chỉ so khớp nguyên văn transcript (`transcript-exact-v1`, `calibrated: false`). Không có mức "gần đúng".
- Benchmark ASR trong `docs/evidence/asr-benchmark.json` chỉ có 6 mẫu người lớn. Child-data benchmark là `NOT_VERIFIED`.
- Từ lúc bé nói xong đến khi có transcript mất khoảng 1–3 s, quá chậm cho game.
- `AGENTS.md` cấm chấm độ chuẩn và cấm tính lỗi kỹ thuật là lỗi của trẻ.

## 1. Phạm vi

| Có làm | Không làm (đã cắt) |
|---|---|
| 2 game: **G1 Bắn Sao Băng**, **G2 Mưa Chữ**, dùng chung một luồng lượt chơi | G3–G6, skin, mở khóa, sticker, album |
| Chế độ A "Chơi cùng bé" (người lớn xác nhận), **mặc định** | Máy chấm bằng ASR/transcript, phần trăm, điểm |
| Chế độ B "Bé tự chơi": chỉ nhận biết bé **có nói** | Đếm âm tiết, đo cao độ, VAD bằng mô hình học máy |
| Web + Android + iOS (cùng code Expo) | Skia, PixiJS, Rive, game loop 60 fps, ECS, PRNG seed |
| Đọc **mức âm lượng** ngay trên máy, không lưu | Ghi âm, upload audio, gọi dịch vụ speech trong game |
| Lưu **số đếm** mỗi phiên, báo cáo cho người lớn | Độ khó thích ứng, giới hạn theo ngày, kill switch, khóa nhiều tab |
| Dùng lại thư viện bài đã duyệt | Cờ `gameEligible` riêng, logic ưu tiên phức tạp |

**Không thêm dependency.**
- Web: Web Audio API (`getUserMedia` + `AnalyserNode`) có sẵn trong trình duyệt; hiệu ứng bằng CSS/React.
- Mobile: `expo-audio` (đã có, đọc metering) và `react-native-reanimated` (đã có).
- Nếu `expo-audio` metering không chạy trên một nền tảng (**cần xác minh** trên SDK 57), ẩn chế độ B trên nền tảng đó. Chế độ A vẫn chạy vì không cần micro.

## 2. Luồng một mục tiêu (lượt chơi, không thời gian thực)

Mỗi lần chỉ có **1 mục tiêu** trên màn hình. Mục tiêu trôi nhẹ tại chỗ, **không rơi, không biến mất vì hết giờ**.

```
HIỆN MỤC TIÊU (tranh; 7–8 tuổi có thêm chữ)
→ PHÁT GIỌNG MẪU (micro tắt trong lúc phát + 300 ms)
→ "Đến lượt bé" (LISTENING)
→ Chế độ A: người lớn giữ nút 0,6 s (đã đồng bộ theo [ADR 0015](../adr/0015-speech-games-reward-layer.md) §2.1)
     "Đạt"         → tàu bắn mạnh, +1 sao → mục tiêu kế
     "Gần đạt"     → hiệu ứng khích lệ nhẹ + lời động viên, phát lại giọng mẫu để bé thử thêm (tính 1 lần thử)
     "Nói lại nhé" → mục tiêu nhún nhẹ, phát lại giọng mẫu (tính 1 lần thử)
→ Chế độ B: phát hiện một lượt nói hợp lệ (§3) → tàu bắn, +1 sao → mục tiêu kế
```

| Luật | Nội dung |
|---|---|
| L1 | **1 sao cho mỗi mục tiêu.** Nói thêm không cộng sao. Sau khi bắn, bỏ qua mọi đầu vào tới khi mục tiêu kế sẵn sàng |
| L2 | Tối đa **3 lần thử** cho mỗi mục tiêu. Hết 3 lần thử thì mục tiêu hoàn tất nhẹ nhàng kèm sao khích lệ nỗ lực ("Giỏi lắm, mình qua từ mới nhé!") rồi sang từ tiếp theo, không có trạng thái thua hay âm báo lỗi ([ADR 0015](../adr/0015-speech-games-reward-layer.md) §2.1) |
| L3 | Chế độ B: im 8 s thì phát lại giọng mẫu; im lần nữa thì bỏ qua mục tiêu, trung tính |
| L4 | Chế độ A: 30 s chưa bấm thì nhắc "Bố mẹ ơi, bấm giúp bé nhé" và tạm dừng chờ. Không tự quyết thay người lớn |
| L5 | Phiên: **8 mục tiêu hoặc 6 phút**, cái nào đến trước. Luôn cho xong mục tiêu đang dở |
| L6 | Nút **Tạm dừng** luôn hiện. App chạy nền hoặc tab bị ẩn thì tự tạm dừng và tắt micro |
| L7 | Không có "sai / thua / game over / trượt", không mạng sống, không xếp hạng, không chuỗi ngày, **không % ở bất kỳ màn nào** |
| L8 | "Nói lại nhé" trung tính: không màu đỏ, không dấu X, không âm báo lỗi |
| L9 | Bé **không thấy** chữ "Đạt / Gần đạt". Bé chỉ thấy tàu bắn (mạnh hoặc thường), hoặc mục tiêu nhún và nghe lại giọng mẫu |
| L10 | Lỗi micro, lỗi mạng hay lỗi tải audio **không phải lỗi của bé**: hiện gợi ý thân thiện, tăng `techIssueCount`, không trừ gì |

**G1 Bắn Sao Băng:** mục tiêu là ngôi sao mang tranh. Tàu ở đáy màn hình bắn tia sáng lên khi được bắn.

**G2 Mưa Chữ:** mục tiêu là giọt mưa mang tranh. Khi được bắn, giọt rơi vào chậu và một bông hoa nở. Hết lượt thì thành nụ hoa (không héo).

Hai game **dùng chung** bộ luật L1–L10 và chung một hàm xử lý lượt. Chỉ khác hình ảnh và hiệu ứng.

## 3. Chế độ B: nhận biết "bé có nói" (chỉ dựa vào âm lượng)

1. Trước mục tiêu đầu tiên, đo tiếng nền 1 s. Ngưỡng = max(nền + 12 dB, −45 dBFS).
2. Bắt đầu nói: mức âm thanh vượt ngưỡng liên tục ≥ 120 ms.
3. Kết thúc nói: im ≥ 500 ms (WORD) hoặc ≥ 800 ms (PHRASE).
4. **Lượt hợp lệ** khi thời lượng nói nằm trong khoảng [max(250 ms; 0,3 × giọng mẫu) ; min(4 s; 3 × giọng mẫu)].
   - Ngắn hơn thì hiện "Mình chưa nghe rõ, bé nói lại nhé".
   - Dài hơn (kêu kéo dài, ồn liên tục) thì không tính.
5. Micro luôn tắt khi đang phát giọng mẫu hoặc âm thanh game, cộng thêm 300 ms.

**Giới hạn ghi trung thực** (hiện ở màn chọn chế độ và trong báo cáo bảo vệ):
- Chế độ B chỉ biết bé **có nói**, không biết nói đúng hay sai.
- Một tiếng "a" ngắn, đúng độ dài vẫn được chấp nhận.
- Muốn "đúng/gần đúng mới bắn" thì chọn chế độ A.

## 4. Thanh xác nhận của người lớn (chế độ A)

- Nằm ở mép trên màn hình, tách khỏi vùng chơi của bé. 3 nút lớn cùng một tông màu trung tính.
- **Giữ 0,6 s** mới ghi nhận (có vòng tiến trình), để bé khó bấm nhầm.
- **Hoàn tác trong 3 s.** Hoàn tác thì thu lại sao vừa cộng, không có hiệu ứng tiêu cực.
- Chỉ hiện khi người lớn chọn "Chơi cùng bé" và đã qua parent gate (dùng lại parent gate sẵn có của app).
- Người lớn có thể tắt nút "Gần đạt" trong cài đặt.
- Chế độ A vẫn chơi được khi không có hoặc không bật micro, vì người lớn nghe trực tiếp.

## 5. Chọn bài (server quyết định, 3 nền tảng dùng chung)

`GET /v1/children/:id/game-content?game=G1|G2` trả tối đa 8 bài:
1. **Dùng đúng bộ lọc "bài đã duyệt" mà luồng luyện tập đang dùng.** Không viết bộ lọc thứ hai.
2. Có giọng mẫu (`modelAudio`) tồn tại thật.
3. `contentUnit` là WORD, hoặc PHRASE ≤ 4 âm tiết. G2 chỉ dùng WORD.
4. `ageBands` chứa nhóm tuổi của trẻ.
5. Ưu tiên bài trong kế hoạch `ACTIVE` của trẻ, phần còn lại lấy ngẫu nhiên. Không lặp bài trong một phiên.
6. Ít hơn 5 bài thì game hiện "Chưa đủ bài, nhờ chuyên viên thêm bài nhé", không cho chơi.

> [!IMPORTANT]
> Bước 1 chỉ đáng tin sau khi đã sửa V-01 (trạng thái duyệt gán theo chỉ số mảng) và V-15 (`approvalTier` mặc định `"REVIEWED"`) trong [goal-completion-verification](../reviews/2026-10-23-goal-completion-verification.md). Chưa sửa thì không bắt đầu game.

## 6. Dữ liệu và API (migration chỉ thêm)

Một bảng mới `GameSession`, **chỉ chứa số đếm**:

| Trường | Ghi chú |
|---|---|
| `id`, `childId`, `clientSessionKey` (unique theo `childId`) | Khóa idempotent khi gửi lại (`201` tạo mới, `200` replay) |
| `gameCode` (`G1`/`G2`), `mode` (`ADULT_CONFIRM`/`SOLO_VOICE`) | |
| `startedAt`, `endedAt`, `durationSeconds`, `abortedReason?` | |
| `targetsSeen`, `targetsCompleted`, `starsEarned`, `soloVoiceTriggers`, `adultExactCount`, `adultCloseCount`, `adultRetryCount`, `techIssueCount` | Số đếm tổng hợp ([ADR 0015](../adr/0015-speech-games-reward-layer.md) §2.3), **không %** |
| `dataEpoch`, `createdAt` | Ràng buộc consent epoch hiện hành |

Không lưu audio, transcript, tên trẻ hay danh sách từng bài.

API, chỉ 3 endpoint:
- `GET /v1/children/:id/game-content?game=`: theo §5.
- `POST /v1/children/:id/game-sessions`: gửi **một lần khi kết thúc phiên**, idempotent theo `clientSessionKey`. Mất mạng thì giữ trong máy và gửi lại sau.
- `GET /v1/children/:id/game-summary`: số đếm theo phiên cho guardian/specialist.

Mọi endpoint:
- kiểm guardian ownership hoặc specialist assignment `ACTIVE`; vai trò admin không đọc dữ liệu game của trẻ;
- ghi dưới khóa dòng hồ sơ (`FOR UPDATE`);
- chặn khi sai consent epoch hoặc hồ sơ đã xóa.

Thêm vào OpenAPI và contracts. Cập nhật số operation trong `scripts/validate-docs.ts`.

**Báo cáo cho người lớn:** bảng số đếm theo phiên, ví dụ "8 mục tiêu: Đạt 4, Gần đạt 2, Nói lại hết lượt 1, Bỏ qua 1".
- Ghi rõ nhãn "Do người lớn đánh giá khi chơi cùng" hoặc "Chế độ tự chơi chỉ nhận biết bé có nói".
- Ghi rõ "Không phải đánh giá chuyên môn".
- Không biểu đồ tỷ lệ, không %.

## 7. Rủi ro lỗi và cách phòng

| Mã | Rủi ro | Phòng ngừa | Test |
|---|---|---|---|
| B01 | Micro nghe chính giọng mẫu và tự bắn | Tắt micro khi phát + 300 ms | Chuỗi mức âm giả trong lúc phát → không bắn |
| B02 | Bé nói nhiều lần để cày sao | 1 sao/mục tiêu, bỏ qua đầu vào sau khi bắn | 5 lượt nói liên tiếp → vẫn 1 sao |
| B03 | Bé tự bấm "Đạt" | Thanh ở mép trên, giữ 0,6 s, chỉ hiện sau parent gate | Chạm < 0,6 s → không ghi nhận |
| B04 | Người lớn bấm nhầm | Hoàn tác 3 s | Đạt → hoàn tác → số sao như cũ |
| B05 | Bấm "Nói lại" khi giọng mẫu đang phát | Khóa nút khi đang phát | Không phát chồng audio |
| B06 | Kêu "aaaa" kéo dài hoặc ồn liên tục ở chế độ B | Giới hạn trên của khung thời lượng | Mức âm kéo dài 6 s → không bắn |
| B07 | Tab ẩn hoặc app chạy nền mà micro vẫn mở | Tự tạm dừng, tắt micro | Phát sự kiện ẩn → micro đóng |
| B08 | Trình duyệt chặn tự phát âm thanh | Chỉ khởi tạo âm thanh sau khi chạm "Bắt đầu" | E2E |
| B09 | Micro bị từ chối hoặc không có HTTPS | Gợi ý thân thiện; chế độ A vẫn chơi; chế độ B bị ẩn | E2E từ chối quyền |
| B10 | Mở micro hai lần (React StrictMode) | Khởi tạo/dọn dẹp idempotent | Unit |
| B11 | Gửi kết quả trùng khi mạng chập chờn | `clientSessionKey` unique | Gửi 2 lần → 1 bản ghi |
| B12 | Chữ tiếng Việt có dấu hiện ô vuông | Dùng font sẵn có của app | Ảnh chụp có dấu thanh |
| B13 | Lọt `%` hoặc từ cấm vào màn game/báo cáo | Mở rộng scanner từ cấm sẵn có | Scanner PASS |
| B14 | Hồ sơ bị xóa hoặc thu hồi consent giữa phiên | Server từ chối; client kết thúc nhẹ nhàng, không gửi lại vô hạn | Integration |
| B15 | Bài nháp hoặc vô nghĩa lọt vào game | Dùng bộ lọc duyệt chung + điều kiện của §5 | Integration có ca loại |

## 8. Kiểm thử và bằng chứng

| Loại | Nội dung |
|---|---|
| Unit hàm xử lý lượt (thuần TypeScript) | L1–L10 cho cả chế độ A và B; B02–B05 |
| Unit bộ nhận biết lượt nói | Chuỗi mức dBFS tổng hợp: hợp lệ, quá ngắn, quá dài, có giọng mẫu đang phát, im 8 s; B01, B06, B10 |
| Integration API (PostgreSQL thật) | §5 (mỗi điều kiện có ca đạt và ca loại), idempotent, ma trận vai trò (guardian của trẻ / guardian khác / specialist `ACTIVE` / không `ACTIVE` / admin), consent epoch, hồ sơ đã xóa |
| E2E Playwright (web) | Chế độ A: parent gate → chơi → giữ Đạt → hoàn tác → Nói lại → hết lượt → màn kết thúc → báo cáo. Chế độ B: micro giả → bắn. Tạm dừng; từ chối quyền micro |
| Mobile | Test hàm xử lý lượt và màn hình bằng `test:mobile`; chạy trên emulator Android. iOS chỉ ghi đúng loại bằng chứng có được, không có thì `NOT_VERIFIED` |
| Scanner | Không `%`, không từ cấm trong mọi màn game và báo cáo |

Ghi đúng loại bằng chứng: fake-provider/unit, emulator, thiết bị thật. **Game không dùng ASR**, nên không có real-model smoke hay child-data benchmark cho game.

## 9. Câu hỏi hội đồng hay hỏi và cách trả lời

| Câu hỏi | Trả lời ngắn |
|---|---|
| Máy có biết bé nói đúng không? | Không. Ở chế độ "Chơi cùng bé", người lớn nghe và bấm. Đây cũng là cách các app luyện phát âm như Articulation Station làm |
| Bé kêu "aaa" có được sao không? | Chế độ A: không, vì người lớn bấm "Nói lại nhé". Chế độ B: tiếng kêu kéo dài bị loại, nhưng một tiếng ngắn vẫn qua. Đây là giới hạn đã ghi rõ, và chế độ B chỉ để khuyến khích bé mở miệng nói |
| Sao không dùng AI chấm? | ASR mới thử trên 6 mẫu người lớn, chưa có dữ liệu giọng trẻ. Chấm sai sẽ phạt bé vì lỗi của máy |
| Có ghi âm trẻ không? | Không. Game chỉ đọc mức âm lượng ngay trên máy, không lưu, không gửi đi |
| Lưu dữ liệu gì? | Chỉ số đếm mỗi phiên. Chỉ guardian và chuyên viên được phân công đọc được |
| Có gây nghiện hay áp lực không? | Phiên 6 phút, không thua, không xếp hạng, không chuỗi ngày, không % |
| Chạy trên 3 nền tảng thế nào? | Web dùng Next.js; Android và iOS dùng chung code Expo. Luật chơi nằm trong một hàm TypeScript dùng chung, có unit test |
| Có thư viện game nào không? | Không. Dùng animation sẵn có (CSS trên web, Reanimated trên mobile), vì mỗi lần chỉ có 1 mục tiêu |

## 10. Lịch (hạn 23/12/2026, đóng băng tính năng 16/12)

- Bắt đầu khi đã xong VIỆC 1–4 của [prompt-auth-email-vps.md](../agents/prompt-auth-email-vps.md), đã sửa V-01 và V-15, và reviewer không còn P0/P1.
- Khoảng 2 tuần:
  - **Tuần 1:** G9-01 → G9-05 (ADR, hàm xử lý lượt, nhận biết lượt nói, API, G1 web).
  - **Tuần 2:** G9-06 → G9-08 (G1 mobile, G2, báo cáo, E2E).
- **Thứ tự cắt khi trễ:** G2 → chế độ B trên mobile → chế độ B trên web. **Tối thiểu:** G1 chế độ A trên web và Android.

## 11. Prompt cho agent thực thi

Dán sau khi điều kiện ở §10 đã thỏa:

````text
# GOAL – GÓC TRÒ CHƠI LUYỆN NÓI (G9, bản 4 rút gọn) – web + Android + iOS
Luật nền: AGENTS.md, docs/agents/goal-prompt-final.md, docs/agents/prompt-auth-email-vps.md.
Đặc tả DUY NHẤT: docs/plan/speech-games.md bản 4 (đọc hết §0–§10). Mockup docs/design/mockups/game-hub.jpg và
game-voice-blaster.jpg chỉ lấy bố cục và màu sắc. Mỗi lượt một task, TDD (RED trước), chưa chạy thì chưa PASS,
không bịa evidence. Ngay trước khi sửa file phải đọc lại; file đã đổi thì không ghi đè.

# NGUYÊN TẮC: ĐƠN GIẢN, GIẢI THÍCH ĐƯỢC KHI BẢO VỆ
- KHÔNG thêm dependency. Web: Web Audio API + CSS/React. Mobile: expo-audio (metering) + reanimated đã có.
- KHÔNG làm gì ngoài §1 cột "Có làm". Muốn thêm gì thì DỪNG và hỏi.
- "Đúng/gần đúng mới bắn" = CHẾ ĐỘ A: người lớn giữ nút Đạt/Gần đạt/Nói lại nhé. Máy KHÔNG chấm.
- Game KHÔNG ghi âm, KHÔNG upload, KHÔNG gọi dịch vụ speech/ASR. Chỉ đọc mức âm lượng trên máy.
- KHÔNG %, KHÔNG thua/sai/game over, KHÔNG mạng sống/xếp hạng/chuỗi ngày. 1 sao/mục tiêu.
- Lỗi kỹ thuật không phải lỗi của bé. Mọi endpoint: ownership/assignment ACTIVE, FOR UPDATE, consent epoch,
  hồ sơ đã xóa. Migration chỉ thêm.

# TASK (mỗi task: RED → GREEN → refactor → evidence → báo cáo)
G9-01 ADR 0015 "Game: người lớn xác nhận (A) / máy chỉ nhận biết có nói (B); không chấm, không ghi âm"
      + ghi chú ui-spec + glossary + traceability + backlog G9.
G9-02 Hàm xử lý lượt thuần TypeScript dùng chung cho web và mobile (L1–L10, chế độ A và B, hoàn tác 3 s,
      giữ 0,6 s, 8 mục tiêu/6 phút, tạm dừng). Unit test L1–L10 + B02–B05. Không dependency ngoài.
G9-03 Bộ nhận biết lượt nói §3: web (getUserMedia + AnalyserNode), mobile (expo-audio metering; không chạy được
      thì ẩn chế độ B và ghi lại). Unit test bằng chuỗi dBFS giả + B01, B06, B07, B10.
G9-04 Migration GameSession + 3 endpoint §6 + chọn bài §5 (dùng lại bộ lọc duyệt của luồng luyện tập)
      + OpenAPI/contracts + validate-docs. Integration PostgreSQL thật: ma trận vai trò, consent, hồ sơ đã xóa,
      idempotent, B11, B14, B15.
G9-05 Web: hub (2 thẻ game) → chọn "Chơi cùng bé" (parent gate) / "Bé tự chơi" → G1 → màn kết thúc
      ("Bé giỏi quá", số sao, không %). Thanh xác nhận §4. B08, B09, B12.
G9-06 Mobile (Android + iOS cùng code Expo): hub + G1 như web, dùng chung hàm G9-02. Chạy emulator Android;
      iOS ghi đúng loại bằng chứng hoặc NOT_VERIFIED.
G9-07 G2 Mưa Chữ trên web và mobile: dùng chung hàm xử lý lượt, chỉ khác hình ảnh và hiệu ứng.
G9-08 Báo cáo cho người lớn (§6, số đếm, có nhãn nguồn đánh giá, không %) + cài đặt bật/tắt "Gần đạt"
      + E2E §8 + scanner B13 + evidence (docs/evidence/game-*.json, ghi đúng loại).
Cắt khi trễ: G2 → chế độ B mobile → chế độ B web. Tối thiểu: G1 chế độ A trên web + Android.

# DEFINITION OF DONE
- L1–L10 có test cho cả A và B; mọi B01–B15 liên quan có test; scanner % và từ cấm PASS.
- Ảnh chụp màn hình web 390/1320 px và Android; chữ có dấu hiện đúng; chơi được khi không có micro (chế độ A).
- Video demo ngắn (giọng người lớn) cho cả chế độ A và B để đưa vào gói bảo vệ.

# DỪNG VÀ HỎI KHI
Cần thêm dependency; có bất kỳ yêu cầu để MÁY chấm đúng/sai hoặc hiện %; cần audio trẻ thật; cần máy thật;
expo-audio metering không chạy; ít hơn 5 bài đủ điều kiện ở §5.

# BÁO CÁO MỖI TASK
Status trước → sau; file chính (link); evidence (file, exitCode, loại); luật và mã B đã có test; việc người
dùng cần làm; task tiếp theo. Xong G9-08: chạy đủ gate, commit + push sau check:prepush, DỪNG chờ reviewer.
````

## 12. Mockup

````carousel
![Hub trò chơi](../design/mockups/game-hub.jpg)
<!-- slide -->
![Bắn Sao Băng](../design/mockups/game-voice-blaster.jpg)
````

Chỉ lấy bố cục và màu sắc. Khi làm phải:
- giữ 1 mục tiêu mỗi lần (mockup vẽ nhiều mục tiêu);
- thêm thanh xác nhận của người lớn ở mép trên;
- bỏ mọi con số dạng %.

## 13. Thay đổi so với bản 3

| Bản 3 | Bản 4 |
|---|---|
| 6 game (G1–G6), 4 skin, mở khóa, album | 2 game (G1, G2), dùng chung luật |
| Game thời gian thực 60 fps, Skia/PixiJS/Rive, ECS, PRNG seed, property test | Lượt chơi, mỗi lần 1 mục tiêu, animation sẵn có, unit test thường |
| VAD bằng mô hình (vad-web + ONNX) | Ngưỡng âm lượng đơn giản |
| Ghi âm `PRACTICE_SESSION` gửi chuyên viên | Game không ghi âm |
| 5 bảng mới, 6 endpoint, 18 BR, 37 BUG | 1 bảng, 3 endpoint, 10 luật, 15 rủi ro |
| Độ khó thích ứng, giới hạn ngày, kill switch, khóa nhiều tab | Bỏ |
| Người lớn vắng 40 s thì tự tính như chế độ B | Nhắc và tạm dừng chờ, không tự quyết thay người lớn |
| 15 task, khoảng 3 tuần | 8 task, khoảng 2 tuần |
