"""Pin and adapt Ayumi's MIT-licensed JavaScript port; development only.

python tools/vendor-ayumi.py [--upstream /path/to/ayumi-js]
The built browser player performs no downloads.
"""
from pathlib import Path
import argparse
import hashlib
import json
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
REVISION = '3a1fb9120cc2c5ef8f538af59b46701e4c2305bb'
UPSTREAM = 'https://raw.githubusercontent.com/alexanderk23/ayumi-js/' + REVISION + '/'
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--upstream', type=Path)
args = parser.parse_args()
files = {}
HASHES = {'ayumi.js': 'ded3df8aa2a063bd873ec0fedf167a2f2873034467a94aaa17441feb888b1ba8',
          'LICENSE': 'e45be409a54a64d7473d15d7d5638959c6c7e6ce90a9f013a7f89351709a3acf'}
for name in ('ayumi.js', 'LICENSE'):
    files[name] = (args.upstream / name).read_bytes() if args.upstream else urllib.request.urlopen(UPSTREAM + name, timeout=30).read()
    assert hashlib.sha256(files[name]).hexdigest() == HASHES[name], 'Unexpected upstream content: ' + name

source = files['ayumi.js'].decode().replace('\r\n', '\n')
assert source.count('Ayumi = function() {') == 1
source = source.replace('Ayumi = function() {', 'export const Ayumi = function() {')
# Match the upstream C implementation for zero noise period. All period values
# still pass through the original 5-bit mask.
source = source.replace('this.noisePeriod = period & 0x1f;', 'period &= 0x1f;\n  this.noisePeriod = period || 1;')
# Reuse the 23 FIR views rather than allocate two typed-array views per sample.
source = source.replace('  this.firIndex = 0;', '''  this.firIndex = 0;
  this.firViewsLeft = Array.from({length: 23}, (_, i) => this.firLeft.subarray(FIR_SIZE - i * DECIMATE_FACTOR));
  this.firViewsRight = Array.from({length: 23}, (_, i) => this.firRight.subarray(FIR_SIZE - i * DECIMATE_FACTOR));''')
source = source.replace('  var firOffset = FIR_SIZE - this.firIndex * DECIMATE_FACTOR;\n  var firLeft = this.firLeft.subarray(firOffset);\n  var firRight = this.firRight.subarray(firOffset);',
                        '  var firLeft = this.firViewsLeft[this.firIndex];\n  var firRight = this.firViewsRight[this.firIndex];')
notice_text = files['LICENSE'].decode().strip() + '\n\nJavaScript port: Alexander Kovalenko.\nAdapted for DizzyAGE Web: ES module, zero-noise-period correction, cached FIR views.'
notice = '/*!\n' + '\n'.join(' * ' + line if line else ' *' for line in notice_text.splitlines()) + '\n */\n'
(ROOT / 'src/engine/vendor/ayumi.js').write_text(notice + source, encoding='utf-8')
(ROOT / 'licenses/Ayumi-MIT.txt').write_bytes(files['LICENSE'])
metadata = {'project': 'Ayumi', 'original_author': 'Peter Sovietov', 'javascript_port_author': 'Alexander Kovalenko',
            'license': 'MIT', 'source': 'https://github.com/alexanderk23/ayumi-js', 'revision': REVISION,
            'c_reference': {'source': 'https://github.com/true-grue/ayumi', 'revision': '07c08b4874c359169e4a028edf73f046d8b763e2'},
            'files': {name: hashlib.sha256(data).hexdigest() for name, data in files.items()},
            'adaptations': ['ES module export', 'Noise period zero becomes one, matching the C reference', 'Reuse FIR views; no per-sample subarray allocations']}
(ROOT / 'src/engine/vendor/ayumi-source.json').write_text(json.dumps(metadata, indent=2) + '\n', encoding='utf-8')
print('Vendored Ayumi JS ' + REVISION)
