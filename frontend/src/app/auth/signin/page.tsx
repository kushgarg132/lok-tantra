import { Suspense } from "react";
import SignInForm from "./SignInForm";
import { SignInPanel } from "./SignInPanel";

export default function SignInPage() {
  return (
    <Suspense fallback={<SignInPanel />}>
      <SignInForm />
    </Suspense>
  );
}
