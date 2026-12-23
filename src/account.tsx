import { useState } from 'react';
import type { FormEvent } from 'react';
import { CodeField, NewPasswordFields, PasswordField, requestCode, validateNewPassword } from './auth-fields';
import type { Challenge } from './auth-fields';
import { Icon, Notice } from './components';
import { ConfirmAction } from './confirm-action';
import { api, message, useResource } from './data';
import { passwordKey } from './password-key';
import type { AccountDetails, DeviceSession, MailMode, User } from './model';
import { avatarSrc } from './profile-settings';
import type { Avatar } from './profile-settings';
import { speechRates } from './speech';
import { SpokenText, useSpeechOptions } from './speech-controls';
import './account.css';

type Saved = (text: string) => void;

const providers = { password: 'Почта и пароль', google: 'Google' };
const date = new Intl.DateTimeFormat('ru', { dateStyle: 'medium', timeStyle: 'short' });

export default function Account({ user, avatar = 'fox', mail, scope, isAdmin, onVerified }: {
  user: User; avatar?: Avatar; mail: MailMode; scope: string | null; isAdmin?: boolean; onVerified: () => void;
}) {
  const { result, reload } = useResource<AccountDetails>('/account');
  const [success, setSuccess] = useState('');
  function saved(text: string) {
    setSuccess(text);
    reload();
  }

  return <div className="settings">
    <header className="page-heading">
      <div><h1>Аккаунт</h1><p>Настройки и безопасность</p></div>
      {isAdmin && <a className="button secondary" href="#/admin"><Icon name="shield" />Панель администратора</a>}
    </header>
    {success && <p className="form-success" role="status">{success}</p>}
    {!result || 'error' in result ? <Notice result={result} reload={reload} />
      : <>
        <section className="surface settings-identity" aria-labelledby="profile-title">
          <div className="profile-row">
            <img className="avatar" src={avatarSrc(avatar)} width="52" height="52" alt="" />
            <div>
              <h2 id="profile-title">{user.name}</h2>
              <p className="muted">{user.email}</p>
              <a className="back" href="#/profile">Мой профиль</a>
            </div>
          </div>
          <div className="profile-meta">
            <span>{providers[result.value.provider]}</span>
            {result.value.emailVerified && <span className="verified"><Icon name="check" />Почта подтверждена</span>}
          </div>
          {result.value.provider === 'password' && !result.value.emailVerified && <EmailVerification mail={mail} saved={text => {
            onVerified();
            saved(text);
          }} />}
          {result.value.provider === 'google' && <p className="muted">Управляйте паролем в настройках Google.</p>}
          {scope && <AccountId scope={scope} />}
        </section>
        <SpeechSettings />
        {result.value.provider === 'password' && <ChangePassword email={user.email} saved={saved} />}
        <Sessions sessions={result.value.sessions} saved={saved} />
      </>}
  </div>;
}

export function AccountId({ scope }: { scope: string }) {
  const [status, setStatus] = useState('');
  async function copy() {
    try {
      await navigator.clipboard.writeText(scope);
      setStatus('Идентификатор скопирован.');
    } catch {
      setStatus('Выделите идентификатор и скопируйте его вручную.');
    }
  }
  return <details className="account-id">
    <summary>Идентификатор аккаунта</summary>
    <code>{scope}</code>
    <button className="text-button" type="button" onClick={copy}>Скопировать</button>
    <span role="status">{status}</span>
  </details>;
}

export function SpeechSettings() {
  const { options, save, libraryId } = useSpeechOptions();
  const [temporary, setTemporary] = useState(false);
  if (!libraryId) return null;

  return <section className="surface settings-speech" aria-labelledby="speech-title">
    <div className="settings-bar">
      <div>
        <h2 id="speech-title">Озвучка английских слов</h2>
        <p className="muted">Kokoro Heart · Американский английский</p>
      </div>
      <label className="speech-rate">Скорость
        <select value={options.rate} onChange={event => setTemporary(!save({ rate: Number(event.target.value) }))}>
          {speechRates.map(rate => <option key={rate} value={rate}>{rate.toLocaleString('ru')}×</option>)}
        </select>
      </label>
    </div>
    <div className="speech-examples" role="group" aria-label="Примеры произношения">
      {['Hello', 'Aunt', 'Water', 'Beautiful'].map(word => <SpokenText key={word} text={word} strong />)}
    </div>
    <p className="muted" role="status">{temporary ? 'Браузер запретил сохранение. Настройки действуют до обновления страницы.'
      : 'Скорость сохраняется для вашего аккаунта в этом браузере.'}</p>
  </section>;
}

function EmailVerification({ mail, saved }: { mail: MailMode; saved: Saved }) {
  const [request, setRequest] = useState<Challenge | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function send() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      setRequest(await requestCode('/account/verification-code'));
    } catch (error) {
      setError(message(error));
    } finally {
      setBusy(false);
    }
  }

  async function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !request) return;
    const code = new FormData(event.currentTarget).get('code');
    setBusy(true);
    setError('');
    try {
      await api('/account/verify-email', 'POST', { challenge: request.challenge, code });
      saved('Почта подтверждена. Теперь вы сможете восстановить пароль по почте.');
    } catch (error) {
      setError(message(error));
      setBusy(false);
    }
  }

  if (mail === 'off' || mail === 'unavailable') return <p className="muted">Почта не подтверждена. Отправка писем пока недоступна.</p>;
  return <div className="verify-address">
    {request ? <form className="auth-credentials" method="post" onSubmit={confirm}>
      <p className="muted">{mail === 'local' ? 'Код в терминале Wrangler.' : 'Код отправлен на вашу почту.'} Он действует 10 минут.</p>
      <CodeField key={request.challenge} request={request} busy={busy} resend={() => void send()} />
      <button className="button primary" disabled={busy}>{busy ? 'Подождите…' : 'Подтвердить код'}</button>
    </form> : <>
      <p>Подтвердите адрес, чтобы восстановить доступ, если забудете пароль.</p>
      <button className="button secondary" disabled={busy} onClick={() => void send()}>{busy ? 'Отправляем…' : 'Подтвердить почту'}</button>
    </>}
    {error && <p className="form-error" role="alert">{error}</p>}
  </div>;
}

function ChangePassword({ email, saved }: { email: string; saved: Saved }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);

  async function change(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const values = new FormData(event.currentTarget);
    const issue = validateNewPassword(values);
    if (issue) return setError(issue);
    setBusy(true);
    setError('');
    try {
      const currentPassword = String(values.get('currentPassword') ?? '');
      const newPassword = String(values.get('newPassword') ?? '');
      const [currentPasswordKey, newKey] = await Promise.all([
        passwordKey(email, currentPassword), passwordKey(email, newPassword),
      ]);
      await api('/account/password', 'POST', { currentPassword, newPassword, currentPasswordKey, passwordKey: newKey });
      saved('Пароль изменён. Все остальные сеансы завершены.');
    } catch (error) {
      setError(message(error));
      setBusy(false);
    }
  }

  return <section className="surface" aria-labelledby="password-title">
    <div className="settings-bar">
      <h2 id="password-title">Пароль</h2>
      <button className="button secondary" aria-expanded={open} disabled={busy}
        onClick={() => { setOpen(!open); setError(''); }}>{open ? 'Отмена' : 'Сменить пароль'}</button>
    </div>
    {open && <form className="auth-credentials" method="post" onSubmit={change}>
      <p className="muted">После смены пароля на других устройствах потребуется войти заново.</p>
      <input className="sr-only" autoComplete="username" name="email" value={email} readOnly tabIndex={-1} aria-label="Почта" />
      <PasswordField name="currentPassword" label="Текущий пароль" />
      <NewPasswordFields />
      {error && <p className="form-error" role="alert">{error}</p>}
      <button className="button primary" disabled={busy}>{busy ? 'Сохраняем…' : 'Сохранить пароль'}</button>
    </form>}
  </section>;
}

function Sessions({ sessions, saved }: { sessions: DeviceSession[]; saved: Saved }) {
  const [busy, setBusy] = useState(false);
  async function revoke(id: string) {
    setBusy(true);
    try {
      await api('/account/sessions/' + id, 'DELETE');
      saved(id === 'others' ? 'Остальные сеансы завершены.' : 'Сеанс завершён.');
    } finally {
      setBusy(false);
    }
  }

  return <section className="surface" aria-labelledby="sessions-title">
    <div className="settings-bar">
      <h2 id="sessions-title">Активные сеансы <span className="section-count">{sessions.length}</span></h2>
      {sessions.length > 1 && <ConfirmAction label="Выйти на других устройствах" title="Завершить остальные сеансы?"
        detail="Вы останетесь в этом браузере. На остальных устройствах потребуется войти заново."
        confirm="Завершить остальные сеансы" pending="Завершаем…" disabled={busy} onConfirm={() => revoke('others')} />}
    </div>
    <ul className="sessions">{sessions.map(session => <li key={session.id}>
      <Icon name="device" />
      <div>
        <strong>{session.device || 'Браузер'}</strong>
        <small className="muted">Вход до {date.format(session.expiresAt)}</small>
      </div>
      {session.current ? <span className="verified">Этот браузер</span>
        : <ConfirmAction label="Завершить" title="Завершить сеанс?"
          detail={'На этом устройстве потребуется войти заново (' + (session.device || 'браузер') + ').'}
          confirm="Завершить сеанс" pending="Завершаем…" disabled={busy} onConfirm={() => revoke(session.id)} />}
    </li>)}</ul>
  </section>;
}
