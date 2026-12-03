import { useEffect } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Bus, GraduationCap, ShieldCheck } from 'lucide-react';
import { PortalHeader } from '../../components/brand/PortalHeader';
import { authService } from '../../services/authService';
import { ROLE_REDIRECT } from './roleAccess';

const roles = [
  { id: 'student', title: 'Student', description: 'See routes, departure times and live shuttle positions.', icon: GraduationCap },
  { id: 'driver', title: 'Driver', description: 'View your assignment, operate trips and report incidents.', icon: Bus },
  { id: 'admin', title: 'Admin', description: 'Manage the fleet, campus routes and service alerts.', icon: ShieldCheck },
] as const;

export function RoleSelectPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const registering = params.get('mode') === 'register';

  useEffect(() => {
    if (!authService.isAuthenticated()) return;
    const user = authService.getCurrentUser();
    if (user) navigate(ROLE_REDIRECT[user.role], { replace: true });
  }, [navigate]);

  return (
    <div className="campus-portal campus-surface min-h-screen">
      <PortalHeader>
        <Link to="/" className="campus-portal-link">
          <ArrowLeft aria-hidden="true" className="h-4 w-4" /> Home
        </Link>
      </PortalHeader>
      <main className="mx-auto max-w-2xl px-4 py-8 sm:px-8 sm:py-14">
        <h1 className="campus-heading text-3xl font-extrabold tracking-tight sm:text-4xl">Choose your role</h1>
        <div className="mt-5 grid gap-3">
          {roles.map(({ id, title, description, icon: Icon }) => {
            const signup = registering && id === 'student';
            return (
              <Link key={id} to={`/login?role=${id}${signup ? '&mode=register' : ''}`}
                className="campus-panel flex items-center gap-4 p-4 hover:border-campus-accent sm:p-5">
                <span className="campus-role-icon"><Icon aria-hidden="true" className="h-5 w-5" /></span>
                <div className="min-w-0 flex-1">
                  <h2 className="campus-heading font-extrabold">{signup ? 'Create a student account' : title}</h2>
                  <p className="mt-1 text-sm leading-relaxed text-slate-600">{description}</p>
                </div>
                <ArrowRight aria-hidden="true" className="h-4 w-4 shrink-0 text-campus-accent" />
              </Link>
            );
          })}
        </div>
      </main>
    </div>
  );
}
