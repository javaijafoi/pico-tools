#!/usr/bin/env bash
# Copia as bibliotecas de node_modules para public/vendor e as fontes para public/fonts.
set -e
V=public/vendor; mkdir -p $V public/fonts
cp node_modules/pdf-lib/dist/pdf-lib.min.js $V/
cp node_modules/jszip/dist/jszip.min.js $V/
cp node_modules/qrcode-generator/dist/qrcode.mjs $V/
cp node_modules/pdfjs-dist/build/pdf.min.mjs node_modules/pdfjs-dist/build/pdf.worker.min.mjs $V/
F=node_modules/@fontsource
cp $F/press-start-2p/files/press-start-2p-latin-400-normal.woff2 public/fonts/ps2p.woff2
cp $F/press-start-2p/files/press-start-2p-latin-ext-400-normal.woff2 public/fonts/ps2p-ext.woff2
# Atkinson Hyperlegible Next (atkinson-400/700.woff2) fica versionada em public/fonts.
cp node_modules/@ffmpeg/ffmpeg/dist/umd/ffmpeg.js node_modules/@ffmpeg/ffmpeg/dist/umd/814.ffmpeg.js $V/
# mupdf (public/vendor/mupdf/: mupdf.js, mupdf-wasm.js, mupdf-wasm.wasm) fica versionado no repositório
# (AGPL, build WASM do pacote npm "mupdf"); é carregado só quando o PDF é cifrado (Dividir PDF).
