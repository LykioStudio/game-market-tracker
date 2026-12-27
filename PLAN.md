# Game Market Tracker: kế hoạch dự án (bản rút gọn cho Claude Code)

Cập nhật: 2026-11-28. Bản đầy đủ có giải thích chi tiết nằm ở tài liệu
"Kế hoạch dự án: Theo dõi thị trường game mobile toàn cầu" trên claude.ai.
File này đã gộp thêm 3 quyết định mới so với bản đầy đủ: thêm iOS,
tên miền, và làm việc bằng Claude Code trên máy.

## 1. Mục tiêu

Trang web cá nhân, tự cập nhật mỗi ngày, cho biết game nào mới ra, game nào
đang lên nhanh và game nào đang kiếm tiền tốt trên Google Play, Apple App
Store, TapTap và Huawei AppGallery ở nhiều quốc gia.

Ràng buộc cứng:

- Chi phí vận hành 0đ: không VPS, không database trả phí, không API trả phí.
- Không có database phải quản trị: dữ liệu là file CSV/JSON trong repo.
- Mỗi store là một module độc lập. Một nguồn hỏng không làm hỏng phần còn lại.
- Người dùng không rành lập trình: mọi thao tác thủ công phải có hướng dẫn
  từng bước bằng tiếng Việt.

## 2. Kiến trúc

    Store -> Crawler (GitHub Actions, cron 2 lần/ngày) -> data/ (CSV trong repo)
          -> analyze (tính sẵn JSON) -> docs/ (GitHub Pages) + Telegram

- Ngôn ngữ: Node.js (bản LTS). Không dùng Python vì thư viện Python
  google-play-scraper không có hàm lấy bảng xếp hạng.
- Repo public trên GitHub: Actions miễn phí không giới hạn, Pages miễn phí.
- Dashboard là trang tĩnh trong `docs/`, chỉ đọc JSON đã tính sẵn.
- Secret (token Telegram) đặt trong GitHub Secrets, không bao giờ commit.

## 3. Nguồn dữ liệu

| Store | Lấy gì | Cách lấy | Độ tin cậy |
| --- | --- | --- | --- |
| Google Play | TOP_FREE, TOP_PAID, GROSSING theo quốc gia, khoảng 200 app/bảng | npm `google-play-scraper` (facundoolano), hàm `list()`; chi tiết app bằng `app()` | Cao |
| Apple App Store | topfreeapplications, toppaidapplications, topgrossingapplications; genre 6014 = Games | Feed cũ: `https://itunes.apple.com/{cc}/rss/{chart}/limit={N}/genre=6014/json` | Trung bình |
| TapTap (io và cn) | hot, đang chơi nhiều, mới ra, đặt trước, bán chạy, độc quyền + bảng thể loại | API nội bộ `webapiv2/app-top/v2/hits` (type_name, from, limit=10); có lớp kiểm tra JS, có thể cần Playwright | Trung bình |
| Huawei AppGallery | Thông tin từng app; bảng xếp hạng chưa xác nhận | Dò API của appgallery.huawei.com bằng DevTools | Thấp |

Việc cần kiểm chứng khi code (chưa ai xác nhận):

- iOS: đã kiểm chứng 2026-11-28, `limit=200` vẫn chỉ trả về 100 game mỗi
  bảng, nên config đặt 100. Feed mới
  `rss.marketingtools.apple.com` không có top grossing nên phải dùng feed cũ.
  robots.txt của itunes.apple.com không cho phép truy cập tự động vào `/rss/`;
  giữ tần suất thấp và coi đây là nguồn có thể mất.
- Google Play không có bảng "Mới" hay "Thịnh hành": "game mới" và "đang nổi"
  phải tự tính từ lịch sử.
- TapTap cn và Huawei có trả dữ liệu cho IP của GitHub (Mỹ/châu Âu) không.
  Thử trên máy local (IP Việt Nam) trước, rồi thử trên Actions.
- Phương án dự phòng cho Huawei: chỉ tra cứu những game đã thấy ở store khác.

Quốc gia ban đầu (Google Play và iOS): us, jp, kr, tw, de, gb, fr, br, in,
id, th, vn. iOS thêm cn. Từ 2026-12-27 cả hai thêm ca, au, mx, es, it, tr, sa,
ph, my. Danh sách nằm trong `crawler/config.json`.

## 4. Dữ liệu

    game-market-tracker/
    ├─ .github/workflows/crawl.yml
    ├─ crawler/
    │  ├─ package.json
    │  ├─ config.json          quốc gia, bảng, ngưỡng, watchlist
    │  ├─ run.js               điều phối: gọi từng nguồn, analyze, notify
    │  ├─ sources/gplay.js
    │  ├─ sources/ios.js
    │  ├─ sources/taptap.js
    │  ├─ sources/huawei.js
    │  ├─ analyze.js
    │  ├─ newgames.js          bảng điểm game mới
    │  ├─ publishers.js        dò game mới của nhà phát hành
    │  ├─ releases.js          game vừa phát hành / sắp ra mắt lấy thẳng từ store
    │  └─ notify.js
    ├─ data/
    │  ├─ snapshots/YYYY/MM/YYYY-MM-DD_{store}.csv
    │  ├─ apps.json            từ điển game
    │  ├─ publishers.json      game đã biết của từng nhà phát hành đang theo dõi
    │  └─ status.json          lần chạy gần nhất của từng nguồn
    └─ docs/                   dashboard (GitHub Pages)
       ├─ index.html
       └─ data/                JSON đã tính sẵn

- Snapshot CSV, mỗi dòng một vị trí: `date,store,country,chart,rank,app_id`.
  Ngày theo UTC. Mỗi ngày mỗi store một file; các lần chạy trong ngày ghi đè.
  Chỉ thêm, không sửa file của ngày cũ.
- `apps.json`: tên, nhà phát hành, thể loại, ngày phát hành, `first_seen`,
  mốc lượt tải, điểm, số đánh giá, giá, IAP, ngày cập nhật, package name, link.
  Chỉ gọi chi tiết cho app mới gặp, làm mới mỗi tuần.
- `docs/data` tạo lại toàn bộ sau mỗi lần chạy; phải dựng lại được từ snapshots.
- `run.js` bắt lỗi theo từng nguồn, ghi vào `status.json`, không dừng cả lượt.

## 5. Tính năng

Cơ bản (giai đoạn 1 và 2):

1. Bảng xếp hạng hiện tại, mũi tên so với hôm qua và 7 ngày trước; lọc theo
   store, quốc gia, bảng, thể loại.
2. Game mới: `first_seen` trong 7 ngày hoặc ngày phát hành trong 30 ngày.
3. Đang nổi: tăng từ 20 bậc trong 7 ngày, hoặc lần đầu vào top 50.
4. Doanh thu cao: hạng grossing theo quốc gia, xu hướng 30 ngày.
5. Trang chi tiết game: biểu đồ hạng theo thời gian.
6. Telegram: mỗi ngày một tin tổng hợp; báo khi một nguồn lỗi 2 lần liên tiếp.

Nâng cao (giai đoạn 3 trở đi, theo thứ tự nên làm):

1. Điểm doanh thu ước tính: tổng theo quốc gia của `w_country * rank^-0.8`
   trên bảng grossing, cộng cả Android và iOS. Là điểm tương đối, không phải USD.
2. Hiệu quả kiếm tiền: hạng free trừ hạng grossing.
3. Đối chiếu chéo store: ghép bằng package name, rồi tên + nhà phát hành;
   file ánh xạ thủ công cho trường hợp không khớp.
4. Radar đặt trước TapTap.
5. Phát hiện soft launch: game mới chỉ có ở 1 đến 3 nước rồi lan dần.
6. Theo dõi nhà phát hành.
7. Xu hướng thể loại trong top 100.
8. Độ bền: số ngày liên tục trong top 50.
9. Dấu vết cập nhật: nhảy hạng trùng với bản cập nhật.
10. Watchlist riêng.
11. Báo cáo tuần tự động.

Bắt game mới sớm hơn (thêm 2026-11-28, đã có code):

1. Bảng thể loại con: quét thêm bảng Miễn phí của từng thể loại game (Google
   Play 17 thể loại, iOS 16 thể loại, top 100) ở us, jp, kr, vn. Lưu ở file
   riêng `YYYY-MM-DD_{store}-genre.csv`, tên bảng dạng `free.puzzle`. Chỉ dùng
   để tìm game mới và chấm bảng điểm, không hiện thành bảng xếp hạng riêng.
2. Game mới của nhà phát hành: mỗi ngày xem danh sách game của 40 nhà phát
   hành có nhiều game trên bảng nhất, cộng các tên trong `publishers.follow`
   của `config.json`. Game chưa từng thấy và phát hành trong 60 ngày thì ghi
   vào `apps.json` với `via: "dev"`, hiện ở tab Game mới dù chưa vào bảng nào.
3. Bảng điểm game mới: game ra mắt trong 45 ngày, kèm hạng cao nhất, hạng
   hiện tại, số nước, hạng doanh thu, hạng ở ngày thứ 7, 14, 30.
4. Game vừa phát hành lấy thẳng từ store (thêm 2026-11-29, `releases.js`):
   App Store có feed "app mới phát hành" (`newapplications`,
   `newfreeapplications`, `newpaidapplications`), mỗi nước lọc ra khoảng 50
   đến 80 game vừa lên store, ghi với `via: "new"`. Google Play không có danh
   sách tương tự; chỉ lấy được trang game đang mở đặt trước (mỗi nước 20
   game), ghi với `via: "prereg"`. Game `prereg` hiện ở tab Game mới với nhãn
   "SẮP RA MẮT"; game `new` hiện ở tab riêng "Vừa lên store" (từ 2026-11-30,
   xem đoạn dưới). Game Google Play đã phát hành thật lấy qua
   APK API (apkapi.com, `sources/apkapi.js`): API chính thức, gói miễn phí
   1.000 token mỗi tháng, mỗi lần gọi `/new` tốn 2 token và trả 100 app, nên
   mỗi ngày gọi 15 thể loại game (xoay vòng 17 thể loại), lấy game phát hành
   trong 3 ngày, không lọc lượt tải (trước 2026-11-30 là 10 ngày và từ 1.000
   lượt tải, nên không bao giờ thấy game mới hoàn toàn). Cần secret `APKAPI_KEY`; chưa có thì tự
   bỏ qua. Đã xem và không dùng: AppBrain, APKPure (trang chống bot); AppAgg
   (RSS cũng sau trang chống bot, robots.txt cấm `/rss/`); AppsXray
   (robots.txt cấm mọi máy tự động, xuất CSV là gói trả phí); AppBrain API
   (miễn phí chỉ 500 credit mỗi tháng, gói trả phí từ 499 USD).

   Tab "Vừa lên store" (thêm 2026-11-30): game `via: "new"` phát hành trong
   14 ngày và chưa vào bảng nào, có cột lượt tải (Google Play) hoặc số đánh
   giá (App Store), lọc theo mức lượt tải, sắp xếp mới nhất hoặc nhiều lượt
   tải nhất. Dữ liệu nằm ở file riêng `docs/data/new/{store}.json`, dashboard
   chỉ tải khi mở tab. Google Play có khoảng 1.000 game mới mỗi ngày, nên:
   thể loại đông (Puzzle khoảng 200 game mỗi ngày) chỉ lấy được 100 game mới
   nhất mỗi lần gọi; lượt tải chỉ được cập nhật khi API còn trả game đó (3
   ngày đầu). Từ 2026-12-27 không xoá game nào khỏi `apps.json`, kể cả game
   chưa từng vào bảng (chủ dự án cần đủ dữ liệu để phân tích).

## 6. Lộ trình

| Giai đoạn | Việc làm | Xong khi |
| --- | --- | --- |
| 0. Chuẩn bị | Kiểm tra Node.js, git, đăng nhập GitHub; tạo repo public; bật Pages | Trang trống mở được trên web |
| 1. Google Play + iOS | Hai module nguồn, lưu snapshot, workflow cron, dashboard bảng xếp hạng | Actions tự chạy 3 ngày liên tiếp không lỗi |
| 2. Phân tích cơ bản | Game mới, đang nổi, trang chi tiết, Telegram | Nhận tin Telegram hằng ngày |
| 3. TapTap | Thử io và cn (local trước, Actions sau), bảng hot, mới, đặt trước | Dashboard có tab TapTap |
| 4. Huawei + đối chiếu chéo | Dò API AppGallery, ghép game giữa các store | Một game hiện đủ thông tin các store |
| 5. Nâng cao | Điểm doanh thu, soft launch, thể loại, báo cáo tuần | Có báo cáo tuần đầu tiên |

Ưu tiên số một: xong giai đoạn 1 sớm. Lịch sử thứ hạng chỉ tích lũy từ ngày
crawler chạy lần đầu và không lấy lại được quá khứ.

## 7. Tên miền

Đã chốt 2026-11-28: dùng `market.lykiostudio.com` (file `docs/CNAME`). Site
lykiostudio.com chạy trên Cloudflare chứ không phải GitHub Pages, nên đường
dẫn `www.lykiostudio.com/game-market-tracker/` không tự có; DNS quản lý ở
Cloudflare, bản ghi CNAME `market` trỏ về `lykiostudio.github.io`, để chế độ
"DNS only". Phần dưới là ghi chú cũ.

Không cần mua. Mặc định: `https://<tài-khoản>.github.io/game-market-tracker/`.
Nếu repo nằm cùng tài khoản GitHub với site `lykiostudio.github.io` và site đó
đang gắn tên miền lykiostudio.com, trang này tự có ở
`https://www.lykiostudio.com/game-market-tracker/` mà không phải cấu hình DNS.
Muốn tên miền con riêng (ví dụ `market.lykiostudio.com`): thêm bản ghi CNAME
trỏ về `<tài-khoản>.github.io`, rồi điền vào Settings -> Pages -> Custom domain.
Lưu ý: dashboard là công khai với bất kỳ ai có link.

## 8. Quyết định còn mở (hỏi người dùng trước giai đoạn 1)

- Danh sách quốc gia đã đúng chưa?
- Chỉ game, hay cả app thường?
- Repo đặt dưới tài khoản GitHub nào, dùng địa chỉ nào cho dashboard?

## 9. Giới hạn

- Không có số doanh thu thật; chỉ có thứ hạng và điểm ước tính.
- Google Play chỉ cho mốc lượt tải (1M+, 10M+).
- Chỉ thấy khoảng 100 đến 200 game đầu mỗi bảng.
- Cập nhật 2 lần/ngày (07:17 và 19:17 giờ Việt Nam, chốt 2026-11-28); là
  công cụ xem xu hướng theo ngày.
- Scraping có thể trái điều khoản của store: tần suất thấp, dùng cá nhân,
  không bán lại dữ liệu.
