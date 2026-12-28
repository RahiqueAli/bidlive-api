import React from "react";
import { ActivityIndicator, Pressable, Text } from "react-native";
import type { useListAuctions } from "@workspace/api-client-react";
import { useColors } from "@/hooks/useColors";

export function AuctionPageFooter({ catalog }: { catalog: ReturnType<typeof useListAuctions> }) {
  const colors = useColors();
  if (catalog.isFetchingNextPage) return <ActivityIndicator color={colors.primary} />;
  if (!catalog.hasNextPage && !catalog.isError) return null;
  const refresh = catalog.isRefetchError;
  return (
    <Pressable
      accessibilityRole="button"
      disabled={catalog.isFetching}
      onPress={() => refresh ? void catalog.refetch() : void catalog.fetchNextPage({ cancelRefetch: false })}
      style={{ padding: 16, alignItems: "center", opacity: catalog.isFetching ? 0.6 : 1 }}
    >
      <Text style={{ color: colors.primary, fontSize: 16, fontWeight: "700" }}>
        {refresh ? "Refresh failed. Retry" : catalog.isFetchNextPageError ? "Retry loading more" : "Load more auctions"}
      </Text>
    </Pressable>
  );
}
