// Owner: M6 (Ownership.md). Screens of the auth module (UX-UI.md §6.4: SCR-01 … 03).
import { defineScreens } from "../../app/screen";
import { AcceptInvitationPage, ResetPasswordPage, SignInPage } from "./pages";

export default defineScreens([
  { id: "SCR-01", path: "/sign-in", title: "Sign in", Component: SignInPage, public: true },
  { id: "SCR-02", path: "/invite/:token", title: "Accept invitation", Component: AcceptInvitationPage, public: true },
  { id: "SCR-03", path: "/reset-password/:token", title: "Reset password", Component: ResetPasswordPage, public: true },
]);
