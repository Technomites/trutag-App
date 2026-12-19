'use client';
/**
 * Shared help guide layout, used by the Super Admin guide (/console/help) and the client guide (/dashboard/help),
 * so both panels look and behave the same: header, optional intro banner, search with a live count,
 * "On this page" (sticky list on wide screens, a collapsible box on narrow ones) and numbered section cards.
 */
import Link from 'next/link';
import { isValidElement, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Icon, NoResults, PageHeader, SearchInput, type IconName } from '@/ui';
import s from './help.module.css';

/* ------------------------------------------------------------------ types */

export interface HelpLink { href: string; label: string }
export interface HelpFaq { id?: string; q: string; a: ReactNode }
export interface HelpSectionData {
  /** Anchor id, so links like /console/help#backups work. */
  id: string;
  title: string;
  icon: IconName;
  /** One sentence under the title. */
  lead?: string;
  /** "Open X" links to the pages this section is about (only the ones the user can open). */
  links?: HelpLink[];
  /** The user's role can't open the page this section is about. */
  locked?: boolean;
  body?: ReactNode;
  faqs?: HelpFaq[];
}

export interface HelpPageProps {
  title?: string;
  description: ReactNode;
  /** Optional banner under the header (like a greeting). */
  intro?: ReactNode;
  sections: HelpSectionData[];
  searchPlaceholder: string;
  /** One sentence shown when nothing matches, like "Try another word, like batch or alert." */
  noResultsHint: string;
}

/* ------------------------------------------------------------------ small pieces */

/** Inline code, like a token or a command. */
export function HelpCode({ children }: { children: ReactNode }) {
  return <code className={s.code}>{children}</code>;
}

/** Term + explanation pairs (tap results, roles, settings). */
export function HelpTerms({ items }: { items: Array<[ReactNode, ReactNode]> }) {
  return (
    <dl className={s.terms}>
      {items.map(([t, d], i) => (
        <div key={i}>
          <dt>{t}</dt>
          <dd>{d}</dd>
        </div>
      ))}
    </dl>
  );
}

/* ------------------------------------------------------------------ search helpers */

/** Plain text of a React tree, so the search box can match what's on screen. */
function textOf(node: ReactNode): string {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join(' ');
  if (isValidElement(node)) {
    const p = node.props as { children?: ReactNode; title?: unknown; items?: unknown };
    const items = Array.isArray(p.items) ? textOf(p.items.flat() as ReactNode[]) : '';
    return `${typeof p.title === 'string' ? `${p.title} ` : ''}${items} ${textOf(p.children)}`;
  }
  return '';
}
const norm = (t: string) => t.toLowerCase().replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ');
const matches = (haystack: string, terms: string[]) => terms.every((t) => haystack.includes(t));
const faqId = (sec: HelpSectionData, f: HelpFaq, i: number) => f.id ?? `${sec.id}-${i + 1}`;
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/* ------------------------------------------------------------------ section */

export function HelpSection({ section, number, faqs }: { section: HelpSectionData; number: number; faqs?: HelpFaq[] }) {
  const links = section.links ?? [];
  return (
    <section id={section.id} className={s.section} aria-labelledby={`${section.id}-h`}>
      <header className={s.head}>
        <div className={s.titleRow}>
          <span className={s.badge} aria-hidden="true"><Icon name={section.icon} size={20} /></span>
          <h2 id={`${section.id}-h`} className={s.title}>
            <span className={s.num}>{number}.</span> {section.title}
          </h2>
        </div>
        {section.locked ? (
          <span className={s.locked}><Icon name="lock" size={16} />Your role can’t open this page</span>
        ) : links.length ? (
          <span className={s.links}>
            {links.map((l) => (
              <Link key={l.href} href={l.href} className={s.link}>
                {l.label}
                <Icon name="arrow-right" size={16} />
              </Link>
            ))}
          </span>
        ) : null}
      </header>
      {section.lead ? <p className={s.lead}>{section.lead}</p> : null}
      <div className={s.body}>
        {section.body}
        {faqs?.length ? (
          <div className={s.faq}>
            {faqs.map((f, i) => (
              <div key={faqId(section, f, i)} id={faqId(section, f, i)} className={s.qa}>
                <h3>{f.q}</h3>
                {f.a}
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ page */

export function HelpPage({ title = 'Help guide', description, intro, sections, searchPlaceholder, noResultsHint }: HelpPageProps) {
  const [q, setQ] = useState('');
  const [active, setActive] = useState<string>(sections[0]?.id ?? '');

  // Search text per section and per question, built once.
  const index = useMemo(() => sections.map((sec) => ({
    id: sec.id,
    head: norm(`${sec.title} ${sec.lead ?? ''} ${(sec.links ?? []).map((l) => l.label).join(' ')}`),
    body: norm(textOf(sec.body)),
    faqs: (sec.faqs ?? []).map((f, i) => ({ id: faqId(sec, f, i), text: norm(`${f.q} ${textOf(f.a)}`) })),
  })), [sections]);

  const terms = useMemo(() => norm(q).trim().split(' ').filter(Boolean), [q]);

  // Which sections (and which questions in them) to show. null = the whole section.
  const visible = useMemo(() => {
    const out = new Map<string, Set<string> | null>();
    for (const it of index) {
      if (!terms.length || matches(`${it.head} ${it.body}`, terms)) { out.set(it.id, null); continue; }
      const hits = it.faqs.filter((f) => matches(`${it.head} ${f.text}`, terms)).map((f) => f.id);
      if (hits.length) out.set(it.id, new Set(hits));
    }
    return out;
  }, [index, terms]);

  const shown = sections.filter((sec) => visible.has(sec.id));
  const numberOf = (sec: HelpSectionData) => sections.indexOf(sec) + 1;
  const faqsOf = (sec: HelpSectionData) => {
    const only = visible.get(sec.id);
    return (sec.faqs ?? []).filter((f, i) => !only || only.has(faqId(sec, f, i)));
  };

  // Links like /console/help#backups: the page renders after the shell loads, so scroll once it's here.
  useEffect(() => {
    const id = decodeURIComponent(window.location.hash.slice(1));
    if (id) document.getElementById(id)?.scrollIntoView();
  }, []);

  // Highlight the section being read in "On this page".
  const shownKey = shown.map((x) => x.id).join(',');
  // The active one is the last section whose top has passed the upper third of the screen.
  useEffect(() => {
    const els = shownKey.split(',').map((id) => (id ? document.getElementById(id) : null)).filter((e): e is HTMLElement => !!e);
    if (!els.length) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const line = Math.min(window.innerHeight * 0.35, 320);
      let current = els[0];
      for (const el of els) { if (el.getBoundingClientRect().top <= line) current = el; else break; }
      // At the very bottom, the last section is the one being read.
      const doc = document.documentElement;
      if (window.scrollY > 0 && window.innerHeight + window.scrollY >= doc.scrollHeight - 2) current = els[els.length - 1];
      setActive(current.id);
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(update); };
    update();
    document.addEventListener('scroll', onScroll, { capture: true, passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      document.removeEventListener('scroll', onScroll, { capture: true });
      window.removeEventListener('resize', onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [shownKey]);

  // "3 sections and 2 questions match “reset”."
  let countText: string | null = null;
  if (terms.length) {
    if (!shown.length) countText = 'Nothing matches your search.';
    else {
      // A FAQ section counts its matching questions; any other section counts once.
      const secs = shown.filter((sec) => !sec.faqs?.length).length;
      const qs = shown.reduce((n, sec) => n + (sec.faqs?.length ? faqsOf(sec).length : 0), 0);
      const parts = [secs ? plural(secs, 'section', 'sections') : null, qs ? plural(qs, 'question', 'questions') : null].filter(Boolean);
      countText = `${parts.join(' and ')} ${secs + qs === 1 ? 'matches' : 'match'} “${q.trim()}”.`;
    }
  }

  const tocItems = (
    <ol className={s.tocList}>
      {shown.map((sec) => (
        <li key={sec.id}>
          <a
            href={`#${sec.id}`}
            className={s.tocLink}
            aria-current={active === sec.id ? 'location' : undefined}
            onClick={(e) => {
              setActive(sec.id);
              // On narrow screens the list sits in a box that opens; close it once a section is picked.
              e.currentTarget.closest('details')?.removeAttribute('open');
            }}
          >
            <span className={s.tocNum} aria-hidden="true">{numberOf(sec)}.</span>
            <span className={s.tocText}>{sec.title}</span>
            {sec.locked ? (
              <span className={s.tocLock} title="Your role can’t open this page">
                <Icon name="lock" size={14} />
                <span className="visually-hidden"> (your role can’t open this page)</span>
              </span>
            ) : null}
          </a>
        </li>
      ))}
    </ol>
  );
  const activeSec = shown.find((sec) => sec.id === active);

  return (
    <div className={s.page}>
      <PageHeader title={title} description={description} />

      {intro}

      <div className={s.searchRow}>
        <SearchInput
          className={s.search}
          value={q}
          onValueChange={setQ}
          label="Search the help guide"
          placeholder={searchPlaceholder}
        />
        <p className={s.count} role="status" aria-live="polite">{countText}</p>
      </div>

      {shown.length === 0 ? (
        <div className="card">
          <NoResults onClear={() => setQ('')}>{noResultsHint}</NoResults>
        </div>
      ) : (
        <div className={s.layout}>
          {/* Wide screens: sticky list beside the content. */}
          <nav className={s.toc} aria-labelledby="help-toc">
            <p id="help-toc" className={s.tocTitle}>On this page</p>
            {tocItems}
          </nav>

          {/* Narrow screens: a box that opens to show the list. */}
          <details className={s.tocCompact}>
            <summary className={s.tocSummary}>
              <span className={s.tocTitle}>On this page</span>
              <span className={s.tocCurrent}>
                {activeSec ? `${numberOf(activeSec)}. ${activeSec.title}` : plural(shown.length, 'section', 'sections')}
              </span>
              <Icon name="chevron-down" size={18} />
            </summary>
            <nav aria-label="On this page" className={s.tocCompactNav}>{tocItems}</nav>
          </details>

          <div className={s.content}>
            {shown.map((sec) => (
              <HelpSection
                key={sec.id}
                section={sec}
                number={numberOf(sec)}
                faqs={faqsOf(sec)}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
