/**
 * 自社情報の入力の検証(画面とサーバーの両方で使う)。
 * DB の CHECK 制約(migration 0019)と同じ条件にそろえている。
 */
import { z } from "zod";

const text = (max: number, label: string) => z.string().trim().max(max, `${label}は ${max} 文字までです。`);

export const CompanyProfileSchema = z.object({
  companyName: z.string().trim().min(1, "会社名を入れてください。").max(120, "会社名は 120 文字までです。"),
  representative: text(80, "代表者"),
  postalCode: z
    .string()
    .trim()
    .regex(/^(|[0-9]{3}-?[0-9]{4})$/, "郵便番号は「980-0000」の形で入れてください。"),
  address: text(200, "住所"),
  tel: text(30, "電話番号"),
  fax: text(30, "FAX"),
  email: z.union([z.literal(""), z.string().trim().max(120).email("メールアドレスの形が正しくありません。")]),
  registrationNumber: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase())
    .pipe(z.string().regex(/^(|T[0-9]{13})$/, "登録番号は「T」と 13 桁の数字です(例: T1234567890123)。")),
  bankName: text(60, "銀行名"),
  bankBranch: text(60, "支店名"),
  bankAccountType: z.enum(["", "普通", "当座"]),
  bankAccountNumber: z.string().trim().regex(/^[0-9]{0,8}$/, "口座番号は 8 桁までの数字で入れてください。"),
  bankAccountHolder: text(80, "口座名義"),
});

export type CompanyProfileInput = z.input<typeof CompanyProfileSchema>;
export type CompanyProfile = z.output<typeof CompanyProfileSchema>;

export const EMPTY_COMPANY_PROFILE: CompanyProfile = {
  companyName: "",
  representative: "",
  postalCode: "",
  address: "",
  tel: "",
  fax: "",
  email: "",
  registrationNumber: "",
  bankName: "",
  bankBranch: "",
  bankAccountType: "",
  bankAccountNumber: "",
  bankAccountHolder: "",
};
