#!/usr/bin/env python3
"""依存なし（Kotlin stdlibのみ）手動ビルド: aapt2 -> kotlinc -> d8 -> zipalign -> apksigner"""
import pathlib, subprocess, shutil, sys, os, zipfile

BASE = pathlib.Path(__file__).parent
ROOT = BASE.parent
HOME = pathlib.Path.home()
SDK = HOME / 'workspace/tools/android-sdk'
BT = SDK / 'build-tools/35.0.0'
ANDROID_JAR = SDK / 'platforms/android-35/android.jar'
JAVA_HOME = HOME / 'workspace/tools/jdk17'
KOTLINC = HOME / 'workspace/tools/kotlinc'
STDLIB = KOTLINC / 'lib/kotlin-stdlib.jar'
ENV = dict(os.environ, JAVA_HOME=str(JAVA_HOME),
           PATH=f"{JAVA_HOME}/bin:{KOTLINC}/bin:{os.environ['PATH']}", LANG='C.UTF-8')
VERSION_CODE = 31
VERSION_NAME = '2.7.0.1-testing'

def run(cmd):
    print('+', ' '.join(str(c) for c in cmd)[:220])
    r = subprocess.run(cmd, env=ENV, capture_output=True, text=True)
    if r.stdout: print(r.stdout[-3000:])
    if r.returncode != 0:
        print(r.stderr[-8000:]); raise SystemExit(f'FAILED: {cmd[0]}')
    return r

def build(variant):
    work = BASE / f'work-{variant}'
    if work.exists(): shutil.rmtree(work)
    work.mkdir(parents=True)
    # resources
    res_zip = work / 'res.zip'
    run([str(BT/'aapt2'), 'compile', '--dir', str(ROOT/'app/src/main/res'), '-o', str(res_zip)])
    gen = work / 'gen'; gen.mkdir()
    unsigned = work / 'app-unsigned.apk'
    # 手動aapt2用にpackage属性を足したmanifestを生成（Gradle用ソースはnamespace方式のまま）
    manifest_text = (ROOT/'app/src/main/AndroidManifest.xml').read_text()
    manifest_text = manifest_text.replace(
        '<manifest xmlns:android="http://schemas.android.com/apk/res/android">',
        '<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="com.mapriddle.android.testing">')
    manifest = work / 'AndroidManifest.xml'
    manifest.write_text(manifest_text)
    run([str(BT/'aapt2'), 'link', '-o', str(unsigned),
         '-I', str(ANDROID_JAR), '--manifest', str(manifest),
         '--java', str(gen), '--min-sdk-version', '26', '--target-sdk-version', '35',
         '--version-code', str(VERSION_CODE), '--version-name', VERSION_NAME,
         '--custom-package', 'com.mapriddle.app', str(res_zip)])
    api_url = ('https://stage-map-riddle.zyuuuukak1n.dev/' if variant == 'debug'
               else 'https://map-riddle.zyuuuukak1n.dev/')
    bc_dir = gen / 'com/mapriddle/app'; bc_dir.mkdir(parents=True, exist_ok=True)
    (bc_dir/'BuildConfig.java').write_text(f'''package com.mapriddle.app;
public final class BuildConfig {{
  public static final boolean DEBUG = {str(variant=='debug').lower()};
  public static final String APPLICATION_ID = "com.mapriddle.android.testing";
  public static final String BUILD_TYPE = "{variant}";
  public static final int VERSION_CODE = {VERSION_CODE};
  public static final String VERSION_NAME = "{VERSION_NAME}";
  public static final String API_BASE_URL = "{api_url}";
}}
''')
    classes = work / 'classes'; classes.mkdir()
    sources = sorted(str(p) for p in (ROOT/'app/src/main/java').rglob('*.kt'))
    java_sources = sorted(str(p) for p in gen.rglob('*.java'))
    cp = f'{ANDROID_JAR}:{STDLIB}'
    run(['kotlinc', '-cp', cp, '-d', str(classes), '-jvm-target', '17',
         '-no-stdlib', '-no-reflect'] + sources + java_sources)
    run([str(JAVA_HOME/'bin/javac'), '-cp', cp + ':' + str(classes),
         '-d', str(classes)] + java_sources)
    app_jar = work / 'app-classes.jar'
    run([str(JAVA_HOME/'bin/jar'), 'cf', str(app_jar), '-C', str(classes), '.'])
    dex = work / 'dex'; dex.mkdir()
    run([str(BT/'d8'), '--lib', str(ANDROID_JAR), '--min-api', '26',
         '--output', str(dex), str(app_jar), str(STDLIB)])
    with zipfile.ZipFile(unsigned, 'a', zipfile.ZIP_DEFLATED) as z:
        for dfile in sorted(dex.glob('*.dex')):
            z.write(dfile, dfile.name)
    aligned = work / 'app-aligned.apk'
    run([str(BT/'zipalign'), '-f', '4', str(unsigned), str(aligned)])
    dist = ROOT / 'dist'; dist.mkdir(exist_ok=True)
    out_apk = dist / 'map-riddle-native-testing-v2.7.0.1.apk'
    run([str(BT/'apksigner'), 'sign', '--ks', str(BASE/'debug.keystore'),
         '--ks-pass', 'pass:android', '--key-pass', 'pass:android',
         '--out', str(out_apk), str(aligned)])
    run([str(BT/'apksigner'), 'verify', '--print-certs', str(out_apk)])
    run([str(BT/'aapt2'), 'dump', 'badging', str(out_apk)])
    print('APK', out_apk, out_apk.stat().st_size)
    return out_apk

if __name__ == '__main__':
    build(sys.argv[1] if len(sys.argv) > 1 else 'debug')
