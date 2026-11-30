#!/usr/bin/env bash
#
# Instala o app macOS construído em /Applications e limpa as permissões antes.
#
# Builds assinados ad-hoc (sem Developer ID) mudam o CDHash a cada rebuild, e o
# macOS amarra cada autorização de privacidade à assinatura do binário. Sem o
# reset, a permissão antiga continua aparecendo como concedida mas não vale para
# o build novo, e a captura de tela/áudio do sistema falha.
#
# Uso:
#   scripts/install-mac.sh              instala o build existente em release/
#   scripts/install-mac.sh --build      constrói (dist:mac) e depois instala
#   scripts/install-mac.sh --no-open    instala sem abrir o app no final
#
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

BUILD=0
OPEN_APP=1

for argument in "$@"; do
  case "$argument" in
    --build) BUILD=1 ;;
    --no-open) OPEN_APP=0 ;;
    -h|--help) awk 'NR == 1 { next } /^#/ { sub(/^# ?/, ""); print; next } { exit }' "${BASH_SOURCE[0]}"; exit 0 ;;
    *) echo "Opção desconhecida: $argument" >&2; exit 2 ;;
  esac
done

step() { printf '\n\033[1m▸ %s\033[0m\n' "$1"; }
info() { printf '  %s\n' "$1"; }
fail() { printf '\n\033[31m✗ %s\033[0m\n' "$1" >&2; exit 1; }

read_build_field() {
  node -e "
    const build = require('./package.json').build || {};
    const value = '$1'.split('.').reduce((acc, key) => (acc || {})[key], build);
    process.stdout.write(value == null ? '' : String(value));
  "
}

APP_NAME="$(read_build_field productName)"
BUNDLE_ID="$(read_build_field appId)"
OUTPUT_DIR="$(read_build_field directories.output)"

[ -n "$APP_NAME" ] || fail "productName não encontrado em package.json (build.productName)."
[ -n "$BUNDLE_ID" ] || fail "appId não encontrado em package.json (build.appId)."
OUTPUT_DIR="${OUTPUT_DIR:-release}"

info "App:       $APP_NAME"
info "Bundle ID: $BUNDLE_ID"

if [ "$BUILD" = 1 ]; then
  step "Construindo ($(uname -m))"
  if [ "$(uname -m)" = "arm64" ]; then
    npm run dist:mac:arm64
  else
    npm run dist:mac
  fi
fi

step "Localizando o build"
APP_PATH=""
for candidate in \
  "$OUTPUT_DIR/mac-arm64/$APP_NAME.app" \
  "$OUTPUT_DIR/mac/$APP_NAME.app" \
  "$OUTPUT_DIR/mac-universal/$APP_NAME.app"; do
  if [ -d "$candidate" ]; then
    APP_PATH="$candidate"
    break
  fi
done
[ -n "$APP_PATH" ] || fail "Nenhum $APP_NAME.app em $OUTPUT_DIR/. Rode com --build."
info "Origem: $APP_PATH"

step "Encerrando $APP_NAME"
osascript -e "tell application \"$APP_NAME\" to quit" >/dev/null 2>&1 || true
for _ in 1 2 3 4 5 6; do
  pgrep -f "MacOS/$APP_NAME\$" >/dev/null 2>&1 || break
  sleep 0.5
done
if pgrep -f "MacOS/$APP_NAME\$" >/dev/null 2>&1; then
  info "Não encerrou sozinho, forçando."
  pkill -9 -f "MacOS/$APP_NAME\$" >/dev/null 2>&1 || true
  sleep 1
fi
info "Encerrado."

step "Limpando permissões de $BUNDLE_ID"
# Cobre tudo de uma vez: tela/áudio do sistema, microfone, acessibilidade,
# automação, câmera, arquivos, localização, notificações, etc.
if tccutil reset All "$BUNDLE_ID" >/dev/null 2>&1; then
  info "Todas as autorizações (TCC) foram zeradas."
else
  info "Aviso: tccutil reset All falhou; seguindo com o reset por serviço."
fi
for service in ScreenCapture Microphone Camera Accessibility ListenEvent AppleEvents \
  SystemPolicyAllFiles SystemPolicyDesktopFolder SystemPolicyDocumentsFolder \
  SystemPolicyDownloadsFolder SystemPolicyNetworkVolumes SystemPolicyRemovableVolumes \
  Calendar Contacts Reminders Photos Location PostEvent; do
  tccutil reset "$service" "$BUNDLE_ID" >/dev/null 2>&1 || true
done
info "Autorizações antigas não se aplicam mais a este binário."

step "Instalando em /Applications"
TARGET="/Applications/$APP_NAME.app"
if [ -e "$TARGET" ]; then
  rm -rf "$TARGET" || fail "Não foi possível remover $TARGET. Tente com sudo."
  info "Versão anterior removida."
fi
cp -R "$APP_PATH" /Applications/ || fail "Não foi possível copiar para /Applications. Tente com sudo."
xattr -dr com.apple.quarantine "$TARGET" >/dev/null 2>&1 || true
info "Instalado: $TARGET"

VERSION="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$TARGET/Contents/Info.plist" 2>/dev/null || echo '?')"
CDHASH="$(codesign -dvvv "$TARGET" 2>&1 | sed -n 's/^CDHash=//p' | head -1)"
info "Versão:    $VERSION"
info "CDHash:    ${CDHASH:-desconhecido}"
if codesign -dv "$TARGET" 2>&1 | grep -q 'Signature=adhoc'; then
  info "Assinatura: ad-hoc (sem notarização) — o macOS vai pedir as permissões de novo."
fi

if [ "$OPEN_APP" = 1 ]; then
  step "Abrindo $APP_NAME"
  open "$TARGET"
  sleep 3
  if pgrep -f "MacOS/$APP_NAME\$" >/dev/null 2>&1; then
    info "Rodando (PID $(pgrep -f "MacOS/$APP_NAME\$" | head -1))."
  else
    info "O app não ficou em execução; abra manualmente."
  fi
  printf '\n  Próximo passo: abra o copiloto para o macOS pedir a autorização\n'
  printf '  de "Gravação de Tela e Áudio do Sistema" e permita. Depois reabra o app.\n\n'
else
  printf '\n  Instalado sem abrir. Rode: open "%s"\n\n' "$TARGET"
fi
