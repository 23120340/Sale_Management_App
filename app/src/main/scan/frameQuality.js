/* Small, bounded video measurements. No photos or history are retained here. */
(() => {
  function measure(rgba, width, height) {
    const pixels = new Uint8Array(width * height); let sum = 0, focus = 0;
    for (let i = 0; i < pixels.length; i++) { pixels[i] = Math.round(rgba[i * 4] * .2126 + rgba[i * 4 + 1] * .7152 + rgba[i * 4 + 2] * .0722); sum += pixels[i]; }
    for (let y = 1; y < height - 1; y++) for (let x = 1; x < width - 1; x++) {
      const i = y * width + x, lap = pixels[i - 1] + pixels[i + 1] + pixels[i - width] + pixels[i + width] - 4 * pixels[i];
      focus += lap * lap;
    }
    return { pixels, mean: sum / pixels.length, focus: focus / Math.max(1, (width - 2) * (height - 2)) };
  }
  function motion(a, b) {
    if (!a || a.pixels.length !== b.pixels.length) return Infinity;
    // Sensor exposure settling is not physical movement. Subtract its offset.
    const exposure = b.mean - a.mean; let sum = 0;
    for (let i = 0; i < a.pixels.length; i++) sum += Math.abs(b.pixels[i] - a.pixels[i] - exposure);
    return sum / a.pixels.length;
  }
  const api = { measure, motion };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else globalThis.LabelFrameQuality = api;
})();
