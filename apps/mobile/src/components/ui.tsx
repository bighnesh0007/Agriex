import { brand } from "@agriex/shared";
import type { ReactNode } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, type TextInputProps, View } from "react-native";

export function Card({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <View style={s.card}>
      <Text style={s.cardTitle}>{title}</Text>
      {subtitle ? <Text style={s.muted}>{subtitle}</Text> : null}
      <View style={{ gap: 12, marginTop: 12 }}>{children}</View>
    </View>
  );
}

export function Button({ label, onPress, busy, variant = "primary" }: { label: string; onPress(): void; busy?: boolean; variant?: "primary" | "outline" }) {
  const outline = variant === "outline";
  return (
    <Pressable
      accessibilityRole="button"
      disabled={busy}
      onPress={onPress}
      style={({ pressed }) => [s.button, outline && s.buttonOutline, (pressed || busy) && { opacity: 0.7 }]}
    >
      {busy ? <ActivityIndicator color={outline ? brand.primary : brand.primaryForeground} /> : <Text style={[s.buttonText, outline && { color: brand.primary }]}>{label}</Text>}
    </Pressable>
  );
}

export function Field({ label, ...props }: TextInputProps & { label: string }) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={s.label}>{label}</Text>
      <TextInput placeholderTextColor={brand.muted} style={s.input} {...props} />
    </View>
  );
}

export function Muted({ children }: { children: ReactNode }) {
  return <Text style={s.muted}>{children}</Text>;
}

export function ErrorText({ children }: { children: ReactNode }) {
  return children ? (
    <Text accessibilityRole="alert" style={{ color: brand.destructive }}>
      {children}
    </Text>
  ) : null;
}

export const s = StyleSheet.create({
  screen: { flexGrow: 1, backgroundColor: brand.background, padding: 16, gap: 16 },
  card: { backgroundColor: brand.card, borderColor: brand.border, borderWidth: 1, borderRadius: 14, padding: 16 },
  cardTitle: { fontSize: 18, fontWeight: "600", color: brand.foreground },
  title: { fontSize: 26, fontWeight: "700", color: brand.foreground },
  muted: { color: brand.muted, fontSize: 14 },
  label: { fontSize: 14, fontWeight: "500", color: brand.foreground },
  // 48dp+ touch targets: farmers often use the app outdoors, one-handed.
  input: { borderWidth: 1, borderColor: brand.border, borderRadius: 10, paddingHorizontal: 12, minHeight: 48, fontSize: 17, color: brand.foreground, backgroundColor: brand.card },
  button: { backgroundColor: brand.primary, borderRadius: 10, minHeight: 48, alignItems: "center", justifyContent: "center", paddingHorizontal: 16 },
  buttonOutline: { backgroundColor: "transparent", borderWidth: 1, borderColor: brand.primary },
  buttonText: { color: brand.primaryForeground, fontSize: 16, fontWeight: "600" },
  badge: { alignSelf: "flex-start", backgroundColor: brand.background, borderColor: brand.border, borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3, fontSize: 12, color: brand.foreground, overflow: "hidden" },
});
