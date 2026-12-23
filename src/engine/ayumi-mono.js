// Mono execution path derived from Ayumi / ayumi-js (MIT).
// Peter Sovietov; JavaScript port Alexander Kovalenko. See licenses/Ayumi-MIT.txt.
// Omits the unused right-channel interpolation/filter only. Channel counters,
// mixer, left interpolation, FIR coefficients and DC filter remain identical.
export function processMono(a) {
  const c = a.interpolatorLeft.c, y = a.interpolatorLeft.y, fir = a.firViewsLeft[a.firIndex];
  a.firIndex = (a.firIndex + 1) % 23;
  for (let i = 7; i >= 0; i--) {
    a.x += a.step;
    if (a.x >= 1) {
      a.x--;
      y[0] = y[1]; y[1] = y[2]; y[2] = y[3];
      const noise = a.updateNoise(), envelope = a.updateEnvelope();
      let level = 0;
      for (let channel = 0; channel < 3; channel++) {
        const ch = a.channels[channel];
        const gate = (a.updateTone(channel) | ch.tOff) & (noise | ch.nOff);
        level += a.dacTable[gate * (ch.eOn ? envelope : ch.volume * 2 + 1)] * ch.panLeft;
      }
      y[3] = level;
      const delta = y[2] - y[0];
      c[0] = .5 * y[1] + .25 * (y[0] + y[2]);
      c[1] = .5 * delta;
      c[2] = .25 * (y[3] - y[1] - delta);
    }
    fir[i] = (c[2] * a.x + c[1]) * a.x + c[0];
  }
  a.left = a.dcFilter(a.dcFilterLeft, a.dcIndex, a.decimate(fir));
  a.dcIndex = (a.dcIndex + 1) & 1023;
}
