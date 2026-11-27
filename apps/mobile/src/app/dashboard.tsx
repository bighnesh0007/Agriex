import { type Advice, demoFarm, type Farm } from "@agriex/shared";
import { Redirect, router } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { RefreshControl, ScrollView, Text, View } from "react-native";
import { Button, Card, ErrorText, Field, Muted, s } from "@/components/ui";
import { ApiError } from "@/lib/session";
import { useSession } from "@/lib/session-context";

export default function Dashboard() {
  const { client, status, user, signOut } = useSession();
  const [farms, setFarms] = useState<Farm[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchFarms = useCallback(async () => {
    try {
      setFarms((await client.call<{ farms: Farm[] }>("/api/core/farms")).farms);
      setError(null);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) return void (await signOut());
      setError((err as Error).message);
    }
  }, [client, signOut]);

  /** Pull-to-refresh and after adding a farm: shows the spinner. */
  const load = useCallback(async () => {
    setLoading(true);
    await fetchFarms();
    setLoading(false);
  }, [fetchFarms]);

  useEffect(() => {
    if (status !== "signed-in") return;
    let active = true;
    client.call<{ farms: Farm[] }>("/api/core/farms").then(
      (r) => active && setFarms(r.farms),
      (err: Error) => {
        if (!active) return;
        if (err instanceof ApiError && err.status === 401) void signOut();
        else setError(err.message);
      },
    );
    return () => {
      active = false;
    };
  }, [status, client, signOut]);

  if (status === "signed-out") return <Redirect href="/login" />;

  return (
    <ScrollView contentContainerStyle={s.screen} refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}>
      <View>
        <Text style={s.title}>Namaste{user?.name ? `, ${user.name}` : ""}</Text>
        <Muted>{user?.phone}</Muted>
      </View>

      <Card title="Your farms">
        {farms?.length === 0 ? <Muted>No farms yet.</Muted> : null}
        {farms?.map((f) => (
          <View key={f._id} style={{ borderWidth: 1, borderColor: "#e4e0d2", borderRadius: 10, padding: 12 }}>
            <Text style={{ fontWeight: "600" }}>{f.name}</Text>
            <Muted>{f.fields.map((x) => `${x.name}${x.currentCrop ? ` (${x.currentCrop})` : ""}`).join(", ") || "No fields mapped"}</Muted>
          </View>
        ))}
        <ErrorText>{error}</ErrorText>
        <Button
          label="Add a demo farm"
          variant="outline"
          onPress={async () => {
            await client.call("/api/core/farms", { method: "POST", body: JSON.stringify(demoFarm()) }).catch((e: Error) => setError(e.message));
            await load();
          }}
        />
      </Card>

      <AskCard />

      <Button
        label="Sign out"
        variant="outline"
        onPress={async () => {
          await signOut();
          router.replace("/login");
        }}
      />
    </ScrollView>
  );
}

function AskCard() {
  const { client } = useSession();
  const [crop, setCrop] = useState("paddy");
  const [question, setQuestion] = useState("");
  const [result, setResult] = useState<Advice | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function ask() {
    setBusy(true);
    setError(null);
    try {
      setResult(await client.call<Advice>("/api/intelligence/advice", { method: "POST", body: JSON.stringify({ crop, question }) }));
    } catch {
      setError("Couldn't get advice right now.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="Ask about your crop" subtitle="Answers show how sure they are, and go to an agronomist when unsure.">
      <Field label="Crop" value={crop} onChangeText={setCrop} />
      <Field label="Question" value={question} onChangeText={setQuestion} placeholder="Brown spots on leaves after rain" multiline />
      <Button label="Ask" onPress={ask} busy={busy} />
      <ErrorText>{error}</ErrorText>
      {result ? (
        <View style={{ gap: 8 }}>
          <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
            <Text style={s.badge}>confidence {Math.round(result.confidence * 100)}%</Text>
            {result.escalate_to_expert ? <Text style={s.badge}>sent to an agronomist</Text> : null}
          </View>
          <Text>{result.answer}</Text>
        </View>
      ) : null}
    </Card>
  );
}
