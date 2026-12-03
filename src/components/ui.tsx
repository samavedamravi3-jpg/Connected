import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { useState, type ComponentProps, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { AVATAR_COLORS, C, R, S, T } from '@/theme';
import { initials } from '@/lib/match';

export type IconName = ComponentProps<typeof Ionicons>['name'];

type ButtonProps = {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'quiet' | 'danger' | 'blue';
  icon?: IconName;
  disabled?: boolean;
  /** Shows a spinner in place of the icon and blocks presses. */
  loading?: boolean;
  small?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityHint?: string;
};

export function Button({ label, onPress, variant = 'primary', icon, disabled, loading, small, style, accessibilityHint }: ButtonProps) {
  const v = btn[variant];
  const off = disabled || loading;
  // Disabled goes neutral grey in every variant; loading keeps the variant's color and shows a spinner.
  const dim = disabled && !loading;
  const fg = dim ? C.ink3 : v.text.color;
  // Small secondary/quiet buttons are text links: no box, no icon.
  if (small && (variant === 'secondary' || variant === 'quiet' || variant === 'danger')) {
    const color = dim ? C.ink3 : variant === 'danger' ? C.bad : C.accent;
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint={accessibilityHint}
        accessibilityState={{ disabled: !!off, busy: !!loading }}
        disabled={off}
        onPress={onPress}
        hitSlop={8}
        style={({ pressed }) => [styles.link, pressed && { opacity: 0.6 }, style]}
      >
        {loading ? <ActivityIndicator size="small" color={color} /> : null}
        <Text style={[styles.linkText, { color }]}>{label}</Text>
      </Pressable>
    );
  }
  const showIcon = !!icon && !small;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: !!off, busy: !!loading }}
      disabled={off}
      onPress={onPress}
      style={({ pressed }) => [styles.btn, small && styles.btnSmall, v.box, pressed && v.pressed, pressed && styles.dip, dim && v.off, style]}
    >
      {loading ? <ActivityIndicator size="small" color={fg} /> : showIcon ? <Ionicons name={icon!} size={18} color={fg} /> : null}
      <Text style={[styles.btnText, small && { fontSize: 14 }, v.text, dim && { color: fg }]}>{label}</Text>
    </Pressable>
  );
}

const btn = {
  primary: StyleSheet.create({ box: { backgroundColor: C.accent }, pressed: { backgroundColor: C.accentPressed }, off: { backgroundColor: C.bg2 }, text: { color: C.white } }),
  blue: StyleSheet.create({ box: { backgroundColor: C.blue }, pressed: { opacity: 0.85 }, off: { backgroundColor: C.bg2 }, text: { color: C.white } }),
  secondary: StyleSheet.create({ box: { backgroundColor: 'transparent', borderWidth: StyleSheet.hairlineWidth * 2, borderColor: C.line2 }, pressed: { backgroundColor: C.bg2 }, off: {}, text: { color: C.accent } }),
  quiet: StyleSheet.create({ box: { backgroundColor: 'transparent', paddingHorizontal: S.sm }, pressed: { backgroundColor: C.bg2 }, off: {}, text: { color: C.ink2 } }),
  danger: StyleSheet.create({ box: { backgroundColor: 'transparent', paddingHorizontal: S.sm }, pressed: { backgroundColor: C.badSoft }, off: {}, text: { color: C.bad } }),
};

export function Chip({ label, selected, onPress, icon }: { label: string; selected: boolean; onPress: () => void; icon?: IconName }) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: selected }}
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={4}
      style={({ pressed }) => [styles.chip, selected && styles.chipOn, pressed && (selected ? styles.chipOnPressed : { backgroundColor: C.line }), pressed && styles.dip]}
    >
      {icon && !selected ? <Ionicons name={icon} size={15} color={C.ink2} /> : null}
      <Text style={[styles.chipText, selected && styles.chipTextOn]}>{label}</Text>
    </Pressable>
  );
}

export function ChipGroup<T extends string>({ options, selected, onToggle }: { options: { id: T; label: string }[]; selected: T[]; onToggle: (id: T) => void }) {
  return (
    <View style={styles.chips}>
      {options.map((o) => (
        <Chip key={o.id} label={o.label} selected={selected.includes(o.id)} onPress={() => onToggle(o.id)} />
      ))}
    </View>
  );
}

export function Segmented<T extends string | number>({ options, value, onChange, label, wrap = false }: { options: { id: T; label: string }[]; value: T; onChange: (v: T) => void; label: string; wrap?: boolean }) {
  return (
    <View style={[styles.seg, wrap && styles.segWrap]} accessibilityRole="radiogroup" accessibilityLabel={label}>
      {options.map((o, i) => {
        const on = o.id === value;
        return (
          <Pressable
            key={String(o.id)}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
            onPress={() => onChange(o.id)}
            style={({ pressed }) => [styles.segBtn, wrap && styles.segBtnWrap, pressed && !on && { opacity: 0.6 }, on && styles.segOn]}
          >
            <Text style={[styles.segText, wrap && styles.segTextWrap, on && { color: C.ink, fontWeight: '600' }]} numberOfLines={wrap ? undefined : 1}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Choice({ title, hint, selected, onPress, multi }: { title: string; hint?: string; selected: boolean; onPress: () => void; multi?: boolean }) {
  return (
    <Pressable
      accessibilityRole={multi ? 'checkbox' : 'radio'}
      accessibilityState={multi ? { checked: selected } : { selected }}
      onPress={onPress}
      style={({ pressed }) => [styles.choice, selected && styles.choiceOn, pressed && { backgroundColor: selected ? C.accentLine : C.bg2 }]}
    >
      <View style={[styles.mark, multi && { borderRadius: R.sm }, selected && { borderColor: C.accent, backgroundColor: multi ? C.accent : C.surface }]}>
        {selected ? multi ? <Ionicons name="checkmark" size={14} color={C.white} /> : <View style={styles.markDot} /> : null}
      </View>
      <View style={{ flex: 1 }}>
        <Text style={T.label}>{title}</Text>
        {hint ? <Text style={T.small}>{hint}</Text> : null}
      </View>
    </Pressable>
  );
}

/** Profile photo when there is one (and it loads), otherwise soft-colored initials. `ring` adds an accent outline. */
export function Avatar({ name, size = 44, uri, ring }: { name: string; size?: number; uri?: string | null; ring?: boolean }) {
  const [failed, setFailed] = useState<string | null>(null);
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  const inner = ring ? size - 6 : size;
  const face = uri && failed !== uri ? (
    <Image source={{ uri }} style={{ width: inner, height: inner, borderRadius: inner / 2, backgroundColor: C.bg2 }} contentFit="cover" cachePolicy="memory-disk" transition={120} onError={() => setFailed(uri)} accessibilityIgnoresInvertColors />
  ) : (
    <View style={{ width: inner, height: inner, borderRadius: inner / 2, backgroundColor: AVATAR_COLORS[h % AVATAR_COLORS.length], alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ fontWeight: '600', color: C.ink2, fontSize: inner * 0.36, letterSpacing: 0.3 }}>{initials(name)}</Text>
    </View>
  );
  if (!ring) return <View accessible={false}>{face}</View>;
  return (
    <View accessible={false} style={{ width: size, height: size, borderRadius: size / 2, borderWidth: 2, borderColor: C.accent, alignItems: 'center', justifyContent: 'center', backgroundColor: C.surface }}>
      {face}
    </View>
  );
}

export function Tag({ label, tone = 'neutral', icon }: { label: string; tone?: 'neutral' | 'ok' | 'warn' | 'bad' | 'accent' | 'blue'; icon?: IconName }) {
  const map = {
    neutral: [C.bg2, C.ink2], ok: [C.okSoft, C.ok], warn: [C.warnSoft, C.warn], bad: [C.badSoft, C.bad], accent: [C.accentSoft, C.accent], blue: [C.blueSoft, C.blue],
  } as const;
  const fg = map[tone][1];
  return (
    <View style={styles.tag}>
      {icon ? <Ionicons name={icon} size={13} color={fg} /> : <View style={[styles.tagDot, { backgroundColor: tone === 'neutral' ? C.ink3 : fg }]} />}
      <Text style={{ color: fg, fontSize: 12, lineHeight: 16, fontWeight: '600' }} numberOfLines={1}>{label}</Text>
    </View>
  );
}

export const DemoTag = () => <Tag label="Demo profile" icon="flask-outline" />;

export function Section({ title, right, children, style }: { title?: string; right?: ReactNode; children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[{ gap: S.md }, style]}>
      {title ? (
        <View style={styles.sectionHead}>
          <Text style={[T.h2, { flexShrink: 1 }]} accessibilityRole="header">{title}</Text>
          {right}
        </View>
      ) : null}
      {children}
    </View>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

const NOTE = { neutral: [C.bg2, C.ink3], warn: [C.warnSoft, C.warn], accent: [C.accentSoft, C.accent], ok: [C.okSoft, C.ok], bad: [C.badSoft, C.bad] } as const;

/** Inline callout. `ok` / `bad` are the success and error states; `accent` is for brand highlights, not status. */
export function Note({ children, tone = 'neutral', icon }: { children: ReactNode; tone?: keyof typeof NOTE; icon?: IconName }) {
  const fg = NOTE[tone][1];
  return (
    <View style={[styles.note, tone !== 'neutral' && { borderLeftColor: fg }]}>
      {icon ? <Ionicons name={icon} size={18} color={tone === 'neutral' ? C.ink3 : fg} style={{ marginTop: 1 }} /> : null}
      <Text style={[T.small, { color: C.ink2, flex: 1, fontSize: 14, lineHeight: 20 }]}>{children}</Text>
    </View>
  );
}

export function Row({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[{ flexDirection: 'row', alignItems: 'center', gap: S.sm, flexWrap: 'wrap' }, style]}>{children}</View>;
}

export function KV({ k, v }: { k: string; v: string }) {
  return (
    <View style={{ flexDirection: 'row', gap: S.md }}>
      <Text style={[T.small, { width: 92, fontSize: 14 }]}>{k}</Text>
      <Text style={[T.body, { flex: 1, fontSize: 15, lineHeight: 22 }]}>{v}</Text>
    </View>
  );
}

export function IconButton({ icon, label, onPress, style }: { icon: IconName; label: string; onPress: () => void; style?: StyleProp<ViewStyle> }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={6} style={({ pressed }) => [styles.iconBtn, pressed && { backgroundColor: C.bg2 }, style]}>
      <Ionicons name={icon} size={22} color={C.ink} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  btn: { minHeight: 48, paddingHorizontal: S.lg, borderRadius: R.md, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: S.sm },
  btnSmall: { minHeight: 44, paddingHorizontal: S.md },
  btnText: { fontSize: 16, fontWeight: '600' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: S.sm },
  chip: { minHeight: 36, paddingHorizontal: 14, borderRadius: R.pill, backgroundColor: C.bg2, flexDirection: 'row', alignItems: 'center', gap: 6 },
  chipOn: { backgroundColor: C.ink },
  chipOnPressed: { backgroundColor: C.ink2 },
  chipText: { fontSize: 14, color: C.ink2, fontWeight: '500' },
  chipTextOn: { color: C.white, fontWeight: '600' },
  seg: { flexDirection: 'row', backgroundColor: C.bg2, borderRadius: R.md, padding: 3 },
  segWrap: { flexWrap: 'wrap', gap: 3 },
  segBtn: { flex: 1, minHeight: 38, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6, borderRadius: R.md - 2 },
  segBtnWrap: { flex: 0, flexBasis: '45%', flexGrow: 1, flexShrink: 1, minWidth: 0, minHeight: 44, paddingVertical: S.sm },
  segOn: { backgroundColor: C.surface, shadowColor: C.ink, shadowOpacity: 0.08, shadowRadius: 3, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
  segText: { fontSize: 14, color: C.ink2 },
  segTextWrap: { alignSelf: 'stretch', textAlign: 'center' },
  choice: { flexDirection: 'row', gap: S.md, alignItems: 'center', paddingVertical: S.md, paddingHorizontal: S.md, borderRadius: R.md },
  choiceOn: { borderColor: C.accent, backgroundColor: C.accentSoft },
  mark: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: C.ink3, alignItems: 'center', justifyContent: 'center' },
  markDot: { width: 11, height: 11, borderRadius: 6, backgroundColor: C.accent },
  tag: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingVertical: 2, alignSelf: 'flex-start' },
  tagDot: { width: 6, height: 6, borderRadius: 3 },
  sectionHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: S.md },
  // Flat: content separated by space and a hairline, not boxed.
  card: { gap: S.md, paddingVertical: S.sm },
  dip: { transform: [{ scale: 0.97 }] },
  link: { minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start' },
  linkText: { fontSize: 15, fontWeight: '600' },
  note: { flexDirection: 'row', gap: S.sm, paddingVertical: 2, paddingLeft: S.md, borderLeftWidth: 2, borderLeftColor: C.line2 },
  iconBtn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: C.surface },
});
