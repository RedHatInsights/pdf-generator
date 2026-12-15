#!/bin/sh
# Fails the image build if a console language cannot render in the PDF.
set -eu

check_font() {
  actual=$(fc-match "sans:lang=$1" family)
  if [ "$actual" != "$2" ]; then
    echo "lang=$1 renders with '$actual', expected '$2'" >&2
    exit 1
  fi
}

check_font ja 'Noto Sans CJK JP'
check_font ko 'Noto Sans CJK KR'
check_font zh-cn 'Noto Sans CJK SC'

# Without locale data, Node silently formats every locale as English.
node -e '
const month = (locale) => new Intl.DateTimeFormat(locale, { month: "long" }).format(0);
const missing = ["fr", "ja", "ko", "zh-CN"].filter((locale) => month(locale) === month("en"));
if (missing.length) {
  console.error(`No locale data for ${missing.join(", ")}`);
  process.exit(1);
}
'
