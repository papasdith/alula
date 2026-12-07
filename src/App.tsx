import { useTeacherStore } from '@/store/useTeacherStore';
import { TeacherDashboard } from '@/ui/dashboard/TeacherDashboard';
import { ToastBanner } from '@/ui/shared/ToastBanner';
import { MasterWorkspace } from '@/ui/teacher/MasterWorkspace';

export function App() {
  const view = useTeacherStore((s) => s.view);

  return (
    <>
      {view === 'master' ? <MasterWorkspace /> : <TeacherDashboard />}
      <ToastBanner />
    </>
  );
}
