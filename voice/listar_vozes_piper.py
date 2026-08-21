"""Lista as vozes em português disponíveis no Piper."""

import contextlib
import io

from piper.download_voices import list_voices

captura = io.StringIO()
with contextlib.redirect_stdout(captura):
    resultado = list_voices()

vozes = resultado if resultado else captura.getvalue().split()
pt = sorted({v for v in vozes if str(v).lower().startswith("pt")})
print(f"Vozes PT no Piper ({len(pt)}):")
for v in pt:
    print("  ", v)
