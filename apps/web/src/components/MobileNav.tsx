import { navigate, useRoute } from '../router';
import { useI18n } from '../i18n';

type IconName = 'stations' | 'compare' | 'map' | 'cameras' | 'info' | 'status';

export function MobileNav() {
  const route = useRoute();
  const { t } = useI18n();

  const items: { page: string; icon: IconName; label: string; path: string }[] = [
    { page: 'home', icon: 'stations', label: t('nav.stations'), path: '/' },
    { page: 'compare', icon: 'compare', label: t('nav.compareShort'), path: '/compare' },
    { page: 'map', icon: 'map', label: t('nav.map'), path: '/map' },
    { page: 'cameras', icon: 'cameras', label: t('nav.cameras'), path: '/cameras' },
    { page: 'about', icon: 'info', label: t('nav.info'), path: '/about' },
    { page: 'admin', icon: 'status', label: t('nav.adminShort'), path: '/admin' }
  ];

  return (
    <nav className="fixed inset-x-0 bottom-0 z-20 border-t border-line/70 bg-bg/95 backdrop-blur sm:hidden">
      <div className="mx-auto flex max-w-6xl items-stretch justify-around">
        {items.map((item) => {
          const active = route.page === item.page;
          return (
            <button
              key={item.page}
              onClick={() => navigate(item.path)}
              aria-current={active ? 'page' : undefined}
              className={`flex min-w-0 flex-1 flex-col items-center gap-0.5 px-0.5 py-2 text-[10px] font-semibold transition ${
                active ? 'text-magenta' : 'text-muted'
              }`}
            >
              <NavIcon name={item.icon} />
              <span className="max-w-full truncate">{item.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}

function NavIcon({ name }: { name: IconName }) {
  const common = {
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.8,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    viewBox: '0 0 24 24',
    className: 'h-5 w-5'
  };
  switch (name) {
    case 'stations':
      return (
        <svg {...common}>
          <path d="M4 7h16M4 12h16M4 17h16" />
          <circle cx="8" cy="7" r="1.6" fill="currentColor" stroke="none" />
          <circle cx="14" cy="12" r="1.6" fill="currentColor" stroke="none" />
          <circle cx="10" cy="17" r="1.6" fill="currentColor" stroke="none" />
        </svg>
      );
    case 'compare':
      return (
        <svg {...common}>
          <path d="M4 19V5M4 19h16" />
          <path d="M7 15l3-4 3 2 4-6" />
        </svg>
      );
    case 'map':
      return (
        <svg {...common}>
          <path d="M9 4l6 2 5-2v14l-5 2-6-2-5 2V6l5-2z" />
          <path d="M9 4v14M15 6v14" />
        </svg>
      );
    case 'cameras':
      return (
        <svg {...common}>
          <rect x="3" y="7" width="12" height="10" rx="2" />
          <path d="M15 10.5l6-3v9l-6-3" />
        </svg>
      );
    case 'info':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="8.5" />
          <path d="M12 11v5" />
          <circle cx="12" cy="8" r="1" fill="currentColor" stroke="none" />
        </svg>
      );
    case 'status':
      return (
        <svg {...common}>
          <path d="M3 12h4l2.5-6 4.5 12 2-6h5" />
        </svg>
      );
  }
}
