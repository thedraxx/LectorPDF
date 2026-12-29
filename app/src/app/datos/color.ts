/** Color dominante de una imagen; prefiere los colores vivos a los grises. */
export function colorDominante(px: Uint8ClampedArray): string {
  const grupos = new Map<number, [peso: number, r: number, g: number, b: number]>();
  for (let i = 0; i < px.length; i += 4) {
    const [r, g, b] = [px[i], px[i + 1], px[i + 2]];
    const clave = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
    const max = Math.max(r, g, b);
    const peso = 1 + (max ? (3 * (max - Math.min(r, g, b))) / 255 : 0);
    const c = grupos.get(clave) ?? [0, 0, 0, 0];
    grupos.set(clave, [c[0] + peso, c[1] + r * peso, c[2] + g * peso, c[3] + b * peso]);
  }
  const [peso, ...rgb] = [...grupos.values()].sort((a, b) => b[0] - a[0])[0] ?? [1, 31, 58, 95];
  return (
    '#' +
    rgb
      .map((v) =>
        Math.round(v / peso)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  );
}

export async function colorDeTapa(tapa: Blob): Promise<string | undefined> {
  try {
    const imagen = await createImageBitmap(tapa);
    const lienzo = document.createElement('canvas');
    lienzo.width = 24;
    lienzo.height = 36;
    const ctx = lienzo.getContext('2d')!;
    ctx.drawImage(imagen, 0, 0, 24, 36);
    imagen.close();
    return colorDominante(ctx.getImageData(0, 0, 24, 36).data);
  } catch {
    return undefined;
  }
}

/** Tinta que mejor contrasta sobre el color, según la luminancia de WCAG. */
export function tintaSobre(color: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(color.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.19 ? '#0b1420' : '#ffffff';
}
