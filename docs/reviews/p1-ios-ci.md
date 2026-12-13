# Rà soát Giai đoạn P1 — iOS Unsigned CI & Sideloadly Runbook (`G3-03`)

- **Ngày thực hiện**: `2026-10-23`
- **Phạm vi**: `G3-03` (P1 — Xây dựng đường ống GitHub Actions tạo `.ipa` chưa ký trên `macos-15`, sổ tay vận hành Sideloadly + iPhone thật, và chuẩn hóa kiểm tra đường dẫn file ghi âm iOS/Android).
- **Hình thức rà soát**: Tự rà soát tuần tự (Sequential Self-Review) kết hợp nghiên cứu mã nguồn native `expo-audio` / `expo-file-system`.

---

## 1. Checklist rà soát P1 (`G3-03`)

| Hạng mục kiểm tra | Trạng thái | Bằng chứng |
|---|---|---|
| Tài liệu nghiên cứu tương thích Expo SDK 57 / RN 0.86 / Xcode 16 trên `macos-15` | **PASS** | [ios-ci.md](../research/ios-ci.md) |
| ADR ghi nhận quyết định kết nối mạng LAN iPhone ↔ Windows Backend | **PASS** | [0007-github-private-ios-ci.md](../adr/0007-github-private-ios-ci.md), [0008-ios-lan-networking.md](../adr/0008-ios-lan-networking.md) |
| Workflow `.github/workflows/ios-unsigned.yml` chỉ chạy `workflow_dispatch`, kiểm tra `api_base` không phải `localhost`/`127.0.0.1`, đóng gói `.ipa` + `.sha256` | **PASS** | `/.github/workflows/ios-unsigned.yml` |
| Config plugin `withLocalPrivacy.cjs` cưỡng chế `NSAllowsArbitraryLoads: false`, xóa `UIBackgroundModes`, xóa iCloud/associated-domains entitlements và kiểm tra `EXPO_PUBLIC_API_BASE_URL` lúc build | **PASS** | `apps/mobile/plugins/withLocalPrivacy.cjs` & `apps/mobile/src/plugin-privacy.test.ts` |
| Hỗ trợ đường dẫn cache ghi âm của cả iOS (`ExpoAudio/recording-*.m4a` + chuẩn hóa symlink `/private/var`) và Android (`Audio/recording-*.m4a`), chặn path traversal `..` | **PASS** | `apps/mobile/src/recording-uri.ts` & `apps/mobile/src/recording-uri.test.ts` |
| Sổ tay vận hành iOS + Sideloadly + Developer Mode + checklist thiết bị thật | **PASS** | [ios-runbook.md](../ios-runbook.md) |
| `npm run test:mobile`, `npm run typecheck:mobile`, `npm run lint --workspace @speakup/mobile`, `npm run validate:docs` | **PASS** | 20/20 bài kiểm thử mobile PASS; `typecheck:mobile` & `lint` `exitCode: 0` |

---

## 2. Trạng thái trung thực của `G3-03`

- **Đã hoàn thành (`PARTIAL` / sẵn sàng chạy CI & thiết bị)**:
  - Toàn bộ cấu hình mobile, plugin bảo mật iOS (`Info.plist`, `Entitlements`), bộ kiểm tra URI ghi âm iOS/Android, workflow `.github/workflows/ios-unsigned.yml` và sổ tay [ios-runbook.md](../ios-runbook.md) đã hoàn tất và vượt qua toàn bộ unit test / typecheck / lint cục bộ.
- **Phần phụ thuộc người dùng (`BLOCKED` chờ remote GitHub & iPhone vật lý)**:
  - Chạy thực tế workflow `.github/workflows/ios-unsigned.yml` trên GitHub Actions cần người dùng cung cấp và push lên repo GitHub **private**.
  - Kiểm thử mic vật lý, cuộc gọi, Siri, AirPods và Sideloadly trên iPhone thật cần người dùng cắm iPhone vào máy tính Windows theo đúng hướng dẫn trong [ios-runbook.md](../ios-runbook.md).
