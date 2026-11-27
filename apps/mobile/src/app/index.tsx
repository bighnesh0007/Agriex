import { brand } from "@agriex/shared";
import { Redirect } from "expo-router";
import { ActivityIndicator, View } from "react-native";
import { useSession } from "@/lib/session-context";

/** Decides the first screen once the stored session has been checked. */
export default function Index() {
  const { status } = useSession();
  if (status === "restoring") {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: brand.background }}>
        <ActivityIndicator color={brand.primary} />
      </View>
    );
  }
  return <Redirect href={status === "signed-in" ? "/dashboard" : "/login"} />;
}
