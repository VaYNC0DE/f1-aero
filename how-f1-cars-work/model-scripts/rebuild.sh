#!/bin/sh
# Makes everything in ../assets, and ../lib/three.js, from scratch. Takes a few minutes.
# Tested with Python 3.13 and Node.js 22.
set -e
cd "$(dirname "$0")"

# the Python packages go into a folder of their own, .venv, so nothing on the computer changes
python3 -m venv .venv
. .venv/bin/activate
pip install -r requirements.txt
npm install

python build_car.py      # shapes and baked shading -> build/car.raw.glb, ../assets/rig.json, ../assets/ground.png
node compress_car.mjs    # -> build/car.glb
python pack_car.py       # -> ../assets/car.json
python pack_pit.py       # crew, wheels, guns, jacks and gantry -> ../assets/pit.json

cp node_modules/@fontsource-variable/saira/files/saira-latin-wdth-normal.woff2 ../assets/saira.woff2
npx esbuild three-entry.js --bundle --minify --format=esm --legal-comments=inline --outfile=../lib/three.js
