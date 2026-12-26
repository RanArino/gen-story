// Paints one page of a film with a person. Everything about time and place is given; the same
// moment always gives the same picture.
const INK = "#2b2723";
const PAPER = [244, 239, 228];
const MINCHO =
  '"Hiragino Mincho ProN", "Yu Mincho", "Noto Serif CJK JP", serif';

const NOISE = `
float h1(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(h1(i),h1(i+vec2(1,0)),f.x), mix(h1(i+vec2(0,1)),h1(i+vec2(1,1)),f.x), f.y); }
`;
const HEAD = `#version 300 es
precision highp float; in vec2 uv; out vec4 o; uniform float t;
${NOISE}`;
const VERTEX = `#version 300 es
out vec2 uv;
void main(){ vec2 p = vec2((gl_VertexID<<1)&2, gl_VertexID&2); uv = vec2(p.x, 1.0-p.y); gl_Position = vec4(p*2.0-1.0, 0.0, 1.0); }`;

// The drawn place. mask: r leaves and grass, g water, b sky. Outside of them nothing moves.
const PLACE = `${HEAD}
uniform sampler2D pic, mask; uniform float night; uniform vec2 unit;
vec3 at(vec2 p){ return texture(pic, p).rgb; }
void main(){
  vec3 m = texture(mask, uv).rgb; vec2 p = uv*unit;
  float gust = 0.55+0.45*sin(t*1.1-p.x*5.0+p.y*2.0);
  vec2 leaf = vec2(vn(p*26.0+vec2(t*1.3,0.0))-0.5, vn(p*26.0+vec2(9.0,t*1.1))-0.5)*vec2(0.0075,0.0035)*gust*m.r;
  vec2 wave = vec2(vn(vec2(p.x*16.0,p.y*90.0-t*1.6))-0.5, vn(vec2(p.x*22.0+4.0,p.y*70.0+t*1.2))-0.5)*vec2(0.013,0.005)*m.g;
  vec3 c = at(uv+(leaf+wave)/unit);
  // Clouds drift endlessly: two copies fade into each other.
  float a = fract(t*0.09), b = fract(t*0.09+0.5); vec2 d = vec2(0.03,0.0)/unit;
  c = mix(c, mix(at(uv-d*(a-0.5)), at(uv-d*(b-0.5)), abs(a*2.0-1.0)), m.b);
  c *= 1.0+m.g*(vn(vec2(p.x*60.0,p.y*170.0-t*3.0))-0.5)*mix(0.16,0.4,night);
  // By day the shadow of a cloud passes over the ground.
  float shade = vn(vec2(p.x*1.6-t*0.16,p.y*1.2));
  c *= mix(mix(0.93+0.13*shade, 1.0, m.b), 1.0, night);
  o = vec4(c, 1.0);
}`;
// The person. Hair and hem follow the air a little, the light of the place falls on the drawing.
const PERSON = `${HEAD}
uniform sampler2D pic; uniform vec2 size; uniform vec3 tint, rim; uniform float side, breath, soft;
vec4 at(vec2 p){ vec4 c = textureLod(pic, p, soft); vec2 e = vec2(2.0)/size; return c*step(e.x,p.x)*step(e.y,p.y)*step(p.x,1.0-e.x)*step(p.y,1.0-e.y); }
void main(){
  vec2 p = uv; float y = p.y;
  float hair = smoothstep(0.16,0.03,y), hem = smoothstep(0.30,0.52,y)*smoothstep(0.58,0.52,y);
  p.x -= hair*0.010*sin(t*2.3+y*20.0)+hem*0.005*sin(t*1.9+p.x*6.0);
  p.y += breath*smoothstep(0.62,0.2,y);
  vec4 c = at(p);
  vec3 k = c.a>0.001 ? c.rgb/c.a : vec3(0.0);
  float g = dot(k, vec3(0.3,0.59,0.11));
  k *= tint*(1.0+side*(p.x-0.5)*1.2);
  if(rim.r+rim.g+rim.b>0.0){ float e=0.0, s=side<0.0?-1.0:1.0; for(int i=1;i<=4;i++) e+=c.a-at(p+vec2(2.6*s,-1.5)*float(i)/size).a; k += rim*max(0.0,e*0.25)*(0.25+g)*0.8; }
  o = vec4(clamp(k,0.0,1.0)*c.a, c.a);
}`;
// The near picture, whole. Its drawings differ only in the mouth, so only that is exchanged.
const NEAR = `${HEAD}
uniform sampler2D pic, says, rests; uniform vec4 mouth; uniform float speak, rest, breath;
void main(){
  vec2 p = uv; p.y += breath*0.0022*smoothstep(0.45,0.8,uv.y);
  vec3 c = texture(pic, p).rgb;
  vec2 q = (p-(mouth.xy+mouth.zw)*0.5)/max(vec2(0.001),(mouth.zw-mouth.xy)*0.5);
  float m = smoothstep(1.35,0.95,length(q));
  c = mix(c, texture(says, p).rgb, m*speak);
  c = mix(c, texture(rests, p).rgb, m*rest);
  o = vec4(c, 1.0);
}`;

/** One WebGL canvas with one program. Its result is a picture for the 2D page. */
function painter(width, height, source) {
  const canvas = new OffscreenCanvas(width, height);
  const g = canvas.getContext("webgl2", {
    alpha: true,
    premultipliedAlpha: true,
    preserveDrawingBuffer: true,
    antialias: false,
  });
  if (!g) throw new Error("WebGL2 is not available in this Chrome.");
  g.bindVertexArray(g.createVertexArray());
  const program = g.createProgram();
  for (const [type, text] of [
    [g.VERTEX_SHADER, VERTEX],
    [g.FRAGMENT_SHADER, source],
  ]) {
    const shader = g.createShader(type);
    g.shaderSource(shader, text);
    g.compileShader(shader);
    if (!g.getShaderParameter(shader, g.COMPILE_STATUS))
      throw new Error(g.getShaderInfoLog(shader));
    g.attachShader(program, shader);
  }
  g.linkProgram(program);
  g.useProgram(program);
  return {
    canvas,
    texture(image) {
      const x = g.createTexture();
      g.bindTexture(g.TEXTURE_2D, x);
      g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      g.texImage2D(g.TEXTURE_2D, 0, g.RGBA8, g.RGBA, g.UNSIGNED_BYTE, image);
      g.generateMipmap(g.TEXTURE_2D);
      const set = (key, value) => g.texParameteri(g.TEXTURE_2D, key, value);
      set(g.TEXTURE_MIN_FILTER, g.LINEAR_MIPMAP_LINEAR);
      set(g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE);
      set(g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE);
      return x;
    },
    draw(textures, values) {
      g.viewport(0, 0, width, height);
      g.clearColor(0, 0, 0, 0);
      g.clear(g.COLOR_BUFFER_BIT);
      Object.entries(textures).forEach(([name, x], unit) => {
        g.activeTexture(g.TEXTURE0 + unit);
        g.bindTexture(g.TEXTURE_2D, x);
        g.uniform1i(g.getUniformLocation(program, name), unit);
      });
      for (const [name, v] of Object.entries(values)) {
        const at = g.getUniformLocation(program, name);
        if (Array.isArray(v)) g[`uniform${v.length}fv`](at, v);
        else g.uniform1f(at, v);
      }
      g.drawArrays(g.TRIANGLES, 0, 3);
      return canvas;
    },
  };
}

const context = (width, height) =>
  new OffscreenCanvas(width, height).getContext("2d");
const load = async (name) =>
  createImageBitmap(await (await fetch(`/picture/${name}`)).blob());

/** Paper with a fine grain. */
function paperSheet(width, height) {
  const x = context(width, height);
  const d = x.createImageData(width, height);
  let s = 7;
  for (let i = 0; i < width * height; i++) {
    s = (s * 16807) % 2147483647;
    const n = (s / 2147483647 - 0.5) * 7;
    d.data.set([PAPER[0] + n, PAPER[1] + n, PAPER[2] + n, 255], i * 4);
  }
  x.putImageData(d, 0, 0);
  return x.canvas;
}
function maskFor(areas, width, height) {
  const long = Math.max(width, height);
  const c = context(width, height);
  c.fillStyle = "#000";
  c.fillRect(0, 0, width, height);
  c.globalCompositeOperation = "lighter";
  const fill = (x, rows, color, inset = 0) => {
    for (const row of rows) {
      x.fillStyle = color;
      x.beginPath();
      for (let i = 0; i < row.length; i += 2)
        x.lineTo(row[i] * width, row[i + 1] * height);
      x.closePath();
      x.fill();
      if (!inset) continue;
      x.save();
      x.globalCompositeOperation = "destination-out";
      x.lineWidth = inset * 2;
      x.lineJoin = "round";
      x.stroke();
      x.restore();
    }
  };
  c.filter = `blur(${long / 60}px)`;
  fill(c, areas.leaves, "#f00");
  fill(c, areas.water, "#0f0");
  // Clouds are the picture itself, moved a little. Next to a roof they would carry its tiles along.
  const sky = context(width, height);
  fill(sky, areas.sky, "#00f", long * 0.035);
  c.filter = `blur(${long / 120}px)`;
  c.drawImage(sky.canvas, 0, 0);
  return c.canvas;
}

// Vertical Japanese: some signs lie on their side, small ones sit at the upper right.
const TURNED = "ー—―〜～…‥（）()「」『』【】〈〉《》[]-:：";
const SMALL = "ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶ";
function vertical(x, lines, box, size, shown) {
  const pitch = size * 1.75;
  const tall = Math.max(...lines.map((l) => [...l].length)) * size * 1.12;
  const right = box.left + (box.width + lines.length * pitch) / 2;
  const top = box.top + (box.height - tall) / 2;
  x.save();
  x.fillStyle = INK;
  x.font = `600 ${size}px ${MINCHO}`;
  x.textAlign = "center";
  x.textBaseline = "middle";
  let n = 0;
  lines.forEach((line, i) =>
    [...line].forEach((sign, j) => {
      const alpha = Math.min(1, Math.max(0, shown - n++));
      if (alpha <= 0) return;
      const stop = "、。，．".includes(sign);
      const small = SMALL.includes(sign);
      x.save();
      x.globalAlpha = alpha;
      x.translate(
        right - pitch / 2 - i * pitch + size * (stop ? 0.62 : small ? 0.08 : 0),
        top +
          size * 0.56 +
          j * size * 1.12 -
          size * (stop ? 0.58 : small ? 0.06 : 0),
      );
      if (TURNED.includes(sign)) x.rotate(Math.PI / 2);
      x.fillText(sign, 0, 0);
      x.restore();
    }),
  );
  x.restore();
}

window.start = async () => {
  const film = await (await fetch("/film.json")).json();
  const { layout, words, says, poses, areas, light, near } = film;
  const screen = document.getElementById("c").getContext("2d");
  const { width: W, height: H } = screen.canvas;
  const { panel, inset } = layout;
  const wide = Math.round(panel.width);
  const high = Math.round(panel.height);
  const place = painter(wide, high, PLACE);
  const drawing = await load("background");
  const placed = {
    pic: place.texture(drawing),
    mask: place.texture(maskFor(areas, wide >> 1, high >> 1)),
  };
  const unit = [wide / Math.max(wide, high), high / Math.max(wide, high)];

  const names = Object.keys(poses);
  const figure = names.length
    ? painter(
        Math.max(...names.map((n) => poses[n].width)),
        Math.max(...names.map((n) => poses[n].height)),
        PERSON,
      )
    : null;
  const sprites = {};
  for (const name of names)
    sprites[name] = figure.texture(await load(`pose-${name}`));

  let close = null;
  if (near) {
    const { width, height } = layout.closeUp.picture;
    // Up to twice the size on the page, so that fine strokes stay fine.
    const across = Math.min(1000, Math.round(width * 2));
    const paint = painter(across, Math.round((across * height) / width), NEAR);
    const drawn = [];
    for (let i = 0; i < near.panels; i++)
      drawn.push(paint.texture(await load(`near-${i}`)));
    const [pic, second = pic, third = pic] = drawn;
    close = (moment) =>
      paint.draw(
        { pic, says: second, rests: third },
        {
          t: 0,
          mouth: near.mouth ?? [0, 0, 0, 0],
          speak: moment.speaks,
          rest: moment.rests,
          breath: moment.breath,
        },
      );
  }
  const before = film.before ? await load("before") : null;
  const paper = paperSheet(W, H);
  await document.fonts.ready;

  // The small panel takes its ground colour from the upper half of the drawing.
  const tone = (() => {
    const x = context(1, 2);
    x.imageSmoothingQuality = "high";
    x.drawImage(drawing, 0, 0, 1, 2);
    const [r, g, b] = x.getImageData(0, 0, 1, 1).data;
    const pale = (v) => Math.round(v * 0.62 + 235 * 0.38);
    return `rgb(${[r, g, b].map(pale)})`;
  })();

  /** One drawing of the person with the feet at (cx, cy). */
  function person(x, name, moment, tall, cx, cy, lit) {
    const pose = poses[name];
    const k = tall / pose.tall;
    // Every pose is drawn into the same canvas, stretched over all of it.
    const layer = figure.draw(
      { pic: sprites[name] },
      {
        t: moment.time,
        size: [pose.width, pose.height],
        tint: lit ? light.tint : [1, 1, 1],
        rim: lit && light.rim ? light.rim : [0, 0, 0],
        side: lit ? light.side * 0.4 : 0,
        breath: moment.person.breath,
        soft: Math.max(0, Math.log2(1 / k) - 0.6),
      },
    );
    x.drawImage(
      layer,
      cx - pose.x * k,
      cy - pose.y * k,
      pose.width * k,
      pose.height * k,
    );
  }
  function shadow(x, name, moment) {
    const { tall, x: cx, y } = moment.person;
    const { lean, strength } = light.shadow;
    const cy = y - tall * 0.012;
    x.save();
    x.globalCompositeOperation = "multiply";
    if (strength > 0.02) {
      const pose = poses[name];
      const k = tall / pose.tall;
      const c = (shadow.x ??= context(
        figure.canvas.width,
        figure.canvas.height,
      ));
      c.globalCompositeOperation = "source-over";
      c.clearRect(0, 0, c.canvas.width, c.canvas.height);
      person(c, name, moment, pose.tall, pose.x, pose.y, false);
      c.globalCompositeOperation = "source-in";
      c.fillStyle = "#27304a";
      c.fillRect(0, 0, c.canvas.width, c.canvas.height);
      x.save();
      x.globalAlpha = strength;
      x.filter = `blur(${Math.max(1, tall * 0.008)}px)`;
      // Laid flat on the ground, away from the light.
      x.transform(1, 0, -lean, 0.3, cx, cy);
      x.drawImage(
        c.canvas,
        0,
        0,
        pose.width,
        pose.height,
        -pose.x * k,
        -pose.y * k,
        pose.width * k,
        pose.height * k,
      );
      x.restore();
    }
    // Where the feet touch the ground.
    x.globalAlpha = light.night ? 0.55 : 0.42;
    x.filter = `blur(${Math.max(1, tall * 0.012)}px)`;
    x.fillStyle = "#30303c";
    x.beginPath();
    x.ellipse(cx, cy, tall * 0.115, tall * 0.02, 0, 0, 7);
    x.fill();
    x.restore();
  }
  function lamps(x, time) {
    if (!areas.lamps.length) return;
    x.save();
    x.globalCompositeOperation = "screen";
    areas.lamps.forEach(([a, b, r], i) => {
      const [cx, cy, size] = [a * wide, b * high, Math.max(6, r * wide * 2.4)];
      const g = x.createRadialGradient(cx, cy, 0, cx, cy, size);
      g.addColorStop(0, "rgba(255,190,110,.6)");
      g.addColorStop(1, "rgba(255,150,60,0)");
      x.globalAlpha =
        0.4 +
        0.24 * Math.sin(time * 2.1 + i * 1.9) +
        0.1 * Math.sin(time * 7.3 + i * 4.1);
      x.fillStyle = g;
      x.fillRect(cx - size, cy - size, size * 2, size * 2);
    });
    x.restore();
  }
  const placeNow = (time) =>
    place.draw(placed, { t: time, night: light.night ? 1 : 0, unit });
  const scene = context(wide, high);
  function placeAndPerson(moment) {
    scene.setTransform(1, 0, 0, 1, 0, 0);
    scene.drawImage(placeNow(moment.time), 0, 0);
    lamps(scene, moment.time);
    const p = moment.person;
    if (p && figure) {
      const top = p.poses.at(-1).name;
      shadow(scene, top, moment);
      scene.save();
      scene.translate(p.x, p.y);
      scene.scale(1 - p.settle, 1 + p.settle);
      for (const { name, alpha } of p.poses) {
        scene.globalAlpha = alpha;
        person(scene, name, moment, p.tall, 0, 0, true);
      }
      scene.restore();
    }
    return scene.canvas;
  }
  /** The feet alone: the ground of the place passes under them, a little out of focus. */
  function feetNear(moment) {
    const { pose, x: cx, y, tall, ground: g } = moment.feet;
    scene.setTransform(1, 0, 0, 1, 0, 0);
    scene.save();
    scene.imageSmoothingQuality = "high";
    scene.filter = "blur(3px) saturate(0.92)";
    scene.drawImage(
      placeNow(moment.time),
      ...[g.left * wide, g.top * high, g.width * wide, g.height * high],
      // Beyond the edges, where the blur would let the paper through.
      ...[-8, -8, wide + 16, high + 16],
    );
    scene.filter = `blur(${tall * 0.007}px)`;
    scene.globalCompositeOperation = "multiply";
    scene.globalAlpha = 0.5;
    scene.fillStyle = "#3a3a4a";
    scene.beginPath();
    scene.ellipse(
      ...[cx + tall * 0.013, y - tall * 0.019],
      ...[tall * 0.128, tall * 0.0145, 0, 0, 7],
    );
    scene.fill();
    scene.restore();
    scene.save();
    scene.imageSmoothingQuality = "high";
    person(scene, pose, moment, tall, cx, y, true);
    scene.restore();
    return scene.canvas;
  }
  function flash(x, strength) {
    if (strength < 0.01) return;
    x.save();
    x.globalAlpha = strength;
    x.fillStyle = "#fffdf4";
    x.fillRect(panel.left, panel.top, panel.width, panel.height);
    x.restore();
  }
  const frame = (x, box, line) => {
    x.strokeStyle = INK;
    x.lineWidth = line;
    x.strokeRect(box.left, box.top, box.width, box.height);
  };
  function insetPanel(x, moment) {
    const { shown } = moment.inset;
    if (shown <= 0 || !moment.person) return;
    const { left, top, width, height } = inset;
    const now = { ...inset, width: width * shown };
    x.save();
    x.beginPath();
    x.rect(now.left, now.top, now.width, now.height);
    x.clip();
    x.fillStyle = tone;
    x.fillRect(left, top, width, height);
    // Hand-drawn hatching that is redrawn a few times a second.
    x.save();
    x.globalAlpha = 0.14;
    x.strokeStyle = "#fff";
    x.lineWidth = 2;
    const boil = Math.floor(moment.time * 6) % 3;
    for (let i = -height; i < width; i += 11) {
      const j = ((((i * 7919 + boil * 13) % 9) + 9) % 9) - 4;
      x.beginPath();
      x.moveTo(left + i + j, top + height);
      x.lineTo(left + i + height * 0.8 + j, top);
      x.stroke();
    }
    x.restore();
    const pose = moment.person.poses.at(-1).name;
    const tall = height * 3.4;
    const feet = top + height * 0.16 + tall;
    person(x, pose, moment, tall, left + width / 2, feet, false);
    x.restore();
    frame(x, now, 5);
  }
  /** The mouth fills the panel. */
  function mouthNear(x, moment) {
    const { box, picture: p, tail } = layout.closeUp;
    const { closer } = moment.closeUp;
    x.save();
    x.beginPath();
    x.rect(box.left, box.top, box.width, box.height);
    x.clip();
    x.translate(tail[0], tail[1]);
    x.scale(closer, closer);
    x.translate(-tail[0], -tail[1]);
    x.imageSmoothingQuality = "high";
    x.drawImage(close(moment.closeUp), p.left, p.top, p.width, p.height);
    x.restore();
  }
  /** The whole near picture slides in beside the place. */
  function nearPanel(x, moment) {
    const { box } = layout.closeUp;
    x.save();
    x.translate((1 - moment.closeUp.shown) * (W - box.left + 60), 0);
    x.save();
    x.shadowColor = "rgba(20,16,12,.45)";
    x.shadowBlur = 26;
    x.shadowOffsetY = 8;
    x.fillStyle = INK;
    x.fillRect(box.left, box.top, box.width, box.height);
    x.restore();
    x.imageSmoothingQuality = "high";
    x.drawImage(
      close(moment.closeUp),
      box.left,
      box.top,
      box.width,
      box.height,
    );
    frame(x, box, 6);
    x.restore();
  }
  function speech(x, moment) {
    const { balloon, letters } = moment.closeUp;
    const { balloon: b, size, tail } = layout.closeUp;
    if (balloon <= 0) return;
    const [cx, cy] = [b.left + b.width / 2, b.top + b.height / 2];
    const [w, h] = [b.width / 2, b.height / 2];
    const [tx, ty] = [tail[0] - cx, tail[1] - cy];
    const angle = Math.atan2(ty / h, tx / w);
    x.save();
    x.translate(cx, cy);
    x.scale(balloon, balloon);
    x.fillStyle = "#fffdf8";
    x.strokeStyle = INK;
    x.lineWidth = 5;
    x.lineJoin = "round";
    x.beginPath();
    x.ellipse(0, 0, w, h, 0, angle + 0.13, angle - 0.13 + Math.PI * 2);
    x.lineTo(tx, ty);
    x.closePath();
    x.fill();
    x.stroke();
    x.restore();
    vertical(x, says, b, size, letters);
  }
  function sheet(x, moment) {
    const seen = close && moment.closeUp?.shown > 0;
    x.drawImage(paper, 0, 0);
    if (seen && near.alone) mouthNear(x, moment);
    else
      x.drawImage(
        moment.feet && figure ? feetNear(moment) : placeAndPerson(moment),
        panel.left,
        panel.top,
        panel.width,
        panel.height,
      );
    flash(x, moment.flash);
    frame(x, panel, 5);
    if (moment.inset) insetPanel(x, moment);
    if (layout.words)
      vertical(x, words, layout.words, layout.words.size, moment.words);
    if (seen && !near.alone) nearPanel(x, moment);
    if (seen) speech(x, moment);
  }
  const next = context(W, H);
  window.shoot = async (moment, url) => {
    if (before && moment.turned < 1) {
      sheet(next, moment);
      screen.drawImage(before, 0, 0, W, H);
      screen.fillStyle = `rgba(20,16,12,${0.22 * moment.turned})`;
      screen.fillRect(0, 0, W, H);
      screen.save();
      screen.shadowColor = "rgba(20,16,12,.5)";
      screen.shadowBlur = 40;
      screen.drawImage(next.canvas, -W * (1 - moment.turned), 0);
      screen.restore();
    } else sheet(screen, moment);
    const blob = await new Promise((done) =>
      screen.canvas.toBlob(done, "image/jpeg", 0.96),
    );
    await fetch(url, { method: "POST", body: blob });
  };
};
