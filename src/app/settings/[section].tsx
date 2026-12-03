import { Stack, useLocalSearchParams } from 'expo-router';
import { ProfileScreen, SECTION_TITLE, type ProfileSection } from '../(tabs)/profile';

/** One part of Profile on its own page (opened from the Profile hub). */
export default function SettingsSection() {
  const { section } = useLocalSearchParams<{ section: ProfileSection }>();
  const valid = section && section in SECTION_TITLE ? section : 'preferences';
  return (
    <>
      <Stack.Screen options={{ title: SECTION_TITLE[valid] }} />
      <ProfileScreen section={valid} />
    </>
  );
}
