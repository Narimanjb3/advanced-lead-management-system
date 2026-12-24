"""Build a traceable shared-hosting package from a static PHP-mode export."""

from argparse import ArgumentParser
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo
import hashlib
import json
import re
import subprocess


BASE = Path(__file__).resolve().parent
ROOT = BASE.parent


def build(output: Path, version: str, source_commit: str, allow_dirty_candidate: bool = False) -> Path:
    output = output.expanduser().resolve()
    if output.exists():
        raise SystemExit(f"Refusing to overwrite existing package: {output}")
    if not output.parent.is_dir():
        raise SystemExit(f"Output directory does not exist: {output.parent}")
    if not re.fullmatch(r"v?\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?", version):
        raise SystemExit("Version must be a semantic version, for example v0.1.0-alpha.9")
    if not re.fullmatch(r"[0-9a-f]{40}|[0-9a-f]{64}", source_commit):
        raise SystemExit("source_commit must be a full lowercase Git commit hash")

    try:
        current_commit = subprocess.run(
            ["git", "rev-parse", "HEAD"], cwd=ROOT, check=True, capture_output=True, text=True
        ).stdout.strip()
        dirty = subprocess.run(
            ["git", "status", "--porcelain", "--untracked-files=all"],
            cwd=ROOT,
            check=True,
            capture_output=True,
            text=True,
        ).stdout
    except (OSError, subprocess.CalledProcessError) as error:
        raise SystemExit("A working Git checkout is required to build a traceable release") from error
    if current_commit != source_commit:
        raise SystemExit(f"Requested source commit {source_commit} does not match checkout {current_commit}")
    if dirty.strip() and not allow_dirty_candidate:
        raise SystemExit("Refusing to package a dirty Git checkout; commit or remove intended changes first")

    export = ROOT / "out"
    required = ["index.html", "reset-password.html", "icon.svg"]
    if not all((export / name).is_file() for name in required):
        raise SystemExit("Build a clean SAZACRM_STATIC_EXPORT=1 export first")
    required_samples = [
        "samples/sample-leads.csv",
        "samples/integrated-lead-followup-sample.csv",
    ]
    if not all((export / name).is_file() for name in required_samples):
        raise SystemExit("Static export is missing a required CSV sample")

    files: dict[str, bytes] = {}
    for item in sorted(export.rglob("*")):
        relative = item.relative_to(export)
        if not item.is_file() or item.is_symlink() or item.suffix == ".map":
            continue
        if (
            relative.parts[0] in {"_next", "_not-found", "_global-error", "reset-password", "samples"}
            or len(relative.parts) == 1
        ) and item.suffix.lower() in {
            ".avif", ".css", ".csv", ".gif", ".html", ".ico", ".jpeg", ".jpg",
            ".js", ".json", ".png", ".svg", ".ttf", ".txt", ".webp", ".woff", ".woff2",
        }:
            files[f"public_html/{relative.as_posix()}"] = item.read_bytes()

    if not any(b"/api/auth/login" in data for name, data in files.items() if name.endswith(".js")):
        raise SystemExit("Missing PHP login client in static export")

    files["public_html/.htaccess"] = (BASE / "public/.htaccess").read_bytes()
    files["public_html/index.php"] = (
        b"<?php\ndeclare(strict_types=1);\nrequire dirname(__DIR__).'/crm-private/public/index.php';\n"
    )
    backend_files = [
        BASE / "public/index.php",
        BASE / "config.example.php",
        BASE / "src/contract.json",
        *sorted((BASE / "src").glob("*.php")),
        BASE / "bin/admin.php",
        BASE / "bin/issue-reset.php",
    ]
    for item in backend_files:
        if not item.is_file() or item.is_symlink():
            raise SystemExit(f"Required backend file is missing or unsafe: {item.name}")
        files[f"crm-private/{item.relative_to(BASE).as_posix()}"] = item.read_bytes()

    for name in ["DEPLOYMENT.md", "DATABASE-GUIDE.md", "ROLLBACK.md", "RELEASE-NOTES.md"]:
        files[name] = (ROOT / name).read_bytes()
    files["docs/RELEASE-PROCESS.md"] = (ROOT / "docs/RELEASE-PROCESS.md").read_bytes()
    files["docs/UIUX-INTEGRATION-STATUS.md"] = (ROOT / "docs/UIUX-INTEGRATION-STATUS.md").read_bytes()
    files["docs/CRM-FOLLOWUP-SMS-INTEGRATION.md"] = (ROOT / "docs/CRM-FOLLOWUP-SMS-INTEGRATION.md").read_bytes()
    release_label = version.removeprefix("v")
    alpha_match = re.search(r"-alpha\.(\d+)$", release_label, re.IGNORECASE)
    candidate_name = (
        f"CRM-ALPHA{alpha_match.group(1)}-CANDIDATE.md"
        if alpha_match
        else "CRM-CANDIDATE.md"
    )
    candidate_doc = ROOT / "docs" / candidate_name
    if not candidate_doc.is_file():
        raise SystemExit(f"Release candidate documentation is missing: {candidate_doc.name}")
    files[f"docs/{candidate_doc.name}"] = candidate_doc.read_bytes()
    files["docs/PHONE-SMS-UPDATE.md"] = (ROOT / "docs/PHONE-SMS-UPDATE.md").read_bytes()
    files["checks/diagnose.sql"] = (BASE / "checks/diagnose.sql").read_bytes()

    source_snapshot = hashlib.sha256()
    for name, data in sorted(files.items()):
        source_snapshot.update(name.encode("utf-8"))
        source_snapshot.update(b"\0")
        source_snapshot.update(hashlib.sha256(data).hexdigest().encode("ascii"))
        source_snapshot.update(b"\n")
    metadata = {
        "application": "SAZA CRM",
        "version": version.removeprefix("v"),
        "source_commit": source_commit,
        "source_state": "local-uncommitted-candidate" if dirty.strip() else "clean-commit",
        "source_snapshot_sha256": source_snapshot.hexdigest(),
        "package_type": "shared-hosting-php",
        "database_migrations_included": False,
        "build_mode": "SAZACRM_STATIC_EXPORT=1",
    }
    files["RELEASE-METADATA.json"] = (json.dumps(metadata, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
    manifest = "".join(
        f"{hashlib.sha256(data).hexdigest()}  {name}\n" for name, data in sorted(files.items())
    ).encode("utf-8")

    try:
        with ZipFile(output, "x", ZIP_DEFLATED) as archive:
            for name, data in sorted(files.items()):
                entry = ZipInfo(name, date_time=(1980, 1, 1, 0, 0, 0))
                entry.compress_type = ZIP_DEFLATED
                entry.external_attr = 0o100644 << 16
                archive.writestr(entry, data)
            manifest_entry = ZipInfo("MANIFEST.sha256", date_time=(1980, 1, 1, 0, 0, 0))
            manifest_entry.compress_type = ZIP_DEFLATED
            manifest_entry.external_attr = 0o100644 << 16
            archive.writestr(manifest_entry, manifest)
    except FileExistsError as error:
        raise SystemExit(f"Refusing to overwrite existing package: {output}") from error
    return output


def main() -> None:
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=ROOT / "hosting-package.zip")
    parser.add_argument("--version", required=True)
    parser.add_argument("--source-commit", required=True)
    parser.add_argument("--allow-dirty-candidate", action="store_true", help="Package the current working tree as an explicitly uncommitted candidate")
    args = parser.parse_args()
    print(build(args.output, args.version, args.source_commit, args.allow_dirty_candidate))


if __name__ == "__main__":
    main()
