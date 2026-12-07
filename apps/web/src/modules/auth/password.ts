// Owner: M6 (Ownership.md). Password policy in the browser (FR-AUTH-03): 12–128 characters, not the
// email, not a common password. The server checks again.
import { z } from "zod";

const COMMON = ["password1234", "123456789012", "qwertyuiop12", "letmein12345", "iloveyou1234", "nerafinance1"];

export const PASSWORD_HINT = "12–128 characters, not your email, not a common password.";

export function passwordSchema(email: string) {
  return z
    .object({
      password: z
        .string()
        .min(12, "Use at least 12 characters.")
        .max(128, "Use at most 128 characters.")
        .refine((p) => p.toLowerCase() !== email.toLowerCase(), "The password cannot be your email address.")
        .refine((p) => !COMMON.includes(p.toLowerCase()), "This password is too common. Choose another."),
      confirm: z.string(),
    })
    .refine((v) => v.password === v.confirm, { path: ["confirm"], message: "The passwords do not match." });
}
