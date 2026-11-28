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
Máy chưa cài `gh`; push bằng git thường. Actions chạy 2 lần mỗi ngày (07:17
và 19:17 giờ Việt Nam); lượt chạy tay đầu tiên trên GitHub lấy được cả hai
nguồn, không bị chặn.

Giai đoạn 2 đã có code: tab Game mới, tab Đang nổi, trang chi tiết game có
biểu đồ hạng, và `notify.js` gửi Telegram. Telegram chưa hoạt động vì chủ dự
án chưa tạo bot; cần hai secret `TELEGRAM_BOT_TOKEN` và `TELEGRAM_CHAT_ID`.
Game mới và Đang nổi mới chỉ thử trên dữ liệu giả nhiều ngày (đặt biến
`GMT_ROOT` trỏ tới một bản sao thư mục dự án); cần xem lại trên dữ liệu thật
sau khoảng 7 ngày tích lũy.

Giai đoạn 3 làm được một nửa: TapTap Trung Quốc (taptap.cn) đã chạy, 6 bảng
(hot, pop, new, reserve, sell, exclusive), không cần Playwright. TapTap quốc
tế (taptap.io) chưa làm: endpoint `app-top/v2/hits` ở đó trả rỗng, trang web
của nó dùng nhóm API khác (`/webapiv2/i/top/v3/...`, PN=WebAppIntl2) mà chưa
tìm ra đường dẫn lấy danh sách; việc dò tiếp cần chủ dự án đồng ý. Chưa biết
taptap.cn có trả dữ liệu cho IP của GitHub không, xem `data/status.json`.

Trước khi commit: `git pull --rebase` trước, vì Actions tự commit vào `data/`
và `docs/data/`. Nếu vướng xung đột ở `docs/data/` thì bỏ bản local rồi chạy
lại `node analyze.js`.

Commit trong repo này dùng email ẩn danh của GitHub (đặt trong git config
của riêng thư mục này), không dùng email cá nhân.

Đã chốt: giữ nguyên danh sách quốc gia trong `PLAN.md`; chỉ theo dõi game;
dashboard ở `market.lykiostudio.com` (xem mục 7 của `PLAN.md`).

Lệnh hay dùng (chạy trong thư mục `crawler/`):

- `node run.js`: chạy một lượt đầy đủ. Thêm `--countries us,vn` để thử nhanh,
  `--only gplay` để chạy một nguồn, `--no-details` để bỏ bước lấy chi tiết.
- `node analyze.js`: chỉ tính lại `docs/data` từ snapshot.
- `node preview.js`: xem dashboard tại http://localhost:8080.
