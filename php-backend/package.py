"""Package a clean PHP-mode static export. Never copy the working tree or local config."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
import hashlib

base = Path(__file__).resolve().parent
root = base.parent
out = root / 'out'
if not all((out / name).is_file() for name in ['index.html','reset-password.html','icon.svg']):
    raise SystemExit('Build a clean SAZACRM_STATIC_EXPORT=1 export first')
files = {}
for item in sorted(out.rglob('*')):
    rel = item.relative_to(out)
    if not item.is_file() or item.is_symlink() or item.suffix == '.map':
        continue
    if (rel.parts[0] in ['_next','_not-found','_global-error','reset-password'] or len(rel.parts)==1) and item.suffix in {'.html','.txt','.js','.css','.woff2','.woff','.svg','.json','.ico','.ttf'}:
        files['public_html/'+rel.as_posix()] = item.read_bytes()
if not any(b'/api/auth/login' in v for k,v in files.items() if k.endswith('.js')):
    raise SystemExit('Missing PHP login client')
files['public_html/.htaccess'] = (base/'public/.htaccess').read_bytes()
files['public_html/index.php'] = b"<?php\ndeclare(strict_types=1);\nrequire dirname(__DIR__).'/crm-private/public/index.php';\n"
for item in [base/'public/index.php',base/'config.example.php',base/'src/contract.json',*sorted((base/'src').glob('*.php')),base/'bin/admin.php',base/'bin/issue-reset.php']:
    files['crm-private/'+item.relative_to(base).as_posix()] = item.read_bytes()
for name in ['DEPLOYMENT.md','DATABASE-GUIDE.md','ROLLBACK.md','RELEASE-NOTES.md']:
    files[name]=(root/name).read_bytes()
files['checks/diagnose.sql'] = (base/'checks/diagnose.sql').read_bytes()
with ZipFile(root/'hosting-package.zip','x',ZIP_DEFLATED) as z:
    for key,data in files.items(): z.writestr(key,data)
    z.writestr('MANIFEST.sha256',''.join(f'{hashlib.sha256(v).hexdigest()}  {k}\n' for k,v in files.items()))
