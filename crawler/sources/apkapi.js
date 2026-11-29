// APK API (apkapi.com): API chính thức có danh sách app Google Play mới phát hành, cập nhật
// mỗi đêm. Gói miễn phí cho 1.000 token mỗi tháng; mỗi lần gọi /new tốn 2 token và trả tối đa
// 100 app, nên mỗi ngày chỉ gọi được khoảng 15 lần: xoay vòng qua các thể loại game.
// Cần biến môi trường APKAPI_KEY (GitHub Secret khi chạy trên Actions, file .env khi chạy
// trên máy). Chưa có key thì bỏ qua, không báo lỗi.
import path from 'node:path';
import fs from 'node:fs';
import gplay from 'google-play-scraper';
import { ROOT, addDays, sleep } from '../lib.js';

const BASE = 'https://apkapi.com/api/v1';
const CATEGORIES = Object.values(gplay.category).filter((c) => c.startsWith('GAME_'));
const MIN_TOKENS = 20; // còn ít hơn mức này thì dừng, để dành cho những ngày cuối tháng

function apiKey() {
  const envFile = path.join(ROOT, '.env');
  if (!process.env.APKAPI_KEY && fs.existsSync(envFile)) process.loadEnvFile(envFile);
  return process.env.APKAPI_KEY || null;
}

const first = (...values) => values.find((v) => v !== undefined && v !== null && v !== '') ?? null;
// GAME_ROLE_PLAYING -> "Role Playing", dùng khi API không kèm tên thể loại.
const genreName = (category) =>
  category.slice(5).toLowerCase().split('_').map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');

function appInfo(a, category) {
  const dev = a.developer;
  const installs = a.installs;
  return {
    name: first(a.title, a.name) ?? '',
    developer: first(typeof dev === 'object' ? dev?.name : dev, a.developer_name) ?? '',
    dev_id: first(typeof dev === 'object' ? dev?.id : null, a.developer_id),
    icon: first(a.icon, a.icon_url) ?? '',
    url: `https://play.google.com/store/apps/details?id=${a.id}`,
    genre: first(typeof a.category === 'object' ? a.category?.name : null, a.category_name, a.genre) ?? genreName(category),
    released: first(a.released, a.released_at, a.release_date)?.slice(0, 10) ?? null,
    updated: first(a.updated, a.updated_at)?.slice(0, 10) ?? null,
    installs: first(typeof installs === 'object' ? installs?.label : installs, a.installs_label),
    score: a.rating?.score > 0 ? a.rating.score : null,
    ratings: a.rating?.ratings ?? null,
    price: a.free === false ? a.price ?? null : 0,
    country: 'us',
  };
}

// state: phần của status.json mà hàm này tự ghi (ngày xem gần nhất của từng thể loại, số token còn).
// Trả về { apps, errors }, cùng dạng với fetchNewReleases của các nguồn khác.
export async function fetchNewGames(cfg, log, { date, state }) {
  const out = { apps: {}, errors: [] };
  const key = apiKey();
  if (!key) {
    log('APK API: chưa có APKAPI_KEY, bỏ qua');
    return out;
  }
  const checked = (state.categories ??= {});
  // Thể loại lâu chưa xem đi trước; mỗi thể loại tối đa một lần mỗi ngày.
  const todo = CATEGORIES.filter((c) => checked[c] !== date)
    .sort((a, b) => (checked[a] ?? '').localeCompare(checked[b] ?? ''))
    .slice(0, Math.max(0, (cfg.callsPerDay ?? 15) - (state.date === date ? state.calls ?? 0 : 0)));
  if (state.date !== date) Object.assign(state, { date, calls: 0 });

  for (const category of todo) {
    if (typeof state.tokens === 'number' && state.tokens < MIN_TOKENS) {
      log(`APK API: chỉ còn ${state.tokens} token trong tháng, dừng`);
      break;
    }
    const params = new URLSearchParams({
      category,
      since: addDays(date, -(cfg.windowDays ?? 10)),
      sort: 'released',
      order: 'desc',
      per: '100',
    });
    if (cfg.minInstalls) params.set('min_installs', String(cfg.minInstalls));
    try {
      const res = await fetch(`${BASE}/new?${params}`, {
        headers: { 'x-api-key': key },
        signal: AbortSignal.timeout(30000),
      });
      const json = await res.json().catch(() => ({}));
      const left = Number(res.headers.get('x-tokens-remaining') ?? json._tokens?.available ?? json._tokens?.remaining);
      if (Number.isFinite(left)) state.tokens = left;
      // Hết token hoặc key sai thì các lần gọi sau cũng hỏng: dừng luôn.
      if ([401, 402, 403].includes(res.status)) {
        out.errors.push(`apkapi: ${json.code ?? res.status} ${json.error ?? ''}`.trim());
        log(`APK API: LỖI ${json.code ?? res.status}, dừng`);
        break;
      }
      if (!res.ok || !json.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
      state.calls++;
      checked[category] = date;
      let n = 0;
      for (const a of json.results ?? []) {
        if (!a?.id) continue;
        out.apps[a.id] ??= appInfo(a, category);
        n++;
      }
      log(`APK API ${category}: ${n} game mới phát hành (tổng ${json.total ?? '?'})`);
    } catch (e) {
      out.errors.push(`apkapi/${category}: ${e.message}`);
      log(`APK API ${category}: LỖI ${e.message}`);
    }
    await sleep(cfg.delayMs ?? 2500); // gói miễn phí: 30 lần gọi mỗi phút
  }
  return out;
}
