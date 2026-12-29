"""Verify the tested offline page and package exactly those files for native hosts."""

import json
import re
from hashlib import sha256
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

here = Path(__file__).resolve().parent
root = here.parents[1] / 'dist' / 'editor'
package = json.loads((here / 'package.json').read_bytes())
core = json.loads((here.parent / 'muya' / 'package.json').read_bytes())
manifest = (root / 'manifest.json').read_bytes()
data = json.loads(manifest)
assets = data['assets']
if (data['protocol'], data['version'], data['coreVersion'], data['entry']) != (
    package['muyuProtocol'], package['version'], core['version'], 'index.html'
):
    raise SystemExit('Unexpected editor protocol, version, core version or entry point')

files = {p.relative_to(root).as_posix(): p for p in root.rglob('*') if p.is_file()}
notices = {
    'licenses/Muya.txt', 'licenses/Additional.txt', 'licenses/dependencies.json',
    'licenses/caseFolding.LICENSE.txt', 'licenses/DejaVuSansMono_LICENSE',
    'licenses/open-sans-LICENSE.txt', 'licenses/NOTO.md',
}
required = notices | {'index.html'}
if not required <= assets.keys() or files.keys() != assets.keys() | {'manifest.json'}:
    raise SystemExit('Missing or unlisted editor assets')
index = json.dumps(assets, ensure_ascii=False, sort_keys=True, separators=(',', ':')).encode()
if sha256(index).hexdigest() != data['digest']:
    raise SystemExit('Invalid asset digest')

archive = root.parent / f"muyu-editor-{data['version']}.zip"
with ZipFile(archive.with_suffix('.tmp'), 'w') as bundle:
    for name, path in sorted(files.items()):
        # Only distribute the types understood by the native asset loaders.
        if path.is_symlink() or (name not in required and name != 'manifest.json'
                                 and not re.fullmatch(r'assets/[^/\\]+\.(?:js|css|png|ttf|woff2?)', name)):
            raise SystemExit(f'Unexpected editor asset: {name}')
        content = manifest if name == 'manifest.json' else path.read_bytes()
        if name in notices and not content.strip():
            raise SystemExit(f'Empty editor notice: {name}')
        if path.suffix in ('.js', '.css') and re.search(rb'(?://|/\*)[#@]\s*sourceMappingURL\s*=', content):
            raise SystemExit(f'Unexpected source map: {name}')
        if name != 'manifest.json' and sha256(content).hexdigest() != assets[name]:
            raise SystemExit(f'Invalid editor asset: {name}')
        # ZipInfo defaults to a fixed DOS timestamp, independent of the checkout.
        entry = ZipInfo(name)
        entry.create_system = 3
        entry.external_attr = 0o100644 << 16
        bundle.writestr(entry, content, compress_type=ZIP_DEFLATED)
archive.with_suffix('.tmp').replace(archive)
checksum = f'{sha256(archive.read_bytes()).hexdigest()}  {archive.name}\n'
archive.with_suffix('.zip.sha256').write_bytes(checksum.encode())
print(checksum, end='')
