import React, { useMemo, useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { C } from './theme';
import { COUNTIES } from '../lib/pack';
import { usePack } from '../lib/packStore';

export function CountyPicker({ visible, onClose, onPick }: {
  visible: boolean; onClose: () => void; onPick: (fips: string, name: string) => void;
}) {
  const PACK = usePack();
  const [q, setQ] = useState('');
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    const all = COUNTIES.map((c) => ({ fips: c.fips, name: c.name, inPack: !!PACK.counties[c.fips], noSeason: !!PACK.noWhitetailSeason?.includes(c.fips) }));
    const filtered = s ? all.filter((c) => c.name.toLowerCase().startsWith(s)) : all;
    return filtered.sort((a, b) => Number(b.inPack) - Number(a.inPack) || a.name.localeCompare(b.name));
  }, [q, PACK]);

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }}>
        <View style={st.top}>
          <TextInput
            value={q} onChangeText={setQ} placeholder="Search Texas counties" placeholderTextColor={C.dim}
            style={st.input} autoFocus autoCorrect={false}
          />
          <Pressable onPress={onClose} style={st.close} accessibilityRole="button"><Text style={st.closeText}>Cancel</Text></Pressable>
        </View>
        <FlatList
          data={list}
          keyExtractor={(c) => c.fips}
          keyboardShouldPersistTaps="handled"
          renderItem={({ item }) => (
            <Pressable onPress={() => { onPick(item.fips, item.name); setQ(''); }} style={st.row}>
              <Text style={st.name}>{item.name}</Text>
              <Text style={[st.tag, { color: item.inPack ? C.ok : C.dim }]}>{item.inPack ? 'Rules loaded' : item.noSeason ? 'No whitetail season' : 'Official page only'}</Text>
            </Pressable>
          )}
        />
      </SafeAreaView>
    </Modal>
  );
}

const st = StyleSheet.create({
  top: { flexDirection: 'row', padding: 12, gap: 8, alignItems: 'center' },
  input: { flex: 1, minHeight: 48, borderRadius: 12, backgroundColor: C.card, color: C.text, paddingHorizontal: 14, fontSize: 17, borderWidth: 1, borderColor: C.line },
  close: { padding: 12 },
  closeText: { color: C.accent, fontSize: 17, fontWeight: '700' },
  row: { minHeight: 52, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: 1, borderBottomColor: C.line },
  name: { color: C.text, fontSize: 17, fontWeight: '600' },
  tag: { fontSize: 13, fontWeight: '700' },
});
