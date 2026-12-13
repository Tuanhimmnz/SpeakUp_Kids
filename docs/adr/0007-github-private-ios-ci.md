# GitHub private chỉ dùng cho source và build iOS không ký

Ngày 23/10/2026. Workspace Windows không có Xcode nên không build iOS tại chỗ. Người dùng đã cho phép tạo repo GitHub **private** do chính họ tạo và cấp quyền. Repo này chỉ dùng cho hai việc: lưu source và chạy workflow macOS build `.ipa` không ký. Sau đó người dùng tự cài app lên iPhone bằng Sideloadly, với Apple ID miễn phí của họ. Đây là ngoại lệ có phạm vi cho quy tắc "không commit/publish khi chưa có lệnh rõ ràng". Ngoại lệ không cho phép đổi visibility, publish store hay tạo repo khác.

Dữ liệu đi ra ngoài máy chỉ gồm source, tài liệu, evidence tổng hợp và checksum. Không đẩy `.env`, `.local`, `.cache`, `.venv`, audio dưới mọi định dạng, APK/IPA, keystore hay chứng chỉ ký. Không đẩy dữ liệu hoặc định danh trẻ. Workflow iOS không cần secret: build với `CODE_SIGNING_ALLOWED=NO`. Apple ID chỉ được nhập trên máy người dùng, agent không nhận. Trước mỗi lần push phải chạy `npm run check:prepush`. Script chặn theo đường dẫn, đuôi file, kích thước trên 50 MB, mẫu secret và giá trị secret của `.env` local, và chỉ in đường dẫn kèm tên rule.

Chi phí: repo private dùng quota phút miễn phí. Runner macOS bị tính hệ số 10, nên workflow chỉ chạy `workflow_dispatch` và phải có `timeout-minutes`. Người dùng giữ budget Actions ở mức $0. Trước khi tốn phút CI, phải chạy typecheck, lint, test mobile và `expo prebuild` local. Artifact `.ipa` có thời hạn ngắn và không phải bản phát hành.

Hệ quả: evidence iOS chỉ có giá trị khi CI thực sự chạy và app được cài lên thiết bị thật. Build xanh không chứng minh hành vi trên thiết bị. Cách iPhone kết nối tới backend trên PC (HTTPS LAN hoặc HTTP LAN) là một quyết định riêng, được ghi tại [ADR 0008](0008-ios-lan-networking.md). ADR này không mở cổng mạng nào.
