// Requests to the Flipparr server, shared by the web app and Flipparr View.
//
// The web app talks to its own origin with the session cookie (the default
// transport below). Flipparr View runs from capacitor://localhost, where no
// cookie can work, so at start it installs its own transport, which carries
// the profile's token in headers (src/reader-app/server.js). Shared screens
// call `apiRequest` either way and never know which.

/**
 * How long to wait before each further try of a load that got no answer. A
 * phone drops requests as a matter of course -- the page comes back from the
 * background before its connection does, Wi-Fi hands over to cellular -- and
 * one dropped request used to be an error on screen (the owner, 2026-12-27).
 */
export const LOAD_RETRY_MS = [500, 1000, 2000];

export const UNREACHABLE = "Flipparr could not be reached. Check your connection and try again.";
// A change may have arrived with only its answer lost, so "try again" alone
// could do it twice.
export const CHANGE_UNANSWERED = "The connection dropped. Check whether your change was saved before trying again.";

const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/**
 * One request to the web app's own origin: `{response, payload}`, whatever
 * the server's answer, or an Error with `network: true` when there was none.
 *
 * Only a load (GET) is asked again, since repeating a change could make it
 * twice. A 502, 503 or 504 that is not JSON is the reverse proxy saying it
 * could not reach Flipparr, and counts as no answer; Flipparr's own errors
 * are JSON and final -- a provider that failed is not asked four times.
 */
export async function requestJson(path, options, { fetchImpl = globalThis.fetch, wait = pause } = {}) {
  const loads = !options?.method || options.method === "GET";
  for (let tries = 0; ; tries += 1) {
    let cause;
    try {
      const response = await fetchImpl(path, options);
      const text = await response.text();
      let payload = null;
      let readable = true;
      try { payload = text ? JSON.parse(text) : null; } catch { readable = false; }
      const isJson = readable && payload !== null;
      if (isJson || response.status === 304 || ![502, 503, 504].includes(response.status)) {
        if (response.ok && !isJson) throw Object.assign(new Error("Flipparr's answer could not be read. Try again."), { answered: true });
        return { response, payload };
      }
      cause = new Error(`Request failed (${response.status})`);
    } catch (error) {
      if (error.answered || error.name === "AbortError") throw error;
      cause = error;
    }
    if (!loads || tries >= LOAD_RETRY_MS.length) {
      throw Object.assign(new Error(loads ? UNREACHABLE : CHANGE_UNANSWERED, { cause }), { network: true });
    }
    await wait(LOAD_RETRY_MS[tries]);
  }
}

/** The Error for an answer that says no. */
export function refusal(response, payload) {
  const error = new Error(payload?.error || `Request failed (${response.status})`);
  // Carry the status alongside the message. Callers need to tell "you are
  // signed out" apart from "the backend is down", and the message alone
  // cannot do that -- the server sends readable prose, not a status code.
  error.status = response.status;
  // And the whole answer: a refusal can name what already exists.
  error.payload = payload || {};
  // Why, when the server says: "profile_required" asks for the picker.
  error.reason = payload?.reason || "";
  return error;
}

/** The web app's transport: same origin, the session cookie, JSON back. */
async function sameOrigin(path, options) {
  const { response, payload } = await requestJson(path, options);
  if (!response.ok) throw refusal(response, payload);
  return payload;
}

let transport = sameOrigin;

/**
 * Flipparr View's way to the server: `(path, options) => Promise<payload>`,
 * throwing an Error with `status`, `reason` and `payload` as the web's does.
 */
export function setApiTransport(next) {
  transport = next || sameOrigin;
  forgetAnswers();
}

// What each GET last answered, for a view coming back: a tab switch unmounts
// the view it leaves, and a view mounting with nothing showed its skeleton
// while it asked again for what it had a moment ago -- the Comics grid, the
// release shelves, the settings toggles. Seeded from here, it draws at once
// with the last answer and refreshes behind it.
const LAST_ANSWERS = new Map();
export function lastAnswer(path) { return LAST_ANSWERS.get(path) ?? null; }
export function rememberAnswer(path, payload) { LAST_ANSWERS.set(path, payload); }
/** Another profile, another library: nothing answered for the last one stays. */
export function forgetAnswers() { LAST_ANSWERS.clear(); }

export async function apiRequest(path, options) {
  const payload = await transport(path, options);
  if (!options?.method || options.method === "GET") LAST_ANSWERS.set(path, payload);
  return payload;
}
