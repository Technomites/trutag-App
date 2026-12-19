'use client';
import { ShellError } from '../../_errors/ErrorViews';

/** A crash inside a console panel: the console shell and menu stay. */
export default function ConsoleError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <>
      <title>Something went wrong · TRUTAG Signal</title>
      <ShellError error={error} retry={retry} homeHref="/console/overview" />
    </>
  );
}
