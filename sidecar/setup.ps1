# Creates sidecar\.venv (Python 3.12) with faster-whisper and the CUDA 12 / cuDNN 9 runtime DLLs.
# Needs uv: https://docs.astral.sh/uv/  (winget install astral-sh.uv)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
uv venv --python 3.12 .venv
uv pip install --python .venv\Scripts\python.exe -r requirements.txt
.venv\Scripts\python.exe stt_server.py --selftest
