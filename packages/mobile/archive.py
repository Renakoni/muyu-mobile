"""Verify the tested offline page and package exactly those files for native hosts."""

import json
import re
from hashlib import sha256
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

here = Path(__file__).resolve().parent
package = json.loads((here / 'package.json').read_bytes())
core = json.loads((here.parent / 'muya' / 'package.json').read_bytes())


def check_dependencies(contents):
    dependencies = json.loads(contents['licenses/dependencies.json'])
    if not isinstance(dependencies, list) or not dependencies:
        raise SystemExit('Empty or invalid dependency list')
    # Some packages ship only a README. Additional.txt names each such version.
    supplement = ' ' + ' '.join(contents['licenses/Additional.txt'].decode().split()) + ' '
    for dep in dependencies:
        if not isinstance(dep, dict) or not all(
            isinstance(dep.get(key), str) and dep[key].strip() for key in ('name', 'version')
        ):
            raise SystemExit('Missing dependency name or version')
        if isinstance(dep.get('text'), str) and dep['text'].strip():
            continue
        label = f"{dep['name']} {dep['version']}"
        if f' {label} ' not in supplement:
            raise SystemExit(f'Missing dependency notice: {label}')


def archive(root):
    manifest = (root / 'manifest.json').read_bytes()
    data = json.loads(manifest)
    assets = data['assets']
    if type(data['protocol']) is not int or data['protocol'] != package['muyuProtocol']:
        raise SystemExit('Unexpected editor protocol')
    if (data['version'], data['coreVersion'], data['entry']) != (package['version'], core['version'], 'index.html'):
        raise SystemExit('Unexpected editor version, core version or entry point')

    files = {p.relative_to(root).as_posix(): p for p in root.rglob('*') if p.is_file()}
    notices = {
        'licenses/Muya.txt', 'licenses/Additional.txt', 'licenses/dependencies.json',
        'licenses/caseFolding.LICENSE.txt', 'licenses/DejaVuSansMono_LICENSE',
        'licenses/open-sans-LICENSE.txt', 'licenses/NOTO.md',
    }
    required = notices | {'index.html'}
    if not required <= assets.keys() or files.keys() - {'manifest.json'} != assets.keys():
        raise SystemExit('Missing or unlisted editor assets in manifest')
    # Native hosts can hash the parsed object in insertion order.
    if list(assets) != sorted(assets):
        raise SystemExit('Invalid asset order')
    index = json.dumps(assets, ensure_ascii=False, separators=(',', ':')).encode()
    if sha256(index).hexdigest() != data['digest']:
        raise SystemExit('Invalid asset digest')

    valid_name = re.compile(r'assets/[\w-][\w.-]*\.(?:js|css|png|ttf|woff2?)', re.ASCII)
    contents = {}
    for name, path in files.items():
        # Native loaders match the encoded URL verbatim and accept a flat asset directory.
        if path.is_symlink() or (name not in required and name != 'manifest.json' and not valid_name.fullmatch(name)):
            raise SystemExit(f'Unexpected editor asset: {name}')
        content = manifest if name == 'manifest.json' else path.read_bytes()
        if name in notices and not content.strip():
            raise SystemExit(f'Empty editor notice: {name}')
        if path.suffix in ('.js', '.css') and re.search(rb'(?://|/\*)[#@]\s*sourceMappingURL\s*=', content):
            raise SystemExit(f'Unexpected source map: {name}')
        if name != 'manifest.json' and sha256(content).hexdigest() != assets[name]:
            raise SystemExit(f'Invalid editor asset: {name}')
        contents[name] = content
    check_dependencies(contents)

    output = root.parent / f"muyu-editor-{data['version']}.zip"
    with ZipFile(output.with_suffix('.tmp'), 'w') as bundle:
        for name, content in sorted(contents.items()):
            # ZipInfo defaults to a fixed DOS timestamp, independent of the checkout.
            entry = ZipInfo(name)
            entry.create_system = 3
            entry.external_attr = 0o100644 << 16
            bundle.writestr(entry, content, compress_type=ZIP_DEFLATED)
    output.with_suffix('.tmp').replace(output)
    checksum = f'{sha256(output.read_bytes()).hexdigest()}  {output.name}\n'
    output.with_suffix('.zip.sha256').write_bytes(checksum.encode())
    return checksum


if __name__ == '__main__':
    print(archive(here.parents[1] / 'dist' / 'editor'), end='')
