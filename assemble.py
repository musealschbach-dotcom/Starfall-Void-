#!/usr/bin/env python3
"""Assemble Starfall Void into one offline dist/index.html.

Concatenates, in load order:
  src/template.html + src/style.css
  + src/data.js + src/sim.js + src/ai.js + src/render.js + src/ui.js
Any referenced local asset (assets/... or src/assets/...) is inlined as a
base64 data URI so the APK needs no other files and zero permissions.

Template conventions (any one works):
  * placeholders: <!--STYLE--> / {{STYLE}} and <!--SCRIPTS--> / {{SCRIPTS}}
  * <link ... href="style.css"> and <script src="data.js"></script> tags
    (replaced in place; script order in the template is ignored, the
    canonical data->sim->ai->render->ui order above always wins)
  * neither: style is injected before </head>, scripts before </body>

Usage:
  python3 assemble.py                 # strict: fail if any src file missing
  python3 assemble.py --allow-missing # placeholder-test mode (stubs + warning)
  python3 assemble.py --check         # also node --check each JS module
  python3 assemble.py --out PATH --src DIR
"""
import argparse
import base64
import hashlib
import mimetypes
import os
import re
import subprocess
import sys

ROOT = os.path.dirname(os.path.abspath(__file__))
JS_ORDER = ["data.js", "sim.js", "ai.js", "render.js", "ui.js"]

FALLBACK_TEMPLATE = """<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, user-scalable=no">
<title>Starfall Void</title><!--STYLE--></head>
<body><!--SCRIPTS--></body></html>
"""

ASSET_REF = re.compile(
    r"""(?P<q>['"(=])(?P<path>(?:\./)?(?:src/)?assets/[A-Za-z0-9_./-]+?\."""
    r"""(?:png|jpe?g|webp|gif|svg|mp3|ogg|wav|woff2?))(?P<e>['")])""",
    re.IGNORECASE,
)


def read(path, allow_missing, stub, missing):
    if os.path.isfile(path):
        with open(path, encoding="utf-8") as fh:
            return fh.read()
    missing.append(path)
    if not allow_missing:
        return ""
    return stub


def inline_assets(text, root, src_dir, inlined, missing_assets):
    """Replace quoted assets/... references with base64 data URIs."""

    def repl(m):
        rel = m.group("path").lstrip("./")
        candidates = [
            os.path.join(root, rel),
            os.path.join(src_dir, rel),
            os.path.join(root, rel[len("src/"):]) if rel.startswith("src/") else "",
            os.path.join(src_dir, os.path.basename(rel)),
        ]
        for cand in candidates:
            if cand and os.path.isfile(cand):
                mime = mimetypes.guess_type(cand)[0] or "application/octet-stream"
                with open(cand, "rb") as fh:
                    b64 = base64.b64encode(fh.read()).decode("ascii")
                inlined.append((rel, os.path.getsize(cand)))
                return "%sdata:%s;base64,%s%s" % (m.group("q"), mime, b64, m.group("e"))
        missing_assets.append(rel)
        return m.group(0)

    return ASSET_REF.sub(repl, text)


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--src", default=os.path.join(ROOT, "src"))
    ap.add_argument("--out", default=os.path.join(ROOT, "dist", "index.html"))
    ap.add_argument("--allow-missing", action="store_true",
                    help="stub missing src files (pipeline test only)")
    ap.add_argument("--check", action="store_true",
                    help="node --check each present JS module first")
    args = ap.parse_args()
    src = os.path.abspath(args.src)
    missing, inlined, missing_assets = [], [], []

    template = read(os.path.join(src, "template.html"), args.allow_missing,
                    FALLBACK_TEMPLATE, missing)
    css = read(os.path.join(src, "style.css"), args.allow_missing,
               "/* placeholder style */ body{background:#0b1026;color:#cfe}", missing)
    modules = []
    for name in JS_ORDER:
        code = read(os.path.join(src, name), args.allow_missing,
                    "/* placeholder %s */" % name, missing)
        modules.append((name, code))

    if missing and not args.allow_missing:
        sys.stderr.write("assemble: missing required src file(s):\n")
        for p in missing:
            sys.stderr.write("  %s\n" % p)
        sys.stderr.write("Re-run with --allow-missing only for a pipeline test.\n")
        return 1
    for p in missing:
        sys.stderr.write("assemble: WARNING stubbing missing %s\n" % p)

    if args.check:
        for name, _ in modules:
            path = os.path.join(src, name)
            if os.path.isfile(path):
                r = subprocess.run(["node", "--check", path],
                                   capture_output=True, text=True)
                if r.returncode != 0:
                    sys.stderr.write("node --check failed: %s\n%s" % (path, r.stderr))
                    return 1
        print("node --check: all present modules OK")

    # Inline assets in css/js/template before wrapping (data URIs contain no
    # </script> sequence, so escaping afterwards stays safe).
    css = inline_assets(css, ROOT, src, inlined, missing_assets)
    modules = [(n, inline_assets(c, ROOT, src, inlined, missing_assets))
               for n, c in modules]
    template = inline_assets(template, ROOT, src, inlined, missing_assets)
    for rel in sorted(set(missing_assets)):
        sys.stderr.write("assemble: WARNING referenced asset not found: %s\n" % rel)

    style_block = "<style>\n%s\n</style>" % css.replace("</style", "<\\/style")
    script_block = "\n".join(
        '<script>\n/* ==== src/%s ==== */\n%s\n</script>'
        % (name, code.replace("</script", "<\\/script"))
        for name, code in modules
    )

    html = template
    # 1) Explicit placeholders.
    placed_style = placed_scripts = False
    for token in ("<!--STYLES-->", "<!--STYLE-->", "{{STYLE}}", "/*__STYLE__*/"):
        if token in html:
            html = html.replace(token, style_block, 1)
            placed_style = True
            break
    for token in ("<!--SCRIPTS-->", "{{SCRIPTS}}", "/*__SCRIPTS__*/"):
        if token in html:
            html = html.replace(token, script_block, 1)
            placed_scripts = True
            break
    # 2) Existing link/script tags pointing at the src files.
    if not placed_style:
        html, n = re.subn(r'<link[^>]*href=["\'][^"\']*style\.css["\'][^>]*>',
                          lambda m: style_block, html, count=1)
        placed_style = n > 0
    # Drop every src-module script tag; re-insert the canonical block where
    # the first one stood (or before </body>).
    tag = re.compile(r'<script[^>]*src=["\'][^"\']*(?:%s)["\'][^>]*>\s*</script>'
                     % "|".join(re.escape(n) for n in JS_ORDER))
    if not placed_scripts:
        m = tag.search(html)
        if m:
            html = html[:m.start()] + script_block + html[m.end():]
            placed_scripts = True
    html = tag.sub("", html)  # any leftovers (duplicates / placeholder case)
    # 3) Fallback injection points.
    if not placed_style:
        if "</head>" in html:
            html = html.replace("</head>", style_block + "\n</head>", 1)
        else:
            html = style_block + "\n" + html
    if not placed_scripts:
        if "</body>" in html:
            html = html.replace("</body>", script_block + "\n</body>", 1)
        else:
            html = html + "\n" + script_block + "\n"

    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    with open(args.out, "w", encoding="utf-8") as fh:
        fh.write(html)
    size = os.path.getsize(args.out)
    digest = hashlib.sha256(html.encode("utf-8")).hexdigest()
    print("assembled %s" % args.out)
    print("  template=%dB css=%dB js=%s" % (
        len(template), len(css),
        " ".join("%s:%dB" % (n, len(c)) for n, c in modules)))
    for rel, nbytes in inlined:
        print("  inlined asset %s (%dB)" % (rel, nbytes))
    print("  total=%dB sha256=%s" % (size, digest))
    if missing:
        print("  NOTE: placeholder build, %d src file(s) stubbed" % len(missing))
    return 0


if __name__ == "__main__":
    sys.exit(main())
