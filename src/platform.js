// Everything that talks to the host site (Coolmath Games) lives here.
// When the host SDK isn't on the page (local dev), these calls are safe no-ops
// and rewarded ads are simulated so the flow can be tested.
//
// TODO(coolmath): confirm these names against Coolmath's current developer docs.
//   - cmgGameEvent('start') when the player starts playing
//   - cmgGameEvent('replay', level) when they start another puzzle
//   - cmgRewardAds() + 'adBreakComplete' event for rewarded hints

import * as audio from './audio.js';

const hasSDK = () => typeof window.cmgGameEvent === 'function';
const hasRewarded = () => typeof window.cmgRewardAds === 'function';

let started = false;

export function gameStart(level) {
  if (started) return;
  started = true;
  try {
    if (hasSDK()) window.cmgGameEvent('start', String(level));
  } catch { /* ignore */ }
}

export function replay(level) {
  try {
    if (hasSDK()) window.cmgGameEvent('replay', String(level));
  } catch { /* ignore */ }
}

/** Shows a rewarded ad. Resolves true if the player earned the reward. */
export function rewardedAd() {
  if (!hasRewarded()) {
    // Dev mode: pretend an ad played.
    return new Promise((resolve) => setTimeout(() => resolve(true), 600));
  }
  return new Promise((resolve) => {
    let done = false;
    const finish = (ok) => {
      if (done) return;
      done = true;
      document.removeEventListener('adBreakComplete', onComplete);
      audio.resume();
      resolve(ok);
    };
    const onComplete = () => finish(true);
    document.addEventListener('adBreakComplete', onComplete);
    audio.suspend();
    try {
      window.cmgRewardAds();
    } catch {
      finish(false);
    }
    // Never leave the game stuck if the SDK doesn't answer.
    setTimeout(() => finish(false), 90000);
  });
}

export const isDevHost = () => !hasRewarded();

// Public URL that challenge links point to. Empty = the page the game is running on.
// TODO(coolmath): set to the game's public page, and confirm the ?c= query
// parameter reaches the game inside Coolmath's iframe.
const SHARE_URL = '';

export function shareBaseUrl() {
  return SHARE_URL || location.origin + location.pathname;
}
