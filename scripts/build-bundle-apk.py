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
DRIVE_APK = HOME / "workspace/user/files/eas/map-riddle-eas-new.apk"
BUILD_TOOLS = HOME / "workspace/tools/android-sdk/build-tools/35.0.0"
JAVA_HOME = HOME / "workspace/tools/jdk17"
KEYSTORE = ROOT / "android/app/debug.keystore"
SIGNATURE_FILES = {"META-INF/MANIFEST.MF"}


def is_signature(name: str) -> bool:
    return name in SIGNATURE_FILES or (
        name.startswith("META-INF/") and name.rsplit(".", 1)[-1] in ("SF", "RSA", "DSA", "EC")
    )


def disable_updates(axml: bytes) -> bytes:
    """Set expo.modules.updates.ENABLED meta-data boolean to false in AXML."""
    import struct

    data = bytearray(axml)
    # string pool
    assert struct.unpack_from("<H", data, 0)[0] == 0x0003
    pos = struct.unpack_from("<H", data, 2)[0]
    strings = []
    while pos < len(data):
        ctype, hsize, csize = struct.unpack_from("<HHI", data, pos)
        if ctype == 0x0001:  # string pool
            count, _styles, flags, strings_start = struct.unpack_from("<IIII", data, pos + 8)
            offsets = struct.unpack_from(f"<{count}I", data, pos + hsize)
            base = pos + strings_start
            for off in offsets:
                p = base + off
                if flags & 0x100:  # utf-8
                    n = data[p]; p += 1
                    if n & 0x80: p += 1
                    m = data[p]; p += 1
                    if m & 0x80:
                        m = ((m & 0x7f) << 8) | data[p]; p += 1
                    strings.append(data[p:p + m].decode("utf-8", "replace"))
                else:  # utf-16
                    n = struct.unpack_from("<H", data, p)[0]; p += 2
                    if n & 0x8000:
                        n = ((n & 0x7fff) << 16) | struct.unpack_from("<H", data, p)[0]; p += 2
                    strings.append(data[p:p + n * 2].decode("utf-16-le", "replace"))
        elif ctype == 0x0102:  # start element
            name_idx = struct.unpack_from("<I", data, pos + 20)[0]
            if strings and strings[name_idx] == "meta-data":
                attr_start, attr_size, attr_count = struct.unpack_from("<HHH", data, pos + 24)
                attrs = {}
                for i in range(attr_count):
                    a = pos + 16 + attr_start + i * attr_size
                    aname = struct.unpack_from("<I", data, a + 4)[0]
                    raw = struct.unpack_from("<I", data, a + 8)[0]
                    dtype = data[a + 15]
                    ddata = struct.unpack_from("<I", data, a + 16)[0]
                    attrs[strings[aname]] = (a, raw, dtype, ddata)
                name_attr = attrs.get("name")
                if name_attr and name_attr[1] != 0xFFFFFFFF and strings[name_attr[1]] == "expo.modules.updates.ENABLED":
                    a, _raw, dtype, ddata = attrs["value"]
                    assert dtype == 0x12, f"ENABLED not boolean: {dtype:#x}"
                    struct.pack_into("<I", data, a + 16, 0)
                    print(f"OTA disabled (was {ddata})")
                    return bytes(data)
        if csize == 0:
            break
        pos += csize
    raise SystemExit("expo.modules.updates.ENABLED meta-data not found")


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
    # EAS base has expo-updates ENABLED (staging channel); an OTA update
    # for runtimeVersion 2.0.0 could overwrite the swapped bundle, so
    # flip expo.modules.updates.ENABLED to false in the binary manifest.
    with zipfile.ZipFile(args.drive_apk) as src:
        replacements["AndroidManifest.xml"] = disable_updates(src.read("AndroidManifest.xml"))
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
