import { useEffect, useId, useState } from 'react';
import type { ReactNode } from 'react';
import { Icon } from './components';
import { api } from './data';

export type Challenge = { challenge: string; resendAt: number };

export async function requestCode(path: string, email?: string): Promise<Challenge> {
  const { challenge, retryAfter } = await api<{ challenge: string; retryAfter: number }>(path, 'POST', { email });
  return { challenge, resendAt: Date.now() + retryAfter * 1000 };
}

export function CodeField({ request, busy, resend }: { request: Challenge; busy: boolean; resend: () => void }) {
  const remaining = () => Math.max(0, Math.ceil((request.resendAt - Date.now()) / 1000));
  const [seconds, setSeconds] = useState(remaining);
  useEffect(() => {
    const timer = setInterval(() => {
      const left = remaining();
      setSeconds(left);
      if (!left) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [request.resendAt]);

  return <div className="code-field">
    <label>Код из 8 цифр
      <input name="code" type="text" autoFocus inputMode="numeric" autoComplete="one-time-code" required
        pattern="[0-9]{8}" maxLength={8} placeholder="00000000" dir="ltr" />
    </label>
    <button type="button" className="text-button" disabled={busy || seconds > 0} onClick={resend}>
      {seconds ? 'Повторная отправка через ' + seconds + ' с' : 'Отправить код повторно'}
    </button>
  </div>;
}

export function PasswordField({ label, name, create, children }: {
  label: string; name: string; create?: boolean; children?: ReactNode;
}) {
  const id = useId();
  const [visible, setVisible] = useState(false);
  const hint = create && name !== 'confirmPassword';
  return <div>
    <div className="password-label"><label htmlFor={id}>{label}</label>{children}</div>
    <div className="password-field">
      <input id={id} name={name} type={visible ? 'text' : 'password'}
        autoComplete={create ? 'new-password' : 'current-password'} required maxLength={256}
        placeholder={hint ? 'От 15 символов' : name === 'confirmPassword' ? 'Повторите пароль' : 'Введите пароль'}
        minLength={create ? 15 : undefined} aria-describedby={hint ? id + '-hint' : undefined} />
      <button type="button" className="icon-button" onClick={() => setVisible(!visible)}
        aria-label={(visible ? 'Скрыть ' : 'Показать ') + (name === 'confirmPassword' ? 'подтверждение пароля' : label.toLowerCase())}>
        <Icon name={visible ? 'hide' : 'show'} />
      </button>
    </div>
    {hint && <small className="muted" id={id + '-hint'}>От 15 до 128 символов. Можно использовать фразу из нескольких слов.</small>}
  </div>;
}

export function NewPasswordFields() {
  return <>
    <PasswordField label="Новый пароль" name="newPassword" create />
    <PasswordField label="Повторите новый пароль" name="confirmPassword" create />
  </>;
}

export function validateNewPassword(values: FormData, field = 'newPassword') {
  const password = String(values.get(field) ?? '').normalize('NFC');
  if ([...password].length < 15 || [...password].length > 128) return 'Пароль должен содержать от 15 до 128 символов.';
  if (values.has('confirmPassword') && String(values.get('confirmPassword')).normalize('NFC') !== password) {
    return 'Пароли не совпадают.';
  }
  return '';
}
