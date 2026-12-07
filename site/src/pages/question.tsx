import { Link, useParams } from 'react-router-dom';
import { View } from '@/components/view';
import { findQuestion, presetOf } from '@/lib/registry';
import { cn } from '@/lib/utils';
import { NotFoundPage } from './coming';

/** A curated dashboard: one question, a few preset Views. */
export function QuestionPage() {
  const { id } = useParams();
  const found = id ? findQuestion(id) : undefined;
  if (!found) return <NotFoundPage />;
  const { topic, question } = found;
  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <header className="space-y-2">
        <div className="text-xs text-muted-foreground">
          <Link to="/" className="hover:text-foreground">
            Home
          </Link>{' '}
          / {topic.label}
        </div>
        <h1 className="text-xl font-semibold">{question.title}</h1>
        <p className="text-sm text-muted-foreground">{question.intro}</p>
        {question.try && (
          <ul className="flex flex-wrap gap-2 pt-1">
            {question.try.map((t) => (
              <li key={t} className="rounded-full border bg-card px-3 py-1 text-xs">
                Try: {t}
              </li>
            ))}
          </ul>
        )}
      </header>
      <div className="grid grid-cols-1 gap-6 2xl:grid-cols-2">
        {question.views.map((v) => {
          const p = presetOf(v);
          if (!p) return null;
          const wide = p.spec.kind === 'map' || p.spec.kind === 'outliers' || question.views.length === 1;
          return (
            <div key={v} className={cn(wide && '2xl:col-span-2')}>
              <View viewKey={`p:${p.id}`} title={p.title} howToRead={p.howToRead} example={p.example} preset={p.spec} from={p.id} />
            </div>
          );
        })}
      </div>
    </div>
  );
}
