// Phân tích nâng cao (giai đoạn 5): soft launch, xu hướng thể loại, điểm doanh thu ước tính.
import { addDays } from './lib.js';

const SOFT_MAX_COUNTRIES = 3; // soft launch: chỉ có ở tối đa 3 nước
const SOFT_RELEASE_DAYS = 60; // phát hành trong 60 ngày
const SOFT_SEEN_DAYS = 30; // hoặc lần đầu thấy trong 30 ngày
const GENRE_TOP = 100;
const REVENUE_STORES = ['gplay', 'ios'];
const REVENUE_CHART = 'grossing';
const REVENUE_KEEP = 300;

// Game mới chỉ xuất hiện ở vài nước. Trả về [[id, [nước hiện tại], ngày, lý do, số nước lúc đầu]].
export function softLaunch({ date, baseline, rows, snaps, usedApps, countryCount, countryStart }) {
  if (countryCount < 5) return []; // store chỉ có 1-2 vùng thì khái niệm này vô nghĩa
  const releasedFrom = addDays(date, -SOFT_RELEASE_DAYS);
  const seenFrom = addDays(date, -SOFT_SEEN_DAYS);
  const candidates = new Map();
  for (const [appId, a] of Object.entries(usedApps)) {
    if (a.r && a.r >= releasedFrom && a.r <= date) candidates.set(appId, ['released', a.r]);
    else if (!a.r && a.f > baseline(appId) && a.f >= seenFrom) candidates.set(appId, ['seen', a.f]);
  }
  const now = new Map();
  for (const r of rows) {
    // Soft launch là chuyện của game miễn phí; game trả phí chỉ bán ở một nước thì không tính.
    if (r.chart === 'paid') continue;
    if (candidates.has(r.app_id)) (now.get(r.app_id) ?? now.set(r.app_id, new Set()).get(r.app_id)).add(r.country);
  }
  // Số nước vào ngày đầu tiên game xuất hiện trong lịch sử, để thấy nó có đang lan ra không.
  const first = new Map();
  for (const d of [...snaps.keys()].sort()) {
    const today = new Map();
    for (const r of snaps.get(d)) {
      if (candidates.has(r.app_id) && !first.has(r.app_id)) {
        (today.get(r.app_id) ?? today.set(r.app_id, new Set()).get(r.app_id)).add(r.country);
      }
    }
    for (const [appId, set] of today) first.set(appId, { n: set.size, d });
  }
  const out = [];
  for (const [appId, [why, when]] of candidates) {
    const countries = [...(now.get(appId) ?? [])];
    if (!countries.length) continue;
    // Nước được thêm vào danh sách theo dõi sau ngày game xuất hiện: không biết lúc đầu game đã
    // có ở đó chưa. Chỉ coi là đang lan ra khi số nước tăng ở những nước đã theo dõi từ trước.
    const seen = first.get(appId);
    const late = seen ? countries.filter((c) => (countryStart?.get(c) ?? '') > seen.d).length : 0;
    const grew = seen && countries.length - late > seen.n;
    const started = !seen ? countries.length : grew ? seen.n : seen.n + late;
    if (Math.min(started, countries.length) <= SOFT_MAX_COUNTRIES) out.push([appId, countries, when, why, started]);
  }
  return out.sort((a, b) => b[2].localeCompare(a[2]));
}

// Số game mỗi thể loại trong top 100, hiện tại và ở mốc so sánh.
// Trả về { nước: { bảng: [[thể loại, số hiện tại, số ở mốc | null]] } }.
export function genreTrends({ store, rows, baseRows, apps }) {
  const count = (list) => {
    const out = {};
    for (const r of list ?? []) {
      if (r.rank > GENRE_TOP) continue;
      const genre = apps[`${store}:${r.app_id}`]?.genre || 'Chưa rõ';
      const slot = ((out[r.country] ??= {})[r.chart] ??= {});
      slot[genre] = (slot[genre] ?? 0) + 1;
    }
    return out;
  };
  const now = count(rows);
  const base = baseRows ? count(baseRows) : null;
  const out = {};
  for (const [country, charts] of Object.entries(now)) {
    for (const [chart, genres] of Object.entries(charts)) {
      const before = base?.[country]?.[chart];
      const names = new Set([...Object.keys(genres), ...Object.keys(before ?? {})]);
      (out[country] ??= {})[chart] = [...names]
        .map((g) => [g, genres[g] ?? 0, before ? before[g] ?? 0 : null])
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    }
  }
  return out;
}

// Điểm doanh thu ước tính: tổng theo nước của trọng_số * hạng^-0.8 trên bảng doanh thu,
// cộng cả Android và iOS của cùng một game. Là điểm tương đối, không phải tiền.
function scores(storeRows, weights, groupOf) {
  const totals = new Map();
  for (const store of REVENUE_STORES) {
    for (const r of storeRows[store] ?? []) {
      if (r.chart !== REVENUE_CHART) continue;
      const group = groupOf(`${store}:${r.app_id}`);
      const t = totals.get(group) ?? totals.set(group, { group, total: 0, gplay: 0, ios: 0 }).get(group);
      const points = (weights[r.country] ?? weights.default ?? 0.05) * Math.pow(r.rank, -0.8);
      t.total += points;
      t[store] += points;
    }
  }
  return [...totals.values()].sort((a, b) => b.total - a.total);
}

export function revenueTable({ current, base, weights, groupOf, apps, onChart }) {
  const now = scores(current, weights, groupOf);
  if (!now.length) return [];
  // Nước chưa có dữ liệu ở mốc so sánh (mới thêm vào) thì mượn bảng hiện tại, để thứ hạng chỉ
  // đổi vì game lên xuống chứ không phải vì danh sách nước dài ra.
  const filled = {};
  for (const store of base ? REVENUE_STORES : []) {
    const old = base[store] ?? [];
    const had = new Set(old.filter((r) => r.chart === REVENUE_CHART).map((r) => r.country));
    filled[store] = [...old, ...(current[store] ?? []).filter((r) => !had.has(r.country))];
  }
  const before = base ? scores(filled, weights, groupOf) : null;
  const prevRank = new Map((before ?? []).map((t, i) => [t.group, i + 1]));
  const top = now[0].total;
  const pct = (v) => Math.round((v / top) * 1000) / 10;
  return now.slice(0, REVENUE_KEEP).map((t) => {
    // Lấy tên từ bản Google Play (tiếng Anh) nếu có, không thì bản iOS.
    const members = t.group.filter((k) => REVENUE_STORES.some((s) => k.startsWith(s + ':')) && onChart.has(k));
    const main = members.find((k) => k.startsWith('gplay:')) ?? members[0] ?? t.group[0];
    const a = apps[main] ?? {};
    return {
      n: a.name ?? main,
      d: a.developer ?? '',
      g: a.genre ?? members.map((k) => apps[k]?.genre).find(Boolean) ?? '',
      i: a.icon ?? '',
      s: pct(t.total),
      a: pct(t.gplay),
      o: pct(t.ios),
      p: before ? prevRank.get(t.group) ?? 0 : null, // hạng ở mốc so sánh; 0 = chưa có; null = không có mốc
      m: members.map((k) => [k.slice(0, k.indexOf(':')), k.slice(k.indexOf(':') + 1)]),
    };
  });
}
