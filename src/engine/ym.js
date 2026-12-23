// YM format reader and player integration, copyright 2026 altsoph.
// Written from the published YM format specification, not ST-Sound code.
// The synthesis implementation is Ayumi (MIT); decompression is Lhasa (ISC).
import {Ayumi} from './vendor/ayumi.js';
import {processMono} from './ayumi-mono.js';
import {unpackLha} from './lh5.js';

const SAMPLE_RATE = 44100;
const decodeText = bytes => {
  let text = '';
  for (const byte of bytes) text += String.fromCharCode(byte);
  return text;
};

// Register adapter for the established player interface. Each channel is
// placed fully left, then divided by three to obtain the original mono range.
export class YMChip {
  constructor(clock = 2000000, rate = SAMPLE_RATE, isYM = true) {
    if (!Number.isFinite(clock) || clock <= 0 || !Number.isFinite(rate) || rate <= 0 || clock / (rate * 64) >= 1) throw Error('Unsupported AY/YM clock or sample rate');
    this.clock = clock; this.rate = rate; this.isYM = isYM;
    this.reset();
  }
  reset() {
    this.reg = new Uint8Array(14);
    this.synth = new Ayumi(); this.synth.configure(this.isYM, this.clock, this.rate);
    for (let channel = 0; channel < 3; channel++) this.synth.setPan(channel, 0, false);
    for (let register = 0; register < 14; register++) this.write(register, 0);
    this.write(7, 255);
  }
  write(register, value) {
    if (!Number.isInteger(register) || register < 0 || register > 13) throw Error('Invalid AY/YM register');
    const mask = [255,15,255,15,255,15,31,255,31,31,31,255,255,15][register];
    this.reg[register] = value & mask;
    const r = this.reg, a = this.synth;
    if (register < 6) {
      const channel = register >> 1;
      a.setTone(channel, r[channel * 2] + 256 * r[channel * 2 + 1]);
    } else if (register === 6) a.setNoise(r[6]);
    else if (register <= 10) {
      for (let channel = 0; channel < 3; channel++) {
        a.setVolume(channel, r[8 + channel]);
        a.setMixer(channel, r[7] >> channel, r[7] >> (channel + 3), r[8 + channel] >> 4);
      }
    } else if (register < 13) a.setEnvelope(r[11] + 256 * r[12]);
    else a.setEnvelopeShape(r[13]);
  }
  sample() {
    processMono(this.synth);
    return Math.round(Math.max(-1, Math.min(1, this.synth.left / 3)) * 32767);
  }
}

class YMReader {
  constructor(bytes) { this.bytes = bytes; this.at = 0; }
  take(count) {
    if (this.at + count > this.bytes.length) throw Error('Truncated YM data');
    const value = this.bytes.subarray(this.at, this.at + count); this.at += count;
    return value;
  }
  integer(count, littleEndian = false) {
    const bytes = this.take(count);
    let value = 0;
    for (let i = 0; i < count; i++) value = value * 256 + bytes[littleEndian ? count - 1 - i : i];
    return value;
  }
  text() {
    const end = this.bytes.indexOf(0, this.at);
    if (end < 0) throw Error('Truncated YM metadata');
    const text = decodeText(this.take(end - this.at)); this.at++;
    return text;
  }
}

export function readYM(input) {
  const reader = new YMReader(unpackLha(input)), version = decodeText(reader.take(4));
  const song = {frames: 0, clock: 2000000, rate: 50, loop: 0, title: '', author: '', comment: ''};
  let storedRegisters;
  if (version === 'YM3!' || version === 'YM3b') {
    const tailBytes = version === 'YM3b' ? 4 : 0;
    song.frames = Math.floor((reader.bytes.length - reader.at - tailBytes) / 14);
    if (song.frames < 1) throw Error('Invalid YM dimensions');
    storedRegisters = 14;
    if (tailBytes) {
      const loopReader = new YMReader(reader.bytes.subarray(reader.bytes.length - tailBytes));
      song.loop = loopReader.integer(4, true);
    }
  } else if (version === 'YM5!' || version === 'YM6!') {
    if (decodeText(reader.take(8)) !== 'LeOnArD!') throw Error('Invalid YM signature');
    song.frames = reader.integer(4);
    reader.integer(4); // Attributes: the official engine always uses interleaved data.
    const drums = reader.integer(2);
    song.clock = reader.integer(4); song.rate = reader.integer(2); song.loop = reader.integer(4);
    const extraLength = reader.integer(2);
    if (drums) throw Error('YM digidrums not yet supported');
    reader.take(extraLength);
    song.title = reader.text(); song.author = reader.text(); song.comment = reader.text();
    storedRegisters = 16;
  } else throw Error(`YM format ${version} not yet supported`);

  if (song.frames < 1 || song.frames > 200000 || song.rate < 1 || song.rate > 1000) throw Error('Invalid YM dimensions');
  if (!song.clock || song.clock >= SAMPLE_RATE * 64) throw Error('Unsupported AY/YM clock or sample rate');
  const data = reader.take(song.frames * storedRegisters);
  song.registers = new Uint8Array(song.frames * 14);
  for (let frame = 0; frame < song.frames; frame++) {
    if (storedRegisters === 16 && ((data[song.frames + frame] | data[3 * song.frames + frame]) & 0x30)) throw Error('YM special effects not yet supported');
    for (let register = 0; register < 14; register++) song.registers[14 * frame + register] = data[song.frames * register + frame];
  }
  return song;
}

export function renderYM(song) {
  // Preserve the official player's 100 ms buffer duration and integer samples
  // per music frame. Music-loop callbacks and old saved positions depend on it.
  const milliseconds = Math.floor(song.frames * 1000 / song.rate);
  const length = Math.floor(milliseconds / 100) * (SAMPLE_RATE / 10);
  const pcm = new Int16Array(length), chip = new YMChip(song.clock, SAMPLE_RATE);
  const frameSamples = Math.floor(SAMPLE_RATE / song.rate);
  let output = 0, musicFrame = 0;
  while (output < pcm.length) {
    const count = Math.min(frameSamples, pcm.length - output);
    if (count === frameSamples) {
      const state = song.registers.subarray(musicFrame * 14, ++musicFrame * 14);
      for (let register = 0; register < 14; register++) if (register !== 13 || state[register] !== 255) chip.write(register, state[register] ?? 0);
    }
    const end = output + count;
    while (output < end) pcm[output++] = chip.sample();
  }
  return {pcm, rate: SAMPLE_RATE, loopFrame: song.loop, frameRate: song.rate};
}
