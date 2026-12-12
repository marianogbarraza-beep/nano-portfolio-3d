/* main.js — escena 3D + interfaz. El contenido (proyectos, textos, links) está en data.js. */
const THREE = window.THREE;

const P = window.NANO.projects;
const N = P.length;
const ES = window.NANO_ES || {}; let LANG = 'en';
try { if (localStorage.getItem('nano.lang') === 'es') LANG = 'es'; } catch (_) {}
const tx = s => (LANG === 'es' && ES[s]) || s;          // the same line in Spanish, when there is one
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const PAPER = 0xf1eee6, INK = 0x121216;

/* ---------- renderer / scene ---------- */
const canvas = $('#gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setClearColor(PAPER);
const scene = new THREE.Scene();
scene.fog = new THREE.Fog(PAPER, 9, 30);
const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 80);
const FOV_T = Math.tan(THREE.MathUtils.degToRad(22.5));
let camZ = 10.5, aspect = 1;
scene.add(new THREE.HemisphereLight(0xffffff, 0xb9ae93, 2.2));
const sun = new THREE.DirectionalLight(0xffffff, 2.4); sun.position.set(3, 6, 7); scene.add(sun);

/* ---------- post: mouse trail (drags the image), blur, grain ---------- */
const post = (() => {
  const HF = THREE.HalfFloatType;
  const rt = new THREE.WebGLRenderTarget(2, 2, { type: HF, samples: 4 });
  const mk = () => new THREE.WebGLRenderTarget(256, 256, { type: HF, depthBuffer: false });
  let a = mk(), b = mk();
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), sc = new THREE.Scene();
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); quad.frustumCulled = false; sc.add(quad);
  const vs = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }';
  const sim = new THREE.ShaderMaterial({
    depthTest: false, vertexShader: vs,
    uniforms: { tPrev: { value: null }, uMouse: { value: new THREE.Vector2(0.5, 0.5) }, uVel: { value: new THREE.Vector2() }, uMe: { value: new THREE.Vector2(0.5, 0.5) }, uMeVel: { value: new THREE.Vector2() }, uAspect: { value: 1 } },
    fragmentShader: `varying vec2 vUv; uniform sampler2D tPrev; uniform vec2 uMouse, uVel, uMe, uMeVel; uniform float uAspect;
      void main(){
        float px = 1. / 256.;
        vec2 q = vUv - texture2D(tPrev, vUv).xy * .014;          // the smoke carries itself along
        vec3 p = texture2D(tPrev, q).xyz * .4 + .15 * (texture2D(tPrev, q + vec2(px, 0.)).xyz + texture2D(tPrev, q - vec2(px, 0.)).xyz + texture2D(tPrev, q + vec2(0., px)).xyz + texture2D(tPrev, q - vec2(0., px)).xyz);
        vec2 d = vUv - uMouse; d.x *= uAspect;
        float g = exp(-dot(d, d) / .0065);
        vec2 d2 = vUv - uMe; d2.x *= uAspect; d2.y *= .3;          // a tall splat the size of my body: turning me leaves a wake too
        float g2 = exp(-dot(d2, d2) / .0045);
        vec2 v = p.xy * .968 + uVel * g + uMeVel * g2;
        float l = length(v); if (l > 1.) v /= l;
        gl_FragColor = vec4(v, min(p.z * .976 + length(uVel) * g * 1.1 + length(uMeVel) * g2 * .8, 1.1), 1.);   // z = ink left behind
      }`,
  });
  // bloom (dark mode): bright pass at quarter size, then two rounds of separable blur
  const mkB = () => new THREE.WebGLRenderTarget(2, 2, { type: HF, depthBuffer: false });
  const b1 = mkB(), b2 = mkB();
  const bright = new THREE.ShaderMaterial({
    depthTest: false, vertexShader: vs, uniforms: { t: { value: rt.texture }, uPx: { value: new THREE.Vector2() } },
    fragmentShader: `varying vec2 vUv; uniform sampler2D t; uniform vec2 uPx;
      void main(){
        vec3 c = .25 * (texture2D(t, vUv + uPx * vec2(1., 1.)).rgb + texture2D(t, vUv + uPx * vec2(-1., 1.)).rgb + texture2D(t, vUv + uPx * vec2(1., -1.)).rgb + texture2D(t, vUv + uPx * vec2(-1., -1.)).rgb);
        float l = max(c.r, max(c.g, c.b));
        gl_FragColor = vec4(c * smoothstep(.42, 1.05, l), 1.);
      }`,
  });
  const blurM = new THREE.ShaderMaterial({
    depthTest: false, vertexShader: vs, uniforms: { t: { value: null }, uDir: { value: new THREE.Vector2() } },
    fragmentShader: `varying vec2 vUv; uniform sampler2D t; uniform vec2 uDir;
      void main(){
        vec3 c = texture2D(t, vUv).rgb * .227;
        c += (texture2D(t, vUv + uDir).rgb + texture2D(t, vUv - uDir).rgb) * .194;
        c += (texture2D(t, vUv + uDir * 2.).rgb + texture2D(t, vUv - uDir * 2.).rgb) * .121;
        c += (texture2D(t, vUv + uDir * 3.).rgb + texture2D(t, vUv - uDir * 3.).rgb) * .054;
        c += (texture2D(t, vUv + uDir * 4.).rgb + texture2D(t, vUv - uDir * 4.).rgb) * .016;
        gl_FragColor = vec4(c, 1.);
      }`,
  });
  const bpx = new THREE.Vector2(); let rip = null;
  const fin = new THREE.ShaderMaterial({
    depthTest: false, vertexShader: vs,
    uniforms: { tScene: { value: rt.texture }, tTrail: { value: null }, tBloom: { value: b1.texture }, uBloom: { value: 0 }, uPx: { value: new THREE.Vector2() }, uT: { value: 0 }, uBlur: { value: 0 }, uAsp: { value: 1 }, uRip: { value: new THREE.Vector3(0.5, 0.5, -9) }, uHead: { value: new THREE.Vector3(0.5, 0.5, 0) }, uPeek: { value: new THREE.Vector2(0, 0) }, uMode: { value: 1 } },
    fragmentShader: `varying vec2 vUv; uniform sampler2D tScene, tTrail, tBloom; uniform vec2 uPx; uniform float uT, uBlur, uBloom, uAsp; uniform vec3 uRip, uHead; uniform vec2 uPeek; uniform float uMode;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
        return mix(mix(hash(i), hash(i + vec2(1., 0.)), f.x), mix(hash(i + vec2(0., 1.)), hash(i + vec2(1., 1.)), f.x), f.y); }
      void main(){
        vec2 d = texture2D(tTrail, vUv).xy; float a = length(d);
        vec2 uv = vUv - d * .05;                                   // the trail drags the picture with it
        uv += (vec2(vnoise(vUv * 7. + uT * .35), vnoise(vUv * 7. + 9.3 - uT * .35)) - .5) * a * .07;   // …and turns liquid
        vec2 rv = (vUv - uRip.xy) * vec2(uAsp, 1.); float rd = length(rv), age = clamp((uT - uRip.z) / 1.1, 0., 1.);
        float front = rd - age * 1.3 + (vnoise(vUv * 9.) - .5) * .06;                                  // click shockwave, noisy rim
        float wave = sin(front * 46.) * smoothstep(.14, 0., abs(front)) * (1. - age) * (1. - age);
        uv += (rv / (rd + .0001)) * wave * .014; a += abs(wave) * .5;
        // my head is a mosaic on purpose: big square pixels inside a yellow box
        // alt look for my head: a long-exposure smear, band by band (uHead.z = 0 turns it off)
        vec2 hv = (vUv - uHead.xy) * vec2(uAsp, 1.);
        // no outline: loose scanlines of uneven length tear sideways, a few at a time, so the face shows between them
        float hR = max(uHead.z * .5, .0001);                                                 // half a face, not half a head
        float hy = hv.y / hR + (vnoise(vec2(hv.x / hR * 2.5, uT * .9)) - .5) * .05 + (hash(vUv * 777. + fract(uT)) - .5) * .05;              // lines wobble a little, never ruler-straight
        float hg = floor(hy / .3), hsub = 1. + floor(pow(hash(vec2(hg, floor(uT * .7))), 1.6) * 9.);   // slabs cut into 1–14 lines: fat bars next to hairlines, recut now and then
        float hband = hg * 16. + floor(fract(hy / .3) * hsub), htick = floor(uT * 4. + hash(vec2(hband, 3.)) * 4.);
        float hk = hash(vec2(hband * 7.7, htick));                                           // what this line is doing: smear, blocks, static, burn-out
        float hburst = step(.82, hash(vec2(floor(uT * 1.6), 7.)));                           // now and then it tears harder
        float hon = step(hash(vec2(hband * 3.1, htick)), 3.2 - abs(hy) * 2.2);               // solid over the face, gone by the hairline and the chin
        hon = max(hon, step(abs(hy), 1.05));                                                 // …but never a gap over the face itself
        float hw = hR * (1.4 + pow(hash(vec2(hband * 5.3, htick)), 3.) * .55);               // ragged sides that stay close to the cheeks
        float hc = (hash(vec2(hband * 2.3, htick)) - .5) * hR * .3;
        float hm = hon * smoothstep(hw, hw * .55, abs(hv.x - hc)) * step(.001, uHead.z) * (1. - uMode);
        // a blink of signal: a slit snaps open over my face and shuts again, a few bands lagging behind
        float hopen = sin(uPeek.x * 3.1416) * 1.7;
        float hrev = smoothstep(hopen, hopen * .6, abs(hy - uPeek.y)) * step(.001, uPeek.x) * step(.22, hash(vec2(hband, floor(uT * 30.))));
        hm *= 1. - hrev;     // line ends fade out instead of cutting
        float hslip = (hash(vec2(hband, htick)) - .5) * hR * (.55 + hburst * .6);            // each line slides its own way
        hslip += (vnoise(vec2(hband * .37, uT * 1.3)) - .5) * hR * .7;                       // …and keeps drifting between jumps
        hslip += sign(hslip) * hR * .22;                                                     // always far enough that no feature stays where it was
        float hlen = hR * (.22 + pow(hash(vec2(hband * 1.7, htick)), 2.) * .5) * (1. - step(.12, hk) * step(hk, .3));  // …and smears, always enough to wipe the features
        uv.x += hslip * hm / uAsp;
        float hq = hR * (.1 + hash(vec2(hband, 5.)) * .14) / uAsp;                          // some lines break into chunky blocks instead
        uv.x = mix(uv.x, floor(uv.x / hq) * hq, hm * step(hk, .3) * step(.12, hk));
        // the plain look (uMode 1): my face as a classic mosaic, square blocks snapped to a grid that rides with my head
        float pq = hR * .33 * (1. - .68 * sin(uPeek.x * 3.1416));                               // the blink of signal: for a moment the blocks get small enough to see me
        vec2 pg = vec2(pq / uAsp, pq), pcu = uHead.xy + (floor((vUv - uHead.xy) / pg) + .5) * pg;
        vec2 pb = (pcu - uHead.xy) * vec2(uAsp, 1.);
        float pm = step(length(pb / vec2(hR * 1.4, hR * 1.5)), 1.) * step(.001, uHead.z) * uMode;
        uv = mix(uv, pcu, pm);
        vec2 c = vUv - .5; float edge = smoothstep(.28, .72, length(c));
        float rad = edge * 6. + a * 7. + uBlur;                    // soft edges + smear under the cursor
        rad *= 1. - pm;                                              // blocks stay hard-edged
        vec2 ca = (d * .014 + c * edge * .005) * (1. - pm);         // colour split
        ca.x += hm * hR * .03 / uAsp;                              // glitching lines split into red and blue
        float n = hash(vUv * 913. + fract(uT)) * 6.2832;
        vec3 col = vec3(0.);
        for (int i = 0; i < 8; i++) {
          float fi = float(i), ang = n + fi * 2.39996, r = sqrt((fi + .5) / 8.) * rad;
          vec2 o = vec2(cos(ang), sin(ang)) * r * uPx;
          o = mix(o, vec2((fi + fract(n) - 4.) / 4. * hlen / uAsp, sin(ang) * hR * .07), hm);   // sideways smear plus a soft out-of-focus blur
          o = mix(o, vec2(cos(fi * 2.39996), sin(fi * 2.39996)) * sqrt((fi + .5) / 8.) * .42 * pg, pm);   // each block is the average of what it covers
          col.r += texture2D(tScene, uv + o + ca).r;
          col.g += texture2D(tScene, uv + o).g;
          col.b += texture2D(tScene, uv + o - ca).b;
        }
        col = col / 8. + texture2D(tBloom, uv).rgb * uBloom * .85;   // glow
        col = mix(col, vec3(dot(col, vec3(.3, .59, .11))), hm * .25);  // the torn lines lose a little colour
        float hst = hash(vec2(floor(vUv.x / (uPx.x * 3.)), hband) + floor(uT * 24.));       // tv static, redrawn every frame
        col = mix(col, vec3(hst), hm * (step(hk, .12) * .22 + .04));                          // a few lines are pure static, the rest carry a trace
        col += hm * step(.95, hk) * .1;                                                      // and the odd one burns out
        // visible trail: iridescent smoke that hangs where the cursor went
        float ink = texture2D(tTrail, vUv).z; ink = ink * ink * (3. - 2. * min(ink, 1.));
        ink *= .75 + .5 * vnoise(vUv * 5. + uT * .2);
        vec3 hue = .5 + .5 * cos(6.2832 * (atan(d.y, d.x) / 6.2832 + uT * .06 + vUv.x * .6 + vUv.y * .3 + vec3(0., .33, .67)));
        vec3 smokeL = mix(col, mix(vec3(1.), hue * hue, .7), clamp(ink * .6, 0., .62));
        vec3 smokeD = col + hue * hue * ink * .6;
        col = mix(smokeL, smokeD, uBloom);
        col *= 1. - uBloom * edge * .5;                               // dark mode vignette
        col = pow(max(col, 0.), vec3(1. / 2.2));
        col += (hash(gl_FragCoord.xy + fract(uT * 7.) * 131.) - .5) * (.07 + a * .12 + edge * .05);   // grain
        gl_FragColor = vec4(col, 1.);
      }`,
  });
  const acc = new THREE.Vector2(), last = new THREE.Vector2(0.5, 0.5);
  return {
    head(u, v, r) { fin.uniforms.uHead.value.set(u, v, r); },
    peek(p, y) { fin.uniforms.uPeek.value.set(p, y); },
    mode(v) { fin.uniforms.uMode.value = v; },
    spin(u, v, vx) { sim.uniforms.uMe.value.set(u, v); sim.uniforms.uMeVel.value.set(reduce ? 0 : vx, 0); },
    ripple(x, y) { if (!reduce) rip = { u: x / innerWidth, v: 1 - y / innerHeight }; },
    move(x, y) { const u = x / innerWidth, v = 1 - y / innerHeight; acc.x += u - last.x; acc.y += v - last.y; last.set(u, v); sim.uniforms.uMouse.value.set(u, v); },
    size(w, h, dpr) {
      rt.setSize(w * dpr, h * dpr); fin.uniforms.uPx.value.set(1 / w, 1 / h); sim.uniforms.uAspect.value = w / h;
      const bw = Math.max(2, Math.round(w / 4)), bh = Math.max(2, Math.round(h / 4));
      b1.setSize(bw, bh); b2.setSize(bw, bh); bpx.set(1 / bw, 1 / bh); bright.uniforms.uPx.value.set(0.25 / bw, 0.25 / bh);
    },
    render(t, blur, glow) {
      if (reduce) acc.set(0, 0);
      acc.x *= aspect; if (acc.length() > 0.12) acc.setLength(0.12);
      sim.uniforms.uVel.value.set(acc.x * 9, acc.y * 9); acc.set(0, 0);
      sim.uniforms.tPrev.value = a.texture; quad.material = sim;
      renderer.setRenderTarget(b); renderer.render(sc, cam);
      const s = a; a = b; b = s;
      renderer.setRenderTarget(rt); renderer.render(scene, camera);
      fin.uniforms.uBloom.value = glow; fin.uniforms.uAsp.value = aspect;
      if (rip) { fin.uniforms.uRip.value.set(rip.u, rip.v, t); rip = null; }
      if (glow > 0.01) {
        quad.material = bright; renderer.setRenderTarget(b1); renderer.render(sc, cam);
        quad.material = blurM;
        for (const s of [1.2, 2.6]) {
          blurM.uniforms.t.value = b1.texture; blurM.uniforms.uDir.value.set(bpx.x * s, 0); renderer.setRenderTarget(b2); renderer.render(sc, cam);
          blurM.uniforms.t.value = b2.texture; blurM.uniforms.uDir.value.set(0, bpx.y * s); renderer.setRenderTarget(b1); renderer.render(sc, cam);
        }
      }
      fin.uniforms.tTrail.value = a.texture; fin.uniforms.uT.value = t; fin.uniforms.uBlur.value = blur; quad.material = fin;
      renderer.setRenderTarget(null); renderer.render(sc, cam);
    },
  };
})();

/* ---------- room: graph-paper cylinder ---------- */
const roomMat = new THREE.LineBasicMaterial({ color: INK, transparent: true, opacity: 0.16 });
{
  const R = 16, H = 5, pts = [];
  const SEG = 32;
  for (let i = 0; i < SEG; i++) {
    const a = (i / SEG) * Math.PI * 2, x = Math.sin(a) * R, z = Math.cos(a) * R;
    pts.push(x, -H, z, x, H, z);                       // verticals
    pts.push(0, -H, 0, x, -H, z, 0, H, 0, x, H, z);    // floor / ceiling spokes
  }
  const ring = (r, y) => {
    for (let i = 0; i < 96; i++) {
      const a = (i / 96) * Math.PI * 2, b = ((i + 1) / 96) * Math.PI * 2;
      pts.push(Math.sin(a) * r, y, Math.cos(a) * r, Math.sin(b) * r, y, Math.cos(b) * r);
    }
  };
  for (let y = -H; y <= H; y += 2.5) ring(R, y);
  for (let r = 4; r < R; r += 4) { ring(r, -H); ring(r, H); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  scene.add(new THREE.LineSegments(g, roomMat));
}

/* ---------- loading ---------- */
const manager = new THREE.LoadingManager();
const loader = new THREE.TextureLoader(manager);
const B64 = window.NANO_B64 || {};
const tex = (file, cb) => loader.load(/^https?:/.test(file) ? file : B64[file] || 'img/' + file, t => {
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  cb && cb(t);
});
let loaded = 0;
manager.onProgress = (_, done, total) => { loaded = done / total; };
manager.onLoad = () => { loaded = 1; };
manager.onError = () => {};

/* ---------- centre: CD + face ---------- */
const centre = new THREE.Group();
scene.add(centre);
const cdMat = new THREE.ShaderMaterial({
  side: THREE.DoubleSide,
  uniforms: { uT: { value: 0 }, uTilt: { value: 0 }, uBk: { value: 0 } },
  vertexShader: 'varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
  fragmentShader: `varying vec2 vP; uniform float uT, uTilt, uBk;
    void main(){
      float r = length(vP), a = atan(vP.y, vP.x);
      float h = fract(a / 6.2832 * 2. + r * .3 + uT * .04 + uTilt);
      vec3 rain = .5 + .5 * cos(6.2832 * (h + vec3(0., .33, .67)));
      float streak = pow(abs(sin(a + uT * .25 + uTilt * 4.)), 5.);
      vec3 c = mix(vec3(.87, .89, .88), rain, .28 + .55 * streak);
      c *= .95 + .05 * sin(r * 170.);
      c = mix(c, vec3(.95, .95, .93), smoothstep(.72, .66, r) * .75);
      c = mix(c, vec3(.07), smoothstep(.012, .0, abs(r - .7)) * .5);
      c = mix(c, vec3(.97) * step(.35, fract(r * 9.)) * (.75 + .25 * streak) + vec3(.03), uBk);   // full black: a white record with black grooves
      gl_FragColor = vec4(pow(c, vec3(2.2)), 1.);
    }`,
});
const cdTilt = new THREE.Group();
const cd = new THREE.Mesh(new THREE.RingGeometry(0.3, 2.05, 128, 1), cdMat);
cdTilt.add(cd); cdTilt.rotation.set(-0.45, 0.4, 0);
centre.add(cdTilt);
const face = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 2.1), new THREE.MeshBasicMaterial({ transparent: true, fog: false, depthWrite: false, side: THREE.DoubleSide }));
face.position.z = 0.9; face.renderOrder = 2; face.visible = false;
centre.add(face);
tex('retro-about-face-v2.png', t => { face.material.map = t; face.material.needsUpdate = true; face.visible = true; });

/* a 3D scan of me, printed: posterised colour, halftone shadows, ink outline (all of it hides a rough mesh) */
const me = new THREE.Group(); me.visible = false; me.position.z = 0.5; centre.add(me);
const headP = new THREE.Vector3(), headQ = new THREE.Vector3();
const ME_SCALE = 2.05, ME_H = 1.92, ME_Y = -0.3;   // sized so the cards passing in front clear my head
const lookU = { value: new URLSearchParams(location.search).get('look') === 'dots' ? 0 : 1 };   // 1 = light and shadow built out of fine grain, 0 = the halftone screens; press G to compare
addEventListener('keydown', e => { if (e.key === 'g' || e.key === 'G') lookU.value = 1 - lookU.value; });
const NOHOVER = matchMedia('(hover: none)').matches;   // phones have no cursor: there the labels stay on
const bkU = { value: 0 };   // 1 = full black: no colour in the room, only in the work
const meU = { uBk: bkU, uLook: lookU, uMap: { value: null }, uTh: { value: 0 }, uT: { value: 0 }, uFace: { value: new THREE.Vector4(-0.01, 0.82, 0.012, 0.085) } };   // face centre x, y, pixel size, front z
const meMat = new THREE.ShaderMaterial({
  uniforms: meU, fog: false,
  vertexShader: `varying vec2 vUv; varying vec3 vN, vV;
    varying vec3 vP, vNo;
    void main(){ vUv = uv; vN = normalize(normalMatrix * normal); vP = position; vNo = normal;
      float k = smoothstep(.6, .7, position.y); vec3 p = position; p.xz *= 1. + k * 0.; p.y += max(p.y - .64, 0.) * 0. * k;   // big head, on purpose
      vec4 mv = modelViewMatrix * vec4(p, 1.); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
  fragmentShader: `uniform sampler2D uMap; uniform float uTh, uT, uLook, uBk; uniform vec4 uFace; varying vec2 vUv; varying vec3 vN, vV, vP, vNo;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float gh(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
    float screen(vec2 fc, float a, float cell){ float s = sin(a), c = cos(a); return length(fract(mat2(c, -s, s, c) * fc / cell) - .5); }
    void main(){
      vec3 c = texture2D(uMap, vUv).rgb, c0 = c;
      c = mix(vec3(dot(c, vec3(.299, .587, .114))), c, 1.5);
      c = floor(c * 4. + .5) / 4.;                                                     // posterise: flattens blurry texture
      vec3 n = normalize(vN);
      float d = dot(n, normalize(vec3(.5, .7, .6))) * .5 + .5;
      // layer 1: the colour itself is printed as dots on paper, fatter where it is darker
      float lum = dot(c, vec3(.299, .587, .114)) * mix(.6, 1., smoothstep(.25, .7, d));
      float r1 = sqrt(clamp(1. - lum, 0., 1.)) * .8;
      float k1 = 1. - smoothstep(r1 - .08, r1 + .08, screen(gl_FragCoord.xy, .262, 6.));
      vec3 col = mix(mix(vec3(.945, .933, .902), c, .55), c * .78, k1);
      // layer 2: shadows as a second screen in ink, slightly out of register
      float sh = smoothstep(.62, .3, d);
      float k2 = (1. - smoothstep(sh * .72 - .07, sh * .72 + .07, screen(gl_FragCoord.xy + 2.5, .785, 6.))) * step(.03, sh);
      col = mix(col, mix(vec3(.05, .18, .84), vec3(.03, .02, .16), uTh), k2 * .86);
      col += (hash(gl_FragCoord.xy + floor(uT * 12.) * 17.) - .5) * .16;                // grain, 12 fps like the room
      float rim = pow(1. - max(dot(n, vV), 0.), 2.6);
      col += mix(vec3(1., .9, 0.) * .5, mix(vec3(.35, .55, 1.), vec3(.0), uBk) * 1.7, uTh) * rim;
      // the grain look: no screens, no posterising. Each pixel flips a coin weighted by the light, so shadow and highlight are built out of noise and the volume reads
      vec2 gp = floor(gl_FragCoord.xy / 1.5) + mod(floor(uT * 6.), 61.) * vec2(17., 5.);
      float gA = gh(gp), gB = gh(gp + 191.7);
      float gsh = smoothstep(.8, .16, d), ghi = smoothstep(.76, 1., d);
      vec3 gcol = mix(vec3(dot(c0, vec3(.299, .587, .114))), c0, 1.2);
      float gF = gh(floor(gl_FragCoord.xy / 3.6) + 71.3) + step(.42, length(fract(gl_FragCoord.xy / 3.6) - .5));   // a few fat round specks, like spatter from the can
      float gcov = max(smoothstep(0., .34, gsh * gsh * 1.05 - gA) * .8, step(gF, gsh * gsh * .2) * .9);      // sprayed, not stamped: the mist fades in instead of flipping pixel by pixel
      gcol = mix(gcol, mix(vec3(.05, .16, .78), vec3(.02, .02, .1), uTh), gcov);
      gcol = mix(gcol, vec3(1., .98, .93), smoothstep(0., .3, ghi * .34 - gB) * .55);
      gcol += mix(vec3(1., .9, 0.) * .2, mix(vec3(.35, .55, 1.), vec3(.0), uBk) * .9, uTh) * rim * step(gA, rim * 1.4);
      col = mix(col, gcol, uLook);
      // the face is a mosaic on purpose: flat square pixels that keep reshuffling and crumble at the edge
      vec2 fp = vec2(atan(vP.x - uFace.x, vP.z - uFace.w) * .105, vP.y);            // unrolled around the head, so the pixels stay square from any side
      vec2 fcell = floor(fp / uFace.z), fcc = (fcell + .5) * uFace.z;
      float fe = length((fcc - vec2(0., uFace.y)) / vec2(.118, .138));
      float tick = floor(uT * 5. + hash(fcell) * 9.);
      float fh = hash(fcell * 1.7 + tick * .37), fedge = hash(fcell + floor(uT * 2.5 + hash(fcell.yx) * 5.) * 3.1);
      float fm = step(fe, .96 + fedge * .34) * step(uFace.w, vP.z) * step(.6, vP.y);          // whole face covered, only the rim crumbles
      vec3 px = vec3(fh < .22 ? .86 : fh < .44 ? .66 : fh < .64 ? .42 : fh < .82 ? .2 : .06);   // black and white
      col = mix(col, px, fm * 0.);                                                          // off: the mosaic now floats in front of the face instead
      col = mix(col, vec3(smoothstep(.2, .62, dot(col, vec3(.299, .587, .114)))), uBk);   // full black: photocopied, only black and white
      gl_FragColor = vec4(pow(max(col, 0.), vec3(2.2)), 1.);
    }`,
});
/* the censor mask: a flat sheet of black-and-white pixels that floats in front of my face, always facing you.
   It glitches (rows slip, pixels reshuffle) and falls apart when I turn my back. */
const FACE_FX = { mode: ({ smear: 'smear', pixels: 'pixels', mosaic: 'mosaic' })[new URLSearchParams(location.search).get('face')] || 'shades' };   // shades = my face as it is, under a pair of black marker sunglasses; press F to cycle the old censor looks
addEventListener('keydown', e => { if (e.key === 'f' || e.key === 'F') FACE_FX.mode = ({ shades: 'mosaic', mosaic: 'smear', smear: 'pixels', pixels: 'shades' })[FACE_FX.mode]; });
/* the sunglasses: sprayed on, not worn. Brand-blue lenses with soft edges, paint running down my face, a fat black marker frame on top */
const shades = (() => {
  const W = 768, H = 640, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const x = cv.getContext('2d'); let sd = 11; const R = () => (sd = (sd * 16807) % 2147483647) / 2147483647, r = () => R() - 0.5;
  const BLUE = '#1740ff', INKC = '#0a0a10';
  x.lineJoin = x.lineCap = 'round';
  const lens = (ox, f) => [[0, 74], [44, 56], [130, 52], [214, 58], [262, 72], [270, 104], [258, 150], [226, 192], [160, 214], [88, 208], [34, 180], [8, 134]].map(([a, b]) => [ox + (f ? 280 - a : a), b + 40]);
  const path = (pts, j) => { x.beginPath(); pts.forEach(([a, b], k) => { const px = a + r() * j, py = b + r() * j; k ? x.lineTo(px, py) : x.moveTo(px, py); }); x.closePath(); };
  const L = [lens(70, false), lens(418, true)], C = [[210, 172], [558, 172]];
  x.fillStyle = BLUE;
  C.forEach(([cx, cy]) => { for (let k = 0; k < 1500; k++) { const a = R() * 6.283, d = R() * R(), rad = 95 + d * 175; x.globalAlpha = 0.8 * (1 - d); x.beginPath(); x.arc(cx + Math.cos(a) * rad * 1.3, cy + Math.sin(a) * rad * 0.85, 0.6 + R() * 2.3, 0, 7); x.fill(); } });   // overspray
  x.globalAlpha = 1; x.shadowColor = BLUE; x.shadowBlur = 28;
  L.forEach(pts => { path(pts, 0); x.fill(); x.fill(); });                                                                                    // the lenses, soft at the edge like a spray pass
  x.shadowBlur = 0; x.strokeStyle = BLUE;
  x.strokeStyle = x.fillStyle = INKC;
  for (let n = 0; n < 2; n++) L.forEach(pts => { x.lineWidth = 19 - n * 6; path(pts, 9); x.stroke(); });                                         // marker frame, gone over twice
  for (let k = 0; k < 3; k++) { x.lineWidth = 20 - k * 3; x.beginPath(); x.moveTo(338 + r() * 8, 128 + k * 5 + r() * 6); x.quadraticCurveTo(384, 104 + k * 4 + r() * 8, 430 + r() * 8, 128 + k * 5 + r() * 6); x.stroke(); }
  [[76, 126, 14, 108], [692, 126, 754, 108]].forEach(([a, b, c, d]) => { x.lineWidth = 22; x.beginPath(); x.moveTo(a, b); x.lineTo(c + r() * 6, d + r() * 6); x.stroke(); });
  x.strokeStyle = '#f6f2e6'; x.lineWidth = 11;
  [[120, 150, 170, 116], [140, 182, 214, 126], [468, 150, 518, 116], [488, 182, 562, 126]].forEach(([a, b, c, d]) => { x.beginPath(); x.moveTo(a + r() * 5, b + r() * 5); x.lineTo(c + r() * 5, d + r() * 5); x.stroke(); });
  x.fillStyle = INKC; for (let k = 0; k < 60; k++) { x.beginPath(); x.arc(384 + r() * 740, 170 + r() * 300, 0.8 + R() * 3.4, 0, 7); x.fill(); }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  const arm = document.createElement('canvas'); arm.width = 512; arm.height = 128;                                                            // the temples: one fat marker stroke each
  const y = arm.getContext('2d'); y.lineCap = y.lineJoin = 'round'; y.strokeStyle = INKC;
  for (let n = 0; n < 2; n++) { y.lineWidth = 60 - n * 18; y.beginPath(); for (let k = 0; k <= 8; k++) { const px = 36 + k * 55, py = 64 + r() * 14; k ? y.lineTo(px, py) : y.moveTo(px, py); } y.stroke(); }
  const ta = new THREE.CanvasTexture(arm); ta.colorSpace = THREE.SRGBColorSpace; ta.anisotropy = 8;
  const mk = (map, o) => { const m = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ map, transparent: true, fog: false, depthWrite: false, side: THREE.DoubleSide })); m.renderOrder = o; m.raycast = () => {}; return m; };
  const grp = new THREE.Group(); grp.add(mk(ta, 3), mk(ta, 3), mk(t, 4)); grp.visible = false;
  grp.fit = geo => {                                                                                                                          // painted onto the head itself, so they sit right from every side
    const S = SHADES, f = new THREE.Vector3(Math.sin(S.yaw), 0, Math.cos(S.yaw)), rg = new THREE.Vector3(0, 1, 0).cross(f);
    const up = new THREE.Vector3(0, Math.cos(S.roll), 0).addScaledVector(rg, -Math.sin(S.roll));
    grp.children[2].geometry = decal(geo, new THREE.Vector3(S.x, S.y, S.z).addScaledVector(up, (172 - H / 2) / W * S.s), S.yaw, S.roll, S.s, S.s * H / W, 48, 40, 1.7);
    grp.children[0].geometry = decal(geo, new THREE.Vector3(0.0282, 0.8295, 0.118), -0.57, 0.19, 0.112, 0.028, 32, 8, 1.5);
    grp.children[1].geometry = decal(geo, new THREE.Vector3(0.0185, 0.8405, 0.112), 2.57, -0.069, 0.145, 0.03625, 32, 8, 1.5);
  };
  return grp;
})();
/* a decal: a w x h sheet looking along (yaw, roll), dropped onto the nearest surface of the mesh point by point. Where it runs off the edge it folds back instead of jumping to whatever is behind */
function decal(geo, O, yaw, roll, w, h, NX, NY, k) {
  const p = geo.attributes.position, ix = geo.index.array, st = w / NX, sy = h / NY, v = new THREE.Vector3();
  const f = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)), r0 = new THREE.Vector3(0, 1, 0).cross(f);
  const rg = r0.clone().multiplyScalar(Math.cos(roll)).add(new THREE.Vector3(0, Math.sin(roll), 0)), up = new THREE.Vector3(0, Math.cos(roll), 0).addScaledVector(r0, -Math.sin(roll));
  const D = new Float32Array((NX + 1) * (NY + 1)).fill(1e9), n = p.count, A = new Float32Array(n), B = new Float32Array(n), C = new Float32Array(n);
  for (let i = 0; i < n; i++) { v.fromBufferAttribute(p, i).sub(O); A[i] = (v.dot(rg) + w / 2) / st; B[i] = (h / 2 - v.dot(up)) / sy; C[i] = -v.dot(f); }
  for (let t = 0; t < ix.length; t += 3) {
    const i = ix[t], j = ix[t + 1], l = ix[t + 2];
    const x0 = Math.max(0, Math.ceil(Math.min(A[i], A[j], A[l]))), x1 = Math.min(NX, Math.floor(Math.max(A[i], A[j], A[l]))), y0 = Math.max(0, Math.ceil(Math.min(B[i], B[j], B[l]))), y1 = Math.min(NY, Math.floor(Math.max(B[i], B[j], B[l])));
    if (x0 > x1 || y0 > y1) continue;
    const den = (B[j] - B[l]) * (A[i] - A[l]) + (A[l] - A[j]) * (B[i] - B[l]); if (Math.abs(den) < 1e-12) continue;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const w0 = ((B[j] - B[l]) * (x - A[l]) + (A[l] - A[j]) * (y - B[l])) / den, w1 = ((B[l] - B[i]) * (x - A[l]) + (A[i] - A[l]) * (y - B[l])) / den, w2 = 1 - w0 - w1;
      if (w0 < -1e-4 || w1 < -1e-4 || w2 < -1e-4) continue;
      const d = w0 * C[i] + w1 * C[j] + w2 * C[l], q = y * (NX + 1) + x; if (d < D[q]) D[q] = d;
    }
  }
  const kx = st * k, ky = sy * k;
  for (let s = 0; s < 3; s++) {
    for (let y = 0; y <= NY; y++) for (let x = 0; x <= NX; x++) { const q = y * (NX + 1) + x; if (x) D[q] = Math.min(D[q], D[q - 1] + kx); if (y) D[q] = Math.min(D[q], D[q - NX - 1] + ky); }
    for (let y = NY; y >= 0; y--) for (let x = NX; x >= 0; x--) { const q = y * (NX + 1) + x; if (x < NX) D[q] = Math.min(D[q], D[q + 1] + kx); if (y < NY) D[q] = Math.min(D[q], D[q + NX + 1] + ky); }
  }
  const g = new THREE.PlaneGeometry(1, 1, NX, NY), gp = g.attributes.position;
  for (let y = 0; y <= NY; y++) for (let x = 0; x <= NX; x++) { const q = y * (NX + 1) + x; v.copy(O).addScaledVector(rg, x * st - w / 2).addScaledVector(up, h / 2 - y * sy).addScaledVector(f, 0.004 - (D[q] > 1e8 ? 0 : D[q])); gp.setXYZ(q, v.x, v.y, v.z); }
  g.computeBoundingSphere(); return g;
}
/* graffiti on my clothes: tags sprayed on the shirt, the backpack and the shorts (the face stays clean) */
const meTags = new THREE.Group(); meTags.visible = false;
function tagMe(geo) {
  const mk = (draw, O, yaw, roll, w) => {
    const cv = document.createElement('canvas'); cv.width = cv.height = 512; const x = cv.getContext('2d'); x.lineJoin = x.lineCap = 'round'; draw(x);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    const m = new THREE.Mesh(decal(geo, O, yaw, roll, w, w, 28, 28, 1.2), new THREE.ShaderMaterial({     // paint on cloth, not a sticker: it breaks up on the weave, wears thin in patches, takes the folds' shading and the same flat tones as the rest of me
      uniforms: { map: { value: t }, uT: meU.uT }, transparent: true, fog: false, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: 'varying vec2 vUv; varying vec3 vP, vM; void main(){ vUv = uv; vP = position; vec4 mv = modelViewMatrix * vec4(position, 1.); vM = mv.xyz; gl_Position = projectionMatrix * mv; }',
      fragmentShader: `uniform sampler2D map; uniform float uT; varying vec2 vUv; varying vec3 vP, vM;
        float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hash(i), hash(i + vec2(1., 0.)), f.x), mix(hash(i + vec2(0., 1.)), hash(i + vec2(1., 1.)), f.x), f.y); }
        void main(){
          vec4 tx = texture2D(map, vUv);
          vec2 q = vec2(vP.x + vP.z * .6, vP.y);
          float weave = hash(floor(q * vec2(520., 700.))), worn = vn(q * 34.) * .65 + vn(q * 90.) * .35;
          float a = tx.a * smoothstep(.22, .5, worn + tx.a * .25) * step(.2, weave + tx.a * .12) * (.8 + .2 * step(.5, hash(floor(q * 230.) + floor(uT * 5.))));
          if (a < .02) discard;
          vec3 n = normalize(cross(dFdx(vM), dFdy(vM))); n *= sign(n.z + 1e-5);
          float lit = .62 + .38 * clamp(dot(n, normalize(vec3(.25, .55, .8))), 0., 1.);
          vec3 c = tx.rgb * lit * (.86 + .22 * weave);
          c = pow(floor(pow(c, vec3(1. / 2.2)) * 5. + .5) / 5., vec3(2.2));
          gl_FragColor = vec4(c, a * .94);
        }`,
    })); m.renderOrder = 3; m.raycast = () => {}; meTags.add(m);
  };
  const word = (x, s, col, edge, px, cx, cy, rot) => { x.save(); x.translate(cx, cy); x.rotate(rot); x.font = `${px}px "Sedgwick Ave Display", "Covered By Your Grace", cursive`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.strokeStyle = edge; x.lineWidth = px * 0.2; x.strokeText(s, 0, 0); x.fillStyle = x.strokeStyle = col; x.lineWidth = px * 0.035; x.fillText(s, 0, 0); x.strokeText(s, 0, 0); x.restore(); };
  const star = (x, cx, cy, ro, col, edge) => { x.beginPath(); for (let k = 0; k <= 10; k++) { const a = -Math.PI / 2 + k * Math.PI / 5 + 0.2, rr = k % 2 ? ro * 0.46 : ro; x.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr); } x.closePath(); x.strokeStyle = edge; x.lineWidth = ro * 0.3; x.stroke(); x.fillStyle = col; x.fill(); };
  const drip = (x, col, dx, y0, len, lw) => { x.strokeStyle = x.fillStyle = col; x.lineWidth = lw; x.beginPath(); x.moveTo(dx, y0); x.lineTo(dx, y0 + len); x.stroke(); x.beginPath(); x.arc(dx, y0 + len + lw * 0.3, lw * 0.75, 0, 7); x.fill(); };
  const BLUE = '#1740ff', HOT = '#ff4d1c', YEL = '#ffe100', INKC = '#0a0a10', W = '#f6f2e6';
  mk(x => { word(x, 'Nano', BLUE, W, 190, 250, 250, -0.12); drip(x, BLUE, 168, 300, 90, 11); drip(x, BLUE, 318, 296, 50, 9); star(x, 420, 120, 40, YEL, INKC);
    x.strokeStyle = HOT; x.lineWidth = 13; x.beginPath(); x.moveTo(96, 372); x.quadraticCurveTo(260, 318, 430, 352); x.stroke(); }, new THREE.Vector3(TAGS.chest[0], TAGS.chest[1], 0), 0, 0, TAGS.chest[2]);
  mk(x => { word(x, 'hola!', YEL, W, 170, 256, 230, 0.1); drip(x, YEL, 150, 280, 110, 11); drip(x, YEL, 352, 276, 60, 9); star(x, 110, 96, 38, HOT, W); star(x, 410, 400, 30, BLUE, W); }, new THREE.Vector3(TAGS.pack[0], TAGS.pack[1], 0), Math.PI, 0, TAGS.pack[2]);
  mk(x => { star(x, 256, 230, 120, HOT, W); x.strokeStyle = W; x.lineWidth = 16; [[90, 400], [420, 90]].forEach(([a, b]) => { x.beginPath(); x.moveTo(a - 26, b - 26); x.lineTo(a + 26, b + 26); x.moveTo(a + 26, b - 26); x.lineTo(a - 26, b + 26); x.stroke(); }); }, new THREE.Vector3(TAGS.leg[0], TAGS.leg[1], 0), 0.2, 0.15, TAGS.leg[2]);
  mk(x => { word(x, 'BA', BLUE, W, 260, 256, 250, -0.1); drip(x, BLUE, 200, 330, 80, 14); }, new THREE.Vector3(TAGS.seat[0], TAGS.seat[1], 0), Math.PI, 0, TAGS.seat[2]);
  meTags.visible = true;
}
const TAGS = { chest: [0, 0.38, 0.36], pack: [0, 0.3, 0.36], leg: [0.1, -0.12, 0.15], seat: [-0.11, -0.27, 0.13] };   // where each one lands on the model: x, y, size
/* scribbles: marker doodles that hang in the air round my head and get redrawn a few times a second */
const scrib = (() => {
  const cv = document.createElement('canvas'); cv.width = cv.height = 640;
  const x = cv.getContext('2d'); let sd = 23; const R = () => (sd = (sd * 16807) % 2147483647) / 2147483647, r = () => R() - 0.5;
  x.lineJoin = x.lineCap = 'round';
  const line = (col, lw, pts) => { x.strokeStyle = col; x.lineWidth = lw; x.beginPath(); pts.forEach(([a, b], k) => k ? x.lineTo(a + r() * 4, b + r() * 4) : x.moveTo(a, b)); x.stroke(); };
  const INKC = '#0a0a10', HOT = '#ff4d1c', BLUE = '#1740ff', YEL = '#ffe100';
  line(HOT, 11, [[70, 250], [110, 196], [100, 262], [146, 204], [136, 270], [180, 216]]);                                                     // zigzag
  [[452, 92, 480, 44], [498, 122, 548, 88], [524, 172, 584, 162]].forEach(([a, b, c, d]) => line(INKC, 12, [[a, b], [c, d]]));                  // shine marks
  x.strokeStyle = BLUE; x.lineWidth = 10; x.beginPath();                                                                                      // a spiral
  for (let k = 0; k <= 70; k++) { const a = k * 0.26, rad = 6 + k * 0.62, px = 560 + Math.cos(a) * rad, py = 330 + Math.sin(a) * rad; k ? x.lineTo(px, py) : x.moveTo(px, py); } x.stroke();
  const star = (cx, cy, ro, col, lw) => { const pts = []; for (let k = 0; k <= 10; k++) { const a = -Math.PI / 2 + k * Math.PI / 5, rr = k % 2 ? ro * 0.45 : ro; pts.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]); } x.fillStyle = YEL; x.beginPath(); pts.forEach(([a, b], k) => k ? x.lineTo(a, b) : x.moveTo(a, b)); x.fill(); line(col, lw, pts); };
  star(232, 74, 44, INKC, 9); star(84, 392, 26, INKC, 7);
  line(INKC, 10, [[150, 110], [176, 136]]); line(INKC, 10, [[176, 110], [150, 136]]);                                                         // x
  line(HOT, 10, [[596, 236], [620, 262]]); line(HOT, 10, [[620, 236], [596, 262]]);
  x.strokeStyle = HOT; x.lineWidth = 10; x.beginPath(); for (let k = 0; k <= 40; k++) { const px = 330 + k * 3.6, py = 46 + Math.sin(k * 0.62) * 13; k ? x.lineTo(px, py) : x.moveTo(px, py); } x.stroke();   // squiggle
  x.strokeStyle = BLUE; x.lineWidth = 9; x.beginPath(); x.arc(52, 316, 20, 0, 7); x.stroke();                                                  // loop
  [[BLUE, 40, 190], [INKC, 590, 420], [HOT, 300, 26], [INKC, 26, 258], [BLUE, 610, 120]].forEach(([c, a, b]) => { x.fillStyle = c; x.beginPath(); x.arc(a, b, 8, 0, 7); x.fill(); });
  x.fillStyle = INKC; for (let k = 0; k < 70; k++) { const a = R() * 6.283, rad = 210 + R() * 100; x.beginPath(); x.arc(320 + Math.cos(a) * rad, 300 + Math.sin(a) * rad * 0.9, 0.8 + R() * 2.6, 0, 7); x.fill(); }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: t, transparent: true, fog: false, depthWrite: false, opacity: 0 }));
  m.renderOrder = 1; m.raycast = () => {}; m.visible = false; scene.add(m);
  return m;
})();
const SHADES = { x: 0.033, y: 0.829, z: 0.13, yaw: 1.0, roll: 0.2, s: 0.205 };   // measured on the model: the point between my eyes, and how far my head is turned and tipped
const maskU = { uT: { value: 0 }, uVis: { value: 1 } };
const mask = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.6), new THREE.ShaderMaterial({
  uniforms: maskU, fog: false, side: THREE.DoubleSide,
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
  fragmentShader: `varying vec2 vUv; uniform float uT, uVis;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float gh(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
    void main(){
      vec2 g = vec2(15., 18.);
      float row = floor(vUv.y * g.y), slip = step(.9, hash(vec2(row, floor(uT * 7.)))) * (hash(vec2(row * 3.1, floor(uT * 7.))) - .5) * 5.;   // glitch: a row slips sideways
      vec2 cell = floor(vec2(vUv.x * g.x + slip, vUv.y * g.y)), cc = (floor(vUv * g) + .5) / g;
      float e = length((cc - .5) / vec2(.37, .41));
      float edge = hash(cell + floor(uT * 2.5 + hash(cell.yx) * 5.) * 3.1);
      float keep = step(e, .78 + edge * .4) * step(hash(cell * 2.3 + 4.) * .9, uVis - .05);
      if (keep < .5) discard;
      float fh = hash(cell * 1.7 + floor(uT * 5. + hash(cell) * 9.) * .37);
      float tone = fh < .22 ? .84 : fh < .44 ? .64 : fh < .64 ? .4 : fh < .82 ? .19 : .05;
      gl_FragColor = vec4(pow(vec3(tone), vec3(2.2)), 1.);
    }`,
}));
mask.visible = false; mask.renderOrder = 3; scene.add(mask);
const meGhosts = [], yAxis = new THREE.Vector3(0, 1, 0);
const meLine = new THREE.ShaderMaterial({
  uniforms: meU, fog: false, side: THREE.BackSide,
  vertexShader: 'uniform float uT; void main(){ vec3 p = position; float w = .011 + .006 * sin(p.y * 21. + p.x * 13. + floor(uT * 5.) * 2.1) + .003 * sin(p.y * 67. + p.z * 31.); gl_Position = projectionMatrix * modelViewMatrix * vec4(p + normal * w, 1.); }',   // drawn with a marker: the line swells, thins and is redrawn a few times a second
  fragmentShader: 'uniform float uTh, uBk; void main(){ gl_FragColor = vec4(pow(mix(vec3(.07, .07, .09), mix(vec3(.2, .34, 1.), vec3(1.), uBk), uTh), vec3(2.2)), 1.); }',   // ink on paper; in the dark the line is the room's blue, not chalk
});
if (location.protocol !== 'file:') fetch('img/me.bin').then(r => r.ok ? r.arrayBuffer() : Promise.reject()).then(buf => {
  const dv = new DataView(buf), nv = dv.getUint32(0, true), ni = dv.getUint32(4, true);
  const mn = [0, 1, 2].map(k => dv.getFloat32(8 + k * 4, true)), mx = [0, 1, 2].map(k => dv.getFloat32(20 + k * 4, true));
  let o = 32;
  const idx = new Uint32Array(buf, o, ni); o += ni * 4;
  const q = new Uint16Array(buf, o, nv * 3); o += nv * 6;
  const uq = new Uint16Array(buf, o, nv * 2); o += nv * 4;
  const nq = new Int8Array(buf, o, nv * 4);
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), uv = new Float32Array(nv * 2);
  const mid = (mn[1] + mx[1]) / 2;
  for (let i = 0; i < nv; i++) {
    for (let k = 0; k < 3; k++) { pos[i * 3 + k] = mn[k] + q[i * 3 + k] / 65535 * (mx[k] - mn[k]) - (k === 1 ? mid : 0); nor[i * 3 + k] = nq[i * 4 + k] / 127; }
    uv[i * 2] = uq[i * 2] / 65535; uv[i * 2 + 1] = uq[i * 2 + 1] / 65535;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(new THREE.BufferAttribute(idx, 1));
  new THREE.TextureLoader().load('img/me.jpg', t => {
    t.flipY = false; t.needsUpdate = true; meU.uMap.value = t;
    me.add(new THREE.Mesh(g, meLine), new THREE.Mesh(g, meMat)); me.add(shades, meTags); shades.fit(g); Promise.resolve().then(() => fontsIn).then(() => tagMe(g));
    [0x0c2fd6, 0xf0401c, 0xffe600].forEach((c, k) => { const gm = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0, depthWrite: false, fog: false })); gm.visible = false; gm.raycast = () => {}; gm.renderOrder = -1 - k; meGhosts.push(gm); me.add(gm); });
    me.visible = true; face.material.opacity = 0;     // the flat face becomes the click target only
  });
}).catch(() => {});

/* ---------- cards ---------- */
const AREA = 1.8, FW = 1.62, FH = 1.95, WIN = 1.44;   // every project is the same sticker: a white card, a square window for the cover, a strip for the facts
const rnd = (() => { let s = 7; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();
const BSEG = 20;
const unit = () => { const g = new THREE.PlaneGeometry(1, 1, BSEG, 1); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1.3); return g; };
/* ---------- 3D gold stars (they scatter when the cursor passes) ---------- */
const starMat = new THREE.MeshStandardMaterial({ color: 0xffbf1f, metalness: 0.25, roughness: 0.32, emissive: 0xff8a00, emissiveIntensity: 0 });
const stars = (() => {
  const sh = new THREE.Shape();
  for (let i = 0; i < 10; i++) { const r = i % 2 ? 0.46 : 1, a = (i * Math.PI) / 5 + Math.PI / 2; sh[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); }
  sh.closePath();
  const geo = new THREE.ExtrudeGeometry(sh, { depth: 0.34, bevelEnabled: true, bevelThickness: 0.1, bevelSize: 0.09, bevelSegments: 4 }); geo.center();
  const mat = starMat;
  return Array.from({ length: 11 }, (_, i) => {
    const m = new THREE.Mesh(geo, mat); scene.add(m);
    return { m, a: (i / 11) * Math.PI * 2 + rnd(), r: 2.7 + rnd() * 4.6, y: (rnd() - 0.5) * 5.4, s: 0.14 + rnd() * 0.24, sp: 0.4 + rnd() * 0.8, spin: 0, off: new THREE.Vector3(), seed: rnd() * 50 };
  });
})();
/* a few things I like, floating among the stars: photography, film, games, records, tapes (six things and five stars) */
(() => {
  const M = c => new THREE.MeshStandardMaterial({ color: c, metalness: 0.15, roughness: 0.42 });
  const ink = M(0x1b1b24), blue = M(0x2f43ff), paper = M(0xf1eee6), gold = starMat;
  const box = (w, h, d, m, x = 0, y = 0, z = 0) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); return b; };
  const cyl = (r, h, m, x = 0, y = 0, z = 0) => { const c = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 40), m); c.rotation.x = Math.PI / 2; c.position.set(x, y, z); return c; };
  const grp = (...ms) => { const g = new THREE.Group(); g.add(...ms); return g; };
  const cam = grp(box(1.7, 1.05, 0.6, ink), box(1.7, 0.16, 0.62, paper, 0, 0.3, 0), box(0.62, 0.26, 0.5, ink, -0.1, 0.63, 0),
    box(0.24, 0.12, 0.24, gold, 0.56, 0.58, 0), cyl(0.43, 0.5, gold, -0.1, -0.08, 0.42), cyl(0.28, 0.52, ink, -0.1, -0.08, 0.44), box(0.3, 0.16, 0.05, paper, 0.56, 0.02, 0.31));
  const rs = new THREE.Shape(); rs.absarc(0, 0, 1, 0, Math.PI * 2, false);
  for (let i = 0; i < 5; i++) { const h = new THREE.Path(), a = (i / 5) * Math.PI * 2 + Math.PI / 2; h.absarc(Math.cos(a) * 0.58, Math.sin(a) * 0.58, 0.25, 0, Math.PI * 2, true); rs.holes.push(h); }
  const hub = new THREE.Path(); hub.absarc(0, 0, 0.11, 0, Math.PI * 2, true); rs.holes.push(hub);
  const rg = new THREE.ExtrudeGeometry(rs, { depth: 0.2, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.04, bevelSegments: 3, curveSegments: 32 }); rg.center();
  const reel = grp(new THREE.Mesh(rg, gold));
  const vinyl = grp(cyl(1, 0.07, ink), cyl(0.72, 0.075, M(0x2a2a36)), cyl(0.36, 0.09, gold), cyl(0.05, 0.1, paper));
  const stick = grp(box(1.7, 0.24, 0.16, ink), ...[-0.6, -0.2, 0.2, 0.6].map(x => { const s = box(0.18, 0.25, 0.17, paper, x, 0, 0); s.rotation.z = -0.5; return s; }));
  stick.position.set(0.06, 0.7, 0); stick.rotation.z = 0.2;                                    // the clapper, caught half open
  const clap = grp(box(1.7, 1.0, 0.14, ink, 0, -0.05, 0), box(1.7, 0.2, 0.16, paper, 0, 0.42, 0), box(1.3, 0.05, 0.15, paper, 0, 0.05, 0), box(1.3, 0.05, 0.15, paper, 0, -0.25, 0), stick);
  const tape = grp(box(1.75, 1.1, 0.22, paper), box(1.45, 0.55, 0.24, gold, 0, 0.12, 0), box(0.95, 0.3, 0.26, ink, 0, 0.1, 0),
    cyl(0.12, 0.28, paper, -0.28, 0.1, 0), cyl(0.12, 0.28, paper, 0.28, 0.1, 0), box(1.0, 0.2, 0.24, ink, 0, -0.44, 0));
  const snap = grp(box(1.25, 1.5, 0.06, paper), box(1.05, 1.02, 0.07, blue, 0, 0.14, 0), cyl(0.22, 0.08, gold, 0.2, 0.3, 0));   // an instant photo
  [[0, cam], [2, reel], [4, vinyl], [6, clap], [8, tape], [10, snap]].forEach(([i, g]) => { scene.remove(stars[i].m); scene.add(g); stars[i].m = g; stars[i].s = Math.max(stars[i].s, 0.27); });
})();
const cards = P.map((p, i) => {
  const g = new THREE.Group();
  const back = new THREE.Mesh(unit(), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, side: THREE.DoubleSide }));
  const img = new THREE.Mesh(unit(), new THREE.MeshBasicMaterial({ color: 0xdddad2, transparent: true }));
  img.position.z = 0.012; img.userData.i = back.userData.i = i;
  const flat = () => { const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false })); m.visible = false; m.raycast = () => {}; return m; };
  const lab = flat(), num = flat(); num.scale.set(0.46, 0.46, 1);      // the label tape with the facts, and the price-sticker with its number
  const cv = new THREE.Group(); cv.add(back, img, lab, num); cv.visible = false;      // the cover waits behind the title and pops out when you point at it
  const ttl = new THREE.Mesh(unit(), new THREE.MeshBasicMaterial({ color: 0x0c2fd6, transparent: true, depthWrite: false }));
  ttl.userData.i = i; ttl.renderOrder = 2;
  const tg = new THREE.Group(); tg.visible = false;                         // the lettering has thickness: the same shape stacked backwards, so it turns like a solid thing
  const side = new THREE.MeshBasicMaterial({ color: 0x08227a, transparent: true, alphaTest: 0.5 });
  for (let k = 1; k <= 7; k++) { const m = new THREE.Mesh(ttl.geometry, side); m.position.z = -k * 0.032; m.raycast = () => {}; m.renderOrder = 1; tg.add(m); }
  tg.add(ttl); g.add(cv, tg); g.scale.setScalar(0.001); scene.add(g);
  const c = {
    p, i, g, img, back, lab, num, cv, ttl, tg, side, tw: 2, th: 1, rv: 0, tv: 1, hz: 0, colA: new THREE.Color(0x0c2fd6), colB: new THREE.Color(0x6d8bff), uSh: { value: new THREE.Color(INK) }, uAspT: { value: 2 },
    w: 1.5, h: 1.5, op: 1, s: 0, k: 2.6 + rnd() * 2.2,
    seed: rnd() * 100,
    drift: new THREE.Vector3((rnd() - 0.5) * 13, (rnd() - 0.5) * 6, (rnd() - 0.35) * 8),
    tilt: new THREE.Vector3((rnd() - 0.5) * 0.7, (rnd() - 0.5) * 1.0, (rnd() - 0.5) * 0.5),
    rot: new THREE.Vector3(), kc: 0,
  };
  const size = () => { img.scale.set(c.w, c.h, 1); back.scale.set(c.w, c.h, 1); back.position.set(0.045, -0.045, 0); };      // a hard shadow in the project's colour, tight behind the cover
  c.fit = ar => { c.w = Math.sqrt(1.5 * ar); c.h = Math.sqrt(1.5 / ar); size(); };     // never cropped: the cover keeps its own shape
  size(); c.size = size;
  tex(p.cover, t => {           // never crop: the plane takes the image's own ratio
    const ar = t.image.width / t.image.height;
    c.fit(ar);
    img.material.map = t; img.material.color.set(0xffffff); img.material.needsUpdate = true;
    const a = accentFrom(t.image);                                 // the title takes its colour from the cover
    if (a) {
      const gy = a[0] * 0.3 + a[1] * 0.59 + a[2] * 0.11; for (let k = 0; k < 3; k++) a[k] = Math.max(0, Math.min(255, gy + (a[k] - gy) * 1.6));   // pushed away from grey: lettering wants a loud colour
      const lum = a[0] * 0.3 + a[1] * 0.59 + a[2] * 0.11, kd = lum > 125 ? 125 / lum : 1, ml = Math.min(lum < 165 ? 165 / Math.max(lum, 1) : 1, 255 / Math.max(a[0], a[1], a[2], 1)), bl = a.map(v => v * ml), l2 = bl[0] * 0.3 + bl[1] * 0.59 + bl[2] * 0.11, kl = l2 < 150 ? (150 - l2) / (255 - l2) : 0;
      c.colA.setRGB(a[0] * kd / 255, a[1] * kd / 255, a[2] * kd / 255, THREE.SRGBColorSpace);
      c.colB.setRGB(...bl.map(v => (v + (255 - v) * kl) / 255), THREE.SRGBColorSpace);
    }
  });
  return c;
});
const hitMeshes = cards.flatMap(c => [c.ttl, c.img, c.back]);

/* ---------- titles: every project is its own name in the lettering, drawn once on a canvas (white letters, black shadow: the shader colours them) ---------- */
const TILT = [[-7, 0.02, 1.08], [6, 0.07, 1], [-4, -0.03, 1.1], [8, 0.05, 1], [-9, -0.05, 1.12], [5, 0.06, 1], [-6, -0.02, 1.06]];
function titleLines(name) {
  const ws = name.split(/\s+/).filter(w => !/^[\u2014\u2013\u00b7-]$/.test(w));
  const max = Math.max(...ws.map(w => w.length), Math.ceil(Math.sqrt(ws.join(' ').length * 2.6)));
  const out = []; let cur = '';
  ws.forEach(w => { if (cur && (cur + ' ' + w).length > max) { out.push(cur); cur = w; } else cur = cur ? cur + ' ' + w : w; });
  if (cur) out.push(cur);
  return out;
}
const icoImg = (p, col) => new Promise(res => {
  const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null);
  im.src = 'data:image/svg+xml;utf8,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160" viewBox="-8 -8 116 116" fill="${col}" color="${col}" fill-rule="evenodd">` + ICON[PICON[p.id] || 'star'].replace(/var\(--paper\)/g, col === '#fff' ? '#000' : '#fff') + '</svg>');
});
async function buildTitle(c) {                       // a tag: one spray colour, soft at the edge, paint running down from the letters
  const iw = await icoImg(c.p, '#fff');
  const F = 190, pad = F * 0.5, lh = F * 0.98, sp = F * 0.26, ics = F * 0.6, tail = F * 0.55;
  const cvs = document.createElement('canvas'), x = cvs.getContext('2d'), font = `${F}px "Sedgwick Ave Display", "Covered By Your Grace", cursive`;
  const setF = () => { x.font = font; x.textAlign = 'center'; x.textBaseline = 'alphabetic'; x.lineJoin = x.lineCap = 'round'; x.fillStyle = x.strokeStyle = x.shadowColor = '#fff'; };
  setF();
  let sd = 7; for (const ch of c.p.name) sd = (sd * 31 + ch.charCodeAt(0)) % 2147483647; const R = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
  const lines = titleLines(c.p.name).map(l => {
    const gl = []; let cx = 0, n = 0;
    for (const ch of l) { if (ch === ' ') { cx += sp; n = 0; continue; } const w = x.measureText(ch).width; gl.push({ ch, x: cx + w / 2, t: TILT[n++ % 7] }); cx += w * 0.97; }
    return { gl, w: cx };
  });
  const last = lines[lines.length - 1]; if (iw) last.w += ics + F * 0.1;
  const W = Math.max(...lines.map(l => l.w)) + pad * 2, H = lines.length * lh + pad * 2 + tail;
  cvs.width = Math.ceil(W); cvs.height = Math.ceil(H); setF();
  const pass = (lw, blur, al, im) => {
    x.lineWidth = lw; x.shadowBlur = blur; x.globalAlpha = al;
    lines.forEach((l, k) => {
      const x0 = (W - l.w) / 2, y0 = pad + F * 0.8 + k * lh;
      for (const g of l.gl) { x.save(); x.translate(x0 + g.x, y0 + g.t[1] * F * 0.6 - F * 0.3); x.rotate(g.t[0] * 0.55 * Math.PI / 180); x.fillText(g.ch, 0, F * 0.3); x.strokeText(g.ch, 0, F * 0.3); x.restore(); }
      if (im && l === last) { x.save(); x.translate(x0 + l.w - ics / 2, y0 - F * 0.34); x.rotate(0.2); x.drawImage(im, -ics / 2, -ics / 2, ics, ics); x.restore(); }
    });
    x.shadowBlur = 0; x.globalAlpha = 1;
  };
  x.fillStyle = x.strokeStyle = '#000'; pass(F * 0.26, 0, 1, null); x.fillStyle = x.strokeStyle = '#fff';   // die-cut edge: the shader paints this white, so the tag reads over any cover
  pass(F * 0.1, F * 0.16, 0.45, null);                                                   // the cloud of paint round the stroke
  pass(F * 0.065, F * 0.025, 1, iw);
  const px = x.getImageData(0, 0, cvs.width, cvs.height).data, ink = (a, b) => px[(Math.round(b) * cvs.width + Math.round(a)) * 4 + 3] > 200;
  lines.forEach((l, k) => { const x0 = (W - l.w) / 2, yb = pad + F * 0.86 + k * lh; for (const g of l.gl) {
    if (R() > 0.42) continue;
    const dx = x0 + g.x + (R() - 0.5) * F * 0.2; let y = yb; while (y > yb - F * 0.5 && !ink(dx, y)) y--; if (y <= yb - F * 0.5) continue;
    const len = F * (0.12 + R() * R() * (k === lines.length - 1 ? 0.75 : 0.35)), lw = F * (0.028 + R() * 0.022);
    x.lineWidth = lw; x.beginPath(); x.moveTo(dx, y - 2); x.lineTo(dx, y + len); x.stroke(); x.beginPath(); x.arc(dx, y + len + lw * 0.25, lw * 0.75, 0, 7); x.fill();
  } });
  for (let k = 0; k < 170; k++) { x.globalAlpha = 0.25 + R() * 0.5; x.beginPath(); x.arc(pad * 0.3 + R() * (W - pad * 0.6), pad * 0.3 + R() * (H - tail - pad * 0.6), 0.8 + R() * R() * 4.5, 0, 7); x.fill(); }   // spatter
  x.globalAlpha = 1;
  const t = new THREE.CanvasTexture(cvs); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const ar = W / H; c.tw = Math.min(1.9, 0.95 * ar); c.th = c.tw / ar; c.uAspT.value = ar;
  c.ttl.material.map = c.side.map = t; c.ttl.material.needsUpdate = c.side.needsUpdate = true;
  c.tg.children.forEach(m => { m.visible = m === c.ttl; });                               // flat on the wall: no block letters behind it
  c.tg.visible = true;
  const lc = document.createElement('canvas'); lc.width = 900; lc.height = 117; const y = lc.getContext('2d');     // label-maker tape: the facts, in the page's own mono
  y.fillStyle = '#ffe100'; y.fillRect(0, 0, 900, 117); y.fillStyle = '#0a0a10'; y.textBaseline = 'middle'; y.font = '600 46px "IBM Plex Mono", monospace'; try { y.letterSpacing = '2px'; } catch (_) {}
  let l1 = [c.p.client, c.p.year, c.p.role].filter(Boolean).join(' \u00b7 ').toUpperCase(); while (y.measureText(l1).width > 840 && l1.length > 4) l1 = l1.slice(0, -2) + '\u2026'; y.fillText(l1, 30, 62);
  const lt = new THREE.CanvasTexture(lc); lt.colorSpace = THREE.SRGBColorSpace; lt.anisotropy = t.anisotropy; c.lab.material.map = lt; c.lab.material.needsUpdate = true; c.lab.visible = true;
  const nc = document.createElement('canvas'); nc.width = nc.height = 256; const z = nc.getContext('2d');           // price-sticker burst with the project's number
  z.beginPath(); for (let k = 0; k < 28; k++) { const a = k * Math.PI / 14, rr = k % 2 ? 100 : 122; z.lineTo(128 + Math.cos(a) * rr, 128 + Math.sin(a) * rr); } z.closePath(); z.fillStyle = '#1740ff'; z.fill(); z.lineJoin = 'round'; z.strokeStyle = '#0a0a10'; z.lineWidth = 6; z.stroke();
  z.fillStyle = '#fff'; z.textAlign = 'center'; z.textBaseline = 'middle'; z.font = '900 104px Archivo, Arial, sans-serif'; try { z.fontStretch = 'semi-condensed'; } catch (_) {} z.fillText(String(c.i + 1).padStart(2, '0'), 128, 136);
  const nt = new THREE.CanvasTexture(nc); nt.colorSpace = THREE.SRGBColorSpace; nt.anisotropy = t.anisotropy; c.num.material.map = nt; c.num.material.needsUpdate = true; c.num.visible = true;
}
const fontsIn = document.fonts && document.fonts.load ? Promise.all([document.fonts.load('120px "Sedgwick Ave Display"'), document.fonts.load('600 34px "IBM Plex Mono"'), document.fonts.load('900 104px Archivo')]).catch(() => {}) : Promise.resolve();
Promise.race([fontsIn, new Promise(r => setTimeout(r, 4000))]).then(() => cards.forEach(buildTitle));

/* ---------- living covers: animated GIFs, and a few cards that flip through their own gallery ---------- */
async function animateGif(c, file) {
  if (!('ImageDecoder' in window)) return;                       // older browsers keep the still frame
  try {
    const res = await fetch(B64[file] || 'img/' + file);
    const dec = new ImageDecoder({ data: res.body, type: 'image/gif' });
    await dec.tracks.ready;
    const n = dec.tracks.selectedTrack.frameCount; if (n < 2) return;
    const frames = [];
    for (let i = 0; i < n; i++) {
      const { image } = await dec.decode({ frameIndex: i });
      frames.push({ bmp: await createImageBitmap(image), d: Math.max((image.duration || 100000) / 1e6, 0.12) });
      image.close();
    }
    const cv = document.createElement('canvas'); cv.width = frames[0].bmp.width; cv.height = frames[0].bmp.height;
    const ctx = cv.getContext('2d'); ctx.drawImage(frames[0].bmp, 0, 0);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = renderer.capabilities.getMaxAnisotropy();
    c.img.material.map = t; c.img.material.needsUpdate = true;
    c.anim = { frames, ctx, tex: t, i: 0, next: 0 };
  } catch (_) {}
}
const LIVE_COVERS = false;   // covers stay still: moving ones were too much to look at
if (LIVE_COVERS) cards.forEach(c => { if (/\.gif$/i.test(c.p.cover)) animateGif(c, c.p.cover); });
const SLIDES = LIVE_COVERS ? ['google-skills', 'pixel-watch', 'chevy-ev', 'diskhe', 'fitbit-air'] : [];
function loadSlides() {
  if (location.protocol === 'file:' || reduce) return;           // gallery images are not embedded for double-click mode
  const ld = new THREE.TextureLoader();
  cards.filter(c => SLIDES.includes(c.p.id)).forEach((c, k) => {
    c.slides = []; c.si = 0; c.flip = 0; c.flipT = 0; c.swap = false; c.sNext = clock.elapsedTime + 4 + k * 1.7;
    c.p.images.filter(f => !/^ctx-/.test(f) && !/\.gif$/i.test(f)).slice(0, 4).forEach((f, n) => ld.load(/^https?:/.test(f) ? f : 'img/' + f, t => {
      t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = renderer.capabilities.getMaxAnisotropy();
      c.slides[n] = { t, ar: t.image.width / t.image.height };
    }));
  });
}
function tickCovers(c, t) {
  const a = c.anim;
  if (a && t > a.next) { a.i = (a.i + 1) % a.frames.length; a.ctx.drawImage(a.frames[a.i].bmp, 0, 0); a.tex.needsUpdate = true; a.next = t + a.frames[a.i].d; }
  if (!c.slides) return;
  if (t > c.sNext && S.sel < 0 && S.hover !== c.i && match(c.p)) { c.sNext = t + 6 + (c.seed % 5); c.flipT += Math.PI * 2; c.swap = true; }
  if (c.swap && c.flipT - c.flip < Math.PI * 1.5) {                // swap while the card shows its back
    c.swap = false;
    let n = c.si; for (let k = 0; k < 4; k++) { n = (n + 1) % 4; if (c.slides[n]) break; }
    const s = c.slides[n]; if (!s) return; c.si = n;
    c.fit(s.ar);
    c.img.material.map = s.t; c.img.material.needsUpdate = true;
  }
}

const farT = { value: 0 };
/* halftone dissolve: cards break into shrinking print dots that turn ink blue. Distance uses the same language: a far cover is a coarse dot screen */
for (const c of cards) {
  c.uDis = { value: 1 }; c.uSeed = { value: c.seed }; c.uAsp = { value: 1 }; c.uFar = { value: 0 };
  for (const m of [c.img.material, c.back.material]) {
    m.onBeforeCompile = sh => {
      sh.uniforms.uDis = c.uDis; sh.uniforms.uSeed = c.uSeed; sh.uniforms.uAsp = c.uAsp; sh.uniforms.uFar = c.uFar; sh.uniforms.uFt = farT;
      sh.vertexShader = 'varying vec2 vDu;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vDu = uv;');
      sh.fragmentShader = `varying vec2 vDu; uniform float uDis, uSeed, uAsp, uFar, uFt;
        float dh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float dn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
          return mix(mix(dh(i), dh(i + vec2(1., 0.)), f.x), mix(dh(i + vec2(0., 1.)), dh(i + vec2(1., 1.)), f.x), f.y); }
        ` + sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
        #ifdef USE_MAP
        if (uFar > .01) {                                                       // far away it is a print screen: loose dots of its own colours, no sheet and no edge, closing up into the picture as it comes near
          float fn = mix(46., 15., uFar);
          vec2 fp = vec2(vDu.x * uAsp, vDu.y), fq = mat2(.7071, -.7071, .7071, .7071) * (fp * fn), fc = mat2(.7071, .7071, -.7071, .7071) * ((floor(fq) + .5) / fn);
          vec2 fuv = vec2(fc.x / uAsp, fc.y);
          if (fuv.x < 0. || fuv.x > 1. || fuv.y < 0. || fuv.y > 1.) discard;
          vec3 cell = texture2D(map, fuv).rgb; float lum = dot(cell, vec3(.3, .59, .11));
          float rad = mix(.78, .2 + .3 * (1. - lum) + .08 * dh(floor(fq) + uFt), smoothstep(0., .7, uFar));
          if (length(fract(fq) - .5) > rad) discard;
          cell = mix(vec3(lum), cell, 1.35);
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuse * cell, smoothstep(0., .5, uFar));
        }
        #endif
        vec2 hq = mat2(.7071, -.7071, .7071, .7071) * (vec2(vDu.x * uAsp, vDu.y) * 26.);
        vec2 hc = floor(hq);
        float hThr = (vDu.x * .45 + (1. - vDu.y) * .55) * .62 + dn(hc * .33 + uSeed) * .38;
        float hK = clamp((uDis * 1.5 - hThr) / .5, 0., 1.);
        if (hK > 0. && length(fract(hq) - .5) > (1. - hK) * .76) discard;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.012, .03, .66), smoothstep(.15, .85, hK));`);
    };
    m.customProgramCacheKey = () => 'dissolve';
  }
  const dis = c.img.material.onBeforeCompile;                      // the title breaks up the same way, and gets its two colours here
  c.ttl.material.onBeforeCompile = sh => {
    dis(sh); sh.uniforms.uAsp = c.uAspT; sh.uniforms.uSh = c.uSh;
    sh.fragmentShader = 'uniform vec3 uSh;\n' + sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
        #ifdef USE_MAP
        diffuseColor.rgb = mix(uSh, diffuse, texture2D(map, vMapUv).r);
        #endif`);
  };
  c.ttl.material.customProgramCacheKey = () => 'dissolveT';
  c.side.onBeforeCompile = sh => {
    dis(sh); sh.uniforms.uAsp = c.uAspT;
    sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
        #ifdef USE_MAP
        if (texture2D(map, vMapUv).r < .5) discard;
        diffuseColor.rgb = diffuse;
        #endif`);
  };
  c.side.customProgramCacheKey = () => 'dissolveS';
}

/* ---------- backdrop: slow clouds of colour noise behind the grid ---------- */
const skyMat = new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
  uniforms: { uT: { value: 0 }, uTh: { value: 0 }, uBk: { value: 0 }, uMouse: { value: new THREE.Vector2() } },
  vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
  fragmentShader: `varying vec3 vD; uniform float uT, uTh, uBk; uniform vec2 uMouse;
    float h3(vec3 p){ return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
    float n3(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
      return mix(mix(mix(h3(i), h3(i + vec3(1., 0., 0.)), f.x), mix(h3(i + vec3(0., 1., 0.)), h3(i + vec3(1., 1., 0.)), f.x), f.y),
                 mix(mix(h3(i + vec3(0., 0., 1.)), h3(i + vec3(1., 0., 1.)), f.x), mix(h3(i + vec3(0., 1., 1.)), h3(i + vec3(1., 1., 1.)), f.x), f.y), f.z); }
    float fbm(vec3 p){ float a = .5, s = 0.; for (int i = 0; i < 4; i++) { s += a * n3(p); p = p * 2.03 + 7.1; a *= .5; } return s; }
    void main(){
      vec3 p = vD * 2.2 + vec3(uMouse * .25, 0.);
      vec3 w = vec3(fbm(p + uT * .05), fbm(p + 4.2 - uT * .04), fbm(p + 9.7 + uT * .03));       // domain warp
      float n = fbm(p + w * 1.6 + uT * .02), m = fbm(p * 1.7 - w + 3.3);
      vec3 paper = vec3(.945, .933, .902), dark = vec3(.031, .031, .055);
      vec3 lA = vec3(.04, .49, .49), lB = vec3(1., .9, 0.), lC = vec3(.05, .18, .84);
      vec3 dA = vec3(.1, .2, 1.), dB = vec3(.75, .1, .95), dC = vec3(0., .85, .75);
      float k1 = smoothstep(.42, .78, n), k2 = smoothstep(.5, .85, m), k3 = smoothstep(.55, .9, w.x);
      vec3 light = paper; light = mix(light, lA, k1 * .08); light = mix(light, lB, k2 * .1); light = mix(light, lC, k3 * .05);
      vec3 night = dark + dA * k1 * .2 + dB * k2 * .13 + dC * k3 * .08;
      night = mix(night, vec3(0.), uBk);                                   // full black: the clouds are barely-there smoke
      vec3 col = mix(light, night, uTh);
      float g = h3(vec3(gl_FragCoord.xy, floor(uT * 14.))) - .5;                                   // film grain
      float fib = n3(vec3(gl_FragCoord.xy * vec2(.9, .12), 3.)) - .5;                              // paper fibre
      float spk = step(.988, h3(vec3(floor(gl_FragCoord.xy / 2.), 5.)));                           // speckles
      col += (g * mix(.11, .075, uTh) + fib * mix(.05, .025, uTh)) * (1. - uBk * .7);
      col = mix(col, mix(col * .72, col + .16 + uBk * .5, uTh), spk);
      gl_FragColor = vec4(pow(max(col, 0.), vec3(2.2)), 1.);
    }`,
});
const sky = new THREE.Mesh(new THREE.SphereGeometry(45, 32, 20), skyMat); sky.renderOrder = -10; sky.frustumCulled = false; scene.add(sky);

/* ---------- state ---------- */
const S = { mode: 'orbit', filter: 'featured', sel: -1, hover: -1, scroll: 0, vel: 0, mx: 0, my: 0, px: 0, py: 0, intro: reduce ? 1 : 0, started: false, shift: 0, shiftT: 0, blur: 18, hu: 0.5, hv: 0.5, theme: 0, th: 0, black: 0, bk: 0, spinT: 0, spin: 0, boost: 0 };
const cPaper = new THREE.Color(PAPER), cDark = new THREE.Color(0x08080e), cBg = new THREE.Color(PAPER), cInk = new THREE.Color(INK), cNeon = new THREE.Color(0x5b6dff), cBlack = new THREE.Color(0x000000), cGrey = new THREE.Color(0xffffff), cGold = new THREE.Color(0xffbf1f), cEm = new THREE.Color(0xff8a00);
const match = p => S.filter === 'all' || (S.filter === 'featured' ? !!p.featured : p.group === S.filter);
/* the pieces that pass the filter close ranks, so a short selection still fills the room */
let LN = N;
function relayout() { let k = 0; cards.forEach(c => { c.li = match(c.p) ? k++ : c.i; }); LN = Math.max(k, 1); }
relayout();
const wrapPi = a => Math.atan2(Math.sin(a), Math.cos(a));
const mod = (v, m) => ((v % m) + m) % m;
const tp = new THREE.Vector3(), tr = new THREE.Vector3();
const tQ = new THREE.Quaternion(), tQ2 = new THREE.Quaternion(), tQid = new THREE.Quaternion(), tE = new THREE.Euler(), heroEl = $('.statement'); let heroR = null, heroNext = 0;

function target(c, t) {
  const i = c.li, N = LN; let sc = 1;
  if (S.sel === i) {
    tp.set(0, 0.4, camZ - 3.2);      // flies at the camera; the pile of prints takes over from there
    tr.set(0, 0, 0);
    return 1.2;
  }
  if (S.mode === 'orbit') {
    const two = N > 10, ring = two ? i % 2 : 0, n = two ? Math.ceil(N / 2) : N;      // a short selection is one tilted ring, like a halo: it passes over my head at the back and under my knees at the front, so it never hides me; everything adds a second ring tilted the other way, crossing the first
    const a = (Math.floor(two ? i / 2 : i) / n) * Math.PI * 2 + ring * (Math.PI / n) + S.scroll;
    const R = (aspect < 1 ? 2.9 : two ? 4.5 : 3.9) + ring * 0.4;      // close round me: one cluster, not pieces spread over the room
    tp.set(Math.sin(a) * R, (ring ? 1.0 + Math.cos(a) * 0.9 : 0.7 - Math.cos(a) * 1.7) + Math.sin(t * 0.6 + c.seed) * 0.06, Math.cos(a) * R);
    tr.set(0, Math.sin(a) * 0.55, Math.sin(t * 0.4 + c.seed) * 0.02);     // turned a little at the sides, flat to you at the back: never edge-on
    sc = aspect < 1 ? 0.6 : two ? 0.62 : 0.72;
  } else if (S.mode === 'wall') {
    const cols = aspect > 1.45 ? 4 : aspect > 0.95 ? 3 : 2, rows = Math.ceil(N / cols);
    const gx = 2.55, gy = 2.15, Hh = Math.max(rows * gy, 8.6);
    const x = ((i % cols) - (cols - 1) / 2) * gx;
    const y = mod(-(Math.floor(i / cols)) * gy + S.scroll * 1.6 + Hh / 2, Hh) - Hh / 2;
    tp.set(x, y, 3.3 - x * x * 0.07);
    tr.set(-y * 0.03, -x * 0.09, 0);
    sc = cols === 2 ? 0.72 : 0.9;
  } else {
    const a = S.scroll * 0.5, d = c.drift, cs = Math.cos(a), sn = Math.sin(a);
    tp.set(d.x * cs + d.z * sn + Math.sin(t * 0.31 + c.seed) * 0.5, d.y + Math.cos(t * 0.27 + c.seed * 2) * 0.55, -d.x * sn + d.z * cs);
    tr.set(c.tilt.x + Math.sin(t * 0.23 + c.seed) * 0.25, c.tilt.y + Math.sin(t * 0.11 + c.seed * 3) * 0.35 + Math.cos(t * 0.19 + c.seed) * 0.3, c.tilt.z);   // sways but never turns its white back to you
    if (aspect < 1) { tp.x *= 0.45; sc = 0.75; }
  }
  tp.x += S.shift;               // a left panel is open: the whole orbit slides right with the disc
  if (S.hover === i) { sc *= 1.1; tr.y += (S.hu - 0.5) * 0.7; tr.x += (S.hv - 0.5) * 0.5; }   // leans toward the cursor
  return sc;
}

/* ---------- frame ---------- */
const clock = new THREE.Clock(), bubble = $('.bubble');
// what I say: design, this portfolio, and The Office. It changes every now and then, never in order.
const LINES = [
  ['Bears.', 'Beets.', 'Brand guidelines.'],
  ["That's what", 'the client said.'],
  ['Make the logo bigger?', 'No, God,', 'please no!'],
  ['I declare...', 'final_v7!'],
  ['Identity theft', 'is not a joke.', 'Neither is kerning.'],
  ["I'm not superstitious,", "but I'm a little", 'grid-stitious.'],
  ['Why are you', 'the way that', 'you align?'],
  ['You miss 100%', 'of the pixels', "you don't push."],
  ['Sometimes I start', "a layout and don't know", "where it's going."],
  ['Feared or loved?', 'Easy. Both.', 'Like Helvetica.'],
  ['False.', "That's not", 'the final file.'],
  ['Dunder Mifflin,', 'this is Nano.'],
  ['I am ready', 'to face any brief', 'ever.'],
  ['Scroll down.', "It's a", 'portfolio.'],
  ['Did I stutter?', 'No Comic Sans.'],
  ['I understand nothing.', 'Love the brief.'],
  ['Parkour!', '...to the next', 'project.'],
  ['It is your birthday.', 'Set in Helvetica.'],
  ['Worst.', 'Brief.', 'Ever.'],
  ["I didn't do it.", 'The client did.'],
  ['Mmm...', 'negative space.'],
  ["Everything's", 'coming up Nano!'],
  ["D'oh!", 'Wrong artboard.'],
  ["It's not a typo.", "It's a perfectly", 'cromulent word.'],
];
let bubOff = 0, lineI = 0, bubT = 0, hovT = 0;
function setLines(ls) {
  bubble.querySelectorAll('.blob').forEach(n => n.remove());
  bubble.insertAdjacentHTML('beforeend', ls.map(l => `<span class="blob">${blobHTML(l)}</span>`).join(''));
}
function say(ls) {                                // shut up for a beat, swap, speak again
  bubOff = 1; clearTimeout(bubT);
  bubT = setTimeout(() => { setLines(ls); bubOff = 0; }, 380);
}
function randomLine() { let i; do i = Math.floor(Math.random() * LINES.length); while (i === lineI); lineI = i; return LINES[i]; }
// point at a piece and I have something to say about it
function hoverLine(p) {
  const o = p.group === 'photo'
    ? [['I shot that.', 'With a camera.', 'Fact.'], [p.name + '.', 'No filter.', 'Okay, one filter.']]
    : [['Made for', p.client + '.', 'They said yes.'], ['Oh, ' + p.name + '.', 'Good choice.']];
  o.push(['Click it.', "I'll wait."], ['That one?', 'My favourite.', "Don't tell the others."], [p.year + '.', 'Simpler times.']);
  return o[Math.floor(Math.random() * o.length)];
}
(function nextLine() {
  setTimeout(() => {
    if (!document.hidden && S.hover < 0) say(randomLine());
    nextLine();
  }, 4500 + Math.random() * 7000);
})();
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
const ease = x => 1 - Math.pow(1 - x, 4);

function frame() {
  const dt = Math.min(clock.getDelta(), 0.05), t = clock.elapsedTime;
  if (S.started && S.intro < 1) S.intro = Math.min(1, S.intro + dt / 2.6);
  const e = ease(S.intro);

  S.vel *= Math.pow(0.03, dt);
  S.scroll += S.vel * dt;
  if (!reduce && S.sel < 0 && S.hover < 0 && S.mode !== 'wall' && !dragging) S.scroll += dt * 0.07;

  S.px += (S.mx - S.px) * (1 - Math.exp(-4 * dt));
  S.py += (S.my - S.py) * (1 - Math.exp(-4 * dt));
  S.shift += (S.shiftT - S.shift) * (1 - Math.exp(-4 * dt));
  camera.position.set(S.px * 0.9, -S.py * 0.55, camZ + (1 - e) * 22);
  camera.lookAt(0, 0, 0);

  // centre piece
  const wall = S.mode === 'wall';
  const k = 1 - Math.exp(-3 * dt);
  centre.position.z += ((wall ? -5 : 0) - centre.position.z) * k;
  centre.position.x += ((S.sel >= 0 ? 0 : S.shift) - centre.position.x) * k;
  const cs = (aspect < 1 ? 0.72 : 1) * (0.3 + 0.7 * e);
  centre.scale.setScalar(cs);
  cd.rotation.z = -t * 0.5 - S.scroll * 1.2;
  S.meIn = ease(THREE.MathUtils.clamp(S.intro * 1.6 - 0.3, 0, 1));    // me, my turntable and the glitch stay out of the loading screen
  cdTilt.scale.setScalar(S.meIn + 0.0001); cdTilt.visible = S.meIn > 0.001;
  cdTilt.rotation.x = -0.45 + S.py * 0.25; cdTilt.rotation.y = 0.4 + S.px * 0.35;
  cdMat.uniforms.uT.value = t; cdMat.uniforms.uTilt.value = S.px * 0.25 + S.scroll * 0.1;
  S.spin += (S.spinT - S.spin) * (1 - Math.exp(-5 * dt)); S.boost *= Math.pow(0.12, dt);
  cd.rotation.z -= S.spin * 3;
  face.rotation.set(S.py * 0.3, S.px * 0.45 + S.spin, Math.sin(t * 0.8) * 0.04);
  face.position.y = Math.sin(t * 1.1) * 0.08 + S.boost * 0.5;
  face.scale.setScalar((S.hover === -2 ? 1.08 : 1) + S.boost * 0.35);
  if (me.visible) {
    face.scale.set(0.85, 2.1, 1); face.rotation.set(0, 0, 0);
    const ms = ME_SCALE * ((S.hover === -2 ? 1.04 : 1) + S.boost * 0.12);
    me.rotation.set(0, t * 0.45 + S.px * 0.6 + S.spin + S.scroll * 1.2, 0);      // always turning, like a record
    me.position.y = ME_Y + S.boost * 0.35;
    me.scale.setScalar(ms * S.meIn + 0.0001);   // nothing of me (or the glitch) while the page loads: I grow in with the work
    meU.uTh.value = S.th; meU.uT.value = t;
    // the CD lies down and becomes the turntable under my feet
    cdTilt.rotation.set(-1.34 + S.py * 0.12, 0, 0);
    cdTilt.position.set(0, ME_Y - ME_H / 2 * ME_SCALE - 0.02, me.position.z);
    propU.uTh.value = S.th; propU.uT.value = t;
    for (const pr of props) {                                           // each one stands on the disc, faces you, and wobbles when poked
      pr.w *= 0.95; const jw = 1 + Math.sin(t * 28) * 0.25 * pr.w, sz = pr.d.s * (S.hover === -3 - pr.mesh.userData.prop ? 1.1 : 1);
      pr.mesh.visible = pr.ok && S.meIn > 0.9;
      pr.mesh.position.set(pr.d.at[0], pr.d.at[1], 0).applyEuler(cdTilt.rotation).add(cdTilt.position); pr.mesh.position.y += sz * 0.4;
      pr.mesh.quaternion.copy(camera.quaternion); pr.mesh.scale.set(sz * jw, sz * (2 - jw), 1);
    }
  }

  // cards
  farT.value = reduce ? 0 : Math.floor(t * 8) * 1.7;
  for (const c of cards) {
    const born = THREE.MathUtils.clamp(S.intro * 2.2 - c.i * (1.1 / N), 0, 1);
    const sc = target(c, t) * ease(born);
    const kk = 1 - Math.exp(-c.k * dt);
    c.g.position.lerp(tp, kk);
    c.rot.lerp(tr, kk);
    tickCovers(c, t);
    if (c.slides) c.flip += (c.flipT - c.flip) * (1 - Math.exp(-4.5 * dt));
    c.g.rotation.set(c.rot.x, c.rot.y + (c.flip || 0), c.rot.z);
    c.s += (sc - c.s) * kk;
    c.g.scale.setScalar(Math.max(c.s, 0.001));
    const on = match(c.p);
    const op = S.sel >= 0 ? (S.sel === c.i ? 1 : 0.5) : on ? (S.hover >= 0 && S.hover !== c.i ? 0.55 : 1) : 1;
    c.op += (op - c.op) * (1 - Math.exp(-6 * dt));
    const disT = Math.max(1 - born, S.sel === c.i ? 1 : 0, on || S.sel >= 0 ? 0 : 1);
    c.uAsp.value = (c.w / c.h) || 1;
    c.uDis.value += (disT - c.uDis.value) * (1 - Math.exp(-(disT > c.uDis.value ? 3.2 : 2.2) * dt));
    const hf = 1 - 0.8 * c.hz;
    c.img.material.opacity = c.back.material.opacity = c.op * hf; c.lab.material.opacity = c.num.material.opacity = c.op * hf * (1 - Math.min(1, c.uDis.value * 2));
    const lw = THREE.MathUtils.clamp(c.w * 1.12, 1, 1.5); c.lab.scale.set(lw, lw * 0.13, 1); c.lab.position.set(0.06, -c.h / 2 - 0.03, 0.02); c.lab.rotation.z = -0.035;
    c.num.position.set(c.w / 2 - 0.03, c.h / 2 - 0.03, 0.03); c.num.rotation.z = -0.2; c.back.material.color.copy(c.colA).multiplyScalar(0.5 - 0.3 * S.th); c.lab.material.color.setScalar(1 - 0.4 * S.th); c.num.material.color.setScalar(1 - 0.3 * S.th);   // in the dark the tape and the shadow are turned down, or they glow into blank squares
    c.img.material.depthWrite = c.back.material.depthWrite = c.op * hf > 0.6;
    // the title is the card; the cover pops out from behind it when you point at it (the wall keeps covers up, titles as tags)
    const hv = S.hover === c.i, rvT = 1;
    c.rv += (rvT - c.rv) * (1 - Math.exp(-(rvT ? 12 : 7) * dt));
    c.tv += ((S.sel === c.i ? 0 : 1) - c.tv) * (1 - Math.exp(-9 * dt));
    if (t > heroNext) {                                             // where the words on the page are: titles step back when they drift over them
      heroNext = t + 0.4; heroR = null;
      for (const el of heroEl.children) { const r = el.getBoundingClientRect(); if (!r.width) continue; heroR = heroR ? [Math.min(heroR[0], r.left), Math.min(heroR[1], r.top), Math.max(heroR[2], r.right), Math.max(heroR[3], r.bottom)] : [r.left, r.top, r.right, r.bottom]; }
    }
    let hzT = 0;
    tr.copy(c.g.position).project(camera); const nx = tr.x, ny = tr.y;
    if (heroR && !hv && S.mode !== 'wall' && S.sel < 0) {
      const px = (tr.x + 1) / 2 * innerWidth, py = (1 - tr.y) / 2 * innerHeight;
      const dd = Math.hypot(Math.max(heroR[0] - px, 0, px - heroR[2]), Math.max(heroR[1] - py, 0, py - heroR[3]));
      hzT = 1 - THREE.MathUtils.smoothstep(dd, 20, 190);
    }
    c.hz += (hzT - c.hz) * (1 - Math.exp(-5 * dt));
    const e = c.rv, dc = camera.position.distanceTo(c.g.position);
    const farK = S.mode === 'wall' || hv || S.sel === c.i ? 0 : THREE.MathUtils.smoothstep(dc, camZ - 0.5, camZ + 3.6); c.uFar.value += (farK - c.uFar.value) * (1 - Math.exp(-5 * dt));
    c.back.material.opacity *= 1 - c.uFar.value;
    c.lab.material.opacity *= 1 - 0.7 * c.uFar.value; c.num.material.opacity *= 1 - 0.4 * c.uFar.value;
    c.tgo = (c.tgo || 0) + ((hv || S.sel === c.i || S.mode === 'wall' || NOHOVER ? 1 : 0) - (c.tgo || 0)) * 0.16;   // at rest a project is only its cover: the tag, the number and the tape come out for the one under the cursor
    c.lab.material.opacity *= c.tgo; c.num.material.opacity *= c.tgo; c.lab.visible = c.num.visible = c.tgo > 0.01;
    const ts = (1 - e * 0.3) * c.tv * (1 + (THREE.MathUtils.clamp(dc / camZ, 0.5, 1.6) - 1) * 0.6 * (1 - e)) * (1 - 0.3 * c.hz);   // near ones hold back, far ones stay readable
    c.cv.visible = e > 0.01; c.cv.scale.setScalar(Math.max(e, 0.001)); c.cv.rotation.z = (1 - e) * -0.4;
    c.tg.scale.set(Math.max(c.tw * ts, 0.001), Math.max(c.th * ts, 0.001), Math.max(ts, 0.001));
    c.tg.position.set((-c.w / 2 + c.tw * ts * 0.5 - 0.2) * e, (c.h / 2 - 0.02) * e, 0.02 + e * 0.07);   // the tag is slapped over the top-left corner of its sticker
    tQ.copy(c.g.quaternion).invert().multiply(camera.quaternion);    // it starts facing you, then turns as far as a solid word can and still be read: more at the edges of the room, and with the cursor
    const yw = THREE.MathUtils.clamp(-nx * 0.62 + S.px * 0.3 + Math.sin(t * 0.5 + c.seed) * 0.12, -0.85, 0.85) * (1 - e), pt = THREE.MathUtils.clamp(ny * 0.3 - S.py * 0.22, -0.45, 0.45) * (1 - e);
    tQ2.setFromEuler(tE.set(pt, yw, e * 0.06 + (1 - e) * Math.sin(t * 0.7 + c.seed) * 0.08 + (hv && !reduce ? (Math.floor(t * 9) % 2 ? 0.035 : -0.035) : 0)));
    c.tg.quaternion.copy(tQ).slerp(tQid, e).multiply(tQ2);
    c.ttl.material.opacity = c.side.opacity = c.op * (1 - 0.86 * c.hz) * c.tgo; c.ttl.visible = c.tgo > 0.01; c.side.depthWrite = c.side.opacity > 0.6;
    c.ttl.material.color.copy(c.colA); c.side.color.copy(c.ttl.material.color).multiplyScalar(0.42);
    c.uSh.value.setRGB(1, 1, 1);
    c.g.renderOrder = S.sel === c.i ? 5 : 0;
    // bend: cards are curved sheets and flex harder the faster the room spins
    const kT = S.sel === c.i ? 0.02 : (S.mode === 'wall' ? 0.07 : 0.2) + Math.min(Math.abs(S.vel), 4) * 0.1;
    c.kc += (kT - c.kc) * kk;
    for (const [m, w] of [[c.img, c.w], [c.back, c.w + 0.09], [c.ttl, c.tw * 0.35]]) {
      const pa = m.geometry.attributes.position;
      for (let j = 0; j < pa.count; j++) { const x = pa.getX(j) * w; pa.setZ(j, -c.kc * x * x); }
      pa.needsUpdate = true;
    }
  }

  // stars
  for (const st of stars) {
    const a = st.a + S.scroll * 0.6 + t * 0.04 * st.sp;
    tp.set(Math.sin(a) * st.r + S.shift, st.y + Math.sin(t * 0.5 + st.seed) * 0.3, Math.cos(a) * st.r);
    tr.copy(tp).project(camera);
    const dx = tr.x - S.mx, dy = tr.y + S.my, d = Math.hypot(dx * aspect, dy);
    if (d < 0.32 && tr.z < 1) { const f = (0.32 - d) / 0.32; st.spin += f * 30 * dt; st.off.x += (dx / (d + 0.001)) * f * 9 * dt; st.off.y += (dy / (d + 0.001)) * f * 9 * dt; }
    st.off.multiplyScalar(Math.pow(0.25, dt)); st.spin *= Math.pow(0.2, dt);
    st.m.position.copy(tp).add(st.off);
    st.m.rotation.y += (st.sp * 0.6 + st.spin) * dt; st.m.rotation.x = Math.sin(t * 0.4 + st.seed) * 0.5; st.m.rotation.z += st.spin * 0.4 * dt;
    st.m.scale.setScalar(st.s * 0.7 * ease(THREE.MathUtils.clamp(S.intro * 1.6 - 0.4, 0, 1)) + 0.0001);
  }

  // theme: light ↔ dark
  S.th += (S.theme - S.th) * (1 - Math.exp(-4 * dt));
  S.bk += (S.black - S.bk) * (1 - Math.exp(-4 * dt)); bkU.value = S.bk; skyMat.uniforms.uBk.value = S.bk;
  cBg.copy(cPaper).lerp(cDark, S.th).lerp(cBlack, S.bk);
  renderer.setClearColor(cBg); scene.fog.color.copy(cBg);
  roomMat.color.copy(cInk).lerp(cNeon, S.th).lerp(cGrey, S.bk); roomMat.opacity = (0.09 + S.th * 0.26) * (1 - 0.7 * S.bk);
  starMat.emissiveIntensity = S.th * 0.3 * (1 - S.bk); starMat.color.copy(cGold).lerp(cGrey, S.bk); cdMat.uniforms.uBk.value = S.bk;   // the stars glow less: they were pulling the eye off the work

  S.blur += (((openPanel ? 5 : S.sel >= 0 ? 9 : 0) + (1 - e) * 18) - S.blur) * (1 - Math.exp(-5 * dt));
  skyMat.uniforms.uT.value = t; skyMat.uniforms.uTh.value = S.th; skyMat.uniforms.uMouse.value.set(S.px, -S.py);
  sky.position.copy(camera.position);
  if (me.visible) {                                     // keep the censor mask in front of my face, turned to the camera
    me.updateMatrixWorld();
    headP.set(-0.01, 0.805, 0.16).applyMatrix4(me.matrixWorld);
    headQ.copy(camera.position).sub(headP).normalize();
    const ry = me.rotation.y, facing = Math.sin(ry) * headQ.x + Math.cos(ry) * headQ.z;      // 1 = looking at you, -1 = back turned
    // the speech bubble hangs off my mouth: it follows as I turn, swaps sides with my profile and goes quiet when my back is to you
    tp.set(-0.01, 0.775, 0.2).applyMatrix4(me.matrixWorld).project(camera);
    tr.set(-0.01, 0.8, 0).applyMatrix4(me.matrixWorld).project(camera);
    const bx = (tp.x * 0.5 + 0.5) * innerWidth, by = (-tp.y * 0.5 + 0.5) * innerHeight, bLeft = tp.x < tr.x - 0.002;
    if (bubble.dataset.side !== (bLeft ? 'l' : 'r')) bubble.dataset.side = bLeft ? 'l' : 'r';
    bubble.style.transform = `translate(${(bx + (bLeft ? -8 : 8)).toFixed(1)}px,${(by - 4).toFixed(1)}px) translate(${bLeft ? '-100%' : '0'},-100%)`;
    bubble.style.opacity = (THREE.MathUtils.smoothstep(facing, 0.05, 0.45) * (S.meIn > 0.9 && !bubOff ? 1 : 0)).toFixed(2);
    // turn me by hand and my outline lags behind in three flat colours, each a little later than the last; my own slow turn leaves nothing
    const dry = S.ry0 === undefined ? 0 : ry - S.ry0 - 0.45 * (t - S.rt0); S.ry0 = ry; S.rt0 = t;
    S.lag = THREE.MathUtils.clamp((S.lag || 0) * Math.exp(-7 * dt) + (reduce ? 0 : dry), -0.5, 0.5);
    const la = Math.min(Math.abs(S.lag) * 5, 1);
    tr.set(1, 0, 0).applyQuaternion(camera.quaternion); tp.set(0, 0, -1).applyQuaternion(camera.quaternion);
    meGhosts.forEach((gm, k) => {                       // flat copies of my shape, slid sideways behind me: only what pokes past my outline shows
      gm.visible = la > 0.03 && S.sel < 0; gm.material.opacity = la * [0.55, 0.38, 0.22][k];
      gm.position.copy(tr).multiplyScalar(-S.lag * 0.7 * (k + 1)).addScaledVector(tp, 0.35 + k * 0.05).applyAxisAngle(yAxis, -ry).divideScalar(me.scale.y || 1);
    });
    mask.position.copy(headP).addScaledVector(headQ, 0.32);
    mask.quaternion.copy(camera.quaternion);
    const ks = me.scale.y / ME_SCALE;
    mask.scale.set(ks * (0.62 + 0.38 * THREE.MathUtils.clamp(facing, 0, 1)), ks, 1);
    maskU.uT.value = t; maskU.uVis.value = THREE.MathUtils.smoothstep(facing, -0.5, 0.0);
    mask.visible = FACE_FX.mode === 'pixels' && maskU.uVis.value > 0.02;
    shades.visible = FACE_FX.mode === 'shades';
    const sj = reduce ? 0 : Math.floor(t * 5);                                                 // redrawn a few times a second, like every other marker line here
    shades.position.set(Math.sin(sj * 7.3) * 0.001, Math.sin(sj * 4.1) * 0.001, 0);
    scrib.visible = shades.visible && S.sel < 0; scrib.material.opacity += ((facing > -0.2 ? 1 : 0) - scrib.material.opacity) * (1 - Math.exp(-6 * dt));
    scrib.position.set(0.02, 0.84, 0.02).applyMatrix4(me.matrixWorld); scrib.quaternion.copy(camera.quaternion);
    scrib.rotateZ(Math.sin(sj * 3.7) * 0.06); scrib.scale.setScalar(0.7 * me.scale.y * (1 + Math.sin(sj * 6.1) * 0.03));
    post.mode(FACE_FX.mode === 'mosaic' ? 1 : 0);
    if (FACE_FX.mode !== 'pixels' && FACE_FX.mode !== 'shades' && S.sel < 0 && S.meIn > 0.5) {         // the other look: smear the whole head in the final pass
      headP.set(-0.01, 0.83, 0.1).applyMatrix4(me.matrixWorld); headQ.copy(headP); headQ.y += 0.2 * me.scale.y;
      headP.project(camera); headQ.project(camera);
      post.head(headP.x * 0.5 + 0.5, headP.y * 0.5 + 0.5, headP.z < 1 ? Math.abs(headQ.y - headP.y) * 0.5 : 0);
      // every so often, and only while I'm facing you, the signal clears for a blink
      if (S.peekT === undefined) { S.peekT = t + 5; S.peek0 = -9; }
      if (t > S.peekT && facing > 0.75) { S.peek0 = t; S.peekY = (Math.random() - 0.5) * 0.6; S.peekLen = 0.22 + Math.random() * 0.16; S.peekT = t + 6 + Math.random() * 7; }
      const pk = (t - S.peek0) / (S.peekLen || 1);
      post.peek(pk > 0 && pk < 1 ? pk : 0, S.peekY || 0);
    } else post.head(0.5, 0.5, 0);
  } else { mask.visible = false; scrib.visible = false; post.head(0.5, 0.5, 0); }
  post.render(t, S.blur, S.th);
  requestAnimationFrame(frame);
}

/* ---------- resize ---------- */
function resize() {
  const w = innerWidth, h = innerHeight;
  aspect = w / h;
  renderer.setSize(w, h, false);
  camera.aspect = aspect;
  camZ = aspect < 1 ? 13.5 : 10.5;
  camera.updateProjectionMatrix();
  post.size(w, h, renderer.getPixelRatio());
}
addEventListener('resize', resize); resize();

/* ---------- things left on my turntable: The Office and The Simpsons, printed with the same screens and ink line as me ---------- */
const propU = { uTh: { value: 0 }, uT: { value: 0 } };
const propMat = () => new THREE.ShaderMaterial({
  fog: false, uniforms: { uMap: { value: null }, uTh: propU.uTh, uT: propU.uT, uLook: lookU, uBk: bkU },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
  fragmentShader: `uniform sampler2D uMap; uniform float uTh, uT, uLook, uBk; varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float gh(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
    float soft(vec2 p, float r){ float s = 0.; for (int i = 0; i < 8; i++) { float an = float(i) * .7854; s += texture2D(uMap, p + vec2(cos(an), sin(an)) * r).a + texture2D(uMap, p + vec2(cos(an + .39), sin(an + .39)) * r * .5).a; } return s / 16.; }
    float screen(vec2 fc, float a, float cell){ float s = sin(a), c = cos(a); return length(fract(mat2(c, -s, s, c) * fc / cell) - .5); }
    void main(){
      vec4 s = texture2D(uMap, vUv); float a = s.a, ring = 0., inn = 1.;
      for (int i = 0; i < 12; i++) {                                       // the flat drawing has no line of its own: the ink outline is grown from its silhouette
        vec2 o = vec2(cos(float(i) * .5236), sin(float(i) * .5236));
        ring = max(ring, texture2D(uMap, vUv + o * .026).a); inn = min(inn, texture2D(uMap, vUv + o * .06).a);
      }
      float thin = 0.; for (int i = 0; i < 12; i++) thin = max(thin, texture2D(uMap, vUv + vec2(cos(float(i) * .5236), sin(float(i) * .5236)) * .011).a);
      if (max(a, mix(ring, thin, uLook)) < .5) discard;
      vec3 col = mix(vec3(.07, .07, .09), mix(vec3(.2, .34, 1.), vec3(1.), uBk), uTh);       // outline: ink on paper, the room's blue in the dark (a hairline in the grain look)
      if (a >= .5) {
        vec3 c = s.rgb; c = mix(vec3(dot(c, vec3(.299, .587, .114))), c, 1.4); c = floor(c * 4. + .5) / 4.;
        float d = clamp(1. - vUv.x * .6 + (vUv.y - .5) * .5, 0., 1.);     // lit from the top left
        float lum = dot(c, vec3(.299, .587, .114)) * mix(.6, 1., smoothstep(.25, .7, d));
        float r1 = sqrt(clamp(1. - lum, 0., 1.)) * .8;
        float k1 = 1. - smoothstep(r1 - .08, r1 + .08, screen(gl_FragCoord.xy, .262, 6.));
        col = mix(mix(vec3(.945, .933, .902), c, .55), c * .78, k1);
        float sh = smoothstep(.62, .3, d);
        float k2 = (1. - smoothstep(sh * .72 - .07, sh * .72 + .07, screen(gl_FragCoord.xy + 2.5, .785, 6.))) * step(.03, sh);
        col = mix(col, mix(vec3(.05, .18, .84), vec3(.03, .02, .16), uTh), k2 * .86);
        col += mix(vec3(1., .9, 0.) * .5, mix(vec3(.35, .55, 1.), vec3(.0), uBk) * 1.7, uTh) * (1. - inn) * .45;   // the same rim light
        // the grain look: the flat drawing is given a body. Its silhouette is read as a soft relief (thick in the middle, falling away at the rim), lit from the top left, and the light is laid down as noise
        vec2 l = normalize(vec2(-.62, .78));
        float bev = soft(vUv + l * .075, .06) - soft(vUv - l * .075, .06);                     // towards the light the edge is near: this side catches it
        float gd = clamp(.56 - bev * 1.25 + dot(vUv - .5, l) * .55, 0., 1.);
        vec2 gp = floor(gl_FragCoord.xy / 1.5) + mod(floor(uT * 6.), 61.) * vec2(17., 5.);
        float gA = gh(gp), gB = gh(gp + 191.7);
        float gsh = smoothstep(.62, .08, gd), ghi = smoothstep(.66, 1., gd);
        vec3 gcol = mix(vec3(dot(s.rgb, vec3(.299, .587, .114))), s.rgb, 1.15);
        gcol = mix(gcol, mix(vec3(.05, .06, .2), vec3(.02, .02, .09), uTh), step(gA, gsh * .9));
        gcol = mix(gcol, vec3(1., .98, .93), step(gB, ghi * .55));
        col = mix(col, gcol, uLook);
      }
      col += (hash(gl_FragCoord.xy + floor(uT * 12.) * 17.) - .5) * .16 * (1. - uLook * .6);
      col = mix(col, vec3(smoothstep(.2, .62, dot(col, vec3(.299, .587, .114)))), uBk);   // full black: photocopied, only black and white
      gl_FragColor = vec4(pow(max(col, 0.), vec3(2.2)), 1.);
    }`,
});
// at = where it sits on the disc (x, depth: negative is towards you) · s = size · tip = on hover · after = on click · line = what I say
const PROPS = [
  { at: [-1.55, -0.87], s: 0.62, tip: ['wait.', 'is that a stapler?'], after: ['identity theft', 'is not a joke, Jim'], line: ['Jim.', 'My stapler.', 'In jello. Again.'],
    svg: '<ellipse cx="50" cy="88" rx="44" ry="7" fill="#fff"/><path d="M14 86C14 42 30 22 50 22C70 22 86 42 86 86Z" fill="#ffd84a"/><g transform="rotate(-12 50 62)"><rect x="29" y="66" width="44" height="6" rx="2" fill="#1b1b22"/><path d="M29 64L66 51Q75 49 75 57V64Z" fill="#e23b2e"/></g><path d="M14 86C14 42 30 22 50 22C70 22 86 42 86 86Z" fill="#ffd84a" fill-opacity=".38"/><path d="M25 47Q29 34 40 29" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round"/>' },
  { at: [1.5, -0.95], s: 0.52, tip: ['a mug', 'read it'], after: ['he bought it', 'for himself'], line: ["World's best boss.", 'It says so', 'on the mug.'],
    svg: '<path d="M66 40h8a13 13 0 0 1 0 26h-8v-8h7a5 5 0 0 0 0-10h-7Z" fill="#fff"/><path d="M26 26h42v50a8 8 0 0 1-8 8H34a8 8 0 0 1-8-8Z" fill="#fff"/><ellipse cx="47" cy="27" rx="21" ry="5" fill="#5a3418"/><g font-family="Arial,Helvetica,sans-serif" font-weight="900" font-size="9" text-anchor="middle" fill="#1b1b22"><text x="47" y="50">WORLD’S</text><text x="47" y="61">BEST</text><text x="47" y="72">BOSS</text></g>' },
  { at: [-0.8, -1.6], s: 0.5, tip: ['a beet', 'from a certain farm'], after: ['fact:', 'beets are underrated'], line: ['Bears. Beets.', 'Battlestar', 'Galactica.'],
    svg: '<path d="M50 40C30 40 22 54 26 68C30 82 42 86 50 96C58 86 70 82 74 68C78 54 70 40 50 40Z" fill="#a3195b"/><path d="M48 42C40 30 30 24 24 10C36 14 46 24 50 40Z" fill="#3fae49"/><path d="M50 42C48 26 50 14 56 4C62 16 58 30 53 42Z" fill="#3fae49"/><path d="M52 42C60 32 68 26 80 18C76 30 66 38 55 44Z" fill="#3fae49"/><path d="M36 58Q44 54 50 60" fill="none" stroke="#7a0f43" stroke-width="2.5" stroke-linecap="round"/>' },
  { at: [0.85, -1.6], s: 0.56, tip: ['a trophy', 'very prestigious'], after: ['category:', 'whitest sneakers'], line: ['And the Dundie', 'goes to...', 'this layout.'],
    svg: '<rect x="28" y="78" width="44" height="16" rx="2" fill="#1b1b22"/><rect x="36" y="82" width="28" height="7" fill="#f2b632"/><rect x="45" y="60" width="10" height="20" fill="#f2b632"/><path d="M38 60L42 34H58L62 60Z" fill="#f2b632"/><circle cx="50" cy="24" r="9" fill="#f2b632"/><path d="M42 36L30 22l5-4L46 30Z M58 36L70 22l-5-4L54 30Z" fill="#f2b632"/>' },
  { at: [1.8, 0.25], s: 0.46, tip: ['mmm...', 'donut'], after: ['is there anything', 'they can’t do?'], line: ['Mmm...', 'kerning.'],
    svg: '<path fill-rule="evenodd" d="M50 14a36 36 0 1 0 0 72a36 36 0 1 0 0-72Z M50 40a10 10 0 1 0 0 20a10 10 0 1 0 0-20Z" fill="#d99a4e"/><path fill-rule="evenodd" d="M50 18C68 16 84 30 82 50C84 62 74 66 70 74C60 84 40 82 32 74C22 70 16 60 18 50C16 32 32 16 50 18Z M50 40a10 10 0 1 0 0 20a10 10 0 1 0 0-20Z" fill="#ff7eb6"/><g><rect x="30" y="33" width="9" height="3.4" rx="1.7" fill="#fff" transform="rotate(35 34 35)"/><rect x="58" y="26" width="9" height="3.4" rx="1.7" fill="#ffe14a" transform="rotate(-20 62 28)"/><rect x="68" y="46" width="9" height="3.4" rx="1.7" fill="#3f7bff" transform="rotate(70 72 48)"/><rect x="26" y="54" width="9" height="3.4" rx="1.7" fill="#3f7bff" transform="rotate(-50 30 56)"/><rect x="44" y="68" width="9" height="3.4" rx="1.7" fill="#fff" transform="rotate(10 48 70)"/><rect x="60" y="64" width="9" height="3.4" rx="1.7" fill="#ffe14a" transform="rotate(-40 64 66)"/><rect x="42" y="24" width="9" height="3.4" rx="1.7" fill="#3f7bff" transform="rotate(80 46 26)"/></g>' },
  { at: [-1.7, 0.55], s: 0.52, tip: ['a spray can', 'still wet'], after: ['shake well', 'before designing'], line: ['Shake well', 'before', 'designing.'],
    svg: '<rect x="34" y="34" width="32" height="56" rx="6" fill="#1a47ff"/><rect x="34" y="52" width="32" height="16" fill="#ffe14a"/><path d="M38 35Q50 22 62 35Z" fill="#d8d8de"/><rect x="45" y="14" width="10" height="12" rx="2" fill="#1b1b22"/><circle cx="26" cy="18" r="2.6" fill="#1a47ff"/><circle cx="17" cy="12" r="2" fill="#1a47ff"/><circle cx="19" cy="25" r="2" fill="#1a47ff"/><circle cx="31" cy="11" r="1.6" fill="#1a47ff"/><circle cx="10" cy="20" r="1.5" fill="#1a47ff"/>' },
  { at: [-1.9, -0.2], s: 0.48, tip: ['a pot of chili', 'careful'], after: ['the trick is to', 'undercook the onions'], line: ['Do not.', 'Drop.', 'The chili.'],
    svg: '<rect x="20" y="44" width="60" height="40" rx="8" fill="#8a8f9c"/><rect x="10" y="50" width="12" height="7" rx="3" fill="#8a8f9c"/><rect x="78" y="50" width="12" height="7" rx="3" fill="#8a8f9c"/><ellipse cx="50" cy="45" rx="30" ry="8" fill="#b3371f"/><circle cx="40" cy="44" r="3" fill="#e0862e"/><circle cx="57" cy="46" r="3" fill="#7a2413"/><path d="M40 30q-5-6 0-12M52 28q-5-6 0-12M64 30q-5-6 0-12" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round"/>' },
  { at: [1.25, 0.95], s: 0.5, tip: ['a teapot', 'teal, obviously'], after: ['there was a note', 'inside'], line: ['It came with', 'bonus gifts', 'inside.'],
    svg: '<path d="M22 58C22 40 34 34 50 34C66 34 78 40 78 58C78 76 66 84 50 84C34 84 22 76 22 58Z" fill="#1fb5a8"/><path d="M26 58C12 54 8 42 6 32l7-2C16 42 20 46 28 48Z" fill="#1fb5a8"/><path d="M76 46h8a12 12 0 0 1 0 24h-8v-7h7a5 5 0 0 0 0-10h-7Z" fill="#1fb5a8"/><rect x="34" y="28" width="32" height="8" rx="4" fill="#168f85"/><circle cx="50" cy="23" r="6" fill="#168f85"/><path d="M32 54Q36 44 46 41" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round"/>' },
  { at: [-1.1, 1.0], s: 0.5, tip: ['paper', 'a whole ream'], after: ['limitless paper', 'in a paperless world'], line: ['Limitless paper', 'in a paperless', 'world.'],
    svg: '<rect x="18" y="62" width="64" height="24" rx="2" fill="#fff" stroke="#1b1b22" stroke-width="3"/><path d="M18 70H82M18 78H82" stroke="#1b1b22" stroke-width="1.5"/><g transform="rotate(-6 52 51)"><rect x="22" y="38" width="60" height="26" rx="2" fill="#3f7bff"/><rect x="34" y="45" width="36" height="11" fill="#fff"/></g>' },
  { at: [1.85, -0.4], s: 0.42, tip: ['a pretzel', 'it is that day'], after: ['the works', 'all eighteen toppings'], line: ['I wake up early', 'for', 'Pretzel Day.'],
    svg: '<path d="M50 82C22 82 14 54 26 40C36 28 52 34 54 48C56 60 44 70 30 74M50 82C78 82 86 54 74 40C64 28 48 34 46 48C44 60 56 70 70 74" fill="none" stroke="#b4692a" stroke-width="10" stroke-linecap="round"/><g fill="#fff"><circle cx="28" cy="52" r="2"/><circle cx="72" cy="52" r="2"/><circle cx="50" cy="80" r="2"/><circle cx="40" cy="38" r="2"/><circle cx="60" cy="38" r="2"/><circle cx="50" cy="60" r="2"/></g>' },
  { at: [0, -1.9], s: 0.46, tip: ['una raba', 'fried calamari ring'], after: ['with lemon', 'always'], line: ['Rabas first,', 'then we talk.'],
    svg: '<ellipse cx="44" cy="58" rx="27" ry="21" fill="none" stroke="#d9952f" stroke-width="17"/><path d="M20 50C26 34 46 28 62 36" fill="none" stroke="#f3c463" stroke-width="5" stroke-linecap="round"/><g fill="#a8641a"><circle cx="18" cy="62" r="2"/><circle cx="30" cy="78" r="2"/><circle cx="52" cy="82" r="2"/><circle cx="70" cy="66" r="2"/><circle cx="66" cy="46" r="2"/><circle cx="40" cy="36" r="2"/><circle cx="24" cy="44" r="2"/></g><path d="M66 24a22 22 0 0 1 30 20Z" fill="#ffe14a" stroke="#e0b400" stroke-width="3" stroke-linejoin="round"/>' },
];
const props = PROPS.map((d, k) => {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), propMat());
  mesh.visible = false; mesh.userData.prop = k; centre.add(mesh);
  const pr = { d, mesh, ok: false, w: 0 };
  new THREE.TextureLoader().load('data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="384" height="384" viewBox="-6 -6 112 112">' + d.svg + '</svg>'), t => { mesh.material.uniforms.uMap.value = t; pr.ok = true; });
  return pr;
});
const propMeshes = props.map(p => p.mesh);
function pokeProp(k) {
  const pr = props[k]; pr.w = 1; say(pr.d.line);
  $('b', tip).textContent = pr.d.after[0]; $('span', tip).textContent = pr.d.after[1];
}

/* ---------- pointer ---------- */
const tip = $('#tip');
let dragging = false, down = null, moved = 0;
function pick(x, y) {
  ndc.set((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const hit = ray.intersectObjects(hitMeshes, false).find(h => match(P[h.object.userData.i]));
  if (hit && hit.uv) { S.hu = hit.uv.x; S.hv = hit.uv.y; }
  if (hit) return hit.object.userData.i;
  const ph = ray.intersectObjects(propMeshes, false)[0]; if (ph) return -3 - ph.object.userData.prop;   // -3 and below = the things on the turntable
  const f = face.visible && ray.intersectObject(face, false)[0];
  return f && f.uv && Math.hypot(f.uv.x - 0.5, f.uv.y - 0.5) < 0.42 ? -2 : -1;      // -2 = Nano himself
}
const SAY = ['hola!', 'ouch.', 'che, pará', 'hire me :)', 'otra vez?', 'designed, not generated', 'mate?', 'ok ok ok'];
let sayN = 0, sayT = 0;
function pokeFace(x, y) {
  S.spinT += Math.PI * 2; S.boost = 1; S.vel += 2.5;
  for (const st of stars) { st.spin += 14 + rnd() * 10; const a = rnd() * 6.283; st.off.x += Math.cos(a) * 2.2; st.off.y += Math.sin(a) * 2.2; }
  $('b', tip).textContent = SAY[sayN++ % SAY.length]; $('span', tip).textContent = 'nano says';
  tip.classList.add('on'); tip.style.transform = `translate(${x + 16}px,${y + 18}px)`;
  say(randomLine());
  clearTimeout(sayT); sayT = setTimeout(() => { if (S.hover < 0) tip.classList.remove('on'); }, 1500);
}
addEventListener('pointermove', e => {
  S.mx = (e.clientX / innerWidth) * 2 - 1; S.my = (e.clientY / innerHeight) * 2 - 1;
  post.move(e.clientX, e.clientY);
});
addEventListener('pointerdown', e => post.ripple(e.clientX, e.clientY));
function setHover(i, x, y) {
  if (i !== S.hover) {
    S.hover = i;
    clearTimeout(hovT); if (i >= 0) hovT = setTimeout(() => { if (S.hover === i) say(hoverLine(P[i])); }, 450);
    canvas.classList.toggle('hot', i >= 0 || i <= -2);
    tip.classList.toggle('on', i >= 0 || i <= -2);
    if (i === -2) { $('b', tip).textContent = tx('that’s me'); $('span', tip).textContent = tx('click, I dare you'); }
    if (i <= -3) { const pd = props[-3 - i].d; $('b', tip).textContent = pd.tip[0]; $('span', tip).textContent = pd.tip[1]; }
    if (i >= 0) { $('b', tip).textContent = P[i].name; $('span', tip).textContent = `${P[i].client} · ${P[i].year} — ${tx('open')}`; }
  }
  if (i >= 0 || i <= -2) tip.style.transform = `translate(${Math.min(x + 16, innerWidth - tip.offsetWidth - 8)}px,${y + 18}px)`;
}
canvas.addEventListener('pointerdown', e => { down = { x: e.clientX, y: e.clientY }; moved = 0; canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointermove', e => {
  S.mx = (e.clientX / innerWidth) * 2 - 1; S.my = (e.clientY / innerHeight) * 2 - 1;
  if (down) {
    const dx = e.clientX - down.x, dy = e.clientY - down.y;
    moved += Math.abs(dx) + Math.abs(dy);
    if (moved > 6 && S.sel < 0) {
      dragging = true; canvas.classList.add('drag'); setHover(-1);
      const d = S.mode === 'wall' ? -dy * 0.004 : dx * 0.006;
      S.scroll += d; S.vel = d * 40; hideHint();
    }
    down = { x: e.clientX, y: e.clientY };
  } else if (e.pointerType !== 'touch') setHover(S.sel < 0 ? pick(e.clientX, e.clientY) : -1, e.clientX, e.clientY);
});
canvas.addEventListener('pointerup', e => {
  if (!dragging && moved <= 6) {
    const i = pick(e.clientX, e.clientY);
    if (i >= 0 && i !== S.sel) openProject(i); else if (S.sel >= 0 || openPanel) closeAll(); else if (i === -2) pokeFace(e.clientX, e.clientY); else if (i <= -3) pokeProp(-3 - i);
  }
  down = null; dragging = false; canvas.classList.remove('drag');
});
canvas.addEventListener('pointerleave', () => setHover(-1));
addEventListener('wheel', e => {
  if (e.target.closest('.panel') || S.sel >= 0) return;
  S.vel += THREE.MathUtils.clamp(e.deltaY, -120, 120) * 0.012; hideHint();
}, { passive: true });
const hint = $('#hint');
const setHint = () => { hint.textContent = tx(S.mode === 'wall' ? 'scroll or drag to browse · click a piece to open it' : 'scroll or drag to spin · click a piece to open it'); };
function hideHint() { hint.classList.add('gone'); }

/* ---------- sheets ---------- */
const esc = s => String(s).replace(/[&<>"]/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[m]));
const sheet = $('#stage'), pileEl = $('#pile');
let openPanel = null;

/* project stage: a case page you scroll. The prints are laid out like a spread (one big, then a pair, then a trio…),
   never cropped; click any of them to see it as large as the screen allows. */
const pr = (n, s) => { const x = Math.sin(n * 127.1 + s * 311.7) * 43758.5453; return x - Math.floor(x); };
const scrollEl = $('#sScroll'), zoomEl = $('#zoom'), zoomImg = $('#zoomImg');
const wall = { figs: [], z: -1 };
const ROWS = [1, 2, 1, 3, 2];
// Behance keeps several sizes of each photo; if the big one is missing, step down. If none loads, drop the print.
window.imgFallback = el => {
  const s = el.src;
  if (s.includes('/1400_webp/')) el.src = s.replace('/1400_webp/', '/max_1200_webp/');
  else if (s.includes('/max_1200_webp/')) el.src = s.replace('/max_1200_webp/', '/disp/');
  else { const fig = el.closest('.pc'); if (fig) { fig.remove(); wall.figs = wall.figs.filter(f => f !== fig); countPrints(); } }
};
window.imgReady = el => {
  // when a size doesn't exist Behance answers with a blank 1400×500 card instead of an error: treat it as one
  if (el.naturalWidth === 1400 && el.naturalHeight === 500 && /behance\.net\/project_modules\/(1400_webp|max_1200_webp)\//.test(el.src)) return imgFallback(el);
  const fig = el.closest('.pc'); if (fig && el.naturalWidth) fig.style.setProperty('--ar', (el.naturalWidth / el.naturalHeight).toFixed(4)); };
const countPrints = () => { $('#sImg').textContent = `${wall.figs.length} ${wall.figs.length === 1 ? tx('piece') : tx('pieces')}`; };
const seen = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); seen.unobserve(e.target); } }), { root: scrollEl, rootMargin: '0px 0px -8% 0px' });
// the gaps beside a lone print get a line about the project, set like the titles
function sayings(p) {
  const role = tx(p.role || '').split(' · '), out = [];
  if (p.group === 'photo') out.push([tx('a'), tx('Photo series'), p.year], [tx('shot by'), 'Nano', role[1] || null]);
  else out.push([tx('made for'), p.client, p.year]);
  if (role[0]) out.push([tx('my part'), role[0], p.group === 'photo' ? null : role[1] || null]);
  out.push([tx('this is'), p.name, p.year]);
  return out;
}
function buildWall(p) {
  let html = '', n = 0, r = 0, si = 0;
  const be = p.images.length > 6 ? 4 : 2;                                // long galleries get half the giant words, so the prints can breathe
  const says = sayings(p), bands = [p.name, tx(p.client) + ' ' + p.year, tx(p.role || p.name).split(' · ')[0]];   // giant words that slide past behind the prints as you scroll
  while (n < p.images.length) {
    const k = Math.min(ROWS[r % ROWS.length], p.images.length - n);
    let figs = '';
    for (let j = 0; j < k; j++, n++) {
      const f = p.images[n];
      figs += `<figure class="pc" style="--tilt:${((pr(n, 2) - 0.5) * 5).toFixed(2)}deg;--d:${(j * 0.09).toFixed(2)}s"><img src="${/^https?:/.test(f) ? esc(f) : 'img/' + esc(f)}" alt="${esc(p.name)}, image ${n + 1}" draggable="false" loading="${n < 3 ? 'eager' : 'lazy'}" onload="imgReady(this)" onerror="imgFallback(this)"><figcaption>${String(n + 1).padStart(2, '0')}</figcaption></figure>`;
    }
    if (k === 1 && r % 3 !== 2) {
      const sy = says[si % says.length], say = `<aside class="say c${si % 3}" aria-hidden="true"><div><i>${esc(sy[0])}</i><b data-say="${esc(sy[1])}"></b>${sy[2] ? `<em>${esc(sy[2])}</em>` : ''}</div></aside>`;
      si++; figs = r % 3 === 0 ? figs + say : say + figs;
    }
    html += `<div class="row n${k} a${r % 3}">${figs}</div>`; r++;
    if (r % be === 1 && n < p.images.length) { const w = bands[Math.floor(r / be) % bands.length]; html += `<div class="band" data-dir="${Math.floor(r / be) % 2 ? 1 : -1}" aria-hidden="true"><p class="blob">${(blobHTML(w) + iconOf(p)).repeat(4)}</p></div>`; }
  }
  pileEl.innerHTML = html;
  $$('[data-say]', pileEl).forEach(b => blobText(b, b.dataset.say, iconOf(p)));
  $$('.say', pileEl).forEach(a => seen.observe(a));
  wall.figs = $$('.pc', pileEl); wall.figs.forEach(f => { seen.observe(f); const im = f.querySelector('img'); if (im.complete) imgReady(im); });
  countPrints(); moveBands();
}
function zoomTo(k) {
  if (k < 0) { wall.z = -1; zoomEl.classList.remove('open'); return; }
  wall.z = mod(k, wall.figs.length);
  zoomImg.src = wall.figs[wall.z].querySelector('img').src;
  $('#zoomN').textContent = `${wall.z + 1} / ${wall.figs.length}`;
  zoomEl.classList.add('open');
}
pileEl.addEventListener('click', e => { const fig = e.target.closest('.pc'); if (fig) zoomTo(wall.figs.indexOf(fig)); });
zoomEl.addEventListener('click', e => { const b = e.target.closest('[data-z]'); if (b) zoomTo(wall.z + +b.dataset.z); else zoomTo(-1); });
scrollEl.addEventListener('scroll', () => {
  const m = scrollEl.scrollHeight - scrollEl.clientHeight;
  $('#sProg').style.transform = `scaleX(${m > 0 ? scrollEl.scrollTop / m : 0})`;
  moveBands();
}, { passive: true });
function moveBands() { const y = scrollEl.scrollTop; $$('.band p', pileEl).forEach(b => { const d = +b.parentNode.dataset.dir; b.style.transform = `translate3d(${(d < 0 ? -y * 0.45 : y * 0.45 - b.offsetWidth * 0.5).toFixed(1)}px,-50%,0)`; }); }
function setOpen(el, on) { el.classList.toggle('open', on); el.setAttribute('aria-hidden', String(!on)); }
function sync() {
  document.body.classList.toggle('sheet-open', S.sel >= 0 || !!openPanel);
  document.body.classList.toggle('proj', S.sel >= 0);
  S.shiftT = openPanel && innerWidth > 900 ? 2.2 : 0;
}
function accentOf(p, cb) {
  if (p._acc) return cb(p._acc);
  const f = p.images[0], im = new Image(), fall = [255, 225, 0];
  im.onload = () => { p._acc = accentFrom(im) || fall; cb(p._acc); };
  im.onerror = () => cb(fall);
  im.src = /^https?:/.test(f) ? f : 'img/' + f;
}
function accentFrom(im) {
    try {
      const c = document.createElement('canvas'); c.width = c.height = 24;
      const x = c.getContext('2d'); x.drawImage(im, 0, 0, 24, 24);
      const d = x.getImageData(0, 0, 24, 24).data, bins = Array.from({ length: 12 }, () => [0, 0, 0, 0]); let w = 0;
      for (let k = 0; k < d.length; k += 4) {                     // the vivid pixels vote by hue and the winning hue is the colour: averaging every hue only makes mud
        const R = d[k], G = d[k + 1], B = d[k + 2], mx = Math.max(R, G, B), mn = Math.min(R, G, B), dl = mx - mn;
        const q = Math.pow(dl / 255, 2) * (mx / 255) + 0.0001;
        let h = !dl ? 0 : mx === R ? ((G - B) / dl) % 6 : mx === G ? (B - R) / dl + 2 : (R - G) / dl + 4; if (h < 0) h += 6;
        const bn = bins[Math.floor(h * 2) % 12]; bn[0] += R * q; bn[1] += G * q; bn[2] += B * q; bn[3] += q; w += q;
      }
      const top = bins.reduce((a, b) => b[3] > a[3] ? b : a);
      return w > 0.5 ? [Math.round(top[0] / top[3]), Math.round(top[1] / top[3]), Math.round(top[2] / top[3])] : null;
    } catch (_) { return null; }
}
// one drawn mark per project, used wherever the lettering wants an icon (viewBox 0 0 100 100, even-odd)
const ICON = {
  star: '<polygon points="50,2 61,37 98,37 68,59 79,95 50,73 21,95 32,59 2,37 39,37"/>',
  smiley: '<path d="M50 4a46 46 0 1 0 0 92a46 46 0 1 0 0-92Z M34 30a7 9 0 1 0 0 18a7 9 0 1 0 0-18Z M66 30a7 9 0 1 0 0 18a7 9 0 1 0 0-18Z M26 58q24 26 48 0l-6-5q-18 18-36 0Z"/>',
  play: '<path d="M24 10L90 50L24 90Z" stroke="currentColor" stroke-width="10" stroke-linejoin="round"/>',
  bolt: '<path d="M58 2L14 56H44L36 98L86 40H54Z"/>',
  ball: '<circle cx="50" cy="50" r="46"/><path d="M4 50H96M50 4V96M18 18Q40 50 18 82M82 18Q60 50 82 82" fill="none" stroke="var(--paper)" stroke-width="5"/>',
  watch: '<path d="M34 2h32l4 20H30Z M34 98h32l4-20H30Z M50 18a32 32 0 1 0 0 64a32 32 0 1 0 0-64Z M50 30a20 20 0 1 0 0 40a20 20 0 1 0 0-40Z"/>',
  lens: '<path d="M50 4a46 46 0 1 0 0 92a46 46 0 1 0 0-92Z M50 22a28 28 0 1 0 0 56a28 28 0 1 0 0-56Z M50 36a14 14 0 1 0 0 28a14 14 0 1 0 0-28Z"/>',
  pin: '<path d="M50 2C26 2 12 20 12 40c0 26 38 58 38 58s38-32 38-58C88 20 74 2 50 2Z M50 26a14 14 0 1 0 0 28a14 14 0 1 0 0-28Z"/>',
  phone: '<path d="M30 4h40a14 14 0 0 1 14 14v64a14 14 0 0 1-14 14H30a14 14 0 0 1-14-14V18A14 14 0 0 1 30 4Z M28 16h26a6 6 0 0 1 6 6v8a6 6 0 0 1-6 6H28a6 6 0 0 1-6-6v-8a6 6 0 0 1 6-6Z"/>',
  bauble: '<path d="M42 4h16v12H42Z M50 18a40 40 0 1 0 0 80a40 40 0 1 0 0-80Z M14 54q36 18 72 0v10q-36 18-72 0Z"/>',
  card: '<path d="M10 20h80a8 8 0 0 1 8 8v44a8 8 0 0 1-8 8H10a8 8 0 0 1-8-8V28a8 8 0 0 1 8-8Z M2 36h96v12H2Z M14 60h26v8H14Z"/>',
  cd: '<path d="M50 4a46 46 0 1 0 0 92a46 46 0 1 0 0-92Z M50 36a14 14 0 1 0 0 28a14 14 0 1 0 0-28Z"/>',
  butterfly: '<path d="M50 50C40 20 14 8 6 18c-8 12 6 30 30 34C16 56 8 74 18 86c10 10 28-8 32-30c4 22 22 40 32 30c10-12 2-30-18-34c24-4 38-22 30-34C86 8 60 20 50 50Z"/>',
  peaks: '<path d="M2 90L36 22L54 54L66 36L98 90Z"/>',
  sparkle: '<path d="M50 2C54 34 66 46 98 50C66 54 54 66 50 98C46 66 34 54 2 50C34 46 46 34 50 2Z"/>',
  sun: '<path d="M50 28a22 22 0 1 0 0 44a22 22 0 1 0 0-44Z M46 2h8v18h-8Z M46 80h8v18h-8Z M2 46h18v8H2Z M80 46h18v8H80Z M14 20l6-6l12 12l-6 6Z M68 74l6-6l12 12l-6 6Z M80 14l6 6l-12 12l-6-6Z M26 68l6 6l-12 12l-6-6Z"/>',
  floppy: '<path d="M8 8h70l14 14v70H8Z M28 8h36v26H28Z M24 56h52v36H24Z"/>',
  cactus: '<path d="M40 96V20a10 10 0 0 1 20 0v30h8V38a8 8 0 0 1 16 0v18a10 10 0 0 1-10 10H60v30Z M40 70H26a10 10 0 0 1-10-10V44a8 8 0 0 1 16 0v10h8Z"/>',
  wave: '<path d="M2 70C14 30 44 14 70 26c14 8 14 26 0 28c-10 0-12-10-6-14C44 36 30 56 34 70c10-8 22-8 32 0c10 8 22 8 32 0v24H2Z"/>',
  castle: '<path d="M10 96V40h10v10h10V40h10V18l10-14l10 14v22h10v10h10V40h10v56H60V74a10 10 0 0 0-20 0v22Z"/>',
  snow: '<path d="M50 4V96M10 27L90 73M10 73L90 27M38 12l12 12l12-12M38 88l12-12l12 12" fill="none" stroke="currentColor" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>',
  heart: '<path d="M50 92C10 62 2 40 10 22c10-18 32-16 40 2c8-18 30-20 40-2c8 18 0 40-40 70Z"/>',
  moon: '<path d="M62 4A46 46 0 1 0 96 62A36 36 0 0 1 62 4Z"/>',
  pine: '<path d="M50 2L74 34H62L82 62H68L90 88H56v10H44V88H10L32 62H18L38 34H26Z"/>',
  eye: '<path d="M2 50C22 18 78 18 98 50C78 82 22 82 2 50Z M50 30a20 20 0 1 0 0 40a20 20 0 1 0 0-40Z M50 42a8 8 0 1 0 0 16a8 8 0 1 0 0-16Z"/>',
  camera: '<path d="M8 26h20l8-12h28l8 12h20v60H8Z M50 36a18 18 0 1 0 0 36a18 18 0 1 0 0-36Z"/>',
};
const PICON = { 'google-skills': 'smiley', 'netflix-ads': 'play', 'chevy-ev': 'bolt', 'fitbit-air': 'ball', 'pixel-watch': 'watch', 'pixel-phone': 'lens', 'pixel-tag': 'pin', 'pixel-cases': 'phone',
  christmas: 'bauble', trubit: 'card', diskhe: 'cd', soledad: 'butterfly', altra: 'peaks', 'ai-posters': 'sparkle', 'summer-stickers': 'sun', 'diskhe-retro': 'floppy', puppet: 'cd',
  'ph-chile': 'peaks', 'ph-mexico': 'cactus', 'ph-buzios': 'wave', 'ph-disney': 'castle', 'ph-nieve': 'snow', 'ph-friends': 'heart', 'ph-nightshift': 'moon', 'ph-brc': 'pine', 'ph-ciones': 'camera', 'ph-dept': 'eye' };
const iconOf = p => '<svg class="star ico" viewBox="0 0 100 100" fill-rule="evenodd" aria-hidden="true">' + ICON[(p && PICON[p.id]) || 'star'] + '</svg>';
// titles as lettering: every word stays whole, every letter gets its own tilt
const blobHTML = txt => txt.split(/\s+/).map(w => '<span class="w">' + [...w].map(ch => '<span>' + esc(ch) + '</span>').join('') + '</span>').join(' ');
function blobText(el, txt, star) {
  el.classList.add('blob'); el.setAttribute('aria-label', txt);
  el.innerHTML = blobHTML(txt) + (star || '');
}
function openProject(i) {
  if (openPanel) { setOpen(openPanel, false); openPanel = null; }
  S.sel = i; setHover(-1);
  const p = P[i];
  $('#sCount').textContent = `${String(i + 1).padStart(2, '0')} / ${String(N).padStart(2, '0')}`;
  blobText($('#sTitle'), p.name, iconOf(p));
  $('#sMeta').innerHTML = `<span>${esc(tx(p.client))}</span><span>${esc(p.year)}</span><span>${esc(tx(p.role))}</span>`;
  $('#sStory').innerHTML = `<div><dt>${tx('Context')}</dt><dd>${esc(tx(p.context))}</dd></div><div><dt>${tx('What I did')}</dt><dd>${esc(tx(p.did))}</dd></div><div><dt>${tx('Why it works')}</dt><dd>${esc(tx(p.why))}</dd></div>`;
  const cs = $('#sCase'); cs.hidden = !p.case;                     // the long version, for the projects that have one
  if (p.case) cs.innerHTML = `<p class="caseTag"><i>${esc(tx('the long version'))}</i></p><dl class="caseFacts">${p.case.facts.map(f => `<div><dt>${esc(tx(f[0]))}</dt><dd>${esc(tx(f[1]))}</dd></div>`).join('')}</dl><div class="caseGrid">${p.case.blocks.map(b => `<article><h3>${esc(tx(b[0]))}</h3><p>${esc(tx(b[1]))}</p></article>`).join('')}</div>`;
  history.replaceState(null, '', '#' + p.id);                       // every project has its own address
  $('#sMail').textContent = MAIL; $('#sCopy').textContent = tx('Copy link');
  const link = $('#sLink'); link.hidden = !p.url; if (p.url) link.href = p.url;
  accentOf(p, a => {                                              // every project is lit in its own colour, taken from its cover
    if (S.sel !== i) return;
    sheet.style.setProperty('--acc', `rgb(${a[0]},${a[1]},${a[2]})`);
    const lum = a[0] * 0.3 + a[1] * 0.59 + a[2] * 0.11, kd = lum > 105 ? 105 / lum : 1, ml = Math.min(lum < 165 ? 165 / Math.max(lum, 1) : 1, 255 / Math.max(a[0], a[1], a[2], 1)), bl = a.map(v => v * ml), l2 = bl[0] * 0.3 + bl[1] * 0.59 + bl[2] * 0.11, kl = l2 < 150 ? (150 - l2) / (255 - l2) : 0;   // the same hue, deep enough for paper and bright enough for the dark room
    sheet.style.setProperty('--accD', `rgb(${a.map(v => Math.round(v * kd)).join(',')})`);
    sheet.style.setProperty('--accL', `rgb(${bl.map(v => Math.round(v + (255 - v) * kl)).join(',')})`);
    sheet.style.setProperty('--accInk', a[0] * 0.3 + a[1] * 0.59 + a[2] * 0.11 > 150 ? '#121216' : '#fff');
  });
  buildWall(p);
  let j = i; do { j = mod(j + 1, N); } while (!match(P[j]));          // the page ends on the next project
  blobText($('#sNextName'), P[j].name); $('#sNextImg').src = /^https?:/.test(P[j].images[0]) ? P[j].images[0] : 'img/' + P[j].images[0];
  zoomTo(-1); scrollEl.scrollTop = 0; $('#sProg').style.transform = 'scaleX(0)';
  setTimeout(() => scrollEl.focus({ preventScroll: true }), 60);
  sheet.classList.remove('open'); void sheet.offsetWidth;   // replay the entrance when stepping between projects
  setOpen(sheet, true); sync();
}
function closeAll() {
  S.sel = -1; setOpen(sheet, false); zoomTo(-1);
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  if (openPanel) { setOpen(openPanel, false); openPanel = null; }
  sync();
}
function togglePanel(id) {
  const el = document.getElementById(id), was = openPanel === el;
  closeAll();
  if (!was) { openPanel = el; setOpen(el, true); sync(); }
}
const step = d => { let i = S.sel; do { i = mod(i + d, N); } while (!match(P[i])); openProject(i); };
$('#sPrev').onclick = () => step(-1);
$('#sNext').onclick = () => step(1);
$('#sNextBig').onclick = () => step(1);
$('#sCopy').onclick = e => { const done = () => { $('#sCopy').textContent = tx('Copied!'); }; navigator.clipboard ? navigator.clipboard.writeText(location.href).then(done, () => {}) : 0; };
function openFromHash() {
  const i = P.findIndex(p => p.id === decodeURIComponent(location.hash.slice(1)));
  if (i < 0) { if (S.sel >= 0 && !location.hash) closeAll(); return; }
  if (i === S.sel) return;
  if (!match(P[i])) { S.filter = 'all'; markFilter(); }
  openProject(i);
}
addEventListener('hashchange', openFromHash);
const MAIL = 'marianogbarraza@gmail.com';
$('#sMail').onclick = () => { if (navigator.clipboard) navigator.clipboard.writeText(MAIL).then(() => { $('#sMail').textContent = tx('Copied!'); setTimeout(() => { $('#sMail').textContent = MAIL; }, 1600); }, () => {}); };
$$('[data-close]').forEach(b => b.addEventListener('click', e => { e.preventDefault(); closeAll(); }));
$$('[data-open]').forEach(b => b.addEventListener('click', () => togglePanel(b.dataset.open)));
addEventListener('keydown', e => {
  if (e.key === 'Escape') { if (wall.z >= 0) { zoomTo(-1); return; } closeAll(); }
  if (wall.z >= 0) {                                                   // the big view has its own keys
    if (e.key === 'ArrowRight') zoomTo(wall.z + 1); else if (e.key === 'ArrowLeft') zoomTo(wall.z - 1);
    return;
  }
  if (S.sel >= 0 && e.key === 'ArrowRight') step(1);
  if (S.sel >= 0 && e.key === 'ArrowLeft') step(-1);
});

// the list, tagged: each family of work gets a sprayed heading, the picks get a star, and the cover peeks out under the cursor like a sticker
const IXG = { top: ['The big ones', 'var(--pop)'], google26: ['Google ’26', 'var(--hot)'], more: ['Campaigns', 'var(--yellow)'], play: ['Play', 'var(--pop)'], photo: ['Photo', 'var(--hot)'] };
const ixSrc = f => /^https?:/.test(f) ? f : (typeof B64 !== 'undefined' && B64[f]) || 'img/' + f;
$('#index').innerHTML = P.map((p, i) => {
  const g = p.group || 'top', head = i === 0 || (P[i - 1].group || 'top') !== g, n = P.filter(q => (q.group || 'top') === g).length;
  return (head ? `<li class="ixH" style="--c:${IXG[g][1]}"><em>${IXG[g][0]}</em><u>${String(n).padStart(2, '0')}</u></li>` : '') +
    `<li style="--c:${IXG[g][1]}"><button data-i="${i}"><span>${String(i + 1).padStart(2, '0')}</span><b>${esc(p.name)}${p.featured ? '<svg class="ixStar" viewBox="0 0 100 100" aria-hidden="true"><polygon points="50,2 61,37 98,37 68,59 79,95 50,73 21,95 32,59 2,37 39,37"/></svg>' : ''}</b><i>${esc(p.client)} · ${esc(p.year)}</i></button></li>`;
}).join('');
{
  const peek = document.createElement('div'); peek.id = 'ixPeek'; peek.setAttribute('aria-hidden', 'true'); peek.innerHTML = '<img alt=""><s></s>'; document.body.appendChild(peek);
  const im = peek.firstChild; let cur = -1;
  $('#index').addEventListener('pointermove', e => {
    const b = e.target.closest('button'); if (!b || e.pointerType === 'touch') { peek.classList.remove('on'); return; }
    const i = +b.dataset.i; if (i !== cur) { cur = i; im.src = ixSrc(P[i].cover); peek.style.setProperty('--r', (i % 2 ? 5 : -6) + (i % 3) + 'deg'); }
    peek.style.left = Math.min(e.clientX + 26, innerWidth - 250) + 'px'; peek.style.top = (e.clientY + 240 > innerHeight ? e.clientY - 200 : e.clientY + 24) + 'px'; peek.classList.add('on');
  });
  $('#index').addEventListener('pointerleave', () => peek.classList.remove('on'));
  $('#index').addEventListener('click', () => peek.classList.remove('on'));
}
$('#index').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { S.filter = 'all'; markFilter(); openProject(+b.dataset.i); } });

/* ---------- filters / modes ---------- */
const markFilter = () => { relayout(); $$('[data-filter]').forEach(b => b.classList.toggle('on', b.dataset.filter === S.filter)); };
$$('[data-filter]').forEach(b => b.addEventListener('click', () => { S.filter = b.dataset.filter; markFilter(); }));
$$('[data-mode]').forEach(b => b.addEventListener('click', () => {
  S.mode = b.dataset.mode; S.vel = 0; document.body.dataset.mode = S.mode;
  $$('[data-mode]').forEach(x => x.classList.toggle('on', x === b));
  setHint();
}));

/* ---------- theme ---------- */
const themeBtn = $('#theme');
function setTheme(mode, save) {                          // light -> dark -> black (everything black, the way I dress) -> light
  if (mode === true) mode = 'dark'; if (!mode) mode = 'light';
  const dark = mode !== 'light', black = mode === 'black';
  S.theme = dark ? 1 : 0; S.black = black ? 1 : 0; S.themeName = mode;
  document.body.classList.toggle('dark', dark); document.body.classList.toggle('black', black);
  themeBtn.setAttribute('aria-label', mode === 'light' ? 'Switch to dark mode' : mode === 'dark' ? 'Switch to full black mode' : 'Switch to light mode'); themeBtn.setAttribute('aria-pressed', String(dark));
  if (save) try { localStorage.setItem('nano.theme', mode); } catch (_) {}
}
themeBtn.addEventListener('click', () => setTheme({ light: 'dark', dark: 'black', black: 'light' }[S.themeName || 'light'], true));
try { const tm = localStorage.getItem('nano.theme'); if (tm === 'dark' || tm === 'black') { setTheme(tm); S.th = 1; S.bk = S.black; } } catch (_) {}

/* ---------- clock / clients ---------- */
const clk = $('#clock');
const tick = () => { clk.textContent = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date()); };
tick(); setInterval(tick, 20000);
const sets = ['Google · Netflix · Chevrolet', 'DEPT® · Media.Monks · Accenture', 'Netflix Colombia · Trubit · Altra'];
const cl = $('#clients'); let ci = 0; cl.textContent = sets[0];
setInterval(() => { cl.classList.add('out'); setTimeout(() => { cl.textContent = sets[++ci % sets.length]; cl.classList.remove('out'); }, 380); }, 3200);

/* ---------- intro ---------- */
const pct = $('#pct'), intro = $('#intro'), t0 = performance.now();
let shown = 0, skipLoad = false;
intro.addEventListener('click', () => { skipLoad = true; });
const digs = [...pct.children];
{ $('#inGhost').textContent = P.map(p => p.name + (p.client ? ', ' + p.client : '') + ' ' + p.year).join(' / ') + '.'; }
const setNum = n => { const v = String(n).padStart(3, '0'); digs.forEach((d, i) => { if (d.textContent !== v[i]) d.textContent = v[i]; }); };
(function load() {
  const cap = Math.min(1, (performance.now() - t0) / 1500);       // never faster than the disc spin-up
  shown += (Math.min(loaded / 0.4, cap) - shown) * 0.2;       // the room opens once the first covers are in; the rest land on their cards as they arrive
  setNum(Math.round(shown * 100));
  if (!reduce) {                                                  // focus racks across the digits: each one drifts soft and snaps sharp on its own time
    const n = performance.now() / 1000, em = pct.offsetHeight || 300;
    digs.forEach((d, i) => {
      const w = Math.sin(n * 1.7 + i * 2.1) * 0.6 + Math.sin(n * 0.63 + i * 4.3) * 0.4;      // -1..1
      const soft = Math.pow(Math.max(0, w), 1.5);                 // sharp half the time, then a slow breath out of focus
      d.style.filter = 'blur(' + (soft * (1.2 + (1 - shown) * 3)).toFixed(1) + 'px)';
    });
  }
  $('#bar').style.transform = 'scaleX(' + shown + ')'; $('#inItem').textContent = P[Math.min(N - 1, Math.floor(shown * N))].name;
  if (shown > 0.995 || skipLoad || performance.now() - t0 > 5000) {
    setNum(100);
    intro.classList.add('done'); S.started = true; loadSlides();
    if (location.hash.length > 1) setTimeout(openFromHash, reduce ? 0 : 1500);
    digs.forEach(d => { d.style.filter = ''; });
    setTimeout(() => document.body.classList.remove('loading'), reduce ? 0 : 1300);
    setTimeout(hideHint, 9000);
  } else requestAnimationFrame(load);
})();
requestAnimationFrame(frame);

/* ---------- about: anyone can scribble on my photo ---------- */
{
  const pic = $('.abPic'), cap = $('figcaption', pic), cv = document.createElement('canvas'), wipe = document.createElement('button');
  cv.className = 'abInk'; wipe.className = 'abWipe'; wipe.type = 'button'; wipe.textContent = 'wipe'; wipe.hidden = true;
  pic.insertBefore(cv, cap); cap.textContent = 'draw on me '; cap.append(wipe);
  let cx = null, last = null;
  const at = e => [e.offsetX * cv.width / cv.clientWidth, e.offsetY * cv.height / cv.clientHeight];
  cv.addEventListener('pointerdown', e => {
    if (!cx) {
      cv.width = cv.height = Math.round(cv.clientWidth * Math.min(devicePixelRatio || 1, 2));
      cx = cv.getContext('2d'); cx.lineCap = cx.lineJoin = 'round'; cx.lineWidth = cv.width / 55; cx.strokeStyle = '#121216';
    }
    cv.setPointerCapture(e.pointerId); last = at(e); wipe.hidden = false;
    cx.beginPath(); cx.moveTo(last[0], last[1]); cx.lineTo(last[0] + 0.1, last[1]); cx.stroke();
  });
  cv.addEventListener('pointermove', e => {
    if (!last) return;
    const p = at(e); cx.beginPath(); cx.moveTo(last[0], last[1]); cx.lineTo(p[0], p[1]); cx.stroke(); last = p;
  });
  const up = () => { last = null; };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  wipe.onclick = () => { if (cx) cx.clearRect(0, 0, cv.width, cv.height); wipe.hidden = true; };
}

/* ---------- language: English by default, Spanish one click away ---------- */
const langBtn = $('#lang');
function applyLang(rerender) {
  document.documentElement.lang = LANG;
  langBtn.textContent = LANG === 'es' ? 'EN' : 'ES'; langBtn.setAttribute('aria-label', LANG === 'es' ? 'Switch to English' : 'Cambiar a español');
  document.querySelectorAll('[data-blob]').forEach(el => blobText(el, tx(el.dataset.blob)));
  const skip = 'script,style,noscript,svg,.blob,#pile,#index,#inGhost,#sStory,#sMeta,#sCase,#sImg,#sCopy,#sMail,#sCount,#zoomN,#hint,#clock,#clients,#tip,.bubble,#lang,#inItem,#pct';
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, { acceptNode: n => !n.parentElement || n.parentElement.closest(skip) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT });
  for (let n; (n = w.nextNode());) {                              // the fixed copy: every text node remembers its English
    const src = n.__en === undefined ? (n.__en = n.nodeValue) : n.__en, k = src.trim();
    n.nodeValue = LANG === 'es' && k.length > 2 && ES[k] ? src.replace(k, ES[k]) : src;      // never single letters: the lettering is made of them
  }
  setHint();
  if (rerender && S.sel >= 0) { const y = scrollEl.scrollTop; openProject(S.sel); scrollEl.scrollTop = y; }
}
langBtn.onclick = () => { LANG = LANG === 'es' ? 'en' : 'es'; try { localStorage.setItem('nano.lang', LANG); } catch (_) {} applyLang(true); };
lineI = -1; setLines(randomLine());                              // a different opening line every visit
applyLang(false);
