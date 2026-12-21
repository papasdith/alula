#!/usr/bin/env node
/**
 * Alula 35 人課堂即時互動壓力測試腳本（階段一：零真人自動壓測）
 *
 * 模擬 35 位真實 iPad 學生：
 * 1. 各自建立獨立匿名 Session（與真實 35 部 iPad 相同）
 * 2. 透過 join_lesson_by_code RPC 加入你指定嘅測試課堂
 * 3. 訂閱 Realtime Broadcast 房間 `alula-live:<lessonId>`
 * 4. 每 ~2.5 秒畫一筆（20–30 點筆跡）並即時 Broadcast（0 DB 寫入）
 * 5. 每 ~15 秒 ± 4 秒隨機錯峰將整頁快照 Upsert 寫入 Supabase DB（不含 .select('*')）
 * 6. 每 10 秒及結束時輸出連線成功率、Broadcast 次數、DB 寫入次數、平均／P95 延遲與總流量
 *
 * 用法：
 *   npm run stress:35 -- --code=你的課堂代碼
 *   npm run stress:35 -- --code=ABCD --students=35 --duration=120
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

function loadEnvFiles() {
  for (const fname of ['.env.local', '.env']) {
    const full = path.join(rootDir, fname);
    if (!fs.existsSync(full)) continue;
    const raw = fs.readFileSync(full, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      let val = trimmed.slice(eq + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (!(key in process.env)) {
        process.env[key] = val;
      }
    }
  }
}

function parseArgs(argv) {
  const out = {
    code: '',
    students: 35,
    duration: 90,
    strokeMs: 2500,
    saveMs: 15000,
  };
  for (const arg of argv) {
    if (arg.startsWith('--code=')) out.code = arg.slice(7).trim().toUpperCase();
    else if (arg.startsWith('--students=')) out.students = Math.max(1, Number(arg.slice(11)) || 35);
    else if (arg.startsWith('--duration=')) out.duration = Math.max(15, Number(arg.slice(11)) || 90);
    else if (arg.startsWith('--stroke-ms=')) out.strokeMs = Math.max(500, Number(arg.slice(12)) || 2500);
    else if (arg.startsWith('--save-ms=')) out.saveMs = Math.max(3000, Number(arg.slice(10)) || 15000);
  }
  return out;
}

function makeFakeStroke(studentIdx, strokeIdx) {
  const baseX = 0.08 + ((studentIdx % 5) * 0.17) + Math.random() * 0.05;
  const baseY = 0.12 + ((strokeIdx % 12) * 0.065) + Math.random() * 0.02;
  const pointCount = 18 + Math.floor(Math.random() * 14);
  const points = [];
  for (let i = 0; i < pointCount; i++) {
    const t = i / (pointCount - 1);
    points.push({
      x: Number(Math.min(0.95, Math.max(0.05, baseX + t * 0.12)).toFixed(4)),
      y: Number(
        Math.min(0.95, Math.max(0.05, baseY + Math.sin(t * Math.PI * 2) * 0.012)).toFixed(4),
      ),
      p: Number((0.45 + Math.random() * 0.35).toFixed(2)),
    });
  }
  return {
    id: `st_${studentIdx}_${strokeIdx}_${Date.now().toString(36)}`,
    tool: 'pen',
    color: '#1D4ED8',
    widthRatio: 0.0028,
    points,
  };
}

function percentile(values, p) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return sorted[idx];
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  loadEnvFiles();
  const cfg = parseArgs(process.argv.slice(2));

  if (!cfg.code) {
    console.error('❌ 請提供測試功課嘅課堂代碼，例如：');
    console.error('   npm run stress:35 -- --code=ABCD');
    process.exit(1);
  }

  const supabaseUrl = process.env.VITE_SUPABASE_URL;
  const supabaseAnonKey = process.env.VITE_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !supabaseAnonKey) {
    console.error('❌ 找不到 VITE_SUPABASE_URL 或 VITE_SUPABASE_ANON_KEY（請確認 .env.local 存在）');
    process.exit(1);
  }

  console.log('======================================================');
  console.log('🚀 Alula 35 人課堂即時互動壓測（階段一：模擬壓測）');
  console.log('======================================================');
  console.log(`課堂代碼：${cfg.code}`);
  console.log(`模擬學生：${cfg.students} 人`);
  console.log(`測試時長：${cfg.duration} 秒`);
  console.log(`畫筆頻率：每人每 ~${cfg.strokeMs}ms 畫 1 筆（即時 Broadcast）`);
  console.log(`落盤頻率：每人每 ~${cfg.saveMs}ms ± 4000ms 寫入 1 次快照（DB Upsert）`);
  console.log('------------------------------------------------------');

  const stats = {
    joined: 0,
    joinFailed: 0,
    realtimeReady: 0,
    broadcastSent: 0,
    broadcastErrors: 0,
    broadcastBytes: 0,
    dbWrites: 0,
    dbErrors: 0,
    dbBytes: 0,
    dbLatenciesMs: [],
  };

  const workers = [];
  const waveSize = 5;

  console.log(`⏳ 正在分批模擬 ${cfg.students} 位學生掃 QR Code 入房（每批 ${waveSize} 人）…`);

  for (let i = 0; i < cfg.students; i += waveSize) {
    const batch = [];
    for (let j = i; j < Math.min(cfg.students, i + waveSize); j++) {
      const idx = j + 1;
      const numStr = String(idx).padStart(2, '0');
      const displayName = `壓測學生${numStr}`;
      const studentKey = `${numStr} ${displayName}`;
      const senderId = `stress_${numStr}_${Math.random().toString(36).slice(2, 7)}`;

      batch.push(
        (async () => {
          const sb = createClient(supabaseUrl, supabaseAnonKey, {
            auth: { persistSession: false, autoRefreshToken: false },
          });

          const { error: authErr } = await sb.auth.signInAnonymously();
          if (authErr) {
            stats.joinFailed += 1;
            console.error(`  [學生 ${numStr}] 匿名登入失敗：${authErr.message}`);
            return null;
          }

          const { data: joinRows, error: joinErr } = await sb.rpc('join_lesson_by_code', {
            p_work_code: cfg.code,
            p_student_key: studentKey,
            p_display_name: displayName,
            p_student_no: numStr,
          });
          if (joinErr || !Array.isArray(joinRows) || joinRows.length === 0) {
            stats.joinFailed += 1;
            console.error(`  [學生 ${numStr}] 加入課堂失敗：${joinErr?.message ?? '無回應'}`);
            return null;
          }

          const lessonId = joinRows[0].lesson_id;
          const studentDocId = joinRows[0].student_doc_id;

          const { data: pageRows, error: pageErr } = await sb
            .from('pages')
            .select('id, sort_order')
            .eq('lesson_id', lessonId)
            .order('sort_order', { ascending: true });

          if (pageErr || !Array.isArray(pageRows) || pageRows.length === 0) {
            stats.joinFailed += 1;
            console.error(`  [學生 ${numStr}] 讀取頁面失敗：${pageErr?.message ?? '功課沒有頁面'}`);
            return null;
          }

          const pageId = pageRows[0].id;
          const channel = sb.channel(`alula-live:${lessonId}`, {
            config: { broadcast: { self: false, ack: false } },
          });
          // 學生唔訂閱 inboxChannel，改用 httpSend 單向直送老師收件箱（慳 97% Realtime 扇出量）
          const inboxChannel = sb.channel(`alula-inbox:${lessonId}`, {
            config: { broadcast: { self: false, ack: false } },
          });

          const worker = {
            idx,
            numStr,
            senderId,
            sb,
            lessonId,
            studentDocId,
            pageId,
            channel,
            inboxChannel,
            ready: false,
            strokes: [],
            dirty: false,
            timers: [],
          };

          await new Promise((resolve) => {
            const timeout = setTimeout(() => resolve(), 6000);
            channel.subscribe((status) => {
              if (status === 'SUBSCRIBED') {
                worker.ready = true;
                stats.realtimeReady += 1;
                clearTimeout(timeout);
                resolve();
              } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
                clearTimeout(timeout);
                resolve();
              }
            });
          });

          stats.joined += 1;
          return worker;
        })(),
      );
    }

    const settled = await Promise.all(batch);
    for (const w of settled) {
      if (w) workers.push(w);
    }
    if (i + waveSize < cfg.students) {
      await sleep(350);
    }
  }

  console.log(
    `✅ 入房完成：成功 ${stats.joined}/${cfg.students} 人（Realtime 就緒 ${stats.realtimeReady} 人，失敗 ${stats.joinFailed} 人）`,
  );

  if (workers.length === 0) {
    console.error('❌ 沒有任何學生成功加入，測試中止。請檢查課堂代碼是否正確，以及是否已開啟 Supabase Anonymous Sign-Ins。');
    process.exit(1);
  }

  console.log('✍️  開始模擬全班同步作答（現在可以開住老師端「全班總覽」同 Supabase Dashboard 睇實時反應）…');

  let running = true;
  const startedAt = Date.now();

  for (const w of workers) {
    // 1. 畫筆廣播循環（含隨機錯峰）
    const scheduleStroke = () => {
      if (!running) return;
      const delay = Math.round(cfg.strokeMs * (0.65 + Math.random() * 0.7));
      const t = setTimeout(async () => {
        if (!running) return;
        const stroke = makeFakeStroke(w.idx, w.strokes.length);
        // 保留最近 25 筆，模擬真實一頁作答體積
        w.strokes = [...w.strokes.slice(-24), stroke];
        w.dirty = true;

        if (w.ready) {
          const payload = {
            type: 'student_layer',
            senderId: w.senderId,
            sentAt: Date.now(),
            studentDocId: w.studentDocId,
            pageId: w.pageId,
            studentStrokes: w.strokes,
            studentTexts: [],
          };
          const bytes = Buffer.byteLength(JSON.stringify(payload), 'utf8');
          const res = await w.inboxChannel.httpSend('sync', payload);
          if (res?.success) {
            stats.broadcastSent += 1;
            stats.broadcastBytes += bytes;
          } else {
            stats.broadcastErrors += 1;
          }
        }
        scheduleStroke();
      }, delay);
      w.timers.push(t);
    };

    // 2. DB 快照落盤循環（每 ~15s ± 4s 隨機錯峰，完全貼合 StudentWorkPage）
    const scheduleDbSave = () => {
      if (!running) return;
      const jitter = Math.round((Math.random() * 2 - 1) * 4000);
      const delay = Math.max(3000, cfg.saveMs + jitter);
      const t = setTimeout(async () => {
        if (!running) return;
        if (w.dirty) {
          const snapshot = w.strokes;
          w.dirty = false;
          const bytes = Buffer.byteLength(JSON.stringify(snapshot), 'utf8');
          const t0 = Date.now();
          const { error } = await w.sb
            .from('student_page_data')
            .upsert(
              {
                student_doc_id: w.studentDocId,
                page_id: w.pageId,
                student_strokes: snapshot,
                student_texts: [],
              },
              { onConflict: 'student_doc_id,page_id' },
            );
          const elapsed = Date.now() - t0;
          if (error) {
            stats.dbErrors += 1;
            console.error(`  ⚠️ [學生 ${w.numStr}] DB 寫入失敗：${error.message}`);
          } else {
            stats.dbWrites += 1;
            stats.dbBytes += bytes;
            stats.dbLatenciesMs.push(elapsed);
          }
        }
        scheduleDbSave();
      }, delay);
      w.timers.push(t);
    };

    scheduleStroke();
    scheduleDbSave();
  }

  const reportTimer = setInterval(() => {
    const sec = Math.round((Date.now() - startedAt) / 1000);
    const avgMs =
      stats.dbLatenciesMs.length > 0
        ? Math.round(
            stats.dbLatenciesMs.reduce((a, b) => a + b, 0) / stats.dbLatenciesMs.length,
          )
        : 0;
    const p95Ms = percentile(stats.dbLatenciesMs, 95);
    console.log(
      `[${String(sec).padStart(3, ' ')}s/${cfg.duration}s] Broadcast: ${stats.broadcastSent} (err:${stats.broadcastErrors}) | DB Upsert: ${stats.dbWrites} (err:${stats.dbErrors}, avg:${avgMs}ms, p95:${p95Ms}ms)`,
    );
  }, 10_000);

  await sleep(cfg.duration * 1000);
  running = false;
  clearInterval(reportTimer);

  // 模擬落堂／離開前最後一次 flush
  console.log('🧹 測試時間到，正在斷開所有模擬連線…');
  for (const w of workers) {
    for (const t of w.timers) clearTimeout(t);
    await w.sb.removeChannel(w.channel);
    await w.sb.removeChannel(w.inboxChannel);
  }

  const avgMs =
    stats.dbLatenciesMs.length > 0
      ? Math.round(
          stats.dbLatenciesMs.reduce((a, b) => a + b, 0) / stats.dbLatenciesMs.length,
        )
      : 0;
  const p95Ms = percentile(stats.dbLatenciesMs, 95);

  console.log('======================================================');
  console.log('📊 35 人課堂壓測總結報告');
  console.log('======================================================');
  console.log(`入房成功率：     ${stats.joined}/${cfg.students} (${Math.round((stats.joined / cfg.students) * 100)}%)`);
  console.log(`Realtime 就緒：  ${stats.realtimeReady}/${stats.joined}`);
  console.log(`Broadcast 總數： ${stats.broadcastSent} 次（失敗 ${stats.broadcastErrors} 次，總流量 ${(stats.broadcastBytes / 1024 / 1024).toFixed(2)} MB）`);
  console.log(`DB Upsert 總數： ${stats.dbWrites} 次（失敗 ${stats.dbErrors} 次，總寫入 ${(stats.dbBytes / 1024 / 1024).toFixed(2)} MB）`);
  console.log(`DB 寫入延遲：    平均 ${avgMs} ms ｜ P95 ${p95Ms} ms`);
  console.log('------------------------------------------------------');
  if (stats.dbErrors === 0 && stats.broadcastErrors === 0 && p95Ms < 1500) {
    console.log('🟢 結論：壓測順利通過！請順手去 Supabase Dashboard 確認 Disk IO Balance 保持平穩。');
  } else {
    console.log('🟡 結論：偵測到部分錯誤或偏高延遲，請檢查上方 log 同 Supabase Dashboard 報告。');
  }
  console.log('💡 清理提示：測完直接喺 Alula 總表刪咗呢份測試功課，35 位「壓測學生」就會自動清走。');
  process.exit(0);
}

main().catch((err) => {
  console.error('❌ 壓測腳本發生未預期錯誤：', err);
  process.exit(1);
});
