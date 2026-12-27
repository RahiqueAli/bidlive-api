import React, { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { apiFetch, type Auction } from "@workspace/api-client-react";

export default function Sell() {
  const cache = useQueryClient();
  const [form, setForm] = useState({
    title: "", category: "", description: "", condition: "Used", price: "", image: "",
    delay: "0", duration: "60",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  function field(key: keyof typeof form, label: string, hint: string, max: number, numeric = false) {
    return <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput accessibilityLabel={label} value={form[key]} maxLength={max}
        keyboardType={numeric ? "decimal-pad" : "default"} multiline={key === "description"}
        autoCapitalize={key === "image" ? "none" : "sentences"}
        placeholder={hint} placeholderTextColor="#999" style={styles.input}
        onChangeText={value => setForm(prev => ({ ...prev, [key]: value }))} />
    </View>;
  }
  async function submit() {
    if (busy) return;
    const { title, category, description, condition, price, image, delay, duration } = form;
    if (![title, category, description, condition].every(v => v.trim())) return setError("Fill in all item details.");
    if (!/^\d+(\.\d{1,2})?$/.test(price) || Number(price) > 20000000) return setError("Enter a price from $0 to $20,000,000 with up to two decimals.");
    if (!/^\d+$/.test(delay) || !/^\d+$/.test(duration) || !Number(duration)) return setError("Use whole minutes and a duration of at least one minute.");
    if (image.trim() && !image.trim().startsWith("https://")) return setError("Use an HTTPS image link.");
    setBusy(true);
    setError("");
    try {
      const start = Date.now() + Number(delay) * 60000;
      const item = await apiFetch<Auction>("/api/auctions", {
        method: "POST",
        body: JSON.stringify({
          title, category, description, condition, images: image.trim() ? [image.trim()] : [],
          startingBid: Number(price), startTime: new Date(start).toISOString(),
          endTime: new Date(start + Number(duration) * 60000).toISOString(),
        }),
      });
      void cache.invalidateQueries({ queryKey: ["/api/auctions"] });
      void cache.invalidateQueries({ queryKey: ["/api/auctions/stats"] });
      router.replace(`/auction/${item.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not publish your listing");
    } finally { setBusy(false); }
  }
  return <SafeAreaView style={styles.page}>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.form}>
      <Pressable onPress={() => router.canGoBack() ? router.back() : router.replace("/(tabs)")}>
        <Text style={styles.back}>‹  Back</Text>
      </Pressable>
      <Text style={styles.heading}>List an item</Text>
      {field("title", "Item title", "e.g. Vintage rangefinder", 120)}
      {field("description", "Description", "What should bidders know?", 3000)}
      <View style={styles.row}>
        {field("category", "Category", "Cameras", 60)}
        {field("condition", "Condition", "Like new", 40)}
      </View>
      {field("image", "Photo URL (optional)", "https://", 2048)}
      {field("price", "Starting price ($)", "0.00", 11, true)}
      <View style={styles.row}>
        {field("delay", "Starts in (min)", "0", 6, true)}
        {field("duration", "Duration (min)", "60", 6, true)}
      </View>
      <Text style={styles.hint}>Bids must increase by at least $1. The highest bid wins at closing. Arrange shipping and collect cash on delivery. Include delivery costs in the starting price.</Text>
      {!!error && <Text accessibilityRole="alert" style={styles.back}>{error}</Text>}
      <Pressable disabled={busy} onPress={submit} style={styles.button}>
        <Text style={styles.submit}>{busy ? "Publishing…" : "Publish auction"}</Text>
      </Pressable>
    </ScrollView>
  </SafeAreaView>;
}
const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: "#0d0d0d" },
  form: { width: "100%", maxWidth: 640, alignSelf: "center", padding: 22, gap: 16, paddingBottom: 60 },
  back: { fontSize: 17, color: "#ff794b", fontWeight: "600" },
  heading: { color: "#fff", fontSize: 32, fontWeight: "800" },
  row: { flexDirection: "row", gap: 14 },
  field: { flexGrow: 1, flexShrink: 1, gap: 7, minWidth: 0 },
  label: { color: "#eee", fontWeight: "600", fontSize: 15 },
  input: { minHeight: 48, backgroundColor: "#242424", color: "#fff", fontSize: 16, padding: 13, borderRadius: 10 },
  hint: { color: "#aaa", lineHeight: 20 },
  button: { padding: 16, backgroundColor: "#ff6b35", borderRadius: 12 },
  submit: { color: "#111", fontSize: 17, textAlign: "center", fontWeight: "700" },
});
