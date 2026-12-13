# Review 23/10/2026 23:55: VPS, GitHub và các phần còn thiếu

Người viết: phiên reviewer, lần này kiêm thực thi phần VPS theo yêu cầu người dùng. Đây là review tuần tự, **không phải review độc lập**.

## 1. Đã làm trong phiên này

| Việc | Kết quả | Bằng chứng |
|---|---|---|
| Tìm nguyên nhân bên kia không deploy được | VPS dùng chung: Caddy của `groupguard-vn` giữ cổng 80/443, `127.0.0.1:3000` đã bị `checklivenin` chiếm. Compose gốc sẽ tranh cổng và làm hỏng dịch vụ khác | `ss -ltnp`, `docker ps` trên VPS |
| Sửa cấu hình deploy | Thêm chế độ proxy chung: [docker-compose.shared-proxy.yml](../../infra/vps/docker-compose.shared-proxy.yml), [Caddyfile.shared-snippet](../../infra/vps/Caddyfile.shared-snippet), sửa [deploy.sh](../../scripts/vps/deploy.sh) và [healthcheck.sh](../../scripts/vps/healthcheck.sh), viết [vps-runbook §1.4](../ops/vps-runbook.md) | commit `dc032f6` |
| Deploy | `https://speakup.160-30-136-28.sslip.io`: build, migrate, 6 container healthy, `/v1/health` qua HTTPS trả `ok`, web trả 200. Sau khi reload, các site khác trên VPS vẫn trả 200/30x | [vps-deploy-2026-10-23.json](../evidence/vps-deploy-2026-10-23.json) |
| Nạp thư viện 10k | 10.000 bài ở trạng thái `VALIDATED`, **chưa duyệt**. Chỉ 1 bài được duyệt | như trên |
| Push GitHub | `check:prepush` PASS. `git push -u origin main` đang chờ người dùng đăng nhập GitHub trong cửa sổ Git Credential Manager | — |

## 2. Những gì bên thực thi chưa làm hoặc làm thiếu

| # | Mức | Vị trí | Vấn đề | Cách sửa |
|---|---|---|---|---|
| R-01 | P0 | `apps/mobile/src/components/speech-games-ui.tsx` | **Game mobile chưa gắn vào app.** Không màn hình nào import `MobileSpeechGamesHub`. Component không dùng `expo-audio` metering, không gọi API `game-content` hay `game-sessions`. Báo cáo ghi G9-06 `VERIFIED_LOCAL` là **sai** | Gắn vào điều hướng của app, nối API, dùng `useAudioRecorder` metering hoặc ẩn chế độ B. Chạy trên emulator Android và chụp màn hình. Hạ G9-06 về `PARTIAL` cho đến khi xong |
| R-02 | P0 | Dữ liệu bài | Chỉ **1 bài được duyệt**. Luyện tập gần như trống; game cần ≥ 5 bài nên sẽ hiện "Chưa đủ bài" | Người thật duyệt một gói nhỏ (ví dụ 30–50 bài) trong Content Studio. Không tự đánh dấu duyệt bằng script |
| R-03 | P1 | `/opt/speakup/.env` | Chưa có `SMTP_PASS` nên OTP email chưa chạy thật. Chưa có `ADMIN_BOOTSTRAP_PASSWORD` nên chưa có tài khoản admin | Người dùng tự điền trên VPS (§3), rồi chạy `deploy.sh` |
| R-04 | P1 | GitHub | Repo chưa từng được push (`origin/main` không tồn tại) | Người dùng hoàn tất đăng nhập GCM. Sau đó push thêm commit của phiên này |
| R-05 | P2 | VPS | Chưa có deploy key nên lần cập nhật sau phải chép bằng `git archive` + `scp` | Làm theo runbook §1.2 sau khi repo đã có trên GitHub |
| R-06 | P2 | `apps/web/app/components/speech-games.tsx` (1.462 dòng) | File quá dài, khó giải thích khi bảo vệ | Tách hub, màn chơi, thanh xác nhận và báo cáo thành các file riêng (không đổi hành vi) |
| R-07 | P2 | Speech/AI | Container `speech` chưa bật (RAM VPS 3,8 GB dùng chung). Luồng luyện tập có ASR trên demo sẽ không có transcript | Chấp nhận cho demo, hoặc bật `ENABLE_SPEECH_PROFILE=1` sau khi đo RAM |
| R-08 | P2 | Bằng chứng | `project-status`/`handoff` ghi G9-05…G9-08 `VERIFIED_LOCAL` gộp chung web và mobile | Tách riêng trạng thái web và mobile |

Đã xác minh: trang công khai có banner "không nhập dữ liệu trẻ thật" (tải HTML qua HTTPS).

Cần xác minh:
- Một tiến trình `git ls-remote` cũ (không do phiên này chạy) cũng đang chờ GCM. Không dừng hộ; người dùng có thể đóng cửa sổ đó.

## 3. Việc người dùng cần làm

1. Đăng nhập GitHub trong cửa sổ Git Credential Manager đang mở.
2. Trên terminal SSH đang mở:
   ```bash
   nano /opt/speakup/.env      # điền SMTP_PASS=<App Password 16 ký tự> và ADMIN_BOOTSTRAP_PASSWORD=<mật khẩu mới>
   cd /opt/speakup && bash scripts/vps/deploy.sh
   nano /opt/speakup/.env      # xóa giá trị ADMIN_BOOTSTRAP_PASSWORD sau khi deploy xong
   ```
   **Không dán hai giá trị này vào chat.** Nên đặt mật khẩu admin mới, khác mật khẩu đã gửi trong chat trước đó.
3. Mở `https://speakup.160-30-136-28.sslip.io`, đăng ký thử bằng email người lớn và kiểm tra OTP về hộp thư.

## 4. Cập nhật 24/10/2026 00:22

| Việc | Kết quả |
|---|---|
| Nguyên nhân "không thấy email" | Trang chủ `/` dùng form mật khẩu cũ (`/auth/register`, `/auth/login`): tạo tài khoản không qua OTP, và admin đăng nhập không cần 2FA. Ngoài ra `SMTP_PASS` vẫn trống |
| Sửa | Trang chủ dùng [adult-auth-panel.tsx](../../apps/web/app/components/adult-auth-panel.tsx) (đăng nhập/đăng ký bằng mật khẩu + OTP email, lỗi hiện bằng tiếng Việt). Trên VPS đặt `LEGACY_PASSWORD_AUTH=false`: endpoint cũ trả `403 OTP_REQUIRED` (đã kiểm qua HTTPS). Có test `legacy-auth-gate.test.ts` |
| Rate limit sau proxy | Thêm `TRUST_PROXY=1` để Express lấy IP thật thay cho IP của Caddy. Trước đó mọi người dùng chung một hạn mức 15 request/phút |
| Nhập bí mật | [set-secrets.sh](../../scripts/vps/set-secrets.sh): nhập App Password và mật khẩu admin bằng ô ẩn. Script kiểm tra đăng nhập SMTP. Mật khẩu admin không ghi xuống đĩa |
| Deploy | commit `d128bbf` chạy trên VPS, 6 container healthy |
| Giao diện | Prompt nâng cấp: [prompt-ui-redesign.md](../agents/prompt-ui-redesign.md) |
| Còn lại | `test:web:layout`/`workspace-smoke` có thể còn gọi form cũ ở `/`; chưa chạy lại (cần xác minh) |
