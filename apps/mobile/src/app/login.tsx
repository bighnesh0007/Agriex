import { ERROR_MESSAGES, toE164India } from "@agriex/shared";
import { router } from "expo-router";
import { useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, Text } from "react-native";
import { Button, Card, ErrorText, Field, s } from "@/components/ui";
import { useSession } from "@/lib/session-context";

export default function Login() {
  const { client, signedIn } = useSession();
  const [step, setStep] = useState<"phone" | "code">("phone");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    const e164 = toE164India(phone);
    setError(null);
    if (!e164) return setError(ERROR_MESSAGES.invalid_request ?? null);
    setBusy(true);
    try {
      if (step === "phone") {
        await client.requestOtp(e164);
        setStep("code");
      } else {
        signedIn(await client.verifyOtp(e164, code));
        router.replace("/dashboard");
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView contentContainerStyle={[s.screen, { justifyContent: "center" }]} keyboardShouldPersistTaps="handled">
        <Text style={s.title}>Welcome to Agriex</Text>
        <Card title={step === "phone" ? "Sign in with your phone" : "Enter the code"} subtitle={step === "phone" ? "We'll send a 6-digit code by SMS." : `Sent to ${toE164India(phone)}`}>
          {step === "phone" ? (
            <Field label="Mobile number" value={phone} onChangeText={setPhone} keyboardType="phone-pad" autoComplete="tel" placeholder="98765 43210" />
          ) : (
            <Field label="Code" value={code} onChangeText={setCode} keyboardType="number-pad" autoComplete="sms-otp" textContentType="oneTimeCode" maxLength={6} autoFocus />
          )}
          <ErrorText>{error}</ErrorText>
          <Button label={step === "phone" ? "Send code" : "Verify & sign in"} onPress={submit} busy={busy} />
          {step === "code" ? <Button label="Use a different number" variant="outline" onPress={() => setStep("phone")} /> : null}
        </Card>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
