import { useState } from 'react';
import type { FormEvent } from 'react';
import { Brand } from './components';
import { CodeField, NewPasswordFields, PasswordField, requestCode, validateNewPassword } from './auth-fields';
import type { Challenge } from './auth-fields';
import type { MailMode } from './model';
import { api, message } from './data';
import { passwordKey } from './password-key';
import { notifySessionChange } from './session-sync';
import { exampleCards } from './example';
import { Preview } from './preview';

const authMessages: Record<string, string> = {
  configuration: 'Вход через Google пока не настроен.',
  cancelled: 'Вход отменён или время ожидания истекло. Попробуйте ещё раз.',
  provider: 'Не удалось завершить вход через Google. Попробуйте ещё раз.',
  missing: 'Аккаунт Cardly не найден. Сначала зарегистрируйтесь.',
};

type Mode = 'login' | 'register' | 'reset';
type PasswordForm = { email: string; code?: FormDataEntryValue | null; challenge?: string } &
  ({ password: string; name?: FormDataEntryValue | null } | { newPassword: string });
type AuthProps = { googleEnabled: boolean; mail: MailMode; reload: () => void; invite?: string };

export function AuthPage({ googleEnabled, mail, reload, invite }: AuthProps) {
  const status = new URLSearchParams(location.search).get('auth') ?? '';
  const [mode, setMode] = useState<Mode>(status === 'missing' ? 'register' : 'login');
  const [email, setEmail] = useState('');
  const [request, setRequest] = useState<Challenge | null>(null);
  const [error, setError] = useState(() => Object.hasOwn(authMessages, status) ? authMessages[status] : '');
  const [success, setSuccess] = useState('');
  const [pending, setPending] = useState<'submit' | 'code' | null>(null);

  const register = mode === 'register';
  const reset = mode === 'reset';
  const canSend = mail === 'email' || mail === 'local';
  const needsCode = (register || reset) && canSend && !request;
  const busy = pending !== null;

  function selectMode(next: Mode) {
    setMode(next);
    setRequest(null);
    setError('');
    setSuccess('');
  }

  async function sendCode(address: string) {
    if (busy) return;
    setPending('code');
    setError('');
    try {
      const issued = await requestCode(reset ? '/auth/forgot-password' : '/auth/registration-code', address);
      setEmail(address);
      setRequest(issued);
    } catch (error) {
      setError(message(error));
    } finally {
      setPending(null);
    }
  }

  async function authenticate(path: string, body: PasswordForm) {
    if (busy) return;
    setPending('submit');
    setError('');
    setSuccess('');
    try {
      const key = await passwordKey(body.email, 'newPassword' in body ? body.newPassword : body.password);
      await api(path, 'POST', { ...body, passwordKey: key });
      notifySessionChange();
      if (status) history.replaceState(null, '', location.pathname + location.hash);
      if (path === '/auth/reset-password') {
        selectMode('login');
        setSuccess('Пароль обновлён. Войдите с новым паролем.');
        setPending(null);
      } else {
        reload();
      }
    } catch (error) {
      setError(message(error));
      setPending(null);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const values = new FormData(event.currentTarget);
    const address = String(values.get('email')).trim();
    if (needsCode) return void sendCode(address);
    if (register) {
      const name = String(values.get('name')).trim().normalize('NFC');
      if (!name || [...name].length > 80) {
        setError('Введите имя длиной до 80 символов.');
        event.currentTarget.querySelector<HTMLInputElement>('[name="name"]')?.focus();
        return;
      }
    }
    if (register || reset) {
      const field = reset ? 'newPassword' : 'password';
      const problem = validateNewPassword(values, field);
      if (problem) {
        setError(problem);
        event.currentTarget.querySelector<HTMLInputElement>('[name="' + field + '"]')?.focus();
        return;
      }
    }
    const proof = request ? { code: values.get('code'), challenge: request.challenge } : {};
    if (reset) {
      void authenticate('/auth/reset-password', { email: address, newPassword: String(values.get('newPassword') ?? ''), ...proof });
    } else {
      void authenticate(register ? '/auth/register' : '/auth/login', {
        email: address, password: String(values.get('password') ?? ''), ...(register && { name: values.get('name') }), ...proof,
      });
    }
  }

  const heading = reset ? request ? 'Задайте новый пароль' : 'Восстановите доступ'
    : register ? request ? 'Подтвердите почту' : 'Создайте аккаунт' : 'Войдите в Cardly';
  const help = request
    ? reset ? 'Если почта подтверждена в аккаунте с паролем, код придёт в течение нескольких минут. Он действует 10 минут.'
      : 'Введите код из письма в течение 10 минут и заполните данные аккаунта.'
    : reset ? 'Укажите подтверждённую почту аккаунта с паролем. При входе через Google пароль меняется в Google.'
    : invite ? 'Войдите или зарегистрируйтесь, чтобы принять приглашение в группу.'
    : needsCode ? 'Отправим на почту код подтверждения. Затем вы укажете имя и пароль.'
    : register ? 'Создавайте наборы и сохраняйте результаты тренировок.' : 'Продолжите с того места, где остановились.';
  const submitText = needsCode ? pending === 'code' ? 'Отправляем…' : 'Получить код'
    : reset ? pending === 'submit' ? 'Сохраняем…' : 'Сохранить пароль'
    : register ? pending === 'submit' ? 'Создаём аккаунт…' : 'Создать аккаунт'
    : pending === 'submit' ? 'Входим…' : 'Войти';

  return <main className="auth">
    <Brand />
    <section className="auth-panel" aria-labelledby="auth-heading">
      <div className="auth-form">
        {reset ? <button type="button" className="text-button" disabled={busy} onClick={() => selectMode('login')}>← Вернуться ко входу</button>
          : <div className="auth-switch" role="group" aria-label="Действие с аккаунтом">
            <button type="button" aria-pressed={!register} disabled={busy} onClick={() => selectMode('login')}>Вход</button>
            <button type="button" aria-pressed={register} disabled={busy} onClick={() => { if (!register) selectMode('register'); }}>Регистрация</button>
          </div>}
        <h1 id="auth-heading">{heading}</h1>
        <p>{help}</p>
        {success && <p className="form-success" role="status">{success}</p>}
        {error && <p className="form-error" role="alert">{error}</p>}
        {register && mail === 'unavailable' ? <p role="status">Регистрация по почте временно недоступна.</p>
          : <form className="auth-credentials" method="post" onSubmit={submit} aria-busy={busy}>
            <div>
              <div className="password-label">
                <label htmlFor="auth-email">Электронная почта</label>
                {request && <button type="button" className="text-button" disabled={busy} onClick={() => selectMode(mode)}>Изменить</button>}
              </div>
              <input id="auth-email" name="email" type="email" autoComplete="username" required maxLength={254}
                placeholder="name@example.com" value={email} readOnly={!!request || busy} onChange={e => setEmail(e.target.value)} />
            </div>
            {request && mail === 'local' && <small className="dev-mail">
              {reset ? 'Для подтверждённой почты код появится в терминале Wrangler.' : 'Локальный режим. Код выведен в терминале Wrangler.'}
            </small>}
            {request && <CodeField key={request.challenge} request={request} busy={busy} resend={() => void sendCode(email)} />}
            {register && !needsCode && <label>Имя
              <input name="name" autoComplete="name" required maxLength={160} placeholder="Как к вам обращаться?" />
            </label>}
            {!needsCode && (reset ? <NewPasswordFields /> : <PasswordField key={mode} label="Пароль" name="password" create={register}>
              {!register && canSend && <button className="text-button" type="button" disabled={busy}
                onClick={() => selectMode('reset')}>Забыли пароль?</button>}
            </PasswordField>)}
            <button className="button primary" type="submit" disabled={busy}>{submitText}</button>
          </form>}
        {!reset && !request && googleEnabled && <a className="button secondary google"
          href={busy ? undefined : '/api/auth/google?mode=' + mode + (invite ? '&invite=' + invite : '')}
          aria-disabled={busy || undefined}>
          {register ? 'Зарегистрироваться через Google' : 'Войти через Google'}
        </a>}
      </div>
    </section>
    <section className="auth-aside" aria-label="Пример карточек">
      <div className="auth-intro">
        <h2>Учить легче <br />по карточкам.</h2>
        <p>Соберите свой набор, проверьте себя и повторите то, что пока не запомнили.</p>
      </div>
      <Preview cards={exampleCards} />
    </section>
  </main>;
}
