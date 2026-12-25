"""car.glb -> car.json: the same binary model as base64 text, in lines, because the page's host serves JSON but not GLB."""

import base64
from pathlib import Path

HERE = Path(__file__).resolve().parent
b = base64.b64encode(open(HERE / 'build' / 'car.glb', 'rb').read()).decode()
n = 16000
rows = [b[i : i + n] for i in range(0, len(b), n)]
open(HERE.parent / 'assets' / 'car.json', 'w').write(
    '[\n' + ',\n'.join('"' + r + '"' for r in rows) + '\n]\n'
)
print(len(rows), 'lines', round(len(b) / 1e6, 2), 'MB')
