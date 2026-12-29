"""Exercise the host package boundary with the built page and isolated copies."""

import json
import shutil
import tempfile
import unittest
from hashlib import sha256
from pathlib import Path
from zipfile import ZipFile

from packages.mobile.archive import archive

editor = Path(__file__).resolve().parents[3] / 'dist' / 'editor'


class ArchiveTest(unittest.TestCase):
    def setUp(self):
        work = tempfile.TemporaryDirectory(dir=editor.parent)
        self.addCleanup(work.cleanup)
        self.root = Path(work.name) / 'editor'
        shutil.copytree(editor / 'licenses', self.root / 'licenses')
        shutil.copyfile(editor / 'index.html', self.root / 'index.html')
        self.manifest = json.loads((editor / 'manifest.json').read_bytes())

    def write_manifest(self, reverse=False):
        assets = {
            file.relative_to(self.root).as_posix(): sha256(file.read_bytes()).hexdigest()
            for file in self.root.rglob('*') if file.is_file()
        }
        assets = dict(sorted(assets.items()))
        digest = sha256(json.dumps(assets, separators=(',', ':')).encode()).hexdigest()
        self.manifest.update(assets=dict(reversed(assets.items())) if reverse else assets, digest=digest)
        (self.root / 'manifest.json').write_text(json.dumps(self.manifest), encoding='utf-8')

    def test_path_requiring_url_escaping(self):
        (self.root / 'assets').mkdir()
        (self.root / 'assets/a b.js').write_bytes(b'let x = 1')
        self.write_manifest()
        with self.assertRaisesRegex(SystemExit, 'Unexpected editor asset'):
            archive(self.root)

    def test_source_map_inside_allowed_script(self):
        (self.root / 'assets').mkdir()
        (self.root / 'assets/editor.js').write_bytes(b'//# sourceMappingURL=data:application/json;base64,e30=')
        self.write_manifest()
        with self.assertRaisesRegex(SystemExit, 'Unexpected source map'):
            archive(self.root)

    def test_changed_page_after_manifest(self):
        self.write_manifest()
        (self.root / 'index.html').write_bytes(b'<html></html>')
        with self.assertRaisesRegex(SystemExit, 'Invalid editor asset'):
            archive(self.root)

    def test_out_of_order_index_rejected_by_host(self):
        self.write_manifest(reverse=True)
        with self.assertRaisesRegex(SystemExit, 'asset order'):
            archive(self.root)

    def test_index_must_not_hash_an_older_manifest(self):
        (self.root / 'manifest.json').write_bytes(b'{}')
        self.write_manifest()
        with self.assertRaisesRegex(SystemExit, 'manifest'):
            archive(self.root)

    def test_boolean_is_not_protocol_one(self):
        self.manifest['protocol'] = True
        self.write_manifest()
        with self.assertRaisesRegex(SystemExit, 'protocol'):
            archive(self.root)

    def test_empty_dependencies(self):
        (self.root / 'licenses/dependencies.json').write_bytes(b'[]')
        self.write_manifest()
        with self.assertRaisesRegex(SystemExit, 'dependency'):
            archive(self.root)

    def test_missing_text_needs_a_matching_supplement(self):
        (self.root / 'licenses/dependencies.json').write_bytes(b'[{"name":"example","version":"1.2"}]')
        (self.root / 'licenses/Additional.txt').write_bytes(b'example 1.20 (README.md)')
        self.write_manifest()
        with self.assertRaisesRegex(SystemExit, r'example 1\.2$'):
            archive(self.root)


class DistributionTest(unittest.TestCase):
    def test_archive_matches_tested_page(self):
        manifest = json.loads((editor / 'manifest.json').read_bytes())
        path = editor.parent / f"muyu-editor-{manifest['version']}.zip"
        checksum = f'{sha256(path.read_bytes()).hexdigest()}  {path.name}\n'
        self.assertEqual(path.with_suffix('.zip.sha256').read_bytes(), checksum.encode())
        with ZipFile(path) as bundle:
            self.assertCountEqual(bundle.namelist(), [*manifest['assets'], 'manifest.json'])
            for name in bundle.namelist():
                self.assertEqual(bundle.read(name), (editor / name).read_bytes(), name)
