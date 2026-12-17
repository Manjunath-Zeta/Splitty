import { prepareSplit, restoreSplit, calculateBalances } from '../lib/expenseMath';
import { Alert, Appearance } from 'react-native';
import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Session } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { ThemeName, AppearanceMode, AccentName, getThemeColors, ThemeColors, AccentPalettes } from '../constants/Colors';
import { notificationService } from '../lib/NotificationService';
import { groupBudgetCategories } from '../lib/budgetAmounts';
import * as Crypto from 'expo-crypto';
import { CATEGORIES, Category } from '../constants/Categories';

// --- Phone Normalization Helper ---
const normalizePhone = (phone: string | undefined | null): string => {
    if (!phone) return '';
    // Remove all non-numeric characters and take only the last 10 digits
    const numeric = phone.replace(/\D/g, '');
    return numeric.length > 10 ? numeric.slice(-10) : numeric;
};

// --- ID Mapping Helpers ---
const mapToRealId = (localId: string, friends: Friend[], sessionUserId: string): string => {
    if (localId === 'self') return sessionUserId;
    const friend = friends.find(f => f.id === localId);
    return friend?.linkedUserId || localId; // Fallback to localId if not linked
};

const mapIdsToReal = (ids: string[], friends: Friend[], sessionUserId: string): string[] => {
    return ids.map(id => mapToRealId(id, friends, sessionUserId));
};

const mapSplitDetailsToReal = (details: Record<string, number>, friends: Friend[], sessionUserId: string): Record<string, number> => {
    const realDetails: Record<string, number> = {};
    Object.entries(details).forEach(([id, amount]) => {
        const realId = mapToRealId(id, friends, sessionUserId);
        realDetails[realId] = amount;
    });
    return realDetails;
};

// Both realtime and fetchData use the same participant snapshot.
function mapRowToExpense(e: ExpenseRow, friends: Friend[], userId: string, groups: Group[]): Expense {
    const local = (id: string) => id === userId ? 'self' : friends.find(f => f.linkedUserId === id)?.id ?? id;
    const details: Record<string, number> = {};
    for (const row of e.expense_participants ?? []) {
        const id = row.profile_id ?? row.friend_id;
        if (id) details[local(id)] = Number(row.amount);
    }
    for (const [id, value] of Object.entries(e.split_details ?? {})) details[local(id)] = Number(value);
    const named = friends.filter(f => f.name === e.payer_name);
    const payer = e.payer_id ?? e.payer_friend_id ?? (named.length === 1 ? named[0].id : null);
    return restoreSplit({
        id: e.id, description: e.description, amount: Number(e.amount),
        payerId: payer ? local(payer) : 'unknown',
        payerName: e.payer_name ?? undefined, groupId: e.group_id ?? undefined,
        splitWith: (e.split_with ?? []).map(local).filter(id => id !== 'self'),
        date: e.date, splitType: e.split_type, splitDetails: details, category: e.category,
        isSettlement: !!e.is_settlement, isPersonal: !!e.is_personal, tags: e.tags ?? [],
        createdBy: e.created_by ?? undefined, billUrl: e.bill_url ?? undefined
    }, groups.find(g => g.id === e.group_id)?.members);
}

// --------------------------

export interface Friend {
    id: string;
    name: string;
    balance: number;
    phone?: string;
    linkedUserId?: string;
    avatarUrl?: string;
}

export interface Group {
    id: string;
    name: string;
    members: string[]; // Friend IDs
    balance: number;
}

export interface Expense {
    id: string;
    description: string;
    amount: number;
    payerId: string;
    payerName?: string;
    groupId?: string;
    splitWith: string[]; // Friend IDs
    date: string;
    splitType?: 'equal' | 'unequal';
    splitDetails?: { [id: string]: number }; // ID -> Amount (ID can be 'self' or friendId)
    category: string;
    isSettlement?: boolean;
    createdBy?: string;
    isPersonal?: boolean;
    tags?: string[];
    billUrl?: string;
}

export interface MonthlyBudget {
    month: string; // e.g. "2023-11"
    categories: Record<string, number>; // Maps category ID to budget amount
}

export type Frequency = 'daily' | 'weekly' | 'monthly';

export interface RecurringExpense {
    isPersonal?: boolean;
    tags?: string[];
    id: string;
    description: string;
    amount: number;
    payerId: string;
    groupId?: string;
    splitWith: string[];
    splitType?: 'equal' | 'unequal';
    splitDetails?: { [id: string]: number };
    category: string;
    frequency: Frequency;
    nextDueDate: string; // ISO Date string
    active: boolean;
    billUrl?: string;
}

export interface ActivityLog {
    id: string;
    user_id: string;
    actor_id: string;
    entity_type: 'expense' | 'group' | 'settlement';
    entity_id: string;
    action: string;
    description: string;
    metadata?: {
        amount?: number;
        currency?: string;
        payer_name?: string;
        group_name?: string;
        split_type?: string;
        participants?: string[];
        [key: string]: any;
    };
    created_at: string;
    is_read: boolean;
}

// --- Supabase Table Interfaces ---
export interface ProfileRow {
    id: string;
    full_name: string | null;
    avatar_url: string | null;
    phone: string | null;
    email: string | null;
    preferences: any | null;
}

export interface FriendRow {
    id: string;
    name: string;
    user_id: string;
    phone: string | null;
    linked_user_id: string | null;
    avatar_url: string | null;
}

type ProfileDisplay = Pick<ProfileRow, 'id' | 'full_name' | 'avatar_url'>;

async function loadProfileDisplay(ids: string[]): Promise<ProfileDisplay[] | null> {
    const result = await supabase.rpc('get_profile_display', { profile_ids: ids }).returns();
    if (result.error?.code !== 'PGRST202') return result.data;
    // Older deployments may still serve these display fields through the profiles table.
    const { data } = await supabase.from('profiles').select('id, full_name, avatar_url').in('id', ids).returns();
    return data;
}

export interface ExpenseRow {
    payer_friend_id?: string;
    tags?: string[];
    id: string;
    description: string;
    amount: number;
    payer_id: string | null;
    payer_name: string | null;
    group_id: string | null;
    category: string;
    split_type: 'equal' | 'unequal';
    split_details: Record<string, number> | null;
    split_with: string[] | null;
    date: string;
    is_settlement: boolean;
    is_personal: boolean;
    created_at: string;
    created_by: string | null;
    bill_url: string | null;
    expense_participants?: ExpenseParticipantRow[];
}

export interface ExpenseParticipantRow {
    expense_id: string;
    profile_id: string | null;
    friend_id: string | null;
    amount: number;
}

export interface GroupRow {
    id: string;
    name: string;
    created_by: string;
    created_at: string;
    archived_by: string[] | null;
}

export interface GroupMemberRow {
    group_id: string;
    user_id: string;
}

export interface ActivityLogRow {
    id: string;
    user_id: string;
    actor_id: string;
    entity_type: 'expense' | 'group' | 'settlement';
    entity_id: string;
    action: string;
    description: string;
    metadata: any | null;
    created_at: string;
    is_read: boolean;
}

export interface CategoryRow {
    id: string;
    label: string;
    icon: string;
    color: string;
    default_budget: number;
}

export interface RecurringExpenseRow {
    payer_friend_id?: string;
    is_personal?: boolean;
    bill_url?: string;
    tags?: string[];
    id: string;
    description: string;
    amount: number;
    payer_id: string;
    group_id: string | null;
    split_with: string[] | null;
    split_type: 'equal' | 'unequal';
    split_details: Record<string, number> | null;
    category: string;
    frequency: string;
    next_due_date: string;
    active: boolean;
}

export interface MonthlyBudgetRow {
    id: string;
    user_id: string;
    month: string;
    category_id: string;
    amount: number;
}
// --------------------------

export interface UserProfile {
    name: string;
    email: string;
    phone?: string;
    avatar?: string;
}

type DisplayMode = 'system' | AppearanceMode;
type Design = 'existing' | 'skeuomorphic';
type Selection = { displayMode: DisplayMode; designPreference: Design; accent: AccentName };

function resolveStyle(selection: Selection, system = Appearance?.getColorScheme?.()) {
    const appearance = selection.displayMode === 'system'
        ? (system === 'dark' ? 'dark' : 'light') : selection.displayMode;
    return {
        displayMode: selection.displayMode, designPreference: selection.designPreference, accent: selection.accent,
        appearance, isDarkMode: appearance === 'dark',
        colors: getThemeColors(appearance, selection.accent, selection.designPreference === 'skeuomorphic')
    };
}

let styleRevision = 0;
let profilePreferenceQueue = Promise.resolve();
let budgetPreferenceRevision = 0;
let pendingBudgetPreferenceUser: string | undefined;
let pendingStyleUser: string | undefined;

function saveBudgetPreferences(get: () => SplittyState) {
    const { session, categoryOrder, hiddenBudgetCategories } = get();
    const userId = session?.user.id;
    const revision = ++budgetPreferenceRevision;
    if (!userId) return;

    pendingBudgetPreferenceUser = userId;
    profilePreferenceQueue = profilePreferenceQueue.then(async () => {
        if (revision !== budgetPreferenceRevision || get().session?.user.id !== userId) return;
        const { data, error } = await supabase.from('profiles').select('preferences').eq('id', userId).single();
        if (error || !data) throw error ?? new Error('Missing profile');
        if (revision !== budgetPreferenceRevision || get().session?.user.id !== userId) return;
        const result = await supabase.from('profiles').update({ preferences: {
            ...data.preferences, category_order: categoryOrder, hidden_categories: hiddenBudgetCategories
        } }).eq('id', userId);
        if (result.error) throw result.error;
        if (revision === budgetPreferenceRevision) pendingBudgetPreferenceUser = undefined;
    }).catch(() => {
        if (revision === budgetPreferenceRevision && get().session?.user.id === userId) {
            Alert.alert('Budget view saved locally', 'Change the category order or visibility again once online to sync it.');
        }
    });
}

function emptyAccountData() {
    return {
        friends: [], groups: [], expenses: [], recurringExpenses: [], budgets: [],
        activities: [], categories: CATEGORIES, categoryOrder: [], hiddenBudgetCategories: [],
        unknownFriendNames: {}, budgetAlertsSent: {}, userProfile: { name: '', email: '' },
    };
}

async function saveGroup(
    get: () => SplittyState,
    set: (update: (state: SplittyState) => Partial<SplittyState>) => void,
    id: string,
    name: string,
    members: string[],
    editing: boolean,
) {
    const userId = get().session?.user.id;
    if (!userId) throw new Error('Sign in before saving a group.');
    const { data, error } = await supabase.rpc('save_group', {
        group_key: id, group_name: name, member_ids: members.filter(member => member !== 'self'), editing,
    });
    if (error) throw new Error(error.message);
    if (!data || get().session?.user.id !== userId) throw new Error('Could not confirm the group save.');

    const saved = data as { id: string; name: string; registered: string[]; local_contacts: string[] };
    set(state => {
        const memberIds = saved.registered.map(profileId => profileId === userId
            ? 'self'
            : state.friends.find(friend => friend.linkedUserId === profileId)?.id ?? profileId);
        const previous = state.groups.find(group => group.id === saved.id);
        const group = {
            id: saved.id, name: saved.name,
            members: [...new Set([...memberIds, ...saved.local_contacts])],
            balance: previous?.balance ?? 0,
        };
        return { groups: previous
            ? state.groups.map(item => item.id === group.id ? group : item)
            : [...state.groups, group] };
    });
}

interface SplittyState {
    displayMode: DisplayMode;
    syncSystem: (mode: AppearanceMode) => void;
    updateStyle: (patch: Partial<Selection>) => void;
    session: Session | null;
    cachedAccountId: string | null;
    friends: Friend[];
    groups: Group[];
    expenses: Expense[];
    recurringExpenses: RecurringExpense[];
    activities: ActivityLog[];
    budgets: MonthlyBudget[];
    categories: Category[];
    categoryOrder: string[]; // Order of category IDs for the budgets page
    setCategoryOrder: (order: string[]) => void;
    hiddenBudgetCategories: string[]; // Category IDs hidden from budget view
    toggleCategoryBudgetVisibility: (categoryId: string) => void;
    addCategory: (category: Omit<Category, 'id'>, applyToAllMonths?: boolean) => void;
    updateCategory: (id: string, updates: Partial<Category>, applyToAllMonths?: boolean) => void;
    deleteCategory: (categoryId: string) => void;
    getCategoryById: (categoryId: string) => Category;
    saveMonthBudget: (month: string, changes: Record<string, number>) => Promise<void>;
    getMonthBudgetHistory: (month: string) => Record<string, number>;
    suggestMonthBudget: (month: string) => Record<string, number>;
    addExpense: (expense: Omit<Expense, 'id' | 'date'>, options?: {
        frequency?: Frequency;
        occurrence?: RecurringExpense;
        editId?: string;
        requestId?: string;
    }) => Promise<boolean>;
    deleteExpense: (id: string) => Promise<void>;
    editExpense: (id: string, updates: Omit<Expense, 'id' | 'date'>) => Promise<boolean>;
    deleteRecurringExpense: (id: string) => Promise<void>;
    checkRecurringExpenses: () => Promise<number>;
    addFriend: (name: string, linkedUserId?: string, phone?: string) => Promise<string>;
    editFriend: (id: string, name: string, avatarUrl?: string) => Promise<void>;
    addGroup: (name: string, members: string[], requestId: string) => Promise<void>;
    deleteFriend: (id: string) => Promise<void>;
    deleteGroup: (id: string) => Promise<void>;
    editGroup: (id: string, name: string, members: string[]) => Promise<void>;
    userProfile: UserProfile;
    updateUserProfile: (profile: Partial<UserProfile>) => void;
    clearData: () => void;
    theme: ThemeName; // Deprecated: use accent instead
    setTheme: (theme: ThemeName) => void;
    appearance: AppearanceMode;
    setAppearance: (mode: DisplayMode) => void;
    accent: AccentName;
    setAccent: (accent: AccentName) => void;
    isDarkMode: boolean;
    toggleTheme: () => void; // Now toggles appearance
    colors: ThemeColors; // Helper to get merged colors directly from store
    currency: string;
    setCurrency: (currency: string) => void;
    getCurrencySymbol: () => string;
    formatCurrency: (amount: number) => string;
    settleUp: (payerId: string, receiverId: string, amount: number, groupId?: string) => Promise<boolean>;
    signOut: () => Promise<void>;
    subscribeToChanges: () => () => void;
    // Notifications
    notificationsEnabled: boolean;
    setNotificationsEnabled: (enabled: boolean) => void;
    initNotifications: () => Promise<void>;
    // View Preferences
    dashboardViewPreference: 'tree' | 'list';
    setDashboardViewPreference: (pref: 'tree' | 'list') => void;
    unknownFriendNames: Record<string, string>;
    isRefreshing: boolean;
    fetchData: () => Promise<void>;
    setSession: (session: Session | null) => void;
    isRolloverEnabled: boolean;
    setRolloverEnabled: (enabled: boolean) => void;
    budgetAlertsSent: Record<string, boolean>;
    designPreference: 'existing' | 'skeuomorphic';
    setDesignPreference: (pref: 'existing' | 'skeuomorphic') => void;
    uploadBill: (uri: string) => Promise<string | null>;
}

export const useSplittyStore = create<SplittyState>()(
    persist(
        (set, get) => ({
            session: null,
            cachedAccountId: null,
            friends: [],
            groups: [],
            expenses: [],
            activities: [],
            budgets: [],
            categories: CATEGORIES,
            categoryOrder: [],
            hiddenBudgetCategories: [],
            unknownFriendNames: {},
            isRefreshing: false,
            notificationsEnabled: true,
            dashboardViewPreference: 'list',
            isRolloverEnabled: false,
            currency: 'USD',
            ...resolveStyle({ displayMode: 'system', designPreference: 'skeuomorphic', accent: 'teal' }),
            userProfile: { name: '', email: '' },
            budgetAlertsSent: {},
            theme: 'light',
            setSession: (session) => set(state => {
                const cachedAccountId = session?.user.id ?? null;
                return state.cachedAccountId === cachedAccountId && cachedAccountId !== null
                    ? { session }
                    : { ...emptyAccountData(), session, cachedAccountId };
            }),
            fetchData: async () => {
                const beforeStyle = styleRevision;
                const beforeBudgetPreference = budgetPreferenceRevision;
                const { session, isRefreshing, expenses: beforeRefresh, friends: beforeFriends, groups: beforeGroups, budgets: budgetsBeforeRefresh } = get();
                if (!session?.user || isRefreshing) return;
                const userId = session.user.id;
                set({ isRefreshing: true });
                try {
                    // Fallback: Populate from session metadata first
                    const meta = session.user.user_metadata;
                    let userProfile: UserProfile = {
                        name: meta?.full_name || meta?.name || 'New User',
                        email: session.user.email || '',
                        avatar: meta?.avatar_url || meta?.picture || '',
                        phone: session.user.phone || ''
                    };

                    // Parallelize fetching for better performance
                    const [profileRes, friendsRes, expensesRes, groupsRes, activitiesRes, categoriesRes, recurringRes, budgetsRes] = await Promise.all([
                        supabase.from('profiles').select('*').eq('id', userId).single(),
                        supabase.from('friends').select('*').eq('user_id', userId).order('name').returns(),
                        // Fetch expenses AND their participants in one go
                        supabase.from('expenses').select(`
                            *,
                            expense_participants (
                                profile_id,
                                friend_id,
                                amount
                            )
                        `).order('date', { ascending: false }).returns(),
                        // Fetch Groups Logic: Get memberships -> Get Groups -> Get All Members
                        (async () => {
                            const { data: myMemberships, error: myMembershipsError } = await supabase.from('group_members').select('group_id').eq('user_id', userId).returns() as { error: unknown; data: GroupMemberRow[] | null };
                            if (myMembershipsError) throw myMembershipsError;
                            const myGroupIds = myMemberships?.map((m: GroupMemberRow) => m.group_id) || [];

                            if (myGroupIds.length === 0) return { groups: [] as GroupRow[], members: [] as GroupMemberRow[], localMembers: [] as { group_id: string; friend_id: string }[] };

                            const { data: groups, error: groupsError } = await supabase.from('groups').select('*').in('id', myGroupIds).order('created_at', { ascending: false }).returns() as { error: unknown; data: GroupRow[] | null };
                            if (groupsError) throw groupsError;
                            const { data: members, error: membersError } = await supabase.from('group_members').select('*').in('group_id', myGroupIds).returns() as { error: unknown; data: GroupMemberRow[] | null };
                            if (membersError) throw membersError;
                            const { data: localMembers, error: localError } = await supabase.from('group_local_members')
                                .select('group_id,friend_id').in('group_id', myGroupIds).returns() as {
                                    data: { group_id: string; friend_id: string }[] | null; error: unknown;
                                };
                            if (localError) throw localError;
                            return { groups: groups || [], members: members || [], localMembers: localMembers || [] };
                        })(),
                        // Fetch Activity Logs
                        supabase.from('activity_logs').select('*').eq('user_id', userId).order('created_at', { ascending: false }).limit(50).returns(),
                        // Fetch User Categories
                        supabase.from('categories').select('*').eq('user_id', userId).order('created_at', { ascending: true }).order('id').returns(),
                        // Fetch Recurring Expenses
                        supabase.from('recurring_expenses').select('*').eq('user_id', userId).order('created_at', { ascending: false }).returns(),
                        // Fetch Monthly Budgets
                        supabase.from('monthly_budgets').select('*').eq('user_id', userId).returns()
                    ]);

                    // 1. Handle Profile & Preferences
                    const { data: profileData, error: profileError } = profileRes;
                    let preferences = {
                        is_rollover_enabled: false,
                        currency: 'USD',
                        design_preference: 'skeuomorphic',
                        display_mode: 'system',
                        category_order: [] as string[],
                        hidden_categories: [] as string[],
                        accent: 'teal' as AccentName,
                        notifications_enabled: true,
                        dashboard_view: 'list' as 'tree' | 'list',
                        unknown_friend_names: {} as Record<string, string>,
                    };

                    if (!profileError && profileData) {
                        userProfile = {
                            name: profileData.full_name || meta?.full_name || meta?.name || 'New User',
                            email: profileData.email || session.user.email || '',
                            avatar: profileData.avatar_url || meta?.avatar_url || meta?.picture || '',
                            phone: profileData.phone || ''
                        };
                        if (profileData.preferences) {
                            preferences = { ...preferences, ...profileData.preferences };
                        }
                    }

                    // Initialize strict types
                    let loadedFriends: Friend[] = [];
                    let loadedGroups: Group[] = [];
                    let loadedExpenses: Expense[] = [];
                    let loadedCategories: Category[] = [];
                    let loadedRecurring: RecurringExpense[] = [];
                    let loadedBudgets: MonthlyBudget[] = [];

                    // 2. Handle Categories
                    const { data: categoriesData, error: categoriesError } = categoriesRes;
                    if (categoriesError || !categoriesData) {
                        loadedCategories = get().categories;
                    } else {
                        let rows = categoriesData as CategoryRow[];
                        if (!rows.length) {
                            // Parallel first loads must seed the same account-specific category IDs.
                            const uploads = await Promise.all(CATEGORIES.map(async category => {
                                const hash = await Crypto.digestStringAsync(
                                    Crypto.CryptoDigestAlgorithm.SHA256, `splitty-category:${userId}:${category.id}`
                                );
                                const id = `${hash.slice(0, 8)}-${hash.slice(8, 12)}-8${hash.slice(13, 16)}-8${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
                                return { id, user_id: userId, label: category.label, icon: category.icon, color: category.color, default_budget: category.defaultBudget ?? 0 };
                            }));
                            const seeded = await supabase.from('categories').upsert(uploads, { onConflict: 'id', ignoreDuplicates: true });
                            if (seeded.error) {
                                console.error('Could not seed budget categories:', seeded.error.message);
                            } else {
                                rows = uploads;
                            }
                        }
                        loadedCategories = rows.length ? rows.map(category => ({
                            id: category.id,
                            label: category.label,
                            icon: typeof category.icon === 'string' ? category.icon : 'MoreHorizontal',
                            color: category.color,
                            defaultBudget: Number(category.default_budget)
                        })) : CATEGORIES;
                    }

                    // 2. Handle Friends
                    const { data: friendsData, error: friendsError } = friendsRes;
                    if (!friendsError && friendsData) {
                        let mappedFriends: Friend[] = (friendsData as FriendRow[]).map((f: FriendRow) => ({
                            id: f.id,
                            name: f.name,
                            phone: f.phone || undefined,
                            linkedUserId: f.linked_user_id || undefined,
                            avatarUrl: f.avatar_url || undefined,
                            balance: 0
                        }));

                        // Fetch avatars/profiles for linked users
                        const linkedUserIds = mappedFriends
                            .map(f => f.linkedUserId)
                            .filter((id): id is string => !!id);

                        if (linkedUserIds.length > 0) {
                            const linkedProfiles = await loadProfileDisplay(linkedUserIds);

                            if (linkedProfiles) {
                                const avatarMap = new Map<string, string>(
                                    linkedProfiles.map((p: any) => [p.id, p.avatar_url as string])
                                );
                                mappedFriends = mappedFriends.map((f: Friend) => ({
                                    ...f,
                                    avatarUrl: (f.linkedUserId ? avatarMap.get(f.linkedUserId) : f.avatarUrl) || undefined
                                }));
                            }
                        }
                        loadedFriends = mappedFriends;
                    }

                    // Hoist ID Mapping Helper
                    const friendMap = new Map<string, string>(); // Real UUID -> Local Friend ID
                    if (!friendsError && friendsData) {
                        (friendsData as FriendRow[]).forEach((f: FriendRow) => {
                            if (f.linked_user_id) {
                                friendMap.set(f.linked_user_id, f.id);
                            }
                        });
                    }

                    const mapRealToLocal = (realId: string | null): string => {
                        if (!realId) return 'self';
                        if (realId === userId) return 'self';
                        return friendMap.get(realId) || realId; // Fallback to realId
                    };

                    // 3. Handle Groups
                    const { groups: groupsData, members: groupMembersData, localMembers } = groupsRes;

                    if (groupsData) {
                        const mappedGroups: Group[] = (groupsData as GroupRow[])
                            .filter((g: GroupRow) => {
                                const archivedBy: string[] = g.archived_by || [];
                                return !archivedBy.includes(userId);
                            })
                            .map((g: GroupRow) => {
                                const members = groupMembersData
                                    ? (groupMembersData as GroupMemberRow[])
                                        .filter((gm: GroupMemberRow) => gm.group_id === g.id)
                                        .map((gm: GroupMemberRow) => mapRealToLocal(gm.user_id))
                                    : [];

                                return {
                                    id: g.id,
                                    name: g.name,
                                    members: [...new Set([
                                        ...members,
                                        ...localMembers.filter(member => member.group_id === g.id).map(member => member.friend_id),
                                    ])],
                                    balance: 0
                                };
                            });
                        loadedGroups = mappedGroups;
                    }

                    // 4. Handle Expenses
                    const { data: expensesData, error: expensesError } = expensesRes;
                    if (!expensesError && expensesData) {
                        loadedExpenses = (expensesData as ExpenseRow[]).map(e =>
                            mapRowToExpense(e, loadedFriends, userId, loadedGroups));
                    } else {
                        throw new Error('Unable to refresh expenses');
                    }
                    if (friendsError || recurringRes.error) throw new Error('Unable to refresh participants or schedules');

                    // 5. Calculate Balances
                    const { friends: balancedFriends, groups: balancedGroups } = calculateBalances(loadedExpenses, loadedFriends, loadedGroups);

                    // 5.5. Fetch Names for Unknown Friends
                    let newUnknownFriendNames: Record<string, string> = {};
                    if (loadedExpenses.length > 0) {
                        const knownFriendIds = new Set([userId, 'self', ...loadedFriends.map(f => f.id)]);
                        const unknownFriendIds = new Set<string>();

                        loadedExpenses.forEach(e => {
                            if (!knownFriendIds.has(e.payerId)) unknownFriendIds.add(e.payerId);
                            e.splitWith.forEach(id => {
                                if (!knownFriendIds.has(id)) unknownFriendIds.add(id);
                            });
                        });

                        if (unknownFriendIds.size > 0) {
                            const { data: missingFriendsData } = await supabase
                                .from('friends')
                                .select('id, name, user_id')
                                .in('id', Array.from(unknownFriendIds))
                                .returns() as { data: Pick<FriendRow, 'id' | 'name' | 'user_id'>[] | null };

                            if (missingFriendsData && missingFriendsData.length > 0) {
                                const creatorIds = new Set(
                                    (missingFriendsData as Pick<FriendRow, 'id' | 'name' | 'user_id'>[])
                                        .map((f: any) => f.user_id)
                                        .filter((id: string) => !!id && id !== userId)
                                );

                                const creatorMap = new Map<string, string>();
                                if (creatorIds.size > 0) {
                                    const creatorProfiles = await loadProfileDisplay(Array.from(creatorIds));

                                    if (creatorProfiles) {
                                        creatorProfiles.forEach(p => {
                                            creatorMap.set(p.id, p.full_name || 'Unknown User');
                                        });
                                    }
                                }

                                (missingFriendsData as any[]).forEach((f: any) => {
                                    const creatorName = creatorMap.get(f.user_id);
                                    if (f.name && creatorName) {
                                        newUnknownFriendNames[f.id] = `${f.name} (via ${creatorName})`;
                                    } else if (f.name) {
                                        newUnknownFriendNames[f.id] = f.name;
                                    } else {
                                        newUnknownFriendNames[f.id] = 'Unknown';
                                    }
                                });
                            }
                        }
                    }

                    // 5. Handle Recurring Expenses
                    const { data: recurringData, error: recurringError } = recurringRes;
                    if (!recurringError && recurringData) {
                        loadedRecurring = (recurringData as RecurringExpenseRow[]).map((r: RecurringExpenseRow) => ({
                            id: r.id,
                            description: r.description,
                            amount: Number(r.amount),
                            payerId: mapRealToLocal(r.payer_friend_id ?? r.payer_id),
                            tags: r.tags ?? [],
                            billUrl: r.bill_url ?? undefined,
                            isPersonal: r.is_personal ?? (!r.group_id && !r.split_with?.length),
                            groupId: r.group_id || undefined,
                            splitWith: (r.split_with || []).map(mapRealToLocal).filter(id => id !== 'self'),
                            splitType: r.split_type,
                            splitDetails: Object.fromEntries(Object.entries(r.split_details ?? {}).map(([id, n]) => [mapRealToLocal(id), Number(n)])),
                            category: r.category,
                            frequency: r.frequency as Frequency,
                            nextDueDate: r.next_due_date,
                            active: r.active
                        }));
                    }

                    // 6. Handle Monthly Budgets
                    const { data: budgetsData, error: budgetsError } = budgetsRes;
                    if (!budgetsError && budgetsData) {
                        const budgetMap: Record<string, Record<string, number>> = {};
                        (budgetsData as MonthlyBudgetRow[]).forEach((b: MonthlyBudgetRow) => {
                            if (!budgetMap[b.month]) budgetMap[b.month] = {};
                            budgetMap[b.month][b.category_id] = Number(b.amount);
                        });
                        loadedBudgets = Object.entries(budgetMap).map(([month, categories]) => ({
                            month,
                            categories
                        }));
                    }

                    // 7. Set Final State
                    // A successful server read is authoritative for both linked and local contacts.
                    const { friends: finalFriends, groups: finalGroups } = calculateBalances(
                        loadedExpenses, balancedFriends, balancedGroups
                    );

                    const designPreference = preferences.design_preference === 'existing' ? 'existing' : 'skeuomorphic';
                    const displayMode = preferences.display_mode === 'light' || preferences.display_mode === 'dark'
                        ? preferences.display_mode : 'system';
                    const accent = profileData?.preferences?.accent ?? (designPreference === 'existing' ? 'classic' : 'teal');
                    const finalStateToSet: Partial<SplittyState> = {
                        userProfile,
                        friends: finalFriends,
                        groups: finalGroups,
                        expenses: loadedExpenses,
                        recurringExpenses: loadedRecurring,
                        budgets: !budgetsError && get().budgets === budgetsBeforeRefresh ? loadedBudgets : get().budgets,
                        activities: (activitiesRes.data as ActivityLog[]) || [],
                        isRolloverEnabled: preferences.is_rollover_enabled,
                        currency: preferences.currency,
                        ...(!profileError && beforeStyle === styleRevision && pendingStyleUser !== userId
                            ? resolveStyle({ displayMode, designPreference, accent: AccentPalettes[accent as AccentName] ? accent : 'classic' })
                            : {}),
                        categories: loadedCategories,
                        ...(!profileError && beforeBudgetPreference === budgetPreferenceRevision && pendingBudgetPreferenceUser !== userId
                            ? { categoryOrder: preferences.category_order || [], hiddenBudgetCategories: preferences.hidden_categories || [] }
                            : {}),
                        notificationsEnabled: preferences.notifications_enabled !== undefined ? preferences.notifications_enabled : true,
                        dashboardViewPreference: preferences.dashboard_view || 'list',
                        unknownFriendNames: { ...newUnknownFriendNames, ...(preferences.unknown_friend_names || {}) }
                    };

                    // Don't overwrite a newer save or realtime event with a stale query.
                    if (get().session?.user.id !== userId || get().expenses !== beforeRefresh || get().friends !== beforeFriends || get().groups !== beforeGroups) return;
                    set(finalStateToSet);

                    // Proactively sync new unknown names discovered this session
                    if (session.user) {
                        const hasNewNames = Object.keys(newUnknownFriendNames).some(id => !preferences.unknown_friend_names?.[id]);
                        if (hasNewNames) {
                            const mergedNames = { ...preferences.unknown_friend_names, ...newUnknownFriendNames };
                            supabase.from('profiles').update({
                                preferences: { ...preferences, unknown_friend_names: mergedNames }
                            }).eq('id', userId).then();
                        }
                    }
                    await get().checkRecurringExpenses();
                } catch (error) {
                    console.error('Expense refresh failed', error);
                } finally {
                    set({ isRefreshing: false });
                }
            },
            setCategoryOrder: (order) => {
                set({ categoryOrder: order });
                saveBudgetPreferences(get);
            },
            toggleCategoryBudgetVisibility: (categoryId) => {
                set(state => {
                    const { resolve } = groupBudgetCategories(state.categories, state.getCategoryById);
                    const id = resolve(categoryId).id;
                    const current = state.hiddenBudgetCategories;
                    const visible = current.filter(value => resolve(value).id !== id);
                    return { hiddenBudgetCategories: visible.length === current.length ? [...visible, id] : visible };
                });
                saveBudgetPreferences(get);
            },
            addCategory: (category, applyToAllMonths) => {
                const newId = Crypto.randomUUID();
                const newCategory: Category = { ...category, id: newId };

                let newBudgets = get().budgets;
                if (applyToAllMonths && category.defaultBudget !== undefined) {
                    newBudgets = get().budgets.map(b => ({
                        ...b,
                        categories: {
                            ...b.categories,
                            [newId]: category.defaultBudget!
                        }
                    }));

                    // Sync to Supabase for all months
                    const { session } = get();
                    if (session?.user) {
                        const budgetInserts = get().budgets.map(b => ({
                            user_id: session.user.id,
                            month: b.month,
                            category_id: newId,
                            amount: category.defaultBudget!
                        }));
                        supabase.from('monthly_budgets').upsert(budgetInserts).then((res: any) => {
                            const error = res.error;
                            if (error) console.error("Error batch upserting category budget:", error.message);
                        });
                    }
                }

                const { session } = get();
                if (session?.user) {
                    supabase.from('categories').insert({
                        id: newId,
                        user_id: session.user.id,
                        label: category.label,
                        icon: category.icon,
                        color: category.color,
                        default_budget: category.defaultBudget || 0
                    }).then((res: any) => {
                        const error = res.error;
                        if (error) console.error("Error adding category:", error);
                    });
                }

                set((state) => ({
                    categories: [...state.categories, newCategory],
                    ...(applyToAllMonths ? { budgets: newBudgets } : {})
                }));
            },
            updateCategory: (id, updates, applyToAllMonths) => {
                const { categories, budgets, session } = get();
                const updatedCategories = categories.map(c =>
                    c.id === id ? { ...c, ...updates } : c
                );

                let nextBudgets = budgets;
                if (applyToAllMonths && updates.defaultBudget !== undefined) {
                    nextBudgets = budgets.map(b => ({
                        ...b,
                        categories: {
                            ...b.categories,
                            [id]: updates.defaultBudget!
                        }
                    }));

                    // Sync to Supabase for all months
                    if (session?.user) {
                        const budgetUpserts = budgets.map(b => ({
                            user_id: session.user.id,
                            month: b.month,
                            category_id: id,
                            amount: updates.defaultBudget!
                        }));
                        supabase.from('monthly_budgets').upsert(budgetUpserts).then((res: any) => {
                            const error = res.error;
                            if (error) console.error("Error batch updating category budgets:", error.message);
                        });
                    }
                }

                if (session?.user) {
                    const categoryToUpdate = updatedCategories.find(c => c.id === id);
                    if (categoryToUpdate) {
                        supabase.from('categories').update({
                            label: categoryToUpdate.label,
                            icon: categoryToUpdate.icon,
                            color: categoryToUpdate.color,
                            default_budget: categoryToUpdate.defaultBudget
                        }).eq('id', id).then((res: any) => {
                            const error = res.error;
                            if (error) console.error("Error updating category:", error.message);
                        });
                    }
                }

                set({
                    categories: updatedCategories,
                    budgets: nextBudgets
                });
            },
            deleteCategory: (categoryId) => set((state) => {
                // Replace category of any expense using the deleted category with 'general'
                const updatedExpenses = state.expenses.map(e =>
                    e.category === categoryId ? { ...e, category: 'general' } : e
                );

                const { session } = get();
                if (session?.user) {
                    supabase.from('categories').delete().eq('id', categoryId).then(({ error }: { error: any }) => {
                        if (error) console.error("Error deleting category:", error);
                    });
                }

                return {
                    categories: state.categories.filter(c => c.id !== categoryId),
                    expenses: updatedExpenses
                };
            }),
            getCategoryById: (categoryId) => {
                const { categories } = get();

                // 1. Try direct ID match
                const directMatch = categories.find(c => c.id === categoryId);
                if (directMatch) return directMatch;

                // 2. Handle legacy IDs (e.g. 'general', 'food') by matching labels in loaded categories
                const legacy = CATEGORIES.find(c => c.id === categoryId);
                if (legacy) {
                    const labelMatch = categories.find(c => c.label.toLowerCase() === legacy.label.toLowerCase());
                    if (labelMatch) return labelMatch;
                }

                // 3. Fallback to "General" or first available
                return categories.find(c => c.label === 'General') || categories.find(c => c.id === 'general') || categories[0] || CATEGORIES[0];
            },
            saveMonthBudget: async (month, changes) => {
                const entries = Object.entries(changes);
                if (!entries.length) return;
                if (entries.some(([, amount]) => !Number.isFinite(amount) || amount < 0)) {
                    throw new Error('Enter a valid amount for each budget.');
                }
                const userId = get().session?.user.id;
                if (userId) {
                    const { error } = await supabase.from('monthly_budgets').upsert(
                        entries.map(([category_id, amount]) => ({ user_id: userId, month, category_id, amount })),
                        { onConflict: 'user_id,month,category_id' }
                    );
                    if (error) throw new Error(error.message);
                    if (get().session?.user.id !== userId) return;
                }

                set(state => {
                    const previous = state.budgets.find(budget => budget.month === month);
                    const budget = { month, categories: { ...previous?.categories, ...changes } };
                    return {
                        budgets: previous
                            ? state.budgets.map(item => item.month === month ? budget : item)
                            : [...state.budgets, budget]
                    };
                });
            },
            getMonthBudgetHistory: (month) => {
                const state = get();
                const { resolve } = groupBudgetCategories(state.categories, state.getCategoryById);
                const currentMonthDate = new Date(`${month}-01T00:00:00`);
                const threeMonthsAgo = new Date(currentMonthDate);
                threeMonthsAgo.setMonth(threeMonthsAgo.getMonth() - 3);

                const recentExpenses = state.expenses.filter(e => {
                    if (e.isSettlement) return false;
                    const eDate = new Date(e.date);
                    return eDate >= threeMonthsAgo && eDate < currentMonthDate;
                });

                const categoryTotals: Record<string, number> = {};
                recentExpenses.forEach(e => {
                    let myShare = 0;
                    if (e.splitDetails && Object.keys(e.splitDetails).length) {
                        myShare = e.splitDetails['self'] || 0;
                    } else {
                        const totalPeople = (e.splitWith?.length || 0) + 1;
                        myShare = e.amount / totalPeople;
                    }

                    if (myShare > 0) {
                        const categoryId = resolve(e.category).id;
                        categoryTotals[categoryId] = (categoryTotals[categoryId] ?? 0) + myShare;
                    }
                });

                return categoryTotals;
            },
            suggestMonthBudget: (month) => {
                const newCategories: Record<string, number> = {};
                Object.entries(get().getMonthBudgetHistory(month)).forEach(([cat, total]) => {
                    const avg = Math.round(total / 3);
                    if (avg > 0) {
                        newCategories[cat] = avg;
                    }
                });

                return newCategories;
            },
            updateUserProfile: (profile) => {
                const updatedProfile = { ...get().userProfile, ...profile };
                set({ userProfile: updatedProfile });

                const { session } = get();
                if (session?.user) {
                    supabase.from('profiles').update({
                        full_name: updatedProfile.name,
                        avatar_url: updatedProfile.avatar,
                        phone: updatedProfile.phone,
                        email: updatedProfile.email
                    }).eq('id', session.user.id).then(({ error }: { error: any }) => {
                        if (error) console.error("Error updating profile:", error.message);
                    });
                }
            },
            addFriend: async (name, linkedUserId, phone) => {
                const normPhone = normalizePhone(phone);
                const { friends, session } = get();
                const userId = session?.user.id;
                if (!userId) throw new Error('Sign in before adding a friend.');

                const existingFriend = friends.find(friend =>
                    (normPhone && normalizePhone(friend.phone) === normPhone)
                    || (linkedUserId && friend.linkedUserId === linkedUserId)
                );
                if (existingFriend) {
                    if (linkedUserId && !existingFriend.linkedUserId) {
                        const nextName = name || existingFriend.name;
                        const { error } = await supabase.from('friends')
                            .update({ linked_user_id: linkedUserId, name: nextName })
                            .eq('id', existingFriend.id).eq('user_id', userId).select('id').single();
                        if (error) throw new Error('Could not link this friend. Refresh and try again.');
                        if (get().session?.user.id === userId) {
                            set(state => ({
                                friends: state.friends.map(friend => friend.id === existingFriend.id
                                    ? { ...friend, linkedUserId, name: nextName }
                                    : friend)
                            }));
                        }
                    }
                    return existingFriend.id;
                }

                const newFriend: Friend = { id: Crypto.randomUUID(), name, balance: 0, linkedUserId, phone: normPhone || undefined };
                const { error } = await supabase.from('friends').insert({
                    id: newFriend.id, name, user_id: userId,
                    linked_user_id: linkedUserId ?? null, phone: normPhone || null,
                });
                if (error) throw new Error('Could not save this friend. Check your connection and try again.');
                if (get().session?.user.id === userId) {
                    set(state => ({
                        friends: state.friends.some(friend => friend.id === newFriend.id)
                            ? state.friends
                            : [...state.friends, newFriend]
                    }));
                }
                return newFriend.id;
            },
            editFriend: async (id: string, name: string, avatarUrl?: string) => {
                const { session } = get();
                if (!session?.user) throw new Error("Not authenticated");

                // Optmistic UI Update
                set((state) => ({
                    friends: state.friends.map(f =>
                        f.id === id ? { ...f, name, avatarUrl } : f
                    )
                }));

                const { error } = await supabase.from('friends')
                    .update({ name, avatar_url: avatarUrl || null })
                    .eq('id', id)
                    .eq('user_id', session.user.id);

                if (error) {
                    console.error("Edit friend sync error:", error);
                    // Revert on failure
                    get().fetchData();
                    throw new Error(error.message);
                }
            },
            addGroup: (name, members, requestId) => saveGroup(get, set, requestId, name, members, false),
            clearData: () => set({ ...emptyAccountData(), session: null, cachedAccountId: null }),
            editExpense: (id, updates) => get().addExpense(updates, { editId: id }),
            updateStyle: patch => {
                const style = resolveStyle({ ...get(), ...patch }, patch.displayMode ? Appearance.getColorScheme() : get().appearance);
                set(style);
                const revision = ++styleRevision;
                const userId = get().session?.user.id;
                if (!userId) return;
                pendingStyleUser = userId;
                // Serialize read/merge/write so rapid style selections cannot undo each other.
                profilePreferenceQueue = profilePreferenceQueue.then(async () => {
                    if (revision !== styleRevision || get().session?.user.id !== userId) return;
                    const { data, error } = await supabase.from('profiles').select('preferences').eq('id', userId).single();
                    if (error || !data) throw error ?? new Error('Missing profile');
                    if (get().session?.user.id !== userId) return;
                    const result = await supabase.from('profiles').update({ preferences: {
                        ...data.preferences, design_preference: style.designPreference,
                        display_mode: style.displayMode, accent: style.accent
                    } }).eq('id', userId).select('id').single();
                    if (result.error) throw result.error;
                    if (revision === styleRevision) pendingStyleUser = undefined;
                }).catch(() => {
                    if (revision === styleRevision && get().session?.user.id === userId)
                        Alert.alert('Appearance saved locally', 'Choose a setting again once online to sync it.');
                });
            },
            syncSystem: mode => {
                if (get().displayMode === 'system') set(resolveStyle(get(), mode));
            },
            setTheme: theme => get().updateStyle({ displayMode: theme === 'light' ? 'light' : 'dark',
                accent: theme === 'light' || theme === 'dark' ? 'classic' : theme }),
            setAppearance: displayMode => get().updateStyle({ displayMode }),
            setAccent: accent => get().updateStyle({ accent }),
            setNotificationsEnabled: (enabled) => {
                set({ notificationsEnabled: enabled });
                const { session } = get();
                if (session?.user) {
                    supabase.from('profiles').select('preferences').eq('id', session.user.id).single().then(({ data }: any) => {
                        const prefs = data?.preferences || {};
                        supabase.from('profiles').update({
                            preferences: { ...prefs, notifications_enabled: enabled }
                        }).eq('id', session.user.id).then();
                    });
                }
            },
            initNotifications: async () => {
                const token = await notificationService.registerForPushNotificationsAsync();
                const { session } = get();
                if (token && session?.user) {
                    supabase.from('profiles').select('preferences').eq('id', session.user.id).single().then(({ data }: { data: any }) => {
                        const prefs = data?.preferences || {};
                        if (prefs.push_token !== token) {
                           supabase.from('profiles').update({
                               preferences: { ...prefs, push_token: token }
                           }).eq('id', session.user.id).then();
                        }
                    });
                    console.log('Push Data: Local Notifications Ready');
                }
            },
            setDashboardViewPreference: (pref) => {
                set({ dashboardViewPreference: pref });
                const { session } = get();
                if (session?.user) {
                    supabase.from('profiles').select('preferences').eq('id', session.user.id).single().then(({ data }: any) => {
                        const prefs = data?.preferences || {};
                        supabase.from('profiles').update({
                            preferences: { ...prefs, dashboard_view: pref }
                        }).eq('id', session.user.id).then();
                    });
                }
            },
            toggleTheme: () => get().setAppearance(get().isDarkMode ? 'light' : 'dark'),
            setRolloverEnabled: (enabled: boolean) => {
                set({ isRolloverEnabled: enabled });
                const { session } = get();
                if (session?.user) {
                    supabase.from('profiles').select('preferences').eq('id', session.user.id).single().then(({ data }: any) => {
                        const prefs = data?.preferences || {};
                        supabase.from('profiles').update({
                            preferences: { ...prefs, is_rollover_enabled: enabled }
                        }).eq('id', session.user.id).then(({ error }: { error: any }) => {
                            if (error) console.error("Error updating rollover preference:", error.message);
                        });
                    });
                }
            },
            setDesignPreference: designPreference => {
                const { accent } = get();
                get().updateStyle({ designPreference, accent: ['teal', 'classic'].includes(accent)
                    ? (designPreference === 'existing' ? 'classic' : 'teal') : accent });
            },
            uploadBill: async (uri: string) => {
                try {
                    const { session } = get();
                    if (!session?.user) return null;

                    const fileExt = uri.split('.').pop() || 'jpg';
                    const fileName = `${session.user.id}/${Date.now()}.${fileExt}`;
                    const filePath = `${fileName}`;

                    // More robust way to handle file upload in React Native
                    const formData = new FormData();
                    formData.append('file', {
                        uri: uri,
                        name: fileName.split('/').at(-1),
                        type: `image/${fileExt === 'png' ? 'png' : 'jpeg'}`,
                    } as any);

                    const { error } = await supabase.storage
                        .from('bills')
                        .upload(filePath, formData);

                    if (error) throw error;

                    return filePath;
                } catch (error) {
                    console.error('Error uploading bill:', error);
                    return null;
                }
            },
            signOut: async () => {
                await supabase.auth.signOut();
                get().clearData();
            },
            setCurrency: (currency) => {
                set(() => ({ currency }));
                const { session } = get();
                if (session?.user) {
                    supabase.from('profiles').select('preferences').eq('id', session.user.id).single().then(({ data }: any) => {
                        const prefs = data?.preferences || {};
                        supabase.from('profiles').update({
                            preferences: { ...prefs, currency }
                        }).eq('id', session.user.id).then(({ error }: any) => {
                            if (error) console.error("Error updating currency preference:", error.message);
                        });
                    });
                }
            },
            getCurrencySymbol: () => {
                const currency = get().currency;
                const symbols: Record<string, string> = { 'USD': '$', 'EUR': '€', 'GBP': '£', 'INR': '₹', 'JPY': '¥' };
                return symbols[currency] || '$';
            },
            formatCurrency: (amount: number) => {
                const currency = get().currency;
                const symbols: Record<string, string> = { 'USD': '$', 'EUR': '€', 'GBP': '£', 'INR': '₹', 'JPY': '¥' };
                const symbol = symbols[currency] || '$';
                return `${amount < 0 ? '-' : ''}${symbol}${Math.abs(amount).toFixed(2)}`;
            },
            settleUp: async (payerId, receiverId, amount, groupId) => {
                const { addExpense, friends } = get();
                // Determine description
                // If payerId is self, "Paid [Friend]"
                // If receiverId is self, "[Friend] paid you"
                let description = 'Settlement';
                let splitDetails: Record<string, number> = {};
                let splitWith: string[] = [];

                if (payerId === 'self') {
                    const friend = friends.find(f => f.id === receiverId);
                    description = `Paid ${friend?.name || 'Friend'}`;
                    splitWith = [receiverId];
                    splitDetails = { 'self': 0, [receiverId]: amount };
                } else {
                    const friend = friends.find(f => f.id === payerId);
                    description = `${friend?.name || 'Friend'} paid you`;
                    splitWith = [payerId];
                    splitDetails = { 'self': amount, [payerId]: 0 };
                }

                return addExpense({
                    groupId,
                    description,
                    amount,
                    payerId,
                    splitWith,
                    splitType: 'unequal',
                    splitDetails,
                    category: 'general',
                    isSettlement: true
                });
            },
            addExpense: async (expense, options = {}) => {
                const { session, friends, groups, userProfile, expenses } = get();
                if (!session?.user) throw new Error('Sign in before saving an expense.');
                const { editId, occurrence, frequency } = options;
                const existing = expenses.find(e => e.id === editId);
                if (editId && !existing) throw new Error('Expense no longer available.');
                const userId = session.user.id;
                const group = groups.find(g => g.id === expense.groupId);
                const members = expense.groupId && !expense.isSettlement && !expense.splitWith.length
                    ? group?.members : undefined;
                const split = prepareSplit(expense, members);
                const payer = friends.find(f => f.id === expense.payerId);
                const payerName = expense.payerId === 'self' ? userProfile.name : payer?.name ?? expense.payerName;
                const newExpense: Expense = {
                    ...existing, ...expense, ...split, payerName,
                    id: editId ?? options.requestId ?? Crypto.randomUUID(),
                    date: existing?.date ?? occurrence?.nextDueDate ?? new Date().toISOString(),
                    createdBy: existing?.createdBy ?? userId,
                    splitType: expense.splitType ?? 'equal'
                };
                const localPayer = payer && !payer.linkedUserId;
                const realDetails = mapSplitDetailsToReal(split.splitDetails, friends, userId);
                if (Object.keys(realDetails).length !== Object.keys(split.splitDetails).length)
                    throw new Error('Two participants refer to the same account.');
                const { data, error } = await supabase.rpc('save_expense', {
                    payload: {
                        id: newExpense.id, description: newExpense.description, amount: newExpense.amount,
                        date: newExpense.date, category: newExpense.category,
                        payer_id: localPayer ? null : mapToRealId(expense.payerId, friends, userId),
                        payer_friend_id: localPayer ? payer.id : null, payer_name: payerName,
                        group_id: newExpense.groupId ?? null, split_type: newExpense.splitType,
                        split_with: mapIdsToReal(split.splitWith, friends, userId), split_details: realDetails,
                        is_personal: !!newExpense.isPersonal, is_settlement: !!newExpense.isSettlement,
                        tags: newExpense.tags ?? [], bill_url: newExpense.billUrl ?? null
                    },
                    editing: !!editId, frequency_name: frequency ?? null,
                    schedule_id: occurrence?.id ?? null, expected_due: occurrence?.nextDueDate ?? null
                });
                if (error?.code === '23505' && options.requestId) {
                    void get().fetchData();
                    throw new Error('This save may already have completed. Check your expenses before entering it again.');
                }
                if (error?.code === '23503' && /expense_participants_(profile|friend)_id_fkey/.test(error.message)) {
                    void get().fetchData();
                    throw new Error('A selected friend is no longer available. Add or reselect them in Friends, then try again.');
                }
                if (error) throw new Error(error.message);
                if (!data?.saved && occurrence) return false;
                if (!data?.saved) throw new Error('Save was not confirmed. Refresh to check the expense.');
                if (get().session?.user.id !== userId) return false;
                set((state) => {
                    // Realtime may deliver the same row before the RPC resolves.
                    const updatedExpenses = [newExpense, ...state.expenses.filter(e => e.id !== newExpense.id)]
                        .sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
                    const { friends: newFriends, groups: newGroups } = calculateBalances(updatedExpenses, state.friends, state.groups);
                    let recurringExpenses = state.recurringExpenses;
                    if (data.scheduleId) {
                        const schedule = {
                            ...newExpense, id: data.scheduleId, active: true,
                            nextDueDate: data.nextDueDate, frequency: occurrence?.frequency ?? frequency!
                        };
                        recurringExpenses = [...recurringExpenses.filter(r => r.id !== schedule.id), schedule];
                    }

                    // --- PROACTIVE BUDGET ALERTS LOGIC ---
                    const d = new Date();
                    const monthKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
                    const currentBudget = get().budgets.find(b => b.month === monthKey);

                    let newAlertsSent = { ...state.budgetAlertsSent };
                    let alertsUpdated = false;

                    if (currentBudget && currentBudget.categories[newExpense.category]) {
                        // Calculate budget including rollover if enabled
                        let totalCategoryBudget = currentBudget.categories[newExpense.category];
                        if (get().isRolloverEnabled) {
                            // Quick rollover approx: count all past budget - past spend for this category
                            const currentMonthStart = new Date(d.getFullYear(), d.getMonth(), 1);
                            let unspent = 0;

                            get().budgets.forEach(b => {
                                const budgetDate = new Date(`${b.month}-01T00:00:00Z`);
                                if (budgetDate < currentMonthStart) {
                                    const pastBudgetAmt = b.categories[newExpense.category] || 0;

                                    const startOfThatMonth = new Date(budgetDate.getFullYear(), budgetDate.getMonth(), 1);
                                    const endOfThatMonth = new Date(budgetDate.getFullYear(), budgetDate.getMonth() + 1, 0, 23, 59, 59);

                                    const pastSpend = state.expenses.filter(e => {
                                        if (e.isSettlement || e.category !== newExpense.category) return false;
                                        const eDate = new Date(e.date);
                                        return eDate >= startOfThatMonth && eDate <= endOfThatMonth;
                                    }).reduce((sum, e) => {
                                        let myShare = e.amount;
                                        if (e.splitDetails) myShare = e.splitDetails['self'] || 0;
                                        else myShare = e.amount / ((e.splitWith?.length || 0) + 1);
                                        return sum + myShare;
                                    }, 0);

                                    unspent += (pastBudgetAmt - pastSpend);
                                }
                            });
                            totalCategoryBudget += unspent;
                        }

                        if (totalCategoryBudget > 0) {
                            // Calculate current spend for this month
                            const currentMonthStart = new Date(d.getFullYear(), d.getMonth(), 1);
                            const currentMonthSpend = updatedExpenses.filter(e => {
                                if (e.isSettlement || e.category !== newExpense.category) return false;
                                const eDate = new Date(e.date);
                                return eDate >= currentMonthStart;
                            }).reduce((sum, e) => {
                                let myShare = e.amount;
                                if (e.splitDetails) myShare = e.splitDetails['self'] || 0;
                                else myShare = e.amount / ((e.splitWith?.length || 0) + 1);
                                return sum + myShare;
                            }, 0);

                            const percentage = (currentMonthSpend / totalCategoryBudget) * 100;
                            const catName = get().getCategoryById(newExpense.category).label;

                            const numDaysInMonth = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
                            const remainingDays = numDaysInMonth - d.getDate();

                            const alertKey100 = `${monthKey}-${newExpense.category}-100`;
                            const alertKey80 = `${monthKey}-${newExpense.category}-80`;

                            if (percentage >= 100 && !state.budgetAlertsSent[alertKey100]) {
                                notificationService.notifyBudgetAlert(catName, Math.round(percentage), remainingDays);
                                newAlertsSent[alertKey100] = true;
                                alertsUpdated = true;
                            } else if (percentage >= 80 && percentage < 100 && !state.budgetAlertsSent[alertKey80] && !state.budgetAlertsSent[alertKey100]) {
                                notificationService.notifyBudgetAlert(catName, Math.round(percentage), remainingDays);
                                newAlertsSent[alertKey80] = true;
                                alertsUpdated = true;
                            }
                        }
                    }

                    return {
                        expenses: updatedExpenses,
                        friends: newFriends,
                        groups: newGroups,
                        recurringExpenses,
                        ...(alertsUpdated ? { budgetAlertsSent: newAlertsSent } : {})
                    };
                });
                return true;
            },
            deleteExpense: async (id) => {
                const { session } = get();
                const expense = get().expenses.find(e => e.id === id);
                if (!expense) return;

                // Await the DB delete FIRST so any subsequent fetchData won't re-fetch it
                if (session?.user) {
                    // Check if user is the creator
                    if (expense.createdBy && expense.createdBy !== session.user.id) {
                        console.warn("⛔ Cannot delete expense: user is not the creator.", id);
                        Alert.alert("Permission Denied", "Only the person who added this expense can delete it.");
                        return;
                    }

                    const { error, data } = await supabase.from('expenses')
                        .delete().eq('id', id).eq('created_by', session.user.id).select('id').maybeSingle();

                    if (error || !data) {
                        Alert.alert('Unable to confirm deletion', 'Refresh your expenses and try again if this expense is still visible.');
                        void get().fetchData();
                        return;
                    }
                    if (get().session?.user.id !== session.user.id) return;
                }

                // Only update local state after DB confirms deletion
                set((state) => {
                    const remainingExpenses = state.expenses.filter(e => e.id !== id);
                    const { friends: newFriends, groups: newGroups } = calculateBalances(remainingExpenses, state.friends, state.groups);
                    return { expenses: remainingExpenses, friends: newFriends, groups: newGroups };
                });
            },

            recurringExpenses: [],
            deleteRecurringExpense: async (id) => {
                const userId = get().session?.user.id;
                if (!userId) throw new Error('Sign in before deleting a schedule.');
                const { error, data } = await supabase.from('recurring_expenses')
                    .delete().eq('id', id).eq('user_id', userId).select('id').single();
                if (error || !data) throw new Error('Unable to confirm schedule deletion.');
                set(state => ({ recurringExpenses: state.recurringExpenses.filter(r => r.id !== id) }));
            },
            checkRecurringExpenses: async () => {
                const { session, recurringExpenses } = get();
                if (!session?.user) return 0;
                let count = 0;
                for (const schedule of recurringExpenses) {
                    let due: RecurringExpense | undefined = schedule;
                    // Limit catch-up work per refresh. Remaining dates run on the next poll.
                    for (let i = 0; i < 30 && due?.active && Date.parse(due.nextDueDate) <= Date.now(); i++) {
                        if (get().session?.user.id !== session.user.id) return count;
                        try {
                            const saved = await get().addExpense(due, { occurrence: due });
                            if (!saved) break;
                            count++;
                            due = get().recurringExpenses.find(r => r.id === schedule.id);
                        } catch (error) {
                            console.error('Recurring expense deferred until next refresh', error);
                            break;
                        }
                    }
                }
                return count;
            },
            deleteFriend: async (id) => {
                const userId = get().session?.user.id;
                if (!userId) throw new Error('Sign in before removing a contact.');
                const { data, error } = await supabase.from('friends')
                    .delete().eq('id', id).eq('user_id', userId).select('id').maybeSingle();
                if (error?.code === '23503') {
                    throw new Error('This contact is part of a saved split and is needed for expense history.');
                }
                if (error || !data) throw new Error('Could not confirm contact removal. Refresh and try again.');
                if (get().session?.user.id !== userId) return;
                set(state => calculateBalances(
                    state.expenses, state.friends.filter(friend => friend.id !== id), state.groups,
                ));
            },
            deleteGroup: async (id) => {
                const userId = get().session?.user.id;
                if (!userId) throw new Error('Sign in before archiving a group.');
                const { error } = await supabase.rpc('archive_group', { group_key: id });
                if (error?.code === 'PGRST202') throw new Error('Group archiving is currently unavailable.');
                if (error) throw new Error(error.message);
                if (get().session?.user.id === userId) {
                    set(state => ({ groups: state.groups.filter(group => group.id !== id) }));
                }
            },
            editGroup: (id, name, members) => saveGroup(get, set, id, name, members, true),
            subscribeToChanges: () => {
                const { session, fetchData } = get();
                const userId = session?.user.id;
                if (!userId) return () => {};
                let closed = false;
                let refreshTimer: ReturnType<typeof setTimeout> | undefined;
                const isCurrent = () => !closed && get().session?.user.id === userId;
                const refresh = () => { if (isCurrent()) void fetchData(); };

                const channel = supabase
                    .channel('realtime-updates')
                    .on(
                        'postgres_changes',
                        {
                            event: '*',
                            schema: 'public',
                            table: 'expenses',
                        },
                        (payload: any) => {
                            if (!isCurrent()) return;
                            const eventData = payload.new as any || payload.old as any;
                            console.log('🔔 Real-time Expense Event:', payload.eventType, eventData?.id);

                            if (payload.eventType === 'INSERT') {
                                const newExp = payload.new as any;
                                const currentSession = get().session;
                                if (currentSession?.user && newExp.created_by !== currentSession.user.id && get().notificationsEnabled) {
                                    const payer = get().friends.find(f => f.id === newExp.payer_id);
                                    const payerName = newExp.payer_name || (newExp.payer_id === currentSession.user.id ? 'You' : (payer?.name || 'Someone'));
                                    notificationService.notifyNewExpense(payerName, newExp.description, newExp.amount.toString(), 'calculating...');
                                }
                            }

                            if (payload.eventType === 'DELETE') {
                                const deletedId = (payload.old as any)?.id;
                                if (deletedId) {
                                    console.log('🗑️ Local removal of deleted expense:', deletedId);
                                    set((state) => {
                                        const remaining = state.expenses.filter(e => e.id !== deletedId);
                                        const { friends: newFriends, groups: newGroups } = calculateBalances(remaining, state.friends, state.groups);
                                        return { expenses: remaining, friends: newFriends, groups: newGroups };
                                    });
                                }
                            }


                            // Only refresh from server for events that we can't fully handle locally
                            const currentSession = get().session;
                            const isMyChange = currentSession?.user && (
                                (payload.new as any)?.created_by === currentSession.user.id || 
                                (payload.old as any)?.created_by === currentSession.user.id
                            );

                            // OPTIMISTIC LOCAL UPDATE for instant sync
                            if (payload.eventType === 'INSERT' || payload.eventType === 'UPDATE') {
                                const newRow = payload.new as any;
                                if (currentSession?.user) {
                                    set((state) => {
                                        const mappedExpense = mapRowToExpense(newRow, state.friends, currentSession.user.id, state.groups);
                                    let updatedExpenses = [...state.expenses];
                                    
                                    const index = updatedExpenses.findIndex(e => e.id === mappedExpense.id);
                                    if (index >= 0) {
                                        updatedExpenses[index] = mappedExpense;
                                    } else {
                                        updatedExpenses = [mappedExpense, ...updatedExpenses];
                                    }

                                    const { friends: newFriends, groups: newGroups } = calculateBalances(updatedExpenses, state.friends, state.groups);
                                    return { 
                                        expenses: updatedExpenses, 
                                        friends: newFriends, 
                                        groups: newGroups 
                                    };
                                });
                                }
                            }

                            // Refresh for:
                            // 1. Any UPDATE (to get latest metadata/calculations from server)
                            // 2. INSERTs from other users
                            if (payload.eventType === 'UPDATE' || (payload.eventType === 'INSERT' && !isMyChange)) {
                                console.log('🔄 Debouncing fetchData due to expense event...');
                                if (refreshTimer) clearTimeout(refreshTimer);
                                refreshTimer = setTimeout(refresh, 1500);
                            }
                        }
                    )
                    .on(
                        'postgres_changes',
                        {
                            event: '*',
                            schema: 'public',
                            table: 'friends',
                        },
                        (payload: any) => {
                            if (!isCurrent()) return;
                            const eventData = payload.new as any || payload.old as any;
                            console.log('🔔 Real-time Friend change:', payload.eventType, eventData?.id);

                            if (payload.eventType === 'DELETE') {
                                const deletedId = (payload.old as any)?.id;
                                if (deletedId) {
                                    console.log('🗑️ Local removal of deleted friend:', deletedId);
                                    set((state) => ({
                                        friends: state.friends.filter(f => f.id !== deletedId)
                                    }));
                                }
                            }
                            const currentSession = get().session;
                            const isMyFriend = currentSession?.user && (eventData)?.user_id === currentSession.user.id;

                            if (isMyFriend) {
                                if (payload.eventType === 'UPDATE') {
                                    const updatedData = payload.new as any;
                                    set((state) => ({
                                        friends: state.friends.map(f =>
                                            f.id === updatedData.id ? {
                                                ...f,
                                                name: updatedData.name,
                                                linkedUserId: updatedData.linked_user_id ?? undefined,
                                                avatarUrl: updatedData.linked_user_id ? f.avatarUrl : updatedData.avatar_url
                                            } : f
                                        )
                                    }));
                                    // Skip fetchData for simple updates to avoid race conditions with UI
                                } else if (payload.eventType === 'INSERT') {
                                    refresh();
                                }
                            }
                        }
                    )
                    .on(
                        'postgres_changes',
                        {
                            event: 'UPDATE',
                            schema: 'public',
                            table: 'groups',
                        },
                        refresh
                    )
                    .on(
                        'postgres_changes',
                        { event: 'INSERT', schema: 'public', table: 'group_members' },
                        refresh
                    )
                    .subscribe((status: string) => {
                        // Supabase retries the socket and rejoins this channel itself.
                        if (status === 'SUBSCRIBED') refresh();
                    });

                const activityChannel = supabase
                    .channel('activity-logs')
                    .on(
                        'postgres_changes',
                        {
                            event: 'INSERT',
                            schema: 'public',
                            table: 'activity_logs',
                            filter: `user_id=eq.${userId}`
                        },
                        (payload: any) => {
                            if (!isCurrent()) return;
                            const activity = payload.new as ActivityLog;
                            set(state => ({ activities: [activity, ...state.activities.filter(item => item.id !== activity.id)] }));
                        }
                    )
                    .subscribe();

                return () => {
                    closed = true;
                    if (refreshTimer) clearTimeout(refreshTimer);
                    supabase.removeChannel(channel);
                    supabase.removeChannel(activityChannel);
                };
            },
        }),
        {
            name: 'splitty-storage',
            storage: createJSONStorage(() => AsyncStorage),
            merge: (persisted, current) => {
                const cache = persisted as Partial<SplittyState> | undefined;
                const signedInId = current.session?.user.id;
                const matchingCache = Boolean(cache?.cachedAccountId && (!signedInId || signedInId === cache.cachedAccountId));
                const merged = { ...current, ...cache, ...(matchingCache ? {} : emptyAccountData()) };
                return {
                    ...merged, ...resolveStyle(merged), session: current.session,
                    cachedAccountId: signedInId ?? (matchingCache ? cache?.cachedAccountId ?? null : null),
                    isRefreshing: current.isRefreshing,
                };
            },
            partialize: (state) => {
                const { session, isRefreshing, ...rest } = state;
                return rest;
            },
        }
    )
);
