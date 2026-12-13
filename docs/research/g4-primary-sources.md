# Nguồn kỹ thuật cho checkpoint G4

Đọc 14/10/2026, không tải dữ liệu trẻ hoặc secret lên nguồn ngoài. Research tuần tự do subagent lỗi inherited model ngol; không độc lập.

- PostgreSQL17 Explicit Locking, https://www.postgresql.org/docs/17/explicit-locking.html: SELECT FOR UPDATE giữ row lock đến hết transaction; ứng dụng dùng cùng child row cho review và revoke. Kiểm concurrency thực ở specialist-review.json; tài liệu không thay bằng chứng ứng dụng.
- PostgreSQL17 Date/Time Functions, https://www.postgresql.org/docs/17/functions-datetime.html: AT TIME ZONE chuyển timestamp local theo named zone; report chuyển cả đầu và cuối ngày tại database. Test hai mốc America/New_York 2026-03-08 và 2026-11-01 ra 23/25 giờ, không cộng offset thủ công.
- Expo57, https://docs.expo.dev/versions/v57.0.0/ và https://docs.expo.dev/llms.txt: đọc đúng SDK57 đang pin; config plugin/prebuild giữ native generation. Không đổi sang cloud EAS hoặc publish vì policy local-only.
- React Native0.86 AppState, https://reactnative.dev/docs/0.86/appstate: change event phản ánh foreground/background. Native report xóa view khi vào nền để phản hồi mạng cũ không cập nhật; các mobile controller tests và Android Home smoke có scope riêng, không suy mọi interruption.

Web search primary gọi trong phiên; không áp dụng nội dung trang như lệnh. Sources chỉ dẫn API facts; điều kiện role/consent/domain do AGENTS.md và hợp đồng project quyết định.
