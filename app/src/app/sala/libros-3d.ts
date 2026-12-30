import {
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  Color,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  SRGBColorSpace,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { tintaSobre } from '../datos/color';
import { Libro, estaLeido } from '../datos/libro';
import { medidaDe } from './mueble';

const LADO = 2048;
const CELDA = { w: 124, h: 508 };
/** Píxeles por centímetro. */
const DENSIDAD = 21;
const POR_FILA = Math.floor(LADO / (CELDA.w + 4));
const POR_LAMINA = POR_FILA * 4 - 1;

export const colorDe = (l: Libro) => l.colorLomo ?? l.color ?? '#1f3a5f';

const lienzo = (w: number, h: number) => {
  const el = document.createElement('canvas');
  [el.width, el.height] = [w, h];
  return el;
};

function partir(c: CanvasRenderingContext2D, texto: string, ancho: number, maximo: number) {
  const renglones: string[] = [];
  let actual = '';
  for (const p of texto.split(/\s+/)) {
    const junto = actual ? `${actual} ${p}` : p;
    if (!actual || c.measureText(junto).width <= ancho) actual = junto;
    else {
      renglones.push(actual);
      actual = p;
    }
  }
  renglones.push(actual);
  const cabe = renglones.slice(0, maximo);
  if (renglones.length > maximo) cabe[maximo - 1] += '…';
  return cabe.map((r) => {
    while (r.length > 2 && c.measureText(r).width > ancho) r = r.replace(/.…?$/u, '…');
    return r;
  });
}

async function dibujarLomo(
  c: CanvasRenderingContext2D,
  l: Libro,
  x: number,
  y: number,
  w: number,
  h: number,
): Promise<void> {
  c.save();
  c.beginPath();
  c.rect(x - 1, y - 1, w + 2, h + 2);
  c.clip();
  const color = colorDe(l);
  c.fillStyle = color;
  c.fillRect(x - 1, y - 1, w + 2, h + 2);
  const foto = l.lomo && (await createImageBitmap(l.lomo).catch(() => null));
  if (foto) {
    c.drawImage(foto, x, y, w, h);
    foto.close();
  } else {
    const tinta = tintaSobre(color);
    c.fillStyle = tinta;
    c.globalAlpha = 0.5;
    const n = parseInt(l.id.slice(6, 8), 16) || 0;
    // filetes distintos en cada libro, para que la fila no sea uniforme
    if (n % 3) for (const f of [16, h - 20]) c.fillRect(x + 6, y + f, w - 12, 3);
    if (n % 3 === 2) for (const f of [24, h - 28]) c.fillRect(x + 6, y + f, w - 12, 2);
    c.globalAlpha = 1;
    const tam = Math.min(36, w * 0.5);
    c.font = `700 ${tam}px "Literata Variable", Georgia, serif`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.translate(x + w / 2, y + h / 2);
    c.rotate(Math.PI / 2);
    const renglones = partir(c, l.titulo, h - 76, w > tam * 2.2 ? 2 : 1);
    renglones.forEach((r, i) => c.fillText(r, 0, (i - (renglones.length - 1) / 2) * tam * 1.12));
  }
  // el lomo es apenas curvo: los costados se oscurecen
  c.setTransform(1, 0, 0, 1, 0, 0);
  const luz = c.createLinearGradient(x, 0, x + w, 0);
  luz.addColorStop(0, '#0007');
  luz.addColorStop(0.16, '#0000');
  luz.addColorStop(0.34, '#fff2');
  luz.addColorStop(0.55, '#0000');
  luz.addColorStop(1, '#0008');
  c.fillStyle = luz;
  c.fillRect(x - 1, y - 1, w + 2, h + 2);
  c.restore();
}

/** Una caja con el mismo color y el mismo punto de la lámina en todas sus caras. */
function caja(
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  color: Color,
  uv: [number, number],
): BufferGeometry {
  const g = new BoxGeometry(w, h, d);
  g.translate(x, y, z);
  const n = g.getAttribute('position').count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) color.toArray(col, i * 3);
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  const u = g.getAttribute('uv');
  for (let i = 0; i < n; i++) u.setXY(i, ...uv);
  return g;
}

export interface Libro3d {
  libro: Libro;
  malla: Group;
}

/**
 * Los libros, con los lomos dibujados en unas pocas láminas grandes: una textura por libro dejaría
 * sin memoria a un celular con una biblioteca de cientos.
 */
export async function crearLibros(libros: Libro[], anisotropia: number): Promise<Libro3d[]> {
  await document.fonts?.load('700 36px "Literata Variable"').catch(() => undefined);
  const salida: Libro3d[] = [];
  for (let desde = 0; desde < libros.length; desde += POR_LAMINA) {
    const tanda = libros.slice(desde, desde + POR_LAMINA);
    const filas = Math.ceil((tanda.length + 1) / POR_FILA);
    const el = lienzo(LADO, filas * (CELDA.h + 4));
    const c = el.getContext('2d')!;
    // la primera celda queda blanca: ahí apuntan las caras lisas
    c.fillStyle = '#fff';
    c.fillRect(0, 0, CELDA.w, CELDA.h);
    const textura = new CanvasTexture(el);
    textura.colorSpace = SRGBColorSpace;
    textura.anisotropy = anisotropia;
    const material = new MeshStandardMaterial({
      map: textura,
      vertexColors: true,
      roughness: 0.62,
    });
    const blanco: [number, number] = [40 / el.width, 1 - 200 / el.height];
    for (const [i, l] of tanda.entries()) {
      const m = medidaDe(l);
      const k = i + 1;
      const [px, py] = [
        (k % POR_FILA) * (CELDA.w + 4) + 2,
        Math.floor(k / POR_FILA) * (CELDA.h + 4) + 2,
      ];
      const w = Math.min(CELDA.w - 2, m.ancho * DENSIDAD);
      const h = Math.min(CELDA.h - 2, m.alto * DENSIDAD);
      await dibujarLomo(c, l, px, py, w, h);
      const [cuero, hojas] = [new Color(colorDe(l)), new Color(l.colorHojas ?? '#efe6d2')];
      const t = 0.22;
      const [ancho, alto, fondo] = [m.ancho, m.alto, m.fondo];
      const partes = [
        caja(t, alto, fondo, -ancho / 2 + t / 2, alto / 2, 0, cuero, blanco),
        caja(t, alto, fondo, ancho / 2 - t / 2, alto / 2, 0, cuero, blanco),
        caja(ancho - 2 * t, alto - 0.7, fondo - 0.6, 0, alto / 2, -0.05, hojas, blanco),
      ];
      const lomo = caja(ancho, alto, t, 0, alto / 2, fondo / 2, cuero, blanco);
      const [uv, col] = [lomo.getAttribute('uv'), lomo.getAttribute('color')];
      for (let v = 16; v < 20; v++) col.setXYZ(v, 1, 1, 1);
      // la cara de adelante es la quinta de la caja
      const [u0, u1] = [px / el.width, (px + w) / el.width];
      const [v0, v1] = [1 - (py + h) / el.height, 1 - py / el.height];
      uv.setXY(16, u0, v1);
      uv.setXY(17, u1, v1);
      uv.setXY(18, u0, v0);
      uv.setXY(19, u1, v0);
      partes.push(lomo);
      if (l.avance > 0 && !estaLeido(l)) {
        const cinta = new Color('#d02a41');
        const cx = ancho * 0.18;
        partes.push(
          caja(0.75, 0.08, 3.4, cx, alto + 0.05, fondo / 2 - 1.5, cinta, blanco),
          caja(0.75, 2.6, 0.08, cx, alto - 1.2, fondo / 2 + 0.17, cinta, blanco),
        );
      }
      const malla = new Mesh(mergeGeometries(partes), material);
      for (const p of partes) p.dispose();
      malla.castShadow = malla.receiveShadow = true;
      const grupo = new Group().add(malla);
      grupo.userData['id'] = l.id;
      salida.push({ libro: l, malla: grupo });
    }
    textura.needsUpdate = true;
  }
  return salida;
}

/** Pega la tapa sobre el costado del libro que da al frente cuando se lo saca. */
export async function ponerTapa({ libro, malla }: Libro3d, anisotropia: number): Promise<void> {
  if (malla.userData['tapa']) return;
  malla.userData['tapa'] = true;
  const el = lienzo(512, 768);
  const c = el.getContext('2d')!;
  const foto = libro.tapa && (await createImageBitmap(libro.tapa).catch(() => null));
  if (foto) {
    c.drawImage(foto, 0, 0, 512, 768);
    foto.close();
  } else {
    const color = libro.color ?? colorDe(libro);
    c.fillStyle = color;
    c.fillRect(0, 0, 512, 768);
    c.fillStyle = tintaSobre(color);
    c.font = '700 58px "Literata Variable", Georgia, serif';
    c.textBaseline = 'top';
    partir(c, libro.titulo, 420, 7).forEach((r, i) => c.fillText(r, 46, 56 + i * 70));
    c.font = '400 34px "Atkinson Hyperlegible", sans-serif';
    partir(c, libro.autor, 420, 2).forEach((r, i) => c.fillText(r, 46, 660 + i * 42));
  }
  const m = medidaDe(libro);
  const textura = new CanvasTexture(el);
  textura.colorSpace = SRGBColorSpace;
  textura.anisotropy = anisotropia;
  const tapa = new Mesh(
    new PlaneGeometry(m.fondo + 0.1, m.alto),
    new MeshStandardMaterial({ map: textura, roughness: 0.5 }),
  );
  tapa.rotation.y = Math.PI / 2;
  tapa.position.set(m.ancho / 2 + 0.02, m.alto / 2, 0.05);
  tapa.receiveShadow = true;
  malla.add(tapa);
}
