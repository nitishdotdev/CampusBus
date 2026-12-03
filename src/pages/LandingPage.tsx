import { Link } from 'react-router-dom';
import { ArrowRight, Bus, GraduationCap, ShieldCheck } from 'lucide-react';
import { PortalHeader } from '../components/brand/PortalHeader';

const roles = [
  { id: 'student', name: 'Student', icon: GraduationCap, description: 'Find your route, plan a departure, and see your shuttle on the map.' },
  { id: 'driver', name: 'Driver', icon: Bus, description: 'Open your assignment, run trips, and share live location.' },
  { id: 'admin', name: 'Admin', icon: ShieldCheck, description: 'Manage vehicles, routes, schedules, and campus alerts.' },
] as const;

export const LandingPage = () => (
  <div className="campus-portal campus-surface min-h-screen">
    <PortalHeader>
      <Link className="campus-portal-link" to="/roles">Sign in <ArrowRight aria-hidden="true" className="h-4 w-4" /></Link>
    </PortalHeader>

    <main className="mx-auto max-w-7xl px-4 pb-10 pt-5 sm:px-8 sm:pt-9">
      <section aria-labelledby="campus-shuttle-title"
        className="grid overflow-hidden rounded-3xl bg-campus-ink text-campus-on-accent md:grid-cols-[1.05fr_1fr]">
        <div className="flex flex-col items-start justify-center px-6 py-8 sm:px-10 sm:py-12 lg:px-12">
          <h1 id="campus-shuttle-title" className="max-w-[12ch] text-4xl font-extrabold leading-[1.08] tracking-tight sm:text-6xl">
            Catch your campus shuttle
          </h1>
          <p className="mt-5 max-w-[39ch] text-base leading-relaxed text-slate-200 sm:text-lg">
            Check schedules and follow your bus once your campus driver starts a trip.
          </p>
          <Link to="/login?role=student&mode=register" className="campus-action campus-hero-action mt-6 bg-campus-surface text-campus-ink hover:bg-campus-canvas">
            Create a student account <ArrowRight aria-hidden="true" className="h-4 w-4" />
          </Link>
        </div>
        <img src="/images/campus-shuttle.webp" alt="" width="1280" height="960"
          fetchPriority="high" className="aspect-[16/9] h-full w-full object-cover md:aspect-[4/3]" />
      </section>

      <nav aria-label="CampusBus workspaces" className="mt-4 grid gap-3 md:grid-cols-3">
        {roles.map(({ id, name, icon: Icon, description }) => (
          <Link key={id} to={`/login?role=${id}`} className="campus-panel flex items-start gap-4 px-4 py-4 hover:border-campus-accent sm:px-5">
            <span className="campus-role-icon"><Icon aria-hidden="true" className="h-5 w-5" /></span>
            <div className="min-w-0 flex-1">
              <h2 className="campus-heading font-extrabold">{name}</h2>
              <p className="mt-1 text-sm leading-relaxed text-slate-600">{description}</p>
            </div>
            <ArrowRight aria-hidden="true" className="mt-1 h-4 w-4 shrink-0 text-campus-accent" />
          </Link>
        ))}
      </nav>
    </main>
  </div>
);
