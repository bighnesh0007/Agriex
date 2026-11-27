import * as SecureStore from "expo-secure-store";
import type { TokenStore } from "./session";

const KEY = "agriex.refresh_token";

/** Refresh token in the iOS Keychain / Android Keystore — never in AsyncStorage. */
export const secureTokenStore: TokenStore = {
  get: () => SecureStore.getItemAsync(KEY),
  set: (token) => SecureStore.setItemAsync(KEY, token),
  clear: () => SecureStore.deleteItemAsync(KEY),
};
