/**
 * 核心領域型別定義（純 TypeScript，零 DOM／零 React 依賴）
 * 對應系統 5 層結構：Lesson -> Document -> Page -> AnswerZone / Layers -> StudentDoc
 */

// ---------------------------------------------------------------------------
// 基礎幾何與歸一化座標 (0..1)
// ---------------------------------------------------------------------------

/** 歸一化座標點（x, y 皆落在 0..1，相對於頁面自然寬高） */
export interface NormalizedPoint {
  x: number;
  y: number;
  /** Apple Pencil / 壓感筆壓力值（0..1，滑鼠或觸控可省略） */
  pressure?: number;
}

/** 歸一化矩形（x, y 為左上角，w, h 為寬高，皆落在 0..1） */
export interface NormalizedRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** 畫布或 PDF 像素座標點 */
export interface PixelPoint {
  x: number;
  y: number;
}

/** 畫布或 PDF 像素矩形 */
export interface PixelRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** 二維尺寸（像素或 PDF 點數） */
export interface Size2D {
  width: number;
  height: number;
}

// ---------------------------------------------------------------------------
// 圖層與工具型別
// ---------------------------------------------------------------------------

/** 可編輯繪圖／文字圖層（嚴格分離，確保真橡皮擦不跨層誤刪） */
export type EditableLayer = 'master' | 'student' | 'feedback' | 'correction';

/** 浮動工具列工具類型（hand 為全部工具未選中的免誤觸瀏覽／移動 PDF 模式） */
export type ToolType =
  | 'hand'
  | 'select'
  | 'pen'
  | 'highlighter'
  | 'eraser'
  | 'text'
  | 'stamp'
  | 'pin'
  | 'zone';

export type StrokeKind = 'pen' | 'highlighter';

// ---------------------------------------------------------------------------
// 繪圖、文字框與貼紙物件
// ---------------------------------------------------------------------------

/** 單一筆畫物件（寬度採相對於頁寬比例 widthRatio，徹底杜絕 DPI／縮放移位） */
export interface Stroke {
  id: string;
  kind: StrokeKind;
  color: string;
  /** 筆畫粗幼相對於頁面寬度的比例（例如 0.003 ≈ 1240px 寬下約 3.7px） */
  widthRatio: number;
  opacity: number;
  points: NormalizedPoint[];
  createdAt: number;
}

/**
 * 文字輸入框物件（§3.4 規格）：
 * - 僅儲存歸一化左上角 (x, y) 與框體闊度 w（拖曳左右中點把手只改變 w 並自動換行）
 * - 字體大小以 fontSizeRatio 明確儲存（由 A- / A+ 按鈕控制），嚴禁拉伸變形
 */
export interface TextBox {
  id: string;
  x: number;
  y: number;
  /** 歸一化文字框闊度 (0..1)，高度依自動換行結果動態計算 */
  w: number;
  text: string;
  /** 字體大小相對於頁面寬度的比例（例如 0.022） */
  fontSizeRatio: number;
  color: string;
  backgroundColor?: string;
  /** 可選圖片貼紙網址（老師與學生皆可上載圖片貼上紙面，支援拖曳移位與等比縮放，沿用 student_texts / feedback_texts 儲存） */
  imageUrl?: string;
  /** 圖片自然高寬比 (height / width)，供精準排版與 PDF 匯出使用 */
  aspectRatio?: number;
  createdAt: number;
  updatedAt: number;
}

/**
 * 貼紙三大分類（§3.5 嚴格分離）：
 * - symbol：符號（✓、✗、★、？）
 * - score：分數貼紙（+1、+2、+5）
 * - tag：書籤 Tag（佳句、錯別字、需跟進）— 唯一會顯示於 Class View 書籤列的類別
 */
/** 貼紙分類（§3.5 嚴格分離，另含老師自訂常用評語 comment 與氣泡註解 pin） */
export type StickerCategory = 'symbol' | 'score' | 'tag' | 'comment' | 'pin';

export interface StickerDefinition {
  id: string;
  category: StickerCategory;
  label: string;
  text: string;
  color: string;
  bg: string;
  border: string;
  /** 僅 category === 'score' 時具備分值 */
  points?: number;
}

/** 落於畫布上的單一貼紙實例 */
export interface StickerItem {
  id: string;
  presetId: string;
  category: StickerCategory;
  label: string;
  points?: number;
  /** 歸一化座標 (0..1) */
  x: number;
  y: number;
  /** 定位基準點：預設 center（跟隨手指置中），bottom-right（緊貼答題區右下角整齊堆疊） */
  anchor?: 'center' | 'bottom-right';
  /** 語音氣泡評語音檔網址（Phase 8.4：原生錄音，最長 5 分鐘，零 AI 成本） */
  audioUrl?: string;
  /** 語音評語時長（秒） */
  audioDurationSec?: number;
  /** 背景樣式：預設 solid（實色柔白底），transparent（透明無底直接印在紙面） */
  bgStyle?: 'solid' | 'transparent';
  /** 等比例預設縮放倍率（預設 1） */
  scale?: number;
  /** 歸一化闊度比例 (0..1)，用於錯別字正方框（精準 1:1 格仔大細）與老師自訂圖片貼紙 */
  widthRatio?: number;
  /** 自訂圖片貼紙網址（例如老師上載的讚賞貼紙 PNG） */
  imageUrl?: string;
  /** 自訂圖片高寬比 (height / width) */
  aspectRatio?: number;
  /** 查簿日期戳的自訂日期文字（格式 YYYY-MM-DD，可隨時修改） */
  customDate?: string;
  createdAt: number;
}

// ---------------------------------------------------------------------------
// 5 層系統核心資料模型（對齊 Postgres 資料表）
// ---------------------------------------------------------------------------

/** 老師自訂全班共用常用評語／短句貼紙（預設空白，新增即同步全班批改頁） */
export interface CustomCommentSticker {
  id: string;
  text: string;
  createdAt: number;
}

/** 老師自訂分數貼紙（例如 +0.5、+3、+4、-1） */
export interface CustomScoreSticker {
  id: string;
  label: string;
  points: number;
  createdAt: number;
}

/** 老師自訂書籤 Tag（例如 離題、欠例子、文筆流暢） */
export interface CustomBookmarkTag {
  id: string;
  label: string;
  createdAt: number;
}

/** 老師匯入之 AI 評分準則庫單題（支援「先匯入 → 框題自動順序配對」與待配對池管理） */
export interface SchemeBankItem {
  id: string;
  label: string;
  maxScore: number;
  text: string;
  modelAnswer?: string;
}

/** 功課批改模式：live = 課堂即時派發作答（模式 A）；batch = 已做完卷批次匯入（模式 B，預留於 Phase 6B） */
export type LessonMode = 'live' | 'batch';

/** 第 1 層：單一堂課／功課（具備唯一 Work Code） */
export interface Lesson {
  id: string;
  teacherId: string;
  workCode: string;
  title: string;
  /** 預設為 'live'（模式 A）；預留 'batch' 供 Phase 6B 30 份已做卷批次批改使用 */
  mode?: LessonMode;
  createdAt: string;
  updatedAt: string;
  archived: boolean;
  /** 全份功課共用之老師自訂常用評語貼紙庫（預設為空陣列） */
  customComments?: CustomCommentSticker[];
  /** 老師自訂分數貼紙（預設空陣列，疊加於系統預設 +1/+2/+5 後方） */
  customScoreStamps?: CustomScoreSticker[];
  /** 老師自訂書籤 Tag（預設空陣列，疊加於系統預設 佳句/錯別字/需跟進 後方） */
  customBookmarkTags?: CustomBookmarkTag[];
  /** 先匯入之 AI 評分準則庫（供備課頁拉框自動順序配對及隨時改配） */
  schemeBank?: SchemeBankItem[];
  /** 查簿連結安全設定（由 9¾ 月台統一控管，預設關閉） */
  inspectEnabled?: boolean;
  /** 查簿密碼（留空＝免密碼；由 Supabase RPC 伺服器端驗證） */
  inspectPasscode?: string | null;
  /** 查簿自動過期時間 ISO 字串（null＝不限期） */
  inspectExpiresAt?: string | null;
  /** 是否允許查簿者下載 PDF（預設關閉，僅供網上翻閱） */
  inspectAllowDownload?: boolean;
  /** 是否鎖定學生原卷書寫（防欠交／截止後禁止改動原卷） */
  submissionLocked?: boolean;
  /** 老師是否已完成批改並派卷（開啟後學生門戶才顯示「睇批改」與得分） */
  gradingPublished?: boolean;
  /** 是否開放學生專屬「改正模式」（/c/，鎖死原卷與老師紅筆，僅可書寫獨立改正層） */
  correctionEnabled?: boolean;
  /** 雲端同步之計分規則（標準純加總／分部比重／折算公式／靈活分項給分） */
  scoringConfig?: import('./scoringFormula').LessonScoringConfig | null;
}

/** 老師總管理頁面（Teacher Dashboard）列表摘要 */
export interface LessonSummary {
  lesson: Lesson;
  documentCount: number;
  pageCount: number;
  studentCount: number;
  needHelpCount: number;
  lastUpdatedAt: string;
}

/** 第 2 層：功課內的多份文件（如「閱讀材料」、「答題紙」） */
export interface LessonDocument {
  id: string;
  lessonId: string;
  title: string;
  sortOrder: number;
  createdAt?: string;
}

/** 與設計規格書相容的別名 */
export type Document = LessonDocument;

/** 第 3 層：文件內的單一頁面，含底圖尺寸與母版解題層 */
export interface Page {
  id: string;
  documentId: string;
  sortOrder: number;
  baseImageUrl: string;
  /** 底圖自然寬度（像素） */
  width: number;
  /** 底圖自然高度（像素） */
  height: number;
  masterStrokes: Stroke[];
  masterTexts: TextBox[];
}

/** 答題區綁定之評分準則（支援完整 Markdown 與 DSE 給分表格、參考答案與參考圖） */
export interface MarkingScheme {
  text: string;
  /** 選填：老師參考答案（供 AirPlay 全螢幕講解切換檢視） */
  modelAnswer?: string | null;
  referenceImageUrl?: string | null;
}

/** 第 4 層（其一）：框選答題區（Q1, Q2...），採歸一化座標與滿分設定 */
export interface AnswerZone extends NormalizedRect {
  id: string;
  pageId: string;
  documentId?: string;
  label: string;
  maxScore: number;
  sortOrder: number;
  /** 選填：該題評分準則（供批改與講解時快速對照／投屏） */
  markingScheme?: MarkingScheme | null;
}

/** 第 4 層（其二）：單一學生在某功課下的作答檔案主紀錄 */
export interface StudentDoc {
  id: string;
  lessonId: string;
  /** 經 trim 與正規化的唯一識別鍵（同功課內唯一） */
  studentKey: string;
  /** 選填學號（供班級排序與 Excel 匯出使用） */
  studentNo?: string;
  displayName: string;
  /** 學生已綁定的學校電郵（供 /student 門戶登入自動列出所有功課） */
  studentEmail?: string | null;
  needHelp: boolean;
  /** 若老師直接輸入總分（而非逐題計分）時的覆寫值 */
  manualTotalScore?: number | null;
  updatedAt: string;
}

/** 第 5 層：學生在單一頁面的完整雙向作答、批改與貼紙資料 */
export interface StudentPageData {
  id: string;
  studentDocId: string;
  pageId: string;
  studentStrokes: Stroke[];
  studentTexts: TextBox[];
  feedbackStrokes: Stroke[];
  feedbackTexts: TextBox[];
  /** 學生獨立改正層（/c/ 改正模式專用，與原卷作答及老師批改層完全隔離） */
  correctionStrokes?: Stroke[];
  correctionTexts?: TextBox[];
  stickers: StickerItem[];
  pageThumbUrl: string | null;
  /** 預留欄位（Phase 6B 模式 B）：實體紙本 Scan 卷獨立底圖覆蓋連結 */
  customBaseImageUrl?: string | null;
  /** 預留欄位（Phase 6B 模式 B）：整頁答題框水平微調偏移比例 (-0.5..0.5) */
  pageOffsetX?: number;
  /** 預留欄位（Phase 6B 模式 B）：整頁答題框垂直微調偏移比例 (-0.5..0.5) */
  pageOffsetY?: number;
  updatedAt?: string;
}

/** 分數確認狀態（預留 Phase 7：支援外部 AI 預改草稿微調） */
export type ScoreRecordStatus = 'draft' | 'confirmed';

/** 學生單一答題區的分數與預切縮圖紀錄 */
export interface ScoreRecord {
  id: string;
  studentDocId: string;
  zoneId: string;
  numericScore: number | null;
  zoneThumbUrl: string | null;
  /** 預設 'confirmed'；預留 Phase 7 外部預改結果匯入為 'draft' */
  status?: ScoreRecordStatus;
  updatedAt: string;
}

// ---------------------------------------------------------------------------
// 精準跳轉 openStudentAt(target) 與匯出設定
// ---------------------------------------------------------------------------

/** 統一精準跳轉目標（支援按頁、按題答題框閃爍、按書籤貼紙光圈閃爍） */
export interface FocusTarget {
  studentDocId: string;
  documentId: string;
  pageId: string;
  kind: 'page' | 'zone' | 'sticker';
  zoneId?: string;
  stickerId?: string;
  /** 貼紙跳轉座標 (0..1)，捲動定位並閃爍 1.5 秒 */
  focusPoint?: NormalizedPoint;
  /** 答題框跳轉範圍 (0..1)，捲動定位並閃爍 1.5 秒 */
  focusRect?: NormalizedRect;
}

export type PdfExportMode = 'merged_pdf' | 'split_zip';

export interface PdfExportOptions {
  mode: PdfExportMode;
  includeMasterLayer: boolean;
  includeFeedbackLayer: boolean;
  includeStickers: boolean;
  /** 合成基準寬度（像素），最低保證 2000px */
  targetWidthPx?: number;
}
