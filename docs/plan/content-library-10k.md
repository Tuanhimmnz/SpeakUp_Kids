# Thư viện luyện tập tối thiểu 10.000 bài

Lập ngày 23/10/2026 bởi phiên review theo yêu cầu "có sẵn ít nhất 10.000 mẫu để luyện". Tài liệu này là kế hoạch sản xuất, kiểm định và nạp thư viện. Mọi bài vẫn tuân theo R-03 và R-12 của [đề cương v2](../proposal/SpeakUp_Kids_Proposal_v2.md): chỉ bài đã duyệt, có license mới được tạo phiên.

## 1. Phát hiện kỹ thuật phải sửa trước khi nạp 10.000 bài (có bằng chứng)

| Mức | Vị trí | Vấn đề | Cách sửa |
|---|---|---|---|
| P1 | `apps/api/src/http.ts:104` | `GET /exercises` trả **toàn bộ** bài đã duyệt, không phân trang. Với 10.000 bài, payload lớn, web/mobile chậm hoặc treo | Phân trang cursor (`limit` ≤ 50), bộ lọc theo §3, sắp xếp ổn định; contract mới do integrator cập nhật |
| P1 | `apps/api/src/platform.ts:356` | Recommendation lấy `take: 201` theo `orderBy: { id: 'asc' }`. Với 10.000 bài, ứng viên chỉ là 201 bài có UUID nhỏ nhất, nên gợi ý bị lệch ngẫu nhiên theo ID | Lọc ứng viên trước bằng kế hoạch, chủ đề, nhóm tuổi, mode, rồi xếp hạng trong SQL; thêm test HTTP với ≥ 1.000 bài |
| P2 | `apps/api/prisma/schema.prisma` `Exercise` | Thiếu chủ đề, tag ngôn ngữ, license, nguồn, tầng duyệt, khóa ổn định để nạp idempotent | Thêm cột (§6), migration chỉ thêm |
| P2 | Mobile/web danh sách bài | Chưa có virtualization cho danh sách dài | Web: phân trang/cuộn vô hạn; mobile: `FlatList` có `getItemLayout`, `windowSize` hợp lý |

## 2. Cơ cấu 10.000 bài (mục tiêu tối thiểu)

| Chiều | Phân bổ |
|---|---|
| contentUnit | WORD 5.000 · PHRASE 3.500 · SENTENCE 1.500 |
| interactionMode | LISTEN_REPEAT: cả 10.000 · PICTURE_NAMING: ~2.500 danh từ cụ thể vẽ được · CHOICE_SPEAK: ~1.000 bộ ghép từ bài PICTURE_NAMING |
| Nhóm tuổi | 4–6: ~5.500 (từ 1–2 âm tiết, cụm 2–3 âm tiết, câu ≤ 5 âm tiết) · 7–8: ~4.500 (cụm ≤ 5, câu ≤ 10 âm tiết) |
| Tầng duyệt | Lõi 1.000 duyệt 100% · Mở rộng 9.000 duyệt theo lô (§6, ADR 0012) |

**30 chủ đề:** con vật, côn trùng, chim, cá và biển, trái cây, rau củ, thức ăn, đồ uống, màu sắc, hình khối, số đếm, gia đình, cơ thể, quần áo, đồ dùng học tập, đồ chơi, nhà cửa, đồ bếp, phương tiện, thời tiết, thiên nhiên, mùa và lễ Tết, cảm xúc, hành động, nghề nghiệp, trường học, vị trí và phương hướng, thời gian, chào hỏi và lễ phép, an toàn.

## 3. Metadata mỗi bài

| Trường | Ví dụ | Cách tạo |
|---|---|---|
| `slug` (khóa ổn định) | `animal.con-meo.word` | Sinh tất định từ chủ đề + văn bản |
| `targetText` | con mèo | Nguồn/LLM, chuẩn hóa NFC |
| `acceptedAnswers` | ["con mèo"] (+ biến thể vùng miền đã duyệt) | AI-02 + người duyệt |
| `topic`, `tags` | animal; ["vật nuôi"] | Từ nguồn |
| `syllableCount` | 2 | Bộ phân tích âm tiết tất định |
| `tones` | ["ngang","huyền"] | Bộ phân tích (6 thanh: ngang, huyền, sắc, hỏi, ngã, nặng) |
| `initials`, `rhymes` | ["c","m"]; ["on","eo"] | Bộ phân tích (xử lý ngh/ng/gh/gi/qu/ch/tr/th/kh/ph/nh) |
| `ageBands`, `difficulty` | ["4-6"]; 1 | Quy tắc theo âm tiết và độ dài |
| `illustrationRef` | `fluent:cat` | AI-04 + người duyệt |
| `modelAudio` (object key riêng tư) | `content/v1/<hash>.ogg` | AI-03 |
| `source`, `licenseId` | `curated-core-v1`; `CC-BY-SA-4.0` | Ghi từ pipeline |
| `approvalTier` | `REVIEWED` / `SAMPLED` | Quy trình duyệt |
| `contentPackId`, `version` | `core-v1`; 1 | Pipeline |

Tag âm đầu, vần, thanh điệu là **metadata nội dung** để lọc bài. Không dùng để kết luận gì về trẻ.

## 4. Pipeline sản xuất

```mermaid
flowchart LR
  A["Từ vựng gốc có license + danh sách lõi tự soạn"] --> B["Template cụm/câu có ràng buộc ngữ pháp"]
  B --> C["AI-01 sinh nháp (local LLM)"]
  A --> C
  C --> D["Validator tất định"]
  D -->|lỗi| X["Loại / sửa"]
  D --> E["AI-05 gắn cờ an toàn"]
  E --> F["AI-02 biến thể vùng miền"]
  F --> G["AI-04 ghép minh họa"]
  G --> H["AI-03 TTS giọng mẫu"]
  H --> I["Kiểm audio 0.4–15 s, mono"]
  I --> J["Duyệt: lõi 100% / mở rộng theo lô"]
  J --> K["Đóng gói content pack + manifest JSONL"]
  K --> L["Import idempotent vào DB test, rồi DB local"]
```

**Nguồn từ vựng** (license đều **cần xác minh** trước khi dùng):
- Danh sách lõi 1.000 từ/cụm tự soạn bởi người thực hiện đồ án. License do dự án sở hữu.
- Wiktionary tiếng Việt (CC BY-SA) nếu dùng thì phải ghi công và giữ share-alike cho dữ liệu dẫn xuất.
- Không cào dữ liệu từ sách giáo khoa hay website có bản quyền.

**Template ví dụ:**
- `[màu] + [đồ vật]` → "quả bóng đỏ";
- `con [vật] + [hành động hợp lệ]` → "con mèo ngủ";
- `[người] + [đang] + [hành động] + [địa điểm]` → "bé đang chơi ở sân".

Mỗi template có bảng ràng buộc (động từ nào hợp với chủ thể nào) để tránh câu vô nghĩa.

## 5. Minh họa

| Bộ | License | Ghi chú |
|---|---|---|
| Fluent Emoji (Microsoft) | MIT | Ưu tiên; giữ file LICENSE; một số mục (cờ, logo) bị loại khỏi bản mở |
| Noto Emoji (Google) | Apache-2.0 | Bổ sung; giữ NOTICE |
| OpenMoji | CC BY-SA 4.0 | Chỉ dùng khi thiếu; sửa đổi asset thì phải giữ CC BY-SA; ghi công |

- License **cần xác minh** tại repo gốc trước khi vendor. Ghi vào `docs/design/asset-manifest.json` (nguồn, version, license, SHA-256).
- Chỉ vendor tập con SVG thực sự dùng. Kiểm dung lượng so với giới hạn 50 MB/file của prepush.
- Không vẽ người thật hay ảnh trẻ.

## 6. Tầng duyệt (ADR 0012)

| Tầng | Số lượng | Quy trình | Được dùng ở |
|---|---|---|---|
| `REVIEWED` | 1.000 bài lõi | Người duyệt xem 100%: văn bản, đáp án, minh họa, nghe giọng mẫu | Mọi nơi, kể cả demo bảo vệ |
| `SAMPLED` | 9.000 bài mở rộng | Lô 500 bài đã qua validator và AI-05; bốc ngẫu nhiên 50 bài (10%, seed ghi lại); ≤ 1 lỗi thì duyệt lô, > 1 lỗi thì trả cả lô về sửa và bốc lại | Thư viện chung; UI người lớn ghi "Duyệt theo lô" |
| `DRAFT` / `VALIDATED` | — | Chưa duyệt | **Không** tạo phiên được |

- Lỗi tính khi có một trong các lỗi sau: sai chính tả/dấu; đáp án sai; minh họa sai nghĩa; giọng mẫu sai/khó nghe; nội dung không hợp tuổi.
- Đây là quyết định kiểm soát chất lượng, không phải bảo đảm tuyệt đối. Báo cáo phải ghi rõ tỷ lệ lỗi mẫu.
- Người dùng không có reviewer độc lập (theo quyết định trước), nên nhãn duyệt ghi "người thực hiện đồ án duyệt". Khuyến nghị nhờ giáo viên hoặc chuyên viên xem 1.000 bài lõi nếu có thể.

## 7. Giọng mẫu TTS
- VieNeu-TTS, giọng có sẵn; mặc định một giọng miền Bắc, thêm giọng miền Nam nếu model có (**cần xác minh**).
- Định dạng Opus/OGG 24 kbps mono. Ước tính trung bình 1,5 s/bài, khoảng 5 KB/bài; 10.000 bài × 2 giọng khoảng 100–400 MB tùy độ dài. Đo thật rồi ghi evidence.
- Thời gian sinh: đo trên 100 bài trước, ngoại suy, chạy theo lô khi ASR rảnh.
- **Audio không commit vào git** (prepush chặn đuôi audio). Lưu ở storage riêng (MinIO/S3 local), commit manifest JSONL gồm `slug`, `voice`, `sha256`, `durationMs`.
- Script sinh phải chạy lại được và cho cùng hash khi cùng seed/version (nếu model tất định; nếu không, ghi rõ).

## 8. Validator tất định (unit test, có property-based test)
1. NFC; không ký tự điều khiển; không khoảng trắng thừa.
2. Mọi âm tiết là âm tiết tiếng Việt hợp lệ (bộ phân tích âm đầu + vần + thanh).
3. Có dấu thanh ở những âm tiết có thanh; không chấp nhận bản bỏ dấu làm đáp án ("meo" ≠ "mèo").
4. Độ dài theo nhóm tuổi (§2).
5. Danh sách chặn: bạo lực, đáng sợ, người lớn, tên thương hiệu, tên người thật, từ lóng thô tục.
6. Trùng lặp sau chuẩn hóa (giữ dấu) trong cùng contentUnit + mode.
7. PICTURE_NAMING phải có `illustrationRef`; CHOICE_SPEAK phải có 2–3 lựa chọn khác chủ đề con hoặc khác âm đầu.
8. `modelAudio` có độ dài 0.4–15 s (khớp R-05).
9. Có `licenseId` và `source`.

**Golden test cho bộ phân tích âm tiết** (ví dụ): "nghiêng" → âm đầu `ngh`, vần `iêng`, thanh ngang; "quả" → `qu`, `a`, hỏi; "giường" → `gi`, `ương`, huyền; "ạ" → âm đầu rỗng, `a`, nặng.

## 9. Nạp vào hệ thống
- Lệnh đề xuất: `npm run content:validate -- --pack <id>`, `npm run content:import -- --pack <id> [--dry-run]`.
- Import upsert theo `slug` + `version`. **Không xóa** bài cũ; bài bị loại thì đặt `enabled=false`. Phiên cũ giữ snapshot (R-03).
- Chạy trên DB test trước, sau đó DB local. Không `migrate reset`.
- Ghi evidence: số bài theo tầng, số lỗi validator, thời gian import, kết quả truy vấn hiệu năng.

## 10. Kiểm thử
| Kiểm thử | Tiêu chí |
|---|---|
| Validator + bộ phân tích âm tiết | Golden + property-based (giữ dấu, NFC idempotent) |
| Import idempotent | Chạy 2 lần → không tạo trùng, không đổi snapshot phiên cũ |
| Phân trang và lọc | Cursor ổn định khi có bài mới; lọc kết hợp đúng |
| Hiệu năng | 10.000 bài: `GET /exercises` P95 < 500 ms (mục tiêu đề cương §10) trên máy ghi rõ cấu hình |
| Recommendation | Với ≥ 1.000 bài, ứng viên không phụ thuộc thứ tự UUID |
| Quyền | Trẻ/guardian chỉ thấy bài đã duyệt; admin duyệt không truy cập dữ liệu trẻ |
| UI | Danh sách 10.000 cuộn mượt (web phân trang, mobile FlatList); tìm kiếm có debounce |

Loại bằng chứng: validator và import là unit/integration; TTS và AI là real-model smoke. Không gọi là child-data benchmark.
