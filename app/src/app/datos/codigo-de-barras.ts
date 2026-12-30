/**
 * Lector de códigos de barras. Pesa cerca de 1 MB, así que se baja recién al abrir la cámara. Se
 * usa el mismo en todos los navegadores: el que algunos traen no está en iPhone ni en Firefox.
 */
let modulo: Promise<typeof import('zxing-wasm/reader')> | undefined;

export function prepararLector(): Promise<typeof import('zxing-wasm/reader')> {
  modulo ??= import('zxing-wasm/reader')
    .then(async (m) => {
      await m.prepareZXingModule({
        overrides: { locateFile: () => new URL('zxing/zxing_reader.wasm', document.baseURI).href },
        fireImmediately: true,
      });
      return m;
    })
    .catch((e) => {
      modulo = undefined;
      throw e;
    });
  return modulo;
}

/** Los códigos de producto que se ven en una imagen. */
export async function leerCodigos(imagen: ImageData | Blob): Promise<string[]> {
  const { readBarcodes } = await prepararLector();
  const codigos = await readBarcodes(imagen, {
    formats: ['EAN13'],
    tryHarder: true,
    maxNumberOfSymbols: 4,
  });
  return codigos.filter((c) => c.isValid).map((c) => c.text);
}
