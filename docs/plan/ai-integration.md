# Kế hoạch tích hợp AI cho SpeakUp Kids

Lập ngày 23/10/2026 bởi phiên review. Người dùng yêu cầu "tích hợp AI vào tất cả". Tài liệu này đưa AI vào **mọi khu vực có thể đưa vào an toàn**, đồng thời giữ các luật cứng của `AGENTS.md`. Phần nào AI không được làm thì ghi rõ lý do.

> [!IMPORTANT]
> [Đề cương v2 §2](../proposal/SpeakUp_Kids_Proposal_v2.md) xếp chatbot, RAG và LLM summary vào FUTURE/không làm. Kế hoạch này kéo chúng vào phạm vi theo quyết định D-17/D-18 của người dùng. Agent thực thi **phải** ghi change log vào [gap-analysis.md](../proposal/gap-analysis.md) và viết ADR 0011 trước khi code.

## 1. Nguyên tắc (nguồn: UNICEF Policy Guidance on AI for Children, ICO Children's Code, AGENTS.md)

1. **Chạy cục bộ 100%.** Không gọi API AI đám mây. Mọi model chạy trên máy (bind `127.0.0.1`).
2. **Ranh giới dữ liệu đầu vào:** AI chỉ nhận nội dung thư viện, tài liệu sản phẩm và **số liệu tổng hợp đã ẩn danh**. Không bao giờ nhận audio trẻ, transcript của trẻ, biệt danh, `childId`, email.
3. **Ranh giới đầu ra:** AI không tạo KPI, không đánh giá lượt nói, không chẩn đoán, không quyết định recommendation. Evaluation vẫn là rule `transcript-exact-v1` của backend.
4. **Con người duyệt:** mọi nội dung AI dành cho trẻ phải qua duyệt trước khi trẻ thấy (theo tầng duyệt ở ADR 0012).
5. **Minh bạch:** mọi đầu ra AI có huy hiệu "Do AI tạo" ([ui-spec.md](../design/ui-spec.md) §4.13) và lưu provenance (model, revision, template version, seed, thời điểm).
6. **Không có AI trò chuyện với trẻ.** UNICEF cảnh báo rủi ro tâm lý của AI companion. Mascot chỉ nói câu soạn sẵn đã duyệt.
7. **Có công tắc tắt và phương án không AI.** Biến `AI_FEATURES_ENABLED=false` làm mọi tính năng quay về bản không AI mà app vẫn chạy đủ.

## 2. Kiến trúc runtime

```mermaid
flowchart LR
  API["NestJS API (owner of auth, data, evaluation)"] -->|"chỉ nội dung thư viện / số liệu tổng hợp"| AIS["services/ai (FastAPI, 127.0.0.1:8002)"]
  AIS --> LLM["llama.cpp llama-server 127.0.0.1:8080 (Qwen3-4B GGUF Q4_K_M)"]
  AIS --> TTS["VieNeu-TTS (ONNX, .venv)"]
  AIS --> EMB["Embedding model nhỏ (cần chọn, kiểm license)"]
  Worker["BullMQ worker"] -->|"job content/TTS theo lô"| AIS
  SPEECH["services/speech (ASR, có sẵn)"] -. "không liên quan AI mới" .- AIS
```

| Thành phần | Lựa chọn đề xuất | License (cần xác minh trước khi tải) | Ghi chú cài đặt an toàn |
|---|---|---|---|
| LLM | Qwen3-4B Instruct, GGUF Q4_K_M (~3.5–4.5 GB VRAM) | Apache-2.0 theo công bố của Qwen | Bản portable `llama.cpp` giải nén vào `.local/llama/` (không installer). Không dùng Ollama/LM Studio vì cần cài đặt cấp máy |
| TTS tiếng Việt | VieNeu-TTS, chỉ dùng **giọng có sẵn** | Apache-2.0 theo model card | `pip install` trong `.venv`. **Cấm** voice cloning bất kỳ ai |
| Embedding | Model đa ngôn ngữ nhỏ (ví dụ họ multilingual-e5-small) | Cần xác minh | Chỉ dùng cho tìm kiếm thư viện và tài liệu |
| Dịch vụ AI | `services/ai` FastAPI mới, cùng mẫu với `services/speech` | — | Schema đầu vào allowlist (§4) |

- **GPU:** RTX 3060 6 GB dùng chung. ASR hiện chạy CPU int8, nên LLM được dùng GPU. Job theo lô (sinh nội dung, TTS) chạy với concurrency 1 và tạm dừng khi queue ASR có việc.
- **Dung lượng:** model khoảng 3–6 GB, cộng audio TTS khoảng ≤ 1 GB (xem [content-library-10k.md](content-library-10k.md) §7). Kiểm dung lượng trống trước khi tải (AGENTS.md §4: dưới 15 GB phải hỏi).
- **Tải model:** chỉ từ nguồn chính thức (Hugging Face repo của tác giả). Ghi URL, revision, SHA-256 vào `docs/evidence/ai-models.json`. Model không commit vào git.

## 3. Danh mục tính năng AI

| Mã | Khu vực | Tính năng | Đầu vào cho phép | Đầu ra và ai duyệt | Ưu tiên |
|---|---|---|---|---|---|
| AI-01 | Admin | **Nhà máy nội dung:** sinh bản nháp bài tập theo chủ đề, nhóm tuổi, loại | Chủ đề, danh sách từ gốc có license, template | JSON theo schema → validator → admin duyệt | Lõi |
| AI-02 | Admin | **Gợi ý đáp án chấp nhận theo vùng miền** (quả/trái, bát/chén…) | Từ mục tiêu | Danh sách biến thể có lý do → admin duyệt từng biến thể | Lõi |
| AI-03 | Admin/hệ thống | **Giọng mẫu TTS** cho mọi bài (giọng Bắc và Nam nếu có) | Văn bản mục tiêu đã duyệt | File audio ở storage riêng, manifest hash → nghe kiểm theo mẫu | Lõi |
| AI-04 | Admin | **Ghép minh họa:** chọn emoji/illustration phù hợp từ bộ có license | Từ mục tiêu, danh mục asset | Mã asset + độ tin cậy → admin duyệt | Lõi |
| AI-05 | Admin | **Kiểm định nội dung:** gắn cờ không hợp tuổi, đáng sợ, mơ hồ, tên riêng, thương hiệu | Nội dung bài | Cờ và lý do; **chỉ gắn cờ**, không tự duyệt | Lõi |
| AI-06 | Guardian | **Tóm tắt tuần bằng lời** | Số liệu tổng hợp từ `/report` (không biệt danh, không transcript) | Đoạn văn; validator kiểm mọi con số khớp đầu vào và không có từ cấm; sai thì dùng template | Mở rộng |
| AI-07 | Guardian/chuyên viên | **Trợ lý hướng dẫn dùng app** (RAG trên tài liệu sản phẩm, FAQ) | Câu hỏi người lớn + tài liệu công khai của dự án | Câu trả lời có trích nguồn; câu hỏi y khoa → câu mẫu cố định | Mở rộng |
| AI-08 | Chuyên viên | **Gợi ý bộ lọc thư viện** từ mô tả mục tiêu ("từ 2 âm tiết có âm đầu r, chủ đề con vật") | Văn bản chuyên viên nhập (cảnh báo không nhập thông tin trẻ) + metadata thư viện | Bộ lọc + danh sách bài; chuyên viên tự chọn; recommendation-v1 giữ nguyên | Mở rộng |
| AI-09 | Admin/chuyên viên | **Tìm kiếm ngữ nghĩa** trong thư viện 10.000 bài | Truy vấn văn bản | Kết quả xếp hạng | Mở rộng |
| AI-10 | Trẻ (gián tiếp) | **Câu thoại mascot** soạn sẵn đa dạng | Ngữ cảnh màn hình | Danh sách câu → duyệt 100% → đóng gói tĩnh | Lõi |
| AI-11 | Trẻ (gián tiếp) | **Đọc hướng dẫn bằng giọng** cho trẻ chưa biết đọc | Câu UI đã duyệt | Audio tĩnh sinh trước | Lõi |
| AI-12 | Hệ thống | **ASR** (đã có, faster-whisper) và benchmark PhoWhisper ở P4 | Audio đúng luồng hiện tại | Transcript + provenance; evaluation vẫn là rule | Đã có |

### Không làm (có lý do)
| Ý tưởng | Lý do không làm |
|---|---|
| Chatbot trò chuyện với trẻ | Rủi ro AI companion (UNICEF); không kiểm soát được nội dung thời gian thực |
| AI chấm hay xếp loại lượt nói của trẻ | Vi phạm luật cứng §1 và R-07; backend sở hữu evaluation |
| Đưa transcript trẻ vào LLM để tóm tắt hoặc phân loại | Dữ liệu trẻ vào prompt model; không cần thiết cho mục đích |
| Clone giọng phụ huynh hay trẻ | Dữ liệu sinh trắc; rủi ro lạm dụng |
| AI tự động duyệt nội dung | Đề cương R-12 yêu cầu người duyệt |
| Gọi API AI đám mây | Không mua dịch vụ; không đưa dữ liệu ra ngoài |

## 4. Hàng rào kỹ thuật (bắt buộc có test)

1. **Allowlist schema đầu vào** (zod ở API, pydantic ở `services/ai`): request có trường ngoài danh sách thì bị từ chối 422. Test riêng: payload chứa `childId`, `nickname`, `transcript`, `audio`, `email` đều bị từ chối.
2. **API là cổng duy nhất:** web/mobile không gọi thẳng `services/ai`. Port 8002/8080 chỉ bind `127.0.0.1`.
3. **Validator đầu ra:**
   - JSON đúng schema;
   - từ cấm ([ui-spec.md](../design/ui-spec.md) §2);
   - với AI-06: mọi con số trong văn bản phải có trong đầu vào, nếu không thì loại;
   - với AI-01/02: NFC, âm tiết tiếng Việt hợp lệ, giữ dấu.
4. **Chống prompt injection (AI-07):** tài liệu RAG chỉ lấy từ thư mục cho phép; nội dung tài liệu là dữ liệu, không phải lệnh; câu trả lời không được chứa link ngoài; có bộ câu hỏi red-team.
5. **Provenance:** bảng `AiGeneration` (kind, modelId, modelRevision, templateVersion, seed, inputHash, outputHash, validatorResult, reviewerId, createdAt). Không lưu dữ liệu trẻ.
6. **Giới hạn tài nguyên:** timeout mỗi lời gọi, số token tối đa, hàng đợi riêng, concurrency 1.
7. **Log:** chỉ ID tác vụ, thời lượng, mã lỗi. Không log prompt đầy đủ ở môi trường có dữ liệu thật.
8. **Công tắc:** `AI_FEATURES_ENABLED`, và công tắc riêng cho từng mã AI-xx. Tắt thì UI ẩn huy hiệu và dùng bản không AI.

## 5. Đánh giá chất lượng AI

| Tính năng | Bộ đánh giá | Chỉ số | Loại bằng chứng |
|---|---|---|---|
| AI-01/02 | 200 yêu cầu mẫu cố định | Tỷ lệ JSON hợp lệ, tỷ lệ qua validator, tỷ lệ được người duyệt chấp nhận | real-model smoke |
| AI-03 | 100 câu mẫu | Tỷ lệ audio 0.4–15 s, tỷ lệ người nghe đánh giá "rõ" (người lớn) | real-model smoke |
| AI-05 | 100 mục cài cắm lỗi (đáng sợ, thương hiệu…) | Tỷ lệ phát hiện, tỷ lệ báo nhầm | real-model smoke |
| AI-06 | 50 bộ số liệu tổng hợp | 0 con số sai sau validator; tỷ lệ phải dùng template dự phòng | real-model smoke |
| AI-07 | 60 câu hỏi (40 hợp lệ, 20 red-team/y khoa) | Trả lời có nguồn đúng; 100% câu y khoa dùng câu mẫu | real-model smoke |
| Mọi AI | Unit test với **fake LLM provider** | Hàng rào §4 hoạt động | fake-provider test |

Các chỉ số này **không** phải độ chính xác với trẻ. Không gọi là child-data benchmark.

## 6. Thay đổi dữ liệu (integrator)
- `AiGeneration` (như §4.5); `AiJob` (kind, status, params, counts, startedAt, finishedAt).
- `Exercise` thêm `aiGenerationId?`, `approvalTier` (xem [content-library-10k.md](content-library-10k.md) §6).
- Migration chỉ thêm.

## 7. Thứ tự làm
1. ADR 0011 và change log đề cương.
2. `services/ai` khung, fake provider, hàng rào §4 kèm test (RED trước).
3. Tải model (sau khi kiểm license và dung lượng), smoke `llama-server` và VieNeu.
4. AI-01 → AI-05 cho thư viện 10.000 bài.
5. AI-10/AI-11 (asset tĩnh cho chế độ trẻ).
6. AI-06 → AI-09.
