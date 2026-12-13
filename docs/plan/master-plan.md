# Roadmap SpeakUp Kids 16 tuần theo giả định nguồn lực

Nguồn phạm vi: ../proposal/SpeakUp_Kids_Proposal_v2.md. Một người triển khai + AI, không phải năm FTE; chưa biết giờ/tuần, deadline hoặc budget. Task có 0.5–2 ngày công technical effort, mức hoàn thành thực cập nhật hàng tuần. Dự báo 16 tuần chỉ khả thi khi capacity thật đáp ứng backlog; không tự giả full-time. Không áp ngày calendar vì chưa có ngày bắt đầu/hạn nộp được owner xác nhận.

| Phase | Tuần dự báo | Milestone sử dụng được |
|---|---|---|
| G0 | 1–2 | Gap/v2/contract reviewed; mic+ASR spike đưa rủi ro lên sớm |
| G1 | 3–4 | Một audio thật qua queue/model/DB/web |
| G2 | 5–6 | Quality/retry/privacy races được kiểm chứng |
| G3 | 7–9 | Native Android dùng same API, lifecycle và reconnect |
| G4 | 10–12 | Parent/specialist cùng dữ liệu, rules có reason và override |
| G5 | 13–14 | Live load, recovery, benchmark và usability có evidence |
| G6 | 15–16 | RC, báo cáo, rehearsal và buffer; không thêm feature |
| G7 | V1–V2 (23/10) | Design system, RBAC 7 vai trò, rotating refresh, TOTP, lịch/assent/sticker/export |
| G8 | V3–V9 (23/10) | Local AI copilot (`services/ai`) và thư viện 10.000 bài tập tiếng Việt |

Critical path: G0 contracts/review -> G1 consent/upload -> queue/ASR -> live integration -> G2 privacy correctness -> G3 lifecycle -> G5 security/recovery -> RC. ASR feasibility, gold dataset và mic device là risk branches bắt đầu G0, không đợi web xong. UI native có thể phát triển song song sau frozen contract, nhưng một người làm không tạo thêm capacity vì dùng nhiều agent. Shared schema/lockfile/migration integrator-only.

Cut scope checkpoint cuối tuần2: nếu capacity thấp cắt SHOULD, mode chỉ LISTEN_REPEAT/PICTURE_NAMING, library tối thiểu 5–10 nội dung đã duyệt (số là target giả định). Cuối tuần4 nếu chưa live slice, dừng thêm màn hình, sửa critical path. Tuần9 nếu thiếu iOS môi trường, giữ Android evidence và công bố iOS NOT_VERIFIED; không loại native lifecycle. Tuần12 đóng feature intake, ưu tiên security/failure tests. Tuần15–16 dành buffer bugfix/rehearsal; kéo lịch nếu remaining MUST vượt capacity thay vì giả hoàn thành.

Dependencies/effort/ownership/task evidence ở backlog.md; phase plans chỉ bổ sung entry/exit/risk/cut, không giữ status thứ hai. QA gate fail khi còn P0/P1 trong phạm vi nghiệm thu. G0 plan PASS không là ASR accuracy PASS hay MVP PASS. Sau checkpoint lưu project-status với lệnh tái hiện và task frontier.
