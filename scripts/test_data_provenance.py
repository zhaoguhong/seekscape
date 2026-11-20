"""Offline tests for Python acquisition history; use the importer environment."""
import json
import pathlib
import tempfile
import unittest
from unittest.mock import patch
import requests
import data_provenance as p


class ProvenanceTest(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory(prefix='seekscape-python-provenance-')
        self.previous_root = p.ROOT
        p.ROOT = pathlib.Path(self.folder.name)
        self.path = p.ROOT / 'raw.json'

    def tearDown(self):
        p.ROOT = self.previous_root
        self.folder.cleanup()

    def response(self, text, status=200):
        response = requests.Response()
        response.status_code = status
        response._content = text.encode()
        response.url = 'https://example.test/data'
        return response

    def history(self):
        return [json.loads(path.read_text()) for path in (p.ROOT / 'data-records/history').glob('*.json')]

    def test_reuse_and_refresh_preserve_time_and_original_version(self):
        with patch('requests.get', return_value=self.response('{"value":1}')) as fetch:
            p.download(self.path, 'https://example.test/data', source_id='test', validate=json.loads)
            first = p.read_json(p.sidecar('cache', self.path))
            p.download(self.path, 'https://example.test/data', source_id='test', validate=json.loads)
            self.assertEqual(fetch.call_count, 1)
        with patch('requests.get', return_value=self.response('{"value":2}')):
            p.download(self.path, 'https://example.test/data', source_id='test', refresh=True, validate=json.loads)
        self.path.write_text('edited in place')
        self.assertEqual((p.ROOT / first['artifact']['storedPath']).read_text(), '{"value":1}')
        reused = next(e for e in self.history() if e.get('mode') == 'cache-reuse')
        self.assertEqual(reused['downloadedAt'], first['downloadedAt'])

    def test_changed_query_and_checksum_cannot_reuse_old_response(self):
        with patch('requests.get', return_value=self.response('{"value":1}')) as fetch:
            for query in ['a', 'b']:
                p.download(self.path, 'https://example.test/data', params={'q':query}, source_id='test')
            self.path.write_text('{"edited":true}')
            p.download(self.path, 'https://example.test/data', params={'q':'b'}, source_id='test')
            self.assertEqual(fetch.call_count, 3)

    def test_failure_does_not_destroy_cache_or_fabricate_legacy_fetch_time(self):
        self.path.write_text('{"legacy":true}')
        with patch('requests.get', side_effect=AssertionError('No network allowed')):
            p.download(self.path, 'https://example.test/data', source_id='test')
        self.assertIsNone(self.history()[0]['downloadedAt'])
        with patch('requests.get', return_value=self.response('outage', 503)):
            with self.assertRaises(requests.HTTPError):
                p.download(self.path, 'https://example.test/data', source_id='test', refresh=True)
        self.assertEqual(self.path.read_text(), '{"legacy":true}')
        self.assertEqual(len([e for e in self.history() if e.get('status') == 'failed']), 1)


if __name__ == '__main__':
    unittest.main()
