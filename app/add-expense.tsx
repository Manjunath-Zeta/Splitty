import { prepareSplit } from '../lib/expenseMath';
import { billObjectPath } from '../lib/billStorage';
import { supabase } from '../lib/supabase';
import { ScreenHeader } from '../components/ScreenHeader';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import * as Crypto from 'expo-crypto';
import React, { useState, useEffect } from 'react';
import {
    View,
    Text,
    StyleSheet,
    ScrollView,
    Alert,
    Platform,
    KeyboardAvoidingView,
    Image,
    Modal,
    Pressable
} from 'react-native';
import { BasePalettes } from '../constants/Colors';
import { GlassCard } from '../components/GlassCard';
import { StyledInput } from '../components/StyledInput';
import { VibrantButton } from '../components/VibrantButton';
import { useSplittyStore } from '../store/useSplittyStore';
import { ChevronRight, Users, Landmark, Check, Plus, Minus, Repeat, X, Edit2, User } from 'lucide-react-native';
import { useRouter, useLocalSearchParams, Stack } from 'expo-router';
import { Frequency } from '../store/useSplittyStore';
import { Skeuomorphic } from '../constants/Colors';
import { LinearGradient } from 'expo-linear-gradient';
import * as ImagePicker from 'expo-image-picker';
import { Camera, Image as ImageIcon, Tag, Activity, FileText } from 'lucide-react-native';

import { FriendSelector } from '../components/FriendSelector';
import { SplitDetails } from '../components/SplitDetails';
import { CategoryIcon } from '../components/CategoryIcon';

export default function AddExpenseScreen() {
    const router = useRouter();
    const { id, groupId, friendId } = useLocalSearchParams<{ id?: string; groupId?: string; friendId?: string }>();
    const friends = useSplittyStore(state => state.friends);
    const groups = useSplittyStore(state => state.groups);
    const addExpense = useSplittyStore(state => state.addExpense);
    const editExpense = useSplittyStore(state => state.editExpense);
    const expenses = useSplittyStore(state => state.expenses);
    const appearance = useSplittyStore(state => state.appearance);
    const colors = useSplittyStore(state => state.colors);
    const formatCurrency = useSplittyStore(state => state.formatCurrency);
    const categories = useSplittyStore(state => state.categories);
    const unknownFriendNames = useSplittyStore(state => state.unknownFriendNames);
    const designPreference = useSplittyStore(state => state.designPreference);

    const isSkeuomorphic = designPreference === 'skeuomorphic';
    const isDark = appearance === 'dark';
    const skeuo = isDark ? Skeuomorphic.dark : Skeuomorphic.light;

    const [isEditing, setIsEditing] = useState(!id);

    const [description, setDescription] = useState('');
    const [amount, setAmount] = useState('');
    const [tagsInput, setTagsInput] = useState('');
    const [category, setCategory] = useState<string>('general');
    const [type, setType] = useState<'individual' | 'group' | 'personal'>(!id && groupId ? 'group' : 'individual');

    const [selectedIds, setSelectedIds] = useState<string[]>(() => {
        const preselected = !id && (groupId || friendId);
        return preselected ? [preselected] : [];
    });
    const [selectedGroupMembers, setSelectedGroupMembers] = useState<string[] | null>(null);

    const [payerId, setPayerId] = useState('self');
    const [splitType, setSplitType] = useState<'equal' | 'unequal'>('equal');
    const [manualAmounts, setManualAmounts] = useState<Record<string, string>>({});

    // Recurring State
    const [isRecurring, setIsRecurring] = useState(false);
    const [frequency, setFrequency] = useState<Frequency>('monthly');

    const [billUrl, setBillUrl] = useState<string | null>(null);
    const [localBillPreview, setLocalBillPreview] = useState<string | null>(null);
    const [signedReceipt, setSignedReceipt] = useState<{ reference: string; url: string } | null>(null);
    const [receiptUnavailable, setReceiptUnavailable] = useState(false);
    const billPreview = localBillPreview || (signedReceipt?.reference === billUrl ? signedReceipt?.url : null);
    const receiptUserId = useSplittyStore(state => state.session?.user.id);
    const [billSource, setBillSource] = useState<'camera' | 'gallery' | null>(null);
    const [isUploading, setIsUploading] = useState(false);
    const [showTagsInput, setShowTagsInput] = useState(false);
    const [isFullScreenVisible, setIsFullScreenVisible] = useState(false);
    const uploadBill = useSplittyStore(state => state.uploadBill);

    useEffect(() => {
        setSignedReceipt(null);
        setReceiptUnavailable(false);
        if (!billUrl || !receiptUserId) return;
        const path = billObjectPath(billUrl, process.env.EXPO_PUBLIC_SUPABASE_URL ?? '');
        if (!path) {
            setReceiptUnavailable(true);
            return;
        }
        let cancelled = false;
        async function signReceipt() {
            try {
                const { data, error } = await supabase.storage.from('bills').createSignedUrl(path!, 900);
                if (cancelled) return;
                if (error || !data?.signedUrl) setReceiptUnavailable(true);
                else {
                    setSignedReceipt({ reference: billUrl!, url: data.signedUrl });
                    setReceiptUnavailable(false);
                }
            } catch {
                if (!cancelled) setReceiptUnavailable(true);
            }
        }
        void signReceipt();
        const refresh = setInterval(signReceipt, 12 * 60_000);
        return () => {
            cancelled = true;
            clearInterval(refresh);
        };
    }, [billUrl, receiptUserId]);

    const selectedGroup = type === 'group' ? groups.find(group => group.id === selectedIds[0]) : undefined;
    const originalGroupExpense = type === 'group'
        ? expenses.find(expense => expense.id === id && expense.groupId === selectedIds[0])
        : undefined;
    const savedGroupMembers = originalGroupExpense?.splitWith ?? [];
    const groupMemberChoices = [...new Set([...(selectedGroup?.members ?? []), ...savedGroupMembers])]
        .filter(member => member !== 'self');
    const groupMembers = (selectedGroupMembers ?? (savedGroupMembers.length ? savedGroupMembers : groupMemberChoices))
        .filter(member => groupMemberChoices.includes(member));
    const participants = ['self', ...(type === 'group' ? groupMembers : type === 'individual' ? selectedIds : [])];

    const getName = (userId: string) => {
        if (userId === 'self') return 'You';
        return friends.find(friend => friend.id === userId || friend.linkedUserId === userId)?.name
            || unknownFriendNames[userId]
            || 'Group member';
    };

    const toggleSelection = (itemId: string) => {
        if (type === 'group') {
            if (selectedIds[0] === itemId) return;
            setSelectedIds([itemId]);
            setSelectedGroupMembers(null);
            setPayerId('self');
            setManualAmounts({});
        } else {
            const removing = selectedIds.includes(itemId);
            setSelectedIds(previous => removing ? previous.filter(value => value !== itemId) : [...previous, itemId]);
            if (removing && payerId === itemId) setPayerId('self');
        }
    };

    const toggleGroupMember = (member: string) => {
        const removing = groupMembers.includes(member);
        setSelectedGroupMembers(removing ? groupMembers.filter(value => value !== member) : [...groupMembers, member]);
        if (removing && payerId === member) setPayerId('self');
    };

    // Initialize Edit Mode
    useEffect(() => {
        if (id && isEditing) return;
        if (id) {
            setIsEditing(false); // Reset to view mode when loading an ID
            const expense = expenses.find(e => e.id === id);
            if (expense) {
                setDescription(expense.description);
                setAmount(expense.amount.toString());
                setPayerId(expense.payerId);
                // Also validate category exists, if not fall back to 'general'
                const validCategory = (categories || []).find(c => c.id === expense.category) ? expense.category : 'general';
                setCategory(validCategory);
                setSplitType(expense.splitType || 'equal');
                if (expense.tags && expense.tags.length > 0) {
                    setTagsInput(expense.tags.join(', '));
                    setShowTagsInput(true);
                }
                setBillUrl(expense.billUrl ?? null);
                setBillSource(expense.billUrl ? 'gallery' : null);

                if (expense.isPersonal) {
                    setType('personal');
                    setSelectedIds([]);
                } else if (expense.groupId) {
                    setType('group');
                    setSelectedIds([expense.groupId]);
                    setSelectedGroupMembers(null);
                } else if (expense.splitWith && expense.splitWith.length > 0) {
                    setType('individual');
                    setSelectedIds(expense.splitWith);
                }

                if (expense.splitDetails) {
                    const stringMap: Record<string, string> = {};
                    Object.entries(expense.splitDetails).forEach(([k, v]) => {
                        stringMap[k] = v.toString();
                    });
                    setManualAmounts(stringMap);
                }


            }
        } else {
            setIsEditing(true); // Default to editing if adding new
        }
    }, [id, expenses, categories]);

    // Reset logic when switching tabs
    const handleTypeChange = (newType: 'individual' | 'group' | 'personal') => {
        setType(newType);
        setSelectedIds([]);
        setSelectedGroupMembers(null);
        setPayerId('self');
        setManualAmounts({});
    };

    // Keep the same primary key if the server commits but the response is lost.
    const [requestId] = useState(() => Crypto.randomUUID());
    const [saving, setSaving] = useState(false);
    const splitInput = {
        amount: Number(amount),
        payerId,
        groupId: type === 'group' ? selectedIds[0] : undefined,
        splitWith: participants.filter(member => member !== 'self'),
        splitType: type === 'personal' ? 'equal' as const : splitType,
        splitDetails: type !== 'personal' && splitType === 'unequal'
            ? Object.fromEntries(participants.map(member => [member, Number(manualAmounts[member] || '0')]))
            : undefined,
    };

    let splitPreview: ReturnType<typeof prepareSplit> | undefined;
    let splitError: string | undefined;
    if (isEditing && type !== 'personal' && participants.length > 1 && amount.trim()) {
        try {
            splitPreview = prepareSplit(splitInput);
        } catch (error) {
            splitError = error instanceof Error ? error.message : 'Check the split amounts.';
        }
    }

    const handleSave = async () => {
        if (saving || isUploading) return;
        if (!description || !amount) {
            Alert.alert('Error', 'Please enter a description and amount');
            return;
        }
        if (type !== 'personal' && selectedIds.length === 0) {
            Alert.alert('Error', 'Please select at least one friend/group for the split');
            return;
        }

        if (!Number.isFinite(splitInput.amount) || splitInput.amount <= 0) {
            Alert.alert('Invalid amount', 'Enter a positive amount.');
            return;
        }

        if (type === 'group' && ((!selectedGroup && !originalGroupExpense) || participants.length < 2)) {
            Alert.alert('Select group members', 'Choose at least one other member. If none are listed, add them to the group first.');
            return;
        }

        if (splitError) {
            Alert.alert('Check the split', splitError);
            return;
        }

        const tagsArray = tagsInput
            .split(',')
            .map(t => t.trim().toLowerCase())
            .filter(t => t.length > 0);

        const expenseData = {
            description,
            ...splitInput,
            category,
            isPersonal: type === 'personal',
            tags: tagsArray,
            billUrl: billUrl || undefined
        };

        setSaving(true);
        try {
            const saved = id
                ? await editExpense(id, expenseData)
                : await addExpense(expenseData, { requestId, frequency: isRecurring ? frequency : undefined });
            if (saved) router.back();
        } catch (error) {
            const message = error instanceof Error ? error.message : 'Check your connection and retry.';
            if (Platform.OS === 'web') window.alert(message);
            else Alert.alert('Unable to confirm save', message);
        } finally {
            setSaving(false);
        }
    };

    const pickImage = async (useCamera: boolean) => {
        try {
            const permissionResult = useCamera 
                ? await ImagePicker.requestCameraPermissionsAsync() 
                : await ImagePicker.requestMediaLibraryPermissionsAsync();

            if (permissionResult.granted === false) {
                Alert.alert("Permission Required", `You need to allow ${useCamera ? 'camera' : 'media library'} access to add a bill.`);
                return;
            }

            const result = useCamera
                ? await ImagePicker.launchCameraAsync({
                    mediaTypes: ImagePicker.MediaTypeOptions.Images,
                    allowsEditing: true,
                    quality: 0.7,
                })
                : await ImagePicker.launchImageLibraryAsync({
                    mediaTypes: ImagePicker.MediaTypeOptions.Images,
                    allowsEditing: true,
                    quality: 0.7,
                });

            if (!result.canceled) {
                const localUri = result.assets[0].uri;
                setIsUploading(true);
                setLocalBillPreview(localUri);
                setBillSource(useCamera ? 'camera' : 'gallery'); // Track the source
                
                const objectPath = await uploadBill(localUri);
                if (objectPath) {
                    setBillUrl(objectPath);
                } else {
                    Alert.alert("Upload Failed", "Failed to upload the bill image to the cloud.");
                }
                setLocalBillPreview(null);
                setIsUploading(false);
            }
        } catch (error) {
            console.error("Error picking image:", error);
            setLocalBillPreview(null);
            setIsUploading(false);
        }
    };

    // Derived calculations for feedback
    const numericAmount = parseFloat(amount || '0');
    let currentSplitTotal = 0;
    if (splitType === 'unequal') {
        currentSplitTotal = participants.reduce((acc, pId) => {
            return acc + (parseFloat(manualAmounts[pId] || '0') || 0);
        }, 0);
    }
    const remainingAmount = numericAmount - currentSplitTotal;

        return (
            <SafeAreaProvider>
            <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.background }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
                <Stack.Screen options={{ headerShown: false }} />
                <ScreenHeader
                    title={id ? (isEditing ? 'Edit Expense' : 'Expense Details') : 'New Expense'}
                    close
                    rightAction={id && !isEditing ? {
                        label: 'Edit expense',
                        icon: <Edit2 size={21} color={colors.primary} />,
                        onPress: () => setIsEditing(true),
                    } : undefined}
                />
                <ScrollView style={styles.container} contentContainerStyle={{ paddingBottom: 100 }} keyboardShouldPersistTaps="handled">
                    <View style={isSkeuomorphic ? [styles.skeuoCardWrapper, skeuo.outset.light] : null}>
                        <View style={isSkeuomorphic ? [styles.skeuoCardInner, skeuo.outset.dark] : null}>
                            <LinearGradient
                                colors={isSkeuomorphic ? skeuo.surfaceGradient : ['transparent', 'transparent']}
                                style={[styles.card, { padding: 20, borderRadius: 24 }, !isSkeuomorphic && { backgroundColor: colors.surface }]}
                            >
                                <View style={styles.inputRow}>
                                    <StyledInput
                                        label="Description"
                                        placeholder="What for?"
                                        value={description}
                                        onChangeText={setDescription}
                                        containerStyle={{ flex: 2, marginBottom: 0 }}
                                        editable={isEditing}
                                        style={isSkeuomorphic ? { backgroundColor: 'transparent' } : null}
                                    />
                                    <View style={styles.gap} />
                                    <StyledInput
                                        label="Amount"
                                        placeholder="0.00"
                                        value={amount}
                                        onChangeText={setAmount}
                                        keyboardType="numeric"
                                        containerStyle={{ flex: 1, marginBottom: 0 }}
                                        editable={isEditing}
                                        style={isSkeuomorphic ? { backgroundColor: 'transparent' } : null}
                                    />
                                </View>
                                    <View style={styles.actionRow}>
                                        <View style={{ flexDirection: 'row', gap: 12 }}>
                                            <Pressable 
                                                style={[styles.iconButton, showTagsInput && { backgroundColor: colors.primary + '20', borderColor: colors.primary }]} 
                                                onPress={() => setShowTagsInput(!showTagsInput)}
                                            >
                                                <Tag size={20} color={showTagsInput ? colors.primary : colors.textSecondary} />
                                            </Pressable>
                                            <Pressable 
                                                style={[styles.iconButton, (billUrl && billSource === 'gallery') && { backgroundColor: colors.primary + '20', borderColor: colors.primary }]} 
                                                onPress={() => pickImage(false)}
                                                disabled={!isEditing}
                                            >
                                                <ImageIcon size={20} color={(billUrl && billSource === 'gallery') ? colors.primary : colors.textSecondary} />
                                            </Pressable>
                                            <Pressable 
                                                style={[styles.iconButton, (billUrl && billSource === 'camera') && { backgroundColor: colors.primary + '20', borderColor: colors.primary }]} 
                                                onPress={() => pickImage(true)}
                                                disabled={!isEditing}
                                            >
                                                <Camera size={20} color={(billUrl && billSource === 'camera') ? colors.primary : colors.textSecondary} />
                                            </Pressable>
                                        </View>
                                        
                                        {(billUrl || isUploading) && (
                                            <Pressable 
                                                onPress={() => {
                                                    if (isEditing && !isUploading) {
                                                        setBillUrl(null);
                                                        setBillSource(null);
                                                    }
                                                }} 
                                                style={[styles.billPreview, { backgroundColor: colors.primary + '15' }]}
                                                disabled={!isEditing || isUploading}
                                            >
                                                {isUploading ? (
                                                    <Activity size={16} color={colors.primary} />
                                                ) : (
                                                    <FileText size={16} color={colors.primary} />
                                                )}
                                                <Text style={[styles.billText, { color: colors.primary }]} numberOfLines={1}>
                                                    {isUploading ? 'Uploading...' : 'Bill Attached'}
                                                </Text>
                                                {isEditing && !isUploading && <X size={14} color={colors.primary} />}
                                            </Pressable>
                                        )}
                                    </View>

                                    {billPreview && (
                                        <Pressable 
                                            style={styles.imageContainer} 
                                            onPress={() => setIsFullScreenVisible(true)}
                                        >
                                            <Image 
                                                source={{ uri: billPreview }}
                                                style={styles.thumbnail} 
                                                resizeMode="cover"
                                            />
                                            {isUploading && (
                                                <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.3)', justifyContent: 'center', alignItems: 'center' }]}>
                                                    <Activity size="small" color="white" />
                                                </View>
                                            )}
                                            {!isEditing && (
                                                <Text style={[styles.viewModeHint, { color: colors.textSecondary }]}>Tap to view full bill</Text>
                                            )}
                                        </Pressable>
                                    )}

                                    {!!billUrl && receiptUnavailable && (
                                        <Text style={[styles.viewModeHint, { color: colors.textSecondary }]}>Receipt unavailable</Text>
                                    )}

                                    {showTagsInput && (
                                        <View style={{ marginTop: 12 }}>
                                            <StyledInput
                                                label="Tags"
                                                placeholder="food, trip, birthday"
                                                value={tagsInput}
                                                onChangeText={setTagsInput}
                                                containerStyle={{ marginBottom: 0 }}
                                                editable={isEditing}
                                                style={isSkeuomorphic ? { backgroundColor: 'transparent' } : null}
                                                autoFocus
                                            />
                                        </View>
                                    )}
                            </LinearGradient>
                        </View>
                    </View>

                    <Text style={[styles.sectionTitle, { color: colors.text }]}>Split with</Text>

                    <View style={isSkeuomorphic ? [styles.skeuoTabContainer, skeuo.inset.dark] : [styles.tabContainer, { backgroundColor: colors.surface }]}>
                        <View style={isSkeuomorphic ? [styles.skeuoTabInner, skeuo.inset.light] : { flexDirection: 'row', flex: 1 }}>
                            <Pressable
                                style={[
                                    styles.tab,
                                    type === 'individual' && { backgroundColor: isSkeuomorphic ? 'transparent' : colors.primary },
                                    isSkeuomorphic && type === 'individual' && [styles.skeuoActiveTab, skeuo.outset.light],
                                    !isEditing && { opacity: 0.7 }
                                ]}
                                onPress={() => handleTypeChange('individual')}
                                disabled={!isEditing}
                            >
                                <View style={isSkeuomorphic && type === 'individual' ? [styles.skeuoActiveTabInner, skeuo.outset.dark] : { flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                    <Landmark size={20} color={type === 'individual' ? (isSkeuomorphic ? colors.primary : 'white') : colors.textSecondary} />
                                    <Text style={[styles.tabText, { color: type === 'individual' ? (isSkeuomorphic ? colors.primary : 'white') : colors.textSecondary }]}>Friends</Text>
                                </View>
                            </Pressable>
                            <Pressable
                                style={[
                                    styles.tab,
                                    type === 'group' && { backgroundColor: isSkeuomorphic ? 'transparent' : colors.primary },
                                    isSkeuomorphic && type === 'group' && [styles.skeuoActiveTab, skeuo.outset.light],
                                    !isEditing && { opacity: 0.7 }
                                ]}
                                onPress={() => handleTypeChange('group')}
                                disabled={!isEditing}
                            >
                                <View style={isSkeuomorphic && type === 'group' ? [styles.skeuoActiveTabInner, skeuo.outset.dark] : { flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                    <Users size={20} color={type === 'group' ? (isSkeuomorphic ? colors.primary : 'white') : colors.textSecondary} />
                                    <Text style={[styles.tabText, { color: type === 'group' ? (isSkeuomorphic ? colors.primary : 'white') : colors.textSecondary }]}>Groups</Text>
                                </View>
                            </Pressable>
                            <Pressable
                                style={[
                                    styles.tab,
                                    type === 'personal' && { backgroundColor: isSkeuomorphic ? 'transparent' : colors.primary },
                                    isSkeuomorphic && type === 'personal' && [styles.skeuoActiveTab, skeuo.outset.light],
                                    !isEditing && { opacity: 0.7 }
                                ]}
                                onPress={() => handleTypeChange('personal')}
                                disabled={!isEditing}
                            >
                                <View style={isSkeuomorphic && type === 'personal' ? [styles.skeuoActiveTabInner, skeuo.outset.dark] : { flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                    <User size={20} color={type === 'personal' ? (isSkeuomorphic ? colors.primary : 'white') : colors.textSecondary} />
                                    <Text style={[styles.tabText, { color: type === 'personal' ? (isSkeuomorphic ? colors.primary : 'white') : colors.textSecondary }]}>Personal</Text>
                                </View>
                            </Pressable>
                        </View>
                    </View>

                    {type !== 'personal' && (
                        <FriendSelector
                            type={type}
                            friends={friends}
                            groups={groups}
                            selectedIds={selectedIds}
                            onToggle={toggleSelection}
                            disabled={!isEditing}
                        />
                    )}



                    {type === 'group' && selectedIds.length > 0 && (
                        <View style={styles.memberPanel}>
                            <Text style={[styles.sectionTitle, { color: colors.text }]}>Group members in this split</Text>
                            {groupMemberChoices.length ? (
                                <View style={styles.memberList}>
                                    <Text style={[styles.memberHint, { color: colors.textSecondary }]}>You’re included</Text>
                                    {groupMemberChoices.map(member => {
                                        const checked = groupMembers.includes(member);
                                        return (
                                            <Pressable
                                                key={member}
                                                accessibilityRole="checkbox"
                                                accessibilityState={{ checked, disabled: !isEditing }}
                                                disabled={!isEditing || saving}
                                                onPress={() => toggleGroupMember(member)}
                                                style={[styles.memberChip, {
                                                    backgroundColor: checked ? colors.primary + '18' : colors.surface,
                                                    borderColor: checked ? colors.primary : colors.border,
                                                }]}
                                            >
                                                {checked && <Check size={16} color={colors.primary} />}
                                                <Text style={{ color: colors.text }}>{getName(member)}</Text>
                                            </Pressable>
                                        );
                                    })}
                                </View>
                            ) : (
                                <Text style={[styles.memberHint, { color: colors.textSecondary }]}>
                                    This group has no other members yet. Add them in Groups before splitting an expense.
                                </Text>
                            )}
                        </View>
                    )}

                    <Text style={[styles.sectionTitle, { color: colors.text }]}>Category</Text>
                    <View style={{ marginBottom: 24 }}>
                        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipScroll}>
                            {(categories || []).slice(0, 50).map(cat => (
                                <Pressable
                                    key={cat.id}
                                    style={[
                                        styles.chip,
                                        !isSkeuomorphic && { backgroundColor: colors.background, borderColor: colors.border },
                                        !isSkeuomorphic && category === cat.id && { backgroundColor: cat.color, borderColor: cat.color },
                                        isSkeuomorphic && (category === cat.id ? skeuo.outset.light : skeuo.inset.dark),
                                        isSkeuomorphic && { borderWidth: 0 },
                                        !isEditing && { opacity: 0.7 }
                                    ]}
                                    onPress={() => setCategory(cat.id)}
                                    disabled={!isEditing}
                                >
                                    <View style={isSkeuomorphic ? (category === cat.id ? [styles.skeuoChipInner, skeuo.outset.dark] : [styles.skeuoChipInner, skeuo.inset.light]) : { flexDirection: 'row', alignItems: 'center' }}>
                                        <CategoryIcon name={cat.icon} size={16} color={category === cat.id ? (isSkeuomorphic ? cat.color : 'white') : colors.textSecondary} />
                                        <Text style={[
                                            styles.chipText,
                                            { color: colors.textSecondary },
                                            category === cat.id && { color: isSkeuomorphic ? colors.text : 'white', fontWeight: 'bold' },
                                            { marginLeft: 6 }
                                        ]}>
                                            {cat.label}
                                        </Text>
                                    </View>
                                </Pressable>
                            ))}
                        </ScrollView>
                    </View>

                    {
                        participants.length > 1 && type !== 'personal' && (
                            <SplitDetails
                                participants={participants}
                                payerId={payerId}
                                setPayerId={setPayerId}
                                splitType={splitType}
                                setSplitType={setSplitType}
                                manualAmounts={manualAmounts}
                                setManualAmounts={setManualAmounts}
                                remainingAmount={remainingAmount}
                                amount={amount}
                                getName={getName}
                                disabled={!isEditing}
                            />
                        )
                    }

                    {!id && (
                        <View style={styles.recurringContainer}>
                            <Pressable
                                style={styles.recurringRow}
                                onPress={() => setIsRecurring(!isRecurring)}
                            >
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                                    <Repeat size={20} color={isRecurring ? colors.primary : colors.textSecondary} />
                                    <Text style={[styles.label, { marginBottom: 0, color: isRecurring ? colors.primary : colors.textSecondary }]}>Repeat this expense</Text>
                                </View>
                                <View style={[styles.checkbox, { borderColor: colors.textSecondary }, isRecurring && { backgroundColor: colors.primary, borderColor: colors.primary }]}>
                                    {isRecurring && <Check size={14} color="white" />}
                                </View>
                            </Pressable>

                            {isRecurring && (
                                <View style={styles.frequencyRow}>
                                    {(['daily', 'weekly', 'monthly'] as Frequency[]).map((freq) => (
                                        <Pressable
                                            key={freq}
                                            style={[
                                                styles.freqChip,
                                                { borderColor: colors.border },
                                                frequency === freq && { backgroundColor: colors.primary, borderColor: colors.primary }
                                            ]}
                                            onPress={() => setFrequency(freq)}
                                        >
                                            <Text style={[styles.freqText, { color: colors.textSecondary }, frequency === freq && { color: 'white', fontWeight: '600' }]}>
                                                {freq.charAt(0).toUpperCase() + freq.slice(1)}
                                            </Text>
                                        </Pressable>
                                    ))}
                                </View>
                            )}
                        </View>
                    )}

                    {(splitPreview || splitError) && (
                        <View style={[styles.splitPreview, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                            <Text accessibilityRole="header" style={[styles.previewTitle, { color: colors.text }]}>Split summary</Text>
                            <Text style={{ color: colors.textSecondary }}>Paid by {getName(payerId)}</Text>
                            {splitError ? (
                                <Text style={{ color: colors.error }}>{splitError}</Text>
                            ) : (
                                Object.entries(splitPreview?.splitDetails ?? {}).map(([member, share]) => (
                                    <View key={member} style={styles.previewRow}>
                                        <Text style={[styles.previewName, { color: colors.text }]}>{getName(member)}</Text>
                                        <Text style={[styles.previewAmount, { color: colors.text }]}>{formatCurrency(share)}</Text>
                                    </View>
                                ))
                            )}
                        </View>
                    )}

                    {isEditing && (
                        <VibrantButton
                            title={id ? "Update Expense" : "Save Expense"}
                            loading={saving}
                            disabled={saving || isUploading}
                            onPress={handleSave}
                            style={styles.saveButton}
                        />
                    )}
                </ScrollView >

                <Modal visible={isFullScreenVisible} transparent={true} animationType="fade">
                    <View style={{ flex: 1, backgroundColor: 'black', justifyContent: 'center', alignItems: 'center' }}>
                        <Pressable 
                            style={{ position: 'absolute', top: 50, right: 20, zIndex: 10, padding: 10 }}
                            onPress={() => setIsFullScreenVisible(false)}
                        >
                            <X size={30} color="white" />
                        </Pressable>
                        {billPreview && (
                            <Image 
                                source={{ uri: billPreview }}
                                style={{ width: '100%', height: '80%' }} 
                                resizeMode="contain" 
                            />
                        )}
                    </View>
                </Modal>
            </KeyboardAvoidingView>
            </SafeAreaProvider>
    );
}

const styles = StyleSheet.create({
    container: {
        flex: 1,
        padding: 16, // Reduced from 20
    },
    header: {
        marginBottom: 16, // Reduced from 20
    },
    memberPanel: { marginTop: 6, marginBottom: 22 },
    memberList: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
    memberHint: { fontSize: 14, lineHeight: 20 },
    memberChip: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, paddingHorizontal: 12, borderRadius: 13, borderWidth: 1 },
    card: {
        marginBottom: 16, // Reduced from 24
    },
    sectionTitle: {
        fontSize: 17, // Slightly smaller
        fontWeight: '700',
        marginBottom: 12, // Reduced from 16
    },
    tabContainer: {
        flexDirection: 'row',
        borderRadius: 12,
        padding: 4,
        marginBottom: 12, // Reduced from 16
    },
    tab: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 10, // Reduced from 12
        gap: 6,
        borderRadius: 18,
    },
    activeTab: {
    },
    tabText: {
        fontWeight: '600',
        fontSize: 14,
    },
    activeTabText: {
        color: 'white',
    },
    splitPreview: { padding: 16, marginBottom: 12, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, gap: 8 },
    previewTitle: { fontSize: 16, fontWeight: '700' },
    previewRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8 },
    previewName: { flexShrink: 1 },
    previewAmount: { fontWeight: '600', fontVariant: ['tabular-nums'] },
    saveButton: {
        marginBottom: 110,
    },
    label: {
        fontSize: 14,
        marginBottom: 6, // Reduced
        fontWeight: '600',
    },
    checkbox: {
        width: 24,
        height: 24,
        borderRadius: 12,
        borderWidth: 2,
        alignItems: 'center',
        justifyContent: 'center',
    },
    chipScroll: {
        flexDirection: 'row',
        marginBottom: 4, // Reduced
    },
    chip: {
        paddingHorizontal: 14, // Reduced
        paddingVertical: 8,
        borderRadius: 18,
        marginRight: 8,
        flexDirection: 'row',
        alignItems: 'center',
        borderWidth: 1,
    },
    chipText: {
        fontSize: 13, // Reduced
    },
    warningText: {
        textAlign: 'center',
        fontStyle: 'italic',
        marginTop: 16,
        marginBottom: 16,
    },
    recurringContainer: {
        marginTop: 12, // Reduced
        paddingTop: 12,
        borderTopWidth: 1,
        borderTopColor: 'rgba(150,150,150,0.1)',
        marginBottom: 24, // Added to fix overlap with Save button
    },
    recurringRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingVertical: 6, // Reduced
    },
    frequencyRow: {
        flexDirection: 'row',
        marginTop: 8, // Reduced
        gap: 8,
    },
    freqChip: {
        flex: 1,
        alignItems: 'center',
        paddingVertical: 6,
        borderRadius: 18,
        borderWidth: 1,
    },
    activeFreqChip: {
    },
    freqText: {
        fontSize: 12,
    },
    activeFreqText: {
        color: 'white',
        fontWeight: '600',
    },
    inputRow: {
        flexDirection: 'row',
        alignItems: 'flex-start',
    },
    gap: {
        width: 12,
    },
    skeuoCardWrapper: {
        marginBottom: 16,
        borderRadius: 24,
    },
    skeuoCardInner: {
        borderRadius: 24,
    },
    skeuoTabContainer: {
        borderRadius: 24,
        padding: 4,
        marginBottom: 12,
    },
    skeuoTabInner: {
        flexDirection: 'row',
        flex: 1,
        borderRadius: 24,
    },
    skeuoActiveTab: {
        borderRadius: 18,
    },
    skeuoActiveTabInner: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 10,
        gap: 6,
        borderRadius: 18,
        width: '100%',
    },
    skeuoChipInner: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: 18,
    },
    actionRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginTop: 16,
    },
    iconButton: {
        width: 44,
        height: 44,
        borderRadius: 22,
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 1,
        borderColor: 'rgba(150,150,150,0.1)',
        backgroundColor: 'rgba(150,150,150,0.05)',
    },
    billPreview: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderRadius: 16,
        gap: 8,
        flex: 1,
        marginLeft: 16,
    },
    billText: {
        fontSize: 13,
        fontWeight: '600',
        flex: 1,
    },
    imageContainer: {
        marginTop: 16,
        borderRadius: 12,
        overflow: 'hidden',
        height: 120,
        width: '100%',
    },
    thumbnail: {
        width: '100%',
        height: '100%',
    },
    viewModeHint: {
        position: 'absolute',
        bottom: 8,
        right: 12,
        fontSize: 10,
        backgroundColor: 'rgba(0,0,0,0.5)',
        paddingHorizontal: 6,
        paddingVertical: 2,
        borderRadius: 4,
        color: 'white',
    },
});
