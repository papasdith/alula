-- Alula：將備課頁「計分規則」（標準加總／甲乙部比重／折算公式／靈活分項給分）同步至雲端
-- 執行後，Mac 備課、iPad 批改、學生改正頁 (/c) 及唯讀查簿頁 (/v) 跨裝置 100% 一致
ALTER TABLE public.lessons
  ADD COLUMN IF NOT EXISTS scoring_config jsonb;
