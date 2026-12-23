"""Offline checks for the optional Python build tool. Never install or fetch a model."""
import hashlib
import importlib.util
import io
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch
from urllib.error import HTTPError

script = Path(__file__).resolve().parents[1] / "scripts" / "render-voice.py"
spec = importlib.util.spec_from_file_location("generator", script)
generator = importlib.util.module_from_spec(spec)
spec.loader.exec_module(generator)


def response(body, status=200, byte_range=""):
    result = io.BytesIO(body)
    result.status = status
    result.headers = {"Content-Range": byte_range}
    return result


class VoiceFiles(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.home = Path(directory.name)
        self.work = self.home / "work"
        self.work.mkdir()
        self.file = self.work / "sample.bin"
        self.part = self.file.with_suffix(".part")
        self.body = b"model file contents"
        files = {self.file.name: hashlib.sha256(self.body).hexdigest()}
        self.start(patch.object(generator, "WORK", self.work))
        self.start(patch.object(generator, "FILES", files))
        self.start(patch.object(Path, "home", return_value=self.home))
        self.start(patch.dict(os.environ, {"CARDLY_MODEL_DIR": ""}))
        self.download = self.start(patch.object(generator, "urlopen"))

    def start(self, context):
        self.addCleanup(context.stop)
        return context.start()

    def test_discovery_copy_and_reuse(self):
        for folder in ["Downloads", "Загрузки", "custom"]:
            source = self.home / folder / self.file.name
            source.parent.mkdir()
            source.write_bytes(self.body)
            if folder == "custom":
                os.environ["CARDLY_MODEL_DIR"] = str(source.parent)
            generator.model_files()
            self.assertEqual(source.read_bytes(), self.body)
            source.unlink()
            generator.model_files()
            self.assertEqual(self.file.read_bytes(), self.body)
            self.file.unlink()
        self.download.assert_not_called()

    def test_bad_download_never_becomes_a_model(self):
        self.download.return_value = response(b"html")
        with self.assertRaisesRegex(RuntimeError, "контрольная сумма"):
            generator.model_files()
        self.assertFalse(self.file.exists())
        self.assertFalse(self.part.exists())

    def test_resumable_and_ignored_range(self):
        for res in [response(self.body[4:], 206, "bytes 4-18/19"), response(self.body)]:
            self.part.write_bytes(self.body[:4])
            self.download.return_value = res
            generator.model_files()
            self.assertEqual(self.download.call_args.args[0].get_header("Range"), "bytes=4-")
            self.assertEqual(self.file.read_bytes(), self.body)
            self.file.unlink()

    def test_interrupted_download_can_resume(self):
        self.part.write_bytes(self.body[:4])
        self.download.side_effect = OSError("offline")
        with self.assertRaisesRegex(RuntimeError, "Загрузки"):
            generator.model_files()
        self.assertEqual(self.part.read_bytes(), self.body[:4])
        self.download.side_effect = [HTTPError("url", 416, "range", {}, None), response(self.body)]
        generator.model_files()
        self.assertEqual(self.file.read_bytes(), self.body)

    def test_mismatched_range_rejected(self):
        self.part.write_bytes(self.body[:4])
        self.download.return_value = response(self.body[3:], 206, "bytes 3-18/19")
        with self.assertRaisesRegex(RuntimeError, "смещение"):
            generator.model_files()
        self.assertFalse(self.file.exists())

    def test_only_heart_and_single_words(self):
        queue = self.work / "queue"
        with patch.object(generator, "start_model") as start_model:
            for voice, word in [("bella", "hello"), ("heart", "one two"), ("heart", "привет"), ("heart", "../file")]:
                queue.write_text(word, encoding="utf8")
                with patch.object(sys, "argv", ["script", voice, str(queue)]), self.assertRaises(ValueError):
                    generator.main()
            start_model.assert_not_called()

    def test_only_identical_phonemes_and_stress_reuse_inference(self):
        tokenizer = Mock()
        tokenizer.phonemize.side_effect = ["ˈaɪ.", "ˈaɪ.", "fˈɔɹ.", "fɔɹ."]
        groups = generator.pronunciations(tokenizer, ["eye", "i", "four", "for", "water"])
        self.assertEqual(groups, [("ˈaɪ.", ["eye", "i"]), ("fˈɔɹ.", ["four"]), ("fɔɹ.", ["for"]),
                                  (generator.PHONEMES["water"] + ".", ["water"])])
        self.assertTrue(all(call.args[1] == "en-us" for call in tokenizer.phonemize.call_args_list))

    def test_empty_audio_retries_with_same_heart_voice(self):
        model = Mock()
        model.create.side_effect = [ValueError("empty"), ("audio", 24000)]
        with patch.object(generator, "normalize", return_value=b"pcm"), patch.object(generator, "encode", return_value=b"data"):
            self.assertEqual(generator.render(model, "wˈɔːɾəɹ.", "heart-style"), b"data")
        self.assertEqual([c.kwargs["speed"] for c in model.create.call_args_list], [0.94, 0.84])
        for call in model.create.call_args_list:
            self.assertEqual(call.kwargs["lang"], "en-us")
            self.assertEqual(call.kwargs["voice"], "heart-style")
            self.assertTrue(call.kwargs["is_phonemes"])


if __name__ == "__main__":
    unittest.main()
