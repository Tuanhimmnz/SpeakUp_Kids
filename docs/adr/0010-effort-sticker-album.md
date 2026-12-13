# 0010. Album Sticker thưởng nỗ lực hoàn thành phiên (Không Streak, Không Xếp hạng, Không gắn với kết quả khớp)

- **Trạng thái**: Đã chấp nhận (Accepted — theo quyết định D-12 ngày 23/10/2026)
- **Ngày**: `2026-10-23`
- **Liên kết**: [gap-analysis.md](../proposal/gap-analysis.md), [ui-spec.md](../design/ui-spec.md)

---

## 1. Bối cảnh

Đề cương v2 §2 ghi rõ không làm hệ thống huy hiệu/chuỗi ngày liên tiếp (*badges/streak*) gây áp lực hoặc tạo vòng lặp gây nghiện. Tuy nhiên, để giao diện chế độ trẻ thân thiện, ấm áp và khích lệ trẻ hào hứng hoàn thành buổi luyện nói theo khuyến nghị của Nielsen Norman Group ("UX Design for Children") và UNICEF ("Policy Guidance on AI for Children"), người dùng đã chốt quyết định **D-12**: bổ sung **Album Sticker thưởng nỗ lực**.

---

## 2. Quyết định

1. **Chỉ thưởng nỗ lực hoàn thành phiên (`Session COMPLETED`), tuyệt đối không thưởng theo độ khớp (`TARGET_MATCHED`)**:
   - Trẻ nhận được 1 nhãn dán (sticker) mới vào `StickerAlbum` khi phiên luyện tập chuyển sang trạng thái `COMPLETED` (hoặc hoàn thành lượt nói hợp lệ trong phiên), **bất kể** kết quả đối sánh ở hậu trường là `TARGET_MATCHED`, `NOT_MATCHED` hay `NEEDS_REVIEW`.
   - Nhờ đó, trẻ không bao giờ suy luận được rằng hệ thống đang chấm điểm đúng/sai qua phần thưởng.
2. **Cấm mọi cơ chế gây áp lực (No Dark Patterns)**:
   - **Không** đếm chuỗi ngày liên tiếp (`streak`).
   - **Không** thu hồi hoặc làm mất sticker khi trẻ nghỉ luyện.
   - **Không** có bảng xếp hạng (`leaderboard`) hay so sánh giữa các hồ sơ trẻ.
   - Khi bật chế độ giảm chuyển động (`prefers-reduced-motion` / `Reduce Motion`), hiệu ứng bay sticker được thay bằng hiệu ứng hiện mờ (`fade`) nhẹ nhàng 150 ms.
