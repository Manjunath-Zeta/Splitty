import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { followingRenewal, type EntryKind } from '../lib/walletMath';

export type Card = {
    id: string;
    name: string;
    bank: string;
    scheme: string;
    last4: string;
    currency: string;
    limit: number;
    openingBalance: number;
    statementDay: number;
    dueDay: number | null;
};

export type CardEntry = {
    id: string;
    cardId: string;
    label: string;
    amount: number;
    date: string;
    kind: EntryKind;
};

export type Subscription = {
    id: string;
    cardId: string;
    label: string;
    amount: number;
    nextDate: string;
    months: 1 | 12;
};

type Wallet = {
    cards: Card[];
    entries: CardEntry[];
    subscriptions: Subscription[];
    saveCard: (card: Card) => void;
    saveEntry: (entry: CardEntry) => void;
    removeEntry: (id: string) => void;
    saveSubscription: (subscription: Subscription) => void;
    removeSubscription: (id: string) => void;
    recordRenewal: (subscriptionId: string, expectedDate: string) => void;
};

export const useWallet = create<Wallet>()(persist(set => ({
    cards: [],
    entries: [],
    subscriptions: [],
    saveCard: card => set(state => ({
        cards: state.cards.some(item => item.id === card.id)
            ? state.cards.map(item => item.id === card.id ? card : item)
            : [...state.cards, card],
    })),
    saveEntry: entry => set(state => ({
        entries: state.entries.some(item => item.id === entry.id)
            ? state.entries.map(item => item.id === entry.id ? entry : item)
            : [...state.entries, entry],
    })),
    removeEntry: id => set(state => ({ entries: state.entries.filter(entry => entry.id !== id) })),
    saveSubscription: subscription => set(state => ({
        subscriptions: state.subscriptions.some(item => item.id === subscription.id)
            ? state.subscriptions.map(item => item.id === subscription.id ? subscription : item)
            : [...state.subscriptions, subscription],
    })),
    removeSubscription: id => set(state => ({ subscriptions: state.subscriptions.filter(item => item.id !== id) })),
    recordRenewal: (subscriptionId, expectedDate) => set(state => {
        const item = state.subscriptions.find(subscription => subscription.id === subscriptionId);
        if (!item || item.nextDate !== expectedDate) return state;
        const id = `${item.id}:${expectedDate}`;
        if (state.entries.some(entry => entry.id === id)) return state;
        return {
            entries: [...state.entries, {
                id, cardId: item.cardId, label: item.label, amount: item.amount, date: expectedDate, kind: 'purchase',
            }],
            subscriptions: state.subscriptions.map(subscription => subscription.id === subscriptionId
                ? { ...subscription, nextDate: followingRenewal(expectedDate, subscription.months) }
                : subscription),
        };
    }),
}), { name: 'splitty-dev-wallet-v1', storage: createJSONStorage(() => AsyncStorage) }));
