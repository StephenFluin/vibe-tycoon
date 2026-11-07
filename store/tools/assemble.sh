#!/usr/bin/env bash
# Copies the rendered screenshots and composed art into the repo's store/ folder with store-ready names.
set -euo pipefail
SRC=$(cd "$(dirname "$0")" && pwd)
DEST=${1:?dest dir}
rm -rf "$DEST"
mkdir -p "$DEST"/steam/screenshots "$DEST"/ios/screenshots/iphone-6.7 "$DEST"/ios/screenshots/ipad-12.9 \
         "$DEST"/android/screenshots/phone "$DEST"/android/screenshots/tablet-10 "$DEST"/press

# composed art
cp "$SRC"/art/steam/*.png "$DEST"/steam/
cp "$SRC"/art/ios/app_icon_1024x1024.png "$DEST"/ios/
cp "$SRC"/art/android/icon_512x512.png "$SRC"/art/android/feature_graphic_1024x500.png "$DEST"/android/
cp "$SRC"/art/press/key_art_1920x1080.png "$DEST"/press/
# Steam wants the community icon as JPG and the client icon as a 32×32 ICO
convert "$DEST"/steam/community_icon_184x184.png -quality 92 "$DEST"/steam/community_icon_184x184.jpg
rm "$DEST"/steam/community_icon_184x184.png
convert "$DEST"/steam/client_icon_256.png -define icon:auto-resize=256,128,64,48,32,16 "$DEST"/steam/client_icon.ico
rm "$DEST"/steam/client_icon_256.png

# screenshots: PNG straight from the renderer (Steam ≥1920×1080; Apple/Google accept PNG)
n=0; for f in "$SRC"/shots/steam/*.png; do n=$((n+1)); b=$(basename "$f"); cp "$f" "$DEST/steam/screenshots/$(printf %02d $n)-${b#*-}"; done
n=0; for f in "$SRC"/shots/iphone/*.png; do n=$((n+1)); b=$(basename "$f"); cp "$f" "$DEST/ios/screenshots/iphone-6.7/$(printf %02d $n)-${b#*-}"; done
n=0; for f in "$SRC"/shots/ipad/*.png; do n=$((n+1)); b=$(basename "$f"); cp "$f" "$DEST/ios/screenshots/ipad-12.9/$(printf %02d $n)-${b#*-}"; done
n=0; for f in "$SRC"/shots/android/*.png; do n=$((n+1)); b=$(basename "$f"); cp "$f" "$DEST/android/screenshots/phone/$(printf %02d $n)-${b#*-}"; done
n=0; for f in "$SRC"/shots/android_tablet/*.png; do n=$((n+1)); b=$(basename "$f"); cp "$f" "$DEST/android/screenshots/tablet-10/$(printf %02d $n)-${b#*-}"; done

# keep the repo light: screenshots as high-quality JPEGs (the stores accept both), icons and logo stay PNG
find "$DEST" -path '*/screenshots/*.png' | while read -r f; do convert "$f" -quality 90 "${f%.png}.jpg" && rm "$f"; done
for f in "$DEST"/steam/page_background_1438x810.png "$DEST"/steam/hero_capsule_3840x1240.png "$DEST"/press/key_art_1920x1080.png; do
  convert "$f" -quality 92 "${f%.png}.jpg" && rm "$f"
done

du -sh "$DEST"; find "$DEST" -type f | sort | while read -r f; do echo "$(identify -format '%wx%h' "$f" 2>/dev/null)  ${f#$DEST/}"; done
