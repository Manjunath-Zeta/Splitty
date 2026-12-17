import { ScreenHeader } from '../components/ScreenHeader';
import React from 'react';
import { View, Text, ScrollView, Pressable, StyleSheet } from 'react-native';
import { Check, Smartphone, Sun, Moon } from 'lucide-react-native';
import { useSplittyStore } from '../store/useSplittyStore';
import { AccentName, AccentPalettes, getThemeColors } from '../constants/Colors';
import { Ribbon, Surface, useDesign } from '../components/Design';

const swatches: AccentName[] = ['classic', 'sapphire', 'teal', 'amber', 'rose', 'amethyst'];
const modes = [
    { name: 'system', title: 'Follow System', Icon: Smartphone },
    { name: 'light', title: 'Light', Icon: Sun },
    { name: 'dark', title: 'Dark', Icon: Moon },
] as const;

function Preview({ raised }: { raised: boolean }) {
    const { colors, dark, tactile } = useDesign();
    const accent = useSplittyStore((s) => s.accent);
    const selected = tactile === raised;
    const label = raised ? 'Tactile' : 'Minimal';
    const c = getThemeColors(
        dark ? 'dark' : 'light',
        selected ? accent : raised ? 'teal' : 'classic',
        raised,
    );
    const tile = raised
        ? {
              backgroundColor: c.surface,
              borderRadius: 9,
              padding: 7,
              shadowColor: '#000',
              shadowOpacity: 0.2,
              shadowOffset: { width: 0, height: 3 },
              shadowRadius: 3,
          }
        : { paddingVertical: 6 };
    return (
        <Pressable
            accessibilityLabel={label}
            accessibilityRole="radio"
            accessibilityState={{ checked: selected }}
            onPress={() =>
                useSplittyStore.getState().setDesignPreference(raised ? 'skeuomorphic' : 'existing')
            }
            style={{
                flex: 1,
                borderRadius: 20,
                borderColor: selected ? colors.primary : colors.border,
                borderWidth: 2,
                backgroundColor: colors.surface,
                overflow: 'hidden',
            }}
        >
            <View
                importantForAccessibility="no-hide-descendants"
                accessibilityElementsHidden
                style={{ padding: 10, gap: 8, backgroundColor: c.background }}
            >
                <View style={styles.row}>
                    <Ribbon color={c.primary} size={15} />
                    <Text style={{ color: c.text, fontWeight: '800', fontSize: 13 }}>Splitty</Text>
                </View>
                <View style={tile}>
                    <Text style={{ color: c.textSecondary, fontSize: 10 }}>Net balance</Text>
                    <Text
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        style={{ color: c.text, fontSize: 21, fontWeight: '800' }}
                    >
                        +₹4,250
                    </Text>
                    <View style={[styles.row, { marginTop: 4 }]}>
                        <Text style={{ fontSize: 10, color: c.success, fontWeight: '700' }}>↗ ₹6,500</Text>
                        <Text style={{ fontSize: 10, color: c.error, fontWeight: '700' }}>↘ ₹2,250</Text>
                    </View>
                </View>
                <View style={styles.row}>
                    {['Activity log', 'Settle up'].map((v, i) => (
                        <View
                            key={v}
                            style={{
                                flex: 1,
                                borderRadius: raised ? 12 : 5,
                                backgroundColor: i ? c.primary + '24' : c.primary,
                                paddingVertical: 6,
                            }}
                        >
                            <Text
                                numberOfLines={1}
                                adjustsFontSizeToFit
                                style={{
                                    fontWeight: '600',
                                    textAlign: 'center',
                                    fontSize: 9,
                                    color: i ? c.primary : dark ? '#111320' : 'white',
                                }}
                            >
                                {v}
                            </Text>
                        </View>
                    ))}
                </View>
                <View style={tile}>
                    <Text style={{ fontSize: 10, color: c.text }}>Monthly spending</Text>
                    <View style={{ backgroundColor: c.primary + '22', borderRadius: 5, marginTop: 5 }}>
                        <View
                            style={{ width: '62%', height: 6, borderRadius: 5, backgroundColor: c.primary }}
                        />
                    </View>
                </View>
            </View>
            <View style={{ alignItems: 'center', paddingVertical: 12, gap: 8 }}>
                <Text style={{ fontSize: 17, fontWeight: '600', color: colors.text }}>{label}</Text>
                <View
                    style={{
                        height: 24,
                        width: 24,
                        alignItems: 'center',
                        justifyContent: 'center',
                        borderRadius: 12,
                        borderWidth: 2,
                        borderColor: selected ? colors.primary : colors.textSecondary,
                        backgroundColor: selected ? colors.primary : 'transparent',
                    }}
                >
                    {selected && <Check size={16} strokeWidth={3} color={dark ? '#121520' : 'white'} />}
                </View>
            </View>
        </Pressable>
    );
}

export default function AppearanceScreen() {
    const { colors, dark, tactile } = useDesign();
    const mode = useSplittyStore((s) => s.displayMode);
    const accent = useSplittyStore((s) => s.accent);
    const [more, setMore] = React.useState(!swatches.includes(accent));
    const heading = [styles.heading, { color: colors.text }];
    return (
        <View style={{ flex: 1, backgroundColor: colors.background }}>
            <ScreenHeader title="Appearance" />
            <ScrollView
                style={{ backgroundColor: colors.background }}
                contentContainerStyle={{
                    padding: 18,
                    paddingBottom: 64,
                    maxWidth: 620,
                    width: '100%',
                    alignSelf: 'center',
                }}
            >
                <Text style={heading}>Design style</Text>
                <View style={[styles.row, { alignItems: 'stretch', gap: 12 }]}>
                    <Preview raised={false} />
                    <Preview raised />
                </View>
                <Text style={heading}>Display mode</Text>
                <Surface style={tactile ? {} : { borderWidth: 1, borderColor: colors.border, borderRadius: 16 }}>
                    {modes.map(({ name, title, Icon }, i) => (
                        <Pressable
                            key={name}
                            accessibilityRole="radio"
                            accessibilityState={{ checked: mode === name }}
                            onPress={() => useSplittyStore.getState().setAppearance(name)}
                            style={[
                                styles.row,
                                {
                                    minHeight: 50,
                                    marginHorizontal: 15,
                                    borderTopWidth: i ? StyleSheet.hairlineWidth : 0,
                                    borderColor: colors.border,
                                    gap: 12,
                                },
                            ]}
                        >
                            <Icon color={mode === name ? colors.primary : colors.textSecondary} size={21} />
                            <Text style={{ flex: 1, color: colors.text, fontSize: 17 }}>{title}</Text>
                            {mode === name && <Check size={22} color={colors.primary} />}
                        </Pressable>
                    ))}
                </Surface>
                {mode === 'system' && (
                    <Text style={{ color: colors.textSecondary, marginTop: 10 }}>
                        Matches your iPhone’s appearance.
                    </Text>
                )}
                <Text style={heading}>Accent color</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: 10 }}>
                    {[
                        ...swatches,
                        ...(more
                            ? (Object.keys(AccentPalettes) as AccentName[]).filter((k) => !swatches.includes(k))
                            : []),
                    ].map((key) => (
                        <Pressable
                            key={key}
                            accessibilityRole="radio"
                            accessibilityLabel={key}
                            accessibilityState={{ checked: key === accent }}
                            onPress={() => useSplittyStore.getState().setAccent(key)}
                            style={{
                                width: '16.66%',
                                minHeight: 46,
                                alignItems: 'center',
                                justifyContent: 'center',
                            }}
                        >
                            <View
                                style={{
                                    width: 42,
                                    height: 42,
                                    borderRadius: 21,
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    backgroundColor: getThemeColors(dark ? 'dark' : 'light', key).primary,
                                }}
                            >
                                {accent === key && (
                                    <Check size={23} strokeWidth={3} color={dark ? '#101321' : 'white'} />
                                )}
                            </View>
                        </Pressable>
                    ))}
                </View>
                <Pressable onPress={() => setMore(!more)} style={{ paddingVertical: 14 }}>
                    <Text style={{ color: colors.primary, fontWeight: '600' }}>
                        {more ? 'Fewer colors' : 'More colors'}
                    </Text>
                </Pressable>
            </ScrollView>
        </View>
    );
}
const styles = StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    heading: { fontSize: 21, fontWeight: '700', letterSpacing: -0.4, marginTop: 26, marginBottom: 13 },
});
