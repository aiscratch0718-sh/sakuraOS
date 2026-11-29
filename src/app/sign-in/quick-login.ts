/**
 * テスト用クイックログインを使えるか(サーバー側でだけ読む)。
 * 環境変数 QUICK_LOGIN=off で止められる。ボタンとテスト用パスワードの表示が消え、
 * quickSignIn(Server Action)も受け付けなくなる。
 *
 * ※ 2026-11-29 時点では初期値は「使える」のまま(デモで使っているため)。
 *   本番リリース時は Vercel の環境変数に QUICK_LOGIN=off を設定すること。
 */
export function isQuickLoginEnabled(): boolean {
  return process.env.QUICK_LOGIN !== "off";
}
