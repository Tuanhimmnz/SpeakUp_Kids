# Báo cáo và chuyên viên local

Checkpoint 14/10/2026. Màn hình /workspace dùng API và PostgreSQL thật, không dashboard giả. Chỉ dùng hồ sơ tổng hợp/người lớn có quyền trong demo. Review hiện là transcript/mục tiêu, không đánh giá chất lượng phát âm và chưa có nghe lại audio.

## Tài khoản và assignment

1. Chạy infra/API/web theo README; mở http://localhost:3000/workspace. Không đổi thành 127.0.0.1 khi WEB_ORIGIN còn localhost.
2. Người giám hộ đăng ký ở màn hình luyện tập, tạo hồ sơ và cấp consent. Tạo tài khoản local riêng cho chuyên viên; không dùng tài khoản đang có hồ sơ guardian.
3. Người quản trị chạy rõ lệnh sau từ root, thay email bằng tài khoản đã đăng ký. CLI không ghi password/token hoặc email vào output; public registration luôn là PARENT.

```powershell
npm run admin:role -- --email specialist@example.test --role SPECIALIST --confirm-local-role-change
```

4. Chuyên viên đăng nhập /workspace, lấy mã tài khoản hiển thị và trao trực tiếp cho guardian. Guardian đăng nhập cùng màn hình, chọn hồ sơ, điền mã và cấp quyền. Không có tìm kiếm danh bạ người dùng công khai hoặc specialist tự thêm assignment.
5. Chuyên viên tải lại danh sách; chỉ thấy hồ sơ consent active được assign. Guardian gỡ quyền thì các read/write tiếp theo bị từ chối; UI xóa report/editor khi server từ chối. Rút consent tắt tất cả assignment; regrant không tự cấp lại.

## Báo cáo

Mặc định 14 ngày local gồm ngày hiện tại, từ 00:00 ngày đầu đến trước 00:00 ngày kế tiếp. Có thể chọn cặp ngày tối đa 31 ngày và timezone. Dữ liệu thuộc phiên bắt đầu trong khoảng, attempt trước cuối khoảng, cùng consent epoch. Report ghi startUtc/endUtc để đối chiếu ngày DST 23/25 giờ.

Khớp nội dung, first eligible attempt và retry có tử/mẫu số. Technical reject/failed/pending và NEEDS_REVIEW không là trẻ nói sai. Mẫu số 0 trả null. Không trộn content version. Rule practice chưa hiệu chuẩn, chỉ xét cửa sổ 14 ngày; thiếu 5 observation/3 phiên trả INSUFFICIENT_DATA. Chưa có lịch, adherence=null.

Android 0.3.0 dành cho PARENT, đọc cùng /report cho nhật ký. Chuyên viên dùng web /workspace; Android không giả lập các nút guardian cho specialist.

## Review

Chọn lượt COMPLETED, mở lịch sử, xem transcript/mục tiêu và automatic evaluation. Chuyên viên được assign có thể thêm TARGET_MATCHED/NOT_MATCHED/NEEDS_REVIEW và lý do 10–500 ký tự. Chỉ review âm thanh chất lượng hợp lệ; không biến lỗi kỹ thuật thành đánh giá trẻ. Không nhập tên trẻ, định danh hoặc thông tin riêng vào lý do.

PUT /attempts/:id/reviews/:revision dùng số tiếp theo, tối đa 100 revisions. Replay cùng actor/payload trả cùng ID; khác payload/cạnh tranh trả REVIEW_CONFLICT409. Không tự retry với số mới sau conflict; tải lại và đọc trước. Automatic evaluation không thay đổi. Mất response: đọc lại lịch sử trước khi quyết định tiếp.

Giới hạn quan trọng: không có protected audio playback; quyết định từ transcript chỉ là metadata review. Không dùng demo để kết luận phát âm, xác nhận nghe hoặc chứng minh clinical accuracy. Báo cáo cũ có thể đổi khi review hiện hành đổi, không phải historical as-of.

## Tái lập kiểm thử

Dừng worker thật khi chạy fake-provider suites, nhưng giữ API/infra. Chúng tự tạo và xóa hồ sơ tổng hợp; không chạy trên DB có dữ liệu thật.

```powershell
npm run test:specialist
npx tsx --tsconfig apps/api/tsconfig.json scripts/workspace-smoke.ts
npm test
```

Evidence specialist-review.json là HTTP/DB/storage thật và provider giả; workspace-web.json là Chromium/portal thật. Không dùng chúng làm accuracy benchmark. Không đưa .env, cache hoặc database vào gói chia sẻ.
