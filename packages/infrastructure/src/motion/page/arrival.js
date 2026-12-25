// "When does each point of the picture appear?" One map per technique:
// strokes(): brush order. rub(): a printer's pad. wash(): water spreading over paper.
const random = (seed) => () => {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
  return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
};
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

function blur(source, w, h, r) {
  const a = new Float32Array(source);
  const b = new Float32Array(w * h);
  for (let k = 0; k < 2; k++) {
    for (let y = 0; y < h; y++) {
      let s = 0;
      for (let x = -r; x <= r; x++) s += a[y * w + clamp(x, 0, w - 1)];
      for (let x = 0; x < w; x++) {
        b[y * w + x] = s / (2 * r + 1);
        s +=
          a[y * w + Math.min(w - 1, x + r + 1)] - a[y * w + Math.max(0, x - r)];
      }
    }
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let y = -r; y <= r; y++) s += b[clamp(y, 0, h - 1) * w + x];
      for (let y = 0; y < h; y++) {
        a[y * w + x] = s / (2 * r + 1);
        s +=
          b[Math.min(h - 1, y + r + 1) * w + x] - b[Math.max(0, y - r) * w + x];
      }
    }
  }
  return a;
}
const brightness = (img) => {
  const n = img.width * img.height;
  const l = new Float32Array(n);
  const d = img.data;
  for (let i = 0; i < n; i++)
    l[i] =
      (d[i * 4] * 0.299 + d[i * 4 + 1] * 0.587 + d[i * 4 + 2] * 0.114) / 255;
  return l;
};

// Direction of the painted marks, read from the drawing itself.
function directions(L, w, h, r) {
  const s = blur(L, w, h, 2);
  const xx = new Float32Array(w * h);
  const yy = new Float32Array(w * h);
  const xy = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const gx = s[i + 1] - s[i - 1];
      const gy = s[i + w] - s[i - w];
      xx[i] = gx * gx;
      yy[i] = gy * gy;
      xy[i] = gx * gy;
    }
  const A = blur(xx, w, h, r);
  const B = blur(yy, w, h, r);
  const C = blur(xy, w, h, r);
  const angle = new Float32Array(w * h);
  const clarity = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    angle[i] = 0.5 * Math.atan2(2 * C[i], A[i] - B[i]) + Math.PI / 2;
    clarity[i] = Math.hypot(A[i] - B[i], 2 * C[i]) / (A[i] + B[i] + 1e-6);
  }
  return { angle, clarity };
}

/**
 * paths: [{ points, radius, start, seconds, dry }]
 * groups: [{ inside(x,y), order(x,y), from, to, radius, length, spacing, seconds, jitter, dry, angle }]
 * Result: two channels, seconds of arrival and bristle 0..1.
 */
export function strokes(img, paths, groups, seed) {
  const w = img.width;
  const h = img.height;
  const R = random(seed);
  const { angle, clarity } = directions(brightness(img), w, h, 9);
  const T = new Float32Array(w * h).fill(1e6);
  const B = new Float32Array(w * h);
  const jit = Float32Array.from({ length: 4096 }, () => R());

  const lay = (path, rad, t0, dur, dry) => {
    let len = 0;
    const acc = [0];
    for (let i = 1; i < path.length; i++) {
      len += Math.hypot(
        path[i][0] - path[i - 1][0],
        path[i][1] - path[i - 1][1],
      );
      acc.push(len);
    }
    if (len < 2) return;
    const id = (R() * 4096) | 0;
    let k = 1;
    for (let s = 0; s < len; s += 0.75) {
      while (k < path.length - 1 && acc[k] < s) k++;
      const f = (s - acc[k - 1]) / Math.max(1e-3, acc[k] - acc[k - 1]);
      const [a, b] = [path[k - 1], path[k]];
      const px = a[0] + (b[0] - a[0]) * f;
      const py = a[1] + (b[1] - a[1]) * f;
      const dl = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const nx = -(b[1] - a[1]) / dl;
      const ny = (b[0] - a[0]) / dl;
      const q = s / len;
      const cap = Math.min(1, s / (rad * 1.1), (len - s) / (rad * 0.8) + 0.12);
      const rr =
        rad *
        (0.66 + 0.34 * Math.sin(Math.PI * Math.min(1, q * 1.15 + 0.12))) *
        Math.sqrt(1 - (1 - cap) ** 2);
      for (let u = -rr; u <= rr; u += 0.75) {
        const v = u / rr;
        const bristle = jit[(id + (((v + 1) * 16) | 0) * 7) & 4095];
        const edge =
          jit[(id + ((s * 0.22) | 0) * 13 + (v > 0 ? 900 : 0)) & 4095];
        if (Math.abs(v) > 0.86 + 0.14 * edge) continue;
        if (bristle < dry * Math.max(0, (q - 0.45) / 0.55) * 1.1) continue;
        const X = (px + nx * u) | 0;
        const Y = (py + ny * u) | 0;
        if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
        const i = Y * w + X;
        const time = t0 + dur * q + bristle * 0.035 + v * v * 0.03;
        if (time < T[i]) {
          T[i] = time;
          B[i] = bristle;
        }
      }
    }
  };

  for (const p of paths) lay(p.points, p.radius, p.start, p.seconds, p.dry);
  for (const g of groups) {
    const seeds = [];
    for (let y = g.spacing / 2; y < h + g.spacing; y += g.spacing)
      for (let x = g.spacing / 2; x < w + g.spacing; x += g.spacing) {
        const X = clamp(x + (R() - 0.5) * g.spacing, 0, w - 1);
        const Y = clamp(y + (R() - 0.5) * g.spacing, 0, h - 1);
        if (g.inside(X, Y))
          seeds.push([X, Y, g.order(X, Y) + (R() - 0.5) * g.jitter]);
      }
    seeds.sort((a, b) => a[2] - b[2]);
    seeds.forEach(([x, y], n) => {
      const straight = (sign) => {
        const bend = (jit[(n * 13) & 4095] - 0.5) * 0.004;
        const max = (g.length * (0.6 + 0.6 * jit[(n * 5) & 4095])) / 2;
        let k =
          g.angle +
          (jit[(n * 3) & 4095] - 0.5) * 0.35 +
          (sign < 0 ? Math.PI : 0);
        let [X, Y] = [x, y];
        const out = [];
        for (let s = 0; s < max; s += 8) {
          k += bend * 8;
          X += Math.cos(k) * 8;
          Y += Math.sin(k) * 8;
          out.push([X, Y]);
        }
        return out;
      };
      const along = (sign) => {
        const at = (X, Y) =>
          clamp(Y | 0, 0, h - 1) * w + clamp(X | 0, 0, w - 1);
        let [X, Y] = [x, y];
        let a = angle[at(X, Y)] + (sign < 0 ? Math.PI : 0);
        if (clarity[at(X, Y)] < 0.25) a += (jit[(n * 3) & 4095] - 0.5) * 1.6;
        const max = (g.length * (0.5 + 0.7 * jit[(n * 5) & 4095])) / 2;
        const out = [];
        for (let s = 0; s < max; s += 5) {
          const i = at(X, Y);
          let b = angle[i];
          while (b - a > Math.PI / 2) b -= Math.PI;
          while (a - b > Math.PI / 2) b += Math.PI;
          a += (b - a) * Math.min(0.8, clarity[i] * 1.2);
          X += Math.cos(a) * 5;
          Y += Math.sin(a) * 5;
          if (X < -30 || Y < -30 || X > w + 30 || Y > h + 30) break;
          if (!g.inside(clamp(X, 0, w - 1), clamp(Y, 0, h - 1))) break;
          out.push([X, Y]);
        }
        return out;
      };
      const trace = g.angle === null ? along : straight;
      let path = [...trace(-1).reverse(), [x, y], ...trace(1)];
      if (path.length < 2)
        path = [
          [x - 4, y],
          [x + 4, y],
        ];
      const [p, q] = [path[0], path.at(-1)];
      if (
        Math.abs(q[1] - p[1]) > Math.abs(q[0] - p[0])
          ? q[1] < p[1]
          : q[0] < p[0]
      )
        path.reverse();
      lay(
        path,
        g.radius * (0.7 + 0.6 * jit[(n * 11) & 4095]),
        g.from + ((g.to - g.from - g.seconds) * n) / Math.max(1, seeds.length),
        g.seconds,
        g.dry,
      );
    });
    // Gaps between strokes close quietly just after the group ends.
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (T[i] > 1e5 && g.inside(x, y)) {
          T[i] = g.to + 0.05 + 0.25 * jit[(x * 7 + y * 131) & 4095];
          B[i] = 0.5;
        }
      }
  }
  const data = new Float32Array(w * h * 2);
  for (let i = 0; i < w * h; i++) {
    data[i * 2] = T[i];
    data[i * 2 + 1] = B[i];
  }
  return { data, w, h, channels: 2, linear: false };
}

/** A round pad rubbing the sheet in looping rows. Result 0..1. */
export function rub(w, h, { rows, radius, loops, seed }) {
  const R = random(seed);
  const T = new Float32Array(w * h).fill(1);
  const N = 2600;
  for (let k = 0; k <= N; k++) {
    const q = k / N;
    const i = Math.floor(q * rows);
    const f = q * rows - i;
    const x =
      (i % 2 ? 1 - f : f) * w * 1.1 -
      w * 0.05 +
      Math.cos(q * loops * 6.283) * 34;
    const y =
      (i + 0.5 + (f - 0.5) * 0.35) * (h / rows) +
      Math.sin(q * loops * 6.283) * 40;
    const rr = radius * (0.92 + 0.1 * R());
    for (let Y = Math.max(0, (y - rr) | 0); Y < Math.min(h, y + rr); Y++)
      for (let X = Math.max(0, (x - rr) | 0); X < Math.min(w, x + rr); X++) {
        const d = Math.hypot(X - x, Y - y) / rr;
        if (d > 1) continue;
        const j = Y * w + X;
        T[j] = Math.min(T[j], q + d * d * 0.035);
      }
  }
  return { data: T, w, h, channels: 1, linear: true };
}

/** Water spreading from drops ([x, y, delay] in 0..1), held back by the drawing's edges. */
export function wash(img, drops, { w, h, hold, rough, seed }) {
  const R = random(seed);
  const lattice = Float32Array.from({ length: 64 * 64 }, () => R());
  const noise = (x, y) => {
    const X = Math.floor(x);
    const Y = Math.floor(y);
    const s = (a, b) => lattice[((b & 63) << 6) | (a & 63)];
    const smooth = (f) => f * f * (3 - 2 * f);
    const u = smooth(x - X);
    const v = smooth(y - Y);
    return (
      (s(X, Y) * (1 - u) + s(X + 1, Y) * u) * (1 - v) +
      (s(X, Y + 1) * (1 - u) + s(X + 1, Y + 1) * u) * v
    );
  };
  const edges = new Float32Array(w * h);
  if (img) {
    const soft = blur(brightness(img), img.width, img.height, 3);
    const at = (a, b) =>
      soft[
        Math.min(img.height - 1, ((b * img.height) / h) | 0) * img.width +
          Math.min(img.width - 1, ((a * img.width) / w) | 0)
      ];
    for (let y = 1; y < h - 1; y++)
      for (let x = 1; x < w - 1; x++)
        edges[y * w + x] = Math.hypot(
          at(x + 1, y) - at(x - 1, y),
          at(x, y + 1) - at(x, y - 1),
        );
  }
  // Double precision matters: a rounded copy would drop queue entries and leave specks.
  const T = new Float64Array(w * h).fill(1e9);
  const heap = [];
  const swap = (a, b) => ([heap[a], heap[b]] = [heap[b], heap[a]]);
  const push = (n) => {
    heap.push(n);
    for (let i = heap.length - 1; i; ) {
      const p = (i - 1) >> 1;
      if (heap[p][0] <= heap[i][0]) break;
      swap(p, i);
      i = p;
    }
  };
  const pop = () => {
    const first = heap[0];
    const last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      for (let i = 0; ; ) {
        let a = 2 * i + 1;
        if (a >= heap.length) break;
        if (a + 1 < heap.length && heap[a + 1][0] < heap[a][0]) a++;
        if (heap[i][0] <= heap[a][0]) break;
        swap(a, i);
        i = a;
      }
    }
    return first;
  };
  for (const [x, y, delay] of drops) {
    const i =
      Math.round(clamp(y, 0, 1) * (h - 1)) * w +
      Math.round(clamp(x, 0, 1) * (w - 1));
    T[i] = delay * w;
    push([T[i], i]);
  }
  while (heap.length) {
    const [time, i] = pop();
    if (time > T[i]) continue;
    const x = i % w;
    const y = (i / w) | 0;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const X = x + dx;
        const Y = y + dy;
        if ((!dx && !dy) || X < 0 || Y < 0 || X >= w || Y >= h) continue;
        const j = Y * w + X;
        const n =
          noise(X / 34, Y / 34) * 0.6 +
          noise(X / 11 + 9, Y / 11) * 0.3 +
          noise(X / 4, Y / 4 + 5) * 0.1;
        const speed =
          Math.max(0.12, 1 - rough + rough * 2 * n) / (1 + hold * edges[j] * 8);
        const next = time + Math.hypot(dx, dy) / speed;
        if (next < T[j]) {
          T[j] = next;
          push([next, j]);
        }
      }
  }
  const end = Array.from(T).sort((a, b) => a - b)[Math.floor(w * h * 0.985)];
  return {
    data: Float32Array.from(T, (v) => Math.min(1.15, v / end)),
    w,
    h,
    channels: 1,
    linear: true,
  };
}
