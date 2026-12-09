const STORAGE_PREFIX = 'andreacalm:v1:';
const memoryFallback = new Map<string, string>();

function getPrefixedKey(key: string): string {
  return key.startsWith(STORAGE_PREFIX) ? key : `${STORAGE_PREFIX}${key}`;
}

function getLocalStorage(): Storage | null {
  try {
    if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') {
      return null;
    }
    return window.localStorage;
  } catch {
    return null;
  }
}

export function safeGetJson<T>(key: string, fallback: T): T {
  const fullKey = getPrefixedKey(key);
  let raw: string | null = null;

  const storage = getLocalStorage();
  if (storage) {
    try {
      raw = storage.getItem(fullKey);
    } catch {
      raw = memoryFallback.get(fullKey) ?? null;
    }
  } else {
    raw = memoryFallback.get(fullKey) ?? null;
  }

  if (raw === null) {
    return fallback;
  }

  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function safeSetJson<T>(key: string, value: T): boolean {
  const fullKey = getPrefixedKey(key);
  let serialized: string;
  try {
    serialized = JSON.stringify(value);
  } catch {
    return false;
  }

  memoryFallback.set(fullKey, serialized);

  const storage = getLocalStorage();
  if (!storage) {
    return true;
  }

  try {
    storage.setItem(fullKey, serialized);
    return true;
  } catch {
    return false;
  }
}

export function safeRemove(key: string): void {
  const fullKey = getPrefixedKey(key);
  memoryFallback.delete(fullKey);

  const storage = getLocalStorage();
  if (!storage) {
    return;
  }

  try {
    storage.removeItem(fullKey);
  } catch {
    // Ignore storage removal errors
  }
}
