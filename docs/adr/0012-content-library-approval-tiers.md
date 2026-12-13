# 0012. Tầng duyệt nội dung (`REVIEWED` / `SAMPLED`) cho thư viện tối thiểu 10.000 bài luyện

- **Trạng thái**: Đã chấp nhận (Accepted — theo quyết định D-19 ngày 23/10/2026)
- **Ngày**: `2026-10-23`
- **Liên kết**: [content-library-10k.md](../plan/content-library-10k.md), [gap-analysis.md](../proposal/gap-analysis.md)

---

## 1. Bối cảnh

Theo quyết định **D-19**, hệ thống mở rộng quy mô thư viện lên tối thiểu **10.000 bài luyện tiếng Việt** thuộc 30 chủ đề (`WORD` 5.000, `PHRASE` 3.500, `SENTENCE` 1.500), phục vụ các chế độ `LISTEN_REPEAT`, `PICTURE_NAMING` và `CHOICE_SPEAK`. Để vừa đảm bảo quy tắc `R-03`/`R-12` (chỉ bài đã kiểm duyệt, có bản quyền rõ ràng và âm tiết hợp lệ mới hiển thị cho trẻ), vừa khả thi trong quỹ thời gian đồ án, cần định nghĩa rõ các tầng duyệt nội dung và cơ chế phân trang/gợi ý ở quy mô 10.000 bài.

---

## 2. Quyết định

1. **Bốn trạng thái tầng duyệt (`approvalTier`)**:
   - `DRAFT`: Bản nháp mới tạo hoặc do AI gợi ý, chưa qua bộ kiểm tra tất định. Không hiển thị cho trẻ.
   - `VALIDATED`: Đã vượt qua 100% bộ kiểm tra tất định (`syllable analyzer`, chuẩn hóa NFC, giữ dấu thanh, kiểm tra độ dài theo nhóm tuổi, danh sách từ chặn, kiểm tra `licenseId` và `source`). Chưa hiển thị cho trẻ.
   - `REVIEWED` (**Lõi ≥ 1.000 bài**): Được người thực hiện đồ án / quản trị viên nội dung rà soát 100% từng mục (văn bản mục tiêu, đáp án chấp nhận, minh họa, giọng mẫu). Được dùng ở mọi nơi, bao gồm cả kịch bản demo bảo vệ.
   - `SAMPLED` (**Mở rộng ≥ 9.000 bài**): Chia thành các lô 500 bài đã đạt `VALIDATED` và qua bước gắn cờ an toàn `AI-05`; mỗi lô được bốc mẫu ngẫu nhiên có hạt giống (`seed`) cố định 10% (50 bài/lô) để kiểm tra. Nếu số lỗi mẫu `<= 1`, cả lô được chuyển sang `SAMPLED`; nếu `> 1`, cả lô bị trả về sửa.
2. **Hàng rào hiển thị và tạo phiên cho trẻ**:
   - Chỉ các bài có `approved = true`, `enabled = true` và `approvalTier IN ('REVIEWED', 'SAMPLED')` mới được trả về cho phụ huynh/trẻ và được phép tạo phiên luyện tập.
   - Giao diện người lớn hiển thị rõ nhãn tầng duyệt (`"Đã duyệt 100%"` hoặc `"Duyệt theo lô"`).
3. **Phân trang Cursor và Chọn ứng viên gợi ý ở quy mô 10.000 bài**:
   - `GET /v1/exercises` hỗ trợ phân trang cursor (`limit <= 50`, `cursor`, bộ lọc theo `topic`, `contentUnit`, `interactionMode`, `ageBand`, `syllableCount`, `tone`, `initial`, `approvalTier`, `q`) với mục tiêu độ trễ `P95 < 500 ms`.
   - Thuật toán `recommendation-v1` lọc ứng viên theo kế hoạch (`PracticePlan`), nhóm tuổi, chế độ tương tác và tầng duyệt (`REVIEWED` ưu tiên trước `SAMPLED`), loại bỏ giới hạn cắt cứng 201 UUID đầu tiên.
