from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
base = Path(__file__).resolve().parent
out = base.parent / 'out'
assert (out/'index.html').exists()
sql = '\n'.join(p.read_text(encoding='utf8') for p in sorted((base/'migrations').glob('*.sql')))
(out/'schema.sql').write_text(sql, encoding='utf8')
with ZipFile(out/'saza-host.zip','w',ZIP_DEFLATED) as bundle:
    for item in [out/'index.html',out/'icon.svg',*list((out/'_next').rglob('*'))]:
        if item.is_file() and item.suffix!='.map':
            bundle.write(item,'public_html/'+item.relative_to(out).as_posix())
    for item in [base/'public/index.php',base/'public/.htaccess']:
        bundle.write(item,'public_html/'+item.name)
    for item in [*list((base/'src').glob('*.php')),base/'src/contract.json',base/'bin/admin.php',base/'config.example.php']:
        bundle.write(item,item.relative_to(base).as_posix())
with ZipFile(out/'saza-host.zip') as bundle:
    assert bundle.testzip() is None
    print(len(bundle.namelist()),'files;',sql.count('CREATE TABLE'),'tables')
