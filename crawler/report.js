// Báo cáo tuần: một trang HTML tĩnh trong docs/reports/, tạo từ dữ liệu analyze vừa tính.
// Tự chạy vào thứ Hai (xem run.js). Tạo tay: node report.js
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROOT, DOCS_DATA, readJson, writeJson } from './lib.js';

const REPORTS = path.join(ROOT, 'docs', 'reports');
const COUNTRY = {
  us: 'Mỹ', jp: 'Nhật Bản', kr: 'Hàn Quốc', tw: 'Đài Loan', cn: 'Trung Quốc', de: 'Đức', gb: 'Anh',
  fr: 'Pháp', br: 'Brazil', in: 'Ấn Độ', id: 'Indonesia', th: 'Thái Lan', vn: 'Việt Nam', ww: 'Quốc tế',
  ca: 'Canada', au: 'Úc', mx: 'Mexico', es: 'Tây Ban Nha', it: 'Ý', tr: 'Thổ Nhĩ Kỳ', sa: 'Ả Rập Xê Út', ph: 'Philippines', my: 'Malaysia',
};
const CHART = {
  free: 'Miễn phí', paid: 'Trả phí', grossing: 'Doanh thu', hot: 'Hot', pop: 'Chơi nhiều', new: 'Mới ra',
  reserve: 'Đặt trước', sell: 'Bán chạy', exclusive: 'Độc quyền', beta: 'Beta', top: 'Top game',
};
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const dmy = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '');
const table = (head, rows) =>
  rows.length
    ? `<table><thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows
        .map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`)
        .join('')}</tbody></table>`
    : '<p class="muted">Chưa có dữ liệu cho mục này.</p>';

// Hạng tốt nhất hiện tại của một game trong một store.
function bestPlace(store, appId) {
  let best = null;
  for (const [country, charts] of Object.entries(store.ranks)) {
    for (const [chart, list] of Object.entries(charts)) {
      const i = list.findIndex((x) => x[0] === appId);
      if (i !== -1 && (!best || i + 1 < best.rank)) best = { rank: i + 1, country, chart };
    }
  }
  return best ? `#${best.rank} ${CHART[best.chart] ?? best.chart}, ${COUNTRY[best.country] ?? best.country}` : '';
}

export function buildReport(today) {
  const index = readJson(path.join(DOCS_DATA, 'index.json'));
  const revenue = readJson(path.join(DOCS_DATA, 'revenue.json'), { list: [] });
  const stores = index.stores.map((s) => ({ ...s, data: readJson(path.join(DOCS_DATA, `${s.id}.json`)) }));
  // Tên file theo ngày chạy (nếu có), để run.js kiểm tra "đã tạo chưa" bằng đúng ngày đó.
  const date = today ?? index.stores.map((s) => s.date).sort().at(-1);
  const days = Math.max(...index.stores.map((s) => s.days));
  const sections = [];
  const highlights = []; // vài dòng cho tin Telegram

  // 1. Điểm doanh thu
  const hasBase = revenue.list.some((g) => g.p !== null);
  const move = (g, i) => (g.p === null ? '' : g.p === 0 ? 'mới vào' : g.p === i + 1 ? '–' : g.p > i + 1 ? `▲ ${g.p - i - 1}` : `▼ ${i + 1 - g.p}`);
  sections.push(
    '<h2>Top 15 điểm doanh thu ước tính</h2>' +
      '<p class="muted">Gộp bảng Doanh thu của Google Play và App Store ở mọi nước. Game đứng đầu là 100 điểm; đây không phải số tiền.</p>' +
      table(
        ['#', 'Game', 'Nhà phát hành', 'Điểm', 'So với tuần trước'],
        revenue.list.slice(0, 15).map((g, i) => [i + 1, esc(g.n), esc(g.d), g.s.toFixed(1), move(g, i)])
      )
  );
  highlights.push(`Doanh thu: ${revenue.list.slice(0, 3).map((g) => g.n).join(', ')}`);
  if (hasBase) {
    const movers = revenue.list
      .map((g, i) => ({ g, i, gain: g.p ? g.p - (i + 1) : 0 }))
      .filter((x) => x.i < 100 && x.gain >= 5)
      .sort((a, b) => b.gain - a.gain)
      .slice(0, 10);
    sections.push(
      '<h2>Tăng hạng doanh thu mạnh nhất (trong top 100)</h2>' +
        table(['Game', 'Hạng hiện tại', 'Tăng'], movers.map((x) => [esc(x.g.n), x.i + 1, `▲ ${x.gain}`]))
    );
    if (movers[0]) highlights.push(`Tăng hạng doanh thu: ${movers.slice(0, 3).map((x) => `${x.g.n} ▲${x.gain}`).join(', ')}`);
  }

  // 2. Theo từng store
  for (const s of stores) {
    const d = s.data;
    const name = (id) => esc(d.apps[id]?.n ?? id);
    const parts = [`<h2>${esc(s.name)}</h2>`];
    parts.push(
      '<h3>Game mới nổi bật</h3>' +
        table(
          ['Game', 'Vì sao là mới', 'Hạng tốt nhất'],
          d.fresh
            .map(([id, why, when]) => ({ id, why, when, place: bestPlace(d, id) }))
            .sort((a, b) => parseInt(a.place.slice(1)) - parseInt(b.place.slice(1)))
            .slice(0, 10)
            .map((x) => [name(x.id), `${x.why === 'released' ? 'Phát hành' : 'Lần đầu thấy'} ${dmy(x.when)}`, x.place])
        )
    );
    const rising = Object.entries(d.rising)
      .flatMap(([country, list]) => list.map((x) => ({ x, country })))
      .sort((a, b) => (b.x[3] ?? 0) - (a.x[3] ?? 0))
      .filter((e, i, all) => all.findIndex((o) => o.x[0] === e.x[0]) === i)
      .slice(0, 10);
    parts.push(
      '<h3>Đang nổi</h3>' +
        table(
          ['Game', 'Bảng', 'Hạng', 'Thay đổi'],
          rising.map(({ x, country }) => [
            name(x[0]),
            `${CHART[x[1]] ?? x[1]}, ${COUNTRY[country] ?? country}`,
            `#${x[2]}`,
            (x[3] !== null ? `▲ ${x[3]}` : '') + (x[4] ? ' vào top 50' : ''),
          ])
        )
    );
    if (d.soft.length) {
      parts.push(
        '<h3>Ứng viên soft launch</h3>' +
          table(
            ['Game', 'Đang có ở', 'Lúc đầu', 'Ngày'],
            d.soft.slice(0, 10).map(([id, countries, when, , started]) => [
              name(id),
              esc(countries.map((c) => COUNTRY[c] ?? c).join(', ')),
              `${started} nước`,
              dmy(when),
            ])
          )
      );
    }
    // Thể loại thay đổi nhiều nhất trong top 100 của bảng đầu tiên ở nước đầu tiên
    const country = d.countries[0];
    const chart = d.charts.includes('grossing') ? 'grossing' : d.charts[0];
    const shifts = (d.genres[country]?.[chart] ?? [])
      .filter((x) => x[2] !== null && x[1] !== x[2])
      .sort((a, b) => Math.abs(b[1] - b[2]) - Math.abs(a[1] - a[2]))
      .slice(0, 6);
    if (shifts.length) {
      parts.push(
        `<h3>Thể loại thay đổi (top 100 ${esc(CHART[chart] ?? chart)}, ${esc(COUNTRY[country] ?? country)})</h3>` +
          table(['Thể loại', 'Số game', 'Thay đổi'], shifts.map((x) => [esc(x[0]), x[1], x[1] > x[2] ? `▲ ${x[1] - x[2]}` : `▼ ${x[2] - x[1]}`]))
      );
    }
    sections.push(parts.join(''));
    if (d.fresh.length || rising.length) highlights.push(`${s.name}: ${d.fresh.length} game mới, ${rising.length ? 'nổi nhất ' + d.apps[rising[0].x[0]].n : 'chưa có game nổi'}`);
  }

  // 3. Tình trạng nguồn
  sections.push(
    '<h2>Tình trạng nguồn dữ liệu</h2>' +
      table(
        ['Nguồn', 'Trạng thái', 'Số ngày đã tích lũy'],
        index.stores.map((s) => [esc(s.name), esc(index.status[s.id]?.status ?? 'chưa rõ'), s.days])
      )
  );

  const note =
    days < 8
      ? `<p class="warn">Lưu ý: mới có ${days} ngày dữ liệu, nên các mục so sánh theo tuần (thay đổi hạng, đang nổi, thể loại) còn trống hoặc chưa đáng tin.</p>`
      : '';
  const html = `<!doctype html>
<html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>Báo cáo tuần ${dmy(date)} · Game Market Tracker</title>
<style>
body{margin:0;background:#f6f7f9;color:#16181d;font:15px/1.5 system-ui,"Segoe UI",Roboto,sans-serif}
main{max-width:860px;margin:0 auto;padding:24px 16px 56px}
h1{font-size:24px;margin:0 0 4px}h2{font-size:18px;margin:32px 0 8px;padding-top:16px;border-top:1px solid #e5e7eb}
h3{font-size:15px;margin:20px 0 6px}.muted{color:#6b7280;font-size:13px;margin:4px 0 10px}
.warn{background:#fef3c7;color:#92400e;padding:10px 14px;border-radius:8px;font-size:14px}
table{width:100%;border-collapse:collapse;background:#fff;border:1px solid #e5e7eb;border-radius:8px;overflow:hidden}
th{text-align:left;font-size:12px;color:#6b7280;text-transform:uppercase;padding:8px 10px;border-bottom:1px solid #e5e7eb}
td{padding:7px 10px;border-bottom:1px solid #eef0f3}tr:last-child td{border-bottom:0}a{color:#2563eb}
@media (prefers-color-scheme:dark){body{background:#0f1115;color:#e8eaed}table{background:#181b21;border-color:#2a2e37}
th{border-color:#2a2e37;color:#9aa1ad}td{border-color:#23272f}h2{border-color:#2a2e37}.muted{color:#9aa1ad}a{color:#5b8def}
.warn{background:#453a12;color:#fcd34d}}
</style></head><body><main>
<h1>Báo cáo tuần</h1>
<p class="muted">Dữ liệu tới ngày ${dmy(date)} · <a href="../">Mở dashboard</a></p>
${note}
${sections.join('\n')}
</main></body></html>
`;
  return { date, html, highlights, days };
}

export function writeReport(today) {
  const report = buildReport(today);
  const file = `${report.date}.html`;
  fs.mkdirSync(REPORTS, { recursive: true });
  fs.writeFileSync(path.join(REPORTS, file), report.html);
  const list = readJson(path.join(REPORTS, 'index.json'), []).filter((r) => r.date !== report.date);
  list.unshift({ date: report.date, file });
  writeJson(path.join(REPORTS, 'index.json'), list.sort((a, b) => b.date.localeCompare(a.date)));
  console.log(`[report] đã tạo docs/reports/${file}`);
  return { ...report, file };
}

export const reportExists = (date) => fs.existsSync(path.join(REPORTS, `${date}.html`));

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) writeReport();
