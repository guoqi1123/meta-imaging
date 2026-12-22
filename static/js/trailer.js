// Sample only the outside 1% of each frame. The two edges remain independent.
(() => {
  const trailer = document.querySelector('#trailer');
  const movie = trailer.querySelector('video');
  const error = trailer.querySelector('.playback-error');
  movie.addEventListener('error', () => { error.hidden = false; });
  if (movie.error) error.hidden = false;

  const sides = Array.from(trailer.querySelectorAll('canvas'), canvas => canvas.getContext('2d'));
  const strip = document.createElement('canvas');
  const sampler = strip.getContext('2d', { willReadFrequently: true });
  if (!sampler || sides.some(ctx => !ctx)) return;
  const { width, height } = sides[0].canvas;
  strip.width = 2;
  strip.height = height;
  const output = sampler.createImageData(width, height);

  // Increase the vertical blur toward the outside of each side panel.
  const kernels = Array.from({ length: width }, (_, x) => {
    const sigma = 0.65 + 16 * x / (width - 1);
    return Float32Array.from({ length: Math.ceil(3 * sigma) + 1 },
      (_, distance) => Math.exp(-0.5 * (distance / sigma) ** 2));
  });

  function draw(source) {
    const w = source.videoWidth || source.naturalWidth;
    const h = source.videoHeight || source.naturalHeight;
    if (!w || !h) return;
    const band = Math.max(1, Math.round(w * 0.01));
    sampler.drawImage(source, 0, 0, band, h, 0, 0, 1, height);
    sampler.drawImage(source, w - band, 0, band, h, 1, 0, 1, height);
    const pixels = sampler.getImageData(0, 0, 2, height).data;
    sides.forEach((ctx, side) => {
      kernels.forEach((weights, x) => {
        const radius = weights.length - 1;
        for (let y = 0; y < height; y++) {
          let red = 0, green = 0, blue = 0, sum = 0;
          const end = Math.min(height - 1, y + radius);
          for (let row = Math.max(0, y - radius); row <= end; row++) {
            const k = weights[Math.abs(row - y)];
            const i = 4 * (2 * row + side);
            red += pixels[i] * k;
            green += pixels[i + 1] * k;
            blue += pixels[i + 2] * k;
            sum += k;
          }
          const p = 4 * (y * width + x);
          output.data[p] = red / sum;
          output.data[p + 1] = green / sum;
          output.data[p + 2] = blue / sum;
          output.data[p + 3] = 255;
        }
      });
      ctx.putImageData(output, 0, 0);
    });
  }

  const portrait = matchMedia('(max-aspect-ratio: 1/1)');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const poster = new Image();
  let visible = true;
  let frameId;
  function update() {
    if (!visible || portrait.matches || document.hidden || document.fullscreenElement) return;
    if (reduced.matches || movie.readyState < 2) {
      draw(poster);
      return;
    }
    draw(movie);
    if (movie.requestVideoFrameCallback && !movie.paused && frameId === undefined) {
      frameId = movie.requestVideoFrameCallback(() => {
        frameId = undefined;
        update();
      });
    }
  }

  poster.onload = update;
  poster.src = movie.poster;
  if (!movie.requestVideoFrameCallback) movie.addEventListener('timeupdate', update);
  for (const event of ['loadeddata', 'playing', 'seeked', 'pause']) movie.addEventListener(event, update);
  for (const query of [portrait, reduced]) query.addEventListener('change', update);
  document.addEventListener('visibilitychange', update);
  document.addEventListener('fullscreenchange', update);
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      update();
    }).observe(movie);
  }
  update();
})();
