import { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, useColorScheme, View, type TextInputProps } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, { Easing, FadeInDown, FadeOut, LinearTransition, ReduceMotion } from 'react-native-reanimated';
import { ArrowLeftRight, ChevronRight, CreditCard, Plus, ReceiptText, Repeat, Wallet } from 'lucide-react-native';
import * as Crypto from 'expo-crypto';
import { cardTotals, localDate, minorUnits, nextMonthlyDate, validDate, walletLabel, type EntryKind } from '../lib/walletMath';
import { getThemeColors } from '../constants/Colors';
import { useWallet, type Card, type CardEntry, type Subscription } from '../store/useWallet';

const cardLayout = LinearTransition.duration(300).easing(Easing.inOut(Easing.cubic)).reduceMotion(ReduceMotion.System);
const revealDetails = FadeInDown.duration(215).withInitialValues({ opacity: 0, transform: [{ translateY: -8 }] }).reduceMotion(ReduceMotion.System);
const hideDetails = FadeOut.duration(120).reduceMotion(ReduceMotion.System);

const schemes = ['Visa', 'Mastercard', 'RuPay', 'Amex', 'Other'];
const currencies = ['INR', 'USD', 'EUR', 'GBP', 'CAD', 'AUD', 'SGD', 'AED'];
const kinds: { id: EntryKind; label: string }[] = [
    { id: 'purchase', label: 'Purchase' },
    { id: 'payment', label: 'Payment' },
    { id: 'refund', label: 'Refund' },
];
const cardColors = [
    ['#123A48', '#087A71'],
    ['#25305E', '#574DB0'],
    ['#522D48', '#9B4062'],
    ['#343B50', '#49688C'],
] as const;

type Editor =
    | { type: 'card'; id?: string; name: string; bank: string; scheme: string; last4: string; currency: string; limit: string; opening: string; statement: string; due: string }
    | { type: 'entry'; id?: string; label: string; amount: string; date: string; kind: EntryKind }
    | { type: 'subscription'; id?: string; cardId: string; label: string; amount: string; date: string; months: 1 | 12 };

function formattedDate(date: string) {
    return new Date(date + 'T12:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

function money(amount: number, currency: string) {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(amount / 100);
}

function amountInput(amount?: number) {
    return amount == null ? '' : (amount / 100).toFixed(2);
}

function dayNumber(value: string) {
    return /^\d{1,2}$/.test(value) && Number(value) >= 1 && Number(value) <= 31 ? Number(value) : null;
}

function useWalletColors() {
    return getThemeColors(useColorScheme() === 'dark' ? 'dark' : 'light', 'teal', true);
}

function StyledInput({ label, ...input }: TextInputProps & { label: string }) {
    const colors = useWalletColors();
    return <View style={styles.field}>
        <Text style={{ color: colors.textSecondary, fontWeight: '600' }}>{label}</Text>
        <TextInput accessibilityLabel={label} placeholderTextColor={colors.textSecondary} {...input}
            style={[styles.input, { color: colors.text, backgroundColor: colors.surface, borderColor: colors.border }]} />
    </View>;
}

function VibrantButton({ title, onPress, leftIcon }: { title: string; onPress: () => void; leftIcon?: React.ReactNode }) {
    return <Pressable accessibilityRole="button" onPress={onPress}
        style={({ pressed }) => [styles.primaryButton, { backgroundColor: '#087269', opacity: pressed ? 0.8 : 1 }]}>
        {leftIcon}
        <Text style={{ color: '#FFFFFF', fontWeight: '800', fontSize: 16 }}>{title}</Text>
    </Pressable>;
}

export default function WalletScreen() {
    const colors = useWalletColors();
    const wallet = useWallet();
    const [selectedId, setSelectedId] = useState<string>();
    const [tab, setTab] = useState<'wallet' | 'subscriptions'>('wallet');
    const [editor, setEditor] = useState<Editor>();
    const [error, setError] = useState('');
    const card = wallet.cards.find(item => item.id === selectedId);
    const entries = wallet.entries.filter(item => item.cardId === card?.id).sort((a, b) => b.date.localeCompare(a.date));
    const allSubscriptions = [...wallet.subscriptions].sort((a, b) => a.nextDate.localeCompare(b.nextDate));
    const subscriptions = allSubscriptions.filter(item => item.cardId === card?.id);
    const subscriptionCard = editor?.type === 'subscription' ? wallet.cards.find(item => item.id === editor.cardId) : undefined;
    const totals = card ? cardTotals(card.limit, card.openingBalance, entries) : undefined;
    const stackedCards = wallet.cards.map((item, index) => ({ item, index })).reverse();
    const panel = [styles.panel, {
        backgroundColor: colors.surface,
        borderColor: colors.border,
        borderTopColor: colors.background === '#E3ECF4' ? '#FFFFFF' : '#50555F',
    }];
    const divider = { borderTopColor: colors.border, borderTopWidth: StyleSheet.hairlineWidth };

    function editCard(item?: Card) {
        setError('');
        setEditor({
            type: 'card', id: item?.id, name: item?.name ?? '', bank: item?.bank ?? '',
            scheme: item?.scheme ?? 'Visa', last4: item?.last4 ?? '', currency: item?.currency ?? 'INR',
            limit: amountInput(item?.limit), opening: item?.openingBalance ? amountInput(item.openingBalance) : '',
            statement: String(item?.statementDay ?? ''), due: String(item?.dueDay ?? ''),
        });
    }

    function editEntry(item?: CardEntry) {
        setError('');
        setEditor({
            type: 'entry', id: item?.id, label: item?.label ?? '', kind: item?.kind ?? 'purchase',
            amount: amountInput(item?.amount), date: item?.date ?? localDate(),
        });
    }

    function editSubscription(item?: Subscription) {
        setError('');
        setEditor({
            type: 'subscription', id: item?.id,
            cardId: item?.cardId ?? (tab === 'wallet' ? card?.id : undefined) ?? wallet.cards[0]?.id ?? '',
            label: item?.label ?? '', months: item?.months ?? 1,
            amount: amountInput(item?.amount), date: item?.nextDate ?? localDate(),
        });
    }

    function save() {
        if (!editor) return;
        const id = editor.id ?? Crypto.randomUUID();
        if (editor.type === 'card') {
            const limit = minorUnits(editor.limit);
            const openingBalance = minorUnits(editor.opening || '0');
            const statementDay = dayNumber(editor.statement);
            const dueDay = dayNumber(editor.due);
            if (!walletLabel(editor.name) || !walletLabel(editor.bank)) return setError('Enter a card name and bank. Leave card numbers out of these fields.');
            if (editor.last4 && !/^\d{4}$/.test(editor.last4)) return setError('Enter exactly four digits or leave the field empty.');
            if (!limit || openingBalance == null) return setError('Enter a positive limit and a valid opening balance.');
            if (!statementDay || (editor.due && !dueDay)) return setError('Use a day of the month from 1 to 31.');
            wallet.saveCard({
                id, name: editor.name.trim(), bank: editor.bank.trim(), scheme: editor.scheme, last4: editor.last4,
                currency: editor.currency, limit, openingBalance, statementDay, dueDay,
            });
            if (!editor.id) setSelectedId(undefined);
        } else {
            const amount = minorUnits(editor.amount);
            if (!walletLabel(editor.label) || !amount) return setError('Enter a short label and a positive amount.');
            if (!validDate(editor.date)) return setError('Enter a valid date as YYYY-MM-DD.');
            if (editor.type === 'entry') {
                if (!card) return setError('Select a card first.');
                if (editor.date > localDate()) return setError('Enter the date the transaction happened.');
                wallet.saveEntry({ id, cardId: card.id, label: editor.label.trim(), amount, date: editor.date, kind: editor.kind });
            } else {
                if (!subscriptionCard) return setError('Select a card for this subscription.');
                wallet.saveSubscription({ id, cardId: subscriptionCard.id, label: editor.label.trim(), amount, nextDate: editor.date, months: editor.months });
            }
        }
        setEditor(undefined);
        setError('');
    }

    function remove(item: CardEntry | Subscription) {
        if (!editor?.id) return;
        Alert.alert('Remove this record?', item.label, [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Remove', style: 'destructive', onPress: () => {
                if ('kind' in item) wallet.removeEntry(item.id);
                else wallet.removeSubscription(item.id);
                setEditor(undefined);
                setError('');
            } },
        ]);
    }

    function textButton(label: string, action: () => void) {
        return <Pressable accessibilityRole="button" onPress={action} style={styles.textButton}><Text style={{ color: colors.primary, fontWeight: '700' }}>{label}</Text></Pressable>;
    }

    function chips<T extends string>(options: readonly { id: T; label: string }[], value: T, change: (item: T) => void) {
        return <View style={styles.chips}>{options.map(option => (
            <Pressable key={option.id} accessibilityRole="button" accessibilityState={{ selected: value === option.id }} onPress={() => change(option.id)}
                style={[styles.chip, { borderColor: value === option.id ? colors.primary : colors.border, backgroundColor: value === option.id ? colors.primary + '20' : colors.surface }]}>
                <Text style={{ color: value === option.id ? colors.primary : colors.text }}>{option.label}</Text>
            </Pressable>
        ))}</View>;
    }

    const activeRecord = editor?.type === 'entry'
        ? entries.find(item => item.id === editor.id)
        : editor?.type === 'subscription' ? allSubscriptions.find(item => item.id === editor.id) : undefined;

    function subscriptionRow(item: Subscription, showCard: boolean) {
        const linkedCard = wallet.cards.find(candidate => candidate.id === item.cardId);
        if (!linkedCard) return null;
        return <View key={item.id} style={divider}>
            <Pressable accessibilityRole="button" style={styles.record} onPress={() => editSubscription(item)}>
                <View style={[styles.recordIcon, { backgroundColor: colors.primary + '20' }]}><Repeat size={18} color={colors.primary} /></View>
                <View style={{ flex: 1 }}>
                    <Text style={{ color: colors.text, fontWeight: '700' }}>{item.label}</Text>
                    {showCard && <Text style={{ color: colors.textSecondary }}>{linkedCard.name}{linkedCard.last4 ? ` •••• ${linkedCard.last4}` : ''}</Text>}
                    <Text style={{ color: colors.textSecondary }}>Renews {formattedDate(item.nextDate)}</Text>
                </View>
                <Text style={{ color: colors.text }}>{money(item.amount, linkedCard.currency)} / {item.months === 1 ? 'mo' : 'yr'}</Text>
            </Pressable>
            {item.nextDate <= localDate() && textButton('Record renewal', () => wallet.recordRenewal(item.id, item.nextDate))}
        </View>;
    }

    function renderCardDetails(card: Card, totals: ReturnType<typeof cardTotals>) {
        return <Animated.View
            entering={revealDetails}
            exiting={hideDetails}
            style={styles.cardDetails}>
            <View style={panel}>
                <View style={styles.row}><Text style={[styles.section, { color: colors.text }]}>Card activity</Text>{textButton('Edit card', () => editCard(card))}</View>
                <View style={[styles.availableCredit, { backgroundColor: colors.primary + '14' }]}>
                    <Text style={{ color: colors.textSecondary }}>Estimated available credit</Text>
                    <Text style={[styles.availableAmount, { color: colors.primary }]}>{money(totals.available, card.currency)}</Text>
                </View>
                {[
                    ['Total purchases', money(totals.purchases, card.currency)],
                    ['Tracked balance', money(totals.balance, card.currency)],
                    ['Credit limit', money(card.limit, card.currency)],
                    ['Next statement', formattedDate(nextMonthlyDate(card.statementDay))],
                    ...(card.dueDay ? [['Next payment due', formattedDate(nextMonthlyDate(card.dueDay))]] : []),
                ].map(([label, value]) => <View key={label} style={[styles.metric, divider]}><Text style={{ color: colors.textSecondary }}>{label}</Text><Text style={{ color: colors.text, fontWeight: '700' }}>{value}</Text></View>)}
                <VibrantButton title="Add transaction" onPress={() => editEntry()} />
            </View>
            <View style={panel}>
                <View style={styles.row}><Text style={[styles.section, { color: colors.text }]}>Subscriptions</Text>{textButton('Add', () => editSubscription())}</View>
                {!subscriptions.length && <Text style={{ color: colors.textSecondary }}>No subscriptions on this card.</Text>}
                {subscriptions.map(item => subscriptionRow(item, false))}
            </View>
            <View style={panel}>
                <Text style={[styles.section, { color: colors.text }]}>Transactions</Text>
                {!entries.length && <Text style={{ color: colors.textSecondary }}>No transactions on this card.</Text>}
                {entries.map(item => <Pressable key={item.id} accessibilityRole="button" style={[styles.record, divider]} onPress={() => editEntry(item)}>
                    <View style={[styles.recordIcon, { backgroundColor: item.kind === 'purchase' ? '#F4D8B4' : '#C4ECE2' }]}>
                        {item.kind === 'purchase' ? <ReceiptText size={17} color="#934B1E" /> : <ArrowLeftRight size={17} color="#085D52" />}
                    </View>
                    <View style={{ flex: 1 }}><Text style={{ color: colors.text, fontWeight: '700' }}>{item.label}</Text><Text style={{ color: colors.textSecondary }}>{kinds.find(kind => kind.id === item.kind)?.label} · {formattedDate(item.date)}</Text></View>
                    <Text style={{ color: colors.text }}>{money(item.kind === 'purchase' ? item.amount : -item.amount, card.currency)}</Text>
                    <ChevronRight color={colors.textSecondary} size={16} />
                </Pressable>)}
            </View>
        </Animated.View>;
    }

    return <SafeAreaView style={[styles.screen, { backgroundColor: colors.background }]}>
        <ScrollView key={tab} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
            {!editor && <Text style={[styles.wordmark, { color: colors.text }]}>Splitty</Text>}
            <View style={styles.row}>
                <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>{editor ? (editor.type === 'card' ? 'Card details' : editor.type === 'entry' ? 'Transaction' : 'Subscription') : tab === 'wallet' ? 'Wallet' : 'Subscriptions'}</Text>
                {editor ? textButton('Cancel', () => { setEditor(undefined); setError(''); }) : wallet.cards.length > 0 && (
                    <Pressable accessibilityRole="button" onPress={() => tab === 'wallet' ? editCard() : editSubscription()}
                        style={({ pressed }) => [styles.addCard, { backgroundColor: colors.surface, borderColor: colors.border, opacity: pressed ? 0.75 : 1 }]}>
                        <Plus color={colors.primary} size={20} />
                        <Text style={{ color: colors.primary, fontWeight: '800' }}>{tab === 'wallet' ? 'Add card' : 'Add subscription'}</Text>
                    </Pressable>
                )}
            </View>
            {editor?.type === 'card' && <View style={styles.form}>
                <StyledInput label="Card name" value={editor.name} onChangeText={name => setEditor({ ...editor, name })} maxLength={60} />
                <StyledInput label="Bank" value={editor.bank} onChangeText={bank => setEditor({ ...editor, bank })} maxLength={60} />
                <StyledInput label="Last four digits (optional)" value={editor.last4} onChangeText={last4 => {
                    if (/^\d{0,4}$/.test(last4)) setEditor({ ...editor, last4 });
                }} keyboardType="number-pad" />
                <Text style={{ color: colors.textSecondary }}>Card network</Text>
                {chips(schemes.map(id => ({ id, label: id })), editor.scheme, scheme => setEditor({ ...editor, scheme }))}
                <Text style={{ color: colors.textSecondary }}>Currency</Text>
                {editor.id ? <Text style={{ color: colors.text }}>{editor.currency}</Text>
                    : chips(currencies.map(id => ({ id, label: id })), editor.currency, currency => setEditor({ ...editor, currency }))}
                <StyledInput label="Credit limit" value={editor.limit} onChangeText={limit => setEditor({ ...editor, limit })} keyboardType="decimal-pad" />
                <StyledInput label="Opening balance (optional)" value={editor.opening} onChangeText={opening => setEditor({ ...editor, opening })} keyboardType="decimal-pad" />
                <StyledInput label="Statement closing day (1–31)" value={editor.statement} onChangeText={statement => setEditor({ ...editor, statement })} keyboardType="number-pad" maxLength={2} />
                <StyledInput label="Payment due day (optional)" value={editor.due} onChangeText={due => setEditor({ ...editor, due })} keyboardType="number-pad" maxLength={2} />
            </View>}
            {editor && editor.type !== 'card' && <View style={styles.form}>
                {editor.type === 'entry' ? chips(kinds, editor.kind, kind => setEditor({ ...editor, kind }))
                    : chips([{ id: '1', label: 'Monthly' }, { id: '12', label: 'Yearly' }], String(editor.months), value => setEditor({ ...editor, months: value === '1' ? 1 : 12 }))}
                {editor.type === 'subscription' && tab === 'subscriptions' && <>
                    <Text style={{ color: colors.textSecondary }}>Card</Text>
                    {editor.id
                        ? <Text style={{ color: colors.text }}>{subscriptionCard?.name}</Text>
                        : chips(wallet.cards.map(item => ({ id: item.id, label: item.name + (item.last4 ? ` •••• ${item.last4}` : '') })), editor.cardId, cardId => setEditor({ ...editor, cardId }))}
                </>}
                <StyledInput label={editor.type === 'entry' ? 'Description' : 'Subscription name'} value={editor.label} onChangeText={label => setEditor({ ...editor, label })} maxLength={60} />
                <StyledInput label={`Amount (${editor.type === 'subscription' ? subscriptionCard?.currency : card?.currency})`} value={editor.amount} onChangeText={amount => setEditor({ ...editor, amount })} keyboardType="decimal-pad" />
                <StyledInput label={editor.type === 'entry' ? 'Transaction date (YYYY-MM-DD)' : 'Next renewal (YYYY-MM-DD)'} value={editor.date} onChangeText={date => setEditor({ ...editor, date })} keyboardType="numbers-and-punctuation" maxLength={10} />
            </View>}
            {editor && <>
                {!!error && <Text accessibilityRole="alert" style={{ color: colors.error }}>{error}</Text>}
                <VibrantButton title="Save" onPress={save} />
                {activeRecord && textButton('Remove record', () => remove(activeRecord))}
            </>}
            {!editor && tab === 'wallet' && wallet.cards.length === 0 && <View style={panel}>
                <CreditCard color={colors.primary} size={30} />
                <Text style={[styles.section, { color: colors.text }]}>Add your first card</Text>
                <Text style={{ color: colors.textSecondary }}>Track purchases and recurring charges by card. The last four digits are optional.</Text>
                <VibrantButton title="Add card" onPress={() => editCard()} leftIcon={<Plus size={18} color="white" />} />
            </View>}
            {!editor && tab === 'wallet' && stackedCards.length > 0 && (
                <View style={styles.stack}>
                    {stackedCards.map(({ item, index }, position) => {
                        const selected = item.id === selectedId;
                        const previous = stackedCards[position - 1]?.item;
                        const overlap = previous && previous.id !== selectedId;
                        const inset = Math.min(12, (stackedCards.length - 1 - position) * 5);
                        return (
                            <Animated.View key={item.id} layout={cardLayout} style={overlap ? styles.overlap : undefined}>
                                <Pressable accessibilityRole="button"
                                    accessibilityState={{ expanded: selected }}
                                    accessibilityHint={selected ? 'Hides card activity' : 'Shows card activity below'}
                                    onPress={() => setSelectedId(selected ? undefined : item.id)}
                                    style={({ pressed }) => [
                                        styles.cardShadow, { marginHorizontal: inset },
                                        pressed && styles.pressedCard,
                                    ]}>
                                    <LinearGradient colors={cardColors[index % cardColors.length]}
                                        start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.cardFace}>
                                        <View style={styles.cardHeading}>
                                            <View style={{ flex: 1, minWidth: 0 }}>
                                                <Text numberOfLines={2} style={styles.cardName}>{item.name}</Text>
                                                <Text numberOfLines={2} style={styles.cardMeta}>{item.bank}</Text>
                                            </View>
                                            <Text style={styles.cardNetwork}>{item.scheme}</Text>
                                        </View>
                                        {!!item.last4 && <Text style={styles.maskedNumber}>•••• {item.last4}</Text>}
                                    </LinearGradient>
                                </Pressable>
                                {selected && totals && renderCardDetails(item, totals)}
                            </Animated.View>
                        );
                    })}
                </View>
            )}
            {!editor && tab === 'subscriptions' && <View style={panel}>
                {allSubscriptions.length > 0
                    ? allSubscriptions.map(item => subscriptionRow(item, true))
                    : <>
                        <Text style={[styles.section, { color: colors.text }]}>No subscriptions yet</Text>
                        <Text style={{ color: colors.textSecondary }}>
                            {wallet.cards.length ? 'Add a recurring charge and choose the card it goes on.' : 'Add a card before tracking a subscription.'}
                        </Text>
                        {wallet.cards.length === 0 && <VibrantButton title="Add card" onPress={() => { setTab('wallet'); editCard(); }} />}
                    </>}
            </View>}
        </ScrollView>
        {!editor && <View style={[styles.tray, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            {([{ id: 'wallet', label: 'Wallet', Icon: Wallet }, { id: 'subscriptions', label: 'Subscriptions', Icon: Repeat }] as const)
                .map(({ id, label, Icon }) => {
                    const selected = tab === id;
                    return <Pressable key={id} accessibilityRole="tab" accessibilityState={{ selected }} onPress={() => setTab(id)}
                        style={({ pressed }) => [
                            styles.trayTab,
                            { backgroundColor: selected ? colors.primary + '19' : colors.surface, borderColor: selected ? colors.primary + '44' : colors.border },
                            !selected && styles.raisedTab,
                            pressed && styles.pressedCard,
                        ]}>
                        <Icon size={20} color={selected ? colors.primary : colors.textSecondary} />
                        <Text style={{ color: selected ? colors.primary : colors.textSecondary, fontWeight: '700', fontSize: 12 }}>{label}</Text>
                    </Pressable>;
                })}
        </View>}
    </SafeAreaView>;
}

const styles = StyleSheet.create({
    screen: { flex: 1 },
    tray: { flexDirection: 'row', gap: 8, padding: 8, borderWidth: StyleSheet.hairlineWidth, borderRadius: 21, marginHorizontal: 16, marginBottom: 4 },
    trayTab: { flex: 1, minHeight: 49, alignItems: 'center', justifyContent: 'center', borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, padding: 4, gap: 2 },
    raisedTab: { shadowColor: '#152D43', shadowOpacity: 0.17, shadowRadius: 3, shadowOffset: { width: 0, height: 2 } },
    content: { width: '100%', maxWidth: 620, alignSelf: 'center', padding: 18, paddingBottom: 28, gap: 16 },
    row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 },
    wordmark: { fontSize: 22, fontWeight: '800', letterSpacing: -0.6, marginBottom: 5 },
    title: { fontSize: 34, fontWeight: '800', letterSpacing: -0.8 },
    section: { fontSize: 18, fontWeight: '800' },
    textButton: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 4 },
    addCard: {
        minHeight: 44, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 13, gap: 6,
        borderRadius: 23, borderWidth: StyleSheet.hairlineWidth, shadowColor: '#152D43',
        shadowOpacity: 0.16, shadowRadius: 5, shadowOffset: { width: 0, height: 2 },
    },
    panel: {
        borderRadius: 20, padding: 15, gap: 7, borderWidth: StyleSheet.hairlineWidth,
        shadowColor: '#152D43', shadowOpacity: 0.17, shadowRadius: 6,
        shadowOffset: { width: 0, height: 3 },
    },
    stack: { paddingTop: 25, paddingBottom: 3 },
    cardDetails: { marginTop: 9, marginBottom: 13, gap: 10 },
    cardShadow: { borderRadius: 22, shadowColor: '#071E2B', shadowOpacity: 0.3, shadowRadius: 8, shadowOffset: { width: 0, height: 4 } },
    overlap: { marginTop: -22 },
    pressedCard: { transform: [{ scale: 0.99 }] },
    cardFace: {
        paddingHorizontal: 17, paddingTop: 14, paddingBottom: 33, borderRadius: 22,
        minHeight: 119, gap: 8, borderWidth: StyleSheet.hairlineWidth,
        borderTopColor: '#FFFFFF88', borderLeftColor: '#FFFFFF30', borderRightColor: '#00000024', borderBottomColor: '#00000055',
    },
    cardHeading: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
    cardName: { color: '#FFFFFF', fontSize: 23, fontWeight: '800', letterSpacing: -0.4 },
    maskedNumber: { color: '#FFFFFF', fontSize: 13, fontWeight: '600', letterSpacing: 0.8 },
    metric: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', paddingVertical: 7, gap: 6 },
    cardMeta: { color: '#E5EFF5', marginTop: 3, fontSize: 13 },
    cardNetwork: { color: '#FFFFFF', fontWeight: '800', fontSize: 14 },
    availableCredit: { padding: 12, borderRadius: 13, gap: 4 },
    availableAmount: { fontSize: 29, fontWeight: '800', fontVariant: ['tabular-nums'] },
    form: { gap: 4 },
    field: { marginBottom: 12, gap: 6 },
    input: { minHeight: 48, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 12, paddingVertical: 10 },
    primaryButton: { minHeight: 48, borderRadius: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, padding: 10 },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 12 },
    chip: { borderWidth: 1, borderRadius: 14, paddingHorizontal: 10, minHeight: 44, justifyContent: 'center' },
    record: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, paddingVertical: 6 },
    recordIcon: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
});
