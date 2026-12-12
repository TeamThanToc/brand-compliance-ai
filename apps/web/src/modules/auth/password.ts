// Owner: M6 (Ownership.md). The form and API share the password policy for invites and resets.
import { z } from "zod";
import { passwordProblem } from "../../../../../packages/domain/src/auth/one-time-links";

export const PASSWORD_HINT = "12–128 characters, not your email, not a common password.";

export function passwordSchema(email: string) {
  return z
    .object({
      password: z.string().superRefine((password, ctx) => {
        const problem = passwordProblem(password, email);
        if (!problem) return;
        const message = problem === "length"
          ? "Use 12 to 128 characters."
          : problem === "email"
            ? "The password cannot be your email address."
            : "This password is too common. Choose another.";
        ctx.addIssue({ code: "custom", message });
      }),
      confirm: z.string(),
    })
    .refine((value) => value.password === value.confirm, { path: ["confirm"], message: "The passwords do not match." });
}
