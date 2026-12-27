import { useColorScheme } from "react-native";
import colors from "@/constants/colors";

export function useColors() {
  const palette = useColorScheme() === "dark" ? colors.dark : colors.light;
  return { ...palette, radius: colors.radius };
}
