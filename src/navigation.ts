// The browser handles page exits, but same-document links only fire hashchange.
// Both routes flush pending edits before deciding whether to ask the user.
let check: (() => string | null) | null = null;

function beforeUnload(event: BeforeUnloadEvent) {
  if (!check?.()) return;
  event.preventDefault();
  event.returnValue = true;
}

export function releaseNavigation() {
  check = null;
  window.removeEventListener('beforeunload', beforeUnload);
}

export function guardNavigation(handler: () => string | null) {
  check = handler;
  window.addEventListener('beforeunload', beforeUnload);
  return () => {
    if (check === handler) releaseNavigation();
  };
}

export function mayLeave() {
  const reason = check?.();
  return !reason || window.confirm(reason);
}

export function canLeaveSilently() {
  return !check?.();
}
