import { useEffect, useState } from 'react';
import type { AdminOverview, AdminUser, AdminUsers } from './admin-data';
import { CardMark, Icon, Notice } from './components';
import { ConfirmAction } from './confirm-action';
import { api, ApiError, useResource } from './data';
import './admin.css';

const date = new Intl.DateTimeFormat('ru', { dateStyle: 'medium' });
const number = new Intl.NumberFormat('ru');

function loadUsers(key: string, signal: AbortSignal) {
  return api<AdminUsers>('/admin/users', 'POST', JSON.parse(key), signal);
}

export default function Admin() {
  const [visible, setVisible] = useState(!document.hidden);
  const [version, setVersion] = useState(0);
  const [input, setInput] = useState('');
  const [filter, setFilter] = useState({ email: '', page: 1 });
  const refresh = () => setVersion(value => value + 1);

  // Discard the directory in the background. Revalidate on return, including
  // after another tab changes the session or the owner withdraws access.
  useEffect(() => {
    const update = () => setVisible(!document.hidden);
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, []);

  return <div className="admin-page">
    <header className="page-heading">
      <div><a className="admin-back" href="#/account"><Icon name="left" />Аккаунт</a>
        <h1>Управление Cardly</h1></div>
      <button className="button secondary" onClick={refresh}><Icon name="flip" />Обновить</button>
    </header>
    {visible && <Directory key={version} input={input} setInput={setInput} filter={filter} setFilter={setFilter} refresh={refresh} />}
  </div>;
}

function Directory({ input, setInput, filter, setFilter, refresh }: {
  input: string; setInput: (value: string) => void;
  filter: { email: string; page: number }; setFilter: (filter: { email: string; page: number }) => void;
  refresh: () => void;
}) {
  const overview = useResource<AdminOverview>('/admin/overview');
  const list = useResource<AdminUsers>(JSON.stringify(filter), loadUsers);
  const [success, setSuccess] = useState('');
  const [expired, setExpired] = useState(false);
  const stats = overview.result && 'value' in overview.result ? overview.result.value : null;
  useEffect(() => {
    if (!stats) return;
    const timer = setTimeout(() => setExpired(true), stats.remainingMs);
    return () => clearTimeout(timer);
  }, [stats]);

  async function revoke(user: AdminUser) {
    try {
      await api('/admin/revoke-sessions', 'POST', { id: user.id });
      setSuccess('Сеансы для ' + user.email + ' завершены.');
      list.reload();
    } catch (error) {
      if (error instanceof ApiError && [401, 403, 404].includes(error.status)) refresh();
      else throw error;
    }
  }

  function search(email: string) {
    setSuccess('');
    if (filter.email === email && filter.page === 1) list.reload();
    setFilter({ email, page: 1 });
  }

  if (expired) return <p className="notice" role="alert">Час доступа истёк. Выйдите из аккаунта и войдите снова.</p>;
  if (!stats) return <Notice result={overview.result} reload={refresh} />;

  const { email, page } = filter;
  const result = list.result;
  return <>
    <Overview stats={stats} />
    <section aria-labelledby="admin-users">
      <div className="section-bar">
        <h2 id="admin-users">Пользователи</h2>
        <form role="search" onSubmit={event => { event.preventDefault(); search(input.trim()); }}>
          <label className="search-box">
            <span className="search-icon" aria-hidden="true" />
            <span className="sr-only">Поиск по почте</span>
            <input type="search" autoComplete="off" maxLength={254} placeholder="Поиск по почте" value={input}
              onChange={event => setInput(event.target.value)} />
          </label>
          <button className="button primary">Найти</button>
        </form>
      </div>
      {email && <p className="admin-filter">Поиск по «{email}» <button className="text-button"
        onClick={() => { setInput(''); search(''); }}>Сбросить</button></p>}
      {success && <p className="form-success" role="status">{success}</p>}
      {!result || 'error' in result ? <Notice result={result} reload={refresh} /> : <>
        <UserList users={result.value.users} revoke={revoke} />
        {(page > 1 || result.value.hasMore) && <div className="admin-pages">
          <button className="button secondary" disabled={page === 1}
            onClick={() => setFilter({ email, page: page - 1 })}><Icon name="left" />Назад</button>
          <span role="status">Страница {page}</span>
          <button className="button secondary" disabled={!result.value.hasMore}
            onClick={() => setFilter({ email, page: page + 1 })}>Дальше<Icon name="right" /></button>
        </div>}
      </>}
    </section>
  </>;
}

export function Overview({ stats }: { stats: AdminOverview }) {
  return <section className="feature admin-overview" aria-label="Сводка по Cardly">
    <div><h2><CardMark />За последние 7 дней</h2>
      <dl>
        <div><dt>Занимались</dt><dd>{number.format(stats.learners)}</dd></div>
        <div><dt>Тренировок</dt><dd>{number.format(stats.workouts)}</dd></div>
      </dl>
    </div>
    <dl>
      <div><dt>Аккаунтов</dt><dd>{number.format(stats.users)}</dd></div>
      <div><dt>Наборов</dt><dd>{number.format(stats.decks)}</dd></div>
      <div><dt>Групп</dt><dd>{number.format(stats.groups)}</dd></div>
    </dl>
  </section>;
}

export function UserList({ users, revoke }: { users: AdminUser[]; revoke: (user: AdminUser) => Promise<void> }) {
  if (!users.length) return <p role="status" className="surface">Пользователи не найдены.</p>;
  return <ul className="admin-users surface">
    {users.map(user => <li key={user.id}>
      <div className="admin-identity">
        <span className="avatar" aria-hidden="true">{[...user.name][0]?.toUpperCase()}</span>
        <div><strong>{user.name}</strong>{user.self && <b>Вы</b>}
          <span>{user.email}</span>
          <small>{user.registeredAt ? 'Регистрация ' + date.format(user.registeredAt) : 'Дата регистрации неизвестна'}</small>
        </div>
      </div>
      <div className="admin-method">
        {user.provider === 'google' ? 'Google' : 'Почта и пароль'}
        <small className={user.verified ? 'verified' : ''}>
          {user.verified ? 'Почта подтверждена' : 'Почта не подтверждена'}
        </small>
      </div>
      <div className="admin-counts"><span>Наборов <strong>{user.decks}</strong></span>
        <span>Сеансов <strong>{user.sessions}</strong></span></div>
      <div className="admin-control">
        {user.self ? <a className="text-button" href="#/account">Мои сеансы</a>
          : user.sessions > 0 ? <ConfirmAction label="Завершить сеансы" title="Завершить все сеансы?"
            detail={user.email + ' (' + (user.provider === 'google' ? 'Google' : 'почта и пароль') +
              ') придётся войти заново на всех устройствах. Наборы и прогресс сохранятся.'}
            confirm="Завершить сеансы" pending="Завершаем…" onConfirm={() => revoke(user)} />
          : <span className="muted">Нет сеансов</span>}
      </div>
    </li>)}
  </ul>;
}
