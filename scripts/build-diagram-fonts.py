import gzip
import hashlib
import io
import sys
from pathlib import Path

from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

inputs = Path(sys.argv[1])
output = Path(sys.argv[2])
output.mkdir(exist_ok=True, parents=True)
sources = {
    "rc": (
        "RobotoCondensed[wght].ttf",
        "dace262afcee68a5276f200d8026c57221735c0118ab5fda8c2c0d3dc409a8d0",
    ),
    "rci": (
        "RobotoCondensed-Italic[wght].ttf",
        "78f643b1923008b00dfc9b371a2ecd4d80a017722925f1a3fac9940be56d1b7d",
    ),
    "sc": (
        "NotoSansSC[wght].ttf",
        "a3041811a78c361b1de50f953c805e0244951c21c5bd412f7232ef0d899af0da",
    ),
}
for source, name, w in [
    ("rc", "DiagramSans", 400),
    ("rc", "DiagramSans", 700),
    ("rci", "DiagramSans", 700),
    ("sc", "NotoSansSC", 400),
    ("sc", "NotoSansSC", 700),
]:
    filename, checksum = sources[source]
    path = inputs / filename
    if hashlib.sha256(path.read_bytes()).hexdigest() != checksum:
        raise ValueError(filename)
    f = TTFont(path, recalcTimestamp=False)
    print(source, f["name"].getDebugName(5))
    instantiateVariableFont(f, {"wght": w}, inplace=True)
    assert "fvar" not in f and f["OS/2"].usWeightClass == w
    style = ("Bold" if w == 700 else "Regular") + ("Italic" if source == "rci" else "")
    key = name + "-" + style
    for record in f["name"].names:
        if record.nameID in [1, 2, 4, 6, 16, 17]:
            record.string = {
                1: name,
                2: style,
                4: name + " " + style,
                6: key,
                16: name,
                17: style,
            }[record.nameID].encode(record.getEncoding())
    f["head"].macStyle = (1 if w == 700 else 0) + (2 if source == "rci" else 0)
    f["OS/2"].fsSelection = (
        (f["OS/2"].fsSelection & ~97)
        | (32 if w == 700 else 64)
        | (1 if source == "rci" else 0)
    )
    out = io.BytesIO()
    f.save(out)
    (output / (key + ".ttf.gzip")).write_bytes(gzip.compress(out.getvalue(), mtime=0))
    f.flavor = "woff2"
    f.save(output / (key + ".woff2"))
    for char in "抗原" if source == "sc" else "CD3εκ²⁺₁′–×":
        assert ord(char) in f.getBestCmap()
