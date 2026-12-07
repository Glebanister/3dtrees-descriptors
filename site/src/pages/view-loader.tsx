import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { loadView } from '@/lib/data';
import { useExplore, type ViewState } from '@/state/explore';

/** Opens a shared link: /v/<id> restores the stored state, then moves to its page. */
export function ViewLoader() {
  const { id } = useParams();
  const { restore } = useExplore();
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!id) return;
    loadView<ViewState>(id)
      .then(restore)
      .catch(() => setError(`No shared view with the id “${id}”.`));
    // restore changes on every render; load once per id.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  return <p className="text-sm text-muted-foreground">{error ?? 'Opening the shared view…'}</p>;
}
