#!/usr/bin/env python3
"""Genera la web de Zein da Zein? Zubietan a partir de data/game.json.

Uso:
    py -3.10 build.py

Salida:
    docs/  (lista para GitHub Pages)
"""
from __future__ import annotations

import json
import os
import re
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DATA = ROOT / "data"
SITE = ROOT / "docs"

# ---------------------------------------------------------------------------
# Pueblos de las escuelas. Se aplica la primera coincidencia (en mayúsculas).
# ---------------------------------------------------------------------------
SCHOOL_TOWNS: list[tuple[str, str]] = [
    ("ARROA", "Zestoa"),
    ("LANGILE", "Hernani"),
    ("GAY MUR", "Hernani"),
    ("SANSABURU", "Eibar"),
    ("LABIAGA", "Bera, Nafarroa"),
    ("LASKORAIN", "Tolosa"),
    ("SASOETA", "Lasarte-Oria"),
    ("IBAI", "Donostia"),
    ("MENDAUR", "Doneztebe, Nafarroa"),
    ("GUSTAVO HERRERA", "Caracas, Venezuela"),
    ("GOIZEKO IZARRA", "Mutriku"),
    ("SAN FRANTZISKO XABIER", "Arrasate"),
    ("KARMELI ETXEGARAI", "Azpeitia"),
    ("KARMELO ETXEGARAI", "Azpeitia"),
    ("UDARREGI", "Usurbil"),
    ("SAN JOSE", "Donostia"),
    ("SAN JOSÉ", "Donostia"),
    ("ALKARTASUNA", "Beasain"),
    ("SANTO TOMAS", "Donostia"),
    ("UZTURPE", "Ibarra"),
    ("NOTRE DAME", "Donostia"),
    ("AGERI", "Usurbil"),
    ("JAKINTZA", "Ordizia"),
    ("IRAURGI", "Azpeitia"),
    ("LANDABERRI", "Lasarte-Oria"),
    ("FLOREAGA", "Azkoitia"),
    ("ALGECIRAS", "Algeciras, Cádiz"),
    ("AÑORGA", "Donostia"),
    ("SAN FERMIN", "Zizur Menor, Nafarroa"),
    ("BIDEBIETA", "Donostia"),
    ("ANDRAMENDI", "Beasain"),
    ("LARDIZABAL", "Zaldibia"),
    ("XABIER MUNIBE", "Azkoitia"),
    ("ZURRIOLA", "Donostia"),
    ("AXULAR", "Donostia"),
    ("ANOETA", "Anoeta"),
    ("RESURECCION", "Lekeitio"),
    ("SAN BARTOLOME", "Leioa"),
    ("ARANTZAZUKO AMA", "Donostia"),
    ("FRUIZ", "Fruiz, Bizkaia"),
    ("BEGOÑAZPI", "Bilbao"),
    ("JASO", "Iruña / Pamplona"),
    ("BETHARRAM", "Azpeitia"),
    ("ORIO", "Orio"),
    ("IKASBERRI", "Azpeitia"),
    ("AMARA BERRI", "Donostia"),
    ("ZUMAIA", "Zumaia"),
    ("FLEMING", "Amasa-Villabona"),
    ("SAMANIEGO", "Tolosa"),
    ("DON BOSCO", "Errenteria"),
    ("ZUMABURU", "Lasarte-Oria"),
    ("PASAIA", "Pasaia"),
]

GENERIC_SCHOOLS = {
    "ESKOLA PUBLIKOAN",
    "IKASTOLAN",
    "NERE HERRIKO IKASTOLAN",
}

# Nombres propios de escuela con formato más legible.
SCHOOL_DISPLAY = {
    "1-5 FLEMING 6-8 SAMANIEGO": "Fleming (1-5) · Samaniego (6-8)",
    "LANGILE IKASTOLA": "Langile Ikastola",
    "LASKORAIN IKASTOLA": "Laskorain Ikastola",
    "LABIAGA IKASTOLA": "Labiaga Ikastola",
    "GOIZEKO IZARRA": "Goizeko Izarra",
    "AMARA BERRI IKASTETXEA": "Amara Berri Ikastetxea",
    "IRAURGI IKASTETXEA": "Iraurgi Ikastetxea",
    "JASO IKASTOLA": "Jaso Ikastola",
    "LARDIZABAL HERRI ESKOLAN": "Lardizabal Herri Eskola",
    "NOTRE DAME": "Notre Dame",
    "UZTURPE IKASTOLAN": "Uzturpe Ikastola",
    "ZUMAIAKO HERRI ESKOLAN": "Zumaiako Herri Eskola",
    "IKASBERRI IKASTOLA": "Ikasberri Ikastola",
    "PASAIA LIZEOAN": "Pasaia Lizeoa",
    "ES COLEGIO NACIONAL BAHÍA DE ALGECIRAS": "Colegio Nacional Bahía de Algeciras",
    "FRUIZKO HERRI ESKOLA (BIZKAIA)": "Fruizko Herri Eskola",
    "IKASTOLAN": "Ikastolan",
    "NERE HERRIKO IKASTOLAN": "Nere herriko ikastolan",
    "ESKOLA PUBLIKOAN": "Eskola publikoan",
    "IBAI": "Ibai Ikastola",
    "IBAI IKASTOLAN": "Ibai Ikastola",
    "UDARREGI": "Udarregi Ikastola",
    "ZURRIOLA": "Zurriola Ikastola",
    "SANSABURU": "Sansaburu",
    "ARROA BEHEKO ESKOLAN": "Arroa Beheko Eskola",
    "LASARTEKO SASOETA IKASTETXEAN": "Lasarteko Sasoeta Ikastetxea",
    "DON BOSCO": "Don Bosco",
    "SAN JOSE HIJAS DE JESUS": "San José - Hijas de Jesús",
    "SAN JOSÉ HIJAS DE JESÚS": "San José - Hijas de Jesús",
    "SAN BARTOLOME IKASTOLA.": "San Bartolomé Ikastola",
    "SAN BARTOLOME IKASTOLA": "San Bartolomé Ikastola",
    "GUSTAVO HERRERA MACHADO": "Gustavo Herrera Machado",
    "GAY MUR IKASTETXEA": "Gay Mur Ikastetxea",
    "RESURECCION MARIA DE AZKUE IKASTOLA": "Resurrección María de Azkue Ikastola",
    "KARMELI ETXEGARAI IKASTOLA": "Karmelo Etxegarai Ikastola",
    "KARMELO ETXEGARAI IKASTOLA": "Karmelo Etxegarai Ikastola",
    "ARRANTZAZUKO AMA IKASTOLA": "Arantzazuko Ama Ikastola",
    "FLOREAGA SALESTAR IKASTETXEA": "Floreaga Salestar Ikastetxea",
    "BEGOÑAZPI IKASTOLA": "Begoñazpi Ikastola",
    "XABIER MUNIBE IKASTOLA": "Xabier Munibe Ikastola",
    "SAN FRANTZISKO XABIER IKASTOLA": "San Frantzisko Xabier Ikastola",
    "AÑORGA": "Añorga",
    "C.P. BIDEBIETA": "C.P. Bidebieta",
    "ARANTZAZUKO AMA IKASTOLA": "Arantzazuko Ama Ikastola",
    "BETHARRAM": "Betharram Ikastetxea",
    "1-5 FLEMING 6-8 SAMANIEGO": "Fleming (1-5) · Samaniego (6-8)",
}


def clean(value: str) -> str:
    value = re.sub(r"\s+", " ", value or "").strip()
    return value.rstrip(".")


def title_key(value: str) -> str:
    return clean(value).upper()


def school_town(raw: str) -> str:
    key = title_key(raw)
    if key in GENERIC_SCHOOLS:
        return ""
    if key == "1-5 FLEMING 6-8 SAMANIEGO":
        return "Amasa-Villabona / Tolosa"
    for needle, town in SCHOOL_TOWNS:
        if needle in key:
            return town
    return ""


SCHOOL_CANON: list[tuple[str, str]] = [
    ("ALKARTASUNA", "Alkartasuna Lizeoa"),
    ("FLOREAGA", "Floreaga Salestar Ikastetxea"),
    ("LANDABERRI", "Landaberri Ikastola"),
    ("UDARREGI", "Udarregi Ikastola"),
    ("IBAI", "Ibai Ikastola"),
    ("KARMEL", "Karmelo Etxegarai Ikastola"),
    ("JAKINTZA", "Jakintza Ikastola"),
    ("ZURRIOLA", "Zurriola Ikastola"),
    ("SAN BARTOLOME", "San Bartolomé Ikastola"),
    ("AGERI", "Agerialde Ikastola"),
    ("SANTO TOMAS", "Santo Tomas Lizeoa"),
    ("SAN JOSE", "San José - Hijas de Jesús"),
    ("SANSABURU", "Sansaburu"),
    ("MENDAUR", "Mendaur"),
    ("GAY MUR", "Gay Mur Ikastetxea"),
]


def canonical_school(base: str) -> str:
    key = title_key(base)
    for needle, canonical in SCHOOL_CANON:
        if needle in key:
            return canonical
    return base


def school_display(raw: str) -> str:
    key = title_key(raw)
    base = canonical_school(SCHOOL_DISPLAY.get(key, clean(raw)))
    if key in GENERIC_SCHOOLS:
        return base
    town = school_town(raw)
    if not town:
        return base
    if key == "1-5 FLEMING 6-8 SAMANIEGO":
        return "Fleming (Amasa-Villabona) · Samaniego (Tolosa)"
    return f"{base} ({town})"


def school_base(raw: str) -> str:
    """Nombre de la escuela sin el pueblo entre paréntesis."""
    display = school_display(raw)
    return re.sub(r"\s*\([^)]*\)", "", display).strip()


def build_data() -> dict:
    with open(DATA / "game.json", encoding="utf-8") as fh:
        game = json.load(fh)

    cards = []
    for card in sorted(game["cards"], key=lambda c: c["number"]):
        shoe = clean(card["shoe"])
        shoe_note = "neska" if shoe == "<40" else ""
        cards.append(
            {
                "number": card["number"],
                "character": card["character"],
                "avatar": f"assets/cards/{card['number']:02d}.jpg",
                "school": school_display(card["school"]),
                "schoolBase": school_base(card["school"]),
                "schoolRaw": clean(card["school"]),
                "schoolTown": school_town(card["school"]),
                "adult": clean(card["adult"]),
                "shoe": shoe,
                "shoeNote": shoe_note,
                "eyes": clean(card["eyes"]),
                "hobby": clean(card["hobby"]),
                "building": clean(card["building"]),
            }
        )

    return {
        "event": "Zein da Zein? Zubietan",
        "year": 2026,
        "deadline": "2026-12-17T23:59:59+01:00",
        "draw": "2026-12-18",
        "participants": [
            {
                "number": p["number"],
                "name": clean(p["name"]),
                "photo": f"assets/participants/{p['number']:02d}.jpg",
            }
            for p in sorted(game["participants"], key=lambda p: p["number"])
        ],
        "cards": cards,
    }


def write_data_js(data: dict) -> None:
    payload = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    (SITE / "assets" / "data.js").write_text(
        "/* Generado por build.py. No editar a mano. */\n"
        f"window.GAME_DATA = {payload};\n",
        encoding="utf-8",
    )


def copy_assets() -> None:
    target = SITE / "assets" / "cards"
    target.mkdir(parents=True, exist_ok=True)
    for i in range(1, 74):
        src = DATA / "cards" / f"{i:02d}.jpg"
        if src.exists():
            shutil.copy2(src, target / f"{i:02d}.jpg")

    people = SITE / "assets" / "participants"
    people.mkdir(parents=True, exist_ok=True)
    copied = 0
    for i in range(1, 74):
        src = DATA / "participants" / f"{i:02d}.jpg"
        if src.exists():
            shutil.copy2(src, people / f"{i:02d}.jpg")
            copied += 1
    print(f"Fotos de participantes copiadas: {copied}")


def make_og_image() -> None:
    try:
        from PIL import Image, ImageDraw
    except ImportError:
        return
    picks = [1, 3, 5, 13, 21, 46, 52, 63]
    thumbs = []
    for n in picks:
        p = DATA / "cards" / f"{n:02d}.jpg"
        if p.exists():
            im = Image.open(p).convert("RGB")
            im.thumbnail((260, 320))
            thumbs.append(im)
    if not thumbs:
        return
    W, H = 1200, 630
    canvas = Image.new("RGB", (W, H), (246, 241, 229))
    draw = ImageDraw.Draw(canvas)
    draw.rectangle([0, 0, W, 12], fill=(15, 76, 76))
    x = 40
    for im in thumbs[:5]:
        canvas.paste(im, (x, 90))
        x += 230
    draw.text((40, 470), "ZEIN DA ZEIN? ZUBIETAN", fill=(15, 76, 76))
    draw.text((40, 520), "73 fichas. 73 vecinos. ¿Quién es quién?", fill=(60, 60, 60))
    canvas.save(SITE / "assets" / "og.jpg", quality=88, optimize=True)


def main() -> None:
    (SITE / "assets").mkdir(parents=True, exist_ok=True)
    data = build_data()
    write_data_js(data)
    copy_assets()
    make_og_image()
    print(f"OK: {len(data['cards'])} fichas, {len(data['participants'])} participantes")
    print(f"Web generada en {SITE}")


if __name__ == "__main__":
    main()
