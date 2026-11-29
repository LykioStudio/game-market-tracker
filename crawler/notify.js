// Gửi tin Telegram: mỗi ngày một tin tổng hợp, và cảnh báo khi một nguồn lỗi 2 lần liên tiếp.
// Cần hai biến môi trường TELEGRAM_BOT_TOKEN và TELEGRAM_CHAT_ID
// (GitHub Secrets khi chạy trên Actions, file .env ở thư mục gốc khi chạy trên máy).
import path from 'node:path';
import fs from 'node:fs';
import { ROOT } from './lib.js';

const COUNTRY = {
  us: 'Mỹ', jp: 'Nhật', kr: 'Hàn', tw: 'Đài Loan', cn: 'Trung Quốc', de: 'Đức', gb: 'Anh',
  fr: 'Pháp', br: 'Brazil', in: 'Ấn Độ', id: 'Indonesia', th: 'Thái Lan', vn: 'Việt Nam',
  ww: 'Quốc tế',
};
const CHART = {
  beta: 'beta', top: 'top game',
  free: 'miễn phí', paid: 'trả phí', grossing: 'doanh thu',
  hot: 'hot', pop: 'chơi nhiều', new: 'mới ra', reserve: 'đặt trước', sell: 'bán chạy', exclusive: 'độc quyền',
};
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
// Tên game, bấm được nếu game có link trên store.
const title = (x) => {
  const name = esc(x.name);
  return /^https?:\/\//.test(x.url ?? '') ? `<a href="${esc(x.url).replace(/"/g, '&quot;')}">${name}</a>` : name;
};
// Telegram tính giới hạn 4096 ký tự trên phần chữ hiển thị, không tính thẻ HTML.
const visible = (s) => s.replace(/<[^>]+>/g, '').length;
const where = (x) => `#${x.rank} ${CHART[x.chart] ?? x.chart}, ${COUNTRY[x.country] ?? x.country}`;

function credentials() {
  const envFile = path.join(ROOT, '.env');
  if (!process.env.TELEGRAM_BOT_TOKEN && fs.existsSync(envFile)) process.loadEnvFile(envFile);
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  return token && chatId ? { token, chatId } : null;
}

async function send({ token, chatId }, fullText) {
  // Telegram từ chối tin dài hơn 4096 ký tự; cắt theo dòng để không làm hỏng thẻ HTML.
  let text = fullText;
  if (visible(text) > 3900) {
    const lines = text.split('\n');
    while (lines.length > 1 && visible(lines.join('\n')) > 3850) lines.pop();
    text = lines.join('\n') + '\n…';
  }
  const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      text,
      parse_mode: 'HTML',
      link_preview_options: { is_disabled: true },
    }),
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`Telegram HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
}

export function buildSummary(summary, status, dashboardUrl) {
  const lines = [`<b>Game Market Tracker</b> · ${summary[0]?.date ?? ''}`];
  for (const s of summary) {
    const early = s.earlyCount ? ` (+${s.earlyCount} ở bảng thể loại)` : '';
    lines.push('', `<b>${esc(s.name)}</b>: ${s.games} game, ${s.freshCount} game mới${early}, ${s.risingCount} lượt đang nổi`);
    if (s.devNew?.length) {
      lines.push('Nhà phát hành đang theo dõi vừa ra game:');
      for (const x of s.devNew) lines.push(`• ${title(x)} (${esc(x.developer)})`);
    }
    const day = (d) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : '');
    if (s.storeNew?.length) {
      lines.push(`Vừa phát hành trên store (${s.storeNewCount} game, chưa vào bảng):`);
      for (const x of s.storeNew) lines.push(`• ${title(x)} (${[day(x.released), esc(x.developer)].filter(Boolean).join(', ')})`);
    }
    if (s.upcoming?.length) {
      lines.push(`Sắp ra mắt (${s.upcomingCount} game):`);
      for (const x of s.upcoming) {
        const when = x.released ? `dự kiến ${day(x.released)}` : 'đang mở đặt trước';
        lines.push(`• ${title(x)} (${[when, esc(x.developer)].filter(Boolean).join(', ')})`);
      }
    }
    if (s.fresh.length) {
      lines.push('Game mới trên bảng xếp hạng:');
      for (const x of s.fresh) lines.push(`• ${title(x)} (${where(x)})`);
    }
    if (s.watch?.length) {
      lines.push('Đang theo dõi:');
      for (const x of s.watch) {
        const d = typeof x.d1 === 'number' && x.d1 !== 0 ? (x.d1 > 0 ? ` ▲${x.d1}` : ` ▼${-x.d1}`) : '';
        lines.push(`• ${title(x)}${d} (${where(x)})`);
      }
    }
    if (s.rising.length) {
      lines.push('Đang nổi:');
      for (const x of s.rising) {
        const gain = x.gain === null ? 'mới vào bảng' : `▲${x.gain}`;
        lines.push(`• ${title(x)} ${gain} (${where(x)})`);
      }
    }
  }
  const bad = Object.entries(status.sources ?? {}).filter(([, v]) => v.status !== 'ok');
  if (bad.length) {
    lines.push('', 'Nguồn có vấn đề: ' + bad.map(([k, v]) => `${k} (${v.status})`).join(', '));
  }
  if (dashboardUrl) lines.push('', dashboardUrl);
  return lines.join('\n');
}

export async function notifyWeekly(report, dashboardUrl) {
  const cred = credentials();
  if (!cred) return;
  const lines = [`<b>Báo cáo tuần</b> · ${report.date}`, '', ...report.highlights.map((h) => `• ${esc(h)}`)];
  if (dashboardUrl) lines.push('', `${dashboardUrl}/reports/${report.file}`);
  await send(cred, lines.join('\n'));
  console.log('[notify] đã gửi báo cáo tuần');
}

// Trả về true nếu status đã thay đổi và cần ghi lại.
export async function notify({ summary, status, date, dashboardUrl, force = false }) {
  const cred = credentials();
  if (!cred) {
    console.log('[notify] chưa cấu hình Telegram, bỏ qua');
    return false;
  }
  let changed = false;
  status.notify ??= {};

  // Báo đúng một lần khi chuỗi lỗi chạm mốc 2.
  for (const [id, s] of Object.entries(status.sources ?? {})) {
    if (s.fail_streak === 2) {
      await send(cred, `⚠️ Nguồn <b>${esc(id)}</b> lỗi 2 lần liên tiếp.\n${esc((s.errors ?? []).slice(0, 3).join('\n'))}`);
      console.log(`[notify] đã báo lỗi nguồn ${id}`);
    }
  }

  if (summary?.length && (force || status.notify.last_summary !== date)) {
    await send(cred, buildSummary(summary, status, dashboardUrl));
    status.notify.last_summary = date;
    changed = true;
    console.log('[notify] đã gửi tin tổng hợp');
  }
  return changed;
}
