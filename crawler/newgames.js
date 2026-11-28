// Bảng điểm game mới: với mỗi game ra mắt trong 45 ngày gần đây, tóm tắt nó đã đi tới đâu
// (hạng cao nhất, số nước, đã vào bảng doanh thu chưa, hạng ở ngày thứ 7, 14, 30).
import { addDays } from './lib.js';

export const SCORE_DAYS = 45;
const CHECKPOINTS = [7, 14, 30];

const better = (cur, rank) => !cur || rank < cur[0];

// launches: Map(app_id -> [lý do, ngày ra mắt]). snaps và genreSnaps: Map(ngày -> dòng).
// Trả về mảng đã xếp theo hạng cao nhất từng đạt.
export function scorecard({ date, snaps, genreSnaps, launches }) {
  const dates = [...new Set([...snaps.keys(), ...genreSnaps.keys()])].filter((d) => d <= date).sort();
  const stat = new Map();
  for (const id of launches.keys()) stat.set(id, { days: 0, byDay: new Map(), peak: null, gross: null, genrePeak: null, most: 0 });

  for (const d of dates) {
    const day = new Map(); // app_id -> vị trí tốt nhất trong ngày
    const at = (id) => day.get(id) ?? day.set(id, { free: null, gross: null, genre: null, countries: new Set() }).get(id);
    for (const r of snaps.get(d) ?? []) {
      if (!stat.has(r.app_id)) continue;
      const x = at(r.app_id);
      x.countries.add(r.country);
      if (r.chart === 'free' && better(x.free, r.rank)) x.free = [r.rank, r.country];
      if (r.chart === 'grossing' && better(x.gross, r.rank)) x.gross = [r.rank, r.country];
    }
    for (const r of genreSnaps.get(d) ?? []) {
      if (!stat.has(r.app_id)) continue;
      const x = at(r.app_id);
      x.countries.add(r.country);
      if (better(x.genre, r.rank)) x.genre = [r.rank, r.country, r.chart];
    }
    for (const [id, x] of day) {
      const s = stat.get(id);
      s.days++;
      s.byDay.set(d, x);
      s.most = Math.max(s.most, x.countries.size);
      if (x.free && better(s.peak, x.free[0])) s.peak = [...x.free, d];
      if (x.gross && better(s.gross, x.gross[0])) s.gross = [...x.gross, d];
      if (x.genre && better(s.genrePeak, x.genre[0])) s.genrePeak = [...x.genre, d];
    }
  }

  // Mốc so sánh xu hướng: ngày có dữ liệu cũ nhất trong 7 ngày gần đây.
  const baseDate = dates.find((d) => d >= addDays(date, -7) && d < date) ?? null;
  const place = (x) => (x?.free ? [...x.free, 'free'] : x?.genre ?? null);

  const out = [];
  for (const [id, [why, launch]] of launches) {
    const s = stat.get(id);
    if (!s.days) continue; // chưa từng vào bảng nào: không có gì để chấm
    const now = s.byDay.get(date);
    const before = baseDate ? s.byDay.get(baseDate) : null;
    // Hạng ở ngày thứ N sau khi ra mắt: [hạng, nước, bảng]; 0 = ngoài bảng;
    // null = chưa tới ngày đó hoặc hôm đó không có dữ liệu.
    const cp = CHECKPOINTS.map((n) => {
      const target = addDays(launch, n);
      if (target > date || target < dates[0]) return null;
      const d = dates.find((x) => x >= target && x <= addDays(target, 1));
      return d ? place(s.byDay.get(d)) ?? 0 : null;
    });
    out.push({
      id,
      w: why,
      l: launch,
      d: s.days,
      p: s.peak,
      gp: s.genrePeak,
      n: place(now),
      c: now ? now.countries.size : 0,
      cm: s.most,
      g: s.gross,
      gn: now?.gross ?? null,
      cp,
      // Thay đổi hạng miễn phí tốt nhất so với mốc; null nếu một trong hai ngày không có hạng.
      t: now?.free && before?.free ? before.free[0] - now.free[0] : null,
    });
  }
  const key = (e) => (e.p ? e.p[0] : e.gp ? 1000 + e.gp[0] : 9999);
  return out.sort((a, b) => key(a) - key(b) || b.l.localeCompare(a.l));
}
