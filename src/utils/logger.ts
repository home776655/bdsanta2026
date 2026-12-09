const DEBUG_STORAGE_KEY = 'andreacalm:v1:debug';

function readDebugFlag(): boolean {
  try {
    if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') {
      return false;
    }
    const raw = window.localStorage.getItem(DEBUG_STORAGE_KEY);
    return raw === '1' || raw === 'true';
  } catch {
    return false;
  }
}

export function isDebugEnabled(): boolean {
  return readDebugFlag();
}

export function setDebugEnabled(enabled: boolean): void {
  try {
    if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') {
      return;
    }
    if (enabled) {
      window.localStorage.setItem(DEBUG_STORAGE_KEY, '1');
    } else {
      window.localStorage.removeItem(DEBUG_STORAGE_KEY);
    }
  } catch {
    // Ignore storage access errors in restricted environments
  }
}

function formatPrefix(level: 'DEBUG' | 'INFO' | 'WARN' | 'ERROR', scope: string): string {
  return `[ANDREACALM][${level}][${scope}]`;
}

export const logger = {
  debug(scope: string, message: string, data?: unknown): void {
    if (!readDebugFlag()) {
      return;
    }
    if (data !== undefined) {
      console.debug(formatPrefix('DEBUG', scope), message, data);
    } else {
      console.debug(formatPrefix('DEBUG', scope), message);
    }
  },

  info(scope: string, message: string, data?: unknown): void {
    if (data !== undefined) {
      console.info(formatPrefix('INFO', scope), message, data);
    } else {
      console.info(formatPrefix('INFO', scope), message);
    }
  },

  warn(scope: string, message: string, data?: unknown): void {
    if (data !== undefined) {
      console.warn(formatPrefix('WARN', scope), message, data);
    } else {
      console.warn(formatPrefix('WARN', scope), message);
    }
  },

  error(scope: string, message: string, data?: unknown): void {
    if (data !== undefined) {
      console.error(formatPrefix('ERROR', scope), message, data);
    } else {
      console.error(formatPrefix('ERROR', scope), message);
    }
  },
};
