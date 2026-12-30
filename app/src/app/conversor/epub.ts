import type JSZip from 'jszip';
import { NOTA, VINETA, marcaDe } from './bloques';
import { repararSerie } from './correcciones';
import { Bloque, Informe, Tramo, textoDe } from './tipos';

export interface DatosLibro {
  titulo: string;
  autor: string;
  tapa?: Blob;
  contratapa?: Blob;
}

const CSS = `body{line-height:1.5;margin:0 5%}
p{margin:0;text-indent:1.3em;text-align:justify}
h1+p,h2+p,h3+p,p.n,p.v{text-indent:0}p.n{font-size:.85em;margin:.5em 0}
p.s{text-indent:0}figure.f img{vertical-align:middle}sub,sup{line-height:0}
p.v{margin:.3em 0 .3em 1em}
h1,h2,h3,h4,h5,h6{text-align:left;line-height:1.2;margin:1.5em 0 .8em;page-break-after:avoid}
figure{margin:1em 0;text-align:center}img{max-width:100%}
table{border-collapse:collapse;margin:1em 0;font-size:.85em}td{border:1px solid #888;padding:.3em}
`;

/** Escapa y saca los caracteres de control, que XML no admite. */
export const escapar = (t: string) =>
  t
    // eslint-disable-next-line no-control-regex
    .replace(
      /[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g,
      '',
    )
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

export function detectarIdioma(texto: string): string {
  const comunes: Record<string, string> = {
    es: 'el la de que y en los se por con una para como pero más',
    en: 'the of and to in is that it was for with as his her not',
    pt: 'o a de que e do da em um para não uma os com mais',
    fr: 'le la les de et des en un une que est pour dans pas',
  };
  const cuenta = new Map<string, number>();
  for (const p of texto.toLowerCase().match(/\p{L}+/gu) ?? [])
    cuenta.set(p, (cuenta.get(p) ?? 0) + 1);
  const puntos = Object.entries(comunes).map(
    ([k, v]) => [k, v.split(' ').reduce((n, p) => n + (cuenta.get(p) ?? 0), 0)] as const,
  );
  const [idioma, n] = puntos.sort((a, b) => b[1] - a[1])[0];
  return n ? idioma : 'und';
}

/** Nivel de título donde se parte el libro en capítulos. */
export function nivelDeCorte(bloques: Bloque[]): number {
  const cuenta = new Map<number, number>();
  for (const b of bloques) if (b.tipo === 'h') cuenta.set(b.nivel, (cuenta.get(b.nivel) ?? 0) + 1);
  if (!cuenta.size) return 1;
  const niveles = [...cuenta.keys()].sort((a, b) => a - b);
  let corte = niveles.find((n) => cuenta.get(n)! >= 2) ?? niveles[0];
  const palabras = bloques.reduce((n, b) => n + textoDe(b).split(/\s+/).length, 0);
  // si los capítulos quedan enormes, los de verdad están un nivel más abajo
  for (const n of niveles) {
    const hasta = niveles.filter((k) => k <= corte).reduce((s, k) => s + cuenta.get(k)!, 0);
    if (n > corte && palabras / hasta > 5000) corte = n;
  }
  return corte;
}

const nombreCap = (i: number) => `cap${String(i + 1).padStart(3, '0')}.xhtml`;
const esRef = (t: Tramo) => t.sup && !t.mate && /^(\[\d{1,4}\]|\d{1,3})$/.test(t.texto.trim());

/** Los PNG empiezan con 0x89; lo demás se guarda en JPG. */
const nombreImagen = (n: number, d: Uint8Array) => `img${n}.${d[0] === 0x89 ? 'png' : 'jpg'}`;

interface Enlace {
  id: number;
  marca: string;
  archivoNota: string;
  archivoRef: string;
}

interface Punta {
  b: Bloque;
  t?: Tramo;
  pagina: number;
  cap: number;
  orden: number;
}

/** Corrige los números mal leídos de una serie y los vuelve a ordenar en el mapa. */
function repararMarcas(m: Map<string, Punta[]>, cambiar: (p: Punta, n: number) => void): void {
  const puntas = [...m]
    .flatMap(([marca, ps]) => ps.map((p) => ({ p, n: Number(marca) })))
    .sort((a, b) => a.p.orden - b.p.orden);
  const serie = repararSerie(puntas.map((x) => x.n));
  m.clear();
  puntas.forEach(({ p, n }, i) => {
    if (serie[i] !== n) cambiar(p, serie[i]);
    const k = String(serie[i]);
    m.set(k, [...(m.get(k) ?? []), p]);
  });
}

/** Une cada llamada con su nota. La numeración puede empezar de nuevo en cada hoja o capítulo. */
function buscarNotas(capitulos: Bloque[][], reparar: boolean) {
  const [refs, notas] = [new Map<string, Punta[]>(), new Map<string, Punta[]>()];
  let orden = 0;
  const anotar = (m: Map<string, Punta[]>, marca: string, p: Omit<Punta, 'orden'>) => {
    const k = marca.replace(/\D/g, '');
    m.set(k, [...(m.get(k) ?? []), { ...p, orden: orden++ }]);
  };
  capitulos.forEach((bloques, cap) => {
    for (const b of bloques) {
      if (b.tipo !== 'p') continue;
      const marca = marcaDe(b);
      const esNota = !!marca && (b.pie || b.tramos[0].sup || marca.startsWith('['));
      if (esNota) anotar(notas, marca, { b, pagina: b.pagina, cap });
      for (const t of b.tramos.slice(esNota ? 1 : 0))
        if (esRef(t)) anotar(refs, t.texto, { b, t, pagina: t.pagina ?? b.pagina, cap });
    }
  });
  if (reparar) {
    repararMarcas(notas, (p, n) => {
      const t = p.b.tramos[0];
      t.texto = t.texto.replace(/\d+/, String(n));
    });
    repararMarcas(refs, (p, n) => (p.t!.texto = p.t!.texto.replace(/\d+/, String(n))));
  }
  const porNota = new Map<Bloque, Enlace>();
  const porRef = new Map<Tramo, Enlace>();
  const unir = (marca: string, n: Punta, r: Punta) => {
    const enlace = {
      id: porNota.size + 1,
      marca,
      archivoNota: nombreCap(n.cap),
      archivoRef: nombreCap(r.cap),
    };
    porNota.set(n.b, enlace);
    porRef.set(r.t!, enlace);
  };
  for (const [marca, ns] of notas) {
    const libres = () => (refs.get(marca) ?? []).filter((r) => !porRef.has(r.t!));
    const sueltas = () => ns.filter((n) => !porNota.has(n.b));
    for (const n of sueltas()) {
      const r = n.b.pie ? libres().filter((x) => x.pagina === n.pagina) : [];
      if (r.length === 1) unir(marca, n, r[0]);
    }
    for (const n of sueltas()) {
      const r = libres().filter((x) => x.cap === n.cap);
      if (r.length === 1 && sueltas().filter((x) => x.cap === n.cap).length === 1)
        unir(marca, n, r[0]);
    }
    // notas al final del libro: la primera "1" es del primer capítulo que tiene una
    const [a, b] = [sueltas(), libres()];
    if (a.length === b.length) a.forEach((n, i) => unir(marca, n, b[i]));
  }
  return { porNota, porRef };
}
type Notas = ReturnType<typeof buscarNotas>;

function aHtml(tramos: Tramo[], notas?: Notas): string {
  return tramos
    .map((t) => {
      let h = escapar(t.texto);
      if (!h.trim()) return h;
      const marca = t.texto.trim();
      const nota = notas?.porRef.get(t);
      if (nota) {
        const [, antes, , despues] = /^(\s*)(.*?)(\s*)$/s.exec(h)!;
        return `${antes}<a epub:type="noteref" id="r${nota.id}" href="${nota.archivoNota}#n${nota.id}"><sup>${escapar(marca)}</sup></a>${despues}`;
      }
      if (t.sup) h = `<sup>${h}</sup>`;
      if (t.sub) h = `<sub>${h}</sub>`;
      if (t.cursiva) h = `<em>${h}</em>`;
      if (t.negrita) h = `<strong>${h}</strong>`;
      return h;
    })
    .join('')
    .trim();
}

function pagina(titulo: string, cuerpo: string, idioma: string): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${idioma}" lang="${idioma}"><head><title>${escapar(titulo)}</title><link rel="stylesheet" type="text/css" href="estilo.css"/></head><body>${cuerpo}</body></html>`;
}

/** Arma el EPUB 3. Completa en `informe` lo que recién se sabe acá. */
export async function escribirEpub(
  Zip: typeof JSZip,
  bloques: Bloque[],
  libro: DatosLibro,
  cuerpo: number,
  informe: Informe,
): Promise<Blob> {
  const idioma = detectarIdioma(bloques.map(textoDe).join(' '));
  const corte = nivelDeCorte(bloques);
  const capitulos: Bloque[][] = [[]];
  for (const b of bloques) {
    const cap = capitulos[capitulos.length - 1];
    // "Primera parte" seguida de "Capítulo 1" van juntas
    const siguePortadilla =
      cap.every((x) => x.tipo === 'h') && cap.at(-1)! && cap.at(-1)!.nivel < b.nivel;
    if (b.tipo === 'h' && b.nivel <= corte && cap.length && !siguePortadilla) capitulos.push([b]);
    else cap.push(b);
  }
  // las notas al pie van al final de su capítulo: no hay hojas donde apoyarlas
  capitulos.forEach((cap, i) => {
    capitulos[i] = [...cap.filter((b) => !b.pie), ...cap.filter((b) => b.pie)];
  });
  const notas = buscarNotas(capitulos, informe.tipo === 'ocr');
  const imagenes: Uint8Array[] = [];
  const archivos = capitulos.map((cap, i) => {
    const titulos = cap
      .filter((b) => b.tipo === 'h' && b.nivel <= corte)
      .map((b) => textoDe(b).trim());
    const nombre = titulos.slice(0, 2).join(' · ') || (i ? `Sección ${i + 1}` : 'Inicio');
    const partes = cap.map((b) => {
      if (b.tipo === 'h') return `<h${b.nivel}>${aHtml(b.tramos)}</h${b.nivel}>`;
      if (b.tipo === 'img') {
        imagenes.push(b.imagen!);
        const archivo = nombreImagen(imagenes.length, b.imagen!);
        if (b.formula) {
          const { ancho, texto } = b.formula;
          return `<figure class="f"><img src="${archivo}" alt="${escapar(texto)}" style="width:${ancho.toFixed(1)}em"/></figure>`;
        }
        return `<figure><img src="${archivo}" alt="Imagen de la página ${b.pagina + 1}"/></figure>`;
      }
      if (b.tipo === 'tabla') {
        const filas = b.filas!.map(
          (f) => `<tr>${f.map((c) => `<td>${escapar(c)}</td>`).join('')}</tr>`,
        );
        return `<table><tbody>${filas.join('')}</tbody></table>`;
      }
      const marca = marcaDe(b);
      const nota = notas.porNota.get(b);
      if (marca && nota) {
        const resto = b.tramos.map((t) => ({ ...t }));
        resto[0].texto = resto[0].texto.replace(NOTA, '');
        const fin = resto[resto.length - 1];
        fin.texto = fin.texto.replace(/\s*(<<|↩)\s*$/, '');
        return `<p class="n" id="n${nota.id}"><a href="${nota.archivoRef}#r${nota.id}">${escapar(marca)}</a> ${aHtml(resto)}</p>`;
      }
      const clase = VINETA.test(textoDe(b))
        ? ' class="v"'
        : b.tam < cuerpo * 0.9
          ? ' class="n"'
          : b.sigue
            ? ' class="s"'
            : '';
      return `<p${clase}>${aHtml(b.tramos, notas)}</p>`;
    });
    return { archivo: nombreCap(i), nombre, html: pagina(nombre, partes.join('\n'), idioma) };
  });
  informe.capitulos = capitulos.filter((c) => c.some((b) => b.tipo === 'h')).length;
  informe.notas = notas.porNota.size;

  const uid = `urn:uuid:${crypto.randomUUID()}`;
  const zip = new Zip();
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
  zip.file(
    'META-INF/container.xml',
    '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/libro.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
  );
  const poner = (nombre: string, datos: string | Blob | Uint8Array) =>
    zip.file('OEBPS/' + nombre, datos);
  const items = [
    '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>',
  ];
  const orden: string[] = [];
  const agregarPagina = (id: string, archivo: string, html: string) => {
    poner(archivo, html);
    items.push(`<item id="${id}" href="${archivo}" media-type="application/xhtml+xml"/>`);
    orden.push(`<itemref idref="${id}"/>`);
  };
  const agregarImagen = (id: string, archivo: string, datos: Blob | Uint8Array, extra = '') => {
    poner(archivo, datos);
    items.push(
      `<item id="${id}" href="${archivo}" media-type="image/${archivo.endsWith('.png') ? 'png' : 'jpeg'}"${extra}/>`,
    );
  };
  const lamina = (archivo: string, alt: string) =>
    `<figure><img src="${archivo}" alt="${alt}"/></figure>`;

  poner('estilo.css', CSS);
  items.push('<item id="css" href="estilo.css" media-type="text/css"/>');
  if (libro.tapa) {
    agregarImagen('tapa', 'tapa.jpg', libro.tapa, ' properties="cover-image"');
    agregarPagina('tapax', 'tapa.xhtml', pagina('Portada', lamina('tapa.jpg', 'Portada'), idioma));
  }
  imagenes.forEach((d, i) => agregarImagen(`i${i + 1}`, nombreImagen(i + 1, d), d));
  archivos.forEach((a, i) => agregarPagina(`c${i + 1}`, a.archivo, a.html));
  // el nombre no puede terminar en "tapa.jpg": epub.js reemplaza por texto y mezclaría las dos
  if (libro.contratapa) {
    agregarImagen('contra', 'reverso.jpg', libro.contratapa);
    agregarPagina(
      'contrax',
      'reverso.xhtml',
      pagina('Contraportada', lamina('reverso.jpg', 'Contraportada'), idioma),
    );
  }
  const li = archivos
    .map((a) => `<li><a href="${a.archivo}">${escapar(a.nombre)}</a></li>`)
    .join('');
  poner(
    'nav.xhtml',
    pagina('Índice', `<nav epub:type="toc" id="toc"><h1>Índice</h1><ol>${li}</ol></nav>`, idioma),
  );
  // los lectores viejos usan este otro índice
  const puntos = archivos.map(
    (a, i) =>
      `<navPoint id="p${i + 1}" playOrder="${i + 1}"><navLabel><text>${escapar(a.nombre)}</text></navLabel><content src="${a.archivo}"/></navPoint>`,
  );
  poner(
    'toc.ncx',
    `<?xml version="1.0" encoding="utf-8"?><ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><head><meta name="dtb:uid" content="${uid}"/></head><docTitle><text>${escapar(libro.titulo)}</text></docTitle><navMap>${puntos.join('')}</navMap></ncx>`,
  );
  items.push('<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>');
  const autor = libro.autor ? `<dc:creator>${escapar(libro.autor)}</dc:creator>` : '';
  const fecha = new Date().toISOString().slice(0, 19) + 'Z';
  poner(
    'libro.opf',
    `<?xml version="1.0" encoding="utf-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="uid">${uid}</dc:identifier><dc:title>${escapar(libro.titulo)}</dc:title><dc:language>${idioma}</dc:language>${autor}<meta property="dcterms:modified">${fecha}</meta>${libro.tapa ? '<meta name="cover" content="tapa"/>' : ''}</metadata><manifest>${items.join('')}</manifest><spine toc="ncx">${orden.join('')}</spine></package>`,
  );
  return zip.generateAsync({
    type: 'blob',
    mimeType: 'application/epub+zip',
    compression: 'DEFLATE',
  });
}
