/* MetaSpectra+ optical paths and sensor response. Scoped to the interactive section. */
(() => {
  'use strict';
  const root = document.getElementById('image-formation');
  if (!root) return;
  const $ = (id) => root.querySelector('#' + id);
  const icons = {
    fit: '<path d="M3 9V4h5m8 0h5v5M3 15v5h5m8 0h5v-5"/><circle cx="12" cy="12" r="3"/>',
    minus: '<path d="M5 12h14"/>',
    plus: '<path d="M5 12h14M12 5v14"/>',
    x: '<path d="M5 5l14 14M19 5L5 19"/>',
  };
  const icon = (k) => '<svg viewBox="0 0 24 24" aria-hidden="true">' + icons[k] + '</svg>';
  root.querySelectorAll('[data-model-icon]').forEach((e) => (e.outerHTML = icon(e.dataset.modelIcon)));
  const TAU = Math.PI * 2,
    clamp = (x, a, b) => Math.min(b, Math.max(a, x)),
    len = (v) => Math.hypot(...v),
    mul = (v, k) => v.map((x) => x * k),
    add = (a, b) => a.map((v, j) => v + b[j]),
    mix = (a, b, t) => a.map((v, j) => v + (b[j] - v) * t);
  const pair = [3, 1]; // M4 above, M2 below throughout both views.
  const design = [450, 550, 600, 750],
    corners = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ];
  // MetaSpectra+, Supplement Fig. 6 and Eq. (22), using x right and y up.
  // Each alpha and beta is dimensionless. Convert to phase slope with its own design wavelength.
  const residuals = [
    [0.017, 0.017],
    [0.017, -0.017],
    [0, 0],
    [0, 0],
  ];
  const paper = design.map((nm, i) => {
    const alpha = mul(corners[i], (0.385 * nm) / design[1]);
    const beta = add(mul(alpha, -1), residuals[i]);
    const toGradient = TAU / (nm / 1000);
    return [mul(alpha, toGradient), mul(beta, toGradient)];
  });
  const nominal = (i) => paper[i].map((v) => v.slice());
  const state = design.map((_, i) => nominal(i)),
    total = (i) => add(...state[i]);
  const f = 12,
    stepNm = 25,
    wavelengths = Array.from({ length: 11 }, (_, i) => 450 + stepNm * i);
  let ch = 1,
    lambda = 550,
    multi = true,
    zoom = 1,
    frameT = 0,
    flow = !matchMedia('(prefers-reduced-motion: reduce)').matches,
    lastTime = 0;
  let stageDirty = true,
    psfDirty = true,
    controlsDirty = true;
  const pos = (i, w) => mul(total(i), (w * f) / TAU),
    span = (i) => len(pos(i, 250));
  const txt = {
    image: 'PSF',
    plus: 'Zoom in',
    minus: 'Zoom out',
    fit: 'Fit both channels',
    allcolors: 'Show all wavelengths',
    close: 'Close',
    scene:
      'Beam-splitting and dispersion-control metasurfaces, lens and photosensor. Select a ray path to edit its deflection. Press Space on the diagram to pause or resume.',
  };
  const t = (k) => txt[k],
    tip = (e, s) => {
      e.title = s;
      e.setAttribute('aria-label', s);
    };
  const panels = [
    { id: 0, layer: 0, channel: () => ch, place: 'split', name: 'deflection' },
    { id: 4, layer: 1, channel: () => 3, place: 'upper', name: 'achromatic channel' },
    { id: 2, layer: 1, channel: () => 1, place: 'lower', name: 'dispersive channel' },
  ];
  const fields = [];
  const orderName = (p, i) =>
    p.layer ? p.name : p.name + ' · ' + (i === 3 ? 'achromatic channel' : 'dispersive channel');
  function activate(p) {
    const i = p.channel();
    if (ch !== i) select(i);
    return i;
  }
  function restore(p) {
    const i = activate(p);
    state[i][p.layer] = paper[i][p.layer].slice();
    dirty();
  }
  for (const p of panels) {
    const { id, layer: n } = p;
    const sec = document.createElement('section');
    p.el = sec;
    sec.id = 'editor' + id;
    sec.className = 'gradientEditor ' + p.place;
    sec.setAttribute('aria-labelledby', 'symbol' + id);
    sec.style.setProperty('--tone', n ? 'var(--p2)' : 'var(--p1)');
    sec.innerHTML =
      '<div class="gradTop"><button class="phaseBtn" id="phaseBtn' +
      id +
      '"><canvas id="phase' +
      id +
      '" class="phaseMap" aria-hidden="true"></canvas></button><h3 id="symbol' +
      id +
      '">' +
      p.name +
      '</h3><span class="gradUnit">rad/µm</span><button class="gradAction" id="reset' +
      id +
      '">reset</button></div><div class="gradAxes"></div>';
    $('controls').append(sec);
    $('phaseBtn' + id).onclick = () => showPhase(p);
    $('reset' + id).onclick = () => restore(p);
    for (let d = 0; d < 2; d++) {
      const row = document.createElement('div'),
        key = 'g' + id + d;
      row.className = 'gradAxis';
      row.innerHTML =
        '<label for="' +
        key +
        '">' +
        'xy'[d] +
        '</label><input type="range" class="range" step="any" id="' +
        key +
        '"><input type="number" step="0.00001" min="-12" max="12" inputmode="decimal" id="' +
        key +
        'num">';
      sec.querySelector('.gradAxes').append(row);
      const r = $(key),
        num = $(key + 'num');
      fields.push({ p, n, d, r, num });
      r.onfocus = () => activate(p);
      r.onpointerdown = () => activate(p);
      r.oninput = () => edit(activate(p), n, d, +r.value);
      r.onkeydown = (e) => {
        if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
        e.preventDefault();
        const sign = e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : 1;
        const i = activate(p);
        edit(i, n, d, clamp(state[i][n][d] + sign * (e.shiftKey ? 0.01 : 0.0001), +r.min, +r.max));
      };
      let owner = null;
      num.onfocus = () => {
        owner = activate(p);
        num.select();
      };
      num.oninput = () => {
        if (num.value !== '' && Number.isFinite(+num.value) && Math.abs(+num.value) <= 12)
          edit(owner ?? activate(p), n, d, +num.value);
      };
      num.onkeydown = (e) => {
        if (e.key === 'Enter') num.blur();
      };
      num.onblur = () => {
        const i = owner ?? p.channel();
        if (num.value !== '' && Number.isFinite(+num.value) && num.value !== state[i][n][d].toFixed(5))
          edit(i, n, d, clamp(+num.value, -12, 12));
        num.value = state[i][n][d].toFixed(5);
        owner = null;
      };
    }
  }
  let enlarged = null;
  function showPhase(p) {
    const i = activate(p);
    enlarged = p;
    $('phaseTitle').textContent = p.name + ' · 6 × 6 µm';
    $('phasePopup').showModal();
    drawPhase(p, $('phaseLarge'));
  }
  $('closePhase').onclick = () => $('phasePopup').close();
  $('phasePopup').onclose = () => {
    enlarged = null;
  };
  $('phasePopup').onclick = (e) => {
    if (
      e.target === $('phasePopup') &&
      (e.offsetX < 0 ||
        e.offsetX > e.target.clientWidth ||
        e.offsetY < 0 ||
        e.offsetY > e.target.clientHeight)
    )
      $('phasePopup').close();
  };
  let announceTimer;
  function dirty() {
    stageDirty = true;
    psfDirty = true;
    controlsDirty = true;
    schedule();
    clearTimeout(announceTimer);
    announceTimer = setTimeout(
      () => ($('live').textContent = panels[ch === 3 ? 1 : 2].name + ' · ' + fmt(span(ch), 1) + ' µm'),
      250,
    );
  }
  function edit(i, n, d, v) {
    const opposite = -state[i][1 - n][d];
    state[i][n][d] = Math.abs(v - opposite) < 5.01e-6 ? opposite : v;
    dirty();
  }
  function select(i) {
    if (!pair.includes(i)) return;
    ch = i;
    dirty();
  }
  function fmt(x, n = 1) {
    return (Math.abs(x) < 0.5 * 10 ** -n ? 0 : x).toFixed(n).replace('-', '−');
  }
  function initLabels() {
    for (const id of ['allcolors', 'plus', 'minus', 'fit', 'scene']) tip($(id), t(id));
    tip($('closePhase'), t('close'));
    tip($('phaseLarge'), 'Phase profile and phase gradient direction');
  }
  function updateControls() {
    const box = $('scene').getBoundingClientRect();
    const layout = sectionGeometry(box.width, box.height);
    const { cardW, cardH, left0, left1, above, below, mid, sep, R } = layout;
    // One physical span determines the sensor drawing and both PSF crops.
    const slot = $('readout').style;
    slot.setProperty('--sensor-y', mid - sep - R + 'px');
    slot.setProperty('--sensor-h', 2 * (sep + R) + 'px');
    for (const p of panels) {
      const { id, el, layer: n } = p,
        i = p.channel(),
        name = orderName(p, i);
      const x = n ? left1 : left0,
        y = id === 4 ? above : below;
      el.style.left = x + 'px';
      el.style.top = y + 'px';
      el.style.width = cardW + 'px';
      el.style.height = cardH + 'px';
      el.dataset.fit = cardW < 222 ? 'tiny' : cardW < 286 ? 'small' : 'wide';
      el.dataset.selected = i === ch ? 'yes' : 'no';
      $('symbol' + id).title = name + ' · rad/µm';
      tip($('reset' + id), name + ' · Restore this gradient vector');
      tip($('phaseBtn' + id), name + ' · Enlarge phase map');
    }
    fields.forEach(({ p, n, d, r, num }) => {
      const i = p.channel(),
        val = state[i][n][d],
        base = paper[i][0][d] * (n ? -1 : 1);
      const title = orderName(p, i) + ' · ' + 'xy'[d] + ' phase gradient in rad/µm';
      tip(r, title);
      tip(num, title);
      if (Math.abs(val - base) < 0.665) {
        r.min = (base - 0.68).toFixed(4);
        r.max = (base + 0.68).toFixed(4);
      } else if (document.activeElement !== r || val < +r.min || val > +r.max || +r.max - r.min > 1.37) {
        r.min = Math.max(-12, val - 0.68);
        r.max = Math.min(12, val + 0.68);
      }
      r.value = val;
      if (document.activeElement !== num) num.value = val.toFixed(5);
      const k = clamp((100 * (val - r.min)) / (r.max - r.min), 0, 100);
      r.style.background =
        'linear-gradient(90deg,var(--tone) ' + k + '%,#364453 ' + k + '%) center / 100% 3px no-repeat';
    });
    for (const p of panels) drawPhase(p);
    if (enlarged && $('phasePopup').open) drawPhase(enlarged, $('phaseLarge'));
    $('allcolors').setAttribute('aria-pressed', multi);
    $('field').setAttribute(
      'aria-label',
      t('image') +
        ' · ' +
        pair.map((i, j) => panels[j + 1].name + ' ' + fmt(span(i) / 2, 1) + ' px').join(', '),
    );
    $('minus').disabled = zoom < 0.14;
    $('plus').disabled = zoom > 7.9;
  }
  // Keep the 25 nm grid intact. An off-grid probe is temporary and shared by both views.
  function sampledWaves() {
    if (!multi) return [lambda];
    return wavelengths.includes(lambda) ? wavelengths : [...wavelengths, lambda].sort((a, b) => a - b);
  }
  function setWave(value) {
    if (!Number.isFinite(value)) return;
    lambda = clamp(Math.round(value), 450, 700);
    const wave = $('wave'),
      readout = $('wl'),
      text = lambda + ' nm';
    wave.value = String(lambda);
    wave.setAttribute('aria-valuetext', text);
    wave.style.setProperty('--knob', color(lambda));
    readout.textContent = text;
    const ink = mix(rgb(lambda), [255, 255, 255], 0.3).map(Math.round);
    readout.style.color = 'rgb(' + ink.join(',') + ')';
    stageDirty = true;
    psfDirty = true;
    schedule();
  }
  $('wave').oninput = (e) => setWave(+e.target.value);
  // Wavelength hues are illustrative. Intensities, coordinates and hues are separate.
  const stops = [
    [450, 104, 114, 255],
    [475, 63, 158, 255],
    [490, 42, 220, 255],
    [510, 38, 246, 187],
    [530, 99, 245, 125],
    [550, 167, 251, 92],
    [575, 252, 232, 77],
    [600, 255, 172, 65],
    [620, 255, 119, 53],
    [650, 255, 67, 67],
    [700, 240, 40, 75],
  ];
  function rgb(w) {
    let j = 1;
    while (j < stops.length - 1 && stops[j][0] < w) j++;
    const a = stops[j - 1],
      b = stops[j];
    return mix(a.slice(1), b.slice(1), (w - a[0]) / (b[0] - a[0])).map(Math.round);
  }
  const color = (w, a = 1) => 'rgba(' + rgb(w).join(',') + ',' + a + ')';
  function canvasFor(el, ratio = Math.min(2, devicePixelRatio || 1)) {
    const r = el.getBoundingClientRect(),
      w = r.width,
      h = r.height;
    const W = Math.round(w * ratio),
      H = Math.round(h * ratio);
    if (el.width !== W || el.height !== H) {
      el.width = W;
      el.height = H;
    }
    const c = el.getContext('2d');
    c.setTransform(W / w, 0, 0, H / h, 0, 0);
    c.clearRect(0, 0, w, h);
    return { c, w, h };
  }
  function pen(c, p, q, tone, width = 1, dashes = []) {
    c.beginPath();
    c.setLineDash(dashes);
    c.moveTo(...p);
    c.lineTo(...q);
    c.strokeStyle = tone;
    c.lineWidth = width;
    c.stroke();
    if (dashes.length) c.setLineDash([]);
  }
  function poly(c, pts, fill, stroke, lw = 1) {
    c.beginPath();
    pts.forEach((p, i) => (i ? c.lineTo(...p) : c.moveTo(...p)));
    c.closePath();
    paint(c, fill, stroke, lw);
  }
  function paint(c, fill, stroke, lw = 1) {
    if (fill) {
      c.fillStyle = fill;
      c.fill();
    }
    if (stroke) {
      c.strokeStyle = stroke;
      c.lineWidth = lw;
      c.stroke();
    }
  }
  function circ(c, x, y, r, fill, stroke, lw = 1) {
    c.beginPath();
    c.arc(x, y, r, 0, TAU);
    paint(c, fill, stroke, lw);
  }
  function glow(c, x, y, r, tint, intensity = 1) {
    let g = c.createRadialGradient(x, y, 0, x, y, r);
    const a = c.globalAlpha;
    c.globalAlpha *= intensity;
    g.addColorStop(0, tint);
    g.addColorStop(1, 'transparent');
    c.fillStyle = g;
    c.fillRect(x - r, y - r, r * 2, r * 2);
    c.globalAlpha = a;
  }
  function grad(c, x, y, x2, y2, ...colors) {
    let g = c.createLinearGradient(x, y, x2, y2);
    colors.forEach((v, i) => g.addColorStop(i / (colors.length - 1), v));
    return g;
  }
  function label(c, s, x, y, sz = 12, tint = '#a8bbd2', align = 'left', font = 'sans-serif', weight = 400) {
    c.fillStyle = tint;
    c.font = weight + ' ' + sz + 'px ' + font;
    c.textAlign = align;
    c.textBaseline = 'middle';
    c.fillText(s, x, y);
  }
  function arrow(c, p, q, col, w = 1.3, r = 5) {
    const a = Math.atan2(q[1] - p[1], q[0] - p[0]);
    pen(c, p, q, col, w);
    poly(c, [q, ...[0.52, -0.52].map((t) => [q[0] - r * Math.cos(a + t), q[1] - r * Math.sin(a + t)])], col);
  }
  function drawPhase(p, el = $('phase' + p.id)) {
    const n = p.layer,
      g = state[p.channel()][n],
      { c, w, h } = canvasFor(el),
      X = el.width,
      Y = el.height;
    if (X < 1 || Y < 1) return;
    if (el === $('phaseLarge')) $('phasePopup').style.setProperty('--tone', n ? '#cfbfff' : '#8fc9ff');
    let im = c.createImageData(X, Y),
      d = im.data,
      from = [18, 30, 47],
      to = n ? [207, 191, 255] : [143, 201, 255];
    for (let j = 0; j < Y; j++)
      for (let i = 0; i < X; i++) {
        let q = ((i + 0.5) / X - 0.5) * 6 * g[0] + (0.5 - (j + 0.5) / Y) * 6 * g[1],
          v = q / TAU - Math.floor(q / TAU),
          k = (j * X + i) * 4;
        for (let z = 0; z < 3; z++) d[k + z] = from[z] + (to[z] - from[z]) * v;
        d[k + 3] = 255;
      }
    c.putImageData(im, 0, 0);
    let center = [w / 2, h / 2];
    if (len(g) > 0.000001) {
      let v = mul([g[0], -g[1]], (0.32 * w) / len(g));
      c.save();
      c.shadowColor = '#001122';
      c.shadowBlur = 3;
      arrow(
        c,
        add(center, mul(v, -0.7)),
        add(center, v),
        '#ffffff',
        clamp(w * 0.05, 1.4, 3.8),
        clamp(w * 0.17, 3.6, 13),
      );
      c.restore();
    } else circ(c, ...center, 3, '#eeeeff');
  }
  // Circular pupil, normalized Airy intensity [2 J1(u)/u]^2, u=pi*D*r/(lambda*f).
  const airyLUT = new Float32Array(4097);
  for (let i = 0; i < airyLUT.length; i++) {
    const u = i / 256;
    let term = 1,
      v = 1;
    for (let k = 1; k < 48; k++) {
      term *= (-u * u) / (4 * k * (k + 1));
      v += term;
      if (Math.abs(term) < 1e-16) break;
    }
    airyLUT[i] = v * v;
  }
  const sprites = new Map();
  let spritePixels = 0;
  function airy(c, x, y, wl, scale, opacity = 1) {
    const trueR = ((1.21967 * wl * f) / 2000) * scale;
    const r = Math.max(trueR, 1.65),
      size = Math.ceil(Math.min(r * 4.2, 360));
    const key = [wl, r.toFixed(3)].join('/');
    if (!sprites.has(key)) {
      const a = document.createElement('canvas'),
        n = size * 4 + 1;
      a.width = a.height = n;
      const ctx = a.getContext('2d'),
        im = ctx.createImageData(n, n),
        data = im.data,
        col = rgb(wl);
      for (let j = 0; j < n; j++)
        for (let i = 0; i < n; i++) {
          const rho = Math.hypot(i - 2 * size, j - 2 * size) / (2 * r),
            u = 3.831706 * rho;
          if (u > 16) continue;
          const v = airyLUT[Math.round(u * 256)];
          const k = 4 * (j * n + i),
            amp = Math.pow(v, 0.44);
          const alpha = Math.min(1, 1.12 * amp) * clamp(4.17 - rho, 0, 1);
          for (let z = 0; z < 3; z++) data[k + z] = col[z] + (255 - col[z]) * v * v * 0.43;
          data[k + 3] = Math.round(alpha * 255);
        }
      ctx.putImageData(im, 0, 0);
      sprites.set(key, a);
      spritePixels += n * n;
      while (sprites.size > 48 || spritePixels > 21000000) {
        const oldest = sprites.keys().next().value;
        spritePixels -= sprites.get(oldest).width ** 2;
        sprites.delete(oldest);
      }
    }
    const spr = sprites.get(key);
    sprites.delete(key);
    sprites.set(key, spr);
    c.save();
    c.globalAlpha = opacity;
    c.globalCompositeOperation = 'lighter';
    c.drawImage(spr, x - size - 0.25, y - size - 0.25, size * 2 + 0.5, size * 2 + 0.5);
    c.restore();
  }
  // A single meridional plane through the common entrance pupil and two opposite apertures.
  // Positive transverse direction points to the upper M4 aperture.
  const direction = mul(corners[pair[0]], Math.SQRT1_2);
  const dot = (v) => v[0] * direction[0] + v[1] * direction[1];
  // Slider anchors and the optical cross section share one coordinate system.
  // The card rectangles remain outside the ray-tracing viewport at all sizes.
  function sectionGeometry(w, h) {
    const narrow = w < 540,
      edge = narrow ? 6 : 12,
      gap = narrow ? 8 : 14;
    const cardW = Math.min(Math.floor((w - 2 * edge - gap) / 2), clamp(Math.round(w * 0.31), 234, 310));
    const cardH = cardW < 222 ? 115 : cardW < 286 ? 112 : 120;
    const above = 5,
      below = Math.floor(h - 5 - cardH);
    const split = w < 735;
    const margin = cardH + above + (split ? 46 : 35);
    const top = margin,
      bottom = h - margin,
      height = bottom - top;
    const pupil = Math.round(w * (narrow ? 0.189 : 0.174));
    const msX = Math.round(w * (narrow ? 0.545 : 0.502));
    const left0 = Math.max(edge, Math.round(pupil - cardW / 2));
    const left1 = Math.max(left0 + cardW + gap, Math.round(msX - cardW / 2));
    return {
      narrow,
      split,
      top,
      bottom,
      height,
      mid: h / 2,
      pupil,
      msX,
      lens: (narrow ? 0.728 : 0.701) * w,
      sensor: w - (narrow ? clamp(0.093 * w, 33, 50) : clamp(0.074 * w, 51, 76)),
      sep: 0.251 * height,
      R: 0.197 * height,
      cardW,
      cardH,
      above,
      below,
      left0,
      left1,
    };
  }
  function branchGeometry(i, w, h) {
    const k = sectionGeometry(w, h);
    const g1 = dot(state[i][0]),
      g2 = dot(state[i][1]);
    const center = k.mid + (i < 2 ? 1 : -1) * k.sep;
    const g0 = dot(paper[i][0]);
    // Use a shared scale for both branches. Chromatic deviation about 575 nm
    // is enlarged to resolve the focal spots. The numerical PSFs use equation 13.
    const delta = dot(pos(i, 250)),
      ref = dot(pos(i, 575));
    const spread = 0.315 * k.height * Math.tanh(delta / 126);
    const offset = 0.032 * k.height * Math.tanh(ref / 330);
    const path = (wl) => {
      const atMask = k.mid + (center - k.mid) * (g1 / g0) * (wl / 550);
      const deviation = offset + (spread * (wl - 575)) / 250;
      const atLens = atMask - 0.28 * deviation;
      const focal = center - deviation;
      return {
        atMask,
        atLens,
        focal,
        visible: Math.abs(atMask - center) < k.R && Math.abs(atLens - center) < k.R,
      };
    };
    return { i, g1, g2, center, path, delta, achromatic: len(total(i)) < 1e-7 };
  }
  function sceneDraw() {
    const { c, w, h } = canvasFor($('scene'));
    const {
      narrow,
      top,
      bottom,
      height: H,
      mid,
      pupil: x0,
      msX: x1,
      lens: x2,
      sensor: x3,
      sep,
      R,
    } = sectionGeometry(w, h);
    const branches = pair.map((i) => branchGeometry(i, w, h));
    const lineScale = narrow ? 0.83 : 1,
      beamRadius = H * 0.066;
    const samples = sampledWaves();
    const phase = frameT * 0.39;
    const apertureWidth = clamp(w * 0.014, 6, 12),
      Lw = Math.min(19, w * 0.03, R * 0.333);
    const dash = '#90a7c053';
    c.save();
    c.lineCap = 'round';
    c.lineJoin = 'round';
    function ray(a, b, col, strength, thick, offset) {
      c.save();
      c.globalCompositeOperation = 'lighter';
      c.globalAlpha = strength;
      pen(c, a, b, col(0.135), thick * 3.7 * lineScale);
      pen(c, a, b, col(0.86), thick * lineScale);
      const u = (phase + offset + 9) % 1;
      const p = mix(a, b, Math.max(u - 0.19, 0)),
        q = mix(a, b, u),
        s = mix(a, b, Math.min(u + 0.027, 1));
      if (u > 0) pen(c, p, q, grad(c, ...p, ...q, col(0), col(0.98)), thick * 1.76 * lineScale);
      pen(c, q, s, col(0.9), thick * 1.42 * lineScale);
      c.restore();
    }
    function mask(x, y, r, hue, g, first = false) {
      const a = apertureWidth / 2;
      c.save();
      c.fillStyle = grad(c, x - a, 0, x + a, 0, '#f1f7ffe0', hue, first ? '#23517a' : '#58478c', hue);
      c.fillRect(x - a, y - r, 2 * a, 2 * r);
      c.strokeStyle = hue;
      c.lineWidth = 0.95;
      c.strokeRect(x - a, y - r, 2 * a, 2 * r);
      const spacing = clamp(24 / Math.max(0.01, Math.abs(g)), 2.6, 30);
      if (first || Math.abs(g) > 1e-5) {
        for (let j = 0; j * spacing < 2 * r - 3; j++) {
          const yy = y - r + 2 + j * spacing,
            sgn = first ? (j % 2 ? 1 : -1) : Math.sign(g);
          pen(
            c,
            [x - a + 0.7, yy + 0.9 * sgn],
            [x + a - 0.7, yy - 0.9 * sgn],
            first ? '#d3edffda' : '#f1e9ffcd',
            0.93,
          );
        }
      }
      c.restore();
    }
    function glass(y) {
      c.save();
      c.translate(x2, y);
      c.beginPath();
      c.moveTo(0, -R);
      c.bezierCurveTo(-Lw * 1.42, -R * 0.59, -Lw * 1.42, R * 0.59, 0, R);
      c.bezierCurveTo(Lw * 1.42, R * 0.59, Lw * 1.42, -R * 0.59, 0, -R);
      c.closePath();
      paint(c, grad(c, -Lw, 0, Lw, 0, '#a6dbffb5', '#5fa6da4d', '#4166923e', '#9be8ffb5'), '#b2dcf5', 1.1);
      c.beginPath();
      c.moveTo(0, -R * 0.96);
      c.quadraticCurveTo(-Lw * 0.59, 0, 0, R * 0.96);
      c.strokeStyle = '#a9dcffa1';
      c.stroke();
      c.restore();
    }
    // Both pathways terminate on a single sensor.
    const sensorTop = mid - sep - R,
      sensorBottom = mid + sep + R;
    const sw = narrow ? 6 : 10;
    c.fillStyle = grad(c, x3 - 1, 0, x3 + sw, 0, '#c0d7ea', '#526984', '#192e42', '#43617a');
    c.fillRect(x3 - 1, sensorTop, sw, sensorBottom - sensorTop);
    for (let y = sensorTop + 1; y < sensorBottom; y += 4)
      pen(c, [x3 + 1, y], [x3 + sw - 2, y], '#a1dbf67a', 0.65);
    pen(c, [x3 - 1, mid], [x3 + sw, mid], '#0f1924', 2);
    // Angular separation after the shared splitter, independent control at M_i.
    const white = (a) => 'rgba(211,231,255,' + a + ')',
      incident = multi ? white : (a) => color(lambda, a);
    pen(c, [6, mid], [x3 - 6, mid], dash, 0.85, [5, 6]);
    const inRad = beamRadius;
    poly(
      c,
      [
        [4, mid - inRad],
        [x0, mid - inRad],
        [x0, mid + inRad],
        [4, mid + inRad],
      ],
      grad(c, 4, mid, x0, mid, incident(0), incident(0.15)),
    );
    for (let j = -2; j <= 2; j++)
      ray([5, mid + (j * inRad) / 2], [x0, mid + (j * inRad) / 2], incident, 0.67, 1.05, 0);
    mask(x0, mid, 0.139 * H, '#87cfff', 6.22, true);
    for (const b of branches) {
      const i = b.i,
        y = b.center,
        active = ch === i;
      pen(c, [x1 - R * 0.41, y], [x3, y], active ? '#96e1d670' : '#a8bcd160', 0.9, [4, 5]);
      mask(x1, y, R, '#b9a4ff', b.g2);
      glass(y);
    }
    c.save();
    c.beginPath();
    c.rect(0, top - 4, w, bottom - top + 8);
    c.clip();
    // Sample a finite, parallel input bundle at its edges, center and two interior
    // rays. At the lens, every ray of a wavelength is directed to the very same
    // sensor coordinate. Only the bundle width and diagram scale are schematic.
    function trace(b, wl) {
      const v = b.path(wl),
        cap = R * 0.992;
      const a = Math.max(-beamRadius, b.center - cap - v.atMask, b.center - cap - v.atLens);
      const z = Math.min(beamRadius, b.center + cap - v.atMask, b.center + cap - v.atLens);
      const ok = v.visible && z > a;
      const focus = [x3, v.focal];
      const points = [0, 0.25, 0.5, 0.75, 1].map((t) => {
        const r = ok ? a + (z - a) * t : beamRadius * (2 * t - 1);
        const path = [
          [x0, mid + r],
          [x1, v.atMask + r],
        ];
        if (ok) path.push([x2, v.atLens + r], focus);
        return path;
      });
      return { wl, col: (a) => color(wl, a), points, focus, ok };
    }
    function bundle(beam, active) {
      const { wl, points, col } = beam;
      const a = points[0],
        z = points[4],
        highlight = wl === lambda;
      const main = highlight || wl === 450 || wl === 700;

      const gain = (active ? 1 : 0.92) * (multi ? (highlight ? 1 : main ? 0.88 : 0.36) : 1.1);
      const fill = multi ? (highlight ? 0.7 : main ? 0.55 : 0.16) : 1;
      const delay = (wl - 450) * 0.00052;
      c.save();
      c.globalCompositeOperation = 'lighter';
      for (let k = 0; k < a.length - 1; k++) {
        const cone = k === 2;
        const tone = cone
          ? grad(c, x2, 0, x3, 0, col(0.16 * fill), col(0.24 * fill), col(0.36 * fill), col(0.68 * fill))
          : col((k ? 0.105 : 0.061) * fill);
        poly(c, [a[k], a[k + 1], z[k + 1], z[k]], tone);
        for (let j = 0; j < 5; j++) {
          const side = j === 0 || j === 4,
            central = j === 2;
          if (!cone && !side && !central) continue;
          const start = points[j][k],
            end = points[j][k + 1];
          if (!main) {
            // Softer outlines keep the individual cones legible in the overlap region.
            if (!cone && central)
              ray(start, end, col, Math.min(1, gain * 1.75), 1.16, -0.22 * (k + 1) - delay);
            else if (cone && side) pen(c, start, end, col(gain * 0.58), 0.85 * lineScale);
            else if (cone && central) ray(start, end, col, gain * 1.33, 1.03, -0.22 * (k + 1) - delay);
            else pen(c, start, end, col(gain * (cone ? 0.15 : 0.14)), 0.75 * lineScale);
            continue;
          }
          const power = cone ? (side ? 0.99 : central ? 0.38 : 0.2) : side ? 0.37 : central ? 0.96 : 0.1;
          const thickness = cone ? (side ? 1.38 : 0.85) : side ? 0.9 : central ? 1.42 : 0.78;
          ray(start, end, col, Math.min(1, power * gain), thickness, -0.22 * (k + 1) - delay);
        }
      }
      c.restore();
    }
    function spots(beams) {
      const valid = beams.filter((s) => s.ok).sort((a, b) => a.focus[1] - b.focus[1]);
      if (!valid.length) return;
      const same = valid.length > 1 && valid[valid.length - 1].focus[1] - valid[0].focus[1] < 1e-6;
      const inner = narrow ? 1.1 : 1.55,
        outer = narrow ? 2.6 : 3.6;
      if (same) {
        const cy = (valid[0].focus[1] + valid[valid.length - 1].focus[1]) / 2;
        c.save();
        c.globalCompositeOperation = 'lighter';
        glow(c, x3, cy, outer * 4.6, 'rgba(208,235,255,.65)');
        circ(c, x3, cy, outer, '#fbffff');
        c.restore();
        return;
      }
      const selected = valid.find((t) => t.wl === lambda);
      const gap = (valid[valid.length - 1].focus[1] - valid[0].focus[1]) / Math.max(1, valid.length - 1);
      const small = clamp(0.38 * gap, 0.82, narrow ? 1.75 : 2.4);
      for (const beam of valid) {
        const {
          focus: [x, y],
          wl,
          col,
        } = beam;
        if (beam !== selected) {
          c.save();
          c.globalCompositeOperation = 'lighter';
          glow(c, x, y, small * 3.2, col(0.46));
          c.restore();
          circ(c, x, y, small, col(0.98));
          circ(c, x, y, 0.36 * small, '#ffffffbb');
        }
      }
      if (selected) {
        const {
          focus: [x, y],
          col,
        } = selected;
        c.save();
        c.globalCompositeOperation = 'lighter';
        glow(c, x, y, outer * 3.5, col(0.57));
        c.restore();
        circ(c, x, y, outer, col(1), '#ffffffbb', 0.75);
        circ(c, x, y, inner, '#ffffff');
      }
    }
    for (const b of branches) {
      const beams = samples.map((wl) => trace(b, wl));
      beams.forEach((beam) => bundle(beam, ch === b.i));
      spots(beams);
    }
    c.restore();
    // Four stage names are the only captions on the optical path.
    const { above, below, cardH, split } = sectionGeometry(w, h);
    const captions = ['Beam-splitting metasurface', 'Dispersion-control metasurface', 'lens', 'photosensor'];
    const sz = w < 385 ? 10 : w < 495 ? 11 : w < 700 ? 12 : w < 840 ? 13 : w < 965 ? 14 : 15;
    const y = top - (split ? 19 : 12),
      lh = sz + 2;
    function link(x, y1, y2, hue) {
      if (y2 > y1) pen(c, [x, y1], [x, y2], hue, 1);
    }
    [x0, x1, x2, x3].forEach((x, i) => {
      const two = split && i < 2;
      const lines = two ? captions[i].split(' ') : [captions[i]];
      const room = i === 0 ? 2 * (x - 5) : i === 1 ? 2 * (x2 - x - 21) : i === 3 ? 2 * (w - x - 3) : w;
      c.save();
      c.fillStyle = '#dbe6f4';
      c.font = '500 ' + sz + 'px "Noto Sans",Arial,sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      lines.forEach((s, j) => c.fillText(s, x, y + (two ? (j - 0.5) * lh : 0), room));
      c.restore();
      link(
        x,
        y + sz * 0.65 + (two ? lh / 2 : 0) + 3,
        i === 0 ? top + 0.055 * H : sensorTop - 4,
        i === 1 ? '#bda4ff91' : dash,
      );
    });
    link(x1, above + cardH, y - sz * 0.65 - (split ? lh / 2 : 0) - 3, '#bda4ff91');
    link(x1, sensorBottom + 3, below, '#bda4ff91');
    link(x0, mid + 0.139 * H + 3, below, '#8bc3ff87');
    for (const [x, y, col] of [
      [x1, below, '#baabeb'],
      [x1, above + cardH, '#baabeb'],
      [x0, below, '#86bcf3'],
    ])
      circ(c, x, y, 2.25, col);
    c.restore();
  }
  function branchAt(e) {
    const box = $('scene').getBoundingClientRect(),
      y = e.clientY - box.top;
    const layout = sectionGeometry(box.width, box.height);
    if (Math.abs(y - layout.mid) < 0.055 * layout.height || y < layout.top - 3 || y > layout.bottom + 3)
      return null;
    return pair[y < layout.mid ? 0 : 1];
  }
  $('scene').onpointermove = (e) => {
    $('scene').style.cursor = branchAt(e) === null ? 'default' : 'pointer';
  };
  $('scene').onclick = (e) => {
    const i = branchAt(e);
    if (i !== null && i !== ch) select(i);
  };

  // Both crops share one physical scale. Their origin lines coincide with
  // the lens axes in the larger diagram even at fractional CSS pixel sizes.
  function sensorLayout(w, h) {
    const box = $('scene').getBoundingClientRect(),
      k = sectionGeometry(box.width, box.height);
    const mid = h / 2,
      sep = (mid * k.sep) / (k.sep + k.R);
    const boundX = w / 2 - 6,
      boundY = Math.min(sep, mid - sep) - 4;
    const halo = (4.17 * 1.21967 * 700 * f) / 2000;
    const shifts = pair.map((i) => pos(i, 125));
    const extent = (d) => Math.max(...shifts.map((p) => Math.abs(p[d])));
    const scale =
      zoom * Math.min(boundX / (Math.max(48, extent(0)) + halo), boundY / (Math.max(48, extent(1)) + halo));
    return { mid, sep, scale };
  }
  function scaleBar(c, x, y, s, maxW) {
    const unit = 10 ** Math.floor(Math.log10(maxW / s));
    const um = ([5, 2, 1].find((n) => n * unit * s <= maxW) || 1) * unit,
      width = um * s;
    const tint = '#94a9bd';
    pen(c, [x - width, y], [x, y], tint, 1.1);
    for (const xx of [x - width, x]) pen(c, [xx, y - 2.1], [xx, y + 2.1], tint, 1.05);
    label(c, Number(um.toPrecision(3)) + ' µm', x, y - 10, 10, tint, 'right', 'monospace');
  }
  function drawPSF() {
    const { c, w, h } = canvasFor($('field'));
    const { mid, sep, scale } = sensorLayout(w, h);
    pair.forEach((i, row) => {
      const top = row ? mid : 0,
        bottom = row ? h : mid,
        cx = w / 2,
        cy = mid + (row ? sep : -sep);
      c.save();
      c.beginPath();
      c.rect(0, top, w, bottom - top);
      c.clip();
      if (ch === i) {
        c.fillStyle = '#0e222380';
        c.fillRect(0, top, w, bottom - top);
      }
      pen(c, [8, cy], [w - 8, cy], '#304254', 0.75, [3, 4]);
      pen(c, [cx, top + 7], [cx, bottom - 7], '#304254', 0.75, [3, 4]);
      plotSpots(c, i, scale, [cx, cy], 575, 3, top + 3, w - 3, bottom - 3);
      label(
        c,
        fmt(span(i) / 2, 1) + ' px',
        w - 10,
        top + 14,
        w < 260 ? 10.5 : 11.5,
        ch === i ? '#abebdf' : '#c1d0de',
        'right',
        'monospace',
      );
      if (miss(i)) label(c, 'Ideal only', 9, bottom - 12, 10, '#efbe89');
      scaleBar(c, w - 11, bottom - 10, scale, Math.min(44, w * 0.15));
      c.restore();
    });
    pen(c, [0, mid], [w, mid], '#354554', 1);
  }
  function miss(i) {
    // A warning for a large departure from the designed order. Collection efficiency is not modeled.
    return (
      len(add(state[i][0], mul(nominal(i)[0], -1))) > 3.9 ||
      (len(state[i][0]) * 0.7) / TAU >= 1 ||
      (len(total(i)) * 0.7) / TAU >= 1
    );
  }
  function plotSpots(c, i, s, org, start, x0, y0, x1, y1) {
    const center = (w) => {
      let [x, y] = pos(i, w - start);
      return add(org, [x * s, -y * s]);
    };
    const first = center(450),
      last = center(700),
      distance = len(add(last, mul(first, -1)));
    const current = center(lambda),
      all = sampledWaves();

    if (multi && distance > 4) {
      const p = c.createLinearGradient(...first, ...last);
      for (let wl of wavelengths) p.addColorStop((wl - 450) / 250, color(wl, 0.41));
      pen(c, first, last, p, 1.1, [2.5, 3.6]);
    }
    let count = 0;
    for (let wl of all) {
      let [x, y] = center(wl);
      if (x < x0 || x > x1 || y < y0 || y > y1) continue;
      count++;
      const r = ((1.21967 * wl * f) / 2000) * s;
      c.save();
      c.globalCompositeOperation = 'lighter';
      glow(c, x, y, Math.max(8, 3.3 * r), color(wl, 0.135), distance < 16 ? 0.52 : 1);
      c.restore();
      airy(
        c,
        x,
        y,
        wl,
        s,
        !multi ? 1 : distance < 3 ? Math.min(0.74, 4 / all.length) : Math.min(1, Math.sqrt(13 / all.length)),
      );
    }
    if (!count) {
      label(c, 'Zoom out', org[0], org[1] + 18, 11, '#f0cd88', 'center');
    } else if (multi && distance > 12) {
      // Highlight the active wavelength without obscuring the Airy disk.
      const [x, y] = current,
        r = clamp(((1.21967 * lambda * f) / 2000) * s + 3, 5.5, 16);
      if (x >= x0 && x <= x1 && y >= y0 && y <= y1) {
        c.save();
        c.lineWidth = 1;
        c.strokeStyle = color(lambda, 0.96);
        for (let k = 0; k < 4; k++) {
          c.beginPath();
          c.arc(x, y, r, (k * Math.PI) / 2 + 0.31, ((k + 1) * Math.PI) / 2 - 0.31);
          c.stroke();
        }
        c.restore();
      }
    }
  }
  $('field').onclick = (e) => {
    const box = $('field').getBoundingClientRect();
    const { mid, sep, scale } = sensorLayout(box.width, box.height);
    const x = e.clientX - box.left,
      y = e.clientY - box.top;
    const row = y < mid ? 0 : 1,
      i = pair[row];
    const cy = mid + (row ? sep : -sep);
    if (multi && span(i) * scale > 12) {
      let best = 10,
        nearest = lambda;
      for (const wl of sampledWaves()) {
        const [u, v] = pos(i, wl - 575),
          d = Math.hypot(box.width / 2 + u * scale - x, cy - v * scale - y);
        if (d < best) {
          nearest = wl;
          best = d;
        }
      }
      setWave(nearest);
    }
    select(i);
  };
  // Retain keyboard pause without adding an on-screen toolbar.
  $('scene').addEventListener('keydown', (e) => {
    if (e.code === 'Space' && !e.repeat && !e.altKey && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      flow = !flow;
      schedule();
    }
  });
  $('allcolors').onclick = () => {
    multi = !multi;
    dirty();
  };
  $('minus').onclick = () => {
    zoom = Math.max(0.125, zoom / 1.45);
    dirty();
  };
  $('plus').onclick = () => {
    zoom = Math.min(8, zoom * 1.45);
    dirty();
  };
  $('fit').onclick = () => {
    zoom = 1;
    dirty();
  };
  let pending = 0;
  let visible = !('IntersectionObserver' in window);
  function schedule() {
    if (visible && !document.hidden && !pending) pending = requestAnimationFrame(frame);
  }
  function refreshVisibility(inView) {
    visible = inView;
    if (pending) cancelAnimationFrame(pending);
    pending = 0;
    lastTime = 0;
    schedule();
  }
  if ('IntersectionObserver' in window) {
    const viewport = new IntersectionObserver(([entry]) => refreshVisibility(entry.isIntersecting));
    viewport.observe(root);
  }
  document.addEventListener('visibilitychange', () => refreshVisibility(visible));
  const resizer = new ResizeObserver(() => dirty());
  resizer.observe($('scene'));
  resizer.observe($('field'));
  window.addEventListener('resize', dirty);
  if (document.fonts) document.fonts.ready.then(dirty);
  function frame(now) {
    pending = 0;
    const dt = lastTime ? clamp((now - lastTime) / 1000, 0, 0.06) : 0;
    lastTime = now;
    if (flow) frameT += dt;
    if (controlsDirty) {
      updateControls();
      controlsDirty = false;
    }
    if (flow || stageDirty) {
      sceneDraw();
      stageDirty = false;
    }
    if (psfDirty) {
      drawPSF();
      psfDirty = false;
    }
    if (flow) schedule();
  }
  initLabels();
  setWave(lambda);
})();
