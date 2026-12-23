/*!
 * LH5 adapter from Lhasa, copyright (c) 2011-2025 Simon Howard.
 * Permission to use, copy, modify, and/or distribute this software for any
 * purpose with or without fee is hereby granted, provided that the above
 * copyright notice and this permission notice appear in all copies.
 * THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
 * WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
 * MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
 * ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
 * WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN ACTION
 * OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR IN
 * CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.
 *
 * JavaScript adaptation for DizzyAGE Web. Source revision and file mapping:
 * vendor/lhasa-source.json. Includes only LH5 and the level-0 single-file
 * container used for YM music. No filesystem extraction.
 */

const LEAF = 0x8000;
const MAX_OUTPUT = 64 * 1024 * 1024;

// Lhasa's bit_stream_reader.c: a left-aligned, bounded input bit reservoir.
class BitStream {
  constructor(input) { this.input = input; this.position = 0; this.buffer = 0; this.bits = 0; }
  read(count) {
    if (!count) return 0;
    while (this.bits < count) {
      if (this.position === this.input.length) throw Error('Truncated LH5 data');
      this.buffer |= this.input[this.position++] << (24 - this.bits);
      this.bits += 8;
    }
    const result = this.buffer >>> (32 - count);
    this.buffer <<= count;
    this.bits -= count;
    return result;
  }
  length() {
    let length = this.read(3);
    if (length === 7) while (this.read(1)) {
      if (++length > 16) throw Error('Invalid LH5 code length');
    }
    return length;
  }
}

// Lhasa's tree_decode.c: breadth-first allocation of a flat binary tree.
// Reject incomplete/oversubscribed trees rather than traversing unused nodes.
class DecodeTree {
  constructor(capacity) { this.nodes = new Uint16Array(capacity * 2); this.nodes.fill(LEAF); }
  single(code, maximum) {
    if (code >= maximum) throw Error('Invalid LH5 single code');
    this.nodes[0] = LEAF | code;
    return this;
  }
  build(lengths) {
    let allocated = 1, next = 0;
    const depth = Math.max(...lengths);
    if (!depth || depth > 16) throw Error('Invalid LH5 code lengths');
    for (let level = 1; level <= depth; level++) {
      const end = allocated;
      if (allocated + (end - next) * 2 > this.nodes.length) throw Error('Invalid LH5 tree size');
      while (next < end) { this.nodes[next++] = allocated; allocated += 2; }
      for (let symbol = 0; symbol < lengths.length; symbol++) if (lengths[symbol] === level) {
        if (next >= allocated) throw Error('Oversubscribed LH5 tree');
        this.nodes[next++] = LEAF | symbol;
      }
    }
    if (next !== allocated) throw Error('Incomplete LH5 tree');
    return this;
  }
  read(stream) {
    let node = this.nodes[0];
    while (!(node & LEAF)) node = this.nodes[node + stream.read(1)];
    return node & ~LEAF;
  }
}

// The three tables and the history ring follow lh_new_decoder.c configured
// by lh5_decoder.c (14 history bits, 4 offset bits, 510 command symbols).
class LH5Decoder {
  constructor(input, outputLength) {
    this.stream = new BitStream(input);
    this.history = new Uint8Array(16384); this.history.fill(32);
    this.historyPosition = 0;
    this.output = new Uint8Array(outputLength); this.position = 0;
    this.commands = 0;
  }
  temporaryTable() {
    const n = this.stream.read(5), tree = new DecodeTree(31);
    if (!n) return tree.single(this.stream.read(5), 31);
    const lengths = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      lengths[i] = this.stream.length();
      if (i === 2) i += this.stream.read(2);
    }
    return tree.build(lengths);
  }
  commandTable(temporary) {
    const n = this.stream.read(9), tree = new DecodeTree(510);
    if (!n) return tree.single(this.stream.read(9), 510);
    if (n > 510) throw Error('Invalid LH5 command count');
    const lengths = new Uint8Array(n);
    for (let i = 0; i < n;) {
      const code = temporary.read(this.stream);
      if (code <= 2) {
        const skip = code === 0 ? 1 : code === 1 ? 3 + this.stream.read(4) : 20 + this.stream.read(9);
        i += skip;
        if (i > n) throw Error('Invalid LH5 skipped codes');
      } else lengths[i++] = code - 2;
    }
    return tree.build(lengths);
  }
  offsetTable() {
    const n = this.stream.read(4), tree = new DecodeTree(15);
    if (!n) return tree.single(this.stream.read(4), 15);
    const lengths = new Uint8Array(n);
    for (let i = 0; i < n; i++) lengths[i] = this.stream.length();
    return tree.build(lengths);
  }
  block() {
    this.commands = this.stream.read(16);
    if (!this.commands) throw Error('Empty LH5 block');
    this.codes = this.commandTable(this.temporaryTable());
    this.offsets = this.offsetTable();
  }
  put(byte) {
    this.output[this.position++] = byte;
    this.history[this.historyPosition] = byte;
    this.historyPosition = (this.historyPosition + 1) & 16383;
  }
  decode() {
    while (this.position < this.output.length) {
      if (!this.commands) this.block();
      this.commands--;
      const command = this.codes.read(this.stream);
      if (command < 256) this.put(command);
      else {
        const count = command - 256 + 3;
        const width = this.offsets.read(this.stream);
        const offset = width ? 2 ** (width - 1) + this.stream.read(width - 1) : 0;
        const start = this.historyPosition - offset - 1;
        for (let i = 0; i < count && this.position < this.output.length; i++) this.put(this.history[(start + i) & 16383]);
      }
    }
    return this.output;
  }
}

export function decodeLH5(input, outputLength) {
  if (!Number.isSafeInteger(outputLength) || outputLength < 0 || outputLength > MAX_OUTPUT) throw Error('Invalid LH5 output size');
  return new LH5Decoder(input, outputLength).decode();
}

export function unpackLha(input) {
  if (input.length < 7 || String.fromCharCode(...input.subarray(2, 7)) !== '-lh5-') return input;
  if (input.length < 24) throw Error('Truncated LHA header');
  const headerEnd = input[0] + 2, fileNameLength = input[21];
  const view = new DataView(input.buffer, input.byteOffset, input.byteLength);
  const packedLength = view.getUint32(7, true), outputLength = view.getUint32(11, true);
  if (input[20] !== 0 || headerEnd < 24 + fileNameLength || headerEnd + packedLength > input.length) throw Error('Unsupported or invalid LHA header');
  // Preserve the player's tolerance of level-0 archives without a usable
  // header checksum/CRC. Bounds and all compressed reads remain checked.
  return decodeLH5(input.subarray(headerEnd, headerEnd + packedLength), outputLength);
}
