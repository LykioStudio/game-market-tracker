# Game Market Tracker

Công cụ cá nhân theo dõi bảng xếp hạng game mobile toàn cầu (Google Play,
Apple App Store, TapTap, Huawei AppGallery). Đọc `PLAN.md` trước khi làm bất
cứ việc gì: kiến trúc, cấu trúc dữ liệu và lộ trình nằm ở đó.

## Quy tắc làm việc

- Trả lời và viết hướng dẫn bằng tiếng Việt. Chủ dự án không rành lập trình,
  setup hay database: giải thích từng bước, nói rõ bấm vào đâu.
- Chi phí phải là 0đ. Không thêm dịch vụ trả phí, VPS hay database ngoài.
- Node.js, ít dependency. Mỗi store một file trong `crawler/sources/`.
- Một nguồn lỗi không được làm dừng cả lượt chạy; ghi lỗi vào `data/status.json`.
- `data/snapshots/` chỉ thêm, không sửa file của ngày cũ.
- Không commit token hay secret. Token Telegram nằm trong GitHub Secrets;
  khi chạy local thì đọc từ file `.env` (đã có trong `.gitignore`).
- Giữ tần suất request thấp, có độ trễ giữa các request.
- Làm theo từng giai đoạn trong `PLAN.md`. Chạy thử trên máy trước khi đẩy
  lên GitHub. Hỏi chủ dự án trước khi tạo repo, push, hay đổi cấu hình DNS.

## Trạng thái

Cập nhật 2026-11-28. Giai đoạn 1 đã có code và chạy được trên máy (Google
Play + iOS, snapshot, dashboard bảng xếp hạng, workflow cron) và đã đưa lên
repo public `LykioStudio/game-market-tracker`, Pages bật từ thư mục `docs/`.
Máy chưa cài `gh`; push bằng git thường. Việc tiếp theo: theo dõi Actions
chạy 3 ngày liên tiếp không lỗi, rồi sang giai đoạn 2.

Commit trong repo này dùng email ẩn danh của GitHub (đặt trong git config
của riêng thư mục này), không dùng email cá nhân.

Đã chốt: giữ nguyên danh sách quốc gia trong `PLAN.md`; chỉ theo dõi game;
dashboard ở `market.lykiostudio.com` (xem mục 7 của `PLAN.md`).

Lệnh hay dùng (chạy trong thư mục `crawler/`):

- `node run.js`: chạy một lượt đầy đủ. Thêm `--countries us,vn` để thử nhanh,
  `--only gplay` để chạy một nguồn, `--no-details` để bỏ bước lấy chi tiết.
- `node analyze.js`: chỉ tính lại `docs/data` từ snapshot.
- `node preview.js`: xem dashboard tại http://localhost:8080.
