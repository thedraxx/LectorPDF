import { sinScripts } from './aislar';

const leer = (cuerpo: string, cabeza = '<head><title>x</title></head>') => {
  const doc = new DOMParser().parseFromString(
    `<html xmlns="http://www.w3.org/1999/xhtml" xmlns:xlink="http://www.w3.org/1999/xlink">${cabeza}<body>${cuerpo}</body></html>`,
    'application/xhtml+xml',
  );
  sinScripts(doc);
  return doc;
};

describe('capítulos sin scripts', () => {
  it('saca todo lo que se ejecuta y deja el resto', () => {
    const doc = leer(
      `<script>x()</script><p onclick="x()" class="a">Hola</p><iframe src="a.html"/>
       <a href=" java&#10;script:x()">malo</a><a href="cap2.xhtml#n1">bueno</a>
       <svg xmlns="http://www.w3.org/2000/svg"><a xlink:href="javascript:x()"><text>t</text></a></svg>`,
    );
    const html = new XMLSerializer().serializeToString(doc.querySelector('body')!);
    expect(html).not.toMatch(/script|onclick|iframe/i);
    expect(html).toContain('class="a"');
    expect(html).toContain('href="cap2.xhtml#n1"');
  });

  it('la política queda primera, aunque no haya cabeza o el libro traiga la suya', () => {
    const casos = [
      leer('<p>a</p>'),
      leer('<p>a</p>', ''),
      leer(
        '<p>a</p>',
        `<head><meta http-equiv="Content-Security-Policy" content="script-src *"/></head>`,
      ),
    ];
    for (const doc of casos) {
      const metas = doc.querySelectorAll('meta');
      expect(metas).toHaveLength(1);
      expect(metas[0].getAttribute('content')).toContain("script-src 'none'");
      expect(doc.documentElement.firstElementChild!.firstElementChild).toBe(metas[0]);
    }
  });
});
