#!/usr/bin/env python3
# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at https://mozilla.org/MPL/2.0/.
"""Prueba de conversión PDF -> EPUB.

Uso:
    python convertir.py CARPETA_O_PDF [-o salida] [--paginas N]

Genera un .epub por cada PDF con texto y un informe.html con la calidad
estimada de cada uno. Los escaneados y los protegidos se detectan y se
informan, pero no se convierten.
"""
from __future__ import annotations

import argparse
import html
import io
import json
import re
import statistics
import sys
import time
import unicodedata
import uuid
import zipfile
from collections import Counter
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path

import pdfplumber
import pypdfium2 as pdfium
from pdfminer.pdfdocument import PDFPasswordIncorrect

LIGADURAS = str.maketrans({"ﬁ": "fi", "ﬂ": "fl", "ﬀ": "ff", "ﬃ": "ffi",
                           "ﬄ": "ffl", "\u00a0": " ", "\u200b": ""})
FIN_ORACION = re.compile(r"[.!?…:;][\"»”’')\]]*\d{0,3}$")
VINETA = re.compile(r"^([•·▪◦‣∙]|[-–]\s|\(?\d{1,3}[.)]\s|[a-z]\)\s)")
TITULO = re.compile(
    r"^(cap[ií]tulo|parte|pr[oó]logo|ep[ií]logo|introducci[oó]n|ap[eé]ndice|"
    r"prefacio|chapter|part|prologue|epilogue|introduction|appendix|preface)"
    r"(\s+[\w\dIVXLC]+)?\s*[.:—-]?\s*.{0,60}$", re.I)
XML_INVALIDO = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]")


# ---------------------------------------------------------------- modelos

@dataclass
class Linea:
    tramos: list            # [(texto, negrita, cursiva, superindice)]
    x0: float
    x1: float
    top: float
    bottom: float
    tam: float
    pagina: int
    margen: float = 0.0     # borde izquierdo de su columna
    derecha: float = 0.0    # borde derecho de su columna
    grupo: tuple = ()       # (página, banda, columna)

    @property
    def texto(self) -> str:
        return "".join(t[0] for t in self.tramos)

    @property
    def negrita(self) -> bool:
        total = sum(len(t[0]) for t in self.tramos) or 1
        return sum(len(t[0]) for t in self.tramos if t[1]) / total > 0.8


@dataclass
class Bloque:
    tipo: str               # p, h, img, tabla
    pagina: int
    tramos: list = field(default_factory=list)
    nivel: int = 0
    tam: float = 0.0
    datos: object = None

    @property
    def texto(self) -> str:
        return "".join(t[0] for t in self.tramos)


@dataclass
class Informe:
    archivo: str
    titulo: str = ""
    paginas: int = 0
    tipo: str = "texto"
    paginas_columnas: int = 0
    paginas_escaneadas: int = 0
    palabras: int = 0
    capitulos: int = 0
    imagenes: int = 0
    notas: int = 0
    tablas: int = 0
    encabezados_quitados: int = 0
    guiones_unidos: int = 0
    parrafos_cortados: float = 0.0
    caracteres_rotos: float = 0.0
    segundos: float = 0.0
    epub: str = ""
    veredicto: str = ""
    avisos: list = field(default_factory=list)


# ------------------------------------------------------------- utilidades

def normal(s: str) -> str:
    s = unicodedata.normalize("NFKD", s.lower())
    return re.sub(r"[^a-z0-9]+", "", "".join(c for c in s if not unicodedata.combining(c)))


def moda(valores, redondeo=1.0):
    c = Counter(round(v / redondeo) * redondeo for v in valores)
    return c.most_common(1)[0][0] if c else 0.0


def detectar_idioma(texto: str) -> str:
    listas = {
        "es": "el la de que y en los se por con una para como pero más".split(),
        "en": "the of and to in is that it was for with as his her not".split(),
        "pt": "o a de que e do da em um para não uma os com mais".split(),
        "fr": "le la les de et des en un une que est pour dans pas".split(),
    }
    c = Counter(re.findall(r"[^\W\d_]+", texto.lower()))
    puntos = {k: sum(c[p] for p in v) for k, v in listas.items()}
    mejor = max(puntos, key=puntos.get)
    return mejor if puntos[mejor] else "und"


# ------------------------------------------------- de palabras a líneas

def armar_lineas(palabras, num, cuerpo):
    """Agrupa palabras que comparten renglón (tolera superíndices)."""
    grupos = []
    for p in sorted(palabras, key=lambda w: (w["top"], w["x0"])):
        elegido = None
        for g in reversed(grupos[-4:]):
            sup = min(p["bottom"], g["bottom"]) - max(p["top"], g["top"])
            if sup > 0.5 * min(p["bottom"] - p["top"], g["bottom"] - g["top"]):
                elegido = g
                break
        if elegido:
            elegido["w"].append(p)
            # la altura del renglón la fija la palabra más larga, no un superíndice
            if len(p["text"]) > elegido["largo"]:
                elegido.update(top=p["top"], bottom=p["bottom"], largo=len(p["text"]))
        else:
            grupos.append({"w": [p], "top": p["top"], "bottom": p["bottom"],
                           "largo": len(p["text"])})
    lineas = []
    for g in grupos:
        ws = sorted(g["w"], key=lambda w: w["x0"])
        tam = moda([w["size"] for w in ws for _ in w["text"]], 0.5)
        base = statistics.median(w["bottom"] for w in ws if abs(w["size"] - tam) < 1) \
            if any(abs(w["size"] - tam) < 1 for w in ws) else ws[0]["bottom"]
        tramos, previa = [], None
        for w in ws:
            fuente = w["fontname"].split("+")[-1].lower()
            neg = any(k in fuente for k in ("bold", "black", "heavy", "semibold"))
            cur = any(k in fuente for k in ("italic", "oblique", "cursiva"))
            sup = w["size"] < tam * 0.8 and w["bottom"] < base - 0.15 * tam \
                and len(w["text"]) <= 4
            txt = w["text"].translate(LIGADURAS)
            esp = " " if previa and w["x0"] - previa["x1"] > 0.12 * tam else ""
            if tramos and tramos[-1][1:] == (neg, cur, sup):
                tramos[-1] = (tramos[-1][0] + esp + txt, neg, cur, sup)
            else:
                if esp and tramos:
                    tramos[-1] = (tramos[-1][0] + " ",) + tramos[-1][1:]
                tramos.append((txt, neg, cur, sup))
            previa = w
        lineas.append(Linea(tramos, ws[0]["x0"], max(w["x1"] for w in ws),
                            g["top"], g["bottom"], tam, num))
    # capitular: una letra enorme que abre el párrafo
    salida = []
    pendientes = [l for l in lineas if len(l.texto.strip()) == 1
                  and l.texto.strip().isalpha() and l.tam > cuerpo * 1.8]
    for l in lineas:
        if l in pendientes:
            continue
        for c in list(pendientes):
            if l.x0 >= c.x1 - 1 and l.x0 < c.x1 + 2 * cuerpo and l.bottom > c.top \
                    and l.top < c.bottom:
                l.tramos.insert(0, (c.texto.strip(), False, False, False))
                l.x0 = c.x0
                pendientes.remove(c)
        salida.append(l)
    return salida + pendientes


def buscar_canal(palabras, ancho):
    """Devuelve la x del canal entre dos columnas, o None."""
    if len(palabras) < 60:
        return None
    paso, mejor, actual = 2, None, None
    limite = max(2, len(palabras) * 0.02)
    for x in range(int(ancho * 0.35), int(ancho * 0.65), paso):
        cruzan = sum(1 for w in palabras if w["x0"] < x < w["x1"])
        if cruzan <= limite:
            actual = [actual[0] if actual else x, x]
            if not mejor or actual[1] - actual[0] > mejor[1] - mejor[0]:
                mejor = list(actual)
        else:
            actual = None
    if not mejor or mejor[1] - mejor[0] < 6:
        return None
    x = sum(mejor) / 2
    izq = [w for w in palabras if w["x1"] <= x]
    der = [w for w in palabras if w["x0"] >= x]
    if min(len(izq), len(der)) < 0.25 * len(palabras):
        return None
    # la columna derecha tiene que arrancar siempre en la misma x
    filas = {}
    for w in der:
        k = round(w["top"] / 4)
        filas[k] = min(filas.get(k, 1e9), w["x0"])
    if len(filas) < 8:
        return None
    borde = moda(filas.values(), 3)
    if sum(abs(v - borde) <= 4 for v in filas.values()) < 0.5 * len(filas):
        return None
    return x


def ordenar_pagina(palabras, num, ancho, cuerpo):
    """Líneas de la página en orden de lectura. Devuelve (líneas, hay_columnas)."""
    canal = buscar_canal(palabras, ancho)
    if canal is None:
        lineas = sorted(armar_lineas(palabras, num, cuerpo), key=lambda l: l.top)
        for l in lineas:
            l.grupo = (num, 0, 0)
        return lineas, False
    anchas = []
    for w in palabras:
        if w["x0"] < canal < w["x1"]:
            anchas.append((w["top"], w["bottom"]))

    def es_ancha(w):
        medio = (w["top"] + w["bottom"]) / 2
        return any(a <= medio <= b for a, b in anchas)

    enteras = armar_lineas([w for w in palabras if es_ancha(w)], num, cuerpo)
    izq = armar_lineas([w for w in palabras if not es_ancha(w) and w["x0"] < canal], num, cuerpo)
    der = armar_lineas([w for w in palabras if not es_ancha(w) and w["x0"] >= canal], num, cuerpo)
    cortes = sorted(l.top for l in enteras)

    def banda(l):
        return sum(1 for c in cortes if c < l.top)
    for col, grupo in ((1, izq), (2, der)):
        for l in grupo:
            l.grupo = (num, banda(l), col)
    for l in enteras:
        l.grupo = (num, banda(l), 3)
    return sorted(enteras + izq + der, key=lambda l: (l.grupo, l.top)), True


# ------------------------------------------------- lectura del PDF

def clave_repetida(l):
    return re.sub(r"\d+", "#", re.sub(r"\s+", " ", l.texto.strip().lower()))


def quitar_encabezados(paginas, altos, cuerpo, inf):
    """Saca títulos corridos y números de página repetidos en los bordes."""
    cuenta = Counter()
    bordes = {}
    for num, lineas in paginas.items():
        alto = altos[num]
        # lo que está en letra grande es un título de capítulo, no un encabezado
        cand = [l for l in lineas if (l.bottom < alto * 0.13 or l.top > alto * 0.87)
                and l.tam < cuerpo * 1.15]
        bordes[num] = cand
        for k in {(clave_repetida(l), l.top < alto / 2) for l in cand}:
            cuenta[k] += 1
    minimo = max(3, len(paginas) * 0.04)

    # "4  Título de sección": el número acompaña a la página con un desfase fijo
    def numeros(l):
        t = l.texto.strip()
        return [int(x) for x in re.findall(r"^\d{1,4}(?=\s)|(?<=\s)\d{1,4}$|^\d{1,4}$", t)]
    desfases = Counter(d for num, c in bordes.items()
                       for d in {n - num for l in c for n in numeros(l)})
    desfase, veces = desfases.most_common(1)[0] if desfases else (None, 0)
    if veces < max(4, len(paginas) * 0.3):
        desfase = None
    for num, lineas in paginas.items():
        fuera = []
        for l in bordes[num]:
            t = l.texto.strip()
            solo_num = re.fullmatch(r"[-–—\s]*(\d{1,4}|[ivxlc]{1,7})[-–—\s]*", t, re.I)
            foliado = desfase is not None and len(t) < 90 and num + desfase in numeros(l)
            if solo_num or foliado or cuenta[(clave_repetida(l), l.top < altos[num] / 2)] >= minimo:
                fuera.append(id(l))
        inf.encabezados_quitados += len(fuera)
        paginas[num] = [l for l in lineas if id(l) not in fuera]


def leer_pdf(ruta, inf, max_pag):
    paginas, altos, extras = {}, {}, {}
    rotos = total = ocr_oculto = 0
    with pdfplumber.open(ruta) as pdf:
        meta = pdf.metadata or {}
        lista = pdf.pages[:max_pag] if max_pag else pdf.pages
        inf.paginas = len(lista)
        # tamaño del cuerpo: muestra repartida por todo el libro
        muestra = Counter()
        for p in lista[:: max(1, len(lista) // 25)]:
            for c in p.chars:
                muestra[round(c["size"] * 2) / 2] += 1
            p.close()
        cuerpo = muestra.most_common(1)[0][0] if muestra else 10.0

        for num, p in enumerate(lista):
            area = float(p.width * p.height)
            chars = [c for c in p.chars if c["text"].strip()]
            total += len(chars)
            rotos += sum(1 for c in chars if c["text"].startswith("(cid:")
                         or c["text"] == "\ufffd" or "\ue000" <= c["text"][0] <= "\uf8ff")
            imgs = [i for i in p.images if (i["x1"] - i["x0"]) > 40 and (i["bottom"] - i["top"]) > 40]
            grande = any((i["x1"] - i["x0"]) * (i["bottom"] - i["top"]) > 0.7 * area for i in imgs)
            altos[num] = float(p.height)
            solo_imagen = len(chars) < 60 and grande
            if solo_imagen:
                inf.paginas_escaneadas += num > 0   # la primera es la tapa
            elif grande:
                ocr_oculto += 1
            limpia = p.filter(lambda o: o.get("upright", True)).dedupe_chars()
            tablas = []
            if len(p.lines) + len(p.rects) >= 4:
                for t in limpia.find_tables():
                    filas = t.extract()
                    if len(filas) >= 2 and len(filas[0]) >= 2:
                        llenas = sum(1 for f in filas for c in f if c)
                        if llenas >= 0.4 * sum(len(f) for f in filas):
                            tablas.append((t.bbox, filas))
            palabras = limpia.extract_words(x_tolerance_ratio=0.15, y_tolerance=2,
                                            extra_attrs=["fontname", "size"])
            for (x0, t0, x1, t1), _ in tablas:
                palabras = [w for w in palabras if not (
                    x0 <= (w["x0"] + w["x1"]) / 2 <= x1 and t0 <= (w["top"] + w["bottom"]) / 2 <= t1)]
            lineas, columnas = ordenar_pagina(palabras, num, float(p.width), cuerpo)
            inf.paginas_columnas += columnas
            paginas[num] = lineas
            ex = [(b[1], Bloque("tabla", num, datos=f)) for b, f in tablas]
            # una lámina suelta se conserva; un libro escaneado se descarta más abajo
            chicas = [i for i in imgs if (solo_imagen and num and inf.paginas_escaneadas <= 20)
                      or (i["x1"] - i["x0"]) * (i["bottom"] - i["top"]) <= 0.7 * area]
            if chicas:
                lienzo = p.to_image(resolution=150).original.convert("RGB")
                esc = lienzo.width / float(p.width)
                ox, oy = p.bbox[0], p.bbox[1]
                for i in chicas:
                    caja = (max(0, int((i["x0"] - ox) * esc)), max(0, int((i["top"] - oy) * esc)),
                            min(lienzo.width, int((i["x1"] - ox) * esc)),
                            min(lienzo.height, int((i["bottom"] - oy) * esc)))
                    if caja[2] - caja[0] < 20 or caja[3] - caja[1] < 20:
                        continue
                    buf = io.BytesIO()
                    lienzo.crop(caja).save(buf, "JPEG", quality=85)
                    ex.append((i["top"], Bloque("img", num, datos=buf.getvalue())))
            extras[num] = sorted(ex, key=lambda e: e[0])
            p.close()
    inf.caracteres_rotos = round(100 * rotos / total, 2) if total else 0
    if inf.paginas_escaneadas > 0.5 * inf.paginas:
        inf.tipo = "escaneado"
    elif ocr_oculto > 0.5 * inf.paginas:
        inf.tipo = "escaneado con OCR previo"
    elif total < 50 * max(1, inf.paginas) and inf.paginas_escaneadas:
        inf.tipo = "escaneado"
    return paginas, altos, extras, cuerpo, meta


def leer_indice(ruta):
    """Marcadores del PDF: [(nivel, título normalizado, página)]"""
    doc = pdfium.PdfDocument(ruta)
    try:
        salida = []
        for m in doc.get_toc():
            titulo = m.get_title() if hasattr(m, "get_title") else m.title
            if hasattr(m, "get_dest"):
                d = m.get_dest()
                pag = d.get_index() if d else None
            else:
                pag = m.page_index
            if pag is not None and titulo:
                salida.append((m.level, normal(titulo), pag))
        return salida
    except Exception:
        return []
    finally:
        doc.close()


def portada(ruta):
    doc = pdfium.PdfDocument(ruta)
    try:
        img = doc[0].render(scale=1.6).to_pil().convert("RGB")
        buf = io.BytesIO()
        img.save(buf, "JPEG", quality=85)
        return buf.getvalue()
    finally:
        doc.close()


# ------------------------------------------------- de líneas a bloques

def marcar_margenes(lineas):
    """Bordes de cada columna; las páginas pares e impares se miden aparte."""
    grupos = {}
    for l in lineas:
        grupos.setdefault((l.pagina % 2, l.grupo[2]), []).append(l)
    for g in grupos.values():
        izq = moda([l.x0 for l in g], 2)
        der = moda([l.x1 for l in g], 2)
        for l in g:
            l.margen, l.derecha = izq, max(der, izq + 50)


def es_titulo(l, cuerpo, ant, sig):
    t = l.texto.strip()
    if not t or len(t) > 120 or not re.search(r"\w", t):
        return False
    if l.tam >= cuerpo * 1.15 and not t.endswith((",", ";")):
        return True
    aislado = (ant is None or ant.pagina != l.pagina or l.top - ant.bottom > cuerpo) and \
              (sig is None or sig.pagina != l.pagina or sig.top - l.bottom > cuerpo * 0.8)
    centrado = abs((l.x0 + l.x1) / 2 - (l.margen + l.derecha) / 2) < 12 and l.x0 > l.margen + 20
    if not aislado or l.tam < cuerpo * 0.95:
        return False
    if TITULO.match(t) and len(t) < 80 and not t.endswith((",", ";")):
        return True
    return (l.negrita or (centrado and t.isupper())) and len(t) < 80 and not t.endswith((".", ","))


def corta_parrafo(a, b, interlinea):
    """¿Empieza un párrafo nuevo en b, siendo a la línea anterior?"""
    ta, tb = a.texto.strip(), b.texto.strip()
    if abs(a.tam - b.tam) > 0.1 * max(a.tam, b.tam) or VINETA.match(tb):
        return True
    fin = bool(FIN_ORACION.search(ta))
    if b.tramos[0][3] and NOTA.match(tb) and (fin or ta.endswith(("<<", "↩"))):
        return True
    sangria = b.x0 - b.margen > 0.7 * b.tam
    sangria_a = a.x0 - a.margen > 0.7 * a.tam
    corta = a.x1 < a.derecha - 0.1 * (a.derecha - a.margen)
    if a.grupo == b.grupo:
        if b.top - a.top > interlinea * 1.4:
            return True
        if sangria and not (sangria_a and abs(a.x0 - b.x0) < 2):
            return True
        if sangria and sangria_a and fin and (corta or tb[0] in "—–"):
            return True
        return fin and corta
    if tb[0].islower():
        return False
    return (fin and (sangria or corta)) or (sangria and not sangria_a and fin)


def unir(tramos, nuevos, vocab, inf):
    """Pega una línea al párrafo y resuelve el guion de corte."""
    if not tramos:
        return list(nuevos)
    ult, prim = tramos[-1][0].rstrip(), nuevos[0][0]
    m = re.search(r"([^\W\d_]+)[-\u00ad\u2010]$", ult)
    s = re.match(r"([^\W\d_]+)", prim)
    if m and s and s.group(1)[0].islower():
        izq, der = m.group(1).lower(), s.group(1).lower()
        # "franco-argentino" conserva el guion si así aparece en el resto del libro
        conserva = vocab[izq + "-" + der] > vocab[izq + der]
        if not conserva:
            ult = ult[:-1]
            inf.guiones_unidos += 1
        sep = ""
    else:
        sep = "" if ult.endswith(("—", "/")) and not ult.endswith(" —") else " "
    res = tramos[:-1]
    if tramos[-1][1:] == nuevos[0][1:]:
        res.append((ult + sep + prim,) + tramos[-1][1:])
        res.extend(nuevos[1:])
    else:
        res.append((ult + sep,) + tramos[-1][1:])
        res.extend(nuevos)
    return res


def armar_bloques(paginas, extras, cuerpo, indice, inf):
    todas = [l for n in sorted(paginas) for l in paginas[n]]
    if not todas:
        return []
    marcar_margenes(todas)
    vocab = Counter(re.findall(r"[^\W\d_]+(?:-[^\W\d_]+)*",
                               " ".join(l.texto.lower() for l in todas)))
    saltos = [b.top - a.top for a, b in zip(todas, todas[1:])
              if a.grupo == b.grupo and 0 < b.top - a.top < cuerpo * 3
              and abs(a.tam - cuerpo) < 1 and abs(b.tam - cuerpo) < 1]
    interlinea = moda(saltos, 0.5) if saltos else cuerpo * 1.3

    por_pagina = {}
    for nivel, tit, pag in indice:
        por_pagina.setdefault(pag, []).append((nivel, tit))

    bloques, actual, previa = [], None, None
    pend = {n: list(e) for n, e in extras.items()}

    def cerrar():
        nonlocal actual
        if actual and actual.texto.strip():
            bloques.append(actual)
        actual = None

    def soltar(num, hasta):
        # las imágenes y tablas entran entre párrafos, nunca en medio
        while pend.get(num) and pend[num][0][0] <= hasta:
            bloques.append(pend[num].pop(0)[1])

    ultima_pag = 0
    for i, l in enumerate(todas):
        for n in range(ultima_pag, l.pagina):
            if pend.get(n):
                cerrar()
                soltar(n, 1e9)
        ultima_pag = l.pagina
        sig = todas[i + 1] if i + 1 < len(todas) else None
        if es_titulo(l, cuerpo, previa, sig):
            mismo = (actual and actual.tipo == "h" and actual.pagina == l.pagina
                     and abs(actual.tam - l.tam) < 0.6
                     and l.top - previa.bottom < l.tam * 1.1)
            if mismo:
                actual.tramos = unir(actual.tramos, l.tramos, vocab, inf)
            else:
                cerrar()
                soltar(l.pagina, l.top)
                actual = Bloque("h", l.pagina, list(l.tramos), tam=l.tam)
        elif actual is None or actual.tipo == "h" or corta_parrafo(previa, l, interlinea):
            cerrar()
            soltar(l.pagina, l.top)
            actual = Bloque("p", l.pagina, list(l.tramos), tam=l.tam)
        else:
            actual.tramos = unir(actual.tramos, l.tramos, vocab, inf)
        previa = l
    cerrar()
    for n in sorted(pend):
        soltar(n, 1e9)

    # niveles: primero mandan los marcadores del PDF, después el tamaño
    tams = sorted({round(b.tam) for b in bloques if b.tipo == "h"}, reverse=True)
    hay_indice = len(indice) >= 2
    base = min((n for n, _, _ in indice), default=0)
    prof = max((n for n, _, _ in indice), default=0) - base
    for b in bloques:
        if b.tipo == "p" and hay_indice and len(b.texto) < 120:
            if any(t and t == normal(b.texto) for _, t in por_pagina.get(b.pagina, [])):
                b.tipo = "h"
        if b.tipo != "h":
            continue
        n = normal(b.texto)
        hits = [niv for niv, t in por_pagina.get(b.pagina, [])
                if t and n and (t == n or (len(n) > 5 and (t.endswith(n) or n.endswith(t))))]
        if hits:
            b.nivel = min(6, min(hits) - base + 1)
        elif hay_indice:
            b.nivel = min(6, prof + 2)
        else:
            b.nivel = min(6, tams.index(round(b.tam)) + 1) if round(b.tam) in tams else 3
    return bloques


# ------------------------------------------------- escritura del EPUB

NOTA = re.compile(r"^\s*(\[\d{1,4}\]|\d{1,3})(?=\s|$)")


def buscar_notas(caps):
    """{marca: (id del párrafo de la nota, archivo)} para las marcas con una sola nota."""
    refs, notas = Counter(), {}
    for n, cap in enumerate(caps, 1):
        for b in cap:
            if b.tipo != "p" or not b.tramos:
                continue
            m = NOTA.match(b.texto)
            es_nota = m and (b.tramos[0][3] or m.group(1)[0] == "[")
            if es_nota:
                notas.setdefault(m.group(1), []).append((b, f"cap{n:03}.xhtml"))
            for t in b.tramos[1 if es_nota else 0:]:
                if t[3] and re.fullmatch(r"\[\d{1,4}\]|\d{1,3}", t[0].strip()):
                    refs[t[0].strip()] += 1
    return {k: v[0] for k, v in notas.items() if len(v) == 1 and refs[k] == 1}


def a_html(tramos, enlaces=None):
    s = ""
    for t, neg, cur, sup in tramos:
        marca = t.strip()
        t = html.escape(XML_INVALIDO.sub("", t), quote=False)
        if sup and enlaces and marca in enlaces:
            num = marca.strip("[]")
            s += (f'<a epub:type="noteref" id="r{num}" href="{enlaces[marca][1]}#n{num}">'
                  f'<sup>{t}</sup></a>')
            continue
        if not t.strip():
            s += t
            continue
        for ok, tag in ((sup, "sup"), (cur, "em"), (neg, "strong")):
            if ok:
                t = f"<{tag}>{t}</{tag}>"
        s += t
    return s.strip()


CSS = """body{line-height:1.5;margin:0 5%}
p{margin:0;text-indent:1.3em;text-align:justify}
h1+p,h2+p,h3+p,p.n,p.v{text-indent:0}p.n{font-size:.85em;margin:.5em 0}
p.v{margin:.3em 0 .3em 1em}
h1,h2,h3,h4,h5,h6{text-align:left;line-height:1.2;margin:1.5em 0 .8em;page-break-after:avoid}
figure{margin:1em 0;text-align:center}img{max-width:100%}
table{border-collapse:collapse;margin:1em 0;font-size:.85em}td{border:1px solid #888;padding:.3em}
"""


def pagina_xhtml(titulo, cuerpo_html, idioma, extra=""):
    return ('<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE html>\n'
            f'<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" '
            f'xml:lang="{idioma}" lang="{idioma}"><head><title>{html.escape(titulo)}</title>'
            f'<link rel="stylesheet" type="text/css" href="estilo.css"/>{extra}</head>'
            f'<body>{cuerpo_html}</body></html>')


def nivel_de_corte(bloques):
    c = Counter(b.nivel for b in bloques if b.tipo == "h")
    if not c:
        return 1
    niveles = sorted(c)
    corte = next((n for n in niveles if c[n] >= 2), niveles[0])
    palabras = sum(len(b.texto.split()) for b in bloques)
    # si los capítulos quedan enormes, los de verdad están un nivel más abajo
    for n in niveles:
        if n > corte and palabras / sum(c[k] for k in niveles if k <= corte) > 5000:
            corte = n
    return corte


def escribir_epub(bloques, destino, titulo, autor, idioma, tapa, cuerpo, inf):
    corte = nivel_de_corte(bloques)
    caps = [[]]
    for b in bloques:
        solo_titulos = all(x.tipo == "h" for x in caps[-1])
        if b.tipo == "h" and b.nivel <= corte and caps[-1] and not (
                solo_titulos and caps[-1][-1].nivel < b.nivel):
            caps.append([])
        caps[-1].append(b)
    archivos, imagenes, nav = [], [], []
    notas = buscar_notas(caps)
    origen = {t[0].strip(): f"cap{n:03}.xhtml" for n, cap in enumerate(caps, 1) for b in cap
              for t in b.tramos if t[3] and t[0].strip() in notas
              and notas[t[0].strip()][0] is not b}
    inf.notas = len(notas)
    for n, cap in enumerate(caps, 1):
        nombre, partes = f"cap{n:03}.xhtml", []
        cab = [b.texto.strip() for b in cap if b.tipo == "h" and b.nivel <= corte]
        nom = " · ".join(cab[:2]) if cab else ("Inicio" if n == 1 else f"Sección {n}")
        for b in cap:
            if b.tipo == "h":
                partes.append(f"<h{b.nivel}>{a_html(b.tramos)}</h{b.nivel}>")
            elif b.tipo == "p" and (m := NOTA.match(b.texto)) and \
                    notas.get(m.group(1), (None,))[0] is b:
                marca, num = m.group(1), m.group(1).strip("[]")
                resto = list(b.tramos)
                resto[0] = (NOTA.sub("", resto[0][0], count=1),) + resto[0][1:]
                resto[-1] = (re.sub(r"\s*(<<|↩)\s*$", "", resto[-1][0]),) + resto[-1][1:]
                partes.append(f'<p class="n" id="n{num}"><a href="{origen[marca]}#r{num}">{marca}</a> '
                              f'{a_html(resto)}</p>')
            elif b.tipo == "p":
                clase = ' class="v"' if VINETA.match(b.texto) else \
                        ' class="n"' if b.tam < cuerpo * 0.9 else ""
                partes.append(f"<p{clase}>{a_html(b.tramos, notas)}</p>")
            elif b.tipo == "img":
                f = f"img{len(imagenes) + 1:04}.jpg"
                imagenes.append((f, b.datos))
                partes.append(f'<figure><img src="{f}" alt="Imagen de la página {b.pagina + 1}"/></figure>')
            else:
                filas = "".join("<tr>" + "".join(
                    f"<td>{html.escape(XML_INVALIDO.sub('', (c or '').translate(LIGADURAS)))}</td>"
                    for c in f) + "</tr>" for f in b.datos)
                partes.append(f"<table><tbody>{filas}</tbody></table>")
        archivos.append((nombre, pagina_xhtml(nom, "\n".join(partes), idioma)))
        nav.append((nombre, nom))
    inf.capitulos = sum(1 for c in caps if any(b.tipo == "h" for b in c))
    inf.imagenes = len(imagenes)
    inf.tablas = sum(1 for b in bloques if b.tipo == "tabla")

    uid = f"urn:uuid:{uuid.uuid4()}"
    li = "".join(f'<li><a href="{a}">{html.escape(t)}</a></li>' for a, t in nav)
    navx = pagina_xhtml("Índice", f'<nav epub:type="toc" id="toc"><h1>Índice</h1><ol>{li}</ol></nav>', idioma)
    ncx = ('<?xml version="1.0" encoding="utf-8"?><ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" '
           f'version="2005-1"><head><meta name="dtb:uid" content="{uid}"/></head><docTitle><text>'
           f'{html.escape(titulo)}</text></docTitle><navMap>' + "".join(
               f'<navPoint id="n{i}" playOrder="{i}"><navLabel><text>{html.escape(t)}</text></navLabel>'
               f'<content src="{a}"/></navPoint>' for i, (a, t) in enumerate(nav, 1)) + "</navMap></ncx>")
    tapax = pagina_xhtml("Tapa", '<figure><img src="tapa.jpg" alt="Tapa"/></figure>', idioma)
    items = "".join(f'<item id="c{i}" href="{a}" media-type="application/xhtml+xml"/>'
                    for i, (a, _) in enumerate(archivos, 1))
    items += "".join(f'<item id="i{i}" href="{f}" media-type="image/jpeg"/>'
                     for i, (f, _) in enumerate(imagenes, 1))
    spine = "".join(f'<itemref idref="c{i}"/>' for i in range(1, len(archivos) + 1))
    aut = f"<dc:creator>{html.escape(autor)}</dc:creator>" if autor else ""
    opf = ('<?xml version="1.0" encoding="utf-8"?><package xmlns="http://www.idpf.org/2007/opf" '
           'version="3.0" unique-identifier="uid"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/">'
           f'<dc:identifier id="uid">{uid}</dc:identifier><dc:title>{html.escape(titulo)}</dc:title>'
           f'<dc:language>{idioma}</dc:language>{aut}<meta property="dcterms:modified">'
           f'{datetime.now(timezone.utc):%Y-%m-%dT%H:%M:%SZ}</meta><meta name="cover" content="tapa"/></metadata>'
           '<manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>'
           '<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>'
           '<item id="css" href="estilo.css" media-type="text/css"/>'
           '<item id="tapa" href="tapa.jpg" media-type="image/jpeg" properties="cover-image"/>'
           '<item id="tapax" href="tapa.xhtml" media-type="application/xhtml+xml"/>'
           f'{items}</manifest><spine toc="ncx"><itemref idref="tapax"/>{spine}</spine></package>')
    with zipfile.ZipFile(destino, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr(zipfile.ZipInfo("mimetype"), "application/epub+zip", zipfile.ZIP_STORED)
        z.writestr("META-INF/container.xml",
                   '<?xml version="1.0"?><container version="1.0" '
                   'xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile '
                   'full-path="OEBPS/libro.opf" media-type="application/oebps-package+xml"/>'
                   '</rootfiles></container>')
        for nombre, datos in [("libro.opf", opf), ("nav.xhtml", navx), ("toc.ncx", ncx),
                              ("estilo.css", CSS), ("tapa.jpg", tapa), ("tapa.xhtml", tapax),
                              *archivos, *imagenes]:
            z.writestr("OEBPS/" + nombre, datos)


# ------------------------------------------------- evaluación e informe

def evaluar(bloques, inf):
    parr = [b.texto.strip() for b in bloques if b.tipo == "p" and len(b.texto) > 30
            and not VINETA.match(b.texto)]
    if parr:
        # un párrafo que arranca en minúscula casi siempre es un corte mal hecho
        inf.parrafos_cortados = round(100 * sum(p[0].islower() for p in parr) / len(parr), 1)
    a = inf.avisos
    if inf.caracteres_rotos > 1:
        a.append(f"{inf.caracteres_rotos}% de los caracteres no se pueden leer (fuente sin tabla de texto)")
    if inf.parrafos_cortados > 5:
        a.append(f"{inf.parrafos_cortados}% de los párrafos parecen cortados al medio")
    if inf.capitulos < 2 and inf.paginas > 20:
        a.append("No se detectaron capítulos")
    if inf.paginas_columnas:
        a.append(f"{inf.paginas_columnas} páginas a dos columnas: revisar el orden de lectura")
    if inf.tablas:
        a.append(f"{inf.tablas} tablas: revisar celdas")
    if inf.paginas_escaneadas:
        a.append(f"{inf.paginas_escaneadas} páginas son solo imagen: si tienen texto, queda dentro de la imagen")
    if inf.tipo == "escaneado con OCR previo":
        a.append("El texto viene de un OCR anterior: puede traer errores de lectura")
    if inf.caracteres_rotos > 5 or inf.parrafos_cortados > 15:
        inf.veredicto = "Malo"
    elif inf.caracteres_rotos > 1 or inf.parrafos_cortados > 5 or inf.tipo != "texto" \
            or inf.paginas_escaneadas > 0.05 * inf.paginas or (inf.capitulos < 2 and inf.paginas > 20):
        inf.veredicto = "Revisar"
    else:
        inf.veredicto = "Bueno"


def convertir(ruta: Path, salida: Path, max_pag=0) -> Informe:
    inf = Informe(ruta.name)
    t0 = time.time()
    try:
        paginas, altos, extras, cuerpo, meta = leer_pdf(ruta, inf, max_pag)
        inf.titulo = (str(meta.get("Title") or "").strip() or ruta.stem)
        if inf.tipo == "escaneado":
            inf.veredicto = "Necesita OCR"
            inf.avisos.append("Son imágenes de páginas, no hay texto para convertir")
            return inf
        quitar_encabezados(paginas, altos, cuerpo, inf)
        bloques = armar_bloques(paginas, extras, cuerpo, leer_indice(ruta), inf)
        texto = " ".join(b.texto for b in bloques if b.tipo in "hp")
        inf.palabras = len(texto.split())
        if not inf.palabras:
            inf.veredicto = "Falló"
            inf.avisos.append("No se encontró texto")
            return inf
        destino = salida / (ruta.stem + ".epub")
        escribir_epub(bloques, destino, inf.titulo, str(meta.get("Author") or "").strip(),
                      detectar_idioma(texto), portada(ruta), cuerpo, inf)
        inf.epub = destino.name
        evaluar(bloques, inf)
    except Exception as e:
        inf.epub = ""
        if isinstance(e, PDFPasswordIncorrect) or "assword" in repr(e) + repr(e.__context__):
            inf.tipo, inf.veredicto = "protegido", "Protegido"
            inf.avisos.append("Tiene contraseña: no se intenta abrir")
        else:
            inf.veredicto = "Falló"
            inf.avisos.append(f"{type(e).__name__}: {e}")
    finally:
        inf.segundos = round(time.time() - t0, 1)
    return inf


def informe_html(infs):
    color = {"Bueno": "#1a7f4b", "Revisar": "#a86400"}
    e = html.escape
    tarjetas = ""
    for i in infs:
        datos = [("Tipo", i.tipo), ("Páginas", i.paginas), ("Palabras", f"{i.palabras:,}".replace(",", ".")),
                 ("Capítulos", i.capitulos), ("Imágenes", i.imagenes), ("Tablas", i.tablas), ("Notas enlazadas", i.notas),
                 ("Encabezados quitados", i.encabezados_quitados), ("Guiones unidos", i.guiones_unidos),
                 ("Párrafos cortados", f"{i.parrafos_cortados}%"), ("Tiempo", f"{i.segundos} s")]
        tarjetas += (
            f'<article><h2>{e(i.archivo)}</h2><b style="color:{color.get(i.veredicto, "#b3261e")}">'
            f'{e(i.veredicto)}</b><dl>' + "".join(f"<div><dt>{k}</dt><dd>{e(str(v))}</dd></div>" for k, v in datos)
            + "</dl>" + ("<ul>" + "".join(f"<li>{e(a)}</li>" for a in i.avisos) + "</ul>" if i.avisos else "")
            + (f'<a href="{e(i.epub)}">Abrir EPUB</a>' if i.epub else "") + "</article>")
    return ('<!DOCTYPE html><html lang="es"><meta charset="utf-8"><meta name="viewport" '
            'content="width=device-width"><title>Informe de conversión</title><style>'
            'body{font:16px/1.5 system-ui;max-width:860px;margin:2rem auto;padding:0 1rem;color:#222;background:#fff}'
            'article{border-top:1px solid #ccc;padding:1rem 0}h2{font-size:1.1rem;margin:0;overflow-wrap:anywhere}'
            'dl{display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:.6rem}'
            'dt{font-size:.8rem;color:#666}dd{margin:0}</style><h1>Informe de conversión</h1>'
            '<p>El veredicto es una estimación automática. Abrí cada EPUB y compará algunas páginas con el PDF.</p>'
            + tarjetas + "</html>")


def main():
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    ap = argparse.ArgumentParser(description="Prueba de conversión PDF a EPUB")
    ap.add_argument("entrada", type=Path, help="un PDF o una carpeta con PDF")
    ap.add_argument("-o", "--salida", type=Path, default=Path("salida"))
    ap.add_argument("--paginas", type=int, default=0, help="convertir solo las primeras N páginas")
    a = ap.parse_args()
    pdfs = [a.entrada] if a.entrada.is_file() else \
        sorted(p for p in a.entrada.glob("*") if p.suffix.lower() == ".pdf")
    if not pdfs:
        sys.exit(f"No encontré PDF en {a.entrada}")
    a.salida.mkdir(parents=True, exist_ok=True)
    infs = []
    for n, p in enumerate(pdfs, 1):
        print(f"[{n}/{len(pdfs)}] {p.name} ...", flush=True)
        i = convertir(p, a.salida, a.paginas)
        infs.append(i)
        print(f"    {i.veredicto} · {i.paginas} pág. · {i.capitulos} cap. · {i.segundos} s"
              + "".join(f"\n    - {x}" for x in i.avisos))
    (a.salida / "informe.html").write_text(informe_html(infs), encoding="utf-8")
    (a.salida / "informe.json").write_text(
        json.dumps([vars(i) for i in infs], ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"\nInforme: {a.salida / 'informe.html'}")


if __name__ == "__main__":
    main()
