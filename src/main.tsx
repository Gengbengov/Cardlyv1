import { Component, lazy, StrictMode, Suspense, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import type { Session, User } from './model';
import { Brand, CardMark, Notice } from './components';
import { api, loadSession, message, useResource } from './data';
import { notifySessionChange, watchSession } from './session-sync';
import Library, { dailyStudyRoute } from './library';
import { AuthPage } from './auth';
import { clearDrafts, hasDrafts } from './drafts';
import { mayLeave, releaseNavigation } from './navigation';
import './style.css';

const Account = lazy(() => import('./account'));
const Editor = lazy(() => import('./editor'));
const DeckPage = lazy(() => import('./deck'));
const GroupPage = lazy(() => import('./groups').then(({ GroupPage }) => ({ default: GroupPage })));
const Groups = lazy(() => import('./groups').then(({ Groups }) => ({ default: Groups })));
const JoinGroup = lazy(() => import('./groups').then(({ JoinGroup }) => ({ default: JoinGroup })));
const LearningPath = lazy(() => import('./learning-path'));
const DailyStudy = lazy(() => import('./daily-study'));

class PageBoundary extends Component<{ children: ReactNode }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (!this.state.failed) return this.props.children;
    return <section className="startup" role="alert">
      <h2>Не удалось открыть страницу</h2>
      <p>Проверьте подключение и обновите страницу.</p>
      <div className="actions">
        <button className="button primary" onClick={() => location.reload()}>Обновить</button>
        <a className="button secondary" href="#/">В библиотеку</a>
      </div>
    </section>;
  }
}

function App() {
  const { result, reload } = useResource<Session>('/session', loadSession);
  const [route, setRoute] = useState(() => location.hash.slice(1) || '/');
  useEffect(() => {
    const update = () => {
      const next = location.hash.slice(1) || '/';
      if (next === route) return;
      if (!mayLeave()) {
        history.replaceState(null, '', '#' + route);
        return;
      }
      setRoute(next);
      window.scrollTo(0, 0);
    };
    addEventListener('hashchange', update);
    return () => removeEventListener('hashchange', update);
  }, [route]);
  if (!result || 'error' in result) return <main className="startup"><Brand /><Notice result={result} reload={reload} /></main>;
  const { user, mail, googleEnabled } = result.value;
  const invite = route.match(/^\/join\/([a-f0-9]{64})$/)?.[1];
  if (!user) return <AuthPage mail={mail} googleEnabled={googleEnabled} reload={reload} invite={invite} />;
  return <Workspace session={result.value} user={user} route={route} invite={invite} />;
}

function Workspace({ session, user, route, invite }: { session: Session; user: User; route: string; invite?: string }) {
  const { draftScope, mail, imageAI, googleImages, photoUploads } = session;
  const images = { imageAI, googleImages, photoUploads };
  const [verifyEmail, setVerifyEmail] = useState(session.verificationPending);
  const [leaving, setLeaving] = useState(false);
  const [expired, setExpired] = useState(false);
  const [error, setError] = useState('');
  const deckRoute = route.match(/^\/decks\/([\da-f-]+)(?:\/(edit|study))?(?:\?group=([\da-f-]+))?$/i);
  const groupRoute = route.match(/^\/groups\/([\da-f-]+)$/i);
  const oxfordRoute = route.match(/^\/learning-path\/(a1|a2|b1|b2|c1)\/oxford\/([a-z0-9-]+)$/);
  const learningRoute = route.match(/^\/learning-path(?:\/([abc][12])(?:\/([a-z0-9-]+))?|\/([a-z0-9-]+))?$/);
  const inGroups = route === '/groups' || groupRoute || invite || deckRoute?.[3];
  useEffect(() => watchSession(draftScope, setExpired, setVerifyEmail), [draftScope]);

  async function logout() {
    if (leaving || !mayLeave()) return;
    if (hasDrafts(draftScope) && !window.confirm('При выходе черновики в этой вкладке удалятся. Выйти из аккаунта?')) return;
    setLeaving(true);
    setError('');
    try {
      await api('/auth/logout', 'POST');
      notifySessionChange();
      releaseNavigation();
      clearDrafts(draftScope);
      history.replaceState(null, '', '/');
      location.reload();
    } catch (error) {
      setError(message(error));
      setLeaving(false);
    }
  }

  return <div className="workspace">
    <aside className="sidebar">
      <Brand />
      <nav aria-label="Навигация">
        <a href="#/" aria-current={!inGroups && (route === '/' || route === dailyStudyRoute || route === '/new' || route === '/example' || deckRoute) ? 'page' : undefined}><CardMark />Библиотека</a>
        <a href="#/learning-path" aria-current={learningRoute || oxfordRoute ? 'page' : undefined}>
          <span className="learning-mark" aria-hidden="true"><i /><i /></span>Learning Path
        </a>
        <a href="#/groups" aria-current={inGroups ? 'page' : undefined}><span className="people-icon" aria-hidden="true"><i /><i /></span>Группы</a>
      </nav>
      <div className="account">
        <a href="#/account" aria-current={route === '/account' ? 'page' : undefined}>
          <span className="avatar" aria-hidden="true">{[...user.name][0]?.toUpperCase()}</span>
          <span><strong>{user.name}</strong><small>Аккаунт</small></span>
        </a>
        <button onClick={logout} disabled={leaving}>{leaving ? 'Выходим…' : 'Выйти'}</button>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
    </aside>
    <main className="main-content" key={route}>
      {expired && <p className="notice session-notice" role="alert">
        Сеанс завершён. <button type="button" onClick={() => location.reload()}>Войти снова</button>
      </p>}
      <PageBoundary>
        <Suspense fallback={<p className="muted" role="status">Загрузка…</p>}>
          {route === '/' ? <Library draftScope={draftScope} verifyEmail={verifyEmail} />
            : route === '/account' ? <Account user={user} mail={mail} onVerified={() => {
                setVerifyEmail(false);
                notifySessionChange();
              }} />
            : route === dailyStudyRoute ? <DailyStudy />
            : route === '/new' || route === '/example' ? <Editor draftScope={draftScope} example={route === '/example'} images={images} />
            : learningRoute || oxfordRoute ? <LearningPath courseId={oxfordRoute?.[1] ?? learningRoute?.[1]}
                sectionId={learningRoute?.[2] ?? learningRoute?.[3]} topicId={oxfordRoute?.[2]} />
            : route === '/groups' ? <Groups />
            : groupRoute ? <GroupPage id={groupRoute[1]} />
            : invite ? <JoinGroup token={invite} />
            : deckRoute ? <DeckPage draftScope={draftScope} id={deckRoute[1]} mode={deckRoute[2]} groupId={deckRoute[3]} images={images} />
            : <><h1>Страница не найдена</h1><a className="button secondary" href="#/">В библиотеку</a></>}
        </Suspense>
      </PageBoundary>
    </main>
  </div>;
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
