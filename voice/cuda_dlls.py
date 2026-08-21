"""Registra as DLLs de CUDA/cuDNN que vêm por wheel do pip.

O CTranslate2 (motor do faster-whisper) procura cuBLAS e cuDNN no PATH do
sistema. Como instalamos por wheel (para não exigir o CUDA Toolkit), é
preciso apontar os diretórios explicitamente antes de importar o modelo.

No Windows os binários ficam em `nvidia/<pacote>/bin`; no Linux, em `lib`.
"""

import os
import sys
from pathlib import Path


def registrar() -> list[str]:
    """Adiciona os diretórios de DLL ao processo. Devolve os caminhos usados."""
    try:
        import nvidia
    except ImportError:
        return []

    usados: list[str] = []
    # `nvidia` é namespace package: não tem __file__, e pode ter várias raízes.
    for raiz in [Path(p) for p in getattr(nvidia, "__path__", [])]:
        for pacote in ("cublas", "cudnn"):
            for subdir in ("bin", "lib"):
                caminho = raiz / pacote / subdir
                if not caminho.is_dir():
                    continue
                if sys.platform == "win32":
                    os.add_dll_directory(str(caminho))
                    # CTranslate2 resolve algumas dependências via PATH.
                    os.environ["PATH"] = f"{caminho}{os.pathsep}{os.environ.get('PATH', '')}"
                else:
                    atual = os.environ.get("LD_LIBRARY_PATH", "")
                    os.environ["LD_LIBRARY_PATH"] = f"{caminho}{os.pathsep}{atual}"
                usados.append(str(caminho))
    return usados
