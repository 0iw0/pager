const TIMEOUT_MS = 10_000;
const MAX_RETRY_WAIT_MS = 5_000;

// fetch with a timeout, one short retry when rate limited, and errors without the URL,
// which contains secrets.
export async function request(service, url, init = {}, retry = true) {
  let response;
  try {
    response = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (error) {
    throw new Error(error.name === 'TimeoutError' ? `${service} timed out` : `${service} could not be reached`);
  }
  if (response.status === 429 && retry) {
    const body = await response.json().catch(() => ({}));
    const wait = Number(body.retry_after) * 1000;
    if (wait <= MAX_RETRY_WAIT_MS) {
      await new Promise((done) => setTimeout(done, wait));
      return request(service, url, init, false);
    }
  }
  return response;
}

export function requireOk(service, response) {
  if (!response.ok) throw new Error(`${service} answered HTTP ${response.status}`);
  return response;
}

// Whether a delete is finished. Most 4xx mean the message is already gone or the address
// was changed, so trying again cannot help.
export function isGone(response) {
  return response.status !== 429 && response.status < 500;
}

export function truncate(text, max) {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}
