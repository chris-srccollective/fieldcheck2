// Landing route for brushline://auth-callback (magic link / Google OAuth).
// Completes the Supabase session, then sends the hunter to the Groups tab.
import React, { useEffect, useRef, useState } from 'react';
import { ScrollView, Text } from 'react-native';
import * as Linking from 'expo-linking';
import { router, useLocalSearchParams } from 'expo-router';
import { Button, Card, Dim, H } from '../ui/components';
import { C } from '../ui/theme';
import { completeAuthFromUrl } from '../lib/groups';

export default function AuthCallbackScreen() {
  const params = useLocalSearchParams();
  const url = Linking.useLinkingURL();
  const [err, setErr] = useState<string | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    // Prefer the full linking URL (carries fragment tokens too); fall back to
    // rebuilding from route params if the URL isn't available yet.
    const rebuild = () => {
      const qs = new URLSearchParams();
      for (const [k, v] of Object.entries(params)) {
        if (typeof v === 'string') qs.set(k, v);
      }
      const s = qs.toString();
      return s ? `brushline://auth-callback?${s}` : null;
    };
    const target = url && url.includes('auth-callback') ? url : rebuild();
    if (!target) return; // wait for the linking URL to arrive
    started.current = true;
    completeAuthFromUrl(target)
      .then(() => router.replace('/groups'))
      .catch((e: Error) => setErr(e.message));
  }, [url, params]);

  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }}>
      <Card>
        <H>Signing you in</H>
        {err ? (
          <>
            <Text style={{ color: C.warn, fontSize: 16 }}>{err}</Text>
            <Button title="Back to Groups" onPress={() => router.replace('/groups')} />
          </>
        ) : (
          <Dim>One second — finishing your sign-in…</Dim>
        )}
      </Card>
    </ScrollView>
  );
}
