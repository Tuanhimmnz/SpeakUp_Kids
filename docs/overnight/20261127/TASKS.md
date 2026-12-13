# Sổ Việc & Điều Phối Đa Agent Phiên V30 (`TASKS.md`)

Vòng đời trạng thái chuẩn: `TODO → READY → CLAIMED → IN_PROGRESS → REVIEW → VERIFIED → INTEGRATED → DONE`.

| Mã Task | Tiêu đề công việc | Căn cứ | Ưu tiên | Phụ thuộc | Người phụ trách | Trạng thái |
|---|---|---|---|---|---|---|
| `V30-T00` | Bảo toàn Git baseline (`c83b03e`), bật ấm cụm hạ tầng & AI, mở sổ điều phối | Mục 4 & 7 Prompt | `P0` | Không | Orchestrator | `DONE` |
| `V30-T01` | Dựng trọn bộ 16 tài nguyên thiết kế 4D đồng bộ (`apps/web/public/assets/4d/*.png`) | `GAP-03` | `P1` | `V30-T00` | 3× `image-generator` | `DONE` |
| `V30-T02` | Mở rộng Schema Prisma, Hợp đồng Ngữ âm 5 Bậc (`analyzeVietnameseUtteranceAlignment`), RBAC 3 Vai trò & API Master Admin 360° + Game Voice Turn | `GAP-01, GAP-02, GAP-04` | `P0` | `V30-T00` | Orchestrator | `DONE` |
| `V30-T03` | Biên soạn Học liệu Khoa học 5 Bậc (`STAGE_1`..`STAGE_5`), sinh & hậu kiểm ASR `>500` file WAV chuẩn + Seed PostgreSQL | `GAP-02` | `P0` | `V30-T02` | Worker `fbdc0006` | `DONE` |
| `V30-T04` | Xây dựng Engine `voice-turn-recorder.ts` (`F0` + VAD + `PhoWhisper`) & 3 Game 4D trên HTML5 Canvas 60fps (`G1` Nón Lá, `G2` Pha Lê Thanh Điệu, `G3` Truyện Kể Giọng Nói) | `GAP-01` | `P0` | `V30-T01, V30-T02` | Worker `acb68094` | `DONE` |
| `V30-T05` | Đại tu Giao diện Sản phẩm 4D ("Anti-AI Demo"): Trang chủ 4D, Bản đồ 5 Bậc, Studio Khẩu hình + Gương miệng cục bộ, Phân tích từng âm tiết & Cầu nối Game 4D | `GAP-02, GAP-03` | `P1` | `V30-T01, V30-T02` | Orchestrator | `DONE` |
| `V30-T06` | Xây dựng Master Admin CMS Tổng (`/workspace/admin` 6 phân hệ: Dashboard, Hồ sơ 360° các bé + Play Audio + Gán bài, Tài khoản, CMS Học liệu 5 Bậc, Live ASR Lab) & tinh gọn 3 vai trò | `GAP-04` | `P1` | `V30-T02` | Worker `9faf75d7` | `DONE` |
| `V30-T07` | Đồng bộ Mobile (`apps/mobile`), xuất OpenAPI, cập nhật bộ Test tự động (`188/188` monorepo + `47/47` mobile PASS, `validate-docs`, `vn-law-audit`, `defense-preflight`) | `GAP-01..04` | `P1` | `V30-T03..T06` | Orchestrator | `DONE` |
| `V30-T08` | Viết hoàn chỉnh trọn bộ 6 Chương Báo cáo Đồ án Tốt nghiệp & Báo cáo Tiến độ (`docs/thesis-report/`) khớp số liệu V30 | `GAP-05` | `P1` | `V30-T02..T06` | Worker `fc544c2a` | `DONE` |
| `V30-T09` | Kiểm thử Đầu-Cuối trên Google Chrome thật (`verify-v30-browser-e2e.ts`), bơm giọng nói thật qua 3 Game & 5 Bậc, 2 vòng phản biện độc lập (`12da2f97`, `b9ef1967`) và chốt `HANDOFF_0800.md` | Mục 10 & 13 Prompt | `P0` | `V30-T07, V30-T08` | Chrome E2E + 2× `research` + Orchestrator | `DONE` |
| `V31-T10` | Kiểm toán sâu 14 chiều & khảo sát SOTA (`REVIEW_V31.md`, `RESEARCH_V31.md`) bằng 4 tác nhân nghiên cứu song song | `Prompt_review_nang_cap_du_an_AI.md` | `P0` | `V30-T09` | 4× `research` + Orchestrator | `DONE` |
| `V31-T11` | Đường ống `Silero VAD` bất đối xứng 1 lượt, tinh chỉnh GPU `RTX 3060` 5 Bậc `phowhisper-base-vi-5stage-v3` (`0%` rò rỉ) & nâng cấp não 10k lên 6 đầu (`vi_10k_brain_v1.npz`) | `REVIEW_V31` ML/ASR | `P0` | `V31-T10` | Worker `4232829f` + Critic `562b68a4` (`PASS`) | `DONE` |
| `V31-T12` | Cứng hóa bảo mật Fail-Closed Sandbox `ADMIN`, khóa bảo vệ 3 hồ sơ mẫu, khử N+1 `adminListChildren` bằng SQL `O(1)` bảo toàn `dataEpoch` + 6 chỉ mục tổ hợp & đồng bộ VPS | `REVIEW_V31` BE/Sec | `P0` | `V31-T10` | Orchestrator + Critic `17d9ed63` (`PASS`) | `DONE` |
| `V31-T13` | Đồng bộ 100% ứng dụng di động `apps/mobile` (`VOICE_AI_LIVE`, Game `G3`, lọc 5 Bậc, thẻ căn chỉnh âm tiết, `voiceTurnSeqRef` `R-11` — `50/50` tests `PASS`) | `REVIEW_V31` Mobile | `P1` | `V31-T10` | Worker `6e04d645` + Critic `17d9ed63` (`PASS`) | `DONE` |
| `V31-T14` | Nâng cấp DSP `MPM/NSDF 85–520 Hz`, chuẩn hóa bán âm, luồng PCM `ScriptProcessorNode` tiền ghi `350 ms`, Gương giọng nói `Mẫu → Bé`, đồng bộ 8 tuyến Web Light/`adult-dark` & đạt `10/10` cổng Chrome Layout | `REVIEW_V31` DSP/Web | `P0` | `V31-T10` | Workers `b1e6ffdd`, `76db7da3` + Critics `7b2f1402`, `a3720530` (`PASS`) | `DONE` |
| `V31-T15` | Cập nhật 6 chương Thuyết minh + xuất bản sách đóng quyển Word `.docx`, kiểm thử E2E 15 lượt giọng thật, đạt `16/16` `defense-preflight.ts` & chốt `HANDOFF_1100.md` | Mục 10–13 Prompt | `P0` | `V31-T11..T14` | Orchestrator (`VERIFICATION_V31.md`) | `DONE` |
