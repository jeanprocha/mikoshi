"""Confere se o PyTorch enxerga a GPU (o Kokoro depende disso)."""

import torch

print(f"torch      : {torch.__version__}")
print(f"CUDA build : {torch.version.cuda}")
print(f"disponivel : {torch.cuda.is_available()}")
if torch.cuda.is_available():
    print(f"GPU        : {torch.cuda.get_device_name(0)}")
