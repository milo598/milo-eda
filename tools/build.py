"""Create a reproducible, manual-pairing EasyEDA extension from an explicit file list."""
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED
import json

ROOT = Path(__file__).resolve().parents[1]
EXT = ROOT/'extension'
OUT = ROOT/'install'
OUT.mkdir(exist_ok=True)
meta = json.loads((EXT/'extension.json').read_text('utf-8'))
html = (EXT/'iframe/index.html').read_text('utf-8')
style = (EXT/'iframe/review.css').read_text('utf-8')
html = html.replace('<link rel="stylesheet" href="./review.css">', '<style>\n'+style+'</style>')
for name in ('chat.js','board.js','review.js'):
    s = (EXT/'iframe'/name).read_text('utf-8')
    if name == 'chat.js':
        assert "const panelKey = '';" in s
        s = (EXT/'iframe/drawing.js').read_text('utf-8') + '\n' + s
    assert '</script' not in s.lower()
    tag = '<script src="./'+name+'"></script>'
    assert html.count(tag) == 1
    html = html.replace(tag, '<script>\n'+s+'\n</script>')
path = OUT/('milo-eda_v'+meta['version']+'.eext')
with ZipFile(path,'w') as z:
    for entry in ('extension.json','dist/index.js','iframe/index.html'):
        source = html if entry.endswith('.html') else (EXT/entry).read_text('utf-8')
        item = ZipInfo(entry, (2026,12,13,0,0,0))
        item.create_system = 3
        item.external_attr = 0o100644 << 16
        z.writestr(item, source.encode('utf-8'), compress_type=ZIP_DEFLATED)
print(path.name)
