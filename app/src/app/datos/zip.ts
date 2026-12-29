/**
 * ZIP sin comprimir, armado con Blobs: los PDF y EPUB ya vienen comprimidos, y así solo hay un
 * libro a la vez en memoria aunque la biblioteca pese cientos de megas.
 */
const TABLA = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n;
});

export function crc32(datos: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of datos) c = TABLA[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const LOCAL = 0x04034b50;
const CENTRAL = 0x02014b50;
const FIN = 0x06054b50;
/** El formato clásico guarda tamaños en 32 bits y cantidades en 16. */
const TOPE = 0xffffffff;

export class ZipRoto extends Error {}
export class ZipMuyGrande extends Error {}

export class Empaquetador {
  private readonly partes: BlobPart[] = [];
  private readonly indice: BlobPart[] = [];
  private largo = 0;
  private largoIndice = 0;
  private cantidad = 0;

  agregar(nombre: string, datos: ArrayBuffer): void {
    const titulo = new TextEncoder().encode(nombre);
    const crc = crc32(new Uint8Array(datos));
    if (this.largo + datos.byteLength + titulo.length + 1000 > TOPE || this.cantidad >= 65_000) {
      throw new ZipMuyGrande();
    }
    const comun = (v: DataView, i: number) => {
      v.setUint16(i, 20, true);
      v.setUint16(i + 2, 0x0800, true); // nombres en UTF-8
      v.setUint16(i + 4, 0, true);
      v.setUint16(i + 6, 0, true);
      v.setUint16(i + 8, 0x21, true); // 1/1/1980: la fecha no aporta nada
      v.setUint32(i + 10, crc, true);
      v.setUint32(i + 14, datos.byteLength, true);
      v.setUint32(i + 18, datos.byteLength, true);
      v.setUint16(i + 22, titulo.length, true);
    };
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, LOCAL, true);
    comun(local, 4);
    const central = new DataView(new ArrayBuffer(46));
    central.setUint32(0, CENTRAL, true);
    central.setUint16(4, 20, true);
    comun(central, 6);
    central.setUint32(42, this.largo, true);
    // como Blob, el navegador puede pasar los datos a disco
    this.partes.push(local.buffer, titulo, new Blob([datos]));
    this.indice.push(central.buffer, titulo);
    this.largo += 30 + titulo.length + datos.byteLength;
    this.largoIndice += 46 + titulo.length;
    this.cantidad++;
  }

  cerrar(): Blob {
    const fin = new DataView(new ArrayBuffer(22));
    fin.setUint32(0, FIN, true);
    fin.setUint16(8, this.cantidad, true);
    fin.setUint16(10, this.cantidad, true);
    fin.setUint32(12, this.largoIndice, true);
    fin.setUint32(16, this.largo, true);
    return new Blob([...this.partes, ...this.indice, fin.buffer], { type: 'application/zip' });
  }
}

interface Entrada {
  metodo: number;
  crc: number;
  comprimido: number;
  tamano: number;
  desde: number;
}

export class LectorZip {
  private constructor(
    private readonly archivo: Blob,
    private readonly entradas: Map<string, Entrada>,
  ) {}

  static async abrir(archivo: Blob): Promise<LectorZip> {
    // el final puede tener un comentario de hasta 65.535 bytes
    const inicioCola = Math.max(0, archivo.size - 65_557);
    const cola = new DataView(await archivo.slice(inicioCola).arrayBuffer());
    let f = cola.byteLength - 22;
    while (f >= 0 && cola.getUint32(f, true) !== FIN) f--;
    if (f < 0) throw new ZipRoto();
    const cantidad = cola.getUint16(f + 10, true);
    const largo = cola.getUint32(f + 12, true);
    const desde = cola.getUint32(f + 16, true);
    if (desde + largo > archivo.size) throw new ZipRoto();
    const v = new DataView(await archivo.slice(desde, desde + largo).arrayBuffer());
    const entradas = new Map<string, Entrada>();
    try {
      for (let i = 0, p = 0; i < cantidad; i++) {
        if (v.getUint32(p, true) !== CENTRAL) throw new ZipRoto();
        const nombre = v.getUint16(p + 28, true);
        const titulo = new TextDecoder().decode(new Uint8Array(v.buffer, p + 46, nombre));
        entradas.set(titulo, {
          metodo: v.getUint16(p + 10, true),
          crc: v.getUint32(p + 16, true),
          comprimido: v.getUint32(p + 20, true),
          tamano: v.getUint32(p + 24, true),
          desde: v.getUint32(p + 42, true),
        });
        p += 46 + nombre + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
      }
    } catch {
      throw new ZipRoto();
    }
    return new LectorZip(archivo, entradas);
  }

  /** El contenido de un archivo, verificado, o nada si no está. */
  async leer(nombre: string): Promise<ArrayBuffer | undefined> {
    const e = this.entradas.get(nombre);
    if (!e) return undefined;
    const cabeza = new DataView(await this.archivo.slice(e.desde, e.desde + 30).arrayBuffer());
    if (cabeza.byteLength < 30 || cabeza.getUint32(0, true) !== LOCAL) throw new ZipRoto();
    const inicio = e.desde + 30 + cabeza.getUint16(26, true) + cabeza.getUint16(28, true);
    const crudo = this.archivo.slice(inicio, inicio + e.comprimido);
    let datos: ArrayBuffer;
    if (e.metodo === 0) datos = await crudo.arrayBuffer();
    else if (e.metodo === 8) {
      // pasa si alguien descomprimió la copia y la volvió a comprimir
      const flujo = new Response(await crudo.arrayBuffer()).body!.pipeThrough(
        new DecompressionStream('deflate-raw'),
      );
      datos = await new Response(flujo).arrayBuffer().catch(() => {
        throw new ZipRoto();
      });
    } else throw new ZipRoto();
    if (datos.byteLength !== e.tamano || crc32(new Uint8Array(datos)) !== e.crc) {
      throw new ZipRoto();
    }
    return datos;
  }
}
