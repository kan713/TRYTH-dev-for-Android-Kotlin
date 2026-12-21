#!/usr/bin/env python3
"""Build a bundle-replacement APK from the Drive APK.

Copies the Drive APK, drops non-arm64 native libraries and the old
signature, replaces assets/index.android.bundle (Hermes bytecode from
`expo export`) and assets/app.config, then zipaligns and signs with the
project debug keystore. The manifest (versionCode 1 / versionName 1.0.0)
and native resources stay as in the Drive APK; see V271_README.md.

Usage:
  MR_STUB_NATIVE=1 EXPO_PUBLIC_API_BASE_URL=<url> \
    npx expo export --platform android --output-dir /tmp/export
  npx expo config --json > /tmp/config.json
  python3 scripts/build-bundle-apk.py \
    --bundle /tmp/export/_expo/static/js/android/*.hbc \
    --config /tmp/config.json --api-url <url> \
    --out dist/map-riddle-v2.7.1-arm64.apk
"""
import argparse
import json
import os
import pathlib
import subprocess
import sys
import zipfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
HOME = pathlib.Path.home()
DRIVE_APK = HOME / "workspace/user/files/drive-download/map-riddle-drive.apk"
BUILD_TOOLS = HOME / "workspace/tools/android-sdk/build-tools/35.0.0"
JAVA_HOME = HOME / "workspace/tools/jdk17"
KEYSTORE = ROOT / "android/app/debug.keystore"
SIGNATURE_FILES = {"META-INF/MANIFEST.MF"}


def is_signature(name: str) -> bool:
    return name in SIGNATURE_FILES or (
        name.startswith("META-INF/") and name.rsplit(".", 1)[-1] in ("SF", "RSA", "DSA", "EC")
    )


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--bundle", required=True)
    parser.add_argument("--config", required=True, help="expo config --json output")
    parser.add_argument("--api-url", required=True, help="extra.apiBaseUrl for app.config")
    parser.add_argument("--out", required=True)
    parser.add_argument("--drive-apk", default=str(DRIVE_APK))
    args = parser.parse_args()

    bundle = pathlib.Path(args.bundle).read_bytes()
    if bundle[:4] != b"\xc6\x1f\xbc\x03":
        print("bundle is not Hermes bytecode", file=sys.stderr)
        return 1
    config = json.loads(pathlib.Path(args.config).read_text())
    config.setdefault("extra", {})["apiBaseUrl"] = args.api_url
    app_config = json.dumps(config, ensure_ascii=False, separators=(",", ":")).encode()

    out = pathlib.Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    unsigned = out.with_suffix(".unsigned.apk")
    aligned = out.with_suffix(".aligned.apk")

    replacements = {
        "assets/index.android.bundle": bundle,
        "assets/app.config": app_config,
    }
    with zipfile.ZipFile(args.drive_apk) as src, zipfile.ZipFile(unsigned, "w") as dst:
        for info in src.infolist():
            name = info.filename
            if is_signature(name):
                continue
            if name.startswith("lib/") and not name.startswith("lib/arm64-v8a/"):
                continue
            data = replacements.pop(name, None)
            if data is None:
                data = src.read(name)
            new_info = zipfile.ZipInfo(name, date_time=info.date_time)
            new_info.compress_type = info.compress_type
            new_info.external_attr = info.external_attr
            dst.writestr(new_info, data)
    if replacements:
        print(f"missing entries in Drive APK: {sorted(replacements)}", file=sys.stderr)
        return 1

    env = dict(os.environ, JAVA_HOME=str(JAVA_HOME),
               PATH=f"{JAVA_HOME}/bin:{os.environ['PATH']}")
    subprocess.run([str(BUILD_TOOLS / "zipalign"), "-f", "-p", "4",
                    str(unsigned), str(aligned)], check=True, env=env)
    subprocess.run([str(BUILD_TOOLS / "apksigner"), "sign",
                    "--ks", str(KEYSTORE),
                    "--ks-pass", "pass:android",
                    "--key-pass", "pass:android",
                    "--ks-key-alias", "androiddebugkey",
                    "--v4-signing-enabled", "false",
                    "--out", str(out), str(aligned)], check=True, env=env)
    unsigned.unlink()
    aligned.unlink()
    print(f"wrote {out} ({out.stat().st_size} bytes)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
