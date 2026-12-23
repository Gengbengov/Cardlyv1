import { Component, lazy, StrictMode, Suspense, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import type { Session, User } from './model';
import { Brand, Flame, Icon, Notice } from './components';
import { ActivityContext, useActivityHistory } from './activity-context';
import { dayCount } from './activity';
import { avatarSrc } from './profile-settings';
import type { Learner } from './profile-settings';
import { api, loadSession, message, useResource } from './data';
import { notifySessionChange, watchSession } from './session-sync';
import Library, { dailyStudyRoute } from './library';
import { useCourseLevel } from './use-course-level';
import { clearDrafts, hasDrafts } from './drafts';
import { mayLeave, releaseNavigation } from './navigation';
import { BasketProvider } from './word-basket';
import './style.css';
import { SpeechProvider } from './speech-controls';

const Account = lazy(() => import('./account'));
const AuthPage = lazy(() => import('./auth').then(({ AuthPage }) => ({ default: AuthPage })));
const Profile = lazy(() => import('./profile'));
const Admin = lazy(() => import('./admin'));
const Editor = lazy(() => import('./editor'));
const DeckPage = lazy(() => import('./deck'));
const GroupPage = lazy(() => import('./groups').then(({ GroupPage }) => ({ default: GroupPage })));
const Groups = lazy(() => import('./groups').then(({ Groups }) => ({ default: Groups })));
const JoinGroup = lazy(() => import('./groups').then(({ JoinGroup }) => ({ default: JoinGroup })));
const Translations = lazy(() => import('./translation-practice'));
const LearningPath = lazy(() => import('./learning-path'));
const ProgressPage = lazy(() => import('./progress'));
const ReviewStudy = lazy(() => import('./review-study'));
const DailyStudy = lazy(() => import('./daily-study'));
const Basket = lazy(() => import('./basket'));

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
  return <SpeechProvider key={result.value.draftScope} scope={result.value.draftScope} libraryId={result.value.voiceLibrary}>
    {user ? <BasketProvider key={result.value.draftScope} scope={result.value.draftScope}>
      <Workspace session={result.value} user={user} route={route} invite={invite} />
    </BasketProvider>
      : <PageBoundary><Suspense fallback={<main className="startup"><Brand /><p role="status">Загрузка…</p></main>}>
        <AuthPage mail={mail} googleEnabled={googleEnabled} reload={reload} invite={invite} />
      </Suspense></PageBoundary>}
  </SpeechProvider>;
}

function Workspace({ session, user, route, invite }: { session: Session; user: User; route: string; invite?: string }) {
  const { draftScope, mail, imageAI, googleImages, photoUploads } = session;
  const images = { imageAI, googleImages, photoUploads };
  const [verifyEmail, setVerifyEmail] = useState(session.verificationPending);
  const [learner, setLearner] = useState<Learner>(() => ({
    name: user.name, avatar: 'fox', dailyGoal: 10, registeredAt: null, ...session.profile,
  }));
  const activity = useActivityHistory(learner.dailyGoal);
  const streak = activity.stats?.current;
  const [leaving, setLeaving] = useState(false);
  const [expired, setExpired] = useState(false);
  const [error, setError] = useState('');
  const reviewRoute = route === '/review' || route.startsWith('/review?');
  const deckRoute = route.match(/^\/decks\/([\da-f-]+)(?:\/(edit|study))?(?:\?group=([\da-f-]+))?$/i);
  const groupRoute = route.match(/^\/groups\/([\da-f-]+)$/i);
  const translationRoute = route.match(/^\/learning-path\/translate(?:\/([a-z-]+)\/([1-9]\d?)|\/(a2|b1))?$/);
  const oxfordRoute = route.match(/^\/learning-path\/([abc][12])\/oxford\/([a-z0-9-]+)$/);
  const learningRoute = translationRoute ? null : route.match(/^\/learning-path(?:\/([abc][12])(?:\/([a-z0-9-]+))?|\/([a-z0-9-]+))?$/);
  // Older A1 lesson links did not include the level.
  const level = useCourseLevel(draftScope, translationRoute?.[3] ?? oxfordRoute?.[1] ?? learningRoute?.[1] ?? (learningRoute?.[3] ? 'a1' : undefined));
  const inGroups = route === '/groups' || groupRoute || invite || deckRoute?.[3];
  useEffect(() => watchSession(draftScope, setExpired, setVerifyEmail, state => {
    if (state.user && state.profile) setLearner({ name: state.user.name, ...state.profile });
  }), [draftScope]);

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

  return <ActivityContext.Provider value={activity}><div className="workspace">
    <aside className="sidebar">
      <Brand />
      <nav aria-label="Навигация">
        <a href="#/" aria-current={!inGroups && (route === '/' || route === dailyStudyRoute || route === '/new' || route === '/example' || deckRoute) ? 'page' : undefined}>
          <Icon name="library" /><span className="nav-full">Библиотека</span><span className="nav-short">Наборы</span>
        </a>
        <a href="#/learning-path" aria-current={learningRoute || oxfordRoute || translationRoute ? 'page' : undefined}>
          <Icon name="course" /><span className="nav-full" lang="en">Learning Path</span><span className="nav-short">Курсы</span>
        </a>
        <a href="#/basket" aria-current={route === '/basket' ? 'page' : undefined}>
          <Icon name="basket" /><span className="nav-full">Корзина</span><span className="nav-short">Корзина</span>
        </a>
        <a href="#/progress" aria-current={route === '/progress' || reviewRoute ? 'page' : undefined}>
          <Icon name="progress" />Прогресс
        </a>
        <a href="#/groups" aria-current={inGroups ? 'page' : undefined}><Icon name="people" />Группы</a>
        <a href="#/profile" aria-current={route === '/profile' ? 'page' : undefined}><Icon name="profile" />Профиль</a>
      </nav>
      <div className="account">
        {streak ? <a className="nav-streak" href="#/profile" aria-label={dayCount(streak) + ' подряд'} title={dayCount(streak) + ' подряд'}>
          <Flame /><span>{dayCount(streak)} подряд</span><strong aria-hidden="true">{streak}</strong>
        </a> : null}
        <a className="account-link" href="#/profile">
          <img className="avatar" src={avatarSrc(learner.avatar)} alt="Профиль" width="40" height="40" />
          <span><strong>{learner.name}</strong><small>{activity.stats?.rank.name ?? 'Мой профиль'}</small></span>
        </a>
        <a className="account-settings" href="#/account" aria-current={route === '/account' ? 'page' : undefined}
          aria-label="Настройки аккаунта" title="Настройки аккаунта">
          <Icon name="settings" /><span>Настройки</span>
        </a>
        <button type="button" onClick={logout} disabled={leaving} aria-label={leaving ? 'Выходим…' : 'Выйти'} title="Выйти">
          <Icon name="exit" /><span>{leaving ? 'Выходим…' : 'Выйти'}</span>
        </button>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
    </aside>
    <main className="main-content" key={route}>
      {expired && <p className="notice session-notice" role="alert">
        Сеанс завершён. <button type="button" onClick={() => location.reload()}>Войти снова</button>
      </p>}
      <PageBoundary>
        <Suspense fallback={<p className="muted" role="status">Загрузка…</p>}>
          {route === '/' ? <Library draftScope={draftScope} verifyEmail={verifyEmail} level={level} />
            : route === '/profile' ? <Profile level={level} learner={learner} onSave={next => { setLearner(next); notifySessionChange(); }} />
            : route === '/account' ? <Account user={{ ...user, name: learner.name }} avatar={learner.avatar} mail={mail} scope={draftScope} isAdmin={session.isAdmin && !expired} onVerified={() => {
                setVerifyEmail(false);
                notifySessionChange();
              }} />
            : route === '/admin' && session.isAdmin && !expired ? <Admin />
            : route === '/basket' ? <Basket />
            : route === '/progress' ? <ProgressPage />
            : reviewRoute ? <ReviewStudy source={new URLSearchParams(route.split('?')[1]).get('source') ?? undefined} />
            : route === dailyStudyRoute ? <DailyStudy level={level} />
            : route === '/new' || route === '/example' ? <Editor draftScope={draftScope} example={route === '/example'} images={images} />
            : translationRoute ? <Translations topicId={translationRoute[1] ?? translationRoute[3]} round={Number(translationRoute[2])} />
            : learningRoute || oxfordRoute ? <LearningPath courseId={level}
                sectionId={learningRoute?.[2] ?? learningRoute?.[3]} topicId={oxfordRoute?.[2]} />
            : route === '/groups' ? <Groups />
            : groupRoute ? <GroupPage id={groupRoute[1]} />
            : invite ? <JoinGroup token={invite} />
            : deckRoute ? <DeckPage draftScope={draftScope} id={deckRoute[1]} mode={deckRoute[2]} groupId={deckRoute[3]} images={images} />
            : <><h1>Страница не найдена</h1><a className="button secondary" href="#/">В библиотеку</a></>}
        </Suspense>
      </PageBoundary>
    </main>
  </div></ActivityContext.Provider>;
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
