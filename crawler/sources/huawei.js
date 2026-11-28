// Nguồn Huawei AppGallery: bảng "Game Rankings" của trang appgallery.huawei.com/Top.
// AppGallery chỉ có một bảng game chung và tự chọn vùng theo địa chỉ IP của máy gọi,
// nên dữ liệu chạy trên máy ở Việt Nam và trên máy chủ GitHub có thể khác nhau.
import { sleep, retry } from '../lib.js';

export const id = 'huawei';

const BASE = 'https://web-dra.hispace.dbankcloud.com/edge';
const RANKING_URI = 'automore|doublecolumncard|903220|A02000';
const PAGE = 25;
const HEADERS = {
  'user-agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36',
  origin: 'https://appgallery.huawei.com',
  referer: 'https://appgallery.huawei.com/',
  accept: 'application/json, text/plain, */*',
};

// Trang web xin một mã tạm trước, rồi gửi kèm mã đó trong mọi request lấy dữ liệu.
async function getInterfaceCode() {
  const res = await fetch(`${BASE}/webedge/getInterfaceCode`, {
    method: 'POST',
    headers: { ...HEADERS, 'content-type': 'application/json' },
    body: JSON.stringify({ params: {}, zone: '', locale: 'en_US' }),
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) throw new Error(`mã truy cập: HTTP ${res.status}`);
  const code = (await res.text()).replace(/"/g, '');
  if (!code) throw new Error('mã truy cập rỗng');
  return code;
}

async function getPage(code, page) {
  const q = new URLSearchParams({
    method: 'internal.getTabDetail',
    serviceType: '20',
    reqPageNum: String(page),
    uri: RANKING_URI,
    maxResults: String(PAGE),
    zone: '',
    locale: 'en_US',
  });
  const res = await fetch(`${BASE}/uowap/index?${q}`, {
    headers: { ...HEADERS, 'interface-code': `${code}_${Date.now()}` },
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = await res.json();
  if (json.rtnCode !== 0) throw new Error(`rtnCode ${json.rtnCode}`);
  return {
    cards: (json.layoutData ?? []).flatMap((l) => l.dataList ?? []),
    hasNext: json.hasNextPage === 1,
  };
}

export async function fetchCharts(cfg, log) {
  const rows = [];
  const apps = {};
  const errors = [];
  const country = 'ww';
  const chart = 'top';
  const found = [];
  const partial = [];
  // Chặn trên số trang, phòng khi API cứ báo còn trang mà không trả thêm game mới.
  const maxPages = Math.ceil(cfg.limit / PAGE) + 4;
  try {
    const code = await retry(getInterfaceCode);
    for (let page = 1; found.length < cfg.limit && page <= maxPages; page++) {
      const { cards, hasNext } = await retry(() => getPage(code, page));
      for (const c of cards) {
        if (!c.appid || found.includes(c.appid) || found.length >= cfg.limit) continue;
        found.push(c.appid);
        const stars = Number(c.stars);
        apps[c.appid] ??= {
          name: c.name ?? '',
          developer: '',
          genre: c.kindName || c.tagName || null,
          icon: c.icon ?? '',
          url: `https://appgallery.huawei.com/app/${c.appid}`,
          bundle_id: c.package || null,
          installs: c.downCountDesc || null,
          score: stars > 0 ? stars : null,
          country,
        };
      }
      await sleep(cfg.delayMs);
      if (!hasNext || !cards.length) break;
    }
    if (!found.length) throw new Error('bảng rỗng');
    log(`${country}/${chart}: ${found.length} game`);
  } catch (e) {
    errors.push(`${country}/${chart}: ${e.message}`);
    partial.push(`${country}|${chart}`);
    log(`${country}/${chart}: LỖI ${e.message} (lấy được ${found.length} game)`);
  }
  found.forEach((appId, i) => rows.push({ country, chart, rank: i + 1, app_id: appId }));
  return { rows, apps, errors, partial };
}
