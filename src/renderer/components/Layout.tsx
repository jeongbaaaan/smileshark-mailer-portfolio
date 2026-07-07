import { NavLink, Outlet } from 'react-router-dom';
import { cn } from '@renderer/lib/utils';
import { Building2, Mail, FileText, History, Settings, TrendingUp } from 'lucide-react';

const NAV_ITEMS = [
  { to: '/', label: 'Home', icon: Mail, end: true },
  { to: '/customers', label: 'Customers', icon: Building2 },
  { to: '/pipeline', label: 'Pipeline', icon: TrendingUp },
  { to: '/templates', label: 'Templates', icon: FileText },
  { to: '/history', label: 'History', icon: History },
  { to: '/settings', label: 'Settings', icon: Settings, disabled: true },
] as const;

export function Layout() {
  return (
    <div className="flex h-screen flex-col bg-background text-foreground">
      <header className="flex h-14 items-center border-b px-6">
        <div className="flex items-center gap-2 font-semibold">
          <Mail className="h-5 w-5" />
          <span>SmileShark Mailer</span>
        </div>
        <span className="ml-3 rounded-md bg-muted px-2 py-0.5 text-xs text-muted-foreground">
          web dev
        </span>
        <div className="ml-auto">
          <span
            className="rounded-md bg-muted px-2 py-0.5 text-xs text-muted-foreground"
            title="발송은 Gmail 크롬 확장으로 처리합니다. OAuth·로그인 불필요 (ADR-0011)."
          >
            핸드오프 모드 · Gmail 확장 사용
          </span>
        </div>
      </header>

      <div className="flex flex-1 overflow-hidden">
        <nav className="w-56 border-r p-3">
          <ul className="space-y-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const disabled = 'disabled' in item && item.disabled;
              if (disabled) {
                return (
                  <li key={item.to}>
                    <span
                      className={cn(
                        'flex items-center gap-2 rounded-md px-3 py-2 text-sm text-muted-foreground/60',
                      )}
                      aria-disabled="true"
                      title="Coming in a later slice"
                    >
                      <Icon className="h-4 w-4" />
                      {item.label}
                    </span>
                  </li>
                );
              }
              return (
                <li key={item.to}>
                  <NavLink
                    to={item.to}
                    end={'end' in item ? item.end : false}
                    className={({ isActive }: { isActive: boolean }) =>
                      cn(
                        'flex items-center gap-2 rounded-md px-3 py-2 text-sm transition-colors',
                        isActive
                          ? 'bg-accent text-accent-foreground font-medium'
                          : 'text-muted-foreground hover:bg-accent/50 hover:text-foreground',
                      )
                    }
                  >
                    <Icon className="h-4 w-4" />
                    {item.label}
                  </NavLink>
                </li>
              );
            })}
          </ul>
        </nav>

        <main className="flex-1 overflow-auto p-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
