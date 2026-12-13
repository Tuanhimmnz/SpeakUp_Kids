import argparse
import hashlib
import io
import json
import sys
import urllib.request
import wave
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MAX_BYTES = 4 * 1024 * 1024


def checked_bytes(file, expected_hashes):
    if file.stat().st_size > MAX_BYTES:
        raise ValueError("FIXTURE_HASH_MISMATCH")
    payload = file.read_bytes()
    if hashlib.sha256(payload).hexdigest() not in expected_hashes:
        raise ValueError("FIXTURE_HASH_MISMATCH")
    return payload


def make_wav(payload):
    import av

    resampler = av.AudioResampler(format="s16", layout="mono", rate=16000)
    chunks = []
    with av.open(io.BytesIO(payload)) as container:
        for frame in container.decode(audio=0):
            chunks.extend(converted.to_ndarray().tobytes() for converted in resampler.resample(frame))
        chunks.extend(converted.to_ndarray().tobytes() for converted in resampler.resample(None))
    samples = b"".join(chunks)
    if len(samples) != 11 * 16000 * 2:
        raise ValueError("UNEXPECTED_FIXTURE_DURATION")
    output = io.BytesIO()
    with wave.open(output, "wb") as writer:
        writer.setnchannels(1)
        writer.setsampwidth(2)
        writer.setframerate(16000)
        writer.writeframes(samples)
    return output.getvalue()


def main():
    parser = argparse.ArgumentParser(description="Prepare an adult English local smoke fixture; not child benchmark data.")
    parser.add_argument("--directory", type=Path, default=ROOT / ".cache" / "fixtures")
    parser.add_argument("--verify-only", action="store_true")
    args = parser.parse_args()
    directory = args.directory.resolve()
    if not directory.is_relative_to(ROOT):
        raise ValueError("DIRECTORY_OUTSIDE_WORKSPACE")
    manifest = json.loads((ROOT / "docs" / "evidence" / "fixture-manifest.json").read_text(encoding="utf-8"))
    source = directory / "jfk.flac"
    target = directory / "jfk.wav"
    if source.exists():
        payload = checked_bytes(source, {manifest["sha256"]})
    elif args.verify_only:
        raise ValueError("MISSING_FIXTURE")
    else:
        request = urllib.request.Request(manifest["source"], headers={"User-Agent": "SpeakUp-local-smoke"})
        with urllib.request.urlopen(request, timeout=30) as response:
            payload = response.read(MAX_BYTES + 1)
        if len(payload) > MAX_BYTES or hashlib.sha256(payload).hexdigest() != manifest["sha256"]:
            raise ValueError("FIXTURE_HASH_MISMATCH")
        directory.mkdir(parents=True, exist_ok=True)
        with source.open("xb") as output:
            output.write(payload)
    if target.exists():
        audio = checked_bytes(target, set(manifest["wav"]["acceptedSha256"]))
    elif args.verify_only:
        raise ValueError("MISSING_FIXTURE")
    else:
        audio = make_wav(payload)
        if hashlib.sha256(audio).hexdigest() != manifest["wav"]["generatedSha256"]:
            raise ValueError("NORMALIZATION_HASH_MISMATCH")
        directory.mkdir(parents=True, exist_ok=True)
        with target.open("xb") as output:
            output.write(audio)
    print(json.dumps({"status": "PASS", "sourceSha256": manifest["sha256"], "wavSha256": hashlib.sha256(audio).hexdigest(), "childData": False, "audioLicense": "NOT_INDEPENDENTLY_VERIFIED_LOCAL_TEST_ONLY"}))


if __name__ == "__main__":
    try:
        main()
    except (ValueError, OSError) as error:
        print(str(error) if isinstance(error, ValueError) else "FIXTURE_IO_FAILED", file=sys.stderr)
        sys.exit(1)
