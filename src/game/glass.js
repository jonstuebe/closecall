// The renderer: a mesh gradient drawn very small, then one WebGL2 pass behind the page that stretches it over the
// background and draws the Photo in the lens, the rim and handle, and a pane of glass under every control.
// Text stays in the DOM on top.
//
// The Photo is only ever sampled inside the crop the Lens hands over, so no bend, ripple or bulge can show
// more than the current zoom does. Colours are squared on the way in and rooted on the way out.
import { calm, clamp, late } from './motion.js';

const BOXES = 26, RIPPLES = 5;
const REST = 60_000; // with nobody touching anything for this long, the mesh drifts to a stop
const MESH = [48, 96]; // it holds nothing sharper than this, and costs next to nothing to redraw

/** A 3x3 mesh of colours whose points wander; between them the colours blend by distance. */
const MESH_FRAG = `#version 300 es
precision highp float;
out vec4 color;
uniform vec2 uPoint[9]; uniform vec3 uInk[9];
void main() {
  vec2 p = gl_FragCoord.xy / vec2(${MESH[0]}., ${MESH[1]}.);
  vec3 sum = vec3(0); float all = 0.;
  for (int i = 0; i < 9; i++) { vec2 d = p - uPoint[i]; float w = exp(-dot(d, d) * 6.5); sum += uInk[i] * w; all += w; }
  color = vec4(sqrt(sum / all), 1);
}`;

const FRAG = `#version 300 es
precision highp float;
out vec4 color;
uniform vec2 uSize; uniform float uDpr;
uniform sampler2D uPhoto, uMesh;
uniform vec4 uPaper; // the flat colour behind the page, and where its bottom edge is (0: no fade)
uniform vec4 uLit; // the liquid that marks the current step
uniform float uDay, uMelt, uBulge, uHeat, uFrost, uGlow, uSheen;
uniform vec4 uLens;   // centre, half width, half height
uniform vec4 uCrop;   // the visible square, in photo uv
uniform vec4 uHandle; // angle, length, half width, shown
uniform vec2 uLight;
uniform vec4 uRip[${RIPPLES}]; // centre, age in s, strength
uniform vec4 uBlob;     // the liquid in the zoom ladder
uniform vec4 uSend, uAccent; // the button inside the field, and its colour
uniform int uCount, uDrop; // panes, and which one is the drop in flight
uniform float uLod;
uniform vec4 uBox[${BOXES}], uFill[${BOXES}];
uniform vec2 uForm[${BOXES}]; // corner radius, goo
const float RIM = 9.;

float box(vec2 p, vec2 h, float r) { r = min(r, min(h.x, h.y)); vec2 q = abs(p) - h + r; return min(max(q.x, q.y), 0.) + length(max(q, 0.)) - r; }
float join(float a, float b, float k) { float h = clamp(.5 + .5 * (a - b) / k, 0., 1.); return mix(a, b, h) - k * h * (1. - h); }

vec2 ripple(vec2 p) {
  vec2 sum = vec2(0);
  for (int i = 0; i < ${RIPPLES}; i++) {
    vec4 r = uRip[i];
    if (r.w == 0.) continue;
    vec2 d = p - r.xy; float l = length(d) + .001, front = r.z * 620., x = (l - front) / 46.;
    sum += d / l * sin(x * 3.1) * exp(-x * x) * r.w * exp(-r.z * 2.3);
  }
  return sum;
}

vec3 lin(vec3 c) { return c * c; }

/** The background. Ripples bend it, and catch a little light as they pass. */
vec3 table(vec2 p) {
  vec2 r = ripple(p);
  vec3 c = lin(texture(uMesh, (p + r * 5.) / uSize).rgb) * (1. + dot(r, uLight) * .012);
  // On a phone the mesh melts into the browser's own bars instead of stopping at them.
  if (uPaper.w > 0.) c = mix(uPaper.rgb, c, smoothstep(0., 90., p.y) * smoothstep(0., 90., uPaper.w - p.y));
  return c;
}

/** Distance from the middle to the lens's edge along u, for a square of half width 1 with corners of radius r. */
float edge(vec2 u, float r) {
  u = abs(u); if (u.y > u.x) u = u.yx;
  if (u.y / u.x <= 1. - r) return 1. / u.x;
  float c = (u.x + u.y) * (1. - r);
  return c + sqrt(max(c * c - 2. * (1. - r) * (1. - r) + r * r, 0.));
}
vec3 photoAt(vec2 s) {
  vec2 uv = uCrop.xy + (clamp(s, -1., 1.) * .5 + .5) * uCrop.zw;
  return lin(textureLod(uPhoto, uv, uLod + uFrost * 5.5).rgb);
}
/** The whole visible square, seen through a round lens: true in the middle, its corners squeezed into the rim. */
vec3 photo(vec2 p) {
  vec2 h = uLens.zw - RIM * (1. - uMelt) + 1.;
  vec2 q = (p + ripple(p) - uLens.xy) / h;
  float l = length(q) + 1e-4; vec2 u = q / l;
  float b = edge(u, mix(1., 20. / h.x, uMelt)), sq = 1. / max(abs(u.x), abs(u.y)), t = min(l / b, 1.);
  float hold = (.05 * (1. - uMelt) + uBulge) * (1. - t * t);
  float t3 = t * t * t, s = t * b * (1. - hold) + (sq - b) * t3 * t3;
  float split = (1. - uMelt) * .012 * t3 * t3 + abs(uBulge) * .035 * t;
  if (split < .001) return photoAt(u * s);
  return vec3(photoAt(u * s * (1. - split)).r, photoAt(u * s).g, photoAt(u * min(s * (1. + split), sq)).b);
}
float lens(vec2 p) { float m = min(uLens.z, uLens.w); return box((p - uLens.xy) * m / uLens.zw, vec2(m), mix(m, 20., uMelt)); }

vec3 under(vec2 p) { return lens(p) < -RIM * (1. - uMelt) ? photo(p) : table(p); }

vec2 slope(float d) { vec2 g = vec2(dFdx(d), -dFdy(d)); return g / max(length(g), 1e-5); }

/** One piece of glass: bends what lies under it at the edge, splits its colours, and catches the light. */
vec3 glass(vec2 p, float d, vec2 n, float w, vec4 fill, float bend) {
  float e = 1. - clamp(-d / w, 0., 1.), curve = e * e;
  vec2 o = -n * curve * bend;
  vec3 c = e > .02 ? vec3(under(p + o * .84).r, under(p + o).g, under(p + o * 1.16).b) : under(p);
  c = mix(c, fill.rgb, fill.a);
  float facing = dot(n, uLight);
  c += (.012 + .05 * max(facing, 0.) * curve) * (1. - fill.a * .6);
  float line = smoothstep(1.7, .5, -d) * smoothstep(-.4, .5, -d);
  c += line * (.07 + .5 * pow(abs(facing), 2.)) * (facing > 0. ? 1. : .6);
  c += pow(max(facing, 0.), 5.) * smoothstep(.45, .8, e) * smoothstep(1., .85, e) * .12;
  // On a light page highlights have nowhere to go, so the edge is also drawn by the shade the glass gathers.
  c *= 1. - uDay * (1. - fill.a * .5) * (.1 * curve * (.6 - .4 * facing) + .16 * line * (.6 - .4 * facing));
  return c;
}

void main() {
  vec2 p = vec2(gl_FragCoord.x, uSize.y * uDpr - gl_FragCoord.y) / uDpr;
  // Panes and drops, flowing together where they touch.
  float d = 1e4, shade = 1e4, drop = 1e4; vec4 fill = vec4(0);
  for (int i = 0; i < uCount; i++) {
    vec2 q = p - uBox[i].xy;
    float b = box(q, uBox[i].zw, uForm[i].x), k = max(uForm[i].y, .01), h = clamp(.5 + .5 * (d - b) / k, 0., 1.);
    d = mix(d, b, h) - k * h * (1. - h); fill = mix(fill, uFill[i], h);
    if (i == uDrop) drop = b;
    shade = min(shade, box(q - vec2(0, 7), uBox[i].zw, uForm[i].x));
  }
  float dl = lens(p);
  // The rim and handle are one piece; a drop near the rim pulls it outward.
  vec2 a = vec2(cos(uHandle.x), sin(uHandle.x)), hp = p - uLens.xy; float along = dot(hp, a), across = dot(hp, vec2(-a.y, a.x));
  float start = uLens.z + 5., swell = 1. + .16 * smoothstep(0., 1., (along - start) / max(uHandle.y, 1.));
  float grip = box(vec2(along - start - uHandle.y * .5, across), vec2(uHandle.y * .5 + 4., uHandle.z * swell), 40.);
  float ring = max(dl, -dl - RIM);
  float df = uHandle.w > .01 ? join(ring, grip + (1. - uHandle.w) * 60., 20.) : ring;
  df = min(df, max(join(dl, drop, 30.), -dl - RIM));
  vec2 n = slope(d), nf = slope(df);
  float aa = .75;

  vec3 c = table(p);
  float dark = max(exp(-max(lens(p - vec2(0, 16)), 0.) / 26.), .4 * exp(-max(shade, 0.) / 12.));
  c *= 1. - mix(.5, .2, uDay) * dark;
  float inner = RIM * (1. - uMelt);
  if (dl < -inner + aa) {
    vec3 ph = photo(p);
    float rimShade = smoothstep(16., 0., -dl - inner) * (1. - uMelt);
    ph *= 1. - .16 * rimShade;
    vec2 q = hp / uLens.zw;
    ph += (1. - uMelt) * .2 * smoothstep(.80, .9, length(q)) * smoothstep(.975, .9, length(q)) * pow(max(dot(normalize(q), uLight), 0.), 9.);
    c = mix(c, ph, smoothstep(aa, -aa, dl + inner));
  }
  if (df < aa && uMelt < .995) {
    vec4 tint = vec4(mix(vec3(1.), vec3(1., .06, .03), uHeat), mix(.1, .3, uDay) + .22 * uHeat);
    vec3 g = glass(p, df, nf, mix(RIM * .5, uHandle.z, smoothstep(2., 20., dl)), tint, 15.);
    float turn = dot(normalize(hp), vec2(cos(uSheen), sin(uSheen)));
    g = mix(g, vec3(.12, .78, .28), uDay * clamp(uGlow, 0., 1.) * .8);
    g += uGlow * (vec3(.55, 1., .45) * .4 * (1. - uDay) + pow(max(turn, 0.), 14.) * 2.2);
    c = mix(c, g, smoothstep(aa, -aa, df) * (1. - uMelt));
  }
  if (d < aa) c = mix(c, glass(p, d, n, 12., fill, 20.), smoothstep(aa, -aa, d));
  if (uBlob.z > 0.) {
    float b = box(p - uBlob.xy, uBlob.zw, 40.);
    c *= 1. - .14 * exp(-max(b, 0.) / 6.) * step(d, 0.);
    if (b < aa) c = mix(c, glass(p, b, slope(b), 9., uLit, 8.), smoothstep(aa, -aa, b));
  }
  if (uSend.z > .5) {
    float b = box(p - uSend.xy, uSend.zw, 40.);
    if (b < aa) c = mix(c, glass(p, b, slope(b), 7., uAccent, 6.), smoothstep(aa, -aa, b));
  }
  // Grain finer than one shade, so the slow gradients never band.
  float grain = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5;
  color = vec4(sqrt(clamp(c, 0., 1.)) + grain / 255., 1.);
}`;
const VERT = `#version 300 es
void main() { gl_Position = vec4(vec2(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1.), 0., 1.); }`;

function link(gl, frag) {
  const program = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, frag]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { console.error(gl.getShaderInfoLog(s)); return null; }
    gl.attachShader(program, s);
  }
  gl.linkProgram(program);
  return program;
}
function places(gl, program) {
  const at = {};
  for (let i = 0, n = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS); i < n; i++) {
    const { name } = gl.getActiveUniform(program, i);
    at[name.replace('[0]', '')] = gl.getUniformLocation(program, name);
  }
  return at;
}

export class Glass {
  /** Null when the browser has no WebGL2; the Photo's own element then stays on show. */
  static on(canvas) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'high-performance' });
    if (!gl) return null;
    const glass = new Glass(canvas, gl);
    if (glass.program) return glass;
    glass.dead = true; // or it would come to life, with nothing to draw, if its context were given back
    return null;
  }
  constructor(canvas, gl) {
    Object.assign(this, { canvas, gl, ripples: [], until: 0, raf: 0, last: 0, drawn: 0, lost: false, owed: false, touched: performance.now(), pace: 1, gone: new AbortController() });
    canvas.addEventListener('webglcontextlost', (e) => {
      if (this.dead) return;
      e.preventDefault(); // or it never comes back
      this.lost = true;
      this.lostTo?.(true);
    });
    canvas.addEventListener('webglcontextrestored', () => {
      if (this.dead) return;
      this.setup();
      if (!this.program) return;
      if (this.img) this.load(this.img);
      this.lost = false;
      this.lostTo?.(false);
    });
    this.setup();
  }
  /** Everything that lives on the graphics chip, and has to be made again if the context is lost. */
  setup() {
    const { gl } = this, program = link(gl, FRAG), mesh = link(gl, MESH_FRAG);
    this.program = program && mesh ? program : null;
    this.mesh = mesh;
    if (!this.program) return;
    this.at = places(gl, program); this.meshAt = places(gl, mesh);
    gl.useProgram(program);
    this.meshTexture = this.texture(1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, ...MESH, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    this.small = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.small);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.meshTexture, 0);
    this.texture(0);
    gl.uniform1i(this.at.uPhoto, 0); gl.uniform1i(this.at.uMesh, 1);
    gl.disable(gl.DITHER);
  }
  /** From here on, `scene(dt)` is asked what to draw. */
  start(scene) {
    this.scene = scene;
    late.draw = (now) => this.render(now);
    for (const type of ['pointermove', 'pointerdown', 'keydown', 'wheel', 'scroll', 'focus', 'close']) addEventListener(type, () => this.stir(), { capture: true, passive: true, signal: this.gone.signal });
  }
  texture(unit) {
    const { gl } = this, t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([40, 44, 54, 255]));
    for (const w of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, w, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    return t;
  }
  load(img) {
    const { gl } = this;
    this.img = img;
    gl.activeTexture(gl.TEXTURE0);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  }
  ripple(x, y, strength) {
    if (calm.matches) return;
    this.ripples = [...this.ripples, { x, y, strength, age: 0 }].slice(-RIPPLES);
    this.wake(1800);
  }
  /** Draws every frame for the next `ms`. After that only the mesh is moving, and it gets half the frames. */
  wake(ms = 200) {
    this.until = Math.max(this.until, performance.now() + ms);
    this.owed = true;
    this.ask();
  }
  /** Someone's there: the mesh sets off again if it had stopped. */
  stir() {
    this.touched = performance.now();
    this.ask();
  }
  ask() {
    if (this.raf || this.dead) return;
    this.last = performance.now();
    this.raf = requestAnimationFrame((t) => this.frame(t));
  }
  /** Whether the mesh should be drifting: not behind a dialog, and not in front of an empty chair. */
  watched(now) { return now - this.touched < REST && !document.querySelector('dialog[open]'); }
  frame(now) {
    this.raf = 0;
    if (this.dead) return;
    const live = now < this.until, drifting = !calm.matches && (this.pace > 0 || this.watched(now));
    if (live || drifting) this.raf = requestAnimationFrame((t) => this.frame(t));
    else if (!this.owed) return;
    if (late.due || (!live && now - this.drawn < 30)) return; // when something's moving, motion.js calls render() itself
    this.render(now);
  }
  render(now) {
    if (this.dead || this.lost || now === this.drawn) return;
    this.drawn = now;
    const dt = clamp((now - this.last) / 1000, 0, 0.05);
    this.last = now;
    this.owed = false;
    this.pace = clamp(this.pace + (this.watched(now) ? dt : -dt / 2), 0, 1); // a second to get going, two to settle
    for (const r of this.ripples) r.age += dt;
    this.ripples = this.ripples.filter((r) => r.age < 1.8);
    const s = this.scene(dt);
    if (s) this.draw(s);
  }
  draw(s) {
    const { gl, canvas, at } = this;
    // Fewer pixels on very large pages: only the glass softens, the type is the page's own.
    const dpr = Math.min(devicePixelRatio, 2, Math.sqrt(3.2e6 / (s.w * s.h)));
    const W = Math.round(s.w * dpr), H = Math.round(s.h * dpr);
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    gl.useProgram(this.mesh);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.small); gl.viewport(0, 0, ...MESH);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, null); // it can't be read while it's drawn to
    gl.uniform2fv(this.meshAt.uPoint, s.mesh.points); gl.uniform3fv(this.meshAt.uInk, s.mesh.inks);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindTexture(gl.TEXTURE_2D, this.meshTexture);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H);
    gl.useProgram(this.program);
    gl.uniform2f(at.uSize, s.w, s.h); gl.uniform1f(at.uDpr, H / s.h);
    for (const [name, v] of Object.entries(s.floats)) gl.uniform1f(at[name], v);
    gl.uniform4fv(at.uPaper, s.paper); gl.uniform4fv(at.uLit, s.lit); gl.uniform4fv(at.uSend, s.send); gl.uniform4fv(at.uAccent, s.accent);
    gl.uniform4fv(at.uLens, s.lens); gl.uniform4fv(at.uCrop, s.crop); gl.uniform4fv(at.uHandle, s.handle); gl.uniform2fv(at.uLight, s.light); gl.uniform4fv(at.uBlob, s.blob);
    const rip = new Float32Array(RIPPLES * 4);
    this.ripples.forEach((r, i) => rip.set([r.x, r.y, r.age, r.strength], i * 4));
    gl.uniform4fv(at.uRip, rip);
    const n = Math.min(BOXES, s.boxes.length), box = new Float32Array(BOXES * 4), fill = new Float32Array(BOXES * 4), form = new Float32Array(BOXES * 2);
    for (let i = 0; i < n; i++) { const b = s.boxes[i]; box.set([b.x + b.w / 2, b.y + b.h / 2, b.w / 2, b.h / 2], i * 4); fill.set(b.fill, i * 4); form.set([b.r, b.goo ?? 0], i * 2); }
    gl.uniform1i(at.uCount, n); gl.uniform1i(at.uDrop, s.drop ? n - 1 : -1);
    gl.uniform1f(at.uLod, Math.max(0, Math.log2((s.crop[2] * (this.img?.naturalWidth ?? 1)) / (2 * s.lens[2] * dpr)))); gl.uniform4fv(at.uBox, box); gl.uniform4fv(at.uFill, fill); gl.uniform2fv(at.uForm, form);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  stop() { this.dead = true; this.gone.abort(); late.draw = null; cancelAnimationFrame(this.raf); this.gl.getExtension('WEBGL_lose_context')?.loseContext(); }
}
