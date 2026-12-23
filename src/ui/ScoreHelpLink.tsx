// Tappable "How scoring works" link placed wherever scores appear.
import React from 'react';
import { Pressable, Text } from 'react-native';
import { router } from 'expo-router';
import { C } from './theme';

export function ScoreHelpLink({ label = 'How scoring works' }: { label?: string }) {
  return (
    <Pressable onPress={() => router.push('/faq')} hitSlop={8} style={{ marginTop: 8, alignSelf: 'flex-start' }}>
      <Text style={{ color: C.info, fontSize: 14, fontWeight: '700', textDecorationLine: 'underline' }}>
        {label}
      </Text>
    </Pressable>
  );
}
