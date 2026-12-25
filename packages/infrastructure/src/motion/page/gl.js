// Small deterministic WebGL2 helper. Every frame depends only on the time passed in.
const VERTEX = `#version 300 es
out vec2 uv;
void main(){ vec2 p = vec2((gl_VertexID<<1)&2, gl_VertexID&2); uv = vec2(p.x, 1.0-p.y); gl_Position = vec4(p*2.0-1.0, 0.0, 1.0); }`;

export const libraryFor = (w, h) => `#version 300 es
precision highp float; precision highp int; in vec2 uv; out vec4 o;
uniform float t; const vec2 RES = vec2(${w}.0, ${h}.0);
float h1(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(h1(i),h1(i+vec2(1,0)),f.x), mix(h1(i+vec2(0,1)),h1(i+vec2(1,1)),f.x), f.y); }
float fbm(vec2 p){ float a=0.5, s=0.0; for(int i=0;i<5;i++){ s+=a*vn(p); p=p*2.03+vec2(17.1,9.2); a*=0.5; } return s; }
float lum(vec3 c){ return dot(c, vec3(0.299,0.587,0.114)); }
float sat1(float x){ return clamp(x,0.0,1.0); }
float ss(float a,float b,float x){ return smoothstep(a,b,x); }
float bump(float x,float c,float w){ float d=(x-c)/w; return exp(-d*d); }
float seg(float a,float b){ return clamp((t-a)/(b-a),0.0,1.0); }
float ease(float x){ x=sat1(x); return x*x*(3.0-2.0*x); }
float easeOut(float x){ x=1.0-sat1(x); return 1.0-x*x*x; }
mat2 rot(float a){ float c=cos(a), s=sin(a); return mat2(c,s,-s,c); }
float grain(vec2 px){ return vn(px*0.9)*0.5+vn(px*0.37+31.0)*0.5; }
vec3 pic(sampler2D s, vec2 px){ return texture(s, px/RES).rgb; }
vec3 picSoft(sampler2D s, vec2 px, float level){ return textureLod(s, px/RES, level).rgb; }
vec3 before(sampler2D s, vec2 px){ return texture(s, vec2(px.x/RES.x, 1.0-px.y/RES.y)).rgb; }
float inArea(sampler2D s, vec2 px){ return texture(s, px/RES).r; }
float spread(sampler2D s, vec2 px){ return texture(s, px/RES).r; }
float painted(sampler2D m, vec2 px, float soft){ vec2 f=px-0.5; ivec2 i=ivec2(floor(f)); f=fract(f); float a[4]; for(int k=0;k<4;k++){ ivec2 q=clamp(i+ivec2(k&1,k>>1), ivec2(0), ivec2(RES)-1); a[k]=ss(0.0,soft,t-texelFetch(m,q,0).r); } return mix(mix(a[0],a[1],f.x),mix(a[2],a[3],f.x),f.y); }
vec2 strokeAt(sampler2D m, vec2 px){ vec2 v=texelFetch(m,clamp(ivec2(px),ivec2(0),ivec2(RES)-1),0).rg; return vec2(max(0.0,t-v.x),v.y); }
vec2 joint(vec2 p, vec2 pivot, vec2 tip, float radius, float a){ vec2 ab=tip-pivot; float s=clamp(dot(p-pivot,ab)/dot(ab,ab),0.0,1.15); float d=length(p-pivot-ab*s); float k=ss(radius,radius*0.35,d)*ss(0.0,0.35,s); return pivot+rot(-a*k)*(p-pivot); }
vec3 flow(sampler2D s, vec2 px, vec2 dir, float amp, float rate){ float a=fract(t*rate), b=fract(t*rate+0.5); return mix(pic(s,px-dir*(a-0.5)*amp), pic(s,px-dir*(b-0.5)*amp), abs(a*2.0-1.0)); }
float maple(vec2 p){ float d=1e3; for(int i=0;i<7;i++){ float k=float(i)-3.0, a=k*0.80, L=abs(k)<0.5?1.0:abs(k)<1.5?0.92:abs(k)<2.5?0.70:0.40; vec2 q=rot(a)*p; float s=-q.y/L; float w=0.17*sqrt(sat1(s*2.2))*(1.0-s)*1.55*L; d=min(d, max(abs(q.x)-w, max(-s*L, (s-1.0)*L))); } float stem=max(abs(p.x+0.05*sin(p.y*4.0))-0.018, max(-p.y, p.y-0.55)); return min(d, stem); }
vec3 follow(vec4 k[64], int n, float time){ int i=0; for(int j=1;j<n-1;j++) if(time>k[j].x) i=j; vec4 a=k[max(i-1,0)], b=k[i], c=k[min(i+1,n-1)], d=k[min(i+2,n-1)]; float u=clamp((time-b.x)/(c.x-b.x),0.0,1.0); return 0.5*(2.0*b.yzw+(c.yzw-a.yzw)*u+(2.0*a.yzw-5.0*b.yzw+4.0*c.yzw-d.yzw)*u*u+(3.0*b.yzw-a.yzw-3.0*c.yzw+d.yzw)*u*u*u); }
`;

export function makeGL(canvas) {
  const W = canvas.width;
  const H = canvas.height;
  const gl = canvas.getContext("webgl2", {
    antialias: false,
    preserveDrawingBuffer: true,
    alpha: false,
  });
  if (!gl) throw new Error("WebGL2 is not available in this Chrome.");
  gl.getExtension("EXT_color_buffer_float");
  gl.getExtension("OES_texture_float_linear");
  const aniso = gl.getExtension("EXT_texture_filter_anisotropic");
  gl.bindVertexArray(gl.createVertexArray());

  const shader = (type, source) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, source);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS))
      throw new Error(gl.getShaderInfoLog(s) ?? "The shader did not compile.");
    return s;
  };
  const program = (source) => {
    const p = gl.createProgram();
    gl.attachShader(p, shader(gl.VERTEX_SHADER, VERTEX));
    gl.attachShader(p, shader(gl.FRAGMENT_SHADER, source));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS))
      throw new Error(gl.getProgramInfoLog(p) ?? "The shader did not link.");
    const uniforms = {};
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) {
      const a = gl.getActiveUniform(p, i);
      uniforms[a.name.replace("[0]", "")] = {
        location: gl.getUniformLocation(p, a.name),
        type: a.type,
      };
    }
    return { p, uniforms };
  };
  const clampEdges = () => {
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
      gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
  };
  const texture = (source) => {
    const x = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, x);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA8,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      source,
    );
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(
      gl.TEXTURE_2D,
      gl.TEXTURE_MIN_FILTER,
      gl.LINEAR_MIPMAP_LINEAR,
    );
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    clampEdges();
    if (aniso)
      gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8);
    return x;
  };
  const floatMap = ({ data, w, h, channels, linear }) => {
    const x = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, x);
    const [internal, format] =
      channels === 1 ? [gl.R32F, gl.RED] : [gl.RG32F, gl.RG];
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, gl.FLOAT, data);
    const mode = linear ? gl.LINEAR : gl.NEAREST;
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
      gl.texParameteri(gl.TEXTURE_2D, k, mode);
    clampEdges();
    return x;
  };
  const target = () => {
    const x = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, x);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA16F,
      W,
      H,
      0,
      gl.RGBA,
      gl.HALF_FLOAT,
      null,
    );
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
      gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
    clampEdges();
    const f = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      x,
      0,
    );
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { texture: x, frame: f };
  };
  const clear = (to) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, to.frame);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
  };
  /** textures: name -> texture; values: name -> number | number[] (vec4 arrays are flat). */
  const draw = (prog, textures, values, to = null) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, to ? to.frame : null);
    gl.viewport(0, 0, W, H);
    gl.useProgram(prog.p);
    let unit = 0;
    for (const [name, u] of Object.entries(prog.uniforms)) {
      if (u.type === gl.SAMPLER_2D) {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, textures[name]);
        gl.uniform1i(u.location, unit++);
      } else if (u.type === gl.FLOAT) gl.uniform1f(u.location, values[name]);
      else if (u.type === gl.FLOAT_VEC4)
        gl.uniform4fv(u.location, values[name]);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  return { gl, program, texture, floatMap, target, clear, draw };
}
