import { type Advice, type AlertsResponse, demoFarm, type Farm, formatAlertWindow } from "@agriex/shared";
import { Redirect, router } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Linking, RefreshControl, ScrollView, Text, View } from "react-native";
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

      <AlertsCard />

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

function AlertsCard() {
  const { client } = useSession();
  const [data, setData] = useState<AlertsResponse | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    client.call<AlertsResponse>("/api/data/alerts").then(
      (r) => active && setData(r),
      () => active && setFailed(true),
    );
    return () => {
      active = false;
    };
  }, [client]);

  return (
    <Card title="Field alerts" subtitle="From the weather forecast for each of your fields.">
      {failed ? <Muted>Alerts are unavailable right now.</Muted> : null}
      {data?.alerts.length === 0 ? <Muted>No alerts for the next few days.</Muted> : null}
      {data?.alerts.map((a) => (
        <View key={`${a.fieldId}:${a.kind}:${a.startsAt}`} style={{ borderWidth: 1, borderColor: a.severity === "warning" ? "#c0392b" : "#e4e0d2", borderRadius: 10, padding: 12, gap: 4 }}>
          <Text style={{ fontWeight: "600" }}>
            {a.title}
            {a.fieldName ? ` · ${a.fieldName}` : ""}
          </Text>
          <Muted>{formatAlertWindow(a)}</Muted>
          <Text>{a.message}</Text>
        </View>
      ))}
      {data?.attribution.map((line) => (
        // Licence condition of the weather data: credit must be visible.
        <Text key={line} style={{ fontSize: 12, color: "#6b7a6f", textDecorationLine: "underline" }} onPress={() => void Linking.openURL("https://open-meteo.com/")}>
          {line}
        </Text>
      ))}
    </Card>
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
    <Card title="Ask about your crop" subtitle="Answers quote their sources; questions our guides don't cover go to an agronomist.">
      <Field label="Crop" value={crop} onChangeText={setCrop} />
      <Field label="Question" value={question} onChangeText={setQuestion} placeholder="Brown spots on leaves after rain" multiline />
      <Button label="Ask" onPress={ask} busy={busy} />
      <ErrorText>{error}</ErrorText>
      {result ? (
        <View style={{ gap: 8 }}>
          <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
            <Text style={s.badge}>{result.escalate_to_expert ? "sent to an agronomist" : "from our guides"}</Text>
          </View>
          <Text>{result.answer}</Text>
          {result.sources.map((src) => (
            <View key={`${src.title}:${src.page}`} style={{ borderLeftWidth: 2, borderLeftColor: "#2f6b3f", paddingLeft: 10, gap: 2 }}>
              <Text style={{ fontStyle: "italic", color: "#6b7a6f" }}>“{src.quote}”</Text>
              <Text style={{ fontSize: 12, color: "#6b7a6f" }}>
                — {src.title}
                {src.page ? `, p. ${src.page}` : ""}
                {src.publisher ? ` · ${src.publisher}` : ""}
              </Text>
            </View>
          ))}
        </View>
      ) : null}
    </Card>
  );
}
