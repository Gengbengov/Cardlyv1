"""Build-time American English recordings. The browser never downloads this model."""
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
from time import monotonic
from urllib.error import HTTPError
from urllib.request import Request, urlopen
import os
import re
import shutil
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
WORK = ROOT / ".cardly-voices"
RELEASE = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.1/"
# Checksums from the official release. Use full precision for offline rendering.
FILES = {
    "kokoro-v1.0.onnx": "beb0d1848dee9a49da392cc3df26958d46cfa35d321edf434f52949153f0df3a",
    "voices-v1.0.bin": "bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d",
}
REQUIREMENTS = ["kokoro-onnx==0.6.1", "lameenc==1.9.0"]
SPOKEN = {
    "i": "I", "tv": "TV", "dvd": "DVD", "cd": "CD", "aids": "AIDS",
    "cv": "C V", "dna": "D N A", "dr": "Doctor", "mp": "M P", "mr": "Mister",
    "mrs": "Missus", "ms": "Miz", "pc": "P C", "pe": "P E", "ps": "P S", "x-ray": "X-ray",
    "a-m": "A M", "p-m": "P M", "care-of": "care of", "e-g": "E G", "i-e": "I E",
    "etc": "et cetera", "fiance": "fiancé", "fiancee": "fiancée", "cliche": "cliché",
}
# Explicit stress for the parts of speech used by the lessons.
PHONEMES = {
    "live": "lˈɪv", "minute": "mˈɪnɪt", "subject": "sˈʌbdʒɛkt",
    "desert": "dˈɛzɚt", "perfect": "pˈɜːɹfɪkt", "present": "pɹˈɛzənt",
    "record": "ɹˈɛkɚd", "water": "wˈɔːɾəɹ",
}


def runtime():
    if not (3, 10) <= sys.version_info[:2] <= (3, 13):
        raise RuntimeError("Нужен Python 3.10–3.13. Задайте путь к нему в CARDLY_PYTHON.")
    version = "-".join(REQUIREMENTS) + "-" + sys.implementation.cache_tag
    target = WORK / version
    if not target.is_dir():
        print("Устанавливаю инструменты озвучки в .cardly-voices", flush=True)
        with TemporaryDirectory(dir=WORK) as temp:
            packages = Path(temp) / "packages"
            subprocess.run([sys.executable, "-m", "pip", "install", "--disable-pip-version-check",
                            "--only-binary=:all:", "--target", str(packages), *REQUIREMENTS], check=True)
            packages.rename(target)
    sys.path.insert(0, str(target))


def checksum(path):
    digest = sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def download(filename, temp):
    offset = temp.stat().st_size if temp.is_file() else 0
    headers = {"Range": f"bytes={offset}-"} if offset else {}
    try:
        response = urlopen(Request(RELEASE + filename, headers=headers), timeout=90)
    except HTTPError as exc:
        if exc.code != 416 or not offset:
            raise
        temp.unlink()
        response = urlopen(RELEASE + filename, timeout=90)
    with response:
        if response.status == 206:
            if not response.headers.get("Content-Range", "").startswith(f"bytes {offset}-"):
                raise RuntimeError("Неверное смещение при загрузке " + filename)
        else:
            offset = 0
        print(f"Загружаю {filename} с {offset // 1048576} МБ", flush=True)
        with temp.open("ab" if offset else "wb") as output:
            last = offset
            for chunk in iter(lambda: response.read(1024 * 1024), b""):
                output.write(chunk)
                if output.tell() - last >= 16 * 1024 * 1024:
                    last = output.tell()
                    print(f"{filename} — {last // 1048576} МБ", flush=True)


def model_files():
    folders = [Path.home() / "Downloads", Path.home() / "Загрузки"]
    if os.environ.get("CARDLY_MODEL_DIR"):
        folders.insert(0, Path(os.environ["CARDLY_MODEL_DIR"]).expanduser())
    for filename, digest in FILES.items():
        path = WORK / filename
        if path.is_file() and checksum(path) == digest:
            continue
        temp = path.with_suffix(".part")
        for folder in folders:
            source = folder / filename
            if source.is_file() and checksum(source) == digest:
                print("Использую локальный файл " + str(source), flush=True)
                shutil.copyfile(source, temp)
                break
        else:
            try:
                download(filename, temp)
            except OSError as exc:
                raise RuntimeError(f"Не удалось скачать {filename}. {exc}\n"
                                   f"Сохраните {RELEASE + filename} в Загрузки и повторите команду.") from exc
        if checksum(temp) != digest:
            temp.unlink()
            raise RuntimeError("Не совпала контрольная сумма " + filename)
        temp.replace(path)


def start_model():
    runtime()
    model_files()
    import onnxruntime as ort
    from kokoro_onnx import Kokoro

    options = ort.SessionOptions()
    # Independent short words scale better than several threads per inference.
    options.intra_op_num_threads = 1
    session = ort.InferenceSession(str(WORK / "kokoro-v1.0.onnx"), sess_options=options,
                                   providers=["CPUExecutionProvider"])
    return Kokoro.from_session(session, str(WORK / "voices-v1.0.bin"))


def normalize(samples, rate):
    import numpy as np

    audio = np.asarray(samples, dtype=np.float32).reshape(-1)
    if rate != 24000 or not len(audio) or not np.isfinite(audio).all():
        raise ValueError("нет корректного звука 24 кГц")
    peak = float(np.max(np.abs(audio)))
    if peak < 0.01:
        raise ValueError("тишина")
    # Leave headroom for final consonants. Only trim quiet lead-in and tail.
    active = np.flatnonzero(np.abs(audio) > peak * 0.008)
    if active[-1] - active[0] < rate * 0.10 or len(active) < rate * 0.025:
        raise ValueError("слишком короткая запись")
    audio = audio[max(0, active[0] - int(rate * 0.04)):active[-1] + int(rate * 0.09)]
    if len(audio) > rate * 5:
        raise ValueError("слишком длинная запись")
    gain = min(0.87 / peak, 0.115 / float(np.sqrt(np.mean(audio ** 2))))
    return np.pad((audio * (gain * 32767)).astype("<i2"), (480, 960)).tobytes()


def encode(pcm):
    import lameenc

    encoder = lameenc.Encoder()
    encoder.set_channels(1)
    encoder.set_in_sample_rate(24000)
    encoder.set_bit_rate(64)
    encoder.set_quality(2)
    mp3 = bytes(encoder.encode(pcm) + encoder.flush())
    if not 128 <= len(mp3) <= 65536 or mp3[:1] != b"\xff":
        raise ValueError("повреждён MP3")
    return mp3


def pronunciations(tokenizer, words):
    # Use the same en-US phonemes that Kokoro.create would produce for each
    # word in isolation. Preserve punctuation, pauses and stress in the key.
    groups = {}
    for word in words:
        if word in PHONEMES:
            prompt = PHONEMES[word] + "."
        else:
            prompt = tokenizer.phonemize(SPOKEN.get(word, word) + ".", "en-us")
        if not prompt.strip(" ˈˌ."):
            raise ValueError("Не удалось разобрать " + word)
        groups.setdefault(prompt, []).append(word)
    return list(groups.items())


def render(model, prompt, style):
    for speed in (0.94, 0.84):
        try:
            samples, rate = model.create(prompt, voice=style, lang="en-us",
                                         speed=speed, trim=False, is_phonemes=True)
            return encode(normalize(samples, rate))
        except ValueError as exc:
            error = str(exc)
    raise ValueError(error)


def main():
    voice, queue = sys.argv[1:]
    words = Path(queue).read_text(encoding="utf-8").splitlines()
    if voice != "heart" or not words or any(not re.fullmatch(r"[a-z]+(?:[-'][a-z]+)*", w) for w in words):
        raise ValueError("Проверьте имя голоса и список слов.")
    WORK.mkdir(exist_ok=True)
    if hasattr(os, "nice"):
        os.nice(10)
    model = start_model()
    style = model.get_voice_style("af_heart")
    folder = WORK / "clips-v1" / voice
    groups = pronunciations(model.tokenizer, words)
    started = monotonic()

    def save(prompt, matches):
        data = render(model, prompt, style)
        for word in matches:
            path = folder / word[0] / ("w-" + word + ".mp3")
            path.parent.mkdir(parents=True, exist_ok=True)
            temp = path.with_suffix(".part")
            temp.write_bytes(data)
            temp.replace(path)

    print(f"Heart. Слов — {len(words)}, уникальных произношений — {len(groups)}. MP3 сохраняются сразу.", flush=True)
    failures = []
    completed = 0
    workers = min(6, max(1, (os.cpu_count() or 2) // 2))
    with ThreadPoolExecutor(max_workers=workers) as pool:
        for i in range(0, len(groups), 64):
            jobs = [(pool.submit(save, prompt, matches), matches) for prompt, matches in groups[i:i + 64]]
            for j, (job, matches) in enumerate(jobs, i + 1):
                try:
                    job.result()
                    completed += len(matches)
                except ValueError as error:
                    failures.append(", ".join(matches) + " — " + str(error))
                    if len(failures) >= 20:
                        raise RuntimeError("Проверьте генератор. " + ", ".join(failures))
                if j == 10 or j % 100 == 0 or j == len(groups):
                    left = round((monotonic() - started) * (len(groups) - j) / j / 60)
                    print(f"Сохранено {completed}/{len(words)}, осталось около {left} мин.", flush=True)
    if failures:
        raise RuntimeError("Не удалось подготовить " + ", ".join(failures))


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        sys.exit("Остановлено. Повторный запуск продолжит работу.")
    except Exception as error:
        sys.exit("Озвучка прервана. " + str(error))
