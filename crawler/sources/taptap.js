// Nguồn TapTap: API nội bộ của trang web, mỗi request tối đa 10 game.
// Hai bản riêng biệt: Trung Quốc (taptap.cn, mã "cn") và quốc tế (taptap.io, mã "ww").
// Bản quốc tế chỉ có một bảng chung toàn cầu, không chia theo nước.
import { sleep, retry } from '../lib.js';

export const id = 'taptap';

const PAGE = 10; // API từ chối limit lớn hơn 10
const HEADERS = {
  'user-agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36',
  accept: 'application/json',
};
const UID = '00000000-0000-4000-8000-000000000000';

// X-UA là tham số mà trang web tự gửi kèm mọi request; thiếu nó API trả lỗi.
const REGIONS = {
  cn: {
    base: 'https://www.taptap.cn',
    path: '/webapiv2/app-top/v2/hits',
    extra: '',
    xua: `V=1&PN=WebApp&LANG=zh_CN&VN_CODE=102&LOC=CN&PLT=PC&DS=Android&UID=${UID}&OS=Windows&OSV=10&DT=PC`,
    charts: ['hot', 'pop', 'new', 'reserve', 'sell', 'exclusive'],
    prefix: '',
  },
  ww: {
    base: 'https://www.taptap.io',
    path: '/webapiv2/i/app-top/v2/hits',
    extra: '&platform=android',
    xua: `V=1&PN=WebAppIntl2&LANG=en_US&VN_CODE=115&VN=0.1.0&LOC=US&PLT=PC&DS=Android&UID=${UID}&CURR=&DT=PC&OS=Windows&OSV=10`,
    charts: ['hot', 'new', 'beta', 'sell', 'reserve'],
    prefix: 'i', // id của hai bản là hai dãy số riêng, thêm tiền tố để không trùng nhau
  },
};

async function getPage(region, chart, from) {
  const url =
    `${region.base}${region.path}?from=${from}&limit=${PAGE}${region.extra}` +
    `&type_name=${chart}&X-UA=${encodeURIComponent(region.xua)}`;
  const res = await fetch(url, {
    headers: { ...HEADERS, referer: `${region.base}/top/${chart}` },
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = await res.json();
  if (!json.success) throw new Error(json.data?.msg ?? 'API báo lỗi');
  return json.data?.list ?? [];
}

export async function fetchCharts(cfg, log) {
  const rows = [];
  const apps = {};
  const errors = [];
  const partial = [];
  for (const country of cfg.countries) {
    const region = REGIONS[country];
    if (!region) {
      errors.push(`${country}: không có bản TapTap này`);
      continue;
    }
    for (const chart of cfg.charts.filter((c) => region.charts.includes(c))) {
      const found = [];
      try {
        for (let from = 0; from < cfg.limit; from += PAGE) {
          const list = await retry(() => getPage(region, chart, from));
          for (const item of list) {
            const a = item.app;
            if (!a?.id || item.is_ad) continue;
            const appId = region.prefix + a.id;
            if (found.includes(appId)) continue;
            found.push(appId);
            const score = Number(a.stat?.rating?.score);
            apps[appId] ??= {
              name: a.title ?? '',
              developer: '',
              genre: a.tags?.find((t) => t.value !== "Editors' Choice")?.value ?? null,
              icon: a.icon?.medium_url ?? a.icon?.url ?? '',
              url: `${region.base}/app/${a.id}`,
              bundle_id: a.identifier || null,
              itunes_id: a.itunes_id || null,
              released: a.released_time ? new Date(a.released_time * 1000).toISOString().slice(0, 10) : null,
              score: score > 0 ? score / 2 : null, // TapTap chấm thang 10, quy về thang 5
              reserves: a.stat?.reserve_count || null,
              fans: a.stat?.fans_count || null,
              country,
            };
          }
          await sleep(cfg.delayMs);
          // Một trang có thể thiếu vài dòng vì quảng cáo bị lọc; chỉ dừng khi trang rỗng.
          if (!list.length) break;
        }
        if (!found.length) throw new Error('bảng rỗng');
        log(`${country}/${chart}: ${found.length} game`);
      } catch (e) {
        errors.push(`${country}/${chart}: ${e.message}`);
        partial.push(`${country}|${chart}`);
        log(`${country}/${chart}: LỖI ${e.message} (lấy được ${found.length} game)`);
      }
      // Bảng lỗi giữa chừng vẫn trả phần đã lấy; run.js chỉ dùng nó khi chưa có bản đầy đủ hơn trong ngày.
      found.forEach((appId, i) => rows.push({ country, chart, rank: i + 1, app_id: appId }));
    }
  }
  return { rows, apps, errors, partial };
}
