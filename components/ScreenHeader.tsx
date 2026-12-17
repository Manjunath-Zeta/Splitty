import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ChevronLeft, X } from 'lucide-react-native';
import { useSplittyStore } from '../store/useSplittyStore';

type Props = {
    title: string;
    onBack?: () => void;
    subtitle?: string;
    close?: boolean;
    disabled?: boolean;
    rightAction?: { label: string; icon: ReactNode; onPress: () => void };
};

export function ScreenHeader({ title, onBack, subtitle, close, disabled, rightAction }: Props) {
    const router = useRouter();
    const colors = useSplittyStore(state => state.colors);

    function goBack() {
        if (onBack) onBack();
        else if (router.canGoBack()) router.back();
        else router.replace('/(tabs)');
    }

    const BackIcon = close ? X : ChevronLeft;
    return (
        <SafeAreaView edges={['top', 'left', 'right']}>
            <View style={styles.header}>
                <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={close ? `Close ${title}` : `Go back from ${title}`}
                    disabled={disabled}
                    onPress={goBack}
                    style={({ pressed }) => [styles.button, {
                        backgroundColor: pressed ? colors.border : colors.surface,
                        borderColor: colors.border,
                    }]}
                >
                    <BackIcon color={disabled ? colors.textSecondary : colors.text} size={24} />
                </Pressable>
                <View style={styles.heading}>
                    <Text accessibilityRole="header" numberOfLines={2} style={[styles.title, { color: colors.text }]}>
                        {title}
                    </Text>
                    {subtitle && <Text numberOfLines={1} style={[styles.subtitle, { color: colors.textSecondary }]}>{subtitle}</Text>}
                </View>
                {rightAction ? (
                    <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={rightAction.label}
                        onPress={rightAction.onPress}
                        style={({ pressed }) => [styles.button, {
                            backgroundColor: pressed ? colors.border : colors.surface,
                            borderColor: colors.border,
                        }]}
                    >
                        {rightAction.icon}
                    </Pressable>
                ) : <View style={styles.endSpace} />}
            </View>
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingTop: 8, paddingBottom: 10, gap: 10 },
    heading: { flex: 1, minWidth: 0 },
    title: { fontSize: 18, fontWeight: '700', textAlign: 'center' },
    subtitle: { fontSize: 12, textAlign: 'center' },
    button: { width: 44, height: 44, flexShrink: 0, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, alignItems: 'center', justifyContent: 'center' },
    endSpace: { width: 44, flexShrink: 0 },
});
