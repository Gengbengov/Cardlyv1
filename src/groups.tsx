import { useState } from 'react';
import type { FormEvent } from 'react';
import { CardMark, DeckTiles, Notice, SearchBox, normalizeQuery } from './components';
import { ConfirmAction } from './confirm-action';
import { api, message, useDeckPages, useResource } from './data';
import type { LibraryPage } from './data';
import type { DeckSummary, StudyGroup, StudyGroupSummary } from './model';

export function Groups() {
  const { result, reload } = useResource<{ groups: StudyGroupSummary[] }>('/groups');
  const [id] = useState(() => crypto.randomUUID());
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      const group = await api<{ id: string }>('/groups', 'POST', { id, name });
      if (location.hash === '#/groups') location.hash = '/groups/' + group.id;
    } catch (error) {
      setError(message(error));
      setBusy(false);
    }
  }

  return <>
    <header className="page-heading"><div><h1>Учебные группы</h1><p>Делитесь наборами и тренируйтесь вместе.</p></div></header>
    <form className="surface group-form" onSubmit={create}>
      <label>Название новой группы<input required maxLength={100} placeholder="Например, английский по вторникам"
        value={name} disabled={busy} onChange={(event) => setName(event.target.value)} /></label>
      <button className="button primary" disabled={busy || !name.trim()}>{busy ? 'Создаём…' : 'Создать группу'}</button>
      {error && <p className="form-error" role="alert">{error}</p>}
    </form>
    <h2 className="section-title">Ваши группы</h2>
    {result && 'value' in result
      ? result.value.groups.length
        ? <ul className="group-list">{result.value.groups.map((group) => <li key={group.id}>
          <a href={`#/groups/${group.id}`}><CardMark /><strong>{group.name}</strong>
            <span>{group.isOwner ? 'Владелец' : 'Участник'}</span><span aria-hidden="true">↗</span></a>
        </li>)}</ul>
        : <p className="empty-state">Создайте группу или откройте ссылку-приглашение от её владельца.</p>
      : <Notice result={result} reload={reload} />}
  </>;
}

export function JoinGroup({ token }: { token: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function join() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const { id } = await api<{ id: string }>('/groups/join', 'POST', { token });
      if (location.hash === '#/join/' + token) location.replace('#/groups/' + id);
    } catch (error) {
      setError(message(error));
      setBusy(false);
    }
  }

  return <>
    <a className="back" href="#/groups">← Учебные группы</a>
    <header className="page-heading"><div><h1>Приглашение в группу</h1><p>Вступите, чтобы открыть общие наборы карточек.</p></div></header>
    <button className="button primary" disabled={busy} onClick={join}>{busy ? 'Вступаем…' : 'Вступить в группу'}</button>
    {error && <p className="form-error" role="alert">{error}</p>}
  </>;
}

export function GroupPage({ id }: { id: string }) {
  const resource = useResource<StudyGroup>('/groups/' + id);
  if (!resource.result || 'error' in resource.result) {
    return <><a className="back" href="#/groups">← Учебные группы</a><Notice {...resource} /></>;
  }
  return <GroupDetails group={resource.result.value} />;
}

function GroupDetails({ group }: { group: StudyGroup }) {
  const [decks, setDecks] = useState(group.decks);
  const [members, setMembers] = useState(group.members);
  const [memberNotice, setMemberNotice] = useState('');
  const [token, setToken] = useState(group.inviteToken);
  const [showPicker, setShowPicker] = useState(false);
  const [removeId, setRemoveId] = useState('');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');
  const base = '/groups/' + group.id;
  const invite = token ? new URL('/#/join/' + token, location.origin).href : '';

  async function leaveGroup() {
    const from = location.hash;
    await api(base + (group.isOwner ? '' : '/membership'), 'DELETE');
    if (location.hash === from) location.replace('#/groups');
  }

  async function removeMember(membershipId: string) {
    setBusy(true);
    setError('');
    try {
      const result = await api<{ inviteToken: string }>(base + '/members/' + membershipId, 'DELETE');
      setMembers(previous => previous.filter(member => member.membershipId !== membershipId));
      setToken(result.inviteToken);
      setCopied(false);
      setMemberNotice('Участник исключён. Ссылка-приглашение обновлена.');
    } finally {
      setBusy(false);
    }
  }

  async function manageDeck(deck: DeckSummary, remove: boolean) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      if (remove) {
        await api(base + '/decks/' + deck.id, 'DELETE');
        setDecks((previous) => previous.filter(({ id }) => id !== deck.id));
        setRemoveId('');
      } else {
        await api(base + '/decks', 'POST', { deckId: deck.id });
        setDecks((previous) => [deck, ...previous]);
        setShowPicker(false);
      }
    } catch (error) {
      setError(message(error));
    } finally {
      setBusy(false);
    }
  }

  async function copyInvite() {
    setError('');
    try {
      await navigator.clipboard.writeText(invite);
      setCopied(true);
    } catch {
      setError('Скопируйте приглашение из поля со ссылкой.');
    }
  }

  async function renewInvite() {
    if (busy) return;
    setBusy(true);
    setCopied(false);
    setError('');
    try {
      const result = await api<{ inviteToken: string }>(base + '/invite', 'POST');
      setToken(result.inviteToken);
    } catch (error) {
      setError(message(error));
    } finally {
      setBusy(false);
    }
  }

  return <>
    <a className="back" href="#/groups">← Учебные группы</a>
    <header className="page-heading"><div><h1>{group.name}</h1><p>{group.isOwner ? 'Вы владелец группы' : 'Вы участник группы'}</p></div></header>
    {group.isOwner && <section className="surface group-invite" aria-labelledby="invite-heading">
      <h2 id="invite-heading">Приглашение</h2>
      <input aria-label="Ссылка-приглашение" readOnly value={invite} onFocus={(event) => event.target.select()} />
      <div className="actions">
        <button className="button primary" onClick={copyInvite} disabled={busy}>{copied ? 'Ссылка скопирована' : 'Скопировать ссылку'}</button>
        <button className="button secondary" disabled={busy} onClick={renewInvite}>Заменить ссылку</button>
      </div>
      <small className="muted">После замены прежняя ссылка перестанет действовать.</small>
    </section>}
    {error && <p className="form-error action-status" role="alert">{error}</p>}
    <section aria-labelledby="group-decks">
      <div className="section-bar">
        <h2 id="group-decks">Общие наборы</h2>
        {group.isOwner && <button className="button secondary" disabled={busy} onClick={() => setShowPicker(!showPicker)}>
          {showPicker ? 'Закрыть выбор' : '＋ Добавить набор'}
        </button>}
      </div>
      {showPicker && <DeckPicker shared={decks} busy={busy} onAdd={(deck) => manageDeck(deck, false)} />}
      {decks.length ? <DeckTiles decks={decks} groupId={group.id} /> : <p className="empty-state">В группе пока нет общих наборов.</p>}
      {group.isOwner && decks.length > 0 && <details className="manage-group">
        <summary>Управление общими наборами</summary>
        <form className="group-form" onSubmit={(event) => {
          event.preventDefault();
          const deck = decks.find(({ id }) => id === removeId);
          if (deck) void manageDeck(deck, true);
        }}>
          <label>Набор<select value={removeId} onChange={(event) => setRemoveId(event.target.value)} disabled={busy}>
            <option value="">Выберите набор</option>
            {decks.map((deck) => <option key={deck.id} value={deck.id}>{deck.title}</option>)}
          </select></label>
          <button className="button secondary" disabled={busy || !removeId}>Убрать из группы</button>
        </form>
        <small className="muted">Набор останется в вашей библиотеке.</small>
      </details>}
    </section>
    <section aria-labelledby="group-members">
      <h2 className="section-title" id="group-members">Участники <span className="section-count">{members.length}</span></h2>
      {memberNotice && <p className="form-success" role="status">{memberNotice}</p>}
      <ul className="member-list">{members.map((member, index) => <li key={member.membershipId ?? index}>
        <span className="avatar" aria-hidden="true">{[...member.name][0]?.toUpperCase()}</span>
        <strong>{member.name}</strong>{member.isOwner && <small className="muted">Владелец</small>}
        {group.isOwner && member.membershipId && <ConfirmAction label="Исключить" title={`Исключить «${member.name}» из группы?`}
          detail="Участник потеряет доступ к наборам через эту группу. Ссылка-приглашение изменится для всех."
          confirm="Исключить из группы" pending="Исключаем…" disabled={busy} onConfirm={() => removeMember(member.membershipId!)} />}
      </li>)}</ul>
    </section>
    <div className="group-exit">
      {group.isOwner ? <ConfirmAction showTrash label="Удалить группу" title={`Удалить группу «${group.name}»?`}
        detail="Группа и ссылка-приглашение исчезнут. Наборы останутся в вашей библиотеке. Участники потеряют доступ к ним через эту группу."
        confirm="Удалить группу" pending="Удаляем…" onConfirm={leaveGroup} disabled={busy} />
        : <ConfirmAction label="Выйти из группы" title={`Выйти из группы «${group.name}»?`}
          detail="Вы потеряете доступ к наборам через эту группу. Вернуться можно по действующей ссылке-приглашению."
          confirm="Выйти из группы" pending="Выходим…" onConfirm={leaveGroup} disabled={busy} />}
    </div>
  </>;
}

type PickerProps = { shared: DeckSummary[]; busy: boolean; onAdd: (deck: DeckSummary) => void };

function DeckPicker(props: PickerProps) {
  const { result, reload } = useResource<LibraryPage>('/decks');
  if (!result || 'error' in result) return <Notice result={result} reload={reload} />;
  return <DeckOptions {...props} initial={result.value} />;
}

function DeckOptions({ shared, busy, onAdd, initial }: PickerProps & { initial: LibraryPage }) {
  const [selected, setSelected] = useState('');
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(30);
  const sharedIds = new Set(shared.map(({ id }) => id));
  const term = normalizeQuery(query);
  const { cursor, visible, needMore, error, retry } = useDeckPages(initial, limit, term, (deck) =>
    !sharedIds.has(deck.id) && (!term || normalizeQuery(deck.title).includes(term)));
  if (!term && !visible.length && !cursor) {
    return <p className="empty-state">Нет наборов для добавления. <a href="#/new">Создать набор</a></p>;
  }

  return <form className="surface group-form" onSubmit={(event) => {
    event.preventDefault();
    const deck = visible.find(({ id }) => id === selected);
    if (deck) onAdd(deck);
  }}>
    {initial.cursor && <SearchBox label="Поиск по названию" value={query} onChange={(value) => {
      setSelected('');
      setQuery(value);
      setLimit(30);
      retry();
    }} />}
    <label>Набор из библиотеки<select value={selected} onChange={(event) => setSelected(event.target.value)}
      disabled={busy || !visible.length}>
      <option value="">{visible.length || needMore ? 'Выберите набор' : 'Ничего не найдено'}</option>
      {visible.slice(0, limit).map((deck) => <option key={deck.id} value={deck.id}>{deck.title}</option>)}
    </select></label>
    <button className="button primary" disabled={busy || !selected}>Добавить в группу</button>
    {needMore ? <Notice result={error ? { error } : null} reload={retry} />
      : (visible.length > limit || cursor) && <button type="button" className="button secondary" disabled={busy}
        onClick={() => setLimit(limit + 30)}>Ещё наборы</button>}
  </form>;
}
