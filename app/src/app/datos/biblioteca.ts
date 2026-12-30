import { Injectable, computed, inject, signal } from '@angular/core';
import { BaseLocal } from './base-local';
import { colorDeTapa } from './color';
import { detectarFormato, leerFicha } from './formatos';
import {
  Formato,
  Libro,
  aceptaTapa,
  cambioDeFormato,
  claveDe,
  faltaBuscar,
  formatoActivo,
} from './libro';
import { DatosPapel, crearPapel } from './papel';
import { Preferencias } from './preferencias';
import { PlanImportacion, crearLibros } from './goodreads';
import { bajarTapaUtil, buscarSinopsis, buscarTapa, tapasPorIsbn } from './tapas-abiertas';
import { Subrayado } from './subrayados';
import { tituloDeArchivo } from './tapa-automatica';
import { unificar } from './unificar';

/** Subirlo hace que se vuelvan a leer la tapa y el título de los libros guardados. */
const REVISION = 1;
/** Libros por consulta al buscar portadas por ISBN. */
const TANDA = 20;

export interface Resultado {
  agregados: number;
  avisos: string[];
}

@Injectable({ providedIn: 'root' })
export class Biblioteca {
  private readonly base = inject(BaseLocal);
  private readonly preferencias = inject(Preferencias);
  /** De dónde salen los datos de internet. Las pruebas lo reemplazan. */
  fuentes = {
    tapa: buscarTapa,
    sinopsis: buscarSinopsis,
    isbn: tapasPorIsbn,
    bajar: bajarTapaUtil,
  };
  private readonly lista = signal<Libro[]>([]);
  private carga?: Promise<void>;
  readonly agregando = signal(false);
  readonly avisos = signal<string[]>([]);
  /** Cuántos libros quedan por buscar en internet. */
  readonly buscando = signal(0);
  private cola = Promise.resolve();

  /** Los últimos leídos primero; después, los últimos agregados. */
  readonly libros = computed(() =>
    [...this.lista()].sort((a, b) => (b.abierto ?? b.agregado) - (a.abierto ?? a.agregado)),
  );

  /** Lee la base una sola vez, aunque la pidan varias pantallas. */
  cargar(): Promise<void> {
    return (this.carga ??= this.leerBase());
  }

  /** Vuelve a leer la base después de restaurar una copia. */
  recargar(): Promise<void> {
    this.carga = this.leerBase();
    return this.carga;
  }

  private async leerBase(): Promise<void> {
    let libros = await this.base.listar();
    for (const { libro, sobra } of unificar(libros)) {
      await this.base.unir(libro, sobra);
      libros = libros.filter((l) => l.id !== sobra).map((l) => (l.id === libro.id ? libro : l));
    }
    this.lista.set(libros);
    void this.ponerAlDia(libros);
  }

  /** Aplica a los libros ya guardados las mejoras en la lectura de tapa y título. */
  private async ponerAlDia(libros: Libro[]): Promise<void> {
    for (const l of libros) {
      if ((l.revision ?? 0) >= REVISION) continue;
      const cambios: Partial<Libro> = { revision: REVISION };
      try {
        const datos = l.formato === 'pdf' ? await this.base.archivo(l.id) : undefined;
        const tapa = datos ? (await leerFicha(datos, 'pdf')).tapa : l.tapa;
        // una tapa elegida a mano no se toca: solo cambia la que se recupera con "Usar la original"
        if (l.tapaEditada) cambios.tapaOriginal = datos ? tapa : l.tapaOriginal;
        else if (tapa) {
          cambios.tapa = tapa;
          cambios.color = await colorDeTapa(tapa);
        }
        if (!/\s/.test(l.titulo)) cambios.titulo = tituloDeArchivo(l.titulo);
      } catch {
        // si el archivo no se puede leer, el libro queda como estaba
      }
      await this.actualizar(l.id, cambios);
    }
  }

  /** Agrega y deja los avisos a la vista en cualquier pantalla. */
  async recibir(archivos: File[]): Promise<void> {
    if (!archivos.length || this.agregando()) return;
    this.agregando.set(true);
    this.avisos.set([]);
    try {
      this.avisos.set((await this.agregar(archivos)).avisos);
    } catch {
      this.avisos.set(['El navegador no permite guardar libros. Probá fuera del modo privado.']);
    } finally {
      this.agregando.set(false);
    }
  }

  async agregar(archivos: File[]): Promise<Resultado> {
    await this.cargar();
    const res: Resultado = { agregados: 0, avisos: [] };
    const nuevos: string[] = [];
    for (const archivo of archivos) {
      try {
        const datos = await archivo.arrayBuffer();
        const formato = detectarFormato(datos);
        if (!formato) {
          res.avisos.push(`"${archivo.name}" no es un PDF ni un EPUB.`);
          continue;
        }
        const id = await huella(datos);
        if (this.lista().some((l) => l.id === id || l.epub === id)) {
          res.avisos.push(`"${archivo.name}" ya está en tu biblioteca.`);
          continue;
        }
        const ficha = await leerFicha(datos, formato);
        const libro: Libro = {
          id,
          formato,
          titulo: ficha.titulo || tituloDeArchivo(archivo.name),
          autor: ficha.autor,
          tapa: ficha.tapa,
          color: ficha.tapa && (await colorDeTapa(ficha.tapa)),
          agregado: Date.now(),
          avance: 0,
          revision: REVISION,
        };
        await this.base.guardar(libro, datos);
        this.lista.update((l) => [...l, libro]);
        nuevos.push(id);
        res.agregados++;
      } catch (e) {
        res.avisos.push(`"${archivo.name}": ${motivo(e)}`);
      }
    }
    this.completarSiCorresponde(nuevos);
    // pide que el navegador no borre los libros cuando falte espacio
    if (res.agregados) void navigator.storage?.persist?.().catch(() => false);
    return res;
  }

  async agregarPapel(d: DatosPapel): Promise<Libro> {
    await this.cargar();
    const color = d.tapa && (await colorDeTapa(d.tapa));
    const libro = { ...crearPapel(d), ...(color && { color }), revision: REVISION };
    await this.base.guardarFicha(libro);
    this.lista.update((l) => [...l, libro]);
    this.completarSiCorresponde([libro.id]);
    void navigator.storage?.persist?.().catch(() => false);
    return libro;
  }

  /** Guarda lo planeado y devuelve cómo deshacerlo. */
  async importar(plan: PlanImportacion, conEtiquetas: boolean): Promise<() => Promise<void>> {
    const nuevos = crearLibros(plan.nuevos, conEtiquetas).map((l) => ({
      ...l,
      revision: REVISION,
    }));
    const antes = new Map(this.lista().map((l) => [l.id, l]));
    const cambiados = plan.completar.flatMap(({ id, cambios }) => {
      const l = antes.get(id);
      return l ? [{ ...l, ...cambios }] : [];
    });
    await this.base.guardarFichas([...nuevos, ...cambiados]);
    const cambio = new Map(cambiados.map((l) => [l.id, l]));
    this.lista.update((l) => [...l.map((x) => cambio.get(x.id) ?? x), ...nuevos]);
    void navigator.storage?.persist?.().catch(() => false);
    if (this.preferencias.enLinea()) void this.portadasPorIsbn(nuevos);
    return async () => {
      const ids = new Set(nuevos.map((l) => l.id));
      for (const { id, cambios } of plan.completar) {
        const l = antes.get(id);
        const previo = Object.fromEntries(
          Object.keys(cambios).map((k) => [k, l?.[k as keyof Libro]]),
        );
        await this.actualizar(id, previo);
      }
      await this.base.quitarFichas([...ids]);
      this.lista.update((l) => l.filter((x) => !ids.has(x.id)));
    };
  }

  /** Portadas de una importación. La sinopsis se busca recién al abrir cada ficha. */
  private async portadasPorIsbn(libros: Libro[]): Promise<void> {
    const conIsbn = libros.filter((l) => l.isbn);
    this.buscando.update((n) => n + conIsbn.length);
    const turno = this.cola.then(async () => {
      for (let i = 0; i < conIsbn.length; i += TANDA) {
        const tanda = conIsbn.slice(i, i + TANDA);
        const tapas = await this.fuentes
          .isbn(tanda.map((l) => l.isbn!))
          .catch(() => new Map<string, number>());
        await Promise.all(tanda.map((l) => this.ponerPortada(l.id, tapas.get(l.isbn!))));
        this.buscando.update((n) => n - tanda.length);
      }
    });
    this.cola = turno;
    await turno;
  }

  private async ponerPortada(id: string, numero: number | undefined): Promise<void> {
    const sigue = () => this.lista().find((l) => l.id === id);
    if (!numero || !sigue()) return;
    const tapa = await this.fuentes.bajar(numero).catch(() => undefined);
    const color = tapa && (await colorDeTapa(tapa));
    const l = sigue();
    if (!tapa || !l || l.tapa || l.tapaFija) return;
    await this.actualizar(id, {
      tapa,
      tapaEditada: true,
      tapaAutomatica: true,
      color: color ?? l.color,
    }).catch(() => undefined);
  }

  async abrir(id: string): Promise<{ libro: Libro; datos: ArrayBuffer; formato: Formato } | null> {
    await this.cargar();
    const guardado = this.lista().find((l) => l.id === id);
    if (!guardado) return null;
    const formato = formatoActivo(guardado);
    if (formato === 'papel') return null;
    const datos = await this.base.archivo(claveDe(guardado, formato) ?? id);
    const libro = datos && (await this.actualizar(id, { abierto: Date.now() }));
    return libro ? { libro, datos, formato } : null;
  }

  async actualizar(id: string, cambios: Partial<Libro>): Promise<Libro | undefined> {
    const libro = await this.base.actualizar(id, cambios);
    if (libro) this.lista.update((l) => l.map((x) => (x.id === id ? libro : x)));
    return libro;
  }

  /** Al corregir el título o el autor puede aparecer lo que antes no se encontró. */
  async cambiarDatos(l: Libro, cambios: Partial<Libro>): Promise<void> {
    const otro =
      (cambios.titulo ?? l.titulo) !== l.titulo || (cambios.autor ?? l.autor) !== l.autor;
    await this.actualizar(l.id, {
      ...cambios,
      ...(otro && { buscado: undefined, sinopsis: undefined }),
    });
    if (otro) this.completarSiCorresponde([l.id]);
  }

  /**
   * Deja un estante en el orden pedido. `mudan` dice a qué estante propio pasa un libro, o
   * `undefined` si vuelve al que le toca por su estado.
   */
  async acomodar(
    clave: string,
    ids: string[],
    mudan: Record<string, string | undefined> = {},
  ): Promise<void> {
    await this.actualizarVarios(
      new Map(
        ids.map((id, n) => [
          id,
          { orden: { en: clave, n }, ...(id in mudan && { estante: mudan[id] }) },
        ]),
      ),
    );
  }

  /** Vuelve al orden automático. */
  async soltarOrden(ids: string[]): Promise<void> {
    await this.actualizarVarios(new Map(ids.map((id) => [id, { orden: undefined }])));
  }

  async renombrarEstante(de: string, a: string): Promise<void> {
    const [vieja, nueva] = [`propio-${de}`, `propio-${a}`];
    await this.actualizarVarios(
      new Map(
        this.lista()
          .filter((l) => l.estante === de)
          .map((l) => [
            l.id,
            { estante: a, orden: l.orden?.en === vieja ? { ...l.orden, en: nueva } : l.orden },
          ]),
      ),
    );
    this.preferencias.adornos.update((l) =>
      l.map((a) => (a.en === vieja ? { ...a, en: nueva } : a)),
    );
    this.preferencias.ordenEstantes.update((o) => [
      ...new Set(o.map((c) => (c === vieja ? nueva : c))),
    ]);
  }

  /** Se ve enseguida y se guarda después: al soltar un libro no puede volver atrás un instante. */
  private async actualizarVarios(cambios: Map<string, Partial<Libro>>): Promise<void> {
    const antes = this.lista();
    this.lista.update((l) =>
      l.map((x) => (cambios.has(x.id) ? { ...x, ...cambios.get(x.id) } : x)),
    );
    try {
      await this.base.actualizarVarios(cambios);
    } catch (e) {
      this.lista.set(antes);
      throw e;
    }
  }

  async cambiarSubrayados(id: string, cambio: (l: Subrayado[]) => Subrayado[]): Promise<void> {
    const nuevo = await this.base.cambiar(id, (l) => ({ subrayados: cambio(l.subrayados ?? []) }));
    if (!nuevo) return;
    const { subrayados } = nuevo;
    this.lista.update((l) => l.map((x) => (x.id === id ? { ...x, subrayados } : x)));
  }

  completarAlVer(id: string): void {
    if (this.preferencias.enLinea()) void this.completar(id).catch(() => undefined);
  }

  private completarSiCorresponde(ids: string[]): void {
    if (this.preferencias.enLinea()) void this.completarVarios(ids);
  }

  /** De a uno, para no saturar a los sitios. Devuelve cuántos libros mejoraron. */
  async completarVarios(ids: string[]): Promise<number> {
    let mejoraron = 0;
    this.buscando.update((n) => n + ids.length);
    const turno = this.cola.then(async () => {
      for (const id of ids) {
        if (await this.completar(id).catch(() => false)) mejoraron++;
        this.buscando.update((n) => n - 1);
      }
    });
    this.cola = turno;
    await turno;
    return mejoraron;
  }

  /** Busca portada y sinopsis. Lo que la persona eligió no se toca. */
  async completar(id: string): Promise<boolean> {
    const actual = () => this.lista().find((l) => l.id === id);
    const antes = actual();
    if (!antes || !faltaBuscar(antes)) return false;
    const [tapa, sinopsis] = await Promise.allSettled([
      // la que se encontró por ISBN es la de esa edición: no hay una mejor
      aceptaTapa(antes) && !(antes.isbn && antes.tapa)
        ? this.fuentes.tapa(antes.titulo, antes.autor)
        : undefined,
      this.fuentes.sinopsis(antes.titulo, antes.autor),
    ]);
    // mientras buscaba, pudo cambiar el título, la tapa o quitar el libro
    let l = actual();
    if (!l || l.titulo !== antes.titulo || l.autor !== antes.autor) return false;
    const imagen = tapa.status === 'fulfilled' ? tapa.value : undefined;
    const texto = sinopsis.status === 'fulfilled' ? sinopsis.value : undefined;
    const color = imagen && (await colorDeTapa(imagen));
    l = actual();
    if (!l) return false;
    const conTapa = !!imagen && aceptaTapa(l);
    const completo = tapa.status === 'fulfilled' && sinopsis.status === 'fulfilled';
    await this.actualizar(id, {
      ...(conTapa && {
        tapa: imagen,
        tapaOriginal: l.tapaEditada ? l.tapaOriginal : l.tapa,
        tapaEditada: true,
        tapaAutomatica: true,
        color: color ?? l.color,
      }),
      ...(texto && { sinopsis: texto }),
      ...(completo && { buscado: Date.now() }),
    });
    return conTapa || !!texto;
  }

  async cambiarTapa(l: Libro, tapa: Blob): Promise<void> {
    await this.actualizar(l.id, {
      tapa,
      tapaOriginal: l.tapaEditada ? l.tapaOriginal : l.tapa,
      tapaEditada: true,
      tapaAutomatica: undefined,
      color: (await colorDeTapa(tapa)) ?? l.color,
    });
  }

  async restaurarTapa(l: Libro): Promise<void> {
    if (!l.tapaEditada) return;
    await this.actualizar(l.id, {
      tapa: l.tapaOriginal,
      tapaOriginal: undefined,
      tapaEditada: undefined,
      tapaAutomatica: undefined,
      tapaFija: true,
      color: l.tapaOriginal && (await colorDeTapa(l.tapaOriginal)),
    });
  }

  /** Suma el EPUB al mismo libro y sigue la lectura ahí, desde el mismo punto. */
  async agregarEpub(pdf: Libro, epub: Blob): Promise<void> {
    const datos = await epub.arrayBuffer();
    const clave = await huella(datos);
    await this.base.guardarEpub(pdf.id, clave, datos);
    // el archivo es otro: las posiciones guardadas de una conversión anterior ya no sirven
    const actual = this.lista().find((l) => l.id === pdf.id) ?? pdf;
    const cambios =
      formatoActivo(actual) === 'epub'
        ? { posicion: undefined, lugar: undefined }
        : cambioDeFormato(actual, 'epub');
    await this.actualizar(pdf.id, { ...cambios, marcas: undefined });
    if (actual.subrayados?.length) {
      await this.cambiarSubrayados(pdf.id, (l) => l.map((s) => ({ ...s, epub: undefined })));
    }
  }

  async elegirFormato(l: Libro, formato: Formato): Promise<void> {
    await this.actualizar(l.id, cambioDeFormato(l, formato));
  }

  async archivo(l: Libro, formato: Formato): Promise<ArrayBuffer> {
    const clave = claveDe(l, formato);
    const datos = clave && (await this.base.archivo(clave));
    if (!datos) throw new Error('El archivo no está en la biblioteca');
    return datos;
  }

  /** Baja el archivo del libro con un nombre legible. */
  async descargar(l: Libro, formato: Formato): Promise<void> {
    const datos = await this.archivo(l, formato);
    const tipo = formato === 'pdf' ? 'application/pdf' : 'application/epub+zip';
    const url = URL.createObjectURL(new Blob([datos], { type: tipo }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${l.titulo.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'libro'}.${formato}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  async quitar(id: string): Promise<void> {
    await this.base.borrar(id);
    this.lista.update((l) => l.filter((x) => x.id !== id));
  }
}

async function huella(datos: ArrayBuffer): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', datos));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function motivo(e: unknown): string {
  const nombre = (e as Error | undefined)?.name;
  if (nombre === 'PasswordException') return 'tiene contraseña y todavía no se puede abrir.';
  if (nombre === 'QuotaExceededError') return 'no entra: falta espacio en el navegador.';
  // sin nombre conocido puede ser el navegador y no el libro
  if (nombre === 'UnknownError' || nombre === 'InvalidStateError' || !nombre)
    return 'no se pudo guardar en este navegador. Probá fuera del modo privado.';
  return 'no se pudo leer. Puede que el archivo esté dañado.';
}
