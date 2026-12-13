# Rà soát Giai đoạn P4 — Khả dụng Người lớn, Trợ năng & Ngôn ngữ Không phán xét (`G5-03`)

- **Ngày thực hiện**: `2026-10-23`
- **Phạm vi**: `G5-03` (Quy trình kiểm thử khả dụng với người lớn đóng vai Phụ huynh/Chuyên viên/Quản trị viên, kiểm tra điều hướng bàn phím, nhãn trợ năng tiếng Việt, kích thước vùng chạm và bộ lọc ngôn ngữ phản hồi không phán xét).
- **Hình thức rà soát**: Tự rà soát tuần tự (Sequential Self-Review) kèm kiểm thử tự động trên Chromium thật.

---

## 1. Checklist rà soát P4

| Hạng mục kiểm tra | Trạng thái | Bằng chứng |
|---|---|---|
| Giao thức kiểm thử khả dụng người lớn (`T1`–`T5`), phân định rõ với pilot trẻ em thật (`NOT_VERIFIED`) và thang đo SUS | **PASS** | [adult-usability-protocol.md](../quality/adult-usability-protocol.md) |
| Kiểm thử tự động 5 kịch bản vai trò người lớn (`T1`–`T5`) qua Playwright + Chromium thật (`1320x1000`, `reducedMotion: 'reduce'`) | **PASS** | [usability-a11y-smoke.ts](../../scripts/usability-a11y-smoke.ts), [usability-adult.json](../evidence/usability-adult.json) |
| 100% phần tử tương tác (`button`, `input`, `select`, `textarea`, `a[href]`) trên `/` và `/workspace` có nhãn tiếng Việt tiếp cận được (`unlabeledCount === 0`) | **PASS** | [usability-adult.json](../evidence/usability-adult.json) |
| Quét tự động từ ngữ bị cấm (không hiển thị `%` phát âm đúng, không tuyên bố chẩn đoán/điều trị, không báo trẻ nói sai khi lỗi kỹ thuật) | **PASS** | [usability-a11y-smoke.ts](../../scripts/usability-a11y-smoke.ts), [usability-adult.json](../evidence/usability-adult.json) |

---

## 2. Kết luận

- `G5-03` đạt trạng thái **`VERIFIED_LOCAL`** cho phạm vi kiểm thử khả dụng và trợ năng trên giao diện người lớn với dữ liệu tổng hợp.
- **Giới hạn trung thực**: Không thực hiện thử nghiệm trên trẻ em thật; pilot lâm sàng/trẻ em được giữ nguyên trạng thái `NOT_VERIFIED`.
