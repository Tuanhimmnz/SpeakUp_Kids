# ADR 0003: Runtime Windows tách biệt để kiểm chứng G1

Status: accepted cho kiểm thử local với fixture người lớn, 2026-10-12. Không đổi đích Docker Compose của ADR 0001.

## Bối cảnh và quyết định

Docker Linux engine không có named pipe. AlmaLinux-10, Ubuntu-20.04 và Ubuntu-22.04 báo thiếu VHDX. Không reset, unregister hay sửa ổ đĩa người dùng. Một profile portable trong `.local/portable` chạy PostgreSQL thật, Redis thật và S3Proxy thật trên loopback, dùng nguyên API/worker/speech và `.env` hiện có. Đây không phải Redis/DB giả, nhưng không thay bằng chứng chạy Compose.

Không cài Windows service, không thay PATH hệ thống, không mở cổng LAN, không gửi audio ra cloud. Dừng đúng process/cluster do script tạo. Có owner marker; từ chối reuse cluster không có marker hoặc cổng đã có service khác. Không dùng profile này cho dữ liệu trẻ/pilot/production.

## Nguồn và tính toàn vẹn

- PostgreSQL Windows binaries do trang chính thức dẫn tới EDB: https://www.postgresql.org/download/windows/ và https://www.enterprisedb.com/download-postgresql-binaries . Endpoint fileid=1260616 chuyển tới build `17.11-5`, không suy đoán tên file từ version. Bản `-1` tải thử bị loại; không thực thi. Bản `-5` đối chiếu multipart ETag chính thức `6cb314b462a4f8976abec7c421c3f01e-46`; SHA256 trong script là local pin, KHÔNG gọi publisher-signed checksum.
- Redis Windows: https://github.com/redis-windows/redis-windows/releases/tag/7.4.11 . Cygwin port bên thứ ba, asset SHA256 do release API cung cấp. Không gọi đây là Redis Windows được upstream hỗ trợ.
- S3Proxy: https://github.com/gaul/s3proxy/releases/tag/s3proxy-4.1.1 . Asset SHA256 từ release API; bản 4.1.1 giữ nguyên adapter đã chốt.
- Manifest hash cụ thể và giới hạn ở `docs/evidence/portable-runtime.json`; credentials/config/data chỉ trong `.local`, không vào manifest.

Quan sát nguồn ngày 2026-10-12. Revalidate khi URL/build/digest đổi. Không tự đổi checksum để chấp nhận download lệch. Runtime portable PASS chỉ chứng minh profile đã chạy; G1-01 Compose còn BLOCKED nếu Docker chưa hoạt động.
