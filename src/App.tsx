import { useCallback, useEffect, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { Loader2 } from 'lucide-react';
import {
  buildStudentJoinPath,
  buildStudentWorkPath,
  parseAppRoute,
  type AppRouteMatch,
} from '@/core';
import { getSupabaseClient, isSupabaseConfigured, isTeacherUser } from '@/core/storage';
import { TeacherAuthGate } from '@/components/TeacherAuthGate';
import { ToastBanner } from '@/components/ToastBanner';
import { DashboardPage } from '@/pages/DashboardPage';
import { GradingPage } from '@/pages/GradingPage';
import { PrepPage } from '@/pages/PrepPage';
import { StudentJoinPage } from '@/pages/StudentJoinPage';
import { StudentWorkPage } from '@/pages/StudentWorkPage';
import { useWorkspaceStore } from '@/store/useWorkspaceStore';

function getCurrentRoute(): AppRouteMatch {
  if (typeof window === 'undefined') return { kind: 'teacher' };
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

  useEffect(() => {
    const onPopState = () => setRoute(getCurrentRoute());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    if (!cloudEnabled) return;
    const sb = getSupabaseClient();
    if (!sb) return;

    let active = true;
    void sb.auth.getSession().then(({ data }) => {
      if (!active) return;
      const user = data.session?.user ?? null;
      setTeacherUser(isTeacherUser(user) ? user : null);
      setAuthReady(true);
    });

    const { data: sub } = sb.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') {
        setIsPasswordRecovery(true);
      }
      const user = session?.user ?? null;
      setTeacherUser(isTeacherUser(user) ? user : null);
      setAuthReady(true);
    });

    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, [cloudEnabled]);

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
        <div className="flex min-h-screen flex-col items-center justify-center bg-[#F2F2F7] text-slate-500">
          <Loader2 className="mb-3 h-7 w-7 animate-spin text-[#1E3A5F]" />
          <p className="text-sm font-semibold">正在連接雲端工作區…</p>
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
      {route.kind === 'student-work' ? (
        <StudentWorkPage
          workCode={route.workCode}
          studentKey={route.studentKey}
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
