# Định nghĩa metrics và recommendation phiên bản 1

Cập nhật 14/10/2026: /report đã triển khai targetMatch, firstAttemptMatch, retryRate, retryIncidence và completedPracticedSessions từ effective revision; có cửa sổ timezone và practice criteria thử nghiệm. /progress giữ nguyên legacy latest100/rate=null để tương thích APK0.2.0. Adherence, recommendation và full completion exclusions theo outage chưa triển khai. Bảng đích dưới đây không tự chứng minh nghiệm thu toàn G4; evidence ở specialist-review.json và progress.test.ts.

Đơn vị lưu timestamp UTC ISO8601; report group theo IANA timezone của child/guardian, mặc định Asia/Ho_Chi_Minh là giả định local. Khoảng lọc [start,end), ngày local chuyển sang UTC bằng PostgreSQL AT TIME ZONE dùng IANA zone, không cộng +7 giờ thủ công. /report nhận from/to YYYY-MM-DD (to exclusive), mặc định14 ngày local, tối đa31 ngày. Cohort gồm phiên bắt đầu trong khoảng và sau consent grant hiện hành; attempts trong phiên và trước endUtc. Review lấy latest hiện tại, không as-of tại endUtc. Daily group theo ngày bắt đầu phiên, không ngầm trộn ngày audio hoặc ngày review. Session completion ghi explicit end, không suy từ một attempt pass. Query cùng effective revision để review không tạo hai quan sát.

Eligible observation: attempt COMPLETED, quality hợp lệ, effective evaluation là TARGET_MATCHED hoặc NOT_MATCHED đã được xác minh; NEEDS_REVIEW, cancelled, no-speech, invalid audio, failed, timeout và deleted/revoked epoch bị exclude. Rule tạm exact có nhãn uncalibrated, report ghi điều này. Không tính số lần job retry vào số attempt người dùng.

| Metric | Tử số và mẫu số | Trường hợp không đủ dữ liệu |
|---|---|---|
| First-attempt target match | Số session-target mà eligible attempt đầu tiên TARGET_MATCHED / số session-target có eligible attempt | null nếu mẫu số0; bản ghi audio lỗi trước đó không là first failure |
| Retry rate | Số eligible attempt sau eligible đầu tiên / số session-target có eligible attempt | Có thể lớn hơn1; không dùng phần trăm thiếu định nghĩa |
| Retry incidence | Số session-target có >=2 eligible attempt / số session-target có eligible attempt | null nếu mẫu số0 |
| Adherence | Completed scheduled sessions / scheduled sessions đến hạn trong window | null nếu chưa có lịch; session ad hoc không cộng tử số |
| Completion rate | Sessions completed / sessions started đủ điều kiện trong window | Loại test/cancel consent/system outage có rule label; hiển thị cả excluded count |
| Practice duration | Tổng recording duration hợp lệ hoặc session active time, báo riêng | Không cộng queue wait hay background time |
| Target-match mean | TARGET_MATCHED / eligible observation | Là quan sát nội dung transcript, không % phát âm |
| Review rate | NEEDS_REVIEW / attempts decode hợp lệ được ASR xử lý | Kèm technical reject riêng |
| Technical failure rate | FAILED/TIMED_OUT/UPLOAD_FAILED / attempted submissions | Vận hành, không thành metric đánh giá trẻ |

Report thực hiện hypothesis dưới tên practiceCriteria, chỉ đánh giá khi window14 ngày; <5 observation hoặc <3 phiên là INSUFFICIENT_DATA, cửa sổ khác là NOT_EVALUATED_WINDOW, đủ điều kiện là PRACTICE_CRITERIA_MET/CRITERIA_NOT_MET. Tách exercise ID+content version, không cộng chung. /report không đặt trường clinical mastery. completedPracticedSessions là số phiên COMPLETED có eligible observation / số phiên có eligible observation; không phải completion rate toàn phiên theo bảng đích. technicalExcluded hiện gộp FAILED/TIMED_OUT/UPLOAD_FAILED/REJECTED/EXPIRED; otherExcluded giữ pending/cancelled còn lại. Số reject không phải operational rate nếu chưa định nghĩa submission cohort. >1000 phiên trả REPORT_TOO_LARGE409; không silently truncate aggregate, history chỉ hiển thị100.

Mastery-v1 chỉ là hypothesis practice mastery: tối thiểu 5 eligible observation qua ít nhất 3 session trong 14 ngày local, target-match>=0.8 và first-attempt>=0.7; hai eligible observation gần nhất không cùng NOT_MATCHED. Thiếu bất kỳ mẫu nào -> INSUFFICIENT_DATA. Không claim calibrated đến G5. Không chia score các rule khác nhau vào một average nếu chưa mapping được hiệu chỉnh.

Recommendation-v1 ưu tiên theo thứ tự: specialist pin còn hiệu lực; target có NOT_MATCHED được review và chưa mastery; target trong plan chưa được luyện; recency; stable ID tie-break. Reason chứa counts/window/ruleVersion từ query. Cold start “theo kế hoạch đã chọn”, không “trẻ yếu”. Không đề xuất bài disabled/không đúng age/mode. Override ghi actor, reason, time và previous choice; không thay metrics để hợp thức recommendation. LLM không tham gia KPI.
