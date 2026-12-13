# Triển khai VPS 160.250.133.168 — 04/12/2026 (commit nguồn `d5e3c53` + hotfix Docker path)

> [!IMPORTANT]
> VPS dùng chung: `nginx :80` + `tg-relay` (uvicorn `127.0.0.1:8000`) là dịch vụ khác, **không bị đụng tới**.
> SpeakUp chạy cô lập trong Docker project `speakup` (mạng `speakup_internal`, volume tiền tố `speakup_`),
> chỉ mở công khai `443/tcp` qua Caddy riêng (chế độ `https-only`, chứng chỉ Let's Encrypt qua TLS-ALPN, không chiếm cổng 80).

## 1. Địa chỉ truy cập

- Web: https://speakup.160-250-133-168.sslip.io (`/`, `/library`, `/voice-lab`, `/defense-demo`, `/about`, `/workspace/guardian`, `/workspace/admin`)
- API: `https://speakup.160-250-133-168.sslip.io/v1/health`, `/voice-lab/ready`
- Chứng chỉ: Let's Encrypt `YE2`, hết hạn `03/03/2027` (Caddy tự gia hạn).

## 2. Lỗi phát hiện khi rà soát và cách sửa

| Lỗi | Nguyên nhân | Sửa |
|---|---|---|
| `speakup-speech-1` và `speakup-ai-1` khởi động lại liên tục (`Restarting (1)`) | Trong image Docker, mã nằm ở `/app/app.py`, nên `Path(__file__).parents[2]` ném `IndexError: 2` ngay lúc import | Thêm `_resolve_repo_root()` (lấy `parents[2]` khi chạy trong repo, rơi về `/app` trong container) ở `services/speech/app.py`, `services/ai/onnx_llm.py`, `services/ai/gemini_provider.py`; `63/63` test speech + `25/25` test AI vẫn đạt |
| Giới hạn RAM chỉ nằm ngoài repo (`/opt/speakup/deploy-20261203/`) | Override tạm thời | Đưa vào repo: [docker-compose.resources.yml](../../infra/vps/docker-compose.resources.yml) |
| VPS không có swap (3,8 GiB RAM) | Nguy cơ OOM-killer giết nhầm dịch vụ khác | Thêm `/swapfile-speakup` 2 GiB, `vm.swappiness=10` (chỉ là lưới an toàn) |

## 3. Ngân sách RAM / CPU (đo thực tế sau triển khai)

Máy: 2 vCPU Intel Xeon E5-2696 v4 (Broadwell, có AVX2/FMA, không có AVX-512/VNNI), RAM 3.916 MiB, disk 50 GB (dùng 25%).

| Container | Trần `mem_limit` | Đo lúc rảnh | Đo khi nhận dạng giọng nói |
|---|---|---|---|
| speech (`phowhisper-base-vi-5stage-v4`, int8, 2 luồng, `cpus: 1.5`) | 896 MiB | 218 MiB | 229 MiB |
| ai (Brain 6 đầu, LLM tắt, `cpus: 0.5`) | 320 MiB | 83 MiB | 92 MiB |
| api | 512 MiB | 179 MiB | 191 MiB |
| worker | 384 MiB | 137 MiB | — |
| web (Next.js) | 384 MiB | 84 MiB | — |
| s3proxy (`-Xmx160m`) | 256 MiB | 124 MiB | — |
| postgres | 320 MiB | 71 MiB | — |
| caddy | 128 MiB | 49 MiB | — |
| redis | 128 MiB | 14 MiB | — |
| **Tổng SpeakUp** | **3.328 MiB (trần)** | **~957 MiB** | — |

- Toàn máy sau triển khai: `used 1.485 MiB`, `available 2.430 MiB`, swap dùng `0 B`.
- Tổng trần SpeakUp + ~450 MiB cho OS/dockerd/nginx/tg-relay vẫn dưới 3.916 MiB; mỗi container bị chặn ở trần riêng nên không thể ăn RAM của dịch vụ khác.

### Độ trễ nhận dạng (từ `curl` trên VPS qua HTTPS công khai, mẫu `ấm áp` 1,3 s)

| Hạn mức CPU speech | 3 lần đo (s) |
|---|---|
| `cpus: 1.5` (đang dùng) | 2,96 · 3,01 · 2,80 |
| `cpus: 2.0` (thử rồi trả lại) | 2,34 · 2,48 · 2,27 |

Giữ `1.5` để luôn chừa CPU cho dịch vụ khác; chênh khoảng 0,5 s. Độ trễ cao hơn máy phát triển (`~0,43 s`) vì CPU 2016 không có lệnh int8 VNNI.

## 4. Kết quả kiểm tra & đợt nâng cấp giao diện V34 (04/12/2026)

- 9/9 container `healthy`; 7 trang web + `/v1/health` + `/voice-lab/ready` + `/v1/exercises` đều `200`.
- Nhận dạng thật qua HTTPS: transcript `"ấm áp."`, `speechDetected = true`, `quality.code = OK`, `calibrated = false`.
- **Nâng cấp giao diện đồng bộ toàn hệ thống (đối chiếu chuẩn Duolingo ABC / Khan Academy Kids / Lingokids)**:
  - **Trang chủ khách (`/`)**: tinh gọn còn 1 thông điệp dễ hiểu cho phụ huynh, 1 nút hành động chính (`Bắt đầu cùng bé`) + 1 nút phụ (`Đăng nhập`), 3 lợi ích ngắn gọn, tách riêng khu đăng nhập phía dưới.
  - **Màn luyện nói của bé (`ChildPracticeView`) & phản hồi linh vật Chim Chích**: chữ từ vựng mục tiêu cỡ lớn (`clamp(2.5rem, 7vw, 4rem)`), tranh minh họa rõ, 1 nút thu âm tròn duy nhất làm trung tâm, ẩn chip email phụ huynh khỏi chế độ trẻ em, thanh tab đáy mobile 390px vừa khít không tràn ngang, Chim Chích đổi lời thoại theo 6 trạng thái và hiện nút `Bài tiếp theo` ngay khi hoàn thành lượt nói.
  - **Bản đồ Phiêu lưu 5 Đảo (`AdventureMapView`)**: chuyển sang đường đi gợn sóng có hiệu ứng nút nổi 3D (`--depth-3d-*`), huy hiệu tròn từng chặng, Chim Chích đậu tại chặng đang học và chỉ 1 nút `Chơi ngay` nổi bật trên mỗi trang.
  - **Không gian Phụ huynh & Admin CMS**: loại bỏ thuật ngữ kỹ thuật nội bộ (`epoch`, `progress-effective-v1`, cổng `:8001`/`:8002`, tên mã model thô), thu gọn bảng công thức vào mục `Chi tiết cách tính`.
  - **Kiểm chứng định lượng**: đạt `57/57` bài kiểm thử giao diện, `19/19` cổng `verify-checkpoint.mjs`, và **`10/10` cổng Chrome Layout Gates (`G-L1..G-L10`)** trên toàn bộ `85` mặt cắt (`maxOverflowPx = 0px`, `touchViolations = 0`, `minContrast = 5.22:1`).
- Dịch vụ khác: SHA-256 phản hồi `http://127.0.0.1/` trước/sau giống hệt (`37ec4665…b35d`), `nginx` và `tg-relay` vẫn `active`, cổng `:80`/`:8000` không đổi, không có sự kiện OOM.
- Sao lưu DB trước khi thay đổi: `/opt/speakup/backups/speakup-db-20261204-015411.sql.gz` (1,05 MB, `chmod 600`).

## 5. Việc còn lại cho chủ dự án

1. **Đổi mật khẩu root VPS** (mật khẩu đã được gửi qua kênh chat). Nên chuyển sang đăng nhập SSH bằng khóa.
2. OTP email chưa gửi thật: `/opt/speakup/.env` đang đặt `SMTP_PORT=1025` và `SMTP_PASS` rỗng. Muốn gửi OTP thật thì tự điền Gmail App Password trên VPS (xem [vps-runbook.md](vps-runbook.md) mục 2 và 8). Bản demo vẫn đăng nhập nhanh được qua `ALLOW_DEMO_SANDBOX_LOGIN=true`.
3. Lệnh compose chuẩn trên VPS:
   ```bash
   cd /opt/speakup
   docker compose -p speakup --env-file .env \
     -f infra/vps/docker-compose.prod.yml \
     -f infra/vps/docker-compose.https-only.yml \
     -f infra/vps/docker-compose.resources.yml --profile ai ps
   ```
