import asyncio
import importlib.util
import pathlib
import tempfile
import unittest
import urllib.request
from types import SimpleNamespace

spec = importlib.util.spec_from_file_location('worker', pathlib.Path(__file__).resolve().parents[1] / 'src/automation/optional-observer-worker.py')
worker = importlib.util.module_from_spec(spec)
spec.loader.exec_module(worker)
REQ = {'provider': 'browseruse', 'model': 'small:local', 'target': 'price', 'runtimeTransport':'verified-broker', 'ollamaBaseUrl':'http://127.0.0.1:44319', 'fields': [{'ref': 'F1', 'label': 'Título'}, {'ref': 'F2', 'label': 'Preço'}]}


class Contracts(unittest.IsolatedAsyncioTestCase):
    async def test_browseruse_reads_real_sdk_contract_without_actions(self):
        calls = []
        class Browser:
            def __init__(self, **kw):
                self.url = None
                self.profile = kw['browser_profile']
                calls.append('init')
            async def start(self): calls.append('start')
            async def navigate_to(self, url): self.url = url; calls.append('navigate')
            async def get_browser_state_summary(self, **kw):
                calls.append('read'); return SimpleNamespace(url=self.url, dom_state=SimpleNamespace(llm_representation=lambda: 'F1 Título\nF2 Preço'))
            async def kill(self): calls.append('kill')
        def infer(req, observed):
            self.assertIn('F2 Preço', observed)
            return {'reference': 'F2'}
        result = await worker.browseruse(REQ, 'http://127.0.0.1:1234/test', 'profile', browser_cls=Browser, profile_cls=lambda **kw: kw, infer=infer)
        self.assertEqual(result, {'reference': 'F2'})
        self.assertEqual(calls, ['init', 'start', 'navigate', 'read', 'kill'])

    async def test_skyvern_only_local_extract_and_cleanup(self):
        calls = []
        class Page:
            async def goto(self, url): calls.append('goto')
            async def extract(self, prompt, schema): calls.append('extract'); return {'reference': 'F2'}
        class Browser:
            async def get_working_page(self): return Page()
            async def close(self): calls.append('close')
        class Client:
            @classmethod
            def local(cls): calls.append('local'); return cls()
            async def launch_local_browser(self, **kw):
                self.kw = kw; calls.append('launch'); return Browser()
            async def aclose(self): calls.append('aclose')
        result = await worker.skyvern({**REQ, 'provider': 'skyvern'}, 'http://127.0.0.1:1234/test', 'profile', client_cls=Client)
        self.assertEqual(result, {'reference': 'F2'})
        self.assertEqual(calls, ['local', 'launch', 'goto', 'extract', 'close', 'aclose'])

    async def test_real_mirror_http_and_invalid_refs_and_version(self):
        async def handler(req, url, profile):
            def read():
                with urllib.request.urlopen(url, timeout=2) as response:
                    self.assertEqual(response.headers.get('Content-Security-Policy'), "default-src 'none'")
                    return response.read().decode()
            self.assertIn('F2 Preço', await asyncio.to_thread(read))
            return {'reference': 'F99'}
        result = await worker.observe(REQ, version=lambda _: '0.13.11', handlers={'browseruse': handler})
        self.assertEqual(result, {'provider': 'browseruse', 'reference': None})
        with self.assertRaises(ValueError): await worker.observe(REQ, version=lambda _: '1.0.8')
        with self.assertRaises(ValueError): worker.validate({**REQ, 'fields': [{'ref': 'F1', 'label': 'Senha'}]})
        with self.assertRaises(ValueError): worker.validate({**REQ, 'model': 'remote:cloud'})
        with self.assertRaises(ValueError): worker.validate({**REQ, 'ollamaBaseUrl':'http://127.0.0.1:11434'})


if __name__ == '__main__':
    unittest.main()
