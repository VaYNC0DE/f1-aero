// car.raw.glb -> car.glb: fewer triangles where the surface is smooth, smaller numbers, meshopt compression.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { reorder, quantize, dedup } from '@gltf-transform/functions';
import { PropertyType } from '@gltf-transform/core';
import { MeshoptEncoder, MeshoptDecoder, MeshoptSimplifier } from 'meshoptimizer';
import fs from 'fs';
import { fileURLToPath } from 'url';

const file = name => fileURLToPath(new URL('build/' + name, import.meta.url));
await MeshoptEncoder.ready;
await MeshoptSimplifier.ready;
await MeshoptDecoder.ready;
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
const doc = await io.read(file('car.raw.glb'));
const count = () =>
  doc
    .getRoot()
    .listMeshes()
    .reduce(
      (s, m) => s + m.listPrimitives().reduce((q, p) => q + p.getIndices().getCount() / 3, 0),
      0,
    );
console.log('before', count());
// flatten dense but smooth panels: error is relative to each mesh's size
const ERR = { floor_top: 9e-5, floor_under: 9e-5, body: 4e-5, tyre: 0, decals: 0, panels: 0 };
for (const mesh of doc.getRoot().listMeshes()) {
  for (const p of mesh.listPrimitives()) {
    const n = mesh.getName();
    let e = ERR[n] ?? (n.endsWith('tyre') ? 0 : 1.2e-4);
    if (!e) continue;
    const pos = p.getAttribute('POSITION').getArray(),
      nor = p.getAttribute('NORMAL').getArray(),
      col = p.getAttribute('COLOR_0'),
      idx = new Uint32Array(p.getIndices().getArray());
    const nv = pos.length / 3,
      attr = new Float32Array(nv * 4),
      c = [0, 0, 0, 0];
    for (let i = 0; i < nv; i++) {
      attr[i * 4] = nor[i * 3];
      attr[i * 4 + 1] = nor[i * 3 + 1];
      attr[i * 4 + 2] = nor[i * 3 + 2];
      col.getElement(i, c);
      attr[i * 4 + 3] = c[0];
    }
    const [res] = MeshoptSimplifier.simplifyWithAttributes(
      idx,
      pos,
      3,
      attr,
      4,
      [0.012, 0.012, 0.012, 0.008],
      null,
      0,
      e,
      ['LockBorder'],
    );
    p.getIndices().setArray(new Uint32Array(res));
  }
}
console.log('after', count());
await doc.transform(
  dedup({ propertyTypes: [PropertyType.ACCESSOR] }),
  reorder({ encoder: MeshoptEncoder, target: 'size' }),
  quantize({
    quantizePosition: 16,
    quantizeNormal: 14,
    quantizeTexcoord: 14,
    quantizeColor: 8,
    quantizationVolume: 'mesh',
  }),
);
const { EXTMeshoptCompression } = await import('@gltf-transform/extensions');
doc
  .createExtension(EXTMeshoptCompression)
  .setRequired(true)
  .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
await io.write(file('car.glb'), doc);
console.log('MB', (fs.statSync(file('car.glb')).size / 1e6).toFixed(2));
