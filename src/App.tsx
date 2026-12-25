import {
  Component,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useState,
  type ComponentType,
  type ErrorInfo,
  type ReactNode,
} from 'react';
import type { User } from '@supabase/supabase-js';
import { Loader2, RefreshCw } from 'lucide-react';
import {
  buildStudentJoinPath,
  buildStudentWorkPath,
  parseAppRoute,
  type AppRouteMatch,
} from '@/core';
import {
  checkCloudEmailAccess,
  getSupabaseClient,
  isSupabaseConfigured,
  isTeacherUser,
  lessonRepo,
} from '@/core/storage';
import { ToastBanner } from '@/components/ToastBanner';
import { useWorkspaceStore } from '@/store/useWorkspaceStore';

const CHUNK_RELOAD_GUARD_KEY = 'alula_chunk_reload_at_ms';

function isChunkLoadError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return (
    /Failed to fetch dynamically imported module/i.test(msg) ||
    /Importing a module script failed/i.test(msg) ||
    /Loading chunk [\d]+ failed/i.test(msg) ||
    /error loading dynamically imported module/i.test(msg)
  );
}

function triggerSafeOneTimeReload(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const lastMs = Number(window.sessionStorage.getItem(CHUNK_RELOAD_GUARD_KEY) || '0');
    if (Date.now() - lastMs < 15_000) {
      return false;
    }
    window.sessionStorage.setItem(CHUNK_RELOAD_GUARD_KEY, String(Date.now()));
  } catch {
    // 忽略 sessionStorage 異常
  }
  window.location.reload();
  return true;
}

/**
 * 帶自動重整保護的 React.lazy：
 * 當網站剛剛發佈新版本、舊分頁嘗試載入已更名的分包 JS 時，自動重新整理一次取得最新程式，徹底杜絕「白畫面要手動 Refresh」。
 */
function lazyWithRetry<T extends ComponentType<any>>(
  loader: () => Promise<{ default: T }>,
) {
  return lazy(() =>
    loader().catch((err) => {
      if (isChunkLoadError(err) && triggerSafeOneTimeReload()) {
        // 保持 pending 狀態直到瀏覽器完成 reload，避免閃現錯誤畫面
        return new Promise<{ default: T }>(() => {});
      }
      throw err;
    }),
  );
}

class AppErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message || '頁面載入發生異常' };
  }

  componentDidCatch(error: Error, _info: ErrorInfo) {
    if (isChunkLoadError(error)) {
      triggerSafeOneTimeReload();
    }
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#F6F2EA] px-6 text-center text-[#1C1917]">
        <div className="max-w-sm rounded-3xl border border-[#DDD4C7] bg-[#FAF8F4] p-7 shadow-sm">
          <p className="text-base font-bold text-[#1C1917]">頁面需要更新</p>
          <p className="mt-2 text-xs leading-relaxed text-[#6E6259]">
            系統剛剛更新了最新版本，或暫時未能載入頁面資源。請點下方按鈕重新整理即可恢復正常。
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-5 inline-flex items-center gap-2 rounded-xl bg-[#537B9C] px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-[#466B8A]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            立即重新整理
          </button>
        </div>
      </div>
    );
  }
}

// 按路由懶加載（Code Splitting）：學生端開啟 /student 或 /l/ 時免下載老師批改、Excel、PDF 匯出等大型模組，大幅加快學校 Wi-Fi 初次載入速度
const TeacherAuthGate = lazyWithRetry(() =>
  import('@/components/TeacherAuthGate').then((m) => ({ default: m.TeacherAuthGate })),
);
const ClassInspectionPage = lazyWithRetry(() =>
  import('@/pages/ClassInspectionPage').then((m) => ({ default: m.ClassInspectionPage })),
);
const DashboardPage = lazyWithRetry(() =>
  import('@/pages/DashboardPage').then((m) => ({ default: m.DashboardPage })),
);
const GradingPage = lazyWithRetry(() =>
  import('@/pages/GradingPage').then((m) => ({ default: m.GradingPage })),
);
const PrepPage = lazyWithRetry(() =>
  import('@/pages/PrepPage').then((m) => ({ default: m.PrepPage })),
);
const StudentJoinPage = lazyWithRetry(() =>
  import('@/pages/StudentJoinPage').then((m) => ({ default: m.StudentJoinPage })),
);
const StudentPortalPage = lazyWithRetry(() =>
  import('@/pages/StudentPortalPage').then((m) => ({ default: m.StudentPortalPage })),
);
const StudentReadOnlyPreviewPage = lazyWithRetry(() =>
  import('@/pages/StudentReadOnlyPreviewPage').then((m) => ({
    default: m.StudentReadOnlyPreviewPage,
  })),
);
const StudentWorkPage = lazyWithRetry(() =>
  import('@/pages/StudentWorkPage').then((m) => ({ default: m.StudentWorkPage })),
);

function RouteLoadingFallback() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#F6F2EA] text-[#6E6259]">
      <Loader2 className="mb-3 h-7 w-7 animate-spin text-[#537B9C]" />
      <p className="text-sm font-semibold">正在載入頁面…</p>
    </div>
  );
}

function getCurrentRoute(): AppRouteMatch {
  if (typeof window === 'undefined') return { kind: 'teacher-dashboard' };
  return parseAppRoute(window.location.pathname);
}

export function App() {
  const view = useWorkspaceStore((s) => s.view);
  const toast = useWorkspaceStore((s) => s.toast);
  const clearToast = useWorkspaceStore((s) => s.clearToast);
  const [route, setRoute] = useState<AppRouteMatch>(getCurrentRoute);

  const cloudEnabled = isSupabaseConfigured();
  const [authReady, setAuthReady] = useState(!cloudEnabled);
  const [teacherUser, setTeacherUser] = useState<User | null>(null);
  const [isPasswordRecovery, setIsPasswordRecovery] = useState(false);
  const [hydratingLesson, setHydratingLesson] = useState(false);

  useEffect(() => {
    const onRouteChange = () => setRoute(getCurrentRoute());
    const onVitePreloadError = (ev: Event) => {
      ev.preventDefault();
      triggerSafeOneTimeReload();
    };
    window.addEventListener('popstate', onRouteChange);
    window.addEventListener('alula:routechange', onRouteChange);
    window.addEventListener('vite:preloadError', onVitePreloadError);
    return () => {
      window.removeEventListener('popstate', onRouteChange);
      window.removeEventListener('alula:routechange', onRouteChange);
      window.removeEventListener('vite:preloadError', onVitePreloadError);
    };
  }, []);

  useEffect(() => {
    if (!cloudEnabled) return;
    const sb = getSupabaseClient();
    if (!sb) return;

    const updateTeacherUserIfChanged = async (nextRaw: User | null) => {
      let next = isTeacherUser(nextRaw) ? nextRaw : null;
      if (next?.email) {
        const allowed = await checkCloudEmailAccess('teacher', next.email);
        if (!allowed) {
          next = null;
        }
      }
      setTeacherUser((prev) => {
        if (prev === null && next === null) return prev;
        if (prev && next && prev.id === next.id && prev.email === next.email) {
          return prev;
        }
        return next;
      });
    };

    let active = true;
    void sb.auth.getSession().then(async ({ data }) => {
      if (!active) return;
      await updateTeacherUserIfChanged(data.session?.user ?? null);
      if (active) setAuthReady(true);
    });

    const { data: sub } = sb.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') {
        setIsPasswordRecovery(true);
      }
      // 忽略背景 TOKEN_REFRESHED 若無改變登入者，絕不觸發頁面跳轉
      void updateTeacherUserIfChanged(session?.user ?? null).then(() => {
        if (active) setAuthReady(true);
      });
    });

    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, [cloudEnabled]);

  // 同步老師網址路由（支援 F5 重整停留在同一頁、瀏覽器「上一頁」真正退回上一頁）
  useEffect(() => {
    if (cloudEnabled && (!authReady || !teacherUser || isPasswordRecovery)) return;
    if (
      route.kind === 'student-portal' ||
      route.kind === 'student-join' ||
      route.kind === 'student-work' ||
      route.kind === 'student-correction' ||
      route.kind === 'student-preview' ||
      route.kind === 'class-inspect'
    ) {
      return;
    }

    const store = useWorkspaceStore.getState();

    if (route.kind === 'teacher-dashboard') {
      if (store.view !== 'dashboard') {
        store.backToDashboard({ skipHistoryPush: true });
      }
      return;
    }

    if (route.kind === 'teacher-lesson') {
      if (store.activeLesson?.id === route.lessonId) {
        if (store.view !== route.view) {
          store.setView(route.view, { skipHistoryPush: true });
        }
        return;
      }

      let active = true;
      setHydratingLesson(true);
      void lessonRepo
        .getLessonWorkspace(route.lessonId)
        .then((bundle) => {
          if (!active) return;
          if (bundle) {
            useWorkspaceStore
              .getState()
              .openWorkspaceBundle(bundle, route.view, { skipHistoryPush: true });
          } else {
            useWorkspaceStore.getState().showToast('找不到該功課，已返回總覽頁。', 'info');
            useWorkspaceStore.getState().backToDashboard();
            setRoute({ kind: 'teacher-dashboard' });
          }
        })
        .finally(() => {
          if (active) setHydratingLesson(false);
        });

      return () => {
        active = false;
      };
    }
  }, [route, cloudEnabled, authReady, teacherUser, isPasswordRecovery]);

  const navigateTo = useCallback((path: string) => {
    if (window.location.pathname !== path) {
      window.history.pushState(null, '', path);
    }
    setRoute(parseAppRoute(path));
  }, []);

  const handleEnterStudentWorkspace = useCallback(
    (workCode: string, studentKey: string) => {
      navigateTo(buildStudentWorkPath(workCode, studentKey));
    },
    [navigateTo],
  );

  const handleGoToStudentJoin = useCallback(
    (workCode: string) => {
      navigateTo(buildStudentJoinPath(workCode));
    },
    [navigateTo],
  );

  const renderTeacherApp = () => {
    if (cloudEnabled && !authReady) {
      return (
        <div className="flex min-h-screen flex-col items-center justify-center bg-[#F6F2EA] text-[#6E6259]">
          <Loader2 className="mb-3 h-7 w-7 animate-spin text-[#1C1917]" />
          <p className="text-sm font-semibold">正在連接 Alula 雲端工作區…</p>
        </div>
      );
    }
    if (cloudEnabled && (!teacherUser || isPasswordRecovery)) {
      return (
        <TeacherAuthGate
          initialRecoveryMode={isPasswordRecovery}
          onSignedIn={() => {
            setIsPasswordRecovery(false);
            const sb = getSupabaseClient();
            if (!sb) return;
            void sb.auth.getUser().then(({ data }) => {
              setTeacherUser(isTeacherUser(data.user) ? data.user : null);
            });
          }}
        />
      );
    }
    if (hydratingLesson) {
      return (
        <div className="flex min-h-screen flex-col items-center justify-center bg-[#F6F2EA] text-[#6E6259]">
          <Loader2 className="mb-3 h-7 w-7 animate-spin text-[#1C1917]" />
          <p className="text-sm font-semibold">正在載入功課工作區…</p>
        </div>
      );
    }
    return view === 'grading' ? (
      <GradingPage />
    ) : view === 'prep' ? (
      <PrepPage />
    ) : (
      <DashboardPage />
    );
  };

  return (
    <AppErrorBoundary>
      <Suspense fallback={<RouteLoadingFallback />}>
        {route.kind === 'class-inspect' ? (
          <ClassInspectionPage workCode={route.workCode} token={route.token} />
        ) : route.kind === 'student-portal' ? (
          <StudentPortalPage />
        ) : route.kind === 'student-preview' ? (
          <StudentReadOnlyPreviewPage
            workCode={route.workCode}
            studentKey={route.studentKey}
          />
        ) : route.kind === 'student-correction' ? (
          <StudentWorkPage
            workCode={route.workCode}
            studentKey={route.studentKey}
            mode="correction"
            onRedirectToJoin={handleGoToStudentJoin}
          />
        ) : route.kind === 'student-work' ? (
          <StudentWorkPage
            workCode={route.workCode}
            studentKey={route.studentKey}
            mode="work"
            onRedirectToJoin={handleGoToStudentJoin}
          />
        ) : route.kind === 'student-join' ? (
          <StudentJoinPage
            workCode={route.workCode}
            onEnterWorkspace={handleEnterStudentWorkspace}
            onChangeWorkCode={handleGoToStudentJoin}
          />
        ) : (
          renderTeacherApp()
        )}
      </Suspense>
      {toast && (
        <ToastBanner
          message={toast.message}
          tone={toast.tone}
          onClose={clearToast}
        />
      )}
    </AppErrorBoundary>
  );
}
