function storageKey(id: string) {
  return `lifebest:edit-key:${id}`;
}

export function editPath(id: string, key: string) {
  return `/p/${encodeURIComponent(id)}/edit#${new URLSearchParams({ key })}`;
}

export function getEditKey(id: string) {
  const key = new URLSearchParams(window.location.hash.slice(1)).get("key");
  if (key !== null) return key;
  try {
    return window.localStorage.getItem(storageKey(id));
  } catch {
    return null;
  }
}

export function rememberEditKey(id: string, key: string) {
  try {
    window.localStorage.setItem(storageKey(id), key);
  } catch {
    // Storage may be disabled. The edit link still carries the key.
  }
}
