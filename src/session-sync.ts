import { api } from './data';
import type { Session } from './model';
import { canLeaveSilently } from './navigation';

function sessionChannel() {
  try {
    return new window.BroadcastChannel('cardly-session');
  } catch {
    // Storage isolation can disable BroadcastChannel. Check when the tab returns.
    return null;
  }
}

export function notifySessionChange() {
  const channel = sessionChannel();
  channel?.postMessage('changed');
  channel?.close();
}

export function watchSession(scope: string | null, setExpired: (expired: boolean) => void, setPending: (pending: boolean) => void,
  updateProfile?: (session: Session) => void) {
  const channel = sessionChannel();
  let request: AbortController | undefined;
  let checkedAt = Date.now();

  async function check() {
    request?.abort();
    const current = new AbortController();
    request = current;
    try {
      // This is a background check. Only a full session load may change the
      // account scope sent with writes from this tab.
      const state = await api<Session>('/session', 'GET', undefined, current.signal);
      if (current.signal.aborted) return;
      checkedAt = Date.now();
      if (state.draftScope === scope) {
        setExpired(false);
        setPending(state.verificationPending);
        updateProfile?.(state);
      } else if (canLeaveSilently()) {
        location.reload();
      } else {
        setExpired(true);
      }
    } catch {
      // A temporary network outage says nothing about the current session.
    }
  }

  function onVisible() {
    if (document.visibilityState === 'visible' && (!channel || Date.now() - checkedAt > 60_000)) void check();
  }
  function onRestore(event: PageTransitionEvent) {
    if (event.persisted) void check();
  }
  function expired() {
    checkedAt = 0;
    setExpired(true);
  }

  channel?.addEventListener('message', check);
  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('pageshow', onRestore);
  window.addEventListener('cardly:sign-in', expired);
  return () => {
    request?.abort();
    channel?.close();
    document.removeEventListener('visibilitychange', onVisible);
    window.removeEventListener('pageshow', onRestore);
    window.removeEventListener('cardly:sign-in', expired);
  };
}
