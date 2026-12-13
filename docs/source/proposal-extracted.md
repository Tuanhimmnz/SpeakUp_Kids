# Source extraction

[B0001] SEP490 / SWP490 PROJECT PROPOSAL

[B0002] SPEAKUP KIDS

[B0003] Nền tảng Luyện nói Tương tác & Theo dõi Tiến bộcho Trẻ có Khó khăn về Phát triển Ngôn ngữ

[B0004] Interactive Speech Practice & Progress Tracking Platform

[B0006] Core learning loop

[B0007] Project positioning: educational/supportive practice platform — not a diagnostic or clinical treatment system.

[B0009] 1. Executive Summary

[B0010] SpeakUp Kids là một nền tảng web hỗ trợ trẻ luyện nói thông qua các bài tập tương tác sử dụng hình ảnh, âm thanh, microphone và công nghệ nhận dạng giọng nói. Thay vì chỉ cung cấp nội dung học tĩnh, hệ thống tổ chức mỗi hoạt động thành một vòng lặp luyện tập có thể đo lường và lưu lại theo thời gian.

[B0012] Figure 1. Listen → Speak → Recognize → Evaluate → Feedback → Track

[B0013] Trẻ nghe mẫu, quan sát hình ảnh/ngữ cảnh, phát âm bằng microphone và nhận phản hồi ngay. Mỗi attempt được ghi nhận để phụ huynh và giáo viên/chuyên viên theo dõi tần suất luyện tập, những từ/cụm từ trẻ thường gặp khó khăn, mức độ cải thiện và nội dung nên luyện tiếp.

[B0014] Giá trị kỹ thuật của đồ án tập trung vào ba lõi:

[B0015] 1.  Speech Practice Engine – quản lý và thực thi các bài luyện nói có cấu trúc, level, mục tiêu, retry rule và media.

[B0016] 2.  Speech Recognition & Evaluation – tiếp nhận audio, nhận dạng lời nói, chuẩn hóa kết quả và đánh giá mức độ phù hợp với nội dung mục tiêu.

[B0017] 3.  Progress & Personalized Practice – phân tích lịch sử attempt để phát hiện nội dung yếu, theo dõi xu hướng và đề xuất bài luyện tiếp theo.

[B0018] SpeakUp Kids không đưa ra chẩn đoán y khoa, không tự xác định trẻ mắc rối loạn nào và không thay thế chuyên viên. Hệ thống được định vị là công cụ hỗ trợ luyện tập và theo dõi dữ liệu tiến bộ trong môi trường gia đình – giáo dục – hỗ trợ chuyên môn.

[B0019] 2. Problem Definition

[B0020] 2.1 Bài toán thực tế

[B0021] Trẻ có khó khăn về phát triển ngôn ngữ thường cần luyện tập lặp lại và đều đặn. Tuy nhiên, giữa các buổi hướng dẫn, việc luyện tại nhà dễ trở nên rời rạc: phụ huynh khó biết trẻ đã luyện bao nhiêu, nội dung nào thường sai, phản hồi có nhất quán hay không, và trẻ có thực sự tiến bộ theo thời gian hay chỉ hoàn thành bài tập.

[B0022 TABLE 1]
Pain point | Biểu hiện thực tế | Hệ quả
Luyện tập rời rạc | Bài tập giấy, video hoặc nhắc miệng; không có log từng lần luyện | Khó theo dõi adherence và tiến bộ
Phản hồi không nhất quán | Phụ huynh không chắc phát âm của trẻ có phù hợp mục tiêu hay không | Dễ bỏ sót nội dung trẻ gặp khó
Thiếu dữ liệu dài hạn | Kết quả thường chỉ được quan sát tại từng buổi | Khó nhìn xu hướng nhiều tuần
Nội dung chưa cá nhân hóa | Trẻ thường luyện cùng một bộ bài dù mức độ khác nhau | Dễ quá khó, quá dễ hoặc gây chán
Khó phối hợp nhiều người | Child – Parent – Teacher/Specialist không có cùng một nguồn dữ liệu | Thông tin bị phân mảnh

[B0024] 2.2 Problem Statement

[B0025] How might we provide children with a safe and engaging way to practice speaking at home while continuously turning practice attempts into understandable progress data for parents and specialists, without positioning the software as a diagnostic system?

[B0026] 2.3 Product hypothesis

[B0027] Nếu mỗi bài luyện có mục tiêu rõ, phản hồi tức thời và attempt được lưu lại thành dữ liệu có cấu trúc, SpeakUp Kids có thể tăng tính đều đặn của việc luyện tập, giúp phụ huynh hiểu quá trình của trẻ tốt hơn và giúp chuyên viên/giáo viên có thêm bằng chứng để điều chỉnh nội dung luyện tập.

[B0028] 3. Objectives, Scope & Non-Goals

[B0029] 3.1 Objectives

[B0030] Tạo trải nghiệm luyện nói ngắn, trực quan, phù hợp với trẻ trên web/PWA.

[B0031] Tự động ghi nhận audio và kết quả nhận dạng cho từng attempt.

[B0032] Tạo cơ chế evaluation minh bạch dựa trên target matching và rule của exercise.

[B0033] Theo dõi tiến bộ theo thời gian ở mức từ/cụm từ/chủ đề/level.

[B0034] Đề xuất nội dung luyện tiếp dựa trên lịch sử thay vì hiển thị bài ngẫu nhiên.

[B0035] Cung cấp dashboard riêng cho phụ huynh và giáo viên/chuyên viên.

[B0036] Bảo vệ dữ liệu trẻ em, audio và quyền truy cập bằng consent, RBAC và retention policy.

[B0037] 3.2 MVP Scope – 16 tuần

[B0038 TABLE 2]
MUST | SHOULD | FUTURE
Child/Parent/Specialist accounts | Weekly summary | Phoneme-level acoustic scoring
Exercise library + practice session | Specialist comments | Native mobile app
Browser microphone recording | Recommendation explanation | Video articulation analysis
Speech-to-text integration | Streak / badges | Full conversational AI tutor
Target matching + feedback | Content import tool | Clinical assessment integration
Attempt history + progress dashboard | Background audio quality metrics | Multi-language support

[B0040] 3.3 Non-Goals

[B0041] Không chẩn đoán chậm nói, rối loạn phát âm, tự kỷ hoặc bất kỳ tình trạng y khoa nào.

[B0042] Không đưa ra phác đồ trị liệu tự động.

[B0043] Không coi speech-to-text accuracy là chẩn đoán khả năng ngôn ngữ của trẻ.

[B0044] Không thay thế đánh giá của giáo viên/chuyên viên.

[B0045] Không sử dụng điểm số để gắn nhãn “tốt/xấu” cho trẻ.

[B0046] 4. Stakeholders & User Roles

[B0048] Figure 2. SpeakUp Kids stakeholder ecosystem

[B0049 TABLE 3]
Role | Mục tiêu chính | Quyền chính
Child | Luyện tập vui, ngắn, dễ hiểu | Thực hiện session, nghe mẫu, ghi âm, nhận feedback
Parent / Guardian | Hỗ trợ con tại nhà và xem tiến bộ | Quản lý child profile, xem lịch sử, nhận summary, quản lý consent
Specialist / Teacher | Xây plan và xem dữ liệu tiến bộ | Assign bài, đặt target, review attempt, ghi chú, chỉnh plan
Admin / Content Manager | Đảm bảo hệ thống và nội dung hoạt động | Quản lý media/exercise, moderation, cấu hình hệ thống
System Worker | Xử lý background jobs | Speech recognition, scoring, summary, recommendation

[B0051] 5. Core Use Cases

[B0052 TABLE 4]
UC | Use case | Actor | Outcome
UC-01 | Create child profile | Parent | Profile có độ tuổi, mục tiêu luyện, consent
UC-02 | Create/assign practice plan | Specialist | Danh sách exercises theo tuần
UC-03 | Start practice session | Child | Session với mục tiêu và exercise queue
UC-04 | Record speech attempt | Child | Audio + metadata được lưu
UC-05 | Recognize & evaluate | System | Transcript, score, feedback, confidence
UC-06 | Retry exercise | Child | Attempt mới liên kết cùng target
UC-07 | View progress | Parent/Specialist | Trend theo thời gian và nội dung
UC-08 | Recommend next practice | System | Danh sách bài ưu tiên + lý do
UC-09 | Review/override note | Specialist | Ý kiến chuyên môn được lưu
UC-10 | Manage consent/audio | Parent | Download/delete/retention controls

[B0054] 6. Technical Core #1 – Speech Practice Engine

[B0055] Speech Practice Engine là lớp điều phối toàn bộ trải nghiệm luyện nói. Nó không chỉ trả một danh sách câu hỏi, mà quản lý state của session và rule của từng exercise.

[B0056] 6.1 Exercise Model

[B0057] Exercise

[B0058]   id

[B0059]   title

[B0060]   type: WORD | PHRASE | SENTENCE | PICTURE_PROMPT

[B0061]   targetText

[B0062]   promptImage

[B0063]   modelAudio

[B0064]   difficultyLevel

[B0065]   maxAttempts

[B0066]   passThreshold

[B0067]   tags[]

[B0068]   ageBand

[B0069]   enabled

[B0070] 6.2 Practice Session State Machine

[B0071] CREATED → IN_PROGRESS → RECORDING → PROCESSING → FEEDBACK

[B0072]                      ↑                         │

[B0073]                      └────── RETRY ───────────┘

[B0075] END_SESSION → SUMMARY → PROGRESS_UPDATED

[B0076] 6.3 Exercise types trong MVP

[B0077 TABLE 5]
Type | Ví dụ | Evaluation
Listen & Repeat | Nghe “con mèo” → nói lại | Target text matching
Picture Naming | Hiện hình quả táo → trẻ nói tên | Accepted answer set
Short Phrase | “Con muốn uống nước” | Word coverage + order
Sentence Imitation | Nghe câu ngắn rồi lặp lại | Normalized sequence similarity
Choice & Speak | Chọn hình rồi nói câu tương ứng | Intent/keyword rule

[B0079] 6.4 Feedback design cho trẻ

[B0080] Feedback phải ngắn, tích cực và tránh nhấn mạnh điểm số. Child UI có thể dùng các trạng thái như “Tốt lắm!”, “Mình thử lại chậm hơn nhé”, “Micro hơi nhỏ, nói gần hơn một chút”, trong khi numeric score và confidence chỉ dành cho parent/specialist dashboard.

[B0081] 7. Technical Core #2 – Speech Recognition & Evaluation

[B0083] Figure 3. MVP speech recognition and evaluation pipeline

[B0084] 7.1 Bản chất evaluation trong MVP

[B0085] MVP không tuyên bố đo độ chính xác phát âm ở mức lâm sàng. Mục tiêu là đánh giá mức độ phù hợp giữa nội dung trẻ nói và target của exercise bằng một pipeline có thể giải thích.

[B0086] 1.  Audio capture – browser ghi âm theo format chuẩn và gắn attempt metadata.

[B0087] 2.  Audio quality gate – kiểm tra duration, volume/no-speech và yêu cầu record lại nếu input không đủ.

[B0088] 3.  Speech recognition – chuyển audio sang transcript cùng confidence nếu provider hỗ trợ.

[B0089] 4.  Text normalization – lowercase, chuẩn hóa dấu câu/khoảng trắng và các quy tắc tiếng Việt phù hợp.

[B0090] 5.  Target matching – so transcript với target/accepted answers bằng exact match, token coverage và edit similarity.

[B0091] 6.  Rule-based evaluation – combine signal thành practice score và feedback state.

[B0092] 7.2 Ví dụ evaluation

[B0093] Target:      "con mèo"

[B0094] Transcript:  "con mèo"

[B0095] Exact match: 1.00

[B0096] Token cover: 1.00

[B0097] STT conf.:   0.91

[B0098] Result:      PASS

[B0099] Target:      "con mèo"

[B0100] Transcript:  "con meo" / partial recognition

[B0101] Exact match: 0.00

[B0102] Normalized similarity: 0.78

[B0103] STT conf.: 0.63

[B0104] Result: RETRY / REVIEW depending on rule

[B0105] 7.3 Suggested scoring formula

[B0106] Một công thức MVP có thể dùng để tạo điểm luyện tập nội bộ:

[B0107] PracticeScore = 0.50 × TextSimilarity

[B0108]               + 0.25 × KeywordCoverage

[B0109]               + 0.15 × RecognitionConfidence

[B0110]               + 0.10 × AudioQuality

[B0111] Trọng số phải được benchmark và có thể cấu hình theo exercise type. Score này chỉ phản ánh performance trong bài luyện, không đại diện cho chẩn đoán hay mức độ phát triển ngôn ngữ tổng quát.

[B0112] 7.4 Khi nào không nên chấm

[B0113] Không phát hiện speech hoặc duration quá ngắn.

[B0114] Background noise quá lớn.

[B0115] STT confidence thấp dưới ngưỡng.

[B0116] Audio bị cắt/mất đoạn.

[B0117] Target có nhiều cách trả lời nhưng answer set chưa đủ.

[B0118] Trong các trường hợp trên hệ thống nên trả NEED_RETRY hoặc NEED_REVIEW thay vì cho điểm thấp.

[B0119] 8. Technical Core #3 – Progress & Personalized Practice

[B0120] 8.1 Dữ liệu mỗi attempt

[B0121] PracticeAttempt

[B0122]   childId

[B0123]   exerciseId

[B0124]   sessionId

[B0125]   startedAt / completedAt

[B0126]   audioUrl

[B0127]   transcript

[B0128]   recognitionConfidence

[B0129]   textSimilarity

[B0130]   keywordCoverage

[B0131]   practiceScore

[B0132]   feedbackCode

[B0133]   attemptNumber

[B0134]   reviewedBySpecialist?

[B0135] 8.2 Progress metrics

[B0136 TABLE 6]
Metric | Ý nghĩa
Practice adherence | Số session hoàn thành / kế hoạch
First-attempt success | Khả năng hoàn thành target ngay lần đầu
Retry rate | Target nào cần lặp lại nhiều
Average practice score | Trend nội bộ theo tuần
Target mastery | Mức ổn định của từng word/phrase/tag
Consistency | Biến động kết quả giữa nhiều session
Practice duration | Thời lượng luyện để tránh quá tải

[B0138] 8.3 Personalization Engine

[B0139] Recommendation không cần bắt đầu bằng machine learning phức tạp. MVP nên dùng explainable rule-based recommendation, sau đó mới mở rộng sang learning-to-rank khi đủ dữ liệu.

[B0140] Priority(exercise) =

[B0141]     0.35 × WeaknessScore

[B0142]   + 0.25 × RetryFrequency

[B0143]   + 0.20 × RecencyNeed

[B0144]   + 0.10 × PlanPriority

[B0145]   + 0.10 × DifficultyFit

[B0146] Ví dụ recommendation: “Ưu tiên luyện nhóm Picture Naming – chủ đề Đồ vật gia đình vì 4/6 bài gần nhất cần từ 2 lần thử trở lên.” Specialist có quyền khóa, tăng/giảm priority hoặc thay bài.

[B0147] 8.4 Mastery rule gợi ý

[B0148] Mastered =

[B0149]   score >= 0.80

[B0150]   AND firstAttemptSuccess >= 70%

[B0151]   AND observedAcross >= 3 sessions

[B0152]   AND no strong decline in recent attempts

[B0153] 9. End-to-End Workflow

[B0154] 1.  Parent tạo child profile và xác nhận consent sử dụng microphone/audio.

[B0155] 2.  Specialist/teacher hoặc parent chọn practice plan và các target phù hợp.

[B0156] 3.  Child mở session, xem hình/nghe mẫu và nhấn microphone.

[B0157] 4.  Web app gửi audio đến backend/object storage và tạo SpeechEvaluationJob.

[B0158] 5.  Speech Worker nhận dạng, normalize transcript và tính evaluation signals.

[B0159] 6.  Backend trả feedback ngay cho child và lưu attempt.

[B0160] 7.  Progress Service cập nhật aggregate metrics.

[B0161] 8.  Recommendation Worker cập nhật danh sách bài ưu tiên.

[B0162] 9.  Parent/specialist xem dashboard, nhận weekly summary và điều chỉnh plan.

[B0163] 10. System Architecture

[B0165] Figure 4. Proposed high-level architecture

[B0166 TABLE 7]
Layer | Suggested technology | Responsibility
Frontend | Next.js / React + PWA | Child practice UI, dashboards, microphone capture
Backend API | NestJS / Node.js | Auth, RBAC, plans, sessions, attempts, APIs
Database | PostgreSQL + Prisma | Relational core data
Object Storage | S3 / MinIO | Audio, image and model media
Queue | Redis + BullMQ | Speech evaluation and summary jobs
Speech Worker | Python or Node worker | STT integration, normalization, scoring
Recommendation Worker | Python/Node | Weakness aggregation and recommendation
Realtime | WebSocket / SSE | Processing state and result updates

[B0168] 10.1 Vì sao dùng Queue

[B0169] Speech recognition có latency và có thể phụ thuộc provider. Queue giúp web request không bị block, cho phép retry, timeout, concurrency control và xử lý nhiều child attempts cùng lúc. UI hiển thị PROCESSING và nhận result qua WebSocket/SSE.

[B0170] 11. Data Model

[B0171 TABLE 8]
Entity | Trường quan trọng
User | id, role, email, status
ChildProfile | id, guardianId, nickname, ageBand, preferences
Consent | guardianId, childId, type, grantedAt, revokedAt
SpecialistAssignment | specialistId, childId, status
PracticePlan | childId, startDate, endDate, status
Exercise | type, targetText, acceptedAnswers, media, level, tags
PracticeSession | childId, planId, startedAt, completedAt
PracticeAttempt | exerciseId, audio, transcript, signals, score, feedback
ProgressSnapshot | period, target/tag aggregates, trend
Recommendation | childId, exerciseId, priority, reason
SpecialistNote | childId, authorId, attempt/session ref, note

[B0173] 12. Key API & Job Contracts

[B0174] POST /practice/sessions

[B0175] GET  /practice/sessions/:id/next

[B0176] POST /practice/attempts

[B0177] GET  /practice/attempts/:id

[B0178] GET  /children/:id/progress

[B0179] GET  /children/:id/recommendations

[B0180] POST /plans/:id/exercises

[B0181] POST /attempts/:id/review

[B0182] Queue: speech.evaluate

[B0183] {

[B0184]   "attemptId": "...",

[B0185]   "audioObjectKey": "...",

[B0186]   "targetText": "con mèo",

[B0187]   "acceptedAnswers": ["con mèo"],

[B0188]   "exerciseType": "LISTEN_REPEAT"

[B0189] }

[B0190] Result:

[B0191] {

[B0192]   "transcript": "con mèo",

[B0193]   "recognitionConfidence": 0.91,

[B0194]   "textSimilarity": 1.0,

[B0195]   "keywordCoverage": 1.0,

[B0196]   "practiceScore": 0.96,

[B0197]   "feedbackCode": "SUCCESS"

[B0198] }

[B0199] 13. Product Experience & Dashboards

[B0200] 13.1 Child UI

[B0201] Một nhiệm vụ trên một màn hình.

[B0202] Nút microphone lớn, rõ trạng thái Listening/Processing.

[B0203] Hình ảnh lớn và model audio ngắn.

[B0204] Không hiển thị biểu đồ/điểm phức tạp.

[B0205] Feedback tích cực, có retry nhẹ nhàng.

[B0206] Session ngắn, có progress bar và reward đơn giản.

[B0207] 13.2 Parent Dashboard

[B0208] This week

[B0209] ✓ 4 / 5 practice sessions

[B0210] 37 attempts

[B0211] 18 minutes total

[B0213] Needs more practice

[B0214] • Picture naming: household objects

[B0215] • Short phrases: requests

[B0217] Improving

[B0218] • Animal vocabulary

[B0219] 13.3 Specialist Dashboard

[B0220] Child: A

[B0221] Practice adherence: 82%

[B0222] First-attempt success: 61% → 74%

[B0223] Retry rate: 1.8 → 1.3

[B0225] Frequent difficulty tags

[B0226] 1. Household objects

[B0227] 2. Two-word phrases

[B0228] 3. Action verbs

[B0230] [Review attempts] [Adjust plan]

[B0231] 14. Privacy, Child Safety & Ethical Design

[B0232] Vì hệ thống xử lý dữ liệu trẻ em và audio, privacy phải được xem là core requirement chứ không phải phần phụ.

[B0233 TABLE 9]
Control | Implementation direction
Guardian consent | Không bật microphone/audio storage trước khi consent hợp lệ
Data minimization | Không yêu cầu tên đầy đủ nếu không cần cho MVP
RBAC | Child/Parent/Specialist/Admin có scope dữ liệu khác nhau
Audio access | Signed URL, private bucket, short-lived access
Encryption | TLS in transit, encrypted storage/database where supported
Retention | Cho phép cấu hình xóa audio sau N ngày nhưng giữ aggregate nếu consent cho phép
Deletion | Parent có flow yêu cầu xóa child data
Audit log | Ghi lại specialist/admin access nhạy cảm
No diagnosis label | UI và report không gắn nhãn bệnh lý
Safe content | Exercise/media phải qua content moderation/admin review

[B0235] 15. Non-Functional Requirements

[B0236 TABLE 10]
Category | Target MVP
Availability | ≥ 99% trong demo/pilot window
API latency | P95 CRUD/read < 500 ms excluding speech provider
Speech job | P95 preliminary result < 8 s under benchmark load
Concurrency | Support ≥ 50 simultaneous active practice sessions in load test
Security | RBAC, input validation, signed media URLs, rate limiting
Reliability | Speech jobs retry safely and remain idempotent
Accessibility | Large controls, readable text, keyboard-friendly parent/specialist screens
Observability | Structured logs, job metrics, error rate, STT latency
Privacy | Consent + deletion + retention policy tested end-to-end

[B0238] 16. Success Metrics & Evaluation Plan

[B0239 TABLE 11]
Dimension | Metric | How to evaluate
Recognition | STT word/phrase recognition quality | Curated labeled audio test set
Evaluation | Agreement of system result with defined answer rules | Gold expected outcomes
Latency | P50/P95 speech evaluation time | Load test
Engagement | Session completion rate | Pilot/test users
Progress | Trend stability across repeated target attempts | Synthetic/pilot longitudinal data
Recommendation | % suggested items actually justified by weakness rules | Rule unit tests + specialist review
Usability | Task completion and SUS-like feedback | Parent/specialist usability test
Privacy | Consent/deletion/authorization test pass rate | Security test cases

[B0241] 16.1 Không dùng KPI sai

[B0242] Không nên tuyên bố “giúp trẻ cải thiện X% khả năng ngôn ngữ” nếu nhóm không có nghiên cứu lâm sàng phù hợp. Capstone nên chứng minh hệ thống hoạt động đúng, feedback nhất quán, progress được ghi nhận chính xác, recommendation có logic và người dùng hiểu dữ liệu.

[B0243] 17. Testing Strategy

[B0244 TABLE 12]
Test layer | Examples
Unit Test | Score formula, normalization, mastery rule, permission rules
Integration | Upload audio → queue → STT → result → database
Contract Test | Speech provider response mapping and queue payload
E2E | Child completes session; parent sees progress; specialist updates plan
Load Test | 50–100 concurrent sessions / speech jobs
Failure Test | Provider timeout, duplicate job, bad audio, storage error
Security Test | IDOR/RBAC, signed URL expiry, rate limit, malicious upload
Usability | Child flow simplicity, parent comprehension, specialist workflow

[B0246] 18. 16-Week Implementation Roadmap

[B0248] Figure 5. Recommended 4-month delivery plan

[B0249 TABLE 13]
Phase | Key deliverables | Exit criteria
Weeks 1–4: Foundation | Requirements, UX, DB schema, auth/RBAC, profile, exercise CMS | Child can open static exercise session
Weeks 5–8: Speech MVP | Recording, media upload, queue, STT, normalization, evaluation | End-to-end attempt produces feedback
Weeks 9–12: Progress | Attempt aggregates, parent/specialist dashboards, recommendations | Weekly history + personalized next exercises
Weeks 13–16: Quality | Privacy, load test, edge cases, deployment, pilot, defense demo | Stable demo + benchmark + docs

[B0251] 19. Team of 5 – Suggested Work Split

[B0252 TABLE 14]
Member | Primary ownership | Secondary
M1 – Backend/Core | Auth, RBAC, profiles, plans, APIs | DB & integration tests
M2 – Speech/AI | STT pipeline, normalization, evaluation worker | Benchmark dataset
M3 – Frontend Child | Practice UI, microphone, feedback, PWA | Accessibility
M4 – Frontend Dashboard | Parent/specialist dashboards, CMS | Progress visualization
M5 – Progress/DevOps | Analytics, recommendation, queue, observability | CI/CD, load/security tests

[B0254] 20. Key Risks & Mitigation

[B0255 TABLE 15]
Risk | Impact | Mitigation
STT nhận giọng trẻ chưa ổn định | Evaluation sai/không nhất quán | Quality gate, confidence threshold, retry/review state, curated provider benchmark
Thiếu child speech dataset | Khó chứng minh accuracy | MVP không train model; dùng provider + controlled dataset + volunteer consent if available
Scope quá rộng | Không hoàn thành 4 tháng | Giới hạn exercise types, web/PWA, không diagnostic, không phoneme clinical scoring
Audio privacy | Rủi ro cao | Consent, private storage, signed URLs, retention/deletion
Recommendation vô nghĩa | Cá nhân hóa chỉ mang tính trang trí | Rule explainable + weakness metrics + specialist override
Gamification lấn át mục tiêu | Trẻ tập trung reward hơn luyện | Reward nhẹ, session ngắn, không addictive loop
Regional speech variation | STT mismatch | Không coi một accent là chuẩn; allow accepted answers/rules and review

[B0257] 21. Defense Demo Scenario

[B0258] Một kịch bản demo tốt nên cho hội đồng thấy cả 3 technical core trong khoảng 5–7 phút:

[B0259] 1.  Specialist mở hồ sơ Child A và assign 5 bài Picture Naming + Listen & Repeat.

[B0260] 2.  Child đăng nhập, mở bài có hình “con mèo”, nghe model audio và ghi âm.

[B0261] 3.  UI chuyển PROCESSING; Speech Worker nhận dạng và trả feedback SUCCESS/RETRY.

[B0262] 4.  Child làm 4–5 bài; một target cần retry 3 lần.

[B0263] 5.  Parent dashboard cập nhật session completion và target khó.

[B0264] 6.  Specialist dashboard cho thấy retry rate và trend so với tuần trước.

[B0265] 7.  Recommendation Engine đề xuất thêm 2 bài cùng tag vì weakness score cao, kèm lý do.

[B0266] 8.  Specialist approve recommendation và plan tuần sau được cập nhật.

[B0267] “Wow moment” không phải AI nói chuyện với trẻ, mà là việc một audio attempt đi xuyên suốt từ microphone → recognition → evaluation → feedback → progress → recommendation và được nhìn thấy ở ba giao diện khác nhau.

[B0268] 22. Why This Is a Capstone, Not Just a Learning Website

[B0269 TABLE 16]
Simple learning website | SpeakUp Kids
Video + flashcard tĩnh | Interactive microphone practice loop
Hoàn thành bài là xong | Mỗi attempt trở thành dữ liệu dài hạn
Không biết trẻ thực sự nói gì | Speech recognition + evaluation pipeline
Mọi trẻ cùng bài | Weakness-driven personalized practice
Phụ huynh chỉ thấy % hoàn thành | Progress trends + retries + difficult targets
Giáo viên không can thiệp workflow | Specialist plan, review and override
Media public/simple | Child-data privacy, audio retention, RBAC

[B0271] 23. Questions the Defense Panel May Ask

[B0272 TABLE 17]
Question | Recommended answer direction
STT hiểu được từ có nghĩa không có đồng nghĩa với phát âm đúng không? | Không. MVP đo target matching cho luyện tập, không tuyên bố clinical pronunciation accuracy.
Tại sao đây không phải Duolingo cho trẻ? | Có specialist workflow, child longitudinal attempt data, personalized practice based on repeated difficulty và privacy model cho child audio.
Nếu STT sai thì sao? | Confidence/quality gate; NEED_RETRY/NEED_REVIEW; specialist can inspect; không ép ra score.
AI ở đâu? | Speech recognition/evaluation và recommendation có thể dùng AI, nhưng core value là measurable practice workflow, không phải chatbot.
Làm sao cá nhân hóa? | Aggregate retry/success/recency/difficulty metrics → explainable priority → specialist override.
Có chữa được chậm nói không? | Không claim. Hệ thống hỗ trợ practice và monitoring, không diagnosis/treatment.
Dữ liệu trẻ em xử lý thế nào? | Guardian consent, RBAC, private media, retention/deletion, audit and minimum data.

[B0274] 24. Definition of Done for MVP

[B0275] Child hoàn thành được một practice session thật bằng microphone trên web.

[B0276] Audio được lưu riêng tư và job speech evaluation chạy bất đồng bộ.

[B0277] System trả transcript + explainable evaluation signals + feedback state.

[B0278] Mỗi attempt được persist và aggregate thành progress metrics.

[B0279] Parent và specialist nhìn thấy cùng dữ liệu ở mức quyền phù hợp.

[B0280] Recommendation Engine tạo bài ưu tiên từ lịch sử và có explanation.

[B0281] Specialist có thể modify/override practice plan.

[B0282] Consent, audio access, deletion và authorization có automated tests.

[B0283] Có benchmark report cho latency, recognition test set và load test.

[B0284] Hệ thống được deploy và demo end-to-end ổn định.

[B0285] 25. Future Expansion

[B0286] Phoneme-level forced alignment và pronunciation analysis sau khi có dataset/chuyên gia phù hợp.

[B0287] Mobile native app với offline practice queue.

[B0288] Visual articulation guidance bằng video/animation.

[B0289] Personalized model theo accent/age band với consent.

[B0290] Specialist marketplace / clinic integration.

[B0291] Conversational practice trong phạm vi nội dung an toàn.

[B0292] Parent voice coaching và home practice guidance.

[B0293] Longitudinal research dashboard cho dữ liệu đã de-identify và được consent.

[B0294] 26. Conclusion

[B0295] SpeakUp Kids có thể trở thành một đề tài SEP490 mạnh nếu nhóm giữ trọng tâm ở ba technical core: Practice Engine, Speech Recognition & Evaluation, và Progress/Personalized Practice. Sức mạnh của dự án không nằm ở việc gắn nhãn “AI cho trẻ chậm nói”, mà ở việc xây một hệ thống có thể biến hoạt động luyện nói hằng ngày thành dữ liệu có cấu trúc, phản hồi tức thời và tiến bộ có thể theo dõi.

[B0296] MVP 16 tuần nên chứng minh được một vòng lặp hoàn chỉnh và đáng tin cậy: specialist đặt mục tiêu → child luyện bằng microphone → system xử lý speech → feedback → attempt được lưu → dashboard cập nhật → recommendation được sinh → specialist điều chỉnh plan. Khi vòng lặp này chạy tốt, dự án đã đủ chiều sâu về product, backend, speech processing, data analytics, privacy, UX và software engineering để bảo vệ Capstone.

[word/footer1.xml] SpeakUp Kids — SEP490 Project Proposal   |   
