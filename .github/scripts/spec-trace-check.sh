#!/usr/bin/env bash
# spec-trace-check: アプリと仕様書のトレーサビリティ ルール(version-control.md「仕様書とリリースの対応」)
# のうち、機械的に判定できるものを検査する。
#   layout  : 仕様書が docs/ にあるか、仕様書に版番号・改訂履歴を書いていないか
#   pr      : 仕様書以外を変えたPRで、仕様書を更新したか、PR本文に「仕様書: 変更なし」があるか
#   release : 前回タグ以降にCHANGELOGが変わったのに仕様書が変わっていないか(タグを打つ前に実行)
# アプリリポジトリのCI(.github/workflows/spec-trace.yml)からも同じスクリプトを使う。
set -uo pipefail

SPEC_FILES=(docs/requirements.md docs/spec.md docs/design.md)
# 仕様書以外で、振る舞いに関わらないとみなすパス(これだけを変えたPRは仕様書の確認不要)
NON_BEHAVIOR_RE='^(docs/|\.github/|README\.md$|CHANGELOG\.md$|CLAUDE\.md$|AGENTS\.md$|LICENSE|\.gitignore$)'
VERSION_RE='v[0-9]{1,2}\.[0-9]{2}\.[0-9]{2}'
# 見出しとしての改訂履歴だけを対象にする(「変更履歴を表示する機能」等の本文は対象外)
HISTORY_RE='^#+[[:space:]].*(改訂履歴|変更履歴)'

usage() {
  cat <<'EOF'
usage: spec-trace-check [-C DIR] layout
       spec-trace-check [-C DIR] pr [--base REF] [--body-file F]
       spec-trace-check [-C DIR] release [--from TAG] [--no-spec-change]

  -C              対象リポジトリ内のディレクトリ(省略時: カレントディレクトリ)
  layout          仕様書(docs/requirements.md・docs/spec.md・docs/design.md)が1つ以上あるか、
                  仕様書に vX.YY.ZZ 形式の版番号や「改訂履歴」「変更履歴」を書いていないか
  pr              BASE...HEAD の差分を検査する。仕様書以外(docs/・README・CHANGELOG等を除く)を
                  変えていて仕様書を変えていない場合、PR本文に「仕様書: 変更なし(理由)」の行が必要。
                  「仕様書: 更新あり」と書いたのに仕様書を変えていない場合もエラー
    --base REF      比較元(既定 origin/main)
    --body-file F   PR本文のファイル。省略時は環境変数 PR_BODY、それも無ければ gh pr view で取得
  release         前回タグ(--from、既定は HEAD から辿れる最新タグ)以降に CHANGELOG.md が
                  変わっていて仕様書が変わっていなければエラー
    --no-spec-change  今回の変更がすべてバグ修正で、仕様書の更新が不要と確認済みの場合に付ける

終了コード: 0=違反なし / 1=違反あり / 3=引数・環境エラー
EOF
}

die() { echo "spec-trace-check: $1" >&2; exit 3; }
fail() { echo "NG: $1"; FAILED=1; }

DIR="."
FAILED=0
if [[ "${1:-}" == "-C" ]]; then
  [[ -n "${2:-}" ]] || die "-C に値がありません"
  DIR="$2"; shift 2
fi
CMD="${1:-}"
[[ -n "$CMD" ]] || { usage >&2; exit 3; }
shift
[[ "$CMD" == "-h" || "$CMD" == "--help" ]] && { usage; exit 0; }
[[ -d "$DIR" ]] || die "ディレクトリがありません: $DIR"
TOP=$(git -C "$DIR" rev-parse --show-toplevel 2>/dev/null) || die "gitリポジトリではありません: $DIR"
cd "$TOP" || die "移動できません: $TOP"
# 日本語パスを引用符付き8進表記にしない・リネームを削除+追加として扱う(移動元の変更を見落とさない)
gdiff() { git -c core.quotePath=false diff --no-renames "$@"; }

existing_specs() {
  local f
  for f in "${SPEC_FILES[@]}"; do [[ -f "$f" ]] && echo "$f"; done
}

is_spec() {
  local f
  for f in "${SPEC_FILES[@]}"; do [[ "$1" == "$f" ]] && return 0; done
  return 1
}

check_layout() {
  local specs f hits
  specs=$(existing_specs)
  if [[ -z "$specs" ]]; then
    fail "仕様書がありません(${SPEC_FILES[*]} のいずれかを作る)"
    return
  fi
  while IFS= read -r f; do
    hits=$(grep -nE "$VERSION_RE|$HISTORY_RE" "$f")
    [[ -n "$hits" ]] && fail "$f に版番号・改訂履歴があります(経緯はCHANGELOG・コミット履歴に残す):
$hits"
  done <<<"$specs"
}

read_pr_body() {
  local body_file="$1"
  if [[ -n "$body_file" ]]; then
    [[ -f "$body_file" ]] || die "PR本文ファイルがありません: $body_file"
    cat "$body_file"
  elif [[ -n "${PR_BODY+x}" ]]; then
    printf '%s\n' "$PR_BODY"
  else
    gh pr view --json body -q .body 2>/dev/null || die "PR本文を取得できません(--body-file か PR_BODY で渡す)"
  fi
}

check_pr() {
  local base="origin/main" body_file="" changed f spec_changed=0 behavior_changed=0 body declared
  while (( $# > 0 )); do
    case "$1" in
      --base) base="${2:?--base に値がありません}"; shift 2 ;;
      --body-file) body_file="${2:?--body-file に値がありません}"; shift 2 ;;
      *) die "不明な引数: $1" ;;
    esac
  done
  git rev-parse --verify -q "$base" >/dev/null || die "比較元がありません: $base"
  changed=$(gdiff --name-only "$base...HEAD") || die "git diff に失敗しました"
  while IFS= read -r f; do
    [[ -z "$f" ]] && continue
    if is_spec "$f"; then spec_changed=1
    elif ! [[ "$f" =~ $NON_BEHAVIOR_RE ]]; then behavior_changed=1
    fi
  done <<<"$changed"

  body=$(read_pr_body "$body_file") || exit 3
  declared=$(grep -oE '^[[:space:]]*仕様書[:：][[:space:]]*(更新あり|変更なし)' <<<"$body" | head -1 | grep -oE '更新あり|変更なし')

  if [[ "$declared" == "更新あり" && $spec_changed -eq 0 ]]; then
    fail "PR本文は「仕様書: 更新あり」ですが、仕様書(${SPEC_FILES[*]})が変わっていません"
  fi
  if (( behavior_changed && !spec_changed )) && [[ "$declared" != "変更なし" ]]; then
    fail "仕様書以外のファイルを変えていますが、仕様書を更新していません。
    振る舞いを変えたなら同じPRで仕様書を更新する。バグ修正等で不要なら、PR本文に「仕様書: 変更なし(理由)」の行を書く"
  fi
}

check_release() {
  local from="" ack=0 changed
  while (( $# > 0 )); do
    case "$1" in
      --from) from="${2:?--from に値がありません}"; shift 2 ;;
      --no-spec-change) ack=1; shift ;;
      *) die "不明な引数: $1" ;;
    esac
  done
  if [[ -z "$from" ]]; then
    from=$(git describe --tags --abbrev=0 HEAD 2>/dev/null) || { echo "OK: 前回タグがないため検査対象なし(初回リリース)"; return; }
  fi
  git rev-parse --verify -q "$from" >/dev/null || die "タグがありません: $from"
  changed=$(gdiff --name-only "$from" HEAD) || die "git diff に失敗しました"
  grep -qx 'CHANGELOG.md' <<<"$changed" || return
  local f spec_changed=0
  for f in "${SPEC_FILES[@]}"; do grep -qx "$f" <<<"$changed" && spec_changed=1; done
  if (( !spec_changed && !ack )); then
    fail "$from 以降に CHANGELOG.md は変わっていますが、仕様書が変わっていません。
    CHANGELOGの変更点が仕様書に反映されているか確認する。すべてバグ修正なら --no-spec-change を付けて再実行"
  fi
}

case "$CMD" in
  layout) (( $# == 0 )) || die "layout は引数を取りません"; check_layout ;;
  pr) check_pr "$@" ;;
  release) check_layout; check_release "$@" ;;
  *) usage >&2; exit 3 ;;
esac

(( FAILED )) && exit 1
echo "OK: $CMD"
exit 0
