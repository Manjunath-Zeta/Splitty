import React from 'react';
import { View, StyleProp, ViewStyle, Pressable, Text, StyleSheet } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Activity, Plus, ArrowRightLeft } from 'lucide-react-native';
import { useSplittyStore } from '../store/useSplittyStore';
import { Skeuomorphic } from '../constants/Colors';
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';

export function useDesign() {
    const colors = useSplittyStore((s) => s.colors);
    const tactile = useSplittyStore((s) => s.designPreference === 'skeuomorphic');
    const dark = useSplittyStore((s) => s.appearance === 'dark');
    return { colors, tactile, dark, depth: dark ? Skeuomorphic.dark : Skeuomorphic.light };
}

export function Ribbon({ color, size = 32 }: { color: string; size?: number }) {
    return (
        <View
            style={{
                width: size,
                height: size,
                transform: [{ rotate: '-22deg' }],
                justifyContent: 'center',
                gap: size * 0.08,
            }}
        >
            {[0, 1].map((i) => (
                <LinearGradient
                    key={i}
                    colors={i ? [color + 'CC', color + '66'] : [color, color + 'D0']}
                    style={{
                        width: size * 0.92,
                        height: size * 0.34,
                        borderTopLeftRadius: size / 4,
                        borderBottomRightRadius: size / 4,
                    }}
                />
            ))}
        </View>
    );
}

export function Surface({
    children,
    style,
    radius = 20,
}: React.PropsWithChildren<{ style?: StyleProp<ViewStyle>; radius?: number }>) {
    const { tactile, depth, dark } = useDesign();
    if (!tactile) return <View style={style}>{children}</View>;
    return (
        <LinearGradient
            colors={depth.surfaceGradient}
            style={[
                {
                    backgroundColor: depth.surface,
                    borderRadius: radius,
                    borderWidth: 1,
                    borderColor: dark ? '#FFFFFF16' : '#FFFFFF99',
                    borderTopColor: dark ? '#FFFFFF55' : '#FFFFFF',
                    shadowColor: '#070E19',
                    shadowOpacity: dark ? 0.5 : 0.19,
                    shadowRadius: 6,
                    shadowOffset: { width: 0, height: 5 },
                    elevation: 4,
                },
                style,
            ]}
        >
            {children}
        </LinearGradient>
    );
}

const actions = {
    expense: { label: 'Add expense', Icon: Plus, path: '/add-expense' },
    settle: { label: 'Settle up', Icon: ArrowRightLeft, path: '/settle-up' },
    activity: { label: 'Activity log', Icon: Activity, path: '/activity-log' },
} as const;

export function Action({ kind = 'expense', compact = false }: { kind?: keyof typeof actions; compact?: boolean }) {
    const { tactile, colors, dark } = useDesign();
    const router = useRouter();
    const { label, Icon, path } = actions[kind];
    const primary = kind === 'expense';
    const ink = primary ? (dark ? '#101322' : '#FFF') : (tactile ? colors.text : colors.primary);
    const fill = primary ? colors.primary : (tactile ? colors.surface : colors.primary + '20');
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={label}
            onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                router.push(path);
            }}
            style={({ pressed }) => [
                { flex: 1, transform: [{ scale: pressed ? 0.96 : 1 }] },
                tactile && {
                    shadowColor: '#09121E',
                    shadowRadius: 4,
                    shadowOpacity: 0.26,
                    shadowOffset: { width: 0, height: 4 },
                },
            ]}
        >
            <View
                style={{
                    backgroundColor: fill,
                    minHeight: 46,
                    borderRadius: tactile || compact ? 28 : 13,
                    width: compact ? 46 : undefined,
                    alignSelf: compact ? 'center' : 'stretch',
                    overflow: 'hidden',
                    flexDirection: 'row',
                    paddingHorizontal: compact ? 0 : 6,
                    gap: 5,
                    alignItems: 'center',
                    justifyContent: 'center',
                }}
            >
                {tactile && (
                    <LinearGradient
                        style={StyleSheet.absoluteFill}
                        colors={['#FFFFFF60', '#FFFFFF09', '#00000022']}
                        locations={[0, 0.28, 1]}
                    />
                )}
                <Icon size={compact ? 27 : 19} color={ink} />
                {!compact && (
                    <Text
                        adjustsFontSizeToFit
                        numberOfLines={1}
                        style={{ flexShrink: 1, fontSize: 16, fontWeight: '600', color: ink }}
                    >
                        {label}
                    </Text>
                )}
            </View>
        </Pressable>
    );
}
