"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { homeForRole, type UserRole } from "@/server/auth/session";
import { isQuickLoginEnabled } from "./quick-login";

export async function signIn(formData: FormData) {
  const email = String(formData.get("email") ?? "");
  const password = String(formData.get("password") ?? "");

  if (!email || !password) {
    redirect("/sign-in?error=invalid_credentials");
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });

  if (error) {
    redirect("/sign-in?error=invalid_credentials");
  }

  redirect("/");
}

/**
 * テスト用クイックログイン。ボタンを押すだけで指定ロールのテストユーザーとして
 * 即サインイン → ロール別ホームへリダイレクト。
 *
 * MVP / デモ運用中の利便性最優先。本番リリース時は QUICK_LOGIN=off で無効化する(quick-login.ts を参照)。
 */
const TEST_USERS: Record<
  string,
  { email: string; password: string; label: string }
> = {
  system: {
    email: "dev@sakura-os.local",
    password: "Sakura2026!",
    label: "開発者(全画面)",
  },
  ceo: {
    email: "admin@sakura-os.local",
    password: "Sakura2026!",
    label: "経営層 (CEO)",
  },
  office: {
    email: "office@sakura-os.local",
    password: "Sakura2026!",
    label: "事務",
  },
  leader: {
    email: "leader@sakura-os.local",
    password: "Sakura2026!",
    label: "現場リーダー",
  },
  worker: {
    email: "worker@sakura-os.local",
    password: "Sakura2026!",
    label: "作業員",
  },
};

export async function quickSignIn(formData: FormData) {
  // 無効化されているときは、画面を経由しない呼び出しも受け付けない
  if (!isQuickLoginEnabled()) {
    redirect("/sign-in?error=invalid_credentials");
  }

  const role = String(formData.get("role") ?? "");
  const user = TEST_USERS[role];
  if (!user) {
    redirect("/sign-in?error=invalid_credentials");
  }

  const supabase = await createClient();
  // 別ロールへ切り替えるときだけ、先にサインアウトする。
  // すでにログアウトしている(普通のログイン)ときは、サインアウトの通信 1 往復を省く。
  // getSession は cookie を読むだけで通信しない。ここでは「cookie があるか」を見るだけで、本人確認には使わない
  const {
    data: { session: current },
  } = await supabase.auth.getSession();
  if (current) {
    // scope: "local" = この端末のセッションだけを終わらせる(同じテスト用アカウントを使うほかの端末は巻き込まない)
    await supabase.auth.signOut({ scope: "local" });
  }

  const { error } = await supabase.auth.signInWithPassword({
    email: user!.email,
    password: user!.password,
  });

  if (error) {
    redirect("/sign-in?error=invalid_credentials");
  }

  // ロール別ホームへ直接遷移する。
  // 一度 / を経由すると、Server Component と Server Action の cookie ライフ
  // サイクルの差で session が拾えず redirect loop になるケースがあるため、
  // ここで homeForRole の結果へ直接 redirect する。
  redirect(homeForRole(role as UserRole));
}
