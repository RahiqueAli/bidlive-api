import { Platform } from "react-native";

const domain = process.env.EXPO_PUBLIC_DOMAIN;
const fallback = Platform.OS === "web" && !__DEV__ ? "" : "http://localhost:10000";
export const apiOrigin = (process.env.EXPO_PUBLIC_API_URL ||
  (domain ? "https://" + domain : fallback)).replace(/\/$/, "");
