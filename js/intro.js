// The storybook intro: the "Once upon a time" cover opens like a hardback, then fades into the library.
// It plays once per visit (per tab). index.html decides whether to show it, so reloads never flash it.
const SEEN_KEY = 'maeslibrary.opened';
const SOUND = 'assets/sounds/reveal.mp3'; // the reveal sound; a soft built-in chime plays if it's missing

const root = document.documentElement;
const intro = document.getElementById('intro');

if (intro && root.classList.contains('intro-show')) start();
else intro?.remove();

function start() {
  const book = intro.querySelector('.intro-book');
  const behind = [...document.body.children].filter((el) => el !== intro && el.tagName !== 'SCRIPT');
  behind.forEach((el) => el.setAttribute('inert', ''));

  // Load the sound now so it plays the moment the cover is touched (browsers only allow sound after a tap).
  const audio = new Audio();
  audio.preload = 'auto';
  audio.src = SOUND;
  audio.volume = 0.85;

  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const turn = reduced ? 500 : 1250; // keep in step with --turn in styles.css
  let opened = false;

  const open = () => {
    if (opened) return;
    opened = true;
    try { sessionStorage.setItem(SEEN_KEY, '1'); } catch { /* private mode: it just shows again next time */ }
    playReveal(audio);
    intro.classList.add('is-opening');
    setTimeout(() => intro.classList.add('is-leaving'), turn + (reduced ? 300 : 650));
    setTimeout(finish, turn + (reduced ? 300 : 650) + 850);
  };

  const finish = () => {
    behind.forEach((el) => el.removeAttribute('inert'));
    root.classList.remove('intro-show');
    intro.remove();
    document.getElementById('app')?.focus({ preventScroll: true });
  };

  book.addEventListener('click', open);
  intro.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') open(); });
  book.focus({ preventScroll: true });
}

function playReveal(audio) {
  if (audio.error) return chime();
  audio.play().catch(chime);
}

// A short magical "reveal": an airy swell rising into a twinkle of bells. Used until the sound file is added.
function chime() {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  const ctx = new AC();
  const t0 = ctx.currentTime + 0.02;

  const out = ctx.createGain();
  out.gain.value = 0.55;
  out.connect(ctx.destination);
  // A small feedback echo gives the bells a shimmer.
  const delay = ctx.createDelay();
  delay.delayTime.value = 0.17;
  const feedback = ctx.createGain();
  feedback.gain.value = 0.35;
  const wet = ctx.createGain();
  wet.gain.value = 0.35;
  out.connect(delay);
  delay.connect(feedback);
  feedback.connect(delay);
  delay.connect(wet);
  wet.connect(ctx.destination);

  // Airy swell: filtered noise sweeping upwards.
  const length = Math.floor(ctx.sampleRate * 1.3);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
  const noise = ctx.createBufferSource();
  noise.buffer = buffer;
  const band = ctx.createBiquadFilter();
  band.type = 'bandpass';
  band.Q.value = 0.9;
  band.frequency.setValueAtTime(500, t0);
  band.frequency.exponentialRampToValueAtTime(5000, t0 + 1.1);
  const swell = ctx.createGain();
  swell.gain.setValueAtTime(0.0001, t0);
  swell.gain.exponentialRampToValueAtTime(0.18, t0 + 0.55);
  swell.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.3);
  noise.connect(band);
  band.connect(swell);
  swell.connect(out);
  noise.start(t0);
  noise.stop(t0 + 1.3);

  // Twinkle: a rising C-major arpeggio of soft bells.
  [1046.5, 1318.5, 1568, 2093, 2637, 3136, 4186].forEach((freq, i) => {
    const t = t0 + 0.3 + i * 0.075;
    [[1, 'triangle', 0.11], [2.01, 'sine', 0.035]].forEach(([mult, type, peak]) => {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = freq * mult;
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.exponentialRampToValueAtTime(peak, t + 0.01);
      env.gain.exponentialRampToValueAtTime(0.0001, t + 1.1);
      osc.connect(env);
      env.connect(out);
      osc.start(t);
      osc.stop(t + 1.2);
    });
  });
  setTimeout(() => ctx.close(), 3500);
}
