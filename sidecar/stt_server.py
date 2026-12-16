"""Local speech-to-text sidecar for Interview Copilot.

Protocol (stdin, binary): repeated frames of
    uint32 little-endian byte length, uint8 source (0 = me / mic, 1 = interviewer / system audio),
    then that many bytes of 16 kHz mono int16 PCM (one VAD-cut utterance).
Output (stdout): one JSON object per line:
    {"type": "ready", "device": ..., "model": ...}
    {"type": "text", "source": "me"|"interviewer", "text": ..., "lang": ...}
    {"type": "log"|"error", "msg": ...}
"""
import argparse
import json
import os
import site
import struct
import sys


def emit(**msg):
    sys.stdout.write(json.dumps(msg) + "\n")
    sys.stdout.flush()


def add_cuda_dlls():
    # pip's nvidia-cublas-cu12 / nvidia-cudnn-cu12 ship DLLs that ctranslate2 must find on Windows.
    for base in site.getsitepackages():
        for sub in ("nvidia/cublas/bin", "nvidia/cudnn/bin", "nvidia/cuda_nvrtc/bin"):
            p = os.path.join(base, sub)
            if os.path.isdir(p):
                os.add_dll_directory(p)
                os.environ["PATH"] = p + os.pathsep + os.environ.get("PATH", "")


def read_exact(stream, n):
    buf = b""
    while len(buf) < n:
        chunk = stream.read(n - len(buf))
        if not chunk:
            return None
        buf += chunk
    return buf


def load(model_name, device):
    import numpy as np
    from faster_whisper import WhisperModel

    model = WhisperModel(model_name, device=device, compute_type="float16" if device == "cuda" else "int8")
    # Warm up: the first inference is where missing CUDA DLLs fail, so fail here, not mid-interview.
    segments, _ = model.transcribe(np.zeros(16000, dtype=np.float32), beam_size=1)
    list(segments)
    return model


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", default="large-v3-turbo")
    ap.add_argument("--device", default="cuda")
    ap.add_argument("--language", default="auto")
    ap.add_argument("--selftest", action="store_true", help="load the model, report, exit")
    args = ap.parse_args()

    if os.name == "nt":
        add_cuda_dlls()

    try:
        import numpy as np
    except ImportError:
        emit(type="error", msg="numpy/faster-whisper missing. Run: npm run setup:stt")
        return 1

    device, model_name = args.device, args.model
    try:
        model = load(model_name, device)
    except Exception as e:  # CUDA missing or out of memory: fall back so transcription still works.
        emit(type="log", msg=f"{device} load failed ({e}); falling back to CPU small int8")
        device, model_name = "cpu", "small"
        try:
            model = load(model_name, device)
        except Exception as e2:
            emit(type="error", msg=f"Whisper failed to load: {e2}")
            return 1

    emit(type="ready", device=device, model=model_name)
    if args.selftest:
        return 0

    lang = None if args.language == "auto" else args.language
    stdin = sys.stdin.buffer
    while True:
        hdr = read_exact(stdin, 5)
        if hdr is None:
            return 0
        n, src = struct.unpack("<IB", hdr)
        pcm = read_exact(stdin, n)
        if pcm is None:
            return 0
        audio = np.frombuffer(pcm, dtype=np.int16).astype(np.float32) / 32768.0
        try:
            segments, info = model.transcribe(
                audio,
                language=lang,
                beam_size=1,
                vad_filter=True,
                condition_on_previous_text=False,
                without_timestamps=True,
            )
            text = " ".join(s.text.strip() for s in segments).strip()
        except Exception as e:
            emit(type="error", msg=f"transcribe failed: {e}")
            continue
        if text:
            emit(type="text", source="interviewer" if src == 1 else "me", text=text, lang=info.language)


if __name__ == "__main__":
    sys.exit(main())
