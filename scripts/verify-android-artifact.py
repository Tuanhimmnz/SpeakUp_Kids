import hashlib
import json
from datetime import datetime, timezone
from pathlib import Path
import re
import zipfile
import os
import subprocess
import sys

root = Path(__file__).resolve().parent.parent
config = json.loads((root / 'apps/mobile/app.json').read_text(encoding='utf-8'))['expo']
artifact = root / ('artifacts/android/SpeakUp-Kids-' + config['version'] + '-local-demo.apk')
manifest = root / 'apps/mobile/android/app/build/intermediates/merged_manifests/release/processReleaseManifest/AndroidManifest.xml'
text = manifest.read_text(encoding='utf-8')
assert 'android:allowBackup="false"' in text
assert 'android:usesCleartextTraffic="false"' in text
assert 'android:networkSecurityConfig="@xml/network_security_config"' in text
for permission in ['READ_EXTERNAL_STORAGE', 'WRITE_EXTERNAL_STORAGE', 'SYSTEM_ALERT_WINDOW', 'FOREGROUND_SERVICE_MICROPHONE', 'FOREGROUND_SERVICE_MEDIA_PLAYBACK']:
    assert 'android.permission.' + permission not in text
secrets = []
for line in (root / '.env').read_text(encoding='utf-8-sig').splitlines():
    if '=' not in line or line.lstrip().startswith('#'):
        continue
    key, value = line.split('=', 1)
    if any(term in key for term in ['SECRET', 'PASSWORD', 'ACCESS_KEY']):
        value = value.strip().strip('"').strip("'")
        if len(value) >= 12:
            secrets.append(value.encode('utf-8'))
with zipfile.ZipFile(artifact) as archive:
    names = archive.namelist()
    assert 'assets/index.android.bundle' in names
    bundle = archive.read('assets/index.android.bundle')
    assert not any(value in bundle for value in secrets), 'LOCAL_SECRET_FOUND_IN_BUNDLE'
    assert not any(name.endswith('/.env') or name == '.env' for name in names)
    architectures = sorted({name.split('/')[1] for name in names if name.startswith('lib/') and name.endswith('.so')})
    assert architectures == ['arm64-v8a', 'x86_64']
sha256 = hashlib.sha256(artifact.read_bytes()).hexdigest()
environment = os.environ.copy()
environment.setdefault('JAVA_HOME', 'C:/Program Files/Java/jdk-22')
build_tools = root / '.local/android-sdk/build-tools/36.0.0'
signature = subprocess.run([str(build_tools / 'apksigner.bat'), 'verify', '--verbose', '--print-certs', str(artifact)], env=environment, check=True, capture_output=True, text=True)
assert 'Verified using v2 scheme (APK Signature Scheme v2): true' in signature.stdout
assert 'CN=Android Debug' in signature.stdout
badging = subprocess.run([str(build_tools / 'aapt.exe'), 'dump', 'badging', str(artifact)], check=True, capture_output=True, text=True, encoding='utf-8')
assert "versionName='" + config['version'] + "'" in badging.stdout
assert "versionCode='" + str(config['android']['versionCode']) + "'" in badging.stdout
assert "sdkVersion:'24'" in badging.stdout
assert "targetSdkVersion:'36'" in badging.stdout
result = {
    'at': datetime.now(timezone.utc).isoformat(),
    'status': 'PASS',
    'artifact': str(artifact.relative_to(root)).replace('\\', '/'),
    'bytes': artifact.stat().st_size,
    'sha256': sha256,
    'architectures': architectures,
    'package': 'vn.speakupkids.practice',
    'version': config['version'],
    'minSdk': 24,
    'targetSdk': 36,
    'bundlePresent': True,
    'signing': {'command': 'apksigner verify --verbose --print-certs', 'exitCode': signature.returncode, 'schemeV2': True, 'certificateType': 'Android Debug template key, NOT production release'},
    'badging': {'command': 'aapt dump badging', 'exitCode': badging.returncode, 'versionCode': config['android']['versionCode']},
    'privacyChecks': ['allowBackup=false', 'usesCleartextTraffic=false with loopback-only network config', 'no external storage or background microphone service permission', 'no .env or exact local secret in bundled Hermes bytecode'],
    'limits': ['exact-value scan not a comprehensive secret audit', 'no device or accuracy proof from APK inspection'],
}
if '--write-evidence' in sys.argv:
    (root / 'docs/evidence/android-build.json').write_text(json.dumps(result, indent=2), encoding='utf-8')
    (root / ('docs/evidence/android-signature-v' + config['version'].replace('.', '') + '.json')).write_text(json.dumps(result, indent=2), encoding='utf-8')
    checksums = [hashlib.sha256(candidate.read_bytes()).hexdigest() + '  ' + candidate.name for candidate in sorted(artifact.parent.glob('SpeakUp-Kids-*-local-demo.apk'))]
    (artifact.parent / 'SHA256SUMS.txt').write_text('\n'.join(checksums) + '\n', encoding='ascii')
else:
    cache_dir = root / '.cache'
    cache_dir.mkdir(parents=True, exist_ok=True)
    (cache_dir / 'android-build-latest.json').write_text(json.dumps(result, indent=2), encoding='utf-8')
print('Android artifact verification PASS: ' + sha256)
