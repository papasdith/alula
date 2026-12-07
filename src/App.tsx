import { ToastBanner } from '@/components/ToastBanner';
import { DashboardPage } from '@/pages/DashboardPage';
import { GradingPage } from '@/pages/GradingPage';
import { PrepPage } from '@/pages/PrepPage';
import { useWorkspaceStore } from '@/store/useWorkspaceStore';

export function App() {
  const view = useWorkspaceStore((s) => s.view);
  const toast = useWorkspaceStore((s) => s.toast);
  const clearToast = useWorkspaceStore((s) => s.clearToast);

  return (
    <>
      {view === 'grading' ? (
        <GradingPage />
      ) : view === 'prep' ? (
        <PrepPage />
      ) : (
        <DashboardPage />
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
