import { Trash2 } from 'lucide-react';
import type { TextBox } from '@/core';

interface MasterTextOverlayProps {
  texts: TextBox[];
  editingTextId: string | null;
  onStartEdit: (id: string) => void;
  onFinishEdit: (tb: TextBox, nextText: string) => void;
  onDelete: (id: string) => void;
}

export function MasterTextOverlay({
  texts,
  editingTextId,
  onStartEdit,
  onFinishEdit,
  onDelete,
}: MasterTextOverlayProps) {
  return (
    <>
      {texts.map((tb) => (
        <div
          key={tb.id}
          style={{
            left: `${tb.x * 100}%`,
            top: `${tb.y * 100}%`,
            width: `${tb.w * 100}%`,
            color: tb.color,
          }}
          className="group absolute z-10 rounded-lg border border-dashed border-transparent p-1 transition hover:border-indigo-400 hover:bg-white/75"
        >
          {editingTextId === tb.id ? (
            <textarea
              autoFocus
              rows={2}
              defaultValue={tb.text}
              placeholder="輸入母版講解文字..."
              onBlur={(e) => onFinishEdit(tb, e.target.value)}
              className="w-full resize-none rounded-md border border-indigo-400 bg-white/95 p-1.5 text-sm leading-snug outline-none"
              style={{ color: tb.color }}
            />
          ) : (
            <div
              onDoubleClick={() => onStartEdit(tb.id)}
              className="relative cursor-pointer whitespace-pre-wrap break-words text-sm font-medium leading-snug"
            >
              {tb.text || '（雙擊編輯文字）'}
              <button
                type="button"
                onClick={() => onDelete(tb.id)}
                title="刪除文字框"
                className="absolute -top-2.5 -right-2.5 hidden rounded-full bg-rose-600 p-1 text-white shadow-xs group-hover:block"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </div>
          )}
        </div>
      ))}
    </>
  );
}
