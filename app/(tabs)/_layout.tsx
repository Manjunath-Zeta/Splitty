import React from 'react';
import { Tabs } from 'expo-router';
import { View, Pressable, StyleSheet, Text } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { Home, Users, LayoutGrid, PieChart } from 'lucide-react-native';
import { Action, useDesign } from '../../components/Design';

const tabs = [
    { name: 'index', title: 'Home', Icon: Home },
    { name: 'friends', title: 'Friends', Icon: Users },
    { name: 'groups', title: 'Groups', Icon: LayoutGrid },
    { name: 'budgets', title: 'Budgets', Icon: PieChart },
];

export default function TabsLayout() {
    const { colors, tactile, dark, depth } = useDesign();
    return (
        <Tabs
            screenOptions={{ headerShown: false }}
            tabBar={({ state, navigation, insets }) => {
                const activeTab = state.routes[state.index].name;
                return (
                    <View style={{ backgroundColor: colors.background }}>
                        <View
                            style={{
                                backgroundColor: colors.surface,
                                borderTopWidth: 1,
                                borderColor: colors.border,
                                paddingTop: tactile ? 10 : 7,
                                paddingHorizontal: tactile ? 8 : 0,
                                gap: tactile ? 5 : 0,
                                paddingBottom: Math.max(8, insets.bottom),
                                flexDirection: 'row',
                                alignItems: 'center',
                                borderTopLeftRadius: tactile ? 24 : 0,
                                borderTopRightRadius: tactile ? 24 : 0,
                            }}
                        >
                            {tabs.map(({ name, title, Icon }, i) => {
                                const route = state.routes.find((r) => r.name === name)!;
                                const selected = activeTab === name;
                                const color = selected ? colors.primary : colors.textSecondary;
                                return (
                                    <React.Fragment key={name}>
                                        {i === 2 && <Action compact />}
                                        <Pressable
                                            accessibilityRole="tab"
                                            accessibilityState={{ selected }}
                                            onPress={() => {
                                                const event = navigation.emit({
                                                    type: 'tabPress',
                                                    target: route.key,
                                                    canPreventDefault: true,
                                                });
                                                if (tactile && !event.defaultPrevented) {
                                                    void Haptics.selectionAsync().catch(() => {});
                                                }
                                                if (!selected && !event.defaultPrevented) navigation.navigate(name);
                                            }}
                                            style={({ pressed }) => [
                                                styles.tab,
                                                tactile && !selected && !pressed && {
                                                    backgroundColor: depth.surface,
                                                    shadowColor: '#0A0C10',
                                                    shadowOffset: { width: 0, height: 3 },
                                                    shadowOpacity: dark ? 0.55 : 0.2,
                                                    shadowRadius: 3,
                                                    elevation: 2,
                                                },
                                                tactile && pressed && { transform: [{ translateY: 1 }, { scale: 0.97 }] },
                                            ]}
                                        >
                                            {({ pressed }) => {
                                                const recessed = pressed || selected;
                                                return (
                                                    <View style={[
                                                        styles.tabFace,
                                                        tactile && {
                                                            borderWidth: StyleSheet.hairlineWidth,
                                                            borderTopColor: recessed ? (dark ? '#101216' : '#A8B1BD') : (dark ? '#60646E' : '#FFFFFF'),
                                                            borderLeftColor: recessed ? (dark ? '#181A20' : '#C1C8D0') : (dark ? '#50545D' : '#FFFFFF'),
                                                            borderRightColor: recessed ? depth.bezel : (dark ? '#202227' : '#C9CDD4'),
                                                            borderBottomColor: recessed ? (dark ? '#555962' : '#FFFFFF') : (dark ? '#17191D' : '#B9BFC8'),
                                                        },
                                                    ]}>
                                                        {tactile && (
                                                            <LinearGradient
                                                                pointerEvents="none"
                                                                style={StyleSheet.absoluteFill}
                                                                colors={recessed
                                                                    ? (dark ? ['#1C1F25', '#30343D'] : ['#D5DDE8', '#EDF1F6'])
                                                                    : depth.surfaceGradient}
                                                            />
                                                        )}
                                                        <Icon color={color} size={22} strokeWidth={selected ? 2.5 : 1.9} />
                                                        <Text style={[styles.tabLabel, { color, fontWeight: selected ? '700' : '500' }]}>
                                                            {title}
                                                        </Text>
                                                    </View>
                                                );
                                            }}
                                        </Pressable>
                                    </React.Fragment>
                                );
                            })}
                        </View>
                    </View>
                );
            }}
        >
            {tabs.map(({ name, title }) => (
                <Tabs.Screen key={name} name={name} options={{ title }} />
            ))}
        </Tabs>
    );
}

const styles = StyleSheet.create({
    tab: { flex: 1, minWidth: 0, borderRadius: 14 },
    tabFace: {
        borderRadius: 14, overflow: 'hidden', alignItems: 'center', justifyContent: 'center',
        minHeight: 49, paddingVertical: 4, gap: 3,
    },
    tabLabel: { fontSize: 11, textAlign: 'center' },
});
