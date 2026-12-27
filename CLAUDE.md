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
- Không tự động xoá dữ liệu đã thu thập (kể cả game trong `data/apps.json`):
  chủ dự án cần giữ hết để phân tích. `apps.json` 22 MB ngày 2026-12-27, tăng
  khoảng 0,6 MB mỗi ngày; GitHub chặn file trên 100 MB nên phải tách file
  trước khoảng tháng 4/2027.
- Không commit token hay secret. Token Telegram nằm trong GitHub Secrets;
  khi chạy local thì đọc từ file `.env` (đã có trong `.gitignore`).
- Giữ tần suất request thấp, có độ trễ giữa các request.
- Làm theo từng giai đoạn trong `PLAN.md`. Chạy thử trên máy trước khi đẩy
  lên GitHub. Hỏi chủ dự án trước khi tạo repo, push, hay đổi cấu hình DNS.

## Trạng thái

Cập nhật 2026-11-28. Giai đoạn 1 đã có code và chạy được trên máy (Google
Play + iOS, snapshot, dashboard bảng xếp hạng, workflow cron) và đã đưa lên
repo public `LykioStudio/game-market-tracker`, Pages bật từ thư mục `docs/`.
Máy chưa cài `gh`; push bằng git thường. Actions chạy 2 lần mỗi ngày (xem
đoạn về lịch tự động bên dưới); lượt chạy tay đầu tiên trên GitHub lấy được cả hai
nguồn, không bị chặn.

Giai đoạn 2 đã có code: tab Game mới, tab Đang nổi, trang chi tiết game có
biểu đồ hạng, và `notify.js` gửi Telegram. Telegram chưa hoạt động vì chủ dự
án chưa tạo bot; cần hai secret `TELEGRAM_BOT_TOKEN` và `TELEGRAM_CHAT_ID`.
Game mới và Đang nổi mới chỉ thử trên dữ liệu giả nhiều ngày (đặt biến
`GMT_ROOT` trỏ tới một bản sao thư mục dự án); cần xem lại trên dữ liệu thật
sau khoảng 7 ngày tích lũy.

Giai đoạn 3 đã có code, không cần Playwright. TapTap Trung Quốc (taptap.cn,
mã nước `cn`): 6 bảng hot, pop, new, reserve, sell, exclusive. TapTap quốc tế
(taptap.io, mã `ww`, một bảng chung toàn cầu): hot, new, beta, sell, reserve;
bảng weekly của nó trả rỗng nên bỏ. id game bản quốc tế có tiền tố `i`. Chưa
biết hai bản này có trả dữ liệu cho IP của GitHub không, xem
`data/status.json` sau lượt chạy tự động.

Giai đoạn 4 đã có code. Huawei AppGallery (`sources/huawei.js`, mã nước
`ww`): chỉ có một bảng "Game Rankings" (chart `top`, lấy 200 game), không có
bảng doanh thu hay bảng theo nước. AppGallery chọn vùng theo IP của máy gọi,
nên dữ liệu chạy local (Việt Nam) khác với chạy trên Actions (Mỹ); dữ liệu
chính thức là bản của Actions. Đối chiếu chéo nằm ở `match.js`: ghép bằng
package name và mã App Store, rồi tên + nhà phát hành (chỉ Google Play và
iOS). Trường hợp máy không nhận ra thì thêm tay vào `data/matches.json`, dạng
`{"groups": [["gplay:com.x", "ios:123", "huawei:C1"]]}`.

Giai đoạn 5 đã có code (`insights.js`, `report.js`): tab "Tổng hợp" là điểm
doanh thu ước tính gộp Android + iOS (trọng số nước ở `revenueWeights` trong
`config.json`, là ước lượng thô của Claude về quy mô thị trường, chủ dự án
chưa duyệt); cột "Hạng miễn phí" ở bảng Doanh thu; view Soft launch và Thể
loại cho từng store; báo cáo tuần là file HTML trong `docs/reports/`, tự tạo
ở lượt chạy đầu tiên của thứ Hai và gửi link qua Telegram. Tạo tay bằng
`node report.js`.

Các mục nâng cao còn lại của `PLAN.md` cũng đã có code (2026-11-28): view Nhà
phát hành; cột "Trong top 50" (độ bền) và đường xu hướng 30 ngày ở bảng xếp
hạng; dấu vết cập nhật (`data/updates.csv`, chỉ thêm dòng; vạch đứt nét trên
biểu đồ, nhãn "SAU CẬP NHẬT" ở Đang nổi); radar đặt trước TapTap
(`data/metrics/`, mỗi ngày một file). Watchlist có hai nơi: nút "Theo dõi" ở
trang chi tiết lưu trong trình duyệt (localStorage, xem ở Tổng hợp → Đang
theo dõi), và mảng `watchlist` trong `config.json` (dạng `"gplay:com.x"`)
dùng cho tin Telegram hằng ngày. Tất cả mới thử trên dữ liệu giả 9 ngày.

Bắt game mới sớm hơn đã có code (2026-11-28), xem mục 5 của `PLAN.md`:
bảng thể loại con (`fetchGenreCharts` trong `gplay.js` và `ios.js`, bật tắt ở
`genreCharts` của từng nguồn trong `config.json`, snapshot riêng
`{ngày}_{store}-genre.csv`); dò game mới của nhà phát hành (`publishers.js`,
cấu hình ở `publishers` trong `config.json`, trạng thái ở
`data/publishers.json`, chạy riêng bằng `node run.js --only publishers`); tab
"Bảng điểm game mới" (`newgames.js`). Trường `via` trong `apps.json` ghi game
được thấy lần đầu ở đâu ngoài bảng chính (`genre` hoặc `dev`); `analyze.js`
dựa vào đó để không coi ngày đầu của bảng thể loại con là "game mới". Đã thử
gọi store thật cho Việt Nam và thử trên dữ liệu giả 10 ngày; chưa chạy trên
Actions. Google Play tra nhà phát hành bằng tên, một số tên không tra được
cho tới khi có `dev_id` từ trang chi tiết (làm mới mỗi tuần), và mỗi nhà
phát hành chỉ trả tối đa khoảng 100 app. `detailsPerRun` của Google Play
tăng lên 500 để kịp lấy chi tiết cho game từ bảng thể loại con.

Game vừa phát hành lấy thẳng từ store đã có code (2026-11-29, `releases.js`,
hàm `fetchNewReleases` trong `ios.js` và `gplay.js`, bật tắt ở `newReleases`
của từng nguồn, chạy riêng bằng `node run.js --only releases`). App Store:
feed app mới phát hành, `via: "new"`. Google Play: chỉ có trang game đang mở
đặt trước, `via: "prereg"`; Google Play không có danh sách app mới phát hành,
và AppBrain, APKPure, AppAgg (kể cả RSS), AppsXray chặn máy tự động nên không
dùng (không tìm cách vượt trang kiểm tra chống bot, xem mục 5 của `PLAN.md`).
Đã thử gọi store thật trên bản sao dữ liệu: 383 game iOS vừa phát hành, 45
game Google Play đặt trước; chưa chạy trên Actions.

Game Google Play đã phát hành thật lấy qua APK API (`sources/apkapi.js`, cấu
hình ở `newReleases.apkapi` của `gplay` trong `config.json`, trạng thái và số
token còn lại ở `releases.gplay.apkapi` trong `data/status.json`). Cần
`APKAPI_KEY` (GitHub Secret và file `.env`); gói miễn phí 1.000 token mỗi
tháng nên giữ `callsPerDay` ở 15 (mỗi ngày tốn 30 token). Key đã có trong
`.env` trên máy và trong GitHub Secrets (2026-11-29). Lượt bấm tay 16:29 ngày
29/11 trên Actions chạy được cả ba nguồn, không lỗi: 351 game Google Play qua
APK API, 45 game đặt trước, 383 game iOS vừa phát hành. Đã gọi thật trên
bản sao dữ liệu: với `windowDays` 10 và `minInstalls` 1000, 15 thể loại trả
351 game mới, thể loại đông nhất (Puzzle) 82 game nên chưa chạm trần 100
dòng mỗi lần gọi. Hạ `minInstalls` xuống 100 thì Puzzle có 557 game trong 14
ngày, vượt trần và làm `apps.json` phình nhanh. API không nhận `category=GAME`
(trả rỗng), phải gọi từng thể loại con.

Chủ dự án đã hỏi về việc giả làm người dùng thường để lấy dữ liệu từ các
trang có kiểm tra chống bot; câu trả lời là không làm, chỉ dùng API chính
thức hoặc trang không chặn.

Tab "Vừa lên store" đã có code (2026-11-30), làm theo yêu cầu của chủ dự án
muốn thấy game mới hoàn toàn, kể cả 0 lượt tải. APK API giờ gọi với
`windowDays` 3 và `minInstalls` 0 (các con số 10 ngày, 1.000 lượt tải và 351
game ở đoạn trên là của cấu hình cũ). Game `via: "new"` không còn nằm trong
tab Game mới mà ghi ra `docs/data/new/{store}.json` (14 ngày gần nhất, tải
khi mở tab). Hàm `pruneReleases` (xoá game `new` quá 30 ngày) đã bỏ ngày
2026-12-27, trước khi kịp xoá game nào; `run.js` vẫn đánh dấu `charted` cho game `new` đã vào bảng.
Không lọc thì Google Play có khoảng 1.000 game mới mỗi ngày (Puzzle khoảng
200), mỗi lần gọi chỉ trả 100 game mới nhất nên thể loại đông không lấy được
hết. Đã chạy thật trên bản sao dữ liệu và xem trên trình duyệt; chưa chạy
trên Actions, cần xem `apps.json` và `docs/data/new/gplay.json` phình tới
đâu sau một hai tuần.

Gói 1 giao diện đã có code (2026-12-21): trang mở đầu "Hôm nay" (`#view=today`,
đọc `docs/data/today.json`, là đúng phần tóm tắt gửi Telegram, các mục có thêm `id`
và `i` để bấm sang trang chi tiết); menu bên trái (dưới 1100px thành hàng cuộn
ngang) thay cho hai hàng nút; ô tìm kiếm toàn trang ở thanh trên (đọc
`docs/data/search.json`, không kèm icon, chỉ tải khi bấm vào ô; phím `/` để nhảy
vào); đoạn giải thích ẩn sau nút "?"; trình duyệt nhớ cửa hàng, mục, bảng, nước,
thể loại lần trước (localStorage `gmt-prefs`); dưới 640px mỗi dòng có game thành
một thẻ (tên cột lấy từ `data-label`).

Gói 2 giao diện đã có code (2026-12-21), tất cả nằm trong `docs/index.html`, không
tải gì từ bên ngoài: cờ nước vẽ bằng SVG (`FLAG`, vì Windows không hiện cờ emoji),
chấm màu cửa hàng (`STORE_COLOR`), nhãn thể loại có màu theo tên (`colorOf`), huy
hiệu chia màu theo nghĩa (`k-new`, `k-up`, `k-down`), huy chương top 3, mức tăng
giảm từ 10 bậc được tô đậm (`BIG_MOVE`), ô chữ cái đầu khi thiếu hoặc hỏng icon,
khung chờ khi tải, nút Tự động/Sáng/Tối (localStorage `gmt-theme`, thuộc tính
`data-theme` trên thẻ `html`), logo và favicon SVG, hàng tiêu đề bảng dính khi cuộn
(trên 900px) và bấm tiêu đề cột để sắp xếp (lần 3 về thứ tự gốc). Gói 3 (tính năng
mới) chỉ mới đề xuất, chưa làm.

Tab Nhà phát hành (2026-12-27): cột "Đang trên bảng", "Cao nhất" (kèm ngày), "Từng
lên bảng"; giữ cả nhà phát hành hôm nay không còn game nào. Bấm tên mở danh sách
game của họ (tham số `dev` trên đường dẫn), gồm cả game đã rớt. Lịch sử do
`pubhistory.js` tính từ toàn bộ snapshot (không giới hạn 90 ngày), ghi ra
`docs/data/pubs/{store}.json`, chỉ tải khi mở tab. TapTap và Huawei không có tên
nhà phát hành nên tab trống.

Để thử trên dữ liệu nhiều ngày mà không đụng dữ liệu thật: sao chép `data/`,
`crawler/config.json`, `docs/index.html` sang thư mục khác, đặt `GMT_ROOT`
trỏ tới đó rồi chạy `node analyze.js`. Không commit kết quả chạy Huawei trên
máy local vào ngày mà Actions chưa chạy.

Lịch tự động của `crawl.yml` có chạy nhưng GitHub chạy trễ 3 đến 9 tiếng (ba lượt
tự động đầu tiên bắt đầu lúc 22:34 ngày 28/11, 03:02 và 14:27 ngày 29/11 giờ Việt
Nam). Từ 2026-11-29 cron đặt sớm để bù: `17 7,19 * * *` (UTC), tức 02:17 và
14:17 giờ Việt Nam, mong dữ liệu có vào buổi sáng và buổi tối. Ngày của dữ liệu
(`today()` trong `lib.js`) tính theo giờ Việt Nam (UTC+7), không còn theo UTC.
Trên Actions: TapTap chạy được, Telegram gửi được, Huawei lúc trả "bảng rỗng"
lúc trả đủ 200 game.

Trước khi commit: `git pull --rebase` trước, vì Actions tự commit vào `data/`
và `docs/data/`. Nếu vướng xung đột ở `docs/data/` thì bỏ bản local rồi chạy
lại `node analyze.js`.

Commit trong repo này dùng email ẩn danh của GitHub (đặt trong git config
của riêng thư mục này), không dùng email cá nhân.

Đã chốt: từ 2026-12-27 Google Play và iOS theo dõi thêm 9 nước (ca, au, mx, es,
it, tr, sa, ph, my; trọng số doanh thu của các nước này cũng là ước lượng thô của
Claude); chưa thêm store nhỏ (Xiaomi, RuStore, QooApp, Tencent) để dữ liệu không
bị loãng, chủ dự án nói có thể làm sau; chỉ theo dõi game;
dashboard ở `market.lykiostudio.com` (xem mục 7 của `PLAN.md`).

Lệnh hay dùng (chạy trong thư mục `crawler/`):

- `node run.js`: chạy một lượt đầy đủ. Thêm `--countries us,vn` để thử nhanh,
  `--only gplay` để chạy một nguồn, `--only publishers` để chỉ dò nhà phát
  hành, `--only releases` để chỉ dò game vừa phát hành, `--no-details` để bỏ
  bước lấy chi tiết.
- `node analyze.js`: chỉ tính lại `docs/data` từ snapshot.
- `node preview.js`: xem dashboard tại http://localhost:8080.
