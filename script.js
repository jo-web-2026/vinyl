const DURATION_MS = 25 * 60 * 1000;

const app = document.getElementById("app");
const record = document.getElementById("record");
const timerDisplay = document.getElementById("timerDisplay");
const progressCircle = document.getElementById("progressCircle");
const startButton = document.getElementById("startButton");
const pauseButton = document.getElementById("pauseButton");
const stopButton = document.getElementById("stopButton");
const clearButton = document.getElementById("clearButton");
const muteButton = document.getElementById("muteButton");

const radius = progressCircle.r.baseVal.value;
const circumference = 2 * Math.PI * radius;

let remainingMs = DURATION_MS;
let running = false;
let muted = false;
let animationFrame = null;
let lastFrameTime = null;
let audioContext = null;
let masterGain = null;
let melodyBus = null;
let melodyStep = 0;
let melodyInterval = null;
let musicReady = false;

progressCircle.style.strokeDasharray = `${circumference}`;
progressCircle.style.strokeDashoffset = "0";

function formatTime(ms) {
  const totalSeconds = Math.ceil(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;

  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function renderTimer() {
  const progress = Math.max(0, Math.min(1, remainingMs / DURATION_MS));

  timerDisplay.textContent = formatTime(remainingMs);
  progressCircle.style.strokeDashoffset = `${circumference * (1 - progress)}`;
}

function setRunningState(nextRunning) {
  running = nextRunning;
  app.classList.toggle("is-running", running);
  record.classList.toggle("is-running", running);
  syncFocusMusic();
}

function cancelTick() {
  if (animationFrame) {
    cancelAnimationFrame(animationFrame);
    animationFrame = null;
  }

  lastFrameTime = null;
}

function tick(frameTime) {
  if (!running) {
    return;
  }

  if (lastFrameTime === null) {
    lastFrameTime = frameTime;
  }

  const elapsed = frameTime - lastFrameTime;
  lastFrameTime = frameTime;
  remainingMs = Math.max(0, remainingMs - elapsed);
  renderTimer();

  if (remainingMs <= 0) {
    setRunningState(false);
    cancelTick();
    remainingMs = 0;
    renderTimer();
    return;
  }

  animationFrame = requestAnimationFrame(tick);
}

function scheduleFocusNote() {
  if (!musicReady || !audioContext || !melodyBus || !running || muted) {
    return;
  }

  const sequence = [
    { notes: [293.66], length: 3.2 },
    { notes: [329.63], length: 3.1 },
    { notes: [392], length: 3.4 },
    { notes: [349.23], length: 3 },
    { notes: [261.63, 329.63], length: 3.7 },
    { notes: [293.66], length: 3.5 },
    { notes: [246.94, 293.66], length: 3.8 },
    { notes: [261.63], length: 4 },
  ];
  const note = sequence[melodyStep % sequence.length];
  const now = audioContext.currentTime;

  note.notes.forEach((frequency, index) => {
    playSoftPianoNote(frequency, now + index * 0.045, note.length, note.notes.length > 1 ? 0.072 : 0.092);
  });

  melodyStep += 1;
}

function playSoftPianoNote(frequency, startTime, duration, peakVolume) {
  const endTime = startTime + duration;
  const noteGain = audioContext.createGain();
  const toneFilter = audioContext.createBiquadFilter();

  noteGain.gain.setValueAtTime(0.0001, startTime);
  noteGain.gain.exponentialRampToValueAtTime(peakVolume, startTime + 0.025);
  noteGain.gain.exponentialRampToValueAtTime(peakVolume * 0.34, startTime + 0.5);
  noteGain.gain.exponentialRampToValueAtTime(0.0001, endTime);

  toneFilter.type = "lowpass";
  toneFilter.frequency.setValueAtTime(3600, startTime);
  toneFilter.frequency.exponentialRampToValueAtTime(1400, startTime + 1.4);
  toneFilter.Q.value = 0.7;
  toneFilter.connect(noteGain);
  noteGain.connect(melodyBus);

  [
    { multiple: 1, gain: 1, type: "triangle", detune: 0 },
    { multiple: 2, gain: 0.38, type: "sine", detune: 1.5 },
    { multiple: 3, gain: 0.18, type: "sine", detune: -2 },
    { multiple: 4, gain: 0.08, type: "sine", detune: 2.5 },
  ].forEach((partial) => {
    const oscillator = audioContext.createOscillator();
    const partialGain = audioContext.createGain();

    oscillator.type = partial.type;
    oscillator.frequency.setValueAtTime(frequency * partial.multiple, startTime);
    oscillator.detune.value = partial.detune;
    partialGain.gain.value = partial.gain;
    oscillator.connect(partialGain);
    partialGain.connect(toneFilter);
    oscillator.start(startTime);
    oscillator.stop(endTime + 0.1);
  });
}

function ensureFocusMusic() {
  if (musicReady) {
    if (audioContext.state === "suspended") {
      audioContext.resume();
    }

    return;
  }

  const AudioContextClass = window.AudioContext || window.webkitAudioContext;

  if (!AudioContextClass) {
    return;
  }

  audioContext = new AudioContextClass();
  masterGain = audioContext.createGain();
  masterGain.gain.value = 0;
  masterGain.connect(audioContext.destination);

  melodyBus = audioContext.createGain();
  melodyBus.gain.value = 0.95;

  const warmFilter = audioContext.createBiquadFilter();
  warmFilter.type = "lowpass";
  warmFilter.frequency.value = 2600;
  warmFilter.Q.value = 0.32;
  melodyBus.connect(warmFilter);
  warmFilter.connect(masterGain);

  const delay = audioContext.createDelay(2);
  const delayFilter = audioContext.createBiquadFilter();
  const delayGain = audioContext.createGain();

  delay.delayTime.value = 0.42;
  delayFilter.type = "lowpass";
  delayFilter.frequency.value = 1800;
  delayGain.gain.value = 0.14;
  melodyBus.connect(delay);
  delay.connect(delayFilter);
  delayFilter.connect(delayGain);
  delayGain.connect(masterGain);

  musicReady = true;
  scheduleFocusNote();
  melodyInterval = window.setInterval(scheduleFocusNote, 4200);

  if (audioContext.state === "suspended") {
    audioContext.resume();
  }
}

function syncFocusMusic() {
  if (!musicReady || !masterGain) {
    return;
  }

  const targetVolume = running && !muted ? 0.22 : 0;
  const now = audioContext.currentTime;

  masterGain.gain.cancelScheduledValues(now);
  masterGain.gain.setTargetAtTime(targetVolume, now, 0.45);
}

function renderMuteButton() {
  app.classList.toggle("is-muted", muted);
  muteButton.setAttribute("aria-pressed", String(muted));
  muteButton.setAttribute("aria-label", muted ? "Unmute piano melody" : "Mute piano melody");
}

function toggleMute() {
  muted = !muted;

  if (!muted) {
    ensureFocusMusic();
  }

  renderMuteButton();
  syncFocusMusic();
}

function startTimer() {
  if (running) {
    return;
  }

  if (remainingMs <= 0) {
    remainingMs = DURATION_MS;
  }

  setRunningState(true);
  if (!muted) {
    ensureFocusMusic();
    syncFocusMusic();
  }
  renderTimer();
  animationFrame = requestAnimationFrame(tick);
}

function pauseTimer() {
  setRunningState(false);
  cancelTick();
  renderTimer();
}

function resetTimer() {
  setRunningState(false);
  cancelTick();
  remainingMs = DURATION_MS;
  renderTimer();
}

startButton.addEventListener("click", startTimer);
pauseButton.addEventListener("click", pauseTimer);
stopButton.addEventListener("click", resetTimer);
clearButton.addEventListener("click", resetTimer);
muteButton.addEventListener("click", toggleMute);

renderMuteButton();
renderTimer();
