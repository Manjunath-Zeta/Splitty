import { useEffect, useRef } from 'react';
import { Platform, useColorScheme, View, Text, AppState, AppStateStatus } from 'react-native';
import { Stack, useRouter, useSegments, useRootNavigationState } from 'expo-router';
import { useState } from 'react';
import { Colors } from '../constants/Colors';
import { StatusBar } from 'expo-status-bar';
import { useSplittyStore } from '../store/useSplittyStore';
import { supabase } from '../lib/supabase';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import * as SplashScreen from 'expo-splash-screen';
import type { Session, AuthChangeEvent } from '@supabase/supabase-js';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { normalizePhoneNumber } from '../lib/utils';

// Prevent the splash screen from auto-hiding before asset loading is complete.
SplashScreen.preventAutoHideAsync().catch(() => {
    /* reloading the app might cause some errors here, safe to ignore */
});

export default function RootLayout() {
    const router = useRouter();
    const segments = useSegments();
    const setSession = useSplittyStore(s => s.setSession);
    const fetchData = useSplittyStore(s => s.fetchData);
    const session = useSplittyStore(state => state.session);
    const subscribeToChanges = useSplittyStore(s => s.subscribeToChanges);
    const initNotifications = useSplittyStore(s => s.initNotifications);

    // Deep trace for session changes
    useEffect(() => {
        console.log('RootLayout: [TRACE] Session changed state:', !!session);
    }, [session]);

    const rootNavigationState = useRootNavigationState();
    const [isReady, setIsReady] = useState(false);

    useEffect(() => {
        initNotifications();
        console.log('RootLayout: Initializing Auth...');

        // Supabase notifies listeners while holding its session lock. Do not
        // await profile queries here or sign-in can wait on its own completion.
        const { data: { subscription } } = supabase.auth.onAuthStateChange(
            (_event: AuthChangeEvent, current: Session | null) => {
                setSession(current);
                setIsReady(true);
            }
        );
        if (!process.env.EXPO_PUBLIC_SUPABASE_URL || !process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY)
            setIsReady(true);
        return () => subscription.unsubscribe();
    }, [setSession, initNotifications]);

    // Only web leaves the page during OAuth. Native binds the phone to the
    // session returned by that particular sign-in attempt.
    useEffect(() => {
        const id = session?.user.id;
        if (Platform.OS !== 'web') {
            void AsyncStorage.removeItem('pending_phone_number').catch(() => {});
            return;
        }
        if (!id) return;
        void (async () => {
            const pending = await AsyncStorage.getItem('pending_phone_number');
            if (!pending || useSplittyStore.getState().session?.user.id !== id) return;
            await AsyncStorage.removeItem('pending_phone_number');
            const { error } = await supabase.from('profiles').update({ phone: normalizePhoneNumber(pending) })
                .eq('id', id).or('phone.is.null,phone.eq.""');
            if (error) console.warn('Could not sync profile phone');
        })().catch(() => console.warn('Could not read pending phone'));
    }, [session?.user.id]);

    // Handle Auth Routing
    useEffect(() => {
        console.log('RootLayout: useEffect triggered', { isReady, rootNavigationStateReady: !!rootNavigationState?.key, session: !!session, segments });
        if (!isReady || !rootNavigationState?.key) return;

        // Once navigation is ready AND auth is ready, we can hide the splash screen
        // Added a small delay to ensure the screen has time to paint
        setTimeout(() => {
            SplashScreen.hideAsync().catch(() => { });
        }, 500);

        const inAuthGroup = segments[0] === 'auth' || segments[0] === '(auth)';
        const isAtRoot = segments.length < 1 || segments[0] === 'index' || segments[0] === '';
        const isInsideTabs = segments[0] === '(tabs)';
        const isOnProtectedScreen = segments[0] === 'add-expense' || 
                                   segments[0] === 'set-budget' || 
                                   segments[0] === 'manage-categories';

        // Use a small delay but only if we AREN'T already where we're supposed to be
        // This avoids the "double jump" and modal closing
        console.log('RootLayout: Testing Redirect Conditions', { session: !!session, inAuthGroup, isAtRoot });
        if (session && (inAuthGroup || isAtRoot)) {
            console.log('RootLayout: AUTHENTICATED REDIRECT -> /(tabs)', { segments });
            router.replace('/(tabs)');
        } else if (!session && !inAuthGroup) {
            console.log('RootLayout: UNAUTHENTICATED REDIRECT -> /auth', { segments });
            router.replace('/auth');
        } else {
            console.log('RootLayout: No redirect needed or handled.', { session: !!session, segments });
        }
    }, [session, segments, rootNavigationState, isReady]);

    // Real-time Sync Subscription
    useEffect(() => {
        let unsubscribe: (() => void) | undefined;

        if (session) {
            unsubscribe = subscribeToChanges();
            void fetchData();
        }

        return () => {
            if (unsubscribe) unsubscribe();
        };
    }, [session]);

    // AppState listener — refresh when app comes back to foreground
    // This catches any real-time events that were missed while backgrounded
    const appState = useRef<AppStateStatus>(AppState.currentState);
    useEffect(() => {
        if (!session) return;

        const handleAppStateChange = (nextState: AppStateStatus) => {
            if (appState.current.match(/inactive|background/) && nextState === 'active') {
                console.log('📲 App came to foreground — refreshing data...');
                fetchData();
            }
            appState.current = nextState;
        };

        const subscription = AppState.addEventListener('change', handleAppStateChange);
        return () => subscription.remove();
    }, [session]);

    // Periodic polling fallback — every 60s while app is active
    // Catches any WebSocket events silently dropped by the OS
    useEffect(() => {
        if (!session) return;
        const interval = setInterval(() => {
            if (AppState.currentState === 'active') {
                fetchData();
            }
        }, 60_000);
        return () => clearInterval(interval);
    }, [session]);

    const scheme = useColorScheme();
    useEffect(() => useSplittyStore.getState().syncSystem(scheme === 'dark' ? 'dark' : 'light'), [scheme]);
    const appearance = useSplittyStore(state => state.appearance);
    const colors = useSplittyStore(state => state.colors);
    const isDark = appearance === 'dark';

    const isConfigMissing = !process.env.EXPO_PUBLIC_SUPABASE_URL || !process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

    if (!isReady) {
        return (
            <View style={{ flex: 1, backgroundColor: colors.background, justifyContent: 'center', alignItems: 'center' }}>
                <StatusBar style={isDark ? 'light' : 'dark'} />
                <Text style={{ color: colors.text, fontWeight: 'bold' }}>Loading Splitty...</Text>
            </View>
        );
    }

    return (
        <SafeAreaProvider style={{ flex: 1 }}>
            <StatusBar style={isDark ? 'light' : 'dark'} />
            {isConfigMissing && (
                <View style={{ backgroundColor: '#EF4444', padding: 10, paddingTop: 50 }}>
                    <Text style={{ color: 'white', fontWeight: 'bold', textAlign: 'center' }}>
                        ⚠️ Supabase Config Missing in Vercel. Please add Env Vars!
                    </Text>
                </View>
            )}
            <GestureHandlerRootView style={{ flex: 1 }}>
                <Stack
                    screenOptions={{
                        headerStyle: {
                            backgroundColor: colors.background,
                        },
                        headerTitleStyle: {
                            color: colors.text,
                            fontWeight: 'bold',
                        },
                        headerShadowVisible: false,
                        headerTintColor: colors.primary,
                    }}
                >
                    <Stack.Screen name="settings" options={{ headerShown: false }} />
                    <Stack.Screen name="support" options={{ headerShown: false }} />
                    <Stack.Screen name="appearance" options={{ headerShown: false }} />
                    <Stack.Screen name="index" options={{ headerShown: false, title: '' }} />
                    <Stack.Screen name="auth" options={{ headerShown: false, title: '' }} />
                    <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
                    <Stack.Screen
                        name="add-expense"
                        options={{
                            presentation: 'modal',
                            headerShown: false,
                        }}
                    />
                    <Stack.Screen
                        name="set-budget"
                        options={{
                            presentation: 'modal',
                            headerShown: false,
                        }}
                    />
                    <Stack.Screen
                        name="budget-category/[month]/[categoryId]"
                        options={{
                            presentation: 'modal',
                            headerShown: false,
                        }}
                    />
                    <Stack.Screen
                        name="manage-categories"
                        options={{
                            presentation: 'modal',
                            headerShown: false,
                        }}
                    />
                </Stack>
            </GestureHandlerRootView>
        </SafeAreaProvider>
    );
}
