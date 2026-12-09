/* ==========================================================================
   CONSTANTS & CONFIGURATION
   ========================================================================== */

const START_TIME_SECONDS = 6 * 3600 + 59 * 60 + 55;
const ALARM_TIME_SECONDS = 7 * 3600;
const MONITOR_END_SECONDS = 7 * 3600 + 30 * 60;
const SUCCESS_TARGET_SECONDS = 7 * 3600 + 35 * 60;

const FAST_SPEED_DELAY_REAL_SEC = 30;
const FAST_SPEED_MULTIPLIER = 10;
const GRACE_PERIOD_SECONDS = 5;
const LECTURE_WARNING_SECONDS = 10;
const TICK_INTERVAL_MS = 100;

/* ==========================================================================
   DOM REFERENCES
   ========================================================================== */

const btnOutOfBed = document.getElementById("btn-out-of-bed");
const btnTurnOff = document.getElementById("btn-turn-off");
const btnBackInBed = document.getElementById("btn-back-in-bed");
const btnGetReady = document.getElementById("btn-get-ready");
const btnReset = document.getElementById("btn-reset");
const btnPause = document.getElementById("btn-pause");

const phoneWrapper = document.getElementById("phone-wrapper");
const personIcon = document.getElementById("person-icon");
const clockHm = document.getElementById("clock-hm");
const clockSec = document.getElementById("clock-sec");
const speedIndicator = document.getElementById("speed-indicator");
const statusBanner = document.getElementById("status-banner");

/* ==========================================================================
   SIMULATOR STATE
   ========================================================================== */

const state = {
  simSeconds: START_TIME_SECONDS,
  realElapsedSinceReset: 0,
  inBed: true,
  alarmTriggeredOnce: false,
  alarmRinging: false,
  graceRemaining: null,
  lectureWarningRemaining: null,
  missedLecture: false,
  isPaused: false,
  isZoomingSuccess: false,
  dayCompleted: false
};

let tickTimer = null;

/* ==========================================================================
   WEB AUDIO ALARM ENGINE
   ========================================================================== */

let audioCtx = null;
let alarmSoundTimer = null;

function ensureAudioContext() {
  if (!audioCtx) {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (AudioContextClass) {
      audioCtx = new AudioContextClass();
    }
  }
  if (audioCtx && audioCtx.state === "suspended") {
    audioCtx.resume();
  }
}

function playBeepBurst() {
  if (!audioCtx || audioCtx.state !== "running") return;

  const now = audioCtx.currentTime;
  const beepTimes = [0, 0.14, 0.28];

  beepTimes.forEach((offset) => {
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();

    osc.type = "triangle";
    osc.frequency.setValueAtTime(920, now + offset);

    gain.gain.setValueAtTime(0.001, now + offset);
    gain.gain.exponentialRampToValueAtTime(0.18, now + offset + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.11);

    osc.connect(gain);
    gain.connect(audioCtx.destination);

    osc.start(now + offset);
    osc.stop(now + offset + 0.12);
  });
}

function startAlarmAudio() {
  ensureAudioContext();
  if (alarmSoundTimer) return;
  playBeepBurst();
  alarmSoundTimer = setInterval(playBeepBurst, 950);
}

function stopAlarmAudio() {
  if (alarmSoundTimer) {
    clearInterval(alarmSoundTimer);
    alarmSoundTimer = null;
  }
}

/* ==========================================================================
   CLOCK FORMATTING & SPEED LOGIC
   ========================================================================== */

function getCurrentSpeedMultiplier() {
  if (state.isPaused) return 0;
  if (state.isZoomingSuccess) return 240;
  if (state.lectureWarningRemaining !== null || state.graceRemaining !== null) return 1;
  if (state.realElapsedSinceReset >= FAST_SPEED_DELAY_REAL_SEC) {
    return FAST_SPEED_MULTIPLIER;
  }
  return 1;
}

function formatClock(totalSeconds) {
  const whole = Math.floor(totalSeconds);
  const hours24 = Math.floor(whole / 3600) % 24;
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
  const minutes = Math.floor((whole % 3600) / 60);
  const seconds = whole % 60;

  return {
    hm: `${hours12}:${String(minutes).padStart(2, "0")}:`,
    sec: String(seconds).padStart(2, "0")
  };
}

/* ==========================================================================
   ALARM & COUNTDOWN HELPERS
   ========================================================================== */

function triggerAlarm() {
  state.alarmTriggeredOnce = true;
  state.alarmRinging = true;
  startAlarmAudio();
}

function silenceAlarm() {
  state.alarmRinging = false;
  stopAlarmAudio();
}

function isWithinMonitoringWindow() {
  return state.simSeconds >= ALARM_TIME_SECONDS && state.simSeconds < MONITOR_END_SECONDS;
}

/* ==========================================================================
   UI RENDERING
   ========================================================================== */

function updateBanner() {
  if (state.dayCompleted) {
    statusBanner.className = "status-banner success";
    statusBanner.textContent = "Success! You stayed out of bed past 7:30 AM and got ready for the day.";
    return;
  }

  if (state.isZoomingSuccess) {
    statusBanner.className = "status-banner success";
    statusBanner.textContent = "Heading out the door... fast-forwarding past 7:30 AM!";
    return;
  }

  if (state.missedLecture) {
    statusBanner.className = "status-banner warning";
    statusBanner.textContent = "You slept through Separations Lecture! Get out of bed or press reset to try again.";
    return;
  }

  if (state.lectureWarningRemaining !== null) {
    const secs = Math.ceil(state.lectureWarningRemaining);
    statusBanner.className = "status-banner warning";
    statusBanner.textContent = `Warning: You're going to sleep through Separations Lecture if you don't get out of bed and get ready for the day in the next ${secs}s!`;
    return;
  }

  if (state.graceRemaining !== null) {
    const secs = Math.ceil(state.graceRemaining);
    statusBanner.className = "status-banner info";
    statusBanner.textContent = `Alarm paused — get out of bed within ${secs}s or the alarm will ring again!`;
    return;
  }

  if (state.alarmRinging) {
    statusBanner.className = "status-banner info";
    statusBanner.textContent = state.inBed
      ? "7:00 AM Alarm ringing! Get out of bed or turn off the alarm."
      : "You're out of bed — now turn off the alarm!";
    return;
  }

  if (state.alarmTriggeredOnce && !state.inBed && isWithinMonitoringWindow()) {
    statusBanner.className = "status-banner info";
    statusBanner.textContent = "Alarm off! Stay out of bed until 7:30 AM (or get ready for the day).";
    return;
  }

  statusBanner.className = "status-banner hidden";
  statusBanner.textContent = "";
}

function updateUI() {
  const { hm, sec } = formatClock(state.simSeconds);
  clockHm.textContent = hm;
  clockSec.textContent = sec;

  if (state.isPaused) {
    speedIndicator.textContent = "PAUSED";
  } else if (state.isZoomingSuccess) {
    speedIndicator.textContent = "FAST-FWD";
  } else {
    speedIndicator.textContent = `${getCurrentSpeedMultiplier()}x`;
  }

  phoneWrapper.classList.toggle("ringing", state.alarmRinging && !state.isPaused);

  personIcon.classList.remove("state-in-bed", "state-beside-bed", "state-exiting");
  if (state.isZoomingSuccess || state.dayCompleted) {
    personIcon.classList.add("state-exiting");
  } else if (state.inBed) {
    personIcon.classList.add("state-in-bed");
  } else {
    personIcon.classList.add("state-beside-bed");
  }

  const locked = state.isZoomingSuccess || state.dayCompleted;
  btnOutOfBed.disabled = locked || !state.inBed;
  btnBackInBed.disabled = locked || state.inBed;
  btnTurnOff.disabled = locked || !state.alarmRinging;
  btnGetReady.disabled = locked || state.inBed;

  btnOutOfBed.classList.toggle(
    "highlighted",
    !locked && state.inBed && (state.alarmRinging || state.graceRemaining !== null || state.lectureWarningRemaining !== null)
  );
  btnTurnOff.classList.toggle("highlighted", !locked && !state.inBed && state.alarmRinging);
  btnGetReady.classList.toggle(
    "highlighted",
    !locked && !state.inBed && (!state.alarmRinging || state.lectureWarningRemaining !== null)
  );

  btnPause.textContent = state.isPaused ? "resume" : "pause";
  btnPause.classList.toggle("paused-state", state.isPaused);

  updateBanner();
}

/* ==========================================================================
   MAIN SIMULATION LOOP
   ========================================================================== */

function tick() {
  if (state.isPaused) return;

  const dtReal = TICK_INTERVAL_MS / 1000;

  if (state.isZoomingSuccess) {
    state.simSeconds += dtReal * getCurrentSpeedMultiplier();
    if (state.simSeconds >= SUCCESS_TARGET_SECONDS) {
      state.simSeconds = SUCCESS_TARGET_SECONDS;
      state.isZoomingSuccess = false;
      state.dayCompleted = true;
    }
    updateUI();
    return;
  }

  if (state.dayCompleted) return;

  state.realElapsedSinceReset += dtReal;
  const speed = getCurrentSpeedMultiplier();
  state.simSeconds += dtReal * speed;

  if (!state.alarmTriggeredOnce && state.simSeconds >= ALARM_TIME_SECONDS) {
    triggerAlarm();
  }

  if (state.graceRemaining !== null) {
    state.graceRemaining -= dtReal;
    if (state.graceRemaining <= 0) {
      state.graceRemaining = null;
      if (state.inBed) {
        triggerAlarm();
      }
    }
  }

  if (state.lectureWarningRemaining !== null) {
    state.lectureWarningRemaining -= dtReal;
    if (state.lectureWarningRemaining <= 0) {
      state.lectureWarningRemaining = null;
      state.missedLecture = true;
    }
  }

  updateUI();
}

/* ==========================================================================
   USER ACTIONS
   ========================================================================== */

function handleGetOutOfBed() {
  ensureAudioContext();
  if (!state.inBed || state.dayCompleted || state.isZoomingSuccess) return;

  state.inBed = false;
  state.graceRemaining = null;
  updateUI();
}

function handleTurnOffAlarm() {
  ensureAudioContext();
  if (!state.alarmRinging || state.dayCompleted || state.isZoomingSuccess) return;

  silenceAlarm();

  if (state.inBed) {
    state.graceRemaining = GRACE_PERIOD_SECONDS;
  } else {
    state.graceRemaining = null;
  }

  updateUI();
}

function handleGetBackIntoBed() {
  ensureAudioContext();
  if (state.inBed || state.dayCompleted || state.isZoomingSuccess) return;

  state.inBed = true;

  if (isWithinMonitoringWindow()) {
    state.graceRemaining = null;
    state.missedLecture = false;
    state.lectureWarningRemaining = LECTURE_WARNING_SECONDS;
    triggerAlarm();
  }

  updateUI();
}

function handleGetReadyForDay() {
  ensureAudioContext();
  if (state.inBed || state.dayCompleted || state.isZoomingSuccess) return;

  silenceAlarm();
  state.graceRemaining = null;
  state.lectureWarningRemaining = null;
  state.missedLecture = false;
  state.isZoomingSuccess = true;
  updateUI();
}

function handleTogglePause() {
  ensureAudioContext();
  state.isPaused = !state.isPaused;

  if (state.isPaused) {
    stopAlarmAudio();
  } else if (state.alarmRinging) {
    startAlarmAudio();
  }

  updateUI();
}

function handleReset() {
  ensureAudioContext();
  silenceAlarm();

  state.simSeconds = START_TIME_SECONDS;
  state.realElapsedSinceReset = 0;
  state.inBed = true;
  state.alarmTriggeredOnce = false;
  state.alarmRinging = false;
  state.graceRemaining = null;
  state.lectureWarningRemaining = null;
  state.missedLecture = false;
  state.isPaused = false;
  state.isZoomingSuccess = false;
  state.dayCompleted = false;

  updateUI();
}

/* ==========================================================================
   EVENT LISTENERS & INITIALIZATION
   ========================================================================== */

btnOutOfBed.addEventListener("click", handleGetOutOfBed);
btnTurnOff.addEventListener("click", handleTurnOffAlarm);
btnBackInBed.addEventListener("click", handleGetBackIntoBed);
btnGetReady.addEventListener("click", handleGetReadyForDay);
btnPause.addEventListener("click", handleTogglePause);
btnReset.addEventListener("click", handleReset);

document.addEventListener("pointerdown", ensureAudioContext, { once: true });

updateUI();
tickTimer = setInterval(tick, TICK_INTERVAL_MS);
