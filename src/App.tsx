import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { Loader2 } from 'lucide-react';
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

// 按路由懶加載（Code Splitting）：學生端開啟 /student 或 /l/ 時免下載老師批改、Excel、PDF 匯出等大型模組，大幅加快學校 Wi-Fi 初次載入速度
const TeacherAuthGate = lazy(() =>
  import('@/components/TeacherAuthGate').then((m) => ({ default: m.TeacherAuthGate })),
);
const ClassInspectionPage = lazy(() =>
  import('@/pages/ClassInspectionPage').then((m) => ({ default: m.ClassInspectionPage })),
);
const DashboardPage = lazy(() =>
  import('@/pages/DashboardPage').then((m) => ({ default: m.DashboardPage })),
);
const GradingPage = lazy(() =>
  import('@/pages/GradingPage').then((m) => ({ default: m.GradingPage })),
);
const PrepPage = lazy(() =>
  import('@/pages/PrepPage').then((m) => ({ default: m.PrepPage })),
);
const StudentJoinPage = lazy(() =>
  import('@/pages/StudentJoinPage').then((m) => ({ default: m.StudentJoinPage })),
);
const StudentPortalPage = lazy(() =>
  import('@/pages/StudentPortalPage').then((m) => ({ default: m.StudentPortalPage })),
);
const StudentReadOnlyPreviewPage = lazy(() =>
  import('@/pages/StudentReadOnlyPreviewPage').then((m) => ({
    default: m.StudentReadOnlyPreviewPage,
  })),
);
const StudentWorkPage = lazy(() =>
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
    window.addEventListener('popstate', onRouteChange);
    window.addEventListener('alula:routechange', onRouteChange);
    return () => {
      window.removeEventListener('popstate', onRouteChange);
      window.removeEventListener('alula:routechange', onRouteChange);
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
    <>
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
    </>
  );
}
