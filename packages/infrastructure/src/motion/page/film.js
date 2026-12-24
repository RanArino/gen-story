// Runs one motion. The page receives data and shaders only; nothing in a motion runs as script.
import { libraryFor, makeGL } from "./gl.js";
import { rub, strokes, wash } from "./arrival.js";

const load = async (url) =>
  createImageBitmap(await (await fetch(url)).blob(), {
    colorSpaceConversion: "none",
  });

window.start = async () => {
  const motion = await (await fetch("/motion.json")).json();
  const canvas = document.getElementById("c");
  const [W, H] = [canvas.width, canvas.height];
  const E = makeGL(canvas);
  const param = new Map(motion.params.map((p) => [p.name, p]));
  const cue = (name) => param.get(name).values[0][0];
  const textures = {};
  const pixels = {};

  for (const p of motion.pictures) {
    const bitmap = await load(`/picture/${p.name}`);
    textures[`pic_${p.name}`] = E.texture(bitmap);
    pixels[p.name] = () => {
      const x = new OffscreenCanvas(W, H).getContext("2d", {
        willReadFrequently: true,
      });
      x.drawImage(bitmap, 0, 0, W, H);
      return x.getImageData(0, 0, W, H);
    };
  }

  // Areas: exact masks for brush groups, slightly soft masks for shaders.
  const masks = {};
  for (const p of motion.params.filter((q) => q.kind === "areas")) {
    const fill = (scale, soft) => {
      const c = new OffscreenCanvas(W * scale, H * scale);
      const x = c.getContext("2d", { willReadFrequently: true });
      x.fillStyle = "#000";
      x.fillRect(0, 0, c.width, c.height);
      x.filter = soft ? `blur(${soft}px)` : "none";
      x.fillStyle = "#fff";
      x.scale(scale, scale);
      for (const row of p.values) {
        x.beginPath();
        for (let i = 0; i < row.length; i += 2) x.lineTo(row[i], row[i + 1]);
        x.fill();
      }
      return c;
    };
    const exact = fill(1, 0).getContext("2d").getImageData(0, 0, W, H).data;
    masks[p.name] = (x, y) => exact[((y | 0) * W + (x | 0)) * 4] > 127;
    textures[`area_${p.name}`] = E.texture(fill(0.5, 3));
  }

  const quarter = (n) => Math.round(n / 4);
  for (const m of motion.maps) {
    const img = m.picture === null ? null : pixels[m.picture]();
    let made;
    if (m.kind === "rub")
      made = rub(W / 2, H / 2, {
        rows: m.rows ?? 5,
        radius: m.radius ?? 92,
        loops: m.loops ?? 26,
        seed: m.seed,
      });
    else if (m.kind === "wash")
      made = wash(
        img,
        param.get(m.drops).values.map(([x, y, d]) => [x / W, y / H, d ?? 0]),
        {
          w: quarter(W),
          h: quarter(H),
          hold: m.hold ?? 3,
          rough: m.rough ?? 0.8,
          seed: m.seed,
        },
      );
    else
      made = strokes(
        img,
        (m.brush ?? []).flatMap((b) =>
          param.get(b.paths).values.map(([radius, delay, seconds, ...xy]) => ({
            radius,
            seconds,
            start: cue(b.from) + delay,
            dry: b.dry,
            points: xy.flatMap((v, i) => (i % 2 ? [] : [[v, xy[i + 1]]])),
          })),
        ),
        (m.groups ?? []).map((g) => {
          const mask = g.area === null ? () => true : masks[g.area];
          const [cx, cy] =
            g.order === "point" && g.point !== null
              ? param.get(g.point).values[0]
              : [W / 2, H / 2];
          return {
            ...g,
            from: cue(g.from),
            to: cue(g.to),
            angle: g.angle === null ? null : (g.angle * Math.PI) / 180,
            inside: g.outside ? (x, y) => !mask(x, y) : mask,
            order: {
              up: (x, y) => 1 - y / H,
              down: (x, y) => y / H,
              left: (x) => 1 - x / W,
              right: (x) => x / W,
              center: (x, y) => Math.hypot(x - cx, y - cy) / 700,
              point: (x, y) => Math.hypot(x - cx, y - cy) / 700,
            }[g.order],
          };
        }),
        m.seed,
      );
    textures[`map_${m.name}`] = E.floatMap(made);
  }

  // Placement values become named uniforms.
  const values = {};
  let head = libraryFor(W, H);
  for (const name of Object.keys(textures))
    head += `uniform sampler2D ${name};\n`;
  const f = (v) => (Number.isInteger(v) ? `${v}.0` : `${v}`);
  for (const p of motion.params) {
    if (p.kind === "cue")
      head += `const float cue_${p.name} = ${f(p.values[0][0])};\n`;
    if (p.kind === "number")
      head += `const float num_${p.name} = ${f(p.values[0][0])};\n`;
    if (p.kind === "color")
      head += `const vec3 col_${p.name} = vec3(${p.values[0].map(f)});\n`;
    if (p.kind === "point")
      head += `const vec2 pt_${p.name} = vec2(${p.values[0].map(f)});\n`;
    if (p.kind === "points" || p.kind === "track") {
      const flat = new Float32Array(64 * 4);
      p.values.forEach((r, i) =>
        flat.set(
          [r[0], r[1], r[2] ?? 0, r[3] ?? i / Math.max(1, p.values.length - 1)],
          i * 4,
        ),
      );
      const name = `${p.kind === "track" ? "trk" : "pts"}_${p.name}`;
      values[name] = flat;
      head += `uniform vec4 ${name}[64]; const int n_${p.name} = ${p.values.length};\n`;
      if (p.kind === "track")
        head += `vec3 track_${p.name}(float time){ return follow(${name}, ${p.values.length}, time); }\n`;
    }
  }

  const passes = motion.passes.map((p, i) => {
    const earlier = motion.passes
      .slice(0, i)
      .map((q) => `uniform sampler2D pass_${q.name};\n`);
    try {
      return {
        name: p.name,
        from: p.from === null ? -1 : cue(p.from),
        to: p.to === null ? 1e9 : cue(p.to),
        program: E.program(
          `${head}${earlier.join("")}#line 1\n${motion.common}\n#line 1001\n${p.glsl}`,
        ),
        target: i === motion.passes.length - 1 ? null : E.target(),
      };
    } catch (error) {
      throw new Error(
        `Pass "${p.name}" does not compile. Lines above 1000 are in the pass (minus 1000), the others in common.\n${error.message}`,
      );
    }
  });
  for (const p of passes)
    if (p.target) textures[`pass_${p.name}`] = p.target.texture;

  window.shoot = async (t, url) => {
    for (const p of passes) {
      if (p.target && (t < p.from || t > p.to)) E.clear(p.target);
      else E.draw(p.program, textures, { ...values, t }, p.target);
    }
    const problem = E.gl.getError();
    if (E.gl.isContextLost())
      throw new Error("The shader is too heavy and the GPU stopped it.");
    if (problem) throw new Error(`WebGL error ${problem}.`);
    const blob = await new Promise((done) =>
      canvas.toBlob(done, "image/jpeg", 0.98),
    );
    await fetch(url, { method: "POST", body: blob });
  };
};
