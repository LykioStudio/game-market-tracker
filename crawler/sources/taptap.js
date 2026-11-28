// Nguồn TapTap Trung Quốc (taptap.cn): API nội bộ của trang web, mỗi request tối đa 10 game.
// Bản quốc tế (taptap.io) dùng API khác và chưa được hỗ trợ.
import { sleep, retry } from '../lib.js';

export const id = 'taptap';

const BASE = 'https://www.taptap.cn';
const PAGE = 10; // API từ chối limit lớn hơn 10
const HEADERS = {
  'user-agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36',
  accept: 'application/json',
};
// Tham số X-UA mà trang web tự gửi kèm mọi request; thiếu nó API trả lỗi.
const X_UA = encodeURIComponent(
  'V=1&PN=WebApp&LANG=zh_CN&VN_CODE=102&LOC=CN&PLT=PC&DS=Android&UID=00000000-0000-4000-8000-000000000000&OS=Windows&OSV=10&DT=PC'
);

async function getPage(chart, from) {
  const url = `${BASE}/webapiv2/app-top/v2/hits?from=${from}&limit=${PAGE}&type_name=${chart}&X-UA=${X_UA}`;
  const res = await fetch(url, {
    headers: { ...HEADERS, referer: `${BASE}/top/${chart}` },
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
  const country = 'cn';
  for (const chart of cfg.charts) {
    const found = [];
    try {
      for (let from = 0; from < cfg.limit; from += PAGE) {
        const list = await retry(() => getPage(chart, from));
        for (const item of list) {
          const a = item.app;
          if (!a?.id || item.is_ad) continue;
          const appId = String(a.id);
          if (found.includes(appId)) continue;
          found.push(appId);
          const score = Number(a.stat?.rating?.score);
          apps[appId] ??= {
            name: a.title ?? '',
            developer: '',
            genre: a.tags?.[0]?.value ?? null,
            icon: a.icon?.medium_url ?? a.icon?.url ?? '',
            url: `${BASE}/app/${appId}`,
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
        if (list.length < PAGE) break;
      }
      if (!found.length) throw new Error('bảng rỗng');
      log(`${country}/${chart}: ${found.length} game`);
    } catch (e) {
      errors.push(`${country}/${chart}: ${e.message}`);
      log(`${country}/${chart}: LỖI ${e.message} (lấy được ${found.length} game)`);
    }
    // Bảng lỗi giữa chừng vẫn giữ phần đã lấy, vì thứ hạng của phần đó là đúng.
    found.forEach((appId, i) => rows.push({ country, chart, rank: i + 1, app_id: appId }));
  }
  return { rows, apps, errors };
}
