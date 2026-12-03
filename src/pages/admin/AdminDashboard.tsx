import { WorkspaceHeading } from '../../components/common/WorkspaceHeading';
import React from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '../../store/AppContext';
import { alertsV1 } from '../../services/v1/notifications';
import { BusStatusBadge } from '../../components/common/StatusBadges';
import { Navigation, ShieldAlert, ArrowRight } from 'lucide-react';

export const AdminDashboard: React.FC = () => {
  const { currentCollege, buses, routes, emergencyAlerts, refreshData, isLoadingData } = useApp();

  const activeBuses = buses.filter(bus => bus.activeTripId);
  const available = buses.filter(bus => bus.operationalStatus === 'ACTIVE' && !bus.activeTripId);
  const live = activeBuses.filter(bus => bus.trackingStatus === 'LIVE' && !bus.isSimulated);
  // Routes have no status field from the API. A route is live when one of its buses has an active trip.
  const liveRouteCount = new Set(activeBuses.map(bus => bus.currentRouteId).filter(Boolean)).size;
  const activeAlerts = emergencyAlerts.filter(alert => alert.status === 'ACTIVE');
  const [error, setError] = React.useState('');

  const updateAlert = async (id: string, action: 'acknowledge' | 'resolve') => {
    setError('');
    try {
      await alertsV1[action](id);
      await refreshData();
    } catch {
      setError('Could not update the alert. Refresh to check its current status.');
    }
  };

  if (isLoadingData) {
    return (
      <div className="space-y-4">
        <div className="animate-pulse bg-white rounded-2xl border border-slate-200 h-24" />
        <div className="animate-pulse bg-white rounded-2xl border border-slate-200 h-64" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
      <WorkspaceHeading title="Fleet overview" description={currentCollege.name}
        actions={<Link to="/admin/fleet" className="campus-action">
          <Navigation aria-hidden="true" className="h-4 w-4" /> Live fleet map
        </Link>} />

      {activeAlerts.length > 0 && (
        <section aria-labelledby="active-emergencies" className="space-y-3 rounded-2xl border border-rose-300 bg-rose-50 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-rose-600 text-white flex items-center justify-center">
                <ShieldAlert aria-hidden="true" className="h-5 w-5" />
              </div>
              <h2 id="active-emergencies" className="text-base font-bold text-rose-950">
                {activeAlerts.length} active {activeAlerts.length === 1 ? 'emergency' : 'emergencies'}
              </h2>
            </div>
            <Link to="/admin/alerts" className="inline-flex min-h-11 items-center px-2 text-sm font-semibold text-rose-900 underline">Manage alerts</Link>
          </div>
          {activeAlerts.map((alert) => (
            <div key={alert.id} className="bg-white p-3.5 rounded-xl border border-rose-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
              <div>
                <div className="font-bold text-slate-900">Bus {alert.busNumber} • {alert.routeName} • {alert.reason}</div>
                <div className="text-slate-500 text-[11px] mt-0.5">Driver: {alert.driverName} • {new Date(alert.timestamp).toLocaleTimeString()}</div>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-2">
                <button onClick={() => void updateAlert(alert.id, 'acknowledge')} className="min-h-11 px-3 bg-amber-100 hover:bg-amber-200 text-amber-900 font-bold rounded-lg text-xs cursor-pointer">Acknowledge</button>
                <button onClick={() => void updateAlert(alert.id, 'resolve')} className="min-h-11 px-3 bg-emerald-700 hover:bg-emerald-800 text-white font-bold rounded-lg text-xs cursor-pointer">Resolve</button>
              </div>
            </div>
          ))}
        </section>
      )}

      <dl aria-label="Fleet summary" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="campus-panel p-3 sm:p-5">
          <dt className="text-sm font-semibold text-slate-600">Vehicles available</dt>
          <dd className="mt-1 text-2xl font-extrabold tabular-nums text-campus-ink sm:text-3xl">{available.length}</dd>
          <dd className="mt-1 text-xs text-slate-600">
            {buses.length === 0 ? 'No buses configured' : `${buses.filter(bus => bus.operationalStatus === 'MAINTENANCE').length} in maintenance`}
          </dd>
        </div>
        <div className="campus-panel p-3 sm:p-5">
          <dt className="text-sm font-semibold text-slate-600">Active trips</dt>
          <dd className="mt-1 text-2xl font-extrabold tabular-nums text-campus-ink sm:text-3xl">{activeBuses.length}</dd>
          <dd className="mt-1 text-xs text-slate-600">Across {liveRouteCount} {liveRouteCount === 1 ? 'route' : 'routes'}</dd>
        </div>
        <div className="campus-panel p-3 sm:p-5">
          <dt className="text-sm font-semibold text-slate-600">Trips with live GPS</dt>
          <dd className="mt-1 text-2xl font-extrabold tabular-nums text-campus-ink sm:text-3xl">{live.length}</dd>
          <dd className="mt-1 text-xs text-slate-600">
            {activeBuses.length ? `${activeBuses.length - live.length} with limited tracking` : 'No active trips'}
          </dd>
        </div>
        <div className={`campus-panel p-3 sm:p-5 ${activeAlerts.length > 0 ? 'border-rose-300 bg-rose-50' : ''}`}>
          <dt className="text-sm font-semibold text-slate-600">Active emergencies</dt>
          <dd className={`mt-1 text-2xl font-extrabold tabular-nums sm:text-3xl ${activeAlerts.length > 0 ? 'text-rose-900' : 'text-campus-ink'}`}>{activeAlerts.length}</dd>
          <dd className="mt-1 text-xs text-slate-600">{activeAlerts.length > 0 ? 'Action required' : 'All clear'}</dd>
        </div>
      </dl>

      <section aria-labelledby="fleet-status" className="campus-panel">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-campus-border px-4 py-3 sm:px-5">
          <h2 id="fleet-status" className="campus-heading text-lg font-extrabold">Fleet status</h2>
          <Link to="/admin/buses" className="inline-flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm font-semibold text-campus-accent hover:bg-campus-canvas">
            Manage buses <ArrowRight aria-hidden="true" className="h-4 w-4" />
          </Link>
        </div>

        {buses.length === 0 ? (
          <p className="p-5 text-sm text-slate-600">No buses configured. Use Manage buses to add your first vehicle.</p>
        ) : (
          <div className="overflow-x-auto rounded-b-2xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-campus-focus" role="region" tabIndex={0} aria-label="Fleet status table">
            <table className="w-full min-w-[34rem] text-left text-sm">
              <thead className="border-b border-campus-border bg-campus-canvas text-xs font-semibold text-slate-600">
                <tr>
                  <th scope="col" className="py-3 px-4">Bus</th>
                  <th scope="col" className="py-3 px-4">Status</th>
                  <th scope="col" className="py-3 px-4">Route</th>
                  <th scope="col" className="py-3 px-4">Occupancy</th>
                  <th scope="col" className="py-3 px-4">GPS</th>
                  <th scope="col" className="py-3 px-4">Speed</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-700">
                {buses.map((bus) => {
                  const route = routes.find((r) => r.id === bus.currentRouteId);
                  return (
                    <tr key={bus.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3.5 px-4 font-bold text-slate-900">
                        <div>{bus.busNumber}</div>
                        {bus.model && <div className="text-xs text-slate-600">{bus.model}</div>}
                      </td>
                      <td className="py-3.5 px-4"><BusStatusBadge status={bus.status} /></td>
                      <td className="py-3.5 px-4 font-semibold">
                        {route ? (
                          <div className="flex items-center gap-1.5">
                            <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: route.color }} />
                            <span>{route.code}</span>
                          </div>
                        ) : <span className="text-slate-600">Unassigned</span>}
                      </td>
                      <td className="py-3.5 px-4 font-mono">{bus.hasOccupancy ? `${bus.currentOccupancy}/${bus.capacity}` : 'Unavailable'}</td>
                      <td className="py-3.5 px-4">
                        <span className={`inline-flex items-center gap-1 text-[11px] font-medium ${bus.gpsStatus === 'GPS_ACTIVE' ? 'text-emerald-700' : 'text-amber-700'}`}>
                          <span className={`w-1.5 h-1.5 rounded-full ${bus.gpsStatus === 'GPS_ACTIVE' ? 'bg-emerald-500 animate-pulse' : 'bg-amber-500'}`} />
                          {bus.gpsStatus === 'GPS_ACTIVE' ? 'Active' : bus.gpsStatus === 'LOCATION_STALE' ? 'Stale' : 'Unavailable'}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 font-mono">{bus.speedKmh == null ? 'Unavailable' : `${bus.speedKmh} km/h`}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
