'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { initials } from '@/lib/format';
import { IconButton } from '../Button';
import { Icon, type IconName } from '../Icon';
import { Logo } from '../Logo';
import { Menu, type MenuItem } from '../Menu';
import { ThemeToggle } from '../Nav';
import ui from '../ui.module.css';
import s from './shells.module.css';

export interface NavItem { href: string; label: string; icon: IconName; badge?: number; badgeLabel?: string; /** Tooltip: what the page is for. */ tip?: string }
export interface NavGroup { heading?: string; items: NavItem[] }

export interface AppShellProps {
  homeHref: string;
  contextLabel: string;
  contextGreen?: boolean;
  contextName?: ReactNode;
  groups: NavGroup[];
  account: { name: string; role: string; items: MenuItem[] } | null;
  banner?: ReactNode;
  children: ReactNode;
}

export function isActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(href + '/');
}

/** Shared sidebar/top-bar layout used by ConsoleShell and DashboardShell. */
export function AppShell({ homeHref, contextLabel, contextGreen, contextName, groups, account, banner, children }: AppShellProps) {
  const pathname = usePathname() || '';
  const [open, setOpen] = useState(false);
  const bannerRef = useRef<HTMLDivElement>(null);
  const [bannerH, setBannerH] = useState(0);

  useEffect(() => { setOpen(false); }, [pathname]);
  // Open slide-down nav (top-bar layout): Esc closes it, the page behind doesn't scroll, and it closes if the window grows to the sidebar layout.
  useEffect(() => {
    if (!open) return;
    const mq = window.matchMedia('(max-width: 900px)');
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    const onMq = () => { if (!mq.matches) setOpen(false); };
    const prev = document.body.style.overflow;
    if (mq.matches) document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', onKey);
    mq.addEventListener('change', onMq);
    return () => { document.body.style.overflow = prev; document.removeEventListener('keydown', onKey); mq.removeEventListener('change', onMq); };
  }, [open]);
  useEffect(() => {
    const el = bannerRef.current;
    if (!el) { setBannerH(0); return; }
    const ro = new ResizeObserver(() => setBannerH(el.offsetHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, [banner]);

  return (
    <div className={`${s.app} ${banner ? s.withBanner : ''} ${open ? s.navOpen : ''}`} style={{ ['--banner-h' as string]: `${bannerH}px` }}>
      <a href="#main" className="skip-link">Skip to content</a>
      {banner ? <div ref={bannerRef} className={s.staffBanner}>{banner}</div> : null}
      {open ? <div className={s.navScrim} aria-hidden="true" onClick={() => setOpen(false)} /> : null}
      <aside className={s.sidebar}>
        <div className={s.brand}>
          <Link href={homeHref} className={s.brandLink} aria-label={`iinovon TRUTAG, ${contextLabel === 'iinovon console' ? 'console overview' : 'overview'}`}>
            <Logo width={93} label="" />
          </Link>
          <div className={s.context}>
            <span className={`${s.contextLabel} ${contextGreen ? s.contextLabelGreen : ''}`}>{contextLabel}</span>
            {contextName ? <span className={s.contextName}>{contextName}</span> : null}
          </div>
        </div>
        <nav className={s.nav} aria-label="Main" id="main-nav">
          {groups.map((g, gi) => (g.items.length ? (
            <div key={gi}>
              {g.heading ? <p className={s.navHeading} id={`navh-${gi}`}>{g.heading}</p> : null}
              <ul className={s.navGroup} aria-labelledby={g.heading ? `navh-${gi}` : undefined}>
                {g.items.map((it) => (
                  <li key={it.href}>
                    <Link href={it.href} className={s.navItem} data-tip={it.tip} aria-current={isActive(pathname, it.href) ? 'page' : undefined}>
                      <Icon name={it.icon} size={18} />
                      <span className={s.navLabel}>{it.label}</span>
                      {it.badge ? (
                        <span className={ui.badge}><span aria-hidden="true">{it.badge}</span><span className="visually-hidden">, {it.badgeLabel || it.badge}</span></span>
                      ) : null}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ) : null))}
        </nav>
        <div className={s.foot}>
          {account ? (
            <Menu
              items={account.items}
              heading={account.name}
              label="Account"
              align="start"
              trigger={(p) => (
                <button {...p} type="button" className={s.account} aria-label={`Account: ${account.name}, ${account.role}`}>
                  <span className={ui.avatar} aria-hidden="true">{initials(account.name)}</span>
                  <span className={s.who} aria-hidden="true"><strong>{account.name}</strong><small>{account.role}</small></span>
                </button>
              )}
            />
          ) : (
            <span className={s.account} aria-hidden="true"><span className={ui.avatar} /></span>
          )}
          <ThemeToggle />
          <IconButton
            className={s.menuToggle}
            icon={open ? 'close' : 'menu'}
            label={open ? 'Close menu' : 'Menu'}
            aria-expanded={open}
            aria-controls="main-nav"
            onClick={() => setOpen((o) => !o)}
          />
        </div>
      </aside>
      <div className={s.main}>
        <main id="main" className={s.content} tabIndex={-1}>{children}</main>
      </div>
    </div>
  );
}
