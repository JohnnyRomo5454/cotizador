"""Builds packages/adapters/src/pdf/font-data.ts, the fonts that every PDF carries.

Only needed to change the font or its characters. The result is committed, so
nothing else in the project depends on Python.

    npm pack @expo-google-fonts/noto-sans@0.4.2 && tar xzf expo-google-fonts-noto-sans-0.4.2.tgz
    pip install fonttools
    python tools/fonts/build_pdf_fonts.py package/400Regular/NotoSans_400Regular.ttf \
        package/700Bold/NotoSans_700Bold.ttf > packages/adapters/src/pdf/font-data.ts

The font files are compressed here and copied as they are into the PDF. A
browser and Node may compress the same bytes in different ways, and the
document has to come out identical in both.
"""

import base64
import io
import sys
import zlib

from fontTools import subset
from fontTools.ttLib import TTFont

RANGES = [
    (0x20, 0x7E), (0xA0, 0x17F), (0x18F, 0x18F), (0x192, 0x192), (0x1A0, 0x1A1), (0x1AF, 0x1B0),
    (0x1CD, 0x1DC), (0x1E6, 0x1E7), (0x1FA, 0x1FF), (0x218, 0x21B), (0x2C6, 0x2C7), (0x2D8, 0x2DD),
    (0x370, 0x3FF), (0x400, 0x45F), (0x490, 0x491), (0x1E80, 0x1E85), (0x1EA0, 0x1EF9),
    (0x2010, 0x2015), (0x2018, 0x201E), (0x2020, 0x2022), (0x2026, 0x2026), (0x2030, 0x2030),
    (0x2032, 0x2033), (0x2039, 0x203A), (0x2044, 0x2044), (0x2070, 0x208E), (0x20A0, 0x20BF),
    (0x2116, 0x2116), (0x2122, 0x2122), (0x2126, 0x2126), (0x2150, 0x215E), (0x2212, 0x2212),
    (0x2248, 0x2248), (0x2260, 0x2260), (0x2264, 0x2265), (0xFFFD, 0xFFFD),
]


def build(path):
    options = subset.Options()
    options.layout_features = []
    options.hinting = False
    options.notdef_outline = True
    options.name_IDs = [0, 13, 14]
    font = TTFont(path)
    subsetter = subset.Subsetter(options)
    subsetter.populate(unicodes=[code for first, last in RANGES for code in range(first, last + 1)])
    subsetter.subset(font)
    # Fixed dates, so that running this again gives the same bytes.
    font["head"].modified = font["head"].created
    font.recalcTimestamp = False
    output = io.BytesIO()
    font.save(output)
    data = output.getvalue()
    order = {name: index for index, name in enumerate(font.getGlyphOrder())}
    metrics = font["hmtx"].metrics
    characters = sorted(font.getBestCmap().items())
    head, os2 = font["head"], font["OS/2"]
    return {
        "bytes": len(data),
        "file": base64.b64encode(zlib.compress(data, 9)).decode(),
        "box": [head.xMin, head.yMin, head.xMax, head.yMax],
        "ascent": os2.sTypoAscender,
        "descent": os2.sTypoDescender,
        "capHeight": os2.sCapHeight,
        "missingWidth": metrics[".notdef"][0],
        "characters": " ".join(f"{code:x},{order[name]},{metrics[name][0]}" for code, name in characters),
    }


def write(name, font):
    print(f"export const {name}: FontData = {{")
    for key, value in font.items():
        text = f'"{value}"' if isinstance(value, str) else str(value)
        print(f"  {key}: {text},")
    print("};")


print("// Written by tools/fonts/build_pdf_fonts.py. Do not edit by hand.")
print("// Noto Sans 2.015, reduced to the characters of European languages and Vietnamese.")
print("// Copyright 2022 The Noto Project Authors. SIL Open Font License 1.1, in LICENSE_FONT.txt.")
print('import type { FontData } from "./font.ts";')
print()
write("REGULAR", build(sys.argv[1]))
write("BOLD", build(sys.argv[2]))
