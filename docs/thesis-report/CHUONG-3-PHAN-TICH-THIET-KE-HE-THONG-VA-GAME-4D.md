# CHƯƠNG 3: PHÂN TÍCH VÀ THIẾT KẾ HỆ THỐNG

Từ cơ sở ngữ âm học tiếng Việt và các mô hình đánh giá phát âm đã trình bày tại [Chương 2](./CHUONG-2-CO-SO-LY-THUYET-NGU-AM-VA-PHOWHISPER.md), chương này thực hiện phân tích yêu cầu chức năng, yêu cầu phi chức năng gắn với khung pháp lý bảo vệ dữ liệu trẻ em tại Việt Nam, mô hình hóa hệ thống theo hướng đối tượng bằng bộ biểu đồ UML (biểu đồ ca sử dụng, biểu đồ hoạt động, biểu đồ tuần tự và máy trạng thái), sau đó đặc tả thiết kế kiến trúc Monorepo bốn tầng, thiết kế cơ sở dữ liệu quan hệ 27 bảng Prisma và thiết kế giao diện hai bề mặt Trẻ em – Người lớn.

---

## 3.1. Phân Tích Yêu Cầu Hệ Thống

### 3.1.1. Phân tích tác nhân, mô hình phân quyền RBAC và yêu cầu chức năng

Hệ thống **SpeakUp Kids** phục vụ quá trình phối hợp giữa gia đình, người hỗ trợ chuyên môn và bộ phận quản trị học liệu. Trong tầng bảo mật `apps/api/src/security.ts`, mô hình kiểm soát truy cập dựa trên vai trò (RBAC) định nghĩa đầy đủ **7 mã vai trò hợp đồng** (`PARENT`, `CO_GUARDIAN`, `SPECIALIST`, `SUPERVISOR`, `CONTENT_EDITOR`, `AUDITOR`, `ADMIN` cùng bảng ánh xạ bí danh tương thích ngược `ROLE_ALIASES`) gắn với 13 quyền thao tác hạt mịn (`PermissionName`). Trên giao diện ứng dụng, các vai trò này được tổ chức mạch lạc thành bề mặt luyện tập của Trẻ em (mở trong ngữ cảnh hồ sơ do phụ huynh giám sát) và **3 không gian làm việc người lớn** (Bảng 3.1):

| Nhóm tác nhân / Không gian | Mã vai trò trong `security.ts` | Tập quyền hạn cốt lõi (`PermissionName`) | Nhiệm vụ chức năng và ranh giới dữ liệu |
|---|---|---|---|
| **Trẻ em (Bề mặt thực hành)** | Ngữ cảnh con dưới phiên `PARENT` (`?view=child`) | Chỉ thực thi trong phạm vi hồ sơ đã có `consentActive = true` (và `assentGrantedAt` với trẻ 7–8 tuổi) | Nghe giọng mẫu chuẩn (`1,0×` / `0,8×`), soi gương khẩu hình cục bộ trên RAM, thực hiện lộ trình `/hoc`, tham gia 5 trò chơi giọng nói và mở sổ nhãn dán. Không tự tạo tài khoản, không xem điểm số thô hay văn bản chép lời. |
| **Không gian Phụ huynh & Gia đình** (`/phu-huynh`, `/workspace/guardian`) | `PARENT`, `CO_GUARDIAN` | `CHILD_READ_OWNED`, `CHILD_WRITE_OWNED`, `CHILD_DELETE_OWNED` (chủ hồ sơ) | Tạo và cập nhật hồ sơ con, cấp hoặc thu hồi đồng ý thu âm tức thời, phân công hoặc hủy phân công chuyên viên, ghim 1–3 nhóm âm trọng tâm, nghe lại lượt thu chưa rõ ở tốc độ `0,8×`, xem báo cáo tiến bộ, in phiếu tuần khổ A4 và xuất/xóa hồ sơ. |
| **Không gian Chuyên viên & Giáo viên** (`/workspace/specialist`) | `SPECIALIST`, `SUPERVISOR` | `CHILD_READ_ASSIGNED`, `CHILD_REVIEW_ASSIGNED`, `CHILD_PLAN_ASSIGNED`, `SPECIALIST_SUPERVISE` | Chỉ truy cập được các hồ sơ trẻ đang có bản ghi `SpecialistAssignment` trạng thái `ACTIVE` do phụ huynh cấp; xây dựng kế hoạch bài luyện 10 nhóm âm (`PracticePlanRevision`), nghe lại bản thu qua luồng ủy quyền và lưu nhận xét hiệu đính (`ReviewRevision`). Mất quyền truy cập ngay lập tức khi phụ huynh thu hồi phân công. |
| **Không gian Quản trị, Biên tập & Kiểm toán** (`/workspace/admin`, `/quan-tri/thu-mau`) | `CONTENT_EDITOR`, `AUDITOR`, `ADMIN` | `CONTENT_EDIT`, `CONTENT_APPROVE`, `ACCOUNT_ADMIN`, `CHILD_ADMIN_ALL`, `AUDIT_READ_SYSTEM`, `OPS_METRICS_READ` | `CONTENT_EDITOR` biên soạn bài học 5 bậc và gửi chờ duyệt (không được đọc dữ liệu trẻ em); `AUDITOR` tra cứu nhật ký kiểm toán ẩn danh và chỉ số vận hành; `ADMIN` phê duyệt xuất bản học liệu, quản lý tài khoản, thu mẫu giọng ẩn danh trên `/quan-tri/thu-mau` và hỗ trợ hồ sơ có ghi vết kiểm toán bắt buộc (vẫn bị chặn phát âm thanh nếu `consentActive = false`). |

Từ nhu cầu của các nhóm tác nhân trên, hệ thống đáp ứng bốn nhóm yêu cầu chức năng chính:

1. **Nhóm chức năng quản lý tài khoản, hồ sơ trẻ và đồng thuận quyền riêng tư**: Đăng ký, đăng nhập xác thực hai lớp bằng mã OTP qua thư điện tử hoặc TOTP, khôi phục phiên an toàn qua cookie `HttpOnly`; quản lý hồ sơ trẻ theo hai dải tuổi (`4-6` và `7-8`), chế độ người học và phương ngữ gia đình; cấp/thu hồi đồng ý thu âm của người giám hộ, lưu đồng thuận của trẻ 7–8 tuổi, xuất dữ liệu JSON và xóa hồ sơ.
2. **Nhóm chức năng luyện nói tương tác và trò chơi giọng nói**: Trải nghiệm nghe – thử nhanh cho khách trên trang chủ và `/voice-lab`; lộ trình học hằng ngày `/hoc` tích hợp khởi động môi lưỡi, gương khẩu hình cục bộ, mặt cắt dọc thanh đạo 10 nhóm âm, phản hồi tô màu 3 phần âm tiết, nghe đối chiếu chậm `0,8×`, ôn tập từ chưa tròn và giỏ thẻ nhớ lâu 5 hộp Leitner; 5 trò chơi tương tác giọng nói (`G1`, `G2`, `G3`, `/mua-chu`, `/non-la-jump`) và kho học liệu `/library` hỗ trợ lọc chia sẻ URL cùng nghe đối âm `Mẫu – Đối`.
3. **Nhóm chức năng theo dõi tiến bộ, gợi ý bài học và phối hợp chuyên môn**: Tổng kết nhịp đồng hành 7 ngày và thẻ gợi ý 5 phút tối nay trên `/phu-huynh`; báo cáo tiến bộ 14 ngày hiển thị minh bạch tử số/mẫu số theo múi giờ `Asia/Ho_Chi_Minh`; xếp hạng gợi ý bài học cá nhân hóa có mã lý do; phân công chuyên viên, chỉnh sửa kế hoạch tuần có kiểm soát xung đột phiên bản (`409 PLAN_CONFLICT`) và ghi nhận xét hiệu đính nhiều phiên bản (`ReviewRevision`).
4. **Nhóm chức năng quản trị học liệu, kiểm toán và thu mẫu nghiên cứu**: Biên tập, tiền kiểm 9 quy tắc ngữ âm NFC, kiểm tra tệp WAV/SVG, duyệt hàng loạt học liệu 5 bậc bằng phím tắt `J/K/Space/X`; quản lý người dùng, xuất nhật ký kiểm toán sang CSV chống chèn công thức; thu mẫu giọng `16 kHz PCM WAV` ẩn danh trên 100 cặp tối thiểu kèm kiểm tra chất lượng tự động và xuất gói dữ liệu chia tách bất giao người đọc `60/20/20`.

### 3.1.2. Yêu cầu phi chức năng và tuân thủ pháp luật Việt Nam

Bên cạnh các yêu cầu nghiệp vụ, hệ thống được thiết kế để thỏa mãn các ràng buộc phi chức năng khắt khe về hiệu năng, khả năng truy cập và pháp lý:

- **Hiệu năng và độ trễ**: Suy luận chấm phát âm cấp âm vị trên CPU đạt trung vị dưới `50 ms` (`P50 = 29,87 ms` cho bài luyện chuẩn và `46,43 ms` cho trò chơi bắt từ rơi); truy vấn danh sách học liệu và lộ trình hằng ngày ở trạng thái ấm dưới `30 ms`; các sân khấu trò chơi Canvas 2D duy trì tốc độ 60 khung hình/giây và tôn trọng tùy chọn giảm chuyển động `prefers-reduced-motion`.
- **Khả năng truy cập và chuẩn giao diện**: Cỡ chữ văn bản thân bài từ `16px` trở lên (giao diện trẻ từ `18px` trở lên), độ tương phản màu đạt chuẩn WCAG 2.2 mức AA (`>= 4.5:1`), kích thước vùng chạm tối thiểu `48×48px`, hỗ trợ điều hướng bàn phím, nhãn đọc màn hình `WAI-ARIA` cho biểu đồ SVG và không vỡ bố cục khi phóng chữ `200%` hoặc trên màn hình di động hẹp `360×740`.
- **Độ tin cậy và an toàn bảo mật**: Chống gửi trùng lượt thu qua `Idempotency-Key`; kiểm tra chặt cấu trúc nhị phân `RIFF/WAVE` (bao gồm cả `WAVE_FORMAT_EXTENSIBLE` `0xFFFE`) và từ chối thẻ nhúng nguy hiểm trong SVG (`<script`, `<iframe`, `<object`, `<embed`, `data:text/html`); khóa tạm tài khoản sau 5 lần xác thực sai; làm sạch ký tự điều khiển tiêu đề SMTP và tự động che giấu `Cookie`, khóa bí mật, mã OTP, địa chỉ thư điện tử trong nhật ký hệ thống.

Bảng 3.2 tổng hợp thiết kế kỹ thuật tuân thủ **6 văn bản pháp luật Việt Nam** hiện hành, được kiểm chứng tự động qua công cụ `scripts/vn-law-audit.ts` (`10/10` tiêu chí áp dụng đạt `GREEN_PASS`):

| Mã kiểm toán | Văn bản pháp luật tham chiếu | Yêu cầu pháp lý cốt lõi | Cơ chế kỹ thuật cưỡng chế trong mã nguồn |
|---|---|---|---|
| **`VNL-PDP-01`** | Luật Bảo vệ dữ liệu cá nhân số `91/2025/QH15` (Điều 24) & Nghị định `356/2025/NĐ-CP` | Phân loại và bảo vệ đặc biệt dữ liệu cá nhân nhạy cảm của trẻ em | Định danh dữ liệu âm thanh trẻ em là `SENSITIVE_CHILD_PERSONAL_DATA`; công bố rõ mục đích hỗ trợ luyện tập phi thương mại trước khi thu thập. |
| **`VNL-PDP-02`** | Luật `91/2025/QH15` & Nghị định `356/2025/NĐ-CP` | Sự đồng ý của người giám hộ phải tự nguyện, chủ động, không tích chọn sẵn | Hộp kiểm đồng ý trên cả Web và Mobile khởi tạo cứng `false`; khóa toàn bộ API tạo phiên và tải âm thanh khi `consentActive = false`. |
| **`VNL-PDP-03`** | Luật Trẻ em số `102/2016/QH13` (Điều 21, Điều 54) & Luật `91/2025/QH15` | Trẻ em từ đủ 7 tuổi trở lên phải được hỏi ý kiến đồng thuận cùng cha mẹ | Yêu cầu bước xác nhận đồng thuận riêng đối với nhóm tuổi `7-8` (`PUT /v1/children/:id/assent`) trước khi mở thu âm. |
| **`VNL-PDP-04` & `05`** | Luật `91/2025/QH15` & Nghị định `356/2025/NĐ-CP` ([ADR-0009](../adr/0009-audit-retention-and-child-assent.md)) | Quyền rút lại đồng ý tức thời, giới hạn lưu trữ và quyền xuất/xóa dữ liệu | Thu hồi dưới khóa `SELECT ... FOR UPDATE` + tăng `dataEpoch`; chặn đọc và tự động xóa bản thu thô quá **30 ngày**; xuất JSON sạch và đối chiếu sổ cái xóa JSONL sau sao lưu. |
| **`VNL-CYB-01`..`03`** | Luật An ninh mạng số `24/2018/QH14` & `116/2025/QH15` | Cô lập dữ liệu nhạy cảm, kiểm soát truy cập và bảo mật nhật ký | Xử lý giọng nói trẻ em 100% nội bộ tại `127.0.0.1:8001` (`zeroThirdPartyCloudTransfer = true`), ghim `SHA-256` mô hình, lưu kiểm toán ẩn danh **90 ngày** và quét che log tự động. |
| **`VNL-DIG-01` & `ADS-01`** | Luật số `134/2025/QH15` & Luật Trẻ em `102/2016/QH13` | Minh bạch hệ thống tự động, không mạo danh y tế và cấm theo dõi quảng cáo trẻ em | Khóa `promptUsed = false`, tường lửa chặn dữ liệu trẻ em sang dịch vụ văn bản người lớn, công bố rào minh định phi lâm sàng trên `/about` và `0` mã theo dõi quảng cáo bên thứ ba. |

---

## 3.2. Mô Hình Hóa Hệ Thống Theo Hướng Đối Tượng (UML)

### 3.2.1. Biểu đồ ca sử dụng (Use Case) và đặc tả ca sử dụng cốt lõi

Sơ đồ dưới đây biểu diễn tổng thể các tác nhân và 10 nhóm ca sử dụng cốt lõi (`UC-01` đến `UC-10`) của nền tảng SpeakUp Kids:

```mermaid
flowchart LR
    CH["Tác nhân: Trẻ em (4-8 tuổi)"]
    PA["Tác nhân: Phụ huynh (PARENT)"]
    SP["Tác nhân: Chuyên viên (SPECIALIST)"]
    AD["Tác nhân: Quản trị & Biên tập (ADMIN / CONTENT_EDITOR)"]

    subgraph System["Biên hệ thống SpeakUp Kids"]
        UC01["UC-01: Đăng ký, xác thực OTP & Tạo hồ sơ trẻ"]
        UC10["UC-10: Cấp / Thu hồi đồng ý & Tham vấn trẻ 7-8 tuổi"]
        UC02["UC-02: Phân công chuyên viên & Lập kế hoạch 10 nhóm âm"]
        UC03["UC-03: Thực hiện lộ trình /hoc & Phiên luyện nói"]
        UC04["UC-04: Thu âm 16 kHz PCM & Chơi 5 trò chơi giọng nói"]
        UC05["UC-05: Chấm âm vị ONNX 3 thành phần & Cập nhật Leitner"]
        UC06["UC-06: Ôn lại từ chưa tròn & Luyện lại không phạt lỗi kỹ thuật"]
        UC07["UC-07: Xem tiến bộ 7/14 ngày & In phiếu tuần A4"]
        UC08["UC-08: Nhận gợi ý bài luyện cá nhân hóa có lý do"]
        UC09["UC-09: Nghe lại bản thu có kiểm toán & Hiệu đính kết quả"]
        UC11["UC-11: Biên tập, kiểm duyệt học liệu 5 bậc & Thu mẫu 60/20/20"]
    end

    PA --> UC01
    PA --> UC10
    PA --> UC02
    PA --> UC07
    PA --> UC08
    PA --> UC09
    CH --> UC10
    CH --> UC03
    CH --> UC04
    CH --> UC06
    UC04 --> UC05
    SP --> UC02
    SP --> UC07
    SP --> UC09
    AD --> UC11
    AD --> UC09
```

Bảng 3.3 tóm tắt đặc tả nghiệp vụ của các ca sử dụng trọng tâm:

| Mã UC | Tên ca sử dụng | Tác nhân chính | Điều kiện tiên quyết | Kết quả đầu ra và hậu điều kiện |
|---|---|---|---|---|
| **`UC-01`** | Đăng ký, đăng nhập OTP và tạo hồ sơ trẻ | Phụ huynh | Có địa chỉ thư điện tử hợp lệ | Tài khoản xác thực thành công, phiên lưu trong RAM kèm cookie `HttpOnly` khôi phục; hồ sơ `ChildProfile` mới tạo có `consentActive = false`, `dataEpoch = 0`. |
| **`UC-10`** | Cấp/thu hồi đồng ý và tham vấn trẻ 7–8 tuổi | Phụ huynh, Trẻ (7–8 tuổi) | Phụ huynh là chủ sở hữu hồ sơ | Khi cấp quyền: ghi `ConsentEvent`, bật `consentActive = true` (và `assentGrantedAt` nếu tuổi `7-8`). Khi thu hồi: khóa `FOR UPDATE`, tăng `dataEpoch + 1`, hủy tác vụ đang chạy và tạo `CleanupTask` xóa tệp S3. |
| **`UC-02`** | Phân công chuyên viên và lập kế hoạch luyện | Phụ huynh, Chuyên viên | Hồ sơ đã tồn tại; chuyên viên được cấp quyền `ACTIVE` | Lưu bản ghi `PracticePlanRevision` đánh số tăng dần, gắn các nhóm âm trọng tâm (trong 10 nhóm) và bài ghim ưu tiên `pinnedExerciseId`. |
| **`UC-03` & `04`** | Luyện nói trên `/hoc` và chơi 5 trò chơi giọng nói | Trẻ em (cùng Phụ huynh) | Đủ đồng thuận hai tầng và quyền microphone | Chụp bản sao học liệu bất biến vào phiên; thu âm `16 kHz PCM WAV` có tiền ghi `350 ms` và truyền cao độ $F_0$ điều khiển khung vẽ Canvas 2D 60 khung hình/giây. |
| **`UC-05` & `06`** | Chấm phát âm 3 phần, ôn tập Leitner và thử lại | Hệ thống, Trẻ em | Bản thu vượt qua kiểm tra cấu trúc WAV và cổng `Silero VAD` | Mô hình `wav2vec2-vi-north-pron-v2` trả kết quả `CORRECT / CONFUSED / UNCLEAR` trên Âm đầu, Vần/Âm cuối, Thanh điệu; cập nhật hộp Leitner `1..5` (lỗi kỹ thuật trả `RECORD_AGAIN` không trừ lượt). |
| **`UC-07` & `08`** | Theo dõi tiến bộ 7/14 ngày và gợi ý bài tiếp theo | Phụ huynh, Chuyên viên | Có quyền đọc hồ sơ | Báo cáo hiển thị rõ tử số/mẫu số theo múi giờ `Asia/Ho_Chi_Minh`, thẻ gợi ý 5 phút tối nay, phiếu in A4 không chứa thông tin định danh và danh sách gợi ý kèm mã lý do. |
| **`UC-09`** | Nghe lại bản thu qua luồng bảo vệ và hiệu đính | Phụ huynh, Chuyên viên, Quản trị | `consentActive = true` và bản thu chưa quá 30 ngày | Truyền luồng âm thanh `no-store`, ghi sự kiện `AuditEvent` bất biến; lưu `ReviewRevision` mới mà vẫn bảo toàn kết quả đánh giá tự động ban đầu. |
| **`UC-11`** | Kiểm duyệt học liệu 5 bậc và thu mẫu nghiên cứu | Biên tập viên, Quản trị viên | Tài khoản `CONTENT_EDITOR` hoặc `ADMIN` (xác thực 2 lớp) | Học liệu vượt qua 9 quy tắc ngữ âm NFC và kiểm tra WAV/SVG mới được chuyển sang `APPROVED`; mẫu giọng trên `/quan-tri/thu-mau` đạt kiểm tra chất lượng và xuất gói `60/20/20`. |

### 3.2.2. Biểu đồ hoạt động (Activity), máy trạng thái và biểu đồ tuần tự (Sequence)

**1. Biểu đồ hoạt động (Activity Diagram) của quy trình luyện nói hằng ngày trên `/hoc`**:

Biểu đồ dưới đây mô tả luồng hoạt động khép kín từ lúc mở lộ trình học hằng ngày, kiểm tra đồng thuận, nghe mẫu, thu âm và kiểm định chất lượng tín hiệu đến bước chấm âm vị 3 thành phần, cập nhật hộp ôn tập Leitner và vòng củng cố cuối bài:

```mermaid
flowchart TD
    ST(["Bắt đầu buổi học trên /hoc"]) --> CK{"Đã đăng nhập và có hồ sơ bé?"}
    CK -- "Chưa có hồ sơ" --> GO["Hướng dẫn sang /phu-huynh tạo hồ sơ & cấp đồng ý"]
    CK -- "Có hồ sơ" --> CS{"Đủ đồng ý giám hộ & đồng thuận trẻ 7-8 tuổi?"}
    CS -- "Chưa đủ" --> AS["Hiển thị hộp kiểm đồng ý / Thẻ hỏi ý kiến trẻ"]
    AS --> CS
    CS -- "Đủ điều kiện" --> MX["Tải lộ trình /daily-path (trộn 70/20/10 theo nhóm âm ghim & hộp Leitner)"]
    MX --> LS["Trẻ nghe mẫu chuẩn (1,0x hoặc chậm 0,8x giữ nguyên cao độ) & xem khẩu hình SVG"]
    LS --> RC["Thu âm 16 kHz PCM WAV (tiền ghi 350 ms) & gửi /pronunciation-score"]
    RC --> QG{"Cổng chất lượng tín hiệu & VAD đạt?"}
    QG -- "Quá ồn / im lặng / quá ngắn" --> RA["Nhắc nhẹ 'Mình nói lại nhé' (Không trừ lượt, giữ nguyên hộp Leitner)"]
    RA --> LS
    QG -- "Tín hiệu hợp lệ" --> ON["Chấm ONNX wav2vec2-vi-north-pron-v2 (Âm đầu · Vần/Âm cuối · Thanh điệu)"]
    ON --> VD{"Phán quyết tổng hợp của lượt nói?"}
    VD -- "CORRECT (Tròn tiếng)" --> BUP["Tô màu xanh khích lệ & nâng lên hộp Leitner kế tiếp (1->2->4->7->14 ngày)"]
    VD -- "CONFUSED (Nhầm âm vị)" --> B1["Tô màu cam vị trí lệch, gợi ý đặt lưỡi/môi, đưa về Hộp 1 & thêm vào danh sách ôn cuối buổi"]
    VD -- "UNCLEAR (Vùng biên)" --> BKEEP["Khích lệ nghe đối chiếu Mẫu -> Con 0,8x, giữ nguyên hộp & chuyển khay Phụ huynh xem lại"]
    BUP --> NX{"Còn lượt trong buổi học?"}
    B1 --> NX
    BKEEP --> NX
    NX -- "Còn lượt" --> LS
    NX -- "Hết lượt chính & có từ chưa tròn" --> RP["Mở vòng ngắn 'Ôn lại từ chưa tròn' (+5 điểm khích lệ)"]
    NX -- "Hoàn tất trọn vẹn" --> FN(["Cập nhật DailyProgress, chuỗi ngày & mở thẻ tổng kết"])
    RP --> FN
```

**2. Máy trạng thái 10 bước của lượt thu âm bất đồng bộ (`PracticeAttempt`)**:

Đối với các phiên luyện có lưu trữ lịch sử (`PracticeSession`), mỗi lượt thu tuân theo máy trạng thái hữu hạn 10 bước, tách biệt rạch ròi giữa lỗi kỹ thuật/môi trường (`UPLOAD_FAILED`, `REJECTED`, `FAILED`, `TIMED_OUT` — không làm mất cơ hội luyện của trẻ) với lượt đã đánh giá hợp lệ (`COMPLETED`):

```mermaid
stateDiagram-v2
    [*] --> PENDING_UPLOAD: POST /v1/attempts (Idempotency-Key)
    PENDING_UPLOAD --> QUEUED: PUT /v1/attempts/{id}/audio (Lưu S3 thành công)
    PENDING_UPLOAD --> UPLOAD_FAILED: Lỗi kết nối kho lưu trữ (HTTP 503 - cho phép tải lại)
    UPLOAD_FAILED --> QUEUED: Ứng dụng khách tải lại thành công
    PENDING_UPLOAD --> EXPIRED: Quá thời hạn uploadDeadline
    PENDING_UPLOAD --> CANCELLED: Thu hồi đồng ý hoặc đóng phiên
    QUEUED --> PROCESSING: Worker nhận việc và cấp leaseToken 90 giây
    QUEUED --> CANCELLED: Thu hồi đồng ý (tăng dataEpoch)
    PROCESSING --> COMPLETED: Có tiếng nói hợp lệ và chấm hoàn tất
    PROCESSING --> REJECTED: NO_SPEECH / TOO_QUIET / CLIPPED (Giữ nguyên lượt)
    PROCESSING --> TIMED_OUT: Quá hạn leaseUntil hoặc quá thời gian mô hình
    PROCESSING --> FAILED: Dịch vụ giọng nói bận hoặc mất hiệu lực khóa thuê
    PROCESSING --> CANCELLED: Lệch dataEpoch khi kiểm tra finalize()
```

**3. Biểu đồ tuần tự kiểm soát tranh chấp đồng thời khi thu hồi đồng ý (`SELECT ... FOR UPDATE` + `dataEpoch`)**:

Khi phụ huynh bấm thu hồi sự đồng ý đúng vào thời điểm tiến trình nền vừa nhận kết quả từ dịch vụ Python và chuẩn bị ghi xuống cơ sở dữ liệu, hàng rào khóa dòng bi quan ngăn chặn tuyệt đối việc lưu dữ liệu muộn:

```mermaid
sequenceDiagram
    autonumber
    participant P as "Phụ huynh (Web / Mobile)"
    participant API as "Dịch vụ API (NestJS :4000)"
    participant DB as "PostgreSQL 17 (FOR UPDATE)"
    participant W as "Tiến trình Worker (BullMQ)"
    participant SP as "Dịch vụ Giọng nói (:8001)"

    W->>DB: BEGIN · SELECT ChildProfile FOR UPDATE (dataEpoch = 1)
    DB-->>W: Cấp leaseToken (90s), chuyển trạng thái PROCESSING · COMMIT
    W->>SP: Gửi dữ liệu âm thanh trong bộ nhớ RAM để phân tích
    Note over P,DB: Trong lúc dịch vụ Python đang tính toán, Phụ huynh bấm Thu hồi đồng ý
    P->>API: PUT /v1/children/:id/consent (granted = false)
    API->>DB: BEGIN · SELECT ChildProfile FOR UPDATE
    API->>DB: Tăng dataEpoch = 2, đặt consentActive = false, assentGrantedAt = null
    API->>DB: Xóa dữ liệu dẫn xuất cũ, đặt leaseToken = null, tạo CleanupTask xóa S3 · COMMIT
    API-->>P: 200 OK (Đã thu hồi đồng ý tức thời)
    SP-->>W: Trả kết quả phân tích giọng nói
    W->>DB: BEGIN · SELECT ChildProfile FOR UPDATE (xin khóa lại trước khi lưu)
    DB-->>W: Đọc thấy consentActive = false và child.dataEpoch (2) != attempt.dataEpoch (1)
    Note over W: canFinalizeResult() == false -> Hủy bỏ hoàn toàn kết quả trong RAM
    W->>DB: COMMIT (0 byte kết quả muộn được ghi xuống đĩa)
```

**4. Biểu đồ tuần tự tương tác trò chơi giọng nói thời gian thực**:

```mermaid
sequenceDiagram
    autonumber
    participant Child as "Trẻ & Phụ huynh"
    participant Canvas as "Sân khấu Canvas 2D 60fps"
    participant Rec as "VoiceTurnRecorder (PCM 16 kHz + MPM F0)"
    participant API as "Dịch vụ API (:4000)"
    participant Pron as "Bộ chấm âm vị ONNX (:8001)"

    Canvas->>Child: Phát âm thanh mẫu mục tiêu (1,0x hoặc 0,78x)
    Canvas->>Rec: Mở lượt thu sau chắn chống vọng 180 ms (vòng đệm tiền ghi 350 ms)
    Child->>Rec: Phát âm vào Microphone
    loop Mỗi khung hình đồ họa (~16,6 ms)
        Rec->>Canvas: Truyền năng lượng RMS và cao độ F0 chuẩn hóa bán âm qua tham chiếu
        Canvas->>Canvas: Cập nhật vị trí tàu Nón Lá / Vẽ đường cao độ 6 thanh điệu
    end
    Note over Rec: Tự động phát hiện ngắt hơi theo số âm tiết (350 / 560 / 840 ms)
    Rec->>API: Gửi bản thu 16 kHz PCM WAV (POST /game-voice-turn hoặc /pronunciation-quick)
    API->>API: Kiểm tra quyền sở hữu, consentActive, đồng thuận trẻ 7-8 tuổi và trần 150 XP/ngày
    API->>Pron: Chấm âm vị trong RAM qua wav2vec2-vi-north-pron-v2 (P50 = 29,87 - 46,43 ms)
    Pron-->>API: Kết quả 3 phần âm tiết + đặc trưng nhịp điệu
    API-->>Rec: Phán quyết khích lệ + danh sách âm tiết + gợi ý đặt lưỡi/môi
    Rec->>Canvas: Hiển thị hiệu ứng hoàn thành hoặc mẹo khẩu hình nhẹ nhàng
```

---

## 3.3. Thiết Kế Hệ Thống

### 3.3.1. Thiết kế kiến trúc tổng thể bốn tầng và ranh giới dịch vụ

Hệ thống được thiết kế theo kiến trúc **Monorepo mô-đun bốn tầng**, trong đó dịch vụ nghiệp vụ Node.js nắm độc quyền cơ sở dữ liệu PostgreSQL còn các dịch vụ xử lý tín hiệu Python hoạt động hoàn toàn phi trạng thái trên giao diện mạng vòng lặp nội bộ `127.0.0.1` ([Thiết kế hệ thống](../architecture/system-design.md)):

```mermaid
flowchart TB
    subgraph L1["Tầng 1: Ứng dụng Khách (Giao diện Người dùng)"]
        WEB["Ứng dụng Web (apps/web :3100) · Next.js 16.5.1 + React 19 · 13 tuyến trang"]
        MOB["Ứng dụng Di động (apps/mobile) · Expo SDK 57 / React Native 0.86"]
    end

    subgraph L2["Tầng 2: Hợp đồng Dữ liệu & Ngữ âm Dùng chung"]
        CON["Gói @speakup/contracts · OpenAPI 3.0.3 (87 đường dẫn / 98 thao tác) · Ngữ âm NFC & Leitner"]
    end

    subgraph L3["Tầng 3: Dịch vụ Nghiệp vụ & Điều phối Hàng đợi (apps/api :4000)"]
        HTTP["Tầng HTTP Controller & Proxy Âm thanh · Xác thực OTP/TOTP · RBAC 7 vai trò"]
        CORE["Dịch vụ Nền tảng (Platform) · Khóa FOR UPDATE + dataEpoch · Lộ trình /hoc · Báo cáo"]
        WRK["Tiến trình BullMQ Worker (concurrency = 1) · Khóa thuê 90s · Đối chiếu kết quả"]
    end

    subgraph L4["Tầng 4: Lưu trữ Nội bộ & Dịch vụ Xử lý Tiếng nói (127.0.0.1)"]
        PG[("PostgreSQL 17 · 27 mô hình Prisma + Sổ cái xóa JSONL")]
        RD[("Redis 7 + BullMQ · Hàng đợi tác vụ không chứa PII")]
        S3[("Kho đối tượng S3Proxy · Âm thanh trẻ <= 30 ngày & Mẫu nghiên cứu")]
        SP["Dịch vụ Tiếng nói (:8001) · wav2vec2-vi-north-pron-v2 ONNX int8 + 14 cấu hình PhoWhisper"]
        IDX["Dịch vụ Chỉ mục Học liệu (:8002 tùy chọn) · Tường lửa chặn dữ liệu trẻ em + vi_10k_brain_v1"]
    end

    WEB --> HTTP
    MOB --> HTTP
    WEB -.-> CON
    MOB -.-> CON
    HTTP -.-> CON
    HTTP --> CORE
    CORE --> PG
    CORE --> S3
    CORE --> RD
    RD --> WRK
    WRK --> PG
    WRK --> S3
    WRK --> SP
    HTTP --> SP
    CORE --> IDX
```

Hai quyết định kiến trúc quan trọng nhất trong sơ đồ trên là:
1. **Dịch vụ Python `:8001` không kết nối cơ sở dữ liệu và không lưu tệp ra đĩa**: Dịch vụ chỉ nhận chuỗi byte âm thanh trong bộ nhớ RAM và trả về cấu trúc phân tích âm vị/văn bản. Nhờ đó, không một tiến trình xử lý tín hiệu nào có thể đi vòng qua tầng kiểm tra quyền hạn RBAC và hàng rào `dataEpoch` của dịch vụ NestJS.
2. **Tối ưu đường đọc không gây nghẽn khóa và bộ đệm danh mục có biên**: Các thao tác ghi nhạy cảm (cấp/thu hồi đồng ý, tạo lượt thu, chốt kết quả, lưu kế hoạch, xóa hồ sơ) luôn lấy khóa `SELECT ... FOR UPDATE` trên dòng `ChildProfile`; trong khi đó các truy vấn đọc thuần túy như tải lộ trình `/daily-path` hay tổng quan `/phu-huynh` sử dụng bộ đệm danh mục bài học hợp lệ có thời hạn 30 giây và truy vấn đọc không giữ khóa ghi, giữ thời gian phản hồi dưới `30 ms` và tránh xung đột giao dịch khi nhiều thành phần giao diện tải song song.

### 3.3.2. Thiết kế cơ sở dữ liệu quan hệ (`27` mô hình Prisma) và giáo trình 5 bậc

Lược đồ cơ sở dữ liệu trong `apps/api/prisma/schema.prisma` gồm chính xác **27 mô hình dữ liệu quan hệ** và **1 kiểu liệt kê `JobStatus`**, được phân chia thành năm nhóm thực thể nghiệp vụ rõ ràng:

1. **Nhóm Tài khoản, Xác thực và Phiên đăng nhập (6 mô hình)**: `User`, `RefreshSession`, `Invitation`, `PasswordResetCode`, `OtpChallenge`, `EmailDeliveryLog`.
2. **Nhóm Hồ sơ Trẻ, Đồng thuận và Phối hợp Chuyên môn (4 mô hình)**: `ChildProfile`, `ConsentEvent`, `SpecialistAssignment`, `PracticeSchedule`.
3. **Nhóm Học liệu, Kế hoạch và Kiểm duyệt (3 mô hình)**: `Exercise`, `PracticePlanRevision`, `ContentSampleBatch`.
4. **Nhóm Thực hành Luyện nói, Ôn tập Leitner, Trò chơi và Động lực (7 mô hình)**: `PracticeSession`, `PracticeAttempt`, `ReviewRevision`, `GameSession`, `DailyProgress`, `ReviewItem`, `StickerUnlock`.
5. **Nhóm Kiểm toán, Dọn dẹp, Thông báo, Thu mẫu và Hỗ trợ Biên tập (7 mô hình)**: `AuditEvent`, `SystemAuditEvent`, `CleanupTask`, `Notification`, `VoiceSample`, `AiGeneration`, `AiJob`.

Ngoài 27 bảng trong PostgreSQL, hệ thống duy trì **sổ cái xóa bất biến dạng tệp JSONL** (`TOMBSTONE_LEDGER_PATH`) lưu độc lập ngoài bản chụp `pg_dump`; khi khôi phục cơ sở dữ liệu, hàm `reconcileTombstoneLedgerEntries` (`apps/api/src/platform.ts`) bắt buộc chạy trước khi mở lưu lượng HTTP để tẩy sạch mọi hồ sơ đã có lệnh xóa hoặc thu hồi đồng ý sau thời điểm sao lưu.

```mermaid
erDiagram
    USER ||--o{ CHILD_PROFILE : "giám hộ (guardianId)"
    USER ||--o{ SPECIALIST_ASSIGNMENT : "được phân công (specialistId)"
    USER ||--o{ AUDIT_EVENT : "thực hiện (actorId)"
    CHILD_PROFILE ||--o{ CONSENT_EVENT : "lịch sử đồng ý"
    CHILD_PROFILE ||--o{ SPECIALIST_ASSIGNMENT : "ủy quyền chuyên môn"
    CHILD_PROFILE ||--o{ PRACTICE_PLAN_REVISION : "kế hoạch bài luyện"
    CHILD_PROFILE ||--o{ PRACTICE_SESSION : "phiên luyện nói"
    CHILD_PROFILE ||--o{ PRACTICE_ATTEMPT : "lượt thu âm"
    CHILD_PROFILE ||--o{ GAME_SESSION : "phiên trò chơi"
    CHILD_PROFILE ||--o{ DAILY_PROGRESS : "tiến độ ngày"
    CHILD_PROFILE ||--o{ REVIEW_ITEM : "hộp ôn tập Leitner"
    EXERCISE ||--o{ PRACTICE_SESSION : "áp dụng bài tập"
    EXERCISE ||--o{ REVIEW_ITEM : "thẻ nhớ ngắt quãng"
    PRACTICE_SESSION ||--o{ PRACTICE_ATTEMPT : "chứa các lượt thu"
    PRACTICE_ATTEMPT ||--o{ REVIEW_REVISION : "nhận xét hiệu đính"

    USER {
        uuid id PK
        string email UK
        string role "7 mã vai trò RBAC"
        boolean emailOtpEnabled
        boolean totpEnabled
    }
    CHILD_PROFILE {
        uuid id PK
        uuid guardianId FK
        string nickname
        string ageBand "4-6 | 7-8"
        string learnerProfile "Chuẩn Bắc | Vùng đa ngữ"
        int dailyGoalMinutes
        int streakDays
        int streakFreezes
        string currentStage "STAGE_1..STAGE_5"
        boolean consentActive
        int dataEpoch
        datetime assentGrantedAt
    }
    EXERCISE {
        uuid id PK
        string slug UK
        string targetText
        string contentUnit "WORD | PHRASE | SENTENCE"
        string curriculumStage "STAGE_1..STAGE_5"
        string phonologicalPair "10 nhóm âm vị"
        string minimalPairText
        boolean approved
    }
    DAILY_PROGRESS {
        uuid id PK
        uuid childId FK
        date day "UNIQUE(childId, day)"
        int xp
        int minutes
        int lessonsCompleted
        boolean goalMet
    }
    REVIEW_ITEM {
        uuid id PK
        uuid childId FK
        uuid exerciseId FK
        int box "Hộp 1..5 (1/2/4/7/14 ngày)"
        datetime dueAt
        string lastVerdict "CORRECT | CONFUSED | UNCLEAR"
    }
    PRACTICE_ATTEMPT {
        uuid id PK
        uuid childId FK
        uuid sessionId FK
        int dataEpoch
        uuid idempotencyKey
        enum status "10 trạng thái JobStatus"
        string objectKey
    }
    VOICE_SAMPLE {
        uuid id PK
        string speakerId "Mã người đọc ẩn danh"
        string word
        string pairGroup
        string kind
        string objectKey
        datetime consentAt
    }
```

Trên mô hình `Exercise`, toàn bộ `2.606` bài luyện đã phê duyệt được phân bổ vào **5 bậc ngữ âm học tuần tự** (Bảng 3.4):

| Mã bậc (`CurriculumStage`) | Số bài `APPROVED` | Trọng tâm sư phạm âm ngữ | Độ dài ngữ liệu mục tiêu | Hoạt động tương tác gắn kết |
|---|---:|---|---|---|
| **`STAGE_1_ARTICULATION`** | `297` | Đặt vị trí lưỡi, môi, luồng hơi và khởi động âm tiết nền | 1 âm tiết mở / âm khởi động | Khởi động môi lưỡi 30s & `G1` Phi Đội Nón Lá |
| **`STAGE_2_SYLLABLE_TONE`** | `598` | Ghép vần, 6 thanh điệu và cặp từ đối lập tối thiểu hai chiều | 1–2 âm tiết có `minimalPairText` | `G2` Vườn Pha Lê Sáu Thanh & `/non-la-jump` |
| **`STAGE_3_WORD_POSITION`** | `841` | Ổn định âm mục tiêu trong từ đơn, từ ghép và từ láy theo 30 chủ đề | 1–3 âm tiết từ vựng chủ đề (`320` bài song giọng Bắc – Nam) | Đoàn tàu tách tiếng, `/mua-chu` & `G1` |
| **`STAGE_4_PHRASE_CARRIER`** | `568` | Nối hơi liên tục, giữ thanh điệu ổn định theo nhịp 3 phách cụm từ | 3–8 âm tiết cụm từ / câu khung | Lộ trình `/hoc` & `G3` Truyện Kể Tương Tác |
| **`STAGE_5_DIALOGUE_STORY`** | `302` | Phản xạ hội thoại tình huống và lựa chọn nhánh truyện bằng giọng nói | 4–10 âm tiết (`56` truyện phân nhánh) | `G3` Truyện Kể Phân Nhánh & gợi mở đối thoại |

### 3.3.3. Thiết kế giao diện hai bề mặt Trẻ em – Người lớn

Nguyên tắc xuyên suốt trong thiết kế giao diện của SpeakUp Kids là **tách biệt hoàn toàn bề mặt tập trung của trẻ em khỏi bề mặt phân tích dữ liệu của người lớn** trên toàn bộ 13 tuyến trang của ứng dụng Web (`apps/web/app/**/page.tsx`) cũng như ứng dụng di động (`apps/mobile`):

1. **Thiết kế bề mặt Trẻ em (`/`, `/hoc`, `/mua-chu`, `/non-la-jump` và sân khấu trò chơi `G1..G3`)**:
   - *Một hành động chính trên mỗi màn hình*: Màn hình luyện nói hiển thị hình minh họa rõ nét, từ mục tiêu cỡ lớn (tự động ẩn chữ ở bài gọi tên hình cho nhóm tuổi tiền đọc viết `4-6`), nút nghe mẫu (`1,0×` và `0,8×`) và một nút thu âm tròn nổi bật ở trung tâm, đảm bảo không bị thanh điều hướng cuối màn hình che khuất trên thiết bị di động `360×740` và `390×844`.
   - *Không điểm số thô, không ký hiệu `%`, không ký tự biểu cảm Unicode*: Phản hồi cho trẻ sử dụng màu sắc thân thiện trên ba phần âm tiết (Âm đầu, Vần/Âm cuối, Thanh điệu), hình mặt cắt dọc thanh đạo 10 nhóm âm, gương soi khẩu hình cục bộ và lời khích lệ nhẹ nhàng. Bảng điểm sao chi tiết và văn bản chép lời luôn ẩn mặc định và chỉ mở được khi người lớn đã xác thực qua hộp thoại khóa phụ huynh (`ParentGateModal` với thao tác nhấn giữ kèm câu hỏi toán bằng chữ tiếng Việt).
   - *Thiết kế đầy đủ trạng thái đang tải, rỗng và lỗi*: Khi đang tải lộ trình `/daily-path`, giao diện hiển thị khung chờ sạch (tuyệt đối không hiển thị số liệu mẫu giả dưới tên hồ sơ trẻ thật); khi đã đăng nhập nhưng chưa tạo hồ sơ trẻ hoặc chưa cấp đồng ý, hệ thống hiển thị thẻ hướng dẫn rõ ràng dẫn sang `/phu-huynh`.
2. **Thiết kế bề mặt Phụ huynh, Chuyên viên và Quản trị (`/phu-huynh`, `/library`, `/voice-lab`, `/workspace`, `/workspace/guardian`, `/workspace/specialist`, `/workspace/admin`, `/quan-tri/thu-mau`)**:
   - *Góc Phụ huynh `/phu-huynh`*: Tổ chức theo bố cục thẻ thông tin rõ thứ bậc, gồm vòng tiến độ mục tiêu ngày, biểu đồ cột hoạt động 7 ngày/14 ngày có thẻ `<title>` và `<desc>` hỗ trợ trình đọc màn hình, bản đồ 4 bậc thành thạo định tính trên 10 nhóm âm vị (`0` ký hiệu `%`), thẻ hành động *Gợi ý 5 phút tối nay cùng con* có nút nghe mẫu giọng Bắc `16 kHz` tốc độ `1,0× / 0,8×`, khay nghe lại lượt thu `UNCLEAR` và mẫu in phiếu theo dõi tuần khổ A4 gấp đôi đã lược bỏ hoàn toàn tên riêng của trẻ.
   - *Không gian Chuyên viên và Quản trị `/workspace/*`, `/quan-tri/thu-mau`*: Hỗ trợ cả giao diện sáng và giao diện tối (`adult-dark`) với độ tương phản thẻ đang chọn rõ nét, bảng chọn kế hoạch bài học bao phủ đủ 10 nhóm đối lập âm vị, bộ lọc học liệu thiếu âm thanh/hình ảnh, phím tắt duyệt nhanh hàng đợi `J/K/Space/X` và bàn thu mẫu chuẩn `16 kHz` tự động đo tỷ số tín hiệu trên nhiễu (`snrDb`), tỷ lệ cắt đỉnh (`clippingRatio`) cùng thời lượng tiếng nói hữu ích (`activeSpeechMs`).

---

## 3.4. Tiểu Kết Chương 3

Chương 3 đã hoàn thành việc phân tích và thiết kế chi tiết hệ thống **SpeakUp Kids**: xác lập mô hình 7 vai trò hợp đồng RBAC trên 3 không gian người lớn cùng ma trận tuân thủ 6 văn bản pháp luật Việt Nam; mô hình hóa đầy đủ hệ thống qua biểu đồ ca sử dụng, biểu đồ hoạt động, máy trạng thái 10 bước và các biểu đồ tuần tự kiểm soát tương tranh `dataEpoch`; đồng thời đặc tả kiến trúc Monorepo bốn tầng, cơ sở dữ liệu quan hệ 27 mô hình Prisma kèm sổ cái xóa JSONL và nguyên tắc thiết kế giao diện hai bề mặt. Toàn bộ bản thiết kế này là căn cứ để triển khai mã nguồn và xây dựng sản phẩm thực tế tại [Chương 4](./CHUONG-4-HIEN-THUC-HOA-SAN-PHAM-VA-ADMIN-CMS.md).
