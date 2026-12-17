import React from 'react';
import { View, ViewStyle, StyleProp, StyleSheet } from 'react-native';
import { useSplittyStore } from '../store/useSplittyStore';
import { Surface } from './Design';

export function GlassCard({ children, style }: React.PropsWithChildren<{ style?: StyleProp<ViewStyle> }>) {
    const colors = useSplittyStore((state) => state.colors);
    const tactile = useSplittyStore((state) => state.designPreference === 'skeuomorphic');
    if (tactile) return <Surface style={[{ padding: 18 }, style]}>{children}</Surface>;
    return (
        <View
            style={[
                {
                    borderRadius: 18,
                    padding: 18,
                    borderWidth: StyleSheet.hairlineWidth,
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                },
                style,
            ]}
        >
            {children}
        </View>
    );
}
