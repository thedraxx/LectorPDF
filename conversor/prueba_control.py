# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at https://mozilla.org/MPL/2.0/.
"""PDF de control con texto conocido: mide cuánto se conserva al convertir.

Uso: python prueba_control.py   (necesita: pip install reportlab)
"""
import difflib
import html
import io
import random
import re
import tempfile
import zipfile
from pathlib import Path

import pypdfium2 as pdfium
from reportlab.lib.pagesizes import A5, A4
from reportlab.lib.pdfencrypt import StandardEncryption
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen import canvas
from reportlab.platypus import (BaseDocTemplate, Frame, Image, PageBreak, PageTemplate,
                                Paragraph, Table, TableStyle)
from PIL import Image as Pil

from convertir import convertir

rnd = random.Random(7)
SUJ = ["La bibliotecaria", "El viejo farero", "Mi hermana", "Un vecino de Córdoba", "La maquinista", "El cartero"]
VER = ["encontró", "guardaba", "describió", "había perdido", "buscaba", "reconstruyó"]
OBJ = ["un cuaderno de tapas azules", "la correspondencia de su abuelo", "una explicación convincente",
       "el mapa incompleto de la expedición", "aquella fotografía descolorida", "un reloj franco-argentino"]
FIN = ["antes de que empezara la tormenta", "sin comprender las consecuencias", "mientras el tren se alejaba",
       "en el depósito de la estación", "con una paciencia extraordinaria", "cuando nadie lo esperaba"]


def oracion():
    return f"{rnd.choice(SUJ)} {rnd.choice(VER)} {rnd.choice(OBJ)} {rnd.choice(FIN)}."


def parrafo():
    if rnd.random() < 0.25:
        return "—" + oracion()
    return " ".join(oracion() for _ in range(rnd.randint(2, 6)))


def libro(ruta, columnas=1, extras=False, clave=None):
    """Crea el PDF y devuelve su texto en orden."""
    tam = A4 if columnas == 2 else A5
    W, H = tam
    m = 50

    def deco(c, d):
        c.setFont("Times-Italic", 8)
        c.drawCentredString(W / 2, H - 28, "El faro y la estación" if d.page % 2 else "Autora de Prueba")
        c.drawCentredString(W / 2, 24, str(d.page))
    ancho = (W - 2 * m - 20 * (columnas - 1)) / columnas
    marcos = [Frame(m + i * (ancho + 20), m, ancho, H - 2 * m, 0, 0, 0, 0) for i in range(columnas)]
    doc = BaseDocTemplate(str(ruta), pagesize=tam, title=ruta.stem, author="Prueba",
                          encrypt=StandardEncryption(clave) if clave else None)
    doc.addPageTemplates(PageTemplate(frames=marcos, onPage=deco))
    p = ParagraphStyle("p", fontName="Times-Roman", fontSize=10.5, leading=13.5, alignment=4,
                       firstLineIndent=14, hyphenationLang="es_ES", embeddedHyphenation=1)
    h = ParagraphStyle("h", fontName="Times-Bold", fontSize=17, leading=21, spaceAfter=16)
    flujo, verdad = [], []
    for n in range(1, 6):
        t = f"Capítulo {n}"
        flujo.append(Paragraph(t, h))
        verdad.append(t)
        for k in range(22):
            s = parrafo()
            verdad.append(s)
            flujo.append(Paragraph(partir(s), p))
            if extras and k == 8:
                b = io.BytesIO()
                Pil.new("RGB", (400, 200), (40 * n, 120, 160)).save(b, "PNG")
                b.seek(0)
                flujo.append(Image(b, 200, 100))
            if extras and k == 14:
                flujo.append(Table([["Año", "Libros"], ["2025", str(n)], ["2026", str(n + 3)]],
                                   style=TableStyle([("GRID", (0, 0), (-1, -1), 0.5, (0, 0, 0))])))
        if columnas == 1:
            flujo.append(PageBreak())
    doc.build(flujo)
    return verdad


def partir(s):
    """Guiones de corte opcionales en palabras largas, como en un libro impreso."""
    return re.sub(r"[a-záéíóúñ]{9,}", lambda m: re.sub(
        r"([aeiouáéíóú])([bcdfgjlmnpqrstvz][aeiouáéíóú])", "\\1\u00ad\\2", m.group()), s)


def escanear(origen, destino):
    doc = pdfium.PdfDocument(origen)
    c = canvas.Canvas(str(destino), pagesize=A5)
    for i in range(4):
        c.drawImage(ImageReader(doc[i].render(scale=2).to_pil()), 0, 0, *A5)
        c.showPage()
    c.save()


def leer_epub(ruta):
    parr = []
    with zipfile.ZipFile(ruta) as z:
        for n in sorted(x for x in z.namelist() if "/cap" in x):
            for x in re.findall(r"<(?:p|h\d)[^>]*>(.*?)</(?:p|h\d)>", z.read(n).decode(), re.S):
                parr.append(html.unescape(re.sub(r"<[^>]+>", "", x)))
    return parr


if __name__ == "__main__":
    d = Path(tempfile.mkdtemp())
    casos = {"novela": {}, "dos_columnas": {"columnas": 2}, "imagenes_y_tablas": {"extras": True}}
    mal = 0
    for nombre, op in casos.items():
        verdad = libro(d / f"{nombre}.pdf", **op)
        inf = convertir(d / f"{nombre}.pdf", d)
        sal = leer_epub(d / f"{nombre}.epub")
        a, b = " ".join(verdad).split(), " ".join(sal).split()
        pal = difflib.SequenceMatcher(None, a, b, autojunk=False).ratio()
        exactos = len(set(verdad) & set(sal)) / len(set(verdad))
        print(f"{nombre:18} {inf.veredicto:8} palabras {pal:.2%}  párrafos exactos {exactos:.1%}  "
              f"cap {inf.capitulos}/5  img {inf.imagenes}  tablas {inf.tablas}")
        mal += pal < 0.98 or exactos < 0.9 or inf.capitulos != 5
        for x in [x for x in sal if x not in verdad][:3]:
            print("     distinto:", x[:110])
    escanear(d / "novela.pdf", d / "escaneado.pdf")
    libro(d / "protegido.pdf", clave="secreta")
    for nombre, esperado in (("escaneado", "Necesita OCR"), ("protegido", "Protegido")):
        v = convertir(d / f"{nombre}.pdf", d).veredicto
        print(f"{nombre:18} {v}")
        mal += v != esperado
    print("carpeta:", d)
    raise SystemExit(1 if mal else 0)
