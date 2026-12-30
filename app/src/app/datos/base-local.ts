import { Injectable } from '@angular/core';
import { DBSchema, IDBPDatabase, openDB } from 'idb';
import { Autor } from './autores';
import { Libro } from './libro';

interface Esquema extends DBSchema {
  libros: { key: string; value: Libro };
  archivos: { key: string; value: ArrayBuffer };
  /** Segundos de lectura por día, con clave AAAA-MM-DD. */
  diario: { key: string; value: number };
  /** Datos de autores ya consultados, para no pedirlos de nuevo y verlos sin conexión. */
  autores: { key: string; value: Autor };
}

/** Guarda fichas y archivos en IndexedDB. Van separados para listar sin cargar los libros. */
@Injectable({ providedIn: 'root' })
export class BaseLocal {
  private readonly db: Promise<IDBPDatabase<Esquema>> = openDB<Esquema>('lector-pdf', 3, {
    upgrade(db, desde) {
      if (desde < 1) {
        db.createObjectStore('libros');
        db.createObjectStore('archivos');
      }
      if (desde < 2) db.createObjectStore('diario');
      if (desde < 3) db.createObjectStore('autores');
    },
    // si otra pestaña trae una versión nueva, esta suelta la base para no trabarla
    blocking(_actual, _nueva, evento) {
      (evento.target as IDBDatabase).close();
    },
  });

  async listar(): Promise<Libro[]> {
    return (await this.db).getAll('libros');
  }

  async guardar(libro: Libro, archivo: ArrayBuffer): Promise<void> {
    const tx = (await this.db).transaction(['libros', 'archivos'], 'readwrite');
    await Promise.all([
      tx.objectStore('libros').put(libro, libro.id),
      tx.objectStore('archivos').put(archivo, libro.id),
      tx.done,
    ]);
  }

  /** Lee y escribe en la misma transacción para no pisar cambios de otra pestaña. */
  async actualizar(id: string, cambios: Partial<Libro>): Promise<Libro | undefined> {
    const tx = (await this.db).transaction('libros', 'readwrite');
    const actual = await tx.store.get(id);
    const nuevo = actual && { ...actual, ...cambios };
    if (nuevo) await tx.store.put(nuevo, id);
    await tx.done;
    return nuevo;
  }

  /** Como `actualizar`, pero a partir de lo que hay guardado en ese momento. */
  async cambiar(id: string, cambio: (l: Libro) => Partial<Libro>): Promise<Libro | undefined> {
    const tx = (await this.db).transaction('libros', 'readwrite');
    const actual = await tx.store.get(id);
    const nuevo = actual && { ...actual, ...cambio(actual) };
    if (nuevo) await tx.store.put(nuevo, id);
    await tx.done;
    return nuevo;
  }

  async sumarTiempo(dia: string, segundos: number): Promise<void> {
    const tx = (await this.db).transaction('diario', 'readwrite');
    await tx.store.put(((await tx.store.get(dia)) ?? 0) + segundos, dia);
    await tx.done;
  }

  async diario(): Promise<Map<string, number>> {
    const tx = (await this.db).transaction('diario');
    const [dias, segundos] = await Promise.all([tx.store.getAllKeys(), tx.store.getAll()]);
    return new Map(dias.map((d, i) => [d, segundos[i]]));
  }

  /** Un libro en papel no tiene archivo: se guarda solo la ficha. */
  async guardarFicha(libro: Libro): Promise<void> {
    await (await this.db).put('libros', libro, libro.id);
  }

  /** Todo o nada: una importación a medias no se podría deshacer. */
  async guardarFichas(libros: Libro[]): Promise<void> {
    const tx = (await this.db).transaction('libros', 'readwrite');
    await Promise.all([...libros.map((l) => tx.store.put(l, l.id)), tx.done]);
  }

  /** Cambios chicos en muchos libros, todos juntos. Devuelve cómo quedaron. */
  async actualizarVarios(cambios: ReadonlyMap<string, Partial<Libro>>): Promise<Libro[]> {
    const tx = (await this.db).transaction('libros', 'readwrite');
    const listos: Libro[] = [];
    for (const [id, cambio] of cambios) {
      const actual = await tx.store.get(id);
      if (!actual) continue;
      const nuevo = { ...actual, ...cambio };
      await tx.store.put(nuevo, id);
      listos.push(nuevo);
    }
    await tx.done;
    return listos;
  }

  async quitarFichas(ids: string[]): Promise<void> {
    const tx = (await this.db).transaction('libros', 'readwrite');
    await Promise.all([...ids.map((id) => tx.store.delete(id)), tx.done]);
  }

  async autor(clave: string): Promise<Autor | undefined> {
    return (await this.db).get('autores', clave);
  }

  async guardarAutor(clave: string, autor: Autor): Promise<void> {
    await (await this.db).put('autores', autor, clave);
  }

  async archivo(id: string): Promise<ArrayBuffer | undefined> {
    return (await this.db).get('archivos', id);
  }

  /** Guarda el EPUB de un PDF y borra la conversión anterior, si había. */
  async guardarEpub(id: string, clave: string, datos: ArrayBuffer): Promise<void> {
    const tx = (await this.db).transaction(['libros', 'archivos'], 'readwrite');
    const [libros, archivos] = [tx.objectStore('libros'), tx.objectStore('archivos')];
    const libro = await libros.get(id);
    if (libro) {
      await archivos.put(datos, clave);
      if (libro.epub && libro.epub !== clave) await archivos.delete(libro.epub);
      await libros.put({ ...libro, epub: clave }, id);
    }
    await tx.done;
  }

  /** Reemplaza dos libros por uno. Los archivos de los dos se conservan. */
  async unir(libro: Libro, sobra: string): Promise<void> {
    const tx = (await this.db).transaction('libros', 'readwrite');
    await Promise.all([tx.store.put(libro, libro.id), tx.store.delete(sobra), tx.done]);
  }

  /** Guarda un libro de una copia de seguridad junto con sus archivos. */
  async traer(libro: Libro, archivos: [string, ArrayBuffer][]): Promise<void> {
    const tx = (await this.db).transaction(['libros', 'archivos'], 'readwrite');
    await Promise.all([
      tx.objectStore('libros').put(libro, libro.id),
      ...archivos.map(([clave, datos]) => tx.objectStore('archivos').put(datos, clave)),
      tx.done,
    ]);
  }

  /** De cada día queda el valor más alto: restaurar dos veces no duplica el tiempo. */
  async unirDiario(dias: [string, number][]): Promise<void> {
    const tx = (await this.db).transaction('diario', 'readwrite');
    for (const [dia, s] of dias) {
      await tx.store.put(Math.max((await tx.store.get(dia)) ?? 0, s), dia);
    }
    await tx.done;
  }

  async borrar(id: string): Promise<void> {
    const tx = (await this.db).transaction(['libros', 'archivos'], 'readwrite');
    const epub = (await tx.objectStore('libros').get(id))?.epub;
    await Promise.all([
      tx.objectStore('libros').delete(id),
      tx.objectStore('archivos').delete(id),
      ...(epub ? [tx.objectStore('archivos').delete(epub)] : []),
      tx.done,
    ]);
  }
}
