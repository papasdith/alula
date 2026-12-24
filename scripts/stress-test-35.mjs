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
  console.log(`🚀 Alula ${cfg.students} 人課堂全動作壓力測試（登入＋門戶＋下載底圖＋寫字＋落盤＋模擬匯出）`);
  console.log('======================================================');
  console.log(`課堂代碼：${cfg.code}`);
  console.log(`模擬學生：${cfg.students} 人`);
  console.log(`測試時長：${cfg.duration} 秒`);
  console.log(`畫筆頻率：每人每 ~${cfg.strokeMs}ms 畫 1 筆（單向老師信箱 Broadcast）`);
  console.log(`落盤頻率：每人每 ~${cfg.saveMs}ms ± 4000ms 寫入 1 次快照（DB Upsert）`);
  console.log('------------------------------------------------------');

  const stats = {
    joined: 0,
    joinFailed: 0,
    portalOk: 0,
    portalErrors: 0,
    portalLatenciesMs: [],
    assetDownloads: 0,
    assetErrors: 0,
    assetBytes: 0,
    assetLatenciesMs: [],
    assetSource: '未知',
    realtimeReady: 0,
    broadcastSent: 0,
    broadcastErrors: 0,
    broadcastBytes: 0,
    dbWrites: 0,
    dbErrors: 0,
    dbBytes: 0,
    dbLatenciesMs: [],
    pdfReadsOk: 0,
    pdfReadsErr: 0,
  };

  const workers = [];
  const waveSize = cfg.students > 80 ? 10 : 5;
  let warnedSupabaseEgress = false;

  console.log(`⏳ 正在分批模擬 ${cfg.students} 位學生登入、查門戶、下載工作紙並入房（每批 ${waveSize} 人）…`);

  for (let i = 0; i < cfg.students; i += waveSize) {
    const batch = [];
    for (let j = i; j < Math.min(cfg.students, i + waveSize); j++) {
      const idx = j + 1;
      const numStr = String(9000 + idx);
      const displayName = `壓測同學${String(idx).padStart(3, '0')}`;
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

          // 模擬學生開啟 /student 門戶查詢個人功課一覽表
          const portalT0 = Date.now();
          const { error: portalErr } = await sb.rpc('get_student_portal_lessons', {
            p_email: null,
            p_student_no: numStr,
            p_display_name: displayName,
          });
          if (!portalErr) {
            stats.portalOk += 1;
            stats.portalLatenciesMs.push(Date.now() - portalT0);
          } else if (!portalErr.message?.includes('get_student_portal_lessons')) {
            stats.portalErrors += 1;
          }

          const { data: pageRows, error: pageErr } = await sb
            .from('pages')
            .select('id, sort_order, base_image_url')
            .eq('lesson_id', lessonId)
            .order('sort_order', { ascending: true });

          if (pageErr || !Array.isArray(pageRows) || pageRows.length === 0) {
            stats.joinFailed += 1;
            console.error(`  [學生 ${numStr}] 讀取頁面失敗：${pageErr?.message ?? '功課沒有頁面'}`);
            return null;
          }

          // 模擬學生下載工作紙底圖／PDF（自動辨識是否已走 Cloudflare R2；若仍走 Supabase 且超過 50 人則自動保護只測前 20 人以免爆 Egress）
          const rawUrl = String(pageRows[0].base_image_url || '').split('#')[0];
          if (rawUrl.startsWith('http://') || rawUrl.startsWith('https://')) {
            const isSupabaseHost = rawUrl.includes('.supabase.co/');
            stats.assetSource = isSupabaseHost ? 'Supabase Storage' : 'Cloudflare R2 / 外部 CDN';
            const shouldFetch = !isSupabaseHost || cfg.students <= 50 || idx <= 20;
            if (isSupabaseHost && cfg.students > 50 && !warnedSupabaseEgress) {
              warnedSupabaseEgress = true;
              console.log(
                '  🛡️ 偵測到此測試功課底圖仍存於 Supabase Storage（尚未轉用 R2），為免超額只對前 20 人抽樣下載底圖；接好 R2 後用新功課測試即會全班 100% 滿載下載！',
              );
            }
            if (shouldFetch) {
              const dlT0 = Date.now();
              try {
                const resp = await fetch(rawUrl);
                if (resp.ok) {
                  const buf = await resp.arrayBuffer();
                  stats.assetDownloads += 1;
                  stats.assetBytes += buf.byteLength;
                  stats.assetLatenciesMs.push(Date.now() - dlT0);
                } else {
                  stats.assetErrors += 1;
                }
              } catch {
                stats.assetErrors += 1;
              }
            }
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

  // 模擬落堂前全班同時讀取整卷資料（模擬點擊「下載 PDF」前的 DB 讀取峰值）
  console.log(`📥 正在模擬 ${workers.length} 位學生落堂前同時讀取整卷（模擬下載 PDF 併發讀取）…`);
  await Promise.all(
    workers.map(async (w) => {
      const { error } = await w.sb
        .from('student_page_data')
        .select('page_id, student_strokes, feedback_strokes, stickers')
        .eq('student_doc_id', w.studentDocId);
      if (error) stats.pdfReadsErr += 1;
      else stats.pdfReadsOk += 1;
    }),
  );

  // 模擬落堂／離開前最後一次斷線清理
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
  const assetAvgMs =
    stats.assetLatenciesMs.length > 0
      ? Math.round(
          stats.assetLatenciesMs.reduce((a, b) => a + b, 0) / stats.assetLatenciesMs.length,
        )
      : 0;
  const assetP95Ms = percentile(stats.assetLatenciesMs, 95);
  const portalAvgMs =
    stats.portalLatenciesMs.length > 0
      ? Math.round(
          stats.portalLatenciesMs.reduce((a, b) => a + b, 0) / stats.portalLatenciesMs.length,
        )
      : 0;

  console.log('======================================================');
  console.log(`📊 ${cfg.students} 人課堂全動作壓測總結報告`);
  console.log('======================================================');
  console.log(`入房成功率：     ${stats.joined}/${cfg.students} (${Math.round((stats.joined / cfg.students) * 100)}%)`);
  console.log(`學生門戶查詢：   成功 ${stats.portalOk} 次（失敗 ${stats.portalErrors} 次，平均 ${portalAvgMs} ms）`);
  console.log(`底圖／PDF 下載： 成功 ${stats.assetDownloads} 次（失敗 ${stats.assetErrors} 次，來源：${stats.assetSource}，總下載 ${(stats.assetBytes / 1024 / 1024).toFixed(2)} MB，平均 ${assetAvgMs} ms / P95 ${assetP95Ms} ms）`);
  console.log(`Realtime 就緒：  ${stats.realtimeReady}/${stats.joined}`);
  console.log(`Broadcast 總數： ${stats.broadcastSent} 次（失敗 ${stats.broadcastErrors} 次，總流量 ${(stats.broadcastBytes / 1024 / 1024).toFixed(2)} MB）`);
  console.log(`DB Upsert 總數： ${stats.dbWrites} 次（失敗 ${stats.dbErrors} 次，總寫入 ${(stats.dbBytes / 1024 / 1024).toFixed(2)} MB）`);
  console.log(`DB 寫入延遲：    平均 ${avgMs} ms ｜ P95 ${p95Ms} ms`);
  console.log(`落堂 PDF 讀卷：  成功 ${stats.pdfReadsOk}/${workers.length}（失敗 ${stats.pdfReadsErr} 次）`);
  console.log('------------------------------------------------------');
  if (
    stats.dbErrors === 0 &&
    stats.broadcastErrors === 0 &&
    stats.assetErrors === 0 &&
    stats.pdfReadsErr === 0 &&
    p95Ms < 1500
  ) {
    console.log('🟢 結論：全動作壓測順利通過！請順手去 Supabase Dashboard 確認 CPU、Disk IO 與 Egress 表現。');
  } else {
    console.log('🟡 結論：偵測到部分錯誤或偏高延遲，請檢查上方 log 同 Supabase Dashboard 報告。');
  }
  console.log('💡 清理提示：測完直接喺 Alula 總表刪咗呢份測試功課，所有「壓測同學」紀錄就會自動清走。');
  process.exit(0);
}

main().catch((err) => {
  console.error('❌ 壓測腳本發生未預期錯誤：', err);
  process.exit(1);
});
