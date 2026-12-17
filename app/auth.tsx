import { openPublicPage, privacyUrl, termsUrl } from '../lib/publicPages';
import React, { useState } from 'react';
import {
    View,
    Text,
    StyleSheet,
    Alert,
    Platform,
    ScrollView,
    KeyboardAvoidingView,
    Pressable,
} from 'react-native';
import { redirectUri, finishGoogleLogin } from '../lib/googleLogin';
import { Image } from 'expo-image';
import { useReducedMotion } from 'react-native-reanimated';
import * as WebBrowser from 'expo-web-browser';
import * as AppleAuthentication from 'expo-apple-authentication';
import type { Session } from '@supabase/supabase-js';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { normalizePhoneNumber } from '../lib/utils';
import { supabase } from '../lib/supabase';
import { useSplittyStore } from '../store/useSplittyStore';
import { VibrantButton } from '../components/VibrantButton';
import { StyledInput } from '../components/StyledInput';
import { GoogleIcon } from '../components/GoogleIcon';
import { Apple } from 'lucide-react-native';

WebBrowser.maybeCompleteAuthSession();

const loginMascot = Platform.OS === 'android'
    ? require('../assets/login-piggy.gif')
    : require('../assets/login-piggy.png');
const loginMascotPoster = require('../assets/login-piggy-poster.png');

export default function AuthScreen() {
    const reduceMotion = useReducedMotion();
    const colors = useSplittyStore(s => s.colors);
    const appearance = useSplittyStore(s => s.appearance);

    const [loading, setLoading] = useState(false);
    const [phoneNumber, setPhoneNumber] = useState('');

    const isValidPhone = phoneNumber.replace(/\D/g, '').length >= 10;

    const syncPhone = async (session: Session) => {
        const id = session.user.id;
        // Never replace the verified account's existing contact on re-login.
        const { error } = await supabase.from('profiles')
            .update({ phone: normalizePhoneNumber(phoneNumber) })
            .eq('id', id).or('phone.is.null,phone.eq.""');
        if (error) throw error;
        if (useSplittyStore.getState().session?.user.id === id)
            await useSplittyStore.getState().fetchData();
    };

    const handleGoogleSignIn = async () => {
        if (loading || !isValidPhone) return;
        setLoading(true);
        try {
            const isWeb = Platform.OS === 'web';
            if (isWeb) await AsyncStorage.setItem('pending_phone_number', normalizePhoneNumber(phoneNumber));
            const { data, error } = await supabase.auth.signInWithOAuth({
                provider: 'google',
                options: {
                    redirectTo: isWeb ? window.location.origin : redirectUri,
                    skipBrowserRedirect: !isWeb,
                    queryParams: { prompt: 'select_account' }
                }
            });
            if (error) throw error;
            if (isWeb) return;
            if (!data?.url) throw new Error('Unable to start Google sign-in.');
            const result = await WebBrowser.openAuthSessionAsync(data.url, redirectUri);
            if (result.type === 'cancel') return;
            if (result.type !== 'success') throw new Error('The browser closed before sign-in finished.');
            const session = await finishGoogleLogin(result.url, code => supabase.auth.exchangeCodeForSession(code));
            // RootLayout handles routing immediately on SIGNED_IN.
            void syncPhone(session).catch(() => Alert.alert('Signed in', 'Check your phone number under Settings → Edit.'));
        } catch (error) {
            Alert.alert('Google sign-in', error instanceof Error ? error.message : 'Please try signing in again.');
        } finally {
            setLoading(false);
        }
    };

    const handleAppleSignIn = async () => {
        if (!isValidPhone) {
            Alert.alert("Phone Required", "Please enter a valid 10-digit phone number first.");
            return;
        }
        setLoading(true);
        try {
            const credential = await AppleAuthentication.signInAsync({
                requestedScopes: [
                    AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
                    AppleAuthentication.AppleAuthenticationScope.EMAIL,
                ],
            });
            
            if (credential.identityToken) {
                const fullName = credential.fullName
                    ? `${credential.fullName.givenName || ''} ${credential.fullName.familyName || ''}`.trim()
                    : null;

                const { data, error } = await supabase.auth.signInWithIdToken({
                    provider: 'apple',
                    token: credential.identityToken,
                    options: {
                        data: {
                            full_name: fullName,
                        }
                    }
                });
                
                if (error) throw error;
                if (data?.session) void syncPhone(data.session).catch(() => Alert.alert('Signed in', 'Check your phone number under Settings → Edit.'));
            } else {
                throw new Error('No identityToken returned from Apple.');
            }
        } catch (e: any) {
            if (e.code !== 'ERR_REQUEST_CANCELED') {
                Alert.alert('Apple Sign-In Error', e.message);
            }
        } finally {
            setLoading(false);
        }
    };

    return (
        <View style={[styles.mainContainer, { backgroundColor: colors.background }]}>
            <KeyboardAvoidingView 
                style={{ flex: 1 }} 
                behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            >
                <ScrollView 
                    contentContainerStyle={styles.scrollContent}
                    keyboardShouldPersistTaps="handled"
                >
                    <View style={[styles.card, { backgroundColor: colors.surface }]}>
                        <Image
                            source={reduceMotion ? loginMascotPoster : loginMascot}
                            style={styles.mascot}
                            contentFit="contain"
                            accessible={false}
                        />
                        <Text style={[styles.title, { color: colors.text }]}>Welcome to Splitty</Text>
                        <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
                            Sign in to start splitting expenses with friends effortlessly.
                        </Text>

                        <StyledInput
                            label="Your Phone Number"
                            placeholder="e.g. 555 123 4567"
                            keyboardType="phone-pad"
                            value={phoneNumber}
                            onChangeText={setPhoneNumber}
                            style={{ marginBottom: 24 }}
                            inputStyle={{ paddingVertical: 10, fontSize: 16 }}
                        />

                        <View style={styles.buttonContainer}>
                            {Platform.OS === 'ios' && (
                                <View 
                                    style={{ marginBottom: 16, opacity: isValidPhone ? 1 : 0.5 }} 
                                    pointerEvents={isValidPhone && !loading ? 'auto' : 'none'}
                                >
                                    <AppleAuthentication.AppleAuthenticationButton
                                        buttonType={AppleAuthentication.AppleAuthenticationButtonType.SIGN_IN}
                                        buttonStyle={appearance === 'dark' ? AppleAuthentication.AppleAuthenticationButtonStyle.WHITE : AppleAuthentication.AppleAuthenticationButtonStyle.BLACK}
                                        cornerRadius={16}
                                        style={{ width: '100%', height: 56 }}
                                        onPress={handleAppleSignIn}
                                    />
                                </View>
                            )}

                            <VibrantButton 
                                title={loading ? "Signing in…" : "Sign in with Google"}
                                onPress={handleGoogleSignIn} 
                                variant="outline"
                                style={{ 
                                    backgroundColor: appearance === 'dark' ? '#334155' : '#FFFFFF',
                                    borderColor: appearance === 'dark' ? '#475569' : '#E2E8F0',
                                    borderWidth: 1,
                                    height: 56,
                                    opacity: isValidPhone ? 1 : 0.5 
                                }}
                                textStyle={{
                                    color: appearance === 'dark' ? '#FFFFFF' : '#0F172A',
                                    fontWeight: '600',
                                    fontSize: 18
                                }}
                                leftIcon={<GoogleIcon />} 
                                disabled={loading || !isValidPhone}
                            />
                        </View>

                        {(termsUrl || privacyUrl) && (
                            <View style={styles.footer}>
                                {[
                                    { label: 'Terms of Service', url: termsUrl },
                                    { label: 'Privacy Policy', url: privacyUrl },
                                ].map(({ label, url }) => url && (
                                    <Pressable
                                        key={label}
                                        accessibilityRole="link"
                                        onPress={() => void openPublicPage(url)}
                                        style={styles.footerLink}
                                    >
                                        <Text style={[styles.footerLabel, { color: colors.textSecondary }]}>{label}</Text>
                                    </Pressable>
                                ))}
                            </View>
                        )}
                    </View>
                </ScrollView>
            </KeyboardAvoidingView>
        </View>
    );
}

const styles = StyleSheet.create({
    mainContainer: {
        flex: 1,
    },
    scrollContent: {
        flexGrow: 1,
        justifyContent: 'center',
        padding: 24,
    },
    card: {
        borderRadius: 32,
        padding: 32,
        width: '100%',
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.1,
        shadowRadius: 12,
        elevation: 8,
    },
    mascot: { width: 150, height: 150, alignSelf: 'center', marginBottom: 8 },
    title: {
        fontSize: 32,
        fontWeight: 'bold',
        textAlign: 'center',
        marginBottom: 8,
    },
    subtitle: {
        fontSize: 16,
        textAlign: 'center',
        marginBottom: 26,
        lineHeight: 24,
    },
    buttonContainer: {
        width: '100%',
        marginBottom: 32,
    },
    footer: { flexDirection: 'row', justifyContent: 'center', flexWrap: 'wrap', columnGap: 16 },
    footerLink: { minHeight: 44, justifyContent: 'center', paddingVertical: 8 },
    footerLabel: { fontSize: 13, textDecorationLine: 'underline' },
});
