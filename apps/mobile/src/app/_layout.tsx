import { brand } from "@agriex/shared";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SessionProvider } from "@/lib/session-context";

export default function RootLayout() {
  return (
    <SessionProvider>
      <StatusBar style="dark" />
      <Stack screenOptions={{ headerStyle: { backgroundColor: brand.background }, headerTintColor: brand.foreground, contentStyle: { backgroundColor: brand.background } }}>
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen name="login" options={{ title: "Sign in" }} />
        <Stack.Screen name="dashboard" options={{ title: "Agriex", headerBackVisible: false }} />
      </Stack>
    </SessionProvider>
  );
}
