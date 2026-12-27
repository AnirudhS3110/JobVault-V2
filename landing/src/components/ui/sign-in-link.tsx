import { SIGN_IN_URL } from "@/lib/site";
import { buttonClass, type ButtonLook } from "./button";

/** Goes straight to Google sign-in. A plain link: it leaves this site, so it is not a next/link. */
export function SignInLink({ look, large, className }: { look?: ButtonLook; large?: boolean; className?: string }) {
  return <a href={SIGN_IN_URL} rel="nofollow" className={`${buttonClass(look, large)} ${className ?? ""}`}>Sign in</a>;
}
