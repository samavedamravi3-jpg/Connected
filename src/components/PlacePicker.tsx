import Ionicons from '@expo/vector-icons/Ionicons';
import * as Location from 'expo-location';
import { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { searchPlaces, placeLabel } from '@/data/usPlaces';
import type { LatLng } from '@/data/types';
import { R, S, T, C, alpha } from '@/theme';

/** Choose where to look: type any US city or state. Works with location permission off; nothing is sent to us. */
export function PlacePicker({ visible, onClose, onPick, onNearMe }: {
  visible: boolean; onClose: () => void; onPick: (c: LatLng, label: string) => void; onNearMe?: () => void;
}) {
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [miss, setMiss] = useState(false);
  const hits = searchPlaces(q);
  const done = (c: LatLng, label: string) => { setQ(''); setMiss(false); onPick(c, label); };
  // Anything not in the built-in list falls back to the phone's own geocoder (Apple/Google, like Maps).
  const lookup = async () => {
    setBusy(true); setMiss(false);
    try {
      const r = await Location.geocodeAsync(`${q.trim()}, USA`);
      if (r[0]) done({ latitude: r[0].latitude, longitude: r[0].longitude }, q.trim().slice(0, 60));
      else setMiss(true);
    } catch { setMiss(true); } finally { setBusy(false); }
  };
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.scrim} onPress={onClose} accessibilityLabel="Close">
        <Pressable style={styles.box} onPress={() => {}}>
          <Text style={T.h2}>Where should we look?</Text>
          <TextInput value={q} onChangeText={(t) => { setQ(t); setMiss(false); }} placeholder="City or state, e.g. Denver or AK" placeholderTextColor={C.ink3}
            autoCorrect={false} autoCapitalize="words" returnKeyType="search" onSubmitEditing={() => { if (hits[0]) done(hits[0], placeLabel(hits[0])); else if (q.trim()) lookup(); }}
            style={styles.input} accessibilityLabel="Search for a city or state" />
          {onNearMe ? (
            <Pressable onPress={() => { setQ(''); onNearMe(); }} style={styles.row} accessibilityRole="button">
              <Ionicons name="locate" size={18} color={C.accent} /><Text style={[T.body, { fontWeight: '600' }]}>Near me</Text>
            </Pressable>
          ) : null}
          {hits.map((p) => (
            <Pressable key={placeLabel(p)} onPress={() => done(p, placeLabel(p))} style={styles.row} accessibilityRole="button" accessibilityLabel={placeLabel(p)}>
              <Ionicons name="business-outline" size={18} color={C.accent} /><Text style={T.body}>{placeLabel(p)}</Text>
            </Pressable>
          ))}
          {q.trim() && !hits.length ? (
            <Pressable onPress={lookup} disabled={busy} style={styles.row} accessibilityRole="button">
              <Ionicons name="search" size={18} color={C.accent} /><Text style={T.body}>{busy ? 'Looking…' : `Search the map for “${q.trim()}”`}</Text>
            </Pressable>
          ) : null}
          {miss ? <Text style={T.small}>Couldn't find that place. Try a nearby larger city.</Text> : null}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: alpha(C.ink, 0.4), justifyContent: 'center', padding: S.lg },
  box: { backgroundColor: C.surface, borderRadius: R.lg, padding: S.lg, gap: S.sm },
  input: { borderWidth: 1, borderColor: C.line, borderRadius: R.md, paddingHorizontal: S.md, minHeight: 46, color: C.ink, fontSize: 16 },
  row: { flexDirection: 'row', alignItems: 'center', gap: S.md, minHeight: 46, paddingHorizontal: S.sm },
});
