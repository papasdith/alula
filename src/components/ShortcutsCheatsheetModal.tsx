import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Keyboard, X } from 'lucide-react';

export interface ShortcutsCheatsheetModalProps {
  open: boolean;
  onClose: () => void;
}

interface ShortcutRow {
  keys: string[];
  desc: string;
}

interface ShortcutGroup {
  title: string;
  items: ShortcutRow[];
}

const SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    title: '批改跳轉與打分',
    items: [
      { keys: ['Space', 'Enter'], desc: '依模式跳下一頁（按頁）或下一題（按題／單人），鎖定於目前文件內' },
      { keys: ['Shift + Space / Enter'], desc: '依模式返回上一頁或上一題（鎖定於目前文件內）' },
      { keys: ['Shift + Q'], desc: '開啟快速跳題選單（↑↓ 選擇，Enter 跳至該頁）' },
      { keys: ['Shift + S'], desc: '開啟快速切換學生選單（↑↓ 選擇，Enter 切換）' },
      { keys: ['←', '→'], desc: '依批改模式切題／換學生／換頁' },
      { keys: ['PageUp', 'PageDown'], desc: '單人模式換學生；按題模式換題目' },
      { keys: ['0–9'], desc: '選中題目框時直接填入分數' },
      { keys: ['F'], desc: '選中題目框時一鍵給滿分' },
      { keys: ['點題號'], desc: '跳至並鎖定該題（不彈出評分卡）' },
      { keys: ['點評分'], desc: '跳至該題並開啟／收起評分準則卡' },
    ],
  },
  {
    title: '批改模式與工具快切',
    items: [
      { keys: ['M'], desc: '切換至全班總覽（Matrix）' },
      { keys: ['S'], desc: '切換至按人批改（Student）' },
      { keys: ['Q'], desc: '切換至按題批改（Question）' },
      { keys: ['G'], desc: '切換至按頁批改（paGe）' },
      { keys: ['P'], desc: '紅筆（批改筆）' },
      { keys: ['H'], desc: '螢光筆' },
      { keys: ['E'], desc: '擦膠' },
      { keys: ['T'], desc: '文字框' },
      { keys: ['B'], desc: '氣泡評語／語音錄音（Bubble）' },
      { keys: ['V'], desc: '選取／拖曳移位' },
    ],
  },
  {
    title: '文字輸入、錄音與編輯',
    items: [
      { keys: ['Enter'], desc: '文字框完成確定；錄音中停止並儲存；氣泡評語確定' },
      { keys: ['Shift + Enter'], desc: '文字框或評語框內換行' },
      { keys: ['Esc'], desc: '取消編輯／退出連續蓋印模式／關閉視窗' },
      { keys: ['⌘/Ctrl + Z'], desc: '復原上一步（加 Shift 為重做）' },
      { keys: ['Delete', 'Backspace'], desc: '刪除已選取或框選的筆跡、文字框、印章' },
    ],
  },
  {
    title: '畫布縮放、投屏與長按手勢',
    items: [
      { keys: ['+', '-'], desc: '放大／縮小卷面畫布' },
      { keys: ['⌘/Ctrl + 0'], desc: '還原 100% 卷面縮放（未選題時單按 0 亦可）' },
      { keys: ['A'], desc: '一鍵開關匿名模式（課堂投影講評防露名）' },
      { keys: ['?'], desc: '隨時開啟／關閉本快捷鍵一覽表' },
      { keys: ['長按縮圖'], desc: '全班總覽預覽該生書籤與標記內容' },
      { keys: ['iPad 左右撥'], desc: '瀏覽模式單指左右滑動，等同鍵盤 ← / →' },
      { keys: ['拖曳／雙擊'], desc: '拖曳紅點波波可移位；雙擊貼紙可快速移除' },
    ],
  },
];

export function ShortcutsCheatsheetModal({ open, onClose }: ShortcutsCheatsheetModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-[#1C1917]/40 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[86vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#E6E5DF] bg-[#FCFCFA] shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-[#E6E5DF] bg-white px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#EBF2F7] text-[#355570]">
              <Keyboard className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-sm font-bold text-[#2F3330]">Alula 快捷鍵與手勢一覽</h2>
              <p className="text-[11px] text-[#787872]">
                隨時按鍵盤 <kbd className="rounded border border-[#DCDCD5] bg-[#F6F6F2] px-1 font-mono text-[10px]">?</kbd> 或右上角 ⚙️ 開啟
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="關閉快捷鍵一覽"
            className="rounded-lg p-1.5 text-[#787872] transition hover:bg-[#F2F2EE] hover:text-[#2F3330]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 gap-4 overflow-y-auto p-5 md:grid-cols-2">
          {SHORTCUT_GROUPS.map((group) => (
            <section
              key={group.title}
              className="rounded-xl border border-[#E6E5DF] bg-white p-3.5 shadow-2xs"
            >
              <h3 className="mb-2.5 text-xs font-bold text-[#355570]">{group.title}</h3>
              <ul className="space-y-2">
                {group.items.map((item) => (
                  <li
                    key={item.desc}
                    className="flex items-start justify-between gap-2 text-[11px] leading-snug"
                  >
                    <span className="text-[#454745]">{item.desc}</span>
                    <span className="flex shrink-0 flex-wrap justify-end gap-1">
                      {item.keys.map((k) => (
                        <kbd
                          key={k}
                          className="rounded-md border border-[#DCDCD5] bg-[#F7F7F3] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#2F3330] shadow-[0_1px_0_rgba(0,0,0,0.06)]"
                        >
                          {k}
                        </kbd>
                      ))}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>

        <div className="flex items-center justify-between border-t border-[#E6E5DF] bg-white px-5 py-2.5 text-[11px] text-[#787872]">
          <span>提示：在文字框或評語框打字時，單鍵快捷鍵會自動暫停，絕不干擾中文輸入。</span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[#C2D4E3] bg-[#EBF2F7] px-3 py-1 text-xs font-semibold text-[#355570] hover:bg-[#DFEAF2]"
          >
            知道了
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
