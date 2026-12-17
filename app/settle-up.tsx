import { ScreenHeader } from '../components/ScreenHeader';
import React, { useState } from 'react';
import {
    View,
    Text,
    StyleSheet,
    ScrollView,
    Alert,
    TextInput,
    KeyboardAvoidingView,
    Platform,
    Pressable
} from 'react-native';
import { useRouter, Stack } from 'expo-router';
import { useSplittyStore } from '../store/useSplittyStore';
import { GlassCard } from '../components/GlassCard';
import { Check, User } from 'lucide-react-native';
import { VibrantButton } from '../components/VibrantButton';
import { Skeuomorphic } from '../constants/Colors';
import { LinearGradient } from 'expo-linear-gradient';

export default function SettleUpScreen() {
    const router = useRouter();
    const friends = useSplittyStore(s => s.friends);
    const colors = useSplittyStore(s => s.colors);
    const appearance = useSplittyStore(s => s.appearance);
    const formatCurrency = useSplittyStore(s => s.formatCurrency);
    const settleUp = useSplittyStore(s => s.settleUp);
    const designPreference = useSplittyStore(s => s.designPreference);
    const [selectedFriendId, setSelectedFriendId] = useState<string | null>(null);
    const [amount, setAmount] = useState<string>('');
    const [isPaying, setIsPaying] = useState<boolean>(true); // true = User pays Friend; false = Friend pays User

    const isDark = appearance === 'dark';
    const isSkeuomorphic = designPreference === 'skeuomorphic';
    const skeuo = isDark ? Skeuomorphic.dark : Skeuomorphic.light;

    // Filter friends with non-zero balances
    const friendsWithBalances = friends.filter(auth => Math.round(Math.abs(auth.balance) * 100) > 0);

    const handleSelectFriend = (friendId: string, balance: number) => {
        setSelectedFriendId(friendId);
        setAmount(Math.abs(balance).toFixed(2));
        setIsPaying(balance < 0);
    };

    const [saving, setSaving] = React.useState(false);
    const handleSettleSubmit = async () => {
        if (saving) return;
        if (!selectedFriendId || !amount) {
            Alert.alert("Error", "Please select a friend and enter an amount.");
            return;
        }

        const numericAmount = parseFloat(amount.replace(/,/g, ''));
        if (isNaN(numericAmount) || numericAmount <= 0) {
            Alert.alert("Error", "Please enter a valid amount greater than 0.");
            return;
        }

        const payerId = isPaying ? 'self' : selectedFriendId;
        const receiverId = isPaying ? selectedFriendId : 'self';

        try {
            setSaving(true);
            if (!await settleUp(payerId, receiverId, numericAmount)) return;
            Alert.alert("Success", "Settlement recorded successfully!", [
                { text: "OK", onPress: () => router.back() }
            ]);
        } catch (error: any) {
            Alert.alert("Error", error.message || "Failed to record settlement.");
        } finally {
            setSaving(false);
        }
    };

    if (selectedFriendId) {
        const friend = friends.find(f => f.id === selectedFriendId);
        if (!friend) return null;

        return (
            <View style={[styles.safeArea, { backgroundColor: isSkeuomorphic ? skeuo.background : colors.background }]}>
                <Stack.Screen options={{ headerShown: false }} />
                <KeyboardAvoidingView
                    style={{ flex: 1 }}
                    behavior={Platform.OS === 'ios' ? 'padding' : undefined}
                >
                    <ScreenHeader title="Record Settlement" onBack={() => setSelectedFriendId(null)} />

                    <ScrollView contentContainerStyle={styles.content}>
                        {isSkeuomorphic ? (
                            <View style={[styles.skeuoCardOuter, skeuo.outset.light]}>
                                <View style={[styles.skeuoCardInner, skeuo.outset.dark]}>
                                    <LinearGradient colors={skeuo.surfaceGradient} style={styles.skeuoCard}>
                                        <View style={[styles.fixedDirectionContainer, { backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.03)', borderRadius: 24 }]}>
                                            <Text style={[styles.fixedDirectionText, { color: isPaying ? colors.primary : colors.success }]}>
                                                {isPaying ? `You pay ${friend.name}` : `${friend.name} pays You`}
                                            </Text>
                                        </View>

                                        <View style={styles.amountContainer}>
                                            <Text style={[styles.amountLabel, { color: colors.textSecondary }]}>Amount to settle</Text>
                                            <TextInput
                                                style={[styles.amountInput, { color: colors.text }]}
                                                value={amount}
                                                onChangeText={setAmount}
                                                keyboardType="decimal-pad"
                                                autoFocus
                                            />
                                            <Text style={[styles.currentBalanceInfo, { color: colors.textSecondary }]}>
                                                Remaining balance: {formatCurrency(Math.abs(friend.balance))}
                                            </Text>
                                        </View>
                                    </LinearGradient>
                                </View>
                            </View>
                        ) : (
                            <GlassCard style={[styles.card, { backgroundColor: colors.surface }]}>
                                <View style={[styles.fixedDirectionContainer, { backgroundColor: 'rgba(150,150,150,0.1)', borderRadius: 12 }]}>
                                    <Text style={[styles.fixedDirectionText, { color: isPaying ? colors.primary : colors.success }]}>
                                        {isPaying ? `You pay ${friend.name}` : `${friend.name} pays You`}
                                    </Text>
                                </View>

                                <View style={styles.amountContainer}>
                                    <Text style={[styles.amountLabel, { color: colors.textSecondary }]}>Amount to settle</Text>
                                    <TextInput
                                        style={[styles.amountInput, { color: colors.text }]}
                                        value={amount}
                                        onChangeText={setAmount}
                                        keyboardType="decimal-pad"
                                        autoFocus
                                    />
                                    <Text style={[styles.currentBalanceInfo, { color: colors.textSecondary }]}>
                                        Remaining balance: {formatCurrency(Math.abs(friend.balance))}
                                    </Text>
                                </View>
                            </GlassCard>
                        )}
                    </ScrollView>

                    <View style={styles.footer}>
                        <VibrantButton
                            title={`Confirm Settlement`}
                            loading={saving}
                            disabled={saving}
                            onPress={handleSettleSubmit}
                        />
                    </View>
                </KeyboardAvoidingView>
            </View>
        );
    }

    return (
        <View style={[styles.safeArea, { backgroundColor: isSkeuomorphic ? skeuo.background : colors.background }]}>
            <Stack.Screen options={{ headerShown: false }} />
            <ScreenHeader title="Settle Up" />

            <ScrollView contentContainerStyle={styles.content}>
                {friendsWithBalances.length === 0 ? (
                    <View style={styles.emptyState}>
                        <Check size={48} color={colors.success} style={{ marginBottom: 16 }} />
                        <Text style={[styles.emptyStateTitle, { color: colors.text }]}>All Settled Up!</Text>
                        <Text style={[styles.emptyStateDesc, { color: colors.textSecondary }]}>
                            You don't have any pending balances with your friends.
                        </Text>
                    </View>
                ) : (
                    <>
                        <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>Select a friend to settle with</Text>
                        {isSkeuomorphic ? (
                            <View style={[styles.skeuoCardOuter, skeuo.outset.light]}>
                                <View style={[styles.skeuoCardInner, skeuo.outset.dark]}>
                                    <LinearGradient colors={skeuo.surfaceGradient} style={styles.skeuoListCard}>
                                        {friendsWithBalances.map((friend, index) => (
                                            <Pressable
                                                key={friend.id}
                                                style={[
                                                    styles.friendItem,
                                                    index < friendsWithBalances.length - 1 && { borderBottomWidth: 1, borderBottomColor: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.05)' }
                                                ]}
                                                onPress={() => handleSelectFriend(friend.id, friend.balance)}
                                            >
                                                <View style={styles.friendInfoRow}>
                                                    <View style={[styles.avatar, { backgroundColor: colors.primary + '20' }]}>
                                                        <User size={20} color={colors.primary} />
                                                    </View>
                                                    <Text style={[styles.friendName, { color: colors.text }]}>{friend.name}</Text>
                                                </View>
                                                <View style={styles.balanceInfo}>
                                                    <Text style={[
                                                        styles.balanceText,
                                                        { color: friend.balance > 0 ? colors.success : colors.error }
                                                    ]}>
                                                        {friend.balance > 0 ? 'Owes you ' : 'You owe '}
                                                        {formatCurrency(friend.balance)}
                                                    </Text>
                                                </View>
                                            </Pressable>
                                        ))}
                                    </LinearGradient>
                                </View>
                            </View>
                        ) : (
                            <GlassCard style={[styles.listCard, { backgroundColor: colors.surface }]}>
                                {friendsWithBalances.map((friend, index) => (
                                    <Pressable
                                        key={friend.id}
                                        style={[
                                            styles.friendItem,
                                            index < friendsWithBalances.length - 1 && { borderBottomWidth: 1, borderBottomColor: colors.border }
                                        ]}
                                        onPress={() => handleSelectFriend(friend.id, friend.balance)}
                                    >
                                        <View style={styles.friendInfoRow}>
                                            <View style={[styles.avatar, { backgroundColor: colors.primary + '20' }]}>
                                                <User size={20} color={colors.primary} />
                                            </View>
                                            <Text style={[styles.friendName, { color: colors.text }]}>{friend.name}</Text>
                                        </View>
                                        <View style={styles.balanceInfo}>
                                            <Text style={[
                                                styles.balanceText,
                                                { color: friend.balance > 0 ? colors.success : colors.error }
                                            ]}>
                                                {friend.balance > 0 ? 'Owes you ' : 'You owe '}
                                                {formatCurrency(friend.balance)}
                                            </Text>
                                        </View>
                                    </Pressable>
                                ))}
                            </GlassCard>
                        )}
                    </>
                )}
                <View style={{ height: 120 }} />
            </ScrollView>
        </View>
    );
}

const styles = StyleSheet.create({
    safeArea: { flex: 1 },
    content: {
        padding: 20,
        paddingBottom: 40,
    },
    emptyState: {
        alignItems: 'center',
        justifyContent: 'center',
        paddingTop: 60,
    },
    emptyStateTitle: {
        fontSize: 22,
        fontWeight: '700',
        marginBottom: 8,
    },
    emptyStateDesc: {
        fontSize: 16,
        textAlign: 'center',
        lineHeight: 24,
    },
    sectionTitle: {
        fontSize: 14,
        fontWeight: '600',
        textTransform: 'uppercase',
        marginBottom: 12,
        marginLeft: 4,
    },
    listCard: {
        padding: 0,
        overflow: 'hidden',
        borderRadius: 24,
    },
    skeuoListCard: {
        overflow: 'hidden',
        borderRadius: 24,
    },
    friendItem: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: 16,
    },
    friendInfoRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
    },
    avatar: {
        width: 40,
        height: 40,
        borderRadius: 20,
        alignItems: 'center',
        justifyContent: 'center',
    },
    friendName: {
        fontSize: 16,
        fontWeight: '600',
    },
    balanceInfo: {
        alignItems: 'flex-end',
    },
    balanceText: {
        fontSize: 14,
        fontWeight: '700',
    },
    card: {
        padding: 24,
        borderRadius: 24,
    },
    skeuoCard: {
        padding: 24,
        borderRadius: 24,
    },
    fixedDirectionContainer: {
        alignItems: 'center',
        marginBottom: 32,
        paddingVertical: 16,
    },
    fixedDirectionText: {
        fontWeight: '700',
        fontSize: 16,
    },
    amountContainer: {
        alignItems: 'center',
    },
    amountLabel: {
        fontSize: 14,
        fontWeight: '600',
        textTransform: 'uppercase',
        marginBottom: 16,
    },
    amountInput: {
        fontSize: 48,
        fontWeight: '800',
        textAlign: 'center',
        width: '100%',
        marginBottom: 16,
    },
    currentBalanceInfo: {
        fontSize: 14,
    },
    footer: {
        padding: 24,
        paddingBottom: 110,
    },
    skeuoCardOuter: {
        borderRadius: 24,
    },
    skeuoCardInner: {
        borderRadius: 24,
    }
});
