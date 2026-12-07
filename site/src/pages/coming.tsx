import { Link } from 'react-router-dom';

export function NotFoundPage() {
  return (
    <div className="mx-auto max-w-2xl space-y-2 rounded-xl border border-dashed p-8">
      <h1 className="text-xl font-semibold">Nothing here</h1>
      <p className="text-sm text-muted-foreground">
        This page does not exist. Pick a question on the left, or go <Link className="link" to="/">home</Link>.
      </p>
    </div>
  );
}
