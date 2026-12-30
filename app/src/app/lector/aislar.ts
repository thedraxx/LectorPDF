const XHTML = 'http://www.w3.org/1999/xhtml';

/**
 * Saca de un capítulo todo lo que pueda ejecutarse. La política va primera en el documento: aunque
 * algo se escape de la limpieza, el navegador no lo corre.
 */
export function sinScripts(doc: Document): void {
  for (const e of doc.querySelectorAll('script, iframe, frame, object, embed, base, [http-equiv]'))
    e.remove();
  for (const e of doc.querySelectorAll('*'))
    for (const { name, value } of [...e.attributes]) {
      // los navegadores ignoran espacios y saltos adentro de "javascript:"
      const programa = /^(javascript|vbscript|data:text\/html)/i.test(
        value.replace(/[\s\0]+/g, ''),
      );
      if (/^on/i.test(name) || (/(^|:)(href|src|action|formaction)$/i.test(name) && programa))
        e.removeAttribute(name);
    }
  const raiz = doc.documentElement;
  let cabeza = doc.querySelector('head');
  if (!cabeza) {
    cabeza = doc.createElementNS(XHTML, 'head') as HTMLHeadElement;
    raiz.prepend(cabeza);
  }
  const politica = doc.createElementNS(XHTML, 'meta');
  politica.setAttribute('http-equiv', 'Content-Security-Policy');
  politica.setAttribute('content', "script-src 'none'; object-src 'none'; frame-src 'none'");
  cabeza.prepend(politica);
}

let mudos: boolean | undefined;

/**
 * En Safari, un marco sin permiso para scripts tampoco avisa a la página de los toques, el teclado
 * o la selección. Ahí hace falta dar el permiso, siempre junto con `sinScripts`.
 */
export function marcosMudos(): boolean {
  if (mudos !== undefined) return mudos;
  const marco = document.createElement('iframe');
  marco.setAttribute('sandbox', 'allow-same-origin');
  marco.style.display = 'none';
  document.body.append(marco);
  let avisa = false;
  marco.contentDocument?.addEventListener('prueba', () => (avisa = true));
  marco.contentDocument?.dispatchEvent(new Event('prueba'));
  marco.remove();
  return (mudos = !avisa);
}
