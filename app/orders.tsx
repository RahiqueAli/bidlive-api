import React, { useState } from "react";
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@workspace/api-client-react";

interface Order {
  id: string;
  title: string;
  amountCents: number;
  isSeller: boolean;
  recipient: string | null;
  address: string | null;
  carrier: string | null;
  tracking: string | null;
  placedAt: string | null;
  shippedAt: string | null;
  receivedAt: string | null;
  cashRecordedAt: string | null;
}

const key = ["/api/orders"];

function OrderCard({ item }: { item: Order }) {
  const cache = useQueryClient();
  const [name, setName] = useState("");
  const [details, setDetails] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { isSeller, placedAt, shippedAt, receivedAt, cashRecordedAt } = item;
  const total = "$" + (item.amountCents / 100).toFixed(2);
  const action = isSeller
    ? !placedAt ? null : !shippedAt ? "ship" : !cashRecordedAt ? "record_cash" : null
    : !placedAt ? "checkout" : shippedAt && !receivedAt ? "receive" : null;
  const labels = {
    checkout: "Confirm cash on delivery",
    ship: "Mark as shipped",
    record_cash: "I received " + total + " in cash",
    receive: "I received my order",
  };
  const status = receivedAt && cashRecordedAt ? "Complete" : receivedAt ? "Delivered"
    : shippedAt ? "Shipped" : placedAt ? "Ready to ship" : "Awaiting checkout";

  async function submit() {
    if (!action || busy) return;
    if (action === "checkout" && (!name.trim() || details.trim().length < 8)) {
      return setError("Enter the recipient and a complete delivery address.");
    }
    if (action === "ship" && (!name.trim() || !details.trim())) {
      return setError("Enter the carrier and tracking number.");
    }
    setBusy(true);
    setError("");
    const data = action === "checkout" ? { recipient: name, address: details }
      : action === "ship" ? { carrier: name, tracking: details } : {};
    try {
      await apiFetch("/api/orders/" + item.id, {
        method: "POST", body: JSON.stringify({ action, ...data }),
      });
      setName("");
      setDetails("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update the order.");
    } finally {
      await cache.invalidateQueries({ queryKey: key });
      setBusy(false);
    }
  }

  return <View style={s.card}>
    <Text style={s.accent}>{isSeller ? "SALE" : "PURCHASE"} #{item.id}   ·   {status}</Text>
    <Text style={s.title}>{item.title}</Text>
    <Text style={s.price}>{total}</Text>
    <Text style={s.note}>{cashRecordedAt ? "Seller confirmed cash received" : "Cash on delivery"}</Text>
    {isSeller && !placedAt && <Text style={s.note}>Waiting for the winner to provide delivery details.</Text>}
    {placedAt && !shippedAt && <Text style={s.text} selectable>{item.recipient}{"\n"}{item.address}</Text>}
    {shippedAt && <Text style={s.text} selectable>{item.carrier} · {item.tracking}</Text>}
    {receivedAt && <Text style={s.note}>Buyer confirmed delivery</Text>}
    {action === "checkout" && <Text style={s.note}>
      Your seller will see these details to ship your order. Pay {total} when it arrives.
    </Text>}
    {action === "ship" && <Text style={s.note}>Arrange delivery with your carrier first. Share the tracking number below.</Text>}
    {(action === "checkout" || action === "ship") && <>
      <TextInput accessibilityLabel={isSeller ? "Carrier" : "Recipient name"}
        placeholder={isSeller ? "Carrier" : "Recipient name"} placeholderTextColor="#aaa"
        maxLength={isSeller ? 80 : 100} style={s.input} value={name} onChangeText={setName} />
      <TextInput accessibilityLabel={isSeller ? "Tracking number" : "Delivery address"}
        placeholder={isSeller ? "Tracking number" : "Address, city, postal code and country"}
        placeholderTextColor="#aaa" maxLength={isSeller ? 100 : 500} multiline={!isSeller}
        style={[s.input, !isSeller && { minHeight: 88 }]} value={details} onChangeText={setDetails} />
    </>}
    {action === "record_cash" && <Text style={s.note}>Confirm only after collecting the full amount.</Text>}
    {!!error && <Text accessibilityRole="alert" style={s.accent}>{error}</Text>}
    {action && <Pressable accessibilityRole="button" disabled={busy} style={s.button} onPress={submit}>
      <Text style={s.label}>{busy ? "Saving…" : labels[action]}</Text>
    </Pressable>}
  </View>;
}

export default function Orders() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { data, isLoading, isError, refetch, isRefetching } = useQuery({
    queryKey: key, queryFn: () => apiFetch<Order[]>("/api/orders"), refetchInterval: 15000, gcTime: 0,
  });
  const items = id ? data?.filter(item => item.id === id) : data;
  return <SafeAreaView style={s.page}>
    <View style={s.container}>
      <Pressable onPress={() => router.canGoBack() ? router.back() : router.replace("/(tabs)/profile")}>
        <Text style={s.accent}>← Back</Text>
      </Pressable>
      <Text style={s.heading}>{id ? "Order details" : "Orders and sales"}</Text>
      {isLoading ? <ActivityIndicator color="#ff794b" /> : isError ?
        <Pressable onPress={() => refetch()}><Text style={s.note}>Could not load orders. Tap to retry.</Text></Pressable>
        : <FlatList data={items} keyExtractor={item => item.id} renderItem={({ item }) => <OrderCard item={item} />}
          onRefresh={refetch} refreshing={isRefetching} keyboardShouldPersistTaps="handled"
          ListEmptyComponent={<Text style={s.note}>{id ? "Order unavailable." : "Your won and sold items will appear here when auctions close."}</Text>} />}
    </View>
  </SafeAreaView>;
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: "#0d0d0d" },
  container: { flex: 1, width: "100%", maxWidth: 650, alignSelf: "center", padding: 20, gap: 18 },
  heading: { color: "#fff", fontSize: 30, fontWeight: "800" },
  card: { borderRadius: 18, padding: 20, gap: 13, backgroundColor: "#1a1a1a", marginBottom: 16 },
  accent: { color: "#ff8559", fontWeight: "700", fontSize: 15 },
  title: { color: "#fff", fontSize: 22, fontWeight: "700" },
  price: { color: "#fff", fontSize: 26, fontWeight: "700" },
  text: { color: "#fff", fontSize: 16, lineHeight: 23 },
  note: { color: "#bbb", fontSize: 15, lineHeight: 21 },
  input: { backgroundColor: "#282828", padding: 14, borderRadius: 10, fontSize: 16, color: "#fff" },
  button: { backgroundColor: "#ff794b", padding: 15, borderRadius: 12 },
  label: { color: "#111", fontSize: 16, fontWeight: "700", textAlign: "center" },
});
