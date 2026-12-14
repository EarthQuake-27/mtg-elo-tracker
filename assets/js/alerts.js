/** "Time is up": sound and desktop notification from the open page, and a screen kept awake. */
(function (App) {
  let audio = null;
  let lock = null;
  let awake = false;

  /** Browsers only play sound after a tap: call this from one. */
  function unlock() {
    try {
      audio ||= new AudioContext();
      if (audio.state === "suspended") audio.resume();
    } catch { /* no sound in this browser */ }
  }

  /** Asks only where a page can show a notification: computers, not phones. */
  const ask = () => {
    if (matchMedia("(pointer: fine)").matches && window.Notification?.permission === "default") Notification.requestPermission();
  };

  function ring(message) {
    if (audio) {
      for (let i = 0; i < 12; i++) {
        const at = audio.currentTime + i * 0.4 + Math.floor(i / 3) * 0.6;
        const tone = audio.createOscillator();
        const volume = audio.createGain();
        tone.frequency.value = 880;
        volume.gain.value = 0.4;
        tone.connect(volume).connect(audio.destination);
        tone.start(at);
        tone.stop(at + 0.25);
      }
    }
    navigator.vibrate?.([500, 200, 500, 200, 500]);
    try {
      if (window.Notification?.permission === "granted") new Notification(message);
    } catch { /* phone browsers refuse this: there the sound is the alert */ }
  }

  /** Keeps the screen on while a round is running. */
  async function keepAwake(on) {
    awake = on;
    try {
      if (on && (!lock || lock.released) && document.visibilityState === "visible") {
        lock = await navigator.wakeLock?.request("screen");
      } else if (!on && lock) {
        await lock.release();
        lock = null;
      }
    } catch { /* unsupported or refused: the screen may sleep */ }
  }
  document.addEventListener("visibilitychange", () => keepAwake(awake));

  App.alerts = { unlock, ask, ring, keepAwake };
})(window.EloApp);
