# Stable Android APK signing

The release workflow uses one persistent Android signing key. Keep the keystore and its passwords backed up securely. Do not regenerate the key after publishing the first APK signed with it.

## Required GitHub Actions repository secrets

Open the repository Settings, then Secrets and variables, then Actions. Add these repository secrets:

- `ANDROID_KEYSTORE_BASE64`: the complete contents of the private `ANDROID_KEYSTORE_BASE64.txt` file.
- `ANDROID_KEYSTORE_PASSWORD`: the keystore password.
- `ANDROID_KEY_ALIAS`: `myanmarbee`.
- `ANDROID_KEY_PASSWORD`: the key password.

After all four secrets exist, the workflow automatically builds and verifies a signed release APK. If any secret is missing, it builds a debug APK only.

## Critical backup rule

Keep at least two offline copies of `myanmar-bee-release.jks` and the passwords. Losing the keystore means future APK updates cannot be installed over copies signed with this key. Never put signing files or passwords in the Git repository, source code, screenshots, or public messages.
