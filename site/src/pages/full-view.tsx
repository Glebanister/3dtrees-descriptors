import { Link, useParams } from 'react-router-dom';
import { View, useViewInfo } from '@/components/view';
import { NotFoundPage } from './coming';
import { usePageTitle } from '@/lib/utils';

/** One View, large, with its settings open: the place to play with an example or your own View. */
export function FullViewPage() {
  const { key = '' } = useParams();
  const info = useViewInfo(key);
  usePageTitle(info.exists ? info.title : 'Not found');
  if (!info.exists) return <NotFoundPage />;
  return (
    <div className="mx-auto max-w-7xl space-y-3">
      <div className="text-xs text-muted-foreground">
        <Link to={info.mine ? '/dashboard' : '/'} className="hover:text-foreground">
          {info.mine ? 'Dashboard' : 'Examples'}
        </Link>{' '}
        / {info.mine ? 'Your View' : `Example: ${info.example?.short}`}
        {!info.mine && <span> · change anything, then add it to the dashboard</span>}
      </div>
      <View full viewKey={key} />
    </div>
  );
}
