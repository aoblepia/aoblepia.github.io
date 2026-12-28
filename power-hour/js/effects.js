// Album colour, coin sound and animation, screen wake lock.

const calm = matchMedia('(prefers-reduced-motion: reduce)');

// ---------- Colour from the album art ----------
// Returns the strongest hue, and how colourful the art is (0 to 1).
export async function artColor(url) {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.src = url;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, 32, 32);
  const px = ctx.getImageData(0, 0, 32, 32).data;
  const bins = Array.from({ length: 24 }, () => ({ w: 0, a: 0, b: 0 }));
  let total = 0;
  for (let i = 0; i < px.length; i += 4) {
    const [L, a, b] = oklab(px[i], px[i + 1], px[i + 2]);
    const chroma = Math.hypot(a, b);
    if (L < 0.15 || L > 0.97) continue;
    const bin = bins[Math.floor(((Math.atan2(b, a) / (2 * Math.PI) + 1) % 1) * 24)];
    bin.w += chroma; bin.a += a * chroma; bin.b += b * chroma;
    total += chroma;
  }
  const best = bins.reduce((x, y) => (y.w > x.w ? y : x));
  return {
    hue: (Math.atan2(best.b, best.a) * 180 / Math.PI + 360) % 360,
    strength: Math.min(1, total / 1024 / 0.06),
  };
}

function oklab(r, g, b) {
  const f = v => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const R = f(r), G = f(g), B = f(b);
  const l = Math.cbrt(0.4122 * R + 0.5363 * G + 0.0515 * B);
  const m = Math.cbrt(0.2119 * R + 0.6807 * G + 0.1074 * B);
  const s = Math.cbrt(0.0883 * R + 0.2817 * G + 0.63 * B);
  return [0.2105 * l + 0.7936 * m - 0.0041 * s, 1.978 * l - 2.4286 * m + 0.4506 * s, 0.0259 * l + 0.7828 * m - 0.8087 * s];
}

// ---------- Coin ----------
let audio = null; // one shared context: browsers allow only a few
export function unlockAudio() {
  try {
    audio ??= new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state !== 'running') audio.resume();
  } catch { /* no sound effects in this browser */ }
}

function coinSound() {
  if (audio?.state !== 'running') return;
  [988, 1319].forEach((freq, i) => {
    const at = audio.currentTime + i * 0.08;
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = 'square';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.16, at);
    gain.gain.exponentialRampToValueAtTime(0.001, at + (i ? 0.4 : 0.1));
    osc.connect(gain).connect(audio.destination);
    osc.start(at);
    osc.stop(at + 0.45);
  });
}

export function coin(anchor) {
  coinSound();
  if (calm.matches) return;
  const box = anchor.getBoundingClientRect();
  for (let i = 0; i < 5; i++) {
    const el = document.createElement('i');
    el.className = 'coin';
    const x = box.left + box.width * (0.2 + 0.15 * i);
    el.style.left = `${x}px`;
    el.style.top = `${box.top + box.height * 0.35}px`;
    document.body.append(el);
    const rise = 130 + Math.random() * 120;
    const turn = dir => `rotateY(${dir}deg)`;
    el.animate([
      { transform: `translateY(0) ${turn(0)}`, opacity: 1, easing: 'cubic-bezier(.2,.8,.4,1)' },
      { transform: `translateY(${-rise}px) ${turn(540)}`, opacity: 1, offset: 0.5, easing: 'cubic-bezier(.6,0,.9,.4)' },
      { transform: `translateY(40px) ${turn(1080)}`, opacity: 0 },
    ], { duration: 850 + Math.random() * 250, delay: i * 45, fill: 'backwards' }).finished.finally(() => el.remove());
  }
}

export function flash(el) {
  el.animate([{ opacity: 0.55 }, { opacity: 0 }], { duration: calm.matches ? 900 : 450, easing: 'ease-out' });
}

// ---------- Keep the screen on ----------
let wanted = false;
let lock = null;
export async function keepAwake(on) {
  wanted = on;
  try {
    if (on && !lock && document.visibilityState === 'visible') {
      lock = await navigator.wakeLock?.request('screen');
      lock?.addEventListener('release', () => { lock = null; });
      if (!wanted) lock?.release();
    } else if (!on) await lock?.release();
  } catch { /* not supported, or the battery is low */ }
}
document.addEventListener('visibilitychange', () => { if (wanted) keepAwake(true); });
