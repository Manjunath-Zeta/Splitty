import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ScreenHeader } from '../components/ScreenHeader';
import { openPublicPage, privacyUrl, supportUrl, termsUrl } from '../lib/publicPages';
import { useSplittyStore } from '../store/useSplittyStore';

const help = [
    {
        title: 'Split an expense',
        body: 'Tap +, enter the amount, then select the friends or group members sharing it. Check who paid and review each share before saving.',
    },
    {
        title: 'Check your monthly budget',
        body: 'Open Budgets and tap Budget vs. spent. Use the month arrows to compare what you planned with what you spent.',
    },
    {
        title: 'Delete your account',
        body: 'In Settings, tap Delete Account and follow the confirmation. Other people keep their accounts and saved contacts.',
    },
];

export default function SupportScreen() {
    const colors = useSplittyStore(state => state.colors);
    const insets = useSafeAreaInsets();
    const links = [
        { label: 'Contact support', url: supportUrl },
        { label: 'Privacy Policy', url: privacyUrl },
        { label: 'Terms of Service', url: termsUrl },
    ];

    return (
        <View style={[styles.screen, { backgroundColor: colors.background }]}>
            <ScreenHeader title="Support" />
            <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 20 }]}>
                {help.map(({ title, body }) => (
                    <View key={title} style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                        <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>{title}</Text>
                        <Text style={[styles.body, { color: colors.textSecondary }]}>{body}</Text>
                    </View>
                ))}
                {links.map(({ label, url }) => url && (
                    <Pressable key={label} accessibilityRole="link" onPress={() => void openPublicPage(url)} style={styles.link}>
                        <Text style={{ color: colors.primary, fontWeight: '700' }}>{label}</Text>
                    </Pressable>
                ))}
            </ScrollView>
        </View>
    );
}

const styles = StyleSheet.create({
    screen: { flex: 1 },
    content: { padding: 16, gap: 12 },
    card: { padding: 16, gap: 6, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth },
    title: { fontSize: 17, fontWeight: '700' },
    body: { fontSize: 15 },
    link: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 16 },
});
