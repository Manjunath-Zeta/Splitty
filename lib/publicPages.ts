import { Alert, Linking } from 'react-native';

function httpsUrl(value?: string): string | undefined {
    if (!value) return;
    try {
        const url = new URL(value);
        if (url.protocol === 'https:' && !url.username && !url.password) return url.href;
    } catch {
        return;
    }
}

export const termsUrl = httpsUrl(process.env.EXPO_PUBLIC_TERMS_URL);
export const privacyUrl = httpsUrl(process.env.EXPO_PUBLIC_PRIVACY_URL);
export const supportUrl = httpsUrl(process.env.EXPO_PUBLIC_SUPPORT_URL);

export async function openPublicPage(url: string) {
    try {
        await Linking.openURL(url);
    } catch {
        Alert.alert('Couldn’t open the page', 'Check your connection and try again.');
    }
}
