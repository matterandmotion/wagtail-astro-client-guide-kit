/**
 * Talking to the local copy of the website, and only to it.
 */
import { KitError } from './config.mjs';

/** Throws unless the URL points at this machine. */
export function assertLocal(url) {
  const { hostname } = new URL(url);
  if (!['localhost', '127.0.0.1', '[::1]', '::1'].includes(hostname)) {
    throw new KitError(`Refusing ${url}: the kit only talks to a local copy of the website (localhost).`);
  }
}

/**
 * GETs JSON from the local copy and returns it parsed. The starter's headless API answers errors
 * as { error: { code, message } }; their message goes into the KitError.
 * @param {string} url
 * @param {{ token?: string }} [options] a bearer token (the local copy's build or preview token)
 */
export async function getJson(url, { token } = {}) {
  assertLocal(url);
  const response = await fetch(url, { headers: { Accept: 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) } });
  const text = await response.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    throw new KitError(`${url} answered ${response.status} with something that isn't JSON: ${text.slice(0, 200)}`);
  }
  if (!response.ok) {
    const message = body?.error?.message ?? body?.detail ?? body?.message ?? text.slice(0, 200);
    const error = new KitError(`${url} answered ${response.status}: ${message}`);
    error.status = response.status;
    error.code = body?.error?.code;
    throw error;
  }
  return body;
}

/** True when the URL answers with a 2xx status (redirects are followed). */
export async function answers(url) {
  assertLocal(url);
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    await response.body?.cancel();
    return response.ok;
  } catch {
    return false;
  }
}

/**
 * Waits until the local copy answers, or throws after `timeoutMs`. `alive` is called between
 * tries: when it returns false (the server's process has exited), waiting stops at once.
 */
export async function waitFor(url, { timeoutMs = 180_000, everyMs = 1000, alive = () => true } = {}) {
  assertLocal(url);
  const until = Date.now() + timeoutMs;
  let last = '';
  while (Date.now() < until) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
      await response.body?.cancel();
      if (response.ok) return;
      last = `answered ${response.status}`;
    } catch (err) {
      last = err.cause?.code ?? err.message;
    }
    if (!alive()) throw new KitError(`${url} didn't answer: the server stopped (last: ${last}).`);
    await new Promise((r) => setTimeout(r, everyMs));
  }
  throw new KitError(`${url} didn't answer within ${Math.round(timeoutMs / 1000)} s (last: ${last}).`);
}
