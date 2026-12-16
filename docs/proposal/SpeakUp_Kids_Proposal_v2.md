# Đề cương triển khai SpeakUp Kids phiên bản 2

Ngày 11 tháng 10 năm 2026. Chủ thể triển khai là người thực hiện đồ án, với công cụ phần mềm hỗ trợ tổ chức và kỹ thuật; người đọc là người thực hiện, giảng viên và reviewer. Bản này chuyển đề cương SEP490 gốc thành phạm vi có thể triển khai và kiểm chứng. Kết luận: giữ ba lõi luyện tập, nhận dạng và theo dõi; tích hợp một app mobile giới hạn, ưu tiên lát cắt audio thật trước nhiều màn hình. Đây là công cụ giáo dục và hỗ trợ luyện tập, không chẩn đoán, không thay chuyên viên và không tuyên bố hiệu quả điều trị.

## 1 Bài toán và giả thuyết sản phẩm

Luyện tại nhà dễ thiếu tính đều đặn và thông tin chia sẻ giữa trẻ, người giám hộ, giáo viên/chuyên viên. SpeakUp Kids tạo vòng nghe mẫu hoặc xem hình, ghi âm, kiểm tra bản ghi, nhận dạng, so khớp mục tiêu, phản hồi, lưu attempt, cập nhật tiến bộ, đề xuất và người lớn điều chỉnh. Giả thuyết cần kiểm chứng là log có cấu trúc giúp người lớn hiểu và tổ chức việc luyện tốt hơn. Không suy từ số lần luyện hoặc độ khớp transcript ra mức phát triển ngôn ngữ.

Đối tượng dự kiến là trẻ có nhu cầu luyện nói tiếng Việt với người giám hộ hỗ trợ; nhóm tuổi 4–8 là giả định ban đầu, không tiêu chuẩn lâm sàng hoặc kết luận từ tài liệu. Trẻ không tự tạo account hay consent. Bối cảnh MVP là gia đình/giáo dục, một người lớn mở phiên luyện, có microphone và mạng. Chuyên viên/giáo viên xem hồ sơ được cấp quyền. Pilot với trẻ thật chỉ sau quy trình consent và xác minh quyền sử dụng dữ liệu.

## 2 Mục tiêu và phạm vi

Ba lõi không thay đổi: Practice Engine điều phối bài và lượt luyện; Speech Recognition and Evaluation tạo transcript có provenance và phản hồi thận trọng; Progress and Personalized Practice tổng hợp kết quả hợp lệ và đề xuất có lý do.

| Mức | Phạm vi |
|---|---|
| MUST | Auth người lớn; hồ sơ trẻ tối thiểu; consent; assignment; bài đã duyệt; hai interaction mode; luyện web; lưu audio riêng tư; async ASR; history; progress định nghĩa rõ; recommendation rule; review có audit; xóa và retention; app Android MVP dùng cùng API |
| SHOULD | iOS build khi có môi trường; summary tuần tất định không sinh tự do; nội dung quản trị bằng form nhỏ; thêm CHOICE_SPEAK; trợ năng nâng cao sau test |
| FUTURE | Offline ASR/queue lâu dài; app store publication; trò chuyện tự do; RAG; fine-tuning; phoneme/acoustic clinical scoring; video; marketplace; nhiều ngôn ngữ; badges/import bulk |

Mobile được kéo từ FUTURE của bản gốc vào MUST vì yêu cầu mới. Đổi lại không làm badges/streak, content import, nhiều interaction mode, tóm tắt sinh tự do hoặc chat. Admin tối thiểu duyệt nội dung qua API/form đơn giản, không CMS lớn. Không mở nhiều microservice ngoài speech; không Kubernetes/Kafka/vector DB. Một người thực hiện trong 16 tuần là giả định lập kế hoạch, không bằng năng lực nhóm 5 người gốc. Năng lực thật cần cập nhật sau hai tuần; thiếu giờ làm thì cắt SHOULD và thu hẹp library, không cắt consent, integrity hoặc evidence.

## 3 Vai trò và quyền dữ liệu

| Actor | Quyền | Không được phép |
|---|---|---|
| Child | Luyện trong context hồ sơ do guardian mở; nghe mẫu; ghi âm; dừng | Tự consent, xem mọi hồ sơ, xem điểm lâm sàng |
| Parent or Guardian | Quản lý hồ sơ của mình; cấp/thu hồi consent; lịch sử; assignment; xóa | Xem trẻ của guardian khác |
| Specialist or Teacher | Hồ sơ có assignment ACTIVE; plan; review; override có lý do | Tự thêm assignment, consent thay guardian, tiếp tục truy cập sau bị gỡ |
| Admin | Nội dung, vận hành, account admin | Mặc nhiên đọc audio hoặc transcript trẻ |
| System worker | Dữ liệu một attempt hợp lệ tại thời điểm xử lý | Tự cấp quyền, chấm độc lập Python/Node, tái tạo hồ sơ đã xóa |

MVP giữ một guardian owner mỗi hồ sơ. Thêm đồng giám hộ là thay đổi mô hình quyền, không tự suy diễn. Consent sản phẩm có version, loại AUDIO_PRACTICE và epoch; không tuyên bố tự động đáp ứng mọi luật về trẻ em.

## 4 Requirements và acceptance criteria

| ID và UC | Kết quả kiểm thử được |
|---|---|
| R-01 UC01 tài khoản/hồ sơ | Login có auth; parent A không GET/PUT child B; specialist mất quyền ngay sau assignment revoke; admin không đọc child data theo role đơn thuần |
| R-02 UC10 consent/xóa | Thiếu consent không tạo upload; revoke khi job chạy làm kết quả muộn bị discard; không có transcript/progress mới; xóa có cleanup tracking và kiểm tra lại object |
| R-03 UC02 nội dung/plan | contentUnit và interactionMode độc lập; đáp án giữ dấu; chỉ bài APPROVED/enabled mới tạo session; session snapshot version không đổi khi chỉnh library |
| R-04 UC03/UC06 session/retry | Một attempt ID cho một upload logic; job retry không tăng số attempt; maxAttempts đếm kết quả đủ điều kiện, lỗi kỹ thuật không bị tính sai cho trẻ; có cancel/expiry/exhaustion |
| R-05 UC04 audio | Nhận browser WebM/Opus hoặc native M4A/AAC/WAV; sniff/decode thật; giới hạn 4 MiB/0.4–15s/mono16k sau resample; malformed, silence, clipping tách khỏi mismatch |
| R-06 UC05 ASR | Worker gọi model local thật; giữ model revision, engine, preprocessing, raw signals, latency; Python không nhận target prompt và không ghi DB |
| R-07 UC05 evaluation | Confidence thiếu giữ null; exact đáp án đã duyệt tạo TARGET_MATCHED theo rule tạm; không exact cần review đến khi calibration; lỗi ASR/audio không thành trẻ nói sai; không số phần trăm phát âm |
| R-08 UC07 progress | KPI có mẫu số/window/timezone; replay không cộng hai lần; null nếu không đủ dữ liệu; review mới cập nhật effective evaluation có audit |
| R-09 UC08 recommendation | Rank có rule version, reason chứa quan sát thực; cold start theo plan; đủ điều kiện tuổi/mode; override lưu actor/reason |
| R-10 UC09 review | Specialist có assignment ACTIVE mới review; revision mới giữ automatic result cũ; race review chống mất update; không review hồ sơ revoked/deleted |
| R-11 mobile | Mic deny, background/call, route change, network loss và restart không gửi trùng; playback không chồng recording; local file được dọn khi logout/revoke; Android device evidence tách iOS NOT_VERIFIED |
| R-12 quản trị | Approved answers/media được kiểm tra nội dung và quyền sử dụng; seed không giả là pilot; admin không truy cập audio riêng qua public URL |
| R-13 vận hành | Compose health/readiness; timeout/retry có giới hạn; queue backpressure; xác minh restore; log chỉ IDs kỹ thuật không transcript/audio/token |
| R-14 thực nghiệm | Ít nhất hai cấu hình khả thi cùng manifest; WER/CER/false accept/reject/abstain và latency có protocol; adult/TTS smoke không được chứng minh accuracy trẻ |
| R-15 điều phối | Task có ownership/dependencies/reviewer/evidence; contract/lockfile một owner; còn P0/P1 thì gate fail; không giả lập nhóm đánh giá độc lập |

UC04, UC05, UC07 là tracer bullet G1 trước khi mở rộng. Các AC mô tả đích của MVP; trạng thái từng AC và bằng chứng nằm ở ../quality/traceability.md, không mặc nhiên là đã đạt.

## 5 Kiến trúc và ownership

Chọn modular monolith NestJS + Prisma/PostgreSQL cho dữ liệu nghiệp vụ; Next.js/React TypeScript cho web; Expo React Native TypeScript cho mobile; Redis/BullMQ cho queue; Node worker gọi FastAPI local. Audio qua adapter S3 riêng tư. Polling có backoff dùng ở MVP vì ít phức tạp hơn realtime, vẫn phải hỗ trợ reconnect. Schema/API types chia sẻ; UI DOM/native không bị ép chung.

Backend sở hữu authorization, session snapshot, matching, effective evaluation và metrics. Python chỉ decode/quality/ASR, không tính practiceScore và không biết target. Queue payload không chứa lời trẻ, target hoặc signed URL. Chi tiết ERD, state machine, năm sequence và threat model nằm ở ../architecture/system-design.md; hợp đồng nằm ở ../contracts/integration.md. ADR ghi các trade-off quan trọng, không ghi mọi library thành một ADR.

## 6 Practice Engine

MVP dùng LISTEN_REPEAT và PICTURE_NAMING với contentUnit độc lập. Exercise có targetText, acceptedAnswers được duyệt, media có license, maxAttempts và version. Session chụp nội dung đã chọn, có tối đa ba lần đánh giá đủ điều kiện mỗi target theo giả định initial rule. Technical failure không giảm cơ hội luyện; quota request riêng tránh vô hạn. Có FINISH, CANCEL, EXPIRE, retry và hết lượt; lifecycle recording thuộc client, không dùng trạng thái mic làm nguồn dữ liệu session.

Phản hồi trẻ ngắn và trung tính tích cực: “Mình đã nghe được”, “Mình ghi âm lại nhé”, “Người lớn có thể xem giúp”. Không đưa score/confidence phức tạp lên màn hình trẻ. Người lớn thấy transcript gốc, mức bất định và nguồn rule để biết hệ thống đang quan sát gì. Model audio cần phiên bản/phê duyệt; TTS chỉ tùy chọn sau xác minh license weights.

## 7 Speech Recognition and Evaluation

Pipeline lưu bản gốc riêng tư, kiểm MIME/codec từ nội dung, decode/resample thật, kiểm duration/RMS/clipping và tiếng nói, chạy ASR vi không có đáp án prompt, giữ transcript gốc và normalise Unicode NFC, case, whitespace, punctuation. Không bỏ dấu để auto-pass “meo” thành “mèo”. VAD chỉ là tín hiệu speech; phải kiểm riêng âm lượng và clipping, giữ padding khi dùng segmentation.

Rule transcript-exact-v1 tạm thời không dùng confidence hoặc AudioQuality như điểm phát âm. Confidence=null khi provider không định nghĩa đại lượng đã calibration. Exact accepted answer + quality đủ điều kiện cho TARGET_MATCHED là quan sát nội dung, không clinical pass. Nonexact/empty/khả nghi cần review hoặc retry audio theo lý do. Sau benchmark có thể đổi rule, nhưng giữ version và kết quả cũ. Công thức 0.50/0.25/0.15/0.10 của bản gốc là hypothesis, không số thực nghiệm.

Benchmark và ứng viên ở ../ai/benchmark-plan.md: PhoWhisper là model, faster-whisper là engine; muốn dùng cùng nhau phải chuyển weights và kiểm tra sau quantization. Không cài tất cả. CPU int8 là baseline, GPU là nhánh chỉ khi runtime thực đo tương thích; không suy có GPU là model chắc chạy được. WhisperX/forced alignment chỉ timestamp, không tự trở thành chấm âm vị.

## 8 Progress and Personalized Practice

Chuẩn KPI ở ../architecture/metrics.md. Không đưa unresolved review hoặc lỗi kỹ thuật vào mẫu số kết quả trẻ. Biểu đồ ghi số quan sát, rule version, timezone và thiếu dữ liệu. Không gọi trend nội bộ là cải thiện ngôn ngữ. Sau review, effective result thay đổi nhưng automatic result và audit vẫn giữ; query từ kết quả có hiệu lực tránh double aggregate.

Recommendation MVP dùng lịch sử hợp lệ: target ít được luyện, target có nhiều kết quả chưa khớp được người lớn xác nhận, plan priority và lần luyện gần nhất. Cold start theo plan đã chọn, không phán trẻ yếu khi chưa có dữ liệu. Reason có mẫu số thật. Specialist có thể khóa hoặc thay nội dung, phải ghi lý do; không tự tạo KPI bằng văn bản sinh tự do. Rule priority gốc chưa calibration, không mặc định giữ trọng số.

## 9 Privacy và độ tin cậy

Mỗi thao tác phải kiểm child scope và consent tại execution, không chỉ lúc enqueue. Revoke tăng epoch; job cũ bị fence, cancel hợp tác và discard result ở transaction cuối. Xóa tombstone trước rồi dọn object/audio/transcript/evaluation/aggregate, có retry và xác minh; job muộn không insert hồ sơ. Signed read nếu có thời hạn ngắn không thay thế authorization; G1 ưu tiên authenticated proxy để giảm race upload URL cũ. Hành vi retention và upload orphan cụ thể trong contract.

TLS, secrets, encryption-at-rest, backup và retention production cần cấu hình thực; local demo chỉ chứng minh những phần đã test. Không ghi thông tin nhạy cảm vào log. Không scrape audio trẻ, không gửi ra provider ngoài vì skill gợi ý, không mua dịch vụ hoặc publish app trong đợt này. Khi chưa có quyền dataset, tiếp tục code và adult smoke, đánh dấu experimental gate chưa đạt.

## 10 KPI kỹ thuật và thực nghiệm

Đích kiểm thử là CRUD/read P95 dưới 500ms và preliminary speech end-to-end P95 dưới 8s ở tải/phần cứng/model được ghi; 50 active sessions không là 50 simultaneous inference. Ban đầu worker và speech concurrency=1, đo enqueue/queue wait/inference/persist riêng. Availability 99% trong pilot window là mục tiêu với uptime window, không SLO đã đạt. Nếu CPU/model không đạt thì báo số thực, giới hạn tải/giảm model hoặc sửa mục tiêu có lý do, không thay mock để đạt KPI.

Phân loại kết quả: đã đo và đạt; chưa đo; bị chặn môi trường; lỗi đã biết. Unit/contract/failure fake tests không chứng minh throughput ASR. Thực nghiệm với trẻ phải có nhãn người nghe, speaker split và quyền dùng; báo WER/CER theo protocol tiếng Việt, agreement, false accept/reject, abstain/review và P50/P95. Pilot usability không được biến thành nghiên cứu điều trị.

## 11 Nguồn lực kinh phí và rủi ro

Máy quan sát i7-12700H 14 cores/20 threads, RAM 34142150656 bytes, RTX 3060 Laptop 6144MiB VRAM driver 546.30. AdapterRAM WMI có giới hạn nên VRAM lấy nvidia-smi. Docker CLI có, engine ban đầu chưa chạy. Không biết giờ làm/tuần, ngân sách và hạn nộp thật. Đơn vị effort là ngày công kỹ thuật có khoảng, không quy đổi thành cam kết lịch khi chưa có capacity.

Chi phí local gồm điện, dung lượng model/object, thời gian gán nhãn và thiết bị thật; chưa có hóa đơn hoặc giá nên không điền số tiền giả. Không cần dịch vụ cloud trả phí cho checkpoint local. Nếu triển khai ngoài máy, lập dự toán riêng theo region/vendor/storage/egress/backup/HTTPS và xin duyệt trước. License engine, model weights và dataset phải kiểm riêng; Apache/MIT của code không tự cấp quyền dataset.

Rủi ro cao nhất: ASR giọng trẻ, thiếu consent dataset, mic/native lifecycle, privacy race, scope và CPU latency. Đưa ASR/mic spike lên tuần đầu, audit integrity từ G1, cắt SHOULD trước MUST an toàn. Timeline 16 tuần và critical path ở ../plan/master-plan.md, từng phase ở ../plan/phases; có buffer và scope cut checkpoints. Công cụ hỗ trợ không thay thế năm nhân sự full-time.

## 12 Kiểm thử và bảo vệ

Test strategy và traceability ở ../quality. Đích G1 là login/consent -> exercise -> actual audio -> real Redis job -> real model -> PostgreSQL persisted evaluation -> web nhìn kết quả. Fake provider dành failure injection được bật chỉ trong test và ghi rõ. Mobile phải có test/manual evidence trên thiết bị, không dùng Playwright gọi là test native. Deletion, stale job, duplicate delivery và assignment revoke là gate bắt buộc trước pilot.

Kịch bản bảo vệ 5–7 phút: guardian cấp consent cho hồ sơ test; specialist assign mục tiêu; trẻ/người lớn test ghi âm; show queue/model provenance/result; history và progress cập nhật không double count; recommendation có lý do; specialist review giữ lịch sử; cuối cùng revoke khi job đang chạy để chứng minh privacy fence. Nếu dùng audio người lớn hoặc public-domain fixture thì nói đúng nguồn ngay trong demo. Có phương án dự phòng file đã có quyền, không làm giả transcript để mô phỏng nhận dạng thật. Release candidate cần hướng dẫn chạy, benchmark report, bằng chứng và danh sách giới hạn, không chỉ build xanh.

## 13 Nghiệm thu và thay đổi

Gate kế hoạch chỉ qua khi scope/contract/backlog nhất quán và không còn P0/P1 kế hoạch chưa xử lý; spike chưa đo phải có owner và tiêu chí. Gate G1 chỉ qua với luồng live và evidence. MVP chỉ hoàn thành khi các R MUST có evidence tương ứng, native và privacy kiểm đủ, không suy từ hoàn thành tài liệu. Change log ở gap-analysis.md; decision/status ở ../adr và ../project-status.md là nguồn tiếp tục phiên sau.
