import { navigate } from '../router';
import { useI18n } from '../i18n';
import { StatusPage } from './StatusPage';
import { AdminSuspects } from './AdminSuspects';
import { AdminQuality } from './AdminQuality';
import { AdminOps } from './AdminOps';
import { AdminDemoEdit } from './AdminDemoEdit';

export type AdminTabKey = 'status' | 'suspects' | 'quality' | 'ops' | 'edit';

export function AdminPage({ tab }: { tab: AdminTabKey }) {
  const { t } = useI18n();
  const tabs: { key: AdminTabKey; label: string }[] = [
    { key: 'status', label: t('admin.tab.status') },
    { key: 'suspects', label: t('admin.tab.suspects') },
    { key: 'quality', label: t('admin.tab.quality') },
    { key: 'ops', label: t('admin.tab.ops') },
    { key: 'edit', label: t('admin.tab.edit') }
  ];
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold">{t('admin.title')}</h1>
        <p className="text-xs text-subtle">{t('admin.readOnlyNote')}</p>
      </div>
      <div className="flex flex-wrap gap-1 rounded-xl border border-line/70 bg-alt p-1 sm:inline-flex">
        {tabs.map((item) => (
          <button
            key={item.key}
            onClick={() => navigate(`/admin/${item.key}`)}
            aria-current={tab === item.key ? 'page' : undefined}
            className={`rounded-lg px-3.5 py-1.5 text-sm font-semibold transition ${
              tab === item.key ? 'bg-magenta/15 text-magenta' : 'text-muted hover:text-ink'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>
      {tab === 'status' ? (
        <StatusPage />
      ) : tab === 'suspects' ? (
        <AdminSuspects />
      ) : tab === 'quality' ? (
        <AdminQuality />
      ) : tab === 'ops' ? (
        <AdminOps />
      ) : (
        <AdminDemoEdit />
      )}
    </div>
  );
}
