/**
 * fetch with a time limit. React Native's fetch has none, and where Firebase
 * is slowed down packets are dropped silently, so a request could hang forever.
 */
export const REQUEST_TIMEOUT_MS = 10_000;

export class RequestTimeoutError extends Error {
  constructor(url: string) {
    super(`Request timed out: ${url.split('?')[0]}`);
    this.name = 'RequestTimeoutError';
  }
}

/**
 * Sends the request and reads the response with `read`, all within `timeoutMs`.
 * On timeout the request is aborted; the returned promise rejects even if the
 * fetch implementation ignores the abort signal.
 */
export async function fetchWithTimeout<T>(
  url: string,
  init: RequestInit,
  read: (res: Response) => Promise<T> | T,
  timeoutMs = REQUEST_TIMEOUT_MS,
): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new RequestTimeoutError(url));
    }, timeoutMs);
  });
  try {
    return await Promise.race([
      fetch(url, { ...init, signal: controller.signal }).then(read),
      timeout,
    ]);
  } finally {
    clearTimeout(timer);
  }
}
