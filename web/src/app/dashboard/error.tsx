'use client';
import { ShellError } from '../_errors/ErrorViews';

/** A crash inside a dashboard panel: the dashboard shell and menu stay. */
export default function DashboardError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <>
      <title>Something went wrong · TRUTAG Signal</title>
      <ShellError error={error} retry={retry} homeHref="/dashboard/overview" />
    </>
  );
}
